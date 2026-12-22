const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { schoolToday, schoolHHMM } = require('../utils/schoolTime');
const { ACTIVE_STUDENT_WHERE } = require('../utils/studentCounts');
const { REPEAT_DAYS } = require('../utils/feeReminders');
const { checkActivationStatus } = require('../utils/license');
const { schoolDayStatus, classesClosedToday } = require('../utils/schoolDays');

const OFFICE_ROLES = ['admin', 'principal', 'superadmin'];
const FEE_ROLES = ['admin', 'principal', 'accountant', 'superadmin'];
const HR_ROLES = ['admin', 'hr_admin', 'principal', 'superadmin'];

const round1 = (n) => Math.round(n * 10) / 10;

async function currentTerm(schoolId) {
  const term = await prisma.term.findFirst({ where: { schoolId, isCurrent: true } });
  return term || null;
}

// ---------- Principal dashboard cards ----------
// One call for the four headline numbers. Every figure is scoped to the caller's school.
router.get('/summary', authenticate, authorize(OFFICE_ROLES), async (req, res) => {
  try {
    const schoolId = req.schoolId;
    if (!schoolId) return res.status(400).json({ error: 'No school selected' });
    const today = schoolToday();
    const term = await currentTerm(schoolId);

    // Attendance today: students marked present or late, out of students marked at all
    const [present, late, absent, activeStudents] = await Promise.all([
      prisma.attendanceRecord.count({ where: { schoolId, date: today, status: 'present' } }),
      prisma.attendanceRecord.count({ where: { schoolId, date: today, status: 'late' } }),
      prisma.attendanceRecord.count({ where: { schoolId, date: today, status: 'absent' } }),
      prisma.student.count({ where: { schoolId, status: 'active' } })
    ]);
    const marked = present + late + absent;
    // On a weekend, holiday or break the card says so instead of asking for attendance
    const day = await schoolDayStatus(schoolId, today);
    const attendance = {
      open: day.open,
      closedReason: day.open ? null : day.reason,
      closedName: day.open ? null : (day.name || null),
      marked,
      present: present + late,
      absent,
      activeStudents,
      notMarked: Math.max(activeStudents - marked, 0),
      percent: marked > 0 ? round1(((present + late) / marked) * 100) : null
    };

    // Fees for the current term
    let fees = null;
    if (term) {
      const records = await prisma.feeRecord.findMany({
        where: { schoolId, termId: term.id, academicSessionId: term.academicSessionId },
        select: { expectedAmount: true, paidAmount: true, balance: true }
      });
      const expected = records.reduce((s, r) => s + (r.expectedAmount || 0), 0);
      const collected = records.reduce((s, r) => s + (r.paidAmount || 0), 0);
      const defaulters = records.filter(r => (r.balance || 0) > 0);
      const outstanding = defaulters.reduce((s, r) => s + r.balance, 0);
      fees = {
        termName: term.name,
        expected: Math.round(expected * 100) / 100,
        collected: Math.round(collected * 100) / 100,
        outstanding: Math.round(outstanding * 100) / 100,
        defaulters: defaulters.length,
        percentCollected: expected > 0 ? round1((collected / expected) * 100) : null
      };
    }

    // Things waiting for a decision
    const [leaves, loans, materials, messages, admissions] = await Promise.all([
      prisma.leaveRequest.count({ where: { schoolId, status: 'PENDING' } }),
      prisma.loanRequest.count({ where: { status: 'PENDING', staff: { schoolId } } }),
      prisma.materialRequest.count({ where: { schoolId, status: 'PENDING' } }),
      prisma.hRMessage.count({ where: { schoolId, status: 'PENDING' } }),
      prisma.admissionApplication.count({ where: { schoolId, status: { in: ['submitted', 'under_review'] } } })
    ]);
    const approvals = {
      leaves, loans, materials, messages, admissions,
      total: leaves + loans + materials + messages + admissions
    };

    res.json({ term: term ? { id: term.id, name: term.name } : null, attendance, fees, approvals });
  } catch (error) {
    console.error('[Dashboard summary]', error);
    res.status(500).json({ error: 'Could not load the dashboard summary' });
  }
});

// ---------- Needs attention ----------
// What the office should do next, each item with a link to where it is done. Every query is scoped to the caller's
// school, and one item failing to load never hides the others.
const SEVERITY_ORDER = { high: 0, medium: 1, info: 2 };
const DAY_MS = 24 * 3600 * 1000;
const naira = (n) => `₦${Math.round(Number(n) || 0).toLocaleString('en-NG')}`;

// "JSS 1 A, JSS 2 A and 3 more"
const nameList = (names, max = 5) => {
  const shown = names.slice(0, max).join(', ');
  return names.length > max ? `${shown} and ${names.length - max} more` : shown;
};
const classLabel = (c) => `${c.name}${c.arm ? ` ${c.arm}` : ''}`.trim();

async function classNames(schoolId, ids) {
  if (ids.length === 0) return [];
  const rows = await prisma.class.findMany({ where: { schoolId, id: { in: ids } }, select: { id: true, name: true, arm: true } });
  return rows.map(classLabel).sort((a, b) => a.localeCompare(b));
}

async function attendanceItem(schoolId, now) {
  const today = schoolToday(now);
  // Weekend, holiday or break: nobody is expected to mark attendance
  if (!(await schoolDayStatus(schoolId, today)).open) return null;

  const [withStudents, marked] = await Promise.all([
    prisma.student.groupBy({ by: ['classId'], where: { schoolId, ...ACTIVE_STUDENT_WHERE, classId: { not: null } }, _count: { _all: true } }),
    prisma.attendanceRecord.findMany({ where: { schoolId, date: today }, select: { classId: true }, distinct: ['classId'] })
  ]);
  const markedIds = new Set(marked.map(m => m.classId));
  // Early in the morning nothing is marked yet and that is normal
  if (markedIds.size === 0 && schoolHHMM(now) < '10:00') return null;
  const closed = await classesClosedToday(schoolId, withStudents.map(r => r.classId), today);
  const missing = withStudents.map(r => r.classId).filter(id => !markedIds.has(id) && !closed.has(id));
  if (missing.length === 0) return null;
  const names = await classNames(schoolId, missing);
  return {
    key: 'attendance', severity: 'medium', count: missing.length,
    title: `Attendance not marked in ${missing.length} class${missing.length === 1 ? '' : 'es'}`,
    detail: nameList(names), link: '/dashboard/attendance-tracker', action: 'Open attendance'
  };
}

async function resultsItem(schoolId, term) {
  if (!term) return null;
  const [graded, published] = await Promise.all([
    prisma.result.groupBy({ by: ['classId'], where: { schoolId, termId: term.id }, _count: { _all: true } }),
    prisma.resultPublication.findMany({ where: { schoolId, termId: term.id, isPublished: true }, select: { classId: true } })
  ]);
  const publishedIds = new Set(published.map(p => p.classId));
  const waiting = graded.map(g => g.classId).filter(id => !publishedIds.has(id));
  if (waiting.length === 0) return null;
  const names = await classNames(schoolId, waiting);
  return {
    key: 'results', severity: 'info', count: waiting.length,
    title: `Results not published in ${waiting.length} class${waiting.length === 1 ? '' : 'es'}`,
    detail: `${term.name}: ${nameList(names)}`, link: '/dashboard/results-management', action: 'Review and publish'
  };
}

async function feesItem(schoolId, term, now) {
  if (!term) return null;
  const debtors = await prisma.feeRecord.findMany({
    where: { schoolId, termId: term.id, academicSessionId: term.academicSessionId, isDeleted: false, balance: { gt: 0 } },
    select: { id: true, balance: true }
  });
  if (debtors.length === 0) return null;

  // Who was already reminded in the last few days (the reminder log names the fee record)
  const logs = await prisma.whatsAppLog.findMany({
    where: { schoolId, intent: 'fee_reminder', success: true, createdAt: { gte: new Date(now.getTime() - REPEAT_DAYS * DAY_MS) } },
    select: { message: true }
  });
  const reminded = new Set();
  for (const l of logs) {
    const m = /FeeRecord ID:\s*(\d+)/.exec(l.message || '');
    if (m) reminded.add(parseInt(m[1], 10));
  }
  const notReminded = debtors.filter(d => !reminded.has(d.id)).length;
  const outstanding = debtors.reduce((s, d) => s + d.balance, 0);
  return {
    key: 'fees', severity: notReminded > 0 ? 'medium' : 'info', count: debtors.length,
    title: `${naira(outstanding)} unpaid by ${debtors.length} student${debtors.length === 1 ? '' : 's'}`,
    detail: notReminded > 0
      ? `${notReminded} parent${notReminded === 1 ? ' has' : 's have'} not been reminded in the last ${REPEAT_DAYS} days`
      : 'Every parent was reminded recently',
    link: '/dashboard/fee-reminders', action: 'Send reminders'
  };
}

async function examsItem(schoolId, now) {
  const open = await prisma.cBTResult.findMany({
    where: { schoolId, submittedAt: null, startedAt: { gte: new Date(now.getTime() - 12 * 3600 * 1000) } },
    select: { examId: true, startedAt: true, CBTExam: { select: { title: true, durationMinutes: true } } }
  });
  const byExam = new Map();
  for (const a of open) {
    const limit = ((a.CBTExam && a.CBTExam.durationMinutes) || 0) * 60 + 120;
    if ((now.getTime() - new Date(a.startedAt).getTime()) / 1000 > limit) continue; // time is up
    const cur = byExam.get(a.examId) || { title: (a.CBTExam && a.CBTExam.title) || 'Exam', writing: 0 };
    cur.writing++;
    byExam.set(a.examId, cur);
  }
  if (byExam.size === 0) return null;
  const list = [...byExam.values()];
  const total = list.reduce((s, e) => s + e.writing, 0);
  return {
    key: 'exams', severity: 'info', count: total,
    title: `${total} student${total === 1 ? ' is' : 's are'} writing an exam now`,
    detail: nameList(list.map(e => `${e.title} (${e.writing})`), 3),
    link: '/dashboard/cbt-management', action: 'Open the exam list'
  };
}

async function admissionsItem(schoolId) {
  const n = await prisma.admissionApplication.count({ where: { schoolId, status: { in: ['submitted', 'under_review'] } } });
  if (n === 0) return null;
  return {
    key: 'admissions', severity: 'medium', count: n,
    title: `${n} admission application${n === 1 ? '' : 's'} to review`,
    detail: 'Parents are waiting for an answer', link: '/dashboard/admissions', action: 'Review applications'
  };
}

async function licenceItems(schoolId, now) {
  const status = await checkActivationStatus(schoolId);
  const out = [];
  if (!status.isActivated) {
    out.push({
      key: 'licence', severity: 'high', count: 1, title: 'Licence not activated',
      detail: 'Activate the school licence to keep every feature working', link: '/dashboard/settings', action: 'Open settings'
    });
    return out;
  }
  if (status.expiresAt) {
    const days = Math.ceil((new Date(status.expiresAt).getTime() - now.getTime()) / DAY_MS);
    if (days <= 30) {
      out.push({
        key: 'licence-expiry', severity: days <= 7 ? 'high' : 'medium', count: Math.max(days, 0),
        title: days < 0 ? 'Licence has expired' : `Licence expires in ${days} day${days === 1 ? '' : 's'}`,
        detail: 'Renew in time so nothing is switched off', link: '/dashboard/settings', action: 'Open settings'
      });
    }
  }
  if (status.limitSource === 'key' && status.maxStudents > 0 && status.currentStudents / status.maxStudents >= 0.9) {
    out.push({
      key: 'licence-students', severity: status.currentStudents >= status.maxStudents ? 'high' : 'medium', count: status.currentStudents,
      title: `${status.currentStudents} of ${status.maxStudents} student places used`,
      detail: status.currentStudents >= status.maxStudents ? 'No more students can be added until the limit is raised' : 'The limit is almost reached',
      link: '/dashboard/settings', action: 'Open settings'
    });
  }
  return out;
}

router.get('/attention', authenticate, authorize(OFFICE_ROLES), async (req, res) => {
  try {
    const schoolId = req.schoolId;
    if (!schoolId) return res.status(400).json({ error: 'No school selected' });
    const now = new Date();
    const term = await currentTerm(schoolId);

    const parts = await Promise.allSettled([
      attendanceItem(schoolId, now),
      resultsItem(schoolId, term),
      feesItem(schoolId, term, now),
      examsItem(schoolId, now),
      admissionsItem(schoolId),
      licenceItems(schoolId, now)
    ]);
    const items = [];
    for (const p of parts) {
      if (p.status === 'rejected') { console.error('[Attention]', p.reason); continue; }
      if (Array.isArray(p.value)) items.push(...p.value);
      else if (p.value) items.push(p.value);
    }
    items.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

    res.json({ term: term ? { id: term.id, name: term.name } : null, generatedAt: now, items });
  } catch (error) {
    console.error('[Attention]', error);
    res.status(500).json({ error: 'Could not load what needs attention' });
  }
});

// ---------- Notification bell ----------
// A short list of items that need attention, built from what the caller's role may act on.
router.get('/notifications', authenticate, async (req, res) => {
  try {
    const { role, id: userId } = req.user;
    const schoolId = req.schoolId;
    if (!schoolId) return res.json({ total: 0, items: [] }); // never count across schools
    const items = [];
    const add = (key, count, label, link) => {
      if (count > 0) items.push({ key, count, label, link });
    };

    if (OFFICE_ROLES.includes(role) || HR_ROLES.includes(role)) {
      if (HR_ROLES.includes(role)) {
        add('leave', await prisma.leaveRequest.count({ where: { schoolId, status: 'PENDING' } }),
          'Leave requests waiting for a decision', '/dashboard/hr-admin?tab=requests&type=leave');
        add('loan', await prisma.loanRequest.count({ where: { status: 'PENDING', staff: { schoolId } } }),
          'Loan requests waiting for a decision', '/dashboard/hr-admin?tab=requests&type=loan');
        add('material', await prisma.materialRequest.count({ where: { schoolId, status: 'PENDING' } }),
          'Material requests waiting for a decision', '/dashboard/hr-admin?tab=requests&type=material');
        add('hrmessage', await prisma.hRMessage.count({ where: { schoolId, status: 'PENDING' } }),
          'Staff messages waiting for a reply', '/dashboard/hr-admin?tab=requests&type=message');
      }
      if (OFFICE_ROLES.includes(role)) {
        add('admission', await prisma.admissionApplication.count({ where: { schoolId, status: { in: ['submitted', 'under_review'] } } }),
          'Admission applications to review', '/dashboard/admissions');

        // Classes with no attendance marked today
        const today = schoolToday();
        // Weekend, holiday or break: no reminder at all
        const dayOpen = (await schoolDayStatus(schoolId, today)).open;
        const [classes, marked] = await Promise.all([
          prisma.class.findMany({ where: { schoolId }, select: { id: true } }),
          prisma.attendanceRecord.findMany({ where: { schoolId, date: today }, select: { classId: true }, distinct: ['classId'] })
        ]);
        const markedIds = new Set(marked.map(m => m.classId));
        const closed = await classesClosedToday(schoolId, classes.map(c => c.id), today);
        const unmarked = classes.filter(c => !markedIds.has(c.id) && !closed.has(c.id)).length;
        // Only a hint on school days, after some classes have been marked
        if (dayOpen && markedIds.size > 0) {
          add('attendance', unmarked, 'Classes with attendance not marked today', '/dashboard/attendance-tracker');
        }
      }
    }

    if (FEE_ROLES.includes(role)) {
      const term = await currentTerm(schoolId);
      if (term) {
        const defaulters = await prisma.feeRecord.count({
          where: { schoolId, termId: term.id, academicSessionId: term.academicSessionId, balance: { gt: 0 } }
        });
        add('fees', defaulters, 'Students with unpaid fees this term', '/dashboard/fees');
      }
    }

    // Everyone: replies to their own HR messages and decisions on their own requests
    if (!['student', 'parent'].includes(role)) {
      const decided = await prisma.leaveRequest.count({
        where: { schoolId, staffId: userId, status: { in: ['APPROVED', 'REJECTED'] }, processedAt: { gte: new Date(Date.now() - 7 * 24 * 3600 * 1000) } }
      });
      add('myleave', decided, 'Your leave request was decided this week', '/dashboard/hr-center');
      const loansDecided = await prisma.loanRequest.count({
        where: { staffId: userId, status: { in: ['APPROVED', 'REJECTED'] }, processedAt: { gte: new Date(Date.now() - 7 * 24 * 3600 * 1000) } }
      });
      add('myloan', loansDecided, 'Your loan request was decided this week', '/dashboard/hr-center');
    }

    res.json({ total: items.reduce((s, i) => s + i.count, 0), items });
  } catch (error) {
    console.error('[Notifications]', error);
    res.status(500).json({ error: 'Could not load notifications' });
  }
});

module.exports = router;
