import {feedbackFetch} from '../lib/feedback/audioFeedback.js';
import { t, setText, translateMessage } from '../i18n/client.js';

const dialog = /** @type {HTMLDialogElement|null} */ (document.querySelector('#setup-dialog'));
if (dialog) {
  const form = /** @type {HTMLFormElement} */ (document.querySelector('#setup-form'));
  const nameInput = /** @type {HTMLInputElement} */ (document.querySelector('#setup-name'));
  const emailInput = /** @type {HTMLInputElement} */ (document.querySelector('#setup-email'));
  const password = /** @type {HTMLInputElement} */ (document.querySelector('#setup-password'));
  const confirm = /** @type {HTMLInputElement} */ (document.querySelector('#setup-confirm'));
  const togglePwd = document.querySelector('#toggle-setup-password');
  const status = /** @type {HTMLElement} */ (document.querySelector('#setup-status'));
  const submit = /** @type {HTMLButtonElement} */ (document.querySelector('#setup-submit'));
  let saving = false;

  const setFieldState = (input, feedbackId, checkId, errorMsg = '', successMsg = '') => {
    const fb = document.querySelector(`#${feedbackId}`);
    const chk = checkId ? document.querySelector(`#${checkId}`) : null;
    if (errorMsg) {
      input.setAttribute('aria-invalid', 'true');
      if (fb) {
        fb.textContent = errorMsg;
        fb.classList.remove('field-feedback-ok');
        fb.hidden = false;
      }
      if (chk) chk.hidden = true;
      return false;
    }
    if (input.value.trim()) {
      input.setAttribute('aria-invalid', 'false');
      if (chk) chk.hidden = false;
      if (fb) {
        if (successMsg) {
          fb.textContent = successMsg;
          fb.classList.add('field-feedback-ok');
          fb.hidden = false;
        } else {
          fb.hidden = true;
        }
      }
      return true;
    }
    input.removeAttribute('aria-invalid');
    if (fb) fb.hidden = true;
    if (chk) chk.hidden = true;
    return false;
  };

  function validateName(force = false) {
    const val = nameInput.value.trim();
    if (!val && !force) return setFieldState(nameInput, 'setup-name-feedback', 'setup-name-check');
    if (val.length < 2) {
      return setFieldState(nameInput, 'setup-name-feedback', 'setup-name-check', t('ui.text_e74368224f4a'));
    }
    if (!/^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ' -]{2,80}$/.test(val)) {
      return setFieldState(nameInput, 'setup-name-feedback', 'setup-name-check', t('ui.text_ccf5c6416575'));
    }
    return setFieldState(nameInput, 'setup-name-feedback', 'setup-name-check', '');
  }

  function validateEmail(force = false) {
    const val = emailInput.value.trim();
    if (!val && !force) return setFieldState(emailInput, 'setup-email-feedback', 'setup-email-check');
    if (!val) {
      return setFieldState(emailInput, 'setup-email-feedback', 'setup-email-check', t('auth.enterEmail'));
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val)) {
      return setFieldState(emailInput, 'setup-email-feedback', 'setup-email-check', t('auth.validEmail'));
    }
    return setFieldState(emailInput, 'setup-email-feedback', 'setup-email-check', '');
  }

  function validatePassword(force = false) {
    const val = password.value;
    const lenOk = val.length >= 10;
    const alnumOk = /[A-Za-z]/.test(val) && /\d/.test(val);
    const strongOk = val.length >= 12 && alnumOk;

    const ruleLen = dialog.querySelector('[data-rule="length"]');
    const ruleAlnum = dialog.querySelector('[data-rule="alnum"]');
    if (ruleLen) {
      ruleLen.textContent = t('ui.feedbackPasswordLength',{state:lenOk?'✓':'○',count:val.length});
      ruleLen.classList.toggle('is-met', lenOk);
    }
    if (ruleAlnum) {
      ruleAlnum.textContent = t('ui.feedbackPasswordAdvice',{state:alnumOk?'✓':'○'});
      ruleAlnum.classList.toggle('is-met', alnumOk);
    }

    const score = (lenOk ? 1 : 0) + (alnumOk ? 1 : 0) + (strongOk ? 1 : 0);
    for (const bar of dialog.querySelectorAll('[data-strength-bar]')) {
      const idx = Number(bar.getAttribute('data-strength-bar'));
      bar.classList.toggle('is-filled', idx <= score);
      bar.dataset.level = String(score);
    }

    if (!val && !force) return setFieldState(password, 'setup-password-feedback', '');
    if (!lenOk) {
      return setFieldState(password, 'setup-password-feedback', '', t('ui.text_8b9bd58da7e6'));
    }
    return setFieldState(password, 'setup-password-feedback', '');
  }

  function validateConfirm(force = false) {
    const val = confirm.value;
    if (!val && !force) {
      confirm.setCustomValidity('');
      return setFieldState(confirm, 'setup-confirm-feedback', 'setup-confirm-check');
    }
    if (!val || !password.value) {
      confirm.setCustomValidity(t('auth.enterPassword'));
      return setFieldState(confirm, 'setup-confirm-feedback', 'setup-confirm-check', t('auth.enterPassword'));
    }
    if (val !== password.value) {
      confirm.setCustomValidity(t('auth.mismatch'));
      return setFieldState(confirm, 'setup-confirm-feedback', 'setup-confirm-check', t('auth.mismatch'));
    }
    confirm.setCustomValidity('');
    return setFieldState(confirm, 'setup-confirm-feedback', 'setup-confirm-check', '', t('ui.text_b9e4e0b8211c'));
  }

  nameInput.addEventListener('input', () => validateName(false));
  nameInput.addEventListener('blur', () => validateName(true));
  emailInput.addEventListener('input', () => validateEmail(false));
  emailInput.addEventListener('blur', () => validateEmail(true));
  password.addEventListener('input', () => {
    validatePassword(false);
    if (confirm.value) validateConfirm(true);
  });
  password.addEventListener('blur', () => validatePassword(true));
  confirm.addEventListener('input', () => validateConfirm(true));
  confirm.addEventListener('blur', () => validateConfirm(true));

  togglePwd?.addEventListener('click', () => {
    const showing = password.type === 'password';
    password.type = showing ? 'text' : 'password';
    setText(togglePwd, showing ? 'auth.hide' : 'auth.show');
    togglePwd.setAttribute('aria-pressed', String(showing));
  });

  document.querySelectorAll('[data-open-setup]').forEach((button) => button.addEventListener('click', () => dialog.showModal()));
  function discardRegistration() {
    if (saving) return;
    form.reset(); password.type = confirm.type = 'password'; confirm.setCustomValidity('');
    for (const input of form.querySelectorAll('input')) input.removeAttribute('aria-invalid');
    for (const feedback of form.querySelectorAll('.field-feedback')) feedback.hidden = true;
    for (const check of form.querySelectorAll('.field-check')) check.hidden = true;
    for (const button of [togglePwd, document.querySelector('#toggle-setup-confirm')]) { if(button){setText(button,'auth.show');button.setAttribute('aria-pressed','false');} }
    validatePassword(false); status.hidden = true; dialog.close();
  }
  document.querySelector('#toggle-setup-confirm')?.addEventListener('click', event => {const showing=confirm.type==='password';confirm.type=showing?'text':'password';setText(event.currentTarget,showing?'auth.hide':'auth.show');event.currentTarget.setAttribute('aria-pressed',String(showing));});
  document.querySelector('#setup-cancel').addEventListener('click', discardRegistration);
  document.addEventListener('fluye:languagechange', () => { if (confirm.value) validateConfirm(true); });
  dialog.addEventListener('cancel', (event) => { if (saving) event.preventDefault(); });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving) return;
    const nOk = validateName(true);
    const eOk = validateEmail(true);
    const pOk = validatePassword(true);
    const cOk = validateConfirm(true);
    if (!nOk || !eOk || !pOk || !cOk) {
      (!nOk ? nameInput : !eOk ? emailInput : !pOk ? password : confirm).focus();
      return;
    }

    const data = new FormData(form);
    saving = true;
    status.hidden = true;
    setText(submit, 'auth.saving');
    form.setAttribute('aria-busy', 'true');
    form.querySelectorAll('input,button').forEach((element) => { element.disabled = true; });
    try {
      const response = await feedbackFetch(form.action, { method: 'POST', body: data, signal: AbortSignal.timeout(15000) });
      const result = await response.json();
      if (response.ok) {
        form.reset();
        window.location.assign('/login?cuenta=creada');
        return;
      }
      if (result.message) {
        delete status.dataset.i18n;
        status.dataset.i18nServer = result.message;
        status.textContent = translateMessage(result.message);
      } else {
        delete status.dataset.i18nServer;
        setText(status, 'auth.failedSave');
      }
      status.hidden = false;
    } catch {
      delete status.dataset.i18nServer;
      setText(status, 'auth.saveConnection');
      status.hidden = false;
    } finally {
      saving = false;
      setText(submit, 'auth.saveAccount');
      form.removeAttribute('aria-busy');
      form.querySelectorAll('input,button').forEach((element) => { element.disabled = false; });
    }
  });
}

// Integración OAuth2 oficial: Si existe GOOGLE_CLIENT_ID en .env usa el popup real de Google (accounts.google.com)
const socialContainer = document.querySelector('[data-google-client-id]');
const realGoogleClientId = socialContainer?.getAttribute('data-google-client-id')?.trim()
  || '';

function loadGoogleGsiScript() {
  if (window.google?.accounts?.oauth2) return Promise.resolve(window.google);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.defer = true;
    s.onload = () => resolve(window.google);
    s.onerror = () => reject(new Error('Google GSI no disponible'));
    document.head.appendChild(s);
  });
}

for (const btn of document.querySelectorAll('[data-open-oauth]')) {
  btn.addEventListener('click', async () => {
    const provider = btn.getAttribute('data-open-oauth') || 'google';
    if (dialog?.open) dialog.close();
    const loginStatus = document.querySelector('#login-status, [data-google-status]');
    const showOauthError = (msg) => {
      if (loginStatus) {
        loginStatus.textContent = msg;
        loginStatus.hidden = false;
        loginStatus.dataset.state = 'error';
      }
    };

    if (provider === 'google' && realGoogleClientId) {
      try {
        const google = await loadGoogleGsiScript();
        const tokenClient = google.accounts.oauth2.initTokenClient({
          client_id: realGoogleClientId,
          scope: 'openid email profile',
          prompt: 'select_account',
          error_callback: () => {
            showOauthError(
              `Google bloqueó el acceso para ${window.location.origin}. Agrega esta URL en "Orígenes de JavaScript autorizados" de Google Cloud Console o ingresa con tu correo.`
            );
          },
          callback: async (tokenResponse) => {
            if (!tokenResponse?.access_token) {
              showOauthError('Google no completó la autorización. Vuelve a intentarlo.');
              return;
            }
            try {
              const body = new FormData();
              body.set('provider', 'google');
              body.set('link',btn.dataset.linkGoogle==='1'?'1':'0');
              body.set('access_token', tokenResponse.access_token);
              const res = await feedbackFetch('/api/auth/oauth', { method: 'POST', body, signal: AbortSignal.timeout(20000) });
              const data = await res.json();
              if (res.ok && data.next) window.location.assign(data.next);
              else showOauthError(data?.message || 'No pudimos completar el inicio de sesión con Google.');
            } catch { showOauthError('No pudimos conectar con Fluye. Comprueba la conexión y reintenta.'); }
          },
        });
        tokenClient.requestAccessToken();
        return;
      } catch {
        showOauthError('No pudimos conectar con los servicios de Google. Verifica tu conexión o ingresa con tu correo.');
        return;
      }
    }
    showOauthError(
      'El administrador debe configurar el Client ID de Google. Mientras tanto, ingresa con tu correo y contraseña.'
    );
  });
}

if (dialog && new URLSearchParams(window.location.search).get('crear') === '1') dialog.showModal();
