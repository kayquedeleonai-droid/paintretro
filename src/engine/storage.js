// IndexedDB storage: autosave (incremental, per layer) and saved versions.
const DB_NAME = 'paintretro';
let dbp = null;

function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      if (!d.objectStoreNames.contains('versions')) { const s = d.createObjectStore('versions', { keyPath: 'id', autoIncrement: true }); s.createIndex('uid', 'uid'); }
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return db().then((d) => new Promise((res, rej) => {
    const t = d.transaction(store, mode); const s = t.objectStore(store);
    let out; const r = fn(s); if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('abort'));
  }));
}

export const kvGet = (k) => tx('kv', 'readonly', (s) => s.get(k));
export const kvSet = (k, v) => tx('kv', 'readwrite', (s) => s.put(v, k));
export const kvDel = (k) => tx('kv', 'readwrite', (s) => s.delete(k));
export const kvKeys = () => tx('kv', 'readonly', (s) => s.getAllKeys());

export async function kvDelPrefix(prefix, keep = new Set()) {
  const keys = await kvKeys();
  await tx('kv', 'readwrite', (s) => { for (const k of keys) if (typeof k === 'string' && k.startsWith(prefix) && !keep.has(k)) s.delete(k); });
}

export async function addVersion(rec, maxPerProject = 10) {
  await tx('versions', 'readwrite', (s) => s.add(rec));
  const all = await listVersions(rec.uid);
  const extra = all.slice(maxPerProject);
  if (extra.length) await tx('versions', 'readwrite', (s) => { for (const v of extra) s.delete(v.id); });
}
export async function listVersions(uid) {
  const all = await tx('versions', 'readonly', (s) => (uid ? s.index('uid').getAll(uid) : s.getAll()));
  return (all || []).sort((a, b) => b.date - a.date);
}
export const getVersion = (id) => tx('versions', 'readonly', (s) => s.get(id));
export const deleteVersion = (id) => tx('versions', 'readwrite', (s) => s.delete(id));

export async function storageEstimate() {
  try { const e = await navigator.storage?.estimate?.(); return e || null; } catch { return null; }
}
export async function persistStorage() { try { return await navigator.storage?.persist?.(); } catch { return false; } }
