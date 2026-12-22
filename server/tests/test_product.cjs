// Hirzul Amani product rules: Qur'an-only is forced for every school, licence keys are product-specific.
const http = require('http');
const express = require('express');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const S = require('path').join(__dirname, '..') + '/';
const reg = (p, exp) => { require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports: exp }; };
let lookups = 0;
const schools = { 1: { id: 1, quranOnly: false, quranModule: false }, 2: { id: 2, quranOnly: false, quranModule: null } };
const prisma = {
  school: { findUnique: async ({ where }) => { lookups++; return schools[where.id] || null; } },
  class: { findMany: async () => [{ id: 1, name: 'Hifz', arm: 'A' }], findFirst: async () => ({ id: 1, classTeacherId: 10 }) },
  department: { findFirst: async () => null }, teacherAssignment: { findFirst: async () => null, findMany: async () => [] },
  student: { findMany: async () => [], findFirst: async () => null }
};
reg(S + 'db.js', prisma);
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

(async () => {
  // ---- licence keys
  const L = require(S + 'utils/license.js');
  const Mgr = { generateLicenseKey: L.generateLicenseKey, validateLicenseKey: L.validateLicense };
  const key = Mgr.generateLicenseKey({ schoolId: 7, schoolName: 'Test Halaqa', packageType: 'standard', maxStudents: 100, expiresAt: new Date(Date.now() + 864e5 * 30).toISOString() });
  ok(key.startsWith('HA-'), 'key has product prefix: ' + key.slice(0, 6));
  let v = await Mgr.validateLicenseKey(key); ok(v.valid === true, 'own key validates ' + JSON.stringify(v).slice(0, 120));
  v = await Mgr.validateLicenseKey(key.slice(3)); ok(!v.valid, 'key without prefix refused');
  v = await Mgr.validateLicenseKey('XX-' + key.slice(3)); ok(!v.valid, 'wrong prefix refused');
  // tampered payload
  const [pl, sig] = key.slice(3).split('.');
  const edited = JSON.parse(Buffer.from(pl, 'base64').toString()); edited.maxStudents = 99999;
  v = await Mgr.validateLicenseKey('HA-' + Buffer.from(JSON.stringify(edited)).toString('base64') + '.' + sig); ok(!v.valid, 'tampered payload refused');
  // a key signed by another product's secret (same shape, school-system style) is refused
  const crypto = require('crypto');
  const foreign = { schoolId: 7, schoolName: 'X', packageType: 'standard', maxStudents: 100, features: [], expiresAt: null, generatedAt: new Date().toISOString(), nonce: 'aa' };
  const fs = JSON.stringify(foreign); const fsig = crypto.createHmac('sha256', 'DARUL_QURAN_SECURE_LICENSE_SIGNATURE_KEY_2025').update(fs).digest('hex').substring(0, 16).toUpperCase();
  v = await Mgr.validateLicenseKey(Buffer.from(fs).toString('base64') + '.' + fsig); ok(!v.valid, 'school-system style key refused');
  v = await Mgr.validateLicenseKey('HA-' + Buffer.from(fs).toString('base64') + '.' + fsig); ok(!v.valid, 'foreign-signed key with our prefix refused');
  v = await Mgr.validateLicenseKey('HA-' + Buffer.from(JSON.stringify({ ...foreign, product: 'hirzul-amani' })).toString('base64') + '.' + fsig); ok(!v.valid, 'foreign signature with product marker refused');

  // ---- forced Qur'an-only gate: even a school whose own flag is false is limited
  const gate = require(S + 'utils/quranOnlyGate.js');
  const { authenticate } = require(S + 'middleware/auth.js');
  const app = express(); app.use(cookieParser());
  for (const area of ['fee-management', 'results', 'cbt', 'quran-tracker', 'users']) app.use('/api/' + area, authenticate, (req, res) => res.json({ area }));
  const srv = app.listen(0);
  const call = (path, token) => new Promise(r => { const q = http.request({ port: srv.address().port, path, headers: token ? { authorization: 'Bearer ' + token } : {} }, res => { let b = ''; res.on('data', d => b += d); res.on('end', () => r({ s: res.statusCode, b: b ? JSON.parse(b) : {} })); }); q.end(); });
  const tok = (role, schoolId) => jwt.sign({ id: 9, role, schoolId }, 'x');
  let r = await call('/api/fee-management/x', tok('admin', 2)); ok(r.s === 403 && r.b.quranOnly === true, 'fees blocked for a school with quranOnly=false: ' + r.s);
  r = await call('/api/results/x', tok('teacher', 1)); ok(r.s === 403, 'results blocked');
  r = await call('/api/cbt/x', tok('student', 2)); ok(r.s === 403, 'cbt blocked');
  r = await call('/api/quran-tracker/x', tok('teacher', 2)); ok(r.s === 200, 'quran allowed');
  r = await call('/api/users', tok('admin', 2)); ok(r.s === 200, 'users allowed');
  r = await call('/api/fee-management/x', tok('superadmin', 2)); ok(r.s === 200, 'superadmin exempt');
  ok(lookups === 0, 'forced mode needs no database lookup, got ' + lookups);

  // ---- Qur'an module cannot be switched off: school.quranModule=false still opens the tracker
  const router = require(S + 'routes/quran-tracker.js');
  const app2 = express(); app2.use(express.json()); app2.use(cookieParser());
  app2.use('/q', authenticate, router);
  const srv2 = app2.listen(0);
  r = await new Promise(res => http.get({ port: srv2.address().port, path: '/q/my-classes', headers: { authorization: 'Bearer ' + tok('teacher', 1) } }, x => { let d = ''; x.on('data', c => d += c); x.on('end', () => res({ s: x.statusCode, b: d })); }));
  ok(r.s === 200, 'module flag false does not block the tracker: ' + r.s + ' ' + r.b.slice(0, 80));

  // ---- brand
  const B = require(S + 'config/brand.js');
  ok(B.NAME === 'Hirzul Amani' && B.QURAN_ONLY === true && B.PLATFORM_DOMAIN === 'hirzulamani.com', 'brand defaults');
  const { trustedOrigin } = require(S + 'utils/trustedOrigin.js');
  ok(trustedOrigin('https://evil.example') === 'https://hirzulamani.com', 'untrusted origin falls back to platform');
  ok(trustedOrigin('https://school.hirzulamani.com') === 'https://school.hirzulamani.com', 'platform subdomain trusted');
  ok(trustedOrigin('https://educatechportal.com') === 'https://hirzulamani.com', 'the school system domain is NOT trusted by this product');
  srv.close(); srv2.close();
  console.log(fail ? `${fail} FAILED` : 'ALL PASSED ' + pass); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
