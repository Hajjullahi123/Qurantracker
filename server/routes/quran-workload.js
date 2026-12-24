// Teacher workload for the office: who leads which halaqah, how much they teach, and whether their work is keeping up.
// Mounted inside routes/quran-tracker.js so it shares the module gate. Office roles only.
const express = require('express');
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');

const OFFICE = ['admin', 'principal', 'sub_admin'];
const DAY = 24 * 3600 * 1000;
const dayKey = d => new Date(d).toISOString().slice(0, 10);
const nameOf = u => `${u?.firstName || ''} ${u?.lastName || ''}`.trim() || `User ${u?.id}`;
const className = c => `${c.name} ${c.arm || ''}`.trim();

function median(nums) {
  if (!nums.length) return null;
  const a = [...nums].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

// Pure: turns the raw lists into one row per teacher plus the halaqahs that have no teacher.
//  teachers [{id, firstName, lastName}], classes [{id, name, arm, classTeacherId}], studentCounts Map<classId, n>,
//  records [{teacherId, date}] (last 14 days), attendance [{markedById, date}] (last 14 days),
//  pending [{classId, createdAt}], reviewed [{reviewedById, createdAt, reviewedAt}] (last 30 days)
function buildWorkload({ teachers, classes, studentCounts, records, attendance, pending, reviewed, now = new Date() }) {
  const weekAgo = now.getTime() - 7 * DAY;
  const teacherOf = new Map(classes.map(c => [c.id, c.classTeacherId]));
  const rows = teachers.map(t => {
    const mine = classes.filter(c => c.classTeacherId === t.id);
    const students = mine.reduce((n, c) => n + (studentCounts.get(c.id) || 0), 0);
    const recs = records.filter(r => r.teacherId === t.id);
    const week = recs.filter(r => new Date(r.date).getTime() >= weekAgo);
    const att = attendance.filter(a => a.markedById === t.id && new Date(a.date).getTime() >= weekAgo);
    const waiting = pending.filter(p => teacherOf.get(p.classId) === t.id);
    const oldest = waiting.length ? Math.min(...waiting.map(p => new Date(p.createdAt).getTime())) : null;
    const turn = reviewed.filter(v => v.reviewedById === t.id && v.reviewedAt).map(v => (new Date(v.reviewedAt) - new Date(v.createdAt)) / 3600000);
    const flags = [];
    if (!mine.length) flags.push('No halaqah assigned');
    else if (!week.length) flags.push('No entries this week');
    if (mine.length && !att.length) flags.push('No attendance this week');
    if (oldest !== null && now.getTime() - oldest > 3 * DAY) flags.push('Recitation waiting over 3 days');
    return {
      id: t.id, name: nameOf(t),
      halaqahs: mine.map(c => ({ id: c.id, name: className(c), students: studentCounts.get(c.id) || 0 })),
      students,
      entriesWeek: week.length,
      sheetDaysWeek: new Set(week.map(r => dayKey(r.date))).size,
      attendanceDaysWeek: new Set(att.map(a => dayKey(a.date))).size,
      pendingRecitations: waiting.length,
      oldestPendingDays: oldest === null ? null : Math.floor((now.getTime() - oldest) / DAY),
      reviewedMonth: turn.length,
      medianReviewHours: turn.length ? Math.round(median(turn) * 10) / 10 : null,
      flags
    };
  }).sort((a, b) => b.students - a.students || a.name.localeCompare(b.name));
  const unassigned = classes.filter(c => !c.classTeacherId).map(c => ({ id: c.id, name: className(c), students: studentCounts.get(c.id) || 0 }));
  const total = rows.reduce((n, r) => n + r.students, 0);
  return { teachers: rows, unassigned, totals: { teachers: rows.length, students: total, averageLoad: rows.length ? Math.round((rows.reduce((n, r) => n + (r.halaqahs.length ? r.students : 0), 0) / Math.max(1, rows.filter(r => r.halaqahs.length).length)) * 10) / 10 : 0 } };
}

module.exports = () => {
  const router = express.Router();
  router.get('/workload', authenticate, authorize(OFFICE), async (req, res) => {
    try {
      const now = new Date();
      const since14 = new Date(now.getTime() - 14 * DAY);
      const since30 = new Date(now.getTime() - 30 * DAY);
      const schoolId = req.schoolId;
      const [teachers, classes, counts, records, attendance, pending, reviewed] = await Promise.all([
        prisma.user.findMany({ where: { schoolId, role: 'teacher', isActive: true }, select: { id: true, firstName: true, lastName: true } }),
        prisma.class.findMany({ where: { schoolId, isActive: true }, select: { id: true, name: true, arm: true, classTeacherId: true } }),
        prisma.student.groupBy({ by: ['classId'], where: { schoolId, status: 'active', classId: { not: null } }, _count: { _all: true } }),
        prisma.quranRecord.findMany({ where: { schoolId, date: { gte: since14 } }, select: { teacherId: true, date: true }, take: 50000 }),
        prisma.quranAttendance.findMany({ where: { schoolId, date: { gte: since14 } }, select: { markedById: true, date: true }, take: 50000 }),
        prisma.quranSubmission.findMany({ where: { schoolId, status: 'pending' }, select: { classId: true, createdAt: true }, take: 5000 }),
        prisma.quranSubmission.findMany({ where: { schoolId, status: 'reviewed', reviewedAt: { gte: since30 } }, select: { reviewedById: true, createdAt: true, reviewedAt: true }, take: 5000 })
      ]);
      const studentCounts = new Map(counts.map(c => [c.classId, c._count._all]));
      res.json({ generatedAt: now, ...buildWorkload({ teachers, classes, studentCounts, records, attendance, pending, reviewed, now }) });
    } catch (error) {
      console.error('Error building workload:', error);
      res.status(500).json({ error: 'Failed to load the teacher workload' });
    }
  });
  return router;
};
module.exports.helpers = { buildWorkload, median };
