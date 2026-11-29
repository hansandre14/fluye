// Register Service Worker in secure contexts (HTTPS or localhost) so PWA install works in dev tunnel & prod.
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .catch((error) => console.warn('Fluye PWA: no se pudo activar el modo sin conexión.', error));
  }, { once: true });
}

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
