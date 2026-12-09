import {writeFileSync} from 'node:fs';
import {dictionaries} from '../src/i18n/index.js';
import {flattenMessages} from '../src/i18n/messages.js';
const es=flattenMessages(dictionaries.es),qu=flattenMessages(dictionaries.qu),map={};for(const [key,value]of Object.entries(es))if(!(value in map))map[value]=qu[key]||value;
const source=`// Generated from the same public UI dictionaries used by Astro. No user data.\nconst messages=${JSON.stringify(map)};\n`+String.raw`
export function localize(value){let locale='es';try{locale=localStorage.getItem('fluye_locale')||document.cookie.match(/(?:^|; )fluye_locale=([^;]+)/)?.[1]||'es';}catch{}if(locale!=='qu')return value;return messages[value]||value;}
export function localizeOfflineUI(){let locale='es';try{locale=localStorage.getItem('fluye_locale')||document.cookie.match(/(?:^|; )fluye_locale=([^;]+)/)?.[1]||'es';}catch{}document.documentElement.lang=locale+'-PE';for(const node of document.querySelectorAll('[data-ui-text]')){if(node.children.length)continue;const current=node.textContent,raw=node.dataset.uiOriginal||current;if(current!==raw&&current!==localize(raw))node.dataset.uiOriginal=current;else node.dataset.uiOriginal=raw;const translated=localize(node.dataset.uiOriginal);if(translated!==current)node.textContent=translated;}}
`;
writeFileSync('public/pwa/locale.js',source);
