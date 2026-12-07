const shell = document.querySelector('[data-user-id]');
if (shell) {
  const id = shell.dataset.userId;
  const status = document.querySelector('[data-offline-prepare-status]');
  const syncNotice = document.querySelector('[data-sync-notice]');
  const syncMessage = document.querySelector('[data-sync-message]');
  const showSyncError = (message) => {
    if (status) status.textContent = message;
    if (syncMessage) syncMessage.textContent = message;
    if (syncNotice) syncNotice.hidden = false;
  };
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

  };

  const syncAndSnapshot = async (force = false) => {
    let s;
    try { s = await store(); await s.bindUser(id); }
    catch { showSyncError('No se pudo acceder a la copia local. Comprueba el almacenamiento del navegador.'); return; }
    if (!navigator.onLine) { if (status) status.textContent = 'Sin conexión. Los pendientes permanecen en este dispositivo.'; return; }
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
      if (response.status === 403) { if (status) status.textContent = 'Muestra los montos para actualizar la copia sin conexión.'; return; }
      if (!response.ok) throw Error(response.status === 401 ? 'Inicia sesión para sincronizar.' : 'No se pudo actualizar la copia. Reintenta.');
      if (response.ok) {
        const snapshot = await response.json();
        if (snapshot.userId === id) {
          await s.putSnapshot(snapshot);
          if (syncNotice) syncNotice.hidden = true;
          const remaining = (await s.getRecord(id))?.pending?.length || 0;
          if (status) status.textContent = `Última sincronización: ${new Date().toLocaleString('es-PE')} · ${remaining} pendientes.`;
          try {
            sessionStorage.setItem(throttleKey, String(Date.now()));
          } catch {}
        }
      }
    } catch (error) {
      const pending = (await s.getRecord(id).catch(() => null))?.pending?.length || 0;
      showSyncError((error.message || 'No se pudo sincronizar.') + (pending ? ` ${pending} pendientes guardados en este dispositivo.` : ' Puedes reintentar.'));
    }
  };

  document.querySelector('[data-sync-retry]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget; button.disabled = true;
    try { await syncAndSnapshot(true); } finally { button.disabled = false; }
  });
  void syncAndSnapshot(false);
  window.addEventListener('online', () => {
    void syncAndSnapshot(true);
  });

  const button = document.querySelector('[data-prepare-offline]');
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
