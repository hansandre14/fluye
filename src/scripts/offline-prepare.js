import {t,translateMessage} from '../i18n/client.js';
const shell=document.querySelector('[data-user-id]');
if(shell){
 const id=shell.dataset.userId,status=document.querySelector('[data-offline-prepare-status]'),copyStatus=document.querySelector('[data-offline-copy-status]'),notice=document.querySelector('[data-sync-notice]'),message=document.querySelector('[data-sync-message]');
 const store=()=>import(/* @vite-ignore */ new URL('/pwa/lite-store.js',location.origin).href);
 const say=text=>{if(status)status.textContent=translateMessage(text);};
 const showSyncError=text=>{say(text);if(message)message.textContent=translateMessage(text);if(notice)notice.hidden=false;};
  const registerAndCacheOffline = async () => {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) {
      throw Error('Usa HTTPS o localhost.');
    }
    const registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
    if (registration.installing) {
      const worker = registration.installing;
      await new Promise((resolve, reject) => {
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed') resolve();
          if (worker.state === 'redundant') reject(Error('No se pudo preparar la aplicación offline.'));
        });
        if (worker.state === 'installed') resolve();
      });
    }
    if (registration.waiting) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Cierra otras ventanas de Fluye y reintenta.')), 10000);
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          clearTimeout(timer);
          resolve();
        }, { once: true });
        registration.waiting.postMessage({ type: 'ACTIVATE_LITE' });
      });
    }
    await navigator.serviceWorker.ready;

  };


 async function refreshStatus(){const s=await store(),state=await s.offlineStatus(id);const lock=document.querySelector('[data-offline-lock]');if(lock){let unlocked=false;try{unlocked=state.consent&&Boolean(await s.getRecord(id));}catch{}lock.disabled=!unlocked;}if(copyStatus)copyStatus.textContent=state.consent?t('ui.feedbackCopyStatus',{count:state.pending,date:state.downloadedAt?new Date(state.downloadedAt).toLocaleString('es-PE'):translateMessage('todavía no descargada')}):state.legacy?`Copia anterior conservada · ${state.pending} pendiente(s). Autoriza y protege la copia antes de abrirla.`:'Sin copia privada. No se guardarán tus datos offline hasta que lo autorices.';return state;}
 async function syncAndSnapshot(force=false){let s,state;try{s=await store();state=await s.offlineStatus(id);if(!state.consent)return;await s.getRecord(id);}catch(error){say(error.message||'Desbloquea la copia desde Configuración.');return;}
  if(!navigator.onLine){say('Sin conexión. Los pendientes siguen cifrados en este dispositivo.');return;}
  const throttle='fluye_offline_autosync_'+id;
  if(!force){try{if(Date.now()-Number(sessionStorage.getItem(throttle)||0)<60000)return;}catch{}}
  try{say('Sincronizando…');if(state.pending)await s.sync(id);const response=await fetch('/api/offline',{cache:'no-store',signal:AbortSignal.timeout(15000)});if(response.status===401){await s.lockUser(id);throw Error('Tu sesión terminó. La copia permanece bloqueada.');}if(response.status===403){say('Muestra los montos y verifica tu correo para actualizar la copia.');return;}if(!response.ok)throw Error('No se pudo actualizar la copia. Reintenta.');const snapshot=await response.json();if(snapshot.userId!==id)throw Error('La sesión cambió.');await s.putSnapshot(snapshot);if(notice)notice.hidden=true;say('Sincronizado. '+new Date().toLocaleString('es-PE'));try{sessionStorage.setItem(throttle,String(Date.now()));}catch{}await refreshStatus();}catch(error){showSyncError(error.message||'No se pudo sincronizar. Los pendientes se conservan.');}
 }
 const dialog=document.querySelector('[data-offline-consent]'),consentForm=document.querySelector('[data-offline-consent-form]'),consentError=document.querySelector('[data-offline-consent-error]');let opener;
 function openConsent(event){if(!dialog){showSyncError('Abre Configuración → Datos y privacidad para autorizar o desbloquear la copia.');return;}opener=event?.currentTarget;dialog.showModal();consentForm.elements.localPassword.focus();}
 document.querySelector('[data-offline-authorize]')?.addEventListener('click',openConsent);
 document.querySelector('[data-offline-consent-cancel]')?.addEventListener('click',()=>dialog.close());
 dialog?.addEventListener('close',()=>{consentForm.reset();if(consentError)consentError.hidden=true;opener?.focus();});
 consentForm?.addEventListener('submit',async event=>{event.preventDefault();if(!consentForm.reportValidity())return;const button=consentForm.querySelector('[type=submit]');button.disabled=true;consentError.hidden=true;try{await registerAndCacheOffline();const s=await store();await s.enableOffline(id,consentForm.elements.localPassword.value);dialog.close();await syncAndSnapshot(true);}catch(error){consentError.textContent=error.message||'No se pudo preparar la copia.';consentError.hidden=false;}finally{button.disabled=false;}});
 document.querySelector('[data-prepare-offline]')?.addEventListener('click',async event=>{try{const s=await store();if(!(await s.offlineStatus(id)).consent){openConsent(event);return;}await s.getRecord(id);await registerAndCacheOffline();await syncAndSnapshot(true);}catch(error){if(error.code?.startsWith('OFFLINE_'))openConsent(event);else showSyncError(error.message);}});
 document.querySelector('[data-offline-lock]')?.addEventListener('click',async()=>{try{await(await store()).lockUser(id);await refreshStatus();say('Copia bloqueada. Vuelve a introducir tu clave local para abrirla.');}catch(error){say(error.message);}});
 document.querySelector('[data-offline-revoke]')?.addEventListener('click',async()=>{try{const s=await store(),state=await s.offlineStatus(id);const text=state.pending?`Hay ${state.pending} movimiento(s) sin sincronizar. Eliminarlos es irreversible. ¿Eliminar la copia y esos pendientes?`:'¿Eliminar la copia local y revocar el permiso de almacenamiento offline? Los datos del servidor se conservan.';if(!confirm(text))return;await s.clearUser(id,{discardPending:state.pending>0});await refreshStatus();say('Copia local eliminada. Permiso revocado.');}catch(error){say(error.message);}});
 document.querySelector('[data-sync-retry]')?.addEventListener('click',()=>void syncAndSnapshot(true));
 window.addEventListener('fluye:offline-locked',()=>void refreshStatus());window.addEventListener('focus',()=>void refreshStatus());
 void refreshStatus().catch(()=>say('No se pudo consultar el almacenamiento del navegador.'));
 void syncAndSnapshot(false);window.addEventListener('online',()=>void syncAndSnapshot(true));
 for(const form of document.querySelectorAll('form[action="/api/auth/logout"]'))form.addEventListener('submit',async event=>{if(form.dataset.offlineCleared)return;event.preventDefault();try{const s=await store(),state=await s.offlineStatus(id);if(state.pending){if(!confirm(`Hay ${state.pending} pendiente(s). Se conservarán cifrados y necesitarás la clave local y esta misma cuenta para sincronizarlos. ¿Cerrar sesión?`))return;await s.lockUser(id);}else await s.clearUser(id);form.dataset.offlineCleared='1';form.requestSubmit();}catch(error){showSyncError(error.message||'No se pudo proteger la copia antes de salir.');}});
}
