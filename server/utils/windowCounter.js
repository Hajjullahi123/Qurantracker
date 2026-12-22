/**
 * Small in-memory counter for "no more than N things in a time window" limits.
 * It lives in one server process, so it resets when the server restarts. Good enough to stop spam and guessing,
 * not a replacement for a shared limiter if the app ever runs on several servers.
 */
function makeWindowCounter(windowMs) {
  const hits = new Map();
  const prune = (key, now) => {
    const list = (hits.get(key) || []).filter(t => now - t < windowMs);
    if (list.length) hits.set(key, list); else hits.delete(key);
    return list;
  };
  return {
    count: (key, now = Date.now()) => prune(key, now).length,
    add: (key, now = Date.now()) => { const l = prune(key, now); l.push(now); hits.set(key, l); },
    clear: (key) => hits.delete(key),
    reset: () => hits.clear()
  };
}

module.exports = { makeWindowCounter };
