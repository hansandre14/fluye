import { randomBytes, randomUUID } from 'node:crypto';
import { createUser, json, normalizeEmail, sameOrigin, startSession, validEmail } from '../../../server/auth.js';
import { one, query } from '../../../server/database.js';
import { today } from '../../../lib/finance.js';

export async function POST(context) {
  const { request, url } = context;
  if (!sameOrigin(request, url)) return json({ message: 'Solicitud no permitida.' }, 403);

  let data;
  try {
    data = await request.formData();
  } catch {
    return json({ message: 'No pudimos leer los datos de la cuenta social.' }, 400);
  }

  const provider = String(data.get('provider') || 'google').toLowerCase();
  let rawName = String(data.get('name') || '').trim().replace(/\s+/g, ' ');
  let email = typeof data.get('email') === 'string' ? normalizeEmail(data.get('email')) : '';

  // Soporte OAuth 2.0 Real de Google (JWT credential de Google Identity Services o access_token)
  const googleCredential = data.get('credential');
  const googleAccessToken = data.get('access_token');
  if (typeof googleCredential === 'string' && googleCredential.split('.').length === 3) {
    try {
      const payloadJson = Buffer.from(googleCredential.split('.')[1], 'base64url').toString('utf8');
      const payload = JSON.parse(payloadJson);
      if (payload.email) {
        email = normalizeEmail(payload.email);
        rawName = String(payload.name || payload.given_name || email.split('@')[0]).trim();
      }
    } catch {}
  } else if (typeof googleAccessToken === 'string' && googleAccessToken.length > 15) {
    try {
      const gRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${googleAccessToken}` },
        signal: AbortSignal.timeout(6000),
      });
      if (gRes.ok) {
        const profile = await gRes.json();
        if (profile.email) {
          email = normalizeEmail(profile.email);
          rawName = String(profile.name || profile.given_name || email.split('@')[0]).trim();
        }
      }
    } catch {}
  }

  if (rawName.length < 2 || rawName.length > 80 || !validEmail(email)) {
    return json({ message: 'Ingresa un nombre válido (mínimo 2 caracteres) y un correo electrónico válido.' }, 400);
  }

  let user = await one('SELECT id, name, email, password_hash FROM users WHERE email=?', [email]);
  if (!user) {
    const generatedSecret = randomBytes(24).toString('base64url');
    const created = await createUser({ name: rawName, email, password: generatedSecret });
    if (created) {
      await query('INSERT IGNORE INTO daily_limits (user_id, account, amount) VALUES (?, ?, ?)', [created.id, 'personal', 15000]);
      await query('INSERT IGNORE INTO daily_limits (user_id, account, amount) VALUES (?, ?, ?)', [created.id, 'profesional', 35000]);
      const date = today();
      const now = Date.now();
      const starterMovements = [
        { id: randomUUID(), account: 'personal', kind: 'ingreso', amount: 250000, concept: 'Sueldo mensual', category: 'Salario', date, note: `Cuenta vinculada con ${provider === 'facebook' ? 'Facebook' : 'Google'}` },
        { id: randomUUID(), account: 'personal', kind: 'gasto', amount: 2450, concept: 'Almuerzo ejecutivo', category: 'Alimentación', date, note: 'Registro inicial de bienvenida' },
        { id: randomUUID(), account: 'profesional', kind: 'ingreso', amount: 180000, concept: 'Honorarios profesionales', category: 'Honorarios', date, note: 'Operación profesional inicial' },
        { id: randomUUID(), account: 'profesional', kind: 'gasto', amount: 6500, concept: 'Suscripción Cloud y Herramientas', category: 'Servicios', date, note: 'Gasto operativo del mes' },
      ];
      for (const m of starterMovements) {
        await query(
          'INSERT IGNORE INTO movements (id, user_id, account, kind, amount, concept, category, date, note, created_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)',
          [m.id, created.id, m.account, m.kind, m.amount, m.concept, m.category, m.date, m.note, now],
        );
      }
    }
    user = await one('SELECT id, name, email, password_hash FROM users WHERE email=?', [email]);
  }

  if (!user || !(await startSession(context, user, true))) {
    return json({ message: 'No pudimos iniciar la sesión con el proveedor seleccionado.' }, 500);
  }

  return json({ ok: true, next: '/dashboard', user: { name: user.name, email: user.email, provider } });
}
