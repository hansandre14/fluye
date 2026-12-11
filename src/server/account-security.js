import { loadEnvironment } from './env.js';
export const verifiedEmail = user => Number(user?.email_verified_at || 0) > 0;
export function demonstrationAccount(user) {
 const list=(loadEnvironment().FLUYE_DEMO_EMAILS||'').split(',').map(value=>value.trim().toLowerCase()).filter(Boolean);
 return Boolean(user?.is_demo) || /\.(local|invalid)$/i.test(user?.email||'') || list.includes(user?.email?.toLowerCase());
}
export const productionDemoBlocked = user => loadEnvironment().NODE_ENV==='production' && demonstrationAccount(user);
// Explicit operator opt-in, pinned to one existing account. Never proves mailbox ownership.
export function emailVerificationExempt(user) {
 const id=(loadEnvironment().FLUYE_ADMIN_VERIFICATION_EXCEPTION_ID||'').trim();
 return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  && user?.id===id && user.role==='admin' && user.status!=='suspended'
  && String(user.email||'').trim().toLowerCase()==='admin@fluye.pe'
  && !demonstrationAccount(user);
}
export const needsEmailVerification = user => !emailVerificationExempt(user) && !verifiedEmail(user) && (Boolean(user?.verification_required) || loadEnvironment().NODE_ENV==='production');
