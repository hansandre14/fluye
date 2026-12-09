import {feedbackFetch} from '../lib/feedback/audioFeedback.js';
import { t, setText } from '../i18n/client.js';
const dialog = document.querySelector('[data-admin-confirm]');
let activeForm = null;
const descriptions = {'unlock-all':'confirmAll',unlock:'confirmUnlock','revoke-sessions':'confirmRevoke',suspend:'confirmSuspend',reactivate:'confirmReactivate','check-smtp':'confirmSmtp','check-mail':'confirmSmtp'};
for (const form of document.querySelectorAll('[data-admin-action]')) {
  form.addEventListener('submit', event => {
    if (form.dataset.submitting) { event.preventDefault(); return; }
    if (form.elements.namedItem('confirmed').value === '1') {
      form.dataset.submitting = '1';
      const button = form.querySelector('button[type=submit]');
      setText(button, 'admin.working');
      setTimeout(() => { button.disabled = true; }, 0);
      return;
    }
    event.preventDefault();
    activeForm = form;
    setText(document.querySelector('[data-admin-confirm-description]'), 'admin.' + descriptions[form.dataset.action]);
    const target = document.querySelector('[data-admin-confirm-target]');
    target.hidden = !form.dataset.targetEmail;
    if (!target.hidden) setText(target, 'admin.confirmTarget', {name:form.dataset.targetName,email:form.dataset.targetEmail});
    dialog.showModal();
  });
}
document.querySelector('[data-admin-cancel]')?.addEventListener('click', () => dialog.close());
document.querySelector('[data-admin-proceed]')?.addEventListener('click', () => {
  const form = activeForm;
  if (!form) return;
  dialog.close();
  form.elements.namedItem('confirmed').value = '1';
  form.requestSubmit();
});
dialog?.addEventListener('close', () => { activeForm = null; });
window.addEventListener('pageshow', () => {
  for (const form of document.querySelectorAll('[data-admin-action]')) {
    delete form.dataset.submitting;
    form.elements.namedItem('confirmed').value = '0';
    const button = form.querySelector('button[type=submit]');
    button.disabled = button.hasAttribute('data-initial-disabled');
    setText(button, 'admin.actions.' + form.dataset.action);
  }
});
// Re-render server-filtered labels and accessible names after changing language.
document.addEventListener('fluye:languagechange', () => location.reload());
