const shell = document.querySelector('[data-user-id]');
if (shell) {
  const id = shell.dataset.userId;
  const store = () => import(/* @vite-ignore */ new URL('/pwa/lite-store.js', window.location.origin).href);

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
    const cache = await caches.open('fluye-pwa-public-v2');
    await cache.addAll(['/offline.html', '/pwa/offline.css', '/pwa/offline.js', '/pwa/lite-store.js', '/icons/fluye-192.png']);
  };

  const syncAndSnapshot = async (force = false) => {
    const s = await store();
    await s.bindUser(id);
    if (!navigator.onLine) return;
    const throttleKey = 'fluye_offline_autosync_' + id;
    if (!force) {
      try {
        const last = Number(sessionStorage.getItem(throttleKey) || 0);
        if (Date.now() - last < 60000) return;
      } catch {}
    }

    try {
      const rec = await s.getRecord(id);
      if (rec?.pending?.length) {
        await s.sync(id);
      }
      if ('serviceWorker' in navigator && window.isSecureContext) {
        await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
      }
      const response = await fetch('/api/offline', { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      if (response.ok) {
        const snapshot = await response.json();
        if (snapshot.userId === id) {
          await s.putSnapshot(snapshot);
          try {
            sessionStorage.setItem(throttleKey, String(Date.now()));
          } catch {}
        }
      }
    } catch {}
  };

  void syncAndSnapshot(false);
  window.addEventListener('online', () => {
    void syncAndSnapshot(true);
  });

  const button = document.querySelector('[data-prepare-offline]');
  const status = document.querySelector('[data-offline-prepare-status]');
  if (status) {
    void store().then(async (s) => {
      const rec = await s.getRecord(id);
      if (rec?.snapshot?.downloadedAt && !status.textContent) {
        status.textContent = 'Última copia: ' + new Date(rec.snapshot.downloadedAt).toLocaleString('es-PE');
      }
    }).catch(() => {});
  }

  button?.addEventListener('click', async () => {
    button.disabled = true;
    if (status) status.textContent = 'Actualizando copia para este dispositivo...';
    try {
      await registerAndCacheOffline();
      const s = await store();
      const rec = await s.getRecord(id);
      if (rec?.pending?.length) await s.sync(id);
      const response = await fetch('/api/offline', { cache: 'no-store', signal: AbortSignal.timeout(20000) });
      const snapshot = await response.json();
      if (!response.ok) throw Error(snapshot.message);
      if (snapshot.userId !== id) throw Error('La sesión cambió.');
      await s.putSnapshot(snapshot);
      if (status) status.textContent = 'Copia lista: hasta 300 movimientos por cuenta y presupuestos guardados en este dispositivo.';
    } catch (e) {
      if (status) status.textContent = e.message || 'No se pudo preparar la copia.';
    } finally {
      button.disabled = false;
    }
  });

  for (const form of document.querySelectorAll('form[action="/api/auth/logout"]')) {
    form.addEventListener('submit', async (event) => {
      if (form.dataset.offlineCleared) return;
      event.preventDefault();
      try {
        const s = await store();
        if ((await s.getRecord(id))?.pending?.length) {
          const msg = 'Sincroniza los pendientes en Modo sin conexión antes de cerrar sesión.';
          const target = document.querySelector('[data-settings-session-status]') || status;
          if (target) target.textContent = msg;
          return;
        }
        await s.clearUser(id);
        form.dataset.offlineCleared = '1';
        form.requestSubmit();
      } catch {
        const target = document.querySelector('[data-settings-session-status]') || status;
        if (target) target.textContent = 'No se pudo limpiar la copia local. Reintenta.';
      }
    });
  }
}
