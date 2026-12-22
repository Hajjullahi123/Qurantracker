const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { logAction } = require('../utils/audit');

// Middleware to check if user is HR Admin or Admin
const canManageHR = authorize(['admin', 'hr_admin', 'superadmin', 'principal']);

// Payroll runs touch many rows; the default 5 second transaction limit is too short for a large staff list
const TX_OPTS = { timeout: 30000, maxWait: 10000 };

// ================= HELPERS =================

// Error that carries an HTTP status, thrown inside transactions so they roll back
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Expected problems carry their own message. Anything else is logged here and the caller gets a plain message,
// so database and code details never reach the browser.
function sendError(res, error) {
  if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
  if (error && error.code === 'P2025') return res.status(404).json({ error: 'Record not found' });
  if (error && error.code === 'P2002') return res.status(409).json({ error: 'This record already exists' });
  console.error('[HR Error]:', error);
  return res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

// Text from a request: trimmed, required unless said otherwise, and never longer than max
function cleanText(value, label, max, required = true) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new HttpError(400, `${label} is required`);
    return null;
  }
  if (typeof value !== 'string') throw new HttpError(400, `${label} is not valid`);
  const text = value.trim();
  if (!text) {
    if (required) throw new HttpError(400, `${label} is required`);
    return null;
  }
  if (text.length > max) throw new HttpError(400, `${label} is too long (most ${max} characters)`);
  return text;
}

// A calendar date sent as YYYY-MM-DD (or a full ISO date), stored as UTC midnight
function parseDay(value, label) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) throw new HttpError(400, `${label} is not a valid date`);
  const d = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `${label} is not a valid date`);
  return d;
}

// Staff requests are for people who work at the school, not for students, parents or alumni
const NON_STAFF_ROLES = ['student', 'parent', 'alumni', 'superadmin'];
const staffOnly = (req, res, next) =>
  NON_STAFF_ROLES.includes(req.user.role) ? res.status(403).json({ error: 'Only staff can use the HR hub' }) : next();

const LEAVE_TYPES = ['ANNUAL', 'SICK', 'EXCUSE', 'MATERNITY'];
const MATERIAL_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
const DAY_MS = 24 * 60 * 60 * 1000;

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// Number from request input; empty, null or text gives NaN
const toNum = (v) => (v === '' || v === null || v === undefined || typeof v === 'boolean' ? NaN : Number(v));

// Record who did what. Never blocks or breaks the request.
function audit(req, action, resource, details) {
  logAction({
    schoolId: req.schoolId,
    userId: req.user.id,
    action,
    resource,
    details,
    ipAddress: req.ip
  });
}

function parsePeriod(month, year) {
  const m = parseInt(month);
  const y = parseInt(year);
  if (!Number.isInteger(m) || m < 1 || m > 12) throw new HttpError(400, 'Month must be between 1 and 12');
  if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new HttpError(400, 'Year is not valid');
  return { month: m, year: y };
}

// Recalculate one payroll record from its allowance and deduction rows, so the stored totals always match the rows
async function recomputeRecord(tx, recordId) {
  const record = await tx.payrollRecord.findUnique({ where: { id: recordId } });
  const allowances = await tx.payrollAllowance.findMany({ where: { payrollRecordId: recordId } });
  const deductions = await tx.payrollDeduction.findMany({ where: { payrollRecordId: recordId } });
  const totalAllowances = round2(allowances.reduce((sum, a) => sum + a.amount, 0));
  const totalDeductions = round2(deductions.reduce((sum, d) => sum + d.amount, 0));
  const netPay = round2(record.baseSalary + totalAllowances - totalDeductions);
  return tx.payrollRecord.update({
    where: { id: recordId },
    data: { totalAllowances, totalDeductions, netPay }
  });
}

async function recomputeVoucher(tx, voucherId) {
  const records = await tx.payrollRecord.findMany({ where: { voucherId } });
  const totalGross = round2(records.reduce((sum, r) => sum + r.baseSalary + r.totalAllowances, 0));
  const totalNet = round2(records.reduce((sum, r) => sum + r.netPay, 0));
  const totalDeductions = round2(records.reduce((sum, r) => sum + r.totalDeductions, 0));
  return tx.payrollVoucher.update({
    where: { id: voucherId },
    data: { totalGross, totalNet, totalDeductions }
  });
}

// Amount of the next loan instalment. Every instalment but the last is the amount divided by the months,
// rounded down to kobo; the last one takes the remainder, so the instalments add up to exactly the loan.
function loanInstalment(loan) {
  const months = loan.repaymentMonths || 1;
  const regular = Math.floor((loan.amount / months) * 100) / 100;
  const isLast = loan.repaidMonths + 1 >= months;
  return isLast ? round2(loan.amount - regular * (months - 1)) : regular;
}

// Loan id inside a deduction reason: "Loan Repayment [ID:123] (Instalment 1/3)"
function loanIdFromReason(reason) {
  if (typeof reason !== 'string' || !reason.startsWith('Loan Repayment')) return null;
  const match = reason.match(/\[ID:(\d+)\]/);
  return match ? parseInt(match[1]) : null;
}

// Create the payroll record of one staff member for a voucher: carries last month's salary and
// allowances forward, adds loan instalments and the absence note, and stores correct totals.
async function createRecordForStaff(tx, voucher, staff) {
  const lastRecord = await tx.payrollRecord.findFirst({
    where: { staffId: staff.id },
    orderBy: { createdAt: 'desc' },
    include: { allowances: true }
  });

  const initialBaseSalary = lastRecord ? lastRecord.baseSalary : 0;

  const record = await tx.payrollRecord.create({
    data: {
      staffId: staff.id,
      voucherId: voucher.id,
      baseSalary: initialBaseSalary,
      netPay: initialBaseSalary
    }
  });

  if (lastRecord && lastRecord.allowances.length > 0) {
    for (const allowance of lastRecord.allowances) {
      await tx.payrollAllowance.create({
        data: {
          payrollRecordId: record.id,
          type: allowance.type,
          amount: allowance.amount,
          description: allowance.description
        }
      });
    }
  }

  // Automated Loan Repayment Detection
  const activeLoans = await tx.loanRequest.findMany({
    where: { staffId: staff.id, status: 'APPROVED' }
  });

  for (const loan of activeLoans) {
    if (loan.repaidMonths < loan.repaymentMonths) {
      await tx.payrollDeduction.create({
        data: {
          payrollRecordId: record.id,
          amount: loanInstalment(loan),
          reason: `Loan Repayment [ID:${loan.id}] (Instalment ${loan.repaidMonths + 1}/${loan.repaymentMonths})`
        }
      });
    }
  }

  // Attendance-Linked Deduction Suggestion. Attendance stores the status in lower case ('absent');
  // the upper case spelling is accepted too in case older rows exist. Dates are stored as UTC midnight.
  const periodStart = new Date(Date.UTC(voucher.year, voucher.month - 1, 1));
  const periodEnd = new Date(Date.UTC(voucher.year, voucher.month, 1));
  const absentRows = await tx.staffAttendance.findMany({
    where: {
      userId: staff.id,
      status: { in: ['absent', 'ABSENT'] },
      date: { gte: periodStart, lt: periodEnd }
    },
    select: { date: true }
  });
  // A day inside approved leave is not an absence, so it is not suggested as a deduction
  const approvedLeaves = absentRows.length === 0 ? [] : await tx.leaveRequest.findMany({
    where: {
      schoolId: voucher.schoolId,
      staffId: staff.id,
      status: 'APPROVED',
      startDate: { lt: periodEnd },
      endDate: { gte: periodStart }
    },
    select: { startDate: true, endDate: true }
  });
  const dayNo = (d) => Math.floor(new Date(d).getTime() / DAY_MS);
  const covered = (d) => approvedLeaves.some(l => dayNo(d) >= dayNo(l.startDate) && dayNo(d) <= dayNo(l.endDate));
  const absences = absentRows.filter(r => !covered(r.date)).length;
  const onLeave = absentRows.length - absences;

  if (absences > 0) {
    const monthName = new Date(Date.UTC(voucher.year, voucher.month - 1, 1)).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
    await tx.payrollDeduction.create({
      data: {
        payrollRecordId: record.id,
        amount: 0, // Admin to decide based on school policy
        reason: `Absenteeism: ${absences} days recorded in ${monthName}${onLeave ? ` (${onLeave} more day${onLeave === 1 ? '' : 's'} fell inside approved leave and are not counted)` : ''}`
      }
    });
  }

  // Store the net pay that the rows above add up to
  await recomputeRecord(tx, record.id);
  return record;
}

// ================= STAFF ROUTES =================

// Get my HR records (Salaries, Loans, Leaves, Materials)
router.get('/my-records', authenticate, staffOnly, async (req, res) => {
  try {
    const [salaries, loans, leaves, materials, messages] = await Promise.all([
      prisma.payrollRecord.findMany({
        // A pay slip is shown to the staff member only after the voucher is finalized; a draft can still change
        where: { staffId: req.user.id, voucher: { status: 'FINALIZED' } },
        include: {
          voucher: { select: { month: true, year: true, status: true } },
          allowances: true,
          deductions: true,
          staff: {
            select: {
              firstName: true,
              lastName: true,
              department: {
                select: { name: true }
              }
            }
          }
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.loanRequest.findMany({
        where: { staffId: req.user.id },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.leaveRequest.findMany({
        where: { staffId: req.user.id },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.materialRequest.findMany({
        where: { staffId: req.user.id },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.hRMessage.findMany({
        where: { staffId: req.user.id },
        orderBy: { createdAt: 'desc' }
      })
    ]);

    res.json({ salaries, loans, leaves, materials, messages });
  } catch (error) {
    sendError(res, error);
  }
});

// Request a loan
router.post('/loan-request', authenticate, staffOnly, async (req, res) => {
  try {
    const body = req.body || {};
    const amount = toNum(body.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) throw new HttpError(400, 'Enter a loan amount greater than zero');
    const reason = cleanText(body.reason, 'Reason', 500);
    let months = 1;
    if (body.repaymentMonths !== undefined && body.repaymentMonths !== null && body.repaymentMonths !== '') {
      months = toNum(body.repaymentMonths);
      if (!Number.isInteger(months) || months < 1 || months > 60) throw new HttpError(400, 'Repayment must be between 1 and 60 months');
    }

    const open = await prisma.loanRequest.count({ where: { staffId: req.user.id, status: 'PENDING' } });
    if (open > 0) throw new HttpError(409, 'You already have a loan request waiting for a decision');

    const loan = await prisma.loanRequest.create({
      data: { staffId: req.user.id, amount: round2(amount), reason, repaymentMonths: months }
    });
    res.json(loan);
  } catch (error) {
    sendError(res, error);
  }
});

// Request leave/excuse
router.post('/leave-request', authenticate, staffOnly, async (req, res) => {
  try {
    const body = req.body || {};
    const type = String(body.type || '').toUpperCase();
    if (!LEAVE_TYPES.includes(type)) throw new HttpError(400, 'Choose a leave type from the list');
    const start = parseDay(body.startDate, 'Start date');
    const end = parseDay(body.endDate, 'End date');
    if (end < start) throw new HttpError(400, 'The end date cannot be before the start date');
    if ((end - start) / DAY_MS > 365) throw new HttpError(400, 'A leave request cannot be longer than one year');
    const reason = cleanText(body.reason, 'Reason', 1000);

    const overlapping = await prisma.leaveRequest.count({
      where: {
        schoolId: req.schoolId,
        staffId: req.user.id,
        status: { in: ['PENDING', 'APPROVED'] },
        startDate: { lte: end },
        endDate: { gte: start }
      }
    });
    if (overlapping > 0) throw new HttpError(409, 'You already have a leave request for some of these days');

    const leave = await prisma.leaveRequest.create({
      data: { schoolId: req.schoolId, staffId: req.user.id, type, startDate: start, endDate: end, reason }
    });
    res.json(leave);
  } catch (error) {
    sendError(res, error);
  }
});

// Request materials
router.post('/material-request', authenticate, staffOnly, async (req, res) => {
  try {
    const body = req.body || {};
    const rawItems = Array.isArray(body.items) ? body.items : null;
    if (!rawItems) throw new HttpError(400, 'List the items you need');
    const items = rawItems.map(i => (typeof i === 'string' ? i.trim() : '')).filter(Boolean);
    if (items.length === 0) throw new HttpError(400, 'List the items you need');
    if (items.length > 50) throw new HttpError(400, 'A request can list at most 50 items');
    if (items.some(i => i.length > 200)) throw new HttpError(400, 'An item name is too long (most 200 characters)');
    const priority = String(body.priority || 'NORMAL').toUpperCase();
    if (!MATERIAL_PRIORITIES.includes(priority)) throw new HttpError(400, 'Priority is not valid');

    const request = await prisma.materialRequest.create({
      data: { schoolId: req.schoolId, staffId: req.user.id, items: JSON.stringify(items), priority }
    });
    res.json(request);
  } catch (error) {
    sendError(res, error);
  }
});

// Send HR Message
router.post('/message', authenticate, staffOnly, async (req, res) => {
  try {
    const body = req.body || {};
    const subject = cleanText(body.subject, 'Subject', 150);
    const message = cleanText(body.message, 'Message', 3000);
    const hrMessage = await prisma.hRMessage.create({
      data: { schoolId: req.schoolId, staffId: req.user.id, subject, message }
    });
    res.json(hrMessage);
  } catch (error) {
    sendError(res, error);
  }
});

// ================= ADMIN ROUTES =================

// Get all staff for payroll setup
router.get('/admin/staff', authenticate, canManageHR, async (req, res) => {
  try {
    const staff = await prisma.user.findMany({
      where: { schoolId: req.schoolId, role: { notIn: ['parent', 'student', 'superadmin'] } },
      select: { id: true, firstName: true, middleName: true, lastName: true, role: true }
    });
    res.json(staff);
  } catch (error) {
    sendError(res, error);
  }
});

// Get payroll vouchers
router.get('/admin/vouchers', authenticate, canManageHR, async (req, res) => {
  try {
    const vouchers = await prisma.payrollVoucher.findMany({
      where: { schoolId: req.schoolId },
      include: { _count: { select: { records: true } } },
      orderBy: [{ year: 'desc' }, { month: 'desc' }]
    });
    res.json(vouchers);
  } catch (error) {
    sendError(res, error);
  }
});

// Get specific voucher with records
router.get('/admin/vouchers/:id', authenticate, canManageHR, async (req, res) => {
  try {
    const voucher = await prisma.payrollVoucher.findUnique({
      where: { id: parseInt(req.params.id), schoolId: req.schoolId },
      include: {
        records: {
          include: {
            staff: { select: { id: true, firstName: true, middleName: true, lastName: true, role: true } },
            allowances: true,
            deductions: true
          }
        }
      }
    });
    if (!voucher) return res.status(404).json({ error: 'Voucher not found' });
    res.json(voucher);
  } catch (error) {
    sendError(res, error);
  }
});

// Create/Draft a voucher
router.post('/admin/vouchers', authenticate, canManageHR, async (req, res) => {
  try {
    const { month, year } = parsePeriod(req.body.month, req.body.year);

    // Check if exists
    const existing = await prisma.payrollVoucher.findUnique({
      where: { schoolId_month_year: { schoolId: req.schoolId, month, year } }
    });
    if (existing) return res.status(400).json({ error: 'Voucher already exists for this period' });

    const resultVoucher = await prisma.$transaction(async (tx) => {
      const voucher = await tx.payrollVoucher.create({
        data: { schoolId: req.schoolId, month, year }
      });

      // Populate records for all staff
      const staff = await tx.user.findMany({
        where: { schoolId: req.schoolId, role: { notIn: ['parent', 'student', 'superadmin'] } }
      });

      for (const s of staff) {
        await createRecordForStaff(tx, voucher, s);
      }

      return recomputeVoucher(tx, voucher.id);
    }, TX_OPTS);

    audit(req, 'PAYROLL_VOUCHER_CREATE', 'PAYROLL', { voucherId: resultVoucher.id, month, year });
    res.json(resultVoucher);
  } catch (error) {
    sendError(res, error);
  }
});

// Edit/Update a Draft voucher's month/year
router.patch('/admin/vouchers/:id', authenticate, canManageHR, async (req, res) => {
  try {
    const voucherId = parseInt(req.params.id);
    const { month, year } = parsePeriod(req.body.month, req.body.year);

    const voucher = await prisma.payrollVoucher.findUnique({
      where: { id: voucherId, schoolId: req.schoolId }
    });

    if (!voucher) return res.status(404).json({ error: 'Voucher not found' });
    if (voucher.status === 'FINALIZED') return res.status(400).json({ error: 'Cannot edit finalized voucher' });

    // Check if new month/year exists
    const existing = await prisma.payrollVoucher.findUnique({
      where: { schoolId_month_year: { schoolId: req.schoolId, month, year } }
    });

    if (existing && existing.id !== voucherId) {
      return res.status(400).json({ error: 'Another voucher already exists for this period' });
    }

    const updated = await prisma.payrollVoucher.update({
      where: { id: voucherId },
      data: { month, year }
    });

    audit(req, 'PAYROLL_VOUCHER_UPDATE', 'PAYROLL', {
      voucherId, from: { month: voucher.month, year: voucher.year }, to: { month, year }
    });
    res.json(updated);
  } catch (error) {
    sendError(res, error);
  }
});

// Delete a Draft voucher
router.delete('/admin/vouchers/:id', authenticate, canManageHR, async (req, res) => {
  try {
    const voucherId = parseInt(req.params.id);

    const voucher = await prisma.payrollVoucher.findUnique({
      where: { id: voucherId, schoolId: req.schoolId }
    });

    if (!voucher) return res.status(404).json({ error: 'Voucher not found' });
    if (voucher.status === 'FINALIZED') return res.status(400).json({ error: 'Cannot delete finalized voucher' });

    await prisma.payrollVoucher.delete({
      where: { id: voucherId }
    });

    audit(req, 'PAYROLL_VOUCHER_DELETE', 'PAYROLL', {
      voucherId, month: voucher.month, year: voucher.year, totalNet: voucher.totalNet
    });
    res.json({ message: 'Voucher deleted successfully' });
  } catch (error) {
    sendError(res, error);
  }
});

// Update payroll record (Salary, Deductions, Allowances)
router.patch('/admin/payroll-records/:id', authenticate, canManageHR, async (req, res) => {
  try {
    const recordId = parseInt(req.params.id);
    if (!Number.isInteger(recordId)) return res.status(400).json({ error: 'Invalid record' });
    const { baseSalary, allowances, deductions } = req.body || {};

    // The record must belong to this school, and its voucher must still be a draft
    const record = await prisma.payrollRecord.findUnique({
      where: { id: recordId },
      include: { voucher: true }
    });
    if (!record || !record.voucher || record.voucher.schoolId !== req.schoolId) {
      return res.status(404).json({ error: 'Payroll record not found' });
    }
    if (record.voucher.status === 'FINALIZED') {
      return res.status(400).json({ error: 'This voucher is finalized. Unlock it before editing.' });
    }

    // Validate everything before changing anything
    let newBase;
    if (baseSalary !== undefined) {
      newBase = toNum(baseSalary);
      if (!Number.isFinite(newBase) || newBase < 0) {
        return res.status(400).json({ error: 'Base salary must be a number, zero or more' });
      }
    }
    if (allowances !== undefined) {
      if (!Array.isArray(allowances)) return res.status(400).json({ error: 'Allowances must be a list' });
      for (const a of allowances) {
        const amount = toNum(a && a.amount);
        if (!Number.isFinite(amount) || amount < 0) {
          return res.status(400).json({ error: 'Every allowance needs an amount of zero or more' });
        }
        if (!a.type || typeof a.type !== 'string') {
          return res.status(400).json({ error: 'Every allowance needs a type' });
        }
      }
    }
    if (deductions !== undefined) {
      if (!Array.isArray(deductions)) return res.status(400).json({ error: 'Deductions must be a list' });
      for (const d of deductions) {
        const amount = toNum(d && d.amount);
        if (!Number.isFinite(amount) || amount < 0) {
          return res.status(400).json({ error: 'Every deduction needs an amount of zero or more' });
        }
        if (!d.reason || typeof d.reason !== 'string') {
          return res.status(400).json({ error: 'Every deduction needs a reason' });
        }
      }
    }

    // All changes happen together or not at all
    const updated = await prisma.$transaction(async (tx) => {
      if (allowances !== undefined) {
        await tx.payrollAllowance.deleteMany({ where: { payrollRecordId: recordId } });
        if (allowances.length > 0) {
          await tx.payrollAllowance.createMany({
            data: allowances.map(a => ({
              payrollRecordId: recordId,
              type: a.type,
              amount: round2(toNum(a.amount)),
              description: a.description
            }))
          });
        }
      }

      if (deductions !== undefined) {
        await tx.payrollDeduction.deleteMany({ where: { payrollRecordId: recordId } });
        if (deductions.length > 0) {
          await tx.payrollDeduction.createMany({
            data: deductions.map(d => ({
              payrollRecordId: recordId,
              amount: round2(toNum(d.amount)),
              reason: d.reason
            }))
          });
        }
      }

      if (newBase !== undefined) {
        await tx.payrollRecord.update({ where: { id: recordId }, data: { baseSalary: round2(newBase) } });
      }

      // Totals come from the stored rows, so fields left out of the request cannot zero them
      const result = await recomputeRecord(tx, recordId);
      await recomputeVoucher(tx, record.voucherId);
      return result;
    }, TX_OPTS);

    audit(req, 'PAYROLL_RECORD_UPDATE', 'PAYROLL', {
      recordId,
      voucherId: record.voucherId,
      staffId: record.staffId,
      before: { baseSalary: record.baseSalary, totalAllowances: record.totalAllowances, totalDeductions: record.totalDeductions, netPay: record.netPay },
      after: { baseSalary: updated.baseSalary, totalAllowances: updated.totalAllowances, totalDeductions: updated.totalDeductions, netPay: updated.netPay }
    });
    res.json(updated);
  } catch (error) {
    sendError(res, error);
  }
});

// Finalize Voucher
router.patch('/admin/vouchers/:id/finalize', authenticate, canManageHR, async (req, res) => {
  try {
    const voucherId = parseInt(req.params.id);

    const existing = await prisma.payrollVoucher.findUnique({
      where: { id: voucherId, schoolId: req.schoolId },
      include: { records: { include: { deductions: true } } }
    });
    if (!existing) return res.status(404).json({ error: 'Voucher not found' });
    if (existing.status === 'FINALIZED') return res.status(400).json({ error: 'This voucher is already finalized' });

    let loansAdvanced = 0;
    await prisma.$transaction(async (tx) => {
      // 1. Lock the voucher. Only one request can change DRAFT to FINALIZED, so a double click cannot run the steps below twice.
      const flipped = await tx.payrollVoucher.updateMany({
        where: { id: voucherId, schoolId: req.schoolId, status: 'DRAFT' },
        data: { status: 'FINALIZED' }
      });
      if (flipped.count === 0) throw new HttpError(400, 'This voucher is already finalized');

      // 2. Make sure the locked totals match the rows
      for (const record of existing.records) {
        await recomputeRecord(tx, record.id);
      }
      await recomputeVoucher(tx, voucherId);

      // 3. Process loan repayments. A repayment only counts for the staff member it belongs to.
      for (const record of existing.records) {
        for (const deduction of record.deductions) {
          const loanId = loanIdFromReason(deduction.reason);
          if (!loanId) continue;
          const loan = await tx.loanRequest.findUnique({ where: { id: loanId } });
          if (loan && loan.staffId === record.staffId && loan.status === 'APPROVED') {
            const newRepaid = loan.repaidMonths + 1;
            const newStatus = newRepaid >= loan.repaymentMonths ? 'COMPLETED' : 'APPROVED';
            await tx.loanRequest.update({
              where: { id: loan.id },
              data: { repaidMonths: newRepaid, status: newStatus }
            });
            loansAdvanced++;
          }
        }
      }
    }, TX_OPTS);

    const voucher = await prisma.payrollVoucher.findUnique({
      where: { id: voucherId, schoolId: req.schoolId },
      include: { records: { include: { deductions: true } } }
    });

    audit(req, 'PAYROLL_VOUCHER_FINALIZE', 'PAYROLL', {
      voucherId, month: voucher.month, year: voucher.year,
      totalGross: voucher.totalGross, totalNet: voucher.totalNet, totalDeductions: voucher.totalDeductions,
      loansAdvanced
    });
    res.json(voucher);
  } catch (error) {
    sendError(res, error);
  }
});

// Unlock/Revert Voucher to Draft
router.patch('/admin/vouchers/:id/unlock', authenticate, canManageHR, async (req, res) => {
  try {
    const voucherId = parseInt(req.params.id);

    const existing = await prisma.payrollVoucher.findUnique({
      where: { id: voucherId, schoolId: req.schoolId },
      include: { records: { include: { deductions: true } } }
    });
    if (!existing) return res.status(404).json({ error: 'Voucher not found' });
    if (existing.status !== 'FINALIZED') return res.status(400).json({ error: 'Only a finalized voucher can be unlocked' });

    let loansReverted = 0;
    await prisma.$transaction(async (tx) => {
      const flipped = await tx.payrollVoucher.updateMany({
        where: { id: voucherId, schoolId: req.schoolId, status: 'FINALIZED' },
        data: { status: 'DRAFT' }
      });
      if (flipped.count === 0) throw new HttpError(400, 'Only a finalized voucher can be unlocked');

      // Finalizing counted one repaid month per loan instalment. Take it back, so finalizing again does not count it twice.
      for (const record of existing.records) {
        for (const deduction of record.deductions) {
          const loanId = loanIdFromReason(deduction.reason);
          if (!loanId) continue;
          const loan = await tx.loanRequest.findUnique({ where: { id: loanId } });
          if (loan && loan.staffId === record.staffId && loan.repaidMonths > 0 &&
              (loan.status === 'APPROVED' || loan.status === 'COMPLETED')) {
            await tx.loanRequest.update({
              where: { id: loan.id },
              data: { repaidMonths: loan.repaidMonths - 1, status: 'APPROVED' }
            });
            loansReverted++;
          }
        }
      }
    }, TX_OPTS);

    const voucher = await prisma.payrollVoucher.findUnique({ where: { id: voucherId, schoolId: req.schoolId } });
    audit(req, 'PAYROLL_VOUCHER_UNLOCK', 'PAYROLL', {
      voucherId, month: existing.month, year: existing.year, loansReverted
    });
    res.json(voucher);
  } catch (error) {
    sendError(res, error);
  }
});

// Sync Voucher Records (Add missing staff)
router.post('/admin/vouchers/:id/sync', authenticate, canManageHR, async (req, res) => {
  try {
    const voucherId = parseInt(req.params.id);
    const voucher = await prisma.payrollVoucher.findUnique({
      where: { id: voucherId, schoolId: req.schoolId },
      include: { records: true }
    });

    if (!voucher) return res.status(404).json({ error: 'Voucher not found' });
    if (voucher.status === 'FINALIZED') return res.status(400).json({ error: 'Cannot sync finalized voucher' });

    const existingStaffIds = voucher.records.map(r => r.staffId);

    const allStaff = await prisma.user.findMany({
      where: {
        schoolId: req.schoolId,
        role: { notIn: ['parent', 'student', 'superadmin'] },
        id: { notIn: existingStaffIds }
      }
    });

    if (allStaff.length === 0) {
      return res.json({ message: 'Personnel list already synchronized', count: 0 });
    }

    const newRecords = [];
    await prisma.$transaction(async (tx) => {
      for (const s of allStaff) {
        // Same steps as a new voucher: salary, allowances, loan instalments, absence note and totals
        const record = await createRecordForStaff(tx, voucher, s);
        newRecords.push(record);
      }
      await recomputeVoucher(tx, voucher.id);
    }, TX_OPTS);

    audit(req, 'PAYROLL_VOUCHER_SYNC', 'PAYROLL', { voucherId, added: newRecords.length });
    res.json({ message: `Synchronized ${newRecords.length} new personnel records`, count: newRecords.length });
  } catch (error) {
    sendError(res, error);
  }
});

// Manage Requests (Loan, Leave, Material)
const REQUEST_STAFF = { select: { id: true, firstName: true, middleName: true, lastName: true, role: true } };
const NEWEST_FIRST = { createdAt: 'desc' };

// What the person deciding a loan needs to see: the instalment, the pay, and what is still being repaid
function loanMonthly(loan) {
  return round2(loan.amount / (loan.repaymentMonths || 1));
}
function loanStillRepaying(loan) {
  return loan.status === 'APPROVED' && loan.repaidMonths < loan.repaymentMonths;
}
function loanRemaining(loan) {
  return round2(loan.amount - Math.min(loan.repaidMonths, loan.repaymentMonths) * (loan.amount / (loan.repaymentMonths || 1)));
}

router.get('/admin/requests', authenticate, canManageHR, async (req, res) => {
  try {
    const [loans, leaves, materials, messages] = await Promise.all([
      prisma.loanRequest.findMany({
        where: { staff: { schoolId: req.schoolId } },
        include: { staff: REQUEST_STAFF },
        orderBy: NEWEST_FIRST
      }),
      prisma.leaveRequest.findMany({ where: { schoolId: req.schoolId }, include: { staff: REQUEST_STAFF }, orderBy: NEWEST_FIRST }),
      prisma.materialRequest.findMany({ where: { schoolId: req.schoolId }, include: { staff: REQUEST_STAFF }, orderBy: NEWEST_FIRST }),
      prisma.hRMessage.findMany({ where: { schoolId: req.schoolId }, include: { staff: REQUEST_STAFF }, orderBy: NEWEST_FIRST })
    ]);

    // Salary comes from the staff member's latest pay record (0 when they have none yet)
    const salaryOf = {};
    const waiting = loans.filter(l => l.status === 'PENDING');
    if (waiting.length > 0) {
      const records = await prisma.payrollRecord.findMany({
        where: { staffId: { in: [...new Set(waiting.map(l => l.staffId))] } },
        orderBy: { createdAt: 'desc' },
        select: { staffId: true, baseSalary: true }
      });
      records.forEach(rec => { if (salaryOf[rec.staffId] === undefined) salaryOf[rec.staffId] = rec.baseSalary; });
    }
    const loansOut = loans.map(l => {
      if (l.status !== 'PENDING') return l;
      const running = loans.filter(o => o.staffId === l.staffId && o.id !== l.id && loanStillRepaying(o));
      return {
        ...l,
        monthlyInstalment: loanMonthly(l),
        salary: salaryOf[l.staffId] || 0,
        runningLoans: running.length,
        runningMonthly: round2(running.reduce((sum, o) => sum + loanMonthly(o), 0)),
        runningBalance: round2(running.reduce((sum, o) => sum + loanRemaining(o), 0))
      };
    });
    res.json({ loans: loansOut, leaves, materials, messages });
  } catch (error) {
    sendError(res, error);
  }
});

// ---- Decisions on staff requests ----
// One request is decided once: only a request that is still waiting can be approved or rejected, nobody can
// decide their own request, and two people deciding at the same moment cannot both win.
async function decideRequest(req, res, cfg) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'Request number is not valid');
    const body = req.body || {};
    const status = typeof body.status === 'string' ? body.status.trim().toUpperCase() : '';
    if (!cfg.decisions.includes(status)) throw new HttpError(400, `Status must be one of: ${cfg.decisions.join(', ')}`);

    const rejectionReason = cfg.reasonField ? cleanText(body[cfg.reasonField], 'Reason', 500, status === 'REJECTED' && cfg.reasonField === 'rejectionReason') : null;

    const model = prisma[cfg.model];
    const current = await model.findFirst({ where: { id, ...cfg.scope(req) } });
    if (!current) throw new HttpError(404, 'Request not found');
    if (current.staffId === req.user.id) throw new HttpError(403, 'You cannot decide your own request. Ask another HR administrator.');
    if (!cfg.canMove(current.status, status)) {
      throw new HttpError(409, `This request is already ${String(current.status).toLowerCase()}`);
    }
    if (cfg.beforeDecide) await cfg.beforeDecide(current, status);

    const data = { status, processedById: req.user.id, processedAt: new Date(), ...cfg.extra(rejectionReason, body) };
    // The write only succeeds if the request is still in the state we just read
    const changed = await model.updateMany({ where: { id, status: current.status }, data });
    if (changed.count === 0) throw new HttpError(409, 'This request was just decided by someone else');

    const updated = await model.findUnique({ where: { id } });
    audit(req, cfg.action, 'HR_REQUEST', cfg.details(updated, status, rejectionReason));
    res.json(updated);
  } catch (error) {
    sendError(res, error);
  }
}

const fromPending = (from) => from === 'PENDING';

router.patch('/admin/loan-requests/:id', authenticate, canManageHR, (req, res) => decideRequest(req, res, {
  model: 'loanRequest',
  scope: (r) => ({ staff: { schoolId: r.schoolId } }),
  decisions: ['APPROVED', 'REJECTED'],
  canMove: fromPending,
  reasonField: 'rejectionReason',
  extra: (reason) => ({ rejectionReason: reason }),
  // Repayments come out of pay: refuse a loan that, with the loans already being repaid, takes more than the monthly salary
  beforeDecide: async (loan, status) => {
    if (status !== 'APPROVED') return;
    const latest = await prisma.payrollRecord.findFirst({ where: { staffId: loan.staffId }, orderBy: { createdAt: 'desc' }, select: { baseSalary: true } });
    const salary = latest ? latest.baseSalary : 0;
    if (!(salary > 0)) return; // no pay record yet, so there is nothing to compare with
    const running = await prisma.loanRequest.findMany({ where: { staffId: loan.staffId, status: 'APPROVED' } });
    const already = running.filter(loanStillRepaying).reduce((sum, o) => sum + loanMonthly(o), 0);
    const total = round2(already + loanMonthly(loan));
    if (total > salary) {
      const naira = (n) => `₦${Number(n).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
      throw new HttpError(409, `Approving this loan would take ${naira(total)} a month in loan repayments, which is more than the monthly salary of ${naira(salary)}. Reject it, or ask the staff member to apply for a longer repayment period.`);
    }
  },
  action: 'HR_LOAN_PROCESS',
  details: (u, status, reason) => ({ requestId: u.id, staffId: u.staffId, amount: u.amount, status, rejectionReason: reason })
}));

router.patch('/admin/leave-requests/:id', authenticate, canManageHR, (req, res) => decideRequest(req, res, {
  model: 'leaveRequest',
  scope: (r) => ({ schoolId: r.schoolId }),
  decisions: ['APPROVED', 'REJECTED'],
  canMove: fromPending,
  reasonField: 'rejectionReason',
  extra: (reason) => ({ rejectionReason: reason }),
  action: 'HR_LEAVE_PROCESS',
  details: (u, status, reason) => ({ requestId: u.id, staffId: u.staffId, status, rejectionReason: reason })
}));

router.patch('/admin/material-requests/:id', authenticate, canManageHR, (req, res) => decideRequest(req, res, {
  model: 'materialRequest',
  scope: (r) => ({ schoolId: r.schoolId }),
  decisions: ['APPROVED', 'REJECTED', 'DISBURSED'],
  canMove: (from, to) => from === 'PENDING' || (from === 'APPROVED' && to === 'DISBURSED'),
  reasonField: 'rejectionReason',
  extra: (reason) => ({ rejectionReason: reason }),
  action: 'HR_MATERIAL_PROCESS',
  details: (u, status, reason) => ({ requestId: u.id, staffId: u.staffId, status, rejectionReason: reason })
}));

router.patch('/admin/messages/:id', authenticate, canManageHR, (req, res) => decideRequest(req, res, {
  model: 'hRMessage',
  scope: (r) => ({ schoolId: r.schoolId }),
  decisions: ['RESPONDED', 'CLOSED'],
  canMove: (from) => from === 'PENDING' || from === 'RESPONDED',
  reasonField: null,
  extra: (reason, body) => ({ response: cleanText(body.response, 'Response', 3000, false) }),
  action: 'HR_MESSAGE_RESPOND',
  details: (u, status) => ({ messageId: u.id, staffId: u.staffId, status })
}));

module.exports = router;
