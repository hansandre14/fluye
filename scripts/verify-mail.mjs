import test from 'node:test';
import assert from 'node:assert/strict';
import { mailConfig, sendMail, sendRecoveryMail, checkMailConfiguration } from '../src/server/mail.js';

function configure(t, overrides = {}) {
  const values = { FLUYE_PUBLIC_ORIGIN:'https://fluye.example',FLUYE_MAIL_PROVIDER:'brevo',BREVO_API_KEY:'test-api-key-not-real',
    FLUYE_MAIL_FROM:'sender@example.invalid',FLUYE_MAIL_NAME:'Fluye',...overrides };
  const prior = Object.fromEntries(Object.keys(values).map(key=>[key,process.env[key]]));
  Object.assign(process.env,values);
  t.after(()=>{for(const [key,value] of Object.entries(prior)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
  return mailConfig();
}
test('HTTPS exige clave y remitente validos sin caer silenciosamente a SMTP',t=>{
  assert.equal(configure(t,{BREVO_API_KEY:''}),null);
  process.env.BREVO_API_KEY='test-only';process.env.FLUYE_MAIL_FROM='invalid';assert.equal(mailConfig(),null);
  process.env.FLUYE_MAIL_FROM='sender@example.invalid';process.env.FLUYE_MAIL_PROVIDER='unknown';assert.equal(mailConfig(),null);
});
test('El envio usa HTTPS, remitente configurado y admite texto y HTML',async t=>{
  const config=configure(t);let calls=0;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls++;assert.equal(url,'https://api.brevo.com/v3/smtp/email');assert.equal(options.method,'POST');assert.equal(options.redirect,'error');
    assert.equal(options.headers['api-key'],'test-api-key-not-real');assert.ok(options.signal instanceof AbortSignal);
    const body=JSON.parse(options.body);assert.deepEqual(body.sender,{email:'sender@example.invalid',name:'Fluye'});
    assert.deepEqual(body.to,[{email:'recipient@example.invalid'}]);assert.equal(body.subject,'Resumen');assert.equal(body.textContent,'Texto');assert.equal(body.htmlContent,'<p>Texto</p>');
    return new Response(JSON.stringify({messageId:'test-message'}),{status:201});
  });
  assert.deepEqual(await sendMail(config,{from:'attacker@example.invalid',to:'recipient@example.invalid',subject:'Resumen',text:'Texto',html:'<p>Texto</p>'}),{messageId:'test-message'});
  assert.equal(calls,1);
});
test('La recuperacion manda seis digitos y vencimiento de diez minutos sin enlaces',async t=>{
  const config=configure(t);const code='012345';
  t.mock.method(globalThis,'fetch',async(_url,options)=>{
    const body=JSON.parse(options.body);assert.match(body.textContent,/012345/);assert.match(body.textContent,/10 minutos/);
    assert.match(body.textContent,/5 intentos/);assert.doesNotMatch(body.textContent,/https?:|#token=/);
    return new Response(JSON.stringify({messageId:'recovery-test'}),{status:201});
  });
  await sendRecoveryMail(config,'recipient@example.invalid',code);
});
test('Errores del proveedor no revelan claves ni enlaces y no reenvian automaticamente',async t=>{
  const config=configure(t);let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response(JSON.stringify({message:'SECRET token=hidden recipient@example.invalid'}),{status:401});});
  await assert.rejects(sendMail(config,{to:'recipient@example.invalid',subject:'Test',text:'token=private'}),error=>{
    assert.equal(error.code,'MAIL_API_AUTH');assert.doesNotMatch(error.message,/SECRET|token|recipient|test-api/);return true;
  });assert.equal(calls,1);
});
test('La comprobacion verifica clave y remitente activo sin enviar correos',async t=>{
  const config=configure(t);
  t.mock.method(globalThis,'fetch',async(url,options)=>{assert.equal(url,'https://api.brevo.com/v3/senders');assert.equal(options.method,'GET');assert.equal(options.body,undefined);return new Response(JSON.stringify({senders:[{email:config.from,active:true}]}));});
  await checkMailConfiguration(config);
});
test('Un remitente sin verificar y respuestas invalidas no cuentan como exito',async t=>{
  const config=configure(t);
  const mock=t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({senders:[{email:config.from,active:false}]})));
  await assert.rejects(checkMailConfiguration(config),{code:'MAIL_SENDER_UNVERIFIED'});
  mock.mock.mockImplementation(async()=>new Response('{}',{status:201}));
  await assert.rejects(sendMail(config,{to:'recipient@example.invalid',subject:'Test',text:'Test'}),{code:'MAIL_API_RESPONSE'});
});
test('Timeouts y limites del proveedor se devuelven como errores controlados',async t=>{
  const config=configure(t);
  const mock=t.mock.method(globalThis,'fetch',async()=>{throw new Error('timeout with secret');});
  await assert.rejects(sendMail(config,{to:'recipient@example.invalid',subject:'Test',text:'Test'}),{code:'MAIL_API_UNREACHABLE'});
  mock.mock.mockImplementation(async()=>new Response('{}',{status:429}));
  await assert.rejects(sendMail(config,{to:'recipient@example.invalid',subject:'Test',text:'Test'}),{code:'MAIL_API_LIMIT'});
});
