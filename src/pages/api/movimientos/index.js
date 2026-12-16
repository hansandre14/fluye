import { needsEmailVerification } from '../../../server/account-security.js';
import { createTranslator, getLocale } from '../../../i18n/index.js';
import { privacyMode } from '../../../server/finance-http.js';
import { movementById } from '../../../server/movements.js';
import { currentUser, json } from '../../../server/auth.js';
import { financeForm, financeRedirect, financeReturn } from '../../../server/finance-http.js';
import { parseMovement, saveMovement, setDeleted, mutationFields } from '../../../server/movements.js';

export async function POST(context) {
  const { response, user, data } = await financeForm(context);
  if (response) return response;
  if (user.role === 'admin') {
    return json({ message: 'La cuenta de administraciÃ³n solo gestiona usuarios y auditorÃ­a, no registra movimientos.' }, 403);
  }
  const action = data.get('action');
  const next = financeReturn(data.get('returnTo'), context.url.origin, data.get('account'));
  if (action === 'crear' || action === 'editar') {
    const movement = {...parseMovement(data),...mutationFields(data)};
    if (movement.error) return json({ message: movement.error }, 400);
    if (!await saveMovement(user.id, movement, action === 'editar')) return conflict(context, data);
    next.searchParams.set('cuenta', movement.account);
    if (action === 'crear') {
      next.search = new URLSearchParams({ cuenta: movement.account, aviso: 'creado' }).toString();
    } else next.searchParams.set('aviso', 'editado');
  } else if (action === 'eliminar' || action === 'deshacer') {
    const id = data.get('id');
    if (typeof id !== 'string' || !await setDeleted(user.id, id, action === 'deshacer', mutationFields(data))) {
      return conflict(context, data);
    }
    next.searchParams.set('aviso', action === 'deshacer' ? 'restaurado' : 'eliminado');
    if (action === 'eliminar') { next.searchParams.set('deshacer', id); next.searchParams.set('revision', String(Number(data.get('version'))+1)); next.searchParams.set('cuenta', String(data.get('original_account'))); }
  } else {
    return json({ message: 'AcciÃ³n desconocida.' }, 400);
  }
  return financeRedirect(context, next);
}

function conflict(context, data) {
  const t=createTranslator(getLocale(context));
  return json({code:'MOVEMENT_CONFLICT',message:t('conflict.changed'),messageKey:'conflict.changed',currentUrl:'/api/movimientos?id='+encodeURIComponent(String(data.get('id')||''))+'&cuenta='+encodeURIComponent(String(data.get('original_account')||data.get('account')||''))},409);
}
export async function GET(context) {
  const user=context.locals?.user ?? await currentUser(context);
  if(!user)return json({message:'Inicia sesiÃ³n.'},401);
  if(needsEmailVerification(user)||user.role==='admin'||privacyMode(context.cookies))return json({message:'Acceso no disponible.'},403);
  const row=await movementById(user.id,context.url.searchParams.get('id'));
  if(!row||row.account!==context.url.searchParams.get('cuenta'))return json({code:'MOVEMENT_UNAVAILABLE',messageKey:'conflict.unavailable'},404);
  const {id,account,kind,amount,concept,category,date,note,version}=row;
  return json({movement:{id,account,kind,amount,concept,category,date,note,version}});
}
