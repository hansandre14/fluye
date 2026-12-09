import { OAuth2Client } from 'google-auth-library';
import { createUser, json, normalizeEmail, sameOrigin, startSession, validEmail } from '../../../server/auth.js';
import { signInGoogle } from '../../../server/google-auth.js';
import { takeRequest } from '../../../server/request-limits.js';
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
  if(!await takeRequest('google-ip',context.clientAddress,60,600000))return json({message:'Demasiadas solicitudes. Espera unos minutos.'},429);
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
  return signInGoogle(context,profile,{link:data.get('link')==='1'});
}
