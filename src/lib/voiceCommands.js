export function resolveVoiceCommand(input, account = 'personal') {
 const text = String(input || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9\s]/g,' ').replace(/\s+/g,' ').trim();
 if(!text || text.length>250 || /\b(no|nunca|cancelar|cancela|eliminar|elimina|borrar|borra|pagar|paga|transferir|salir)\b/.test(text) || text.includes('cerrar sesion'))return null;
 if(/\b(configuracion|ajustes de perfil)\b/.test(text))return {key:'settings',href:'/configuracion?cuenta='+(account==='profesional'?'profesional':'personal')};
 const uiActions = [
  {key:'dark', action:'theme', value:'dark', pattern:/\b(oscuro|oscura)\b/},
  {key:'light', action:'theme', value:'light', pattern:/\b(claro|clara)\b/},
  {key:'closeProfile', action:'profile', value:false, pattern:/\b(cierra|cerrar|oculta|ocultar)\b.*\b(perfil|ajustes)\b/},
  {key:'profile', action:'profile', value:true, pattern:/\b(perfil|mis ajustes|mi cuenta)\b/},
 ];
 const uiMatches = uiActions.filter(rule=>rule.pattern.test(text));
 // A close command also matches the general profile noun.
 const actions = uiMatches.some(rule=>rule.key==='closeProfile') ? uiMatches.filter(rule=>rule.key!=='profile') : uiMatches;
 if(actions.length>1)return null;
 if(actions.length===1){
  if(/\b(movimientos|presupuestos|inicio|dashboard|registrar)\b/.test(text))return null;
  const {key,action,value}=actions[0];return {key,action,value};
 }
 const destinations=[['movements','/movimientos',/\b(movimientos|historial|mis gastos)\b/],['budgets','/presupuestos',/\b(presupuesto|presupuestos)\b/],['register','/registro',/\b(registro|registrar|anotar|anota|nuevo movimiento)\b/],['home','/dashboard',/\b(inicio|dashboard|resumen|principal)\b/]];
 const matches=destinations.filter(d=>d[2].test(text));
 const pro=/\bprofesional\b/.test(text), personal=/\bpersonal\b/.test(text);
 if(matches.length>1 || pro&&personal)return null;
 const destination=matches[0] || (pro||personal?destinations[3]:null);
 if(!destination)return null;
 return {key:destination[0],href:destination[1]+'?cuenta='+(pro?'profesional':personal?'personal':account==='profesional'?'profesional':'personal')};
}
