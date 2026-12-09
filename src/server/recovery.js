import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { one, query, transaction } from './database.js';
import { resetPassword, isSecureRequest } from './auth.js';
import { enqueueSecurityMail } from './mail-jobs.js';

export const CHALLENGE_COOKIE = 'fluye_recovery_challenge';
export const GRANT_COOKIE = 'fluye_recovery_grant';
export const CODE_TTL = 10 * 60000;
export const GRANT_TTL = 5 * 60000;
export const MAX_CODE_ATTEMPTS = 5;
let schemaReady;
export function ensureRecoverySchema() {
  // Tambien cubre servidores de desarrollo que seguian abiertos antes de agregar la tabla.
  if (!schemaReady) schemaReady = query(`CREATE TABLE IF NOT EXISTS password_recovery_codes (
    user_id CHAR(36) PRIMARY KEY, challenge_hash CHAR(64) NOT NULL UNIQUE,
    code_hash CHAR(64) NOT NULL, attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
    expires_at BIGINT NOT NULL, INDEX recovery_code_expiry (expires_at),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`).catch(error => { schemaReady=undefined; throw error; });
  return schemaReady;
}

const digest = value => createHash('sha256').update(value).digest('hex');
export const validResetToken = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
export const newRecoverySecret = () => randomBytes(32).toString('base64url');
const codeDigest = (secret, email, code) => createHmac('sha256', secret).update(email + ':' + code).digest('hex');
export const recoveryCookieOptions = (context, maxAge) => ({path:'/',httpOnly:true,sameSite:'strict',secure:isSecureRequest(context.request,context.url),maxAge});
export function clearRecoveryCookie(context, name) {
  const {maxAge,...options}=recoveryCookieOptions(context,0);
  context.cookies.delete(name,options);
}

export async function deliverRecovery(email, config, secret) {
  if (!validResetToken(secret)) throw Error('Invalid recovery challenge');
  await ensureRecoverySchema();
  const user = await one('SELECT id,email FROM users WHERE email=?',[email]);
  if (!user) return;
  const code = String(randomInt(1000000)).padStart(6,'0');
  const challengeHash = digest(secret);
  await transaction(async connection => {
    const current = await one('SELECT id FROM users WHERE id=? FOR UPDATE',[user.id],connection);
    if (!current) return;
    // Reenviar invalida tanto el codigo como cualquier permiso previo de recuperacion.
    await query('DELETE FROM password_resets WHERE user_id=?',[user.id],connection);
    await query(`INSERT INTO password_recovery_codes (user_id,challenge_hash,code_hash,attempts,expires_at) VALUES (?,?,?,0,?)
      ON DUPLICATE KEY UPDATE challenge_hash=VALUES(challenge_hash),code_hash=VALUES(code_hash),attempts=0,expires_at=VALUES(expires_at)`,
      [user.id,challengeHash,codeDigest(secret,email,code),Date.now()+CODE_TTL],connection);
  });
  await enqueueSecurityMail({kind:'recovery',userId:user.id,challengeHash,expiresAt:Date.now()+CODE_TTL,message:{to:user.email,subject:'Tu código para recuperar Fluye',textEncoding:'base64',text:`Tu código de recuperación de Fluye es: ${code}\n\nIntroduce los 6 dígitos en la página donde lo solicitaste. Vence en 10 minutos, permite hasta 5 intentos y sirve una sola vez. No compartas este código.`}});
}

export async function verifyRecoveryCode(email, code, secret) {
  if (!validResetToken(secret) || !/^\d{6}$/.test(code)) return null;
  await ensureRecoverySchema();
  const user=await one('SELECT id FROM users WHERE email=?',[email]);
  if (!user) return null;
  return transaction(async connection => {
    const current=await one('SELECT id FROM users WHERE id=? FOR UPDATE',[user.id],connection);
    if(!current)return null;
    const row=await one('SELECT challenge_hash,code_hash,attempts,expires_at FROM password_recovery_codes WHERE user_id=? FOR UPDATE',[user.id],connection);
    if(!row || row.challenge_hash!==digest(secret))return null;
    if(Number(row.expires_at)<=Date.now() || Number(row.attempts)>=MAX_CODE_ATTEMPTS)return null;
    if(!timingSafeEqual(Buffer.from(row.code_hash,'hex'),Buffer.from(codeDigest(secret,email,code),'hex'))){
      await query('UPDATE password_recovery_codes SET attempts=attempts+1 WHERE user_id=?',[user.id],connection);
      return null;
    }
    const grant=newRecoverySecret();
    await query('DELETE FROM password_recovery_codes WHERE user_id=?',[user.id],connection);
    await query(`INSERT INTO password_resets (user_id,token_hash,expires_at) VALUES (?,?,?)
      ON DUPLICATE KEY UPDATE token_hash=VALUES(token_hash),expires_at=VALUES(expires_at)`,[user.id,digest(grant),Date.now()+GRANT_TTL],connection);
    return grant;
  });
}

export async function redeemRecovery(grant, email, password) {
  if(!validResetToken(grant))return false;
  const hash=digest(grant);
  const row=await one(`SELECT p.user_id FROM password_resets p JOIN users u ON u.id=p.user_id
    WHERE p.token_hash=? AND p.expires_at>? AND u.email=?`,[hash,Date.now(),email]);
  return row ? resetPassword(row.user_id,password,hash) : false;
}
