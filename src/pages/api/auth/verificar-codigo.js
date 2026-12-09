import { json, normalizeEmail, sameOrigin, validEmail } from '../../../server/auth.js';
import { CHALLENGE_COOKIE, GRANT_COOKIE, recoveryCookieOptions, clearRecoveryCookie, verifyRecoveryCode } from '../../../server/recovery.js';
import { takeRequest } from '../../../server/request-limits.js';
import { getLocale, createTranslator } from '../../../i18n/index.js';
export async function POST(context) {
  const {request,url,clientAddress}=context;
  const t=createTranslator(getLocale(context));
  if(!sameOrigin(request,url))return json({message:t('recovery.forbidden')},403);
  if(!await takeRequest('recovery-verify-ip',clientAddress,240,900000))return json({message:t('recovery.tooMany')},429);
  let data;try{data=await request.formData();}catch{return json({message:t('recovery.invalidCode')},400);}
  const email=typeof data.get('email')==='string'?normalizeEmail(data.get('email')):'';
  const code=typeof data.get('code')==='string'?data.get('code').trim():'';
  if(!validEmail(email)||!/^\d{6}$/.test(code))return json({message:t('recovery.invalidCode')},400);
  if(!await takeRequest('recovery-verify-email',email,10,900000))return json({message:t('recovery.tooMany')},429);
  const secret=context.cookies.get(CHALLENGE_COOKIE)?.value;
  const grant=await verifyRecoveryCode(email,code,secret);
  if(!grant)return json({message:t('recovery.invalidCode')},400);
  context.cookies.set(GRANT_COOKIE,grant,recoveryCookieOptions(context,300));
  clearRecoveryCookie(context,CHALLENGE_COOKIE);
  return json({ok:true});
}
