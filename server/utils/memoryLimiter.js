/**
 * Small per-IP limiter kept in memory (no extra package, easy to test).
 *   limiter({ windowMs, max, message })                      counts every request
 *   limiter({ windowMs, max, message, countWhen: status => … })  counts only responses that match, e.g. wrong codes (404)
 * Once an IP has used its allowance the next requests get 429 until the window ends.
 */
function limiter({ windowMs, max, message, countWhen }) {
  const hits = new Map();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (entry.reset <= now) hits.delete(key);
  }, Math.max(windowMs, 60000));
  if (sweep.unref) sweep.unref();

  const entryFor = (key) => {
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.reset <= now) {
      entry = { count: 0, reset: now + windowMs };
      hits.set(key, entry);
    }
    return entry;
  };

  const middleware = (req, res, next) => {
    const key = req.ip || 'unknown';
    const entry = entryFor(key);
    if (entry.count >= max) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((entry.reset - Date.now()) / 1000))));
      return res.status(429).json({ error: message || 'Too many requests. Please try again later.' });
    }
    if (countWhen) {
      res.on('finish', () => { if (countWhen(res.statusCode)) entryFor(key).count++; });
    } else {
      entry.count++;
    }
    next();
  };
  middleware.reset = () => hits.clear();
  return middleware;
}

module.exports = { limiter };
