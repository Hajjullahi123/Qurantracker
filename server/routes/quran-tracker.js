const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { isStaff, requireStudentAccess } = require('../utils/access');
const { readTags } = require('../utils/tajweedTags');
const { logAction } = require('../utils/audit');
const Q = require('../utils/quranData');
const familyModule = require('./quran-family');
const familyHelpers = familyModule.helpers;

// ---------------------------------------------------------------------------
// Allowed values. Existing records use 'memorization' / 'revision'; the Hifz
// lesson types (Sabaq = new lesson, Sabqi = recent revision, Manzil = old revision)
// and assessment types are accepted so the tracker can grow without another change here.
// ---------------------------------------------------------------------------
const RECORD_TYPES = ['memorization', 'revision', 'sabaq', 'sabqi', 'manzil', 'tajweed', 'recitation'];
const STATUSES = ['Poor', 'Fair', 'Good', 'Excellent'];
const PERIODS = ['daily', 'weekly', 'monthly', 'termly'];
const MAX_QURAN_PAGES = 604; // pages in the standard Madinah mushaf
const MAX_BULK_STUDENTS = 300;

// Roles that may open the tracker at all. Other staff roles (accountant, HR, ...) have no business here.
const TRACKER_STAFF = ['admin', 'superadmin', 'principal', 'sub_admin', 'teacher'];
const WRITE_ROLES = ['admin', 'teacher'];
const FULL_ACCESS = ['admin', 'superadmin', 'principal'];
const QURAN_SUBJECT = { OR: ['quran', "qur'an", 'hifz', 'tilawa', 'tajweed'].map(n => ({ name: { contains: n, mode: 'insensitive' } })) };

// ---- school-level module switch ----------------------------------------------
// School.quranModule: null = legacy behaviour, true = on, false = switched off by the platform owner.
const moduleCache = new Map(); // schoolId -> { value, at }
const MODULE_TTL_MS = 60 * 1000;
async function quranModuleFlag(schoolId) {
  if (require('../config/brand').QURAN_ONLY) return true; // the module is always on in this product
  const hit = moduleCache.get(schoolId);
  if (hit && Date.now() - hit.at < MODULE_TTL_MS) return hit.value;
  const row = await prisma.school.findUnique({ where: { id: schoolId }, select: { quranModule: true } });
  const value = row ? (row.quranModule ?? null) : null;
  moduleCache.set(schoolId, { value, at: Date.now() });
  return value;
}
const clearModuleCache = schoolId => (schoolId ? moduleCache.delete(schoolId) : moduleCache.clear());

router.use(async (req, res, next) => {
  try {
    if (!req.user || req.user.role === 'superadmin' || !req.schoolId) return next();
    if ((await quranModuleFlag(req.schoolId)) === false) {
      return res.status(403).json({ error: "The Qur'an module is not enabled for this school." });
    }
    next();
  } catch (error) {
    console.error('Quran module check failed:', error);
    next(); // never lock a school out because the flag could not be read
  }
});

// ---- small parsing helpers -------------------------------------------------
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const blank = v => v === undefined || v === null || v === '';

// undefined = leave alone, null = clear, number = set. Returns NaN for bad input.
const optInt = (body, key) => {
  if (!has(body, key)) return undefined;
  if (blank(body[key])) return null;
  const n = Number(body[key]);
  return Number.isInteger(n) ? n : NaN;
};
const optFloat = (body, key) => {
  if (!has(body, key)) return undefined;
  if (blank(body[key])) return null;
  const n = Number(body[key]);
  return Number.isFinite(n) ? n : NaN;
};
const optText = (body, key, max = 500) => {
  if (!has(body, key)) return undefined;
  if (blank(body[key])) return null;
  return String(body[key]).trim().slice(0, max) || null;
};
const parseDate = v => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

// Checks the optional Quran position fields shared by records and targets. Returns an error string or null.
function checkPosition(p) {
  for (const k of ['juz', 'ayahStart', 'ayahEnd', 'pages', 'juzStart', 'juzEnd', 'pagesCount']) {
    if (p[k] !== undefined && p[k] !== null && Number.isNaN(p[k])) return `${k} must be a number`;
  }
  for (const k of ['juz', 'juzStart', 'juzEnd']) {
    if (p[k] != null && (p[k] < 1 || p[k] > 30)) return 'Juz must be between 1 and 30';
  }
  if (p.juzStart != null && p.juzEnd != null && p.juzEnd < p.juzStart) return 'Juz end cannot be before juz start';
  for (const k of ['ayahStart', 'ayahEnd']) {
    if (p[k] != null && (p[k] < 1 || p[k] > 286)) return 'Ayah must be between 1 and 286';
  }
  if (p.ayahStart != null && p.ayahEnd != null && p.ayahEnd < p.ayahStart) return 'Ayah end cannot be before ayah start';
  for (const k of ['pages', 'pagesCount']) {
    if (p[k] != null && (p[k] <= 0 || p[k] > MAX_QURAN_PAGES)) return `Pages must be between 0 and ${MAX_QURAN_PAGES}`;
  }
  return null;
}

// ---- access helpers --------------------------------------------------------
// Is the teacher the class teacher, assigned to a Qur'an subject in that class, or head of the Qur'an department?
async function teacherHasClass(user, schoolId, classId) {
  const cls = await prisma.class.findFirst({
    where: { id: classId, schoolId },
    select: { classTeacherId: true }
  });
  if (!cls) return false;
  if (cls.classTeacherId === user.id) return true;
  const assignment = await prisma.teacherAssignment.findFirst({
    where: {
      teacherId: user.id, schoolId,
      classSubject: { classId, subject: QURAN_SUBJECT }
    },
    select: { id: true }
  });
  if (assignment) return true;
  const dept = await prisma.department.findFirst({ where: { headId: user.id, schoolId }, select: { name: true } });
  return !!dept && /qur'?an/i.test(dept.name);
}

// May this staff user work with this class? (admin/principal: any class in the school; sub-admin: own sections; teacher: own classes)
async function canAccessClass(req, classId) {
  if (!Number.isInteger(classId)) return false;
  const role = req.user.role;
  if (FULL_ACCESS.includes(role)) {
    const exists = await prisma.class.findFirst({ where: { id: classId, schoolId: req.schoolId }, select: { id: true } });
    return !!exists;
  }
  if (role === 'sub_admin') return (req.allowedClassIds || []).includes(classId);
  if (role === 'teacher') return teacherHasClass(req.user, req.schoolId, classId);
  return false;
}

// Loads a student of this school and checks the caller may work with that student's class.
async function accessibleStudent(req, studentId) {
  if (!Number.isInteger(studentId)) return null;
  const st = await prisma.student.findFirst({
    where: { id: studentId, schoolId: req.schoolId },
    select: { id: true, classId: true }
  });
  if (!st || !st.classId) return null;
  return (await canAccessClass(req, st.classId)) ? st : null;
}

const staffTracker = (req, res, next) => TRACKER_STAFF.includes(req.user?.role)
  ? next()
  : res.status(403).json({ error: 'Insufficient permissions' });

const denied = res => res.status(403).json({ error: 'You can only work with students in your own classes.' });

async function validRefs(req, { sessionId, termId, subjectId }) {
  if (sessionId != null && !(await prisma.academicSession.findFirst({ where: { id: sessionId, schoolId: req.schoolId }, select: { id: true } }))) return 'Unknown academic session';
  if (termId != null && !(await prisma.term.findFirst({ where: { id: termId, schoolId: req.schoolId }, select: { id: true } }))) return 'Unknown term';
  if (subjectId != null && !(await prisma.subject.findFirst({ where: { id: subjectId, schoolId: req.schoolId }, select: { id: true } }))) return 'Unknown subject';
  return null;
}

// Which classes may this staff user see in the tracker? (Prisma `where` for Class)
async function classWhereFor(req) {
  const role = req.user.role;
  if (FULL_ACCESS.includes(role)) return { schoolId: req.schoolId };
  if (role === 'sub_admin') return { schoolId: req.schoolId, id: { in: req.allowedClassIds || [-1] } };
  const dept = await prisma.department.findFirst({ where: { headId: req.user.id, schoolId: req.schoolId }, select: { name: true } });
  if (dept && /qur'?an/i.test(dept.name)) return { schoolId: req.schoolId };
  return {
    schoolId: req.schoolId,
    OR: [
      { classTeacherId: req.user.id },
      { subjects: { some: { subject: QURAN_SUBJECT, assignments: { some: { teacherId: req.user.id } } } } }
    ]
  };
}

// Classes the caller may use in the tracker (drives the class picker).
router.get('/my-classes', authenticate, staffTracker, async (req, res) => {
  try {
    const where = await classWhereFor(req);
    res.json(await prisma.class.findMany({ where, select: { id: true, name: true, arm: true }, orderBy: [{ name: 'asc' }, { arm: 'asc' }] }));
  } catch (error) {
    console.error('Error fetching Quran classes:', error);
    res.status(500).json({ error: 'Failed to fetch classes' });
  }
});

// ---- targets ---------------------------------------------------------------
// Targets for a class. Staff need access to the class; students and parents may read their own class.
router.get('/targets/:classId', authenticate, async (req, res) => {
  try {
    const classId = parseInt(req.params.classId);
    if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Invalid class' });

    if (isStaff(req.user)) {
      if (!TRACKER_STAFF.includes(req.user.role) || !(await canAccessClass(req, classId))) return denied(res);
    } else {
      const own = await prisma.student.findFirst({
        where: {
          schoolId: req.schoolId, classId,
          OR: [{ userId: req.user.id }, { parent: { userId: req.user.id } }]
        },
        select: { id: true }
      });
      if (!own) return res.status(403).json({ error: 'Access Denied' });
    }

    const where = { schoolId: req.schoolId, classId };
    const sessionId = parseInt(req.query.sessionId);
    const termId = parseInt(req.query.termId);
    if (Number.isInteger(sessionId)) where.academicSessionId = sessionId;
    if (Number.isInteger(termId)) where.termId = termId;

    const targets = await prisma.quranTarget.findMany({
      where,
      include: { subject: { select: { name: true } } },
      orderBy: { createdAt: 'desc' }
    });
    res.json(targets);
  } catch (error) {
    console.error('Error fetching targets:', error);
    res.status(500).json({ error: 'Failed to fetch targets' });
  }
});

// Create a target (Admin or Teacher)
router.post('/targets', authenticate, authorize(WRITE_ROLES), async (req, res) => {
  try {
    const b = req.body || {};
    const classId = parseInt(b.classId);
    const sessionId = parseInt(b.sessionId);
    const termId = parseInt(b.termId);

    if (!Number.isInteger(classId) || !Number.isInteger(sessionId) || !Number.isInteger(termId) || !b.targetType || !b.period || !b.startDate || !b.endDate) {
      return res.status(400).json({ error: 'Missing required configuration fields' });
    }
    if (!RECORD_TYPES.includes(b.targetType)) return res.status(400).json({ error: 'Unknown target type' });
    if (!PERIODS.includes(b.period)) return res.status(400).json({ error: 'Unknown target period' });

    const startDate = parseDate(b.startDate);
    const endDate = parseDate(b.endDate);
    if (!startDate || !endDate) return res.status(400).json({ error: 'Invalid start or end date' });
    if (endDate < startDate) return res.status(400).json({ error: 'End date cannot be before the start date' });

    const p = {
      juzStart: optInt(b, 'juzStart'), juzEnd: optInt(b, 'juzEnd'),
      ayahStart: optInt(b, 'ayahStart'), ayahEnd: optInt(b, 'ayahEnd'),
      pagesCount: optInt(b, 'pagesCount')
    };
    const posError = checkPosition(p);
    if (posError) return res.status(400).json({ error: posError });

    if (!(await canAccessClass(req, classId))) return denied(res);

    const subjectId = optInt(b, 'subjectId');
    if (Number.isNaN(subjectId)) return res.status(400).json({ error: 'Invalid subject' });
    const refError = await validRefs(req, { sessionId, termId, subjectId });
    if (refError) return res.status(400).json({ error: refError });

    const target = await prisma.quranTarget.create({
      data: {
        schoolId: req.schoolId,
        classId,
        academicSessionId: sessionId,
        termId,
        targetType: b.targetType,
        period: b.period,
        juzStart: p.juzStart ?? null,
        juzEnd: p.juzEnd ?? null,
        surahStart: optText(b, 'surahStart', 100) ?? null,
        surahEnd: optText(b, 'surahEnd', 100) ?? null,
        ayahStart: p.ayahStart ?? null,
        ayahEnd: p.ayahEnd ?? null,
        pagesCount: p.pagesCount ?? null,
        description: optText(b, 'description', 1000) ?? null,
        startDate,
        endDate,
        subjectId: subjectId ?? null
      }
    });

    res.status(201).json(target);

    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'CREATE',
      resource: 'QURAN_TARGET',
      details: { targetId: target.id, classId },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Error creating target:', error);
    res.status(500).json({ error: 'Failed to create target' });
  }
});

// Delete a target
router.delete('/targets/:id', authenticate, authorize(WRITE_ROLES), async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const target = Number.isInteger(id)
      ? await prisma.quranTarget.findFirst({ where: { id, schoolId: req.schoolId }, select: { id: true, classId: true } })
      : null;
    if (!target) return res.status(404).json({ error: 'Target not found' });
    if (!(await canAccessClass(req, target.classId))) return denied(res);

    await prisma.quranTarget.delete({ where: { id: target.id } });
    res.json({ message: 'Target deleted' });

    logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'DELETE', resource: 'QURAN_TARGET', details: { targetId: target.id, classId: target.classId }, ipAddress: req.ip });
  } catch (error) {
    console.error('Error deleting target:', error);
    res.status(500).json({ error: 'Failed to delete target' });
  }
});

// ---- records ---------------------------------------------------------------
// Staff may read the records of students in classes they can access; students and parents their own.
const recordsReadGuard = (req, res, next) => {
  if (!isStaff(req.user)) return requireStudentAccess(prisma)(req, res, next);
  if (!TRACKER_STAFF.includes(req.user.role)) return res.status(403).json({ error: 'Insufficient permissions' });
  accessibleStudent(req, parseInt(req.params.studentId))
    .then(st => (st ? next() : denied(res)))
    .catch(error => {
      console.error('Quran access check failed:', error);
      res.status(500).json({ error: 'Failed to check access' });
    });
};

router.get('/records/:studentId', authenticate, recordsReadGuard, async (req, res) => {
  try {
    const studentId = parseInt(req.params.studentId);

    const records = await prisma.quranRecord.findMany({
      where: { schoolId: req.schoolId, studentId },
      include: {
        teacher: { select: { firstName: true, lastName: true } },
        subject: { select: { name: true } }
      },
      orderBy: { date: 'desc' }
    });

    res.json(records);
  } catch (error) {
    console.error('Error fetching records:', error);
    res.status(500).json({ error: 'Failed to fetch records' });
  }
});

// Fields common to create and update. Returns { data } or { error }.
function readRecordBody(b, { requireType = true } = {}) {
  const p = {
    juz: optInt(b, 'juz'), ayahStart: optInt(b, 'ayahStart'), ayahEnd: optInt(b, 'ayahEnd'), pages: optFloat(b, 'pages')
  };
  if (requireType && (!b.date || !b.type || !b.status)) return { error: 'Date, type and status are required' };
  if (b.type !== undefined && !RECORD_TYPES.includes(b.type)) return { error: 'Unknown record type' };
  if (b.status !== undefined && !STATUSES.includes(b.status)) return { error: 'Unknown status' };

  let date;
  if (b.date !== undefined) {
    date = parseDate(b.date);
    if (!date) return { error: 'Invalid date' };
    if (date.getTime() > Date.now() + 24 * 3600 * 1000) return { error: 'Date cannot be in the future' };
  }
  const posError = checkPosition(p);
  if (posError) return { error: posError };
  const subjectId = optInt(b, 'subjectId');
  if (Number.isNaN(subjectId)) return { error: 'Invalid subject' };
  let tajweedTags;
  if (b.tajweedTags !== undefined) {
    const t = readTags(b.tajweedTags);
    if (t.error) return { error: t.error };
    tajweedTags = t.value;
  }

  // Surah: a picked number is checked against the real ayah counts; a legacy typed name is matched if it can be.
  let surah = optText(b, 'surah', 100);
  let surahNumber = optInt(b, 'surahNumber');
  if (Number.isNaN(surahNumber)) return { error: 'Invalid surah' };
  let info = null;
  if (surahNumber != null) {
    info = Q.surahInfo(surahNumber);
    if (!info) return { error: 'Unknown surah' };
  } else if (surah) {
    info = Q.surahByName(surah);
    if (info) surahNumber = info.n;
  }
  if (info) {
    const rangeError = Q.checkRange(info.n, p.ayahStart, p.ayahEnd);
    if (rangeError) return { error: rangeError };
    surah = info.en;
  } else if (surah === null) {
    surahNumber = null; // surah cleared
  }
  // Fill in the juz from the position when the caller did not choose one.
  let juz = p.juz;
  if (info && juz == null) juz = Q.juzOf(info.n, p.ayahStart || 1);

  return {
    data: {
      date, type: b.type, status: b.status,
      juz, ayahStart: p.ayahStart, ayahEnd: p.ayahEnd, pages: p.pages,
      surah, surahNumber, comments: optText(b, 'comments', 2000), subjectId, tajweedTags
    }
  };
}

// Add a progress record (Teacher)
router.post('/records', authenticate, authorize(WRITE_ROLES), async (req, res) => {
  try {
    const b = req.body || {};
    const studentId = parseInt(b.studentId);
    if (!Number.isInteger(studentId)) return res.status(400).json({ error: 'Student, date, type and status are required' });

    const parsed = readRecordBody(b);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const d = parsed.data;

    if (!(await accessibleStudent(req, studentId))) return denied(res);
    const refError = await validRefs(req, { subjectId: d.subjectId });
    if (refError) return res.status(400).json({ error: refError });

    const record = await prisma.quranRecord.create({
      data: {
        schoolId: req.schoolId,
        studentId,
        teacherId: req.user.id,
        date: d.date, type: d.type, status: d.status,
        juz: d.juz ?? null, surah: d.surah ?? null, surahNumber: d.surahNumber ?? null,
        ayahStart: d.ayahStart ?? null, ayahEnd: d.ayahEnd ?? null,
        pages: d.pages ?? null, comments: d.comments ?? null,
        subjectId: d.subjectId ?? null, tajweedTags: d.tajweedTags ?? ''
      }
    });

    res.status(201).json(record);

    logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'CREATE', resource: 'QURAN_RECORD', details: { recordId: record.id, studentId }, ipAddress: req.ip });
  } catch (error) {
    console.error('Error creating record:', error);
    res.status(500).json({ error: 'Failed to create record' });
  }
});

// Add bulk progress records (Teacher)
router.post('/records/bulk', authenticate, authorize(WRITE_ROLES), async (req, res) => {
  try {
    const b = req.body || {};
    if (!Array.isArray(b.studentIds) || b.studentIds.length === 0) {
      return res.status(400).json({ error: 'Students, date, type and status are required' });
    }
    const studentIds = [...new Set(b.studentIds.map(n => parseInt(n)))];
    if (studentIds.some(n => !Number.isInteger(n))) return res.status(400).json({ error: 'Invalid student list' });
    if (studentIds.length > MAX_BULK_STUDENTS) return res.status(400).json({ error: `At most ${MAX_BULK_STUDENTS} students at a time` });

    const parsed = readRecordBody(b);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const d = parsed.data;

    // Every student must be in this school and in a class the caller may work with.
    const students = await prisma.student.findMany({
      where: { id: { in: studentIds }, schoolId: req.schoolId },
      select: { id: true, classId: true }
    });
    if (students.length !== studentIds.length) return res.status(400).json({ error: 'Some students were not found in this school' });
    for (const classId of new Set(students.map(s => s.classId))) {
      if (!classId || !(await canAccessClass(req, classId))) return denied(res);
    }
    const refError = await validRefs(req, { subjectId: d.subjectId });
    if (refError) return res.status(400).json({ error: refError });

    const records = await prisma.quranRecord.createMany({
      data: studentIds.map(studentId => ({
        schoolId: req.schoolId,
        studentId,
        teacherId: req.user.id,
        date: d.date, type: d.type, status: d.status,
        juz: d.juz ?? null, surah: d.surah ?? null, surahNumber: d.surahNumber ?? null,
        ayahStart: d.ayahStart ?? null, ayahEnd: d.ayahEnd ?? null,
        tajweedTags: d.tajweedTags ?? '', pages: d.pages ?? null, comments: d.comments ?? null,
        subjectId: d.subjectId ?? null
      }))
    });

    res.status(201).json({ count: records.count });

    logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'BATCH_CREATE', resource: 'QURAN_RECORD', details: { count: records.count, studentIds }, ipAddress: req.ip });
  } catch (error) {
    console.error('Error creating bulk records:', error);
    res.status(500).json({ error: 'Failed to create bulk records' });
  }
});

// Class progress summary. Without dates it covers the last 180 days, not the whole history.
router.get('/class-summary/:classId', authenticate, staffTracker, async (req, res) => {
  try {
    const classId = parseInt(req.params.classId);
    if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Invalid class' });
    if (!(await canAccessClass(req, classId))) return denied(res);

    const start = req.query.startDate ? parseDate(req.query.startDate) : new Date(Date.now() - 180 * 24 * 3600 * 1000);
    const end = req.query.endDate ? parseDate(req.query.endDate) : undefined;
    if (!start || (req.query.endDate && !end)) return res.status(400).json({ error: 'Invalid date range' });

    const students = await prisma.student.findMany({
      where: { schoolId: req.schoolId, classId, status: 'active' },
      include: {
        user: { select: { firstName: true, lastName: true } },
        quranRecords: {
          where: { schoolId: req.schoolId, date: { gte: start, lte: end } },
          include: { subject: { select: { name: true } } },
          orderBy: { date: 'desc' }
        }
      }
    });

    res.json(students);
  } catch (error) {
    console.error('Error fetching class summary:', error);
    res.status(500).json({ error: 'Failed to fetch class summary' });
  }
});

// A teacher may change only records they wrote, unless they are the class teacher (or an admin).
async function loadEditableRecord(req, res) {
  const id = parseInt(req.params.id);
  const record = Number.isInteger(id)
    ? await prisma.quranRecord.findFirst({ where: { id, schoolId: req.schoolId }, select: { id: true, studentId: true, teacherId: true, audioUrl: true } })
    : null;
  if (!record) { res.status(404).json({ error: 'Record not found' }); return null; }

  const student = await accessibleStudent(req, record.studentId);
  if (!student) { denied(res); return null; }

  if (req.user.role === 'teacher' && record.teacherId !== req.user.id) {
    const cls = await prisma.class.findFirst({ where: { id: student.classId, schoolId: req.schoolId }, select: { classTeacherId: true } });
    if (cls?.classTeacherId !== req.user.id) {
      res.status(403).json({ error: 'You can only change records you entered, unless you are the class teacher.' });
      return null;
    }
  }
  return record;
}

// Update a record (Teacher)
router.put('/records/:id', authenticate, authorize(WRITE_ROLES), async (req, res) => {
  try {
    const record = await loadEditableRecord(req, res);
    if (!record) return;

    const parsed = readRecordBody(req.body || {}, { requireType: false });
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const d = parsed.data;
    if (d.subjectId != null) {
      const refError = await validRefs(req, { subjectId: d.subjectId });
      if (refError) return res.status(400).json({ error: refError });
    }

    const updated = await prisma.quranRecord.update({
      where: { id: record.id },
      data: {
        date: d.date, type: d.type, status: d.status,
        juz: d.juz, surah: d.surah, surahNumber: d.surahNumber, ayahStart: d.ayahStart, ayahEnd: d.ayahEnd,
        pages: d.pages, comments: d.comments, subjectId: d.subjectId, tajweedTags: d.tajweedTags
      }
    });

    res.json(updated);
    logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'QURAN_RECORD', details: { recordId: record.id }, ipAddress: req.ip });
  } catch (error) {
    console.error('Error updating record:', error);
    res.status(500).json({ error: 'Failed to update record' });
  }
});

// Delete a record (Teacher)
router.delete('/records/:id', authenticate, authorize(WRITE_ROLES), async (req, res) => {
  try {
    const record = await loadEditableRecord(req, res);
    if (!record) return;

    await prisma.quranRecord.delete({ where: { id: record.id } });
    familyHelpers.removeAudioFile(record.audioUrl);
    res.json({ message: 'Record deleted successfully' });
    logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'DELETE', resource: 'QURAN_RECORD', details: { recordId: record.id }, ipAddress: req.ip });
  } catch (error) {
    console.error('Error deleting record:', error);
    res.status(500).json({ error: 'Failed to delete record' });
  }
});

// ---- progress summaries (dashboards) ----------------------------------------
const DAY = 24 * 3600 * 1000;
const STATUS_SCORE = { Poor: 1, Fair: 2, Good: 3, Excellent: 4 };
const LEDGER_TYPES = ['memorization', 'sabaq'];            // new-lesson records count towards "juz covered"
const dayKey = d => new Date(d).toISOString().slice(0, 10);
const Insight = require('../utils/quranInsight');
const scoreLabel = avg => (avg >= 3.5 ? 'Excellent' : avg >= 2.5 ? 'Good' : avg >= 1.5 ? 'Fair' : avg > 0 ? 'Poor' : null);

// One student's ledger from their records (pure function, easy to test).
function buildStudentSummary(records, now = new Date()) {
  const week = now.getTime() - 7 * DAY;
  const month = now.getTime() - 30 * DAY;
  const days = new Set();
  const juz = new Set();
  const statusCounts = { Poor: 0, Fair: 0, Good: 0, Excellent: 0 };
  let thisWeek = 0, thisMonth = 0, scoreSum = 0, scored = 0, pages = 0, last = null;
  const weeks = Array.from({ length: 8 }, (_, i) => ({ weekStart: dayKey(now.getTime() - (7 - i) * 7 * DAY + DAY), count: 0 }));

  for (const r of records) {
    const t = new Date(r.date).getTime();
    if (!last || t > last) last = t;
    days.add(dayKey(t));
    if (t >= week) thisWeek++;
    if (t >= month) thisMonth++;
    if (STATUS_SCORE[r.status]) { statusCounts[r.status]++; scoreSum += STATUS_SCORE[r.status]; scored++; }
    if (LEDGER_TYPES.includes(r.type)) {
      if (r.juz) juz.add(r.juz);
      pages += Number(r.pages) || 0;
    }
    const ago = Math.floor((now.getTime() - t) / (7 * DAY));
    if (ago >= 0 && ago < 8) weeks[7 - ago].count++;
  }

  // Streak: consecutive days with an entry, counting back from today (or yesterday if nothing yet today).
  let streak = 0;
  let cursor = days.has(dayKey(now)) ? now.getTime() : now.getTime() - DAY;
  while (days.has(dayKey(cursor))) { streak++; cursor -= DAY; }

  const avg = scored ? scoreSum / scored : 0;
  return {
    totalRecords: records.length,
    thisWeek, thisMonth, streak,
    lastEntry: last ? new Date(last).toISOString() : null,
    juzCovered: [...juz].sort((a, b) => a - b),
    pagesMemorised: Math.round(pages * 10) / 10,
    averageScore: Math.round(avg * 100) / 100,
    averageStatus: scoreLabel(avg),
    statusCounts,
    weekly: weeks,
    longestStreak: Insight.longestStreak([...days]),
    monthly: Insight.monthlyTrend(records, st => STATUS_SCORE[st] || 0, now),
    pace: Insight.buildPace(records, now),
    badges: Insight.buildBadges(juz.size, Insight.longestStreak([...days]))
  };
}


// ---- revision tracker ------------------------------------------------------
// A juz is "tracked" once any lesson, revision, sabqi or manzil record names it. Each juz is due for revision
// again after REVISION_DAYS without contact.
const CONTACT_TYPES = ['memorization', 'sabaq', 'revision', 'sabqi', 'manzil'];
const DEFAULT_REVISION_DAYS = 30;
const revisionDaysFrom = q => {
  const n = parseInt(q);
  return Number.isInteger(n) && n >= 7 && n <= 180 ? n : DEFAULT_REVISION_DAYS;
};
const recordJuz = r => r.juz || (r.surahNumber ? Q.juzOf(r.surahNumber, r.ayahStart || 1) : null);

// lastByJuz: Map juz -> Date|string of the most recent contact.
function revisionFromLastContact(lastByJuz, now = new Date(), days = DEFAULT_REVISION_DAYS) {
  const items = [...lastByJuz.entries()].map(([juz, d]) => {
    const daysSince = Math.max(0, Math.floor((now.getTime() - new Date(d).getTime()) / DAY));
    return { juz, lastContact: new Date(d).toISOString(), daysSince, overdue: daysSince >= days, dueSoon: daysSince >= Math.floor(days * 0.7) && daysSince < days };
  }).sort((a, b) => b.daysSince - a.daysSince || a.juz - b.juz);
  return {
    thresholdDays: days,
    tracked: items.length,
    overdue: items.filter(i => i.overdue).length,
    dueSoon: items.filter(i => i.dueSoon).length,
    items
  };
}

function buildRevision(records, now = new Date(), days = DEFAULT_REVISION_DAYS) {
  const last = new Map();
  for (const r of records) {
    if (!CONTACT_TYPES.includes(r.type)) continue;
    const juz = recordJuz(r);
    if (!juz) continue;
    const t = new Date(r.date).getTime();
    if (!last.has(juz) || t > new Date(last.get(juz)).getTime()) last.set(juz, r.date);
  }
  return revisionFromLastContact(last, now, days);
}

// Where should the next new lesson start? Continues straight after the previous one.
function nextPosition(last) {
  if (!last || !last.surahNumber) return null;
  const info = Q.surahInfo(last.surahNumber);
  if (!info) return null;
  const end = last.ayahEnd || last.ayahStart;
  if (!end) return { surahNumber: info.n, ayahStart: 1 };
  if (end < info.ayahs) return { surahNumber: info.n, ayahStart: end + 1 };
  return info.n < 114 ? { surahNumber: info.n + 1, ayahStart: 1 } : null;
}

// Student, parent (own children) and staff (own classes) may read one student's ledger.
router.get('/summary/student/:studentId', authenticate, recordsReadGuard, async (req, res) => {
  try {
    const studentId = parseInt(req.params.studentId);
    const records = await prisma.quranRecord.findMany({
      where: { schoolId: req.schoolId, studentId },
      select: { date: true, type: true, status: true, juz: true, pages: true, surahNumber: true, ayahStart: true, ayahEnd: true }
    });
    res.json({ ...buildStudentSummary(records), revision: buildRevision(records, new Date(), revisionDaysFrom(req.query.revisionDays)) });
  } catch (error) {
    console.error('Error building Quran summary:', error);
    res.status(500).json({ error: 'Failed to build summary' });
  }
});

// Whole-school (or own-classes) picture for heads and teachers.
function buildOverview({ classes, students, weekCounts, monthCounts, lastDates, monthStatus, juzRows, classesWithTarget, revisionOverdue = new Map(), trendDates = [], now = new Date() }) {
  const byStudent = new Map(students.map(s => [s.id, {
    id: s.id, classId: s.classId,
    name: s.user ? `${s.user.firstName} ${s.user.lastName}`.trim() : `Student ${s.id}`,
    week: weekCounts.get(s.id) || 0,
    month: monthCounts.get(s.id) || 0,
    last: lastDates.get(s.id) || null,
    juz: juzRows.get(s.id) || 0,
    overdue: revisionOverdue.get(s.id) || 0,
    score: 0, scored: 0
  }]));
  for (const [sid, counts] of monthStatus) {
    const st = byStudent.get(sid);
    if (!st) continue;
    for (const [status, n] of Object.entries(counts)) { st.score += (STATUS_SCORE[status] || 0) * n; st.scored += n; }
  }

  const rows = classes.map(c => {
    const list = [...byStudent.values()].filter(s => s.classId === c.id);
    let score = 0, scored = 0, juz = 0;
    for (const s of list) { score += s.score; scored += s.scored; juz += s.juz; }
    return {
      id: c.id, name: `${c.name} ${c.arm || ''}`.trim(),
      students: list.length,
      activeThisWeek: list.filter(s => s.week > 0).length,
      notUpdated: list.filter(s => s.week === 0).length,
      recordsThisWeek: list.reduce((n, s) => n + s.week, 0),
      recordsThisMonth: list.reduce((n, s) => n + s.month, 0),
      revisionOverdueStudents: list.filter(s => s.overdue > 0).length,
      averageJuzCovered: list.length ? Math.round((juz / list.length) * 10) / 10 : 0,
      averageStatus: scoreLabel(scored ? score / scored : 0),
      hasTarget: classesWithTarget.has(c.id),
      lastEntry: list.reduce((m, s) => (s.last && (!m || s.last > m) ? s.last : m), null)
    };
  }).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  const all = [...byStudent.values()];
  const attention = all.map(s => {
    const daysSince = s.last ? Math.floor((now.getTime() - new Date(s.last).getTime()) / DAY) : null;
    const avg = s.scored ? s.score / s.scored : 0;
    let reason = null, rank = 0;
    if (!s.last) { reason = 'No entry yet'; rank = 100000; }
    else if (daysSince >= 14) { reason = `No entry for ${daysSince} days`; rank = 1000 + daysSince; }
    else if (s.scored >= 3 && avg < 2) { reason = 'Mostly Poor or Fair this month'; rank = 50; }
    else if (s.overdue >= 3) { reason = `${s.overdue} juz overdue for revision`; rank = 20 + s.overdue; }
    return reason ? { id: s.id, name: s.name, className: rows.find(r => r.id === s.classId)?.name || '', reason, rank } : null;
  }).filter(Boolean).sort((a, b) => b.rank - a.rank).slice(0, 10).map(({ rank, ...rest }) => rest);

  const studentRows = all.map(s => ({
    id: s.id, name: s.name, className: rows.find(r => r.id === s.classId)?.name || '',
    week: s.week, month: s.month, last: s.last || null, juzCovered: s.juz, revisionOverdue: s.overdue,
    averageStatus: scoreLabel(s.scored ? s.score / s.scored : 0)
  })).sort((a, b) => a.className.localeCompare(b.className, undefined, { numeric: true }) || a.name.localeCompare(b.name));

  // Entries per week for the last 8 weeks, oldest first.
  const trend = Array.from({ length: 8 }, (_, i) => ({ weekStart: dayKey(now.getTime() - (7 - i) * 7 * DAY + DAY), count: 0 }));
  for (const d of trendDates) {
    const ago = Math.floor((now.getTime() - new Date(d.date).getTime()) / (7 * DAY));
    if (ago >= 0 && ago < 8) trend[7 - ago].count += d.count;
  }

  return {
    trend, studentRows,
    totals: {
      classes: rows.length,
      students: all.length,
      activeThisWeek: all.filter(s => s.week > 0).length,
      notUpdated: all.filter(s => s.week === 0).length,
      recordsThisWeek: all.reduce((n, s) => n + s.week, 0),
      recordsThisMonth: all.reduce((n, s) => n + s.month, 0),
      revisionOverdueStudents: all.filter(s => s.overdue > 0).length,
      revisionOverdueJuz: all.reduce((n, s) => n + s.overdue, 0),
      classesWithoutTarget: rows.filter(r => !r.hasTarget).length
    },
    classes: rows,
    attention
  };
}

router.get('/overview', authenticate, staffTracker, async (req, res) => {
  try {
    const now = new Date();
    const classWhere = await classWhereFor(req);
    const classes = await prisma.class.findMany({ where: classWhere, select: { id: true, name: true, arm: true } });
    const classIds = classes.map(c => c.id);

    const students = classIds.length
      ? await prisma.student.findMany({
        where: { schoolId: req.schoolId, classId: { in: classIds }, status: 'active' },
        select: { id: true, classId: true, user: { select: { firstName: true, lastName: true } } }
      })
      : [];
    const ids = students.map(s => s.id);
    const base = { schoolId: req.schoolId, studentId: { in: ids.length ? ids : [-1] } };

    const revisionDays = revisionDaysFrom(req.query.revisionDays);
    const [week, month, last, status, juz, term, contact, trendRows] = await Promise.all([
      prisma.quranRecord.groupBy({ by: ['studentId'], where: { ...base, date: { gte: new Date(now.getTime() - 7 * DAY) } }, _count: { _all: true } }),
      prisma.quranRecord.groupBy({ by: ['studentId'], where: { ...base, date: { gte: new Date(now.getTime() - 30 * DAY) } }, _count: { _all: true } }),
      prisma.quranRecord.groupBy({ by: ['studentId'], where: base, _max: { date: true } }),
      prisma.quranRecord.groupBy({ by: ['studentId', 'status'], where: { ...base, date: { gte: new Date(now.getTime() - 30 * DAY) } }, _count: { _all: true } }),
      prisma.quranRecord.groupBy({ by: ['studentId', 'juz'], where: { ...base, juz: { not: null }, type: { in: LEDGER_TYPES } } }),
      prisma.term.findFirst({ where: { schoolId: req.schoolId, isCurrent: true }, select: { id: true } }),
      prisma.quranRecord.groupBy({ by: ['studentId', 'juz'], where: { ...base, juz: { not: null }, type: { in: CONTACT_TYPES } }, _max: { date: true } }),
      prisma.quranRecord.groupBy({ by: ['date'], where: { ...base, date: { gte: new Date(now.getTime() - 56 * DAY) } }, _count: { _all: true } })
    ]);
    const revisionOverdue = new Map();
    for (const row of contact) {
      if (revisionFromLastContact(new Map([[row.juz, row._max.date]]), now, revisionDays).overdue) {
        revisionOverdue.set(row.studentId, (revisionOverdue.get(row.studentId) || 0) + 1);
      }
    }

    const targets = term && classIds.length
      ? await prisma.quranTarget.groupBy({ by: ['classId'], where: { schoolId: req.schoolId, termId: term.id, classId: { in: classIds } } })
      : [];

    const monthStatus = new Map();
    for (const row of status) {
      const m = monthStatus.get(row.studentId) || {};
      m[row.status] = row._count._all;
      monthStatus.set(row.studentId, m);
    }
    const juzCount = new Map();
    for (const row of juz) juzCount.set(row.studentId, (juzCount.get(row.studentId) || 0) + 1);

    res.json(buildOverview({
      classes, students,
      weekCounts: new Map(week.map(r => [r.studentId, r._count._all])),
      monthCounts: new Map(month.map(r => [r.studentId, r._count._all])),
      lastDates: new Map(last.map(r => [r.studentId, r._max.date])),
      monthStatus, juzRows: juzCount,
      classesWithTarget: new Set(targets.map(t => t.classId)),
      revisionOverdue,
      trendDates: trendRows.map(r => ({ date: r.date, count: r._count._all })),
      now
    }));
  } catch (error) {
    console.error('Error building Quran overview:', error);
    res.status(500).json({ error: 'Failed to build overview' });
  }
});

// ---- revision views --------------------------------------------------------
router.get('/revision/class/:classId', authenticate, staffTracker, async (req, res) => {
  try {
    const classId = parseInt(req.params.classId);
    if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Invalid class' });
    if (!(await canAccessClass(req, classId))) return denied(res);
    const days = revisionDaysFrom(req.query.revisionDays);
    const now = new Date();

    const students = await prisma.student.findMany({
      where: { schoolId: req.schoolId, classId, status: 'active' },
      select: { id: true, admissionNumber: true, user: { select: { firstName: true, lastName: true } } }
    });
    const ids = students.map(s => s.id);
    const rows = ids.length
      ? await prisma.quranRecord.groupBy({ by: ['studentId', 'juz'], where: { schoolId: req.schoolId, studentId: { in: ids }, juz: { not: null }, type: { in: CONTACT_TYPES } }, _max: { date: true } })
      : [];
    const per = new Map();
    for (const r of rows) {
      const m = per.get(r.studentId) || new Map();
      m.set(r.juz, r._max.date);
      per.set(r.studentId, m);
    }
    const out = students.map(s => {
      const rev = revisionFromLastContact(per.get(s.id) || new Map(), now, days);
      return {
        id: s.id, admissionNumber: s.admissionNumber,
        name: s.user ? `${s.user.firstName} ${s.user.lastName}`.trim() : `Student ${s.id}`,
        tracked: rev.tracked, overdue: rev.overdue, dueSoon: rev.dueSoon,
        worst: rev.items.filter(i => i.overdue || i.dueSoon).slice(0, 4).map(({ juz, daysSince, overdue }) => ({ juz, daysSince, overdue }))
      };
    }).sort((a, b) => b.overdue - a.overdue || b.dueSoon - a.dueSoon || a.name.localeCompare(b.name));
    res.json({ thresholdDays: days, students: out });
  } catch (error) {
    console.error('Error building revision list:', error);
    res.status(500).json({ error: 'Failed to build revision list' });
  }
});

// ---- Daily Hifz sheet ------------------------------------------------------
const SHEET_PARTS = { sabaq: 'sabaq', sabqi: 'sabqi', manzil: 'manzil' };
const dayStart = d => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

// One row per student: where they stopped last time, a suggested next lesson, and what this teacher already entered for the day.
router.get('/sheet/:classId', authenticate, staffTracker, async (req, res) => {
  try {
    const classId = parseInt(req.params.classId);
    if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Invalid class' });
    if (!(await canAccessClass(req, classId))) return denied(res);
    const date = req.query.date ? parseDate(req.query.date) : new Date();
    if (!date) return res.status(400).json({ error: 'Invalid date' });
    const from = dayStart(date);
    const to = new Date(from.getTime() + DAY);

    const cls = await prisma.class.findFirst({ where: { id: classId, schoolId: req.schoolId }, select: { id: true, name: true, arm: true } });
    const students = await prisma.student.findMany({
      where: { schoolId: req.schoolId, classId, status: 'active' },
      select: { id: true, admissionNumber: true, user: { select: { firstName: true, lastName: true } } }
    });
    const ids = students.map(s => s.id);
    const base = { schoolId: req.schoolId, studentId: { in: ids.length ? ids : [-1] } };

    const [lessons, today] = await Promise.all([
      prisma.quranRecord.findMany({
        where: { ...base, type: { in: LEDGER_TYPES }, date: { lt: to }, surahNumber: { not: null } },
        orderBy: { date: 'desc' }, take: 6000,
        select: { studentId: true, date: true, surahNumber: true, ayahStart: true, ayahEnd: true }
      }),
      prisma.quranRecord.findMany({
        where: { ...base, teacherId: req.user.id, date: { gte: from, lt: to }, type: { in: ['sabaq', 'memorization', 'sabqi', 'manzil'] } },
        select: { id: true, studentId: true, type: true, status: true, juz: true, surahNumber: true, ayahStart: true, ayahEnd: true, pages: true, comments: true, tajweedTags: true }
      })
    ]);
    const lastBy = new Map();
    for (const r of lessons) if (!lastBy.has(r.studentId)) lastBy.set(r.studentId, r);
    const todayBy = new Map();
    for (const r of today) {
      const part = r.type === 'memorization' ? 'sabaq' : r.type;
      const m = todayBy.get(r.studentId) || {};
      m[part] = r;
      todayBy.set(r.studentId, m);
    }

    const rows = students.map(s => {
      const last = lastBy.get(s.id) || null;
      return {
        id: s.id, admissionNumber: s.admissionNumber,
        name: s.user ? `${s.user.firstName} ${s.user.lastName}`.trim() : `Student ${s.id}`,
        last: last ? { surahNumber: last.surahNumber, ayahStart: last.ayahStart, ayahEnd: last.ayahEnd, date: last.date } : null,
        suggestion: nextPosition(last),
        today: todayBy.get(s.id) || {}
      };
    }).sort((a, b) => a.name.localeCompare(b.name));

    res.json({ date: from.toISOString().slice(0, 10), class: cls ? { id: cls.id, name: `${cls.name} ${cls.arm || ''}`.trim() } : null, students: rows });
  } catch (error) {
    console.error('Error building Hifz sheet:', error);
    res.status(500).json({ error: 'Failed to load the sheet' });
  }
});

// Saves a whole sheet in one go. Re-saving the same day replaces this teacher's earlier sheet entries of the same kind.
router.post('/records/sheet', authenticate, authorize(WRITE_ROLES), async (req, res) => {
  try {
    const b = req.body || {};
    const classId = parseInt(b.classId);
    if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Class is required' });
    if (!Array.isArray(b.rows)) return res.status(400).json({ error: 'No rows to save' });
    if (b.rows.length > MAX_BULK_STUDENTS) return res.status(400).json({ error: `At most ${MAX_BULK_STUDENTS} students at a time` });
    if (!(await canAccessClass(req, classId))) return denied(res);
    const date = parseDate(b.date);
    if (!date) return res.status(400).json({ error: 'Invalid date' });
    if (date.getTime() > Date.now() + DAY) return res.status(400).json({ error: 'Date cannot be in the future' });
    const from = dayStart(date);
    const to = new Date(from.getTime() + DAY);

    const subjectId = optInt(b, 'subjectId');
    if (Number.isNaN(subjectId)) return res.status(400).json({ error: 'Invalid subject' });
    if (subjectId != null) {
      const refError = await validRefs(req, { subjectId });
      if (refError) return res.status(400).json({ error: refError });
    }

    const ids = [];
    for (const row of b.rows) {
      const id = parseInt(row && row.studentId);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid student in sheet' });
      if (ids.includes(id)) return res.status(400).json({ error: 'A student appears twice in the sheet' });
      ids.push(id);
    }
    const inClass = ids.length
      ? await prisma.student.findMany({ where: { id: { in: ids }, schoolId: req.schoolId, classId }, select: { id: true } })
      : [];
    if (inClass.length !== ids.length) return res.status(400).json({ error: 'Some students are not in this class' });

    const creates = [];
    const clear = []; // [studentId, type] pairs this save replaces
    for (const row of b.rows) {
      if (row.absent) continue;
      const studentId = parseInt(row.studentId);
      for (const part of Object.keys(SHEET_PARTS)) {
        const e = row[part];
        if (!e || typeof e !== 'object') continue;
        const filled = !blank(e.surahNumber) || !blank(e.juz) || !blank(e.pages);
        if (!filled) { clear.push([studentId, part]); continue; } // cleared on the sheet
        const parsed = readRecordBody({
          date: from.toISOString().slice(0, 10), type: part, status: e.status,
          surahNumber: e.surahNumber, ayahStart: e.ayahStart, ayahEnd: e.ayahEnd, juz: e.juz, pages: e.pages, comments: e.comments, tajweedTags: e.tajweedTags
        });
        if (parsed.error) return res.status(400).json({ error: parsed.error });
        const d = parsed.data;
        if (part !== 'manzil' && d.surahNumber == null) return res.status(400).json({ error: `Choose a surah for the ${part}` });
        clear.push([studentId, part]);
        creates.push({
          schoolId: req.schoolId, studentId, teacherId: req.user.id,
          date: from, type: part, status: d.status,
          juz: d.juz ?? null, surah: d.surah ?? null, surahNumber: d.surahNumber ?? null,
          ayahStart: d.ayahStart ?? null, ayahEnd: d.ayahEnd ?? null,
          pages: d.pages ?? null, comments: d.comments ?? null, subjectId: subjectId ?? null, tajweedTags: d.tajweedTags ?? ''
        });
      }
    }

    // Replace this teacher's sheet entries for the same day and kind (the legacy "memorization" counts as sabaq).
    const ops = [];
    for (const type of Object.keys(SHEET_PARTS)) {
      const sids = [...new Set(clear.filter(c => c[1] === type).map(c => c[0]))];
      if (sids.length) {
        ops.push(prisma.quranRecord.deleteMany({
          where: { schoolId: req.schoolId, teacherId: req.user.id, studentId: { in: sids }, date: { gte: from, lt: to }, type: type === 'sabaq' ? { in: ['sabaq', 'memorization'] } : type }
        }));
      }
    }
    if (creates.length) ops.push(prisma.quranRecord.createMany({ data: creates }));
    if (ops.length) await prisma.$transaction(ops);

    res.status(201).json({ saved: creates.length });
    logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'SHEET_SAVE', resource: 'QURAN_RECORD', details: { classId, date: from.toISOString().slice(0, 10), saved: creates.length }, ipAddress: req.ip });
  } catch (error) {
    console.error('Error saving Hifz sheet:', error);
    res.status(500).json({ error: 'Failed to save the sheet' });
  }
});


// Assessments, certificates and report cards live in their own file but share this router's gate and access rules.
router.use(require('./quran-assess')({
  WRITE_ROLES, TRACKER_STAFF, staffTracker, canAccessClass, accessibleStudent, denied, validRefs,
  optInt, optFloat, optText, parseDate, recordsReadGuard, revisionFromLastContact, revisionDaysFrom, LEDGER_TYPES, CONTACT_TYPES
}));

router.use(require('./quran-attendance')({
  WRITE_ROLES, staffTracker, canAccessClass, denied, parseDate, recordsReadGuard
}));

router.use(require('./quran-notices')({
  staffTracker, canAccessClass, classWhereFor
}));

router.use(require('./quran-halaqah')({
  WRITE_ROLES, staffTracker, canAccessClass, classWhereFor, denied
}));

router.use(require('./quran-fees')({ recordsReadGuard }));

router.use(require('./quran-digest')());
router.use(require('./quran-workload')());

router.use(require('./quran-submissions')({ staffTracker, canAccessClass, recordsReadGuard, denied, WRITE_ROLES }));

router.use(require('./quran-ijazah')({ WRITE_ROLES, TRACKER_STAFF, staffTracker, canAccessClass, accessibleStudent, denied }));

router.use(require('./quran-live')({ canAccessClass, denied }));

router.use(familyModule({
  WRITE_ROLES, staffTracker, canAccessClass, accessibleStudent, denied, optInt, optFloat, optText, parseDate,
  recordsReadGuard, loadEditableRecord, LEDGER_TYPES, CONTACT_TYPES, revisionFromLastContact
}));

module.exports = router;
module.exports.helpers = { LEDGER_TYPES, CONTACT_TYPES, buildRevision, revisionFromLastContact, nextPosition, buildStudentSummary, buildOverview, clearModuleCache, RECORD_TYPES, STATUSES, PERIODS, TRACKER_STAFF, FULL_ACCESS, QURAN_SUBJECT, checkPosition, optInt, optFloat, parseDate, canAccessClass, accessibleStudent };
