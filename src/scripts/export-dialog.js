import {triggerSignature} from '../lib/feedback/audioFeedback.js';
const form = document.querySelector('[data-export-form]');
if (form instanceof HTMLFormElement) {
  const from = form.elements.namedItem('desde'), to = form.elements.namedItem('hasta');
  const count = form.querySelector('[data-export-count]'), caption = form.querySelector('[data-export-caption]');
  const error = form.querySelector('[data-export-error]');
  let controller;
  let sequence = 0;
  async function preview() {
    const current = ++sequence;
    controller?.abort(); controller = new AbortController();
    error.hidden = true;
    to.setCustomValidity(from.value > to.value ? 'La fecha final debe ser igual o posterior a la inicial.' : '');
    if (!form.checkValidity()) { count.textContent = 'Revisa el rango de fechas.'; return; }
    count.textContent = 'Calculando movimientos…';
    try {
      const params = new URLSearchParams(new FormData(form)); params.set('vista', 'conteo');
      const response = await fetch(form.action + '?' + params, {signal:controller.signal,cache:'no-store'});
      if (!response.ok) throw Error('No se pudo consultar el rango.');
      const data = await response.json();
      if (current !== sequence) return;
      count.textContent = `Se exportarán ${data.count} movimientos`;
      caption.textContent = `${from.value} — ${to.value} · cuenta ${data.account}`;
    } catch (e) { if (current===sequence && e.name!=='AbortError') count.textContent = 'No se pudo calcular el total. Reintenta al recuperar la conexión.'; }
  }
  form.addEventListener('change', () => {for(const b of form.querySelectorAll('[data-export-range]'))b.setAttribute('aria-pressed',String(b.dataset.exportRange==='custom'));void preview();});
  for(const button of form.querySelectorAll('[data-export-range]'))button.addEventListener('click',()=>{
    const date = new Date(form.dataset.today + 'T12:00:00Z');
    const first = new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),1));
    const mode=button.dataset.exportRange;
    if(mode==='custom'){from.focus();return;}
    if(mode==='last'){first.setUTCMonth(first.getUTCMonth()-1);date.setUTCDate(0);}
    if(mode==='three')first.setUTCMonth(first.getUTCMonth()-2);
    from.value=first.toISOString().slice(0,10);to.value=date.toISOString().slice(0,10);
    for(const b of form.querySelectorAll('[data-export-range]'))b.setAttribute('aria-pressed',String(b===button));
    void preview();
  });
  form.addEventListener('submit',async(event)=>{
    event.preventDefault();
    to.setCustomValidity(from.value>to.value?'Revisa las fechas.':'');if(!form.reportValidity())return;
    const button=form.querySelector('[type="submit"]');button.disabled=true;error.hidden=true;triggerSignature('progreso');
    try{
      const response=await fetch(form.action+'?'+new URLSearchParams(new FormData(form)),{signal:AbortSignal.timeout(20000),cache:'no-store'});
      if(!response.ok)throw Error('No se pudo descargar el archivo. Revisa tu sesión y la conexión.');
      const blob=await response.blob();const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=`Fluye-${form.elements.namedItem('cuenta').value}-${from.value}-${to.value}.csv`;document.body.append(link);link.click();link.remove();triggerSignature('exito');setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){triggerSignature('error');error.textContent=e.message;error.hidden=false;}finally{button.disabled=false;}
  });
  new MutationObserver(()=>{if(form.closest('dialog').open)void preview();}).observe(form.closest('dialog'),{attributes:true,attributeFilter:['open']});
}
