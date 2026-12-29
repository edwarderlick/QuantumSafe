// Coalesce concurrent discovery and keep short-lived results in memory only.
export function createReadCache(ttlMs = 60000, now = Date.now) {
  const entries = new Map();
  return (key, read) => {
    const previous = entries.get(key);
    if (previous && (!previous.settled || previous.expires > now())) return previous.promise;
    const entry = { expires: now() + ttlMs };
    entry.promise = Promise.resolve().then(read).then(value=>{entry.settled=true;entry.expires=now()+ttlMs;return value;}).catch((error) => {
      if (entries.get(key) === entry) entries.delete(key);
      throw error;
    });
    entries.set(key, entry);
    return entry.promise;
  };
}
