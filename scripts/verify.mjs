import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';
import { closeDatabase, database, databaseConfig, one, query } from '../src/server/database.js';
import { SMTPServer } from 'smtp-server';
import { today } from '../src/lib/finance.js';
import { performAdminAction, getAdminDashboardData } from '../src/server/admin.js';

const project = fileURLToPath(new URL('../', import.meta.url));
const main = databaseConfig();
const testSchema = process.env.FLUYE_TEST_MYSQL_DATABASE;
if (!testSchema?.endsWith('_pruebas') || testSchema === main.database) {
  throw new Error('Configura una base MySQL separada en FLUYE_TEST_MYSQL_DATABASE, terminada en _pruebas.');
}
process.env.FLUYE_MYSQL_DATABASE = testSchema;
const lock = await (await database()).getConnection();
const { acquired } = await one('SELECT GET_LOCK(?, 0) AS acquired', ['fluye-verify-' + testSchema], lock);
if (!acquired || (await one('SELECT COUNT(*) AS total FROM users')).total !== 0) {
  lock.release();
  await closeDatabase();
  throw new Error('La base de pruebas debe estar vacía y sin otra verificación en curso.');
}
const password = randomBytes(24).toString('base64url');
const email = 'cuenta-qa@fluye.local';
const reservation = createServer();
await new Promise((resolve, reject) => { reservation.once('error', reject); reservation.listen(0, '127.0.0.1', resolve); });
const { port } = reservation.address();
await new Promise((resolve) => reservation.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const inbox = [];
const mailRecords = [];
const adminFixtures = [];
const smtp = new SMTPServer({
  authOptional: true,
  disabledCommands: ['STARTTLS'],
  onData(stream, _session, callback) {
    const chunks = [];
    stream.on('data', (chunk) => chunks.push(chunk));
    stream.on('error', callback);
    stream.on('end', () => {
      const message = Buffer.concat(chunks).toString('utf8');
      const body = message.slice(message.indexOf('\r\n\r\n') + 4);
      const decoded=Buffer.from(body, 'base64').toString('utf8');
      if(!decoded.startsWith('Tu código de verificación'))inbox.push(decoded);mailRecords.push({to:_session.envelope.rcptTo.map(recipient=>recipient.address),text:decoded});
      callback();
    });
  },
});
await new Promise((resolve, reject) => {
  smtp.once('error', reject);
  smtp.listen(0, '127.0.0.1', resolve);
});
const smtpPort = smtp.server.address().port;
let server;
let output = '';
async function start() {
  let startupError;
  server = spawn(process.execPath, ['dist/server/entry.mjs'], {
    cwd: project,
    env: {
      ...process.env, HOST: '127.0.0.1', PORT: String(port), FLUYE_MAIL_PROVIDER: 'smtp', GOOGLE_CLIENT_ID: 'fluye-test.apps.googleusercontent.com',
      FLUYE_PUBLIC_ORIGIN: origin, FLUYE_SMTP_HOST: '127.0.0.1',
      FLUYE_SMTP_PORT: String(smtpPort), FLUYE_SMTP_FROM: 'Fluye QA <qa@fluye.local>', FLUYE_SMTP_LOCAL: '1',
    },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.on('error', (error) => { startupError = error; });
  server.stdout.on('data', (data) => { output += data; });
  server.stderr.on('data', (data) => { output += data; });
  for (let i = 0; i < 80; i++) {
    if (startupError) throw startupError;
    if (server.exitCode !== null) throw new Error(`El servidor terminó: ${output}`);
    try { const response = await get('/api/health'); if (response.ok) { await response.arrayBuffer(); return; } } catch {}
    await delay(100);
  }
  throw new Error(`El servidor no arrancó: ${output}`);
}
async function stop() {
  if (server && server.exitCode === null && server.signalCode === null) {
    const exited = new Promise((resolve) => server.once('exit', resolve));
    server.kill(); await exited;
  }
  server=undefined;
}
const get = (path, cookie = '') => fetch(`${origin}${path}`, { headers: { cookie }, redirect: 'manual', signal: AbortSignal.timeout(5000) });
const post = (path, body, cookie = '', requestOrigin = origin) => fetch(`${origin}${path}`, {
  method: 'POST', headers: { origin: requestOrigin, cookie }, body: new URLSearchParams(body), redirect: 'manual', signal: AbortSignal.timeout(10000),
});
function cookieOf(response) { return response.headers.getSetCookie().find((value) => value.startsWith('fluye_auth='))?.split(';')[0] || ''; }
const login = (secret = password, cookie = '', remember = false) => post('/api/auth/login', { email: email.toUpperCase(), password: secret, ...(remember ? { remember: 'on' } : {}) }, cookie);
try {
  await start();
  const home = await get('/');
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.match(html, /lang="es-PE"/);
  assert.match(html, /Crear cuenta/);
  assert.equal(home.headers.get('cache-control'), 'no-store');
  assert.equal((await get('/ruta-inexistente')).status, 404);
  assert.equal((await get('/acceso-verificado')).status, 302);
  assert.equal((await get('/dashboard')).status, 302);
  assert.equal((await get('/registro')).status, 302);
  assert.equal((await get('/movimientos')).status, 302);
  const health1 = await (await get('/api/health')).json();
  assert.equal(health1.database, 'mysql');
  await delay(25);
  const health2 = await (await get('/api/health')).json();
  assert.ok(Date.parse(health2.timestamp) > Date.parse(health1.timestamp));

  const account = { name: 'Cuenta QA', email, password, confirm: password };
  assert.equal((await post('/api/auth/setup', account, '', 'https://otro.example')).status, 403);
  assert.equal((await post('/api/auth/setup', { ...account, password: 'corta', confirm: 'corta' })).status, 400);
  assert.equal((await post('/api/auth/setup', { ...account, confirm: 'no-coincide' })).status, 400);
  const initial = await Promise.all([post('/api/auth/setup', account), post('/api/auth/setup', account)]);
  assert.deepEqual(initial.map((response) => response.status).sort(), [201, 201]);
  assert.equal((await post('/api/auth/setup', { ...account, email: email.toUpperCase() })).status, 201);
  assert.equal((await post('/api/auth/setup', { ...account, email: 'otra@fluye.local' })).status, 201);
  await query('UPDATE users SET email_verified_at=?,verification_required=0 WHERE email IN (?,?)',[Date.now(),email,'otra@fluye.local']);
  const saved = await one('SELECT * FROM users WHERE email=?', [email]);
  assert.notEqual(saved.password_hash, password);
  assert.match(saved.password_hash, /^scrypt\$/);
  assert.ok(!saved.password_hash.includes(password));

  assert.equal((await post('/api/auth/login', { email, password }, '', 'https://otro.example')).status, 403);
  assert.equal((await post('/api/auth/login', { email: 'invalido', password: '' })).status, 400);
  const wrong = await login('incorrecta');
  assert.equal(wrong.status, 401);
  assert.match((await wrong.json()).message, /2 intentos/);
  const again = await login('incorrecta');
  assert.equal(again.status, 401);
  assert.match((await again.json()).message, /1 intento/);
  const locked = await login('incorrecta');
  assert.equal(locked.status, 429);
  assert.ok(Number(locked.headers.get('retry-after')) > 0);
  await stop(); await start();
  assert.equal((await login()).status, 429, 'El bloqueo debe persistir tras borrar cookies y reiniciar.');
  await query('UPDATE login_attempts SET blocked_until=?', [Date.now() - 1000]);
  const correct = await login();
  assert.equal(correct.status, 200);
  const firstCookie = cookieOf(correct);
  assert.ok(firstCookie);
  const header = correct.headers.get('set-cookie');
  assert.match(header, /HttpOnly/i); assert.match(header, /SameSite=Lax/i);
  assert.doesNotMatch(header, /Max-Age|Expires=/i, 'Sin Recordarme, la cookie debe terminar con el navegador.');
  assert.equal((await get('/', firstCookie)).status, 200);
  assert.equal((await get('/login', firstCookie)).status, 302);
  const authorized = await get('/acceso-verificado', firstCookie);
  assert.equal(authorized.status, 200);
  assert.match(await authorized.text(), /Cuenta QA/);
  assert.equal(authorized.headers.get('cache-control'), 'no-store');
  const storedSession = await one('SELECT * FROM sessions');
  assert.notEqual(storedSession.token_hash, firstCookie.split('=')[1]);
  assert.ok(storedSession.expires_at - Date.now() <= 3600000);

  const date = today();
  const move = async (body, cookie = firstCookie) => {
    const data = { action: 'crear', returnTo: '/dashboard', ...body };
    if (['editar','eliminar','deshacer'].includes(data.action) && !Object.hasOwn(body,'version')) {
      const revision = await one('SELECT version,account FROM movements WHERE id=?',[data.id]);
      if (revision) Object.assign(data,{version:revision.version,original_account:revision.account,mutation_id:randomUUID()});
    }
    return post('/api/movimientos',data,cookie);
  };
  const expense = { id: randomUUID(), account: 'personal', kind: 'gasto', amount: '63,00', concept: 'Almuerzo de prueba', category: 'Alimentación', date, note: '=1+1' };
  const income = { id: randomUUID(), account: 'personal', kind: 'ingreso', amount: '3200', concept: 'Nómina de prueba', category: 'Salario', date };
  assert.match(await (await get('/dashboard', firstCookie)).text(), /Aún no hay movimientos/);
  assert.equal((await move(expense, '')).status, 401);
  assert.equal((await post('/api/movimientos', expense, firstCookie, 'https://otro.example')).status, 403);
  assert.equal((await move({ ...expense, amount: '0' })).status, 400);
  assert.equal((await move({ ...expense, date: '2026-02-30' })).status, 400);
  assert.equal((await move({ ...expense, category: 'Salario' })).status, 400);
  assert.equal((await move(income)).status, 303);
  assert.equal((await move(expense)).status, 303);
  assert.equal((await move(expense)).status, 303);
  assert.equal((await one('SELECT COUNT(*) AS n FROM movements')).n, 2, 'Reintentar el guardado no debe duplicar el movimiento.');
  assert.equal((await move({ ...expense, amount: '80' })).status, 409);
  assert.equal((await post('/api/movimientos',{...expense,action:'editar',amount:'70'},firstCookie)).status,409,'Missing revision must not bypass conflict protection');
  const dashboard = await (await get('/dashboard', firstCookie)).text();
  assert.match(dashboard, /data-testid="available">S\/ 87\.00/);
  assert.match(dashboard, /Almuerzo de prueba/);
  assert.match(dashboard, /S\/ 3,137\.00/);
  const register = await get('/registro', firstCookie);
  assert.equal(register.status, 200);
  assert.match(await register.text(), /Registro manual/);
  assert.equal((await post('/api/preferencias', { action: 'limit', amount: '200', account: 'personal' }, firstCookie)).status, 303);
  assert.match(await (await get('/dashboard', firstCookie)).text(), /data-testid="available">S\/ 137\.00/);
  assert.equal((await move({ ...income, id: randomUUID(), account: 'profesional', concept: 'Venta profesional' })).status, 303);
  const professional = await (await get('/dashboard?cuenta=profesional', firstCookie)).text();
  assert.match(professional, /Venta profesional/);
  assert.match(professional, /data-testid="available">S\/ 150\.00/);
  assert.doesNotMatch(professional.split('recent-list')[1]?.split('</ul>')[0] || '', /Almuerzo de prueba/);

  const filterQuery = '?cuenta=personal&q=ALIMENTACION&categoria=Alimentaci%C3%B3n&tipo=gasto&min=60&max=70&desde=' + date + '&hasta=' + date;
  const filtered = await (await get('/movimientos' + filterQuery, firstCookie)).text();
  const table = filtered.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/)?.[1];
  assert.match(table, /Almuerzo de prueba/);
  assert.doesNotMatch(table, /Nómina de prueba/);
  assert.match(await (await get('/movimientos?min=80&max=50', firstCookie)).text(), /Revisa los rangos/);
  const csv = await get('/api/movimientos/exportar' + filterQuery, firstCookie);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /^text\/csv/);
  const contents = await csv.text();
  assert.match(contents, /Almuerzo de prueba/);
  assert.match(contents, /"'=1\+1"/);
  assert.doesNotMatch(contents, /Nómina de prueba/);
  const privacy = await post('/api/preferencias', { action: 'privacy', hidden: '1', returnTo: '/dashboard' }, firstCookie);
  const hiddenCookie = firstCookie + '; ' + privacy.headers.getSetCookie().find((value) => value.startsWith('fluye_privacidad=')).split(';')[0];
  assert.match(await (await get('/dashboard', hiddenCookie)).text(), /S\/ ••••/);
  assert.doesNotMatch(await (await get('/dashboard', hiddenCookie)).text(), /S\/ 137\.00|S\/ 3,137\.00/);
  assert.equal((await get('/api/movimientos/exportar', hiddenCookie)).status, 403);

  const foreignUser = (await one('SELECT id FROM users WHERE email=?', ['otra@fluye.local'])).id;
  const foreignMovement = randomUUID();
  await query(`INSERT INTO movements (id,user_id,account,kind,amount,concept,category,date,created_at)
    VALUES (?,?,'personal','gasto',100,'Movimiento ajeno','Alimentación',?,?)`, [foreignMovement, foreignUser, date, Date.now()]);
  assert.doesNotMatch(await (await get('/movimientos', firstCookie)).text(), /Movimiento ajeno/);
  assert.equal((await move({ action: 'eliminar', id: foreignMovement })).status, 409);
  assert.equal((await move({ ...expense, action: 'editar', id: foreignMovement })).status, 409);

  assert.equal((await move({ ...expense, action: 'editar', amount: '70', concept: 'Almuerzo editado' })).status, 303);
  assert.match(await (await get('/dashboard', firstCookie)).text(), /data-testid="available">S\/ 130\.00/);
  const deleted = await move({ action: 'eliminar', id: expense.id, returnTo: '/movimientos' });
  assert.equal(deleted.status, 303);
  assert.match(await (await get(deleted.headers.get('location'), firstCookie)).text(), /Deshacer/);
  assert.match(await (await get('/dashboard', firstCookie)).text(), /data-testid="available">S\/ 200\.00/);
  assert.equal((await move({ action: 'deshacer', id: expense.id })).status, 303);
  assert.match(await (await get('/dashboard', firstCookie)).text(), /Almuerzo editado/);
  assert.equal((await move({ action: 'eliminar', id: expense.id })).status, 303);
  await query('UPDATE movements SET deleted_at=? WHERE id=?', [Date.now() - 11000, expense.id]);
  assert.equal((await move({ action: 'deshacer', id: expense.id })).status, 409);

  for (let index = 0; index < 6; index++) {
    assert.equal((await move({ ...income, id: randomUUID(), amount: '0.01', concept: 'Ingreso adicional ' + index })).status, 303);
  }
  const secondPage = await (await get('/movimientos?pagina=2', firstCookie)).text();
  assert.match(secondPage, /Mostrando 7–7 de 7 movimientos/);
  assert.match(secondPage, /Nómina de prueba/);

  await stop(); await start();
  assert.equal((await get('/acceso-verificado', firstCookie)).status, 200, 'La sesión debe sobrevivir al reinicio del servidor.');
  assert.match(await (await get('/movimientos?pagina=2', firstCookie)).text(), /Nómina de prueba/, 'El historial debe persistir después de reiniciar.');
  assert.equal((await get('/acceso-verificado', 'fluye_auth=token-falso')).status, 302);

  const remembered = await login(password, firstCookie, true);
  assert.equal(remembered.status, 200);
  assert.match(remembered.headers.get('set-cookie'), /Max-Age=604800/i);
  const secondCookie = cookieOf(remembered);
  assert.notEqual(secondCookie, firstCookie);
  assert.equal((await get('/acceso-verificado', firstCookie)).status, 302, 'El token anterior debe invalidarse al iniciar una sesión nueva.');
  assert.equal((await get('/acceso-verificado', secondCookie)).status, 200);
  assert.equal((await post('/api/auth/logout', {}, secondCookie, 'https://otro.example')).status, 403);
  assert.equal((await get('/acceso-verificado', secondCookie)).status, 200);
  const loggedOut = await post('/api/auth/logout', {}, secondCookie);
  assert.equal(loggedOut.status, 303);
  assert.equal((await get('/acceso-verificado', secondCookie)).status, 302);

  const lastLogin = await login();
  const lastCookie = cookieOf(lastLogin);
  await query('UPDATE sessions SET expires_at=?', [Date.now() - 1000]);
  assert.equal((await get('/acceso-verificado', lastCookie)).status, 302, 'Una sesión caducada debe rechazarse.');
  assert.equal((await login('Fluye2026!')).status, 401, 'La contraseña fija de demostración anterior ya no debe servir.');
  const prior = cookieOf(await login());
  const newPassword = randomBytes(24).toString('base64url');
  const recoveryPage=await get('/recuperar');
  assert.equal(recoveryPage.headers.get('referrer-policy'),'no-referrer');
  assert.match(await recoveryPage.text(),/Enviar código/);
  assert.equal((await get('/restablecer')).status,302);
  const challengeCookie = response => response.headers.getSetCookie().find(value=>value.startsWith('fluye_recovery_challenge='))?.split(';')[0]||'';
  const grantCookie = response => response.headers.getSetCookie().find(value=>value.startsWith('fluye_recovery_grant='))?.split(';')[0]||'';
  const requestRecovery = address => post('/api/auth/recuperar',{email:address});
  const verifyCode = (address,code,cookie) => post('/api/auth/verificar-codigo',{email:address,code},cookie);
  const reset = (cookie,address=email,secret=newPassword) => post('/api/auth/restablecer',{email:address,password:secret,confirm:secret},cookie);
  const clearRecoveryLimits = () => query('UPDATE request_limits SET expires_at=?',[Date.now()-1]);
  async function emailCode(index){
    for(let i=0;i<100&&!inbox[index];i++)await delay(50);
    const code=inbox[index]?.match(/es: (\d{6})/)?.[1];
    assert.ok(code,'Debe llegar el codigo de seis digitos al SMTP de prueba.');
    assert.doesNotMatch(inbox[index],/https?:|#token=/);return code;
  }
  // Simula un servidor ya iniciado antes de instalar el nuevo esquema. Solo la base QA.
  await query('DROP TABLE password_recovery_codes');
  const actual=await requestRecovery(email);const firstChallenge=challengeCookie(actual);
  const unknown=await requestRecovery('desconocido@fluye.local');
  assert.equal(actual.status,202);assert.equal(unknown.status,202);
  assert.deepEqual(await actual.clone().json(),await unknown.json());
  assert.deepEqual(Object.keys(await actual.json()),['message'],'No se devuelven codigos ni permisos en JSON.');
  const setCookie=actual.headers.getSetCookie().find(value=>value.startsWith('fluye_recovery_challenge='));
  assert.match(setCookie,/HttpOnly/i);assert.match(setCookie,/SameSite=Strict/i);
  assert.equal((await post('/api/auth/oauth',{provider:'google',name:'Suplantacion',email})).status,401);
  const forged='e30.'+Buffer.from(JSON.stringify({email,email_verified:true,sub:'forged'})).toString('base64url')+'.forged';
  assert.equal((await post('/api/auth/oauth',{provider:'google',credential:forged})).status,401);
  assert.equal((await post('/api/auth/oauth',{provider:'facebook',name:'Suplantacion',email})).status,400);
  assert.equal((await requestRecovery(email)).status,429,'No se permite reenviar antes de un minuto.');
  const expired=await emailCode(0);assert.equal(inbox.length,1);
  assert.ok(await one('SELECT 1 AS ready FROM password_recovery_codes LIMIT 1'),'La solicitud crea la tabla faltante antes de aceptarse.');
  const stored=await one('SELECT code_hash,challenge_hash FROM password_recovery_codes WHERE user_id=?',[saved.id]);
  assert.notEqual(stored.code_hash,expired);assert.notEqual(stored.challenge_hash,firstChallenge.split('=')[1]);
  assert.equal((await verifyCode('otra@fluye.local',expired,firstChallenge)).status,400);
  assert.equal((await post('/api/auth/verificar-codigo',{email,code:expired},firstChallenge,'https://other.example')).status,403);
  assert.equal((await reset(firstChallenge)).status,400,'No se puede saltar la verificacion.');
  assert.equal((await post('/api/auth/restablecer',{token:'a'.repeat(43),password:newPassword,confirm:newPassword})).status,400,'Los enlaces anteriores no autorizan el cambio.');
  await query('UPDATE password_recovery_codes SET expires_at=? WHERE user_id=?',[Date.now()-1,saved.id]);
  assert.equal((await verifyCode(email,expired,firstChallenge)).status,400);
  await clearRecoveryLimits();const second=await requestRecovery(email);const secondChallenge=challengeCookie(second);
  const secondCode=await emailCode(1);
  assert.equal((await verifyCode(email,expired,firstChallenge)).status,400,'Reenviar invalida el desafio anterior.');
  const wrongCode=secondCode==='000000'?'111111':'000000';
  for(let i=0;i<5;i++)assert.equal((await verifyCode(email,wrongCode,secondChallenge)).status,400);
  assert.equal((await one('SELECT attempts FROM password_recovery_codes WHERE user_id=?',[saved.id])).attempts,5);
  assert.equal((await verifyCode(email,secondCode,secondChallenge)).status,400,'Cinco fallos invalidan el codigo aunque luego sea correcto.');
  await clearRecoveryLimits();const third=await requestRecovery(email);const thirdChallenge=challengeCookie(third);
  const thirdCode=await emailCode(2);
  const verifications=await Promise.all([verifyCode(email,thirdCode,thirdChallenge),verifyCode(email,thirdCode,thirdChallenge)]);
  assert.deepEqual(verifications.map(response=>response.status).sort(),[200,400]);
  const verified=verifications.find(response=>response.status===200);const thirdGrant=grantCookie(verified);
  assert.deepEqual(await verified.json(),{ok:true});
  assert.match(verified.headers.getSetCookie().find(value=>value.startsWith('fluye_recovery_grant=')),/HttpOnly/i);
  assert.equal((await reset(thirdGrant,'otra@fluye.local')).status,400,'El permiso no sirve para otra cuenta.');
  await query('UPDATE password_resets SET expires_at=? WHERE user_id=?',[Date.now()-1,saved.id]);
  assert.equal((await reset(thirdGrant)).status,400,'El permiso de cambio tambien vence.');
  await clearRecoveryLimits();const fourth=await requestRecovery(email);const fourthCode=await emailCode(3);
  const fourthVerified=await verifyCode(email,fourthCode,challengeCookie(fourth));const finalGrant=grantCookie(fourthVerified);
  assert.equal(fourthVerified.status,200);
  const redemption=await Promise.all([reset(finalGrant),reset(finalGrant)]);
  assert.deepEqual(redemption.map(response=>response.status).sort(),[200,400]);
  assert.equal((await get('/dashboard',prior)).status,302);
  assert.equal((await login()).status,401);
  const resetSession=await login(newPassword);assert.equal(resetSession.status,200);
  assert.equal((await one('SELECT role FROM users WHERE id=?',[saved.id])).role,'user');
  assert.match(await (await get('/movimientos?pagina=2',cookieOf(resetSession))).text(),/Nómina de prueba/);
  console.log('OK: codigo de seis digitos, cuenta y navegador vinculados, expiracion, cinco intentos, reenvio y uso unico concurrente.');
  const beforeSummary = inbox.length;
  assert.equal((await post('/api/seguridad', { action: 'send-summary' }, cookieOf(resetSession))).status, 200);
  assert.equal(inbox.length, beforeSummary + 1, 'El resumen debe llegar realmente al servidor SMTP de prueba.');
  const changedPassword = randomBytes(24).toString('base64url');
  const otherSession = cookieOf(await login(newPassword));
  await clearRecoveryLimits();const pendingIndex=inbox.length;
  const pendingRecovery=await requestRecovery(email);const pendingCode=await emailCode(pendingIndex);
  const pendingVerification=await verifyCode(email,pendingCode,challengeCookie(pendingRecovery));
  assert.equal(pendingVerification.status,200);
  const pendingGrant=grantCookie(pendingVerification);

  assert.equal((await post('/api/seguridad', { action: 'change-password', currentPassword: newPassword, newPassword: changedPassword, confirmPassword: changedPassword }, cookieOf(resetSession))).status, 200);
  assert.equal((await get('/dashboard', otherSession)).status, 302, 'Cambiar contraseña revoca las otras sesiones.');
  assert.equal((await reset(pendingGrant)).status,400,'Cambiar la contraseña desde el perfil revoca recuperaciones pendientes.');
  const {verifySecurity}=await import('./verify-security.mjs');
  await verifySecurity({origin,post,get,query,one,mailRecords,fixtures:adminFixtures,password});
  const ordinaryCookie = cookieOf(await login(changedPassword));
  assert.equal((await get('/admin', ordinaryCookie)).status, 302);
  const adminUser = await one('SELECT id,email FROM users WHERE email=?', ['otra@fluye.local']);
  await query("UPDATE users SET role='admin' WHERE id=?", [adminUser.id]);
  const adminLogin = await post('/api/auth/login', {email:adminUser.email,password});
  assert.equal(adminLogin.status,200);
  const adminCookie = cookieOf(adminLogin);
  if(process.env.FLUYE_BROWSER_REDESIGN==='1') {
    const {verifyRedesignBrowser}=await import('./verify-redesign-browser.mjs');
    await verifyRedesignBrowser({origin,cookie:ordinaryCookie,adminCookie});
  }
  const panel = await get('/admin',adminCookie);
  assert.equal(panel.status,200);
  const panelHtml = await panel.text();
  assert.match(panelHtml,/Directorio de usuarios/);
  assert.match(panelHtml,/data-admin-confirm/);
  const adminPost = (body,cookie=adminCookie,requestOrigin=origin) => fetch(origin+'/api/admin', {
    method:'POST',headers:{accept:'application/json',origin:requestOrigin,cookie},
    body:new URLSearchParams({confirmed:'1',...body}),redirect:'manual',signal:AbortSignal.timeout(15000),
  });
  assert.equal((await adminPost({action:'suspend',userId:saved.id},ordinaryCookie)).status,403);
  assert.equal((await adminPost({action:'suspend',userId:saved.id},adminCookie,'https://other.example')).status,403);
  assert.equal((await adminPost({action:'suspend',userId:saved.id,confirmed:'0'})).status,400);
  assert.equal((await adminPost({action:'toggle-status',userId:saved.id})).status,400);
  assert.equal((await adminPost({action:'suspend',userId:adminUser.id,expectedStatus:'active'})).status,400);
  const beforeLogs = Number((await one('SELECT COUNT(*) AS total FROM admin_audit_logs')).total);
  const concurrent = await Promise.all([adminPost({action:'suspend',userId:saved.id,expectedStatus:'active'}),adminPost({action:'suspend',userId:saved.id,expectedStatus:'active'})]);
  assert.deepEqual(concurrent.map(r=>r.status),[200,200]);
  assert.equal((await one('SELECT status FROM users WHERE id=?',[saved.id])).status,'suspended');
  assert.equal(Number((await one('SELECT COUNT(*) AS total FROM admin_audit_logs')).total),beforeLogs+1,'Reintentar no duplica la auditoria.');
  assert.equal((await get('/dashboard',ordinaryCookie)).status,302);
  assert.equal((await adminPost({action:'reactivate',userId:saved.id,expectedStatus:'active'})).status,409);
  assert.equal((await adminPost({action:'reactivate',userId:saved.id,expectedStatus:'suspended'})).status,200);
  await assert.rejects(performAdminAction({admin:{id:adminUser.id,email:'x'.repeat(300)},action:'suspend',targetUserId:saved.id,expectedStatus:'active'}));
  assert.equal((await one('SELECT status FROM users WHERE id=?',[saved.id])).status,'active','Si falla la auditoria, se revierte la suspension.');
  for(let i=0;i<12;i++){
    const id=randomUUID();adminFixtures.push(id);
    await query('INSERT INTO users (id,name,email,password_hash,created_at) VALUES (?,?,?,?,?)',[id,'Admin fixture '+i,'admin-fixture-'+i+'@example.invalid',saved.password_hash,Date.now()+i]);
  }
  const directory=await getAdminDashboardData(new URLSearchParams({q:'Admin fixture',pagina:'2'}));
  assert.equal(directory.usersPage.total,12);assert.equal(directory.users.length,2);
  const literal=await getAdminDashboardData(new URLSearchParams({q:'%'}));
  assert.equal(literal.usersPage.total,0,'La busqueda trata % como texto.');
  const history=await getAdminDashboardData(new URLSearchParams({historial:email,accion:'RESTRINGIR_CUENTA'}));
  assert.equal(history.auditPage.total,1);
  const invalidRange=await getAdminDashboardData(new URLSearchParams({desde:'2026-12-31',hasta:'2026-01-01'}));
  assert.equal(invalidRange.filters.invalidRange,true);assert.equal(invalidRange.auditLogs.length,0);
  const quPanel=await (await get('/admin?lang=qu',adminCookie)).text();
  assert.match(quPanel,/Ruwaqkuna sinri/);
  const mailboxCount=inbox.length;
  assert.equal((await adminPost({action:'check-smtp'})).status,200);
  assert.equal(inbox.length,mailboxCount,'Verificar SMTP no envia mensajes.');
  const service=await one('SELECT state FROM admin_service_checks WHERE service=?',['smtp']);
  assert.equal(service.state,'ok');
  const channels=await one("SELECT COUNT(*) AS total FROM movements WHERE user_id=? AND capture_source='manual'",[saved.id]);
  assert.ok(Number(channels.total)>0);
  if(process.env.FLUYE_BROWSER_ADMIN==='1') {
    const {verifyAdminBrowser}=await import('./verify-admin-browser.mjs');
    await verifyAdminBrowser({origin,cookie:adminCookie,fixtureEmail:'admin-fixture-0@example.invalid'});
  }
  // Veinte cuentas independientes comparten la misma IP de presentacion.
  await clearRecoveryLimits();
  const loadUsers=[];
  for(let i=0;i<20;i++){
    const id=randomUUID(),address=`recovery-load-${i}@example.invalid`,role=i%5===0?'admin':'user',state=i===2?'suspended':'active';
    adminFixtures.push(id);loadUsers.push({id,email:address,role,status:state});
    await query('INSERT INTO users (id,name,email,password_hash,role,status,created_at) VALUES (?,?,?,?,?,?,?)',[id,'Recovery fixture '+i,address,saved.password_hash,role,state,Date.now()]);
  }
  const loadStart=mailRecords.length;
  const requests=await Promise.all(loadUsers.map(user=>requestRecovery(user.email)));
  assert.ok(requests.every(response=>response.status===202),'Veinte solicitudes desde una IP deben funcionar.');
  for(let i=0;i<100&&mailRecords.length<loadStart+20;i++)await delay(50);
  const loadMessages=mailRecords.slice(loadStart);
  const checks=await Promise.all(loadUsers.map((user,i)=>{
    const body=loadMessages.find(record=>record.to.includes(user.email));
    const code=body?.text.match(/es: (\d{6})/)?.[1];assert.ok(code,'Correo independiente por cuenta.');
    return verifyCode(user.email,code,challengeCookie(requests[i]));
  }));
  assert.ok(checks.every(response=>response.status===200));
  assert.equal((await reset(grantCookie(checks[0]),loadUsers[1].email)).status,400);
  for(const i of [0,1,2]){
    const passwordForUser=randomBytes(24).toString('base64url');
    assert.equal((await reset(grantCookie(checks[i]),loadUsers[i].email,passwordForUser)).status,200);
    const accountState=await one('SELECT role,status FROM users WHERE id=?',[loadUsers[i].id]);
    assert.equal(accountState.role,loadUsers[i].role);assert.equal(accountState.status,loadUsers[i].status);
  }
  // Solicitar un nuevo codigo revoca un permiso que ya estaba verificado.
  await clearRecoveryLimits();
  const resent=await requestRecovery(loadUsers[3].email);assert.equal(resent.status,202);
  for(let i=0;i<100&&!mailRecords.slice(loadStart+20).some(record=>record.to.includes(loadUsers[3].email));i++)await delay(50);
  assert.equal((await reset(grantCookie(checks[3]),loadUsers[3].email)).status,400);
  console.log('OK: 20 recuperaciones independientes desde una IP; roles y suspensiones se conservan.');
  if(process.env.FLUYE_BROWSER_RECOVERY==='1'){
    const id=randomUUID(),address='recovery-browser@example.invalid';adminFixtures.push(id);
    await query('INSERT INTO users (id,name,email,password_hash,created_at) VALUES (?,?,?,?,?)',[id,'Recovery browser fixture',address,saved.password_hash,Date.now()]);
    const {verifyRecoveryBrowser}=await import('./verify-recovery-browser.mjs');
    await verifyRecoveryBrowser({origin,email:address,password:randomBytes(24).toString('base64url'),readCode:async()=>{
      for(let i=0;i<100;i++){const body=mailRecords.find(record=>record.to.includes(address));if(body)return body.text.match(/es: (\d{6})/)[1];await delay(50);}throw Error('No llego el codigo QA.');
    }});
  }
  const {verifyExcel}=await import('./verify-excel.mjs');
  await verifyExcel({post,get,cookie:cookieOf(await login(changedPassword))});
  const {verifyConcurrency}=await import('./verify-concurrency.mjs');
  await verifyConcurrency({origin,post,get,one,query,mailRecords,fixtures:adminFixtures,password});
  if(process.env.FLUYE_BROWSER_OFFLINE==='1'){
    const offlineEmail='offline-qa@example.invalid';await post('/api/auth/setup',{name:'Offline QA',email:offlineEmail,password,confirm:password});
    const offlineUser=await one('SELECT id FROM users WHERE email=?',[offlineEmail]);adminFixtures.push(offlineUser.id);
    await query('UPDATE users SET email_verified_at=?,verification_required=0 WHERE id=?',[Date.now(),offlineUser.id]);
    const offlineCookie=cookieOf(await post('/api/auth/login',{email:offlineEmail,password}));
    const {verifyOfflineBrowser}=await import('./verify-offline-browser.mjs');await verifyOfflineBrowser({origin,cookie:offlineCookie,userId:offlineUser.id,query});
  }
  await stop();
  const {verifyMailJobs}=await import('./verify-mail-jobs.mjs');
  await verifyMailJobs({query,one,userId:saved.id});
  const {verifyBackup}=await import('./verify-backup.mjs');
  await verifyBackup(await database(),databaseConfig());
  console.log('OK: permisos admin, confirmacion, acciones idempotentes, rollback de auditoria, filtros, paginacion, idioma y SMTP real sin envio.');
  console.log('OK: correo de resumen enviado y cambio de contraseña revoca otras sesiones.');
  console.log('OK: registro en MySQL, acceso, correo SMTP recibido, codigo vencido, uso único concurrente y revocación de sesiones.');
  console.log('OK: Dashboard, límite diario, privacidad, registro idempotente, cuentas separadas, aislamiento de usuario, filtros, paginación, CSV, edición, eliminación y deshacer.');
} catch (error) {
  console.error(output); throw error;
} finally {
  await stop();
  await new Promise((resolve) => smtp.close(resolve));
  try {
    for (const id of adminFixtures) await query('DELETE FROM users WHERE id=?',[id]);
    await query('DELETE FROM admin_audit_logs');
    await query('DELETE FROM admin_service_checks');
    await query('DELETE FROM users WHERE email IN (?, ?)', [email, 'otra@fluye.local']);
    await query('DELETE FROM login_attempts');
    await query('DELETE FROM request_limits');
    await query('SELECT RELEASE_LOCK(?)', ['fluye-verify-' + testSchema], lock);
  } finally {
    lock.release();
    await closeDatabase();
  }
}
