const form=document.querySelector('[data-profile-form]');
if(form instanceof HTMLFormElement){
 const error=form.querySelector('[data-profile-error]'),status=form.querySelector('[data-profile-status]'),preview=form.querySelector('[data-avatar-preview]');
 let photoURL=null,initialTheme=document.documentElement.dataset.theme||'light';
 form.elements.theme.value=initialTheme;form.elements.locale.value=document.documentElement.dataset.locale||'es';
 const setTheme=theme=>document.dispatchEvent(new CustomEvent('fluye:settheme',{detail:{theme}}));
 const dirty=()=>{status.textContent='● Cambios sin guardar';status.dataset.dirty='true';};
 form.addEventListener('input',dirty);form.addEventListener('change',dirty);
 form.querySelector('[data-settings-theme]').addEventListener('change',()=>setTheme(form.elements.theme.value));
 form.querySelector('[data-photo-input]').addEventListener('change',async event=>{
  const file=event.target.files?.[0];if(!file)return;
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>5000000){error.textContent='Elige una foto PNG, JPEG o WebP de hasta 5 MB.';error.hidden=false;return;}
  try{const image=await createImageBitmap(file);const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;const ctx=canvas.getContext('2d');const side=Math.min(image.width,image.height);ctx.drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,64,64);image.close();const data=canvas.toDataURL('image/webp',0.75);if(data.length>5500)throw Error('Prueba con una foto más sencilla.');form.elements.photo.value=data;const img=document.createElement('img');img.src=data;img.alt='Foto de perfil';preview.replaceChildren(img);error.hidden=true;dirty();}catch(e){error.textContent=e.message||'No se pudo leer la foto.';error.hidden=false;}
 });
 form.querySelector('[data-discard-profile]').addEventListener('click',()=>{setTheme(initialTheme);window.location.reload();});
 for(const tab of document.querySelectorAll('[data-settings-tab]'))tab.addEventListener('click',()=>{for(const other of document.querySelectorAll('[data-settings-tab]'))other.setAttribute('aria-pressed',String(other===tab));for(const section of document.querySelectorAll('[data-settings-section]'))section.hidden=section.dataset.settingsSection!==tab.dataset.settingsTab;});
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(!form.reportValidity())return;const button=form.querySelector('[type=submit]');button.disabled=true;error.hidden=true;
  try{const response=await fetch(form.action,{method:'POST',headers:{Accept:'application/json'},body:new URLSearchParams(new FormData(form)),signal:AbortSignal.timeout(15000)});const data=await response.json();if(!response.ok)throw Error(data.message||'No se pudo guardar.');try{localStorage.setItem('fluye_theme',data.theme);}catch{}document.documentElement.dataset.theme=data.theme;status.textContent='Cambios guardados';delete status.dataset.dirty;window.location.assign('/configuracion?'+new URLSearchParams({cuenta:new URLSearchParams(location.search).get('cuenta')||'personal',lang:data.locale}));}catch(e){error.textContent=e.message||'Revisa la conexión e intenta de nuevo.';error.hidden=false;}finally{button.disabled=false;}
 });
}
