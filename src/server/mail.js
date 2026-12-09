import nodemailer from 'nodemailer';
import { loadEnvironment, publicOrigin } from './env.js';

const emailPattern = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const mailError = (code) => Object.assign(new Error('No se pudo completar la operación de correo.'), { code });

export function mailConfig() {
  const env = loadEnvironment();
  const origin = publicOrigin();
  if (!origin) return null;
  const provider = (env.FLUYE_MAIL_PROVIDER || 'smtp').trim().toLowerCase();
  if (provider === 'brevo') {
    const apiKey = (env.BREVO_API_KEY || '').trim();
    const from = (env.FLUYE_MAIL_FROM || '').trim();
    const name = (env.FLUYE_MAIL_NAME || 'Fluye').trim();
    if (!apiKey || /\s/.test(apiKey) || !emailPattern.test(from) || /[\r\n]/.test(name)) return null;
    return { provider, origin, from, name: name.slice(0, 100), apiKey };
  }
  if (provider !== 'smtp') return null;
  const host = env.FLUYE_SMTP_HOST;
  const from = env.FLUYE_SMTP_FROM;
  if (!host || !from || /[\r\n]/.test(from)) return null;
  const port = Number(env.FLUYE_SMTP_PORT || 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  const local = env.FLUYE_SMTP_LOCAL === '1' && ['127.0.0.1', 'localhost'].includes(host)
    && ['127.0.0.1', 'localhost'].includes(origin.hostname);
  if (!local && (!env.FLUYE_SMTP_USER || !env.FLUYE_SMTP_PASSWORD)) return null;
  return { provider, origin, from, transport: {
    host, port, secure: port === 465, requireTLS: port !== 465 && !local,
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000,
    ...(local ? {} : { auth: { user: env.FLUYE_SMTP_USER, pass: env.FLUYE_SMTP_PASSWORD } }),
  } };
}

// La URL del proveedor es fija: las claves nunca se envian a un host configurable.
async function brevoRequest(config, path, payload) {
  let response;
  try {
    response = await fetch('https://api.brevo.com/v3/' + path, {
      method: payload ? 'POST' : 'GET', redirect: 'error',
      headers: { 'api-key': config.apiKey, Accept: 'application/json', ...(payload ? { 'Content-Type': 'application/json' } : {}) },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
      signal: AbortSignal.timeout(12000),
    });
  } catch { throw mailError('MAIL_API_UNREACHABLE'); }
  if (!response.ok) {
    const code = response.status === 401 || response.status === 403 ? 'MAIL_API_AUTH'
      : response.status === 429 ? 'MAIL_API_LIMIT' : 'MAIL_API_REJECTED';
    // No propagar respuestas externas: podrian contener correos, enlaces o claves.
    throw mailError(code);
  }
  try { return await response.json(); }
  catch { throw mailError('MAIL_API_RESPONSE'); }
}

export async function sendMail(config, message) {
  if (!config) throw mailError('MAIL_NOT_CONFIGURED');
  if (config.provider === 'brevo') {
    if (!emailPattern.test(message.to || '') || typeof message.subject !== 'string'
      || /[\r\n]/.test(message.subject)) throw mailError('MAIL_INVALID_MESSAGE');
    const result = await brevoRequest(config, 'smtp/email', {
      sender: { email: config.from, name: config.name }, to: [{ email: message.to }], subject: message.subject,
      ...(message.text ? { textContent: message.text } : {}),
      ...(message.html ? { htmlContent: message.html } : {}),
    });
    if (typeof result.messageId !== 'string' || !result.messageId) throw mailError('MAIL_API_RESPONSE');
    return { messageId: result.messageId };
  }
  const transport = nodemailer.createTransport(config.transport);
  try { return await transport.sendMail({ ...message, from: config.from }); }
  finally { transport.close(); }
}

// Diagnostico sin enviar mensajes. No certifica entrega a la bandeja final.
export async function checkMailConfiguration(config) {
  if (!config) throw mailError('MAIL_NOT_CONFIGURED');
  if (config.provider === 'brevo') {
    const data = await brevoRequest(config, 'senders');
    if (!data.senders?.some(sender => sender.email?.toLowerCase() === config.from.toLowerCase() && sender.active === true)) {
      throw mailError('MAIL_SENDER_UNVERIFIED');
    }
    return;
  }
  const transport = nodemailer.createTransport(config.transport);
  try { await transport.verify(); }
  finally { transport.close(); }
}

export async function sendRecoveryMail(config, email, code) {
  if (!/^\d{6}$/.test(code)) throw mailError('MAIL_INVALID_MESSAGE');
  await sendMail(config, {
    to: email, subject: 'Tu código para recuperar Fluye', textEncoding: 'base64',
    text: `Tu código de recuperación de Fluye es: ${code}\n\nIntroduce los 6 dígitos en la página de Fluye donde solicitaste la recuperación.\n\nEl código vence en 10 minutos, permite hasta 5 intentos y sirve una sola vez. Si solicitas otro, el anterior deja de funcionar. Si no lo solicitaste, ignora este mensaje. No compartas este código.`,
  });
}
