/**
 * Score entry rules. Teachers may only change scores for a subject they are
 * assigned to, in the class they are assigned it. Being the form (class) teacher
 * gives no extra rights. Other roles allowed by the route are not restricted.
 */
const NOT_ASSIGNED = 'You are not assigned to this subject in this class';
const NOT_IN_CLASS = 'This student\'s score does not belong to your class';
const NOT_VALID = 'The class, subject, term or session is not valid for this school';

async function canEnterScores(prisma, req, { classId, subjectId, termId }) {
  if (req.user.role !== 'teacher') return true;
  const ids = [classId, subjectId, termId].map(v => parseInt(v));
  if (ids.some(Number.isNaN)) return false;
  const assignment = await prisma.teacherAssignment.findFirst({
    where: {
      schoolId: req.schoolId,
      teacherId: req.user.id,
      OR: [{ termId: ids[2] }, { termId: null }],
      classSubject: { classId: ids[0], subjectId: ids[1] }
    },
    select: { id: true }
  });
  return Boolean(assignment);
}

// Stops a teacher from reaching another class's student through their own class
// The class, subject, term and session named in a request must exist in this school, and the term must belong to the session.
// This applies to every role, so a request cannot file scores under another school's records or a mismatched term.
async function scoreContextOk(prisma, req, { classId, subjectId, termId, academicSessionId }) {
  const ids = [classId, subjectId, termId].map(v => parseInt(v, 10));
  if (ids.some(Number.isNaN)) return false;
  const termWhere = { id: ids[2], schoolId: req.schoolId };
  if (academicSessionId !== undefined) {
    const sessionId = parseInt(academicSessionId, 10);
    if (Number.isNaN(sessionId)) return false;
    termWhere.academicSessionId = sessionId;
  }
  const [cls, subject, term] = await Promise.all([
    prisma.class.findFirst({ where: { id: ids[0], schoolId: req.schoolId }, select: { id: true } }),
    prisma.subject.findFirst({ where: { id: ids[1], schoolId: req.schoolId }, select: { id: true } }),
    prisma.term.findFirst({ where: termWhere, select: { id: true } })
  ]);
  return Boolean(cls && subject && term);
}

// For the entry screens used by admin, principal and examination officer: the student must be in this school
// and in the class named (or already hold a score row in that class for the term, e.g. after a promotion).
async function studentFitsClass(prisma, req, { studentId, classId, subjectId, termId, academicSessionId }) {
  const sid = parseInt(studentId, 10);
  const cid = parseInt(classId, 10);
  if (Number.isNaN(sid) || Number.isNaN(cid)) return false;
  const student = await prisma.student.findFirst({ where: { id: sid, schoolId: req.schoolId }, select: { classId: true } });
  if (!student) return false;
  if (student.classId === cid) return true;
  const earlier = await prisma.result.findFirst({
    where: {
      schoolId: req.schoolId, studentId: sid, classId: cid,
      subjectId: parseInt(subjectId, 10), termId: parseInt(termId, 10), academicSessionId: parseInt(academicSessionId, 10)
    },
    select: { id: true }
  });
  return Boolean(earlier);
}

async function ownsScoreRow(prisma, req, { studentId, classId, subjectId, termId, academicSessionId }) {
  if (req.user.role !== 'teacher') return true;
  const student = await prisma.student.findFirst({
    where: { id: parseInt(studentId) || -1, schoolId: req.schoolId },
    select: { classId: true }
  });
  if (!student) return false;
  const existing = await prisma.result.findFirst({
    where: {
      schoolId: req.schoolId,
      studentId: parseInt(studentId),
      subjectId: parseInt(subjectId),
      termId: parseInt(termId),
      academicSessionId: parseInt(academicSessionId)
    },
    select: { classId: true }
  });
  if (existing && existing.classId === parseInt(classId)) return true;
  if (student.classId !== parseInt(classId)) return false;
  if (!existing) return true;
  // Student moved class: the new class's teacher may edit the current term only
  const term = await prisma.term.findFirst({
    where: { id: parseInt(termId), schoolId: req.schoolId },
    select: { isCurrent: true }
  });
  return Boolean(term?.isCurrent);
}

module.exports = { NOT_ASSIGNED, NOT_IN_CLASS, NOT_VALID, canEnterScores, ownsScoreRow, scoreContextOk, studentFitsClass };
