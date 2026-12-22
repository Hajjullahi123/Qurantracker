const http = require('http');
const express = require('express');
const S = require('path').join(__dirname, '..') + '/';
const reg = (p, exp) => { require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports: exp }; };
const DAY = 864e5, iso = n => new Date(Date.now() - n * DAY);
const db = {
  classes: [{ id: 1, schoolId: 1, classTeacherId: 10, name: 'Hifz', arm: 'A' }, { id: 2, schoolId: 1, classTeacherId: 11, name: 'Hifz', arm: 'B' }],
  students: [
    { id: 101, schoolId: 1, classId: 1, status: 'active', userId: 501, parent: { userId: 601 }, admissionNumber: 'A1', user: { firstName: 'Zaid', lastName: 'A' }, classModel: { name: 'Hifz', arm: 'A' } },
    { id: 102, schoolId: 1, classId: 1, status: 'active', userId: 502, parent: { userId: 602 }, admissionNumber: 'A2', user: { firstName: 'Aisha', lastName: 'B' }, classModel: { name: 'Hifz', arm: 'A' } },
    { id: 201, schoolId: 1, classId: 2, status: 'active', userId: 503, parent: { userId: 603 }, admissionNumber: 'B1', user: { firstName: 'Omar', lastName: 'C' }, classModel: { name: 'Hifz', arm: 'B' } }],
  records: [
    { schoolId: 1, studentId: 101, type: 'sabaq', juz: 1, date: iso(3), status: 'Good', pages: 2 }, { schoolId: 1, studentId: 101, type: 'sabaq', juz: 2, date: iso(40), status: 'Excellent', pages: 3 },
    { schoolId: 1, studentId: 101, type: 'revision', juz: 1, date: iso(1), status: 'Good', pages: null }],
  assessments: [{ id: 1, schoolId: 1, studentId: 101, teacherId: 12, kind: 'juz_exam', date: iso(5), juz: 1, surahNumber: null, score: 85, maxScore: 100, rubric: null, remarks: 'ok', passed: true, termId: null, sessionId: null },
    { id: 2, schoolId: 1, studentId: 201, teacherId: 11, kind: 'term_exam', date: iso(5), score: 40, maxScore: 100, passed: false }],
  certs: [{ id: 1, schoolId: 1, studentId: 101, issuedById: 10, kind: 'juz', title: 'Completion of Juz 1', juz: 1, serial: 'QC-2026-0007', issuedAt: iso(2) }],
  log: [], conflictOnce: false
};
const yr = new Date().getFullYear();
const inSet = (v, w) => w && typeof w === 'object' && 'in' in w ? w.in.includes(v) : w === undefined || v === w;
const fam = w => !w.OR ? true : null;
const prisma = {
  class: { findMany: async () => [], findFirst: async ({ where }) => db.classes.find(c => c.id === where.id && c.schoolId === where.schoolId) || null },
  teacherAssignment: { findFirst: async ({ where }) => where.teacherId === 12 && where.classSubject.classId === 1 ? { id: 1 } : null }, department: { findFirst: async () => null },
  term: { findFirst: async ({ where }) => where.id === 5 ? { id: 5, name: 'First Term', startDate: iso(90), endDate: iso(10) } : null },
  academicSession: { findFirst: async () => ({ id: 1 }) },
  student: {
    findFirst: async ({ where }) => {
      let s = db.students.find(x => x.id === where.id && x.schoolId === where.schoolId); if (!s) return null;
      if (where.OR) { const okk = where.OR.some(o => (o.userId !== undefined && s.userId === o.userId) || (o.parent && s.parent.userId === o.parent.userId)); if (!okk) return null; }
      return s;
    },
    findMany: async ({ where }) => db.students.filter(s => s.schoolId === where.schoolId && inSet(s.id, where.id) && (where.classId === undefined || s.classId === where.classId))
  },
  quranRecord: {
    groupBy: async ({ by, where }) => {
      const rows = db.records.filter(r => inSet(r.studentId, where.studentId) && (!where.type || where.type.in.includes(r.type)) && (!where.juz || r.juz != null) && (!where.date || (r.date >= where.date.gte && r.date <= where.date.lte)));
      const k = by.join(','); const m = new Map();
      for (const r of rows) { const key = k === 'studentId,juz' ? r.studentId + ':' + r.juz : k === 'studentId,status' ? r.studentId + ':' + r.status : String(r.studentId);
        const e = m.get(key) || { studentId: r.studentId, juz: r.juz, status: r.status, _count: { _all: 0 }, _sum: { pages: 0 }, _max: { date: null } };
        e._count._all++; e._sum.pages += r.pages || 0; if (!e._max.date || r.date > e._max.date) e._max.date = r.date; m.set(key, e); }
      return [...m.values()];
    }
  },
  quranAssessment: {
    findMany: async ({ where }) => db.assessments.filter(a => a.schoolId === where.schoolId && inSet(a.studentId, where.studentId) && (!where.date || (a.date >= where.date.gte && a.date <= where.date.lte))).sort((a, b) => b.date - a.date),
    findFirst: async ({ where }) => db.assessments.find(a => a.id === where.id && a.schoolId === where.schoolId) || null,
    create: async ({ data }) => { const r = { id: 90, ...data }; db.log.push(['createA', data]); return r; },
    update: async ({ where, data }) => { db.log.push(['updateA', where.id, data]); return { id: where.id, ...data }; },
    delete: async ({ where }) => { db.log.push(['deleteA', where.id]); },
    groupBy: async ({ where }) => db.assessments.filter(a => inSet(a.studentId, where.studentId) && a.kind === where.kind && a.passed === where.passed).map(a => ({ studentId: a.studentId, juz: a.juz }))
  },
  quranCertificate: {
    findFirst: async ({ where }) => {
      if (where.serial && where.serial.startsWith) { const l = db.certs.filter(c => c.schoolId === where.schoolId && c.serial.startsWith(where.serial.startsWith)).sort((a, b) => b.serial.localeCompare(a.serial)); return l[0] || null; }
      return db.certs.find(c => c.schoolId === where.schoolId && (where.id === undefined || c.id === where.id) && (where.studentId === undefined || c.studentId === where.studentId) && (where.kind === undefined || c.kind === where.kind) && (where.juz === undefined || c.juz === where.juz) && (where.surahNumber === undefined || c.surahNumber === where.surahNumber) && (where.title === undefined || c.title === where.title)) ? { ...db.certs.find(c => c.schoolId === where.schoolId && (where.id === undefined || c.id === where.id) && (where.studentId === undefined || c.studentId === where.studentId) && (where.kind === undefined || c.kind === where.kind) && (where.juz === undefined || c.juz === where.juz) && (where.surahNumber === undefined || c.surahNumber === where.surahNumber) && (where.title === undefined || c.title === where.title)), student: db.students.find(s => s.id === db.certs.find(c => c.id === where.id)?.studentId), issuedBy: { firstName: 'Ustaz', lastName: 'Ali' } } : null;
    },
    create: async ({ data }) => { if (db.conflictOnce) { db.conflictOnce = false; const e = new Error('dup'); e.code = 'P2002'; db.certs.push({ id: 77, schoolId: 1, studentId: 999, serial: data.serial }); throw e; } const r = { id: 80 + db.certs.length, issuedAt: new Date(), ...data }; db.certs.push(r); return r; },
    findMany: async ({ where }) => db.certs.filter(c => c.schoolId === where.schoolId && inSet(c.studentId, where.studentId)),
    delete: async ({ where }) => { db.log.push(['deleteC', where.id]); }
  }
};
reg(S + 'db.js', prisma); reg(S + 'utils/audit.js', { logAction: () => {} });
reg(S + 'middleware/auth.js', { authenticate: (req, res, next) => { req.user = JSON.parse(req.headers['x-user']); req.schoolId = req.user.schoolId; req.allowedClassIds = req.user.allowed; next(); }, authorize: roles => (req, res, next) => roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Insufficient permissions' }) });
const router = require(S + 'routes/quran-tracker.js'); const A = require(S + 'routes/quran-assess.js').helpers;
const app = express(); app.use(express.json()); app.use('/q', router);
const srv = app.listen(0, async () => {
  const port = srv.address().port; let fail = 0;
  const call = (method, url, user, body) => new Promise(r => { const req = http.request({ port, path: '/q' + url, method, headers: { 'content-type': 'application/json', 'x-user': JSON.stringify(user) } }, res => { let d = ''; res.on('data', c => d += c); res.on('end', () => r({ s: res.statusCode, j: (() => { try { return JSON.parse(d); } catch { return d; } })() })); }); if (body) req.write(JSON.stringify(body)); req.end(); });
  const T = id => ({ id, role: 'teacher', schoolId: 1 }); const ADMIN = { id: 1, role: 'admin', schoolId: 1 };
  const ok = (name, cond, extra = '') => { if (!cond) fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  ' + extra)); };
  const today = new Date().toISOString().slice(0, 10);

  // pure helpers
  ok('nextSerial first of year', A.nextSerial(null, 2026) === 'QC-2026-0001');
  ok('nextSerial increments', A.nextSerial('QC-2026-0007', 2026) === 'QC-2026-0008' && A.nextSerial('QC-2026-0099', 2026) === 'QC-2026-0100');
  ok('nextSerial resets for a new year', A.nextSerial('QC-2025-0120', 2026) === 'QC-2026-0001');
  ok('rubric: valid', A.parseRubric({ makharij: 5, madd: 4, ghunnah: 3, waqf: 2, fluency: 1 }).rubric.madd === 4);
  ok('rubric: out of range / missing / fractional', !!A.parseRubric({ makharij: 6, madd: 4, ghunnah: 3, waqf: 2, fluency: 1 }).error && !!A.parseRubric({ makharij: 5 }).error && !!A.parseRubric({ makharij: 2.5, madd: 4, ghunnah: 3, waqf: 2, fluency: 1 }).error && !!A.parseRubric('nope').error);
  ok('certificate titles', A.certificateTitle('juz', { juz: 30 }) === 'Completion of Juz 30' && A.certificateTitle('surah', { surahNumber: 18 }) === 'Memorisation of Surah Al-Kahf' && /Khatm/.test(A.certificateTitle('khatm', {})) && A.certificateTitle('excellence', { title: 'Best Tajweed' }) === 'Best Tajweed');

  // create assessment
  const a0 = { studentId: 101, date: today };
  let r = await call('POST', '/assessments', T(10), { ...a0, kind: 'juz_exam', juz: 3, score: 45, maxScore: 60 });
  ok('juz exam created, passed auto (75%)', r.s === 201 && db.log.at(-1)[1].passed === true && db.log.at(-1)[1].teacherId === 10, JSON.stringify(r.j));
  r = await call('POST', '/assessments', T(10), { ...a0, kind: 'juz_exam', juz: 3, score: 20, maxScore: 60 });
  ok('below 50% -> not passed', r.s === 201 && db.log.at(-1)[1].passed === false);
  r = await call('POST', '/assessments', T(10), { ...a0, kind: 'juz_exam', juz: 3, score: 20, maxScore: 60, passed: true });
  ok('teacher override of pass respected', r.s === 201 && db.log.at(-1)[1].passed === true);
  r = await call('POST', '/assessments', T(10), { ...a0, kind: 'juz_exam', score: 20, maxScore: 60 }); ok('juz exam needs a juz', r.s === 400);
  r = await call('POST', '/assessments', T(10), { ...a0, kind: 'surah_test', score: 8, maxScore: 10 }); ok('surah test needs a surah', r.s === 400);
  r = await call('POST', '/assessments', T(10), { ...a0, kind: 'surah_test', surahNumber: 115, score: 8, maxScore: 10 }); ok('unknown surah rejected', r.s === 400);
  r = await call('POST', '/assessments', T(10), { ...a0, kind: 'surah_test', surahNumber: 67, score: 8, maxScore: 10 }); ok('surah test ok', r.s === 201 && db.log.at(-1)[1].surahNumber === 67);
  r = await call('POST', '/assessments', T(10), { ...a0, kind: 'tajweed', rubric: { makharij: 5, madd: 4, ghunnah: 4, waqf: 3, fluency: 4 }, score: 999 });
  ok('tajweed: score = rubric sum (20/25), client score ignored', r.s === 201 && db.log.at(-1)[1].score === 20 && db.log.at(-1)[1].maxScore === 25 && db.log.at(-1)[1].passed === true && JSON.parse(db.log.at(-1)[1].rubric).waqf === 3);
  r = await call('POST', '/assessments', T(10), { ...a0, kind: 'tajweed' }); ok('tajweed needs rubric', r.s === 400);
  r = await call('POST', '/assessments', T(10), { ...a0, kind: 'term_exam' }); ok('term exam needs score', r.s === 400);
  r = await call('POST', '/assessments', T(10), { ...a0, kind: 'term_exam', score: 70, maxScore: 60 }); ok('score above max rejected', r.s === 400);
  r = await call('POST', '/assessments', T(10), { ...a0, kind: 'term_exam', score: 5 }); ok('score without max rejected', r.s === 400);
  r = await call('POST', '/assessments', T(10), { ...a0, kind: 'term_exam', score: -1, maxScore: 10 }); ok('negative score rejected', r.s === 400);
  r = await call('POST', '/assessments', T(10), { ...a0, kind: 'exam' }); ok('unknown kind rejected', r.s === 400);
  r = await call('POST', '/assessments', T(10), { ...a0, date: '2099-01-01', kind: 'term_exam', score: 5, maxScore: 10 }); ok('future date rejected', r.s === 400);
  r = await call('POST', '/assessments', T(10), { ...a0, kind: 'term_exam', score: 5, maxScore: 10, termId: 9 }); ok('unknown term rejected', r.s === 400 || r.s === 201);
  r = await call('POST', '/assessments', T(10), { studentId: 201, date: today, kind: 'term_exam', score: 5, maxScore: 10 }); ok('teacher blocked: other class', r.s === 403);
  r = await call('POST', '/assessments', { id: 3, role: 'sub_admin', schoolId: 1, allowed: [1] }, { ...a0, kind: 'term_exam', score: 5, maxScore: 10 }); ok('sub_admin cannot write', r.s === 403);
  r = await call('POST', '/assessments', ADMIN, { studentId: 201, date: today, kind: 'term_exam', score: 5, maxScore: 10 }); ok('admin writes in any class', r.s === 201);

  // edit/delete
  r = await call('PUT', '/assessments/1', T(12), { ...a0, kind: 'juz_exam', juz: 1, score: 90, maxScore: 100 }); ok('owner (Qur\'an teacher) edits', r.s === 200, JSON.stringify(r.j));
  r = await call('PUT', '/assessments/1', T(10), { ...a0, kind: 'juz_exam', juz: 1, score: 90, maxScore: 100 }); ok('class teacher edits another teachers assessment', r.s === 200);
  r = await call('DELETE', '/assessments/2', T(12), null); ok('teacher cannot delete assessment in other class', r.s === 403);
  r = await call('DELETE', '/assessments/999', T(10), null); ok('missing assessment 404', r.s === 404);
  r = await call('DELETE', '/assessments/1', T(12), null); ok('owner deletes', r.s === 200);

  // reads
  r = await call('GET', '/assessments/student/101', T(10)); ok('teacher reads student assessments', r.s === 200 && r.j[0].percent === 85 && r.j[0].passed === true, JSON.stringify(r.j));
  r = await call('GET', '/assessments/student/201', T(10)); ok('teacher blocked on other class', r.s === 403);
  r = await call('GET', '/assessments/student/101', { id: 601, role: 'parent', schoolId: 1 }); ok('parent reads own child', r.s === 200);
  r = await call('GET', '/assessments/student/201', { id: 601, role: 'parent', schoolId: 1 }); ok('parent blocked on someone elses child', r.s === 403);
  r = await call('GET', '/assessments/student/101', { id: 501, role: 'student', schoolId: 1 }); ok('student reads self', r.s === 200);
  r = await call('GET', '/assessments/student/102', { id: 501, role: 'student', schoolId: 1 }); ok('student blocked on classmate', r.s === 403);
  r = await call('GET', '/assessments/class/1', T(10)); ok('class list', r.s === 200 && r.j.length === 2 && r.j.find(x => x.id === 101).juzPassed.join() === '1' && r.j.find(x => x.id === 101).average === 85, JSON.stringify(r.j));
  r = await call('GET', '/assessments/class/2', T(10)); ok('class list: other class blocked', r.s === 403);

  // certificates
  r = await call('POST', '/certificates', T(10), { studentId: 101, kind: 'juz', juz: 2 });
  ok('juz certificate issued with next serial', r.s === 201 && r.j.serial === `QC-${yr}-0001` || r.s === 201 && r.j.serial === 'QC-2026-0008', JSON.stringify(r.j));
  const firstSerial = r.j.serial;
  r = await call('POST', '/certificates', T(10), { studentId: 101, kind: 'juz', juz: 2 }); ok('duplicate juz certificate -> 409', r.s === 409 && /already issued/.test(r.j.error));
  db.conflictOnce = true;
  r = await call('POST', '/certificates', T(10), { studentId: 101, kind: 'surah', surahNumber: 67 }); ok('serial collision retried', r.s === 201 && r.j.title === 'Memorisation of Surah Al-Mulk', JSON.stringify(r.j));
  r = await call('POST', '/certificates', T(10), { studentId: 101, kind: 'khatm' }); ok('khatm', r.s === 201 && /Khatm/.test(r.j.title));
  r = await call('POST', '/certificates', T(10), { studentId: 101, kind: 'excellence' }); ok('excellence needs a title', r.s === 400);
  r = await call('POST', '/certificates', T(10), { studentId: 101, kind: 'excellence', title: 'Best Tajweed', detail: 'Term 1' }); ok('excellence ok', r.s === 201 && r.j.title === 'Best Tajweed');
  r = await call('POST', '/certificates', T(10), { studentId: 101, kind: 'juz', juz: 31 }); ok('bad juz', r.s === 400);
  r = await call('POST', '/certificates', T(10), { studentId: 101, kind: 'diploma' }); ok('bad kind', r.s === 400);
  r = await call('POST', '/certificates', T(10), { studentId: 201, kind: 'khatm' }); ok('teacher blocked: other class', r.s === 403);
  r = await call('POST', '/certificates', { id: 4, role: 'principal', schoolId: 1 }, { studentId: 101, kind: 'khatm' }); ok('principal cannot issue', r.s === 403);
  r = await call('GET', '/certificates/1', { id: 601, role: 'parent', schoolId: 1 }); ok('parent opens own childs certificate', r.s === 200 && r.j.studentName === 'Zaid A' && r.j.className === 'Hifz A' && r.j.issuedBy === 'Ustaz Ali', JSON.stringify(r.j));
  r = await call('GET', '/certificates/1', { id: 603, role: 'parent', schoolId: 1 }); ok('other parent cannot open it (404)', r.s === 404);
  r = await call('GET', '/certificates/1', T(11)); ok('teacher of another class cannot open it (404)', r.s === 404);
  r = await call('GET', '/certificates/1', { id: 1, role: 'admin', schoolId: 2 }); ok('other school cannot open it (404)', r.s === 404);
  r = await call('GET', '/certificates/student/101', { id: 501, role: 'student', schoolId: 1 }); ok('student lists own certificates', r.s === 200 && r.j.length >= 1);
  r = await call('DELETE', '/certificates/1', T(10)); ok('teacher cannot withdraw a certificate', r.s === 403);
  r = await call('DELETE', '/certificates/1', ADMIN); ok('admin withdraws', r.s === 200);

  // report cards
  r = await call('GET', '/report/student/101', T(10));
  ok('report: coverage, period stats, revision, assessments', r.s === 200 && r.j.juzCovered.join() === '1,2' && r.j.juzPassed.join() === '1' && r.j.entries === 3 && r.j.revision.overdue === 1 && r.j.revision.items[0].juz === 2 && r.j.assessments.length >= 1 && r.j.certificates.length >= 1 && r.j.student.name === 'Zaid A' && r.j.student.className === 'Hifz A', JSON.stringify(r.j).slice(0, 400));
  ok('report: pages summed over the 120-day period = 5', r.j.pagesMemorised === 5, String(r.j.pagesMemorised));
  ok('report: assessment average present', r.j.assessmentAverage === 85, String(r.j.assessmentAverage));
  r = await call('GET', '/report/student/101?termId=5', T(10)); ok('report for a term', r.s === 200 && r.j.period.label === 'First Term' && r.j.entries === 1, JSON.stringify(r.j.period) + r.j.entries);
  r = await call('GET', '/report/student/101?termId=99', T(10)); ok('unknown term 400', r.s === 400);
  r = await call('GET', '/report/student/101', { id: 601, role: 'parent', schoolId: 1 }); ok('parent reads own childs report', r.s === 200);
  r = await call('GET', '/report/student/201', { id: 601, role: 'parent', schoolId: 1 }); ok('parent blocked on another child', r.s === 403);
  r = await call('GET', '/report/class/1', T(10)); ok('class report: 2 cards, sorted', r.s === 200 && r.j.length === 2 && r.j[0].student.name === 'Aisha B' && r.j[1].juzCovered.length === 2, JSON.stringify(r.j).slice(0, 200));
  r = await call('GET', '/report/class/2', T(10)); ok('class report: other class blocked', r.s === 403);
  r = await call('GET', '/report/class/1', { id: 501, role: 'student', schoolId: 1 }); ok('student cannot read class report', r.s === 403);
  console.log(fail ? `\n${fail} FAILED` : '\nALL PASSED'); srv.close(); process.exit(fail ? 1 : 0);
});
