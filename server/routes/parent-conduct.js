const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { logAction } = require('../utils/audit');

// What a parent may see of discipline and welfare records.
//   Only records that staff have released ("shared with parent"), only for the parent's own children
//   in this school, and never the reporter's name or anything staff wrote only for themselves.
//   A parent can mark a record as seen; that is the only thing they can change.
// Staff and everyone without a parent profile get 403 here; the staff side lives in routes/conduct.js.

const className = (c) => (c ? `${c.name}${c.arm ? ` ${c.arm}` : ''}`.trim() : '');

async function wardIds(req) {
  const parent = await prisma.parent.findUnique({ where: { userId: req.user.id }, select: { id: true } });
  if (!parent) return null;
  const wards = await prisma.student.findMany({
    where: { parentId: parent.id, schoolId: req.schoolId, isDeleted: false },
    select: { id: true }
  });
  return wards.map(w => w.id);
}

const parentOnly = async (req, res, next) => {
  try {
    const ids = await wardIds(req);
    if (!ids) return res.status(403).json({ error: 'Only parents can view this' });
    req.wardIds = ids;
    next();
  } catch (err) {
    console.error('[ParentConduct] auth', err);
    res.status(500).json({ error: 'Could not check access' });
  }
};

const shape = (r) => ({
  id: r.id,
  kind: r.kind,
  category: r.category,
  severity: r.kind === 'incident' ? r.severity : null,
  occurredAt: r.occurredAt,
  description: r.description,
  actionTaken: r.actionTaken || '',
  schoolNote: r.parentNote || '',
  sharedAt: r.sharedAt,
  seenAt: r.parentSeenAt || null,
  studentId: r.studentId,
  studentName: r.student && r.student.user ? `${r.student.user.firstName} ${r.student.user.lastName}`.trim() : 'Your child',
  className: r.student ? className(r.student.classModel) : ''
});

const visibleWhere = (req) => ({
  schoolId: req.schoolId,
  studentId: { in: req.wardIds },
  sharedWithParent: true,
  isDeleted: false
});

// Number of released records this parent has not opened yet (drives the badge)
router.get('/unread-count', parentOnly, async (req, res) => {
  try {
    if (req.wardIds.length === 0) return res.json({ count: 0 });
    const count = await prisma.conductRecord.count({ where: { ...visibleWhere(req), parentSeenAt: null } });
    res.json({ count });
  } catch (err) {
    console.error('[ParentConduct] count', err);
    res.status(500).json({ error: 'Could not load' });
  }
});

router.get('/', parentOnly, async (req, res) => {
  try {
    if (req.wardIds.length === 0) return res.json([]);
    const rows = await prisma.conductRecord.findMany({
      where: visibleWhere(req),
      include: { student: { select: { user: { select: { firstName: true, lastName: true } }, classModel: { select: { name: true, arm: true } } } } },
      orderBy: { sharedAt: 'desc' },
      take: 200
    });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'VIEW', resource: 'CONDUCT_PARENT', details: { records: rows.length }, ipAddress: req.ip });
    res.json(rows.map(shape));
  } catch (err) {
    console.error('[ParentConduct] list', err);
    res.status(500).json({ error: 'Could not load the records' });
  }
});

// "I have seen this". The first time is kept; seeing it again changes nothing.
router.post('/:id/seen', parentOnly, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid record' });
    const rec = await prisma.conductRecord.findFirst({ where: { id, ...visibleWhere(req) } });
    if (!rec) return res.status(404).json({ error: 'Record not found' });
    if (!rec.parentSeenAt) {
      await prisma.conductRecord.update({ where: { id }, data: { parentSeenAt: new Date(), parentSeenById: req.user.id } });
      await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'CONDUCT_PARENT_SEEN', details: { id }, ipAddress: req.ip });
    }
    res.json({ success: true });
  } catch (err) {
    console.error('[ParentConduct] seen', err);
    res.status(500).json({ error: 'Could not save' });
  }
});

module.exports = router;
