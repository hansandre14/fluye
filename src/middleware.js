import { defineMiddleware } from 'astro:middleware';
import {translateLiteral} from './i18n/messages.js';
import {loadEnvironment} from './server/env.js';
import {startMailWorker} from './server/mail-jobs.js';
import { needsEmailVerification } from './server/account-security.js';
import { currentUser } from './server/auth.js';
import { getLocale, isLocale, LOCALE_COOKIE } from './i18n/index.js';

const PROTECTED_PAGES = new Set(['/dashboard', '/registro', '/movimientos', '/presupuestos', '/configuracion', '/acceso-verificado', '/admin', '/verificar-correo']);
const DYNAMIC_PAGES = new Set(['/', '/login', '/recuperar', '/restablecer', ...PROTECTED_PAGES]);

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;
  if(loadEnvironment().FLUYE_TRUST_PROXY!=='1'&&context.request.headers.has('x-forwarded-for'))return Response.json({message:'Encabezados de proxy no autorizados.'},{status:403});
  if(pathname==='/api/health'||pathname==='/login')startMailWorker();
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
    if(context.locals.user && needsEmailVerification(context.locals.user) && pathname!=='/verificar-correo' && pathname!=='/configuracion') return context.redirect('/verificar-correo');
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
  let response = await next();
  if(context.locals.locale==='qu'&&response.headers.get('content-type')?.includes('application/json')&&(response.status>=400||pathname.startsWith('/api/auth/')||pathname==='/api/seguridad')){
    try{const body=await response.clone().json();if(typeof body.message==='string'){const message=translateLiteral(body.message,'qu');if(message!==body.message){const headers=new Headers(response.headers);headers.delete('Content-Length');response=Response.json({...body,message},{status:response.status,headers});}}}catch{}
  }
  if (DYNAMIC_PAGES.has(pathname) && !response.headers.has('Cache-Control')) {
    response.headers.set('Cache-Control', 'no-store');
  }
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  if(!response.headers.has('Referrer-Policy'))response.headers.set('Referrer-Policy','strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy','camera=(self), microphone=(self), geolocation=()');
  return response;
});
