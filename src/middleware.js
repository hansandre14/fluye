import { defineMiddleware } from 'astro:middleware';
import { currentUser } from './server/auth.js';
import { getLocale, isLocale, LOCALE_COOKIE } from './i18n/index.js';

const PROTECTED_PAGES = new Set(['/dashboard', '/registro', '/movimientos', '/presupuestos', '/configuracion', '/acceso-verificado', '/admin']);
const DYNAMIC_PAGES = new Set(['/', '/login', '/recuperar', '/restablecer', ...PROTECTED_PAGES]);

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;
  if (pathname === '/' && (context.url.searchParams.has('cuenta') || context.url.searchParams.has('clave'))) return context.redirect('/login' + context.url.search);
  context.locals.locale = getLocale(context);
  const requestedLocale = context.url.searchParams.get('lang');
  if (isLocale(requestedLocale)) context.cookies.set(LOCALE_COOKIE, requestedLocale, {
    path: '/', maxAge: 31536000, sameSite: 'lax', secure: context.url.protocol === 'https:',
  });
  if (PROTECTED_PAGES.has(pathname) || pathname === '/login') {
    context.locals.user = await currentUser(context);
    if (PROTECTED_PAGES.has(pathname) && !context.locals.user) {
      return context.redirect('/login');
    }
    const isAdmin = context.locals.user?.role === 'admin';
    if (pathname === '/admin' && !isAdmin) {
      return context.redirect('/dashboard');
    }
    if (isAdmin && ['/dashboard', '/registro', '/movimientos', '/presupuestos'].includes(pathname)) {
      return context.redirect('/admin');
    }
    if (pathname === '/login' && context.locals.user) {
      return context.redirect(isAdmin ? '/admin' : '/dashboard');
    }
  }
  const response = await next();
  if (DYNAMIC_PAGES.has(pathname) && !response.headers.has('Cache-Control')) {
    response.headers.set('Cache-Control', 'no-store');
  }
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  return response;
});
