import { currentUser, json, sameOrigin } from '../../server/auth.js';
import { performAdminAction } from '../../server/admin.js';
import { takeRequest } from '../../server/request-limits.js';
import { getLocale, createTranslator } from '../../i18n/index.js';
export async function POST(context) {
  const {request,url}=context;
  const t=createTranslator(getLocale(context));
  const wantsJson=request.headers.get('accept')?.includes('application/json');
  if(!sameOrigin(request,url))return json({message:t('admin.results.forbidden')},403);
  const user=await currentUser(context);
  if(!user)return wantsJson?json({message:t('admin.results.expired')},401):context.redirect('/login',303);
  if(user.role!=='admin')return json({message:t('admin.results.forbidden')},403);
  let data;
  try{data=await request.formData();}catch{return json({message:t('admin.results.invalidAction')},400);}
  let returnUrl=new URL('/admin',url);
  try{const candidate=new URL(String(data.get('returnTo')||'/admin'),url);if(candidate.origin===url.origin&&candidate.pathname==='/admin')returnUrl=candidate;}catch{}
  const reply=(result)=>{
    const message=t('admin.results.'+result.code);
    if(wantsJson)return json({ok:result.ok,code:result.code,message},result.ok?200:result.status||400);
    returnUrl.searchParams.delete('aviso');returnUrl.searchParams.delete('error');
    returnUrl.searchParams.set(result.ok?'aviso':'error',result.code);
    return context.redirect(returnUrl.pathname+returnUrl.search+returnUrl.hash,303);
  };
  if(data.get('confirmed')!=='1')return reply({ok:false,code:'confirmation',status:400});
  const action=String(data.get('action')||'');
  if(['check-smtp','check-mail'].includes(action)&&!await takeRequest('admin-smtp',user.id,2,60000))return reply({ok:false,code:'rateLimited',status:429});
  try{return reply(await performAdminAction({admin:user,action,targetUserId:String(data.get('userId')||''),expectedStatus:String(data.get('expectedStatus')||'')}));}
  catch(error){console.error('Fluye admin: action failed',error.code||'DATABASE');return reply({ok:false,code:'failed',status:500});}
}
