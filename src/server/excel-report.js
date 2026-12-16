import writeExcelFile from 'write-excel-file/node';

export const captureLabel = value => ({manual:'Manual',voice:'Voz',ocr:'OCR',unknown:'Sin determinar'})[value] || 'Sin determinar';

export async function createExcelReport({rows,user,accountLabel,emittedAt}) {
  const green = '#075E59';
  const border = '#C9D4E3';
  const currency = '"S/" #,##0.00;[Red]-"S/" #,##0.00';
  const text = value => ({value:String(value ?? ''),type:String,wrap:true,alignVertical:'center'});
  const number = value => ({value,type:Number});
  const money = cents => ({...number(cents / 100),format:currency});
  const merged = (cell, span) => [{...cell,columnSpan:span},...Array(span-1).fill(null)];
  const band = (label, span=12) => merged({...text(label),fontWeight:'bold',textColor:'#FFFFFF',backgroundColor:green,height:24},span);
  const running = new Map();
  const categories = new Map();
  let income=0,expenses=0,total=0;
  for (const row of [...rows].reverse()) {
    total += (row.kind === 'ingreso' ? 1 : -1) * Number(row.amount);
    running.set(row.id,total);
  }
  for (const row of rows) {
    const amount=Number(row.amount);
    if(row.kind==='ingreso') income+=amount; else expenses+=amount;
    const key=JSON.stringify([row.category,row.kind]);
    const stat=categories.get(key) || {category:row.category,kind:row.kind,count:0,amount:0};
    stat.count++;stat.amount+=amount;categories.set(key,stat);
  }
  const balance=income-expenses;
  const volume=income+expenses;
  const margin=income>0 ? `${(balance/income*100).toFixed(1)}%` : 'No aplica';
  const data=[
    band(`FLUYE · REPORTE EJECUTIVO DE CONTROL FINANCIERO (${String(accountLabel).toUpperCase()})`),
    merged({...text(`Titular: ${user.name}${user.email ? ` (${user.email})` : ''} · Fecha de emisión: ${emittedAt} · Moneda: Soles (S/ PEN)`),textColor:green,backgroundColor:'#E5F1EF',height:24},12),
    [],
    [...merged(text('TOTAL INGRESOS DEL PERIODO'),3),...merged(text('TOTAL GASTOS DEL PERIODO'),3),...merged(text('RESULTADO / BALANCE NETO'),2),...merged(text('OPERACIONES Y MARGEN NETO'),4)].map(c=>c&&({...c,fontWeight:'bold',backgroundColor:'#F1F4F8',textColor:'#405471',height:22})),
    [...merged({...money(income),textColor:'#00754F'},3),...merged({...money(-expenses),textColor:'#C00000'},3),...merged({...money(balance),textColor:green},2),...merged(text(`${rows.length} reg. · Margen ${margin}`),4)].map(c=>c&&({...c,fontWeight:'bold',align:'left',backgroundColor:'#F1F4F8',height:24})),
    [],
    band('1. CUADRO RESUMEN POR CATEGORÍA CONTABLE',5),
    ['Categoría','Tipo','N° operaciones','Subtotal (S/)','Participación (%)'].map(v=>({...text(v),fontWeight:'bold',backgroundColor:'#DDE6F0',borderColor:border,borderStyle:'thin',height:24}))
  ];
  for(const stat of [...categories.values()].sort((a,b)=>b.amount-a.amount)) {
    data.push([text(stat.category),text(stat.kind==='ingreso'?'Ingreso':'Gasto'),number(stat.count),money(stat.amount),volume>0?{...number(stat.amount/volume),format:'0.0%'}:text('No aplica')].map(c=>({...c,borderColor:border,borderStyle:'thin',height:21})));
  }
  if(categories.size===0) data.push(merged({...text('No hay movimientos para los filtros seleccionados.'),height:26},5));
  data.push([],band(`2. LIBRO DETALLADO DE MOVIMIENTOS Y FLUJO ACUMULADO (${rows.length} REGISTROS)`));
  data.push(['N°','Código','Fecha','Concepto / Operación','Categoría','Tipo','Cuenta','Monto (PEN)','Importe (S/)','Saldo acumulado','Origen','Nota / Detalle'].map(v=>({...text(v),fontWeight:'bold',textColor:'#FFFFFF',backgroundColor:green,height:28})));
  for(const [index,row] of rows.entries()) {
    const cents=(row.kind==='ingreso'?1:-1)*Number(row.amount);
    data.push([number(index+1),text(row.id.slice(0,8).toUpperCase()),{value:new Date(row.date+'T12:00:00Z'),type:Date,format:'dd/mm/yyyy'},text(row.concept),text(row.category),text(row.kind==='ingreso'?'Ingreso':'Gasto'),text(accountLabel),{...number(cents/100),format:'0.00'},money(cents),money(running.get(row.id)),text(captureLabel(row.capture_source)),text(row.note)].map(c=>({...c,alignVertical:'center',backgroundColor:index%2?'#F5F8FC':'#FFFFFF',borderColor:border,borderStyle:'thin',height:30})));
  }
  data.push([],merged({...text('Importes expresados en soles (PEN). El saldo acumulado corresponde únicamente a los movimientos incluidos en los filtros del reporte.'),textColor:'#526379',height:28},12));
  return writeExcelFile(data,{
    sheet:'Reporte Ejecutivo',
    columns:[16,14,15,49,23,14,15,18,19,22,23,53].map(width=>({width})),
    stickyRowsCount:2,fontFamily:'Calibri',fontSize:11
  }).toBuffer();
}

