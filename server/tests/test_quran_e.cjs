const http = require('http');
const express = require('express');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const S = require('path').join(__dirname, '..') + '/';
const reg = (p, exp) => { require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports: exp }; };
let lookups = 0, failDb = false;
const schools = { 1: { id: 1, name: 'Quran School', quranOnly: true, quranModule: true }, 2: { id: 2, name: 'Full School', quranOnly: false, quranModule: null } };
const prisma = { school: {
  findUnique: async ({ where, select }) => { lookups++; if (failDb) throw new Error('db down'); return schools[where.id] || null; },
  update: async ({ where, data }) => { Object.assign(schools[where.id], data); return schools[where.id]; } } };
reg(S + 'db.js', prisma);
const audit = require(S + 'utils/audit.js');
const gate = require(S + 'utils/quranOnlyGate.js');
const { authenticate } = require(S + 'middleware/auth.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

// pure path rules
ok(gate.isAllowedPath('/api/quran-tracker/overview?x=1'), 'quran allowed');
ok(gate.isAllowedPath('/api/students/5'), 'students allowed');
ok(!gate.isAllowedPath('/api/fees/summary'), 'fees blocked');
ok(!gate.isAllowedPath('/api/results'), 'results blocked');
ok(!gate.isAllowedPath('/api/cbt/x'), 'cbt blocked');
ok(!gate.isAllowedPath('/api/hr'), 'hr blocked');
ok(!gate.isAllowedPath('/api/quran-tracker-evil/x'), 'prefix lookalike blocked');
ok(!gate.isAllowedPath('/api/../api/fees'), 'dotdot not allowed');
ok(gate.isAllowedPath('/assets/app.js'), 'non-api ignored');

const app = express(); app.use(cookieParser());
for (const area of ['fees', 'results', 'quran-tracker', 'users', 'messages', 'attendance']) app.use('/api/' + area, authenticate, (req, res) => res.json({ area, user: req.user.id }));
const srv = app.listen(0);
const call = (path, token) => new Promise(r => { const q = http.request({ port: srv.address().port, path, headers: token ? { authorization: 'Bearer ' + token } : {} }, res => { let b = ''; res.on('data', d => b += d); res.on('end', () => r({ s: res.statusCode, b: b ? JSON.parse(b) : {} })); }); q.end(); });
const tok = (role, schoolId) => jwt.sign({ id: 9, role, schoolId }, 'x');
(async () => {
  let r = await call('/api/fees/summary', tok('admin', 1)); ok(r.s === 403 && r.b.quranOnly === true, 'qo admin fees blocked ' + r.s);
  r = await call('/api/results/x', tok('student', 1)); ok(r.s === 403, 'qo student results blocked');
  r = await call('/api/messages/unread-count', tok('parent', 1)); ok(r.s === 200, 'qo parent messages open (parent-teacher messaging is part of the product)');
  r = await call('/api/attendance', tok('teacher', 1)); ok(r.s === 403, 'qo teacher attendance blocked');
  r = await call('/api/quran-tracker/overview', tok('teacher', 1)); ok(r.s === 200, 'qo quran allowed');
  r = await call('/api/users', tok('admin', 1)); ok(r.s === 200, 'qo users allowed');
  r = await call('/api/fees/summary', tok('admin', 2)); ok(r.s === 200, 'full school fees open');
  r = await call('/api/fees/summary', tok('superadmin', 1)); ok(r.s === 200, 'superadmin exempt');
  r = await call('/api/fees/summary'); ok(r.s === 401, 'no token still 401');
  // cache: repeated blocked calls do not hit the db each time
  gate.clearCache(); lookups = 0;
  for (let i = 0; i < 5; i++) await call('/api/fees/a', tok('admin', 1));
  ok(lookups === 1, 'cached lookups ' + lookups);
  // allowed paths never touch the db
  lookups = 0; await call('/api/quran-tracker/x', tok('admin', 1)); ok(lookups === 0, 'allowed path no lookup');
  // db failure fails open
  gate.clearCache(); failDb = true; r = await call('/api/fees/a', tok('admin', 1)); ok(r.s === 200, 'db failure fails open'); failDb = false;
  // switching off takes effect after cache clear
  gate.clearCache(); schools[1].quranOnly = false; r = await call('/api/fees/a', tok('admin', 1)); ok(r.s === 200, 'switched off opens');
  schools[1].quranOnly = true; gate.clearCache(); r = await call('/api/fees/a', tok('admin', 1)); ok(r.s === 403, 'switched on closes');
  srv.close(); console.log(fail ? fail + ' FAILED' : 'ALL PASSED', pass); process.exit(fail ? 1 : 0);
})();
