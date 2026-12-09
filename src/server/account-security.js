import { loadEnvironment } from './env.js';
export const verifiedEmail = user => Number(user?.email_verified_at || 0) > 0;
export function demonstrationAccount(user) {
 const list=(loadEnvironment().FLUYE_DEMO_EMAILS||'').split(',').map(value=>value.trim().toLowerCase()).filter(Boolean);
 return Boolean(user?.is_demo) || /\.(local|invalid)$/i.test(user?.email||'') || list.includes(user?.email?.toLowerCase());
}
export const productionDemoBlocked = user => loadEnvironment().NODE_ENV==='production' && demonstrationAccount(user);
export const needsEmailVerification = user => !verifiedEmail(user) && (Boolean(user?.verification_required) || loadEnvironment().NODE_ENV==='production');
