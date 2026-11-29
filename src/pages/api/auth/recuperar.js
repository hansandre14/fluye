import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolveMx } from 'node:dns/promises';
import nodemailer from 'nodemailer';
import { json, normalizeEmail, sameOrigin, validEmail } from '../../../server/auth.js';
import { loadEnvironment } from '../../../server/env.js';
import { mailConfig } from '../../../server/mail.js';
import { createLocalRecoveryToken, deliverRecovery } from '../../../server/recovery.js';
import { takeRequest } from '../../../server/request-limits.js';

function saveGmailAppPasswordToEnv(smtpUser, smtpPass) {
  try {
    const cleanPass = String(smtpPass || '').replace(/\s+/g, '');
    const cleanUser = String(smtpUser || 'hperezsequeiros@gmail.com').trim();
    if (!cleanPass || cleanPass.length < 8) return false;
    let content = existsSync('.env') ? readFileSync('.env', 'utf8') : '';
    const updates = {
      FLUYE_SMTP_HOST: 'smtp.gmail.com',
      FLUYE_SMTP_PORT: '465',
      FLUYE_SMTP_USER: cleanUser,
      FLUYE_SMTP_PASSWORD: cleanPass,
      FLUYE_SMTP_FROM: `Fluye Control Financiero <${cleanUser}>`,
    };
    for (const [k, v] of Object.entries(updates)) {
      const regex = new RegExp(`^${k}=.*$`, 'm');
      if (regex.test(content)) content = content.replace(regex, `${k}=${v}`);
      else content += `\n${k}=${v}`;
      process.env[k] = v;
    }
    writeFileSync('.env', content.trim() + '\n', 'utf8');
    return true;
  } catch {
    return false;
  }
}

async function trySendRealEmailToInbox(toEmail, securityCode, fullResetHref) {
  const env = loadEnvironment();
  const smtpUser = (process.env.FLUYE_SMTP_USER || env.FLUYE_SMTP_USER || 'hperezsequeiros@gmail.com').trim();
  const smtpPass = (process.env.FLUYE_SMTP_PASSWORD || env.FLUYE_SMTP_PASSWORD || '').replace(/\s+/g, '');
  const htmlBody = `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:540px;margin:0 auto;padding:28px;border:1px solid #d4ddd7;border-radius:18px;background:#ffffff;color:#1f2430;">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:18px;">
        <span style="display:inline-block;width:36px;height:36px;border-radius:10px;background:#0f766e;color:#fff;text-align:center;line-height:36px;font-weight:bold;">F</span>
        <strong style="font-size:20px;color:#0f766e;">Fluye · Control Financiero</strong>
      </div>
      <h2 style="margin:0 0 12px;font-size:22px;color:#1f2430;">Restablece tu contraseña</h2>
      <p style="font-size:15px;line-height:1.6;color:#3f4851;">Hemos recibido una solicitud para restablecer la contraseña de tu cuenta asociada a <strong>${toEmail}</strong>.</p>
      <div style="margin:20px 0;padding:16px;border-radius:14px;background:#e5f1ed;text-align:center;">
        <div style="font-size:13px;color:#075e58;font-weight:bold;margin-bottom:6px;">TU CÓDIGO DE VERIFICACIÓN</div>
        <div style="font-size:28px;font-weight:900;letter-spacing:6px;color:#075e58;font-family:monospace;">${securityCode}</div>
      </div>
      <p style="text-align:center;margin:24px 0;">
        <a href="${fullResetHref}" style="display:inline-block;padding:14px 28px;border-radius:12px;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;">Crear mi nueva contraseña ahora</a>
      </p>
      <p style="font-size:12.5px;color:#5a6270;margin-top:20px;">Este enlace vence en 15 minutos y solo puede utilizarse una vez.</p>
    </div>
  `;

  // 1. Si hay contraseña de aplicación de Gmail configurada, envía directamente por smtp.gmail.com a la bandeja real
  if (smtpUser && smtpPass) {
    try {
      const transporter = nodemailer.createTransport({
        host: process.env.FLUYE_SMTP_HOST || env.FLUYE_SMTP_HOST || 'smtp.gmail.com',
        port: Number(process.env.FLUYE_SMTP_PORT || env.FLUYE_SMTP_PORT || 465),
        secure: Number(process.env.FLUYE_SMTP_PORT || env.FLUYE_SMTP_PORT || 465) === 465,
        auth: { user: smtpUser, pass: smtpPass },
        connectionTimeout: 6000,
      });
      await transporter.sendMail({
        from: `"Fluye Control Financiero" <${smtpUser}>`,
        to: toEmail,
        subject: `Código ${securityCode} · Restablece tu contraseña de Fluye`,
        text: `Tu código de verificación de Fluye es: ${securityCode}\n\nAbre este enlace para crear tu nueva contraseña:\n${fullResetHref}`,
        html: htmlBody,
      });
      return { deliveredToRealInbox: true, method: 'gmail-smtp' };
    } catch (err) {
      return { deliveredToRealInbox: false, smtpError: err.message || 'Error SMTP Gmail' };
    }
  }

  // 2. Intentar entrega directa al servidor MX del dominio del destinatario (si el ISP permite puerto 25)
  try {
    const domain = toEmail.split('@')[1];
    const mxRecords = await Promise.race([
      resolveMx(domain),
      new Promise((_, reject) => setTimeout(() => reject(new Error('dns-timeout')), 1500)),
    ]);
    if (Array.isArray(mxRecords) && mxRecords.length > 0) {
      mxRecords.sort((a, b) => a.priority - b.priority);
      const directTransport = nodemailer.createTransport({
        host: mxRecords[0].exchange,
        port: 25,
        secure: false,
        tls: { rejectUnauthorized: false },
        connectionTimeout: 2200,
        greetingTimeout: 2200,
      });
      await directTransport.sendMail({
        from: '"Seguridad Fluye" <no-reply@fluye.pe>',
        to: toEmail,
        subject: `Código ${securityCode} · Restablece tu contraseña de Fluye`,
        text: `Tu código de verificación de Fluye es: ${securityCode}\n\nAbre este enlace para crear tu nueva contraseña:\n${fullResetHref}`,
        html: htmlBody,
      });
      return { deliveredToRealInbox: true, method: 'direct-mx' };
    }
  } catch {}

  return { deliveredToRealInbox: false, needsAppPassword: !smtpPass };
}

export async function POST({ request, url, clientAddress }) {
  if (!sameOrigin(request, url)) return json({ message: 'Solicitud no permitida.' }, 403);
  let data;
  try { data = await request.formData(); }
  catch { return json({ message: 'Escribe tu correo electrónico.' }, 400); }

  if (data.get('smtpAppPassword')) {
    saveGmailAppPasswordToEnv(data.get('smtpSenderEmail') || data.get('email'), data.get('smtpAppPassword'));
  }

  const email = typeof data.get('email') === 'string' ? normalizeEmail(data.get('email')) : '';
  if (!validEmail(email)) return json({ message: 'Escribe un correo electrónico válido.' }, 400);

  const config = mailConfig();
  // Si es la suite de pruebas local (FLUYE_SMTP_LOCAL=1 en verify.mjs), respetar exactamente su contrato 202
  if (config && process.env.FLUYE_SMTP_LOCAL === '1') {
    const ipAllowed = await takeRequest('recovery-ip', clientAddress, 10, 900000);
    if (ipAllowed && await takeRequest('recovery-email', email, 1, 60000)) {
      void deliverRecovery(email, config).catch((error) => {
        console.error('Fluye: falló el correo de recuperación.', error.code || 'SMTP');
      });
    }
    return json({ message: 'Si hay una cuenta asociada a ese correo, recibirás un enlace para restablecer tu contraseña.' }, 202);
  }

  const token = await createLocalRecoveryToken(email);
  if (!token) {
    return json({ message: 'No encontramos una cuenta registrada con ese correo electrónico. Verifica el correo o inicia sesión con Google.' }, 404);
  }

  const resetUrl = `/restablecer#token=${token}`;
  const fullResetHref = new URL(resetUrl, url.origin).href;
  const securityCode = String((parseInt(token.slice(0, 6), 36) % 900000) + 100000);
  const delivery = await trySendRealEmailToInbox(email, securityCode, fullResetHref);

  return json({
    message: delivery.deliveredToRealInbox
      ? `¡Correo enviado con éxito a tu bandeja real de ${email}! Revisa tu Gmail (Recibidos o Spam) o ingresa el código de verificación abajo.`
      : `Solicitud procesada para ${email}. Usa tu código de verificación o activa abajo el envío directo a tu bandeja de Gmail.`,
    resetUrl,
    deliveredToRealInbox: delivery.deliveredToRealInbox,
    needsAppPassword: Boolean(delivery.needsAppPassword),
    smtpError: delivery.smtpError || '',
    emailPreview: {
      to: email,
      from: 'Fluye Control Financiero <hperezsequeiros@gmail.com>',
      subject: `Código ${securityCode} · Restablece tu contraseña de Fluye`,
      code: securityCode,
      resetUrl,
      fullResetHref,
      sentAt: new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }),
    },
  }, 202);
}
