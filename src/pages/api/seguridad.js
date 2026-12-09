import { validPassword } from '../../lib/passwordPolicy.js';
import { createHash } from 'node:crypto';
import { SESSION_COOKIE, currentUser, json, sameOrigin, startSession } from '../../server/auth.js';
import { one, query, transaction } from '../../server/database.js';
import { hashPassword, verifyPassword } from '../../server/passwords.js';
import { mailConfig, sendMail } from '../../server/mail.js';
import { takeRequest } from '../../server/request-limits.js';
import { dashboardData } from '../../server/movements.js';
import { soles } from '../../lib/finance.js';

export async function POST(context) {
  const { request, url, cookies } = context;
  if (!sameOrigin(request, url)) {
    return json({ message: 'Solicitud no permitida.' }, 403);
  }

  const user = await currentUser(context);
  if (!user) {
    return json({ message: 'Tu sesión expiró. Vuelve a iniciar sesión.' }, 401);
  }

  let data;
  try {
    data = await request.formData();
  } catch {
    return json({ message: 'No pudimos leer los datos enviados.' }, 400);
  }

  const action = String(data.get('action') || '');

  if (action === 'change-password') {
    if (!await takeRequest('change-password',user.id,5,900000)) return json({message:'Espera unos minutos antes de volver a intentar.'},429);
    const currentPassword = String(data.get('currentPassword') || '');
    const newPassword = String(data.get('newPassword') || '');
    const confirmPassword = String(data.get('confirmPassword') || '');

    if (!currentPassword) {
      return json({ message: 'Escribe tu contraseña actual.' }, 400);
    }
    if (!validPassword(newPassword)) {
      return json({ message: 'La nueva contraseña debe tener entre 10 y 128 caracteres.' }, 400);
    }
    if (newPassword !== confirmPassword) {
      return json({ message: 'Las contraseñas nuevas no coinciden.' }, 400);
    }

    const stored = await one('SELECT id, email, password_hash FROM users WHERE id = ?', [user.id]);
    if (!stored) {
      return json({ message: 'No encontramos tu cuenta.' }, 404);
    }
    const valid = await verifyPassword(currentPassword, stored.password_hash);
    if (!valid) {
      return json({
        message: 'La contraseña actual no es correcta. Si ingresaste con Google y nunca definiste clave, usa "Recuperar contraseña".',
      }, 400);
    }

    const nextHash = await hashPassword(newPassword);
    const changed = await transaction(async connection => {
      const current = await one('SELECT password_hash,status FROM users WHERE id=? FOR UPDATE', [user.id], connection);
      if (!current || current.status !== 'active' || current.password_hash !== stored.password_hash) return false;
      await query('UPDATE users SET password_hash=? WHERE id=?', [nextHash, user.id], connection);
      await query('DELETE FROM sessions WHERE user_id=?', [user.id], connection);
      await query('DELETE FROM password_resets WHERE user_id=?', [user.id], connection);
      await query('DELETE FROM password_recovery_codes WHERE user_id=?', [user.id], connection);
      return true;
    });
    if (!changed || !await startSession(context, { ...user, password_hash: nextHash }, false)) {
      return json({ message: 'Tu sesión cambió. Vuelve a iniciar sesión.' }, 409);
    }
    return json({ ok: true, message: 'Tu contraseña se actualizó correctamente.' });
  }

  if (action === 'close-other-sessions') {
    const token = cookies.get(SESSION_COOKIE)?.value || '';
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const result = await query('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', [user.id, tokenHash]);
    const closed = Number(result?.affectedRows || 0);
    return json({
      ok: true,
      closed,
      message: closed > 0
        ? `Se cerraron ${closed} ${closed === 1 ? 'sesión abierta' : 'sesiones abiertas'} en otros dispositivos.`
        : 'No había otras sesiones abiertas en otros dispositivos.',
    });
  }

  if (action === 'send-summary') {
    if (user.role === 'admin') {
      return json({ message: 'La cuenta de administración no tiene movimientos financieros personales.' }, 403);
    }
    const cfg = mailConfig();
    if (!cfg) {
      return json({ message: 'El envío de correos aún no está configurado en el servidor.' }, 503);
    }
    if (!await takeRequest('summary-email', user.id, 2, 60000)) return json({ message: 'Espera un minuto antes de solicitar otro resumen.' }, 429);
    const [personal, profesional] = await Promise.all([
      dashboardData(user.id, 'personal'),
      dashboardData(user.id, 'profesional'),
    ]);

    const subject = 'Tu resumen financiero · Fluye';
    const text = [
      `Hola ${user.name},`,
      '',
      'Aquí tienes el resumen actual de tus cuentas en Fluye:',
      `- Cuenta Personal: Saldo ${soles(personal.balance)} · Ingresos ${soles(personal.income)} · Gastos ${soles(personal.expenses)} · Disponible hoy ${soles(personal.available)}`,
      `- Cuenta Profesional: Saldo ${soles(profesional.balance)} · Ingresos ${soles(profesional.income)} · Gastos ${soles(profesional.expenses)} · Disponible hoy ${soles(profesional.available)}`,
      '',
      `Puedes revisar todos tus detalles en ${cfg.origin}/dashboard`,
    ].join('\n');

    const safeName = user.name.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1f2430;background:#ffffff;border:1px solid #e2e5de;border-radius:16px;">
        <h2 style="margin:0 0 8px;color:#0f7972;">Resumen financiero de Fluye</h2>
        <p style="margin:0 0 18px;color:#5a6270;">Hola <strong>${safeName}</strong>, este es tu estado actual:</p>
        <div style="padding:14px 16px;border-radius:12px;background:#e5f1ed;margin-bottom:12px;">
          <strong style="color:#075e58;">Cuenta Personal</strong><br/>
          Saldo: <strong>${soles(personal.balance)}</strong> · Ingresos: ${soles(personal.income)} · Gastos: ${soles(personal.expenses)}
        </div>
        <div style="padding:14px 16px;border-radius:12px;background:#dbeafe;margin-bottom:18px;">
          <strong style="color:#1e40af;">Cuenta Profesional</strong><br/>
          Saldo: <strong>${soles(profesional.balance)}</strong> · Ingresos: ${soles(profesional.income)} · Gastos: ${soles(profesional.expenses)}
        </div>
        <a href="${cfg.origin}/dashboard" style="display:inline-block;padding:10px 18px;background:#0f7972;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:bold;">Abrir Fluye</a>
      </div>
    `;

    try {
      await sendMail(cfg, { from: cfg.from, to: user.email, subject, text, html });
      return json({ ok: true, message: `Enviamos tu resumen actualizado a ${user.email}.` });
    } catch {
      return json({ message: 'No pudimos enviar el correo en este momento. Intenta más tarde.' }, 502);
    }
  }

  return json({ message: 'Acción no reconocida.' }, 400);
}
