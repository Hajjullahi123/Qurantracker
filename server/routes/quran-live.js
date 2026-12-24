// Live classes inside the app: one video room per halaqah, opened with a short-lived token.
// Teachers and the head join as moderators. Students and parents of that halaqah join as guests.
// Switched off unless a Jitsi set-up is configured (see utils/liveToken.js). No recording is allowed.
const express = require('express');
const prisma = require('../db');
const { authenticate } = require('../middleware/auth');
const { isStaff, familyScope } = require('../utils/access');
const { logAction } = require('../utils/audit');
const { liveConfig, roomFor, joinDetails } = require('../utils/liveToken');

const MODERATORS = ['admin', 'teacher'];

module.exports = function createLiveRouter(ctx) {
  const router = express.Router();
  const { canAccessClass, denied } = ctx;

  router.get('/live/config', authenticate, (req, res) => res.json({ enabled: !!liveConfig() }));

  router.post('/live/:classId/join', authenticate, async (req, res) => {
    try {
      const cfg = liveConfig();
      if (!cfg) return res.status(503).json({ error: 'Live classes are not set up for this app yet.', code: 'not_configured' });
      const classId = parseInt(req.params.classId);
      if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Class is required' });

      let allowed = false;
      if (isStaff(req.user)) allowed = await canAccessClass(req, classId);
      else allowed = !!(await prisma.student.findFirst({ where: { schoolId: req.schoolId, classId, ...familyScope(req.user) }, select: { id: true } }));
      if (!allowed) return denied(res);

      const [cls, me] = await Promise.all([
        prisma.class.findFirst({ where: { id: classId, schoolId: req.schoolId }, select: { id: true, name: true, arm: true } }),
        prisma.user.findFirst({ where: { id: req.user.id, schoolId: req.schoolId }, select: { id: true, firstName: true, lastName: true } })
      ]);
      if (!cls) return res.status(404).json({ error: 'Class not found' });
      const name = `${me?.firstName || ''} ${me?.lastName || ''}`.trim() || 'Guest';
      const moderator = MODERATORS.includes(req.user.role);
      const room = roomFor(req.schoolId, classId, process.env.JWT_SECRET);
      const details = joinDetails(cfg, { room, user: { id: req.user.id, name }, moderator });
      res.json({ ...details, moderator, displayName: name, className: `${cls.name} ${cls.arm || ''}`.trim() });
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'JOIN', resource: 'QURAN_LIVE_CLASS', details: { classId, moderator }, ipAddress: req.ip });
    } catch (error) {
      console.error('Error joining live class:', error);
      res.status(500).json({ error: 'Failed to join the live class' });
    }
  });

  return router;
};
