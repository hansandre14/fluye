import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { resolve, join, sep, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';

export async function verifyAdminBrowser({origin,cookie,fixtureEmail}) {
  assert.match(fixtureEmail, /^admin-fixture-\d+@example\.invalid$/);
  const executable='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  if(!existsSync(executable))throw Error('Edge no esta disponible para la prueba de navegador.');
  const profile=mkdtempSync(join(tmpdir(),'fluye-admin-browser-'));
  const artifacts=resolve(process.env.FLUYE_BROWSER_ARTIFACTS||join(tmpdir(),'fluye-admin-screenshots'));
  mkdirSync(artifacts,{recursive:true});
  const browser=spawn(executable,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
  let ws;let nextId=0;const pending=new Map();const errors=[];
  async function send(method,params={}){const id=++nextId;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},15000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});}
  async function evaluate(expression){const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));return result.result.value;}
  async function until(expression){for(let i=0;i<80;i++){if(await evaluate(expression))return;await delay(125);}throw Error('Browser condition failed: '+expression);}
  async function navigate(path){await send('Page.navigate',{url:origin+path});await until("document.readyState==='complete' && !!document.querySelector('[data-admin-action]')");await delay(250);}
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
    await navigate('/admin?q=Admin+fixture');
    assert.equal(await evaluate("document.querySelectorAll('.admin-user-table tbody tr').length"),10);
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await screenshot('admin-desktop');
    await evaluate("document.querySelector('[data-admin-action][data-action=suspend] button').click()");
    await until("document.querySelector('[data-admin-confirm]').open");
    assert.ok(await evaluate("document.querySelector('[data-admin-confirm-target]').textContent.includes('@example.invalid')"));
    await screenshot('admin-confirmation');
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await until("!document.querySelector('[data-admin-confirm]').open");
    // Aplicar filtros y confirmar una accion exclusivamente sobre una cuenta QA.
    await evaluate(`document.querySelector('input[name=q]').value=${JSON.stringify(fixtureEmail)};document.querySelector('.admin-filter-form').requestSubmit()`);
    await until("document.readyState==='complete' && document.querySelectorAll('.admin-user-table tbody tr').length===1");
    await evaluate("document.querySelector('[data-admin-action][data-action=suspend] button').click()");
    await until("document.querySelector('[data-admin-confirm]').open");
    await evaluate("document.querySelector('[data-admin-proceed]').click()");
    await until("document.readyState==='complete' && !!document.querySelector('[data-admin-action][data-action=reactivate]')");
    assert.ok(await evaluate("location.search.includes('q=admin-fixture')"));
    await evaluate("document.querySelector('[data-admin-action][data-action=reactivate] button').click()");
    await until("document.querySelector('[data-admin-confirm]').open");
    await evaluate("document.querySelector('[data-admin-proceed]').click()");
    await until("document.readyState==='complete' && !!document.querySelector('[data-admin-action][data-action=suspend]')");
    await navigate('/admin?q=Admin+fixture&pagina=2');
    assert.equal(await evaluate("document.querySelectorAll('.admin-user-table tbody tr').length"),2);
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await navigate('/admin?q='+encodeURIComponent(fixtureEmail));
    assert.equal(await evaluate('innerWidth'),390,'La pagina no debe ampliar el viewport para acomodar contenido');
    assert.ok(await evaluate('document.documentElement.scrollWidth<=390'),'Sin desbordamiento horizontal en movil');
    assert.ok(await evaluate("[...document.querySelectorAll('.admin-topbar button,.admin-topbar a')].filter(e=>e.checkVisibility()).every(e=>{const r=e.getBoundingClientRect();return r.left>=-1&&r.right<=391})"),'Controles superiores visibles');
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.admin-user-table tr')).display"),'block');
    assert.ok(await evaluate("document.querySelector('.admin-mini-btn').getBoundingClientRect().height>=44"));
    await screenshot('admin-mobile');
    await evaluate("document.querySelector('[data-admin-action][data-action=suspend] button').click()");
    await until("document.querySelector('[data-admin-confirm]').open");
    assert.ok(await evaluate("(()=>{const r=document.querySelector('[data-admin-confirm]').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})()"));
    await screenshot('admin-mobile-confirmation');
    await evaluate("document.querySelector('[data-admin-cancel]').click()");
    await evaluate("document.querySelector('[data-lang-option=qu]').click()");
    await delay(500);
    await until("document.readyState==='complete' && document.querySelector('h1').textContent==='Kamachiy'");
    assert.equal(await evaluate('innerWidth'),390);
    assert.ok(await evaluate("document.body.innerText.includes('Ruwaqkuna sinri')"));
    await screenshot('admin-mobile-quechua');
    await evaluate("document.dispatchEvent(new CustomEvent('fluye:settheme',{detail:{theme:'light'}}));document.querySelector('[data-theme-toggle]').click()");
    await until("document.documentElement.dataset.theme==='dark'");
    await screenshot('admin-mobile-dark');
    assert.equal(errors.length,0,JSON.stringify(errors));
    console.log('OK navegador: filtros, paginas, confirmacion/cancelacion, restricciones QA, movil, quechua y modo oscuro.');
    console.log('Capturas:',artifacts);
  }catch(error){try{await screenshot('admin-failure');}catch{}throw error;}
  finally{
    if(ws?.readyState===WebSocket.OPEN){try{await send('Browser.close');}catch{}ws.close();}
    if(browser.exitCode===null)browser.kill();
    for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Browser closed'));}pending.clear();
    await delay(400);
    const target=resolve(profile),allowed=resolve(tmpdir())+sep;
    if(target.startsWith(allowed)&&basename(target).startsWith('fluye-admin-browser-')){try{rmSync(target,{recursive:true,force:true});}catch{}}
  }
}
