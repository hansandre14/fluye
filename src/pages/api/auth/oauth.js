import { randomBytes } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { createUser, json, normalizeEmail, sameOrigin, startSession, validEmail } from '../../../server/auth.js';
import { one, query } from '../../../server/database.js';
import { googleClientId } from '../../../server/env.js';

export async function POST(context) {
  const { request, url } = context;
  if (!sameOrigin(request, url)) return json({ message: 'Solicitud no permitida.' }, 403);
  let data;
  try { data = await request.formData(); }
  catch { return json({ message: 'No pudimos leer los datos de Google.' }, 400); }
  if (data.get('provider') !== 'google') return json({ message: 'Proveedor no disponible.' }, 400);
  const clientId = googleClientId();
  if (!clientId) return json({ message: 'El acceso con Google todavía no está configurado.' }, 503);
  let profile;
  try {
    const client = new OAuth2Client(clientId);
    const credential = data.get('credential');
    const accessToken = data.get('access_token');
    if (typeof credential === 'string' && credential) {
      const ticket = await client.verifyIdToken({ idToken: credential, audience: clientId });
      profile = ticket.getPayload();
    } else if (typeof accessToken === 'string' && accessToken) {
      const info = await client.getTokenInfo(accessToken);
      if (info.aud !== clientId) throw new Error('Invalid audience');
      const response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) throw new Error('Invalid profile');
      profile = await response.json();
      if (info.sub && info.sub !== profile.sub) throw new Error('Invalid subject');
    }
    if (!profile?.sub || profile.email_verified !== true || !validEmail(profile.email)) throw new Error('Unverified email');
  } catch {
    return json({ message: 'No pudimos verificar tu cuenta de Google. Vuelve a intentarlo.' }, 401);
  }
  const email = normalizeEmail(profile.email);
  const name = String(profile.name || profile.given_name || email.split('@')[0]).trim().replace(/\s+/g, ' ').slice(0, 80);
  let user = await one('SELECT id, name, email, password_hash, role, status FROM users WHERE email=?', [email]);
  if (!user) {
    const created = await createUser({ name: name.length >= 2 ? name : 'Usuario', email, password: randomBytes(32).toString('base64url') });
    if (created) {
      await query('INSERT IGNORE INTO daily_limits (user_id, account, amount) VALUES (?, ?, ?)', [created.id, 'personal', 15000]);
      await query('INSERT IGNORE INTO daily_limits (user_id, account, amount) VALUES (?, ?, ?)', [created.id, 'profesional', 35000]);
    }
    user = await one('SELECT id, name, email, password_hash, role, status FROM users WHERE email=?', [email]);
  }
  if (user?.status === 'suspended') {
    return json({ message: 'Tu cuenta ha sido suspendida temporalmente. Contacta al administrador.' }, 403);
  }
  if (!user || !(await startSession(context, user, true))) return json({ message: 'No pudimos iniciar la sesión.' }, 500);
  return json({ ok: true, next: user.role === 'admin' ? '/admin' : '/dashboard' });
}
