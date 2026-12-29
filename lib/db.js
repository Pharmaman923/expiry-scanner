// Scans are kept on the phone only, in IndexedDB (photos are too big for
// localStorage). Nothing leaves the device.

const DB_NAME = 'expiry-scans';
const STORE = 'scans';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const os = db.createObjectStore(STORE, { keyPath: 'id' });
        os.createIndex('ts', 'ts');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let result;
    try {
      result = fn(store);
    } catch (e) {
      reject(e);
      return;
    }
    t.oncomplete = () => resolve(result && result.__req ? result.__req.result : result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export async function all() {
  const rows = await tx('readonly', (s) => s.getAll());
  return (rows || []).sort((a, b) => b.ts - a.ts);
}

export async function put(rec) {
  return tx('readwrite', (s) => s.put(rec));
}

export async function get(id) {
  return tx('readonly', (s) => s.get(id));
}

export async function del(id) {
  return tx('readwrite', (s) => s.delete(id));
}

export async function clear() {
  return tx('readwrite', (s) => s.clear());
}
