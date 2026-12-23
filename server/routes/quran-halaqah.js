// Halaqah details: level, class days and times, and the link to the online class.
// Mounted inside routes/quran-tracker.js so it shares the module gate and the class-access rules.
const express = require('express');
const prisma = require('../db');
const { authenticate } = require('../middleware/auth');
const { logAction } = require('../utils/audit');

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const SEE_ALL = ['admin', 'principal', 'superadmin'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_LEVEL = 40;
const MAX_NOTES = 300;
const MAX_URL = 300;

const blank = v => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

// ---- pure helpers (exported for tests) -------------------------------------
// Reads and checks the details a teacher or admin typed. Returns { error } or { value }.
function readHalaqah(body) {
  const b = body && typeof body === 'object' ? body : {};
  const level = blank(b.level) ? null : String(b.level).trim();
  if (level && level.length > MAX_LEVEL) return { error: `Level can be at most ${MAX_LEVEL} characters` };

  let rawDays = b.days;
  if (typeof rawDays === 'string') rawDays = rawDays.split(',');
  if (rawDays === undefined || rawDays === null) rawDays = [];
  if (!Array.isArray(rawDays)) return { error: 'Days must be a list' };
  const clean = rawDays.map(d => String(d).trim().toLowerCase()).filter(Boolean);
  if (clean.some(d => !DAYS.includes(d))) return { error: 'Unknown day' };
  const days = DAYS.filter(d => clean.includes(d));

  const startTime = blank(b.startTime) ? null : String(b.startTime).trim();
  const endTime = blank(b.endTime) ? null : String(b.endTime).trim();
  if ((startTime && !TIME.test(startTime)) || (endTime && !TIME.test(endTime))) return { error: 'Times must look like 16:30' };
  if (startTime && endTime && endTime <= startTime) return { error: 'The end time must be after the start time' };

  let meetingUrl = null;
  if (!blank(b.meetingUrl)) {
    const raw = String(b.meetingUrl).trim();
    if (raw.length > MAX_URL) return { error: 'The class link is too long' };
    let u;
    try { u = new URL(raw); } catch (e) { return { error: 'The class link is not a valid web address' }; }
    if (u.protocol !== 'https:') return { error: 'The class link must start with https://' };
    if (u.username || u.password) return { error: 'The class link must not contain a username or password' };
    meetingUrl = u.toString();
  }

  const notes = blank(b.notes) ? null : String(b.notes).trim();
  if (notes && notes.length > MAX_NOTES) return { error: `Notes can be at most ${MAX_NOTES} characters` };
  return { value: { level, days: days.join(','), startTime, endTime, meetingUrl, notes } };
}

// Is the halaqah scheduled on this date? (day names are Monday-first)
function meetsOn(daysCsv, date) {
  const idx = (new Date(date).getDay() + 6) % 7;
  return String(daysCsv || '').split(',').includes(DAYS[idx]);
}

module.exports = ctx => {
  const router = express.Router();
  const { staffTracker, canAccessClass, classWhereFor, denied, WRITE_ROLES } = ctx;

  // Which classes may this user see? (null = all classes in the school)
  async function visibleClassWhere(req) {
    const { role, id } = req.user;
    if (SEE_ALL.includes(role)) return { schoolId: req.schoolId };
    if (role === 'student') {
      const st = await prisma.student.findFirst({ where: { userId: id, schoolId: req.schoolId }, select: { classId: true } });
      return { schoolId: req.schoolId, id: { in: st && st.classId ? [st.classId] : [-1] } };
    }
    if (role === 'parent') {
      const p = await prisma.parent.findFirst({ where: { userId: id, schoolId: req.schoolId }, select: { parentChildren: { select: { classId: true } } } });
      const ids = [...new Set(((p && p.parentChildren) || []).map(c => c.classId).filter(Number.isInteger))];
      return { schoolId: req.schoolId, id: { in: ids.length ? ids : [-1] } };
    }
    return classWhereFor(req);
  }

  router.get('/halaqahs', authenticate, async (req, res) => {
    try {
      if (!req.schoolId) return res.json([]);
      const classes = await prisma.class.findMany({
        where: await visibleClassWhere(req),
        select: { id: true, name: true, arm: true, classTeacher: { select: { firstName: true, lastName: true } }, quranHalaqah: true },
        orderBy: [{ name: 'asc' }, { arm: 'asc' }]
      });
      const now = new Date();
      const writer = WRITE_ROLES.includes(req.user.role);
      res.json(classes.map(c => {
        const h = c.quranHalaqah || {};
        return {
          classId: c.id,
          name: [c.name, c.arm].filter(Boolean).join(' '),
          teacher: c.classTeacher ? `${c.classTeacher.firstName} ${c.classTeacher.lastName}`.trim() : null,
          level: h.level || null,
          days: h.days ? h.days.split(',') : [],
          startTime: h.startTime || null,
          endTime: h.endTime || null,
          meetingUrl: h.meetingUrl || null,
          notes: h.notes || null,
          today: !!h.days && meetsOn(h.days, now),
          canEdit: writer
        };
      }));
    } catch (error) {
      console.error('Halaqah list error:', error);
      res.status(500).json({ error: 'Failed to load halaqahs' });
    }
  });

  router.put('/halaqahs/:classId', authenticate, staffTracker, async (req, res) => {
    try {
      if (!WRITE_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'Insufficient permissions' });
      const classId = parseInt(req.params.classId, 10);
      if (!Number.isInteger(classId) || !(await canAccessClass(req, classId))) return denied(res);
      const read = readHalaqah(req.body);
      if (read.error) return res.status(400).json({ error: read.error });
      const row = await prisma.quranHalaqah.upsert({
        where: { classId },
        update: { ...read.value, updatedById: req.user.id },
        create: { ...read.value, classId, schoolId: req.schoolId, updatedById: req.user.id }
      });
      res.json(row);
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'QURAN_HALAQAH', details: { classId }, ipAddress: req.ip });
    } catch (error) {
      console.error('Halaqah save error:', error);
      res.status(500).json({ error: 'Failed to save the halaqah details' });
    }
  });

  return router;
};
module.exports.helpers = { readHalaqah, meetsOn };
