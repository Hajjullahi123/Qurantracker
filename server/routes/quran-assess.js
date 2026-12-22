// Qur'an assessments, certificates and report-card data.
// Mounted inside routes/quran-tracker.js so it shares the module gate and the class-access rules.
const express = require('express');
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { isStaff, familyScope } = require('../utils/access');
const { logAction } = require('../utils/audit');
const Q = require('../utils/quranData');

const KINDS = ['juz_exam', 'surah_test', 'tajweed', 'term_exam'];
const CERT_KINDS = ['juz', 'khatm', 'surah', 'excellence'];
const RUBRIC_KEYS = ['makharij', 'madd', 'ghunnah', 'waqf', 'fluency'];
const RUBRIC_MAX = 5;
const PASS_MARK = 50; // percent
const DAY = 24 * 3600 * 1000;
const STATUS_SCORE = { Poor: 1, Fair: 2, Good: 3, Excellent: 4 };
const scoreLabel = avg => (avg >= 3.5 ? 'Excellent' : avg >= 2.5 ? 'Good' : avg >= 1.5 ? 'Fair' : avg > 0 ? 'Poor' : null);

const blank = v => v === undefined || v === null || v === '';
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// ---- pure helpers (exported for tests) -------------------------------------
function parseRubric(raw) {
  let r = raw;
  if (typeof r === 'string') { try { r = JSON.parse(r); } catch { return { error: 'Invalid tajweed rubric' }; } }
  if (!r || typeof r !== 'object') return { error: 'Tajweed rubric is required' };
  const out = {};
  for (const k of RUBRIC_KEYS) {
    const n = Number(r[k]);
    if (blank(r[k]) || !Number.isInteger(n) || n < 0 || n > RUBRIC_MAX) return { error: `Each tajweed score must be a whole number from 0 to ${RUBRIC_MAX}` };
    out[k] = n;
  }
  return { rubric: out };
}

// Returns { data } or { error }. `helpers` supplies the tracker's parsing helpers.
function readAssessmentBody(b, { optInt, optFloat, optText, parseDate }) {
  if (!KINDS.includes(b.kind)) return { error: 'Unknown assessment type' };
  const date = parseDate(b.date);
  if (!b.date || !date) return { error: 'A valid date is required' };
  if (date.getTime() > Date.now() + DAY) return { error: 'Date cannot be in the future' };

  const juz = optInt(b, 'juz');
  const surahNumber = optInt(b, 'surahNumber');
  if (Number.isNaN(juz) || (juz != null && (juz < 1 || juz > 30))) return { error: 'Juz must be between 1 and 30' };
  if (Number.isNaN(surahNumber) || (surahNumber != null && !Q.surahInfo(surahNumber))) return { error: 'Unknown surah' };
  if (b.kind === 'juz_exam' && juz == null) return { error: 'Choose the juz that was examined' };
  if (b.kind === 'surah_test' && surahNumber == null) return { error: 'Choose the surah that was tested' };

  let score = optFloat(b, 'score');
  let maxScore = optFloat(b, 'maxScore');
  let rubric = null;
  if (b.kind === 'tajweed') {
    const parsed = parseRubric(b.rubric);
    if (parsed.error) return { error: parsed.error };
    rubric = parsed.rubric;
    score = RUBRIC_KEYS.reduce((n, k) => n + rubric[k], 0);
    maxScore = RUBRIC_KEYS.length * RUBRIC_MAX;
  } else {
    if (Number.isNaN(score) || Number.isNaN(maxScore)) return { error: 'Score must be a number' };
    if ((score == null) !== (maxScore == null)) return { error: 'Give both the score and the maximum score' };
    if (b.kind === 'term_exam' && score == null) return { error: 'Score and maximum score are required' };
    if (maxScore != null && (maxScore <= 0 || maxScore > 1000)) return { error: 'Maximum score must be between 1 and 1000' };
    if (score != null && (score < 0 || score > maxScore)) return { error: 'Score must be between 0 and the maximum score' };
  }

  let passed = null;
  if (typeof b.passed === 'boolean') passed = b.passed;
  else if (score != null && maxScore) passed = (score / maxScore) * 100 >= PASS_MARK;

  const remarks = optText(b, 'remarks', 1000);
  return { data: { kind: b.kind, date, juz: juz ?? null, surahNumber: surahNumber ?? null, score: score ?? null, maxScore: maxScore ?? null, rubric: rubric ? JSON.stringify(rubric) : null, remarks: remarks ?? null, passed } };
}

const presentAssessment = a => ({
  id: a.id, kind: a.kind, date: a.date, juz: a.juz, surahNumber: a.surahNumber,
  surah: a.surahNumber ? Q.surahInfo(a.surahNumber)?.en || null : null,
  score: a.score, maxScore: a.maxScore,
  percent: a.score != null && a.maxScore ? Math.round((a.score / a.maxScore) * 100) : null,
  rubric: a.rubric ? (() => { try { return JSON.parse(a.rubric); } catch { return null; } })() : null,
  remarks: a.remarks, passed: a.passed, teacherId: a.teacherId, termId: a.termId, sessionId: a.sessionId
});

// Next serial like QC-2026-0004 given the highest existing one for that year (or null).
function nextSerial(lastSerial, year) {
  const prefix = `QC-${year}-`;
  const n = lastSerial && lastSerial.startsWith(prefix) ? parseInt(lastSerial.slice(prefix.length), 10) : 0;
  return `${prefix}${String((Number.isFinite(n) ? n : 0) + 1).padStart(4, '0')}`;
}

function certificateTitle(kind, { juz, surahNumber, title }) {
  if (kind === 'juz') return `Completion of Juz ${juz}`;
  if (kind === 'khatm') return "Completion of the Holy Qur'an (Khatm)";
  if (kind === 'surah') return `Memorisation of Surah ${Q.surahInfo(surahNumber).en}`;
  return title;
}

// One student's report card from the bulk query results.
function buildReportCard({ student, period, juzCovered, juzPassed, pages, statusCounts, entries, last, contact, assessments, certificates, now = new Date(), revisionFromLastContact, revisionDays = 30 }) {
  let score = 0, scored = 0;
  for (const [status, n] of Object.entries(statusCounts || {})) { score += (STATUS_SCORE[status] || 0) * n; scored += n; }
  const rev = revisionFromLastContact(contact || new Map(), now, revisionDays);
  const exams = assessments.filter(a => a.percent != null);
  return {
    student, period,
    juzCovered: [...(juzCovered || [])].sort((a, b) => a - b),
    juzPassed: [...(juzPassed || [])].sort((a, b) => a - b),
    pagesMemorised: Math.round((pages || 0) * 10) / 10,
    entries: entries || 0,
    lastEntry: last ? new Date(last).toISOString() : null,
    statusCounts: { Poor: 0, Fair: 0, Good: 0, Excellent: 0, ...(statusCounts || {}) },
    averageStatus: scoreLabel(scored ? score / scored : 0),
    revision: { tracked: rev.tracked, overdue: rev.overdue, items: rev.items.filter(i => i.overdue).slice(0, 5) },
    assessments,
    assessmentAverage: exams.length ? Math.round(exams.reduce((n, a) => n + a.percent, 0) / exams.length) : null,
    certificates
  };
}

module.exports = function createAssessRouter(ctx) {
  const router = express.Router();
  const { WRITE_ROLES, TRACKER_STAFF, staffTracker, canAccessClass, accessibleStudent, denied, validRefs, optInt, optFloat, optText, parseDate, recordsReadGuard, revisionFromLastContact, LEDGER_TYPES, CONTACT_TYPES, revisionDaysFrom } = ctx;
  const parsers = { optInt, optFloat, optText, parseDate };

  async function canReadStudent(req, studentId) {
    if (!Number.isInteger(studentId)) return false;
    if (isStaff(req.user)) return TRACKER_STAFF.includes(req.user.role) && !!(await accessibleStudent(req, studentId));
    return !!(await prisma.student.findFirst({ where: { id: studentId, schoolId: req.schoolId, ...familyScope(req.user) }, select: { id: true } }));
  }

  // ---- assessments ---------------------------------------------------------
  router.get('/assessments/student/:studentId', authenticate, recordsReadGuard, async (req, res) => {
    try {
      const studentId = parseInt(req.params.studentId);
      const rows = await prisma.quranAssessment.findMany({ where: { schoolId: req.schoolId, studentId }, orderBy: { date: 'desc' }, take: 200 });
      res.json(rows.map(presentAssessment));
    } catch (error) {
      console.error('Error fetching assessments:', error);
      res.status(500).json({ error: 'Failed to fetch assessments' });
    }
  });

  router.get('/assessments/class/:classId', authenticate, staffTracker, async (req, res) => {
    try {
      const classId = parseInt(req.params.classId);
      if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Invalid class' });
      if (!(await canAccessClass(req, classId))) return denied(res);
      const students = await prisma.student.findMany({
        where: { schoolId: req.schoolId, classId, status: 'active' },
        select: { id: true, admissionNumber: true, user: { select: { firstName: true, lastName: true } } }
      });
      const ids = students.map(s => s.id);
      const rows = ids.length
        ? await prisma.quranAssessment.findMany({ where: { schoolId: req.schoolId, studentId: { in: ids } }, orderBy: { date: 'desc' }, take: 3000 })
        : [];
      const by = new Map();
      for (const r of rows) { const l = by.get(r.studentId) || []; l.push(r); by.set(r.studentId, l); }
      res.json(students.map(s => {
        const list = (by.get(s.id) || []).map(presentAssessment);
        const exams = list.filter(a => a.percent != null);
        return {
          id: s.id, admissionNumber: s.admissionNumber,
          name: s.user ? `${s.user.firstName} ${s.user.lastName}`.trim() : `Student ${s.id}`,
          count: list.length, latest: list[0] || null,
          average: exams.length ? Math.round(exams.reduce((n, a) => n + a.percent, 0) / exams.length) : null,
          juzPassed: [...new Set(list.filter(a => a.kind === 'juz_exam' && a.passed).map(a => a.juz))].sort((a, b) => a - b)
        };
      }).sort((a, b) => a.name.localeCompare(b.name)));
    } catch (error) {
      console.error('Error fetching class assessments:', error);
      res.status(500).json({ error: 'Failed to fetch assessments' });
    }
  });

  router.post('/assessments', authenticate, authorize(WRITE_ROLES), async (req, res) => {
    try {
      const b = req.body || {};
      const studentId = parseInt(b.studentId);
      if (!Number.isInteger(studentId)) return res.status(400).json({ error: 'Student is required' });
      const parsed = readAssessmentBody(b, parsers);
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      if (!(await accessibleStudent(req, studentId))) return denied(res);
      const sessionId = optInt(b, 'sessionId'), termId = optInt(b, 'termId');
      if (Number.isNaN(sessionId) || Number.isNaN(termId)) return res.status(400).json({ error: 'Invalid session or term' });
      const refError = await validRefs(req, { sessionId, termId });
      if (refError) return res.status(400).json({ error: refError });

      const row = await prisma.quranAssessment.create({ data: { schoolId: req.schoolId, studentId, teacherId: req.user.id, sessionId: sessionId ?? null, termId: termId ?? null, ...parsed.data } });
      res.status(201).json(presentAssessment(row));
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'CREATE', resource: 'QURAN_ASSESSMENT', details: { id: row.id, studentId, kind: row.kind }, ipAddress: req.ip });
    } catch (error) {
      console.error('Error creating assessment:', error);
      res.status(500).json({ error: 'Failed to save the assessment' });
    }
  });

  // Own assessments, or any in a class you are the class teacher of (admin: all).
  async function loadEditable(req, res) {
    const id = parseInt(req.params.id);
    const row = Number.isInteger(id) ? await prisma.quranAssessment.findFirst({ where: { id, schoolId: req.schoolId }, select: { id: true, studentId: true, teacherId: true } }) : null;
    if (!row) { res.status(404).json({ error: 'Assessment not found' }); return null; }
    const student = await accessibleStudent(req, row.studentId);
    if (!student) { denied(res); return null; }
    if (req.user.role === 'teacher' && row.teacherId !== req.user.id) {
      const cls = await prisma.class.findFirst({ where: { id: student.classId, schoolId: req.schoolId }, select: { classTeacherId: true } });
      if (cls?.classTeacherId !== req.user.id) { res.status(403).json({ error: 'You can only change assessments you entered, unless you are the class teacher.' }); return null; }
    }
    return row;
  }

  router.put('/assessments/:id', authenticate, authorize(WRITE_ROLES), async (req, res) => {
    try {
      const row = await loadEditable(req, res); if (!row) return;
      const parsed = readAssessmentBody(req.body || {}, parsers);
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      const updated = await prisma.quranAssessment.update({ where: { id: row.id }, data: parsed.data });
      res.json(presentAssessment(updated));
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'QURAN_ASSESSMENT', details: { id: row.id }, ipAddress: req.ip });
    } catch (error) {
      console.error('Error updating assessment:', error);
      res.status(500).json({ error: 'Failed to update the assessment' });
    }
  });

  router.delete('/assessments/:id', authenticate, authorize(WRITE_ROLES), async (req, res) => {
    try {
      const row = await loadEditable(req, res); if (!row) return;
      await prisma.quranAssessment.delete({ where: { id: row.id } });
      res.json({ message: 'Assessment deleted' });
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'DELETE', resource: 'QURAN_ASSESSMENT', details: { id: row.id }, ipAddress: req.ip });
    } catch (error) {
      console.error('Error deleting assessment:', error);
      res.status(500).json({ error: 'Failed to delete the assessment' });
    }
  });

  // ---- certificates --------------------------------------------------------
  router.post('/certificates', authenticate, authorize(WRITE_ROLES), async (req, res) => {
    try {
      const b = req.body || {};
      const studentId = parseInt(b.studentId);
      if (!Number.isInteger(studentId)) return res.status(400).json({ error: 'Student is required' });
      if (!CERT_KINDS.includes(b.kind)) return res.status(400).json({ error: 'Unknown certificate type' });
      const juz = optInt(b, 'juz'), surahNumber = optInt(b, 'surahNumber');
      if (Number.isNaN(juz) || Number.isNaN(surahNumber)) return res.status(400).json({ error: 'Invalid juz or surah' });
      if (b.kind === 'juz' && (juz == null || juz < 1 || juz > 30)) return res.status(400).json({ error: 'Choose a juz from 1 to 30' });
      if (b.kind === 'surah' && (surahNumber == null || !Q.surahInfo(surahNumber))) return res.status(400).json({ error: 'Choose a surah' });
      const custom = optText(b, 'title', 120);
      if (b.kind === 'excellence' && !custom) return res.status(400).json({ error: 'Give the certificate a title' });
      const detail = optText(b, 'detail', 300);
      if (!(await accessibleStudent(req, studentId))) return denied(res);

      const dupe = await prisma.quranCertificate.findFirst({
        where: { schoolId: req.schoolId, studentId, kind: b.kind, ...(b.kind === 'juz' ? { juz } : {}), ...(b.kind === 'surah' ? { surahNumber } : {}), ...(b.kind === 'excellence' ? { title: custom } : {}) },
        select: { id: true, serial: true }
      });
      if (dupe) return res.status(409).json({ error: `This certificate was already issued (${dupe.serial}).`, id: dupe.id });

      const title = certificateTitle(b.kind, { juz, surahNumber, title: custom });
      const year = new Date().getFullYear();
      let created = null;
      for (let attempt = 0; attempt < 5 && !created; attempt++) {
        const last = await prisma.quranCertificate.findFirst({ where: { schoolId: req.schoolId, serial: { startsWith: `QC-${year}-` } }, orderBy: { serial: 'desc' }, select: { serial: true } });
        try {
          created = await prisma.quranCertificate.create({
            data: { schoolId: req.schoolId, studentId, issuedById: req.user.id, kind: b.kind, title, detail: detail ?? null, juz: b.kind === 'juz' ? juz : null, surahNumber: b.kind === 'surah' ? surahNumber : null, serial: nextSerial(last?.serial, year) }
          });
        } catch (e) {
          if (e && e.code === 'P2002') continue; // serial taken by a parallel request: try the next one
          throw e;
        }
      }
      if (!created) return res.status(503).json({ error: 'Could not allocate a certificate number. Please try again.' });
      res.status(201).json(created);
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'CREATE', resource: 'QURAN_CERTIFICATE', details: { id: created.id, studentId, serial: created.serial }, ipAddress: req.ip });
    } catch (error) {
      console.error('Error issuing certificate:', error);
      res.status(500).json({ error: 'Failed to issue the certificate' });
    }
  });

  router.get('/certificates/student/:studentId', authenticate, recordsReadGuard, async (req, res) => {
    try {
      const rows = await prisma.quranCertificate.findMany({ where: { schoolId: req.schoolId, studentId: parseInt(req.params.studentId) }, orderBy: { issuedAt: 'desc' }, take: 200 });
      res.json(rows);
    } catch (error) {
      console.error('Error fetching certificates:', error);
      res.status(500).json({ error: 'Failed to fetch certificates' });
    }
  });

  // One certificate with what the print page needs. Students and parents may open their own.
  router.get('/certificates/:id', authenticate, async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid certificate' });
      const cert = await prisma.quranCertificate.findFirst({
        where: { id, schoolId: req.schoolId },
        include: { student: { select: { id: true, admissionNumber: true, user: { select: { firstName: true, lastName: true } }, classModel: { select: { name: true, arm: true } } } }, issuedBy: { select: { firstName: true, lastName: true } } }
      });
      if (!cert || !(await canReadStudent(req, cert.studentId))) return res.status(404).json({ error: 'Certificate not found' });
      const st = cert.student;
      res.json({
        id: cert.id, serial: cert.serial, kind: cert.kind, title: cert.title, detail: cert.detail, issuedAt: cert.issuedAt,
        studentName: st?.user ? `${st.user.firstName} ${st.user.lastName}`.trim() : 'Student',
        admissionNumber: st?.admissionNumber || '',
        className: st?.classModel ? `${st.classModel.name} ${st.classModel.arm || ''}`.trim() : '',
        issuedBy: cert.issuedBy ? `${cert.issuedBy.firstName} ${cert.issuedBy.lastName}`.trim() : ''
      });
    } catch (error) {
      console.error('Error fetching certificate:', error);
      res.status(500).json({ error: 'Failed to fetch the certificate' });
    }
  });

  router.delete('/certificates/:id', authenticate, authorize(['admin']), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const cert = Number.isInteger(id) ? await prisma.quranCertificate.findFirst({ where: { id, schoolId: req.schoolId }, select: { id: true, serial: true, studentId: true } }) : null;
      if (!cert) return res.status(404).json({ error: 'Certificate not found' });
      await prisma.quranCertificate.delete({ where: { id: cert.id } });
      res.json({ message: 'Certificate withdrawn' });
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'DELETE', resource: 'QURAN_CERTIFICATE', details: { id: cert.id, serial: cert.serial, studentId: cert.studentId }, ipAddress: req.ip });
    } catch (error) {
      console.error('Error withdrawing certificate:', error);
      res.status(500).json({ error: 'Failed to withdraw the certificate' });
    }
  });

  // ---- report cards --------------------------------------------------------
  async function periodFor(req) {
    const termId = optInt(req.query, 'termId');
    if (termId != null && !Number.isNaN(termId)) {
      const term = await prisma.term.findFirst({ where: { id: termId, schoolId: req.schoolId }, select: { id: true, name: true, startDate: true, endDate: true } });
      if (!term) return { error: 'Unknown term' };
      return { from: term.startDate, to: term.endDate < new Date() ? term.endDate : new Date(), label: term.name };
    }
    const now = new Date();
    return { from: new Date(now.getTime() - 120 * DAY), to: now, label: 'Last 120 days' };
  }

  async function reportFor(req, students, period) {
    const ids = students.map(s => s.id);
    const base = { schoolId: req.schoolId, studentId: { in: ids.length ? ids : [-1] } };
    const inPeriod = { gte: period.from, lte: period.to };
    const [juzRows, statusRows, countRows, contactRows, assessRows, passedRows, certRows] = await Promise.all([
      prisma.quranRecord.groupBy({ by: ['studentId', 'juz'], where: { ...base, juz: { not: null }, type: { in: LEDGER_TYPES } } }),
      prisma.quranRecord.groupBy({ by: ['studentId', 'status'], where: { ...base, date: inPeriod }, _count: { _all: true } }),
      prisma.quranRecord.groupBy({ by: ['studentId'], where: { ...base, date: inPeriod }, _count: { _all: true }, _max: { date: true }, _sum: { pages: true } }),
      prisma.quranRecord.groupBy({ by: ['studentId', 'juz'], where: { ...base, juz: { not: null }, type: { in: CONTACT_TYPES } }, _max: { date: true } }),
      prisma.quranAssessment.findMany({ where: { ...base, date: inPeriod }, orderBy: { date: 'desc' }, take: 5000 }),
      prisma.quranAssessment.groupBy({ by: ['studentId', 'juz'], where: { ...base, kind: 'juz_exam', passed: true, juz: { not: null } } }),
      prisma.quranCertificate.findMany({ where: base, orderBy: { issuedAt: 'desc' }, take: 5000 })
    ]);
    const group = (rows, fn) => { const m = new Map(); for (const r of rows) { const k = r.studentId; if (!m.has(k)) m.set(k, []); m.get(k).push(fn(r)); } return m; };
    const juzBy = group(juzRows, r => r.juz);
    const passedBy = group(passedRows, r => r.juz);
    const assessBy = group(assessRows, a => presentAssessment(a));
    const certBy = group(certRows, c => ({ id: c.id, serial: c.serial, kind: c.kind, title: c.title, issuedAt: c.issuedAt }));
    const statusBy = new Map();
    for (const r of statusRows) { const m = statusBy.get(r.studentId) || {}; m[r.status] = r._count._all; statusBy.set(r.studentId, m); }
    const countBy = new Map(countRows.map(r => [r.studentId, r]));
    const contactBy = new Map();
    for (const r of contactRows) { const m = contactBy.get(r.studentId) || new Map(); m.set(r.juz, r._max.date); contactBy.set(r.studentId, m); }

    return students.map(s => {
      const c = countBy.get(s.id);
      return buildReportCard({
        student: s.card, period: { from: period.from, to: period.to, label: period.label },
        juzCovered: juzBy.get(s.id), juzPassed: passedBy.get(s.id),
        pages: c?._sum?.pages || 0, statusCounts: statusBy.get(s.id), entries: c?._count?._all || 0, last: c?._max?.date || null,
        contact: contactBy.get(s.id), assessments: assessBy.get(s.id) || [], certificates: certBy.get(s.id) || [],
        revisionFromLastContact, revisionDays: revisionDaysFrom(req.query.revisionDays)
      });
    });
  }

  const cardOf = s => ({ id: s.id, name: s.user ? `${s.user.firstName} ${s.user.lastName}`.trim() : `Student ${s.id}`, admissionNumber: s.admissionNumber, className: s.classModel ? `${s.classModel.name} ${s.classModel.arm || ''}`.trim() : '' });
  const studentSelect = { id: true, admissionNumber: true, user: { select: { firstName: true, lastName: true } }, classModel: { select: { name: true, arm: true } } };

  router.get('/report/student/:studentId', authenticate, recordsReadGuard, async (req, res) => {
    try {
      const studentId = parseInt(req.params.studentId);
      const period = await periodFor(req);
      if (period.error) return res.status(400).json({ error: period.error });
      const st = await prisma.student.findFirst({ where: { id: studentId, schoolId: req.schoolId }, select: studentSelect });
      if (!st) return res.status(404).json({ error: 'Student not found' });
      const [card] = await reportFor(req, [{ id: st.id, card: cardOf(st) }], period);
      res.json(card);
    } catch (error) {
      console.error('Error building report card:', error);
      res.status(500).json({ error: 'Failed to build the report card' });
    }
  });

  router.get('/report/class/:classId', authenticate, staffTracker, async (req, res) => {
    try {
      const classId = parseInt(req.params.classId);
      if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Invalid class' });
      if (!(await canAccessClass(req, classId))) return denied(res);
      const period = await periodFor(req);
      if (period.error) return res.status(400).json({ error: period.error });
      const students = await prisma.student.findMany({ where: { schoolId: req.schoolId, classId, status: 'active' }, select: studentSelect });
      const cards = await reportFor(req, students.map(s => ({ id: s.id, card: cardOf(s) })), period);
      res.json(cards.sort((a, b) => a.student.name.localeCompare(b.student.name)));
    } catch (error) {
      console.error('Error building class report cards:', error);
      res.status(500).json({ error: 'Failed to build the report cards' });
    }
  });

  return router;
};

module.exports.helpers = { readAssessmentBody, parseRubric, nextSerial, certificateTitle, buildReportCard, presentAssessment, KINDS, CERT_KINDS, PASS_MARK };
