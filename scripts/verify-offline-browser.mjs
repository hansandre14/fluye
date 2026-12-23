import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { resolve, join, sep, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';

export async function verifyOfflineBrowser({origin,cookie,userId,query}) {
  const executable='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  if(!existsSync(executable))throw Error('Edge no esta disponible para la prueba de navegador.');
  const profile=mkdtempSync(join(tmpdir(),'fluye-offline-browser-'));
  const artifacts=resolve(process.env.FLUYE_BROWSER_ARTIFACTS||join(tmpdir(),'fluye-offline-screenshots'));
  mkdirSync(artifacts,{recursive:true});
  const browser=spawn(executable,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
  let ws;let nextId=0;const pending=new Map();const errors=[];
  async function send(method,params={}){const id=++nextId;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},15000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});}
  async function evaluate(expression){let wrapped;try{new Function('return (async()=>('+expression+'))');wrapped='(async()=>{return await ('+expression+');})()';}catch{wrapped='(async()=>{'+expression+'})()';}const result=await send('Runtime.evaluate',{expression:wrapped,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));return result.result.value;}
  async function until(expression){for(let i=0;i<80;i++){if(await evaluate(expression))return;await delay(125);}throw Error('Browser condition failed: '+expression);}
  async function navigate(path){await send('Page.navigate',{url:origin+path});await until("document.readyState==='complete' && !!document.querySelector('[data-user-id]')");await delay(250);}
  async function screenshot(name){const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});writeFileSync(join(artifacts,name+'.png'),Buffer.from(shot.data,'base64'));}
  try{
    let port;
    for(let i=0;i<80;i++){try{port=Number(readFileSync(join(profile,'DevToolsActivePort'),'utf8').split('\n')[0]);if(port)break;}catch{}await delay(125);}
    assert.ok(port,'Edge debe arrancar con un perfil aislado.');
    const tabs=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();
    ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
    ws.addEventListener('message',({data})=>{const message=JSON.parse(data);if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails);const p=pending.get(message.id);if(p){clearTimeout(p.timer);pending.delete(message.id);message.error?p.reject(Error(JSON.stringify(message.error))):p.resolve(message.result);}});
    await send('Page.enable');await send('Runtime.enable');await send('Network.enable');
    await send('Network.setCookie',{name:'fluye_auth',value:cookie.split('=')[1],url:origin,httpOnly:true});
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await navigate('/dashboard');await evaluate('document.fonts.ready');
    assert.equal(await evaluate(`(await import('/pwa/lite-store.js')).offlineStatus(${JSON.stringify(userId)}).then(s=>s.consent)`),false);
    await delay(600);
    assert.equal(await evaluate(`(await import('/pwa/lite-store.js')).getRecord(${JSON.stringify(userId)})`),null,'No hay copia privada automática sin consentimiento');
    await navigate('/configuracion');await evaluate("document.querySelector('[data-settings-tab=data]').click();document.querySelector('[data-offline-authorize]').click()");
    await until("document.querySelector('[data-offline-consent]').open");
    await evaluate("document.querySelector('[name=localPassword]').value='Clave local QA 2026';document.querySelector('[name=consent]').checked=true;document.querySelector('[data-offline-consent-form]').requestSubmit()");
    await until("!document.querySelector('[data-offline-consent]').open && document.querySelector('[data-offline-copy-status]').textContent.includes('Copia cifrada')");
    const movementId=crypto.randomUUID();
    await evaluate(`window.qaId=${JSON.stringify(userId)};window.qaMovement=${JSON.stringify(movementId)};window.qaStore=await import('/pwa/lite-store.js');await qaStore.enqueue(qaId,{action:'crear',id:qaMovement,kind:'gasto',account:'personal',amount:'12.30',concept:'Pendiente cifrado QA',category:'Transporte',date:new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),note:'',capture_source:'manual'})`);
    assert.equal(await evaluate("(await qaStore.offlineStatus(qaId)).pending"),1);
    assert.equal(await evaluate("await new Promise((resolve,reject)=>{const q=indexedDB.open('fluye_lite_v1');q.onsuccess=()=>{const r=q.result.transaction('records').objectStore('records').get('user:'+qaId);r.onsuccess=()=>resolve(JSON.stringify(r.result).includes('Pendiente cifrado QA'));r.onerror=reject;};})"),false,'El concepto no queda en claro en IndexedDB');
    await evaluate("window.qaPendingBlocked=false;try{await qaStore.clearUser(qaId)}catch(e){window.qaPendingBlocked=e.code==='OFFLINE_PENDING'}");assert.equal(await evaluate('qaPendingBlocked'),true);
    await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await send('Page.navigate',{url:origin+'/offline.html'});await until("document.readyState==='complete' && !!document.querySelector('#offline-unlock-form')");
    await until("!document.querySelector('#app').hidden");
    await evaluate(`window.qaId=${JSON.stringify(userId)};window.qaStore=await import('/pwa/lite-store.js');await qaStore.lockUser(qaId)`);
    await until("document.querySelector('#offline-unlock') && !document.querySelector('#offline-unlock').hidden && document.querySelector('#app').hidden");
    assert.equal(await evaluate("document.body.innerText.includes('Pendiente cifrado QA')"),false);
    await evaluate("document.querySelector('#offline-unlock-form [name=password]').value='Clave local equivocada';document.querySelector('#offline-unlock-form').requestSubmit()");
    await until("!document.querySelector('#offline-unlock-error').hidden");
    await evaluate("document.querySelector('#offline-unlock-form [name=password]').value='Clave local QA 2026';document.querySelector('#offline-unlock-form').requestSubmit()");
    await until("!document.querySelector('#app').hidden");await screenshot('offline-unlocked');
    await evaluate(`window.qaId=${JSON.stringify(userId)};window.qaStore=await import('/pwa/lite-store.js')`);
    await evaluate("document.querySelector('[data-view=register]').click();const form=document.querySelector('#entry');form.elements.amount.value='18.50';form.elements.concept.value='Compra offline desde formulario QA';form.elements.category.value='Transporte';form.elements.note.value='Prueba de interfaz sin red';form.requestSubmit()");
    await until("(await qaStore.getRecord(qaId)).pending.length===2");
    const uiMovementId=await evaluate("(await qaStore.getRecord(qaId)).pending.find(item=>item.concept==='Compra offline desde formulario QA').id");
    await send('Page.reload');
    await until("document.readyState==='complete' && document.querySelector('#app') && !document.querySelector('#app').hidden");
    await evaluate(`window.qaId=${JSON.stringify(userId)};window.qaStore=await import('/pwa/lite-store.js')`);
    assert.equal(await evaluate("(await qaStore.getRecord(qaId)).pending.length"),2,'La recarga sin red conserva ambos pendientes');
    await screenshot('offline-form-reload');
    await send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await evaluate(`window.qaId=${JSON.stringify(userId)};window.qaStore=await import('/pwa/lite-store.js');await Promise.all([qaStore.sync(qaId),qaStore.sync(qaId)])`);
    assert.equal(Number((await query('SELECT COUNT(*) AS count FROM movements WHERE id=? AND user_id=?',[movementId,userId]))[0].count),1,'Sincronización concurrente no duplica el UUID');
    assert.equal(Number((await query('SELECT COUNT(*) AS count FROM movements WHERE id=? AND user_id=?',[uiMovementId,userId]))[0].count),1,'El formulario offline se sincroniza una sola vez');
    await query('UPDATE sessions SET expires_at=? WHERE user_id=?',[Date.now()-1,userId]);
    await evaluate("await qaStore.lockUser(qaId);location.reload()");
    await until("document.querySelector('#offline-unlock') && !document.querySelector('#offline-unlock').hidden");
    await evaluate("document.querySelector('#offline-unlock-form [name=password]').value='Clave local QA 2026';document.querySelector('#offline-unlock-form').requestSubmit()");
    await until("!document.querySelector('#offline-unlock-error').hidden");
    assert.ok(await evaluate("document.querySelector('#offline-unlock-error').textContent.includes('sesión')"));
    assert.equal(errors.length,0,JSON.stringify(errors));
    console.log('OK offline navegador: consentimiento, cifrado real, clave incorrecta, bloqueo, pendientes conservados, red caída/restablecida, sincronización idempotente concurrente y sesión vencida.');
  }catch(error){try{await screenshot('offline-failure');}catch{}throw error;}
  finally{
    if(ws?.readyState===WebSocket.OPEN){try{await send('Browser.close');}catch{}ws.close();}
    if(browser.exitCode===null)browser.kill();
    for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Browser closed'));}pending.clear();
    await delay(400);
    const target=resolve(profile),allowed=resolve(tmpdir())+sep;
    if(target.startsWith(allowed)&&basename(target).startsWith('fluye-offline-browser-')){try{rmSync(target,{recursive:true,force:true});}catch{}}
  }
}
