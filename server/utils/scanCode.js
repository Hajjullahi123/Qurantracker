/**
 * Security code on the QR of student and staff cards.
 *
 * The QR used to hold only the admission number, so anyone who knew (or guessed) a number could make a QR for it.
 * A printed card now holds  NUMBER~CODE  where CODE can only be made by the school's server. The gate checks it,
 * so a QR drawn from a list of numbers is refused. (A photo of a real card still reads as that card: the code stops
 * forging, not lending. The printed photo and the name on the card are for the person at the gate to compare.)
 *
 * The code depends on the school and on the number (upper or lower case makes no difference).
 * Secret: VERIFY_SECRET if set, else JWT_SECRET. If it ever changes, printed cards stop verifying, so keep it.
 */
const crypto = require('crypto');

const secret = () => process.env.VERIFY_SECRET || process.env.JWT_SECRET || '';
const CODE_LENGTH = 16;
const SEPARATOR = '~';

const sig = (schoolId, id) =>
  crypto.createHmac('sha256', secret())
    .update(`scan:${parseInt(schoolId, 10)}:${String(id).trim().toLowerCase()}`)
    .digest('base64url')
    .slice(0, CODE_LENGTH);

// What goes into the QR. Without a server secret there is nothing to sign with, so the plain number is returned.
function makeScanCode(schoolId, id) {
  const clean = String(id ?? '').trim();
  if (!clean || !secret()) return clean;
  return `${clean}${SEPARATOR}${sig(schoolId, clean)}`;
}

// Splits scanned text into { id, signed, code }. Text without a code in the right shape is an unsigned (plain) number.
function parseScanCode(raw) {
  const text = String(raw ?? '').trim();
  const at = text.lastIndexOf(SEPARATOR);
  if (at > 0) {
    const code = text.slice(at + 1);
    if (/^[A-Za-z0-9_-]{16}$/.test(code)) return { id: text.slice(0, at).trim(), signed: true, code };
  }
  return { id: text, signed: false, code: null };
}

function isValidScanCode(schoolId, id, code) {
  if (!secret() || typeof code !== 'string' || code.length !== CODE_LENGTH || !id) return false;
  const a = Buffer.from(sig(schoolId, id));
  const b = Buffer.from(code);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { makeScanCode, parseScanCode, isValidScanCode, SEPARATOR };
