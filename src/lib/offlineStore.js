const user=()=>document.querySelector('[data-user-id]')?.dataset.userId;
const store=()=>import(/* @vite-ignore */ new URL('/pwa/lite-store.js', window.location.origin).href);
let draftTimer;
export async function saveDraftOffline(draft){const id=user();clearTimeout(draftTimer);if(id)draftTimer=setTimeout(async()=>{try{await(await store()).saveDraft(id,draft);}catch{}},250);}
export async function loadDraftOffline(){const id=user();try{return id?await(await store()).getDraft(id):null;}catch{return null;}}
export async function clearDraftOffline(){clearTimeout(draftTimer);const id=user();if(id)await(await store()).clearDraft(id);}
export async function enqueueOfflineMovement(item){const id=user();if(!id)throw Error('Inicia sesi\u00f3n.');return(await store()).enqueue(id,item);}
export async function getPendingOfflineMovements(){const id=user();return id?((await(await store()).getRecord(id))?.pending||[]):[];}
export async function flushPendingOfflineMovements(){const id=user();if(!id)return {synced:0};try{return await(await store()).sync(id);}catch{return {synced:0};}}
