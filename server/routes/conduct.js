const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { logAction } = require('../utils/audit');
const { teacherCanSeeClass } = require('../utils/reportClass');

// Discipline and welfare records are sensitive. Who may do what:
//   admin, principal, sub_admin  read everything (a sub admin only inside their own sections), review, delete
//   teacher                      report an incident or commendation for a student in a class they teach, and see only their own reports
//   everyone else (accountant, exam officer, parents, students, ...) gets nothing
// Unlike the shared authorize(), this has no superadmin bypass: running the platform does not
// entitle anyone to read a school's discipline records.
const authorize = (roles) => (req, res, next) => (
  req.user && roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Insufficient permissions' })
);

const REVIEWERS = ['admin', 'principal', 'sub_admin'];
const REPORTERS = [...REVIEWERS, 'teacher'];

const KINDS = ['incident', 'commendation'];
const SEVERITIES = ['minor', 'moderate', 'serious'];
const STATUSES = ['open', 'reviewed', 'closed'];
const CATEGORIES = {
  incident: ['Lateness', 'Absenteeism', 'Disrespect', 'Fighting', 'Bullying', 'Cheating', 'Damage to property', 'Uniform or appearance', 'Phone or banned item', 'Other'],
  commendation: ['Academic excellence', 'Good conduct', 'Leadership', 'Sports', 'Helpfulness', 'Improvement', 'Other']
};

const clean = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const cleanLong = (v, max) => String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, max);
const className = (c) => (c ? `${c.name}${c.arm ? ` ${c.arm}` : ''}`.trim() : '');
const isReviewer = (req) => REVIEWERS.includes(req.user.role);

const shape = (r) => ({
  id: r.id,
  kind: r.kind,
  category: r.category,
  severity: r.severity,
  occurredAt: r.occurredAt,
  description: r.description,
  actionTaken: r.actionTaken,
  status: r.status,
  parentNotified: r.parentNotified,
  sharedWithParent: !!r.sharedWithParent,
  sharedAt: r.sharedAt || null,
  parentNote: r.parentNote || '',
  parentSeenAt: r.parentSeenAt || null,
  studentId: r.studentId,
  studentName: r.student && r.student.user ? `${r.student.user.firstName} ${r.student.user.lastName}`.trim() : 'Student',
  admissionNumber: r.student ? r.student.admissionNumber : '',
  className: r.student ? className(r.student.classModel) : '',
  reportedBy: r.reportedBy ? `${r.reportedBy.firstName} ${r.reportedBy.lastName}`.trim() : '',
  reviewedAt: r.reviewedAt
});

const INCLUDE = {
  student: { select: { admissionNumber: true, user: { select: { firstName: true, lastName: true } }, classModel: { select: { name: true, arm: true } } } },
  reportedBy: { select: { firstName: true, lastName: true } }
};

// Can this person act on this student? Sub admins: their sections. Teachers: classes they teach.
async function studentFor(req, studentId) {
  const student = await prisma.student.findFirst({
    where: { id: studentId, schoolId: req.schoolId, isDeleted: false },
    select: { id: true, classId: true }
  });
  if (!student) return { error: [404, 'Student not found'] };
  if (req.user.role === 'sub_admin' && Array.isArray(req.allowedClassIds) && !req.allowedClassIds.includes(student.classId)) {
    return { error: [403, 'This student is outside your sections'] };
  }
  if (req.user.role === 'teacher' && !(await teacherCanSeeClass(prisma, req.user.id, student.classId, req.schoolId))) {
    return { error: [403, 'You can only report on students in classes you teach'] };
  }
  return { student };
}

const scopeWhere = (req) => {
  const where = { schoolId: req.schoolId, isDeleted: false };
  if (req.user.role === 'teacher') where.reportedById = req.user.id;
  if (req.user.role === 'sub_admin' && Array.isArray(req.allowedClassIds)) where.student = { classId: { in: req.allowedClassIds } };
  return where;
};

router.get('/options', authorize(REPORTERS), (req, res) => {
  res.json({ kinds: KINDS, severities: SEVERITIES, statuses: STATUSES, categories: CATEGORIES });
});

// Student picker for the form: reviewers see the school (sub admin: their sections), a teacher only the classes they teach
router.get('/students', authorize(REPORTERS), async (req, res) => {
  try {
    const q = clean(req.query.q, 60);
    if (q.length < 2) return res.json([]);
    const where = { schoolId: req.schoolId, isDeleted: false, status: 'active' };
    if (req.user.role === 'sub_admin' && Array.isArray(req.allowedClassIds)) where.classId = { in: req.allowedClassIds };
    if (req.user.role === 'teacher') {
      const [own, assigned] = await Promise.all([
        prisma.class.findMany({ where: { schoolId: req.schoolId, classTeacherId: req.user.id }, select: { id: true } }),
        prisma.teacherAssignment.findMany({ where: { schoolId: req.schoolId, teacherId: req.user.id }, select: { classSubject: { select: { classId: true } } } })
      ]);
      const ids = new Set(own.map(c => c.id));
      assigned.forEach(a => a.classSubject && ids.add(a.classSubject.classId));
      where.classId = { in: [...ids] };
    }
    const tokens = q.split(/\s+/).slice(0, 3);
    where.AND = tokens.map(t => ({ OR: [
      { admissionNumber: { contains: t, mode: 'insensitive' } },
      { user: { firstName: { contains: t, mode: 'insensitive' } } },
      { user: { lastName: { contains: t, mode: 'insensitive' } } }
    ] }));
    const rows = await prisma.student.findMany({
      where, take: 8,
      select: { id: true, admissionNumber: true, user: { select: { firstName: true, lastName: true } }, classModel: { select: { name: true, arm: true } } }
    });
    res.json(rows.map(r => ({
      id: r.id, admissionNumber: r.admissionNumber,
      name: r.user ? `${r.user.firstName} ${r.user.lastName}`.trim() : 'Student',
      className: className(r.classModel)
    })));
  } catch (err) {
    console.error('[Conduct] students', err);
    res.status(500).json({ error: 'Search failed' });
  }
});

// List. Filters: kind, status, studentId. A teacher only ever gets their own reports.
router.get('/', authorize(REPORTERS), async (req, res) => {
  try {
    const where = scopeWhere(req);
    if (KINDS.includes(req.query.kind)) where.kind = req.query.kind;
    if (STATUSES.includes(req.query.status)) where.status = req.query.status;
    const sid = parseInt(req.query.studentId, 10);
    if (Number.isInteger(sid)) where.studentId = sid;
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 200);

    const rows = await prisma.conductRecord.findMany({ where, include: INCLUDE, orderBy: { occurredAt: 'desc' }, take: limit });
    res.json(rows.map(shape));
  } catch (error) {
    console.error('[Conduct] list', error);
    res.status(500).json({ error: 'Could not load the records' });
  }
});

// One student's full history (reviewers only; every look is written to the audit log)
router.get('/student/:studentId', authorize(REVIEWERS), async (req, res) => {
  try {
    const studentId = parseInt(req.params.studentId, 10);
    if (!Number.isInteger(studentId)) return res.status(400).json({ error: 'Invalid student' });
    const { student, error } = await studentFor(req, studentId);
    if (error) return res.status(error[0]).json({ error: error[1] });

    const rows = await prisma.conductRecord.findMany({
      where: { schoolId: req.schoolId, studentId: student.id, isDeleted: false },
      include: INCLUDE, orderBy: { occurredAt: 'desc' }
    });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'VIEW', resource: 'CONDUCT_HISTORY', details: { studentId: student.id }, ipAddress: req.ip });
    res.json(rows.map(shape));
  } catch (err) {
    console.error('[Conduct] history', err);
    res.status(500).json({ error: 'Could not load the history' });
  }
});

router.post('/', authorize(REPORTERS), async (req, res) => {
  try {
    const b = req.body || {};
    const studentId = parseInt(b.studentId, 10);
    if (!Number.isInteger(studentId)) return res.status(400).json({ error: 'Choose a student' });
    const kind = KINDS.includes(b.kind) ? b.kind : null;
    if (!kind) return res.status(400).json({ error: 'Kind must be incident or commendation' });
    const category = clean(b.category, 60);
    if (!category) return res.status(400).json({ error: 'Choose a category' });
    const description = cleanLong(b.description, 2000);
    if (description.length < 5) return res.status(400).json({ error: 'Describe what happened (at least a few words)' });
    let severity = null;
    if (kind === 'incident') {
      severity = SEVERITIES.includes(b.severity) ? b.severity : 'minor';
    }
    let occurredAt = b.occurredAt ? new Date(b.occurredAt) : new Date();
    if (Number.isNaN(occurredAt.getTime())) return res.status(400).json({ error: 'Invalid date' });
    if (occurredAt.getTime() > Date.now() + 24 * 3600 * 1000) return res.status(400).json({ error: 'The date cannot be in the future' });

    const { student, error } = await studentFor(req, studentId);
    if (error) return res.status(error[0]).json({ error: error[1] });

    const data = { schoolId: req.schoolId, studentId: student.id, kind, category, severity, occurredAt, description, reportedById: req.user.id };
    // Only a reviewer records the decision when logging
    if (isReviewer(req)) {
      if (b.actionTaken) data.actionTaken = cleanLong(b.actionTaken, 1000);
      data.parentNotified = b.parentNotified === true;
    }
    const row = await prisma.conductRecord.create({ data, include: INCLUDE });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'CREATE', resource: 'CONDUCT_RECORD', details: { id: row.id, studentId: student.id, kind, severity }, ipAddress: req.ip });
    res.status(201).json(shape(row));
  } catch (err) {
    console.error('[Conduct] create', err);
    res.status(500).json({ error: 'Could not save the record' });
  }
});

// Review: the decision taken, status, severity, whether parents were told
router.put('/:id', authorize(REVIEWERS), async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid record' });
    const existing = await prisma.conductRecord.findFirst({ where: { id, schoolId: req.schoolId, isDeleted: false }, include: { student: { select: { classId: true } } } });
    if (!existing) return res.status(404).json({ error: 'Record not found' });
    if (req.user.role === 'sub_admin' && Array.isArray(req.allowedClassIds) && !req.allowedClassIds.includes(existing.student.classId)) {
      return res.status(403).json({ error: 'This student is outside your sections' });
    }

    const b = req.body || {};
    const data = {};
    if (b.status !== undefined) {
      if (!STATUSES.includes(b.status)) return res.status(400).json({ error: 'Invalid status' });
      data.status = b.status;
    }
    if (b.severity !== undefined && existing.kind === 'incident') {
      if (!SEVERITIES.includes(b.severity)) return res.status(400).json({ error: 'Invalid severity' });
      data.severity = b.severity;
    }
    if (b.actionTaken !== undefined) data.actionTaken = cleanLong(b.actionTaken, 1000) || null;
    if (b.parentNotified !== undefined) data.parentNotified = b.parentNotified === true;
    if (b.parentNote !== undefined) data.parentNote = cleanLong(b.parentNote, 1000) || null;

    // Release to the parent dashboard. An incident still under review (status "open") is not released.
    if (b.sharedWithParent !== undefined) {
      if (b.sharedWithParent === true) {
        const nextStatus = data.status || existing.status;
        if (existing.kind === 'incident' && nextStatus === 'open') {
          return res.status(400).json({ error: 'Review the incident (set the status to Reviewed or Closed) before sharing it with the parent' });
        }
        if (!existing.sharedWithParent) {
          data.sharedWithParent = true;
          data.sharedAt = new Date();
          data.sharedById = req.user.id;
          data.parentSeenAt = null;
          data.parentSeenById = null;
          data.parentNotified = true;
        }
      } else if (existing.sharedWithParent) {
        data.sharedWithParent = false;
        data.sharedAt = null;
        data.sharedById = null;
        data.parentSeenAt = null;
        data.parentSeenById = null;
      }
    } else if (existing.sharedWithParent && existing.kind === 'incident' && data.status === 'open') {
      return res.status(400).json({ error: 'This record is shared with the parent. Stop sharing it before setting it back to Open' });
    }
    if (Object.keys(data).length === 0) return res.status(400).json({ error: 'Nothing to change' });
    data.reviewedById = req.user.id;
    data.reviewedAt = new Date();

    const row = await prisma.conductRecord.update({ where: { id }, data, include: INCLUDE });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'CONDUCT_RECORD', details: { id, changed: Object.keys(data).filter(k => !k.startsWith('review')), ...(data.sharedWithParent !== undefined ? { sharedWithParent: data.sharedWithParent } : {}) }, ipAddress: req.ip });
    res.json(shape(row));
  } catch (err) {
    console.error('[Conduct] update', err);
    res.status(500).json({ error: 'Could not update the record' });
  }
});

// Removing a record is hidden, never erased, and logged
router.delete('/:id', authorize(REVIEWERS), async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid record' });
    const existing = await prisma.conductRecord.findFirst({ where: { id, schoolId: req.schoolId, isDeleted: false }, include: { student: { select: { classId: true } } } });
    if (!existing) return res.status(404).json({ error: 'Record not found' });
    if (req.user.role === 'sub_admin' && Array.isArray(req.allowedClassIds) && !req.allowedClassIds.includes(existing.student.classId)) {
      return res.status(403).json({ error: 'This student is outside your sections' });
    }
    await prisma.conductRecord.update({ where: { id }, data: { isDeleted: true, reviewedById: req.user.id, reviewedAt: new Date() } });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'DELETE', resource: 'CONDUCT_RECORD', details: { id, studentId: existing.studentId }, ipAddress: req.ip });
    res.json({ success: true });
  } catch (err) {
    console.error('[Conduct] delete', err);
    res.status(500).json({ error: 'Could not remove the record' });
  }
});

module.exports = router;
