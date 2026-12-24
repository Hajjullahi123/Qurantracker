// The weekly parent update, sent by the server on the day and hour each school chose.
// Each student gets one entry per week (stored, so the family can read it in the app) and the parent gets a push.
// Safe to run twice: a week key is claimed before sending and entries are unique per student and week.
const prisma = require('../db');
const { schoolDateString, schoolHHMM } = require('../utils/schoolTime');
const Q = require('../utils/quranData');

const DAY = 24 * 3600 * 1000;
const LEDGER_TYPES = ['memorization', 'sabaq'];
const CONTACT_TYPES = ['memorization', 'sabaq', 'revision', 'sabqi', 'manzil'];
const STATUS_SCORE = { Poor: 1, Fair: 2, Good: 3, Excellent: 4 };
const TICK_MS = 15 * 60 * 1000;

const label = avg => (avg >= 3.5 ? 'Excellent' : avg >= 2.5 ? 'Good' : avg >= 1.5 ? 'Fair' : avg > 0 ? 'Poor' : null);
const nameOf = u => `${u?.firstName || ''} ${u?.lastName || ''}`.trim();

// ---- pure helpers (exported for tests) -------------------------------------
// 0 (Sunday) to 6 (Saturday) for a 'YYYY-MM-DD' school date.
const weekdayOf = dateStr => new Date(`${dateStr}T00:00:00Z`).getUTCDay();

// Is this school's update due now? One run per school-local date.
function isDue(cfg, now = new Date()) {
  if (!cfg || !cfg.enabled) return false;
  const key = schoolDateString(now);
  if (cfg.lastRunKey === key) return false;
  if (weekdayOf(key) !== cfg.weekday) return false;
  return parseInt(schoolHHMM(now).slice(0, 2), 10) >= cfg.hour;
}

function readSchedule(body) {
  const b = body && typeof body === 'object' ? body : {};
  const out = {};
  if (b.enabled !== undefined) { if (typeof b.enabled !== 'boolean') return { error: 'Enabled must be true or false' }; out.enabled = b.enabled; }
  if (b.weekday !== undefined) { const n = Number(b.weekday); if (!Number.isInteger(n) || n < 0 || n > 6) return { error: 'Choose a day of the week' }; out.weekday = n; }
  if (b.hour !== undefined) { const n = Number(b.hour); if (!Number.isInteger(n) || n < 0 || n > 23) return { error: 'Choose an hour between 0 and 23' }; out.hour = n; }
  return { value: out };
}

// ---- sending ---------------------------------------------------------------
// Builds and stores this week's entry for every active student in classes that had any Qur'an entry this week.
// Returns { students, created, pushed }. Entries that already exist for the key are left as they are.
async function runDigest(schoolId, { now = new Date(), push = true } = {}) {
  const { buildDigestMessage, topTajweed } = require('../routes/quran-family').helpers;
  const { revisionFromLastContact } = require('../routes/quran-tracker').helpers;
  const key = schoolDateString(now);
  const from = new Date(now.getTime() - 7 * DAY);

  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { name: true } });
  const classes = await prisma.class.findMany({ where: { schoolId, isActive: true }, select: { id: true } });
  const result = { students: 0, created: 0, pushed: 0 };

  for (const c of classes) {
    const students = await prisma.student.findMany({
      where: { schoolId, classId: c.id, status: 'active' },
      select: { id: true, user: { select: { firstName: true, lastName: true } }, parent: { select: { userId: true } } }
    });
    if (!students.length) continue;
    const ids = students.map(s => s.id);
    const base = { schoolId, studentId: { in: ids } };
    const [recs, contact, homework, have] = await Promise.all([
      prisma.quranRecord.findMany({ where: { ...base, date: { gte: from } }, orderBy: { date: 'desc' }, select: { studentId: true, type: true, status: true, surahNumber: true, ayahStart: true, ayahEnd: true, date: true, tajweedTags: true }, take: 20000 }),
      prisma.quranRecord.groupBy({ by: ['studentId', 'juz'], where: { ...base, juz: { not: null }, type: { in: CONTACT_TYPES } }, _max: { date: true } }),
      prisma.quranHomework.findMany({ where: { schoolId, classId: c.id, status: 'open', dueDate: { gte: new Date(now.getTime() - DAY) } }, orderBy: { dueDate: 'asc' }, take: 100 }),
      prisma.quranDigestEntry.findMany({ where: { schoolId, weekKey: key, studentId: { in: ids } }, select: { studentId: true } })
    ]);
    if (!recs.length) continue; // nothing was taught in this halaqah this week (a holiday): no update
    const done = new Set(have.map(h => h.studentId));
    const recBy = new Map();
    for (const r of recs) { const l = recBy.get(r.studentId) || []; l.push(r); recBy.set(r.studentId, l); }
    const contactBy = new Map();
    for (const x of contact) { const m = contactBy.get(x.studentId) || new Map(); m.set(x.juz, x._max.date); contactBy.set(x.studentId, m); }

    for (const s of students) {
      result.students++;
      if (done.has(s.id)) continue;
      const list = recBy.get(s.id) || [];
      const scored = list.filter(r => STATUS_SCORE[r.status]);
      const last = list.find(r => LEDGER_TYPES.includes(r.type) && r.surahNumber);
      const lastLesson = last ? `${Q.surahInfo(last.surahNumber).en}${last.ayahStart ? ` ${last.ayahStart}${last.ayahEnd && last.ayahEnd !== last.ayahStart ? `-${last.ayahEnd}` : ''}` : ''}` : null;
      const rev = revisionFromLastContact(contactBy.get(s.id) || new Map(), now, 30);
      const name = nameOf(s.user) || `Student ${s.id}`;
      const message = buildDigestMessage({
        schoolName: school?.name || 'the school', studentName: name, parentName: '', from, to: now,
        entries: list.length, lastLesson, averageStatus: label(scored.length ? scored.reduce((n, r) => n + STATUS_SCORE[r.status], 0) / scored.length : 0),
        overdue: rev.overdue, homework: homework.filter(h => h.studentId == null || h.studentId === s.id), tajweed: topTajweed(list)
      });
      try {
        await prisma.quranDigestEntry.create({ data: { schoolId, studentId: s.id, weekKey: key, message, entries: list.length } });
      } catch (e) {
        if (e && e.code === 'P2002') continue; // another run stored it first
        throw e;
      }
      result.created++;
      if (push && s.parent?.userId) {
        try {
          const { sendNotification } = require('./PushService');
          const body = list.length ? `${list.length} entr${list.length === 1 ? 'y' : 'ies'} this week${lastLesson ? `. Latest: ${lastLesson}` : ''}.` : 'No entry was recorded this week.';
          sendNotification(s.parent.userId, schoolId, { title: `${name}: weekly Qur'an update`, body, url: '/dashboard/quran-weekly' }).catch(() => {});
          result.pushed++;
        } catch (e) { /* push not configured */ }
      }
    }
  }
  return result;
}

// One pass over every school whose update is due. A run that fails gives its claim back so the next pass tries again.
async function tick(now = new Date()) {
  const key = schoolDateString(now);
  const configs = await prisma.quranDigestConfig.findMany({ where: { enabled: true } });
  const out = [];
  for (const cfg of configs) {
    if (!isDue(cfg, now)) continue;
    const claim = await prisma.quranDigestConfig.updateMany({
      where: { id: cfg.id, OR: [{ lastRunKey: null }, { lastRunKey: { not: key } }] },
      data: { lastRunKey: key }
    });
    if (claim.count !== 1) continue; // another server took it
    try {
      out.push({ schoolId: cfg.schoolId, ...(await runDigest(cfg.schoolId, { now })) });
    } catch (e) {
      console.error(`[QuranDigest] school ${cfg.schoolId} failed:`, e.message);
      await prisma.quranDigestConfig.update({ where: { id: cfg.id }, data: { lastRunKey: cfg.lastRunKey ?? null } }).catch(() => {});
    }
  }
  return out;
}

let timer = null;
function start() {
  if (timer || process.env.QURAN_DIGEST_DISABLED === '1') return;
  const run = () => tick().then(r => { if (r.length) console.log('[QuranDigest] sent', JSON.stringify(r)); }).catch(e => console.error('[QuranDigest] tick failed:', e.message));
  setTimeout(run, 60 * 1000).unref();
  timer = setInterval(run, TICK_MS);
  timer.unref();
  console.log('[QuranDigest] weekly update scheduler running');
}

module.exports = { start, tick, runDigest, isDue, readSchedule, weekdayOf };
