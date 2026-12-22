/**
 * Which class a student was in for a given term.
 *
 * Classes are permanent ("JSS 1 A") and students move between them, but results and result
 * publication belong to the class the student was in at the time. A report for an old term must
 * therefore use that class, not the class the student is in now.
 *
 * Order: the class recorded on the student's own results for that term (most common one),
 * then the class they left when promoted during that term's session, else null (caller keeps
 * the student's current class).
 */
async function reportClassIdFor(prisma, { schoolId, studentId, termId }) {
  const rows = await prisma.result.findMany({
    where: { schoolId, studentId, termId },
    select: { classId: true }
  });
  const counts = new Map();
  for (const r of rows) {
    if (r.classId) counts.set(r.classId, (counts.get(r.classId) || 0) + 1);
  }
  if (counts.size > 0) {
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0][0];
  }

  const term = await prisma.term.findFirst({
    where: { id: termId, schoolId },
    select: { academicSessionId: true }
  });
  if (term) {
    const move = await prisma.promotionHistory.findFirst({
      where: { schoolId, studentId, academicSessionId: term.academicSessionId, fromClassId: { not: null } },
      orderBy: { createdAt: 'asc' },
      select: { fromClassId: true }
    });
    if (move) return move.fromClassId;
  }
  return null;
}

/**
 * Point a loaded student at the class they were in for this term (classId and classModel),
 * so publication checks, ranking, attendance and the class details on the report all agree.
 * Does nothing when the class is unchanged or cannot be worked out.
 */
async function applyReportClass(prisma, student, { schoolId, termId }) {
  if (!student) return student;
  const classId = await reportClassIdFor(prisma, { schoolId, studentId: student.id, termId });
  if (!classId || classId === student.classId) return student;

  const cls = await prisma.class.findFirst({
    where: { id: classId, schoolId },
    include: {
      section: true,
      classTeacher: { select: { firstName: true, middleName: true, lastName: true, signatureUrl: true } }
    }
  });
  if (!cls) return student;

  student.classId = classId;
  student.classModel = cls;
  return student;
}

// Same rule the reports use: the class teacher, or a teacher assigned to a subject of that class
async function teacherCanSeeClass(prisma, teacherId, classId, schoolId) {
  if (!teacherId || !classId) return false;
  const cls = await prisma.class.findFirst({
    where: { id: parseInt(classId), schoolId: parseInt(schoolId) },
    select: { classTeacherId: true }
  });
  if (cls && cls.classTeacherId && parseInt(cls.classTeacherId) === parseInt(teacherId)) return true;
  const assignment = await prisma.teacherAssignment.findFirst({
    where: { teacherId: parseInt(teacherId), schoolId: parseInt(schoolId), classSubject: { classId: parseInt(classId) } }
  });
  return !!assignment;
}

module.exports = { reportClassIdFor, applyReportClass, teacherCanSeeClass };
