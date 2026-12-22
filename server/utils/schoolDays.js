// Is the school open on a given day, and which classes take attendance that day?
// One place for the rules, so reminders agree with the attendance page:
//   - weekend days set in the school settings
//   - a holiday or event day recorded in the school calendar
//   - a break: terms exist but none of them covers the day
//   - a section that does not take attendance on that weekday (per class)
const prisma = require('../db');

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ymd = (d) => new Date(d).toISOString().slice(0, 10);

/** today: a Date at UTC midnight (see schoolToday). Returns { open, reason?, name? }. */
async function schoolDayStatus(schoolId, today) {
  const [school, holiday, terms] = await Promise.all([
    prisma.school.findUnique({ where: { id: schoolId }, select: { weekendDays: true } }),
    prisma.schoolHoliday.findFirst({ where: { schoolId, date: today } }),
    prisma.term.findMany({ where: { schoolId }, select: { startDate: true, endDate: true } })
  ]);

  const weekend = String((school && school.weekendDays) || '').split(',')
    .map(n => parseInt(n.trim(), 10)).filter(Number.isInteger);
  if (weekend.includes(today.getUTCDay())) return { open: false, reason: 'weekend' };

  // A calendar row of type "weekend" only repeats the weekend rule above
  if (holiday && holiday.type !== 'weekend') return { open: false, reason: 'holiday', name: holiday.name };

  const day = ymd(today);
  if (terms.length > 0 && !terms.some(t => ymd(t.startDate) <= day && day <= ymd(t.endDate))) {
    return { open: false, reason: 'break' };
  }
  return { open: true };
}

/** Ids from classIds whose section does not take attendance on this weekday. */
async function classesClosedToday(schoolId, classIds, today) {
  if (classIds.length === 0) return new Set();
  const dayName = DAY_NAMES[today.getUTCDay()];
  const rows = await prisma.class.findMany({
    where: { schoolId, id: { in: classIds } },
    select: { id: true, section: { select: { attendanceDays: true } } }
  });
  const closed = new Set();
  for (const c of rows) {
    if (!c.section) continue;
    let days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    if (c.section.attendanceDays) {
      try {
        days = typeof c.section.attendanceDays === 'string' ? JSON.parse(c.section.attendanceDays) : c.section.attendanceDays;
      } catch (e) { /* keep the default */ }
    }
    if (Array.isArray(days) && days.length > 0 && !days.includes(dayName)) closed.add(c.id);
  }
  return closed;
}

module.exports = { schoolDayStatus, classesClosedToday };
