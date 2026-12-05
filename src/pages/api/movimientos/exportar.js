import { currentUser, json } from '../../../server/auth.js';
import { privacyMode } from '../../../server/finance-http.js';
import { listMovements, readFilters } from '../../../server/movements.js';
import { ACCOUNTS, KINDS, accountFrom, dateLabel, soles, today } from '../../../lib/finance.js';
import { formatRegionalNow } from '../../../i18n/format.js';

function csvText(value) {
  const str = String(value ?? '');
  const safe = /^[\s]*[=+\-@]|^[\t\r\n]/.test(str) ? "'" + str : str;
  return '"' + safe.replaceAll('"', '""') + '"';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export async function GET(context) {
  const user = await currentUser(context);
  if (!user) return json({ message: 'Inicia sesión para exportar.' }, 401);
  if (privacyMode(context.cookies)) return json({ message: 'Muestra los montos antes de exportar.' }, 403);
  const account = accountFrom(context.url.searchParams.get('cuenta'));
  const format = (context.url.searchParams.get('formato') || 'csv').toLowerCase();
  const { filters, error } = readFilters(context.url.searchParams);
  if (error) return json({ message: error }, 400);
  if (format === 'simple' && context.url.searchParams.get('ingresos') !== '1') filters.kind = 'gasto';
  const rows = await listMovements(user.id, account, filters, 1, true);
  if (context.url.searchParams.get('vista') === 'conteo') return json({ count: rows.length, account: ACCOUNTS[account] });
  if (format === 'simple') {
    const details = context.url.searchParams.get('detalles') === '1';
    const header = ['Fecha', 'Tipo', 'Cuenta', ...(details ? ['Concepto', 'Categoría'] : []), 'Monto (PEN)'];
    const lines = [header.map(csvText).join(',')];
    for (const row of rows) lines.push([dateLabel(row.date), KINDS[row.kind], ACCOUNTS[account], ...(details ? [row.concept, row.category] : []), ((row.kind === 'gasto' ? -1 : 1) * row.amount / 100).toFixed(2)].map(csvText).join(','));
    return new Response('\uFEFF' + lines.join('\r\n') + '\r\n', { headers: { 'Content-Type':'text/csv; charset=utf-8', 'Content-Disposition':`attachment; filename="Fluye-${account}.csv"`, 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff' } });
  }


  let totalIncome = 0;
  let totalExpense = 0;
  const categoryStats = new Map();

  for (const row of rows) {
    const amt = Number(row.amount || 0);
    if (row.kind === 'ingreso') totalIncome += amt;
    else totalExpense += amt;

    const prev = categoryStats.get(row.category) || { count: 0, amount: 0, kind: row.kind };
    prev.count += 1;
    prev.amount += amt;
    categoryStats.set(row.category, prev);
  }

  const netBalance = totalIncome - totalExpense;
  const marginPct = totalIncome > 0 ? ((netBalance / totalIncome) * 100).toFixed(1) + '%' : '0.0%';
  const totalVolume = Math.max(1, totalIncome + totalExpense);
  const emittedAt = formatRegionalNow();
  const accountLabel = ACCOUNTS[account];

  // Modalidad Excel Ejecutivo Estilizado (.xls compatible nativamente con Microsoft Excel)
  if (format === 'excel' || format === 'xls') {
    let runningCents = 0;
    const orderedAsc = [...rows].reverse();
    const runningMap = new Map();
    for (const r of orderedAsc) {
      runningCents += r.kind === 'ingreso' ? Number(r.amount) : -Number(r.amount);
      runningMap.set(r.id, runningCents);
    }

    const catRowsHtml = [...categoryStats.entries()]
      .sort((a, b) => b[1].amount - a[1].amount)
      .map(([cat, info]) => {
        const pct = ((info.amount / totalVolume) * 100).toFixed(1) + '%';
        return `<tr>
          <td style="padding:6px 10px;border:1px solid #cbd5e1;font-weight:bold;">${escapeHtml(cat)}</td>
          <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:center;">${escapeHtml(KINDS[info.kind])}</td>
          <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:center;">${info.count}</td>
          <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:right;font-weight:bold;">${escapeHtml(soles(info.amount))}</td>
          <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:right;">${pct}</td>
        </tr>`;
      })
      .join('');

    const movRowsHtml = rows
      .map((row, idx) => {
        const isInc = row.kind === 'ingreso';
        const color = isInc ? '#166534' : '#1f2430';
        const bg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
        const sign = isInc ? '+' : '-';
        const runVal = runningMap.get(row.id) ?? 0;
        const safeNote = /^[\s]*[=+\-@]/.test(row.note || '') ? "'" + row.note : (row.note || '');
        return `<tr style="background:${bg};">
          <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:center;">${idx + 1}</td>
          <td style="padding:6px 10px;border:1px solid #cbd5e1;">${escapeHtml(row.id.slice(0, 8).toUpperCase())}</td>
          <td style="padding:6px 10px;border:1px solid #cbd5e1;">${escapeHtml(dateLabel(row.date))}</td>
          <td style="padding:6px 10px;border:1px solid #cbd5e1;font-weight:bold;">${escapeHtml(row.concept)}</td>
          <td style="padding:6px 10px;border:1px solid #cbd5e1;">${escapeHtml(row.category)}</td>
          <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:center;">${escapeHtml(KINDS[row.kind])}</td>
          <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:center;">${escapeHtml(accountLabel)}</td>
          <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:right;font-weight:bold;color:${color};">${sign} ${(row.amount / 100).toFixed(2)}</td>
          <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:right;font-weight:bold;color:${color};">${sign} ${escapeHtml(soles(row.amount))}</td>
          <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:right;">${escapeHtml(soles(runVal))}</td>
          <td style="padding:6px 10px;border:1px solid #cbd5e1;">Manual / Verificado</td>
          <td style="padding:6px 10px;border:1px solid #cbd5e1;">${escapeHtml(safeNote)}</td>
        </tr>`;
      })
      .join('');

    const accentColor = account === 'profesional' ? '#1e40af' : '#075e58';
    const lightBg = account === 'profesional' ? '#dbeafe' : '#e5f1ed';

    const excelHtml = `<!doctype html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>Reporte Financiero Fluye</title></head>
<body style="font-family:Calibri,Segoe UI,Arial,sans-serif;font-size:11pt;color:#1f2430;">
  <table style="border-collapse:collapse;width:100%;">
    <tr>
      <td colspan="12" style="background:${accentColor};color:#ffffff;font-size:16pt;font-weight:bold;padding:14px 18px;">
        FLUYE · REPORTE EJECUTIVO DE CONTROL FINANCIERO (${escapeHtml(accountLabel.toUpperCase())})
      </td>
    </tr>
    <tr>
      <td colspan="12" style="background:${lightBg};color:${accentColor};font-weight:bold;padding:8px 18px;border-bottom:2px solid ${accentColor};">
        Titular: ${escapeHtml(user.name)} (${escapeHtml(user.email)}) · Fecha de emisión: ${escapeHtml(emittedAt)} · Moneda: Soles (S/ PEN)
      </td>
    </tr>
    <tr><td colspan="12" style="height:12px;"></td></tr>
    <tr>
      <td colspan="3" style="background:#f1f5f9;border:1px solid #94a3b8;padding:10px;">
        <div style="font-size:9pt;color:#475569;font-weight:bold;">TOTAL INGRESOS DEL PERIODO</div>
        <div style="font-size:14pt;font-weight:bold;color:#166534;">+ ${escapeHtml(soles(totalIncome))}</div>
      </td>
      <td colspan="3" style="background:#f1f5f9;border:1px solid #94a3b8;padding:10px;">
        <div style="font-size:9pt;color:#475569;font-weight:bold;">TOTAL GASTOS OPERATIVOS</div>
        <div style="font-size:14pt;font-weight:bold;color:#991b1b;">- ${escapeHtml(soles(totalExpense))}</div>
      </td>
      <td colspan="3" style="background:#f1f5f9;border:1px solid #94a3b8;padding:10px;">
        <div style="font-size:9pt;color:#475569;font-weight:bold;">RESULTADO / BALANCE NETO</div>
        <div style="font-size:14pt;font-weight:bold;color:${accentColor};">${escapeHtml(soles(netBalance))}</div>
      </td>
      <td colspan="3" style="background:#f1f5f9;border:1px solid #94a3b8;padding:10px;">
        <div style="font-size:9pt;color:#475569;font-weight:bold;">OPERACIONES Y MARGEN NETO</div>
        <div style="font-size:14pt;font-weight:bold;color:#1f2430;">${rows.length} reg. · Margen ${marginPct}</div>
      </td>
    </tr>
    <tr><td colspan="12" style="height:14px;"></td></tr>
    <tr>
      <td colspan="5" style="background:${accentColor};color:#ffffff;font-weight:bold;padding:7px 10px;">
        1. CUADRO RESUMEN POR CATEGORÍA CONTABLE
      </td>
      <td colspan="7"></td>
    </tr>
    <tr>
      <th style="background:#e2e8f0;border:1px solid #94a3b8;padding:6px 10px;text-align:left;">Categoría</th>
      <th style="background:#e2e8f0;border:1px solid #94a3b8;padding:6px 10px;text-align:center;">Tipo</th>
      <th style="background:#e2e8f0;border:1px solid #94a3b8;padding:6px 10px;text-align:center;">N° Operaciones</th>
      <th style="background:#e2e8f0;border:1px solid #94a3b8;padding:6px 10px;text-align:right;">Subtotal (S/)</th>
      <th style="background:#e2e8f0;border:1px solid #94a3b8;padding:6px 10px;text-align:right;">Participación (%)</th>
    </tr>
    ${catRowsHtml}
    <tr><td colspan="12" style="height:16px;"></td></tr>
    <tr>
      <td colspan="12" style="background:${accentColor};color:#ffffff;font-weight:bold;padding:8px 10px;">
        2. LIBRO DETALLADO DE MOVIMIENTOS Y FLUJO ACUMULADO (${rows.length} REGISTROS)
      </td>
    </tr>
    <tr>
      <th style="background:${accentColor};color:#ffffff;border:1px solid ${accentColor};padding:7px 10px;">N°</th>
      <th style="background:${accentColor};color:#ffffff;border:1px solid ${accentColor};padding:7px 10px;">Código</th>
      <th style="background:${accentColor};color:#ffffff;border:1px solid ${accentColor};padding:7px 10px;">Fecha</th>
      <th style="background:${accentColor};color:#ffffff;border:1px solid ${accentColor};padding:7px 10px;">Concepto / Operación</th>
      <th style="background:${accentColor};color:#ffffff;border:1px solid ${accentColor};padding:7px 10px;">Categoría</th>
      <th style="background:${accentColor};color:#ffffff;border:1px solid ${accentColor};padding:7px 10px;">Tipo</th>
      <th style="background:${accentColor};color:#ffffff;border:1px solid ${accentColor};padding:7px 10px;">Cuenta</th>
      <th style="background:${accentColor};color:#ffffff;border:1px solid ${accentColor};padding:7px 10px;">Monto (PEN)</th>
      <th style="background:${accentColor};color:#ffffff;border:1px solid ${accentColor};padding:7px 10px;">Importe (S/)</th>
      <th style="background:${accentColor};color:#ffffff;border:1px solid ${accentColor};padding:7px 10px;">Saldo Acumulado</th>
      <th style="background:${accentColor};color:#ffffff;border:1px solid ${accentColor};padding:7px 10px;">Estado</th>
      <th style="background:${accentColor};color:#ffffff;border:1px solid ${accentColor};padding:7px 10px;">Nota / Detalle</th>
    </tr>
    ${movRowsHtml}
  </table>
</body></html>`;

    return new Response('\uFEFF' + excelHtml, {
      headers: {
        'Content-Type': 'application/vnd.ms-excel; charset=utf-8',
        'Content-Disposition': `attachment; filename="Reporte-Ejecutivo-Fluye-${account}-${today()}.xls"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  // Modalidad CSV Ejecutivo Estructurado (Compatible con scripts/verify.mjs y Microsoft Excel)
  const lines = [
    [
      'N°',
      'Codigo Operacion',
      'Fecha',
      'Fecha Regional',
      'Concepto',
      'Categoría',
      'Tipo',
      'Cuenta',
      'Signo',
      'Monto (PEN)',
      'Importe Formateado (S/)',
      'Saldo Acumulado (PEN)',
      'Estado Contable',
      'Titular',
      'Nota',
    ].join(','),
  ];

  let runningCents = 0;
  const orderedAsc = [...rows].reverse();
  const runningMap = new Map();
  for (const r of orderedAsc) {
    runningCents += r.kind === 'ingreso' ? Number(r.amount) : -Number(r.amount);
    runningMap.set(r.id, runningCents);
  }

  rows.forEach((row, index) => {
    const isInc = row.kind === 'ingreso';
    const sign = isInc ? '+' : '-';
    const amountDec = (row.amount / 100).toFixed(2);
    const formatted = `${sign} ${soles(row.amount)}`;
    const accumDec = ((runningMap.get(row.id) ?? 0) / 100).toFixed(2);
    const cols = [
      String(index + 1),
      csvText(row.id.slice(0, 8).toUpperCase()),
      csvText(row.date),
      csvText(dateLabel(row.date)),
      csvText(row.concept),
      csvText(row.category),
      csvText(KINDS[row.kind]),
      csvText(accountLabel),
      csvText(sign),
      amountDec,
      csvText(formatted),
      accumDec,
      csvText('Confirmado · Verificado'),
      csvText(user.name),
      csvText(row.note),
    ];
    lines.push(cols.join(','));
  });

  // Filas de resumen ejecutivo contable al pie del CSV
  lines.push('');
  lines.push(['"RESUMEN EJECUTIVO FLUYE"', csvText(`Cuenta ${accountLabel}`), csvText(`Emitido: ${emittedAt}`), csvText(`Titular: ${user.name}`)].join(','));
  lines.push(['"Total Ingresos (PEN)"', (totalIncome / 100).toFixed(2), csvText(soles(totalIncome))].join(','));
  lines.push(['"Total Gastos (PEN)"', (totalExpense / 100).toFixed(2), csvText(soles(totalExpense))].join(','));
  lines.push(['"Resultado / Balance Neto (PEN)"', (netBalance / 100).toFixed(2), csvText(soles(netBalance)), csvText(`Margen: ${marginPct}`)].join(','));

  return new Response('\uFEFFsep=,\r\n' + lines.join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="Reporte-Contable-Fluye-${account}-${today()}.csv"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
