const http = require('http'); const fs = require('fs'); const path = require('path');
const express = require('express');
const S = require('path').join(__dirname, '..') + '/';
const reg = (p, exp) => { require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports: exp }; };
const DAY = 864e5, iso = n => new Date(Date.now() - n * DAY), inDays = n => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
const AUDIO_DIR = path.join(S, 'uploads', 'quran-audio'); const hadDir = fs.existsSync(AUDIO_DIR);
const db = {
  classes: [{ id: 1, schoolId: 1, classTeacherId: 10 }, { id: 2, schoolId: 1, classTeacherId: 11 }],
  students: [
    { id: 101, schoolId: 1, classId: 1, status: 'active', userId: 501, parent: { userId: 601, phone: '08031234567', user: { firstName: 'Hajiya', lastName: 'Bello' } }, user: { firstName: 'Zaid', lastName: 'Bello' } },
    { id: 102, schoolId: 1, classId: 1, status: 'active', userId: 502, parent: null, parentPhone: null, parentGuardianPhone: null, user: { firstName: 'Aisha', lastName: 'Musa' } },
    { id: 201, schoolId: 1, classId: 2, status: 'active', userId: 503, parent: { userId: 603, phone: '08099999999' }, user: { firstName: 'Omar', lastName: 'C' } }],
  homework: [{ id: 1, schoolId: 1, classId: 1, studentId: null, teacherId: 10, kind: 'sabaq', surahNumber: 67, ayahStart: 1, ayahEnd: 10, dueDate: new Date(Date.now() + 2 * DAY), status: 'open' },
    { id: 2, schoolId: 1, classId: 1, studentId: 102, teacherId: 10, kind: 'manzil', juz: 30, dueDate: new Date(Date.now() + 3 * DAY), status: 'open' },
    { id: 3, schoolId: 1, classId: 2, studentId: null, teacherId: 11, kind: 'sabaq', surahNumber: 1, dueDate: new Date(Date.now() + 3 * DAY), status: 'open' }],
  records: [{ id: 1, schoolId: 1, studentId: 101, teacherId: 12, type: 'sabaq', juz: 29, surahNumber: 67, ayahStart: 1, ayahEnd: 10, date: iso(2), status: 'Excellent', audioUrl: null },
    { id: 2, schoolId: 1, studentId: 101, teacherId: 12, type: 'revision', juz: 2, surahNumber: null, date: iso(50), status: 'Good', audioUrl: '/uploads/quran-audio/old.webm' },
    { id: 3, schoolId: 1, studentId: 201, teacherId: 11, type: 'sabaq', date: iso(1), status: 'Good', audioUrl: null }],
  log: []
};
const inSet = (v, w) => w && typeof w === 'object' && 'in' in w ? w.in.includes(v) : w === undefined || v === w;
const prisma = {
  class: { findMany: async () => [], findFirst: async ({ where }) => db.classes.find(c => c.id === where.id && c.schoolId === where.schoolId) || null },
  teacherAssignment: { findFirst: async ({ where }) => where.teacherId === 12 && where.classSubject.classId === 1 ? { id: 1 } : null }, department: { findFirst: async () => null },
  school: { findUnique: async () => ({ name: 'Darul Qur\'an Academy' }) },
  student: {
    findFirst: async ({ where }) => { const s = db.students.find(x => x.id === where.id && x.schoolId === where.schoolId && (where.classId === undefined || x.classId === where.classId)); if (!s) return null;
      if (where.OR) { if (!where.OR.some(o => (o.userId !== undefined && s.userId === o.userId) || (o.parent && s.parent && s.parent.userId === o.parent.userId))) return null; } return s; },
    findMany: async ({ where }) => db.students.filter(s => s.schoolId === where.schoolId && (where.classId === undefined || s.classId === where.classId))
  },
  quranHomework: {
    findMany: async ({ where }) => db.homework.filter(h => h.schoolId === where.schoolId && h.classId === where.classId && (!where.status || (where.status.in ? where.status.in.includes(h.status) : h.status === where.status)) && (!where.OR || where.OR.some(o => (o.studentId === null && h.studentId == null) || (o.studentId !== undefined && o.studentId !== null && h.studentId === o.studentId) || o.status === 'open' && h.status === 'open' || o.dueDate))).map(h => ({ ...h, student: h.studentId ? db.students.find(s => s.id === h.studentId) : null })),
    findFirst: async ({ where }) => db.homework.find(h => h.id === where.id && h.schoolId === where.schoolId) || null,
    create: async ({ data }) => { db.log.push(['createH', data]); return { id: 40, ...data }; },
    update: async ({ where, data }) => { db.log.push(['updateH', where.id, data]); return { id: where.id, classId: 1, ...data }; },
    delete: async ({ where }) => { db.log.push(['deleteH', where.id]); }
  },
  quranRecord: {
    findFirst: async ({ where }) => db.records.find(r => r.id === where.id && r.schoolId === where.schoolId) || null,
    findMany: async ({ where }) => db.records.filter(r => r.schoolId === where.schoolId && inSet(r.studentId, where.studentId) && (!where.date || r.date >= where.date.gte)).sort((a, b) => b.date - a.date),
    groupBy: async ({ where }) => { const m = new Map(); for (const r of db.records) { if (!inSet(r.studentId, where.studentId) || r.juz == null || !where.type.in.includes(r.type)) continue; const k = r.studentId + ':' + r.juz; if (!m.has(k) || r.date > m.get(k)._max.date) m.set(k, { studentId: r.studentId, juz: r.juz, _max: { date: r.date } }); } return [...m.values()]; },
    update: async ({ where, data }) => { db.log.push(['updateR', where.id, data]); const r = db.records.find(x => x.id === where.id); Object.assign(r, data); return r; },
    delete: async ({ where }) => { db.log.push(['deleteR', where.id]); }
  }
};
db.audio = []; let cloudMode = null;
prisma.quranAudio = {
  upsert: async ({ where, update, create }) => { const x = db.audio.find(a => a.recordId === where.recordId); if (x) Object.assign(x, update); else db.audio.push({ ...create }); },
  deleteMany: async ({ where }) => { db.audio = db.audio.filter(a => a.recordId !== where.recordId); },
  findFirst: async ({ where }) => { const a = db.audio.find(x => x.recordId === where.recordId && x.schoolId === where.schoolId); const r = a && db.records.find(x => x.id === a.recordId); return a && r && r.studentId === where.record.studentId ? a : null; }
};
reg(S + 'services/storageService.js', { uploadAudio: async () => { if (cloudMode === 'fail') throw new Error('cloud down'); return cloudMode; } });
reg(S + 'db.js', prisma); reg(S + 'utils/audit.js', { logAction: () => {} });
reg(S + 'middleware/auth.js', { authenticate: (req, res, next) => { req.user = JSON.parse(req.headers['x-user']); req.schoolId = req.user.schoolId; req.allowedClassIds = req.user.allowed; next(); }, authorize: roles => (req, res, next) => roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Insufficient permissions' }) });
const router = require(S + 'routes/quran-tracker.js'); const F = require(S + 'routes/quran-family.js').helpers;
const app = express(); app.use(express.json()); app.use('/q', router);
const srv = app.listen(0, async () => {
  const port = srv.address().port; let fail = 0;
  const call = (method, url, user, body, raw) => new Promise(r => { const headers = { 'x-user': JSON.stringify(user) }; if (!raw) headers['content-type'] = 'application/json'; else Object.assign(headers, raw.headers);
    const req = http.request({ port, path: '/q' + url, method, headers }, res => { let d = ''; res.on('data', c => d += c); res.on('end', () => r({ s: res.statusCode, j: (() => { try { return JSON.parse(d); } catch { return d; } })() })); }); req.on('error', e => r({ s: 0, j: String(e) })); if (raw) req.write(raw.body); else if (body) req.write(JSON.stringify(body)); req.end(); });
  const multipart = (mime, bytes, field = 'audio') => { const b = 'XBOUNDARYX'; const head = Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${field}"; filename="r.bin"\r\nContent-Type: ${mime}\r\n\r\n`); const tail = Buffer.from(`\r\n--${b}--\r\n`); return { headers: { 'content-type': `multipart/form-data; boundary=${b}` }, body: Buffer.concat([head, bytes, tail]) }; };
  const T = id => ({ id, role: 'teacher', schoolId: 1 }); const ADMIN = { id: 1, role: 'admin', schoolId: 1 };
  const ok = (name, cond, extra = '') => { if (!cond) fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  ' + extra)); };
  try {
    // pure helpers
    ok('describeHomework surah+range', F.describeHomework({ surahNumber: 67, ayahStart: 1, ayahEnd: 10, kind: 'sabaq' }) === 'Al-Mulk 1-10');
    ok('describeHomework juz+pages+note', F.describeHomework({ juz: 30, pages: 2, instructions: 'Revise with a parent' }) === 'Juz 30, 2 pages, Revise with a parent');
    const msg = F.buildDigestMessage({ schoolName: 'Darul Quran', studentName: 'Zaid Bello', parentName: 'Hajiya Bello', from: iso(7), to: new Date(), entries: 5, lastLesson: 'Al-Mulk 1-10', averageStatus: 'Good', overdue: 2, homework: [{ surahNumber: 67, ayahStart: 11, ayahEnd: 20, dueDate: new Date(Date.now() + 2 * DAY) }] });
    ok('digest text has the facts, no scores for others', /Zaid Bello/.test(msg) && /5 entries/.test(msg) && /Al-Mulk 1-10/.test(msg) && /2 juz are due for revision/.test(msg) && /Homework:/.test(msg) && /Assalamu alaikum Hajiya Bello/.test(msg), msg);
    ok('digest text when nothing recorded', /No Qur'an entry was recorded this week/.test(F.buildDigestMessage({ schoolName: 'S', studentName: 'A', from: iso(7), to: new Date(), entries: 0, overdue: 0, homework: [] })));
    ok('wa.me link encodes text, null without phone', F.whatsappLink('2348031234567', 'a b\nc') === 'https://wa.me/2348031234567?text=a%20b%0Ac' && F.whatsappLink(null, 'x') === null);
    const P = { optInt: (b, k) => (Object.prototype.hasOwnProperty.call(b, k) ? (b[k] === '' || b[k] == null ? null : (Number.isInteger(Number(b[k])) ? Number(b[k]) : NaN)) : undefined), optFloat: (b, k) => (Object.prototype.hasOwnProperty.call(b, k) ? (b[k] === '' || b[k] == null ? null : Number(b[k])) : undefined), optText: (b, k) => (b[k] ? String(b[k]).trim() : undefined), parseDate: v => { const d = new Date(v); return isNaN(d) ? null : d; } };
    ok('homework body: edit may keep past due date', !!F.readHomeworkBody({ kind: 'sabaq', surahNumber: 1, dueDate: '2020-01-01' }, P).error && !F.readHomeworkBody({ kind: 'sabaq', surahNumber: 1, dueDate: '2020-01-01' }, P, { allowPast: true }).error);

    // homework
    let r = await call('POST', '/homework', T(10), { classId: 1, kind: 'sabaq', surahNumber: 67, ayahStart: 11, ayahEnd: 20, dueDate: inDays(3) });
    ok('teacher sets homework for own class', r.s === 201 && db.log.at(-1)[1].teacherId === 10 && db.log.at(-1)[1].studentId === null && r.j.summary === 'Al-Mulk 11-20', JSON.stringify(r.j));
    r = await call('POST', '/homework', T(10), { classId: 1, studentId: 102, kind: 'manzil', juz: 30, dueDate: inDays(3) }); ok('homework for one student', r.s === 201 && db.log.at(-1)[1].studentId === 102);
    r = await call('POST', '/homework', T(10), { classId: 1, studentId: 201, kind: 'manzil', juz: 30, dueDate: inDays(3) }); ok('student from another class rejected', r.s === 400);
    r = await call('POST', '/homework', T(10), { classId: 2, kind: 'sabaq', surahNumber: 1, dueDate: inDays(3) }); ok('other class blocked', r.s === 403);
    r = await call('POST', '/homework', T(10), { classId: 1, kind: 'sabaq', dueDate: inDays(3) }); ok('empty homework rejected', r.s === 400);
    r = await call('POST', '/homework', T(10), { classId: 1, kind: 'sabaq', surahNumber: 1, ayahEnd: 9, dueDate: inDays(3) }); ok('impossible ayah range rejected', r.s === 400);
    r = await call('POST', '/homework', T(10), { classId: 1, kind: 'sabaq', surahNumber: 1, dueDate: '2020-01-01' }); ok('past due date rejected', r.s === 400);
    r = await call('POST', '/homework', T(10), { classId: 1, kind: 'play', surahNumber: 1, dueDate: inDays(3) }); ok('unknown kind rejected', r.s === 400);
    r = await call('POST', '/homework', { id: 3, role: 'sub_admin', schoolId: 1, allowed: [1] }, { classId: 1, kind: 'sabaq', surahNumber: 1, dueDate: inDays(3) }); ok('sub_admin cannot set homework', r.s === 403);
    r = await call('PUT', '/homework/1', T(10), { status: 'done' }); ok('quick status change', r.s === 200 && db.log.at(-1)[2].status === 'done');
    r = await call('PUT', '/homework/1', T(10), { status: 'archived' }); ok('bad status rejected', r.s === 400);
    r = await call('PUT', '/homework/1', T(12), { status: 'done' }); ok('other (non class) teacher cannot change it', r.s === 403);
    r = await call('PUT', '/homework/1', T(10), { kind: 'sabaq', surahNumber: 67, ayahStart: 1, ayahEnd: 15, dueDate: '2020-01-01', instructions: 'x' }); ok('full edit keeps an earlier due date', r.s === 200);
    r = await call('PUT', '/homework/3', T(10), { status: 'done' }); ok('edit in another class blocked', r.s === 403);
    r = await call('DELETE', '/homework/999', T(10)); ok('missing homework 404', r.s === 404);
    r = await call('DELETE', '/homework/2', T(10)); ok('delete', r.s === 200);
    r = await call('GET', '/homework/class/1', T(10)); ok('class homework list', r.s === 200 && r.j.length >= 2 && r.j[0].summary, JSON.stringify(r.j).slice(0, 150));
    r = await call('GET', '/homework/class/2', T(10)); ok('class homework: other class blocked', r.s === 403);
    r = await call('GET', '/homework/student/101', { id: 601, role: 'parent', schoolId: 1 }); ok('parent sees class-wide homework only (not the one for Aisha)', r.s === 200 && r.j.every(h => h.studentId === null) && r.j.length >= 1, JSON.stringify(r.j));
    r = await call('GET', '/homework/student/102', { id: 502, role: 'student', schoolId: 1 }); ok('student sees class-wide plus their own', r.s === 200 && r.j.some(h => h.studentId === 102) && r.j.some(h => h.studentId === null), JSON.stringify(r.j));
    r = await call('GET', '/homework/student/201', { id: 601, role: 'parent', schoolId: 1 }); ok('parent blocked on another family', r.s === 403);

    // digest
    r = await call('GET', '/digest/class/1', T(10));
    const z = r.s === 200 && r.j.students.find(s => s.id === 101), a = r.s === 200 && r.j.students.find(s => s.id === 102);
    ok('digest: Zaid has a WhatsApp link to 2348031234567 with text', z && z.whatsappUrl.startsWith('https://wa.me/2348031234567?text=') && /Al-Mulk/.test(decodeURIComponent(z.whatsappUrl)) && z.entries === 1 && z.phoneMasked.includes('•••'), JSON.stringify(z));
    ok('digest: revision overdue + homework in text', z && /due for revision/.test(z.message) && /Homework/.test(z.message), z && z.message);
    ok('digest: Aisha has no phone -> null link, message still built', a && a.whatsappUrl === null && /No Qur'an entry/.test(a.message), JSON.stringify(a));
    ok('digest: never exposes the full phone number', !JSON.stringify(r.j.students.map(s => s.phoneMasked)).includes('08031234567') && !JSON.stringify(r.j.students.map(s => s.phoneMasked)).includes('2348031234567'));
    r = await call('GET', '/digest/class/2', T(10)); ok('digest: other class blocked', r.s === 403);
    r = await call('GET', '/digest/class/1', { id: 501, role: 'student', schoolId: 1 }); ok('digest: student blocked', r.s === 403);
    r = await call('GET', '/digest/class/1', { id: 3, role: 'sub_admin', schoolId: 1, allowed: [1] }); ok('digest: sub_admin may read own section', r.s === 200);

    // audio: kept in the database when no cloud storage is configured
    const webm = Buffer.from('1A45DFA3A3', 'hex');
    r = await call('POST', '/records/1/audio', T(12), null, multipart('audio/webm', Buffer.concat([webm, Buffer.alloc(2000)])));
    ok('audio saved and linked to the record', r.s === 201 && r.j.audioUrl === '/api/quran-tracker/audio/101/1', JSON.stringify(r.j));
    ok('bytes stored in the database', db.audio.length === 1 && db.audio[0].recordId === 1 && db.audio[0].size === 2005 && db.audio[0].mime === 'audio/webm' && Buffer.isBuffer(db.audio[0].data));
    ok('nothing written to disk', !fs.existsSync(AUDIO_DIR) || fs.readdirSync(AUDIO_DIR).length === 0);
    r = await call('POST', '/records/1/audio', T(12), null, multipart('audio/mp4', Buffer.alloc(500)));
    ok('replacing keeps one row and updates it', r.s === 201 && db.audio.length === 1 && db.audio[0].mime === 'audio/mp4' && db.audio[0].size === 500);
    // playback
    r = await call('GET', '/audio/101/1', T(12)); ok('teacher can play it', r.s === 200, String(r.s));
    r = await call('GET', '/audio/101/1', { id: 501, role: 'student', schoolId: 1 }); ok('the student can play their own', r.s === 200, String(r.s));
    r = await call('GET', '/audio/101/1', { id: 601, role: 'parent', schoolId: 1 }); ok('the parent can play their child\'s', r.s === 200, String(r.s));
    r = await call('GET', '/audio/101/1', { id: 503, role: 'student', schoolId: 1 }); ok('another student blocked', r.s === 403, String(r.s));
    r = await call('GET', '/audio/101/1', { id: 603, role: 'parent', schoolId: 1 }); ok('another parent blocked', r.s === 403, String(r.s));
    r = await call('GET', '/audio/101/1', T(99)); ok('unrelated teacher blocked', r.s === 403, String(r.s));
    r = await call('GET', '/audio/101/1', { id: 12, role: 'teacher', schoolId: 2 }); ok('other school blocked', r.s === 403 || r.s === 404, String(r.s));
    r = await call('GET', '/audio/102/1', T(12)); ok('record under the wrong student is 404', r.s === 404, String(r.s));
    r = await call('GET', '/audio/101/abc', T(12)); ok('bad record id is 404', r.s === 404, String(r.s));
    r = await call('GET', '/audio/101/2', T(12)); ok('record without a stored recording is 404', r.s === 404, String(r.s));
    // cloud storage when configured
    cloudMode = 'https://res.cloudinary.com/x/video/upload/v1/quran/a.webm';
    r = await call('POST', '/records/1/audio', T(12), null, multipart('audio/webm', Buffer.alloc(300)));
    ok('cloud url stored, database copy removed', r.s === 201 && r.j.audioUrl === cloudMode && db.audio.length === 0, JSON.stringify(r.j));
    cloudMode = 'fail';
    r = await call('POST', '/records/1/audio', T(12), null, multipart('audio/webm', Buffer.alloc(300)));
    ok('cloud failure falls back to the database', r.s === 201 && /^\/api\/quran-tracker\/audio\/101\/1$/.test(r.j.audioUrl) && db.audio.length === 1, JSON.stringify(r.j));
    cloudMode = null;
    // validation
    r = await call('POST', '/records/1/audio', T(12), null, multipart('text/html', Buffer.from('<script>alert(1)</script>'))); ok('non-audio rejected (400)', r.s === 400, JSON.stringify(r.j));
    r = await call('POST', '/records/1/audio', T(12), null, multipart('audio/webm', Buffer.alloc(5 * 1024 * 1024 + 10))); ok('over 5 MB rejected (413)', r.s === 413, JSON.stringify(r.j).slice(0, 80));
    r = await call('POST', '/records/1/audio', T(12), null, multipart('audio/webm', Buffer.alloc(0))); ok('empty file rejected', r.s === 400);
    r = await call('POST', '/records/1/audio', T(12), null, multipart('audio/webm', Buffer.alloc(10), 'file')); ok('wrong field name rejected', r.s === 400, JSON.stringify(r));
    r = await call('POST', '/records/3/audio', T(12), null, multipart('audio/webm', Buffer.alloc(100))); ok('teacher cannot attach audio to a record in another class', r.s === 403);
    r = await call('POST', '/records/1/audio', T(99), null, multipart('audio/webm', Buffer.alloc(100))); ok('unrelated teacher blocked', r.s === 403);
    r = await call('POST', '/records/1/audio', { id: 601, role: 'parent', schoolId: 1 }, null, multipart('audio/webm', Buffer.alloc(100))); ok('parent cannot upload', r.s === 403);
    r = await call('POST', '/records/999/audio', T(12), null, multipart('audio/webm', Buffer.alloc(100))); ok('missing record 404', r.s === 404);
    // removal
    r = await call('DELETE', '/records/1/audio', T(12)); ok('audio removed from record and database', r.s === 200 && db.records.find(x => x.id === 1).audioUrl === null && db.audio.length === 0);
    // legacy disk files from the first version are still cleaned up, and only inside our folder
    fs.mkdirSync(AUDIO_DIR, { recursive: true }); fs.writeFileSync(path.join(AUDIO_DIR, 'old.webm'), 'x');
    r = await call('DELETE', '/records/2', T(12)); await new Promise(x => setTimeout(x, 50)); ok('deleting a record removes its old disk file', r.s === 200 && !fs.existsSync(path.join(AUDIO_DIR, 'old.webm')));
    F.removeAudioFile('/uploads/quran-audio/../../index.js'); F.removeAudioFile('/etc/passwd'); ok('path traversal / foreign paths ignored', fs.existsSync(path.join(S, 'index.js')));
  } finally {
    if (!hadDir) fs.rmSync(AUDIO_DIR, { recursive: true, force: true });
  }
  console.log(fail ? `\n${fail} FAILED` : '\nALL PASSED'); srv.close(); process.exit(fail ? 1 : 0);
});
