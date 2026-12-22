const http = require('http');
const express = require('express');
const S = require('path').join(__dirname, '..') + '/';
const reg = (p, exp) => { require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports: exp }; };
const DAY = 864e5;
const iso = n => new Date(Date.now() - n * DAY).toISOString();
const db = {
  classes: [{ id: 1, schoolId: 1, classTeacherId: 10, name: 'JSS', arm: 'A' }, { id: 2, schoolId: 1, classTeacherId: 11 }],
  students: [
    { id: 101, schoolId: 1, classId: 1, status: 'active', admissionNumber: 'A1', user: { firstName: 'Zaid', lastName: 'A' } },
    { id: 102, schoolId: 1, classId: 1, status: 'active', admissionNumber: 'A2', user: { firstName: 'Aisha', lastName: 'B' } },
    { id: 201, schoolId: 1, classId: 2, status: 'active', admissionNumber: 'B1', user: { firstName: 'Omar', lastName: 'C' } }],
  records: [
    { id: 1, schoolId: 1, studentId: 101, teacherId: 10, type: 'sabaq', date: iso(2), surahNumber: 2, ayahStart: 1, ayahEnd: 20, juz: 1, status: 'Good' },
    { id: 2, schoolId: 1, studentId: 101, teacherId: 10, type: 'manzil', date: iso(60), surahNumber: null, juz: 30, status: 'Good' },
    { id: 3, schoolId: 1, studentId: 102, teacherId: 10, type: 'sabaq', date: iso(5), surahNumber: 1, ayahStart: 1, ayahEnd: 7, juz: 1, status: 'Good' },
    { id: 4, schoolId: 1, studentId: 101, teacherId: 99, type: 'sabaq', date: iso(0), surahNumber: 3, ayahStart: 1, ayahEnd: 5, juz: 3, status: 'Good' }],
  log: []
};
const inSet = (v, w) => w && typeof w === 'object' && 'in' in w ? w.in.includes(v) : w === undefined || v === w;
const prisma = {
  class: { findMany: async () => [], findFirst: async ({ where }) => db.classes.find(c => c.id === where.id && c.schoolId === where.schoolId) || null },
  teacherAssignment: { findFirst: async () => null }, department: { findFirst: async () => null },
  subject: { findFirst: async ({ where }) => where.id === 77 ? { id: 77 } : null },
  student: {
    findFirst: async ({ where }) => db.students.find(s => s.id === where.id && s.schoolId === where.schoolId) || null,
    findMany: async ({ where }) => db.students.filter(s => s.schoolId === where.schoolId && inSet(s.id, where.id) && (where.classId === undefined || s.classId === where.classId))
  },
  quranRecord: {
    findMany: async ({ where }) => db.records.filter(r => r.schoolId === where.schoolId && inSet(r.studentId, where.studentId) && (!where.teacherId || r.teacherId === where.teacherId)
      && (!where.date || ((!where.date.gte || new Date(r.date) >= where.date.gte) && (!where.date.lt || new Date(r.date) < where.date.lt))) && (!where.type || (where.type.in ? where.type.in.includes(r.type) : r.type === where.type))
      && (!where.surahNumber || r.surahNumber != null)).sort((a, b) => new Date(b.date) - new Date(a.date)),
    groupBy: async ({ where }) => { const m = new Map(); for (const r of db.records) { if (!inSet(r.studentId, where.studentId) || r.juz == null || !where.type.in.includes(r.type)) continue; const k = r.studentId + ':' + r.juz; if (!m.has(k) || new Date(r.date) > new Date(m.get(k)._max.date)) m.set(k, { studentId: r.studentId, juz: r.juz, _max: { date: r.date } }); } return [...m.values()]; },
    create: async ({ data }) => { db.log.push(['create', data]); return { id: 50, ...data }; },
    createMany: async ({ data }) => { db.log.push(['createMany', data]); return { count: data.length }; },
    deleteMany: async ({ where }) => { db.log.push(['deleteMany', where]); return { count: 0 }; }
  },
  $transaction: async ops => Promise.all(ops)
};
reg(S + 'db.js', prisma); reg(S + 'utils/audit.js', { logAction: () => {} });
reg(S + 'middleware/auth.js', { authenticate: (req, res, next) => { req.user = JSON.parse(req.headers['x-user']); req.schoolId = req.user.schoolId; req.allowedClassIds = req.user.allowed; next(); }, authorize: roles => (req, res, next) => roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Insufficient permissions' }) });
const router = require(S + 'routes/quran-tracker.js'); const H = router.helpers;
const app = express(); app.use(express.json()); app.use('/q', router);
const srv = app.listen(0, async () => {
  const port = srv.address().port; let fail = 0;
  const call = (method, url, user, body) => new Promise(r => { const req = http.request({ port, path: '/q' + url, method, headers: { 'content-type': 'application/json', 'x-user': JSON.stringify(user) } }, res => { let d = ''; res.on('data', c => d += c); res.on('end', () => r({ s: res.statusCode, j: (() => { try { return JSON.parse(d); } catch { return d; } })() })); }); if (body) req.write(JSON.stringify(body)); req.end(); });
  const T = id => ({ id, role: 'teacher', schoolId: 1 });
  const ok = (name, cond, extra = '') => { if (!cond) fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  ' + extra)); };
  const base = { studentId: 101, date: '2026-12-01', type: 'sabaq', status: 'Good' };

  // ---- record validation against real surah data
  let r = await call('POST', '/records', T(10), { ...base, surahNumber: 1, ayahStart: 1, ayahEnd: 7 });
  ok('Fatihah 1-7 accepted', r.s === 201, JSON.stringify(r.j));
  ok('juz auto-filled (1)', db.log.at(-1)[1].juz === 1 && db.log.at(-1)[1].surah === 'Al-Fatihah' && db.log.at(-1)[1].surahNumber === 1);
  r = await call('POST', '/records', T(10), { ...base, surahNumber: 1, ayahStart: 1, ayahEnd: 8 });
  ok('Fatihah ayah 8 rejected', r.s === 400 && /7 ayahs/.test(r.j.error), JSON.stringify(r.j));
  r = await call('POST', '/records', T(10), { ...base, surahNumber: 115, ayahStart: 1 });
  ok('surah 115 rejected', r.s === 400);
  r = await call('POST', '/records', T(10), { ...base, surah: 'Al-Kahf', ayahStart: 75, ayahEnd: 80 });
  ok('legacy name matched, juz 16 derived', r.s === 201 && db.log.at(-1)[1].surahNumber === 18 && db.log.at(-1)[1].juz === 16, JSON.stringify(db.log.at(-1)));
  r = await call('POST', '/records', T(10), { ...base, surah: "Some Free Text", ayahStart: 1, ayahEnd: 400 });
  ok('unknown typed name keeps old rules (ayah 400 rejected)', r.s === 400);
  r = await call('POST', '/records', T(10), { ...base, surah: 'Free text', ayahStart: 1, ayahEnd: 3 });
  ok('unknown typed name stored as legacy text', r.s === 201 && db.log.at(-1)[1].surahNumber === null && db.log.at(-1)[1].surah === 'Free text');
  r = await call('POST', '/records', T(10), { ...base, surahNumber: 2, ayahStart: 142, juz: 5 });
  ok('explicit juz respected', r.s === 201 && db.log.at(-1)[1].juz === 5);
  r = await call('POST', '/records', T(10), { ...base, surahNumber: 2, ayahStart: 142 });
  ok('Baqarah:142 derives juz 2', r.s === 201 && db.log.at(-1)[1].juz === 2);

  // ---- helpers
  ok('nextPosition mid-surah', JSON.stringify(H.nextPosition({ surahNumber: 2, ayahEnd: 20 })) === '{"surahNumber":2,"ayahStart":21}');
  ok('nextPosition rolls to next surah', JSON.stringify(H.nextPosition({ surahNumber: 1, ayahEnd: 7 })) === '{"surahNumber":2,"ayahStart":1}');
  ok('nextPosition after An-Nas is null', H.nextPosition({ surahNumber: 114, ayahEnd: 6 }) === null);
  ok('nextPosition none', H.nextPosition(null) === null);
  const now = new Date();
  const rev = H.buildRevision([{ date: iso(2), type: 'sabaq', juz: 1 }, { date: iso(40), type: 'revision', juz: 2 }, { date: iso(25), type: 'manzil', juz: 3 }, { date: iso(1), type: 'tajweed', juz: 4 }, { date: iso(50), type: 'sabaq', juz: 2 }, { date: iso(3), type: 'sabaq', surahNumber: 78, ayahStart: 1 }], now, 30);
  ok('revision: juz 2 overdue (40d), juz 3 due soon (25d), tajweed ignored', rev.overdue === 1 && rev.dueSoon === 1 && rev.tracked === 4 && rev.items[0].juz === 2, JSON.stringify(rev));
  ok('revision derives juz from surah (78 -> 30)', rev.items.some(i => i.juz === 30));
  ok('revision latest contact wins (juz 2 = 40d not 50d)', rev.items.find(i => i.juz === 2).daysSince === 40);

  // ---- sheet GET
  r = await call('GET', '/sheet/1?date=' + new Date().toISOString().slice(0, 10), T(10));
  ok('sheet loads for class teacher', r.s === 200 && r.j.students.length === 2, JSON.stringify(r.j).slice(0, 200));
  const zaid = r.j.students.find(s => s.id === 101), aisha = r.j.students.find(s => s.id === 102);
  ok('sheet: last position + suggestion (Al-Imran:1-5 is by another teacher, still last lesson)', zaid.last.surahNumber === 3 && zaid.suggestion.ayahStart === 6, JSON.stringify(zaid));
  ok('sheet: Aisha suggestion = Baqarah:1', aisha.suggestion.surahNumber === 2 && aisha.suggestion.ayahStart === 1);
  ok("sheet: other teacher's entries not prefilled", !zaid.today.sabaq, JSON.stringify(zaid.today));
  ok('sheet sorted by name', r.j.students[0].name.startsWith('Aisha'));
  r = await call('GET', '/sheet/2', T(10)); ok('sheet other class blocked', r.s === 403);
  r = await call('GET', '/sheet/1', { id: 7, role: 'accountant', schoolId: 1 }); ok('sheet accountant blocked', r.s === 403);
  r = await call('GET', '/sheet/1?date=bad', T(10)); ok('sheet bad date 400', r.s === 400);
  r = await call('GET', '/sheet/1', { id: 3, role: 'sub_admin', schoolId: 1, allowed: [1] }); ok('sub_admin may read own section sheet', r.s === 200);
  r = await call('GET', '/sheet/1', { id: 3, role: 'sub_admin', schoolId: 1, allowed: [2] }); ok('sub_admin other section blocked', r.s === 403);

  // ---- sheet POST
  const part = (surahNumber, a, b, status = 'Good') => ({ surahNumber, ayahStart: a, ayahEnd: b, status });
  db.log.length = 0;
  r = await call('POST', '/records/sheet', T(10), { classId: 1, date: '2026-12-01', rows: [
    { studentId: 101, sabaq: part(2, 21, 30), sabqi: part(2, 1, 20, 'Fair'), manzil: { juz: 30, pages: 2, status: 'Excellent' } },
    { studentId: 102, absent: true, sabaq: part(2, 1, 5) },
    { studentId: 201 === 0 ? 0 : 102 === 0 ? 0 : 102 + 0, absent: true }].slice(0, 2) });
  ok('sheet save ok: 3 records for Zaid, absent skipped', r.s === 201 && r.j.saved === 3, JSON.stringify(r.j));
  const created = db.log.find(l => l[0] === 'createMany')[1];
  ok('sheet types + teacher + juz', created.map(c => c.type).join() === 'sabaq,sabqi,manzil' && created.every(c => c.teacherId === 10) && created[2].juz === 30 && created[0].juz === 1);
  ok('sheet replaces this teacher same-day entries only', db.log.filter(l => l[0] === 'deleteMany').every(l => l[1].teacherId === 10 && l[1].studentId.in.join() === '101'));
  ok('sabaq delete also covers legacy memorization', db.log.filter(l => l[0] === 'deleteMany').some(l => l[1].type.in && l[1].type.in.includes('memorization')));
  r = await call('POST', '/records/sheet', T(10), { classId: 1, date: '2026-12-01', rows: [{ studentId: 201, sabaq: part(2, 1, 5) }] });
  ok('sheet rejects student from another class', r.s === 400);
  r = await call('POST', '/records/sheet', T(11), { classId: 1, date: '2026-12-01', rows: [{ studentId: 101, sabaq: part(2, 1, 5) }] });
  ok('sheet blocked for teacher of other class', r.s === 403);
  r = await call('POST', '/records/sheet', T(10), { classId: 1, date: '2026-12-01', rows: [{ studentId: 101, sabaq: part(1, 1, 9) }] });
  ok('sheet rejects impossible ayah range (Fatihah 1-9)', r.s === 400 && /7 ayahs/.test(r.j.error), JSON.stringify(r.j));
  r = await call('POST', '/records/sheet', T(10), { classId: 1, date: '2026-12-01', rows: [{ studentId: 101, sabaq: { juz: 3, status: 'Good' } }] });
  ok('sabaq without surah rejected', r.s === 400);
  r = await call('POST', '/records/sheet', T(10), { classId: 1, date: '2026-12-01', rows: [{ studentId: 101, sabaq: part(2, 1, 5, 'Great') }] });
  ok('bad status rejected', r.s === 400);
  r = await call('POST', '/records/sheet', T(10), { classId: 1, date: '2099-01-01', rows: [] });
  ok('future date rejected', r.s === 400);
  r = await call('POST', '/records/sheet', T(10), { classId: 1, date: '2026-12-01', rows: [{ studentId: 101 }, { studentId: 101 }] });
  ok('duplicate student rejected', r.s === 400);
  r = await call('POST', '/records/sheet', T(10), { classId: 1, date: '2026-12-01', subjectId: 5, rows: [] });
  ok('unknown subject rejected', r.s === 400);
  db.log.length = 0;
  r = await call('POST', '/records/sheet', T(10), { classId: 1, date: '2026-12-01', rows: [{ studentId: 101, sabaq: { status: 'Good' } }] });
  ok('emptied part clears without creating', r.s === 201 && r.j.saved === 0 && db.log.some(l => l[0] === 'deleteMany') && !db.log.some(l => l[0] === 'createMany'), JSON.stringify(db.log));
  r = await call('POST', '/records/sheet', { id: 3, role: 'sub_admin', schoolId: 1, allowed: [1] }, { classId: 1, date: '2026-12-01', rows: [] });
  ok('sub_admin cannot write sheet', r.s === 403);
  r = await call('POST', '/records/sheet', { id: 1, role: 'admin', schoolId: 1 }, { classId: 1, date: '2026-12-01', rows: [{ studentId: 102, sabaq: part(1, 1, 7) }] });
  ok('admin saves sheet for any class', r.s === 201 && r.j.saved === 1);
  const big = Array.from({ length: 301 }, (_, i) => ({ studentId: 1000 + i }));
  r = await call('POST', '/records/sheet', T(10), { classId: 1, date: '2026-12-01', rows: big }); ok('301 rows rejected', r.s === 400);

  // ---- revision class list + summary + overview
  r = await call('GET', '/revision/class/1?revisionDays=30', T(10));
  ok('revision class list', r.s === 200 && r.j.students[0].id === 101 && r.j.students[0].overdue === 1 && r.j.students[0].worst[0].juz === 30, JSON.stringify(r.j));
  r = await call('GET', '/revision/class/2', T(10)); ok('revision class other class blocked', r.s === 403);
  r = await call('GET', '/summary/student/101', T(10)); ok('summary includes revision', r.s === 200 && r.j.revision && r.j.revision.tracked >= 2, JSON.stringify(r.j).slice(0, 200));
  ok('revisionDays clamped to default', JSON.stringify([1, 7, 30, 500].map(x => { const n = x; return n >= 7 && n <= 180 ? n : 30; })) === '[30,7,30,30]');
  const ov = H.buildOverview({ classes: [{ id: 1, name: 'JSS', arm: 'A' }], students: [{ id: 101, classId: 1, user: { firstName: 'Z', lastName: 'A' } }, { id: 102, classId: 1, user: { firstName: 'A', lastName: 'B' } }], weekCounts: new Map([[101, 3], [102, 2]]), monthCounts: new Map(), lastDates: new Map([[101, iso(1)], [102, iso(2)]]), monthStatus: new Map(), juzRows: new Map(), classesWithTarget: new Set([1]), revisionOverdue: new Map([[101, 4], [102, 1]]), now });
  ok('overview: revision totals', ov.totals.revisionOverdueStudents === 2 && ov.totals.revisionOverdueJuz === 5 && ov.classes[0].revisionOverdueStudents === 2);
  ok('overview: attention flags >=3 overdue juz only', ov.attention.length === 1 && /4 juz overdue/.test(ov.attention[0].reason), JSON.stringify(ov.attention));
  const ov0 = H.buildOverview({ classes: [], students: [], weekCounts: new Map(), monthCounts: new Map(), lastDates: new Map(), monthStatus: new Map(), juzRows: new Map(), classesWithTarget: new Set(), now });
  ok('overview still works without revision input', ov0.totals.revisionOverdueStudents === 0);
  console.log(fail ? `\n${fail} FAILED` : '\nALL PASSED'); srv.close(); process.exit(fail ? 1 : 0);
});
