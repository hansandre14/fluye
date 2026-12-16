// La nueva version espera hasta que el usuario decide actualizar.
let waitingRegistration;
let updateRequested = false;
const notice = document.querySelector('[data-pwa-update]');
const showUpdate = (registration) => {
  if (!registration.waiting || !navigator.serviceWorker.controller) return;
  waitingRegistration = registration;
  if (notice) notice.hidden = false;
};
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updateRequested) location.reload();
  });
  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
      showUpdate(registration);
      registration.addEventListener('updatefound', () => {
        registration.installing?.addEventListener('statechange', () => showUpdate(registration));
      });
    } catch (error) { console.warn('Fluye PWA: no se pudo preparar el modo sin conexión.', error); }
  }, { once: true });
}
document.querySelector('[data-pwa-update-accept]')?.addEventListener('click', () => {
  if (!waitingRegistration?.waiting) return;
  updateRequested = true;
  waitingRegistration.waiting.postMessage({ type: 'ACTIVATE_UPDATE' });
});
document.querySelector('[data-pwa-update-dismiss]')?.addEventListener('click', () => { if (notice) notice.hidden = true; });

let installPrompt = null;
const standalone = window.matchMedia('(display-mode: standalone)');
const buttons = () => document.querySelectorAll('[data-pwa-install]');
const fallbackLinks = () => document.querySelectorAll('[data-pwa-install-link]');
function syncInstallButtons() {
  const installed = standalone.matches || navigator.standalone === true;
  for (const button of buttons()) button.hidden = installed || !installPrompt;
  for (const link of fallbackLinks()) link.hidden = installed || Boolean(installPrompt);
}
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  window.__fluyeDeferredPrompt = event;
  window.dispatchEvent(new CustomEvent('fluye:install-available'));
  syncInstallButtons();
});
document.addEventListener('click', async (event) => {
  const button = event.target.closest?.('[data-pwa-install]');
  if (!button || !installPrompt) return;
  const prompt = installPrompt;
  installPrompt = null;
  window.__fluyeDeferredPrompt = null;
  button.disabled = true;
  try {
    await prompt.prompt();
    await prompt.userChoice;
  } catch (error) {
    console.warn('Fluye PWA: instalación no completada.', error);
  } finally {
    button.disabled = false;
    syncInstallButtons();
  }
});
window.addEventListener('appinstalled', () => { installPrompt = null; window.__fluyeDeferredPrompt = null; syncInstallButtons(); });
standalone.addEventListener('change', syncInstallButtons);
syncInstallButtons();

window.addEventListener('fluye:install-consumed',()=>{installPrompt=null;window.__fluyeDeferredPrompt=null;syncInstallButtons();});
