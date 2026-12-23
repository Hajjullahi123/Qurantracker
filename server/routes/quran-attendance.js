// Halaqah attendance: present, late, absent or excused, one mark per student per day.
// Mounted inside routes/quran-tracker.js so it shares the module gate and the class-access rules.
const express = require('express');
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { logAction } = require('../utils/audit');
const { pickParentPhone } = require('../utils/feeReminders');

const STATUSES = ['present', 'late', 'absent', 'excused'];
const DAY = 24 * 3600 * 1000;
const MAX_ROWS = 300;
const MAX_NOTE = 200;

const dayStart = d => { const x = new Date(d); return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate())); };
const dayKey = d => new Date(d).toISOString().slice(0, 10);

// ---- pure helpers (exported for tests) -------------------------------------
// Attendance rate counts present and late as attended; excused days are left out of both sides.
// Streak = consecutive attended days counting back from the latest mark, stopping at the first absence.
function summarizeAttendance(records) {
  const counts = { present: 0, late: 0, absent: 0, excused: 0 };
  for (const r of records) if (counts[r.status] !== undefined) counts[r.status]++;
  const counted = counts.present + counts.late + counts.absent;
  const rate = counted ? Math.round(((counts.present + counts.late) / counted) * 100) : null;
  const sorted = [...records].sort((a, b) => new Date(b.date) - new Date(a.date));
  let streak = 0;
  for (const r of sorted) {
    if (r.status === 'absent') break;
    if (r.status === 'present' || r.status === 'late') streak++;
  }
  const recentAbsences = sorted.slice(0, 7).filter(r => r.status === 'absent').length;
  const lastAbsent = sorted.find(r => r.status === 'absent');
  return { ...counts, total: records.length, rate, streak, recentAbsences, lastAbsent: lastAbsent ? dayKey(lastAbsent.date) : null, atRisk: recentAbsences >= 3 || (rate !== null && counted >= 5 && rate < 70) };
}

function readSheetRows(rows) {
  if (!Array.isArray(rows)) return { error: 'No rows to save' };
  if (rows.length > MAX_ROWS) return { error: `At most ${MAX_ROWS} students at a time` };
  const seen = new Set(), out = [];
  for (const row of rows) {
    const studentId = parseInt(row && row.studentId);
    if (!Number.isInteger(studentId)) return { error: 'Invalid student in the attendance sheet' };
    if (seen.has(studentId)) return { error: 'A student appears twice in the attendance sheet' };
    seen.add(studentId);
    if (!STATUSES.includes(row.status)) return { error: 'Attendance must be present, late, absent or excused' };
    const note = row.note == null ? null : String(row.note).trim().slice(0, MAX_NOTE) || null;
    out.push({ studentId, status: row.status, note });
  }
  return { rows: out };
}

module.exports = function createAttendanceRouter(ctx) {
  const router = express.Router();
  const { WRITE_ROLES, staffTracker, canAccessClass, denied, parseDate, recordsReadGuard } = ctx;
  const studentName = s => (s?.user ? `${s.user.firstName} ${s.user.lastName}`.trim() : `Student ${s?.id}`);

  // The class list for one day, with whatever was already marked.
  router.get('/attendance/class/:classId', authenticate, staffTracker, async (req, res) => {
    try {
      const classId = parseInt(req.params.classId);
      if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Invalid class' });
      if (!(await canAccessClass(req, classId))) return denied(res);
      const date = req.query.date ? parseDate(req.query.date) : new Date();
      if (!date) return res.status(400).json({ error: 'Invalid date' });
      const day = dayStart(date);
      const [students, marks] = await Promise.all([
        prisma.student.findMany({
          where: { schoolId: req.schoolId, classId, status: 'active' },
          select: { id: true, admissionNumber: true, user: { select: { firstName: true, lastName: true } } }
        }),
        prisma.quranAttendance.findMany({ where: { schoolId: req.schoolId, classId, date: day }, select: { studentId: true, status: true, note: true } })
      ]);
      const by = new Map(marks.map(m => [m.studentId, m]));
      const rows = students.map(s => ({
        id: s.id, admissionNumber: s.admissionNumber, name: studentName(s),
        status: by.get(s.id)?.status || null, note: by.get(s.id)?.note || ''
      })).sort((a, b) => a.name.localeCompare(b.name));
      res.json({ date: dayKey(day), students: rows, marked: marks.length });
    } catch (error) {
      console.error('Error loading attendance:', error);
      res.status(500).json({ error: 'Failed to load attendance' });
    }
  });

  // Save a whole day for a class. Marking again replaces the earlier mark for that student and day.
  router.post('/attendance/sheet', authenticate, authorize(WRITE_ROLES), async (req, res) => {
    try {
      const b = req.body || {};
      const classId = parseInt(b.classId);
      if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Class is required' });
      if (!(await canAccessClass(req, classId))) return denied(res);
      const date = parseDate(b.date);
      if (!date) return res.status(400).json({ error: 'Invalid date' });
      if (date.getTime() > Date.now() + DAY) return res.status(400).json({ error: 'Date cannot be in the future' });
      const parsed = readSheetRows(b.rows);
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      const day = dayStart(date);
      const ids = parsed.rows.map(r => r.studentId);
      const inClass = ids.length
        ? await prisma.student.findMany({
            where: { id: { in: ids }, schoolId: req.schoolId, classId },
            select: { id: true, parentPhone: true, parentGuardianPhone: true, parentGuardianName: true, user: { select: { firstName: true, lastName: true } }, parent: { select: { phone: true } } }
          })
        : [];
      if (inClass.length !== ids.length) return res.status(400).json({ error: 'Some students are not in this class' });

      await prisma.$transaction(parsed.rows.map(r => prisma.quranAttendance.upsert({
        where: { studentId_date: { studentId: r.studentId, date: day } },
        update: { status: r.status, note: r.note, markedById: req.user.id, classId },
        create: { schoolId: req.schoolId, classId, studentId: r.studentId, date: day, status: r.status, note: r.note, markedById: req.user.id }
      })));

      // A ready-to-send message for the parent of each absent student (the teacher taps to send it).
      const school = await prisma.school.findUnique({ where: { id: req.schoolId }, select: { name: true } });
      const byId = new Map(inClass.map(s => [s.id, s]));
      const alerts = parsed.rows.filter(r => r.status === 'absent').map(r => {
        const s = byId.get(r.studentId);
        const phone = pickParentPhone(s);
        const text = `Assalamu alaikum${s.parentGuardianName ? ` ${s.parentGuardianName}` : ''}, ${studentName(s)} was marked absent from the Qur'an halaqah at ${school?.name || 'the school'} on ${dayKey(day)}. Please let us know if all is well. Jazakumullahu khayran.`;
        return { studentId: r.studentId, name: studentName(s), whatsappUrl: phone ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : null };
      });
      res.json({ saved: parsed.rows.length, date: dayKey(day), alerts });
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'SAVE_ATTENDANCE', resource: 'QURAN_ATTENDANCE', details: { classId, date: dayKey(day), rows: parsed.rows.length } });
    } catch (error) {
      console.error('Error saving attendance:', error);
      res.status(500).json({ error: 'Failed to save attendance' });
    }
  });

  // One student's attendance: marks and a summary. Students and parents may read their own.
  router.get('/attendance/student/:studentId', authenticate, recordsReadGuard, async (req, res) => {
    try {
      const studentId = parseInt(req.params.studentId);
      const days = Math.min(365, Math.max(7, parseInt(req.query.days) || 60));
      const from = new Date(Date.now() - days * DAY);
      const records = await prisma.quranAttendance.findMany({
        where: { schoolId: req.schoolId, studentId, date: { gte: dayStart(from) } },
        orderBy: { date: 'desc' }, take: 400, select: { date: true, status: true, note: true }
      });
      res.json({ days, records: records.map(r => ({ date: dayKey(r.date), status: r.status, note: r.note })), summary: summarizeAttendance(records) });
    } catch (error) {
      console.error('Error fetching student attendance:', error);
      res.status(500).json({ error: 'Failed to fetch attendance' });
    }
  });

  // A class over the last N days: each student's rate, with the students who need a follow-up first.
  router.get('/attendance/class-summary/:classId', authenticate, staffTracker, async (req, res) => {
    try {
      const classId = parseInt(req.params.classId);
      if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Invalid class' });
      if (!(await canAccessClass(req, classId))) return denied(res);
      const days = Math.min(180, Math.max(7, parseInt(req.query.days) || 30));
      const from = dayStart(new Date(Date.now() - days * DAY));
      const [students, marks] = await Promise.all([
        prisma.student.findMany({ where: { schoolId: req.schoolId, classId, status: 'active' }, select: { id: true, user: { select: { firstName: true, lastName: true } } } }),
        prisma.quranAttendance.findMany({ where: { schoolId: req.schoolId, classId, date: { gte: from } }, select: { studentId: true, date: true, status: true }, take: 20000 })
      ]);
      const by = new Map();
      for (const m of marks) { const l = by.get(m.studentId) || []; l.push(m); by.set(m.studentId, l); }
      const rows = students.map(s => ({ id: s.id, name: studentName(s), ...summarizeAttendance(by.get(s.id) || []) }))
        .sort((a, b) => Number(b.atRisk) - Number(a.atRisk) || (a.rate ?? 101) - (b.rate ?? 101) || a.name.localeCompare(b.name));
      const counted = rows.filter(r => r.rate !== null);
      res.json({ days, students: rows, classRate: counted.length ? Math.round(counted.reduce((n, r) => n + r.rate, 0) / counted.length) : null, atRisk: rows.filter(r => r.atRisk).length });
    } catch (error) {
      console.error('Error building class attendance summary:', error);
      res.status(500).json({ error: 'Failed to build the summary' });
    }
  });

  return router;
};
module.exports.helpers = { summarizeAttendance, readSheetRows, STATUSES };
