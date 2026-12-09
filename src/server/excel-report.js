import writeExcelFile from 'write-excel-file/node';
export const captureLabel=value=>({manual:'Manual',voice:'Voz',ocr:'OCR',unknown:'Sin determinar'})[value]||'Sin determinar';
export async function createExcelReport({rows,user,accountLabel,emittedAt}){
 const currency='"S/" #,##0.00;[Red]-"S/" #,##0.00';
 const text=value=>({value:String(value??''),type:String,wrap:true});
 const money=value=>({value:Number(value)/100,type:Number,format:currency});
 const header=['N°','Código','Fecha','Concepto','Categoría','Tipo','Cuenta','Origen','Importe (PEN)','Acumulado del reporte','Nota'];
 const running=new Map();let total=0,income=0,expenses=0;
 for(const row of [...rows].reverse()){total+=row.kind==='ingreso'?Number(row.amount):-Number(row.amount);running.set(row.id,total);}
 const data=[header.map(value=>({value,type:String,fontWeight:'bold',color:'#FFFFFF',backgroundColor:'#0D716B',wrap:true,height:30}))];
 rows.forEach((row,index)=>{if(row.kind==='ingreso')income+=Number(row.amount);else expenses+=Number(row.amount);data.push([{value:index+1,type:Number},text(row.id.slice(0,8).toUpperCase()),{value:new Date(row.date+'T12:00:00Z'),type:Date,format:'dd/mm/yyyy'},text(row.concept),text(row.category),text(row.kind==='ingreso'?'Ingreso':'Gasto'),text(accountLabel),text(captureLabel(row.capture_source)),money((row.kind==='ingreso'?1:-1)*row.amount),money(running.get(row.id)),text(row.note)]);});
 data.push([], [text('RESUMEN FLUYE')], [text('Titular'),text(user.name)], [text('Cuenta'),text(accountLabel)], [text('Emitido'),text(emittedAt)], [text('Ingresos'),money(income)], [text('Gastos'),money(expenses)], [text('Balance del reporte'),money(income-expenses)], [text('Registros'),{value:rows.length,type:Number}], [text('Importes expresados en soles (PEN). El acumulado corresponde únicamente a los filtros del reporte.')]);
 return writeExcelFile(data,{sheet:'Movimientos',columns:[8,13,14,36,23,14,18,18,20,24,45].map(width=>({width})),stickyRowsCount:1,fontFamily:'Calibri',fontSize:11}).toBuffer();
}
