// Recitation submissions: a student (or a parent for them) records a recitation, the teacher listens and answers
// with a rating, tajweed notes and written or spoken feedback.
// Mounted inside routes/quran-tracker.js so it shares the module gate and the class-access rules.
// The audio is kept in cloud storage only; without it submissions are refused so recordings never fill the database.
const express = require('express');
const multer = require('multer');
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { logAction } = require('../utils/audit');
const storage = require('../services/storageService');

const RATINGS = ['Poor', 'Fair', 'Good', 'Excellent'];
const { TAGS } = require('../utils/tajweedTags');
const AUDIO_TYPES = ['audio/webm', 'video/webm', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/x-wav'];
const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const MAX_PENDING = 10;
const MAX_PER_DAY = 20;
const DAY = 24 * 3600 * 1000;
const MAX_TEXT = 1000;
const MAX_NOTE = 300;

const blank = v => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
const intOrNull = v => { if (blank(v)) return null; const n = Number(v); return Number.isInteger(n) ? n : NaN; };
const studentName = s => `${s.user?.firstName || ''} ${s.user?.lastName || ''}`.trim() || s.admissionNumber || `Student ${s.id}`;

// ---- pure helpers (exported for tests) -------------------------------------
// What the sender typed with the recording. Returns { error } or { value }.
function readSubmission(body) {
  const b = body && typeof body === 'object' ? body : {};
  const surahNumber = intOrNull(b.surahNumber), ayahStart = intOrNull(b.ayahStart), ayahEnd = intOrNull(b.ayahEnd);
  if ([surahNumber, ayahStart, ayahEnd].some(Number.isNaN)) return { error: 'Surah and ayah must be numbers' };
  if (surahNumber !== null && (surahNumber < 1 || surahNumber > 114)) return { error: 'Surah must be between 1 and 114' };
  for (const a of [ayahStart, ayahEnd]) if (a !== null && (a < 1 || a > 286)) return { error: 'Ayah must be between 1 and 286' };
  if (ayahStart !== null && ayahEnd !== null && ayahEnd < ayahStart) return { error: 'Ayah end cannot be before ayah start' };
  if ((ayahStart !== null || ayahEnd !== null) && surahNumber === null) return { error: 'Choose a surah for the ayah numbers' };
  const note = blank(b.note) ? null : String(b.note).trim();
  if (note && note.length > MAX_NOTE) return { error: `The note can be at most ${MAX_NOTE} characters` };
  return { value: { surahNumber, ayahStart, ayahEnd, note } };
}

// The teacher's answer. Returns { error } or { value }; at least one of rating, tags or text is needed.
function readReview(body, hasFeedbackAudio) {
  const b = body && typeof body === 'object' ? body : {};
  const rating = blank(b.rating) ? null : String(b.rating);
  if (rating && !RATINGS.includes(rating)) return { error: 'Unknown rating' };
  let tags = b.tajweedTags;
  if (typeof tags === 'string') tags = tags.split(',');
  if (tags === undefined || tags === null) tags = [];
  if (!Array.isArray(tags)) return { error: 'Tajweed notes must be a list' };
  tags = [...new Set(tags.map(t => String(t).trim()).filter(Boolean))];
  if (tags.some(t => !TAGS[t])) return { error: 'Unknown tajweed note' };
  const feedbackText = blank(b.feedbackText) ? null : String(b.feedbackText).trim();
  if (feedbackText && feedbackText.length > MAX_TEXT) return { error: `Feedback can be at most ${MAX_TEXT} characters` };
  if (!rating && !tags.length && !feedbackText && !hasFeedbackAudio) return { error: 'Add a rating, a tajweed note, a message or a voice note' };
  return { value: { rating, tajweedTags: tags.join(','), feedbackText } };
}

// Private recordings are played through the app (it checks who is asking); older public links are returned as they are.
const isPrivate = v => typeof v === 'string' && v.startsWith('private:');
const audioPath = (s, kind) => `/api/quran-tracker/submissions/${s.id}/${kind}`;

const present = (s, studentById) => ({
  id: s.id, studentId: s.studentId, student: studentById ? studentById.get(s.studentId) || null : undefined,
  surahNumber: s.surahNumber, ayahStart: s.ayahStart, ayahEnd: s.ayahEnd, note: s.note, audioUrl: isPrivate(s.audioUrl) ? audioPath(s, 'audio') : s.audioUrl,
  status: s.status, rating: s.rating, tajweedTags: s.tajweedTags ? s.tajweedTags.split(',') : [],
  feedbackText: s.feedbackText, feedbackAudioUrl: isPrivate(s.feedbackAudioUrl) ? audioPath(s, 'feedback-audio') : s.feedbackAudioUrl, reviewedAt: s.reviewedAt, createdAt: s.createdAt
});

module.exports = ctx => {
  const router = express.Router();
  const { staffTracker, canAccessClass, recordsReadGuard, denied, WRITE_ROLES } = ctx;

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_AUDIO_BYTES, files: 1 },
    fileFilter: (req, file, cb) => (AUDIO_TYPES.includes(String(file.mimetype).toLowerCase().split(';')[0]) ? cb(null, true) : cb(new Error('AUDIO_TYPE')))
  });
  const runUpload = (req, res, next) => upload.single('audio')(req, res, err => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'The recording is too large. The limit is 5 MB.' });
    if (err.message === 'AUDIO_TYPE') return res.status(400).json({ error: 'Only audio recordings can be uploaded.' });
    return res.status(400).json({ error: 'The recording could not be read.' });
  });
  const needStorage = (req, res, next) => (storage.isCloudinaryConfigured ? next() : res.status(503).json({ error: 'Audio storage is not set up yet. Ask the school administrator.' }));

  // Push is best effort and never delays or fails the request.
  const notify = (userIds, schoolId, payload) => {
    try {
      const { sendNotification } = require('../services/PushService');
      for (const id of [...new Set(userIds.filter(Number.isInteger))]) sendNotification(id, schoolId, payload).catch(() => {});
    } catch (e) { /* push not configured */ }
  };

  // The student record a student or parent may submit for (null when not allowed).
  async function ownStudent(req, wantedId) {
    const { role, id } = req.user;
    const select = { id: true, classId: true, userId: true, admissionNumber: true, user: { select: { firstName: true, lastName: true } } };
    if (role === 'student') return prisma.student.findFirst({ where: { userId: id, schoolId: req.schoolId }, select });
    if (role === 'parent') {
      if (!Number.isInteger(wantedId)) return null;
      return prisma.student.findFirst({ where: { id: wantedId, schoolId: req.schoolId, parent: { userId: id } }, select });
    }
    return null;
  }

  router.get('/submissions/config', authenticate, (req, res) => res.json({ audioStorage: !!storage.isCloudinaryConfigured, tags: TAGS, ratings: RATINGS }));

  router.post('/submissions', authenticate, authorize(['student', 'parent']), needStorage, runUpload, async (req, res) => {
    try {
      if (!req.file || !req.file.size) return res.status(400).json({ error: 'No recording received.' });
      const st = await ownStudent(req, parseInt(req.body.studentId, 10));
      if (!st) return res.status(403).json({ error: 'You can only send recitations for your own children.' });
      const read = readSubmission(req.body);
      if (read.error) return res.status(400).json({ error: read.error });
      const [pending, today] = await Promise.all([
        prisma.quranSubmission.count({ where: { studentId: st.id, schoolId: req.schoolId, status: 'pending' } }),
        prisma.quranSubmission.count({ where: { studentId: st.id, schoolId: req.schoolId, createdAt: { gte: new Date(Date.now() - DAY) } } })
      ]);
      if (pending >= MAX_PENDING) return res.status(429).json({ error: 'There are already several recitations waiting for the teacher. Please wait for feedback first.' });
      if (today >= MAX_PER_DAY) return res.status(429).json({ error: 'The daily limit for recitations was reached. Try again tomorrow.' });
      let url;
      try { url = await storage.uploadPrivateAudio(req.file.buffer, 'quran-submissions'); } catch (e) { console.error('[Quran submission] upload failed:', e.message); }
      if (!url) return res.status(502).json({ error: 'The recording could not be stored. Please try again.' });
      const row = await prisma.quranSubmission.create({ data: { ...read.value, schoolId: req.schoolId, studentId: st.id, classId: st.classId, submittedById: req.user.id, audioUrl: url } });
      res.status(201).json(present(row));
      if (st.classId) {
        const cls = await prisma.class.findFirst({ where: { id: st.classId, schoolId: req.schoolId }, select: { classTeacherId: true } }).catch(() => null);
        if (cls && cls.classTeacherId) notify([cls.classTeacherId], req.schoolId, { title: 'New recitation to review', body: `${studentName(st)} sent a recitation.`, url: '/dashboard/quran-submissions' });
      }
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'CREATE', resource: 'QURAN_SUBMISSION', details: { submissionId: row.id, studentId: st.id, bytes: req.file.size }, ipAddress: req.ip });
    } catch (error) {
      console.error('Submission create error:', error);
      if (!res.headersSent) res.status(500).json({ error: 'Failed to send the recitation' });
    }
  });

  // The teacher's queue for one halaqah.
  router.get('/submissions', authenticate, staffTracker, async (req, res) => {
    try {
      const classId = parseInt(req.query.classId, 10);
      if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Class is required' });
      if (!(await canAccessClass(req, classId))) return denied(res);
      const status = ['pending', 'reviewed'].includes(req.query.status) ? req.query.status : undefined;
      const rows = await prisma.quranSubmission.findMany({
        where: { schoolId: req.schoolId, classId, ...(status ? { status } : {}) },
        orderBy: { createdAt: status === 'reviewed' ? 'desc' : 'asc' }, take: 100
      });
      const ids = [...new Set(rows.map(r => r.studentId))];
      const students = ids.length ? await prisma.student.findMany({ where: { id: { in: ids }, schoolId: req.schoolId }, select: { id: true, admissionNumber: true, user: { select: { firstName: true, lastName: true } } } }) : [];
      const by = new Map(students.map(s => [s.id, studentName(s)]));
      res.json(rows.map(r => present(r, by)));
    } catch (error) {
      console.error('Submission list error:', error);
      res.status(500).json({ error: 'Failed to load recitations' });
    }
  });

  // One student's recitations and the feedback on them. Staff of the class, the student and the parents may read.
  router.get('/submissions/student/:studentId', authenticate, recordsReadGuard, async (req, res) => {
    try {
      const studentId = parseInt(req.params.studentId, 10);
      const rows = await prisma.quranSubmission.findMany({ where: { schoolId: req.schoolId, studentId }, orderBy: { createdAt: 'desc' }, take: 100 });
      res.json(rows.map(r => present(r)));
    } catch (error) {
      console.error('Student submissions error:', error);
      res.status(500).json({ error: 'Failed to load recitations' });
    }
  });

  // Plays a private recording. Staff of the halaqah, the student and the student's parents may listen; nobody else.
  async function canHear(req, row) {
    const role = req.user.role;
    if (role === 'student' || role === 'parent') {
      const st = await prisma.student.findFirst({ where: { id: row.studentId, schoolId: req.schoolId, OR: [{ userId: req.user.id }, { parent: { userId: req.user.id } }] }, select: { id: true } });
      return !!st;
    }
    return !!row.classId && (await canAccessClass(req, row.classId));
  }
  const streamAudio = field => async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const row = Number.isInteger(id) ? await prisma.quranSubmission.findFirst({ where: { id, schoolId: req.schoolId } }) : null;
      if (!row) return res.status(404).json({ error: 'Recitation not found' });
      if (!(await canHear(req, row))) return res.status(403).json({ error: 'You cannot listen to this recording.' });
      if (!isPrivate(row[field])) return res.status(404).json({ error: 'There is no recording here.' });
      const audio = await storage.openAudio(row[field]);
      const type = /^(audio|video)\//.test(audio.contentType) ? audio.contentType : 'application/octet-stream';
      res.set({ 'Content-Type': type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
      if (audio.length) res.set('Content-Length', String(audio.length));
      audio.stream.on('error', () => res.destroy());
      audio.stream.pipe(res);
    } catch (error) {
      console.error('Recording stream error:', error.message);
      if (!res.headersSent) res.status(502).json({ error: 'The recording could not be loaded. Please try again.' });
    }
  };
  router.get('/submissions/:id/audio', authenticate, streamAudio('audioUrl'));
  router.get('/submissions/:id/feedback-audio', authenticate, streamAudio('feedbackAudioUrl'));

  async function reviewable(req, res) {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) { res.status(400).json({ error: 'Invalid recitation' }); return null; }
    const row = await prisma.quranSubmission.findFirst({ where: { id, schoolId: req.schoolId } });
    if (!row) { res.status(404).json({ error: 'Recitation not found' }); return null; }
    if (!row.classId || !(await canAccessClass(req, row.classId))) { denied(res); return null; }
    return row;
  }

  router.put('/submissions/:id/review', authenticate, authorize(WRITE_ROLES), async (req, res) => {
    try {
      const row = await reviewable(req, res); if (!row) return;
      const read = readReview(req.body, !!row.feedbackAudioUrl);
      if (read.error) return res.status(400).json({ error: read.error });
      const updated = await prisma.quranSubmission.update({ where: { id: row.id }, data: { ...read.value, status: 'reviewed', reviewedById: req.user.id, reviewedAt: new Date() } });
      res.json(present(updated));
      const st = await prisma.student.findFirst({ where: { id: row.studentId, schoolId: req.schoolId }, select: { userId: true, parent: { select: { userId: true } } } }).catch(() => null);
      if (st) notify([st.userId, st.parent && st.parent.userId], req.schoolId, { title: 'Feedback on a recitation', body: 'Your teacher has answered a recitation.', url: '/dashboard/quran-submissions' });
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'REVIEW', resource: 'QURAN_SUBMISSION', details: { submissionId: row.id }, ipAddress: req.ip });
    } catch (error) {
      console.error('Submission review error:', error);
      res.status(500).json({ error: 'Failed to save the feedback' });
    }
  });

  router.post('/submissions/:id/feedback-audio', authenticate, authorize(WRITE_ROLES), needStorage, async (req, res, next) => {
    try { const row = await reviewable(req, res); if (!row) return; req.submission = row; next(); } catch (e) { console.error(e); res.status(500).json({ error: 'Failed to check access' }); }
  }, runUpload, async (req, res) => {
    try {
      if (!req.file || !req.file.size) return res.status(400).json({ error: 'No recording received.' });
      let url;
      try { url = await storage.uploadPrivateAudio(req.file.buffer, 'quran-feedback'); } catch (e) { console.error('[Quran feedback] upload failed:', e.message); }
      if (!url) return res.status(502).json({ error: 'The recording could not be stored. Please try again.' });
      if (isPrivate(req.submission.feedbackAudioUrl)) storage.deleteAudio(req.submission.feedbackAudioUrl);
      const updated = await prisma.quranSubmission.update({ where: { id: req.submission.id }, data: { feedbackAudioUrl: url, status: 'reviewed', reviewedById: req.user.id, reviewedAt: new Date() } });
      res.status(201).json(present(updated));
    } catch (error) {
      console.error('Feedback audio error:', error);
      res.status(500).json({ error: 'Failed to save the voice note' });
    }
  });

  // The sender may take back a recitation that has not been answered yet.
  router.delete('/submissions/:id', authenticate, authorize(['student', 'parent']), async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const row = Number.isInteger(id) ? await prisma.quranSubmission.findFirst({ where: { id, schoolId: req.schoolId } }) : null;
      if (!row) return res.status(404).json({ error: 'Recitation not found' });
      if (row.submittedById !== req.user.id) return res.status(403).json({ error: 'You can only remove your own recitations.' });
      if (row.status !== 'pending') return res.status(409).json({ error: 'This recitation has already been answered.' });
      await prisma.quranSubmission.delete({ where: { id } });
      res.json({ removed: true });
      for (const ref of [row.audioUrl, row.feedbackAudioUrl]) if (isPrivate(ref)) storage.deleteAudio(ref);
    } catch (error) {
      console.error('Submission delete error:', error);
      res.status(500).json({ error: 'Failed to remove the recitation' });
    }
  });

  return router;
};
module.exports.helpers = { readSubmission, readReview, TAGS, RATINGS };
