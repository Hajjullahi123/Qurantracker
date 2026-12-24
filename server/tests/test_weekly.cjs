// Tajweed notes on daily records, the teacher workload view and the automatic weekly parent update.
const http = require('http');
const express = require('express');
const S = require('path').join(__dirname, '..') + '/';
const reg = (p, exp) => { require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports: exp }; };
let pass = 0, fail = 0; const ok = (m, c) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const DAY = 864e5;
const NOW = new Date('2026-12-24T16:30:00Z'); // Thursday 17:30 in Lagos
const prisma = {}; const pushes = [];
reg(S + 'db.js', prisma); reg(S + 'utils/audit.js', { logAction: () => {} });
reg(S + 'services/PushService.js', { sendNotification: async (uid, sid, p) => { pushes.push({ uid, p }); return []; } });
reg(S + 'middleware/auth.js', { authenticate: (req, res, next) => { req.user = JSON.parse(req.headers['x-user']); req.schoolId = req.user.schoolId; req.allowedClassIds = req.user.allowed; next(); }, authorize: (...roles) => { const allowed = roles.flat(); return (req, res, next) => (req.user.role === 'superadmin' || allowed.includes(req.user.role)) ? next() : res.status(403).json({ error: 'Insufficient permissions' }); } });
const at = n => new Date(NOW.getTime() - n * DAY);

// ---- shared tag list
const T = require(S + 'utils/tajweedTags.js');
ok('no tags is an empty string', T.readTags(undefined).value === '' && T.readTags([]).value === '' && T.readTags('').value === '');
ok('tags are ordered and de-duplicated', T.readTags(['ghunnah', 'madd', 'madd']).value === 'madd,ghunnah');
ok('a comma string is accepted', T.readTags('qalqalah, izhar').value === 'izhar,qalqalah');
ok('unknown tag refused', !!T.readTags(['madd', 'nonsense']).error);
ok('a non-list is refused', !!T.readTags({ a: 1 }).error && !!T.readTags(5).error);
ok('prototype names are not tags', !!T.readTags(['constructor']).error && !!T.readTags(['__proto__']).error);
ok('too many refused', !!T.readTags(new Array(21).fill('madd')).error);
ok('labels', T.tagLabels('madd,ghunnah').join() === 'Madd (lengthening),Ghunnah' && T.tagLabels('zzz,madd').length === 1);

// ---- schedule rules
const svc = require(S + 'services/quranDigest.js');
ok('weekday of a date', svc.weekdayOf('2026-12-24') === 4 && svc.weekdayOf('2026-12-27') === 0);
const cfg = { enabled: true, weekday: 4, hour: 17, lastRunKey: null };
ok('due on the day after the hour (school time)', svc.isDue(cfg, NOW));
ok('not due before the hour', !svc.isDue(cfg, new Date('2026-12-24T15:30:00Z')));
ok('not due on another weekday', !svc.isDue({ ...cfg, weekday: 5 }, NOW));
ok('not due twice on one date', !svc.isDue({ ...cfg, lastRunKey: '2026-12-24' }, NOW));
ok('due again next week', svc.isDue({ ...cfg, lastRunKey: '2026-12-17' }, NOW));
ok('not due when switched off', !svc.isDue({ ...cfg, enabled: false }, NOW) && !svc.isDue(null, NOW));
ok('schedule checks', svc.readSchedule({ weekday: 7 }).error && svc.readSchedule({ hour: 24 }).error && svc.readSchedule({ hour: 1.5 }).error && svc.readSchedule({ enabled: 'yes' }).error && svc.readSchedule({ enabled: true, weekday: 0, hour: 0 }).value.weekday === 0);

// ---- workload maths
const WL = require(S + 'routes/quran-workload.js').helpers;
const w = WL.buildWorkload({
  teachers: [{ id: 10, firstName: 'Umar', lastName: 'Ishaq' }, { id: 11, firstName: 'Sani', lastName: 'B' }, { id: 12, firstName: 'Lawal', lastName: 'C' }],
  classes: [{ id: 1, name: 'Hifz', arm: 'A', classTeacherId: 10 }, { id: 2, name: 'Tilawa', arm: null, classTeacherId: null }, { id: 3, name: 'Tajweed', arm: 'B', classTeacherId: 11 }],
  studentCounts: new Map([[1, 12], [2, 5], [3, 20]]),
  records: [{ teacherId: 10, date: at(1) }, { teacherId: 10, date: at(1) }, { teacherId: 10, date: at(2) }, { teacherId: 10, date: at(10) }],
  attendance: [{ markedById: 10, date: at(1) }],
  pending: [{ classId: 1, createdAt: at(5) }, { classId: 1, createdAt: at(1) }, { classId: 3, createdAt: at(1) }],
  reviewed: [{ reviewedById: 10, createdAt: at(3), reviewedAt: new Date(at(3).getTime() + 2 * 3600000) }, { reviewedById: 10, createdAt: at(2), reviewedAt: new Date(at(2).getTime() + 6 * 3600000) }],
  now: NOW
});
const r10 = w.teachers.find(t => t.id === 10), r11 = w.teachers.find(t => t.id === 11), r12 = w.teachers.find(t => t.id === 12);
ok('sorted by number of students', w.teachers[0].id === 11 && w.teachers[1].id === 10);
ok('teacher 10 counts', r10.students === 12 && r10.entriesWeek === 3 && r10.sheetDaysWeek === 2 && r10.attendanceDaysWeek === 1 && r10.pendingRecitations === 2 && r10.oldestPendingDays === 5, JSON.stringify(r10));
ok('turnaround is the median in hours', r10.reviewedMonth === 2 && r10.medianReviewHours === 4);
ok('flags for a waiting recitation over 3 days', r10.flags.includes('Recitation waiting over 3 days') && !r10.flags.includes('No entries this week'));
ok('teacher 11 has no entries or attendance', r11.flags.includes('No entries this week') && r11.flags.includes('No attendance this week') && r11.pendingRecitations === 1);
ok('a teacher with no halaqah is flagged', r12.flags.join() === 'No halaqah assigned' && r12.students === 0);
ok('halaqahs with no teacher are listed', w.unassigned.length === 1 && w.unassigned[0].name === 'Tilawa' && w.unassigned[0].students === 5);
ok('totals', w.totals.teachers === 3 && w.totals.students === 32 && w.totals.averageLoad === 16);

// ---- routes and sender with a mocked database
const classes = [{ id: 1, schoolId: 1, classTeacherId: 10, name: 'Hifz', arm: 'A', isActive: true }, { id: 2, schoolId: 1, classTeacherId: null, name: 'Tilawa', arm: null, isActive: true }, { id: 3, schoolId: 1, classTeacherId: 11, name: 'Tajweed', arm: 'B', isActive: true }];
const students = [
  { id: 101, schoolId: 1, classId: 1, status: 'active', admissionNumber: 'A1', user: { firstName: 'Zaid', lastName: 'A' }, parent: { userId: 501 } },
  { id: 102, schoolId: 1, classId: 1, status: 'active', admissionNumber: 'A2', user: { firstName: 'Aisha', lastName: 'B' }, parent: null },
  { id: 301, schoolId: 1, classId: 3, status: 'active', admissionNumber: 'C1', user: { firstName: 'Omar', lastName: 'C' }, parent: { userId: 502 } }];
const records = [
  { id: 1, schoolId: 1, studentId: 101, teacherId: 10, type: 'sabaq', date: at(2), surahNumber: 2, ayahStart: 1, ayahEnd: 5, juz: 1, status: 'Good', tajweedTags: 'madd,ghunnah' },
  { id: 2, schoolId: 1, studentId: 101, teacherId: 10, type: 'sabqi', date: at(1), surahNumber: 1, ayahStart: 1, ayahEnd: 7, juz: 1, status: 'Excellent', tajweedTags: 'madd' }];
const entries = []; let eid = 1; let failCreate = false;
const configs = [];
const inSet = (v, w) => w && typeof w === 'object' && 'in' in w ? w.in.includes(v) : w === undefined || v === w;
const db = { log: [] };
Object.assign(prisma, {
  school: { findUnique: async () => ({ name: 'Al-Huda', quranModule: null }), findFirst: async () => ({ id: 1, quranModule: null }) },
  class: { findMany: async ({ where }) => classes.filter(c => c.schoolId === where.schoolId && (where.isActive === undefined || c.isActive === where.isActive)), findFirst: async ({ where }) => classes.find(c => c.id === where.id && c.schoolId === where.schoolId) || null },
  teacherAssignment: { findFirst: async () => null }, department: { findFirst: async () => null },
  subject: { findFirst: async () => null },
  user: { findMany: async () => [{ id: 10, firstName: 'Umar', lastName: 'Ishaq' }, { id: 11, firstName: 'Sani', lastName: 'B' }] },
  student: {
    findFirst: async ({ where }) => students.find(s => s.id === where.id && s.schoolId === where.schoolId) || null,
    findMany: async ({ where }) => students.filter(s => s.schoolId === where.schoolId && inSet(s.id, where.id) && (where.classId === undefined || s.classId === where.classId) && (!where.status || s.status === where.status)
      && (!where.parent || (s.parent && s.parent.userId === where.parent.userId)) && (where.userId === undefined || s.userId === where.userId)),
    groupBy: async () => [{ classId: 1, _count: { _all: 2 } }, { classId: 3, _count: { _all: 1 } }]
  },
  quranRecord: {
    findMany: async ({ where }) => records.filter(r => r.schoolId === where.schoolId && inSet(r.studentId, where.studentId) && (!where.date || !where.date.gte || r.date >= where.date.gte)),
    groupBy: async () => [],
    createMany: async ({ data }) => { db.log.push(['createMany', data]); return { count: data.length }; },
    create: async ({ data }) => { db.log.push(['create', data]); return { id: 90, ...data }; },
    deleteMany: async () => ({ count: 0 })
  },
  quranHomework: { findMany: async () => [] },
  quranAttendance: { findMany: async () => [{ markedById: 10, date: at(1) }] },
  quranSubmission: { findMany: async ({ where }) => (where.status === 'pending' ? [{ classId: 1, createdAt: at(4) }] : []) },
  quranDigestConfig: {
    findUnique: async ({ where }) => configs.find(c => c.schoolId === where.schoolId) || null,
    findMany: async () => configs.filter(c => c.enabled).map(c => ({ ...c })),
    upsert: async ({ where, create, update }) => { let c = configs.find(x => x.schoolId === where.schoolId); if (c) Object.assign(c, update); else { c = { id: configs.length + 1, enabled: false, weekday: 4, hour: 17, lastRunKey: null, ...create }; configs.push(c); } return c; },
    updateMany: async ({ where, data }) => { const c = configs.find(x => x.id === where.id && (x.lastRunKey === null || x.lastRunKey !== where.OR[1].lastRunKey.not)); if (!c) return { count: 0 }; Object.assign(c, data); return { count: 1 }; },
    update: async ({ where, data }) => Object.assign(configs.find(c => c.id === where.id), data)
  },
  quranDigestEntry: {
    findMany: async ({ where }) => entries.filter(e => e.schoolId === where.schoolId && inSet(e.studentId, where.studentId) && (!where.weekKey || e.weekKey === where.weekKey)).sort((a, b) => (a.weekKey < b.weekKey ? 1 : -1)),
    create: async ({ data }) => {
      if (failCreate) throw new Error('boom');
      if (entries.some(e => e.studentId === data.studentId && e.weekKey === data.weekKey)) { const e = new Error('dup'); e.code = 'P2002'; throw e; }
      const row = { id: eid++, createdAt: NOW, ...data }; entries.push(row); return row;
    }
  },
  $transaction: async ops => Promise.all(ops)
});
const router = require(S + 'routes/quran-tracker.js');
const fam = require(S + 'routes/quran-family.js').helpers;

(async () => {
  // message content
  const top = fam.topTajweed([{ tajweedTags: 'madd,ghunnah' }, { tajweedTags: 'madd' }, { tajweedTags: '' }, {}, { tajweedTags: 'bogus,izhar' }]);
  ok('most frequent tajweed notes first', top.join() === 'Madd (lengthening),Ghunnah,Izhar', top.join());
  ok('at most three', fam.topTajweed([{ tajweedTags: 'madd,ghunnah,izhar,ikhfa' }]).length === 3);
  const msg = fam.buildDigestMessage({ schoolName: 'Al-Huda', studentName: 'Zaid', parentName: '', from: at(7), to: NOW, entries: 2, lastLesson: 'Al-Baqarah 1-5', averageStatus: 'Good', overdue: 0, homework: [], tajweed: ['Madd (lengthening)'] });
  ok('digest names tajweed to practise', /Tajweed to practise: Madd \(lengthening\)\./.test(msg));
  ok('digest without tajweed has no such line', !/Tajweed/.test(fam.buildDigestMessage({ schoolName: 'S', studentName: 'Z', parentName: '', from: at(7), to: NOW, entries: 1, lastLesson: null, averageStatus: null, overdue: 0, homework: [] })));

  // sender
  let res = await svc.runDigest(1, { now: NOW });
  ok('entries made for the halaqah that taught this week', res.students === 2 && res.created === 2, JSON.stringify(res));
  ok('no entries for a halaqah with no records this week', !entries.some(e => e.studentId === 301));
  const e101 = entries.find(e => e.studentId === 101), e102 = entries.find(e => e.studentId === 102);
  ok('week key is the school date', e101.weekKey === '2026-12-24' && e101.entries === 2);
  ok('message carries the tajweed notes', /Tajweed to practise: Madd \(lengthening\), Ghunnah\./.test(e101.message), e101.message);
  ok('student with no entry gets an honest message', /No Qur'an entry was recorded this week/.test(e102.message) && !/Tajweed/.test(e102.message));
  ok('push only for a student with a parent account', pushes.length === 1 && pushes[0].uid === 501 && pushes[0].p.url === '/dashboard/quran-weekly' && /Zaid/.test(pushes[0].p.title), JSON.stringify(pushes));
  res = await svc.runDigest(1, { now: NOW });
  ok('running again the same day sends nothing new', res.created === 0 && res.pushed === 0 && entries.length === 2 && pushes.length === 1, JSON.stringify(res));

  // scheduler
  entries.length = 0; pushes.length = 0;
  configs.push({ id: 1, schoolId: 1, enabled: true, weekday: 4, hour: 17, lastRunKey: null });
  let out = await svc.tick(new Date('2026-12-24T15:00:00Z'));
  ok('tick before the hour does nothing', out.length === 0 && entries.length === 0);
  failCreate = true;
  out = await svc.tick(NOW);
  ok('a failed run gives the claim back', out.length === 0 && configs[0].lastRunKey === null);
  failCreate = false;
  out = await svc.tick(NOW);
  ok('tick sends when due', out.length === 1 && out[0].created === 2 && configs[0].lastRunKey === '2026-12-24', JSON.stringify(out));
  out = await svc.tick(NOW);
  ok('tick does not send twice', out.length === 0 && entries.length === 2);
  configs.length = 0;

  // routes
  const app = express(); app.use(express.json()); app.use('/q', router);
  const srv = app.listen(0); const port = srv.address().port;
  const call = (method, url, user, body) => new Promise(r => { const q = http.request({ port, path: '/q' + url, method, headers: { 'content-type': 'application/json', 'x-user': JSON.stringify(user) } }, rs => { let d = ''; rs.on('data', c => d += c); rs.on('end', () => r({ s: rs.statusCode, j: (() => { try { return JSON.parse(d); } catch { return d; } })() })); }); if (body) q.write(JSON.stringify(body)); q.end(); });
  const admin = { id: 1, role: 'admin', schoolId: 1 }, teacher = { id: 10, role: 'teacher', schoolId: 1 };
  let r = await call('GET', '/digest/schedule', teacher); ok('teacher cannot read the schedule', r.s === 403);
  r = await call('GET', '/digest/schedule', { id: 2, role: 'principal', schoolId: 1 }); ok('principal reads defaults', r.s === 200 && r.j.enabled === false && r.j.weekday === 4 && r.j.hour === 17 && r.j.timezone, JSON.stringify(r.j));
  r = await call('PUT', '/digest/schedule', { id: 2, role: 'principal', schoolId: 1 }, { enabled: true }); ok('principal cannot change it', r.s === 403);
  r = await call('PUT', '/digest/schedule', admin, { hour: 30 }); ok('bad hour refused', r.s === 400);
  r = await call('PUT', '/digest/schedule', admin, { enabled: true, weekday: 5, hour: 16 }); ok('admin saves the schedule', r.s === 200 && r.j.enabled && r.j.weekday === 5 && r.j.hour === 16, JSON.stringify(r.j));
  r = await call('GET', '/digest/schedule', admin); ok('schedule persists', r.j.weekday === 5 && r.j.enabled === true);
  r = await call('POST', '/digest/run-now', teacher); ok('teacher cannot send now', r.s === 403);
  r = await call('POST', '/digest/run-now', admin); ok('admin sends now', r.s === 200 && typeof r.j.created === 'number' && typeof r.j.pushed === 'number', JSON.stringify(r.j));
  ok('sending now marks the day as done', /^\d{4}-\d\d-\d\d$/.test(configs[0].lastRunKey));
  entries.length = 0; entries.push({ id: 1, schoolId: 1, studentId: 101, weekKey: '2026-12-24', entries: 2, message: 'hello', createdAt: NOW }, { id: 2, schoolId: 1, studentId: 301, weekKey: '2026-12-24', entries: 0, message: 'other child', createdAt: NOW });
  r = await call('GET', '/digest/mine', { id: 501, role: 'parent', schoolId: 1 });
  ok('a parent reads only their own child', r.s === 200 && r.j.length === 1 && r.j[0].studentId === 101 && r.j[0].studentName === 'Zaid A', JSON.stringify(r.j));
  r = await call('GET', '/digest/mine', { id: 999, role: 'parent', schoolId: 1 }); ok('a parent with no child gets an empty list', r.s === 200 && r.j.length === 0);
  r = await call('GET', '/digest/mine', teacher); ok('teachers use the digest page, not this one', r.s === 403);

  r = await call('GET', '/workload', teacher); ok('teacher cannot see workload', r.s === 403);
  r = await call('GET', '/workload', { id: 5, role: 'parent', schoolId: 1 }); ok('parent cannot see workload', r.s === 403);
  r = await call('GET', '/workload', admin);
  ok('admin sees workload', r.s === 200 && r.j.teachers.length === 2 && r.j.teachers.find(t => t.id === 10).students === 2 && r.j.unassigned[0].name === 'Tilawa', JSON.stringify(r.j).slice(0, 300));
  r = await call('GET', '/workload', { id: 3, role: 'sub_admin', schoolId: 1 }); ok('sub_admin sees workload', r.s === 200);

  // tags on daily records
  db.log.length = 0;
  const part = extra => ({ surahNumber: 2, ayahStart: 1, ayahEnd: 5, status: 'Good', ...extra });
  r = await call('POST', '/records/sheet', teacher, { classId: 1, date: '2026-12-01', rows: [{ studentId: 101, sabaq: part({ tajweedTags: ['ghunnah', 'madd'] }), sabqi: part({}) }] });
  const made = (db.log.find(l => l[0] === 'createMany') || [0, []])[1];
  ok('sheet saves tags in a fixed order', r.s === 201 && made[0].tajweedTags === 'madd,ghunnah' && made[1].tajweedTags === '', JSON.stringify(made.map(m => m.tajweedTags)));
  r = await call('POST', '/records/sheet', teacher, { classId: 1, date: '2026-12-01', rows: [{ studentId: 101, sabaq: part({ tajweedTags: ['nonsense'] }) }] });
  ok('sheet refuses an unknown tag', r.s === 400 && /Unknown tajweed note/.test(r.j.error), JSON.stringify(r.j));
  db.log.length = 0;
  r = await call('POST', '/records', teacher, { studentId: 101, date: '2026-12-01', type: 'sabaq', status: 'Good', surahNumber: 2, ayahStart: 1, ayahEnd: 5, tajweedTags: ['qalqalah'] });
  ok('single record saves tags', r.s === 201 && db.log.find(l => l[0] === 'create')[1].tajweedTags === 'qalqalah', JSON.stringify(r.j));
  r = await call('POST', '/records', teacher, { studentId: 101, date: '2026-12-01', type: 'sabaq', status: 'Good', tajweedTags: 'bogus' });
  ok('single record refuses an unknown tag', r.s === 400);

  srv.close();
  console.log(fail ? `${fail} FAILED, ${pass} passed` : `ALL PASSED (${pass} checks)`);
  process.exit(fail ? 1 : 0);
})();
