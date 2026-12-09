import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { resolve, join, sep, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';

export async function verifyRedesignBrowser({origin,cookie,adminCookie}) {
  const executable='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  if(!existsSync(executable))throw Error('Edge no esta disponible para la prueba de navegador.');
  const profile=mkdtempSync(join(tmpdir(),'fluye-redesign-browser-'));
  const artifacts=resolve(process.env.FLUYE_BROWSER_ARTIFACTS||join(tmpdir(),'fluye-redesign-screenshots'));
  mkdirSync(artifacts,{recursive:true});
  const browser=spawn(executable,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
  let ws;let nextId=0;const pending=new Map();const errors=[];
  async function send(method,params={}){const id=++nextId;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},15000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});}
  async function evaluate(expression){const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));return result.result.value;}
  async function until(expression){for(let i=0;i<80;i++){if(await evaluate(expression))return;await delay(125);}throw Error('Browser condition failed: '+expression);}
  async function navigate(path,selector){await send('Page.navigate',{url:origin+path});await until(`document.readyState==='complete' && location.pathname===${JSON.stringify(path.split('?')[0])} && !!document.querySelector(${JSON.stringify(selector)})`);await evaluate('document.fonts.ready');await delay(300);}
  async function viewport(width){await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<768});}
  async function checkWidth(width,label){assert.equal(await evaluate('innerWidth'),width,label+' viewport');const overflow=await evaluate('document.documentElement.scrollWidth');assert.ok(overflow<=width,label+' overflow '+overflow+'/'+width);}
  async function screenshot(name){const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(join(artifacts,name+'.png'),Buffer.from(shot.data,'base64'));}
  try{
    let port;
    for(let i=0;i<80;i++){try{port=Number(readFileSync(join(profile,'DevToolsActivePort'),'utf8').split('\n')[0]);if(port)break;}catch{}await delay(125);}
    assert.ok(port,'Edge debe arrancar con un perfil aislado.');
    const tabs=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();
    ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
    ws.addEventListener('message',({data})=>{const message=JSON.parse(data);if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails);const p=pending.get(message.id);if(p){clearTimeout(p.timer);pending.delete(message.id);message.error?p.reject(Error(JSON.stringify(message.error))):p.resolve(message.result);}});
    await send('Page.enable');await send('Runtime.enable');await send('Network.enable');
    for(const width of [320,375,390,768,1024,1440,1920]) {
      await viewport(width);
      await navigate('/','.welcome');
      await checkWidth(width,'welcome');
      if(width<1001){await evaluate("document.querySelector('[data-welcome-menu]').click()");assert.equal(await evaluate("document.querySelector('[data-welcome-menu]').getAttribute('aria-expanded')"),'true');assert.ok(await evaluate("document.querySelector('.welcome-header nav').checkVisibility()"));await evaluate("document.querySelector('.welcome-header nav a').click()");assert.equal(await evaluate("document.querySelector('[data-welcome-menu]').getAttribute('aria-expanded')"),'false');}
      await navigate('/login','#login-form');await evaluate("document.dispatchEvent(new CustomEvent('fluye:settheme',{detail:{theme:'light'}}))");
      await checkWidth(width,'login');
      assert.ok(await evaluate("(()=>{const a=document.querySelector('#submit-login'),b=document.querySelector('.auth-login-divider'),c=document.querySelector('.login-panel [data-open-oauth]');return !!(a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING)&&!!(b.compareDocumentPosition(c)&Node.DOCUMENT_POSITION_FOLLOWING)&&b.textContent.trim()==='o continuar con'})()"));
      if(width===1440||width===320)await screenshot('login-'+width);
      await evaluate("document.querySelector('#toggle-password').click()");assert.equal(await evaluate("document.querySelector('#password').type"),'text');
      await evaluate("document.querySelector('[data-open-setup]').click()");await until("document.querySelector('#setup-dialog').open");await checkWidth(width,'signup');assert.ok(await evaluate("(()=>{const r=document.querySelector('#setup-dialog').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})()"));await evaluate("document.querySelector('#setup-dialog').close()");
    }
    await viewport(1440);await navigate('/','.welcome');await evaluate("document.dispatchEvent(new CustomEvent('fluye:settheme',{detail:{theme:'light'}}))");await screenshot('welcome-desktop');
    await evaluate("document.dispatchEvent(new CustomEvent('fluye:settheme',{detail:{theme:'dark'}}))");await screenshot('welcome-dark');
    await evaluate("document.dispatchEvent(new CustomEvent('fluye:settheme',{detail:{theme:'light'}}))");
    await send('Network.setCookie',{name:'fluye_auth',value:cookie.split('=')[1],url:origin,httpOnly:true});
    await navigate('/dashboard','.dashboard-grid');
    // A committed mutation still succeeds if IndexedDB is unavailable/locked.
    const brokenStorage="indexedDB.open=()=>{throw new DOMException('QA local storage unavailable','InvalidStateError')};";
    await evaluate(brokenStorage+"document.querySelector('[data-open-dialog=limit-dialog]').click();const f=document.querySelector('#limit-dialog form');f.elements.amount.value='173.25';f.requestSubmit()");
    await until("!document.querySelector('#limit-dialog')?.open && document.querySelector('#limit-dialog [name=amount]')?.value==='173.25'");
    await evaluate(brokenStorage+"document.querySelector('[data-open-dialog=movement-dialog][data-capture-mode=manual]').click();const f=document.querySelector('[data-movement-form]');f.elements.amount.value='7.35';f.elements.concept.value='QA committed storage failure';f.elements.amount.dispatchEvent(new Event('input',{bubbles:true}));f.requestSubmit()");
    await until("!document.querySelector('#movement-dialog')?.open && document.body.textContent.includes('QA committed storage failure')");
    await navigate('/movimientos?q=QA%20committed%20storage%20failure','.history-table');
    await evaluate(brokenStorage+"const row=[...document.querySelectorAll('tr')].find(n=>n.textContent.includes('QA committed storage failure'));row.querySelector('[data-open-dialog=delete-dialog]').click();document.querySelector('#delete-dialog form').requestSubmit()");
    await until("!document.querySelector('#delete-dialog')?.open && !document.querySelector('tbody')?.textContent.includes('QA committed storage failure')");
    await navigate('/dashboard','.dashboard-grid');
    console.log('OK mutaciones navegador: limite, gasto y eliminacion se confirman sin recarga manual incluso con IndexedDB no disponible.');
    await evaluate("document.dispatchEvent(new CustomEvent('fluye:settheme',{detail:{theme:'dark'}}))");
    await delay(350);
    const dashboardDark=await evaluate("({background:getComputedStyle(document.body).backgroundColor,card:getComputedStyle(document.querySelector('.finance-card')).backgroundColor})");
    await navigate('/configuracion','.settings-grid');
    assert.deepEqual(await evaluate("({background:getComputedStyle(document.body).backgroundColor,card:getComputedStyle(document.querySelector('.settings-content')).backgroundColor})"),dashboardDark,'El perfil debe conservar la paleta oscura del dashboard');
    await screenshot('profile-original-dark');
    await evaluate("document.dispatchEvent(new CustomEvent('fluye:settheme',{detail:{theme:'light'}}))");
    for(const width of [320,375,390,768,1024,1440,1920]) {
      await viewport(width);await navigate('/configuracion','.settings-grid');await checkWidth(width,'settings');
      assert.equal(await evaluate("document.querySelectorAll('.finance-nav>a').length"),4);
      for(const tab of ['profile','account','notifications','security','currency','data']) {
        await evaluate(`document.querySelector('[data-settings-tab="${tab}"]').click()`);assert.equal(await evaluate(`document.querySelector('[data-settings-section="${tab}"]').hidden`),false);await checkWidth(width,'settings-'+tab);
      }
      await evaluate("document.querySelector('[data-settings-tab=profile]').click()");
      if(width===320||width===1440)await screenshot('profile-'+width);
    }
    await evaluate("document.querySelector('[data-settings-tab=profile]').focus()");
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowDown',code:'ArrowDown'});
    assert.equal(await evaluate("document.activeElement.dataset.settingsTab"),'account');
    assert.equal(await evaluate("document.querySelector('[data-settings-tab=account]').getAttribute('aria-selected')"),'true');
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Home',code:'Home'});
    assert.equal(await evaluate("document.activeElement.dataset.settingsTab"),'profile');
    await navigate('/registro','#movement-dialog');
    await evaluate("window.SpeechRecognition=class{start(){window.qaSpeech=this;}stop(){this.onend?.();}};document.querySelector('[data-toggle-capture=voice]').click();document.querySelector('[data-start-voice]').click();window.qaSpeech.onresult({results:[[{transcript:'Recibí mil quinientos soles por honorarios ayer'}]]});window.qaSpeech.stop()");
    assert.equal(await evaluate("document.querySelector('#movement-dialog [name=amount]').value"),'1500.00');
    assert.equal(await evaluate("document.querySelector('#movement-dialog [name=kind]:checked').value"),'ingreso');
    assert.equal(await evaluate("document.querySelector('#movement-dialog [name=capture_source]').value"),'voice');
    await evaluate("document.querySelector('[data-start-voice]').click();window.qaSpeech.onresult({results:[[{transcript:'Gasté veinte o treinta soles la semana pasada'}]]});window.qaSpeech.stop()");
    assert.equal(await evaluate("document.querySelector('#movement-dialog [name=amount]').value"),'');
    assert.equal(await evaluate("document.querySelector('#movement-dialog [name=date]').value"),'');
    assert.ok(await evaluate("document.querySelector('[data-use-voice]').disabled"));
    assert.ok(await evaluate("location.pathname==='/registro'"),'El dictado no debe guardar ni navegar automáticamente');
    await navigate('/configuracion','.settings-grid');
    await viewport(1440);await evaluate("document.querySelector('[data-settings-theme]').value='dark';document.querySelector('[data-settings-theme]').dispatchEvent(new Event('change',{bubbles:true}))");await until("document.documentElement.dataset.theme==='dark'");await screenshot('profile-dark');
    await evaluate("document.querySelector('[data-contrast-toggle]').click()");assert.equal(await evaluate('document.documentElement.dataset.contrast'),'high');await screenshot('profile-high-contrast');await evaluate("document.querySelector('[data-contrast-toggle]').click();document.dispatchEvent(new CustomEvent('fluye:settheme',{detail:{theme:'light'}}))");
    await send('Network.setCookie',{name:'fluye_auth',value:adminCookie.split('=')[1],url:origin,httpOnly:true});
    for(const width of [320,375,390,768,1024,1440,1920]){await viewport(width);await navigate('/admin','.admin-redesign');await checkWidth(width,'admin');assert.equal(await evaluate("document.querySelectorAll('.admin-kpi-card').length"),4);if(width===320||width===1440)await screenshot('admin-'+width);}
    await navigate('/configuracion','.settings-grid');assert.equal(await evaluate("document.querySelectorAll('[data-settings-tab]').length"),2);assert.ok(await evaluate("!document.querySelector('[data-settings-tab=data]')"));await screenshot('admin-account');
    assert.equal(errors.length,0,JSON.stringify(errors));
    console.log('OK visual: bienvenida, login/separador/registro, seis pestañas de perfil y administración a 320/375/390/768/1024/1440/1920 px; temas y contraste; navegación inferior intacta.');
    console.log('Capturas del rediseño:',artifacts);
  }catch(error){try{await screenshot('redesign-failure');}catch{}throw error;}
  finally{
    if(ws?.readyState===WebSocket.OPEN){try{await send('Browser.close');}catch{}ws.close();}
    if(browser.exitCode===null)browser.kill();
    for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Browser closed'));}pending.clear();
    await delay(400);
    const target=resolve(profile),allowed=resolve(tmpdir())+sep;
    if(target.startsWith(allowed)&&basename(target).startsWith('fluye-redesign-browser-')){try{rmSync(target,{recursive:true,force:true});}catch{}}
  }
}
