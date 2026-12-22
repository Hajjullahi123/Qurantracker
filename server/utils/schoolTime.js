/**
 * School-local time helpers.
 *
 * The server runs in UTC, but the school's day (arrival times, "today", clock-in
 * deadline) follows the school's own timezone. Everything that asks "what time is it
 * at the school?" must go through this file, not through the server's clock.
 *
 * Calendar dates are stored the way they always were: the school-local calendar date
 * as midnight UTC (e.g. 2026-12-15T00:00:00Z). So existing records keep working.
 *
 * Timezone: SCHOOL_TIMEZONE environment variable, default Africa/Lagos.
 */
const TZ = process.env.SCHOOL_TIMEZONE || 'Africa/Lagos';

const dtf = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23'
});

const pad = n => String(n).padStart(2, '0');

/** Wall-clock parts of an instant, in the school's timezone. */
const parts = (d = new Date()) => {
  const out = {};
  for (const p of dtf.formatToParts(d)) {
    if (p.type !== 'literal') out[p.type] = parseInt(p.value, 10);
  }
  return out;
};

/** Today's calendar date at the school, as midnight UTC. */
const schoolToday = (now = new Date()) => {
  const p = parts(now);
  return new Date(Date.UTC(p.year, p.month - 1, p.day));
};

/** 'YYYY-MM-DD' for an instant, as read on the school's calendar. */
const schoolDateString = (d = new Date()) => schoolToday(d).toISOString().slice(0, 10);

/** Current school time as 'HH:MM' (24h). */
const schoolHHMM = (now = new Date()) => {
  const p = parts(now);
  return `${pad(p.hour)}:${pad(p.minute)}`;
};

/** 'YYYY-MM-DD' string -> midnight UTC Date, or null if it is not a valid date. */
const toSchoolDate = str => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(str || ''));
  if (!m) return null;
  const d = new Date(Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10)));
  return isNaN(d.getTime()) ? null : d;
};

/** 'HH:mm' or 'HH:mm:ss' -> [hours, minutes], or null. */
const parseHHMM = str => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(str || ''));
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const mi = parseInt(m[2], 10);
  return h > 23 || mi > 59 ? null : [h, mi];
};

/** Minutes a check-in is after the expected arrival time (school clock). 0 if on time or unknown. */
const lateMinutesFor = (checkInTime, expectedHHMM) => {
  const exp = parseHHMM(expectedHHMM);
  if (!exp) return 0;
  const actual = new Date(checkInTime);
  if (isNaN(actual.getTime())) return 0;
  const p = parts(actual);
  const diff = (p.hour * 60 + p.minute) - (exp[0] * 60 + exp[1]);
  return diff > 0 ? diff : 0;
};

const offsetMinutes = ts => {
  const p = parts(new Date(ts));
  const asUTC = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return (asUTC - Math.floor(ts / 1000) * 1000) / 60000;
};

/** The instant when the school clock reads 'HH:MM' on the given calendar date (midnight-UTC Date). */
const schoolTimeOnDate = (dateUtcMidnight, hhmm) => {
  const t = parseHHMM(hhmm) || [7, 0];
  const guess = Date.UTC(
    dateUtcMidnight.getUTCFullYear(), dateUtcMidnight.getUTCMonth(), dateUtcMidnight.getUTCDate(), t[0], t[1]
  );
  let result = guess - offsetMinutes(guess) * 60000;
  const second = guess - offsetMinutes(result) * 60000;
  if (second !== result) result = second;
  return new Date(result);
};

/** '07:42 AM' style time for messages and exports, in the school's timezone. */
const formatSchoolTime = d =>
  new Date(d).toLocaleTimeString('en-US', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });

/**
 * Is this request from an allowed network address?
 * `allowed` may hold one address or several separated by commas, spaces or semicolons.
 * Requires `trust proxy` to be set so req.ip is the real client address behind the proxy.
 */
const ipAllowed = (req, allowed) => {
  const list = String(allowed || '').split(/[\s,;]+/).filter(Boolean);
  if (list.length === 0) return true;
  const ip = String(req.ip || '').replace('::ffff:', '');
  if (list.includes(ip)) return true;
  // Local development only.
  return process.env.NODE_ENV !== 'production' && (ip === '::1' || ip === '127.0.0.1');
};

module.exports = {
  TZ,
  schoolToday,
  schoolDateString,
  schoolHHMM,
  toSchoolDate,
  lateMinutesFor,
  schoolTimeOnDate,
  formatSchoolTime,
  ipAllowed
};
