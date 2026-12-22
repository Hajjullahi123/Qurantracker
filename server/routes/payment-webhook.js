const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { settleOnlinePayment } = require('../utils/onlinePayments');

/**
 * @route   POST /api/payments/webhook/:provider/:schoolId
 * @desc    Called by Paystack / Flutterwave when a payment completes, so the fee is
 *          credited even if the parent never returns to the site.
 * @access  Public (no login). Nothing in the request body is trusted: we take only
 *          the reference from it, then ask the gateway directly (with the school's
 *          secret key) whether it really succeeded. A forged call can only trigger
 *          that check for a payment that already exists.
 *
 * Set this URL in the gateway dashboard:
 *   https://<your-school-domain>/api/payments/webhook/paystack/<schoolId>
 *   https://<your-school-domain>/api/payments/webhook/flutterwave/<schoolId>
 */
router.post('/:provider/:schoolId', async (req, res) => {
  const { provider } = req.params;
  const schoolId = parseInt(req.params.schoolId);

  // Always answer 200 quickly for anything we do not act on, so the gateway does not retry forever.
  const ok = () => res.status(200).json({ received: true });

  try {
    if (!['paystack', 'flutterwave'].includes(provider) || !schoolId) return ok();

    const body = req.body || {};
    const reference = provider === 'paystack' ? body.data?.reference : body.data?.tx_ref || body.txRef;
    if (!reference || typeof reference !== 'string') return ok();

    const payment = await prisma.onlinePayment.findFirst({
      where: { schoolId, provider, reference },
      select: { id: true, status: true }
    });
    if (!payment || payment.status === 'success') return ok();

    const result = await settleOnlinePayment(payment.id, { ipAddress: req.ip, source: 'webhook' });
    console.log(`[Webhook] ${provider} school ${schoolId} ref ${reference}: ${result.state}`);
    return ok();
  } catch (error) {
    console.error('Payment webhook error:', error.message);
    // 500 asks the gateway to retry later (e.g. a temporary gateway or database failure).
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
});

module.exports = router;
