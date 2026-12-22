// Pure helpers behind the student "insight" figures: pace projection, longest streak, monthly trend, badges.
const Q = require('./quranData');

const DAY = 24 * 3600 * 1000;
const LEDGER = ['memorization', 'sabaq'];
const dayKey = d => new Date(d).toISOString().slice(0, 10);
const monthKey = d => new Date(d).toISOString().slice(0, 7);

// Total length of the union of [start, end] intervals (absolute ayah numbers, inclusive).
function unionLength(intervals) {
  const sorted = intervals.filter(([a, b]) => b >= a).sort((x, y) => x[0] - y[0]);
  let total = 0, curS = null, curE = null;
  for (const [s, e] of sorted) {
    if (curS === null) { curS = s; curE = e; }
    else if (s <= curE + 1) { curE = Math.max(curE, e); }
    else { total += curE - curS + 1; curS = s; curE = e; }
  }
  if (curS !== null) total += curE - curS + 1;
  return total;
}

const intervalOf = r => {
  if (!r.surahNumber || !r.ayahStart || !r.ayahEnd || r.ayahEnd < r.ayahStart) return null;
  const s = Q.surahInfo(r.surahNumber);
  if (!s || r.ayahEnd > s.ayahs) return null;
  return [Q.absAyah(r.surahNumber, r.ayahStart), Q.absAyah(r.surahNumber, r.ayahEnd)];
};

// Pace of NEW memorisation (ayahs not covered before the window) over the last 60 days, or since the first lesson if shorter.
// A projection is only offered with at least 14 days of history and 3 lessons in the window.
function buildPace(records, now = new Date()) {
  const lessons = records
    .filter(r => LEDGER.includes(r.type))
    .map(r => ({ t: new Date(r.date).getTime(), iv: intervalOf(r) }))
    .filter(x => x.iv);
  if (!lessons.length) return null;

  const covered = Math.min(Q.TOTAL_AYAHS, unionLength(lessons.map(x => x.iv)));
  const remaining = Q.TOTAL_AYAHS - covered;
  const base = { ayahsMemorised: covered, percent: Math.round((covered / Q.TOTAL_AYAHS) * 1000) / 10, remaining };

  const first = Math.min(...lessons.map(x => x.t));
  const spanDays = (now.getTime() - first) / DAY;
  const windowDays = Math.min(60, Math.max(spanDays, 1));
  const windowStart = now.getTime() - windowDays * DAY;
  const inWindow = lessons.filter(x => x.t >= windowStart);
  const before = unionLength(lessons.filter(x => x.t < windowStart).map(x => x.iv));
  const fresh = Math.max(0, covered - before);
  const perDay = fresh / windowDays;

  if (remaining === 0) return { ...base, reliable: true, ayahsPerWeek: Math.round(perDay * 70) / 10, projectedDate: null, complete: true };
  if (spanDays < 14 || inWindow.length < 3 || perDay <= 0) return { ...base, reliable: false, ayahsPerWeek: Math.round(perDay * 70) / 10, projectedDate: null };

  const daysLeft = remaining / perDay;
  return {
    ...base, reliable: true,
    ayahsPerWeek: Math.round(perDay * 70) / 10,
    projectedDate: daysLeft > 3650 ? null : new Date(now.getTime() + daysLeft * DAY).toISOString(),
    tooFar: daysLeft > 3650
  };
}

function longestStreak(dayKeys) {
  const keys = [...new Set(dayKeys)].sort();
  let best = 0, run = 0, prev = null;
  for (const k of keys) {
    const t = Date.parse(k + 'T00:00:00Z');
    run = prev !== null && t - prev === DAY ? run + 1 : 1;
    if (run > best) best = run;
    prev = t;
  }
  return best;
}

// Last n calendar months (UTC), oldest first: entries and average status score (1 to 4).
function monthlyTrend(records, scoreOf, now = new Date(), n = 6) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    out.push({ month: monthKey(d), count: 0, sum: 0, scored: 0 });
  }
  const idx = new Map(out.map((m, i) => [m.month, i]));
  for (const r of records) {
    const i = idx.get(monthKey(r.date));
    if (i === undefined) continue;
    out[i].count++;
    const s = scoreOf(r.status);
    if (s) { out[i].sum += s; out[i].scored++; }
  }
  return out.map(m => ({ month: m.month, count: m.count, averageScore: m.scored ? Math.round((m.sum / m.scored) * 100) / 100 : null }));
}

const JUZ_MILESTONES = [1, 5, 10, 15, 20, 25, 30];
const STREAK_MILESTONES = [7, 30];

// Private recognition for the student and family only: earned flags, never a ranking.
function buildBadges(juzCount, best) {
  const list = [
    ...JUZ_MILESTONES.map(n => ({ key: `juz-${n}`, kind: 'juz', label: n === 30 ? 'Khatm: all 30 juz' : `${n} juz covered`, earned: juzCount >= n, target: n })),
    ...STREAK_MILESTONES.map(n => ({ key: `streak-${n}`, kind: 'streak', label: `${n}-day streak`, earned: best >= n, target: n }))
  ];
  const nextJuz = JUZ_MILESTONES.find(n => juzCount < n);
  const nextStreak = STREAK_MILESTONES.find(n => best < n);
  return {
    list,
    next: nextJuz ? { label: `${nextJuz} juz covered`, remaining: nextJuz - juzCount, unit: 'juz' } : (nextStreak ? { label: `${nextStreak}-day streak`, remaining: nextStreak - best, unit: 'days' } : null)
  };
}

module.exports = { unionLength, buildPace, longestStreak, monthlyTrend, buildBadges, JUZ_MILESTONES };
