// Qur'an homework, the weekly parent digest, and recitation audio.
// Mounted inside routes/quran-tracker.js so it shares the module gate and the class-access rules.
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { logAction } = require('../utils/audit');
const { pickParentPhone, maskPhone } = require('../utils/feeReminders');
const Q = require('../utils/quranData');

const HW_KINDS = ['sabaq', 'sabqi', 'manzil', 'tajweed', 'other'];
const HW_STATUS = ['open', 'done', 'cancelled'];
const DAY = 24 * 3600 * 1000;
const AUDIO_DIR = path.join(__dirname, '..', 'uploads', 'quran-audio');
const AUDIO_URL_PREFIX = '/uploads/quran-audio/'; // recordings saved by the first version, still served from disk
const AUDIO_API_PREFIX = '/api/quran-tracker/audio/';
const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const AUDIO_TYPES = { 'audio/webm': '.webm', 'video/webm': '.webm', 'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a', 'audio/m4a': '.m4a', 'audio/aac': '.m4a', 'audio/mpeg': '.mp3', 'audio/mp3': '.mp3', 'audio/ogg': '.ogg', 'audio/wav': '.wav', 'audio/x-wav': '.wav' };
const KIND_WORD = { sabaq: 'new lesson', sabqi: 'recent revision', manzil: 'old revision', tajweed: 'tajweed practice', other: 'task' };

// ---- pure helpers (exported for tests) -------------------------------------
function readHomeworkBody(b, { optInt, optFloat, optText, parseDate }, { now = new Date(), allowPast = false } = {}) {
  if (!HW_KINDS.includes(b.kind)) return { error: 'Unknown homework type' };
  const due = parseDate(b.dueDate);
  if (!b.dueDate || !due) return { error: 'A valid due date is required' };
  if (!allowPast && due.getTime() < now.getTime() - 2 * DAY) return { error: 'The due date is in the past' };
  if (due.getTime() > now.getTime() + 366 * DAY) return { error: 'The due date is too far ahead' };

  const surahNumber = optInt(b, 'surahNumber'), ayahStart = optInt(b, 'ayahStart'), ayahEnd = optInt(b, 'ayahEnd'), juz = optInt(b, 'juz');
  const pages = optFloat(b, 'pages');
  if ([surahNumber, ayahStart, ayahEnd, juz, pages].some(Number.isNaN)) return { error: 'Position fields must be numbers' };
  if (juz != null && (juz < 1 || juz > 30)) return { error: 'Juz must be between 1 and 30' };
  if (pages != null && (pages <= 0 || pages > 604)) return { error: 'Pages must be between 0 and 604' };
  if (surahNumber != null) {
    const err = Q.checkRange(surahNumber, ayahStart, ayahEnd);
    if (err) return { error: err };
  } else if (ayahStart != null || ayahEnd != null) {
    return { error: 'Choose a surah for the ayah range' };
  }
  const instructions = optText(b, 'instructions', 500);
  if (surahNumber == null && juz == null && pages == null && !instructions) return { error: 'Say what to learn: a surah, a juz, pages, or a note' };
  const status = b.status === undefined ? undefined : b.status;
  if (status !== undefined && !HW_STATUS.includes(status)) return { error: 'Unknown status' };
  return { data: { kind: b.kind, dueDate: due, surahNumber: surahNumber ?? null, ayahStart: ayahStart ?? null, ayahEnd: ayahEnd ?? null, juz: juz ?? null, pages: pages ?? null, instructions: instructions ?? null, ...(status ? { status } : {}) } };
}

function describeHomework(h) {
  const parts = [];
  if (h.surahNumber) {
    const s = Q.surahInfo(h.surahNumber);
    parts.push(`${s.en}${h.ayahStart ? ` ${h.ayahStart}${h.ayahEnd && h.ayahEnd !== h.ayahStart ? `-${h.ayahEnd}` : ''}` : ''}`);
  }
  if (h.juz) parts.push(`Juz ${h.juz}`);
  if (h.pages) parts.push(`${h.pages} page${h.pages === 1 ? '' : 's'}`);
  if (h.instructions) parts.push(h.instructions);
  return parts.join(', ') || KIND_WORD[h.kind] || 'task';
}

const presentHomework = h => ({
  id: h.id, classId: h.classId, studentId: h.studentId, kind: h.kind,
  surahNumber: h.surahNumber, surah: h.surahNumber ? Q.surahInfo(h.surahNumber)?.en : null,
  ayahStart: h.ayahStart, ayahEnd: h.ayahEnd, juz: h.juz, pages: h.pages, instructions: h.instructions,
  dueDate: h.dueDate, status: h.status, teacherId: h.teacherId, summary: describeHomework(h),
  ...(h.student ? { studentName: h.student.user ? `${h.student.user.firstName} ${h.student.user.lastName}`.trim() : null } : {})
});

const { tagLabels, tagList } = require('../utils/tajweedTags');

// The most frequent tajweed notes in a list of records (up to three), as readable labels.
function topTajweed(records, max = 3) {
  const count = new Map();
  for (const r of records) for (const k of tagList(r.tajweedTags)) count.set(k, (count.get(k) || 0) + 1);
  const keys = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max).map(e => e[0]);
  return tagLabels(keys.join(','));
}

const fmtDay = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

// The WhatsApp text for one student. Plain facts only: no scores of other children, no passwords.
function buildDigestMessage({ schoolName, studentName, parentName, from, to, entries, lastLesson, averageStatus, overdue, homework, tajweed = [] }) {
  const lines = [];
  lines.push(`Assalamu alaikum${parentName ? ` ${parentName}` : ''},`);
  lines.push(`Qur'an update for *${studentName}* from ${schoolName} (${fmtDay(from)} to ${fmtDay(to)}):`);
  if (!entries) lines.push('- No Qur\'an entry was recorded this week.');
  else {
    lines.push(`- ${entries} entr${entries === 1 ? 'y' : 'ies'} recorded${averageStatus ? `, overall ${averageStatus}` : ''}.`);
    if (lastLesson) lines.push(`- Latest new lesson: ${lastLesson}.`);
    if (tajweed.length) lines.push(`- Tajweed to practise: ${tajweed.join(', ')}.`);
  }
  if (overdue > 0) lines.push(`- ${overdue} juz ${overdue === 1 ? 'is' : 'are'} due for revision at home.`);
  if (homework.length) {
    lines.push('Homework:');
    for (const h of homework.slice(0, 3)) lines.push(`- ${describeHomework(h)} (due ${fmtDay(h.dueDate)})`);
  }
  lines.push('Jazakumullahu khayran for your support.');
  return lines.join('\n');
}

const whatsappLink = (phone, text) => (phone ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : null);

// Only files this module wrote can be removed.
function removeAudioFile(url) {
  if (!url || typeof url !== 'string' || !url.startsWith(AUDIO_URL_PREFIX)) return;
  const name = path.basename(url);
  const full = path.join(AUDIO_DIR, name);
  if (path.dirname(full) !== AUDIO_DIR) return;
  fs.unlink(full, () => {});
}

module.exports = function createFamilyRouter(ctx) {
  const router = express.Router();
  const { WRITE_ROLES, staffTracker, canAccessClass, accessibleStudent, denied, optInt, optFloat, optText, parseDate, recordsReadGuard, loadEditableRecord, LEDGER_TYPES, CONTACT_TYPES, revisionFromLastContact } = ctx;
  const parsers = { optInt, optFloat, optText, parseDate };

  // ---- homework ------------------------------------------------------------
  const studentName = s => (s?.user ? `${s.user.firstName} ${s.user.lastName}`.trim() : `Student ${s?.id}`);

  router.get('/homework/class/:classId', authenticate, staffTracker, async (req, res) => {
    try {
      const classId = parseInt(req.params.classId);
      if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Invalid class' });
      if (!(await canAccessClass(req, classId))) return denied(res);
      const rows = await prisma.quranHomework.findMany({
        where: { schoolId: req.schoolId, classId, OR: [{ status: 'open' }, { dueDate: { gte: new Date(Date.now() - 14 * DAY) } }] },
        include: { student: { select: { id: true, user: { select: { firstName: true, lastName: true } } } } },
        orderBy: { dueDate: 'asc' }, take: 200
      });
      res.json(rows.map(presentHomework));
    } catch (error) {
      console.error('Error fetching homework:', error);
      res.status(500).json({ error: 'Failed to fetch homework' });
    }
  });

  router.post('/homework', authenticate, authorize(WRITE_ROLES), async (req, res) => {
    try {
      const b = req.body || {};
      const classId = parseInt(b.classId);
      if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Class is required' });
      const parsed = readHomeworkBody(b, parsers);
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      if (!(await canAccessClass(req, classId))) return denied(res);
      const studentId = optInt(b, 'studentId');
      if (Number.isNaN(studentId)) return res.status(400).json({ error: 'Invalid student' });
      if (studentId != null) {
        const st = await prisma.student.findFirst({ where: { id: studentId, schoolId: req.schoolId, classId }, select: { id: true } });
        if (!st) return res.status(400).json({ error: 'That student is not in this class' });
      }
      const row = await prisma.quranHomework.create({ data: { schoolId: req.schoolId, classId, studentId: studentId ?? null, teacherId: req.user.id, ...parsed.data } });
      res.status(201).json(presentHomework(row));
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'CREATE', resource: 'QURAN_HOMEWORK', details: { id: row.id, classId, studentId: studentId ?? null }, ipAddress: req.ip });
    } catch (error) {
      console.error('Error creating homework:', error);
      res.status(500).json({ error: 'Failed to save the homework' });
    }
  });

  async function loadEditableHomework(req, res) {
    const id = parseInt(req.params.id);
    const row = Number.isInteger(id) ? await prisma.quranHomework.findFirst({ where: { id, schoolId: req.schoolId }, select: { id: true, classId: true, teacherId: true } }) : null;
    if (!row) { res.status(404).json({ error: 'Homework not found' }); return null; }
    if (!(await canAccessClass(req, row.classId))) { denied(res); return null; }
    if (req.user.role === 'teacher' && row.teacherId !== req.user.id) {
      const cls = await prisma.class.findFirst({ where: { id: row.classId, schoolId: req.schoolId }, select: { classTeacherId: true } });
      if (cls?.classTeacherId !== req.user.id) { res.status(403).json({ error: 'You can only change homework you set, unless you are the class teacher.' }); return null; }
    }
    return row;
  }

  router.put('/homework/:id', authenticate, authorize(WRITE_ROLES), async (req, res) => {
    try {
      const row = await loadEditableHomework(req, res); if (!row) return;
      const b = req.body || {};
      // A quick status change ("mark done") sends only the status.
      if (Object.keys(b).length === 1 && has(b, 'status')) {
        if (!HW_STATUS.includes(b.status)) return res.status(400).json({ error: 'Unknown status' });
        const u = await prisma.quranHomework.update({ where: { id: row.id }, data: { status: b.status } });
        return res.json(presentHomework(u));
      }
      const parsed = readHomeworkBody(b, parsers, { allowPast: true }); // editing may keep an earlier due date
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      const u = await prisma.quranHomework.update({ where: { id: row.id }, data: parsed.data });
      res.json(presentHomework(u));
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'QURAN_HOMEWORK', details: { id: row.id }, ipAddress: req.ip });
    } catch (error) {
      console.error('Error updating homework:', error);
      res.status(500).json({ error: 'Failed to update the homework' });
    }
  });

  router.delete('/homework/:id', authenticate, authorize(WRITE_ROLES), async (req, res) => {
    try {
      const row = await loadEditableHomework(req, res); if (!row) return;
      await prisma.quranHomework.delete({ where: { id: row.id } });
      res.json({ message: 'Homework deleted' });
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'DELETE', resource: 'QURAN_HOMEWORK', details: { id: row.id }, ipAddress: req.ip });
    } catch (error) {
      console.error('Error deleting homework:', error);
      res.status(500).json({ error: 'Failed to delete the homework' });
    }
  });

  // What a student (or their parent) should be working on: class-wide items and ones set for this student.
  router.get('/homework/student/:studentId', authenticate, recordsReadGuard, async (req, res) => {
    try {
      const studentId = parseInt(req.params.studentId);
      const st = await prisma.student.findFirst({ where: { id: studentId, schoolId: req.schoolId }, select: { id: true, classId: true } });
      if (!st || !st.classId) return res.json([]);
      const rows = await prisma.quranHomework.findMany({
        where: { schoolId: req.schoolId, classId: st.classId, status: { in: ['open', 'done'] }, dueDate: { gte: new Date(Date.now() - 14 * DAY) }, OR: [{ studentId: null }, { studentId }] },
        orderBy: { dueDate: 'asc' }, take: 30
      });
      res.json(rows.map(presentHomework));
    } catch (error) {
      console.error('Error fetching student homework:', error);
      res.status(500).json({ error: 'Failed to fetch homework' });
    }
  });

  // ---- weekly parent digest ------------------------------------------------
  router.get('/digest/class/:classId', authenticate, staffTracker, async (req, res) => {
    try {
      const classId = parseInt(req.params.classId);
      if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Invalid class' });
      if (!(await canAccessClass(req, classId))) return denied(res);
      const now = new Date();
      const from = new Date(now.getTime() - 7 * DAY);

      const [school, students] = await Promise.all([
        prisma.school.findUnique({ where: { id: req.schoolId }, select: { name: true } }),
        prisma.student.findMany({
          where: { schoolId: req.schoolId, classId, status: 'active' },
          select: { id: true, parentPhone: true, parentGuardianPhone: true, parentGuardianName: true, user: { select: { firstName: true, lastName: true } }, parent: { select: { phone: true, user: { select: { firstName: true, lastName: true } } } } }
        })
      ]);
      const ids = students.map(s => s.id);
      const base = { schoolId: req.schoolId, studentId: { in: ids.length ? ids : [-1] } };
      const [recs, contact, homework] = await Promise.all([
        prisma.quranRecord.findMany({ where: { ...base, date: { gte: from } }, orderBy: { date: 'desc' }, select: { studentId: true, type: true, status: true, surahNumber: true, ayahStart: true, ayahEnd: true, date: true, tajweedTags: true }, take: 20000 }),
        prisma.quranRecord.groupBy({ by: ['studentId', 'juz'], where: { ...base, juz: { not: null }, type: { in: CONTACT_TYPES } }, _max: { date: true } }),
        prisma.quranHomework.findMany({ where: { schoolId: req.schoolId, classId, status: 'open', dueDate: { gte: new Date(now.getTime() - DAY) } }, orderBy: { dueDate: 'asc' }, take: 100 })
      ]);
      const STATUS_SCORE = { Poor: 1, Fair: 2, Good: 3, Excellent: 4 };
      const label = avg => (avg >= 3.5 ? 'Excellent' : avg >= 2.5 ? 'Good' : avg >= 1.5 ? 'Fair' : avg > 0 ? 'Poor' : null);
      const recBy = new Map();
      for (const r of recs) { const l = recBy.get(r.studentId) || []; l.push(r); recBy.set(r.studentId, l); }
      const contactBy = new Map();
      for (const c of contact) { const m = contactBy.get(c.studentId) || new Map(); m.set(c.juz, c._max.date); contactBy.set(c.studentId, m); }

      const out = students.map(s => {
        const list = recBy.get(s.id) || [];
        const scored = list.filter(r => STATUS_SCORE[r.status]);
        const last = list.find(r => LEDGER_TYPES.includes(r.type) && r.surahNumber);
        const lastLesson = last ? `${Q.surahInfo(last.surahNumber).en}${last.ayahStart ? ` ${last.ayahStart}${last.ayahEnd && last.ayahEnd !== last.ayahStart ? `-${last.ayahEnd}` : ''}` : ''}` : null;
        const rev = revisionFromLastContact(contactBy.get(s.id) || new Map(), now, 30);
        const name = studentName(s);
        const phone = pickParentPhone(s);
        const parentName = s.parent?.user ? `${s.parent.user.firstName} ${s.parent.user.lastName}`.trim() : (s.parentGuardianName || '');
        const message = buildDigestMessage({
          schoolName: school?.name || 'the school', studentName: name, parentName, from, to: now,
          entries: list.length, lastLesson, averageStatus: label(scored.length ? scored.reduce((n, r) => n + STATUS_SCORE[r.status], 0) / scored.length : 0),
          overdue: rev.overdue, homework: homework.filter(h => h.studentId == null || h.studentId === s.id),
          tajweed: topTajweed(list)
        });
        return { id: s.id, name, parentName, entries: list.length, phoneMasked: phone ? maskPhone(phone) : null, whatsappUrl: whatsappLink(phone, message), message };
      }).sort((a, b) => a.name.localeCompare(b.name));
      res.json({ from, to: now, students: out });
    } catch (error) {
      console.error('Error building digest:', error);
      res.status(500).json({ error: 'Failed to build the digest' });
    }
  });

  // ---- recitation audio ----------------------------------------------------
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_AUDIO_BYTES, files: 1 },
    fileFilter: (req, file, cb) => (AUDIO_TYPES[String(file.mimetype).toLowerCase().split(';')[0]] ? cb(null, true) : cb(new Error('AUDIO_TYPE')))
  });
  const runUpload = (req, res, next) => upload.single('audio')(req, res, err => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'The recording is too large. The limit is 5 MB.' });
    if (err.message === 'AUDIO_TYPE') return res.status(400).json({ error: 'Only audio recordings can be uploaded.' });
    return res.status(400).json({ error: 'The recording could not be read.' });
  });

  router.post('/records/:id/audio', authenticate, authorize(WRITE_ROLES), async (req, res, next) => {
    // Check access before reading the upload so a blocked user cannot make the server buffer 5 MB.
    try {
      const record = await loadEditableRecord(req, res);
      if (!record) return;
      req.audioRecord = record;
      next();
    } catch (error) {
      console.error('Error checking audio access:', error);
      res.status(500).json({ error: 'Failed to check access' });
    }
  }, runUpload, async (req, res) => {
    try {
      if (!req.file || !req.file.size) return res.status(400).json({ error: 'No recording received.' });
      const mime = String(req.file.mimetype).toLowerCase().split(';')[0];
      const recordId = req.audioRecord.id;
      // Cloud storage when configured; otherwise the database, so nothing depends on the server disk.
      let url = null;
      try { url = await require('../services/storageService').uploadAudio(req.file.buffer); } catch (e) { console.error('[Quran audio] cloud upload failed, keeping it in the database:', e.message); }
      if (url) {
        await prisma.quranAudio.deleteMany({ where: { recordId } });
      } else {
        await prisma.quranAudio.upsert({
          where: { recordId },
          update: { schoolId: req.schoolId, mime, size: req.file.size, data: req.file.buffer },
          create: { recordId, schoolId: req.schoolId, mime, size: req.file.size, data: req.file.buffer }
        });
        url = `${AUDIO_API_PREFIX}${req.audioRecord.studentId}/${recordId}`;
      }
      const oldUrl = (await prisma.quranRecord.findFirst({ where: { id: recordId, schoolId: req.schoolId }, select: { audioUrl: true } }))?.audioUrl;
      await prisma.quranRecord.update({ where: { id: recordId }, data: { audioUrl: url } });
      if (oldUrl !== url) removeAudioFile(oldUrl);
      res.status(201).json({ audioUrl: url });
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPLOAD_AUDIO', resource: 'QURAN_RECORD', details: { recordId: req.audioRecord.id, bytes: req.file.size }, ipAddress: req.ip });
    } catch (error) {
      console.error('Error saving recitation audio:', error);
      res.status(500).json({ error: 'Failed to save the recording' });
    }
  });

  // Playback for recordings kept in the database. Same read rules as the student's records.
  router.get('/audio/:studentId/:recordId', authenticate, recordsReadGuard, async (req, res) => {
    try {
      const studentId = parseInt(req.params.studentId), recordId = parseInt(req.params.recordId);
      if (!Number.isInteger(recordId)) return res.status(404).json({ error: 'Recording not found' });
      const row = await prisma.quranAudio.findFirst({ where: { recordId, schoolId: req.schoolId, record: { studentId, schoolId: req.schoolId } } });
      if (!row) return res.status(404).json({ error: 'Recording not found' });
      res.set({ 'Content-Type': row.mime, 'Content-Length': String(row.data.length), 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
      res.send(Buffer.from(row.data));
    } catch (error) {
      console.error('Error serving recitation audio:', error);
      res.status(500).json({ error: 'Failed to load the recording' });
    }
  });

  router.delete('/records/:id/audio', authenticate, authorize(WRITE_ROLES), async (req, res) => {
    try {
      const record = await loadEditableRecord(req, res);
      if (!record) return;
      const curUrl = (await prisma.quranRecord.findFirst({ where: { id: record.id, schoolId: req.schoolId }, select: { audioUrl: true } }))?.audioUrl;
      await prisma.quranRecord.update({ where: { id: record.id }, data: { audioUrl: null } });
      await prisma.quranAudio.deleteMany({ where: { recordId: record.id } });
      removeAudioFile(curUrl);
      res.json({ message: 'Recording removed' });
    } catch (error) {
      console.error('Error removing audio:', error);
      res.status(500).json({ error: 'Failed to remove the recording' });
    }
  });

  return router;
};

function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

module.exports.helpers = { topTajweed, readHomeworkBody, describeHomework, buildDigestMessage, whatsappLink, removeAudioFile, AUDIO_TYPES, MAX_AUDIO_BYTES, AUDIO_DIR };
