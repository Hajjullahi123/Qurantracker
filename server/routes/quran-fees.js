// Tuition for Qur'an schools: a monthly fee per halaqah, optional per-student amounts, payments and statements.
// Mounted inside routes/quran-tracker.js so it shares the module gate and access rules.
// Amounts are in naira. Payments are never deleted: a wrong one is voided with a reason.
const express = require('express');
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { logAction } = require('../utils/audit');
const { pickParentPhone, formatNaira } = require('../utils/feeReminders');

const METHODS = ['cash', 'transfer', 'pos', 'cheque', 'other'];
const WRITE = ['admin'];
const READ = ['admin', 'principal'];
const MAX_AMOUNT = 100000000;
const MAX_MONTHS = 120;
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = 24 * 3600 * 1000;

const money = n => Math.round(Number(n) * 100) / 100;
const blank = v => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
const monthOf = d => new Date(d).toISOString().slice(0, 7);
const studentName = s => `${s.user?.firstName || ''} ${s.user?.lastName || ''}`.trim() || s.admissionNumber || `Student ${s.id}`;

// ---- pure helpers (exported for tests) -------------------------------------
const validPeriod = p => typeof p === 'string' && PERIOD.test(p);

// 'YYYY-MM' list from start to end inclusive (empty when end is before start, capped).
function monthsBetween(start, end) {
  if (!validPeriod(start) || !validPeriod(end) || end < start) return [];
  const out = [];
  let [y, m] = start.split('-').map(Number);
  while (out.length < MAX_MONTHS) {
    const p = `${y}-${String(m).padStart(2, '0')}`;
    if (p > end) break;
    out.push(p);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

// What a student owes for one month: their own amount if set, otherwise the halaqah amount; nothing before the start month.
function monthlyDue({ planAmount, override, startMonth }, period) {
  if (!startMonth || period < startMonth) return 0;
  if (override !== null && override !== undefined) return money(override);
  return money(planAmount || 0);
}

// Month-by-month statement up to a month. A payment for a month with no charge counts as credit.
function buildStatement({ planAmount, override, startMonth, payments, upto }) {
  const live = payments.filter(p => !p.voidedAt);
  const paidBy = new Map();
  for (const p of live) paidBy.set(p.period, money((paidBy.get(p.period) || 0) + p.amount));
  const periods = new Set(startMonth ? monthsBetween(startMonth, upto) : []);
  for (const k of paidBy.keys()) if (k <= upto) periods.add(k);
  const rows = [...periods].sort().map(period => {
    const due = monthlyDue({ planAmount, override, startMonth }, period);
    const paid = paidBy.get(period) || 0;
    return { period, due, paid, balance: money(due - paid) };
  });
  const totalDue = money(rows.reduce((n, r) => n + r.due, 0));
  const totalPaid = money(rows.reduce((n, r) => n + r.paid, 0));
  const balance = money(totalDue - totalPaid);
  return { rows, totalDue, totalPaid, balance, outstanding: Math.max(0, balance) };
}

// Reads and checks a payment. Returns { error } or { value }.
function readPayment(body, now = Date.now()) {
  const b = body && typeof body === 'object' ? body : {};
  const studentId = parseInt(b.studentId, 10);
  if (!Number.isInteger(studentId)) return { error: 'Student is required' };
  if (!validPeriod(b.period)) return { error: 'Month must look like 2026-12' };
  const amount = money(b.amount);
  if (!Number.isFinite(amount) || amount <= 0) return { error: 'Amount must be more than zero' };
  if (amount > MAX_AMOUNT) return { error: 'Amount is too large' };
  const method = METHODS.includes(b.method) ? b.method : 'cash';
  const reference = blank(b.reference) ? null : String(b.reference).trim().slice(0, 60);
  const note = blank(b.note) ? null : String(b.note).trim().slice(0, 200);
  let paidAt = new Date(now);
  if (!blank(b.paidAt)) {
    paidAt = new Date(b.paidAt);
    if (Number.isNaN(paidAt.getTime())) return { error: 'Payment date is not valid' };
    if (paidAt.getTime() > now + DAY) return { error: 'Payment date cannot be in the future' };
  }
  return { value: { studentId, period: b.period, amount, method, reference, note, paidAt } };
}

function readPlan(body) {
  const b = body && typeof body === 'object' ? body : {};
  const monthlyAmount = money(b.monthlyAmount);
  if (!Number.isFinite(monthlyAmount) || monthlyAmount < 0 || monthlyAmount > MAX_AMOUNT) return { error: 'Monthly amount must be between 0 and 100,000,000' };
  if (!validPeriod(b.startMonth)) return { error: 'First month must look like 2026-09' };
  return { value: { monthlyAmount, startMonth: b.startMonth } };
}

module.exports = ctx => {
  const router = express.Router();
  const { recordsReadGuard } = ctx;

  async function studentIn(req, studentId) {
    return prisma.student.findFirst({
      where: { id: studentId, schoolId: req.schoolId },
      select: { id: true, classId: true, admissionNumber: true, parentPhone: true, parentGuardianPhone: true, parentGuardianName: true, user: { select: { firstName: true, lastName: true } }, parent: { select: { phone: true } } }
    });
  }

  router.get('/fees/plans', authenticate, authorize(READ), async (req, res) => {
    try {
      const classes = await prisma.class.findMany({
        where: { schoolId: req.schoolId },
        select: { id: true, name: true, arm: true, quranFeePlan: true },
        orderBy: [{ name: 'asc' }, { arm: 'asc' }]
      });
      res.json(classes.map(c => ({
        classId: c.id, name: [c.name, c.arm].filter(Boolean).join(' '),
        monthlyAmount: c.quranFeePlan ? c.quranFeePlan.monthlyAmount : null,
        startMonth: c.quranFeePlan ? c.quranFeePlan.startMonth : null
      })));
    } catch (error) {
      console.error('Fee plans error:', error);
      res.status(500).json({ error: 'Failed to load the fee plans' });
    }
  });

  router.put('/fees/plans/:classId', authenticate, authorize(WRITE), async (req, res) => {
    try {
      const classId = parseInt(req.params.classId, 10);
      if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Invalid class' });
      const cls = await prisma.class.findFirst({ where: { id: classId, schoolId: req.schoolId }, select: { id: true } });
      if (!cls) return res.status(404).json({ error: 'Class not found' });
      const read = readPlan(req.body);
      if (read.error) return res.status(400).json({ error: read.error });
      const row = await prisma.quranFeePlan.upsert({
        where: { classId },
        update: { ...read.value, updatedById: req.user.id },
        create: { ...read.value, classId, schoolId: req.schoolId, updatedById: req.user.id }
      });
      res.json(row);
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'QURAN_FEE_PLAN', details: { classId, ...read.value }, ipAddress: req.ip });
    } catch (error) {
      console.error('Fee plan save error:', error);
      res.status(500).json({ error: 'Failed to save the fee plan' });
    }
  });

  // A different monthly amount for one student (null removes it).
  router.put('/fees/students/:studentId', authenticate, authorize(WRITE), async (req, res) => {
    try {
      const studentId = parseInt(req.params.studentId, 10);
      if (!Number.isInteger(studentId) || !(await studentIn(req, studentId))) return res.status(404).json({ error: 'Student not found' });
      const b = req.body || {};
      if (blank(b.monthlyAmount)) {
        await prisma.quranStudentFee.deleteMany({ where: { studentId, schoolId: req.schoolId } });
        return res.json({ removed: true });
      }
      const monthlyAmount = money(b.monthlyAmount);
      if (!Number.isFinite(monthlyAmount) || monthlyAmount < 0 || monthlyAmount > MAX_AMOUNT) return res.status(400).json({ error: 'Monthly amount must be between 0 and 100,000,000' });
      const note = blank(b.note) ? null : String(b.note).trim().slice(0, 200);
      const row = await prisma.quranStudentFee.upsert({
        where: { studentId },
        update: { monthlyAmount, note, updatedById: req.user.id },
        create: { monthlyAmount, note, studentId, schoolId: req.schoolId, updatedById: req.user.id }
      });
      res.json(row);
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'QURAN_STUDENT_FEE', details: { studentId, monthlyAmount }, ipAddress: req.ip });
    } catch (error) {
      console.error('Student fee save error:', error);
      res.status(500).json({ error: 'Failed to save' });
    }
  });

  // One halaqah for one month: who has paid, who owes, with a reminder link for parents who owe.
  router.get('/fees/ledger', authenticate, authorize(READ), async (req, res) => {
    try {
      const classId = parseInt(req.query.classId, 10);
      const period = validPeriod(req.query.period) ? req.query.period : monthOf(Date.now());
      if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Class is required' });
      const [plan, students, school] = await Promise.all([
        prisma.quranFeePlan.findFirst({ where: { classId, schoolId: req.schoolId } }),
        prisma.student.findMany({
          where: { schoolId: req.schoolId, classId, status: 'active' },
          select: { id: true, admissionNumber: true, parentPhone: true, parentGuardianPhone: true, parentGuardianName: true, user: { select: { firstName: true, lastName: true } }, parent: { select: { phone: true } } }
        }),
        prisma.school.findUnique({ where: { id: req.schoolId }, select: { name: true } })
      ]);
      const ids = students.map(s => s.id);
      const [overrides, payments] = ids.length ? await Promise.all([
        prisma.quranStudentFee.findMany({ where: { schoolId: req.schoolId, studentId: { in: ids } } }),
        prisma.quranFeePayment.findMany({ where: { schoolId: req.schoolId, studentId: { in: ids }, period: { lte: period } }, take: 50000 })
      ]) : [[], []];
      const ov = new Map(overrides.map(o => [o.studentId, o.monthlyAmount]));
      const pay = new Map();
      for (const p of payments) { const l = pay.get(p.studentId) || []; l.push(p); pay.set(p.studentId, l); }
      const rows = students.map(s => {
        const st = buildStatement({ planAmount: plan ? plan.monthlyAmount : 0, override: ov.has(s.id) ? ov.get(s.id) : null, startMonth: plan ? plan.startMonth : null, payments: pay.get(s.id) || [], upto: period });
        const month = st.rows.find(r => r.period === period) || { due: 0, paid: 0, balance: 0 };
        const phone = pickParentPhone(s);
        const text = `Assalamu alaikum${s.parentGuardianName ? ` ${s.parentGuardianName}` : ''}, this is a gentle reminder from ${school?.name || 'the school'}: the Qur'an tuition balance for ${studentName(s)} is ${formatNaira(st.outstanding)}. Please ignore this message if you have already paid. Jazakumullahu khayran.`;
        return {
          id: s.id, name: studentName(s), custom: ov.has(s.id),
          monthlyDue: month.due, monthPaid: month.paid, monthBalance: month.balance,
          totalDue: st.totalDue, totalPaid: st.totalPaid, outstanding: st.outstanding,
          whatsappUrl: st.outstanding > 0 && phone ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : null
        };
      }).sort((a, b) => b.outstanding - a.outstanding || a.name.localeCompare(b.name));
      res.json({
        period, hasPlan: !!plan, monthlyAmount: plan ? plan.monthlyAmount : null, startMonth: plan ? plan.startMonth : null,
        students: rows,
        summary: {
          students: rows.length,
          collectedThisMonth: money(rows.reduce((n, r) => n + r.monthPaid, 0)),
          outstanding: money(rows.reduce((n, r) => n + r.outstanding, 0)),
          owing: rows.filter(r => r.outstanding > 0).length
        }
      });
    } catch (error) {
      console.error('Fee ledger error:', error);
      res.status(500).json({ error: 'Failed to load the fee ledger' });
    }
  });

  router.post('/fees/payments', authenticate, authorize(WRITE), async (req, res) => {
    try {
      const read = readPayment(req.body);
      if (read.error) return res.status(400).json({ error: read.error });
      const v = read.value;
      if (!(await studentIn(req, v.studentId))) return res.status(404).json({ error: 'Student not found' });
      const row = await prisma.quranFeePayment.create({ data: { ...v, schoolId: req.schoolId, recordedById: req.user.id } });
      const receiptNo = `R${String(row.id).padStart(6, '0')}`;
      const done = await prisma.quranFeePayment.update({ where: { id: row.id }, data: { receiptNo } });
      res.status(201).json({ id: done.id, receiptNo: done.receiptNo, amount: done.amount, period: done.period });
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'CREATE', resource: 'QURAN_FEE_PAYMENT', details: { paymentId: done.id, studentId: v.studentId, amount: v.amount, period: v.period }, ipAddress: req.ip });
    } catch (error) {
      console.error('Fee payment error:', error);
      if (!res.headersSent) res.status(500).json({ error: 'Failed to record the payment' });
    }
  });

  router.post('/fees/payments/:id/void', authenticate, authorize(WRITE), async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const reason = blank(req.body && req.body.reason) ? '' : String(req.body.reason).trim().slice(0, 200);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid payment' });
      if (!reason) return res.status(400).json({ error: 'Give a reason for voiding this payment' });
      const p = await prisma.quranFeePayment.findFirst({ where: { id, schoolId: req.schoolId } });
      if (!p) return res.status(404).json({ error: 'Payment not found' });
      if (p.voidedAt) return res.status(409).json({ error: 'This payment is already voided' });
      await prisma.quranFeePayment.update({ where: { id }, data: { voidedAt: new Date(), voidReason: reason } });
      res.json({ voided: true });
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'VOID', resource: 'QURAN_FEE_PAYMENT', details: { paymentId: id, reason }, ipAddress: req.ip });
    } catch (error) {
      console.error('Fee void error:', error);
      res.status(500).json({ error: 'Failed to void the payment' });
    }
  });

  // One student's statement and payments. Staff (office), the student and the parents may read it.
  const noTeachers = (req, res, next) => (['teacher', 'sub_admin'].includes(req.user.role) ? res.status(403).json({ error: 'Fees are visible to the school office and to the family only.' }) : next());
  router.get('/fees/student/:studentId', authenticate, noTeachers, recordsReadGuard, async (req, res) => {
    try {
      const studentId = parseInt(req.params.studentId, 10);
      const s = await studentIn(req, studentId);
      if (!s) return res.status(404).json({ error: 'Student not found' });
      const upto = validPeriod(req.query.upto) ? req.query.upto : monthOf(Date.now());
      const [plan, ov, payments, school] = await Promise.all([
        s.classId ? prisma.quranFeePlan.findFirst({ where: { classId: s.classId, schoolId: req.schoolId } }) : null,
        prisma.quranStudentFee.findFirst({ where: { studentId, schoolId: req.schoolId } }),
        prisma.quranFeePayment.findMany({ where: { studentId, schoolId: req.schoolId }, orderBy: { paidAt: 'desc' }, take: 500 }),
        prisma.school.findUnique({ where: { id: req.schoolId }, select: { name: true } })
      ]);
      const st = buildStatement({ planAmount: plan ? plan.monthlyAmount : 0, override: ov ? ov.monthlyAmount : null, startMonth: plan ? plan.startMonth : null, payments, upto });
      res.json({
        student: { id: s.id, name: studentName(s), admissionNumber: s.admissionNumber },
        school: school ? school.name : null,
        monthlyAmount: plan ? (ov ? ov.monthlyAmount : plan.monthlyAmount) : null,
        customAmount: !!ov,
        upto, ...st,
        payments: payments.map(p => ({
          id: p.id, receiptNo: p.receiptNo, period: p.period, amount: p.amount, method: p.method, reference: p.reference,
          note: p.note, paidAt: p.paidAt, voided: !!p.voidedAt, voidReason: p.voidedAt ? p.voidReason : null
        }))
      });
    } catch (error) {
      console.error('Fee statement error:', error);
      res.status(500).json({ error: 'Failed to load the statement' });
    }
  });

  return router;
};
module.exports.helpers = { validPeriod, monthsBetween, monthlyDue, buildStatement, readPayment, readPlan };
