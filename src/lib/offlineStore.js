/**
 * src/lib/offlineStore.js
 * Persistencia local híbrida (IndexedDB + localStorage) para borradores y cola de sincronización Offline (PWA Modalidad B).
 */

const DB_NAME = 'fluye_offline_db';
const DB_VERSION = 1;
const STORE_DRAFTS = 'drafts';
const STORE_QUEUE = 'pending_movements';
const LS_DRAFT_KEY = 'fluye_draft_movement';
const LS_QUEUE_KEY = 'fluye_offline_queue';

function openOfflineDB() {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB no disponible'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
        db.createObjectStore(STORE_DRAFTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveDraftOffline(draft) {
  const payload = { id: 'current_draft', ...draft, updatedAt: Date.now() };
  try {
    localStorage.setItem(LS_DRAFT_KEY, JSON.stringify(payload));
    sessionStorage.setItem(LS_DRAFT_KEY, JSON.stringify(payload));
  } catch {}
  try {
    const db = await openOfflineDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DRAFTS, 'readwrite');
      tx.objectStore(STORE_DRAFTS).put(payload);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {}
}

export async function loadDraftOffline() {
  try {
    const db = await openOfflineDB();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DRAFTS, 'readonly');
      const req = tx.objectStore(STORE_DRAFTS).get('current_draft');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (record) return record;
  } catch {}
  try {
    const raw = localStorage.getItem(LS_DRAFT_KEY) || sessionStorage.getItem(LS_DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function clearDraftOffline() {
  try {
    localStorage.removeItem(LS_DRAFT_KEY);
    sessionStorage.removeItem(LS_DRAFT_KEY);
  } catch {}
  try {
    const db = await openOfflineDB();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_DRAFTS, 'readwrite');
      tx.objectStore(STORE_DRAFTS).delete('current_draft');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {}
}

export async function enqueueOfflineMovement(entry) {
  const item = {
    ...entry,
    id: entry.id || crypto.randomUUID(),
    queuedAt: Date.now(),
  };
  try {
    const list = JSON.parse(localStorage.getItem(LS_QUEUE_KEY) || '[]');
    const filtered = list.filter((x) => x.id !== item.id);
    filtered.push(item);
    localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(filtered));
  } catch {}
  try {
    const db = await openOfflineDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      tx.objectStore(STORE_QUEUE).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {}
  return item;
}

export async function getPendingOfflineMovements() {
  try {
    const db = await openOfflineDB();
    const items = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (items.length > 0) return items;
  } catch {}
  try {
    return JSON.parse(localStorage.getItem(LS_QUEUE_KEY) || '[]');
  } catch {
    return [];
  }
}

export async function flushPendingOfflineMovements() {
  const pending = await getPendingOfflineMovements();
  if (!pending.length) return { synced: 0 };
  let synced = 0;
  let lastNext = '';

  for (const item of pending) {
    try {
      const body = new FormData();
      for (const [k, v] of Object.entries(item)) {
        if (k !== 'queuedAt') body.set(k, String(v ?? ''));
      }
      const res = await fetch('/api/movimientos', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body,
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.next) lastNext = data.next;
        synced++;
        await removeOfflineMovement(item.id);
      }
    } catch {
      break;
    }
  }
  if (synced > 0) await clearDraftOffline();
  return { synced, next: lastNext };
}

async function removeOfflineMovement(id) {
  try {
    const list = JSON.parse(localStorage.getItem(LS_QUEUE_KEY) || '[]').filter((x) => x.id !== id);
    localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(list));
  } catch {}
  try {
    const db = await openOfflineDB();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      tx.objectStore(STORE_QUEUE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {}
}
