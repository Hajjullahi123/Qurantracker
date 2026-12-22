const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { requireStudentAccess, isStaff } = require('../utils/access');
const { teacherCanSeeClass } = require('../utils/reportClass');
const M = require('../utils/performanceMetrics');

const SCHOOL_ROLES = ['admin', 'sub_admin', 'principal', 'examination_officer', 'superadmin'];
const CLASS_ROLES = [...SCHOOL_ROLES, 'teacher'];
const TREND_TERMS = 5; // the chosen term plus up to four before it

const nameOf = s =>
  [s?.user?.firstName, s?.user?.lastName].filter(Boolean).join(' ') || s?.name || s?.admissionNumber || 'Student';
const classLabel = c => (c ? `${c.name} ${c.arm || ''}`.trim() : 'N/A');
const termLabel = t => `${t.name}${t.academicSession?.name ? ` · ${t.academicSession.name}` : ''}`;
const allowedClasses = req =>
  Array.isArray(req.allowedClassIds) && req.allowedClassIds.length > 0 ? req.allowedClassIds : null;

/** The term asked for, else the current term, else the most recent one. */
async function resolveTerm(schoolId, termId) {
  const include = { academicSession: { select: { name: true } } };
  if (termId) {
    return prisma.term.findFirst({ where: { id: parseInt(termId), schoolId }, include });
  }
  const current = await prisma.term.findFirst({ where: { schoolId, isCurrent: true }, include });
  if (current) return current;
  return prisma.term.findFirst({ where: { schoolId }, orderBy: { startDate: 'desc' }, include });
}

async function termsUpTo(schoolId, term, count = TREND_TERMS) {
  const rows = await prisma.term.findMany({
    where: { schoolId, startDate: { lte: term.startDate } },
    orderBy: { startDate: 'desc' },
    take: count,
    include: { academicSession: { select: { name: true } } }
  });
  // Always put the chosen term first, even if two terms share a start date
  return [term, ...rows.filter(t => t.id !== term.id)].slice(0, count);
}

/**
 * Everything needed to describe one term: score rows, the subjects each class takes,
 * and each student's term average.
 * Current term: subjects the class is assigned now (an unscored subject counts as zero).
 * Past term: subjects that have scores, so later changes to a class do not rewrite history.
 */
async function termSnapshot({ schoolId, term, classIds = null, studentIds = null }) {
  const where = {
    schoolId,
    termId: term.id,
    student: { isDeleted: false, ...(term.isCurrent ? { status: { in: ['active', 'ACTIVE'] } } : {}) }
  };
  if (classIds) where.classId = { in: classIds };
  if (studentIds) where.studentId = { in: studentIds };

  const results = await prisma.result.findMany({
    where,
    select: { studentId: true, classId: true, subjectId: true, totalScore: true, grade: true }
  });

  const classesInUse = [...new Set(results.map(r => r.classId))];
  const subjectsByClass = new Map();
  if (term.isCurrent && classesInUse.length) {
    const assigned = await prisma.classSubject.findMany({
      where: { schoolId, classId: { in: classesInUse } },
      select: { classId: true, subjectId: true }
    });
    assigned.forEach(a => {
      if (!subjectsByClass.has(a.classId)) subjectsByClass.set(a.classId, []);
      subjectsByClass.get(a.classId).push(a.subjectId);
    });
  }
  for (const cid of classesInUse) {
    if (!subjectsByClass.get(cid)?.length) {
      subjectsByClass.set(cid, [...new Set(results.filter(r => r.classId === cid).map(r => r.subjectId))]);
    }
  }

  const averages = M.studentAverages(results, subjectsByClass);
  return { term, results, averages, rows: [...averages.values()] };
}

const groupRows = rows => {
  const m = new Map();
  rows.forEach(r => { if (!m.has(r.classId)) m.set(r.classId, []); m.get(r.classId).push(r); });
  return m;
};

async function attendanceByStatus({ schoolId, term, classIds = null, studentId = null, groupByStudent = false }) {
  const where = { schoolId, termId: term.id, academicSessionId: term.academicSessionId };
  if (classIds) where.classId = { in: classIds };
  if (studentId) where.studentId = studentId;
  return prisma.attendanceRecord.groupBy({
    by: groupByStudent ? ['studentId', 'status'] : ['status'],
    where,
    _count: { _all: true }
  });
}
const toCounts = rows => rows.reduce((acc, r) => { acc[r.status] = (acc[r.status] || 0) + (r._count?._all || 0); return acc; }, {});

/** The student's weakest scored subject, for lists. */
function weakestFor(results, studentId, subjectNames) {
  const own = results.filter(r => r.studentId === studentId);
  if (!own.length) return null;
  const low = own.reduce((a, b) => (b.totalScore < a.totalScore ? b : a));
  return { subject: subjectNames.get(low.subjectId) || 'Subject', score: low.totalScore };
}

// ===================== SCHOOL =====================
router.get('/school', authenticate, authorize(SCHOOL_ROLES), async (req, res) => {
  try {
    const schoolId = parseInt(req.schoolId);
    const term = await resolveTerm(schoolId, req.query.termId);
    if (!term) return res.json({ term: null, message: 'No term has been set up yet.' });

    const scope = allowedClasses(req);
    const terms = await termsUpTo(schoolId, term);
    const snaps = await Promise.all(terms.map(t => termSnapshot({ schoolId, term: t, classIds: scope })));
    const cur = snaps[0];
    const prev = snaps[1] || null;

    const [classes, subjects, attendance] = await Promise.all([
      prisma.class.findMany({ where: { schoolId }, select: { id: true, name: true, arm: true } }),
      prisma.subject.findMany({ where: { schoolId }, select: { id: true, name: true } }),
      attendanceByStatus({ schoolId, term, classIds: scope })
    ]);
    const className = new Map(classes.map(c => [c.id, classLabel(c)]));
    const subjectName = new Map(subjects.map(s => [s.id, s.name]));

    const summary = M.groupSummary(cur.rows, cur.results);
    const prevSummary = prev ? M.groupSummary(prev.rows, prev.results) : null;

    const prevByClass = prev ? groupRows(prev.rows) : new Map();
    const curByClass = groupRows(cur.rows);
    const classTable = M.withPositions([...curByClass.entries()].map(([classId, rows]) => {
      const classResults = cur.results.filter(r => r.classId === classId);
      const s = M.groupSummary(rows, classResults);
      const before = prevByClass.get(classId);
      return {
        classId,
        name: className.get(classId) || 'N/A',
        ...s,
        deltaAverage: before ? M.delta(s.average, M.round1(M.mean(before.map(r => r.average)))) : null
      };
    }), 'average');

    const topIds = M.withPositions(cur.rows).slice(0, 10);
    const riskRows = cur.rows.filter(r => r.average < M.AT_RISK_AVERAGE).sort((a, b) => a.average - b.average).slice(0, 25);
    const peopleIds = [...new Set([...topIds, ...riskRows].map(r => r.studentId))];
    const people = peopleIds.length
      ? await prisma.student.findMany({
          where: { id: { in: peopleIds }, schoolId },
          select: { id: true, name: true, admissionNumber: true, user: { select: { firstName: true, lastName: true } } }
        })
      : [];
    const person = new Map(people.map(p => [p.id, p]));
    const line = r => ({
      studentId: r.studentId,
      name: nameOf(person.get(r.studentId)),
      admissionNumber: person.get(r.studentId)?.admissionNumber || '',
      class: className.get(r.classId) || 'N/A',
      average: M.round1(r.average),
      position: r.position
    });

    res.json({
      term: { id: term.id, name: term.name, session: term.academicSession?.name || '', isCurrent: term.isCurrent },
      thresholds: { passMark: M.PASS_MARK, atRiskBelow: M.AT_RISK_AVERAGE },
      summary: {
        ...summary,
        attendanceRate: M.attendanceRate(toCounts(attendance)),
        deltaAverage: prevSummary ? M.delta(summary.average, prevSummary.average) : null,
        deltaPassRate: prevSummary ? M.delta(summary.passRate, prevSummary.passRate) : null
      },
      trend: snaps.map(s => ({
        termId: s.term.id,
        label: termLabel(s.term),
        average: M.round1(M.mean(s.rows.map(r => r.average))),
        passRate: M.passRate(s.results.map(r => r.totalScore)),
        students: s.rows.length
      })).filter(t => t.students > 0).reverse(),
      gradeDistribution: M.gradeCounts(cur.results),
      classes: classTable,
      subjects: M.subjectTable(cur.results, subjectName),
      topStudents: topIds.map(line),
      atRiskStudents: riskRows.map(r => ({ ...line({ ...r, position: undefined }), weakest: weakestFor(cur.results, r.studentId, subjectName) }))
    });
  } catch (error) {
    console.error('[Performance] school error:', error);
    res.status(500).json({ error: 'Could not load school performance' });
  }
});

// ===================== CLASS =====================
router.get('/class/:classId', authenticate, authorize(CLASS_ROLES), async (req, res) => {
  try {
    const schoolId = parseInt(req.schoolId);
    let classId = parseInt(req.params.classId);

    if (req.params.classId === 'mine') {
      const mine = await prisma.class.findFirst({ where: { schoolId, classTeacherId: req.user.id }, select: { id: true } });
      if (!mine) return res.json({ class: null, message: 'You are not the class teacher of any class.' });
      classId = mine.id;
    }
    if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Invalid class' });

    const scope = allowedClasses(req);
    if (scope && !scope.includes(classId)) return res.status(403).json({ error: 'Access Denied' });
    if (req.user.role === 'teacher' && !(await teacherCanSeeClass(prisma, req.user.id, classId, schoolId))) {
      return res.status(403).json({ error: 'Access Denied', message: 'You can only view classes you teach.' });
    }

    const cls = await prisma.class.findFirst({ where: { id: classId, schoolId }, select: { id: true, name: true, arm: true } });
    if (!cls) return res.status(404).json({ error: 'Class not found' });

    const term = await resolveTerm(schoolId, req.query.termId);
    if (!term) return res.json({ class: { id: cls.id, name: classLabel(cls) }, term: null, message: 'No term has been set up yet.' });

    const terms = await termsUpTo(schoolId, term, 2);
    const snaps = await Promise.all(terms.map(t => termSnapshot({ schoolId, term: t, classIds: [classId] })));
    const cur = snaps[0];
    const prev = snaps[1] || null;

    const [subjects, attendance] = await Promise.all([
      prisma.subject.findMany({ where: { schoolId }, select: { id: true, name: true } }),
      attendanceByStatus({ schoolId, term, classIds: [classId], groupByStudent: true })
    ]);
    const subjectName = new Map(subjects.map(s => [s.id, s.name]));

    const attByStudent = new Map();
    attendance.forEach(a => {
      const c = attByStudent.get(a.studentId) || {};
      c[a.status] = (c[a.status] || 0) + (a._count?._all || 0);
      attByStudent.set(a.studentId, c);
    });
    const classAttendance = M.attendanceRate(toCounts(attendance));

    const ranked = M.withPositions(cur.rows);
    const people = ranked.length
      ? await prisma.student.findMany({
          where: { id: { in: ranked.map(r => r.studentId) }, schoolId },
          select: { id: true, name: true, admissionNumber: true, user: { select: { firstName: true, lastName: true } } }
        })
      : [];
    const person = new Map(people.map(p => [p.id, p]));

    const summary = M.groupSummary(cur.rows, cur.results);
    const prevSummary = prev ? M.groupSummary(prev.rows, prev.results) : null;

    res.json({
      class: { id: cls.id, name: classLabel(cls) },
      term: { id: term.id, name: term.name, session: term.academicSession?.name || '', isCurrent: term.isCurrent },
      thresholds: { passMark: M.PASS_MARK, atRiskBelow: M.AT_RISK_AVERAGE },
      summary: {
        ...summary,
        attendanceRate: classAttendance,
        highest: ranked.length ? M.round1(ranked[0].average) : null,
        lowest: ranked.length ? M.round1(ranked[ranked.length - 1].average) : null,
        deltaAverage: prevSummary ? M.delta(summary.average, prevSummary.average) : null
      },
      gradeDistribution: M.gradeCounts(cur.results),
      subjects: M.subjectTable(cur.results, subjectName),
      students: ranked.map(r => {
        const before = prev?.averages.get(r.studentId);
        return {
          studentId: r.studentId,
          name: nameOf(person.get(r.studentId)),
          admissionNumber: person.get(r.studentId)?.admissionNumber || '',
          average: M.round1(r.average),
          position: r.position,
          deltaAverage: before ? M.delta(r.average, before.average) : null,
          attendanceRate: M.attendanceRate(attByStudent.get(r.studentId) || {}),
          atRisk: r.average < M.AT_RISK_AVERAGE,
          weakest: weakestFor(cur.results, r.studentId, subjectName)
        };
      })
    });
  } catch (error) {
    console.error('[Performance] class error:', error);
    res.status(500).json({ error: 'Could not load class performance' });
  }
});

// ===================== STUDENT =====================
router.get('/student/:studentId', authenticate, requireStudentAccess(prisma), async (req, res) => {
  try {
    const schoolId = parseInt(req.schoolId);
    const studentId = parseInt(req.params.studentId);

    const student = await prisma.student.findFirst({
      where: { id: studentId, schoolId },
      select: {
        id: true, name: true, admissionNumber: true, classId: true,
        user: { select: { firstName: true, lastName: true } },
        classModel: { select: { name: true, arm: true } }
      }
    });
    if (!student) return res.status(404).json({ error: 'Student not found' });

    // Every (class, term) this student has scores for
    const pairs = await prisma.result.findMany({
      where: { schoolId, studentId },
      select: { classId: true, termId: true },
      distinct: ['classId', 'termId']
    });

    // Students and parents see only what has been published
    let usable = pairs;
    if (!isStaff(req.user) && pairs.length) {
      const published = await prisma.resultPublication.findMany({
        where: { schoolId, isPublished: true, OR: pairs.map(p => ({ classId: p.classId, termId: p.termId })) },
        select: { classId: true, termId: true }
      });
      const ok = new Set(published.map(p => `${p.classId}:${p.termId}`));
      usable = pairs.filter(p => ok.has(`${p.classId}:${p.termId}`));
    }

    const header = { id: student.id, name: nameOf(student), admissionNumber: student.admissionNumber, class: classLabel(student.classModel) };
    if (usable.length === 0) {
      return res.json({ student: header, terms: [], selected: null, message: pairs.length ? 'Results have not been published yet.' : 'No results recorded yet.' });
    }

    const termRows = await prisma.term.findMany({
      where: { id: { in: [...new Set(usable.map(p => p.termId))] }, schoolId },
      orderBy: { startDate: 'desc' },
      take: 6,
      include: { academicSession: { select: { name: true } } }
    });
    const classOf = new Map(usable.map(p => [p.termId, p.classId]));

    const [subjects, snaps] = await Promise.all([
      prisma.subject.findMany({ where: { schoolId }, select: { id: true, name: true } }),
      Promise.all(termRows.map(t => termSnapshot({ schoolId, term: { ...t, isCurrent: t.isCurrent }, classIds: [classOf.get(t.id)] })))
    ]);
    const subjectName = new Map(subjects.map(s => [s.id, s.name]));

    // One line per term: this student's average, position and the class average
    const trendDesc = snaps.map(s => {
      const ranked = M.withPositions(s.rows);
      const me = ranked.find(r => r.studentId === studentId);
      return me ? {
        termId: s.term.id,
        label: termLabel(s.term),
        average: M.round1(me.average),
        position: me.position,
        classSize: ranked.length,
        classAverage: M.round1(M.mean(ranked.map(r => r.average)))
      } : null;
    });
    const trend = trendDesc.filter(Boolean).reverse(); // oldest first
    if (!trend.length) {
      return res.json({ student: header, terms: [], selected: null, message: 'No results recorded yet.' });
    }

    const wanted = parseInt(req.query.termId);
    const selTrend = trend.find(t => t.termId === wanted) || trend[trend.length - 1];
    const selIndex = trend.findIndex(t => t.termId === selTrend.termId);
    const before = selIndex > 0 ? trend[selIndex - 1] : null;
    const snap = snaps.find(s => s.term.id === selTrend.termId);

    // Subject by subject: this student against the class
    const mine = snap.results.filter(r => r.studentId === studentId);
    const bySubject = new Map();
    snap.results.forEach(r => {
      const a = bySubject.get(r.subjectId) || [];
      a.push(r.totalScore || 0);
      bySubject.set(r.subjectId, a);
    });
    const subjectRows = mine.map(r => {
      const all = bySubject.get(r.subjectId) || [];
      const classAvg = M.round1(M.mean(all));
      return {
        subjectId: r.subjectId,
        name: subjectName.get(r.subjectId) || 'Subject',
        score: r.totalScore,
        grade: r.grade || null,
        classAverage: classAvg,
        classHighest: all.length ? Math.max(...all) : null,
        vsClass: M.delta(r.totalScore, classAvg)
      };
    }).sort((a, b) => b.score - a.score);

    const selTerm = snap.term;
    const attendance = await attendanceByStatus({ schoolId, term: selTerm, studentId });

    res.json({
      student: header,
      thresholds: { passMark: M.PASS_MARK, atRiskBelow: M.AT_RISK_AVERAGE },
      terms: trend.map(t => ({ termId: t.termId, label: t.label })),
      selected: {
        ...selTrend,
        deltaAverage: before ? M.delta(selTrend.average, before.average) : null,
        atRisk: selTrend.average < M.AT_RISK_AVERAGE,
        attendanceRate: M.attendanceRate(toCounts(attendance)),
        subjects: subjectRows,
        strengths: subjectRows.filter(s => s.score >= 70).slice(0, 3),
        needsWork: subjectRows.filter(s => s.score < M.AT_RISK_AVERAGE || (s.vsClass !== null && s.vsClass <= -10)).slice(-3).reverse()
      },
      trend
    });
  } catch (error) {
    console.error('[Performance] student error:', error);
    res.status(500).json({ error: 'Could not load student performance' });
  }
});

module.exports = router;
