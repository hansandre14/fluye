import {feedbackFetch} from '../lib/feedback/audioFeedback.js';
import { t, setText, translateMessage } from '../i18n/client.js';
const flow=document.querySelector('[data-recovery-flow]');
if(flow){
  const status=flow.querySelector('[data-recovery-status]');
  const shell=document.querySelector('[data-recovery-shell]');
  const digits=[...flow.querySelectorAll('[data-code-digit]')];
  const setButton=(button,key)=>setText(button.querySelector('[data-submit-label]')||button,key);
  const syncDigits=()=>{digits.forEach((input,index)=>input.value=codeInput.value[index]||'');};
  const emailInput=flow.querySelector('#recovery-email');
  const codeInput=flow.querySelector('#recovery-code');
  const resend=flow.querySelector('[data-resend-code]');
  const stages=[...flow.querySelectorAll('[data-recovery-stage]')];
  const stateKey='fluye_recovery_step';
  let email='',step='email',cooldownUntil=0,expiresAt=0,busy=false;
  if(location.hash)history.replaceState(null,'',location.pathname+location.search);
  function persist(){try{if(step==='email'||step==='done')sessionStorage.removeItem(stateKey);else sessionStorage.setItem(stateKey,JSON.stringify({email,step,cooldownUntil,expiresAt}));}catch{}}
  function show(key,success=false,message=''){
    if(message){delete status.dataset.i18n;status.dataset.i18nServer=message;status.textContent=translateMessage(message);}
    else{delete status.dataset.i18nServer;setText(status,key);}
    status.classList.toggle('status-success',success);status.hidden=false;
  }
  function stage(next,focus=true){
    step=next;
    if(shell)shell.dataset.recoveryView=next;
    const hero='hero'+next[0].toUpperCase()+next.slice(1);
    setText(document.querySelector('[data-recovery-hero-title]'),'recovery.'+hero+'Title');
    setText(document.querySelector('[data-recovery-hero-description]'),'recovery.'+hero+'Description');
    syncDigits();
    updateStrength();
    for(const el of stages)el.hidden=el.dataset.recoveryStage!==next;
    const index=['email','code','password','done'].indexOf(next);
    for(const [i,el]of [...flow.querySelectorAll('[data-recovery-step]')].entries()){
      if(i===index)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');
      el.dataset.complete=String(i<index);
    }
    if(next==='code')setText(flow.querySelector('[data-code-destination]'),'recovery.codeFor',{email});
    persist();
    if(focus){const el=flow.querySelector(`[data-recovery-stage="${next}"]`);(el?.querySelector('[data-stage-heading]')||el?.querySelector('input'))?.focus();}
  }
  function syncButtons(){
    for(const button of flow.querySelectorAll('button'))button.disabled=busy;
    const seconds=Math.max(0,Math.ceil((cooldownUntil-Date.now())/1000));
    resend.disabled=busy||seconds>0;
    setText(resend,'recovery.resend');
    setText(flow.querySelector('[data-resend-lead]'),seconds?'recovery.resendWait':'recovery.resendReady');
    const clock=flow.querySelector('[data-resend-clock]');
    clock.hidden=!seconds;clock.textContent=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
  }
  async function post(path,data){
    const response=await feedbackFetch(path,{method:'POST',body:data,signal:AbortSignal.timeout(20000)});
    const body=await response.json();return {response,body};
  }
  async function requestCode(){
    const requested=emailInput.value.trim().toLowerCase();
    const emailError=flow.querySelector('#recovery-email-error');
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requested)){emailInput.setAttribute('aria-invalid','true');setText(emailError,'auth.validEmail');emailError.hidden=false;emailInput.focus();return;}
    emailInput.removeAttribute('aria-invalid');emailError.hidden=true;
    if(busy)return;busy=true;syncButtons();status.hidden=true;
    const form=flow.querySelector('[data-recovery-stage=email]');form.setAttribute('aria-busy','true');
    const button=form.querySelector('[type=submit]');setButton(button,'recovery.sending');
    try{
      const data=new FormData();data.set('email',requested);
      const {response,body}=await post('/api/auth/recuperar',data);
      if(response.ok){email=requested;cooldownUntil=Date.now()+60000;expiresAt=Date.now()+600000;codeInput.value='';stage('code');show('recovery.codeSent',true);}
      else{if(body.retryAfter){cooldownUntil=Date.now()+body.retryAfter*1000;persist();}show('recovery.failed',false,body.message);}
    }catch{show('recovery.failed');}
    finally{busy=false;form.removeAttribute('aria-busy');setButton(button,'recovery.send');syncButtons();}
  }
  flow.querySelector('[data-recovery-stage=email]').addEventListener('submit',event=>{event.preventDefault();void requestCode();});
  resend.addEventListener('click',()=>{if(!resend.disabled)void requestCode();});
  const collectDigits=()=>{codeInput.value=digits.map(input=>input.value.slice(0,1)).join('');};
  function fillDigits(text,start){
    const clean=String(text).replace(/\D/g,'');if(clean.length===6)start=0;
    const values=clean.slice(0,6-start);if(!values)return;
    for(let i=0;i<values.length;i++)digits[start+i].value=values[i];
    collectDigits();digits[Math.min(5,start+values.length)].focus();
  }
  digits.forEach((input,index)=>{
    input.addEventListener('focus',()=>input.select());
    input.addEventListener('input',()=>{
      const value=input.value.replace(/\D/g,'');
      if(value.length>1){fillDigits(value,index);return;}
      input.value=value;collectDigits();if(value&&index<5)digits[index+1].focus();
    });
    input.addEventListener('keydown',event=>{
      if(event.key==='Backspace'&&!input.value&&index>0){event.preventDefault();digits[index-1].value='';collectDigits();digits[index-1].focus();}
      if(event.key==='ArrowLeft'&&index>0){event.preventDefault();digits[index-1].focus();}
      if(event.key==='ArrowRight'&&index<5){event.preventDefault();digits[index+1].focus();}
    });
  });
  for(const button of flow.querySelectorAll('[data-change-recovery-email]'))button.addEventListener('click',()=>{
    if(busy)return;status.hidden=true;codeInput.value='';flow.querySelector('[data-recovery-stage=password]').reset();stage('email');
  });
  flow.querySelector('[data-recovery-stage=code]').addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;
    if(!/^\d{6}$/.test(codeInput.value)){show('recovery.invalidCode');digits.find(input=>!input.value)?.focus();return;}
    busy=true;syncButtons();status.hidden=true;const button=event.currentTarget.querySelector('[type=submit]');setButton(button,'recovery.verifying');
    try{
      const data=new FormData();data.set('email',email);data.set('code',codeInput.value);
      const {response,body}=await post('/api/auth/verificar-codigo',data);
      if(response.ok){codeInput.value='';expiresAt=Date.now()+300000;stage('password');show('recovery.verifiedCode',true);}
      else show('recovery.failed',false,body.message);
    }catch{show('recovery.failed');}
    finally{busy=false;setButton(button,'recovery.verify');syncButtons();}
  });
  const passwordForm=flow.querySelector('[data-recovery-stage=password]');
  for(const button of flow.querySelectorAll('[data-password-visibility]'))button.addEventListener('click',()=>{
    const input=document.getElementById(button.dataset.passwordVisibility);
    const visible=input.type==='password';input.type=visible?'text':'password';
    button.setAttribute('aria-pressed',String(visible));button.setAttribute('aria-label',t(visible?'recovery.hidePassword':'recovery.showPassword'));
    button.querySelector('[data-eye-open]').hidden=visible;button.querySelector('[data-eye-closed]').hidden=!visible;
    setText(button.querySelector('[data-visibility-label]'),visible?'recovery.hidePassword':'recovery.showPassword');
  });
  function updateStrength(){
    const password=flow.querySelector('#new-password')?.value||'';
    let score=password.length?1:0;
    if(password.length>=10)score++;
    if(password.length>=14)score++;
    if(/[a-z]/.test(password)&&/[A-Z]/.test(password)&&/\d/.test(password)&&/[^A-Za-z0-9]/.test(password))score++;
    if(password.length<10||/(password|contrase[nñ]a|12345|qwerty|fluye)/i.test(password)||/^(.)\1+$/.test(password))score=Math.min(score,1);
    const strength=flow.querySelector('.recovery-strength');strength.dataset.strengthScore=String(score);
    for(const bar of strength.querySelectorAll('[data-strength-bar]'))bar.dataset.active=String(Number(bar.dataset.strengthBar)<=score);
    const key=['strengthEmpty','strengthWeak','strengthFair','strengthGood','strengthStrong'][score];
    setText(flow.querySelector('[data-strength-label]'),'recovery.'+key);
    const meter=strength.querySelector('[role=meter]');meter.setAttribute('aria-valuenow',String(score));meter.setAttribute('aria-valuetext',t('recovery.'+key));
  }
  flow.querySelector('#new-password').addEventListener('input',updateStrength);
  document.addEventListener('fluye:languagechange',updateStrength);
  passwordForm.addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;
    const password=passwordForm.elements.password.value;
    if(password.length<10||password.length>128){show('auth.serverPasswordLength');passwordForm.elements.password.focus();return;}
    if(password!==passwordForm.elements.confirm.value){show('auth.mismatch');passwordForm.elements.confirm.focus();return;}
    busy=true;syncButtons();status.hidden=true;const button=passwordForm.querySelector('[type=submit]');setButton(button,'auth.saving');
    try{
      const data=new FormData(passwordForm);data.set('email',email);
      const {response,body}=await post('/api/auth/restablecer',data);
      if(response.ok){passwordForm.reset();stage('done');status.hidden=true;}
      else show('recovery.failed',false,body.message);
    }catch{show('recovery.failed');}
    finally{busy=false;setButton(button,'recovery.save');syncButtons();}
  });
  try{
    const saved=JSON.parse(sessionStorage.getItem(stateKey)||'null');
    if(saved&&['code','password'].includes(saved.step)&&saved.expiresAt>Date.now()&&typeof saved.email==='string'){
      email=saved.email;emailInput.value=email;cooldownUntil=Number(saved.cooldownUntil)||0;expiresAt=saved.expiresAt;stage(saved.step,false);
    }else sessionStorage.removeItem(stateKey);
  }catch{}
  updateStrength();syncButtons();let timer=setInterval(syncButtons,1000);
  window.addEventListener('pagehide',()=>clearInterval(timer));
  window.addEventListener('pageshow',event=>{if(event.persisted){syncButtons();timer=setInterval(syncButtons,1000);}});
}
