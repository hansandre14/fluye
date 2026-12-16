import {feedbackFetch} from '../lib/feedback/audioFeedback.js';
import {t,translateMessage} from '../i18n/client.js';
const form=document.querySelector('[data-email-verification]'),status=document.querySelector('[data-email-status]'),resend=document.querySelector('[data-resend-email]');
let busy=false;
async function send(data){if(busy)return;busy=true;form.setAttribute('aria-busy','true');resend.disabled=true;form.querySelector('button').disabled=true;status.textContent=t('admin.working');
 try{const response=await feedbackFetch(form.action,{method:'POST',body:data,signal:AbortSignal.timeout(20000)}),result=await response.json();status.textContent=translateMessage(result.message||'');status.dataset.error=String(!response.ok);if(response.ok&&result.next){location.assign(result.next);return;}if(response.ok){let remaining=60;const timer=setInterval(()=>{remaining--;resend.textContent=t('ui.feedbackResend',{seconds:remaining});if(remaining<=0){clearInterval(timer);resend.textContent=t('ui.text_b3d9ec121d58');resend.disabled=false;}},1000);}else resend.disabled=false;
 }catch{status.dataset.error='true';status.textContent=t('ui.text_8c22f0df9c87');resend.disabled=false;}finally{busy=false;form.removeAttribute('aria-busy');form.querySelector('button').disabled=false;}}
form?.addEventListener('submit',event=>{event.preventDefault();if(form.reportValidity())void send(new FormData(form));});resend?.addEventListener('click',()=>{const data=new FormData();data.set('action','send');void send(data);});
