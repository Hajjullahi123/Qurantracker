// Ijazah records: validation, who may grant, who may read, withdrawal, and the routes with a mocked database.
const http = require('http');
const express = require('express');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const S = require('path').join(__dirname, '..') + '/';
const reg = (p, exp) => { require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports: exp }; };

const rows = [];
let nextId = 1;
const person = (firstName, lastName) => ({ firstName, lastName });
const prisma = {
  student: {
    // students 11, 12 are in halaqah 1; 21 in halaqah 2. User 41 is the parent of 11, user 31 is student 11.
    findFirst: async ({ where }) => ((where.id === 11 && (where.OR ? where.OR.some(o => o.userId === 31 || (o.parent && o.parent.userId === 41)) : true)) ? { id: 11 } : null),
    findMany: async ({ where }) => {
      if (where.classId) return [{ id: 11, admissionNumber: 'A1', user: person('Aisha', 'Bello'), quranIjazahs: rows.filter(r => r.studentId === 11) }, { id: 12, admissionNumber: 'A2', user: person('Bashir', 'Danjuma'), quranIjazahs: [] }];
      return [{ id: 11, user: person('Aisha', 'Bello'), quranIjazahs: rows.filter(r => r.studentId === 11) }];
    }
  },
  quranIjazah: {
    findFirst: async ({ where, include }) => {
      let r = null;
      if (where.id) r = rows.find(x => x.id === where.id && x.schoolId === where.schoolId) || null;
      else if (where.serial) r = rows.filter(x => x.serial.startsWith(where.serial.startsWith)).sort((a, b) => b.serial.localeCompare(a.serial))[0] || null;
      else r = rows.find(x => x.studentId === where.studentId && x.riwayah === where.riwayah && x.scope === where.scope && x.status === where.status && (x.riwayahOther || null) === (where.riwayahOther || null)) || null;
      if (r && include) r = { ...r, student: { id: r.studentId, admissionNumber: 'A1', user: person('Aisha', 'Bello'), classModel: { name: 'Hifz', arm: 'A' } }, issuedBy: person('Sani', 'Garba') };
      return r;
    },
    create: async ({ data }) => { if (rows.some(r => r.serial === data.serial)) { const e = new Error('dup'); e.code = 'P2002'; throw e; } const r = { id: nextId++, status: 'issued', withdrawnAt: null, withdrawnReason: null, issuedAt: new Date(), ...data }; rows.push(r); return r; },
    update: async ({ where, data }) => { const r = rows.find(x => x.id === where.id); Object.assign(r, data); return r; }
  },
  auditLog: { create: async () => ({}) },
  school: { findUnique: async () => ({ name: 'Al-Huda', quranOnly: true, quranModule: true }) }
};
reg(S + 'db.js', prisma);
const factory = require(S + 'routes/quran-ijazah.js');
const { readIjazah, nextSerial, riwayahLabel, readChain, parseChain } = factory.helpers;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

// ---- pure rules
const good = { riwayah: 'hafs', scope: 'full', grantor: 'Sheikh A', sanad: 'Sheikh B\nSheikh C', grantedAt: '2026-12-01' };
const NOW = new Date('2026-12-24T10:00:00Z');
let r = readIjazah(good, NOW);
ok(r.value && r.value.sanad.length === 2 && r.value.scopeDetail === null, 'valid full ijazah with a two-name chain');
ok(readIjazah({ ...good, riwayah: 'nope' }, NOW).error, 'unknown riwayah refused');
ok(readIjazah({ ...good, riwayah: 'other' }, NOW).error, 'other needs a name');
ok(readIjazah({ ...good, riwayah: 'other', riwayahOther: 'Ya\'qub from Ruways' }, NOW).value.riwayahOther, 'other with a name accepted');
ok(readIjazah({ ...good, scope: 'part' }, NOW).error, 'a partial ijazah needs the part');
ok(readIjazah({ ...good, scope: 'part', scopeDetail: 'Juz 1 to 10' }, NOW).value.scopeDetail === 'Juz 1 to 10', 'partial ijazah keeps the part');
ok(readIjazah({ ...good, scope: 'full', scopeDetail: 'ignored' }, NOW).value.scopeDetail === null, 'a full ijazah drops the part text');
ok(readIjazah({ ...good, grantor: ' ' }, NOW).error, 'grantor required');
ok(readIjazah({ ...good, sanad: '  \n ' }, NOW).error, 'empty chain refused');
ok(readIjazah({ ...good, sanad: Array.from({ length: 61 }, (_, i) => 'N' + i) }, NOW).error, 'chain over 60 names refused');
ok(readIjazah({ ...good, sanad: 'x'.repeat(101) }, NOW).error, 'a name over 100 characters refused');
ok(readIjazah({ ...good, grantedAt: '2027-03-01' }, NOW).error, 'future date refused');
ok(readIjazah({ ...good, grantedAt: 'abc' }, NOW).error, 'bad date refused');
ok(readIjazah({ ...good, grantedAt: undefined }, NOW).value.grantedAt.getTime() === NOW.getTime(), 'date defaults to today');
ok(readIjazah({ ...good, note: 'n'.repeat(301) }, NOW).error, 'long note refused');
ok(parseChain(['  A  ', '', 'B  C']).join('|') === 'A|B C', 'chain list is trimmed and blanks dropped');
ok(nextSerial(null, 2026) === 'QI-2026-0001' && nextSerial('QI-2026-0009', 2026) === 'QI-2026-0010', 'serial numbers count up');
ok(riwayahLabel({ riwayah: 'hafs' }) === "Hafs from 'Asim" && riwayahLabel({ riwayah: 'other', riwayahOther: 'X' }) === 'X', 'labels');
ok(readChain('["A","B"]').length === 2 && readChain('not json').length === 0, 'stored chain is read safely');

// ---- routes
const ctx = {
  WRITE_ROLES: ['admin', 'teacher'], TRACKER_STAFF: ['admin', 'teacher', 'principal', 'sub_admin'],
  staffTracker: (req, res, next) => (['admin', 'teacher', 'principal', 'sub_admin'].includes(req.user.role) ? next() : res.status(403).json({ error: 'no' })),
  canAccessClass: async (req, id) => id === 1,
  accessibleStudent: async (req, id) => (id === 11 || id === 12 ? { id } : null),
  denied: res => res.status(403).json({ error: 'Access Denied' })
};
const app = express(); app.use(cookieParser()); app.use(express.json());
app.use('/q', factory(ctx));
const srv = app.listen(0);
const tok = (role, id = 9) => jwt.sign({ id, role, schoolId: 1 }, process.env.JWT_SECRET || 'x');
const call = (method, path, token, body) => new Promise(res => {
  const q = http.request({ port: srv.address().port, path, method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) } }, rs => { let t = ''; rs.on('data', c => t += c); rs.on('end', () => { let b; try { b = JSON.parse(t); } catch (e) { b = t; } res({ s: rs.statusCode, b }); }); });
  if (body) q.write(JSON.stringify(body)); q.end();
});
(async () => {
  let x = await call('POST', '/q/ijazah', null, {}); ok(x.s === 401, 'no token is 401: ' + x.s);
  x = await call('POST', '/q/ijazah', tok('parent', 41), { studentId: 11, ...good }); ok(x.s === 403, 'a parent cannot grant: ' + x.s);
  x = await call('POST', '/q/ijazah', tok('teacher', 7), { ...good }); ok(x.s === 400, 'student required: ' + x.s);
  x = await call('POST', '/q/ijazah', tok('teacher', 7), { studentId: 11, ...good, riwayah: 'x' }); ok(x.s === 400, 'bad body is 400: ' + x.s);
  x = await call('POST', '/q/ijazah', tok('teacher', 7), { studentId: 21, ...good }); ok(x.s === 403, 'a teacher cannot grant to a student outside their classes: ' + x.s);
  x = await call('POST', '/q/ijazah', tok('teacher', 7), { studentId: 11, ...good });
  ok(x.s === 201 && x.b.serial === 'QI-' + new Date().getFullYear() + '-0001' && x.b.riwayahLabel === "Hafs from 'Asim", 'teacher grants an ijazah: ' + x.s + JSON.stringify(x.b));
  const id1 = x.b.id;
  ok(JSON.parse(rows[0].sanad).join('|') === 'Sheikh B|Sheikh C', 'the chain is stored as written');
  x = await call('POST', '/q/ijazah', tok('teacher', 7), { studentId: 11, ...good }); ok(x.s === 409, 'the same full ijazah twice is 409: ' + x.s);
  x = await call('POST', '/q/ijazah', tok('admin', 1), { studentId: 11, ...good, scope: 'part', scopeDetail: 'Juz 1 to 10' }); ok(x.s === 201 && x.b.serial.endsWith('0002'), 'a partial ijazah is allowed and gets the next number: ' + x.s);
  x = await call('GET', '/q/ijazah/class/1', tok('teacher', 7)); ok(x.s === 200 && x.b.length === 2 && x.b[0].ijazat.length === 2 && x.b[0].name === 'Aisha Bello', 'class list with counts: ' + x.s);
  x = await call('GET', '/q/ijazah/class/2', tok('teacher', 7)); ok(x.s === 403, 'other halaqah refused: ' + x.s);
  x = await call('GET', '/q/ijazah/class/1', tok('parent', 41)); ok(x.s === 403, 'parent cannot open the class list: ' + x.s);
  x = await call('GET', '/q/ijazah/mine', tok('parent', 41)); ok(x.s === 200 && x.b[0].ijazat.length === 2 && x.b[0].ijazat[0].sanad === undefined, 'parent sees the child ijazat in summary form: ' + x.s);
  x = await call('GET', '/q/ijazah/mine', tok('teacher', 7)); ok(x.s === 403, 'staff use the class list, not /mine: ' + x.s);
  x = await call('GET', '/q/ijazah/' + id1, tok('parent', 41)); ok(x.s === 200 && x.b.sanad.length === 2 && x.b.studentName === 'Aisha Bello' && x.b.issuedBy === 'Sani Garba', 'parent opens the print data: ' + x.s);
  x = await call('GET', '/q/ijazah/' + id1, tok('student', 31)); ok(x.s === 200, 'student opens their own: ' + x.s);
  x = await call('GET', '/q/ijazah/' + id1, tok('parent', 99)); ok(x.s === 404, 'an unrelated parent gets 404: ' + x.s);
  x = await call('GET', '/q/ijazah/999', tok('admin', 1)); ok(x.s === 404, 'unknown id is 404: ' + x.s);
  x = await call('POST', '/q/ijazah/' + id1 + '/withdraw', tok('teacher', 7), { reason: 'Mistake' }); ok(x.s === 403, 'a teacher cannot withdraw: ' + x.s);
  x = await call('POST', '/q/ijazah/' + id1 + '/withdraw', tok('admin', 1), {}); ok(x.s === 400, 'a reason is needed: ' + x.s);
  x = await call('POST', '/q/ijazah/' + id1 + '/withdraw', tok('admin', 1), { reason: 'Issued to the wrong student' });
  ok(x.s === 200 && x.b.status === 'withdrawn' && rows[0].withdrawnReason === 'Issued to the wrong student', 'admin withdraws with a reason: ' + x.s);
  x = await call('POST', '/q/ijazah/' + id1 + '/withdraw', tok('admin', 1), { reason: 'Again' }); ok(x.s === 409, 'withdrawing twice is 409: ' + x.s);
  x = await call('GET', '/q/ijazah/' + id1, tok('parent', 41)); ok(x.b.status === 'withdrawn' && x.b.withdrawnReason, 'the record stays and shows as withdrawn');
  x = await call('POST', '/q/ijazah', tok('teacher', 7), { studentId: 11, ...good }); ok(x.s === 201, 'after a withdrawal the full ijazah can be issued again: ' + x.s);
  srv.close(); console.log(fail ? fail + ' FAILED' : 'ALL PASSED', pass); process.exit(fail ? 1 : 0);
})();
