const D = require('../utils/demoPreview.js');
const Q = require('../utils/quranData.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
// tiny in-memory prisma
let id = 100; const t = { user: [], teacher: [], class: [], parent: [], student: [], quranRecord: [], quranHomework: [], quranAssessment: [] };
const match = (r, w) => Object.entries(w).every(([k, v]) => (v && typeof v === 'object' && 'in' in v) ? v.in.includes(r[k]) : r[k] === v);
const prisma = {
  school: { findUnique: async ({ where }) => where.slug === 'demo' ? { id: 1, name: 'Demo', slug: 'demo', quranModule: null, quranOnly: false } : null },
  user: {
    findMany: async ({ where }) => t.user.filter(u => u.schoolId === where.schoolId && where.username.in.includes(u.username)),
    upsert: async ({ where, update, create }) => { const k = where.schoolId_username; let u = t.user.find(x => x.schoolId === k.schoolId && x.username === k.username); if (u) Object.assign(u, update); else { u = { id: ++id, ...create }; t.user.push(u); } return u; }
  },
  teacher: { upsert: async ({ where, update, create }) => { let x = t.teacher.find(r => r.userId === where.userId); if (!x) { x = { id: ++id, ...create }; t.teacher.push(x); } return x; } },
  class: {
    findFirst: async ({ where }) => t.class.find(r => match(r, where)) || null,
    create: async ({ data }) => { const x = { id: ++id, ...data }; t.class.push(x); return x; },
    update: async ({ where, data }) => Object.assign(t.class.find(r => r.id === where.id), data)
  },
  parent: { upsert: async ({ where, create }) => { let x = t.parent.find(r => r.userId === where.userId); if (!x) { x = { id: ++id, ...create }; t.parent.push(x); } return x; } },
  student: { upsert: async ({ where, update, create }) => { const k = where.schoolId_admissionNumber; let x = t.student.find(r => r.schoolId === k.schoolId && r.admissionNumber === k.admissionNumber); if (x) Object.assign(x, update); else { x = { id: ++id, ...create }; t.student.push(x); } return x; } },
  quranRecord: { count: async ({ where }) => t.quranRecord.filter(r => match(r, where)).length, createMany: async ({ data }) => { data.forEach(d => t.quranRecord.push({ id: ++id, ...d })); } },
  quranHomework: { count: async ({ where }) => t.quranHomework.filter(r => match(r, where)).length, create: async ({ data }) => { t.quranHomework.push({ id: ++id, ...data }); } },
  quranAssessment: { count: async ({ where }) => t.quranAssessment.filter(r => match(r, where)).length, create: async ({ data }) => { t.quranAssessment.push({ id: ++id, ...data }); } }
};
(async () => {
  const school = await D.findDemoSchool(prisma); ok(school && school.id === 1, 'finds demo school');
  ok((await D.listAccounts(prisma, 1)).length === 0, 'no accounts yet');
  // existing demo admin
  t.user.push({ id: 5, schoolId: 1, username: 'demo_admin', role: 'admin', firstName: 'Demo', lastName: 'Administrator' });
  const r1 = await D.ensurePreview(prisma, school);
  ok(r1.seeded, 'first run seeds');
  let acc = await D.listAccounts(prisma, 1);
  ok(acc.map(a => a.role).join() === 'admin,teacher,parent,student', 'accounts ordered ' + acc.map(a => a.role));
  const teacher = t.user.find(u => u.username === 'demo_teacher'), student = t.student[0], klass = t.class[0], parent = t.parent[0];
  ok(klass.classTeacherId === teacher.id, 'teacher is class teacher');
  ok(student.classId === klass.id && student.parentId === parent.id, 'student in class, linked to parent');
  ok(t.quranRecord.length === 12 && t.quranRecord.every(r => r.schoolId === 1 && r.studentId === student.id && r.teacherId === teacher.id), 'records');
  ok(t.quranRecord.every(r => { const s = Q.surahInfo(r.surahNumber); return r.ayahStart >= 1 && r.ayahEnd <= s.ayahs && r.juz === 30; }), 'ranges valid, juz 30');
  ok(t.quranRecord.some(r => r.type === 'manzil') && t.quranRecord.some(r => r.type === 'sabqi'), 'mixed types');
  ok(t.quranHomework.length === 1 && t.quranAssessment.length === 1, 'homework and assessment');
  ok(t.user.filter(u => u.username !== 'demo_admin').every(u => u.passwordHash && u.passwordHash.startsWith('$2')), 'unknown bcrypt password');
  const h = t.user.filter(u => u.username !== 'demo_admin').map(u => u.passwordHash); ok(new Set(h).size === 3, 'distinct random hashes');
  // idempotent
  const r2 = await D.ensurePreview(prisma, school);
  ok(!r2.seeded && t.user.length === 4 && t.class.length === 1 && t.student.length === 1 && t.quranRecord.length === 12 && t.quranHomework.length === 1 && t.quranAssessment.length === 1, 'repeat adds nothing');
  // repair: class teacher changed
  klass.classTeacherId = 999; await D.ensurePreview(prisma, school); ok(klass.classTeacherId === teacher.id, 'repairs class teacher');
  // no demo school
  const none = { school: { findUnique: async () => null } }; ok((await D.findDemoSchool(none)) === null, 'no demo school');
  console.log(fail ? fail + ' FAILED' : 'ALL PASSED', pass);
})();
