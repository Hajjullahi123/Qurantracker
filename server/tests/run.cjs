// Runs every Qur'an regression suite. Usage: npm test --prefix server
// The suites use mocks, so no database is needed. Most check the full feature set (PRODUCT_MODE=full);
// test_product.cjs checks the product rules of Hirzul Amani itself (Qur'an-only forced, licence keys).
const { spawnSync } = require('child_process');
const fs = require('fs'), path = require('path');
let failed = 0;
for (const f of fs.readdirSync(__dirname).filter(n => /^test_.*\.cjs$/.test(n)).sort()) {
  const mode = f === 'test_product.cjs' ? 'quran' : 'full';
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], {
    env: { ...process.env, JWT_SECRET: 'x', LICENSE_SECRET: '0123456789abcdef0123456789abcdef', PRODUCT_MODE: mode }, encoding: 'utf8', timeout: 120000
  });
  const out = (r.stdout || '') + (r.stderr || '');
  const ok = r.status === 0 && /ALL PASSED|FAIL(?!ED)/.test(out) ? !/\bFAIL\b/.test(out) : r.status === 0 && !/\bFAIL\b/.test(out);
  console.log((ok ? 'PASS ' : 'FAIL ') + f);
  if (!ok) { failed++; console.log(out.split('\n').filter(l => /FAIL|Error/.test(l)).slice(0, 6).join('\n')); }
}
process.exit(failed ? 1 : 0);
