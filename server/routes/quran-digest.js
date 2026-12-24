// The automatic weekly parent update: the school's schedule, a "send now" button, and what a family has received.
// Mounted inside routes/quran-tracker.js so it shares the module gate.
const express = require('express');
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { logAction } = require('../utils/audit');
const digest = require('../services/quranDigest');
const { TZ } = require('../utils/schoolTime');

const OFFICE = ['admin', 'principal', 'sub_admin'];
const MAX_ENTRIES = 24;
const nameOf = u => `${u?.firstName || ''} ${u?.lastName || ''}`.trim();

const present = c => ({ enabled: !!c?.enabled, weekday: c?.weekday ?? 4, hour: c?.hour ?? 17, lastRunKey: c?.lastRunKey || null, timezone: TZ });

module.exports = () => {
  const router = express.Router();

  router.get('/digest/schedule', authenticate, authorize(OFFICE), async (req, res) => {
    try {
      res.json(present(await prisma.quranDigestConfig.findUnique({ where: { schoolId: req.schoolId } })));
    } catch (error) {
      console.error('Error reading digest schedule:', error);
      res.status(500).json({ error: 'Failed to load the schedule' });
    }
  });

  router.put('/digest/schedule', authenticate, authorize(['admin']), async (req, res) => {
    try {
      const r = digest.readSchedule(req.body);
      if (r.error) return res.status(400).json({ error: r.error });
      const cfg = await prisma.quranDigestConfig.upsert({
        where: { schoolId: req.schoolId }, create: { schoolId: req.schoolId, ...r.value }, update: r.value
      });
      res.json(present(cfg));
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'QURAN_DIGEST_SCHEDULE', details: r.value, ipAddress: req.ip });
    } catch (error) {
      console.error('Error saving digest schedule:', error);
      res.status(500).json({ error: 'Failed to save the schedule' });
    }
  });

  // Sends this week's update now. A second press the same day sends nothing new.
  router.post('/digest/run-now', authenticate, authorize(['admin']), async (req, res) => {
    try {
      const result = await digest.runDigest(req.schoolId);
      const key = require('../utils/schoolTime').schoolDateString();
      await prisma.quranDigestConfig.upsert({ where: { schoolId: req.schoolId }, create: { schoolId: req.schoolId, lastRunKey: key }, update: { lastRunKey: key } });
      res.json(result);
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'SEND', resource: 'QURAN_DIGEST', details: result, ipAddress: req.ip });
    } catch (error) {
      console.error('Error sending digest:', error);
      res.status(500).json({ error: 'Failed to send the weekly update' });
    }
  });

  // What this family has received: a parent sees their own children, a student sees their own.
  router.get('/digest/mine', authenticate, authorize(['parent', 'student']), async (req, res) => {
    try {
      const where = req.user.role === 'parent'
        ? { schoolId: req.schoolId, parent: { userId: req.user.id } }
        : { schoolId: req.schoolId, userId: req.user.id };
      const students = await prisma.student.findMany({ where, select: { id: true, user: { select: { firstName: true, lastName: true } } } });
      const ids = students.map(s => s.id);
      if (!ids.length) return res.json([]);
      const rows = await prisma.quranDigestEntry.findMany({
        where: { schoolId: req.schoolId, studentId: { in: ids } }, orderBy: [{ weekKey: 'desc' }, { id: 'desc' }], take: MAX_ENTRIES
      });
      const by = new Map(students.map(s => [s.id, nameOf(s.user)]));
      res.json(rows.map(r => ({ id: r.id, studentId: r.studentId, studentName: by.get(r.studentId) || '', weekKey: r.weekKey, entries: r.entries, message: r.message, createdAt: r.createdAt })));
    } catch (error) {
      console.error('Error loading weekly updates:', error);
      res.status(500).json({ error: 'Failed to load the weekly updates' });
    }
  });

  return router;
};
