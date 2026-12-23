// Halaqah notices: who sees what, who may post where, and the routes with a mocked database.
const http = require('http');
const express = require('express');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const S = require('path').join(__dirname, '..') + '/';
const reg = (p, exp) => { require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports: exp }; };

const sent = [];
reg(S + 'services/PushService.js', { sendNotification: async (uid, sid, p) => { sent.push([uid, p.title]); return []; }, sendToRole: async () => [], PUSH_ENABLED: true });
let nextId = 10;
const notices = [
  { id: 1, schoolId: 1, title: 'All', content: 'c', audience: 'all', category: 'general', isPinned: false, isActive: true, authorId: 1, expiresAt: null, createdAt: new Date(), author: { firstName: 'A', lastName: 'B' } },
  { id: 2, schoolId: 1, title: 'Halaqah 1', content: 'c', audience: 'class:1', category: 'general', isPinned: false, isActive: true, authorId: 7, expiresAt: null, createdAt: new Date(), author: { firstName: 'T', lastName: 'One' } },
  { id: 3, schoolId: 1, title: 'Halaqah 2', content: 'c', audience: 'class:2', category: 'general', isPinned: false, isActive: true, authorId: 1, expiresAt: null, createdAt: new Date(), author: { firstName: 'A', lastName: 'B' } },
  { id: 4, schoolId: 1, title: 'Staff only', content: 'c', audience: 'teacher', category: 'general', isPinned: false, isActive: true, authorId: 1, expiresAt: null, createdAt: new Date(), author: { firstName: 'A', lastName: 'B' } }
];
const prisma = {
  student: {
    findFirst: async ({ where }) => (where.userId === 31 ? { classId: 1 } : null),
    findMany: async () => [{ userId: 31 }, { userId: 32 }]
  },
  parent: {
    findFirst: async ({ where }) => (where.userId === 41 ? { parentChildren: [{ classId: 1 }] } : null),
    findMany: async () => [{ userId: 41 }]
  },
  user: { findMany: async () => [{ id: 51 }, { id: 52 }] },
  class: { findMany: async ({ where }) => (where.id ? [{ id: 1, name: 'Hifz', arm: 'A' }, { id: 2, name: 'Tajweed', arm: null }] : [{ id: 1 }]) },
  notice: {
    findMany: async () => notices,
    findFirst: async ({ where }) => notices.find(n => n.id === where.id) || null,
    create: async ({ data }) => { const n = { id: nextId++, ...data }; notices.push({ ...n, isActive: true, author: null }); return n; },
    delete: async ({ where }) => { notices.splice(notices.findIndex(n => n.id === where.id), 1); return {}; }
  },
  school: { findUnique: async () => ({ name: 'Al-Huda', quranOnly: true, quranModule: true }) },
  auditLog: { create: async () => ({}) }
};
reg(S + 'db.js', prisma);
const factory = require(S + 'routes/quran-notices.js');
const { canSeeNotice, readNotice } = factory.helpers;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

// ---- pure rules
ok(canSeeNotice({ audience: 'class:1' }, { id: 5, role: 'parent' }, [1]), 'parent of a child in the halaqah sees it');
ok(!canSeeNotice({ audience: 'class:1' }, { id: 5, role: 'parent' }, [2]), 'parent of another halaqah does not');
ok(canSeeNotice({ audience: 'class:9' }, { id: 5, role: 'admin' }, []), 'admin sees every notice');
ok(canSeeNotice({ audience: 'teacher' }, { id: 5, role: 'teacher' }, []), 'role audience matches');
ok(!canSeeNotice({ audience: 'teacher' }, { id: 5, role: 'parent' }, []), 'role audience excludes others');
ok(canSeeNotice({ audience: 'user:5' }, { id: 5, role: 'parent' }, []) && !canSeeNotice({ audience: 'user:6' }, { id: 5, role: 'parent' }, []), 'personal notice');
ok(readNotice({ title: ' ', content: 'x' }).error, 'blank title refused');
ok(readNotice({ title: 't', content: 'x'.repeat(2001) }).error, 'long text refused');
ok(readNotice({ title: 't', content: 'x', audience: 'class:abc' }).error, 'bad class audience refused');
ok(readNotice({ title: 't', content: 'x', audience: 'everyone' }).error, 'unknown audience refused');
ok(readNotice({ title: 't', content: 'x', expiresAt: '2001-01-01' }).error, 'past expiry refused');
ok(readNotice({ title: 't', content: 'x', category: 'weird' }).value.category === 'general', 'unknown category falls back');

// ---- routes
const ctx = {
  staffTracker: (req, res, next) => (['admin', 'teacher', 'principal', 'sub_admin'].includes(req.user.role) ? next() : res.status(403).json({ error: 'no' })),
  canAccessClass: async (req, id) => id === 1,
  classWhereFor: async () => ({ schoolId: 1 })
};
const app = express(); app.use(cookieParser()); app.use(express.json());
app.use('/q', factory(ctx));
const srv = app.listen(0);
const tok = (role, id = 9) => jwt.sign({ id, role, schoolId: 1 }, process.env.JWT_SECRET || 'x');
const call = (method, path, token, body) => new Promise(r => {
  const q = http.request({ port: srv.address().port, path, method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) } }, res => { let t = ''; res.on('data', c => t += c); res.on('end', () => { let b; try { b = JSON.parse(t); } catch (e) { b = t; } r({ s: res.statusCode, b }); }); });
  if (body) q.write(JSON.stringify(body)); q.end();
});
const titles = r => r.b.map(n => n.title).sort().join('|');
(async () => {
  let r = await call('GET', '/q/notices', null); ok(r.s === 401, 'no token is 401: ' + r.s);
  r = await call('GET', '/q/notices', tok('parent', 41)); ok(r.s === 200 && titles(r) === 'All|Halaqah 1', 'parent sees all + own halaqah: ' + titles(r));
  r = await call('GET', '/q/notices', tok('student', 31)); ok(titles(r) === 'All|Halaqah 1', 'student sees all + own halaqah: ' + titles(r));
  r = await call('GET', '/q/notices', tok('parent', 99)); ok(titles(r) === 'All', 'unlinked parent sees general only: ' + titles(r));
  r = await call('GET', '/q/notices', tok('teacher', 7)); ok(titles(r) === 'All|Halaqah 1|Staff only', 'teacher sees staff + own halaqah: ' + titles(r));
  r = await call('GET', '/q/notices', tok('admin', 1)); ok(r.b.length === 4, 'admin sees all four: ' + r.b.length);
  ok(r.b.find(n => n.id === 2).halaqah === 'Hifz A', 'halaqah name is attached');
  r = await call('POST', '/q/notices', tok('parent', 41), { title: 't', content: 'c', audience: 'all' }); ok(r.s === 403, 'a parent cannot post: ' + r.s);
  r = await call('POST', '/q/notices', tok('teacher', 7), { title: 't', content: 'c', audience: 'all' }); ok(r.s === 403, 'a teacher cannot post school-wide: ' + r.s);
  r = await call('POST', '/q/notices', tok('teacher', 7), { title: 't', content: 'c', audience: 'class:2' }); ok(r.s === 403, 'a teacher cannot post to another halaqah: ' + r.s);
  r = await call('POST', '/q/notices', tok('teacher', 7), { title: 'Hifz trip', content: 'Bring water', audience: 'class:1', isPinned: true, category: 'urgent' });
  ok(r.s === 201 && r.b.recipients === 3, 'teacher posts to own halaqah, 2 pupils + 1 parent: ' + r.s + ' ' + JSON.stringify(r.b));
  ok(r.b.notice.isPinned === false, 'a teacher cannot pin');
  await new Promise(x => setTimeout(x, 30));
  ok(sent.length === 3 && sent.every(s => /^Urgent: /.test(s[1])), 'push sent to each recipient: ' + sent.length);
  r = await call('POST', '/q/notices', tok('admin', 1), { title: 'Eid', content: 'Closed', audience: 'parent', isPinned: true });
  ok(r.s === 201 && r.b.notice.isPinned === true && r.b.recipients === 2, 'admin posts to parents and may pin: ' + r.s);
  r = await call('POST', '/q/notices', tok('admin', 1), { title: '', content: 'c' }); ok(r.s === 400, 'blank title is 400: ' + r.s);
  r = await call('DELETE', '/q/notices/3', tok('teacher', 7)); ok(r.s === 403, 'teacher cannot remove others\' notice: ' + r.s);
  r = await call('DELETE', '/q/notices/2', tok('teacher', 7)); ok(r.s === 200, 'teacher removes own notice: ' + r.s);
  r = await call('DELETE', '/q/notices/3', tok('admin', 1)); ok(r.s === 200, 'admin removes any notice: ' + r.s);
  r = await call('DELETE', '/q/notices/999', tok('admin', 1)); ok(r.s === 404, 'unknown notice is 404: ' + r.s);
  r = await call('DELETE', '/q/notices/1', tok('parent', 41)); ok(r.s === 403, 'parent cannot delete: ' + r.s);
  srv.close(); console.log(fail ? fail + ' FAILED' : 'ALL PASSED', pass); process.exit(fail ? 1 : 0);
})();
