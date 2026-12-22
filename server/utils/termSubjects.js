/**
 * Which subjects belong on a class report for a given term.
 *
 *  - Current term: the subjects currently assigned to the class. A removed
 *    subject is not listed and does not count towards the average.
 *  - Any other term: the subjects that have scores recorded for that term, so
 *    later changes to the class do not rewrite old reports. Falls back to the
 *    class's current subjects when the term has no scores.
 *
 * studentIds lets a promoted student's old report follow the class recorded on
 * their results instead of the class they are in now.
 */
async function getTermSubjects(prisma, { schoolId, classId, termIds, studentIds = [] }) {
  const current = classId
    ? await prisma.classSubject.findMany({
        where: { classId, schoolId },
        include: { subject: true }
      })
    : [];

  const pastTerms = await prisma.term.findMany({
    where: { id: { in: termIds }, schoolId, isCurrent: false },
    select: { id: true }
  });
  const pastIds = new Set(pastTerms.map(t => t.id));

  const byTerm = new Map();
  for (const termId of termIds) {
    let list = current;

    if (pastIds.has(termId)) {
      const recorded = studentIds.length
        ? await prisma.result.findMany({
            where: { schoolId, termId, studentId: { in: studentIds } },
            select: { classId: true },
            distinct: ['classId']
          })
        : [];
      const classIds = recorded.length ? recorded.map(r => r.classId) : [classId].filter(Boolean);

      const scored = await prisma.result.findMany({
        where: { schoolId, termId, classId: { in: classIds } },
        select: { subjectId: true, subject: true },
        distinct: ['subjectId']
      });
      if (scored.length) {
        list = scored
          .map(r => ({ subjectId: r.subjectId, subject: r.subject }))
          .sort((a, b) => a.subject.name.localeCompare(b.subject.name));
      }
    }

    byTerm.set(termId, list);
  }

  // Every subject that appears in any of the requested terms, without repeats
  const all = new Map();
  byTerm.forEach(list => list.forEach(cs => all.set(cs.subjectId, cs)));

  return { byTerm, all: Array.from(all.values()) };
}

/**
 * One average rule everywhere: total score / number of subjects the class takes
 * that term. A subject with no score counts as zero.
 */
function averageOverSubjects(results, subjects) {
  const ids = new Set(subjects.map(s => s.subjectId));
  const counted = results.filter(r => ids.has(r.subjectId));
  const total = counted.reduce((sum, r) => sum + (r.totalScore || 0), 0);
  return { total, count: counted.length, average: counted.length ? total / ids.size : 0 };
}

module.exports = { getTermSubjects, averageOverSubjects };
