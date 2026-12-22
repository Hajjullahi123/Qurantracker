/**
 * Signed links for the QR codes printed on reports and transcripts.
 *
 * The public verification pages used to work from plain student and term numbers, so anyone could
 * count through them and read other children's results. A QR code now carries a short signature
 * (?t=...) that only the school's server can create. A link without a valid signature confirms nothing.
 *
 * Secret: VERIFY_SECRET if set, else JWT_SECRET. If that secret ever changes, already printed QR
 * codes stop verifying, so set VERIFY_SECRET once and keep it.
 */
const crypto = require('crypto');

const secret = () => process.env.VERIFY_SECRET || process.env.JWT_SECRET || '';

const norm = (v) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? String(n) : '';
};

function signVerify(type, studentId, targetId = '') {
  if (!secret()) return '';
  return crypto
    .createHmac('sha256', secret())
    .update(`verify:${type}:${norm(studentId)}:${targetId === '' ? '' : norm(targetId)}`)
    .digest('base64url')
    .slice(0, 24);
}

function isValidVerify(type, studentId, targetId, token) {
  if (!token || typeof token !== 'string' || token.length !== 24) return false;
  const expected = signVerify(type, studentId, targetId);
  if (!expected) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Adds the QR signature (verifyToken) to a report response so the printed QR code can be checked later.
// type: term | progressive | cumulative; targetParam: the route parameter holding the term or session id.
const withVerifyToken = (type, targetParam) => (req, res, next) => {
  const send = res.json.bind(res);
  res.json = (body) => {
    try {
      if (res.statusCode === 200 && body && typeof body === 'object' && !Array.isArray(body)) {
        const target = req.params[targetParam];
        if (Array.isArray(body.reports)) {
          body.reports.forEach(r => {
            const sid = r && r.student && r.student.id;
            if (sid) r.verifyToken = signVerify(type, sid, target);
          });
        } else {
          const sid = (body.student && body.student.id) || req.params.studentId;
          if (sid) body.verifyToken = signVerify(type, sid, target);
        }
      }
    } catch (e) { /* the report still works without a signature */ }
    return send(body);
  };
  next();
};

module.exports = { signVerify, isValidVerify, withVerifyToken };
