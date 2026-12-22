const S = require('path').join(__dirname, '..') + '/';
const reg = (p, exp) => { require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports: exp }; };
reg(S + 'db.js', {}); reg(S + 'utils/audit.js', { logAction: () => {} });
reg(S + 'middleware/auth.js', { authenticate: (q, r, n) => n(), authorize: () => (q, r, n) => n() });
const I = require('../utils/quranInsight.js');
const T = require('../routes/quran-tracker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const DAY = 864e5, now = new Date('2026-12-21T10:00:00Z');
const d = n => new Date(now.getTime() - n * DAY).toISOString();
// union
ok(I.unionLength([[1, 10], [5, 15], [20, 25]]) === 21, "union overlap");
ok(I.unionLength([[1, 5], [6, 8]]) === 8, 'union adjacent');
ok(I.unionLength([]) === 0, 'union empty');
// streaks
ok(I.longestStreak(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-05', '2026-12-06']) === 3, 'longest 3');
ok(I.longestStreak([]) === 0, 'longest empty');
ok(I.longestStreak(['2026-12-01', '2026-12-01']) === 1, 'dup days');
// pace: 5 lessons across 40 days of 20 ayahs each in Al-Baqarah, nothing before
const lessons = [0, 1, 2, 3, 4].map(i => ({ type: 'sabaq', date: d(40 - i * 8), surahNumber: 2, ayahStart: 1 + i * 20, ayahEnd: 20 + i * 20 }));
let p = I.buildPace(lessons, now);
ok(p.ayahsMemorised === 100 && p.remaining === 6136, 'covered ' + JSON.stringify(p));
ok(p.reliable && p.projectedDate, 'projection offered');
const perDay = 100 / 40; ok(Math.abs(p.ayahsPerWeek - perDay * 7) < 0.2, 'rate ' + p.ayahsPerWeek);
const eta = (new Date(p.projectedDate) - now) / DAY; ok(Math.abs(eta - 6136 / perDay) < 2, 'eta days ' + eta);
// too little history
p = I.buildPace([{ type: 'sabaq', date: d(3), surahNumber: 1, ayahStart: 1, ayahEnd: 7 }], now);
ok(p && !p.reliable && p.projectedDate === null && p.ayahsMemorised === 7, 'unreliable early');
// no positional data
ok(I.buildPace([{ type: 'sabaq', date: d(3), juz: 1 }], now) === null, 'null without ayahs');
ok(I.buildPace([{ type: 'manzil', date: d(3), surahNumber: 1, ayahStart: 1, ayahEnd: 7 }], now) === null, 'revision not counted');
// re-memorising old ayahs does not inflate the rate
const re = [...lessons.map(l => ({ ...l, date: d(100) })), ...[0, 1, 2].map(i => ({ type: 'sabaq', date: d(20 - i), surahNumber: 2, ayahStart: 1, ayahEnd: 50 }))];
p = I.buildPace(re, now); ok(!p.reliable || p.ayahsPerWeek === 0 || p.projectedDate === null, 'old ayahs not fresh ' + JSON.stringify(p));
// invalid range ignored
ok(I.buildPace([{ type: 'sabaq', date: d(30), surahNumber: 1, ayahStart: 1, ayahEnd: 99 }], now) === null, 'out-of-range ignored');
// tooFar
p = I.buildPace([0, 1, 2].map(i => ({ type: 'sabaq', date: d(30 - i * 10), surahNumber: 1, ayahStart: 1 + i, ayahEnd: 1 + i })), now);
ok(p.reliable && p.tooFar && p.projectedDate === null, 'too far ' + JSON.stringify(p));
// complete
const all = []; for (let n = 1; n <= 114; n++) { const a = require('../utils/quranData.js').surahInfo(n).ayahs; all.push({ type: 'sabaq', date: d(30), surahNumber: n, ayahStart: 1, ayahEnd: a }); }
p = I.buildPace(all, now); ok(p.complete && p.remaining === 0 && p.percent === 100, 'complete');
// monthly
const m = I.monthlyTrend([{ date: '2026-12-02T00:00:00Z', status: 'Good' }, { date: '2026-12-10T00:00:00Z', status: 'Excellent' }, { date: '2026-10-05T00:00:00Z', status: 'Fair' }, { date: '2025-01-01T00:00:00Z', status: 'Good' }], s => ({ Poor: 1, Fair: 2, Good: 3, Excellent: 4 }[s] || 0), now);
ok(m.length === 6 && m[5].month === '2026-12' && m[5].count === 2 && m[5].averageScore === 3.5, 'monthly dec');
ok(m[3].month === '2026-10' && m[3].averageScore === 2 && m[4].count === 0 && m[4].averageScore === null, 'monthly oct/nov');
// badges
let b = I.buildBadges(0, 0); ok(b.list.every(x => !x.earned) && b.next.remaining === 1, 'no badges');
b = I.buildBadges(10, 7); const e = b.list.filter(x => x.earned).map(x => x.key).join(); ok(e === 'juz-1,juz-5,juz-10,streak-7', 'earned ' + e); ok(b.next.label === '15 juz covered' && b.next.remaining === 5, 'next');
b = I.buildBadges(30, 30); ok(b.list.every(x => x.earned) && b.next === null, 'all');
// integration with buildStudentSummary
const s = T.helpers.buildStudentSummary(lessons.map(l => ({ ...l, status: 'Good', juz: 1 })), now);
ok(s.pace && s.pace.ayahsMemorised === 100 && s.longestStreak === 1 && s.monthly.length === 6 && s.badges.list.length === 9, 'summary integration');
console.log(fail ? `${fail} FAILED` : 'ALL PASSED', pass);
