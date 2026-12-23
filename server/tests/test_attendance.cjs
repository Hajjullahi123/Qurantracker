// Halaqah attendance: summary maths, sheet validation, and the routes with a mocked database.
const http = require('http');
const express = require('express');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const S = require('path').join(__dirname, '..') + '/';
const reg = (p, exp) => { require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports: exp }; };

const marks = new Map(); // `${studentId}|${date}` -> row
const students = [
  { id: 1, admissionNumber: 'A1', parentPhone: '08031234567', parentGuardianPhone: null, parentGuardianName: 'Mrs Bello', user: { firstName: 'Aisha', lastName: 'Bello' }, parent: null },
  { id: 2, admissionNumber: 'A2', parentPhone: null, parentGuardianPhone: null, parentGuardianName: null, user: { firstName: 'Bashir', lastName: 'Danjuma' }, parent: null }
];
const prisma = {
  student: { findMany: async ({ where }) => students.filter(s => (where.id ? where.id.in.includes(s.id) : true)) },
  school: { findUnique: async () => ({ name: 'Al-Huda', quranOnly: true, quranModule: true }) },
  quranAttendance: {
    findMany: async ({ where }) => [...marks.values()].filter(m => (!where.studentId || m.studentId === where.studentId) && (!where.classId || m.classId === where.classId)),
    upsert: async ({ where, update, create }) => {
      const key = `${where.studentId_date.studentId}|${where.studentId_date.date.toISOString()}`;
      const row = marks.has(key) ? Object.assign(marks.get(key), update) : { ...create };
      marks.set(key, row); return row;
    }
  },
  auditLog: { create: async () => ({}) },
  $transaction: async ops => Promise.all(ops)
};
reg(S + 'db.js', prisma);
const factory = require(S + 'routes/quran-attendance.js');
const { summarizeAttendance, readSheetRows } = factory.helpers;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

// ---- pure maths
const d = (n, status) => ({ date: new Date(Date.UTC(2026, 11, n)), status });
let s = summarizeAttendance([d(1, 'present'), d(2, 'late'), d(3, 'absent'), d(4, 'excused'), d(5, 'present')]);
ok(s.rate === 75, 'rate counts present+late over present+late+absent (excused left out): ' + s.rate);
ok(s.streak === 1, 'streak stops at the absence: ' + s.streak);
ok(s.total === 5 && s.excused === 1, 'counts');
s = summarizeAttendance([]); ok(s.rate === null && s.streak === 0 && !s.atRisk, 'empty is not at risk');
s = summarizeAttendance([d(1, 'absent'), d(2, 'absent'), d(3, 'absent'), d(4, 'present')]);
ok(s.recentAbsences === 3 && s.atRisk, 'three recent absences flag the student');
s = summarizeAttendance([1, 2, 3, 4, 5, 6].map(n => d(n, n <= 2 ? 'present' : 'absent'))); ok(s.atRisk, 'low rate flags the student');
ok(readSheetRows([{ studentId: 1, status: 'present' }]).rows.length === 1, 'valid rows');
ok(readSheetRows([{ studentId: 1, status: 'sick' }]).error, 'unknown status refused');
ok(readSheetRows([{ studentId: 1, status: 'present' }, { studentId: 1, status: 'late' }]).error, 'duplicate student refused');
ok(readSheetRows([{ studentId: 'x', status: 'present' }]).error, 'bad id refused');
ok(readSheetRows('no').error, 'non-array refused');
ok(readSheetRows(Array.from({ length: 301 }, (_, i) => ({ studentId: i + 1, status: 'present' }))).error, 'too many rows refused');
ok(readSheetRows([{ studentId: 1, status: 'absent', note: 'x'.repeat(500) }]).rows[0].note.length === 200, 'note trimmed');

// ---- routes
const ctx = {
  WRITE_ROLES: ['admin', 'teacher'],
  staffTracker: (req, res, next) => (['admin', 'teacher', 'principal'].includes(req.user.role) ? next() : res.status(403).json({ error: 'no' })),
  canAccessClass: async (req, id) => id === 1,
  denied: res => res.status(403).json({ error: 'class' }),
  parseDate: v => { const x = new Date(v); return isNaN(x) ? null : x; },
  recordsReadGuard: (req, res, next) => next()
};
const app = express(); app.use(cookieParser()); app.use(express.json());
const { authenticate } = require(S + 'middleware/auth.js');
app.use('/q', factory(ctx));
const srv = app.listen(0);
const tok = (role, id = 9) => jwt.sign({ id, role, schoolId: 1 }, process.env.JWT_SECRET || 'x');
const call = (method, path, token, body) => new Promise(r => {
  const q = http.request({ port: srv.address().port, path, method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) } }, res => { let t = ''; res.on('data', c => t += c); res.on('end', () => { let b; try { b = JSON.parse(t); } catch (e) { b = t; } r({ s: res.statusCode, b }); }); });
  if (body) q.write(JSON.stringify(body)); q.end();
});
(async () => {
  let r = await call('POST', '/q/attendance/sheet', null, {}); ok(r.s === 401, 'no token is 401: ' + r.s);
  r = await call('POST', '/q/attendance/sheet', tok('parent'), { classId: 1, date: '2026-12-10', rows: [] }); ok(r.s === 403, 'a parent cannot save attendance: ' + r.s);
  r = await call('POST', '/q/attendance/sheet', tok('principal'), { classId: 1, date: '2026-12-10', rows: [] }); ok(r.s === 403, 'a principal (read-only role) cannot save: ' + r.s);
  r = await call('POST', '/q/attendance/sheet', tok('teacher'), { classId: 2, date: '2026-12-10', rows: [{ studentId: 1, status: 'present' }] }); ok(r.s === 403, 'another class is refused: ' + r.s);
  r = await call('POST', '/q/attendance/sheet', tok('teacher'), { classId: 1, date: '2999-01-01', rows: [{ studentId: 1, status: 'present' }] }); ok(r.s === 400, 'future date refused: ' + r.s);
  r = await call('POST', '/q/attendance/sheet', tok('teacher'), { classId: 1, date: '2026-12-10', rows: [{ studentId: 99, status: 'present' }] }); ok(r.s === 400, 'student outside the class refused: ' + r.s);
  r = await call('POST', '/q/attendance/sheet', tok('teacher'), { classId: 1, date: '2026-12-10', rows: [{ studentId: 1, status: 'absent' }, { studentId: 2, status: 'late' }] });
  ok(r.s === 200 && r.b.saved === 2, 'a teacher saves a sheet: ' + r.s);
  ok(r.b.alerts.length === 1 && r.b.alerts[0].studentId === 1 && /wa\.me\/234803/.test(r.b.alerts[0].whatsappUrl || ''), 'absent student gets a parent message link');
  ok(!JSON.stringify(r.b).includes('08031234567'), 'the raw phone number is not returned');
  r = await call('POST', '/q/attendance/sheet', tok('teacher'), { classId: 1, date: '2026-12-10', rows: [{ studentId: 1, status: 'present' }] });
  ok(r.s === 200 && marks.size === 2, 'marking again replaces, not duplicates: ' + marks.size);
  r = await call('GET', '/q/attendance/class/1?date=2026-12-10', tok('teacher'));
  ok(r.s === 200 && r.b.students.find(x => x.id === 1).status === 'present' && r.b.students.find(x => x.id === 2).status === 'late', 'the class list shows saved marks');
  r = await call('GET', '/q/attendance/class/2?date=2026-12-10', tok('teacher')); ok(r.s === 403, 'class list refused for another class');
  r = await call('GET', '/q/attendance/student/2', tok('student')); ok(r.s === 200 && r.b.summary.late === 1, 'a student can read their own summary: ' + r.s);
  r = await call('GET', '/q/attendance/class-summary/1', tok('admin')); ok(r.s === 200 && Array.isArray(r.b.students), 'class summary works: ' + r.s);
  srv.close(); console.log(fail ? fail + ' FAILED' : 'ALL PASSED', pass); process.exit(fail ? 1 : 0);
})();
