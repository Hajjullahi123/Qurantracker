// Sign-in guessing limits, per account as well as per address.
//  - one address may fail PER_ADDRESS_MAX times in the window for one account;
//  - the account as a whole (all addresses) may fail PER_ACCOUNT_MAX times, which stops a spread-out guessing run.
// Counters live in this process and reset on restart; a success clears the address counter and the account counter.
const { makeWindowCounter } = require('./windowCounter');

const WINDOW_MS = 15 * 60 * 1000;
const PER_ADDRESS_MAX = 5;
const PER_ACCOUNT_MAX = 20;

const byAddress = makeWindowCounter(WINDOW_MS);
const byAccount = makeWindowCounter(WINDOW_MS);

const norm = id => String(id || '').trim().toLowerCase().slice(0, 120);
const addrKey = (id, ip) => `${norm(id)}|${ip || ''}`;

// Seconds left on a lock, or 0 when sign-in may proceed.
function lockedFor(id, ip, now = Date.now()) {
  const a = byAddress.count(addrKey(id, ip), now) >= PER_ADDRESS_MAX;
  const b = byAccount.count(norm(id), now) >= PER_ACCOUNT_MAX;
  return a || b ? Math.ceil(WINDOW_MS / 1000) : 0;
}

function recordFailure(id, ip, now = Date.now()) {
  byAddress.add(addrKey(id, ip), now);
  byAccount.add(norm(id), now);
}

function recordSuccess(id, ip) {
  byAddress.clear(addrKey(id, ip));
  byAccount.clear(norm(id));
}

const reset = () => { byAddress.reset(); byAccount.reset(); };

module.exports = { lockedFor, recordFailure, recordSuccess, reset, PER_ADDRESS_MAX, PER_ACCOUNT_MAX, WINDOW_MS };
