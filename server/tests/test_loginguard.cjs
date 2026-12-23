// Sign-in guessing limits and password hash strength.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const g = require('../utils/loginGuard');
let failed = 0;
const t = (name, fn) => { try { fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + ': ' + e.message); } };

t('a fresh account is not locked', () => { g.reset(); assert.strictEqual(g.lockedFor('Ayesha', '1.1.1.1'), 0); });
t('five failures from one address lock that address only', () => {
  g.reset(); const now = Date.now();
  for (let i = 0; i < g.PER_ADDRESS_MAX; i++) g.recordFailure('ayesha', '1.1.1.1', now);
  assert.ok(g.lockedFor('ayesha', '1.1.1.1', now) > 0);
  assert.strictEqual(g.lockedFor('ayesha', '2.2.2.2', now), 0);
});
t('the account name is case-insensitive', () => {
  g.reset(); const now = Date.now();
  for (let i = 0; i < g.PER_ADDRESS_MAX; i++) g.recordFailure('AYESHA', '1.1.1.1', now);
  assert.ok(g.lockedFor(' ayesha ', '1.1.1.1', now) > 0);
});
t('twenty failures spread over many addresses lock the account everywhere', () => {
  g.reset(); const now = Date.now();
  for (let i = 0; i < g.PER_ACCOUNT_MAX; i++) g.recordFailure('bashir', `10.0.0.${i}`, now);
  assert.ok(g.lockedFor('bashir', '9.9.9.9', now) > 0);
});
t('the lock ends after the window', () => {
  g.reset(); const now = Date.now();
  for (let i = 0; i < g.PER_ADDRESS_MAX; i++) g.recordFailure('x', 'a', now);
  assert.strictEqual(g.lockedFor('x', 'a', now + g.WINDOW_MS + 1000), 0);
});
t('a success clears the counters', () => {
  g.reset(); const now = Date.now();
  for (let i = 0; i < 3; i++) g.recordFailure('z', 'a', now);
  g.recordSuccess('z', 'a');
  for (let i = 0; i < 3; i++) g.recordFailure('z', 'a', now);
  assert.strictEqual(g.lockedFor('z', 'a', now), 0);
});
t('login never weakens a password hash', () => {
  const src = fs.readFileSync(path.join(__dirname, '../routes/auth.js'), 'utf8');
  assert.ok(!/bcrypt\.hash\([^)]*,\s*8\)/.test(src), 'a cost-8 hash is still written');
  assert.ok(/getRounds\(user\.passwordHash\)\s*<\s*PASSWORD_COST/.test(src), 'no upgrade to the stronger cost');
  assert.ok(/loginGuard\.lockedFor/.test(src) && /loginGuard\.recordFailure/.test(src) && /loginGuard\.recordSuccess/.test(src), 'guard not wired into login');
});
console.log(failed ? 'FAILED ' + failed : 'ALL PASSED');
process.exit(failed ? 1 : 0);
