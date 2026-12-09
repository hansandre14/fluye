import {createExcelReport,captureLabel} from '../../../server/excel-report.js';
import { needsEmailVerification } from '../../../server/account-security.js';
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
  if(needsEmailVerification(user))return json({message:'Verifica tu correo antes de continuar.'},403);
  if(user.role==='admin')return json({message:'La cuenta de administración no accede a información financiera.'},403);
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

  if(['excel','xls','xlsx'].includes(format)) {
    const buffer=await createExcelReport({rows,user,accountLabel,emittedAt});
    return new Response(new Uint8Array(buffer),{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':`attachment; filename="Fluye-${account}-${today()}.xlsx"`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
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
      'Método de registro',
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
      csvText('Registrado en Fluye'),
      csvText(user.name),
      csvText(row.note),
      csvText(captureLabel(row.capture_source)),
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
