// Tiny IndexedDB wrapper. Everything stays in the visitor's browser.
// Falls back to memory when IndexedDB is unavailable (private windows, blocked storage).

const DB_NAME = "chess-coach";
const STORES = ["kv", "games", "reviews"];

let dbPromise = null;
const memory = Object.fromEntries(STORES.map((s) => [s, new Map()]));
export let persistent = true;

function open() {
  dbPromise ||= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => STORES.forEach((s) => req.result.createObjectStore(s));
      req.onsuccess = () => resolve(req.result);
      req.onerror = req.onblocked = () => { persistent = false; resolve(null); };
    } catch {
      persistent = false;
      resolve(null);
    }
  });
  return dbPromise;
}

const wrap = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

async function run(store, mode, fn) {
  const db = await open();
  if (!db) return null;
  const tx = db.transaction(store, mode);
  const result = await fn(tx.objectStore(store));
  await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error); });
  return result;
}

export async function get(store, key) {
  const db = await open();
  if (!db) return memory[store].get(key);
  return run(store, "readonly", (s) => wrap(s.get(key)));
}

export async function put(store, key, value) {
  const db = await open();
  if (!db) { memory[store].set(key, value); return; }
  await run(store, "readwrite", (s) => wrap(s.put(value, key)));
}

export async function putMany(store, entries) {
  const db = await open();
  if (!db) { for (const [k, v] of entries) memory[store].set(k, v); return; }
  await run(store, "readwrite", async (s) => { for (const [k, v] of entries) s.put(v, k); });
}

export async function all(store) {
  const db = await open();
  if (!db) return [...memory[store].values()];
  return run(store, "readonly", (s) => wrap(s.getAll()));
}

export async function wipe() {
  const db = await open();
  if (!db) { STORES.forEach((s) => memory[s].clear()); return; }
  for (const s of STORES) await run(s, "readwrite", (st) => wrap(st.clear()));
}
