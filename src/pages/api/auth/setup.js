import { sendEmailVerification, setEmailChallenge } from '../../../server/email-verification.js';
import { validPassword } from '../../../lib/passwordPolicy.js';
import { createUser, json, normalizeEmail, sameOrigin, validEmail } from '../../../server/auth.js';
import { takeRequest } from '../../../server/request-limits.js';

export async function POST(context) {
  const {request,url,clientAddress}=context;
  if (!sameOrigin(request, url)) return json({ message: 'Solicitud no permitida.' }, 403);
  let data;
  try { data = await request.formData(); } catch { return json({ message: 'No pudimos leer el formulario.' }, 400); }
  const name = typeof data.get('name') === 'string' ? data.get('name').trim() : '';
  const email = typeof data.get('email') === 'string' ? normalizeEmail(data.get('email')) : '';
  const password = data.get('password');
  if (name.length < 2 || name.length > 80 || !validEmail(email) || !validPassword(password)) {
    return json({ message: 'Escribe tu nombre (2 a 80 caracteres), un correo válido y una contraseña de 10 a 128 caracteres.' }, 400);
  }
  if (data.get('confirm') !== password) return json({ message: 'Las contraseñas no coinciden.' }, 400);
  try {
    if (!await takeRequest('signup-ip', clientAddress, Math.min(100,Math.max(30,Number(process.env.FLUYE_SIGNUP_IP_LIMIT)||40)), 600000)) {
      return json({ message: 'Demasiadas solicitudes. Espera unos minutos e inténtalo de nuevo.' }, 429);
    }
    if(!await takeRequest('signup-email',email,5,3600000))return json({message:'Espera unos minutos antes de volver a intentar.'},429);
    const user = await createUser({ name, email, password });
    const secret=setEmailChallenge(context);
    if(user) await sendEmailVerification(context,user,{secret});
    return json({ok:true,message:'Solicitud recibida. Inicia sesión con tus datos o recupera el acceso si ya tenías una cuenta.'},201);
  } catch {
    return json({ message: 'No pudimos guardar tu cuenta. Inténtalo de nuevo.' }, 500);
  }
}
