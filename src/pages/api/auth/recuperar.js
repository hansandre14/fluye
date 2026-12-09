import { json, normalizeEmail, sameOrigin, validEmail } from '../../../server/auth.js';
import {prepareSecurityMail} from '../../../server/mail-jobs.js';
import { mailConfig } from '../../../server/mail.js';
import { CHALLENGE_COOKIE, GRANT_COOKIE, newRecoverySecret, recoveryCookieOptions, clearRecoveryCookie, deliverRecovery, ensureRecoverySchema } from '../../../server/recovery.js';
import { takeRequest } from '../../../server/request-limits.js';
import { getLocale, createTranslator } from '../../../i18n/index.js';

export async function POST(context) {
  const {request,url,clientAddress}=context;
  const t=createTranslator(getLocale(context));
  if(!sameOrigin(request,url))return json({message:t('recovery.forbidden')},403);
  let data;try{data=await request.formData();}catch{return json({message:t('auth.validEmail')},400);}
  const email=typeof data.get('email')==='string'?normalizeEmail(data.get('email')):'';
  if(!validEmail(email))return json({message:t('auth.validEmail')},400);
  const config=mailConfig();
  if(!config)return json({message:t('recovery.notConfigured')},503);
  try { await ensureRecoverySchema(); }
  catch(error) {
    console.error('Fluye: recovery storage unavailable.',error.code||'DATABASE');
    return json({message:t('recovery.temporarilyUnavailable')},503);
  }

  // Capacidad para grupos que comparten una IP; el limite individual sigue siendo estricto.
  if(!await takeRequest('recovery-ip',clientAddress,60,900000))return json({message:t('recovery.tooMany')},429);
  if(!await takeRequest('recovery-email',email,1,60000))return json({message:t('recovery.waitResend'),retryAfter:60},429,{'Retry-After':'60'});
  if(!await takeRequest('recovery-hour',email,5,3600000))return json({message:t('recovery.tooMany')},429);
  try{await prepareSecurityMail(config);}catch(error){console.error('Fluye: mail unavailable.',error.code||'MAIL');return json({message:t('recovery.temporarilyUnavailable')},503);}
  const secret=newRecoverySecret();
  context.cookies.set(CHALLENGE_COOKIE,secret,recoveryCookieOptions(context,600));
  clearRecoveryCookie(context,GRANT_COOKIE);
  try{await deliverRecovery(email,config,secret);}catch(error){console.error('Fluye: recovery queue failed.',error.code||'MAIL');return json({message:t('recovery.temporarilyUnavailable')},503);}
  return json({message:t('recovery.codeSent')},202);
}
