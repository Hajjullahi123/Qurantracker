const path = require('path'); const http = require('http');
const express = require('express');
const S = require('path').join(__dirname, '..') + '/';
const reg = (p, exp) => { require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports: exp }; };
// ---- fake data
const db = {
  classes: [{ id: 1, schoolId: 1, classTeacherId: 10 }, { id: 2, schoolId: 1, classTeacherId: 11 }, { id: 9, schoolId: 2, classTeacherId: 99 }],
  students: [{ id: 101, schoolId: 1, classId: 1 }, { id: 102, schoolId: 1, classId: 1 }, { id: 201, schoolId: 1, classId: 2 }, { id: 901, schoolId: 2, classId: 9 }],
  assignments: [{ teacherId: 12, schoolId: 1, classId: 1, subject: 'Quran Recitation' }, { teacherId: 13, schoolId: 1, classId: 1, subject: 'Mathematics' }],
  records: [{ id: 1, schoolId: 1, studentId: 101, teacherId: 12 }, { id: 2, schoolId: 1, studentId: 101, teacherId: 10 }, { id: 3, schoolId: 1, studentId: 201, teacherId: 11 }],
  targets: [{ id: 5, schoolId: 1, classId: 1 }],
  log: []
};
const m = (a, w) => Object.entries(w).every(([k, v]) => v === undefined || (v && typeof v === 'object' && 'in' in v ? v.in.includes(a[k]) : a[k] === v));
const prisma = {
  class: { findMany: async ({ where }) => { db.log.push(['classWhere', JSON.stringify(where)]); return []; }, findFirst: async ({ where }) => db.classes.find(c => m(c, where)) || null },
  teacherAssignment: { findFirst: async ({ where }) => db.assignments.find(a => a.teacherId === where.teacherId && a.schoolId === where.schoolId && a.classId === where.classSubject.classId && /quran|qur'an|hifz|tilawa|tajweed/i.test(a.subject)) || null },
  department: { findFirst: async () => null },
  student: {
    findFirst: async ({ where }) => db.students.find(s => m(s, { id: where.id, schoolId: where.schoolId, classId: where.classId })) || null,
    findMany: async ({ where }) => db.students.filter(s => m(s, { id: where.id, schoolId: where.schoolId, classId: where.classId })).map(s => ({ ...s, quranRecords: [] }))
  },
  academicSession: { findFirst: async () => ({ id: 1 }) }, term: { findFirst: async () => ({ id: 1 }) }, subject: { findFirst: async ({ where }) => where.id === 77 ? { id: 77 } : null },
  quranTarget: { findFirst: async ({ where }) => db.targets.find(t => m(t, where)) || null, delete: async ({ where }) => { db.log.push(['delTarget', where.id]); }, create: async ({ data }) => ({ id: 9, ...data }), findMany: async () => [] },
  quranRecord: {
    findFirst: async ({ where }) => db.records.find(r => m(r, where)) || null,
    create: async ({ data }) => { db.log.push(['create', data]); return { id: 50, ...data }; },
    createMany: async ({ data }) => { db.log.push(['createMany', data.length]); return { count: data.length }; },
    update: async ({ where, data }) => { db.log.push(['update', where.id, data]); return { id: where.id }; },
    delete: async ({ where }) => { db.log.push(['delete', where.id]); }, findMany: async () => []
  }
};
let lastSummaryWhere = null; const origFM = prisma.student.findMany; prisma.student.findMany = async (a) => { lastSummaryWhere = a; return origFM(a); };
reg(S + 'db.js', prisma);
reg(S + 'utils/audit.js', { logAction: () => {} });
const authenticate = (req, res, next) => { req.user = JSON.parse(req.headers['x-user']); req.schoolId = req.user.schoolId; req.allowedClassIds = req.user.allowed; next(); };
const authorize = roles => (req, res, next) => roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Insufficient permissions' });
reg(S + 'middleware/auth.js', { authenticate, authorize });
const router = require(S + 'routes/quran-tracker.js');
const app = express(); app.use(express.json()); app.use('/q', router);
const srv = app.listen(0, async () => {
  const port = srv.address().port; let fail = 0;
  const call = (method, url, user, body) => new Promise(r => { const req = http.request({ port, path: '/q' + url, method, headers: { 'content-type': 'application/json', 'x-user': JSON.stringify(user) } }, res => { let d = ''; res.on('data', c => d += c); res.on('end', () => r({ s: res.statusCode, b: d })); }); if (body) req.write(JSON.stringify(body)); req.end(); });
  const T = (id, extra) => ({ id, role: 'teacher', schoolId: 1, ...extra });
  const rec = { date: '2026-12-01', type: 'memorization', status: 'Good', juz: 2, pages: 1.5 };
  const t = async (name, p, want) => { const r = await p; const ok = r.s === want; if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name.padEnd(52) + r.s + (ok ? '' : '  want ' + want + ' ' + r.b)); return r; };
  await t('class teacher creates record (own class)', call('POST', '/records', T(10), { studentId: 101, ...rec }), 201);
  await t('quran-subject teacher creates record', call('POST', '/records', T(12), { studentId: 101, ...rec }), 201);
  await t('teacher blocked: student in other class', call('POST', '/records', T(10), { studentId: 201, ...rec }), 403);
  await t('teacher blocked: maths-only teacher', call('POST', '/records', T(13), { studentId: 101, ...rec }), 403);
  await t('blocked: student of another school', call('POST', '/records', T(10), { studentId: 901, ...rec }), 403);
  await t('bad juz 31', call('POST', '/records', T(10), { studentId: 101, ...rec, juz: 31 }), 400);
  await t('bad type', call('POST', '/records', T(10), { studentId: 101, ...rec, type: 'x' }), 400);
  await t('bad status', call('POST', '/records', T(10), { studentId: 101, ...rec, status: 'Great' }), 400);
  await t('future date', call('POST', '/records', T(10), { studentId: 101, ...rec, date: '2099-01-01' }), 400);
  await t('ayah end before start', call('POST', '/records', T(10), { studentId: 101, ...rec, ayahStart: 9, ayahEnd: 3 }), 400);
  await t('unknown subject', call('POST', '/records', T(10), { studentId: 101, ...rec, subjectId: 5 }), 400);
  await t('known subject ok', call('POST', '/records', T(10), { studentId: 101, ...rec, subjectId: 77 }), 201);
  await t('bulk ok (2 students, own class)', call('POST', '/records/bulk', T(10), { studentIds: [101, 102], ...rec }), 201);
  await t('bulk blocked: includes other class', call('POST', '/records/bulk', T(10), { studentIds: [101, 201], ...rec }), 403);
  await t('bulk 400: includes foreign-school student', call('POST', '/records/bulk', T(10), { studentIds: [101, 901], ...rec }), 400);
  await t('admin creates in any class', call('POST', '/records', { id: 1, role: 'admin', schoolId: 1 }, { studentId: 201, ...rec }), 201);
  await t('sub_admin cannot write', call('POST', '/records', { id: 3, role: 'sub_admin', schoolId: 1, allowed: [1] }, { studentId: 101, ...rec }), 403);
  await t('non-owner quran teacher cannot edit', call('PUT', '/records/2', T(12), { status: 'Poor' }), 403);
  await t('owner edits own record', call('PUT', '/records/1', T(12), { status: 'Fair' }), 200);
  await t('class teacher edits others record', call('PUT', '/records/1', T(10), { status: 'Fair', juz: '' }), 200);
  const up = db.log.filter(l => l[0] === 'update').pop(); console.log('     update clears juz ->', JSON.stringify(up[2].juz), '(want null)'); if (up[2].juz !== null) fail++;
  await t('edit record in other class blocked', call('PUT', '/records/3', T(10), { status: 'Fair' }), 403);
  await t('missing record 404', call('DELETE', '/records/999', T(10)), 404);
  await t('non-owner cannot delete', call('DELETE', '/records/2', T(12)), 403);
  await t('owner deletes own record', call('DELETE', '/records/1', T(12)), 200);
  await t('target create ok', call('POST', '/targets', T(10), { classId: 1, sessionId: 1, termId: 1, targetType: 'memorization', period: 'weekly', startDate: '2026-09-01', endDate: '2026-12-01', juzStart: 1, juzEnd: 2 }), 201);
  await t('target other class blocked', call('POST', '/targets', T(10), { classId: 2, sessionId: 1, termId: 1, targetType: 'memorization', period: 'weekly', startDate: '2026-09-01', endDate: '2026-12-01' }), 403);
  await t('target end before start', call('POST', '/targets', T(10), { classId: 1, sessionId: 1, termId: 1, targetType: 'memorization', period: 'weekly', startDate: '2026-12-01', endDate: '2026-09-01' }), 400);
  await t('target bad period', call('POST', '/targets', T(10), { classId: 1, sessionId: 1, termId: 1, targetType: 'memorization', period: 'yearly', startDate: '2026-09-01', endDate: '2026-12-01' }), 400);
  await t('target delete other school id -> 404', call('DELETE', '/targets/77', T(10)), 404);
  await t('target delete ok', call('DELETE', '/targets/5', T(10)), 200);
  await t('teacher reads targets own class', call('GET', '/targets/1', T(10)), 200);
  await t('teacher reads targets other class', call('GET', '/targets/2', T(10)), 403);
  await t('accountant reads targets', call('GET', '/targets/1', { id: 7, role: 'accountant', schoolId: 1 }), 403);
  await t('sub_admin summary own section', call('GET', '/class-summary/1', { id: 3, role: 'sub_admin', schoolId: 1, allowed: [1] }), 200);
  const d = Date.now() - new Date(lastSummaryWhere.include.quranRecords.where.date.gte).getTime(); console.log('     default summary window days ->', Math.round(d / 864e5), '(want 180)'); if (Math.round(d / 864e5) !== 180) fail++;
  await t('sub_admin summary other section', call('GET', '/class-summary/2', { id: 3, role: 'sub_admin', schoolId: 1, allowed: [1] }), 403);
  await t('sub_admin sentinel scope blocked', call('GET', '/class-summary/1', { id: 3, role: 'sub_admin', schoolId: 1, allowed: [-1] }), 403);
  await t('teacher reads records own student', call('GET', '/records/101', T(10)), 200);
  await t('teacher reads records other class', call('GET', '/records/201', T(10)), 403);
  await t('principal reads any class summary', call('GET', '/class-summary/2', { id: 4, role: 'principal', schoolId: 1 }), 200);
  await t('principal cannot write', call('POST', '/records', { id: 4, role: 'principal', schoolId: 1 }, { studentId: 101, ...rec }), 403);
  await t('my-classes teacher', call('GET', '/my-classes', T(10)), 200); await t('my-classes accountant', call('GET', '/my-classes', { id: 7, role: 'accountant', schoolId: 1 }), 403);
  console.log('     teacher where ->', db.log.filter(l=>l[0]==='classWhere').pop()[1]);
  console.log(fail ? `\n${fail} FAILED` : '\nALL PASSED'); srv.close(); process.exit(fail ? 1 : 0);
});
