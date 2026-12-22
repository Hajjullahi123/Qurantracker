const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { sendEmail } = require('../services/emailService');
const { limiter } = require('../utils/memoryLimiter');

/**
 * Inquiries from the public contact form (quote form and the quick message bubble).
 * Every inquiry is saved as a PlatformLead first (so it can never be lost to a mail problem), then emailed to
 * INQUIRY_EMAIL (falls back to EMAIL_USER). The visitor is told "sent" only if it was saved or emailed.
 */
const inquiryLimit = limiter({ windowMs: 60 * 60 * 1000, max: 6, message: 'Too many messages from this connection. Please try again later or call us.' });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clean = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

router.post('/', inquiryLimit, async (req, res) => {
  const b = req.body || {};

  // Hidden field that people never see: only bots fill it. They get a normal answer and nothing is sent.
  if (b.website) return res.json({ success: true });

  const kind = b.kind === 'quick' ? 'quick' : 'quote';
  const schoolName = clean(b.schoolName, 150);
  const fullName = clean(b.fullName, 120);
  const email = clean(b.email, 150);
  const phone = clean(b.phone, 40);
  const notes = clean(b.notes, 3000);
  const role = clean(b.role, 60);
  const bestTime = clean(b.bestTime, 40);
  const studentCount = clean(b.studentCount, 40);
  const services = Array.isArray(b.services) ? b.services.filter(s => typeof s === 'string').slice(0, 12).map(s => s.trim().slice(0, 80)) : [];

  if (!schoolName) return res.status(400).json({ error: 'Please enter your school name.' });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (kind === 'quote' && (!fullName || phone.replace(/\D/g, '').length < 7)) {
    return res.status(400).json({ error: 'Please enter your name and a valid phone number.' });
  }
  if (kind === 'quick' && !notes) return res.status(400).json({ error: 'Please type your question.' });

  // 1. Save the lead. A failure here is logged; the email below may still deliver it.
  let saved = false;
  try {
    await prisma.platformLead.create({
      data: {
        kind, schoolName, email,
        fullName: fullName || null, role: role || null, phone: phone || null, bestTime: bestTime || null,
        studentCount: studentCount || null, services: services.join(', ') || null, notes: notes || null
      }
    });
    saved = true;
  } catch (error) {
    console.error('[Inquiry] Could not save lead:', error.message);
  }

  const to = process.env.INQUIRY_EMAIL || process.env.EMAIL_USER;
  if (!to && !saved) {
    console.error('[Inquiry] No INQUIRY_EMAIL or EMAIL_USER set and the lead could not be saved', { schoolName, email });
    return res.status(503).json({ error: 'Messages cannot be delivered right now. Please contact us by phone or WhatsApp.' });
  }

  const rows = [
    ['School', schoolName], ['Name', fullName], ['Role', role], ['Email', email], ['Phone', phone],
    ['Best time to call', bestTime], ['Students', studentCount], ['Services', services.join(', ')], ['Notes', notes]
  ].filter(([, v]) => v);
  const html = `<div style="font-family:Arial,sans-serif;max-width:600px">
    <h2>${kind === 'quote' ? 'New quote request' : 'New quick message'}</h2>
    <table cellpadding="6" style="border-collapse:collapse;width:100%">${rows.map(([k, v]) =>
      `<tr><td style="font-weight:bold;vertical-align:top;border-bottom:1px solid #eee;width:150px">${esc(k)}</td><td style="border-bottom:1px solid #eee;white-space:pre-wrap">${esc(v)}</td></tr>`).join('')}</table>
    <p style="color:#666;font-size:12px">Reply to this person at ${esc(email)}.</p></div>`;

  // 2. Email the notification. If the lead is saved, a mail failure does not fail the visitor's request.
  if (!to) return res.json({ success: true });
  try {
    const result = await sendEmail(to, `${kind === 'quote' ? 'Quote request' : 'Message'}: ${schoolName}`, html);
    if (!result || !result.success) {
      console.error('[Inquiry] Email not delivered:', result && result.error);
      if (!saved) return res.status(502).json({ error: 'We could not send your message. Please contact us by phone or WhatsApp.' });
    }
    return res.json({ success: true });
  } catch (error) {
    console.error('[Inquiry] Error:', error.message);
    if (!saved) return res.status(500).json({ error: 'We could not send your message. Please try again.' });
    return res.json({ success: true });
  }
});

module.exports = router;
module.exports.resetLimits = () => inquiryLimit.reset();
