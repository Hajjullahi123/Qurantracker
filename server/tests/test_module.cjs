const http = require('http'); const express = require('express'); const S = require('path').join(__dirname, '..') + '/';
const reg = (p, exp) => { require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports: exp }; };
let flag = null; const now = Date.now(), D = 864e5;
const prisma = {
  school: { findUnique: async () => ({ quranModule: flag }) },
  class: { findMany: async () => [{ id: 1, name: 'Hifz', arm: 'A' }, { id: 2, name: 'Hifz', arm: 'B' }], findFirst: async () => ({ classTeacherId: 10, id: 1 }) },
  department: { findFirst: async () => null }, teacherAssignment: { findFirst: async () => null },
  student: {
    findMany: async () => [{ id: 1, classId: 1, user: { firstName: 'Amina', lastName: 'Yusuf' } }, { id: 2, classId: 1, user: { firstName: 'Bilal', lastName: 'Musa' } }, { id: 3, classId: 2, user: { firstName: 'Zainab', lastName: 'Ali' } }, { id: 4, classId: 2, user: { firstName: 'Umar', lastName: 'Sani' } }],
    findFirst: async ({ where }) => ({ id: where.id, classId: 1 })
  },
  term: { findFirst: async () => ({ id: 5 }) },
  quranTarget: { groupBy: async () => [{ classId: 1 }] },
  quranRecord: {
    findMany: async () => { const mk = (ago, type, status, juz, pages) => ({ date: new Date(now - ago * D), type, status, juz, pages }); return [mk(0, 'memorization', 'Excellent', 1, 2), mk(1, 'memorization', 'Good', 1, 1), mk(2, 'sabaq', 'Good', 2, 1), mk(3, 'revision', 'Fair', 1, 3), mk(10, 'memorization', 'Poor', 3, 1), mk(40, 'manzil', 'Good', null, null)]; },
    groupBy: async ({ by, where }) => {
      const k = by.join(',');
      if (k === 'date') return [{ date: new Date(now - 1 * D), _count: { _all: 3 } }, { date: new Date(now - 10 * D), _count: { _all: 2 } }];
      if (k === 'studentId' && where.date) return where.date.gte.getTime() > now - 8 * D ? [{ studentId: 1, _count: { _all: 4 } }, { studentId: 3, _count: { _all: 1 } }] : [{ studentId: 1, _count: { _all: 9 } }, { studentId: 2, _count: { _all: 2 } }, { studentId: 3, _count: { _all: 3 } }];
      if (k === 'studentId') return [{ studentId: 1, _max: { date: new Date(now - D) } }, { studentId: 2, _max: { date: new Date(now - 20 * D) } }, { studentId: 3, _max: { date: new Date(now - 2 * D) } }];
      if (k === 'studentId,status') return [{ studentId: 1, status: 'Excellent', _count: { _all: 6 } }, { studentId: 1, status: 'Good', _count: { _all: 3 } }, { studentId: 2, status: 'Poor', _count: { _all: 2 } }, { studentId: 3, status: 'Poor', _count: { _all: 2 } }, { studentId: 3, status: 'Fair', _count: { _all: 1 } }];
      return [{ studentId: 1, juz: 1 }, { studentId: 1, juz: 2 }, { studentId: 1, juz: 3 }, { studentId: 3, juz: 30 }].map(r => ({ ...r, _max: { date: new Date(now - (where.type && where.type.in.includes('revision') ? 45 : 1) * D) } }));
    }
  }
};
reg(S + 'db.js', prisma); reg(S + 'utils/audit.js', { logAction() {} });
reg(S + 'middleware/auth.js', { authenticate: (req, res, next) => { req.user = JSON.parse(req.headers['x-user']); req.schoolId = req.user.schoolId; next(); }, authorize: r => (q, s, n) => r.includes(q.user.role) ? n() : s.status(403).json({}) });
const router = require(S + 'routes/quran-tracker.js'); const { buildStudentSummary } = router.helpers;
const app = express(); app.use(express.json()); app.use('/q', (req, res, next) => { req.user = JSON.parse(req.headers['x-user']); req.schoolId = req.user.schoolId; next(); }, router);
let fail = 0; const chk = (n, ok, extra = '') => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (extra ? '  ' + extra : '')); };
const sum = buildStudentSummary(prisma.quranRecord.findMany() instanceof Promise ? [] : []);
(async () => {
  const recs = await prisma.quranRecord.findMany(); const s = buildStudentSummary(recs);
  chk('summary: total / week / month', s.totalRecords === 6 && s.thisWeek === 4 && s.thisMonth === 5, JSON.stringify([s.totalRecords, s.thisWeek, s.thisMonth]));
  chk('summary: streak counts consecutive days (today..3 days ago = 4)', s.streak === 4, 'streak=' + s.streak);
  chk('summary: juz covered only from new-lesson types ([1,2,3])', JSON.stringify(s.juzCovered) === '[1,2,3]', JSON.stringify(s.juzCovered));
  chk('summary: pages memorised = 2+1+1+1 = 5 (revision not counted)', s.pagesMemorised === 5, String(s.pagesMemorised));
  chk('summary: average status label', s.averageStatus === 'Good', s.averageStatus + ' ' + s.averageScore);
  chk('summary: 8 weekly buckets, all 6 records fall inside 8 weeks', s.weekly.length === 8 && s.weekly.reduce((n, w) => n + w.count, 0) === 6, JSON.stringify(s.weekly.map(w => w.count)));
  const e = buildStudentSummary([]); chk('summary: empty student', e.totalRecords === 0 && e.streak === 0 && e.lastEntry === null && e.averageStatus === null);
  const yest = buildStudentSummary([{ date: new Date(now - D), type: 'memorization', status: 'Good', juz: 1 }, { date: new Date(now - 2 * D), type: 'memorization', status: 'Good', juz: 1 }]); chk('summary: streak survives "nothing yet today"', yest.streak === 2, 'streak=' + yest.streak);

  const srv = app.listen(0, async () => {
    const port = srv.address().port;
    const call = (url, user) => new Promise(r => { http.get({ port, path: '/q' + url, headers: { 'x-user': JSON.stringify(user) } }, res => { let d = ''; res.on('data', c => d += c); res.on('end', () => r({ s: res.statusCode, b: d })); }); });
    const T = { id: 10, role: 'teacher', schoolId: 1 }, P = { id: 4, role: 'principal', schoolId: 1 };
    let r = await call('/overview', P); const o = JSON.parse(r.b);
    chk('overview 200', r.s === 200); console.log('     totals', JSON.stringify(o.totals));
    chk('overview trend: 8 weeks, entries bucketed; student rows exported', o.trend.length === 8 && o.trend[7].count === 3 && o.trend[6].count === 2 && o.studentRows.length === 4 && 'juzCovered' in o.studentRows[0]);
    chk('overview totals', o.totals.students === 4 && o.totals.activeThisWeek === 2 && o.totals.notUpdated === 2 && o.totals.recordsThisWeek === 5 && o.totals.recordsThisMonth === 14 && o.totals.classesWithoutTarget === 1);
    chk('overview revision debt (45d-old contact, 30d threshold)', o.totals.revisionOverdueStudents === 2 && o.totals.revisionOverdueJuz === 4, JSON.stringify([o.totals.revisionOverdueStudents, o.totals.revisionOverdueJuz]));
    const a = o.classes.find(c => c.name === 'Hifz A'), b = o.classes.find(c => c.name === 'Hifz B');
    chk('class A: 2 students, 1 active, avg juz 1.5, has target', a.students === 2 && a.activeThisWeek === 1 && a.averageJuzCovered === 1.5 && a.hasTarget === true, JSON.stringify(a));
    chk('class B: no target, avg juz 0.5', b.hasTarget === false && b.averageJuzCovered === 0.5, JSON.stringify(b));
    console.log('     attention', JSON.stringify(o.attention));
    chk('attention: Umar never recorded, Bilal 20 days, Zainab mostly poor, Amina 3 juz overdue last', o.attention.length === 4 && o.attention[0].name === 'Umar Sani' && o.attention[0].reason === 'No entry yet' && o.attention[1].name === 'Bilal Musa' && /20 days/.test(o.attention[1].reason) && o.attention[2].name === 'Zainab Ali' && o.attention[3].name === 'Amina Yusuf');
    r = await call('/overview', { id: 7, role: 'accountant', schoolId: 1 }); chk('overview blocked for accountant', r.s === 403);
    r = await call('/summary/student/1', T); chk('student summary for teacher 200', r.s === 200 && JSON.parse(r.b).totalRecords === 6);
    flag = false; await new Promise(r => setTimeout(r, 5)); router.helpers.clearModuleCache();
    r = await call('/overview', P); chk('module OFF blocks principal', r.s === 403 && /not enabled/.test(r.b), r.s + '');
    r = await call('/my-classes', T); chk('module OFF blocks teacher', r.s === 403);
    r = await call('/overview', { id: 1, role: 'superadmin', schoolId: 1 }); chk('module OFF: superadmin passes', r.s === 200);
    flag = true; router.helpers.clearModuleCache(); r = await call('/overview', P); chk('module ON allows', r.s === 200);
    flag = null; router.helpers.clearModuleCache(); r = await call('/overview', P); chk('module legacy (null) allows', r.s === 200);
    console.log(fail ? `\n${fail} FAILED` : '\nALL PASSED'); srv.close(); process.exit(fail ? 1 : 0);
  });
})();
