const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { ACTIVE_STUDENT_WHERE } = require('../utils/studentCounts');
const { schoolToday } = require('../utils/schoolTime');

// Early-warning list: students whose attendance is slipping, whose marks fell compared with last term, or whose average is low.
// It is a prompt for a conversation, not a verdict: every reason is shown in plain words so staff can judge it.
//   admin, principal   whole school
//   sub_admin          their sections
//   teacher            classes they teach
// Only the office roles also see the unpaid-fees factor.
const ROLES = ['admin', 'principal', 'sub_admin', 'teacher'];
const OFFICE = ['admin', 'principal', 'sub_admin'];
const WINDOW_DAYS = 30;
const MIN_ATTENDANCE_DAYS = 5;   // fewer marked days than this says nothing yet
const FLAG_AT = 2;               // points needed to appear on the list
const MAX_ROWS = 100;

const round1 = (n) => Math.round(n * 10) / 10;
const className = (c) => (c ? `${c.name}${c.arm ? ` ${c.arm}` : ''}`.trim() : '');

async function classScope(req) {
  if (req.user.role === 'teacher') {
    const [own, assigned] = await Promise.all([
      prisma.class.findMany({ where: { schoolId: req.schoolId, classTeacherId: req.user.id }, select: { id: true } }),
      prisma.teacherAssignment.findMany({ where: { schoolId: req.schoolId, teacherId: req.user.id }, select: { classSubject: { select: { classId: true } } } })
    ]);
    const ids = new Set(own.map(c => c.id));
    assigned.forEach(a => a.classSubject && ids.add(a.classSubject.classId));
    return [...ids];
  }
  if (req.user.role === 'sub_admin' && Array.isArray(req.allowedClassIds)) return req.allowedClassIds;
  return null; // whole school
}

// Points per signal. Pure, so it is easy to test and to explain.
function assess({ attendance, avg, prevAvg, balance }, showFees) {
  const reasons = [];
  let points = 0;

  if (attendance && attendance.days >= MIN_ATTENDANCE_DAYS) {
    const pct = (attendance.present / attendance.days) * 100;
    if (pct < 65) { points += 3; reasons.push(`Attended only ${Math.round(pct)}% of the last ${WINDOW_DAYS} days`); }
    else if (pct < 80) { points += 2; reasons.push(`Attended ${Math.round(pct)}% of the last ${WINDOW_DAYS} days`); }
  }
  if (avg != null && prevAvg != null) {
    const drop = prevAvg - avg;
    if (drop >= 20) { points += 3; reasons.push(`Average fell ${round1(drop)} points since last term (${round1(prevAvg)} to ${round1(avg)})`); }
    else if (drop >= 10) { points += 2; reasons.push(`Average fell ${round1(drop)} points since last term (${round1(prevAvg)} to ${round1(avg)})`); }
  }
  if (avg != null) {
    if (avg < 30) { points += 3; reasons.push(`Average this term is ${round1(avg)}`); }
    else if (avg < 40) { points += 2; reasons.push(`Average this term is ${round1(avg)}`); }
  }
  if (showFees && balance > 0) { points += 1; reasons.push('Fees unpaid this term'); }

  return { points, reasons };
}

router.get('/', async (req, res) => {
  try {
    if (!ROLES.includes(req.user.role)) return res.status(403).json({ error: 'Insufficient permissions' });
    const schoolId = req.schoolId;
    if (!schoolId) return res.status(400).json({ error: 'No school selected' });
    const showFees = OFFICE.includes(req.user.role);

    const scope = await classScope(req);
    if (Array.isArray(scope) && scope.length === 0) return res.json({ term: null, items: [], total: 0 });

    const classId = parseInt(req.query.classId, 10);
    if (Number.isInteger(classId) && Array.isArray(scope) && !scope.includes(classId)) {
      return res.status(403).json({ error: 'That class is outside your access' });
    }

    const term = await prisma.term.findFirst({ where: { schoolId, isCurrent: true } });
    if (!term) return res.json({ term: null, items: [], total: 0 });
    const prevTerm = await prisma.term.findFirst({
      where: { schoolId, startDate: { lt: term.startDate } }, orderBy: { startDate: 'desc' }
    });

    const studentWhere = { schoolId, ...ACTIVE_STUDENT_WHERE, classId: { not: null } };
    if (Number.isInteger(classId)) studentWhere.classId = classId;
    else if (Array.isArray(scope)) studentWhere.classId = { in: scope };

    const students = await prisma.student.findMany({
      where: studentWhere,
      select: { id: true, admissionNumber: true, classId: true, user: { select: { firstName: true, lastName: true } }, classModel: { select: { name: true, arm: true } } }
    });
    if (students.length === 0) return res.json({ term: { id: term.id, name: term.name }, items: [], total: 0 });
    const ids = students.map(s => s.id);

    const since = new Date(schoolToday().getTime() - WINDOW_DAYS * 24 * 3600 * 1000);
    const termIds = prevTerm ? [term.id, prevTerm.id] : [term.id];
    const [attRows, scoreRows, feeRows] = await Promise.all([
      prisma.attendanceRecord.groupBy({ by: ['studentId', 'status'], where: { schoolId, studentId: { in: ids }, date: { gte: since } }, _count: { _all: true } }),
      prisma.result.groupBy({ by: ['studentId', 'termId'], where: { schoolId, studentId: { in: ids }, termId: { in: termIds } }, _avg: { totalScore: true } }),
      showFees ? prisma.feeRecord.findMany({ where: { schoolId, termId: term.id, isDeleted: false, studentId: { in: ids }, balance: { gt: 0 } }, select: { studentId: true, balance: true } }) : []
    ]);

    const att = new Map();
    for (const r of attRows) {
      const cur = att.get(r.studentId) || { days: 0, present: 0 };
      cur.days += r._count._all;
      if (r.status === 'present' || r.status === 'late') cur.present += r._count._all;
      att.set(r.studentId, cur);
    }
    const avgNow = new Map(); const avgPrev = new Map();
    for (const r of scoreRows) {
      const v = r._avg && r._avg.totalScore;
      if (v == null) continue;
      (r.termId === term.id ? avgNow : avgPrev).set(r.studentId, v);
    }
    const owed = new Map(feeRows.map(f => [f.studentId, f.balance]));

    const flagged = [];
    for (const s of students) {
      const { points, reasons } = assess({
        attendance: att.get(s.id), avg: avgNow.get(s.id), prevAvg: avgPrev.get(s.id), balance: owed.get(s.id) || 0
      }, showFees);
      if (points >= FLAG_AT) {
        flagged.push({
          studentId: s.id,
          name: s.user ? `${s.user.firstName} ${s.user.lastName}`.trim() : 'Student',
          admissionNumber: s.admissionNumber,
          classId: s.classId,
          className: className(s.classModel),
          level: points >= 4 ? 'high' : 'watch',
          points, reasons
        });
      }
    }
    flagged.sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
    res.json({ term: { id: term.id, name: term.name }, total: flagged.length, items: flagged.slice(0, MAX_ROWS) });
  } catch (error) {
    console.error('[EarlyWarning]', error);
    res.status(500).json({ error: 'Could not build the list' });
  }
});

router.assess = assess;
module.exports = router;
