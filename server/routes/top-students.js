const express = require('express');
const router = express.Router();
const prisma = require('../db');

// These endpoints are PUBLIC (they feed the school's landing page), so they return only what the page shows.
// Never add identifiers that can be used to sign in (admission number, email, phone) to this output.
const MAX_LIMIT = 12;
const CACHE_MS = 60 * 1000;
const cache = new Map();

// Helper: check if results are published for a class in a given term
async function isPublished(schoolId, classId, termId, classItem) {
  const publication = await prisma.resultPublication.findUnique({
    where: { schoolId_classId_termId: { schoolId, classId, termId } }
  });
  return !!publication?.isPublished;
}

// Helper: get top student for a given class + term + session
async function getTopStudentForClass(schoolId, classItem, termId, sessionId) {
  const students = await prisma.student.findMany({
    where: { classId: classItem.id, schoolId, user: { isActive: true, schoolId } },
    include: {
      user: { select: { firstName: true, middleName: true, lastName: true, photoUrl: true } },
      classModel: true,
      results: {
        where: { termId, academicSessionId: sessionId, schoolId },
        include: { subject: true }
      }
    }
  });

  // Fetch valid subject IDs for this class
  const classSubjects = await prisma.classSubject.findMany({
    where: { classId: classItem.id, schoolId },
    select: { subjectId: true }
  });
  const validSubjectIds = new Set(classSubjects.map(cs => cs.subjectId));

  const withAverages = students
    .map(s => {
      // Filter results to only include current class subjects
      const filteredResults = s.results.filter(r => validSubjectIds.has(r.subjectId));
      if (filteredResults.length === 0) return null;
      const total = filteredResults.reduce((sum, r) => sum + r.totalScore, 0);
      const divisor = Math.max(classSubjects.length, 1);
      return { ...s, results: filteredResults, average: total / divisor };
    })
    .filter(Boolean);

  if (withAverages.length === 0) return null;

  withAverages.sort((a, b) => b.average - a.average);
  const top = withAverages[0];

  const bestSubjects = top.results
    .slice().sort((a, b) => b.totalScore - a.totalScore)
    .slice(0, 3)
    .map(r => r.subject?.name)
    .filter(Boolean);

  let achievement = 'Top Performer';
  if (top.average >= 90) achievement = 'Outstanding Excellence';
  else if (top.average >= 85) achievement = 'Excellent Performance';
  else if (top.average >= 80) achievement = 'Very Good Performance';

  return {
    id: top.id,
    name: top.user ? [top.user.firstName, top.user.middleName || top.middleName, top.user.lastName].filter(Boolean).join(' ') : (top.name || top.admissionNumber || 'Student'),
    class: `${classItem.name}${classItem.arm ? ' ' + classItem.arm : ''}`,
    average: top.average.toFixed(1) + '%',
    averageNumeric: top.average,
    position: '1st',
    subjects: bestSubjects.join(', ') || 'Multiple Subjects',
    photo: top.user?.photoUrl || top.photoUrl || null,
    achievement
  };
}

// GET /top-students/top-students
// Returns top student per class — current term if published, fallbacks to latest published prior term.
router.get('/top-students', async (req, res) => {
  try {
    const finalSchoolId = parseInt(req.query.schoolId, 10);
    if (!Number.isInteger(finalSchoolId) || finalSchoolId < 1) return res.status(400).json({ error: 'School ID is required' });
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 6, 1), MAX_LIMIT);

    // The school can switch this off in Settings. Checked before the cache so the change is immediate,
    // and the names and photos are not sent at all (hiding them only on the page would still leave the data public).
    const school = await prisma.school.findUnique({ where: { id: finalSchoolId }, select: { showTopStudents: true } });
    if (!school || school.showTopStudents === false) return res.json([]);

    // Ranking every class is expensive and this route is public: serve a short-lived copy.
    const cacheKey = `${finalSchoolId}:${limit}`;
    const hit = cache.get(cacheKey);
    if (hit && Date.now() - hit.at < CACHE_MS) return res.json(hit.data);

    // Find current term
    const currentTerm = await prisma.term.findFirst({
      where: { isCurrent: true, schoolId: finalSchoolId }
    });

    // All terms ordered newest first for fallback lookup
    const allTerms = await prisma.term.findMany({
      where: { schoolId: finalSchoolId },
      orderBy: [{ academicSession: { startDate: 'desc' } }, { startDate: 'desc' }],
      include: { academicSession: true }
    });

    // Get all active classes
    const classes = await prisma.class.findMany({
      where: { schoolId: finalSchoolId, isActive: true },
      orderBy: { name: 'asc' }
    });

    const topStudents = [];

    for (const classItem of classes) {
      let found = false;

      // 1. Try current term (if published)
      if (currentTerm) {
        const published = await isPublished(finalSchoolId, classItem.id, currentTerm.id, classItem);
        if (published) {
          const entry = await getTopStudentForClass(
            finalSchoolId, classItem, currentTerm.id, currentTerm.academicSessionId
          );
          if (entry) { topStudents.push(entry); found = true; }
        }
      }

      // 2. Fallback: walk back through prior terms
      if (!found) {
        for (const term of allTerms) {
          if (currentTerm && term.id === currentTerm.id) continue; // skip current
          const published = await isPublished(finalSchoolId, classItem.id, term.id, classItem);
          if (published) {
            const entry = await getTopStudentForClass(
              finalSchoolId, classItem, term.id, term.academicSessionId
            );
            if (entry) {
              topStudents.push({
                ...entry,
                isFallback: true,
                fallbackTerm: `${term.name} (${term.academicSession?.name || ''})`
              });
              found = true;
              break;
            }
          }
        }
      }
      // 3. Nothing found for this class — skip entirely (no fake data)
    }

    topStudents.sort((a, b) => b.averageNumeric - a.averageNumeric);
    const result = topStudents.slice(0, limit);
    cache.set(cacheKey, { at: Date.now(), data: result });
    res.json(result);
  } catch (error) {
    console.error('Error fetching top students:', error);
    res.status(500).json({ error: error.message });
  }
});

// The old public /top-performers route was removed: nothing used it, it ranked every pupil in the school on each
// request, and it returned admission numbers. Use the authenticated analytics routes for full rankings.

module.exports = router;
module.exports.resetCache = () => cache.clear();
