const form = document.querySelector('[data-profile-form]');
if (form instanceof HTMLFormElement) {
  const error = form.querySelector('[data-profile-error]');
  const status = form.querySelector('[data-profile-status]');
  const preview = form.querySelector('[data-avatar-preview]');
  const initialTheme = document.documentElement.dataset.theme || 'light';

  if (form.elements.theme) form.elements.theme.value = initialTheme;
  if (form.elements.locale) form.elements.locale.value = document.documentElement.dataset.locale || 'es';

  const setTheme = (theme) => document.dispatchEvent(new CustomEvent('fluye:settheme', { detail: { theme } }));
  const dirty = () => {
    if (status) {
      status.textContent = '● Cambios sin guardar';
      status.dataset.dirty = 'true';
    }
  };

  form.addEventListener('input', dirty);
  form.addEventListener('change', dirty);
  form.querySelector('[data-settings-theme]')?.addEventListener('change', () => setTheme(form.elements.theme.value));

  form.querySelector('[data-photo-input]')?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5000000) {
      if (error) {
        error.textContent = 'Elige una foto PNG, JPEG o WebP de hasta 5 MB.';
        error.hidden = false;
      }
      return;
    }
    try {
      const image = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 64;
      const ctx = canvas.getContext('2d');
      const side = Math.min(image.width, image.height);
      ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 64, 64);
      image.close();
      const data = canvas.toDataURL('image/webp', 0.75);
      if (data.length > 5500) throw Error('Prueba con una foto más sencilla.');
      form.elements.photo.value = data;
      const img = document.createElement('img');
      img.src = data;
      img.alt = 'Foto de perfil';
      preview?.replaceChildren(img);
      if (error) error.hidden = true;
      dirty();
    } catch (e) {
      if (error) {
        error.textContent = e.message || 'No se pudo leer la foto.';
        error.hidden = false;
      }
    }
  });

  form.querySelector('[data-discard-profile]')?.addEventListener('click', () => {
    setTheme(initialTheme);
    window.location.reload();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const button = form.querySelector('[type=submit]');
    if (button) button.disabled = true;
    if (error) error.hidden = true;
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new URLSearchParams(new FormData(form)),
        signal: AbortSignal.timeout(15000),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.message || 'No se pudo guardar.');
      try {
        localStorage.setItem('fluye_theme', data.theme);
      } catch {}
      document.documentElement.dataset.theme = data.theme;
      if (status) {
        status.textContent = 'Cambios guardados';
        delete status.dataset.dirty;
      }
      const params = new URLSearchParams({ lang: data.locale });
      const cuenta = new URLSearchParams(location.search).get('cuenta');
      if (cuenta) params.set('cuenta', cuenta);
      window.location.assign('/configuracion?' + params.toString());
    } catch (e) {
      if (error) {
        error.textContent = e.message || 'Revisa la conexión e intenta de nuevo.';
        error.hidden = false;
      }
    } finally {
      if (button) button.disabled = false;
    }
  });
}

for (const tab of document.querySelectorAll('[data-settings-tab]')) {
  tab.addEventListener('click', () => {
    for (const other of document.querySelectorAll('[data-settings-tab]')) {
      other.setAttribute('aria-pressed', String(other === tab));
    }
    for (const section of document.querySelectorAll('[data-settings-section]')) {
      section.hidden = section.dataset.settingsSection !== tab.dataset.settingsTab;
    }
  });
}

const secForm = document.querySelector('[data-security-password-form]');
if (secForm instanceof HTMLFormElement) {
  const secError = secForm.querySelector('[data-security-error]');
  const secStatus = secForm.querySelector('[data-security-status]');

  secForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!secForm.reportValidity()) return;
    const btn = secForm.querySelector('[type=submit]');
    if (btn) btn.disabled = true;
    if (secError) secError.hidden = true;
    if (secStatus) secStatus.hidden = true;
    try {
      const response = await fetch('/api/seguridad', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new URLSearchParams(new FormData(secForm)),
        signal: AbortSignal.timeout(15000),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.message || 'No se pudo actualizar la contraseña.');
      secForm.reset();
      if (secStatus) {
        secStatus.textContent = data.message || 'Contraseña actualizada.';
        secStatus.hidden = false;
      }
    } catch (e) {
      if (secError) {
        secError.textContent = e.message || 'Error al actualizar contraseña.';
        secError.hidden = false;
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  const closeSessionsBtn = secForm.querySelector('[data-close-other-sessions]');
  closeSessionsBtn?.addEventListener('click', async () => {
    closeSessionsBtn.disabled = true;
    if (secError) secError.hidden = true;
    if (secStatus) secStatus.hidden = true;
    try {
      const body = new URLSearchParams({ action: 'close-other-sessions' });
      const response = await fetch('/api/seguridad', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body,
        signal: AbortSignal.timeout(15000),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.message || 'No se pudieron cerrar las otras sesiones.');
      if (secStatus) {
        secStatus.textContent = data.message;
        secStatus.hidden = false;
      }
    } catch (e) {
      if (secError) {
        secError.textContent = e.message || 'Error al cerrar sesiones.';
        secError.hidden = false;
      }
    } finally {
      closeSessionsBtn.disabled = false;
    }
  });
}

const sendSummaryBtn = document.querySelector('[data-send-summary]');
if (sendSummaryBtn instanceof HTMLButtonElement) {
  const sumStatus = document.querySelector('[data-summary-status]');
  const sumError = document.querySelector('[data-summary-error]');
  sendSummaryBtn.addEventListener('click', async () => {
    sendSummaryBtn.disabled = true;
    if (sumStatus) sumStatus.hidden = true;
    if (sumError) sumError.hidden = true;
    try {
      const response = await fetch('/api/seguridad', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new URLSearchParams({ action: 'send-summary' }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.message || 'No se pudo enviar el resumen.');
      if (sumStatus) {
        sumStatus.textContent = data.message;
        sumStatus.hidden = false;
      }
    } catch (e) {
      if (sumError) {
        sumError.textContent = e.message || 'Error al enviar resumen.';
        sumError.hidden = false;
      }
    } finally {
      sendSummaryBtn.disabled = false;
    }
  });
}

const privacyToggleBtn = document.querySelector('[data-settings-privacy-toggle]');
const currencyPreview = document.querySelector('[data-currency-preview]');
if (privacyToggleBtn instanceof HTMLButtonElement && currencyPreview) {
  privacyToggleBtn.addEventListener('click', async () => {
    const nextHidden = privacyToggleBtn.dataset.hidden !== '1';
    privacyToggleBtn.disabled = true;
    try {
      const cuenta = new URLSearchParams(location.search).get('cuenta') || 'personal';
      const response = await fetch('/api/preferencias', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new URLSearchParams({
          action: 'privacy',
          hidden: nextHidden ? '1' : '0',
          account: cuenta,
          returnTo: '/configuracion?cuenta=' + cuenta,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (response.ok) {
        privacyToggleBtn.dataset.hidden = nextHidden ? '1' : '0';
        privacyToggleBtn.textContent = nextHidden ? '👁️ Mostrar montos en pantalla' : '🙈 Ocultar montos en pantalla';
        currencyPreview.textContent = nextHidden ? 'S/ •••••' : 'S/ 1,250.00';
      }
    } finally {
      privacyToggleBtn.disabled = false;
    }
  });
}
