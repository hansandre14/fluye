import {translateLiteral} from './messages.js';
import { createTranslator, dictionaries, isLocale, LOCALE_COOKIE } from './index.js';
import { formatRegionalNow } from './format.js';

export function t(key, params = {}) {
  return createTranslator(document.documentElement.dataset.locale || 'es')(key, params);
}

export function setText(element, key, params = {}) {
  if (!element) return;
  element.dataset.i18n = key;
  element.dataset.i18nParams = JSON.stringify(params);
  element.textContent = t(key, params);
}

export function translateMessage(message){return translateLiteral(message,document.documentElement.dataset.locale||'es');}

function paramsOf(element) {
  try {
    const params = JSON.parse(element.dataset.i18nParams || '{}');
    const keys = JSON.parse(element.dataset.i18nParamKeys || '{}');
    for (const [name, key] of Object.entries(keys)) params[name] = t(key);
    return params;
  } catch { return {}; }
}

export function translatePage() {
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n, paramsOf(node));
  for (const attribute of ['aria-label', 'title', 'placeholder']) {
    for (const node of document.querySelectorAll(`[data-i18n-${attribute}]`)) {
      node.setAttribute(attribute, t(node.getAttribute(`data-i18n-${attribute}`), paramsOf(node)));
    }
  }
  for (const node of document.querySelectorAll('[data-i18n-server], [data-server-message]')) {
    node.textContent = translateMessage(node.dataset.i18nServer || node.dataset.serverMessage);
  }
  for (const select of document.querySelectorAll('[data-language-select]')) select.value = document.documentElement.dataset.locale;
  const activeLocale = document.documentElement.dataset.locale;
  const activeLabel = activeLocale === 'qu' ? 'Quechua · Qheswa' : 'Español (Perú)';
  for (const current of document.querySelectorAll('[data-lang-current]')) current.textContent = activeLabel;
  for (const opt of document.querySelectorAll('[data-lang-option]')) {
    const selected = opt.getAttribute('data-lang-option') === activeLocale;
    opt.setAttribute('aria-selected', String(selected));
    const check = opt.querySelector('.lang-check');
    if (check) check.textContent = selected ? '✓' : '';
  }
  const heading = document.querySelector('.finance-heading h1');
  if (heading) document.title = heading.textContent + ' | Fluye';
}

export function setLocale(locale) {
  if (!isLocale(locale)) return;
  document.documentElement.dataset.locale = locale;
  try{localStorage.setItem('fluye_locale',locale);}catch{}
  document.documentElement.lang = locale + '-PE';
  document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
  const url = new URL(location.href);
  // La cookie conserva la preferencia al seguir enlaces o enviar formularios.
  url.searchParams.set('lang', locale);
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  translatePage();
  document.dispatchEvent(new CustomEvent('fluye:languagechange', { detail: { locale } }));
  const status = document.querySelector('[data-language-status]');
  if (status) status.textContent = t('language.changed');
}

if (typeof document !== 'undefined') {
  document.addEventListener('change', (event) => {
    if (event.target instanceof HTMLSelectElement && event.target.matches('[data-language-select]')) setLocale(event.target.value);
  });
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const option = target?.closest('[data-lang-option]');
    if (option) {
      const code = option.getAttribute('data-lang-option');
      const dropdown = option.closest('[data-lang-dropdown]');
      if (dropdown instanceof HTMLDetailsElement) dropdown.open = false;
      if (code) setLocale(code);
      return;
    }
    for (const dropdown of document.querySelectorAll('[data-lang-dropdown][open]')) {
      if (!dropdown.contains(target)) dropdown.open = false;
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      for (const dropdown of document.querySelectorAll('[data-lang-dropdown][open]')) dropdown.open = false;
    }
  });
  const updateClock = () => {
    for (const node of document.querySelectorAll('[data-regional-clock]')) node.textContent = formatRegionalNow();
  };
  updateClock();
  setInterval(updateClock, 30000);
}

// Translate only designated UI feedback, never arbitrary user names, notes or concepts.
if(typeof document!=='undefined'){
 let scheduled=false;
 const refreshFeedback=()=>{scheduled=false;for(const node of document.querySelectorAll('[role=status],[role=alert],[data-voice-btn-label],[data-assistant-mic-label]')){
  if(node.children.length||node.hasAttribute('data-i18n')||!node.textContent?.trim())continue;
  const previous=node.dataset.i18nServer,current=node.textContent;
  const raw=previous&&(current===previous||current===translateMessage(previous))?previous:current;
  const translated=translateMessage(raw);node.dataset.i18nServer=raw;if(translated!==current)node.textContent=translated;
 }};
 const schedule=()=>{if(!scheduled){scheduled=true;queueMicrotask(refreshFeedback);}};
 new MutationObserver(schedule).observe(document.body,{childList:true,characterData:true,subtree:true});
 document.addEventListener('fluye:languagechange',schedule);schedule();
}
