// Live classes: configuration, who may join, moderator rights, and the tokens that are handed out.
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const S = require('path').join(__dirname, '..') + '/';
const reg = (p, exp) => { require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports: exp }; };

const prisma = {
  student: { findFirst: async ({ where }) => ((where.classId === 1 && where.OR && where.OR.some(o => o.userId === 31 || (o.parent && o.parent.userId === 41))) ? { id: 11 } : null) },
  class: { findFirst: async ({ where }) => (where.id === 1 || where.id === 2 ? { id: where.id, name: 'Hifz', arm: 'A' } : null) },
  user: { findFirst: async ({ where }) => ({ id: where.id, firstName: 'User', lastName: String(where.id) }) },
  auditLog: { create: async () => ({}) },
  school: { findUnique: async () => ({ name: 'Al-Huda', quranOnly: true, quranModule: true }) }
};
reg(S + 'db.js', prisma);
const { liveConfig, roomFor, joinDetails, TTL_SECONDS } = require(S + 'utils/liveToken.js');
const factory = require(S + 'routes/quran-live.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

// ---- configuration
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const b64 = Buffer.from(privateKey).toString('base64');
ok(liveConfig({}) === null, 'nothing set means off');
ok(liveConfig({ JITSI_DOMAIN: 'meet.school.org' }) === null, 'a domain alone is not enough');
ok(liveConfig({ JITSI_JAAS_APP_ID: 'vpaas-x', JITSI_JAAS_KID: 'vpaas-x/k1', JITSI_JAAS_PRIVATE_KEY_B64: 'bm90IGEga2V5' }) === null, 'an unreadable JaaS key means off');
ok(liveConfig({ JITSI_DOMAIN: 'https://meet.school.org/', JITSI_APP_ID: 'ha', JITSI_APP_SECRET: 's'.repeat(32) }).domain === 'meet.school.org', 'domain is cleaned up');
ok(liveConfig({ JITSI_DOMAIN: 'bad domain!', JITSI_APP_ID: 'ha', JITSI_APP_SECRET: 's' }) === null, 'a bad domain means off');
const jaasCfg = liveConfig({ JITSI_JAAS_APP_ID: 'vpaas-x', JITSI_JAAS_KID: 'vpaas-x/k1', JITSI_JAAS_PRIVATE_KEY_B64: b64 });
ok(jaasCfg && jaasCfg.provider === 'jaas' && jaasCfg.domain === '8x8.vc', 'JaaS config read');
ok(roomFor(1, 1, 'secret') === roomFor(1, 1, 'secret') && roomFor(1, 1, 'secret') !== roomFor(1, 2, 'secret') && roomFor(1, 1, 'secret') !== roomFor(1, 1, 'other'), 'room names are stable, per class and per secret');
ok(/^ha-1-1-[0-9a-f]{12}$/.test(roomFor(1, 1, 'secret')), 'room name shape');

// ---- tokens
const NOW = 1_800_000_000;
let d = joinDetails(jaasCfg, { room: 'ha-1-1-abc', user: { id: 5, name: 'Sani Garba' }, moderator: true, now: NOW });
let p = jwt.verify(d.jwt, publicKey, { algorithms: ['RS256'], clockTimestamp: NOW });
ok(p.aud === 'jitsi' && p.iss === 'chat' && p.sub === 'vpaas-x' && p.room === 'ha-1-1-abc', 'JaaS claims');
ok(p.context.user.moderator === 'true' && p.context.features.recording === 'false' && p.context.features.livestreaming === 'false', 'JaaS moderator, recording off');
ok(p.exp - p.iat === TTL_SECONDS && p.nbf < p.iat, 'token lifetime');
ok(jwt.decode(d.jwt, { complete: true }).header.kid === 'vpaas-x/k1', 'JaaS key id in header');
ok(d.roomName === 'vpaas-x/ha-1-1-abc' && d.scriptUrl === 'https://8x8.vc/vpaas-x/external_api.js', 'JaaS room and script address');
d = joinDetails(jaasCfg, { room: 'r', user: { id: 6, name: 'G' }, moderator: false, now: NOW });
ok(jwt.verify(d.jwt, publicKey, { algorithms: ['RS256'], clockTimestamp: NOW }).context.user.moderator === 'false', 'guest is not a moderator');
let threw = false; try { jwt.verify(d.jwt, publicKey, { algorithms: ['RS256'], clockTimestamp: NOW + TTL_SECONDS + 5 }); } catch { threw = true; }
ok(threw, 'the token expires');
const selfCfg = liveConfig({ JITSI_DOMAIN: 'meet.school.org:8443', JITSI_APP_ID: 'ha', JITSI_APP_SECRET: 'x'.repeat(40) });
d = joinDetails(selfCfg, { room: 'ha-1-1-abc', user: { id: 5, name: 'Sani' }, moderator: true, now: NOW });
p = jwt.verify(d.jwt, 'x'.repeat(40), { algorithms: ['HS256'], clockTimestamp: NOW });
ok(p.iss === 'ha' && p.aud === 'ha' && p.sub === 'meet.school.org' && p.room === 'ha-1-1-abc' && p.context.user.moderator === true, 'self-hosted claims');
ok(d.scriptUrl === 'https://meet.school.org:8443/external_api.js' && d.roomName === 'ha-1-1-abc', 'self-hosted script address');
ok(jwt.verify(d.jwt, 'x'.repeat(40), { algorithms: ['HS256'], clockTimestamp: NOW }) && !(() => { try { jwt.verify(d.jwt, 'y'.repeat(40), { algorithms: ['HS256'], clockTimestamp: NOW }); return true; } catch { return false; } })(), 'wrong secret is rejected');

// ---- routes
const ctx = { canAccessClass: async (req, id) => id === 1, denied: res => res.status(403).json({ error: 'Access Denied' }) };
const app = express(); app.use(cookieParser()); app.use(express.json());
app.use('/q', factory(ctx));
const srv = app.listen(0);
const tok = (role, id = 9) => jwt.sign({ id, role, schoolId: 1 }, process.env.JWT_SECRET || 'x');
const call = (method, path, token) => new Promise(res => {
  const q = http.request({ port: srv.address().port, path, method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) } }, rs => { let t = ''; rs.on('data', c => t += c); rs.on('end', () => { let b; try { b = JSON.parse(t); } catch (e) { b = t; } res({ s: rs.statusCode, b }); }); });
  q.end();
});
const KEYS = ['JITSI_DOMAIN', 'JITSI_APP_ID', 'JITSI_APP_SECRET', 'JITSI_JAAS_APP_ID', 'JITSI_JAAS_KID', 'JITSI_JAAS_PRIVATE_KEY_B64'];
const clearEnv = () => KEYS.forEach(k => delete process.env[k]);
(async () => {
  clearEnv();
  let r = await call('GET', '/q/live/config', null); ok(r.s === 401, 'no token is 401: ' + r.s);
  r = await call('GET', '/q/live/config', tok('parent', 41)); ok(r.s === 200 && r.b.enabled === false, 'off when not configured: ' + JSON.stringify(r.b));
  r = await call('POST', '/q/live/1/join', tok('teacher', 7)); ok(r.s === 503 && r.b.code === 'not_configured', 'joining while off is 503: ' + r.s);
  process.env.JITSI_DOMAIN = 'meet.school.org'; process.env.JITSI_APP_ID = 'ha'; process.env.JITSI_APP_SECRET = 'z'.repeat(40);
  r = await call('GET', '/q/live/config', tok('student', 31)); ok(r.b.enabled === true, 'on when configured');
  r = await call('POST', '/q/live/1/join', tok('teacher', 7));
  ok(r.s === 200 && r.b.moderator === true && r.b.className === 'Hifz A' && r.b.displayName === 'User 7' && /^ha-1-1-/.test(r.b.roomName), 'teacher joins as moderator: ' + r.s + JSON.stringify(r.b).slice(0, 120));
  ok(jwt.verify(r.b.jwt, 'z'.repeat(40)).room === r.b.roomName, 'the token is for that room');
  const room = r.b.roomName;
  r = await call('POST', '/q/live/1/join', tok('admin', 1)); ok(r.s === 200 && r.b.moderator === true && r.b.roomName === room, 'admin joins the same room as moderator: ' + r.s);
  r = await call('POST', '/q/live/1/join', tok('principal', 3)); ok(r.s === 200 && r.b.moderator === false, 'principal observes without moderator rights: ' + r.s);
  r = await call('POST', '/q/live/1/join', tok('parent', 41)); ok(r.s === 200 && r.b.moderator === false && r.b.roomName === room, 'parent of a pupil joins as guest: ' + r.s);
  r = await call('POST', '/q/live/1/join', tok('student', 31)); ok(r.s === 200 && r.b.moderator === false, 'pupil joins as guest: ' + r.s);
  r = await call('POST', '/q/live/1/join', tok('student', 99)); ok(r.s === 403, 'a pupil outside the halaqah is refused: ' + r.s);
  r = await call('POST', '/q/live/1/join', tok('parent', 99)); ok(r.s === 403, 'an unrelated parent is refused: ' + r.s);
  r = await call('POST', '/q/live/2/join', tok('teacher', 7)); ok(r.s === 403, 'a teacher outside the halaqah is refused: ' + r.s);
  r = await call('POST', '/q/live/abc/join', tok('teacher', 7)); ok(r.s === 400, 'bad class is 400: ' + r.s);
  clearEnv();
  srv.close(); console.log(fail ? fail + ' FAILED' : 'ALL PASSED', pass); process.exit(fail ? 1 : 0);
})();
