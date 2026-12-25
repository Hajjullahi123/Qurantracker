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
// Students 11, 12 are in halaqah 1; 21 in halaqah 2. User 41 is the parent of 11, user 31 is student 11.
const withIjazat = (studentId, sel) => {
  const w = sel && sel.quranIjazahs && sel.quranIjazahs.where;
  return rows.filter(r => r.studentId === studentId && (!w || !w.status || w.status.in.includes(r.status)));
};
const matchStatus = (want, have) => (want === undefined ? true : (want && want.in ? want.in.includes(have) : want === have));
const prisma = {
  student: {
    findFirst: async ({ where }) => ((where.id === 11 && (where.OR ? where.OR.some(o => o.userId === 31 || (o.parent && o.parent.userId === 41)) : true)) ? { id: 11 } : null),
    findMany: async ({ where, select }) => {
      if (where.classId) return [{ id: 11, admissionNumber: 'A1', user: person('Aisha', 'Bello'), quranIjazahs: withIjazat(11, select) }, { id: 12, admissionNumber: 'A2', user: person('Bashir', 'Danjuma'), quranIjazahs: [] }];
      return [{ id: 11, user: person('Aisha', 'Bello'), quranIjazahs: withIjazat(11, select) }];
    }
  },
  user: { findMany: async ({ where }) => where.id.in.map(id => ({ id, firstName: id === 1 ? 'Head' : 'User' + id, lastName: 'Admin' })) },
  quranIjazah: {
    findFirst: async ({ where, include }) => {
      let r = null;
      if (where.id) r = rows.find(x => x.id === where.id && x.schoolId === where.schoolId) || null;
      else if (where.serial) r = rows.filter(x => x.serial.startsWith(where.serial.startsWith)).sort((a, b) => b.serial.localeCompare(a.serial))[0] || null;
      else r = rows.find(x => x.studentId === where.studentId && (x.kind || 'ijazah') === (where.kind || 'ijazah') && x.riwayah === where.riwayah && x.scope === where.scope && matchStatus(where.status, x.status) && (x.riwayahOther || null) === (where.riwayahOther || null)) || null;
      if (r && include) r = { ...r, student: { id: r.studentId, admissionNumber: 'A1', user: person('Aisha', 'Bello'), classModel: { name: 'Hifz', arm: 'A' } }, issuedBy: person('Sani', 'Garba') };
      return r;
    },
    findMany: async ({ where }) => rows.filter(r => r.schoolId === where.schoolId && matchStatus(where.status, r.status)).map(r => ({ ...r, student: { id: r.studentId, admissionNumber: 'A1', user: person('Aisha', 'Bello'), classModel: { name: 'Hifz', arm: 'A' } }, issuedBy: person('Sani', 'Garba') })),
    count: async ({ where }) => rows.filter(r => r.schoolId === where.schoolId && matchStatus(where.status, r.status)).length,
    create: async ({ data }) => { if (rows.some(r => r.serial === data.serial)) { const e = new Error('dup'); e.code = 'P2002'; throw e; } const r = { id: nextId++, status: 'issued', withdrawnAt: null, withdrawnReason: null, reviewedById: null, reviewedAt: null, rejectedReason: null, issuedAt: new Date(), ...data }; rows.push(r); return r; },
    update: async ({ where, data }) => { const r = rows.find(x => x.id === where.id); Object.assign(r, data); return r; }
  },
  auditLog: { create: async () => ({}) },
  school: { findUnique: async () => ({ name: 'Al-Huda', quranOnly: true, quranModule: true }) }
};
reg(S + 'db.js', prisma);
const factory = require(S + 'routes/quran-ijazah.js');
const { readIjazah, nextSerial, riwayahLabel, readChain, parseChain, kindOf } = factory.helpers;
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

// certificate of memorisation: no chain, own serial series
const cgood = { kind: 'certificate', riwayah: 'hafs', scope: 'full', grantor: 'Ustadh Sani', grantedAt: '2026-12-01' };
r = readIjazah(cgood, NOW);
ok(r.value && r.value.kind === 'certificate' && r.value.sanad.length === 0, 'a certificate needs no chain');
ok(readIjazah({ ...cgood, sanad: 'Sheikh B' }, NOW).value.sanad.length === 0, 'a chain sent with a certificate is ignored');
ok(readIjazah({ ...cgood, grantor: '' }, NOW).error && /teacher/.test(readIjazah({ ...cgood, grantor: '' }, NOW).error), 'a certificate needs the teacher name');
ok(readIjazah({ ...cgood, scope: 'part' }, NOW).error, 'a partial certificate needs the part');
ok(readIjazah({ ...good, kind: 'whatever' }, NOW).value.kind === 'ijazah', 'an unknown kind falls back to ijazah');
ok(readIjazah({ riwayah: 'hafs', scope: 'full', grantor: 'X', sanad: '' }, NOW).error, 'an ijazah still needs its chain');
ok(readIjazah({ ...good, kind: 'certificate' }, NOW, 'ijazah').value.kind === 'ijazah', 'the stored kind decides, not the body (an ijazah cannot be turned into a certificate)');
ok(nextSerial(null, 2026, 'certificate') === 'QC-2026-0001' && nextSerial('QC-2026-0004', 2026, 'certificate') === 'QC-2026-0005', 'certificate serials are QC-');
ok(kindOf(undefined) === 'ijazah' && kindOf('certificate') === 'certificate', 'old rows without a kind are ijazat');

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

  // a teacher's ijazah waits for the administrator
  x = await call('POST', '/q/ijazah', tok('teacher', 7), { studentId: 11, ...good });
  ok(x.s === 201 && x.b.status === 'pending' && x.b.serial === 'QI-' + new Date().getFullYear() + '-0001' && x.b.riwayahLabel === "Hafs from 'Asim", 'teacher grants: it is pending approval: ' + x.s + JSON.stringify(x.b));
  const id1 = x.b.id;
  ok(JSON.parse(rows[0].sanad).join('|') === 'Sheikh B|Sheikh C' && rows[0].reviewedById === null, 'the chain is stored as written and nobody has reviewed it');
  x = await call('POST', '/q/ijazah', tok('teacher', 7), { studentId: 11, ...good }); ok(x.s === 409 && /waiting for approval/.test(x.b.error), 'the same full ijazah twice is 409 while it waits: ' + x.s);
  // an administrator's own ijazah needs no second look
  x = await call('POST', '/q/ijazah', tok('admin', 1), { studentId: 11, ...good, scope: 'part', scopeDetail: 'Juz 1 to 10' });
  ok(x.s === 201 && x.b.status === 'issued' && x.b.serial.endsWith('0002') && rows[1].reviewedById === 1, 'an administrator issues directly, already approved: ' + x.s);
  const id2 = x.b.id;

  // what each person sees
  x = await call('GET', '/q/ijazah/class/1', tok('teacher', 7)); ok(x.s === 200 && x.b[0].ijazat.length === 2 && x.b[0].ijazat.some(i => i.status === 'pending') && x.b[0].name === 'Aisha Bello', 'the teacher sees both, one marked pending: ' + x.s);
  x = await call('GET', '/q/ijazah/class/2', tok('teacher', 7)); ok(x.s === 403, 'other halaqah refused: ' + x.s);
  x = await call('GET', '/q/ijazah/class/1', tok('parent', 41)); ok(x.s === 403, 'parent cannot open the class list: ' + x.s);
  x = await call('GET', '/q/ijazah/mine', tok('parent', 41)); ok(x.s === 200 && x.b[0].ijazat.length === 1 && x.b[0].ijazat[0].id === id2 && x.b[0].ijazat[0].sanad === undefined, 'a parent sees only the approved one: ' + x.s + JSON.stringify(x.b));
  x = await call('GET', '/q/ijazah/mine', tok('teacher', 7)); ok(x.s === 403, 'staff use the class list, not /mine: ' + x.s);
  x = await call('GET', '/q/ijazah/' + id1, tok('parent', 41)); ok(x.s === 404, 'a parent cannot open one that is waiting: ' + x.s);
  x = await call('GET', '/q/ijazah/' + id1, tok('student', 31)); ok(x.s === 404, 'nor the student: ' + x.s);
  x = await call('GET', '/q/ijazah/' + id1, tok('teacher', 7)); ok(x.s === 200 && x.b.status === 'pending' && x.b.sanad.length === 2 && x.b.issuedBy === 'Sani Garba', 'the teacher can open it, marked pending: ' + x.s);
  x = await call('GET', '/q/ijazah/' + id2, tok('parent', 41)); ok(x.s === 200 && x.b.reviewedBy === 'Head Admin' && x.b.studentName === 'Aisha Bello', 'a parent opens the approved one: ' + x.s);
  x = await call('GET', '/q/ijazah/' + id2, tok('parent', 99)); ok(x.s === 404, 'an unrelated parent gets 404: ' + x.s);
  x = await call('GET', '/q/ijazah/999', tok('admin', 1)); ok(x.s === 404, 'unknown id is 404: ' + x.s);

  // the review queue
  x = await call('GET', '/q/ijazah/review', tok('teacher', 7)); ok(x.s === 403, 'a teacher cannot open the review queue: ' + x.s);
  x = await call('GET', '/q/ijazah/review', tok('parent', 41)); ok(x.s === 403, 'nor a parent: ' + x.s);
  x = await call('GET', '/q/ijazah/review', tok('sub_admin', 5)); ok(x.s === 403, 'nor a sub-admin: ' + x.s);
  x = await call('GET', '/q/ijazah/review', tok('admin', 1)); ok(x.s === 200 && x.b.counts.pending === 1 && x.b.counts.rejected === 0 && x.b.items.length === 1 && x.b.items[0].id === id1 && x.b.items[0].studentName === 'Aisha Bello' && x.b.items[0].issuedBy === 'Sani Garba' && x.b.items[0].sanad.length === 2, 'the administrator sees what waits: ' + x.s + JSON.stringify(x.b.counts));
  x = await call('GET', '/q/ijazah/review', tok('principal', 3)); ok(x.s === 200, 'the principal can review too: ' + x.s);

  // reject, then the teacher corrects and sends it again
  x = await call('POST', '/q/ijazah/' + id1 + '/reject', tok('teacher', 7), { reason: 'Wrong chain' }); ok(x.s === 403, 'a teacher cannot reject: ' + x.s);
  x = await call('POST', '/q/ijazah/' + id1 + '/reject', tok('admin', 1), {}); ok(x.s === 400, 'a reason is needed to reject: ' + x.s);
  x = await call('POST', '/q/ijazah/' + id1 + '/reject', tok('admin', 1), { reason: 'The chain is missing a name' });
  ok(x.s === 200 && x.b.status === 'rejected' && x.b.rejectedReason === 'The chain is missing a name' && rows[0].reviewedById === 1, 'the administrator rejects with a reason: ' + x.s);
  x = await call('POST', '/q/ijazah/' + id1 + '/reject', tok('admin', 1), { reason: 'Again please' }); ok(x.s === 409, 'rejecting twice is 409: ' + x.s);
  x = await call('POST', '/q/ijazah/' + id1 + '/approve', tok('admin', 1)); ok(x.s === 409, 'a rejected one cannot be approved until it is sent again: ' + x.s);
  x = await call('GET', '/q/ijazah/class/1', tok('teacher', 7)); const rej = x.b[0].ijazat.find(i => i.id === id1); ok(rej.status === 'rejected' && rej.rejectedReason === 'The chain is missing a name', 'the teacher sees the rejection and the reason');
  x = await call('GET', '/q/ijazah/mine', tok('parent', 41)); ok(x.b[0].ijazat.length === 1, 'a parent still does not see the rejected one');
  x = await call('GET', '/q/ijazah/review?status=rejected', tok('admin', 1)); ok(x.b.items.length === 1 && x.b.counts.pending === 0 && x.b.counts.rejected === 1 && x.b.items[0].reviewedBy === 'Head Admin', 'the rejected list shows who decided: ' + JSON.stringify(x.b.counts));
  x = await call('PUT', '/q/ijazah/' + id1, tok('teacher', 8), { ...good }); ok(x.s === 403, 'another teacher cannot change it: ' + x.s);
  x = await call('PUT', '/q/ijazah/' + id1, tok('teacher', 7), { ...good, sanad: '' }); ok(x.s === 400, 'the correction is validated: ' + x.s);
  x = await call('PUT', '/q/ijazah/' + id1, tok('teacher', 7), { ...good, sanad: 'Sheikh B\nSheikh C\nSheikh D' });
  ok(x.s === 200 && x.b.status === 'pending' && x.b.rejectedReason === null && JSON.parse(rows[0].sanad).length === 3 && rows[0].reviewedById === null, 'the teacher corrects it and it waits again: ' + x.s + JSON.stringify(x.b));
  x = await call('PUT', '/q/ijazah/' + id2, tok('admin', 1), { ...good }); ok(x.s === 403 || x.s === 409, 'an approved one cannot be edited: ' + x.s);

  // approve
  x = await call('POST', '/q/ijazah/' + id1 + '/approve', tok('teacher', 7)); ok(x.s === 403, 'a teacher cannot approve: ' + x.s);
  x = await call('POST', '/q/ijazah/' + id1 + '/approve', tok('admin', 1)); ok(x.s === 200 && x.b.status === 'issued' && rows[0].reviewedById === 1 && rows[0].rejectedReason === null, 'the administrator approves: ' + x.s);
  x = await call('POST', '/q/ijazah/' + id1 + '/approve', tok('admin', 1)); ok(x.s === 409, 'approving twice is 409: ' + x.s);
  x = await call('POST', '/q/ijazah/999/approve', tok('admin', 1)); ok(x.s === 404, 'approving an unknown id is 404: ' + x.s);
  x = await call('GET', '/q/ijazah/mine', tok('parent', 41)); ok(x.b[0].ijazat.length === 2, 'once approved the parent sees it: ' + JSON.stringify(x.b));
  x = await call('GET', '/q/ijazah/' + id1, tok('student', 31)); ok(x.s === 200 && x.b.status === 'issued', 'and can open it: ' + x.s);
  x = await call('PUT', '/q/ijazah/' + id1, tok('teacher', 7), { ...good }); ok(x.s === 409, 'an approved ijazah cannot be changed by the teacher: ' + x.s);

  // withdraw stays for approved ones, admin only
  x = await call('POST', '/q/ijazah/' + id1 + '/withdraw', tok('teacher', 7), { reason: 'Mistake' }); ok(x.s === 403, 'a teacher cannot withdraw: ' + x.s);
  x = await call('POST', '/q/ijazah/' + id1 + '/withdraw', tok('admin', 1), {}); ok(x.s === 400, 'a reason is needed: ' + x.s);
  x = await call('POST', '/q/ijazah/' + id1 + '/withdraw', tok('admin', 1), { reason: 'Issued to the wrong student' });
  ok(x.s === 200 && x.b.status === 'withdrawn' && rows[0].withdrawnReason === 'Issued to the wrong student', 'admin withdraws with a reason: ' + x.s);
  x = await call('POST', '/q/ijazah/' + id1 + '/withdraw', tok('admin', 1), { reason: 'Again' }); ok(x.s === 409, 'withdrawing twice is 409: ' + x.s);
  x = await call('GET', '/q/ijazah/' + id1, tok('parent', 41)); ok(x.b.status === 'withdrawn' && x.b.withdrawnReason, 'the record stays and shows as withdrawn');
  x = await call('POST', '/q/ijazah', tok('teacher', 7), { studentId: 11, ...good }); ok(x.s === 201 && x.b.status === 'pending', 'after a withdrawal the full ijazah can be issued again, and waits: ' + x.s);
  const id4 = x.b.id;
  x = await call('POST', '/q/ijazah/' + id4 + '/withdraw', tok('admin', 1), { reason: 'Not needed' }); ok(x.s === 409, 'one that is only waiting is rejected, not withdrawn: ' + x.s);
  // ---- certificate of memorisation: same approval, no chain, its own numbers
  const yr = new Date().getFullYear();
  const before = rows.length;
  x = await call('POST', '/q/ijazah', tok('teacher', 7), { studentId: 11, ...cgood });
  ok(x.s === 201 && x.b.kind === 'certificate' && x.b.status === 'pending' && x.b.serial === `QC-${yr}-0001`, 'a teacher issues a certificate: it waits for approval, QC- number: ' + x.s + JSON.stringify(x.b));
  const c1 = x.b.id;
  ok(rows.length === before + 1 && rows[rows.length - 1].sanad === '[]', 'no chain is stored');
  x = await call('POST', '/q/ijazah', tok('teacher', 7), { studentId: 11, ...cgood }); ok(x.s === 409 && /certificate/.test(x.b.error), 'the same full certificate twice is 409: ' + x.s);
  x = await call('POST', '/q/ijazah', tok('teacher', 7), { studentId: 11, ...good, riwayah: 'qalun' }); ok(x.s === 201 && x.b.kind === 'ijazah' && x.b.serial.startsWith('QI-'), 'an ijazah in the same riwayah family is not blocked by certificates and keeps QI- numbers: ' + x.s);
  x = await call('POST', '/q/ijazah', tok('admin', 1), { studentId: 11, ...cgood, riwayah: 'warsh' }); ok(x.s === 201 && x.b.status === 'issued' && x.b.serial === `QC-${yr}-0002`, 'an administrator issues a certificate directly: ' + x.s);
  const c2 = x.b.id;
  x = await call('GET', '/q/ijazah/mine', tok('parent', 41)); ok(x.b[0].ijazat.some(i => i.id === c2 && i.kind === 'certificate') && !x.b[0].ijazat.some(i => i.id === c1), 'a parent sees the approved certificate, not the waiting one');
  x = await call('GET', '/q/ijazah/' + c1, tok('parent', 41)); ok(x.s === 404, 'a waiting certificate is hidden from the family: ' + x.s);
  x = await call('GET', '/q/ijazah/review', tok('admin', 1)); ok(x.b.items.some(i => i.id === c1 && i.kind === 'certificate' && i.sanad.length === 0), 'the administrator sees it in the same queue, marked as a certificate');
  x = await call('POST', '/q/ijazah/' + c1 + '/reject', tok('admin', 1), { reason: 'Check the part' }); ok(x.s === 200 && x.b.status === 'rejected', 'a certificate can be rejected with a reason');
  x = await call('PUT', '/q/ijazah/' + c1, tok('teacher', 7), { ...cgood, kind: 'ijazah', sanad: 'A' });
  ok(x.s === 200 && x.b.kind === 'certificate' && x.b.status === 'pending' && rows.find(r => r.id === c1).sanad === '[]', 'resubmitting keeps it a certificate whatever the body says: ' + x.s + JSON.stringify(x.b));
  x = await call('POST', '/q/ijazah/' + c1 + '/approve', tok('admin', 1)); ok(x.s === 200 && x.b.status === 'issued', 'and it can then be approved');
  x = await call('GET', '/q/ijazah/' + c1, tok('parent', 41)); ok(x.s === 200 && x.b.kind === 'certificate' && x.b.sanad.length === 0, 'now the parent opens it');
  srv.close(); console.log(fail ? fail + ' FAILED' : 'ALL PASSED', pass); process.exit(fail ? 1 : 0);
})();
