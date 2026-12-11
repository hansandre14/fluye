import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { resolve, join, sep, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';

export async function verifyRecoveryBrowser({origin,email,password,readCode}) {
  assert.equal(email,'recovery-browser@example.invalid');
  const executable='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  if(!existsSync(executable))throw Error('Edge no esta disponible para la prueba de navegador.');
  const profile=mkdtempSync(join(tmpdir(),'fluye-recovery-browser-'));
  const artifacts=resolve(process.env.FLUYE_RECOVERY_ARTIFACTS||join(tmpdir(),'fluye-recovery-screenshots'));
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
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await send('Page.navigate',{url:origin+'/login'});
    await until("document.readyState==='complete' && !!document.querySelector('#login-form')");
    await evaluate("document.dispatchEvent(new CustomEvent('fluye:settheme',{detail:{theme:'dark'}}))");await delay(250);
    const loginDark=await evaluate("(()=>{const css=s=>getComputedStyle(document.querySelector(s));return {page:css('.login-area').backgroundColor,card:css('.login-panel').backgroundColor,ink:css('.login-panel').color,border:css('.login-panel').borderTopColor,inputBorder:css('.auth-redesign .input-wrap').borderTopColor,button:css('#submit-login').backgroundColor,buttonImage:css('#submit-login').backgroundImage}})()");
    await screenshot('login-dark-reference');
    await send('Page.navigate',{url:origin+'/recuperar'});
    await until("document.readyState==='complete' && !!document.querySelector('[data-recovery-flow]')");
    await evaluate("document.dispatchEvent(new CustomEvent('fluye:settheme',{detail:{theme:'light'}}))");
    await evaluate('document.fonts.ready');
    await screenshot('recovery-email-desktop');
    await evaluate("document.querySelector('[data-theme-toggle]').click()");
    assert.equal(await evaluate('document.documentElement.dataset.theme'),'dark');
    const recoveryDark=await evaluate("(()=>{const css=s=>getComputedStyle(document.querySelector(s));return {page:css('.recovery-shell').backgroundColor,card:css('.recovery-card').backgroundColor,ink:css('.recovery-card').color,border:css('.recovery-card').borderTopColor,inputBorder:css('#recovery-email').borderTopColor,button:css('[data-recovery-stage=email] .recovery-primary').backgroundColor,buttonImage:css('[data-recovery-stage=email] .recovery-primary').backgroundImage}})()");
    assert.deepEqual(recoveryDark,loginDark,'Login y recuperaci?n deben compartir fondo, tarjeta, texto, bordes y bot?n oscuro');
    await screenshot('recovery-email-dark');
    await evaluate("document.querySelector('[data-theme-toggle]').click();document.querySelector('[data-contrast-toggle]').click()");
    assert.equal(await evaluate('document.documentElement.dataset.contrast'),'high');
    await evaluate("document.querySelector('[data-contrast-toggle]').click()");

    await evaluate(`document.querySelector('#recovery-email').value=${JSON.stringify(email)};document.querySelector('[data-recovery-stage=email]').requestSubmit()`);
    await until("!document.querySelector('[data-recovery-stage=code]').hidden && !document.querySelector('[data-recovery-stage=code] [type=submit]').disabled");
    assert.equal(await evaluate("document.querySelector('[data-resend-code]').disabled"),true);
    assert.equal(await evaluate('location.pathname'),'/recuperar');
    await screenshot('recovery-code-desktop');
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    assert.equal(await evaluate('innerWidth'),390);
    assert.ok(await evaluate('document.documentElement.scrollWidth<=390'));
    assert.equal(await evaluate("Math.round(document.querySelector('.recovery-steps li>span').getBoundingClientRect().width)"),36);
    assert.equal(await evaluate("getComputedStyle(document.querySelector('[data-code-digit]')).borderTopWidth"),'1px');
    await screenshot('recovery-code-mobile');
    await send('Emulation.setDeviceMetricsOverride',{width:360,height:800,deviceScaleFactor:1,mobile:true});
    assert.equal(await evaluate('innerWidth'),360);
    assert.ok(await evaluate('document.documentElement.scrollWidth<=360'));
    await screenshot('recovery-code-mobile-360');
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    assert.equal(await evaluate("document.querySelectorAll('[data-code-digit]').length"),6);
    await evaluate("document.querySelector('[data-code-digit=\"0\"]').focus()");
    await send('Input.insertText',{text:'123456'});
    assert.equal(await evaluate("document.querySelector('#recovery-code').value"),'123456');
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8});
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8});
    assert.equal(await evaluate("document.activeElement.dataset.codeDigit"),'4');
    const code=await readCode();
    await evaluate(`(()=>{const data=new DataTransfer();data.setData('text',${JSON.stringify(code)});document.querySelector('[data-code-digit="3"]').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));})()`);
    assert.equal(await evaluate("document.querySelector('#recovery-code').value"),code);
    await evaluate("document.querySelector('[data-recovery-stage=code]').requestSubmit()");
    await until("!document.querySelector('[data-recovery-stage=password]').hidden && !document.querySelector('[data-recovery-stage=password] [type=submit]').disabled");
    assert.equal(await evaluate('location.pathname'),'/recuperar');
    assert.equal(await evaluate("document.cookie.includes('fluye_recovery_grant')"),false,'El permiso no es accesible desde JavaScript.');
    await send('Page.reload');
    await until("document.readyState==='complete' && document.querySelector('[data-recovery-stage=password]')?.hidden===false");
    assert.equal(await evaluate("document.querySelector('#new-password').value"),'');
    await evaluate("document.querySelector('[data-recovery-show-password]').click()");
    assert.equal(await evaluate("document.querySelector('#new-password').type"),'text');
    await evaluate("document.querySelector('[data-recovery-show-password]').click()");
    assert.equal(await evaluate("document.querySelector('#new-confirm').type"),'password');
    await evaluate("document.querySelector('[data-password-visibility=\"new-confirm\"]').click()");
    assert.equal(await evaluate("document.querySelector('#new-confirm').type"),'text');
    assert.equal(await evaluate("document.querySelector('#new-password').type"),'password');
    await evaluate("document.querySelector('[data-password-visibility=\"new-confirm\"]').click()");

    await screenshot('recovery-password-mobile');
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await screenshot('recovery-password-desktop');
    await evaluate("(()=>{const input=document.querySelector('#new-password');input.value='aaaaaaaaaa';input.dispatchEvent(new Event('input',{bubbles:true}));})()");
    assert.equal(await evaluate("document.querySelector('.recovery-strength').dataset.strengthScore"),'1');
    await evaluate("(()=>{const input=document.querySelector('#new-password');input.value='PruebaSegura-2026!X';input.dispatchEvent(new Event('input',{bubbles:true}));})()");
    assert.equal(await evaluate("document.querySelector('.recovery-strength').dataset.strengthScore"),'4');
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await evaluate(`document.querySelector('#new-password').value=${JSON.stringify(password)};document.querySelector('#new-confirm').value=${JSON.stringify(password)};document.querySelector('[data-recovery-stage=password]').requestSubmit()`);
    await until("!document.querySelector('[data-recovery-stage=done]').hidden");
    assert.equal(await evaluate('location.pathname'),'/recuperar');
    assert.equal(await evaluate("sessionStorage.getItem('fluye_recovery_step')"),null);
    await screenshot('recovery-success-mobile');
    await evaluate("document.querySelector('[data-recovery-stage=done] a').click()");
    await until("document.readyState==='complete' && location.pathname==='/login' && !!document.querySelector('#login-form')");
    await evaluate(`document.querySelector('#login-form [name=email]').value=${JSON.stringify(email)};document.querySelector('#login-form [name=password]').value=${JSON.stringify(password)};document.querySelector('#login-form').requestSubmit()`);
    await until("document.readyState==='complete' && location.pathname==='/dashboard'");
    assert.equal(errors.length,0,JSON.stringify(errors));
    console.log('OK navegador: seis casillas, pegado, teclado, fuerza de clave, mismo flujo, recarga, movil y acceso con la nueva clave.');
    console.log('Capturas de recuperacion:',artifacts);
  }catch(error){try{await screenshot('recovery-failure');}catch{}throw error;}
  finally{
    if(ws?.readyState===WebSocket.OPEN){try{await send('Browser.close');}catch{}ws.close();}
    if(browser.exitCode===null)browser.kill();
    for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Browser closed'));}pending.clear();
    await delay(400);
    const target=resolve(profile),allowed=resolve(tmpdir())+sep;
    if(target.startsWith(allowed)&&basename(target).startsWith('fluye-recovery-browser-')){try{rmSync(target,{recursive:true,force:true});}catch{}}
  }
}
