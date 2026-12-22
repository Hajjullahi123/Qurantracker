// Preview accounts inside the public demo school, so the platform owner can open the student, teacher and parent views
// and check them with the Qur'an module on, off, automatic or Qur'an-only. The accounts get a random password nobody knows:
// they are reached only through the super-admin "log in as" button, never by typing a password.
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const Q = require('./quranData');

const DEMO_SLUG = 'demo';
const NAMES = { teacher: 'demo_teacher', parent: 'demo_parent', student: 'demo_preview_student', admin: 'demo_admin' };
const ORDER = ['admin', 'teacher', 'parent', 'student'];
const DAY = 24 * 3600 * 1000;

const findDemoSchool = prisma => prisma.school.findUnique({
  where: { slug: DEMO_SLUG }, select: { id: true, name: true, slug: true, quranModule: true, quranOnly: true }
});

async function listAccounts(prisma, schoolId) {
  const users = await prisma.user.findMany({
    where: { schoolId, username: { in: Object.values(NAMES) } },
    select: { id: true, username: true, role: true, firstName: true, lastName: true }
  });
  return ORDER.map(role => users.find(u => u.username === NAMES[role])).filter(Boolean).map(u => ({
    id: u.id, role: u.role, username: u.username, name: `${u.firstName || ''} ${u.lastName || ''}`.trim()
  }));
}

// Sample lessons for the preview student: a juz 30 learner moving backwards through the short surahs.
function sampleRecords(studentId, teacherId, now = new Date()) {
  const plan = [
    [114, 1, 6, 'sabaq', 'Excellent'], [113, 1, 5, 'sabaq', 'Good'], [112, 1, 4, 'sabaq', 'Excellent'], [111, 1, 5, 'sabaq', 'Good'],
    [110, 1, 3, 'sabaq', 'Excellent'], [109, 1, 6, 'sabaq', 'Fair'], [108, 1, 3, 'sabaq', 'Good'], [107, 1, 7, 'sabaq', 'Good'],
    [114, 1, 6, 'manzil', 'Excellent'], [113, 1, 5, 'sabqi', 'Good'], [112, 1, 4, 'sabqi', 'Excellent'], [106, 1, 4, 'sabaq', 'Good']
  ];
  return plan.map(([n, from, to, type, status], i) => {
    const s = Q.surahInfo(n);
    return {
      studentId, teacherId, type, status, surah: s.en, surahNumber: n, ayahStart: from, ayahEnd: to, juz: Q.juzOf(n, from),
      pages: type === 'sabaq' ? 0.5 : null, date: new Date(now.getTime() - (plan.length - i) * 3 * DAY),
      comments: i === 0 ? 'Mashallah, clear recitation.' : null
    };
  });
}

async function ensurePreview(prisma, school, now = new Date()) {
  const schoolId = school.id;
  const unknownHash = () => bcrypt.hash(crypto.randomBytes(24).toString('hex'), 8);
  const mkUser = async (role, first, last) => prisma.user.upsert({
    where: { schoolId_username: { schoolId, username: NAMES[role] } },
    update: { isActive: true },
    create: { schoolId, username: NAMES[role], passwordHash: await unknownHash(), role, firstName: first, lastName: last, isActive: true }
  });

  const teacherUser = await mkUser('teacher', 'Demo', 'Teacher');
  await prisma.teacher.upsert({ where: { userId: teacherUser.id }, update: {}, create: { schoolId, userId: teacherUser.id, staffId: 'DEMO/QT/001', specialization: "Qur'an" } });

  let klass = await prisma.class.findFirst({ where: { schoolId, name: 'Hifz Preview', arm: 'Demo' } });
  if (!klass) klass = await prisma.class.create({ data: { schoolId, name: 'Hifz Preview', arm: 'Demo', classTeacherId: teacherUser.id, isActive: true } });
  else if (klass.classTeacherId !== teacherUser.id) klass = await prisma.class.update({ where: { id: klass.id }, data: { classTeacherId: teacherUser.id } });

  const parentUser = await mkUser('parent', 'Demo', 'Parent');
  const parent = await prisma.parent.upsert({ where: { userId: parentUser.id }, update: {}, create: { schoolId, userId: parentUser.id, phone: '08000000001' } });

  const studentUser = await mkUser('student', 'Demo', 'Learner');
  const student = await prisma.student.upsert({
    where: { schoolId_admissionNumber: { schoolId, admissionNumber: 'DEMO-PREV-1' } },
    update: { classId: klass.id, parentId: parent.id },
    create: { schoolId, userId: studentUser.id, admissionNumber: 'DEMO-PREV-1', classId: klass.id, parentId: parent.id, dateOfBirth: new Date('2012-01-01'), gender: 'Male' }
  });

  let seeded = false;
  if ((await prisma.quranRecord.count({ where: { schoolId, studentId: student.id } })) === 0) {
    await prisma.quranRecord.createMany({ data: sampleRecords(student.id, teacherUser.id, now).map(r => ({ ...r, schoolId })) });
    seeded = true;
  }
  if ((await prisma.quranHomework.count({ where: { schoolId, classId: klass.id } })) === 0) {
    await prisma.quranHomework.create({ data: { schoolId, classId: klass.id, teacherId: teacherUser.id, kind: 'sabaq', surahNumber: 105, ayahStart: 1, ayahEnd: 5, juz: 30, instructions: 'Recite to a parent twice a day', dueDate: new Date(now.getTime() + 3 * DAY) } });
  }
  if ((await prisma.quranAssessment.count({ where: { schoolId, studentId: student.id } })) === 0) {
    await prisma.quranAssessment.create({ data: { schoolId, studentId: student.id, teacherId: teacherUser.id, kind: 'surah_test', date: new Date(now.getTime() - 5 * DAY), surahNumber: 112, score: 18, maxScore: 20, passed: true, remarks: 'Confident and accurate.' } });
  }
  return { seeded, classId: klass.id, studentId: student.id };
}

module.exports = { findDemoSchool, listAccounts, ensurePreview, sampleRecords, NAMES, DEMO_SLUG };
