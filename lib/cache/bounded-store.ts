export const MAX_MEMORY_ENTRIES = 1_000;

// Keeps a process-local store from growing forever (it is the fallback when Redis is missing):
// drop expired entries first, then the oldest ones (a Map iterates in insertion order)
export const pruneMemoryStore = <V>(
  store: Map<string, V>,
  expiresAt: (value: V) => number,
  maxEntries = MAX_MEMORY_ENTRIES
): void => {
  if (store.size < maxEntries) return;

  const now = Date.now();
  for (const [key, value] of store) {
    if (expiresAt(value) <= now) store.delete(key);
  }

  for (const key of store.keys()) {
    if (store.size < maxEntries) break;
    store.delete(key);
  }
};
