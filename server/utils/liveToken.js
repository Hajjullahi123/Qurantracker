// Tokens for live classes on Jitsi. Two set-ups are supported and chosen from the environment:
//  - JaaS (hosted by 8x8):  JITSI_JAAS_APP_ID, JITSI_JAAS_KID, JITSI_JAAS_PRIVATE_KEY_B64 (the private key file, base64 encoded)
//  - your own Jitsi server: JITSI_DOMAIN, JITSI_APP_ID, JITSI_APP_SECRET (token authentication switched on)
// With neither set, live classes in the app are switched off and the halaqah keeps its pasted meeting link.
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const TTL_SECONDS = 3 * 3600;

function liveConfig(env = process.env) {
  if (env.JITSI_JAAS_APP_ID && env.JITSI_JAAS_KID && env.JITSI_JAAS_PRIVATE_KEY_B64) {
    let key = '';
    try { key = Buffer.from(env.JITSI_JAAS_PRIVATE_KEY_B64, 'base64').toString('utf8'); } catch { key = ''; }
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(key)) {
      return { provider: 'jaas', domain: '8x8.vc', appId: env.JITSI_JAAS_APP_ID.trim(), kid: env.JITSI_JAAS_KID.trim(), privateKey: key };
    }
    return null; // the key is set but unreadable: stay switched off rather than fail inside a class
  }
  if (env.JITSI_DOMAIN && env.JITSI_APP_ID && env.JITSI_APP_SECRET) {
    const domain = String(env.JITSI_DOMAIN).trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    if (!/^[a-z0-9.-]+(:\d+)?$/i.test(domain)) return null;
    return { provider: 'self', domain, appId: env.JITSI_APP_ID.trim(), secret: env.JITSI_APP_SECRET };
  }
  return null;
}

// A room name nobody can guess from the school and class numbers.
function roomFor(schoolId, classId, secret) {
  const tag = crypto.createHmac('sha256', String(secret)).update(`live:${schoolId}:${classId}`).digest('hex').slice(0, 12);
  return `ha-${schoolId}-${classId}-${tag}`;
}

// Returns what the browser needs to join: the script address, the full room name and the token.
function joinDetails(cfg, { room, user, moderator, now = Math.floor(Date.now() / 1000) }) {
  const base = { iat: now, nbf: now - 10, exp: now + TTL_SECONDS };
  const person = { id: String(user.id), name: user.name, email: '', avatar: '', moderator: moderator ? 'true' : 'false' };
  if (cfg.provider === 'jaas') {
    const token = jwt.sign({
      ...base, aud: 'jitsi', iss: 'chat', sub: cfg.appId, room,
      context: { user: person, features: { recording: 'false', livestreaming: 'false', transcription: 'false', 'outbound-call': 'false' } }
    }, cfg.privateKey, { algorithm: 'RS256', keyid: cfg.kid });
    return { provider: 'jaas', domain: cfg.domain, scriptUrl: `https://${cfg.domain}/${cfg.appId}/external_api.js`, roomName: `${cfg.appId}/${room}`, jwt: token };
  }
  const token = jwt.sign({
    ...base, aud: cfg.appId, iss: cfg.appId, sub: cfg.domain.replace(/:\d+$/, ''), room,
    context: { user: { ...person, moderator: !!moderator }, features: { recording: false, livestreaming: false } }
  }, cfg.secret, { algorithm: 'HS256' });
  return { provider: 'self', domain: cfg.domain, scriptUrl: `https://${cfg.domain}/external_api.js`, roomName: room, jwt: token };
}

module.exports = { liveConfig, roomFor, joinDetails, TTL_SECONDS };
