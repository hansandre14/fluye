import { json, normalizeEmail, sameOrigin, validEmail } from '../../../server/auth.js';
import { GRANT_COOKIE, CHALLENGE_COOKIE, clearRecoveryCookie, redeemRecovery } from '../../../server/recovery.js';
import { takeRequest } from '../../../server/request-limits.js';
import { getLocale, createTranslator } from '../../../i18n/index.js';
export async function POST(context) {
  const {request,url,clientAddress}=context;
  const t=createTranslator(getLocale(context));
  if(!sameOrigin(request,url))return json({message:t('recovery.forbidden')},403);
  if(!await takeRequest('reset-ip',clientAddress,120,900000))return json({message:t('recovery.tooMany')},429);
  let data;try{data=await request.formData();}catch{return json({message:t('recovery.failed')},400);}
  const email=typeof data.get('email')==='string'?normalizeEmail(data.get('email')):'';
  const password=data.get('password');
  if(typeof password!=='string'||password.length<10||password.length>128)return json({message:t('auth.serverPasswordLength')},400);
  if(password!==data.get('confirm'))return json({message:t('auth.mismatch')},400);
  const grant=context.cookies.get(GRANT_COOKIE)?.value;
  if(!validEmail(email)||!await redeemRecovery(grant,email,password))return json({message:t('recovery.expiredAuthorization')},400);
  clearRecoveryCookie(context,GRANT_COOKIE);clearRecoveryCookie(context,CHALLENGE_COOKIE);
  return json({ok:true});
}
