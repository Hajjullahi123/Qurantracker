// Halaqah notices: a notice for everyone, for one audience, or for a single halaqah (class).
// Mounted inside routes/quran-tracker.js so it shares the module gate and the class-access rules.
// Notices are stored in the existing Notice table; a halaqah notice has audience "class:<id>".
const express = require('express');
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { logAction } = require('../utils/audit');

const CATEGORIES = ['general', 'urgent', 'event', 'holiday', 'exam'];
const ROLE_AUDIENCES = ['all', 'parent', 'student', 'teacher'];
const SEE_ALL = ['admin', 'principal', 'superadmin'];
const POST_ROLES = ['admin', 'principal', 'teacher'];
const MAX_TITLE = 120;
const MAX_BODY = 2000;
const MAX_PUSH = 500;

const classIdOf = audience => {
  const m = /^class:(\d+)$/.exec(audience || '');
  return m ? Number(m[1]) : null;
};

// ---- pure helpers (exported for tests) -------------------------------------
// May this reader see this notice? classIds = the halaqahs the reader belongs to or teaches.
function canSeeNotice(notice, user, classIds) {
  if (SEE_ALL.includes(user.role)) return true;
  const aud = notice.audience;
  if (!aud || aud === 'all') return true;
  if (aud.startsWith('user:')) return aud === `user:${user.id}`;
  const cid = classIdOf(aud);
  if (cid !== null) return classIds.includes(cid);
  return aud === user.role;
}

// Reads and checks a notice body. Returns { error } or { value }.
function readNotice(body) {
  const b = body && typeof body === 'object' ? body : {};
  const title = typeof b.title === 'string' ? b.title.trim() : '';
  const content = typeof b.content === 'string' ? b.content.trim() : '';
  if (!title) return { error: 'A title is required' };
  if (!content) return { error: 'The notice text is required' };
  if (title.length > MAX_TITLE) return { error: `The title can be at most ${MAX_TITLE} characters` };
  if (content.length > MAX_BODY) return { error: `The notice can be at most ${MAX_BODY} characters` };
  const audience = typeof b.audience === 'string' && b.audience ? b.audience : 'all';
  if (!ROLE_AUDIENCES.includes(audience) && classIdOf(audience) === null) return { error: 'Unknown audience' };
  const category = CATEGORIES.includes(b.category) ? b.category : 'general';
  let expiresAt = null;
  if (b.expiresAt) {
    expiresAt = new Date(b.expiresAt);
    if (Number.isNaN(expiresAt.getTime())) return { error: 'Expiry date is not valid' };
    if (expiresAt.getTime() < Date.now()) return { error: 'Expiry date is in the past' };
  }
  return { value: { title, content, audience, category, isPinned: !!b.isPinned, expiresAt } };
}

module.exports = ctx => {
  const router = express.Router();
  const { staffTracker, canAccessClass, classWhereFor } = ctx;

  // The halaqahs a reader belongs to (student), has a child in (parent) or works with (staff).
  async function classIdsFor(req) {
    const { role, id } = req.user;
    if (SEE_ALL.includes(role)) return [];
    if (role === 'student') {
      const st = await prisma.student.findFirst({ where: { userId: id, schoolId: req.schoolId }, select: { classId: true } });
      return st && st.classId ? [st.classId] : [];
    }
    if (role === 'parent') {
      const p = await prisma.parent.findFirst({ where: { userId: id, schoolId: req.schoolId }, select: { parentChildren: { select: { classId: true } } } });
      return [...new Set(((p && p.parentChildren) || []).map(c => c.classId).filter(Number.isInteger))];
    }
    const rows = await prisma.class.findMany({ where: await classWhereFor(req), select: { id: true } });
    return rows.map(r => r.id);
  }

  // User ids that should get a push for a new notice (capped).
  async function recipientsFor(req, audience) {
    const cid = classIdOf(audience);
    let ids = [];
    if (cid !== null) {
      const kids = await prisma.student.findMany({ where: { schoolId: req.schoolId, classId: cid }, select: { userId: true } });
      const parents = await prisma.parent.findMany({ where: { schoolId: req.schoolId, parentChildren: { some: { classId: cid } } }, select: { userId: true } });
      ids = [...kids.map(k => k.userId), ...parents.map(p => p.userId)];
    } else {
      const where = audience === 'all' ? { schoolId: req.schoolId } : { schoolId: req.schoolId, role: audience };
      ids = (await prisma.user.findMany({ where, select: { id: true }, take: MAX_PUSH })).map(u => u.id);
    }
    return [...new Set(ids.filter(i => Number.isInteger(i) && i !== req.user.id))].slice(0, MAX_PUSH);
  }

  router.get('/notices', authenticate, async (req, res) => {
    try {
      if (!req.schoolId) return res.json([]);
      const classIds = await classIdsFor(req);
      const all = await prisma.notice.findMany({
        where: { schoolId: req.schoolId, isActive: true, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
        take: 200,
        include: { author: { select: { firstName: true, lastName: true } } }
      });
      const visible = all.filter(n => canSeeNotice(n, req.user, classIds));
      const wanted = [...new Set(visible.map(n => classIdOf(n.audience)).filter(c => c !== null))];
      const classes = wanted.length
        ? await prisma.class.findMany({ where: { schoolId: req.schoolId, id: { in: wanted } }, select: { id: true, name: true, arm: true } })
        : [];
      const label = new Map(classes.map(c => [c.id, [c.name, c.arm].filter(Boolean).join(' ')]));
      res.json(visible.map(n => ({
        id: n.id, title: n.title, content: n.content, category: n.category, audience: n.audience,
        halaqah: label.get(classIdOf(n.audience)) || null,
        isPinned: n.isPinned, createdAt: n.createdAt, expiresAt: n.expiresAt, authorId: n.authorId,
        author: n.author ? `${n.author.firstName} ${n.author.lastName}`.trim() : null,
        mine: n.authorId === req.user.id
      })));
    } catch (error) {
      console.error('Quran notices list error:', error);
      res.status(500).json({ error: 'Failed to fetch notices' });
    }
  });

  router.post('/notices', authenticate, authorize(POST_ROLES), staffTracker, async (req, res) => {
    try {
      const read = readNotice(req.body);
      if (read.error) return res.status(400).json({ error: read.error });
      const v = read.value;
      const cid = classIdOf(v.audience);
      const wide = SEE_ALL.includes(req.user.role);
      if (cid === null && !wide) return res.status(403).json({ error: 'Teachers can post notices to their own halaqahs only.' });
      if (cid !== null && !(await canAccessClass(req, cid))) return res.status(403).json({ error: 'You can only post to your own halaqahs.' });
      const notice = await prisma.notice.create({
        data: {
          schoolId: req.schoolId, title: v.title, content: v.content, audience: v.audience, category: v.category,
          isPinned: wide ? v.isPinned : false, expiresAt: v.expiresAt, authorId: req.user.id
        }
      });
      const recipients = await recipientsFor(req, v.audience);
      res.status(201).json({ notice, recipients: recipients.length });

      // Push is best effort and never delays or fails the post.
      try {
        const { sendNotification } = require('../services/PushService');
        const payload = { title: v.category === 'urgent' ? `Urgent: ${v.title}` : v.title, body: v.content.slice(0, 120), url: '/dashboard/quran-notices' };
        for (const uid of recipients) sendNotification(uid, req.schoolId, payload).catch(() => {});
      } catch (e) { /* push not configured */ }

      logAction({
        schoolId: req.schoolId, userId: req.user.id, action: 'CREATE', resource: 'NOTICE',
        details: { noticeId: notice.id, title: notice.title, audience: notice.audience, recipients: recipients.length },
        ipAddress: req.ip
      });
    } catch (error) {
      console.error('Quran notice create error:', error);
      if (!res.headersSent) res.status(500).json({ error: 'Failed to post the notice' });
    }
  });

  router.delete('/notices/:id', authenticate, authorize(POST_ROLES), staffTracker, async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid notice' });
      const n = await prisma.notice.findFirst({ where: { id, schoolId: req.schoolId }, select: { id: true, authorId: true } });
      if (!n) return res.status(404).json({ error: 'Notice not found' });
      if (!SEE_ALL.includes(req.user.role) && n.authorId !== req.user.id) return res.status(403).json({ error: 'You can only remove your own notices.' });
      await prisma.notice.delete({ where: { id } });
      res.json({ message: 'Notice removed' });
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'DELETE', resource: 'NOTICE', details: { noticeId: id }, ipAddress: req.ip });
    } catch (error) {
      console.error('Quran notice delete error:', error);
      res.status(500).json({ error: 'Failed to remove the notice' });
    }
  });

  router.helpers = { canSeeNotice, readNotice, classIdOf };
  return router;
};
module.exports.helpers = { canSeeNotice, readNotice, classIdOf };
