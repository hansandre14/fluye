/**
 * src/lib/receiptOcr.js
 * Motor de preprocesamiento de imágenes en alta resolución y parser especializado
 * para comprobantes peruanos (Yape, Plin, Recibos de Luz, Agua, Boletas y Facturas).
 */

const SPANISH_HUNDREDS = {
  CIEN: 100, CIENTO: 100, DOSCIENTOS: 200, DOSCIENTAS: 200,
  TRESCIENTOS: 300, TRESCIENTAS: 300, CUATROCIENTOS: 400, CUATROCIENTAS: 400,
  QUINIENTOS: 500, QUINIENTAS: 500, SEISCIENTOS: 600, SEISCIENTAS: 600,
  SETECIENTOS: 700, SETECIENTAS: 700, OCHOCIENTOS: 800, OCHOCIENTAS: 800,
  NOVECIENTOS: 900, NOVECIENTAS: 900,
};

const SPANISH_TENS = {
  DIEZ: 10, ONCE: 11, DOCE: 12, TRECE: 13, CATORCE: 14, QUINCE: 15,
  DIECISEIS: 16, DIECISIETE: 17, DIECIOCHO: 18, DIECINUEVE: 19,
  VEINTE: 20, VEINTIUNO: 21, VEINTIUN: 21, VEINTIDOS: 22, VEINTITRES: 23,
  VEINTICUATRO: 24, VEINTICINCO: 25, VEINTISEIS: 26, VEINTISIETE: 27,
  VEINTIOCHO: 28, VEINTINUEVE: 29,
  TREINTA: 30, CUARENTA: 40, CINCUENTA: 50, SESENTA: 60,
  SETENTA: 70, OCHENTA: 80, NOVENTA: 90,
};

const SPANISH_UNITS = {
  CERO: 0, UN: 1, UNO: 1, UNA: 1, DOS: 2, TRES: 3, CUATRO: 4,
  CINCO: 5, SEIS: 6, SIETE: 7, OCHO: 8, NUEVE: 9,
};

/**
 * Convierte la línea legal "SON: SETENTA Y OCHO CON 20/100 SOLES" en "78.20".
 */
export function parseSpanishSolesWords(rawText) {
  const normalized = String(rawText || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();

  const match = normalized.match(
    /SON[:\s]+([A-Z\s]+?)\s+CON\s+(\d{1,2})\s*\/\s*100\s*(?:SOLES|NUEVOS\s+SOLES|S\/)?/,
  );
  if (!match) return null;

  const words = match[1].replace(/\bY\b/g, ' ').trim().split(/\s+/).filter(Boolean);
  const centsPart = Number(match[2]);
  if (!Number.isFinite(centsPart) || centsPart < 0 || centsPart > 99) return null;

  let total = 0;
  let current = 0;
  let matchedAny = false;

  for (const w of words) {
    if (Object.hasOwn(SPANISH_HUNDREDS, w)) {
      current += SPANISH_HUNDREDS[w];
      matchedAny = true;
    } else if (Object.hasOwn(SPANISH_TENS, w)) {
      current += SPANISH_TENS[w];
      matchedAny = true;
    } else if (Object.hasOwn(SPANISH_UNITS, w)) {
      current += SPANISH_UNITS[w];
      matchedAny = true;
    } else if (w === 'MIL') {
      total += (current || 1) * 1000;
      current = 0;
      matchedAny = true;
    }
  }
  total += current;

  if (!matchedAny || total <= 0 || total >= 50000) return null;
  return `${total}.${String(centsPart).padStart(2, '0')}`;
}

function normalizeNumberString(numStr) {
  const raw = String(numStr || '').trim().replace(/\s+/g, '');
  let cleaned = raw;
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(raw)) {
    cleaned = raw.replace(/,/g, '');
  } else {
    cleaned = raw.replace(',', '.');
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0 || num >= 50000) return null;
  return num.toFixed(2);
}

function isLikelyTariffOrYear(matchText, fullRaw, index) {
  const after = fullRaw.slice(index + matchText.length, index + matchText.length + 4);
  // Descartar tarifas con 3-4 decimales (S/0.9040, 0.8508) o fechas (15/11/2026)
  if (/^\d{1,2}\b/.test(after) && /\.\d{2}$/.test(matchText)) return true;
  if (/^\/\d{2,4}/.test(after)) return true;
  const num = Number(matchText.replace(',', '.'));
  if (num >= 2020 && num <= 2035 && !matchText.includes('.') && !matchText.includes(',')) return true;
  return false;
}

/**
 * Parser especializado de comprobantes peruanos a partir del texto OCR.
 */
export function parsePeruvianReceipt(ocrText, meta = {}) {
  const {
    isYapeVisual = false,
    isPlinVisual = false,
    heroOcrText = '',
    giantAmount = '',
    fileName = '',
    account = 'personal',
  } = meta;

  const raw = String(ocrText || '').replace(/\r/g, '\n');
  const heroRaw = String(heroOcrText || '').replace(/\r/g, '\n');
  const combinedRaw = heroRaw ? `${heroRaw}\n${raw}` : raw;
  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  const heroLines = heroRaw.split('\n').map((l) => l.trim()).filter(Boolean);
  const lower = combinedRaw.toLowerCase();

  // 1. Clasificación del tipo de documento
  const isWater = /agua\s*potable|agua\s*y\s*desag[uü]e|alcantarillado|sedapal|emusap|sedacusco|sedapar|aporte\s*mrse|eps\b/i.test(combinedRaw);
  const isElectric = !isWater && /electro\s*sur\s*este|enel\b|luz\s*del\s*sur|hidrandina|seal\b|electrocentro|electropuno|electro\s*oriente|alumbrado\s*p[uú]blico|kw\.?h|consumo\s*facturado|else\.com\.pe/i.test(combinedRaw);
  const isYape = isYapeVisual || /yapeaste|yapeo\s+exitoso|destino:\s*yape|yapear\s+servicios|c[oó]digo\s+de\s+seguridad|datos\s+de\s+la\s+transacci[oó]n/i.test(combinedRaw);
  const isPlin = !isYape && (isPlinVisual || /plineaste|\bplin\b/i.test(combinedRaw));
  const isUtility = isWater || isElectric;

  // 2. Respaldo legal en letras ("SON: SETENTA Y OCHO CON 20/100 SOLES")
  const wordsAmount = parseSpanishSolesWords(combinedRaw);

  // 3. Recolección jerárquica de importes
  const collectedTotals = [];
  const alternativeSet = new Set();

  const pushAlt = (val) => {
    if (val && !alternativeSet.has(val)) alternativeSet.add(val);
  };

  // Regla A: Etiquetas explícitas de Total a Pagar (tolerando *****, ***, saltos de línea, T0TAL y con o sin S/)
  const totalRegexes = [
    /(?:T[O0]TAL\s+A\s+PAGAR|T[O0]TAL\s+PAGAR|IMP[O0]RTE\s+T[O0]TAL|PAGAR\s+T[O0]TAL|NET[O0]\s+A\s+PAGAR|VENTA\s+T[O0]TAL)(?:[\s:S/5$*xX•«»._-]|\n){0,45}?(\d{1,5}[.,]\d{2})\b/gi,
    /(?:^|\n)\s*T[O0]TAL(?:\s*(?:S\/|5\/|\$|SOLES))?(?:[\s:*xX•._-]){0,25}?(\d{1,5}[.,]\d{2})\b/gi,
    /(?:T[O0]TAL\s+DEL?\s+MES|T[O0]TAL\s+MES)(?:[\s:S/5$*xX•._-]){0,30}?(\d{1,5}[.,]\d{2})\b/gi,
  ];

  for (const rx of totalRegexes) {
    for (const m of raw.matchAll(rx)) {
      if (isLikelyTariffOrYear(m[1], raw, m.index ?? 0)) continue;
      const val = normalizeNumberString(m[1]);
      if (val) {
        collectedTotals.push(val);
        pushAlt(val);
      }
    }
  }

  let amountVal = '';

  if (isUtility || collectedTotals.length > 0) {
    if (wordsAmount && collectedTotals.includes(wordsAmount)) {
      amountVal = wordsAmount;
    } else if (wordsAmount && collectedTotals.length === 0) {
      amountVal = wordsAmount;
    } else if (collectedTotals.length > 0) {
      // Si el recibo repite "TOTAL A PAGAR 50.00" y "TOTAL PAGAR 50.00", priorizar el más frecuente o el último total
      const freq = new Map();
      for (const t of collectedTotals) freq.set(t, (freq.get(t) || 0) + 1);
      amountVal = [...freq.entries()].sort((a, b) => b[1] - a[1])[0][0];
    }
  }

  // Regla B: Prioridad Yape / Plin (corta antes de fecha/metadatos y prioriza el pase hero multiescala)
  if (!amountVal && (isYape || isPlin)) {
    const metadataCutoffRx = /c[oó]digo\s+de\s+seguridad|datos\s+de\s+la\s+transacci[oó]n|n[°º]?\s*de\s+celular|destino\s*:|n[°º]?\s*de\s+operaci[oó]n|compartir|ir\s+a\s+inicio|mis\s+promos|\d{1,2}\s+(?:ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)\.?\s+\d{4}/i;
    const isNoiseLine = (line) => (
      /^\d{1,2}:\d{2}/.test(line)
      || /\b(?:am|pm)\b/i.test(line)
      || /%/.test(line)
      || /\*/.test(line)
      || /\.com\b|\.pe\b/i.test(line)
      || /(?:celular|operaci[oó]n|seguridad|destino|transacci[oó]n|compartir|promos)/i.test(line)
      || /\b(?:ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)\b/i.test(line)
    );

    const extractWalletAmount = (sourceText) => {
      if (!sourceText) return '';
      const cutMatch = sourceText.match(metadataCutoffRx);
      const topSlice = cutMatch && typeof cutMatch.index === 'number'
        ? sourceText.slice(0, cutMatch.index)
        : sourceText;
      const topLines = topSlice.split('\n').map((l) => l.trim()).filter(Boolean);
      const cleanedSlice = topLines.filter((l) => !isNoiseLine(l)).join('\n');

      const afterHeader = cleanedSlice.match(
        /(?:yapeaste|yapeo\s+exitoso|plineaste|enviaste|pagaste)[!\s\n¡]*(?:[Ss5$]\s*\/\s*|[Ss][Il1]\s*)?(\d{1,3}(?:,\d{3})*(?:[.,]\d{1,2})?|\d{1,5}(?:[.,]\d{1,2})?)\b/i,
      );
      if (afterHeader && !isLikelyTariffOrYear(afterHeader[1], cleanedSlice, afterHeader.index ?? 0)) {
        const val = normalizeNumberString(afterHeader[1]);
        if (val) return val;
      }

      for (const m of cleanedSlice.matchAll(/(?:^|[\s\n])(?:[Ss5$]\s*\/\s*)(?:\n\s*)?(\d{1,3}(?:,\d{3})*(?:[.,]\d{1,2})?|\d{1,5}(?:[.,]\d{1,2})?)\b/g)) {
        const candidateStr = m[1];
        if (isLikelyTariffOrYear(candidateStr, cleanedSlice, (m.index ?? 0) + m[0].length - candidateStr.length)) continue;
        const val = normalizeNumberString(candidateStr);
        if (val) return val;
      }

      for (const line of topLines) {
        if (isNoiseLine(line)) continue;
        const standalone = line.match(/^(?:[Ss5$]\s*\/?\s*)?(\d{1,3}(?:,\d{3})*(?:[.,]\d{1,2})?|\d{1,4}(?:[.,]\d{1,2})?)$/);
        if (standalone) {
          const num = Number(standalone[1].replace(',', '.'));
          if (num >= 2020 && num <= 2035 && !standalone[1].includes('.')) continue;
          if (standalone[1].length >= 5 && !standalone[1].includes('.') && !standalone[1].includes(',')) continue;
          const val = normalizeNumberString(standalone[1]);
          if (val) return val;
        }
      }
      return '';
    };

    const cleanGiantCandidate = () => {
      const match = String(giantAmount || '').match(/(\d{1,3}(?:,\d{3})*(?:[.,]\d{1,2})?|\d{1,5}(?:[.,]\d{1,2})?)/);
      if (!match) return '';
      const rawCand = match[1];
      const num = Number(rawCand.replace(',', '.'));
      if (num >= 2020 && num <= 2035 && !rawCand.includes('.') && !rawCand.includes(',')) return '';
      if (rawCand.length >= 5 && !rawCand.includes('.') && !rawCand.includes(',')) return '';
      return normalizeNumberString(rawCand) || '';
    };

    amountVal = cleanGiantCandidate() || extractWalletAmount(heroRaw) || extractWalletAmount(raw);
  }

  // Regla C: Boletas / Tickets generales (descartando alícuotas, FOSE, MRSE, IGV, redondeo, vuelto y unitarios)
  if (!amountVal && !isYape && !isPlin) {
    for (const line of lines) {
      if (/al[ií]cuota|fose|mrse|redondeo|unitario|kw\.?h|igv|sub\s*total|anterior|vuelto|efectivo|tarjeta/i.test(line)) continue;
      for (const m of line.matchAll(/(?:[Ss5]\/|\$)\s*(\d{1,5}(?:[.,]\d{1,2})?)\b/g)) {
        if (/\.\d{3,}/.test(line.slice(m.index ?? 0, (m.index ?? 0) + m[0].length + 3))) continue;
        const val = normalizeNumberString(m[1]);
        if (val) {
          pushAlt(val);
          if (!amountVal) amountVal = val;
        }
      }
    }
  }

  if (!amountVal && wordsAmount) {
    amountVal = wordsAmount;
  }

  // Regla D: Último recurso si no hubo S/ legible (desactivada para Yape/Plin para nunca tomar horas ni códigos)
  if (!amountVal && !isYape && !isPlin) {
    const closingCandidates = [];
    for (const line of lines) {
      if (/al[ií]cuota|fose|mrse|redondeo|unitario|kw\.?h|igv|sub\s*total|anterior|vuelto|fecha|hora|ruc/i.test(line)) continue;
      for (const m of line.matchAll(/\b(\d{1,4}[.,]\d{2})\b/g)) {
        if (isLikelyTariffOrYear(m[1], line, m.index ?? 0)) continue;
        const val = normalizeNumberString(m[1]);
        if (val) closingCandidates.push(val);
      }
    }
    if (closingCandidates.length > 0) {
      amountVal = closingCandidates[closingCandidates.length - 1];
    }
  }

  // Recolectar hasta 3 montos alternativos útiles para el usuario
  for (const line of lines) {
    if (/al[ií]cuota|kw\.?h|unitario/i.test(line)) continue;
    for (const m of line.matchAll(/\b(\d{1,4}[.,]\d{2})\b/g)) {
      if (isLikelyTariffOrYear(m[1], line, m.index ?? 0)) continue;
      const val = normalizeNumberString(m[1]);
      if (val && val !== amountVal && alternativeSet.size < 4) pushAlt(val);
    }
  }

  const alternativeAmounts = [...alternativeSet].filter((v) => v !== amountVal).slice(0, 3);

  // 4. Extracción de proveedor / destinatario, concepto, categoría y metadatos
  const supplyMatch = raw.match(/(?:suministro|nro\.?\s*de\s*cliente|recibo\s*nro\.?|n°\s*de\s*recibo)[:\s]*([A-Z0-9-]{4,16})/i);
  const supplyCode = supplyMatch ? supplyMatch[1].trim() : '';
  const rucMatch = raw.match(/RUC[:\s]*(\d{11})/i);
  const rucCode = rucMatch ? rucMatch[1] : '';
  const opMatch = raw.match(/operaci[oó]n[:\s]*(\d{5,12})/i) || raw.match(/\b(0\d{6,8})\b/);
  const opCode = opMatch ? opMatch[1] : '';

  let merchant = '';
  if (isElectric) {
    if (/electro\s*sur\s*este|else\.com\.pe/i.test(raw)) merchant = 'Electro Sur Este';
    else if (/luz\s*del\s*sur/i.test(raw)) merchant = 'Luz del Sur';
    else if (/\benel\b/i.test(raw)) merchant = 'Enel Perú';
    else if (/hidrandina/i.test(raw)) merchant = 'Hidrandina';
    else if (/\bseal\b/i.test(raw)) merchant = 'SEAL';
    else if (/electrocentro/i.test(raw)) merchant = 'Electrocentro';
    else merchant = 'Energía Eléctrica';
  } else if (isWater) {
    if (/sedapal/i.test(raw)) merchant = 'Sedapal';
    else if (/emusap/i.test(raw)) merchant = 'EMUSAP';
    else if (/sedacusco/i.test(raw)) merchant = 'Sedacusco';
    else if (/chachapoyas/i.test(raw)) merchant = 'Agua Potable Chachapoyas';
    else merchant = 'Agua Potable y Alcantarillado';
  } else {
    const merchantPool = (isYape || isPlin) && heroLines.length > 0 ? [...heroLines, ...lines] : lines;
    for (const line of merchantPool) {
      if (/yapeaste|yapeo|plineaste|destino|celular|operaci[oó]n|yapear|servicios|agua|luz|tel[eé]fono|c[oó]digo\s+de\s+seguridad|datos\s+de\s+la\s+transacci[oó]n|mostrar\s+detalle|compartir|ir\s+a\s+inicio|mis\s+promos/i.test(line)) continue;
      if (/^[*•\d\s.,:/-]+$/.test(line) || /^[Ss5$]\/?\s*\d+/.test(line)) continue;
      if (/\d{1,2}\s+(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)/i.test(line)) continue;
      if (/^\d{1,2}:\d{2}/.test(line) || /\b(?:am|pm)\b/i.test(line)) continue;
      if (/[A-Za-zÁÉÍÓÚÑáéíóúñ]{3,}/.test(line) && line.length >= 4 && line.length <= 50) {
        merchant = line.replace(/[^A-Za-z0-9ÁÉÍÓÚÑáéíóúñ .&-]/g, '').trim();
        if (merchant.length >= 4) break;
      }
    }
  }

  let categoryVal = account === 'profesional' ? 'Servicios' : 'Compras';
  let kindVal = 'gasto';
  const fullContext = `${lower} ${merchant.toLowerCase()}`;

  if (isUtility) {
    categoryVal = 'Servicios';
  } else if (/dota|game|steam|juego|spotify|netflix|cine|entretenimiento/.test(fullContext)) {
    categoryVal = 'Entretenimiento';
  } else if (/wong|metro|plaza vea|tottus|mercado|restaurante|poller[ií]a|almuerzo|comida|men[uú]|caf[eé]|bodega/.test(fullContext)) {
    categoryVal = 'Alimentación';
  } else if (/farmacia|inkafarma|mifarma|cl[ií]nica|salud|botica|m[eé]dico/.test(fullContext)) {
    categoryVal = 'Salud';
  } else if (/taxi|uber|indriver|cabify|pasaje|grifo|movilidad|transporte/.test(fullContext)) {
    categoryVal = 'Transporte';
  } else if (/luz|agua|enel|sedapal|movistar|claro|entel|internet|hosting|cloud|servidor|servicio/.test(fullContext)) {
    categoryVal = 'Servicios';
  } else if (/honorario|sunat/.test(fullContext)) {
    kindVal = account === 'profesional' ? 'ingreso' : 'gasto';
    categoryVal = account === 'profesional' ? 'Honorarios' : 'Servicios';
  }

  let conceptVal = '';
  if (isElectric) {
    conceptVal = `Recibo de Luz · ${merchant}`;
  } else if (isWater) {
    conceptVal = `Recibo de Agua · ${merchant}`;
  } else if (isYape) {
    conceptVal = merchant ? `Yape a ${merchant}` : 'Pago por Yape escaneado';
  } else if (isPlin) {
    conceptVal = merchant ? `Plin a ${merchant}` : 'Pago por Plin escaneado';
  } else {
    conceptVal = merchant ? `Comprobante · ${merchant}` : 'Boleta de compra escaneada';
  }
  conceptVal = conceptVal.slice(0, 80);

  const noteParts = [
    isElectric
      ? 'Recibo de luz escaneado por OCR'
      : isWater
        ? 'Recibo de agua escaneado por OCR'
        : isYape
          ? 'Comprobante Yape escaneado por OCR'
          : isPlin
            ? 'Comprobante Plin escaneado por OCR'
            : `Recibo escaneado (${fileName})`,
    merchant ? `Entidad/Destino: ${merchant}` : '',
    supplyCode ? `Suministro/Recibo: ${supplyCode}` : '',
    rucCode ? `RUC: ${rucCode}` : '',
    opCode ? `N° operación: ${opCode}` : '',
    `Importe: ${amountVal ? 'S/ ' + amountVal : 'Por confirmar'}`,
  ].filter(Boolean);

  return {
    kind: kindVal,
    amount: amountVal,
    concept: conceptVal,
    category: categoryVal,
    note: noteParts.join(' · '),
    alternativeAmounts,
    docType: isElectric ? 'luz' : isWater ? 'agua' : isYape ? 'yape' : isPlin ? 'plin' : 'boleta',
  };
}

let tesseractPromise = null;
let workerPromise = null;
let workerQueue = Promise.resolve();
let activeProgressCb = null;

function loadTesseract() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Sin entorno navegador'));
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!tesseractPromise) {
    tesseractPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      script.onload = () => resolve(window.Tesseract);
      script.onerror = () => {
        tesseractPromise = null;
        reject(new Error('No se pudo cargar Tesseract OCR'));
      };
      document.head.appendChild(script);
    });
  }
  return tesseractPromise;
}

async function getTesseractWorker() {
  const Tesseract = await loadTesseract();
  if (typeof Tesseract.createWorker !== 'function') return null;
  if (!workerPromise) {
    workerPromise = Tesseract.createWorker('spa', 1, {
      logger: (info) => {
        if (info?.status === 'recognizing text' && typeof activeProgressCb === 'function') {
          activeProgressCb(Math.round((info.progress || 0) * 100));
        }
      },
    }).catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

function runWithWorker(params, targetCanvas, onProgress) {
  const task = workerQueue.then(async () => {
    activeProgressCb = typeof onProgress === 'function' ? onProgress : null;
    try {
      const worker = await getTesseractWorker();
      if (worker) {
        if (params && typeof worker.setParameters === 'function') {
          await worker.setParameters(params);
        }
        const res = await worker.recognize(targetCanvas);
        return res?.data?.text || '';
      }
      const Tesseract = await loadTesseract();
      const res = await Tesseract.recognize(targetCanvas, 'spa', {
        logger: (info) => {
          if (info?.status === 'recognizing text' && typeof onProgress === 'function') {
            onProgress(Math.round((info.progress || 0) * 100));
          }
        },
      });
      return res?.data?.text || '';
    } finally {
      activeProgressCb = null;
    }
  });
  workerQueue = task.catch(() => {});
  return task;
}

async function decodeImageToSource(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close?.(),
      };
    } catch {
      // Fallback a Image()
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Formato de imagen no soportado'));
      el.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function detectDigitalWalletColors(pixels, w, h) {
  let purpleHits = 0;
  let plinHits = 0;
  const totalPixels = w * h;
  const step = Math.max(1, Math.floor(totalPixels / 18000));
  for (let p = 0; p < totalPixels; p += step) {
    const i = p * 4;
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    if (r > g + 35 && b > g + 45 && b > 85) purpleHits++;
    if (r < 65 && g > 140 && b > 175) plinHits++;
  }
  const isYapeVisual = purpleHits > 28;
  const isPlinVisual = !isYapeVisual && plinHits > 28;
  return { isYapeVisual, isPlinVisual };
}

function findWhiteCardRect(pixels, w, h) {
  const xStart = Math.floor(w * 0.2);
  const xEnd = Math.floor(w * 0.8);
  const xStep = Math.max(2, Math.floor((xEnd - xStart) / 48));
  let firstCardRow = -1;
  let lastCardRow = -1;

  for (let y = Math.floor(h * 0.04); y < Math.floor(h * 0.96); y += 2) {
    let whiteCount = 0;
    let sampled = 0;
    for (let x = xStart; x < xEnd; x += xStep) {
      const idx = (y * w + x) * 4;
      if (pixels[idx] > 228 && pixels[idx + 1] > 228 && pixels[idx + 2] > 228) whiteCount++;
      sampled++;
    }
    if (sampled > 0 && whiteCount / sampled >= 0.55) {
      if (firstCardRow === -1) firstCardRow = y;
      lastCardRow = y;
    }
  }

  const rawTop = firstCardRow !== -1 && lastCardRow - firstCardRow > h * 0.22
    ? firstCardRow
    : Math.round(h * 0.14);
  const rawBottom = firstCardRow !== -1 && lastCardRow - firstCardRow > h * 0.22
    ? lastCardRow
    : Math.round(h * 0.82);

  // Detectar límites horizontales [left, right] dentro de la tarjeta blanca
  const midYStart = rawTop + Math.round((rawBottom - rawTop) * 0.15);
  const midYEnd = rawTop + Math.round((rawBottom - rawTop) * 0.85);
  const yStep = Math.max(2, Math.floor((midYEnd - midYStart) / 40));
  let firstCardCol = -1;
  let lastCardCol = -1;

  for (let x = 0; x < w; x += 2) {
    let whiteCount = 0;
    let sampled = 0;
    for (let y = midYStart; y < midYEnd; y += yStep) {
      const idx = (y * w + x) * 4;
      if (pixels[idx] > 228 && pixels[idx + 1] > 228 && pixels[idx + 2] > 228) whiteCount++;
      sampled++;
    }
    if (sampled > 0 && whiteCount / sampled >= 0.55) {
      if (firstCardCol === -1) firstCardCol = x;
      lastCardCol = x;
    }
  }

  const rawLeft = firstCardCol !== -1 && lastCardCol - firstCardCol > w * 0.45 ? firstCardCol : Math.round(w * 0.11);
  const rawRight = firstCardCol !== -1 && lastCardCol - firstCardCol > w * 0.45 ? lastCardCol : Math.round(w * 0.89);

  // Aplicar margen interior de 3% para excluir bordes dentados y fondo morado exterior
  const cardW = rawRight - rawLeft;
  const cardH = rawBottom - rawTop;
  const insetX = Math.round(cardW * 0.03);
  const insetY = Math.round(cardH * 0.03);

  return {
    left: Math.max(0, rawLeft + insetX),
    top: Math.max(0, rawTop + insetY),
    width: Math.max(1, cardW - insetX * 2),
    height: Math.max(1, cardH - insetY * 2),
  };
}

/**
 * Aisla geométricamente las bandas de texto más altas en el 65% superior de la tarjeta blanca
 * (ej. el monto gigante "15" o "12" de Yape), descartando el superíndice S/ y normalizando a 56px de alto.
 */
function extractGiantAmountCanvases(rawCardCanvas) {
  const cw = rawCardCanvas.width;
  const ch = Math.max(1, Math.round(rawCardCanvas.height * 0.65));
  const ctx = rawCardCanvas.getContext('2d', { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, cw, ch);
  const pixels = imgData.data;

  const rowHits = new Uint32Array(ch);
  const isDarkInk = new Uint8Array(cw * ch);

  for (let y = 0; y < ch; y++) {
    let count = 0;
    for (let x = 0; x < cw; x++) {
      const idx = (y * cw + x) * 4;
      const lum = 0.299 * pixels[idx] + 0.587 * pixels[idx + 1] + 0.114 * pixels[idx + 2];
      // Tinta oscura (números morados oscuros o negros): excluye naturalmente el S/ lila pálido (lum ~183)
      if (lum < 148) {
        isDarkInk[y * cw + x] = 1;
        count++;
      }
    }
    rowHits[y] = count;
  }

  const minBandHeight = Math.max(24, Math.round(rawCardCanvas.height * 0.045));
  const bands = [];
  let yStart = -1;
  let gap = 0;

  for (let y = 0; y < ch; y++) {
    if (rowHits[y] >= 4) {
      if (yStart === -1) yStart = y;
      gap = 0;
    } else if (yStart !== -1) {
      gap++;
      if (gap > 6) {
        const yEnd = y - gap;
        if (yEnd - yStart + 1 >= minBandHeight) {
          bands.push({ yStart, yEnd, height: yEnd - yStart + 1 });
        }
        yStart = -1;
        gap = 0;
      }
    }
  }
  if (yStart !== -1) {
    const yEnd = ch - 1;
    if (yEnd - yStart + 1 >= minBandHeight) {
      bands.push({ yStart, yEnd, height: yEnd - yStart + 1 });
    }
  }

  bands.sort((a, b) => b.height - a.height);
  const topBands = bands.slice(0, 2);
  const outCanvases = [];

  for (const band of topBands) {
    const bh = band.height;
    const colTop = new Int32Array(cw).fill(-1);
    const colBottom = new Int32Array(cw).fill(-1);

    for (let x = 0; x < cw; x++) {
      for (let y = band.yStart; y <= band.yEnd; y++) {
        if (isDarkInk[y * cw + x]) {
          if (colTop[x] === -1) colTop[x] = y - band.yStart;
          colBottom[x] = y - band.yStart;
        }
      }
    }

    // Agrupar sub-bloques horizontales (p. ej. [S/] [1] [5])
    const subBlocks = [];
    let bxStart = -1;
    let bGap = 0;
    for (let x = 0; x < cw; x++) {
      if (colTop[x] !== -1) {
        if (bxStart === -1) bxStart = x;
        bGap = 0;
      } else if (bxStart !== -1) {
        bGap++;
        if (bGap > 4) {
          subBlocks.push({ xStart: bxStart, xEnd: x - bGap });
          bxStart = -1;
          bGap = 0;
        }
      }
    }
    if (bxStart !== -1) subBlocks.push({ xStart: bxStart, xEnd: cw - 1 });
    if (subBlocks.length === 0) continue;

    // Descartar sub-bloque inicial a la izquierda si termina por encima del 72% de la altura (superíndice S/)
    let firstValidIdx = 0;
    while (firstValidIdx < subBlocks.length - 1) {
      const blk = subBlocks[firstValidIdx];
      let maxB = 0;
      for (let x = blk.xStart; x <= blk.xEnd; x++) {
        if (colBottom[x] > maxB) maxB = colBottom[x];
      }
      if (maxB < bh * 0.72) firstValidIdx++;
      else break;
    }

    const xMin = subBlocks[firstValidIdx].xStart;
    const xMax = subBlocks[subBlocks.length - 1].xEnd;
    const boxW = Math.max(1, xMax - xMin + 1);

    // Renderizar en tinta negra nítida sobre blanco puro escalado a 56px de alto con 28px de margen
    const rawPatch = document.createElement('canvas');
    rawPatch.width = boxW;
    rawPatch.height = bh;
    const pCtx = rawPatch.getContext('2d');
    const patchData = pCtx.createImageData(boxW, bh);
    for (let py = 0; py < bh; py++) {
      for (let px = 0; px < boxW; px++) {
        const dark = isDarkInk[(band.yStart + py) * cw + (xMin + px)];
        const val = dark ? 16 : 255;
        const pIdx = (py * boxW + px) * 4;
        patchData.data[pIdx] = val;
        patchData.data[pIdx + 1] = val;
        patchData.data[pIdx + 2] = val;
        patchData.data[pIdx + 3] = 255;
      }
    }
    pCtx.putImageData(patchData, 0, 0);

    const targetH = 56;
    const targetW = Math.max(1, Math.round((boxW * targetH) / bh));
    const pad = 28;
    const clean = document.createElement('canvas');
    clean.width = targetW + pad * 2;
    clean.height = targetH + pad * 2;
    const cCtx = clean.getContext('2d');
    cCtx.fillStyle = '#ffffff';
    cCtx.fillRect(0, 0, clean.width, clean.height);
    cCtx.drawImage(rawPatch, 0, 0, boxW, bh, pad, pad, targetW, targetH);
    outCanvases.push(clean);
  }

  return outCanvases;
}

function enhanceYapeInk(pixels) {
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const isLilacOrPurpleInk = Math.max(r, b) - g > 12 && b > g + 12 && lum < 236;

    let val;
    if (isLilacOrPurpleInk) {
      val = lum > 175 ? 45 : 0;
    } else if (lum < 155) {
      val = Math.max(0, Math.round(lum * 0.72));
    } else if (lum > 215) {
      val = 255;
    } else {
      val = Math.round(((lum - 155) / 60) * 255);
    }

    pixels[i] = val;
    pixels[i + 1] = val;
    pixels[i + 2] = val;
  }
}

function createYapeHeroCanvas(cardCanvas) {
  const srcW = cardCanvas.width;
  const srcH = Math.max(1, Math.round(cardCanvas.height * 0.55));
  const w1 = 520;
  const h1 = Math.max(1, Math.round((srcH * w1) / Math.max(1, srcW)));
  const w2 = 250;
  const h2 = Math.max(1, Math.round((srcH * w2) / Math.max(1, srcW)));
  const pad = 24;

  const hero = document.createElement('canvas');
  hero.width = w1 + pad * 2;
  hero.height = h1 + h2 + pad * 3;
  const hCtx = hero.getContext('2d');
  hCtx.fillStyle = '#ffffff';
  hCtx.fillRect(0, 0, hero.width, hero.height);
  hCtx.drawImage(cardCanvas, 0, 0, srcW, srcH, pad, pad, w1, h1);
  hCtx.drawImage(cardCanvas, 0, 0, srcW, srcH, pad, h1 + pad * 2, w2, h2);
  return hero;
}

/**
 * Preprocesa la imagen en un canvas offscreen de alta resolución (1600px+ lado mayor)
 * aplicando recorte exacto de tarjeta y aislamiento geométrico de monto gigante para Yape/Plin.
 */
async function preprocessReceiptImage(file) {
  const decoded = await decodeImageToSource(file);
  try {
    const maxDim = Math.max(decoded.width, decoded.height);
    const targetMax = maxDim < 1400 ? 1600 : Math.min(2200, maxDim);
    const scale = targetMax / Math.max(1, maxDim);
    const w = Math.max(1, Math.round(decoded.width * scale));
    const h = Math.max(1, Math.round(decoded.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(decoded.source, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const pixels = imgData.data;

    const { isYapeVisual, isPlinVisual } = detectDigitalWalletColors(pixels, w, h);
    const cardRect = (isYapeVisual || isPlinVisual)
      ? findWhiteCardRect(pixels, w, h)
      : null;

    let rawCardCanvas = null;
    let giantCanvases = [];
    if (cardRect) {
      rawCardCanvas = document.createElement('canvas');
      rawCardCanvas.width = cardRect.width;
      rawCardCanvas.height = cardRect.height;
      rawCardCanvas.getContext('2d').drawImage(
        canvas,
        cardRect.left, cardRect.top, cardRect.width, cardRect.height,
        0, 0, cardRect.width, cardRect.height,
      );
      giantCanvases = extractGiantAmountCanvases(rawCardCanvas);
    }

    if (isYapeVisual || isPlinVisual) {
      enhanceYapeInk(pixels);
    } else {
      const grid = 16;
      const blockMax = new Float32Array(grid * grid);
      const blockMin = new Float32Array(grid * grid).fill(255);
      const lumBuf = new Float32Array(w * h);

      for (let y = 0; y < h; y++) {
        const gy = Math.min(grid - 1, Math.floor((y * grid) / h));
        for (let x = 0; x < w; x++) {
          const idx = (y * w + x) * 4;
          const lum = 0.299 * pixels[idx] + 0.587 * pixels[idx + 1] + 0.114 * pixels[idx + 2];
          lumBuf[y * w + x] = lum;
          const gx = Math.min(grid - 1, Math.floor((x * grid) / w));
          const bIdx = gy * grid + gx;
          if (lum > blockMax[bIdx]) blockMax[bIdx] = lum;
          if (lum < blockMin[bIdx]) blockMin[bIdx] = lum;
        }
      }

      for (let y = 0; y < h; y++) {
        const gy = Math.min(grid - 1, Math.floor((y * grid) / h));
        for (let x = 0; x < w; x++) {
          const gx = Math.min(grid - 1, Math.floor((x * grid) / w));
          const bIdx = gy * grid + gx;
          const localMin = blockMin[bIdx];
          const localMax = blockMax[bIdx];
          const localRange = Math.max(36, localMax - localMin);
          let norm = ((lumBuf[y * w + x] - localMin) / localRange) * 255;
          norm = norm < 135 ? norm * 0.82 : Math.min(255, norm * 1.08 + 10);
          const val = Math.max(0, Math.min(255, Math.round(norm)));
          const idx = (y * w + x) * 4;
          pixels[idx] = val;
          pixels[idx + 1] = val;
          pixels[idx + 2] = val;
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);

    let cropCanvas = null;
    let heroCanvas = null;
    if (cardRect) {
      cropCanvas = document.createElement('canvas');
      cropCanvas.width = cardRect.width;
      cropCanvas.height = cardRect.height;
      cropCanvas.getContext('2d').drawImage(
        canvas,
        cardRect.left, cardRect.top, cardRect.width, cardRect.height,
        0, 0, cardRect.width, cardRect.height,
      );
      heroCanvas = createYapeHeroCanvas(cropCanvas);
    }

    return { canvas, cropCanvas, heroCanvas, giantCanvases, isYapeVisual, isPlinVisual };
  } finally {
    decoded.cleanup();
  }
}

/**
 * Escanea un archivo de recibo usando Tesseract.js v5 Worker con PSM y whitelist optimizados.
 */
export async function scanReceiptFile(file, options = {}) {
  const { account = 'personal', onProgress } = options;
  const { canvas, cropCanvas, heroCanvas, giantCanvases, isYapeVisual, isPlinVisual } = await preprocessReceiptImage(file);

  let ocrText = '';
  let heroOcrText = '';
  let giantAmount = '';

  try {
    const targetCanvas = cropCanvas || canvas;

    // 1. Pase completo de tarjeta/recibo con PSM 6 (o PSM 3 en boletas generales)
    ocrText = await runWithWorker(
      {
        tessedit_pageseg_mode: (isYapeVisual || isPlinVisual) ? '6' : '3',
        tessedit_char_whitelist: '',
      },
      targetCanvas,
      onProgress,
    );

    // 2. Pase aislado de dígitos gigantes (PSM 7 + whitelist numérica) para Yape/Plin
    for (const gCanvas of giantCanvases) {
      const gText = await runWithWorker(
        {
          tessedit_pageseg_mode: '7',
          tessedit_char_whitelist: '0123456789.,',
        },
        gCanvas,
      );
      const cleaned = gText.trim();
      if (/^\d{1,3}(?:,\d{3})*(?:[.,]\d{1,2})?$|^\d{1,4}(?:[.,]\d{1,2})?$/.test(cleaned)) {
        const num = Number(cleaned.replace(',', '.'));
        if (Number.isFinite(num) && num > 0 && num < 50000 && !(num >= 2020 && num <= 2035 && !cleaned.includes('.'))) {
          giantAmount = cleaned;
          break;
        }
      }
    }

    // 3. Pase hero multiescala de respaldo si no hubo giantAmount claro
    const looksLikeWalletText = /yape|plin|c[oó]digo\s+de\s+seguridad|destino\s*:/i.test(ocrText);
    const activeHeroCanvas = !giantAmount
      ? (heroCanvas || (looksLikeWalletText ? createYapeHeroCanvas(targetCanvas) : null))
      : null;

    if (activeHeroCanvas) {
      heroOcrText = await runWithWorker(
        {
          tessedit_pageseg_mode: '6',
          tessedit_char_whitelist: '',
        },
        activeHeroCanvas,
      );
    }

    // 4. Respaldo sobre imagen completa si el recorte devolvió muy poco texto
    if (cropCanvas && ocrText.trim().length < 15) {
      const fallbackText = await runWithWorker(
        {
          tessedit_pageseg_mode: '3',
          tessedit_char_whitelist: '',
        },
        canvas,
      );
      if (fallbackText.trim().length > ocrText.trim().length) ocrText = fallbackText;
    }
  } catch {
    ocrText = '';
  }

  return parsePeruvianReceipt(ocrText, {
    isYapeVisual,
    isPlinVisual,
    heroOcrText,
    giantAmount,
    fileName: file.name || '',
    account,
  });
}
