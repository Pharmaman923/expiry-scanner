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

// Run one request in its own transaction and resolve with the request result
// once the transaction commits.
async function run(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    let req;
    const t = db.transaction(STORE, mode);
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
    try {
      req = fn(t.objectStore(STORE));
    } catch (e) {
      reject(e);
    }
  });
}

export async function all() {
  const rows = await run('readonly', (s) => s.getAll());
  return (Array.isArray(rows) ? rows : []).sort((a, b) => b.ts - a.ts);
}

export function put(rec) {
  return run('readwrite', (s) => s.put(rec));
}

export function get(id) {
  return run('readonly', (s) => s.get(id));
}

export function del(id) {
  return run('readwrite', (s) => s.delete(id));
}

export function clear() {
  return run('readwrite', (s) => s.clear());
}
