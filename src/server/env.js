import { loadEnvFile } from 'node:process';

export const DEFAULT_GOOGLE_CLIENT_ID = '653170645702-d2ou1q4mlh35t2ffe5o54v5pjq26onhc.apps.googleusercontent.com';

export function loadEnvironment() {
  try { loadEnvFile(); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  return process.env;
}

export function googleClientId() {
  const configured = (loadEnvironment().GOOGLE_CLIENT_ID || '').trim();
  return configured || (loadEnvironment().NODE_ENV==='production'?'':DEFAULT_GOOGLE_CLIENT_ID);
}

export function publicOrigin() {
  const value = loadEnvironment().FLUYE_PUBLIC_ORIGIN;
  if (!value) return null;
  try {
    const url = new URL(value);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    if (url.protocol === 'https:' || (local && url.protocol === 'http:')) return url;
  } catch { /* La configuración se valida antes de enviar un enlace. */ }
  return null;
}
