import {interpretSpokenMovement} from '../lib/spokenFinance.js';
import { setText, translateMessage } from '../i18n/client.js';
import { categoryKey } from '../i18n/index.js';
import { cents, dateLabel } from '../lib/finance.js';
import { triggerSignature, finishSignature } from '../lib/feedback/audioFeedback.js';
import { scanReceiptFile } from '../lib/receiptOcr.js';
import {
  clearDraftOffline,
  enqueueOfflineMovement,
  flushPendingOfflineMovements,
  getPendingOfflineMovements,
  loadDraftOffline,
  saveDraftOffline,
} from '../lib/offlineStore.js';

const entry = document.querySelector('[data-movement-form]');
let checkEntry;
let setMovementMode;
let switchCapturePanel;

if (entry instanceof HTMLFormElement) {
  const defaults = JSON.parse(entry.dataset.defaults);
  const categoriesByKind = entry.dataset.categories ? JSON.parse(entry.dataset.categories) : null;
  const action = entry.elements.namedItem('action');
  const id = entry.elements.namedItem('id');
  const amount = entry.elements.namedItem('amount');
  const concept = entry.elements.namedItem('concept');
  const category = entry.elements.namedItem('category');
  const date = entry.elements.namedItem('date');
  const note = entry.elements.namedItem('note');
  const kind = entry.elements.namedItem('kind');
  const account = entry.elements.namedItem('account');
  const submit = entry.querySelector('[data-entry-submit]');
  const title = document.getElementById('movement-title');
  const tipDateLabel = entry.querySelector('[data-tip-date-label]');
  const tipDate = entry.querySelector('[data-tip-date]');
  const hickContainer = entry.querySelector('[data-hick-chips]');
  const container = entry.closest('#movement-dialog');
  let saveKey = action.value === 'editar' ? 'movement.saveChanges' : 'movement.saveMovement';

  const PREFERRED_POOLS = {
    personal: {
      gasto: ['Alimentación', 'Transporte', 'Servicios', 'Salud'],
      ingreso: ['Salario', 'Ingresos', 'Honorarios', 'Otros ingresos'],
    },
    profesional: {
      gasto: ['Servicios', 'Compras', 'Transporte', 'Alimentación'],
      ingreso: ['Honorarios', 'Ventas', 'Ingresos', 'Otros ingresos'],
    },
  };

  function renderHickChips(currentKind, suggestedCat, selectedCat) {
    if (!hickContainer || !categoriesByKind) return;
    const pool = categoriesByKind[currentKind] || [];
    const preferred = PREFERRED_POOLS[account.value]?.[currentKind] || pool;
    const topFour = [
      ...(suggestedCat && pool.includes(suggestedCat) ? [suggestedCat] : []),
      ...preferred.filter((item) => item !== suggestedCat && pool.includes(item)),
      ...pool.filter((item) => item !== suggestedCat && !preferred.includes(item)),
    ].slice(0, 4);

    hickContainer.replaceChildren(...topFour.map((cat) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hick-chip' + (cat === selectedCat ? ' is-active' : '');
      btn.dataset.hickCategory = cat;
      btn.setAttribute('aria-pressed', String(cat === selectedCat));
      setText(btn, categoryKey(cat));
      btn.addEventListener('click', () => {
        category.value = cat;
        setText(entry.querySelector('[data-tip-category]'), categoryKey(cat));
        renderHickChips(currentKind, suggestedCat, cat);
        const activeBtn = hickContainer.querySelector(`[data-hick-category="${CSS.escape(cat)}"]`);
        if (activeBtn) {
          activeBtn.setAttribute('data-micro-pulse', 'true');
          window.setTimeout(() => activeBtn.removeAttribute('data-micro-pulse'), 200);
        }
        triggerSignature('progreso');
        checkEntry();
      });
      return btn;
    }));
  }

  checkEntry = () => {
    const amountOkay = (cents(amount.value) ?? 0) > 0;
    const conceptOkay = concept.value.trim().length >= 2;
    if (amount.value.trim()) {
      amount.setAttribute('aria-invalid', String(!amountOkay));
    } else {
      amount.removeAttribute('aria-invalid');
    }
    if (concept.value.trim()) {
      concept.setAttribute('aria-invalid', String(!conceptOkay));
    } else {
      concept.removeAttribute('aria-invalid');
    }
    const complete = amountOkay && conceptOkay && category.value && date.value && date.validity.valid;
    submit.disabled = !complete || entry.getAttribute('aria-busy') === 'true';
    if (entry.getAttribute('aria-busy') === 'true') return;
    setText(submit, complete ? saveKey : (amountOkay ? 'movement.completeDetails' : 'movement.enterAmount'));
  };

  function updateChoices(preferSuggestion) {
    const history = defaults[account.value];
    const suggested = history.categories[kind.value];
    const previous = category.value;
    for (const option of category.options) {
      option.disabled = Boolean(option.dataset.kind && option.dataset.kind !== kind.value);
      option.hidden = option.disabled;
    }
    const validPrevious = [...category.options].some((option) => option.value === previous && !option.disabled);
    category.value = (preferSuggestion && suggested) || (validPrevious ? previous : suggested) || '';
    setText(entry.querySelector('[data-tip-account]'), 'accounts.' + account.value);
    setText(entry.querySelector('[data-tip-category]'), category.value ? categoryKey(category.value) : 'movement.category');
    setText(entry.querySelector('[data-category-hint]'), suggested && category.value === suggested
      ? 'movement.categorySuggested'
      : 'movement.categoryHelp');
    entry.querySelector('datalist').replaceChildren(...history.concepts.map((item) => {
      const option = document.createElement('option');
      option.value = item;
      return option;
    }));
    renderHickChips(kind.value, suggested, category.value);
    checkEntry();
  }

  function applySmartFill({ kindVal, amountVal, conceptVal, categoryVal, noteVal }) {
    if (kindVal) {
      const radio = entry.querySelector(`input[name="kind"][value="${kindVal}"]`);
      if (radio) radio.checked = true;
    }
    updateChoices(false);
    if (amountVal !== undefined) amount.value = amountVal;
    if (conceptVal !== undefined) concept.value = conceptVal;
    if (categoryVal) {
      category.value = categoryVal;
      setText(entry.querySelector('[data-tip-category]'), categoryKey(categoryVal));
      renderHickChips(kind.value, defaults[account.value]?.categories?.[kind.value], categoryVal);
    }
    if (noteVal !== undefined) note.value = noteVal;
    triggerSignature('progreso');
    checkEntry();
  }

  // Selector de modo de captura (Voz | Recibo / Foto | Manual)
  switchCapturePanel = (mode = 'manual') => {
    if (!container) return;
    container.dataset.captureMode = mode;
    if (title && action.value !== 'editar') {
      if (mode === 'voice') { delete title.dataset.i18n; title.textContent = 'Habla y listo'; }
      else setText(title, 'movement.createTitle');
    }
    for (const btn of container.querySelectorAll('[data-toggle-capture]')) {
      const active = btn.getAttribute('data-toggle-capture') === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-expanded', String(active && mode !== 'manual'));
    }
    for (const panel of container.querySelectorAll('[data-capture-panel]')) {
      panel.hidden = panel.getAttribute('data-capture-panel') !== mode;
    }
  };

  if (container) {
    for (const btn of container.querySelectorAll('[data-toggle-capture]')) {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-toggle-capture') || 'manual';
        const panel = container.querySelector(`[data-capture-panel="${mode}"]`);
        const isClosing = panel && !panel.hidden;
        switchCapturePanel(isClosing ? 'manual' : mode);
      });
    }

    // 1. Motor de Reconocimiento de Voz (Web Speech API + NLP Financiero en Español)
    const voiceBtn = container.querySelector('[data-start-voice]');
    const voiceStatus = container.querySelector('[data-voice-status]');
    const voiceLabel = container.querySelector('[data-voice-btn-label]');
    let recognition = null;
    container.querySelector('[data-use-voice]')?.addEventListener('click', () => {
      recognition?.stop();
      switchCapturePanel('manual');
      amount.focus();
    });
    container.addEventListener('close', () => recognition?.stop());


    function parseSpokenFinance(transcript) {
      const source=container.querySelector('[name="capture_source"]');if(source)source.value='voice';
      const result=interpretSpokenMovement(transcript,{baseDate:entry.dataset.today,account:account.value});
      date.value=result.date;
      applySmartFill({kindVal:result.kind,amountVal:result.amount,conceptVal:result.concept,categoryVal:result.category,noteVal:`Registrado por voz: "${transcript}"`});
      const transcriptNode=container.querySelector('[data-voice-transcript]');if(transcriptNode)transcriptNode.textContent=transcript;
      for(const [key,value]of Object.entries({amount:result.amount?'S/ '+result.amount:'Revisar monto',category:result.category,date:result.date||'Revisar fecha'})){const node=container.querySelector('[data-voice-result-'+key+']');if(node)node.textContent=value;}
      const results=container.querySelector('[data-voice-results]');if(results)results.hidden=false;
      const useButton=container.querySelector('[data-use-voice]');if(useButton)useButton.disabled=!result.amount;
      if(voiceStatus)voiceStatus.textContent=[result.needsReview?'Revisa los datos reconocidos antes de continuar.':'Datos reconocidos. Revísalos antes de guardar.',...result.notices].map(translateMessage).join(' ');
    }

    voiceBtn?.addEventListener('click', () => {
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SpeechRec) {
        if (voiceStatus) {
          voiceStatus.textContent = 'El dictado no está disponible en este navegador. Puedes elegir Escribir a mano.';
        }
        return;
      }
      if (recognition) {
        recognition.stop();
        recognition = null;
        return;
      }
      recognition = new SpeechRec();
      recognition.lang = 'es-PE';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      voiceBtn.classList.add('is-recording');
      if (voiceLabel) voiceLabel.textContent = 'Escuchando…';
      if (voiceStatus) voiceStatus.textContent = '🎙️ Habla ahora: menciona el concepto y el monto en soles…';
      recognition.onresult = (event) => {
        const phrase = event.results?.[0]?.[0]?.transcript || '';
        if (phrase) parseSpokenFinance(phrase);
      };
      recognition.onerror = (event) => {
        if (!voiceStatus) return;
        const messages = {
          'network': navigator.brave?.isBrave
            ? 'Brave no puede reconocer este dictado en espa\u00f1ol. Abre Fluye en Google Chrome o elige Escribir a mano.'
            : 'El servicio de reconocimiento no responde. Revisa internet o elige Escribir a mano.',
          'not-allowed': 'Permite el micr\u00f3fono en los ajustes del sitio.',
          'service-not-allowed': 'El navegador no permite el servicio de voz. Prueba Google Chrome.',
          'audio-capture': 'No se encuentra un micr\u00f3fono disponible. Revisa el dispositivo de entrada.',
          'no-speech': 'No se escuch\u00f3 una frase. Pulsa el micr\u00f3fono e intenta otra vez.'
        };
        voiceStatus.textContent = (messages[event.error] || 'No se pudo reconocer el dictado.') + ' (Error: ' + event.error + ')';
      };
      recognition.onend = () => {
        voiceBtn.classList.remove('is-recording');
        if (voiceLabel) voiceLabel.textContent = 'Hablar ahora';
        recognition = null;
      };
      try { recognition.start(); } catch { voiceStatus.textContent = 'No se pudo iniciar el micrófono. Revisa sus permisos o elige Escribir a mano.'; voiceBtn.classList.remove('is-recording'); recognition = null; }
    });

    for (const sampleBtn of container.querySelectorAll('[data-voice-sample]')) {
      sampleBtn.addEventListener('click', () => {
        parseSpokenFinance(sampleBtn.getAttribute('data-voice-sample') || '');
      });
    }

    // 2. Escáner OCR Real de Recibo / Yape / Plin / Luz / Agua + Cámara en Vivo del Celular
    const receiptInput = /** @type {HTMLInputElement|null} */ (container.querySelector('[data-receipt-file]'));
    const receiptCameraInput = /** @type {HTMLInputElement|null} */ (container.querySelector('[data-receipt-camera]'));
    const openLiveCamBtn = /** @type {HTMLButtonElement|null} */ (container.querySelector('[data-open-live-camera]'));
    const liveCameraStage = /** @type {HTMLElement|null} */ (container.querySelector('[data-live-camera-stage]'));
    const cameraVideo = /** @type {HTMLVideoElement|null} */ (container.querySelector('[data-camera-video]'));
    const switchCameraBtn = /** @type {HTMLButtonElement|null} */ (container.querySelector('[data-switch-camera]'));
    const torchCameraBtn = /** @type {HTMLButtonElement|null} */ (container.querySelector('[data-torch-camera]'));
    const snapCameraBtn = /** @type {HTMLButtonElement|null} */ (container.querySelector('[data-snap-camera]'));
    const closeCameraBtn = /** @type {HTMLButtonElement|null} */ (container.querySelector('[data-close-camera]'));
    const cameraHint = container.querySelector('[data-camera-hint]');
    const previewBox = /** @type {HTMLElement|null} */ (container.querySelector('[data-receipt-preview-box]'));
    const previewImg = /** @type {HTMLImageElement|null} */ (container.querySelector('[data-receipt-img]'));
    const receiptStatus = container.querySelector('[data-receipt-status]');
    const receiptDetails = container.querySelector('[data-receipt-details]');
    const receiptExtractedInfo = previewBox?.querySelector('.receipt-extracted-info');
    let activeObjectUrl = null;
    let cameraStream = null;
    let cameraFacingMode = 'environment';
    let torchEnabled = false;

    function stopLiveCamera() {
      if (cameraStream) {
        for (const track of cameraStream.getTracks()) track.stop();
        cameraStream = null;
      }
      if (cameraVideo) cameraVideo.srcObject = null;
      if (liveCameraStage) liveCameraStage.hidden = true;
      if (torchCameraBtn) torchCameraBtn.hidden = true;
      torchEnabled = false;
    }

    async function startLiveCamera(facing = cameraFacingMode) {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (previewBox) previewBox.hidden = false;
        if (receiptStatus) receiptStatus.textContent = '📱 Abriendo cámara nativa del celular…';
        if (receiptDetails) {
          receiptDetails.textContent = window.isSecureContext
            ? 'Tu navegador no permite vista en vivo; usando cámara nativa del dispositivo.'
            : 'Para cámara en vivo usa HTTPS (npm run tunnel). Por Wi-Fi HTTP abrimos tu cámara nativa directamente.';
        }
        receiptCameraInput?.click();
        return;
      }

      stopLiveCamera();
      try {
        if (liveCameraStage) liveCameraStage.hidden = false;
        if (cameraHint) cameraHint.textContent = 'Iniciando cámara de alta resolución…';

        cameraStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 2560 },
            height: { ideal: 1440 },
          },
          audio: false,
        });
        if (cameraVideo) {
          cameraVideo.srcObject = cameraStream;
          await cameraVideo.play().catch(() => {});
        }
        const [videoTrack] = cameraStream.getVideoTracks();
        const caps = videoTrack?.getCapabilities?.();
        if (videoTrack?.applyConstraints && caps) {
          const advanced = [];
          if (caps.focusMode?.includes?.('continuous')) advanced.push({ focusMode: 'continuous' });
          if (caps.exposureMode?.includes?.('continuous')) advanced.push({ exposureMode: 'continuous' });
          if (caps.whiteBalanceMode?.includes?.('continuous')) advanced.push({ whiteBalanceMode: 'continuous' });
          if (advanced.length > 0) {
            await videoTrack.applyConstraints({ advanced }).catch(() => {});
          }
        }
        if (torchCameraBtn) {
          torchCameraBtn.hidden = !caps?.torch;
          torchCameraBtn.textContent = '🔦 Linterna';
        }
        if (cameraHint) {
          cameraHint.textContent = 'Toca la pantalla para enfocar, encuadra el total y pulsa «Tomar foto y escanear».';
        }
      } catch {
        stopLiveCamera();
        if (previewBox) previewBox.hidden = false;
        if (receiptStatus) receiptStatus.textContent = '📷 Usando cámara nativa del celular';
        if (receiptDetails) {
          receiptDetails.textContent = 'No se pudo abrir la cámara en vivo en este contexto. Selecciona o toma la foto con tu cámara.';
        }
        receiptCameraInput?.click();
      }
    }

    function renderAlternativeAmountChips(alternatives = []) {
      if (!receiptExtractedInfo) return;
      receiptExtractedInfo.querySelector('.receipt-alt-amounts')?.remove();
      if (!alternatives.length) return;
      const wrap = document.createElement('div');
      wrap.className = 'receipt-alt-amounts';
      const label = document.createElement('span');
      label.textContent = 'Otros importes detectados:';
      wrap.append(label);
      for (const alt of alternatives) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'receipt-alt-chip';
        chip.textContent = `S/ ${alt}`;
        chip.addEventListener('click', () => {
          amount.value = alt;
          triggerSignature('progreso');
          checkEntry();
          amount.focus();
        });
        wrap.append(chip);
      }
      receiptExtractedInfo.append(wrap);
    }

    async function processReceiptImageFile(file) {
      if (!file) return;

      if (activeObjectUrl) {
        URL.revokeObjectURL(activeObjectUrl);
        activeObjectUrl = null;
      }
      activeObjectUrl = URL.createObjectURL(file);
      if (previewImg) previewImg.src = activeObjectUrl;

      if (previewBox) {
        previewBox.hidden = false;
        previewBox.classList.add('is-scanning');
      }
      receiptExtractedInfo?.querySelector('.receipt-alt-amounts')?.remove();
      if (receiptStatus) receiptStatus.textContent = '🔍 Analizando comprobante…';
      if (receiptDetails) receiptDetails.textContent = 'Leyendo texto del comprobante (Yape, Plin, luz, agua o boleta)…';
      triggerSignature('progreso');

      try {
        const extracted = await scanReceiptFile(file, {
          account: account.value,
          onProgress: (pct) => {
            if (receiptStatus) receiptStatus.textContent = `🔍 Analizando comprobante (${pct}%)…`;
          },
        });

        previewBox?.classList.remove('is-scanning');
        const source = container.querySelector('[name="capture_source"]');
        if (source) source.value = 'ocr';
        applySmartFill({
          kindVal: extracted.kind,
          amountVal: extracted.amount || '',
          conceptVal: extracted.concept,
          categoryVal: extracted.category,
          noteVal: extracted.note,
        });
        if (extracted.amount) {
          if (receiptStatus) receiptStatus.textContent = '✓ Datos extraídos automáticamente';
          if (receiptDetails) {
            receiptDetails.textContent = `Extraído: ${extracted.concept} · Monto: S/ ${extracted.amount} · Categoría: ${extracted.category}`;
          }
          triggerSignature('exito');
        } else {
          if (receiptStatus) receiptStatus.textContent = 'Comprobante detectado';
          if (receiptDetails) {
            receiptDetails.textContent = 'Ingresa o confirma el monto del comprobante abajo.';
          }
          amount.focus();
          triggerSignature('progreso');
        }
        renderAlternativeAmountChips(extracted.alternativeAmounts);
      } catch {
        previewBox?.classList.remove('is-scanning');
        if (receiptStatus) receiptStatus.textContent = '⚠ No se pudo leer automáticamente la imagen';
        if (receiptDetails) {
          receiptDetails.textContent = 'Puedes completar el monto manualmente o probar una de las boletas de ejemplo.';
        }
        triggerSignature('error');
      }
    }

    openLiveCamBtn?.addEventListener('click', () => {
      startLiveCamera(cameraFacingMode);
    });

    switchCameraBtn?.addEventListener('click', () => {
      cameraFacingMode = cameraFacingMode === 'environment' ? 'user' : 'environment';
      startLiveCamera(cameraFacingMode);
    });

    torchCameraBtn?.addEventListener('click', async () => {
      const [videoTrack] = cameraStream?.getVideoTracks() || [];
      if (!videoTrack?.applyConstraints) return;
      try {
        torchEnabled = !torchEnabled;
        await videoTrack.applyConstraints({ advanced: [{ torch: torchEnabled }] });
        torchCameraBtn.textContent = torchEnabled ? '🔦 Apagar linterna' : '🔦 Linterna';
      } catch {
        torchEnabled = false;
      }
    });

    closeCameraBtn?.addEventListener('click', stopLiveCamera);

    cameraVideo?.addEventListener('click', async () => {
      const [videoTrack] = cameraStream?.getVideoTracks() || [];
      const caps = videoTrack?.getCapabilities?.();
      if (!videoTrack?.applyConstraints || !caps?.focusMode) return;
      try {
        if (caps.focusMode.includes('single-shot')) {
          await videoTrack.applyConstraints({ advanced: [{ focusMode: 'single-shot' }] });
        } else if (caps.focusMode.includes('continuous')) {
          await videoTrack.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
        }
      } catch {}
    });

    snapCameraBtn?.addEventListener('click', async () => {
      const [videoTrack] = cameraStream?.getVideoTracks() || [];
      if (videoTrack && typeof window.ImageCapture === 'function') {
        try {
          const capture = new window.ImageCapture(videoTrack);
          const photoBlob = await capture.takePhoto();
          if (photoBlob && photoBlob.size > 0) {
            stopLiveCamera();
            const captured = new File([photoBlob], `recibo-camara-${Date.now()}.jpg`, {
              type: photoBlob.type || 'image/jpeg',
            });
            processReceiptImageFile(captured);
            return;
          }
        } catch {
          // Respaldo con canvas de alta resolución
        }
      }

      if (!cameraVideo || !cameraVideo.videoWidth || !cameraVideo.videoHeight) return;
      const canvas = document.createElement('canvas');
      canvas.width = cameraVideo.videoWidth;
      canvas.height = cameraVideo.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(cameraVideo, 0, 0, canvas.width, canvas.height);
      stopLiveCamera();
      canvas.toBlob((blob) => {
        if (!blob) return;
        const captured = new File([blob], `recibo-camara-${Date.now()}.jpg`, { type: 'image/jpeg' });
        processReceiptImageFile(captured);
      }, 'image/jpeg', 0.95);
    });

    container.closest('dialog')?.addEventListener('close', stopLiveCamera);
    for (const btn of container.querySelectorAll('[data-toggle-capture]')) {
      btn.addEventListener('click', () => {
        if (btn.getAttribute('data-toggle-capture') !== 'receipt') stopLiveCamera();
      });
    }

    receiptInput?.addEventListener('change', () => {
      const file = receiptInput.files?.[0];
      if (file) processReceiptImageFile(file);
    });

    receiptCameraInput?.addEventListener('change', () => {
      const file = receiptCameraInput.files?.[0];
      if (file) processReceiptImageFile(file);
    });

    for (const rBtn of container.querySelectorAll('[data-receipt-sample]')) {
      rBtn.addEventListener('click', () => {
        const data = JSON.parse(rBtn.getAttribute('data-receipt-sample') || '{}');
        applySmartFill({
          kindVal: data.kind,
          amountVal: data.amount,
          conceptVal: data.concept,
          categoryVal: data.category,
          noteVal: data.note,
        });
        if (previewBox) previewBox.hidden = false;
        if (previewImg) previewImg.src = '/icons/fluye-192.png';
        if (receiptStatus) receiptStatus.textContent = `✓ ${data.concept}`;
        if (receiptDetails) receiptDetails.textContent = `Importe extraído: S/ ${data.amount} · Categoría: ${data.category}`;
      });
    }
  }

  setMovementMode = (movement = null) => {
    if (title) setText(title, movement ? 'movement.editTitle' : 'movement.createTitle');
    saveKey = movement ? 'movement.saveChanges' : 'movement.saveMovement';
    entry.elements.namedItem('version').value=movement?.version ?? '';
    entry.elements.namedItem('original_account').value=movement?.account ?? entry.dataset.account;
    entry.elements.namedItem('mutation_id').value=crypto.randomUUID();
    entry.querySelector('[data-conflict-review]')?.remove();
    action.value = movement ? 'editar' : 'crear';
    id.value = movement ? movement.id : crypto.randomUUID();
    kind.value = movement ? movement.kind : 'gasto';
    account.value = movement ? movement.account : (entry.dataset.account || 'personal');
    amount.value = movement ? movement.amount : '';
    concept.value = movement ? movement.concept : '';
    date.value = movement ? movement.date : entry.dataset.today;
    note.value = movement ? movement.note : '';
    if (tipDateLabel) setText(tipDateLabel, movement ? 'movement.recordedDate' : 'movement.today');
    if (tipDate) tipDate.textContent = movement ? movement.dateLabel : entry.dataset.todayLabel;
    updateChoices(!movement);
    if (movement) {
      category.value = movement.category;
      setText(entry.querySelector('[data-tip-category]'), categoryKey(movement.category));
      renderHickChips(movement.kind, defaults[movement.account]?.categories?.[movement.kind], movement.category);
      checkEntry();
    }
  };

  entry.addEventListener('input', () => {
    checkEntry();
    if (action.value === 'crear') void saveDraftOffline({
      amount: amount.value,
      concept: concept.value,
      category: category.value,
      date: date.value,
      note: note.value,
      kind: kind.value,
      account: account.value,
    });
  });
  entry.addEventListener('change', (event) => {
    if (['kind', 'account', 'category'].includes(event.target.name)) updateChoices(event.target.name !== 'category');
  });
  updateChoices(false);

  // Restaurar borrador desde IndexedDB / localStorage si el usuario estaba trabajando sin red
  if (action.value === 'crear' && !amount.value && !concept.value) {
    loadDraftOffline().then((draft) => {
      if (draft && (draft.amount || draft.concept) && Date.now() - (draft.updatedAt || 0) < 3600000) {
        if (draft.amount) amount.value = draft.amount;
        if (draft.concept) concept.value = draft.concept;
        if (draft.note) note.value = draft.note;
        if (draft.category) category.value = draft.category;
        checkEntry();
      }
    }).catch(() => {});
  }

  document.addEventListener('fluye:languagechange', () => {
    renderHickChips(kind.value, defaults[account.value]?.categories?.[kind.value], category.value);
    checkEntry();
  });

  for (const chip of document.querySelectorAll('[data-quick-template]')) {
    chip.addEventListener('click', () => {
      chip.setAttribute('data-micro-pulse', 'true');
      window.setTimeout(() => chip.removeAttribute('data-micro-pulse'), 200);
      const dialog = document.getElementById('movement-dialog');
      if (dialog instanceof HTMLDialogElement && !dialog.open) {
        delete dialog.dataset.return;
        setMovementMode(null);
        const error = dialog.querySelector('[data-form-error]');
        if (error) error.hidden = true;
        dialog.showModal();
      }
      if (switchCapturePanel) switchCapturePanel('manual');
      const tplKind = chip.dataset.tplKind || 'gasto';
      const radio = entry.querySelector(`input[name="kind"][value="${tplKind}"]`);
      if (radio) radio.checked = true;
      updateChoices(false);
      concept.value = chip.dataset.tplConcept || '';
      if (chip.dataset.tplCategory) {
        category.value = chip.dataset.tplCategory;
        setText(entry.querySelector('[data-tip-category]'), categoryKey(category.value));
        renderHickChips(tplKind, defaults[account.value]?.categories?.[tplKind], category.value);
      }
      triggerSignature('progreso');
      checkEntry();
      amount.focus();
    });
  }
}

for (const button of document.querySelectorAll('[data-open-dialog]')) {
  button.addEventListener('click', (event) => {
    const dialog = document.getElementById(button.dataset.openDialog);
    if (!(dialog instanceof HTMLDialogElement)) return;
    if (button instanceof HTMLAnchorElement && !setMovementMode) return;
    if (button.dataset.openDialog === 'movement-dialog' && setMovementMode) {
      delete dialog.dataset.return;
      setMovementMode(null);
    }
    if (button.dataset.movementId) {
      dialog.querySelector('input[name="id"]').value = button.dataset.movementId;
      dialog.querySelector('[name=version]').value=button.dataset.movementVersion;
      dialog.querySelector('[name=original_account]').value=button.dataset.movementAccount;
      dialog.querySelector('[name=mutation_id]').value=crypto.randomUUID();
      dialog.querySelector('[data-conflict-review]')?.remove();
      dialog.querySelector('[data-delete-name]').textContent = button.dataset.movementName;
      const preview = { '[data-delete-meta]': button.dataset.movementMeta, '[data-delete-amount]': button.dataset.movementAmount, '[data-delete-initial]': button.dataset.movementName?.trim().charAt(0).toUpperCase() };
      for (const [selector, value] of Object.entries(preview)) {
        const node = dialog.querySelector(selector);
        if (node) node.textContent = value || '';
      }
    }
    const error = dialog.querySelector('[data-form-error]');
    if (error) error.hidden = true;
    dialog.showModal();
    event.preventDefault();
    if (button.dataset.openDialog === 'movement-dialog' && switchCapturePanel) {
      const mode = button.dataset.captureMode || 'manual';
      switchCapturePanel(mode);
      const target = mode === 'manual'
        ? dialog.querySelector('input[name="amount"]')
        : dialog.querySelector(`[data-capture-panel="${mode}"] button`);
      target?.focus();
    }
  });
}

for (const link of document.querySelectorAll('[data-edit-movement]')) {
  link.addEventListener('click', (event) => {
    const dialog = document.getElementById('movement-dialog');
    if (!(dialog instanceof HTMLDialogElement) || !setMovementMode) return;
    event.preventDefault();
    delete dialog.dataset.return;
    if (switchCapturePanel) switchCapturePanel('manual');
    setMovementMode(JSON.parse(link.dataset.editMovement));
    const error = dialog.querySelector('[data-form-error]');
    if (error) error.hidden = true;
    dialog.showModal();
  });
}

for (const dialog of document.querySelectorAll('.finance-dialog')) {
  dialog.querySelectorAll('[data-close-dialog]').forEach((button) => button.addEventListener('click', () => dialog.close()));
  dialog.addEventListener('cancel', (event) => {
    if (dialog.querySelector('[aria-busy="true"]')) event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    if (dialog.dataset.return) window.location.assign(dialog.dataset.return);
  });
  if (dialog.dataset.autoOpen === 'true') dialog.showModal();
}

for (const form of document.querySelectorAll('[data-mutation]')) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (form.getAttribute('aria-busy') === 'true') return;
    const body = new FormData(form);
    const actionType = body.get('action');
    const error = form.querySelector('[data-form-error]');
    const buttons = [...form.querySelectorAll('button')];
    error.hidden = true;
    form.setAttribute('aria-busy', 'true');
    buttons.forEach((button) => { button.disabled = true; });
    const submit = form.querySelector('[type="submit"]');
    const label = submit.textContent;
    const labelKey = submit.dataset.i18n;
    const labelParams = submit.dataset.i18nParams;
    setText(submit, 'feedback.processing');
    triggerSignature('progreso');
    try {
      if (document.documentElement.dataset.networkState === 'offline' || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        if (actionType !== 'crear') throw new Error('Esta acci\u00f3n necesita conexi\u00f3n. Solo puedes crear movimientos nuevos sin red.');
        await enqueueOfflineMovement(Object.fromEntries(body.entries()));
        form.elements.namedItem('id').value = crypto.randomUUID();
        form.removeAttribute('data-pending-retry');
        window.dispatchEvent(new CustomEvent('fluye:simulate-offline'));
        throw new Error('OfflineQueueSaved');
      }
      const response = await fetch(form.getAttribute('action'), {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body,
        signal: AbortSignal.timeout(12000),
      });
      const result = await response.json();
      if (response.ok) {
        // The server has committed. Optional local draft cleanup must never turn
        // that success into a connection error or invite a duplicate submission.
        if (actionType === 'crear') await clearDraftOffline().catch(() => {});
        await finishSignature(actionType === 'eliminar' ? 'cancelacion' : 'exito', {
          enableAudio: form.querySelector('[data-delete-audio]')?.checked ?? true,
          enableHaptic: form.querySelector('[data-delete-haptic]')?.checked ?? true,
        });
        window.location.assign(result.next);
        return;
      }
      triggerSignature('error');
      if(response.status===409 && result.code==='MOVEMENT_CONFLICT') showMovementConflict(form,result);
      if (result.messageKey) {
        setText(error,result.messageKey);
      } else if (result.message) {
        delete error.dataset.i18n;
        delete error.dataset.i18nParams;
        error.dataset.serverMessage = result.message;
        error.textContent = translateMessage(result.message);
      } else {
        delete error.dataset.serverMessage;
        setText(error, 'feedback.actionFailed');
      }
      error.hidden = false;
      error.setAttribute('data-error-shake', 'true');
      window.setTimeout(() => error.removeAttribute('data-error-shake'), 260);
    } catch (err) {
      form.removeAttribute('data-pending-retry');
      triggerSignature('error');
      delete error.dataset.serverMessage;
      if (err instanceof Error && err.message.startsWith('Esta acci')) { error.textContent = err.message; } else if (err instanceof Error && err.message === 'OfflineQueueSaved') {
        error.textContent = 'Sin red: Guardamos este movimiento en la memoria local (IndexedDB). Se sincronizará automáticamente al restablecer la conexión.';
      } else {
        setText(error, 'feedback.connectionFailed');
      }
      error.hidden = false;
      error.setAttribute('data-error-shake', 'true');
      window.setTimeout(() => error.removeAttribute('data-error-shake'), 260);
    } finally {
      form.removeAttribute('aria-busy');
      buttons.forEach((button) => { button.disabled = false; });
      if (labelKey) setText(submit, labelKey, labelParams ? JSON.parse(labelParams) : {});
      else { delete submit.dataset.i18n; submit.textContent = label; }
      if (form === entry) checkEntry();
    }
  });
}

// Sincronización automática de la cola IndexedDB al recuperar la red
window.addEventListener('online', async () => {
  const { synced, next } = await flushPendingOfflineMovements();
  if (synced > 0) {
    triggerSignature('exito');
    if (next) window.location.assign(next);
    else window.location.reload();
  }
});
getPendingOfflineMovements().then(async (list) => {
  if (list.length > 0 && navigator.onLine !== false) {
    const { synced } = await flushPendingOfflineMovements();
    if (synced > 0) window.location.reload();
  }
}).catch(() => {});

// Cierre automático del menú desplegable de perfil al hacer clic fuera o pulsar Escape
const profileDropdown = document.querySelector('[data-profile-dropdown]');
if (profileDropdown instanceof HTMLDetailsElement) {
  document.addEventListener('click', (event) => {
    if (profileDropdown.open && !profileDropdown.contains(event.target)) {
      profileDropdown.open = false;
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && profileDropdown.open) {
      profileDropdown.open = false;
      profileDropdown.querySelector('summary')?.focus();
    }
  });
}

// Activación real de Skeleton Screens durante navegación, paginación y filtrado de los 1,000+ registros
function showSkeletonScreen() {
  const sk = document.querySelector('[data-skeleton-screen]');
  const content = document.querySelector('[data-skeleton-content]');
  if (sk) sk.hidden = false;
  if (content) { content.classList.add('is-skeleton-loading'); content.setAttribute('aria-busy','true'); }
}
function resetSkeletonScreen(){document.querySelector('[data-skeleton-screen]')?.setAttribute('hidden','');const content=document.querySelector('[data-skeleton-content]');content?.classList.remove('is-skeleton-loading');content?.removeAttribute('aria-busy');}
window.addEventListener('pageshow',resetSkeletonScreen);
window.addEventListener('online',resetSkeletonScreen);
window.addEventListener('offline',resetSkeletonScreen);
for (const navLink of document.querySelectorAll('.pagination a, .account-switch a, .finance-nav a, .active-filters a')) {
  navLink.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || navLink.target === '_blank' || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    showSkeletonScreen();
  });
}
const filterForm = document.querySelector('[data-history-filter-form]');
if (filterForm instanceof HTMLFormElement) {
  filterForm.addEventListener('submit', () => showSkeletonScreen());
}

for (const toast of document.querySelectorAll('[data-notice-toast]')) {
  const duration = Math.max(1000, Number(toast.dataset.durationMs) || 4000);
  const nav = document.querySelector('.finance-nav');
  const assistant = document.querySelector('.voice-assistant');
  const assistantBottom = assistant?.style.bottom || '';
  const baseBottom = parseFloat(getComputedStyle(toast).bottom) || 0;
  const placeNotice = () => {
    if (toast.hidden) return;
    const navTop = nav?.getBoundingClientRect().top ?? innerHeight;
    const bottom = Math.max(baseBottom, innerHeight - navTop + 12);
    toast.style.bottom = bottom + 'px';
    if (assistant) {
      assistant.style.bottom = assistantBottom;
      const a = assistant.getBoundingClientRect(), b = toast.getBoundingClientRect();
      if (a.left < b.right && a.right > b.left) {
        assistant.style.bottom = Math.max(parseFloat(getComputedStyle(assistant).bottom) || 0, bottom + toast.offsetHeight + 12) + 'px';
      }
    }
  };
  const floatingObserver = new ResizeObserver(placeNotice);
  floatingObserver.observe(toast); if (nav) floatingObserver.observe(nav);
  window.addEventListener('resize', placeNotice);
  document.fonts.ready.then(placeNotice); placeNotice();

  const secondsBadge = toast.querySelector('[data-undo-seconds]');
  const closeBtn = toast.querySelector('[data-close-notice]');
  const cleanUrl = () => {
    const url = new URL(window.location.href);
    if (url.searchParams.has('aviso') || url.searchParams.has('deshacer')) {
      url.searchParams.delete('aviso');
      url.searchParams.delete('deshacer');
      window.history.replaceState({}, '', url.pathname + url.search);
    }
  };
  cleanUrl();
  let intervalId = null;
  if (secondsBadge) {
    const endTime = Date.now() + duration;
    intervalId = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
      secondsBadge.textContent = `${left}s`;
    }, 250);
  }
  const dismiss = () => {
    if (intervalId) window.clearInterval(intervalId);
    toast.classList.add('is-hiding');
    window.setTimeout(() => { toast.hidden = true; floatingObserver.disconnect(); window.removeEventListener('resize',placeNotice); if(assistant)assistant.style.bottom=assistantBottom; }, 220);
  };
  const timeoutId = window.setTimeout(dismiss, duration);
  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      window.clearTimeout(timeoutId);
      dismiss();
    });
  }
}

for (const filter of document.querySelectorAll('.filter-popover')) {
  filter.addEventListener('toggle', () => {
    if (!filter.open) return;
    for (const other of document.querySelectorAll('.filter-popover[open]')) {
      if (other !== filter) other.open = false;
    }
  });
}

const searchInput = document.querySelector('[data-live-search]');
if (searchInput instanceof HTMLInputElement) {
  const rows = [...document.querySelectorAll('[data-history-row]')];
  const emptyState = document.querySelector('[data-live-search-empty]');
  const countLabel = document.querySelector('[data-history-count]');
  const defaultCountKey = countLabel?.dataset.i18n;
  const defaultCountParams = countLabel?.dataset.i18nParams ? JSON.parse(countLabel.dataset.i18nParams) : {};
  const normalize = (str) => String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

  if (rows.length > 0) {
    searchInput.addEventListener('input', () => {
      const term = normalize(searchInput.value);
      let visibleCount = 0;
      for (const row of rows) {
        const localizedCategories = [...row.querySelectorAll('[data-i18n^="categories."]')].map((node) => node.textContent).join(' ');
        const haystack = normalize((row.dataset.searchText || '') + ' ' + localizedCategories);
        const match = !term || haystack.includes(term);
        row.hidden = !match;
        if (match) visibleCount++;
      }
      if (emptyState) emptyState.hidden = visibleCount > 0;
      if (countLabel) {
        countLabel.setAttribute('data-micro-pulse', 'true');
        window.setTimeout(() => countLabel.removeAttribute('data-micro-pulse'), 200);
        if (term) setText(countLabel, visibleCount === 1 ? 'feedback.searchMatchesOne' : 'feedback.searchMatchesMany', { count: visibleCount, term: searchInput.value.trim() });
        else if (defaultCountKey) setText(countLabel, defaultCountKey, defaultCountParams);
        else { delete countLabel.dataset.i18n; countLabel.textContent = countLabel.dataset.defaultCount; }
      }
    });
  }
}

for (const csvLink of document.querySelectorAll('a[href^="/api/movimientos/exportar"]')) {
  csvLink.addEventListener('click', () => {
    triggerSignature('progreso');
  });
}

document.addEventListener('fluye:languagechange', () => {
  for (const error of document.querySelectorAll('[data-server-message]')) {
    error.textContent = translateMessage(error.dataset.serverMessage);
  }
  if (searchInput instanceof HTMLInputElement && searchInput.value) {
    searchInput.dispatchEvent(new Event('input'));
  }
});

if (entry && !(entry.closest('#movement-dialog') instanceof HTMLDialogElement)) {
  const mode = new URLSearchParams(window.location.search).get('modo');
  if (['voice', 'receipt', 'manual'].includes(mode) && switchCapturePanel) {
    switchCapturePanel(mode);
    const target = mode === 'manual' ? entry.querySelector('input[name="amount"]')
      : document.querySelector(`[data-capture-panel="${mode}"] button`);
    target?.focus();
  }
}

const profileLink=document.querySelector('.profile-avatar-trigger');
if(profileLink){const initials=profileLink.querySelector('.finance-avatar')?.textContent.trim();if(initials)profileLink.setAttribute('aria-label',initials+'. '+profileLink.getAttribute('aria-label'));}

// Preserve the draft in the existing form. Review never changes its version or fields.
function showMovementConflict(form,result) {
  form.querySelector('[data-conflict-review]')?.remove();
  const box=document.createElement('div');box.dataset.conflictReview='';
  const button=document.createElement('button');button.type='button';button.className='finance-link';setText(button,'conflict.review');
  const current=document.createElement('p');current.setAttribute('role','status');current.setAttribute('aria-live','polite');
  button.addEventListener('click',async()=>{
    button.disabled=true;
    try {
      const response=await fetch(result.currentUrl,{cache:'no-store',signal:AbortSignal.timeout(8000)});
      if(!response.ok){setText(current,'conflict.unavailable');return;}
      const {movement:m}=await response.json();
      // textContent only: concept and note are untrusted user text.
      current.textContent=[m.concept,(m.amount/100).toFixed(2)+' PEN',m.category,m.date,m.note,'v'+m.version].join(' · ');
    } catch {setText(current,'feedback.connectionFailed');}
    finally {button.disabled=false;}
  });
  box.append(button,current);form.querySelector('[data-form-error]').after(box);
}

