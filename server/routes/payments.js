const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { familyScope } = require('../utils/access');
const { settleOnlinePayment, httpsJson } = require('../utils/onlinePayments');

const MAX_ONLINE_AMOUNT = 50000000; // hard ceiling per transaction, as a sanity limit

// Cache school logo base URL helper
const getLogoUrl = (school, logoPath) => {
  if (!logoPath) return null;
  if (logoPath.startsWith('http')) return logoPath;
  const baseUrl = process.env.BASE_URL || '';
  return `${baseUrl}${logoPath}`;
};

// The gateway sends the parent back to callbackUrl after paying. Only allow
// the site the request came from, so the link cannot be pointed at another site.
const isAllowedCallback = (req, callbackUrl) => {
  if (!callbackUrl) return true;
  try {
    const target = new URL(callbackUrl);
    if (!['https:', 'http:'].includes(target.protocol)) return false;
    const origin = req.get('origin');
    if (origin) return target.origin === origin;
    return target.hostname === req.hostname;
  } catch (e) {
    return false;
  }
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * @route   POST /api/payments/initialize
 * @desc    Initialize a payment (Unified: Paystack or Flutterwave)
 * @access  Authenticated. Students/parents: own children only. Staff: any student in the school.
 */
router.post('/initialize', authenticate, async (req, res) => {
  const { email, amount, studentId, feeRecordId, callbackUrl, provider = 'paystack' } = req.body;

  if (!email || amount === undefined || !studentId || !feeRecordId) {
    return res.status(400).json({ error: 'Missing required payment details' });
  }
  if (!['paystack', 'flutterwave'].includes(provider)) {
    return res.status(400).json({ error: 'Unsupported payment provider' });
  }
  if (!EMAIL_RE.test(String(email))) {
    return res.status(400).json({ error: 'A valid email address is required' });
  }

  const amountNum = Number(amount);
  if (!Number.isFinite(amountNum) || amountNum <= 0 || amountNum > MAX_ONLINE_AMOUNT) {
    return res.status(400).json({ error: 'Enter a valid payment amount' });
  }
  const payAmount = Math.round(amountNum * 100) / 100;

  const sId = parseInt(studentId);
  const frId = parseInt(feeRecordId);
  if (!sId || !frId) return res.status(400).json({ error: 'Invalid student or fee record' });

  if (!isAllowedCallback(req, callbackUrl)) {
    return res.status(400).json({ error: 'Invalid callback address' });
  }

  try {
    // The caller must be allowed to see this student (own record / own child, or staff).
    const student = await prisma.student.findFirst({
      where: { id: sId, schoolId: req.schoolId, ...familyScope(req.user) },
      select: { id: true }
    });
    if (!student) return res.status(403).json({ error: 'You can only pay fees for your own children.' });

    // The fee record must belong to that student and school, and still owe money.
    const feeRecord = await prisma.feeRecord.findFirst({
      where: { id: frId, studentId: sId, schoolId: req.schoolId },
      select: { id: true, balance: true }
    });
    if (!feeRecord) return res.status(404).json({ error: 'Fee record not found for this student' });
    if (!(feeRecord.balance > 0)) return res.status(400).json({ error: 'There is no outstanding balance on this fee record' });
    if (payAmount > feeRecord.balance + 0.005) {
      return res.status(400).json({ error: `The amount is more than the outstanding balance (${feeRecord.balance}).` });
    }

    const school = await prisma.school.findUnique({ where: { id: req.schoolId } });
    if (!school) return res.status(404).json({ error: 'School not found' });
    if (school.enableOnlinePayment === false) return res.status(400).json({ error: 'Online payment is not enabled for this school' });

    const reference = `PAY-${Date.now()}-${Math.floor(Math.random() * 1000000)}`;

    let authorizationUrl;

    if (provider === 'paystack') {
      if (!school.paystackSecretKey) return res.status(400).json({ error: 'Paystack is not configured' });

      const response = await httpsJson(
        {
          hostname: 'api.paystack.co',
          port: 443,
          path: '/transaction/initialize',
          method: 'POST',
          headers: { Authorization: `Bearer ${school.paystackSecretKey}`, 'Content-Type': 'application/json' }
        },
        JSON.stringify({
          email,
          amount: Math.round(payAmount * 100),
          reference,
          callback_url: callbackUrl,
          metadata: { studentId: sId, feeRecordId: frId }
        })
      );
      if (!response.status) return res.status(400).json({ error: response.message || 'Paystack could not start the payment' });
      authorizationUrl = response.data.authorization_url;
    } else {
      if (!school.flutterwaveSecretKey) return res.status(400).json({ error: 'Flutterwave is not configured' });

      const response = await httpsJson(
        {
          hostname: 'api.flutterwave.com',
          port: 443,
          path: '/v3/payments',
          method: 'POST',
          headers: { Authorization: `Bearer ${school.flutterwaveSecretKey}`, 'Content-Type': 'application/json' }
        },
        JSON.stringify({
          tx_ref: reference,
          amount: payAmount,
          currency: 'NGN',
          redirect_url: callbackUrl,
          customer: { email, name: String(email).split('@')[0] },
          meta: { studentId: sId, feeRecordId: frId },
          customizations: {
            title: school.name || 'School Fee Payment',
            logo: getLogoUrl(school, school.logoUrl)
          }
        })
      );
      if (response.status !== 'success') return res.status(400).json({ error: response.message || 'Flutterwave could not start the payment' });
      authorizationUrl = response.data.link;
    }

    await prisma.onlinePayment.create({
      data: {
        schoolId: req.schoolId,
        feeRecordId: frId,
        studentId: sId,
        amount: payAmount,
        provider,
        reference,
        status: 'pending'
      }
    });

    res.json({ success: true, authorization_url: authorizationUrl, reference });
  } catch (error) {
    console.error('Payment initialization error:', error);
    res.status(500).json({ error: 'Could not start the payment. Please try again.' });
  }
});

/**
 * @route   GET /api/payments/verify/:reference
 * @desc    Verify a payment and credit it (idempotent: safe to call repeatedly or concurrently)
 * @access  Authenticated. Students/parents: their own children's payments only.
 */
router.get('/verify/:reference', authenticate, async (req, res) => {
  const { reference } = req.params;

  try {
    const payment = await prisma.onlinePayment.findFirst({
      where: { reference, schoolId: parseInt(req.schoolId) },
      select: { id: true, studentId: true }
    });
    if (!payment) return res.status(404).json({ error: 'Payment record not found' });

    const allowed = await prisma.student.findFirst({
      where: { id: payment.studentId, schoolId: req.schoolId, ...familyScope(req.user) },
      select: { id: true }
    });
    if (!allowed) return res.status(403).json({ error: 'Access Denied' });

    const result = await settleOnlinePayment(payment.id, { userId: req.user.id, ipAddress: req.ip, source: 'verify' });

    if (result.state === 'success' || result.state === 'already') {
      return res.json({ success: true, message: result.message });
    }
    return res.status(400).json({ error: result.message, status: result.state });
  } catch (error) {
    console.error('Verification error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * @route   GET /api/payments/history
 * @desc    Get payment history for the school
 * @access  Admin only
 */
router.get('/history', authenticate, authorize(['admin']), async (req, res) => {
  try {
    const payments = await prisma.onlinePayment.findMany({
      where: { schoolId: parseInt(req.schoolId) },
      include: {
        Student: {
          select: {
            id: true,
            admissionNumber: true,
            middleName: true,
            user: {
              select: { firstName: true, lastName: true }
            }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    // Keep the lowercase `student` key the screens expect.
    res.json(payments.map(p => ({ ...p, student: p.Student })));
  } catch (error) {
    console.error('Error fetching payment history:', error);
    res.status(500).json({ error: 'Failed to fetch payment history' });
  }
});

module.exports = router;
