import {feedbackFetch} from '../lib/feedback/audioFeedback.js';
import {t,translateMessage} from '../i18n/client.js';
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
      status.textContent = t('ui.text_4e21fe2645d3');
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
        error.textContent = t('ui.text_198b31814d78');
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
      if (data.length > 5500) throw Error(t('ui.text_d7f5cac85fc5'));
      form.elements.photo.value = data;
      const img = document.createElement('img');
      img.src = data;
      img.alt = t('ui.text_cceab8f39860');
      preview?.replaceChildren(img);
      if (error) error.hidden = true;
      dirty();
    } catch (e) {
      if (error) {
        error.textContent = e.message || t('ui.text_2264d12c234d');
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
      const response = await feedbackFetch(form.action, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new URLSearchParams(new FormData(form)),
        signal: AbortSignal.timeout(15000),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.message || t('ui.text_836c7b54cf4d'));
      try {
        localStorage.setItem('fluye_theme', data.theme);
      } catch {}
      document.documentElement.dataset.theme = data.theme;
      if (status) {
        status.textContent = t('ui.text_a184979c9c67');
        delete status.dataset.dirty;
      }
      const params = new URLSearchParams({ lang: data.locale });
      const cuenta = new URLSearchParams(location.search).get('cuenta');
      if (cuenta) params.set('cuenta', cuenta);
      window.location.assign('/configuracion?' + params.toString());
    } catch (e) {
      if (error) {
        error.textContent = e.message || t('ui.text_deebd89a5ef5');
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
      other.removeAttribute('aria-pressed');
      other.setAttribute('aria-selected',String(other===tab));other.tabIndex=other===tab?0:-1;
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
      const response = await feedbackFetch('/api/seguridad', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new URLSearchParams(new FormData(secForm)),
        signal: AbortSignal.timeout(15000),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.message || t('ui.text_b86a563d3fa4'));
      secForm.reset();
      if (secStatus) {
        secStatus.textContent = data.message || t('ui.text_4c89c2f1231d');
        secStatus.hidden = false;
      }
    } catch (e) {
      if (secError) {
        secError.textContent = e.message || t('ui.text_cfee1ff2c1e8');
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
      const response = await feedbackFetch('/api/seguridad', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body,
        signal: AbortSignal.timeout(15000),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.message || t('ui.text_983844b16096'));
      if (secStatus) {
        secStatus.textContent = data.message;
        secStatus.hidden = false;
      }
    } catch (e) {
      if (secError) {
        secError.textContent = e.message || t('ui.text_507aef8a151d');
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
      const response = await feedbackFetch('/api/seguridad', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new URLSearchParams({ action: 'send-summary' }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.message || t('ui.text_2a2ebe7a9b70'));
      if (sumStatus) {
        sumStatus.textContent = data.message;
        sumStatus.hidden = false;
      }
    } catch (e) {
      if (sumError) {
        sumError.textContent = e.message || t('ui.text_3c3f91cc4f7a');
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
      const response = await feedbackFetch('/api/preferencias', {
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
        privacyToggleBtn.textContent = nextHidden ? t('ui.text_c0f7c6c04899') : t('ui.text_fd02e8cf1907');
        currencyPreview.textContent = nextHidden ? 'S/ •••••' : 'S/ 1,250.00';
      }
    } finally {
      privacyToggleBtn.disabled = false;
    }
  });
}

const tabButtons=[...document.querySelectorAll('[data-settings-tab]')];
for(const tab of tabButtons)tab.addEventListener('keydown',event=>{let index=tabButtons.indexOf(tab);if(['ArrowRight','ArrowDown'].includes(event.key))index=(index+1)%tabButtons.length;else if(['ArrowLeft','ArrowUp'].includes(event.key))index=(index-1+tabButtons.length)%tabButtons.length;else if(event.key==='Home')index=0;else if(event.key==='End')index=tabButtons.length-1;else return;event.preventDefault();tabButtons[index].click();tabButtons[index].focus();});
