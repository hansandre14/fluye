import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePeruvianReceipt, parseSpanishSolesWords } from '../src/lib/receiptOcr.js';

test('Recibo de Agua (Chachapoyas): prioriza TOTAL A PAGAR S/ *****50.00 sobre MRSE 0.90 y Agua Potable 32.96', () => {
  const ocrAgua = `
    FACTURACION
    Agua Potable                 32.96
    Desague                      14.40
    Cargo Fijo                    2.60
    Redondeo Anterior             0.04
    Total Mes S/                 50.00
    TOTAL A PAGAR   S/   *****50.00
    FECHA DE EMISION: 30/09/2026
    - Aporte MRSE(1.8 %) S/: 0.90
    FACTURACION : SETIEMBRE - 2026
    N° DE RECIBO : 0001 - 2414788
    TOTAL PAGAR S/ *****50.00
    RUC: 20223938478
    Chachapoyas Jr. Sociego 397 Barrio La Laguna
  `;

  const res = parsePeruvianReceipt(ocrAgua, { fileName: 'recibo_agua.jpg' });
  assert.equal(res.docType, 'agua');
  assert.equal(res.amount, '50.00');
  assert.equal(res.category, 'Servicios');
  assert.match(res.concept, /Agua/i);
  assert.match(res.note, /20223938478/);
});

test('Recibo de Luz (Electro Sur Este): prioriza TOTAL A PAGAR ***78.20 y SON SETENTA Y OCHO CON 20/100 SOLES sobre S/0.9040 y FOSE 13.73', () => {
  const ocrLuz = `
    Electro Sur Este
    www.else.com.pe | RUC: 20116544289
    RECIBO Nro. S203 - 362328
    ALUMBRADO PUBLICO (Alicuota AP: S/0.9040)   31.64
    CARGO FIJO AJUSTADO                          4.28
    ENERGIA AJUSTADA                           360.74
    SUBTOTAL                                   398.04
    IGV 18%                                     71.65
    Afecto a Recargo Ley 31429 FOSE, Monto S/   13.73
    TOTAL MES                                   78.20
    TOTAL A PAGAR S/
    ***78.20
    SON: SETENTA Y OCHO CON 20/100 SOLES
    TOTAL S/ ****78.20
  `;

  assert.equal(parseSpanishSolesWords(ocrLuz), '78.20');
  const res = parsePeruvianReceipt(ocrLuz, { fileName: 'recibo_luz.webp' });
  assert.equal(res.docType, 'luz');
  assert.equal(res.amount, '78.20');
  assert.equal(res.category, 'Servicios');
  assert.match(res.concept, /Electro Sur Este/);
});

test('Captura de Yape con ruido de reloj, batería y S/ leído como 5/ o en línea aparte', () => {
  const ocrYape = `
    7:51  66%
    ¡Yapeaste!
    5/ 15
    Gior Dota Store Sac
    22 nov. 2023 - 07:51 pm
    Destino: Yape
    N° de operación: 07756196
  `;

  const res = parsePeruvianReceipt(ocrYape, { isYapeVisual: true, fileName: 'Screenshot_20231122.jpg' });
  assert.equal(res.docType, 'yape');
  assert.equal(res.amount, '15.00');
  assert.equal(res.concept, 'Yape a Gior Dota Store Sac');
  assert.equal(res.category, 'Entretenimiento');
  assert.match(res.note, /07756196/);
});

test('Captura de Yape con monto decimal sin símbolo S/ legible y código de seguridad', () => {
  const ocrYape2 = `
    ¡Yapeaste!
    35.50
    Restaurante El Buen Sabor
    01 dic. 2026 - 01:15 pm
    Código de seguridad: 482
    N° de operación: 11223344
  `;

  const res = parsePeruvianReceipt(ocrYape2, { isYapeVisual: true, fileName: 'yape_almuerzo.avif' });
  assert.equal(res.docType, 'yape');
  assert.equal(res.amount, '35.50');
  assert.equal(res.concept, 'Yape a Restaurante El Buen Sabor');
  assert.equal(res.category, 'Alimentación');
});

test('Texto ilegible o sin importes devuelve monto vacío (nunca inventa S/ 50.00)', () => {
  const res = parsePeruvianReceipt('Imagen borrosa sin datos numéricos', { fileName: 'camara.jpg' });
  assert.equal(res.amount, '');
});

test('Boleta con TOTAL sin símbolo S/ extrae el importe exacto', () => {
  const ocrBoleta = `
    BOTICA SALUD PERU
    SUBTOTAL 80.17
    IGV 14.43
    TOTAL: 94.60
  `;
  const res = parsePeruvianReceipt(ocrBoleta, { fileName: 'boleta.jpg' });
  assert.equal(res.amount, '94.60');
  assert.equal(res.category, 'Salud');
});

test('Captura real de Yape S/ 12 (con heroOcrText multiescala) extrae 12.00 e ignora 77207, 444, 24 y 03:58', () => {
  const ocrMain = `
    3:58 85%
    ¡Yapeaste!
    Gior Dota Store Sac
    24 ago. 2023 - 03:58 pm
    77207 giordota.com
    N° de celular: *** *** 444
    Destino: Yape
    N° de operación: 04243840
  `;
  const heroOcrText = `
    ¡Yapeaste!
    S/ 12
    Gior Dota Store Sac
  `;
  const res = parsePeruvianReceipt(ocrMain, {
    isYapeVisual: true,
    heroOcrText,
    fileName: 'yape_12.jpg',
  });
  assert.equal(res.docType, 'yape');
  assert.equal(res.amount, '12.00');
  assert.equal(res.concept, 'Yape a Gior Dota Store Sac');
  assert.equal(res.category, 'Entretenimiento');
});

test('Yape formato nuevo (no contacto) ignora código de seguridad y extrae monto real', () => {
  const ocrNuevo = `
    ¡Yapeaste!
    28.50
    Bodega San Martin
    29 nov. 2026 - 10:15 am
    CÓDIGO DE SEGURIDAD 4 8 2
    DATOS DE LA TRANSACCIÓN
    N° de operación: 09182736
  `;
  const res = parsePeruvianReceipt(ocrNuevo, {
    isYapeVisual: true,
    fileName: 'yape_nuevo.avif',
  });
  assert.equal(res.docType, 'yape');
  assert.equal(res.amount, '28.50');
  assert.equal(res.concept, 'Yape a Bodega San Martin');
});

test('Aislador geométrico giantAmount S/ 15 sobre Gior Dota Store Sac (07756196) extrae 15.00', () => {
  const ocrCard = `
    ¡Yapeaste!
    Gior Dota Store Sac
    N° de operación: 07756196
  `;
  const res = parsePeruvianReceipt(ocrCard, {
    isYapeVisual: true,
    giantAmount: '15',
    fileName: 'yape_15.png',
  });
  assert.equal(res.docType, 'yape');
  assert.equal(res.amount, '15.00');
  assert.equal(res.concept, 'Yape a Gior Dota Store Sac');
  assert.equal(res.category, 'Entretenimiento');
  assert.match(res.note, /07756196/);
});
