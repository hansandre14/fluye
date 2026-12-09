import {t,translateMessage} from '../i18n/client.js';
import { resolveVoiceCommand } from '../lib/voiceCommands.js';
import { microphoneLevel } from '../lib/audioLevel.js';
const widget = document.querySelector('[data-voice-assistant]');
if (widget) {
  const toggle = widget.querySelector('[data-assistant-toggle]');
  const panel = widget.querySelector('[data-assistant-panel]');
  const mic = widget.querySelector('[data-assistant-mic]');
  const status = widget.querySelector('[data-assistant-status]');
  const transcript = widget.querySelector('[data-assistant-transcript]');
  const form = widget.querySelector('form');
  const input = form.querySelector('input');
  let recognition = null, timeout = null, restart = null, navigation = null;
  let active = false, navigating = false, restarts = 0;
  let deviceStream = null, deviceContext = null, deviceFrame = null, deviceTimer = null;
  let deviceGeneration = 0;
  let visualStream = null, visualContext = null, visualFrame = null, visualGeneration = 0;
  const visualBars = [...widget.querySelectorAll('[data-assistant-bars] i')];
  const liveLevel = widget.querySelector('[data-assistant-live-level]');
  const micLabel = widget.querySelector('[data-assistant-mic-label]');
  const volumeCaption = widget.querySelector('[data-assistant-volume-caption]');
  const weights = [0.24,0.48,0.7,0.44,0.94,0.65,0.45,0.85,0.55,0.76,0.42,0.64,0.28];
  function resetVisual() {
    visualGeneration++;
    visualStream?.getTracks().forEach(track => track.stop()); visualStream = null;
    void visualContext?.close().catch(() => {}); visualContext = null;
    cancelAnimationFrame(visualFrame); visualFrame = null;
    for (const bar of visualBars) bar.style.height = '6px';
    if (liveLevel) liveLevel.value = 0;
    if (volumeCaption) volumeCaption.textContent = t('ui.text_837265093215');
  }
  async function startVisual() {
    if (visualStream) return;
    const generation = ++visualGeneration;
    let stream, context;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Error('Unavailable');
      stream = await navigator.mediaDevices.getUserMedia({audio:true});
      if (generation !== visualGeneration || !active || panel.hidden) { stream.getTracks().forEach(track => track.stop()); return; }
      visualStream = stream;
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      context = new AudioContext(); visualContext = context;
      await context.resume();
      if (generation !== visualGeneration || !active) { stream.getTracks().forEach(track => track.stop()); void context.close().catch(() => {}); return; }
      const analyser = context.createAnalyser(); analyser.fftSize = 512;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      let smoothed = 0, lastAccessibleUpdate = 0;
      function render(timestamp) {
        if (generation !== visualGeneration || !active) return;
        analyser.getByteTimeDomainData(samples);
        const level = microphoneLevel(samples);
        smoothed += (level-smoothed) * (level>smoothed ? 0.55 : 0.18);
        visualBars.forEach((bar,index) => { bar.style.height = (6+42*smoothed*weights[index])+'px'; });
        if (liveLevel && timestamp-lastAccessibleUpdate>250) { liveLevel.value = Math.round(smoothed*100); lastAccessibleUpdate=timestamp; }
        visualFrame = requestAnimationFrame(render);
      }
      visualFrame = requestAnimationFrame(render);
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      void context?.close().catch(() => {});
      if (generation === visualGeneration) {
        visualStream = null; visualContext = null;
        if (volumeCaption) volumeCaption.textContent = 'Medidor no disponible en este navegador';
      }
    }
  }

  function stopDeviceTest() {
    deviceGeneration++;
    deviceStream?.getTracks().forEach(track => track.stop()); deviceStream = null;
    void deviceContext?.close().catch(() => {}); deviceContext = null;
    cancelAnimationFrame(deviceFrame); clearTimeout(deviceTimer);
    const meter = widget.querySelector("[data-assistant-meter]"); if (meter) meter.hidden = true;
  }
  const say = text => { status.textContent = text; };
  function stop() {
    const previous = recognition;
    recognition = null; active = false; resetVisual();
    clearTimeout(timeout); clearTimeout(restart);
    mic.setAttribute('aria-pressed', 'false'); mic.setAttribute('aria-label',t('ui.text_65540e6d2ebe')); if (micLabel) micLabel.textContent = t('ui.text_18137d38c5ee');
    if (previous) {
      previous.onresult = previous.onend = previous.onerror = previous.onstart = null;
      try { previous.abort(); } catch {}
    }
  }
  function close() {
    stop(); stopDeviceTest(); clearTimeout(navigation); navigating = false;
    panel.hidden = true; toggle.setAttribute('aria-expanded', 'false'); toggle.focus();
  }
  function execute(text, spoken = false) {
    if (navigating) return;
    transcript.textContent = text;
    const command = resolveVoiceCommand(text, widget.dataset.account);
    if (!command) {
      say(spoken ? 'Sigo escuchando. Di, por ejemplo: \u00abQuiero ver movimientos\u00bb.' : 'Prueba \u00abVer movimientos\u00bb, \u00abAbre mi perfil\u00bb o \u00abCambia a modo oscuro\u00bb.');
      return;
    }
    if (command.action === 'theme') {
      document.dispatchEvent(new CustomEvent('fluye:settheme',{detail:{theme:command.value}}));
      say(command.value === 'dark' ? 'Modo oscuro activado.' : 'Modo claro activado.');
      // Keep listening so the next command can follow without reopening the bubble.
      return;
    }
    if (command.action === 'profile') {
      if (!command.value) { say('El perfil se cierra usando el menú Inicio.'); return; }
      stop(); navigating = true;
      say('Abriendo tu perfil...');
      navigation = setTimeout(() => window.location.assign('/configuracion?cuenta=' + widget.dataset.account),650);
      return;
    }
    stop(); navigating = true;
    const names = { movements:t('history.title'), budgets:t('layout.budgets'), register:t('layout.register'), home:t('layout.home'), settings:t('ui.text_bb507137e363') };
    say('Abriendo ' + names[command.key] + '\u2026');
    navigation = setTimeout(() => window.location.assign(command.href), 650);
  }
  function armTimeout() {
    clearTimeout(timeout);
    timeout = setTimeout(() => { stop(); say('Escucha pausada. Pulsa Escuchar para continuar.'); }, 30000);
  }
  function begin() {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) { say('Este navegador no admite dictado. Usa Chrome, Edge o escribe el comando.'); input.focus(); return; }
    if (!window.isSecureContext) { say('El micr\u00f3fono necesita HTTPS o localhost. Puedes escribir el comando.'); input.focus(); return; }
    if (document.querySelector('dialog[open]')) return;
    try {
      const instance = new Recognition(); recognition = instance; active = true;
      instance.lang = 'es-PE'; instance.continuous = true; instance.interimResults = true; instance.maxAlternatives = 1;
      mic.setAttribute('aria-pressed', 'true'); mic.setAttribute('aria-label',t('ui.text_b4e12fbee3d4')); if (micLabel) micLabel.textContent = 'Escuchando...';
      say('Activando micr\u00f3fono\u2026');
      instance.onstart = () => { if (recognition === instance) { say('Te escucho. Di ad\u00f3nde quieres ir.'); void startVisual(); } };
      instance.onresult = event => {
        if (recognition !== instance) return;
        armTimeout(); restarts = 0;
        for (let i = event.resultIndex || 0; i < event.results.length; i++) {
          const result = event.results[i]; const text = result[0]?.transcript || '';
          transcript.textContent = text;
          if (result.isFinal) { execute(text, true); if (navigating) break; }
        }
      };
      instance.onerror = event => {
        if (recognition !== instance) return;
        if (event.error === 'no-speech') { say('Sigo escuchando. Di ad\u00f3nde quieres ir.'); return; }
        stop();
        widget.dataset.voiceError = event.error || "unknown";
        if (event.error === 'network' && navigator.brave?.isBrave) {
          say('Brave no puede completar el reconocimiento en espa\u00f1ol. Abre esta misma direcci\u00f3n en Google Chrome y permite el micr\u00f3fono. Tambi\u00e9n puedes escribir el comando. (Error: network)');
          return;
        }
        const messages = {
          'not-allowed':'Permite el micr\u00f3fono en los ajustes del sitio y vuelve a pulsar Escuchar.',
          'service-not-allowed':'El servicio de voz no est\u00e1 permitido en este navegador. Prueba Chrome o escribe el comando.',
          'audio-capture':'No se detecta un micr\u00f3fono. Revisa el dispositivo de entrada del sistema.',
          'network':'El servicio de voz del navegador no responde. Revisa internet o prueba en Chrome. Puedes escribir el comando.',
          'language-not-supported':'El servicio no admite este idioma. Puedes escribir el comando.'
        };
        say((messages[event.error] || 'No se pudo reconocer la voz. Revisa los permisos o escribe el comando.') + ' (Error: ' + event.error + ')');
      };
      instance.onend = () => {
        if (recognition !== instance || !active || navigating) return;
        // Some browsers end a session at the first pause. Resume only while explicitly active.
        if (++restarts > 3) { stop(); say('El navegador detuvo la escucha. Pulsa Escuchar o prueba en Chrome.'); return; }
        restart = setTimeout(() => {
          if (recognition !== instance || !active || panel.hidden) return;
          try { instance.start(); } catch { stop(); say('Pulsa Escuchar para volver a activar el micr\u00f3fono.'); }
        }, 350);
      };
      instance.start(); armTimeout();
    } catch { stop(); say('No se pudo activar el micr\u00f3fono. Revisa sus permisos.'); }
  }
  function listen() {
    if (navigating) return;
    if (active) { stop(); say('Micr\u00f3fono detenido.'); return; }
    stopDeviceTest(); restarts = 0; begin();
  }
  toggle.addEventListener('click', () => {
    if (!panel.hidden) { close(); return; }
    panel.hidden = false; toggle.setAttribute('aria-expanded', 'true'); mic.focus(); listen();
  });
  mic.addEventListener('click', listen);
  widget.querySelector('[data-assistant-device-test]')?.addEventListener('click', async () => {
    stop(); stopDeviceTest();
    if (!navigator.mediaDevices?.getUserMedia) { say('El navegador no permite acceder al audio en esta direcci\u00f3n. Usa HTTPS o localhost.'); return; }
    const generation = deviceGeneration;
    say('Comprobando el micr\u00f3fono. Permite el acceso y habla durante cinco segundos.');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio:true });
      if (generation !== deviceGeneration || panel.hidden) { stream.getTracks().forEach(track => track.stop()); return; }
      deviceStream = stream;
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      deviceContext = new AudioContext(); await deviceContext.resume();
      if (generation !== deviceGeneration) return;
      const analyser = deviceContext.createAnalyser(); analyser.fftSize = 256;
      deviceContext.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      const meter = widget.querySelector('[data-assistant-meter]'); meter.hidden = false;
      let peak = 0;
      const measure = () => {
        if (generation !== deviceGeneration) return;
        analyser.getByteTimeDomainData(samples);
        const level = Math.sqrt(samples.reduce((sum,v) => sum + ((v-128)/128)**2,0)/samples.length);
        peak = Math.max(peak,level); meter.value = Math.min(100,level*400);
        deviceFrame = requestAnimationFrame(measure);
      };
      measure();
      deviceTimer = setTimeout(() => {
        stopDeviceTest();
        say(peak > 0.01 ? 'Tu micr\u00f3fono s\u00ed recibe sonido. Si Escuchar falla con error network, el problema es el servicio de reconocimiento, no el dispositivo.' : 'El micr\u00f3fono se abre, pero no detectamos voz. Revisa que no est\u00e9 silenciado y selecciona la entrada correcta en el sistema.');
      },5000);
    } catch(error) {
      if (generation !== deviceGeneration) return;
      stopDeviceTest();
      say('No se pudo comprobar el micr\u00f3fono (' + error.name + '). Revisa el permiso del sitio y el dispositivo de entrada.');
    }
  });

  widget.querySelector('[data-assistant-close]').addEventListener('click', close);
  widget.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); close(); } });
  form.addEventListener('submit', event => { event.preventDefault(); execute(input.value); });
  for (const b of widget.querySelectorAll('[data-assistant-example]')) b.addEventListener('click', () => execute(b.dataset.assistantExample));
  document.addEventListener('visibilitychange', () => { if (document.hidden) { stop(); stopDeviceTest(); clearTimeout(navigation); navigating = false; } });
  window.addEventListener('pagehide', () => { stop(); stopDeviceTest(); });
  new MutationObserver(() => { if (document.querySelector('dialog[open]') && active) { stop(); say('Micr\u00f3fono detenido al abrir el formulario.'); } }).observe(document.body, {subtree:true, attributes:true, attributeFilter:['open']});
}

