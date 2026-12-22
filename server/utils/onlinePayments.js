/**
 * Online payment settlement (Paystack / Flutterwave).
 *
 * One function, settleOnlinePayment(), is the only place an online payment is
 * turned into a FeePayment. It is called by:
 *   - GET  /api/payments/verify/:reference        (parent returns to the site)
 *   - POST /api/payments/webhook/:provider/:schoolId  (gateway tells us directly)
 *
 * Safety rules:
 *   1. The provider is always asked directly (server-to-server, with the school's
 *      secret key). Nothing in an incoming request body is trusted.
 *   2. A payment is credited exactly once: the pending -> success change is an
 *      atomic claim (updateMany ... where status != 'success'). Two concurrent
 *      calls cannot both credit.
 *   3. The amount the gateway reports as paid must cover the amount we recorded.
 *   4. Balances are recalculated with the same chain logic as manual payments
 *      (arrears carried forward, later terms updated, exam clearance set).
 */
const https = require('https');
const prisma = require('../db');
const { recalculateStudentFeeChain } = require('./feeCalculations');
const { logAction } = require('./audit');

const REQUEST_TIMEOUT_MS = 15000;

const httpsJson = (options, body) =>
  new Promise((resolve, reject) => {
    const req = https.request(options, res => {
      let data = '';
      res.on('data', c => (data += c));
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error('Gateway returned an unreadable response'));
        }
      });
    });
    req.setTimeout(REQUEST_TIMEOUT_MS, () => req.destroy(new Error('Gateway request timed out')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });

/**
 * Ask the gateway what happened to this reference.
 * @returns {{ outcome: 'success'|'failed'|'pending', paidAmount: number|null, data: object|null }}
 */
const fetchProviderStatus = async (payment, school) => {
  if (payment.provider === 'paystack') {
    if (!school.paystackSecretKey) throw new Error('Paystack is not configured');
    const res = await httpsJson({
      hostname: 'api.paystack.co',
      port: 443,
      path: `/transaction/verify/${encodeURIComponent(payment.reference)}`,
      method: 'GET',
      headers: { Authorization: `Bearer ${school.paystackSecretKey}` }
    });
    const status = res && res.data && res.data.status;
    if (res && res.status && status === 'success') {
      return { outcome: 'success', paidAmount: Number(res.data.amount) / 100, data: res.data };
    }
    if (['failed', 'abandoned', 'reversed'].includes(status)) return { outcome: 'failed', paidAmount: null, data: res.data || null };
    return { outcome: 'pending', paidAmount: null, data: (res && res.data) || null };
  }

  if (payment.provider === 'flutterwave') {
    if (!school.flutterwaveSecretKey) throw new Error('Flutterwave is not configured');
    const res = await httpsJson({
      hostname: 'api.flutterwave.com',
      port: 443,
      path: `/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(payment.reference)}`,
      method: 'GET',
      headers: { Authorization: `Bearer ${school.flutterwaveSecretKey}` }
    });
    const status = res && res.data && res.data.status;
    if (res && res.status === 'success' && status === 'successful') {
      return { outcome: 'success', paidAmount: Number(res.data.amount), data: res.data };
    }
    if (status === 'failed') return { outcome: 'failed', paidAmount: null, data: res.data || null };
    return { outcome: 'pending', paidAmount: null, data: (res && res.data) || null };
  }

  throw new Error(`Unknown payment provider: ${payment.provider}`);
};

/** The FeePayment needs a recordedBy user. Online payments are attributed to the school's first admin. */
const pickRecorder = async (tx, schoolId) => {
  const admin = await tx.user.findFirst({ where: { schoolId, role: 'admin' }, orderBy: { id: 'asc' }, select: { id: true } });
  if (admin) return admin.id;
  const anyUser = await tx.user.findFirst({ where: { schoolId }, orderBy: { id: 'asc' }, select: { id: true } });
  return anyUser ? anyUser.id : null;
};

const studentDisplayName = s =>
  s.user
    ? [s.user.firstName, s.user.lastName, s.middleName].filter(Boolean).join(' ')
    : s.name || s.admissionNumber || 'Student';

const notifyParent = async ({ payment, school, reference }) => {
  try {
    const student = await prisma.student.findUnique({
      where: { id: payment.studentId },
      include: { user: true, parent: { include: { user: true } }, classModel: true }
    });
    const record = await prisma.feeRecord.findFirst({
      where: { id: payment.feeRecordId },
      include: { Term: true, AcademicSession: true }
    });
    if (!student || !record) return;

    const balance = record.balance;
    const studentName = studentDisplayName(student);

    if (student.parent?.user?.email) {
      const { sendPaymentConfirmation } = require('../services/emailService');
      sendPaymentConfirmation({
        parentEmail: student.parent.user.email,
        studentName,
        amount: payment.amount,
        paymentMethod: `Online (${payment.provider})`,
        date: new Date(),
        receiptNumber: reference,
        balance,
        termName: record.Term?.name || 'Current Term',
        sessionName: record.AcademicSession?.name || 'Current Session',
        schoolName: school.name || 'School Management System',
        className: student.classModel?.name || 'N/A'
      }).catch(err => console.error('Payment email error:', err));
    }

    if (student.parent?.phone) {
      const { sendPaymentSMS } = require('../services/smsService');
      sendPaymentSMS({
        phone: student.parent.phone,
        studentName,
        amount: payment.amount,
        balance,
        schoolName: school.name || 'School Management System',
        schoolId: payment.schoolId || school.id
      }).catch(e => console.error('Payment SMS error:', e));
    }
  } catch (e) {
    console.error('Payment notification error:', e);
  }
};

/**
 * @param {number} onlinePaymentId
 * @param {{ userId?: number, ipAddress?: string, source?: string }} [ctx]
 * @returns {Promise<{ state: 'success'|'already'|'pending'|'failed'|'review', message: string }>}
 */
const settleOnlinePayment = async (onlinePaymentId, ctx = {}) => {
  const payment = await prisma.onlinePayment.findUnique({ where: { id: onlinePaymentId } });
  if (!payment) return { state: 'failed', message: 'Payment record not found' };
  if (payment.status === 'success') return { state: 'already', message: 'Payment already verified' };

  const school = await prisma.school.findUnique({ where: { id: payment.schoolId } });
  if (!school) return { state: 'failed', message: 'School not found' };

  const result = await fetchProviderStatus(payment, school);

  if (result.outcome === 'pending') {
    return { state: 'pending', message: 'The payment has not been completed yet. If you were charged, it will be credited automatically.' };
  }

  if (result.outcome === 'failed') {
    await prisma.onlinePayment.updateMany({
      where: { id: payment.id, status: { not: 'success' } },
      data: { status: 'failed', providerResponse: JSON.stringify(result.data) }
    });
    return { state: 'failed', message: 'The payment gateway reports that this transaction did not succeed.' };
  }

  // outcome === 'success': the gateway must report at least the amount we recorded.
  if (!Number.isFinite(result.paidAmount) || result.paidAmount + 0.01 < payment.amount) {
    await prisma.onlinePayment.updateMany({
      where: { id: payment.id, status: { not: 'success' } },
      data: { status: 'review', providerResponse: JSON.stringify(result.data) }
    });
    logAction({
      schoolId: payment.schoolId,
      userId: ctx.userId,
      action: 'REVIEW',
      resource: 'ONLINE_PAYMENT',
      details: { reference: payment.reference, recorded: payment.amount, gatewayPaid: result.paidAmount },
      ipAddress: ctx.ipAddress
    });
    return { state: 'review', message: 'The amount paid does not match this payment. Please contact the school office with your reference.' };
  }

  const outcome = await prisma.$transaction(async tx => {
    // Atomic claim: only one caller can move this row to 'success'.
    const claim = await tx.onlinePayment.updateMany({
      where: { id: payment.id, status: { not: 'success' } },
      data: { status: 'success', paidAt: new Date(), providerResponse: JSON.stringify(result.data) }
    });
    if (claim.count === 0) return 'already';

    const record = await tx.feeRecord.findFirst({
      where: { id: payment.feeRecordId, schoolId: payment.schoolId, studentId: payment.studentId }
    });
    const recorder = await pickRecorder(tx, payment.schoolId);

    if (!record || !recorder) {
      // Money was taken but we cannot credit it safely: keep it visible for staff.
      await tx.onlinePayment.update({ where: { id: payment.id }, data: { status: 'review' } });
      return 'review';
    }

    await tx.feeRecord.update({
      where: { id: record.id },
      data: { paidAmount: record.paidAmount + payment.amount }
    });

    await tx.feePayment.create({
      data: {
        schoolId: payment.schoolId,
        feeRecordId: record.id,
        amount: payment.amount,
        paymentMethod: 'online',
        reference: payment.reference,
        notes: `Online payment via ${payment.provider}`,
        recordedBy: recorder
      }
    });

    // Same logic as manual payments: recompute arrears, balances and exam clearance for every term.
    await recalculateStudentFeeChain(payment.schoolId, payment.studentId, tx);
    return 'success';
  });

  if (outcome === 'already') return { state: 'already', message: 'Payment already verified' };

  if (outcome === 'review') {
    logAction({
      schoolId: payment.schoolId,
      userId: ctx.userId,
      action: 'REVIEW',
      resource: 'ONLINE_PAYMENT',
      details: { reference: payment.reference, reason: 'Fee record or recorder not found' },
      ipAddress: ctx.ipAddress
    });
    return { state: 'review', message: 'Payment received but needs staff review. Please contact the school office with your reference.' };
  }

  await notifyParent({ payment, school, reference: payment.reference });
  logAction({
    schoolId: payment.schoolId,
    userId: ctx.userId,
    action: 'VERIFY',
    resource: 'ONLINE_PAYMENT',
    details: { reference: payment.reference, amount: payment.amount, status: 'SUCCESS', source: ctx.source || 'verify' },
    ipAddress: ctx.ipAddress
  });
  return { state: 'success', message: 'Payment verified successfully' };
};

module.exports = { settleOnlinePayment, httpsJson };
