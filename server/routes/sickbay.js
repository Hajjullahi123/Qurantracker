const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { logAction } = require('../utils/audit');
const { clean, cleanLong, fullName, className, parseId, searchStudents, outsideSections } = require('../utils/ops');

// Sickbay visits are health data: admin, principal and sub_admin (own sections only). Every view and change is logged.
// No superadmin bypass: running the platform does not entitle anyone to read a school's health records.
const authorize = (roles) => (req, res, next) => (
  req.user && roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Insufficient permissions' })
);
const STAFF = ['admin', 'principal', 'sub_admin'];
const OUTCOMES = { returned_to_class: 'Returned to class', rested: 'Rested in the sickbay', sent_home: 'Sent home', referred: 'Referred to a clinic or hospital' };

const INCLUDE = { student: { select: { admissionNumber: true, classId: true, user: { select: { firstName: true, lastName: true } }, classModel: { select: { name: true, arm: true } } } } };
const shape = (v) => ({
  id: v.id, studentId: v.studentId,
  studentName: fullName(v.student && v.student.user) || 'Student',
  admissionNumber: v.student ? v.student.admissionNumber : '',
  className: v.student ? className(v.student.classModel) : '',
  visitedAt: v.visitedAt, complaint: v.complaint, treatment: v.treatment || '',
  outcome: v.outcome, outcomeLabel: OUTCOMES[v.outcome] || v.outcome, parentNotified: !!v.parentNotified
});
const scopeWhere = (req) => {
  const where = { schoolId: req.schoolId, isDeleted: false };
  if (req.user.role === 'sub_admin' && Array.isArray(req.allowedClassIds)) where.student = { classId: { in: req.allowedClassIds } };
  return where;
};

router.get('/options', authorize(STAFF), (req, res) => {
  res.json({ outcomes: Object.entries(OUTCOMES).map(([value, label]) => ({ value, label })) });
});
router.get('/students', authorize(STAFF), async (req, res) => {
  try { res.json(await searchStudents(prisma, req, req.query.q)); } catch (err) { console.error('[Sickbay] search', err); res.status(500).json({ error: 'Search failed' }); }
});

router.get('/', authorize(STAFF), async (req, res) => {
  try {
    const where = scopeWhere(req);
    const sid = parseId(req.query.studentId);
    if (sid !== null) where.studentId = sid;
    const rows = await prisma.sickbayVisit.findMany({ where, include: INCLUDE, orderBy: { visitedAt: 'desc' }, take: Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 200) });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'VIEW', resource: 'SICKBAY', details: sid !== null ? { studentId: sid } : {}, ipAddress: req.ip });
    res.json(rows.map(shape));
  } catch (err) {
    console.error('[Sickbay] list', err);
    res.status(500).json({ error: 'Could not load the visits' });
  }
});

router.post('/', authorize(STAFF), async (req, res) => {
  try {
    const b = req.body || {};
    const studentId = parseId(b.studentId);
    if (studentId === null) return res.status(400).json({ error: 'Choose a student' });
    const complaint = cleanLong(b.complaint, 1000);
    if (complaint.length < 3) return res.status(400).json({ error: 'Describe the complaint' });
    const outcome = b.outcome === undefined ? 'returned_to_class' : b.outcome;
    if (!Object.prototype.hasOwnProperty.call(OUTCOMES, outcome)) return res.status(400).json({ error: 'Invalid outcome' });
    const visitedAt = b.visitedAt ? new Date(b.visitedAt) : new Date();
    if (Number.isNaN(visitedAt.getTime())) return res.status(400).json({ error: 'Invalid date' });
    if (visitedAt.getTime() > Date.now() + 24 * 3600 * 1000) return res.status(400).json({ error: 'The date cannot be in the future' });

    const student = await prisma.student.findFirst({ where: { id: studentId, schoolId: req.schoolId, isDeleted: false }, select: { id: true, classId: true } });
    if (!student) return res.status(404).json({ error: 'Student not found' });
    if (outsideSections(req, student.classId)) return res.status(403).json({ error: 'This student is outside your sections' });

    const row = await prisma.sickbayVisit.create({
      data: { schoolId: req.schoolId, studentId, visitedAt, complaint, treatment: cleanLong(b.treatment, 1000) || null, outcome, parentNotified: b.parentNotified === true, recordedById: req.user.id },
      include: INCLUDE
    });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'CREATE', resource: 'SICKBAY', details: { id: row.id, studentId, outcome }, ipAddress: req.ip });
    res.status(201).json(shape(row));
  } catch (err) {
    console.error('[Sickbay] create', err);
    res.status(500).json({ error: 'Could not save the visit' });
  }
});

router.put('/:id', authorize(STAFF), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Invalid visit' });
    const existing = await prisma.sickbayVisit.findFirst({ where: { id, schoolId: req.schoolId, isDeleted: false }, include: INCLUDE });
    if (!existing) return res.status(404).json({ error: 'Visit not found' });
    if (outsideSections(req, existing.student.classId)) return res.status(403).json({ error: 'This student is outside your sections' });
    const b = req.body || {};
    const data = {};
    if (b.treatment !== undefined) data.treatment = cleanLong(b.treatment, 1000) || null;
    if (b.outcome !== undefined) {
      if (!Object.prototype.hasOwnProperty.call(OUTCOMES, b.outcome)) return res.status(400).json({ error: 'Invalid outcome' });
      data.outcome = b.outcome;
    }
    if (b.parentNotified !== undefined) data.parentNotified = b.parentNotified === true;
    if (Object.keys(data).length === 0) return res.status(400).json({ error: 'Nothing to change' });
    const row = await prisma.sickbayVisit.update({ where: { id }, data, include: INCLUDE });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'SICKBAY', details: { id, changed: Object.keys(data) }, ipAddress: req.ip });
    res.json(shape(row));
  } catch (err) {
    console.error('[Sickbay] update', err);
    res.status(500).json({ error: 'Could not update the visit' });
  }
});

router.delete('/:id', authorize(STAFF), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Invalid visit' });
    const existing = await prisma.sickbayVisit.findFirst({ where: { id, schoolId: req.schoolId, isDeleted: false }, include: INCLUDE });
    if (!existing) return res.status(404).json({ error: 'Visit not found' });
    if (outsideSections(req, existing.student.classId)) return res.status(403).json({ error: 'This student is outside your sections' });
    await prisma.sickbayVisit.update({ where: { id }, data: { isDeleted: true } });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'DELETE', resource: 'SICKBAY', details: { id, studentId: existing.studentId }, ipAddress: req.ip });
    res.json({ success: true });
  } catch (err) {
    console.error('[Sickbay] delete', err);
    res.status(500).json({ error: 'Could not remove the visit' });
  }
});

module.exports = router;
