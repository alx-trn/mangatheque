// Stockage local (IndexedDB) : tout reste sur l'appareil.
const DB_NAME = 'mangatheque';
const DB_VERSION = 2;
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [name, opts] of [
        ['library', { keyPath: 'key' }],   // ma bibliothèque
        ['media', { keyPath: 'key' }],     // fiches consultées en ligne (cache)
        ['covers', null],                  // couvertures (Blob)
        ['kv', null],                      // réglages divers
        ['history', { keyPath: 'id', autoIncrement: true }], // journal d'activité
        ['mcat', null],                    // catalogue manga hors ligne (par pages)
        ['cache', null],                   // réponses en ligne gardées pour le hors ligne
      ]) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, opts || undefined);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then(r => { out = r; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}
const wrap = req => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export const db = {
  get: (store, key) => tx(store, 'readonly', s => wrap(s.get(key))),
  all: (store) => tx(store, 'readonly', s => wrap(s.getAll())),
  keys: (store) => tx(store, 'readonly', s => wrap(s.getAllKeys())),
  put: (store, val, key) => tx(store, 'readwrite', s => { key === undefined ? s.put(val) : s.put(val, key); }),
  putMany: (store, vals) => tx(store, 'readwrite', s => { vals.forEach(v => s.put(v)); }),
  add: (store, val) => tx(store, 'readwrite', s => { s.add(val); }),
  del: (store, key) => tx(store, 'readwrite', s => { s.delete(key); }),
  clear: (store) => tx(store, 'readwrite', s => { s.clear(); }),
};
