import { t, setText, translateMessage } from '../i18n/client.js';

const form = document.querySelector('[data-recovery]');
if (form instanceof HTMLFormElement) {
  const status = form.querySelector('[data-recovery-status]');
  const submit = form.querySelector('button[type="submit"]');
  const reset = form.hasAttribute('data-reset');
  const labelKey = reset ? 'recovery.save' : 'recovery.send';
  const emailInput = /** @type {HTMLInputElement|null} */ (form.querySelector('#recovery-email'));
  const emailCheck = form.querySelector('#recovery-email-check');
  const emailFeedback = /** @type {HTMLElement|null} */ (form.querySelector('#recovery-email-feedback'));
  const resetPwd = /** @type {HTMLInputElement|null} */ (form.querySelector('#reset-password'));
  const resetConfirm = /** @type {HTMLInputElement|null} */ (form.querySelector('#reset-confirm'));
  const resetPwdToggle = form.querySelector('#toggle-reset-password');
  const resetPwdFeedback = /** @type {HTMLElement|null} */ (form.querySelector('#reset-password-feedback'));
  const resetConfirmFeedback = /** @type {HTMLElement|null} */ (form.querySelector('#reset-confirm-feedback'));
  const resetConfirmCheck = form.querySelector('#reset-confirm-check');

  function show(key, success = false, serverMessage = '') {
    if (serverMessage) {
      delete status.dataset.i18n;
      status.dataset.i18nServer = serverMessage;
      status.textContent = translateMessage(serverMessage);
    } else {
      delete status.dataset.i18nServer;
      setText(status, key);
    }
    status.classList.toggle('status-success', success);
    status.hidden = false;
  }

  if (emailInput) {
    const checkRecoveryEmail = (force = false) => {
      const val = emailInput.value.trim();
      if (!val && !force) {
        emailInput.removeAttribute('aria-invalid');
        if (emailFeedback) emailFeedback.hidden = true;
        if (emailCheck) emailCheck.hidden = true;
        return false;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val)) {
        emailInput.setAttribute('aria-invalid', 'true');
        if (emailFeedback) {
          emailFeedback.textContent = t('auth.validEmail');
          emailFeedback.hidden = false;
        }
        if (emailCheck) emailCheck.hidden = true;
        return false;
      }
      emailInput.setAttribute('aria-invalid', 'false');
      if (emailFeedback) emailFeedback.hidden = true;
      if (emailCheck) emailCheck.hidden = false;
      return true;
    };
    emailInput.addEventListener('input', () => checkRecoveryEmail(false));
    emailInput.addEventListener('blur', () => checkRecoveryEmail(true));
  }

  if (reset) {
    const token = new URLSearchParams(location.hash.slice(1)).get('token');
    if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) {
      form.elements.namedItem('token').value = token;
      submit.disabled = false;
    } else show('recovery.openLink');

    const validateResetFields = () => {
      if (!resetPwd || !resetConfirm) return true;
      const lenOk = resetPwd.value.length >= 10;
      if (resetPwd.value && !lenOk) {
        resetPwd.setAttribute('aria-invalid', 'true');
        if (resetPwdFeedback) {
          resetPwdFeedback.textContent = 'Usa al menos 10 caracteres para tu nueva contraseña.';
          resetPwdFeedback.hidden = false;
        }
      } else {
        if (resetPwd.value) resetPwd.setAttribute('aria-invalid', 'false');
        if (resetPwdFeedback) resetPwdFeedback.hidden = true;
      }

      if (resetConfirm.value) {
        const match = resetConfirm.value === resetPwd.value;
        resetConfirm.setAttribute('aria-invalid', String(!match));
        if (resetConfirmCheck) resetConfirmCheck.hidden = !match;
        if (resetConfirmFeedback) {
          resetConfirmFeedback.textContent = match ? '✓ Las contraseñas coinciden' : t('auth.mismatch');
          resetConfirmFeedback.classList.toggle('field-feedback-ok', match);
          resetConfirmFeedback.hidden = false;
        }
      }
      return lenOk && resetConfirm.value === resetPwd.value;
    };

    resetPwd?.addEventListener('input', validateResetFields);
    resetConfirm?.addEventListener('input', validateResetFields);
    resetPwdToggle?.addEventListener('click', () => {
      if (!resetPwd || !resetConfirm) return;
      const showing = resetPwd.type === 'password';
      resetPwd.type = showing ? 'text' : 'password';
      resetConfirm.type = showing ? 'text' : 'password';
      setText(resetPwdToggle, showing ? 'auth.hide' : 'auth.show');
      resetPwdToggle.setAttribute('aria-pressed', String(showing));
    });
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    if (!reset && emailInput && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailInput.value.trim())) {
      emailInput.focus();
      show('auth.validEmail');
      return;
    }
    if (reset && form.elements.namedItem('password').value.length < 10) {
      show('auth.serverPasswordLength');
      return;
    }
    if (reset && form.elements.namedItem('password').value !== form.elements.namedItem('confirm').value) {
      show('auth.mismatch');
      return;
    }
    const data = new FormData(form);
    form.setAttribute('aria-busy', 'true');
    status.hidden = true;
    submit.disabled = true;
    setText(submit, reset ? 'auth.saving' : 'recovery.sending');
    try {
      const response = await fetch(form.getAttribute('action'), {
        method: 'POST', body: data, signal: AbortSignal.timeout(10000),
      });
      const result = await response.json();
      if (response.ok && reset) {
        form.reset();
        location.replace('/login?clave=actualizada');
        return;
      }
      show('recovery.failed', response.ok, result.message || '');
    } catch {
      show('recovery.failed');
    } finally {
      submit.disabled = false;
      setText(submit, labelKey);
      form.removeAttribute('aria-busy');
    }
  });
}
