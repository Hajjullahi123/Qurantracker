/**
 * One set of rules for student, class and school performance numbers.
 * Pure functions only: no database, so every rule can be tested.
 *
 * Rules (the same everywhere):
 *  - A subject score passes at PASS_MARK or above.
 *  - A student's term average is total score / number of subjects the class takes that term,
 *    so a subject with no score counts as zero. This is the report-card rule.
 *  - A student is "at risk" when the term average is below AT_RISK_AVERAGE.
 *  - Position: students with the same average share a position (1, 2, 2, 4).
 *  - Attendance rate: (present + late) / (present + late + absent). Excused days are left out.
 */
const PASS_MARK = 40;
const AT_RISK_AVERAGE = 50;

const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
// Real numbers only: null, blank text and non-numbers are dropped, not read as zero
const clean = values => (values || [])
  .filter(v => v !== null && v !== undefined && !(typeof v === 'string' && v.trim() === ''))
  .map(Number)
  .filter(Number.isFinite);
const round1 = v => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);

function mean(values) {
  const xs = clean(values);
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

function median(values) {
  const xs = clean(values).sort((a, b) => a - b);
  if (!xs.length) return null;
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
}

/** Percentage of scores at or above the pass mark (null when there are no scores). */
function passRate(scores, passMark = PASS_MARK) {
  const xs = clean(scores);
  if (!xs.length) return null;
  return round1((xs.filter(s => s >= passMark).length / xs.length) * 100);
}

/**
 * subjectIdsByClass: Map or object of classId -> array of subject ids the class takes.
 * Returns Map studentId -> { studentId, classId, total, scored, subjects, average }.
 * A student's class is the class recorded on their results.
 */
function studentAverages(results, subjectIdsByClass) {
  const lookup = cid => (subjectIdsByClass instanceof Map ? subjectIdsByClass.get(cid) : (subjectIdsByClass || {})[cid]) || [];
  const byStudent = new Map();
  for (const r of results || []) {
    let s = byStudent.get(r.studentId);
    if (!s) { s = { studentId: r.studentId, classId: r.classId, rows: [] }; byStudent.set(r.studentId, s); }
    s.rows.push(r);
  }
  const out = new Map();
  for (const s of byStudent.values()) {
    const ids = new Set(lookup(s.classId));
    // If the class has no subject list, fall back to the subjects this student has scores for
    const universe = ids.size ? ids : new Set(s.rows.map(r => r.subjectId));
    const counted = s.rows.filter(r => universe.has(r.subjectId));
    const total = counted.reduce((sum, r) => sum + num(r.totalScore), 0);
    out.set(s.studentId, {
      studentId: s.studentId,
      classId: s.classId,
      total,
      scored: counted.length,
      subjects: universe.size,
      average: universe.size ? total / universe.size : 0
    });
  }
  return out;
}

/** Add `position` (shared on ties) to rows already sorted or not; returns a new sorted array. */
function withPositions(rows, key = 'average') {
  const sorted = [...rows].sort((a, b) => num(b[key]) - num(a[key]));
  let last = null; let pos = 0;
  return sorted.map((row, i) => {
    if (last === null || Math.abs(num(row[key]) - last) > 1e-9) { pos = i + 1; last = num(row[key]); }
    return { ...row, position: pos };
  });
}

/** Change from the previous value, rounded to 1 decimal. null when either side is missing. */
function delta(current, previous) {
  if (current === null || current === undefined || previous === null || previous === undefined) return null;
  const d = round1(Number(current) - Number(previous));
  return d === null ? null : d;
}

function attendanceRate(counts) {
  const present = num(counts?.present); const late = num(counts?.late); const absent = num(counts?.absent);
  const denom = present + late + absent;
  return denom ? round1(((present + late) / denom) * 100) : null;
}

/** Count stored grades, best grade first (ordered by the average score of each grade). */
function gradeCounts(results) {
  const map = new Map();
  for (const r of results || []) {
    const g = r.grade || 'N/A';
    const e = map.get(g) || { grade: g, count: 0, sum: 0 };
    e.count += 1; e.sum += num(r.totalScore);
    map.set(g, e);
  }
  return [...map.values()]
    .sort((a, b) => (a.grade === 'N/A') - (b.grade === 'N/A') || (b.sum / b.count) - (a.sum / a.count))
    .map(({ grade, count }) => ({ grade, count }));
}

/**
 * Per-subject table: average score, pass rate and number of entries.
 * names: Map/object subjectId -> name.
 */
function subjectTable(results, names) {
  const nameOf = id => (names instanceof Map ? names.get(id) : (names || {})[id]) || 'Unknown';
  const by = new Map();
  for (const r of results || []) {
    const arr = by.get(r.subjectId) || [];
    arr.push(num(r.totalScore));
    by.set(r.subjectId, arr);
  }
  return [...by.entries()].map(([subjectId, scores]) => ({
    subjectId,
    name: nameOf(subjectId),
    average: round1(mean(scores)),
    passRate: passRate(scores),
    highest: Math.max(...scores),
    lowest: Math.min(...scores),
    entries: scores.length
  })).sort((a, b) => b.average - a.average);
}

/** Summary of a group of students (their term averages) and the score rows behind them. */
function groupSummary(averageRows, results) {
  const avgs = averageRows.map(r => r.average);
  return {
    students: averageRows.length,
    average: round1(mean(avgs)),
    median: round1(median(avgs)),
    passRate: passRate((results || []).map(r => r.totalScore)),
    atRisk: averageRows.filter(r => r.average < AT_RISK_AVERAGE).length
  };
}

module.exports = {
  PASS_MARK, AT_RISK_AVERAGE,
  mean, median, round1, passRate, studentAverages, withPositions,
  delta, attendanceRate, gradeCounts, subjectTable, groupSummary
};
