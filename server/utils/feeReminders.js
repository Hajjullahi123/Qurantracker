/**
 * Helpers for WhatsApp fee reminders.
 * Pure functions only, so they can be tested without a database or a provider.
 */

// Do not message the same parent about the same fee record again within this many days.
const REPEAT_DAYS = 3;

/**
 * Turn a Nigerian phone number into international format without "+" (2348012345678).
 * Returns null when the number cannot be a real mobile number.
 */
function toInternationalPhone(raw) {
  if (raw === null || raw === undefined) return null;
  let p = String(raw).replace(/[\s+\-()]/g, '');
  if (!/^\d+$/.test(p)) return null;
  if (p.startsWith('0') && p.length === 11) p = '234' + p.slice(1);
  else if (p.length === 10 && !p.startsWith('234')) p = '234' + p;
  // Nigerian numbers in international format are 13 digits: 234 + 10.
  if (p.startsWith('234')) return p.length === 13 ? p : null;
  // Other countries: accept 11-15 digits (E.164 maximum is 15).
  return p.length >= 11 && p.length <= 15 ? p : null;
}

/** Show only the start and last digits, for lists on screen. */
function maskPhone(intl) {
  if (!intl) return '';
  return `${intl.slice(0, 5)}•••${intl.slice(-3)}`;
}

/** First usable phone for a student: linked parent, then the numbers on the student record. */
function pickParentPhone(student) {
  const candidates = [student?.parent?.phone, student?.parentPhone, student?.parentGuardianPhone];
  for (const c of candidates) {
    const intl = toInternationalPhone(c);
    if (intl) return intl;
  }
  return null;
}

function formatNaira(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '₦0';
  return '₦' + n.toLocaleString('en-NG', { maximumFractionDigits: 2 });
}

/**
 * The text a parent receives. It never contains a password.
 */
function buildReminderMessage({ schoolName, studentName, className, termName, sessionName, balance, loginUrl }) {
  let msg = `*FEE REMINDER*\n\n`;
  msg += `Dear Parent/Guardian,\n\n`;
  msg += `This is a friendly reminder from *${schoolName}* that ${studentName}`;
  if (className) msg += ` (${className})`;
  msg += ` has an outstanding school fee balance`;
  if (termName) msg += ` for ${termName}${sessionName ? ` (${sessionName})` : ''}`;
  msg += `.\n\n`;
  msg += `*Outstanding balance:* ${formatNaira(balance)}\n\n`;
  if (loginUrl) msg += `You can view the fee ledger and pay online on the parent portal: ${loginUrl}\n\n`;
  msg += `If you have already paid, please ignore this message and accept our thanks.`;
  return msg;
}

/** Fee record ids that were reminded recently, from WhatsAppLog rows. */
function recentlyRemindedIds(logs, now = Date.now(), days = REPEAT_DAYS) {
  const cutoff = now - days * 24 * 60 * 60 * 1000;
  const map = new Map();
  for (const log of logs || []) {
    if (!log || log.success === false) continue;
    const m = /FeeRecord ID: (\d+)/.exec(log.message || '');
    if (!m) continue;
    const t = new Date(log.createdAt).getTime();
    if (!(t >= cutoff)) continue;
    const id = Number(m[1]);
    if (!map.has(id) || map.get(id) < t) map.set(id, t);
  }
  return map; // id -> time of latest reminder
}

module.exports = {
  REPEAT_DAYS,
  toInternationalPhone,
  maskPhone,
  pickParentPhone,
  formatNaira,
  buildReminderMessage,
  recentlyRemindedIds
};
