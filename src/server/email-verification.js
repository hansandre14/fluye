import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { one, query, transaction } from './database.js';
import { isSecureRequest } from './auth.js';
import { mailConfig } from './mail.js';
import {prepareSecurityMail,enqueueSecurityMail} from './mail-jobs.js';
import { takeRequest } from './request-limits.js';
export const EMAIL_COOKIE='fluye_email_challenge';
const digest=value=>createHash('sha256').update(value).digest('hex');
const codeHash=(secret,userId,code)=>createHmac('sha256',secret).update(userId+':'+code).digest('hex');
export function setEmailChallenge(context,secret=randomBytes(32).toString('base64url')) {
 context.cookies.set(EMAIL_COOKIE,secret,{path:'/',httpOnly:true,sameSite:'strict',secure:isSecureRequest(context.request,context.url),maxAge:600});return secret;
}
export async function sendEmailVerification(context,user,{secret}={}) {
 if(!await takeRequest('verify-email-user',user.id,1,60000)||!await takeRequest('verify-email-hour',user.id,5,3600000)) return {ok:false,status:429,message:'Espera un minuto antes de solicitar otro código.'};
 const cfg=mailConfig();if(!cfg)return {ok:false,status:503,message:'El correo no está disponible en este momento. Tu cuenta se conserva; vuelve a intentar.'};
 const challenge=setEmailChallenge(context,secret),code=String(randomInt(1000000)).padStart(6,'0');
 await query(`INSERT INTO email_verifications (user_id,challenge_hash,code_hash,attempts,expires_at) VALUES (?,?,?,0,?) ON DUPLICATE KEY UPDATE challenge_hash=VALUES(challenge_hash),code_hash=VALUES(code_hash),attempts=0,expires_at=VALUES(expires_at)`,[user.id,digest(challenge),codeHash(challenge,user.id,code),Date.now()+600000]);
 try {
  await prepareSecurityMail(cfg);
  await enqueueSecurityMail({kind:'verification',userId:user.id,challengeHash:digest(challenge),expiresAt:Date.now()+600000,message:{to:user.email,subject:'Verifica tu correo de Fluye',textEncoding:'base64',text:`Tu código de verificación de Fluye es: ${code}\n\nVence en 10 minutos y permite 5 intentos. Escríbelo en el navegador donde lo solicitaste. No compartas este código.`}});
  return {ok:true,message:'Solicitud recibida. Revisa tu correo e introduce el código de 6 dígitos.'};
 } catch(error) {
  await query('DELETE FROM email_verifications WHERE user_id=? AND challenge_hash=?',[user.id,digest(challenge)]);
  console.error('Fluye: email verification delivery failed.',error.code||'MAIL');
  return {ok:false,status:503,message:'No pudimos completar el envío. Tu cuenta se conserva; vuelve a intentar.'};
 }
}
export async function verifyEmailCode(user,code,secret) {
 if(!/^\d{6}$/.test(code)||!(/^[A-Za-z0-9_-]{43}$/.test(secret||'')))return false;
 return transaction(async connection=>{
  await one('SELECT id FROM users WHERE id=? FOR UPDATE',[user.id],connection);
  const row=await one('SELECT * FROM email_verifications WHERE user_id=? FOR UPDATE',[user.id],connection);
  if(!row||row.challenge_hash!==digest(secret)||Number(row.expires_at)<=Date.now()||row.attempts>=5)return false;
  if(!timingSafeEqual(Buffer.from(row.code_hash,'hex'),Buffer.from(codeHash(secret,user.id,code),'hex'))){await query('UPDATE email_verifications SET attempts=attempts+1 WHERE user_id=?',[user.id],connection);return false;}
  await query('UPDATE users SET email_verified_at=?,verification_required=0 WHERE id=?',[Date.now(),user.id],connection);
  await query('DELETE FROM email_verifications WHERE user_id=?',[user.id],connection);return true;
 });
}
