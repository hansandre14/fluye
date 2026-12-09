import {localize,localizeOfflineUI} from './locale.js';
import { activeUser, getRecord, putSnapshot, enqueue, removePending, sync, offlineStatus, unlockOffline, lockUser } from './lite-store.js';

const $ = (s) => document.querySelector(s);
let userId = null;
let record = null;
let account = new URLSearchParams(location.search).get('cuenta') === 'profesional' ? 'profesional' : 'personal';
let hidden = false;
let syncing = false;
let currentView = 'summary';

try {
  hidden = localStorage.getItem('fluye_offline_privacy') === '1';
} catch {}

const pathViewMap = {
  '/registro': 'register',
  '/presupuestos': 'budgets',
  '/movimientos': 'movements',
};
if (pathViewMap[location.pathname]) currentView = pathViewMap[location.pathname];

const money = (cents) => {
  if (hidden) return 'S/ •••••';
  return new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' }).format(Number(cents || 0) / 100);
};

function today() {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date()).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}`;
}

function showStatus(msg, showUnhideBtn = false) {
  const bar = $('#status-banner');
  const txt = $('#status');
  const btn = $('#unhide-and-fetch');
  if (!msg) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  txt.textContent = msg;
  btn.hidden = !showUnhideBtn;
}

let toastTimer;
function toast(msg) {
  const el = $('#offline-toast');
  $('#offline-toast-text').textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4500);
}

function switchView(view) {
  currentView = view;
  for (const id of ['summary', 'register', 'budgets', 'movements']) {
    $('#' + id).hidden = id !== view;
  }
  for (const btn of document.querySelectorAll('.finance-nav [data-view]')) {
    btn.setAttribute('aria-current', btn.dataset.view === view ? 'page' : 'false');
  }
}

function computeLiveData() {
  const base = record.snapshot.accounts[account];
  const pending = (record.pending || []).filter((p) => p.account === account);
  const todayStr = today();
  const monthPrefix = todayStr.slice(0, 7);

  let deltaBalance = 0;
  let deltaIncome = 0;
  let deltaExpenses = 0;
  let deltaToday = 0;
  const groupMap = new Map((base.summary.groups || []).map((g) => [g.category, Number(g.amount || 0)]));
  const budgetMap = new Map((base.budgets?.rows || []).map((b) => [b.category, { ...b }]));

  const pendingNormalized = pending.map((p) => {
    const cents = Math.round(Number(String(p.amount).replace(',', '.')) * 100);
    const isIncome = p.kind === 'ingreso';
    deltaBalance += isIncome ? cents : -cents;
    if (String(p.date || '').startsWith(monthPrefix)) {
      if (isIncome) deltaIncome += cents;
      else {
        deltaExpenses += cents;
        groupMap.set(p.category, (groupMap.get(p.category) || 0) + cents);
        if (budgetMap.has(p.category)) {
          budgetMap.get(p.category).spent += cents;
        }
      }
    }
    if (!isIncome && p.date === todayStr) deltaToday += cents;
    return { ...p, amount: cents, pending: true };
  });

  const limit = Number(base.summary.limit || 0);
  const todaySpent = Number(base.summary.todaySpent || 0) + deltaToday;
  const available = Math.max(0, limit - todaySpent);
  const balance = Number(base.summary.balance || 0) + deltaBalance;
  const income = Number(base.summary.income || 0) + deltaIncome;
  const expenses = Number(base.summary.expenses || 0) + deltaExpenses;

  const groups = [...groupMap.entries()]
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);

  const allMovements = [...pendingNormalized.reverse(), ...(base.rows || [])];

  return {
    pendingCount: pending.length,
    limit,
    todaySpent,
    available,
    balance,
    income,
    expenses,
    groups,
    budgets: [...budgetMap.values()],
    allMovements,
  };
}

function makeMovementItem(row, allowDeletePending = false) {
  const li = document.createElement('li');
  const initial = document.createElement('span');
  initial.className = 'movement-initial';
  initial.textContent = (row.concept || 'M').trim()[0].toUpperCase();

  const meta = document.createElement('span');
  meta.className = 'recent-concept';
  const title = document.createElement('strong');
  title.textContent = row.concept || 'Movimiento';
  if (row.pending) {
    const tag = document.createElement('span');
    tag.className = 'pending-tag';
    tag.textContent = 'Pendiente';
    title.append(tag);
  }
  const sub = document.createElement('small');
  sub.textContent = `${row.date} · ${row.category || 'General'}`;
  meta.append(title, sub);

  const amt = document.createElement('strong');
  amt.className = 'amount-text ' + (row.kind === 'ingreso' ? 'positive' : '');
  amt.textContent = (row.kind === 'ingreso' ? '+ ' : '− ') + money(row.amount);

  li.append(initial, meta, amt);

  if (allowDeletePending && row.pending) {
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'del-pending-btn';
    del.textContent = 'Quitar';
    del.addEventListener('click', async () => {
      await removePending(userId, row.id);
      await refresh();
      toast('Movimiento pendiente eliminado.');
    });
    li.append(del);
  } else {
    const spacer = document.createElement('span');
    li.append(spacer);
  }
  return li;
}

function renderQuickChips() {
  const templates = account === 'profesional'
    ? [
        { kind: 'ingreso', concept: 'Honorarios profesionales', category: 'Honorarios', label: '+ Honorarios' },
        { kind: 'ingreso', concept: 'Venta a cliente', category: 'Ventas', label: '+ Venta' },
        { kind: 'gasto', concept: 'Suscripción de software', category: 'Servicios', label: '− Software' },
        { kind: 'gasto', concept: 'Movilidad / Visita', category: 'Transporte', label: '− Movilidad' },
      ]
    : [
        { kind: 'gasto', concept: 'Almuerzo / Menú', category: 'Alimentación', label: '− Almuerzo' },
        { kind: 'gasto', concept: 'Transporte / Pasaje', category: 'Transporte', label: '− Transporte' },
        { kind: 'gasto', concept: 'Compras del hogar', category: 'Alimentación', label: '− Supermercado' },
        { kind: 'ingreso', concept: 'Sueldo / Quincena', category: 'Salario', label: '+ Sueldo' },
      ];

  for (const containerId of ['quick-chips', 'register-chips']) {
    const el = $('#' + containerId);
    el.replaceChildren();
    for (const tpl of templates) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'template-chip' + (tpl.kind === 'ingreso' ? ' template-income' : '');
      btn.textContent = tpl.label;
      btn.addEventListener('click', () => {
        switchView('register');
        setKind(tpl.kind);
        $('#entry [name=concept]').value = tpl.concept;
        $('#entry [name=category]').value = tpl.category;
        $('#entry-account').value = account;
        $('#entry [name=amount]').focus();
      });
      el.append(btn);
    }
  }
}

function render() {
  const netChip = $('#offline-net-chip');
  const onlineLink = $('#online-link');
  netChip.textContent = navigator.onLine ? 'Conectado' : 'Sin conexión';
  onlineLink.hidden = !navigator.onLine;

  if (!record?.snapshot) {
    $('#app').hidden = true;
    showStatus('Inicia sesión con internet una vez para guardar tu copia sin conexión en este dispositivo.');
    return;
  }

  $('#app').hidden = false;
  showStatus('');
  const snap = record.snapshot;
  const firstName = (snap.name || 'Usuario').trim().split(/\s+/)[0];
  const initials = (snap.name || 'FL').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const isPro = account === 'profesional';

  $('.finance-shell').dataset.accountTheme = account;
  $('#offline-account-label').textContent = isPro
    ? 'Cuenta Profesional · Negocio y trabajo'
    : 'Cuenta Personal · Finanzas del día a día';
  $('#offline-greeting').textContent = `¡Hola, ${firstName}!`;
  $('#offline-subtitle').textContent = isPro
    ? `Así va tu negocio hoy · ${today().split('-').reverse().join('/')}`
    : `Así va tu alcancía personal hoy · ${today().split('-').reverse().join('/')}`;
  $('#identity').textContent = `Copia: ${new Date(snap.downloadedAt).toLocaleString('es-PE')}`;
  $('#offline-avatar').textContent = initials;

  for (const btn of document.querySelectorAll('[data-offline-account]')) {
    btn.setAttribute('aria-current', btn.dataset.offlineAccount === account ? 'page' : 'false');
  }

  const live = computeLiveData();
  $('#sync-label').textContent = live.pendingCount > 0 ? `Sincronizar (${live.pendingCount})` : 'Sincronizar';
  const pendingPill = $('#offline-pending-pill');
  if (live.pendingCount > 0) {
    pendingPill.hidden = false;
    pendingPill.textContent = `${live.pendingCount} pendiente${live.pendingCount === 1 ? '' : 's'}`;
  } else {
    pendingPill.hidden = true;
  }

  // Hero
  $('#spending-title').textContent = isPro ? 'Presupuesto operativo diario' : 'Disponible para gastar hoy';
  $('#hero-available').textContent = money(live.available);
  $('#hero-spending-copy').textContent = live.limit > 0
    ? `De tu alcancía diaria de ${money(live.limit)} · Hoy gastaste ${money(live.todaySpent)}`
    : `Hoy gastaste ${money(live.todaySpent)}`;

  const pct = live.limit > 0 ? Math.max(0, Math.min(100, Math.round((live.available / live.limit) * 100))) : 100;
  $('#hero-progress-wrap').hidden = hidden;
  $('#hero-progress-bar').value = pct;
  $('#hero-progress-pct').textContent = `${pct} % disponible`;
  const overEl = $('#hero-over-limit');
  if (live.limit > 0 && live.todaySpent > live.limit && !hidden) {
    overEl.hidden = false;
    overEl.textContent = `Superaste tu límite diario por ${money(live.todaySpent - live.limit)}.`;
  } else {
    overEl.hidden = true;
  }

  // Metrics
  $('#metric-1-label').textContent = isPro ? 'Resultado del mes' : 'Saldo total';
  $('#metric-1-value').textContent = money(isPro ? (live.income - live.expenses) : live.balance);
  $('#metric-1-hint').textContent = isPro ? 'Ingresos menos costos del mes' : 'Ingresos menos gastos acumulados';
  $('#metric-2-label').textContent = isPro ? 'Ingresos / Ventas' : 'Ingresos';
  $('#metric-2-value').textContent = money(live.income);
  $('#metric-3-label').textContent = isPro ? 'Costos operativos' : 'Gastos';
  $('#metric-3-value').textContent = money(live.expenses);

  // Envelopes
  $('#envelopes-title').textContent = isPro ? 'Centros de gasto' : 'Sobres del mes';
  const envList = $('#envelopes-list');
  envList.replaceChildren();
  const topGroups = live.groups.slice(0, 4);
  $('#envelopes-empty').hidden = topGroups.length > 0;
  topGroups.forEach((g, i) => {
    const li = document.createElement('li');
    li.className = 'envelope-' + i;
    li.innerHTML = `<span class="envelope-dot" aria-hidden="true"></span><span>${localize(g.category)}</span><strong>${money(g.amount)}</strong>`;
    envList.append(li);
  });

  // Recent
  $('#recent-title').textContent = isPro ? 'Movimientos del negocio' : 'Movimientos recientes';
  const recentList = $('#recent-list');
  recentList.replaceChildren();
  const recentRows = live.allMovements.slice(0, 6);
  $('#recent-empty').hidden = recentRows.length > 0;
  recentList.hidden = recentRows.length === 0;
  for (const r of recentRows) recentList.append(makeMovementItem(r, false));

  // History with filter
  const search = ($('#mov-search').value || '').trim().toLowerCase();
  const kindFilter = $('#mov-kind-filter').value;
  const filtered = live.allMovements.filter((r) => {
    if (kindFilter !== 'all' && r.kind !== kindFilter) return false;
    if (search && !`${r.concept} ${localize(r.category)} ${r.date}`.toLowerCase().includes(search)) return false;
    return true;
  });
  $('#movements-count').textContent = `${filtered.length} ${filtered.length === 1 ? 'registro' : 'registros'}`;
  const histEl = $('#history');
  histEl.replaceChildren();
  $('#history-empty').hidden = filtered.length > 0;
  for (const r of filtered) histEl.append(makeMovementItem(r, true));

  // Budgets
  const budgetList = $('#budget-list');
  budgetList.replaceChildren();
  $('#budgets-empty').hidden = live.budgets.length > 0;
  for (const b of live.budgets) {
    const li = document.createElement('li');
    li.className = 'budget-card';
    const bPct = b.limit > 0 ? Math.min(100, Math.round((b.spent / b.limit) * 100)) : 0;
    const cls = b.limit > 0 && b.spent > b.limit ? 'danger' : bPct >= 85 ? 'warn' : '';
    li.innerHTML = `
      <div class="budget-head">
        <span>${localize(b.category)}</span>
        <span>${money(b.spent)}${b.limit ? ` / ${money(b.limit)}` : ' (sin límite)'}</span>
      </div>
      ${b.limit ? `<div class="budget-track"><div class="budget-fill ${cls}" style="width:${bPct}%"></div></div>` : ''}
    `;
    budgetList.append(li);
  }

  renderQuickChips();
}

function categories() {
  const select = $('#entry [name=category]');
  if (!select || !record?.snapshot?.categories) return;
  select.replaceChildren();
  const kind = $('#entry [name=kind]').value;
  for (const label of record.snapshot.categories[kind] || []) {
    const option = document.createElement('option');
    option.value = label;
    option.textContent = label;
    select.append(option);
  }
}

function setKind(kind) {
  $('#entry [name=kind]').value = kind;
  for (const btn of document.querySelectorAll('[data-kind-btn]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.kindBtn === kind));
  }
  categories();
}

async function refresh() {
  record = await getRecord(userId);
  render();
}

async function fetchSnapshotIfOnline() {
  if (!navigator.onLine || !userId || !(await offlineStatus(userId)).consent) return false;
  try { await getRecord(userId); } catch { return false; }
  try {
    const res = await fetch('/api/offline', { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    if (res.status === 403 && !record?.snapshot) {
      showStatus('Tienes activado "Ocultar montos" en tu cuenta. Muéstralos para descargar la copia local.', true);
      return false;
    }
    if(res.status===401){await lockUser(userId);locked('Tu sesión terminó. La copia está bloqueada.');return false;}
    if (res.ok) {
      const snap = await res.json();
      if (!userId || snap.userId === userId) {
        userId = snap.userId;
        await putSnapshot(snap);
        await refresh();
        return true;
      }
    }
  } catch {}
  return false;
}

async function synchronize() {
  if (syncing || !userId) return;
  syncing = true;
  $('#sync').disabled = true;
  try {
    const result = await sync(userId);
    await fetchSnapshotIfOnline();
    await refresh();
    toast(result.synced > 0 ? `${result.synced} movimiento(s) sincronizado(s).` : 'Copia actualizada y al día.');
  } catch (e) {
    toast(e.message || 'No se pudo sincronizar ahora.');
  } finally {
    syncing = false;
    $('#sync').disabled = false;
  }
}

// Event listeners
$('#sync').addEventListener('click', synchronize);

$('#unhide-and-fetch').addEventListener('click', async () => {
  await fetch('/api/preferencias', {
    method: 'POST',
    body: new URLSearchParams({ action: 'privacy', hidden: '0', account, returnTo: '/dashboard' }),
  });
  await fetchSnapshotIfOnline();
});

for (const accBtn of document.querySelectorAll('[data-offline-account]')) {
  accBtn.addEventListener('click', () => {
    account = accBtn.dataset.offlineAccount;
    $('#entry-account').value = account;
    render();
  });
}

for (const navBtn of document.querySelectorAll('.finance-nav [data-view]')) {
  navBtn.addEventListener('click', () => switchView(navBtn.dataset.view));
}

for (const jumpBtn of document.querySelectorAll('[data-jump-view]')) {
  jumpBtn.addEventListener('click', () => switchView(jumpBtn.dataset.jumpView));
}

for (const kindBtn of document.querySelectorAll('[data-kind-btn]')) {
  kindBtn.addEventListener('click', () => setKind(kindBtn.dataset.kindBtn));
}

$('#mov-search').addEventListener('input', render);
$('#mov-kind-filter').addEventListener('change', render);

const syncPrivacyBtn = () => {
  const btn = $('#offline-privacy-toggle');
  btn.setAttribute('aria-pressed', String(hidden));
  $('#offline-privacy-label').textContent = hidden ? 'Mostrar montos' : 'Ocultar montos';
};
syncPrivacyBtn();
$('#offline-privacy-toggle').addEventListener('click', () => {
  hidden = !hidden;
  try { localStorage.setItem('fluye_offline_privacy', hidden ? '1' : '0'); } catch {}
  syncPrivacyBtn();
  render();
});

const syncThemeBtn = () => {
  const dark = document.documentElement.dataset.theme === 'dark';
  $('#offline-theme-toggle').setAttribute('aria-pressed', String(dark));
  $('#offline-theme-icon').textContent = dark ? '☀️' : '🌙';
  $('#offline-theme-label').textContent = dark ? 'Claro' : 'Oscuro';
};
syncThemeBtn();
$('#offline-theme-toggle').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('fluye_theme', next); } catch {}
  syncThemeBtn();
});

$('#entry').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const values = Object.fromEntries(new FormData(form));
  const targetAccount = values.entryAccount || account;
  if (!(Number(String(values.amount).replace(',', '.')) > 0) || values.date > today()) {
    toast('Revisa el monto y la fecha.');
    return;
  }
  const btn = form.querySelector('[type=submit]');
  btn.disabled = true;
  try {
    await enqueue(userId, {
      capture_source: 'manual',
      kind: values.kind,
      amount: values.amount,
      concept: values.concept,
      category: values.category,
      date: values.date,
      note: values.note || '',
      id: crypto.randomUUID(),
      action: 'crear',
      account: targetAccount,
      returnTo: '/movimientos?cuenta=' + targetAccount,
    });
    account = targetAccount;
    const currentKind = form.elements.kind.value;
    form.reset();
    form.elements.kind.value = currentKind;
    form.elements.date.value = today();
    $('#entry-account').value = account;
    categories();
    await refresh();
    switchView('summary');
    toast('Movimiento guardado. Se sincronizará automáticamente al volver la red.');
  } catch (e) {
    toast('No se guardó: ' + e.message);
  } finally {
    btn.disabled = false;
  }
});

window.addEventListener('online', () => {
  render();
  if (userId) void synchronize();
});
window.addEventListener('offline', render);

// Decryption requires local consent and a key held only in memory.
function locked(message){if(record){record=null;location.reload();return;}record=null;$('#app').hidden=true;$('#offline-greeting').textContent='Copia privada';$('#identity').textContent='Copia bloqueada';$('#offline-unlock').hidden=false;showStatus(message||'Introduce tu clave local para continuar.');}
$('#offline-unlock-form').addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget;if(!form.reportValidity())return;const button=form.querySelector('button'),error=$('#offline-unlock-error');button.disabled=true;error.hidden=true;try{await unlockOffline(userId,form.elements.password.value);form.reset();$('#offline-unlock').hidden=true;await refresh();categories();$('#entry [name=date]').value=today();$('#entry [name=date]').max=today();switchView(currentView);}catch(e){error.textContent=e.message;error.hidden=false;}finally{button.disabled=false;}});
setInterval(async()=>{if(!userId||!record)return;try{await getRecord(userId);}catch(error){locked(error.message);}},5000);
(async()=>{if('serviceWorker'in navigator&&window.isSecureContext)navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).catch(()=>{});try{userId=await activeUser();if(!userId){render();showStatus('Autoriza y prepara una copia desde Configuración con conexión.');return;}await refresh();if(navigator.onLine)await fetchSnapshotIfOnline();if(record?.snapshot){categories();$('#entry [name=date]').value=today();$('#entry [name=date]').max=today();$('#entry-account').value=account;switchView(currentView);}}catch(error){locked(error.message);}})();

let localeRefresh=false;new MutationObserver(()=>{if(localeRefresh)return;localeRefresh=true;queueMicrotask(()=>{localeRefresh=false;localizeOfflineUI();});}).observe(document.body,{childList:true,characterData:true,subtree:true});localizeOfflineUI();
