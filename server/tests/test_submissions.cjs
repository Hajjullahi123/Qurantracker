// Recitation submissions: input checks, who may send, review and the routes with a mocked database and storage.
const http = require('http');
const express = require('express');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const S = require('path').join(__dirname, '..') + '/';
const reg = (p, exp) => { require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports: exp }; };

let storageOn = true; const uploads = [];
const storage = {
  get isCloudinaryConfigured() { return storageOn; },
  uploadPrivateAudio: async (buf, folder) => { uploads.push([buf.length, folder]); return `private:school_management/${folder}/abc${uploads.length}XYZ123.webm`; },
  openAudio: async ref => { opened.push(ref); if (streamFails) throw new Error('down'); return { stream: require('stream').Readable.from([Buffer.from('AUDIO')]), contentType: 'video/webm', length: 5 }; },
  deleteAudio: async ref => { deleted.push(ref); return true; }
};
const opened = [], deleted = []; let streamFails = false;
reg(S + 'services/storageService.js', storage);
const sent = [];
reg(S + 'services/PushService.js', { sendNotification: async (uid, sid, p) => { sent.push([uid, p.title]); return []; }, PUSH_ENABLED: true });

const rows = []; let nid = 1;
const kid = { id: 11, classId: 1, userId: 31, admissionNumber: 'A1', user: { firstName: 'Amina', lastName: 'Yusuf' }, parent: { userId: 41 } };
const prisma = {
  student: {
    findFirst: async ({ where }) => {
      if (where.userId === 31) return kid;
      if (where.id === 11 && where.parent && where.parent.userId === 41) return kid;
      if (where.OR) return where.OR.some(c => c.userId === 31 || (c.parent && c.parent.userId === 41)) ? kid : null;
      if (where.id === 11 && !where.parent) return { userId: 31, parent: { userId: 41 } };
      return null;
    },
    findMany: async () => [kid]
  },
  class: { findFirst: async () => ({ classTeacherId: 7 }) },
  quranSubmission: {
    count: async ({ where }) => rows.filter(r => r.studentId === where.studentId && (!where.status || r.status === where.status)).length,
    create: async ({ data }) => { const r = { id: nid++, status: 'pending', rating: null, tajweedTags: '', feedbackText: null, feedbackAudioUrl: null, reviewedAt: null, createdAt: new Date(), ...data }; rows.push(r); return r; },
    findMany: async ({ where }) => rows.filter(r => (!where.classId || r.classId === where.classId) && (!where.studentId || r.studentId === where.studentId) && (!where.status || r.status === where.status)),
    findFirst: async ({ where }) => rows.find(r => r.id === where.id) || null,
    update: async ({ where, data }) => Object.assign(rows.find(r => r.id === where.id), data),
    delete: async ({ where }) => { rows.splice(rows.findIndex(r => r.id === where.id), 1); return {}; }
  },
  school: { findUnique: async () => ({ name: 'Al-Huda', quranOnly: true, quranModule: true }) },
  auditLog: { create: async () => ({}) }
};
reg(S + 'db.js', prisma);
const factory = require(S + 'routes/quran-submissions.js');
const { readSubmission, readReview } = factory.helpers;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

// ---- input rules
ok(readSubmission({ surahNumber: '67', ayahStart: '1', ayahEnd: '15', note: ' hello ' }).value.note === 'hello', 'fields are read');
ok(readSubmission({}).value.surahNumber === null, 'surah is optional');
ok(readSubmission({ surahNumber: 200 }).error, 'surah above 114 refused');
ok(readSubmission({ ayahStart: 3 }).error, 'ayah without surah refused');
ok(readSubmission({ surahNumber: 2, ayahStart: 9, ayahEnd: 3 }).error, 'ayah end before start refused');
ok(readSubmission({ surahNumber: 'x' }).error, 'text surah refused');
ok(readSubmission({ note: 'x'.repeat(301) }).error, 'long note refused');
ok(readReview({}, false).error, 'empty review refused');
ok(readReview({}, true).value, 'a voice note alone is a review');
ok(readReview({ rating: 'Amazing' }, false).error, 'unknown rating refused');
ok(readReview({ tajweedTags: ['ghunnah', 'nonsense'] }, false).error, 'unknown tajweed note refused');
ok(readReview({ tajweedTags: ['madd', 'madd', 'ghunnah'] }, false).value.tajweedTags === 'madd,ghunnah', 'tags de-duplicated');
ok(readReview({ feedbackText: 'x'.repeat(1001) }, false).error, 'long feedback refused');

// ---- routes
const ctx = {
  WRITE_ROLES: ['admin', 'teacher'],
  staffTracker: (req, res, next) => (['admin', 'teacher', 'principal', 'sub_admin'].includes(req.user.role) ? next() : res.status(403).json({ error: 'no' })),
  canAccessClass: async (req, id) => id === 1 && req.user.id !== 8,
  recordsReadGuard: (req, res, next) => (req.user.role === 'parent' && req.user.id !== 41 ? res.status(403).json({ error: 'no' }) : next()),
  denied: res => res.status(403).json({ error: 'class' })
};
const app = express(); app.use(cookieParser()); app.use(express.json());
app.use('/q', factory(ctx));
const srv = app.listen(0);
const tok = (role, id = 9) => jwt.sign({ id, role, schoolId: 1 }, process.env.JWT_SECRET || 'x');
const call = (method, path, token, body) => new Promise(rs => {
  const q = http.request({ port: srv.address().port, path, method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) } }, res => { let t = ''; res.on('data', c => t += c); res.on('end', () => { let b; try { b = JSON.parse(t); } catch (e) { b = t; } rs({ s: res.statusCode, b }); }); });
  if (body) q.write(JSON.stringify(body)); q.end();
});
// multipart upload with an audio part
const form = (path, token, fields, { type = 'audio/webm', size = 2000 } = {}) => new Promise(rs => {
  const boundary = '----t' + Math.random().toString(16).slice(2);
  const parts = Object.entries(fields).map(([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`);
  const head = Buffer.from(parts.join('') + `--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="r.webm"\r\nContent-Type: ${type}\r\n\r\n`);
  const body = Buffer.concat([head, Buffer.alloc(size, 1), Buffer.from(`\r\n--${boundary}--\r\n`)]);
  const q = http.request({ port: srv.address().port, path, method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=' + boundary, 'content-length': body.length, ...(token ? { authorization: 'Bearer ' + token } : {}) } }, res => { let t = ''; res.on('data', c => t += c); res.on('end', () => { let b; try { b = JSON.parse(t); } catch (e) { b = t; } rs({ s: res.statusCode, b }); }); });
  q.write(body); q.end();
});
(async () => {
  let r = await call('GET', '/q/submissions/config', tok('parent', 41)); ok(r.s === 200 && r.b.audioStorage === true && r.b.tags.madd, 'config reports storage and tags');
  r = await form('/q/submissions', null, { studentId: 11 }); ok(r.s === 401, 'no token is 401: ' + r.s);
  r = await form('/q/submissions', tok('teacher', 7), { studentId: 11 }); ok(r.s === 403, 'a teacher cannot submit as a child: ' + r.s);
  storageOn = false; r = await form('/q/submissions', tok('student', 31), {}); ok(r.s === 503 && /not set up/.test(r.b.error), 'refused when storage is not configured: ' + r.s); storageOn = true;
  r = await form('/q/submissions', tok('parent', 99), { studentId: 11 }); ok(r.s === 403, 'a stranger cannot send for the child: ' + r.s);
  r = await form('/q/submissions', tok('student', 31), {}, { type: 'text/plain' }); ok(r.s === 400, 'non-audio file refused: ' + r.s);
  r = await form('/q/submissions', tok('student', 31), {}, { size: 5 * 1024 * 1024 + 10 }); ok(r.s === 413, 'file over 5 MB refused: ' + r.s);
  r = await form('/q/submissions', tok('student', 31), { surahNumber: 300 }); ok(r.s === 400, 'bad surah refused: ' + r.s);
  r = await form('/q/submissions', tok('student', 31), { surahNumber: 67, ayahStart: 1, ayahEnd: 10, note: 'first try' });
  ok(r.s === 201 && r.b.status === 'pending' && r.b.audioUrl === '/api/quran-tracker/submissions/1/audio' && !/private|cloudinary/.test(JSON.stringify(r.b)) && rows[0].audioUrl.startsWith('private:') && uploads[0][1] === 'quran-submissions', 'student sends a recitation, the stored reference stays server side: ' + r.s + JSON.stringify(r.b));
  await new Promise(x => setTimeout(x, 30)); ok(sent.some(s => s[0] === 7 && /recitation/i.test(s[1])), 'the class teacher is notified');
  r = await form('/q/submissions', tok('parent', 41), { studentId: 11 }); ok(r.s === 201 && rows[1].submittedById === 41, 'parent sends for the child');
  r = await call('GET', '/q/submissions?classId=1&status=pending', tok('teacher', 7)); ok(r.s === 200 && r.b.length === 2 && r.b[0].student === 'Amina Yusuf', 'teacher sees the queue with names: ' + r.s);
  r = await call('GET', '/q/submissions?classId=1', tok('teacher', 8)); ok(r.s === 403, 'a teacher of another class is refused: ' + r.s);
  r = await call('GET', '/q/submissions?classId=1', tok('parent', 41)); ok(r.s === 403, 'a parent cannot open the queue: ' + r.s);
  r = await call('PUT', '/q/submissions/1/review', tok('parent', 41), { rating: 'Good' }); ok(r.s === 403, 'a parent cannot review: ' + r.s);
  r = await call('PUT', '/q/submissions/1/review', tok('teacher', 8), { rating: 'Good' }); ok(r.s === 403, 'review needs access to the class: ' + r.s);
  r = await call('PUT', '/q/submissions/1/review', tok('teacher', 7), {}); ok(r.s === 400, 'empty review is 400: ' + r.s);
  r = await call('PUT', '/q/submissions/1/review', tok('teacher', 7), { rating: 'Good', tajweedTags: ['ghunnah', 'madd'], feedbackText: 'Mashallah, watch the ghunnah.' });
  ok(r.s === 200 && r.b.status === 'reviewed' && r.b.tajweedTags.join() === 'ghunnah,madd', 'teacher reviews: ' + r.s);
  await new Promise(x => setTimeout(x, 30)); ok(sent.filter(s => /Feedback/.test(s[1])).map(s => s[0]).sort().join() === '31,41', 'student and parent are notified');
  r = await form('/q/submissions/1/feedback-audio', tok('teacher', 7), {}); ok(r.s === 201 && r.b.feedbackAudioUrl === '/api/quran-tracker/submissions/1/feedback-audio' && /quran-feedback/.test(rows[0].feedbackAudioUrl), 'teacher adds a voice note: ' + r.s);
  const bytes = (path, token) => new Promise(rs => { const q = http.request({ port: srv.address().port, path, method: 'GET', headers: token ? { authorization: 'Bearer ' + token } : {} }, res => { const c = []; res.on('data', d => c.push(d)); res.on('end', () => rs({ s: res.statusCode, h: res.headers, body: Buffer.concat(c).toString() })); }); q.end(); });
  r = await bytes('/q/submissions/1/audio', tok('student', 31)); ok(r.s === 200 && r.body === 'AUDIO' && /no-store/.test(r.h['cache-control']) && r.h['content-type'] === 'video/webm', 'the student hears their own recording: ' + r.s);
  r = await bytes('/q/submissions/1/audio', tok('parent', 41)); ok(r.s === 200, 'the parent hears it: ' + r.s);
  r = await bytes('/q/submissions/1/audio', tok('teacher', 7)); ok(r.s === 200, 'the class teacher hears it: ' + r.s);
  r = await bytes('/q/submissions/1/audio', tok('teacher', 8)); ok(r.s === 403, 'a teacher of another class cannot: ' + r.s);
  r = await bytes('/q/submissions/1/audio', tok('parent', 99)); ok(r.s === 403, 'another parent cannot: ' + r.s);
  r = await bytes('/q/submissions/1/audio', tok('student', 77)); ok(r.s === 403, 'another student cannot: ' + r.s);
  r = await bytes('/q/submissions/1/audio', null); ok(r.s === 401, 'no sign-in is 401: ' + r.s);
  r = await bytes('/q/submissions/1/feedback-audio', tok('parent', 41)); ok(r.s === 200 && r.body === 'AUDIO', 'the family hears the voice feedback: ' + r.s);
  r = await bytes('/q/submissions/2/feedback-audio', tok('parent', 41)); ok(r.s === 404, 'no voice note yet is 404: ' + r.s);
  r = await bytes('/q/submissions/abc/audio', tok('parent', 41)); ok(r.s === 404, 'bad id is 404: ' + r.s);
  streamFails = true; r = await bytes('/q/submissions/1/audio', tok('student', 31)); ok(r.s === 502, 'storage trouble is a clean 502: ' + r.s); streamFails = false;
  rows.push({ id: 60, studentId: 11, classId: 1, status: 'pending', audioUrl: 'https://res.cloudinary.com/demo/video/upload/old.webm', feedbackAudioUrl: null, submittedById: 41, tajweedTags: '' });
  r = await call('GET', '/q/submissions/student/11', tok('parent', 41)); ok(r.b.find(x => x.id === 60).audioUrl.startsWith('https://res.cloudinary.com'), 'older public links are returned unchanged');
  r = await bytes('/q/submissions/60/audio', tok('parent', 41)); ok(r.s === 404, 'an older public recording has no private stream: ' + r.s);
  rows.pop();
  r = await form('/q/submissions/1/feedback-audio', tok('student', 31), {}); ok(r.s === 403, 'a student cannot add a voice note: ' + r.s);
  r = await call('GET', '/q/submissions/student/11', tok('parent', 41)); ok(r.s === 200 && r.b.length === 2, 'parent reads the child list');
  r = await call('GET', '/q/submissions/student/11', tok('parent', 55)); ok(r.s === 403, 'another parent is refused');
  r = await call('DELETE', '/q/submissions/1', tok('student', 31)); ok(r.s === 409, 'an answered recitation cannot be removed: ' + r.s);
  r = await call('DELETE', '/q/submissions/2', tok('student', 31)); ok(r.s === 403, 'cannot remove what someone else sent: ' + r.s);
  r = await call('DELETE', '/q/submissions/2', tok('parent', 41)); ok(r.s === 200 && rows.length === 1, 'sender removes a pending recitation: ' + r.s);
  await new Promise(x => setTimeout(x, 30)); ok(deleted.length === 1 && deleted[0].startsWith('private:'), 'removing a recitation deletes the stored file');
  for (let i = 0; i < 10; i++) rows.push({ id: 100 + i, studentId: 11, status: 'pending' });
  r = await form('/q/submissions', tok('student', 31), {}); ok(r.s === 429, 'too many waiting recitations is 429: ' + r.s);
  srv.close(); console.log(fail ? fail + ' FAILED' : 'ALL PASSED', pass); process.exit(fail ? 1 : 0);
})();
