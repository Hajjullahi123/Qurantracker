// Halaqah details: input checks, who sees which halaqah, who may edit, with a mocked database.
const http = require('http');
const express = require('express');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const S = require('path').join(__dirname, '..') + '/';
const reg = (p, exp) => { require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports: exp }; };

let saved = null;
const klass = { id: 1, name: 'Hifz', arm: 'A', classTeacher: { firstName: 'Sani', lastName: 'Garba' }, quranHalaqah: { level: 'Hifz', days: 'mon,wed', startTime: '16:00', endTime: '17:00', meetingUrl: 'https://meet.example.org/abc', notes: null } };
const klass2 = { id: 2, name: 'Nazirah', arm: null, classTeacher: null, quranHalaqah: null };
const prisma = {
  student: { findFirst: async ({ where }) => (where.userId === 31 ? { classId: 1 } : null) },
  parent: { findFirst: async ({ where }) => (where.userId === 41 ? { parentChildren: [{ classId: 1 }] } : null) },
  class: { findMany: async ({ where }) => {
    const ids = where.id && where.id.in;
    return [klass, klass2].filter(c => !ids || ids.includes(c.id));
  } },
  quranHalaqah: { upsert: async ({ create, update }) => { saved = { create, update }; return { ...create }; } },
  school: { findUnique: async () => ({ name: 'Al-Huda', quranOnly: true, quranModule: true }) },
  auditLog: { create: async () => ({}) }
};
reg(S + 'db.js', prisma);
const factory = require(S + 'routes/quran-halaqah.js');
const { readHalaqah, meetsOn } = factory.helpers;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

// ---- input rules
let r = readHalaqah({ level: ' Hifz ', days: ['wed', 'mon', 'MON'], startTime: '16:00', endTime: '17:30', meetingUrl: 'https://zoom.us/j/123', notes: 'Bring mushaf' });
ok(r.value && r.value.days === 'mon,wed' && r.value.level === 'Hifz', 'days are cleaned, de-duplicated and ordered');
ok(readHalaqah({ days: 'sat,sun' }).value.days === 'sat,sun', 'days can be a comma list');
ok(readHalaqah({ days: ['funday'] }).error, 'unknown day refused');
ok(readHalaqah({ startTime: '25:00' }).error, 'bad time refused');
ok(readHalaqah({ startTime: '17:00', endTime: '16:00' }).error, 'end before start refused');
ok(readHalaqah({ meetingUrl: 'http://zoom.us/j/1' }).error, 'plain http link refused');
ok(readHalaqah({ meetingUrl: 'javascript:alert(1)' }).error, 'script link refused');
ok(readHalaqah({ meetingUrl: 'https://user:pw@zoom.us/j/1' }).error, 'link with credentials refused');
ok(readHalaqah({ meetingUrl: 'not a link' }).error, 'text that is not a link refused');
ok(readHalaqah({ meetingUrl: 'https://x.org/' + 'a'.repeat(400) }).error, 'very long link refused');
ok(readHalaqah({ level: 'x'.repeat(41) }).error, 'long level refused');
ok(readHalaqah({}).value.meetingUrl === null && readHalaqah({}).value.days === '', 'empty input clears the details');
ok(meetsOn('mon,wed', '2026-12-21T12:00:00') && !meetsOn('mon,wed', '2026-12-22T12:00:00'), 'meetsOn matches Monday-first day names');

// ---- routes
const ctx = {
  WRITE_ROLES: ['admin', 'teacher'],
  staffTracker: (req, res, next) => (['admin', 'teacher', 'principal', 'sub_admin'].includes(req.user.role) ? next() : res.status(403).json({ error: 'no' })),
  canAccessClass: async (req, id) => id === 1,
  classWhereFor: async () => ({ schoolId: 1, OR: [{ classTeacherId: 7 }] }),
  denied: res => res.status(403).json({ error: 'class' })
};
const app = express(); app.use(cookieParser()); app.use(express.json());
app.use('/q', factory(ctx));
const srv = app.listen(0);
const tok = (role, id = 9) => jwt.sign({ id, role, schoolId: 1 }, process.env.JWT_SECRET || 'x');
const call = (method, path, token, body) => new Promise(rs => {
  const q = http.request({ port: srv.address().port, path, method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) } }, res => { let t = ''; res.on('data', c => t += c); res.on('end', () => { let b; try { b = JSON.parse(t); } catch (e) { b = t; } rs({ s: res.statusCode, b }); }); });
  if (body) q.write(JSON.stringify(body)); q.end();
});
(async () => {
  r = await call('GET', '/q/halaqahs', null); ok(r.s === 401, 'no token is 401: ' + r.s);
  r = await call('GET', '/q/halaqahs', tok('parent', 41));
  ok(r.s === 200 && r.b.length === 1 && r.b[0].name === 'Hifz A' && r.b[0].meetingUrl && r.b[0].teacher === 'Sani Garba' && r.b[0].canEdit === false, 'parent sees only the child\'s halaqah with the link: ' + JSON.stringify(r.b).slice(0, 120));
  r = await call('GET', '/q/halaqahs', tok('student', 31)); ok(r.b.length === 1 && r.b[0].classId === 1, 'student sees own halaqah');
  r = await call('GET', '/q/halaqahs', tok('parent', 99)); ok(r.s === 200 && r.b.length === 0, 'unlinked parent sees none');
  r = await call('GET', '/q/halaqahs', tok('admin', 1)); ok(r.b.length === 2 && r.b[0].canEdit === true && r.b[1].days.length === 0, 'admin sees all, can edit');
  r = await call('PUT', '/q/halaqahs/1', tok('parent', 41), { level: 'x' }); ok(r.s === 403, 'parent cannot edit: ' + r.s);
  r = await call('PUT', '/q/halaqahs/1', tok('principal', 5), { level: 'x' }); ok(r.s === 403, 'principal (read-only) cannot edit: ' + r.s);
  r = await call('PUT', '/q/halaqahs/2', tok('teacher', 7), { level: 'x' }); ok(r.s === 403, 'teacher cannot edit another class: ' + r.s);
  r = await call('PUT', '/q/halaqahs/1', tok('teacher', 7), { meetingUrl: 'http://bad.example' }); ok(r.s === 400, 'bad link is 400: ' + r.s);
  r = await call('PUT', '/q/halaqahs/1', tok('teacher', 7), { level: 'Hifz', days: ['mon'], startTime: '16:00', endTime: '17:00', meetingUrl: 'https://meet.example.org/x' });
  ok(r.s === 200 && saved.create.classId === 1 && saved.create.schoolId === 1 && saved.update.updatedById === 7, 'teacher saves own halaqah: ' + r.s);
  srv.close(); console.log(fail ? fail + ' FAILED' : 'ALL PASSED', pass); process.exit(fail ? 1 : 0);
})();
