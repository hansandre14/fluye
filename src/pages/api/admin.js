import { currentUser, json, sameOrigin } from '../../server/auth.js';
import { performAdminAction } from '../../server/admin.js';

export async function POST(context) {
  const { request, url } = context;
  const wantsJson = request.headers.get('accept')?.includes('application/json');

  if (!sameOrigin(request, url)) {
    return json({ message: 'Solicitud no permitida.' }, 403);
  }

  const user = await currentUser(context);
  if (!user) {
    return wantsJson ? json({ message: 'Sesión expirada.' }, 401) : context.redirect('/login');
  }
  if (user.role !== 'admin') {
    return wantsJson ? json({ message: 'Acceso restringido a administradores.' }, 403) : context.redirect('/dashboard');
  }

  let data;
  try {
    data = await request.formData();
  } catch {
    return json({ message: 'No pudimos leer la solicitud administrativa.' }, 400);
  }

  const action = String(data.get('action') || '');
  const targetUserId = String(data.get('userId') || '');
  const result = await performAdminAction({ admin: user, action, targetUserId });

  if (!result.ok) {
    if (wantsJson) return json({ message: result.message }, result.status || 400);
    return context.redirect('/admin?error=' + encodeURIComponent(result.message));
  }

  if (wantsJson) return json({ ok: true, message: result.message });
  return context.redirect('/admin?aviso=' + encodeURIComponent(result.message));
}
