const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { logAction } = require('../utils/audit');
const WhatsAppService = require('../services/WhatsAppService');
const { trustedOrigin } = require('../utils/trustedOrigin');
const {
  REPEAT_DAYS,
  maskPhone,
  pickParentPhone,
  buildReminderMessage,
  recentlyRemindedIds
} = require('../utils/feeReminders');

const ROLES = ['admin', 'sub_admin', 'principal', 'accountant'];
// One request sends at most this many messages. The page sends bigger lists in several requests.
const MAX_PER_REQUEST = 40;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const delayMs = () => {
  const v = Number(process.env.FEE_REMINDER_DELAY_MS);
  return Number.isFinite(v) && v >= 0 ? v : 400; // small pause so the provider is not flooded
};

const fullName = s =>
  [s?.user?.firstName, s?.user?.lastName].filter(Boolean).join(' ') || s?.admissionNumber || 'Student';
const classLabel = s => (s?.classModel ? `${s.classModel.name} ${s.classModel.arm || ''}`.trim() : '');

async function recentLogs(schoolId, ids) {
  if (!ids.length) return new Map();
  const since = new Date(Date.now() - REPEAT_DAYS * 24 * 60 * 60 * 1000);
  const logs = await prisma.whatsAppLog.findMany({
    where: { schoolId, intent: 'fee_reminder', createdAt: { gte: since } },
    select: { message: true, createdAt: true, success: true }
  });
  return recentlyRemindedIds(logs);
}

const studentInclude = {
  user: { select: { firstName: true, lastName: true } },
  parent: { select: { phone: true } },
  classModel: { select: { name: true, arm: true } }
};

/**
 * GET /api/fee-reminders/debtors?termId=&academicSessionId=&classId=&minBalance=
 * Who owes money, whether a usable phone exists, and when they were last reminded.
 */
router.get('/debtors', authenticate, authorize(ROLES), async (req, res) => {
  try {
    const schoolId = parseInt(req.schoolId);
    const termId = parseInt(req.query.termId);
    const academicSessionId = parseInt(req.query.academicSessionId);
    if (!termId || !academicSessionId) {
      return res.status(400).json({ error: 'Term and session are required' });
    }
    const minBalance = Math.max(0, Number(req.query.minBalance) || 0);

    const where = {
      schoolId,
      termId,
      academicSessionId,
      isDeleted: false,
      balance: { gt: minBalance }
    };
    const studentWhere = { status: { in: ['active', 'ACTIVE'] }, isDeleted: false };
    // Section admins only see the classes assigned to them
    const allowed = Array.isArray(req.allowedClassIds) && req.allowedClassIds.length > 0 ? req.allowedClassIds : null;
    if (req.query.classId) {
      const wanted = parseInt(req.query.classId);
      studentWhere.classId = allowed && !allowed.includes(wanted) ? -1 : wanted;
    } else if (allowed) {
      studentWhere.classId = { in: allowed };
    }
    where.Student = studentWhere;

    const rows = await prisma.feeRecord.findMany({
      where,
      include: { Student: { include: studentInclude } },
      orderBy: { balance: 'desc' },
      take: 1000
    });

    const reminded = await recentLogs(schoolId, rows.map(r => r.id));

    const debtors = rows.map(r => {
      const phone = pickParentPhone(r.Student);
      const last = reminded.get(r.id);
      return {
        feeRecordId: r.id,
        studentId: r.studentId,
        name: fullName(r.Student),
        admissionNumber: r.Student?.admissionNumber || '',
        className: classLabel(r.Student),
        balance: r.balance,
        hasPhone: !!phone,
        phoneMasked: maskPhone(phone),
        lastReminderAt: last ? new Date(last).toISOString() : null,
        recentlyReminded: !!last
      };
    });

    res.json({
      repeatDays: REPEAT_DAYS,
      total: debtors.length,
      totalOwed: debtors.reduce((sum, d) => sum + (Number(d.balance) || 0), 0),
      debtors
    });
  } catch (error) {
    console.error('[Fee reminders] list error:', error);
    res.status(500).json({ error: 'Could not load fee balances' });
  }
});

/**
 * POST /api/fee-reminders/send
 * body: { feeRecordIds: number[], force?: boolean, origin?: string }
 * Sends one WhatsApp reminder per fee record. Skips records with no phone, no balance,
 * or a reminder within the last few days (unless force is true).
 * When the school has no WhatsApp bot set up, nothing is sent and the messages come back
 * so the page can open them in WhatsApp one by one.
 */
router.post('/send', authenticate, authorize(ROLES), async (req, res) => {
  try {
    const schoolId = parseInt(req.schoolId);
    const force = req.body.force === true;
    const ids = [...new Set((Array.isArray(req.body.feeRecordIds) ? req.body.feeRecordIds : [])
      .map(n => parseInt(n)).filter(n => Number.isInteger(n) && n > 0))];

    if (ids.length === 0) return res.status(400).json({ error: 'Choose at least one student' });
    if (ids.length > MAX_PER_REQUEST) {
      return res.status(400).json({ error: `Send at most ${MAX_PER_REQUEST} reminders per request` });
    }

    const school = await prisma.school.findUnique({ where: { id: schoolId } });
    if (!school) return res.status(404).json({ error: 'School not found' });

    // Only this school's records, never trust ids from the browser
    const records = await prisma.feeRecord.findMany({
      where: {
        id: { in: ids },
        schoolId,
        isDeleted: false,
        ...(Array.isArray(req.allowedClassIds) && req.allowedClassIds.length > 0
          ? { Student: { classId: { in: req.allowedClassIds } } }
          : {})
      },
      include: {
        Student: { include: studentInclude },
        Term: { select: { name: true } },
        AcademicSession: { select: { name: true } }
      }
    });
    const byId = new Map(records.map(r => [r.id, r]));

    // The login link is always the platform's own address, never one taken from the request
    const loginUrl = `${trustedOrigin(req.body.origin || req.headers.origin)}/login`;
    const reminded = force ? new Map() : await recentLogs(schoolId, ids);

    const botReady = !!(school.whatsappBotEnabled &&
      ((school.whatsappProvider === 'twilio' && school.twilioAccountSid && school.twilioAuthToken && school.whatsappPhoneNumber) ||
       (school.whatsappProvider === 'meta' && school.metaAccessToken && school.metaPhoneNumberId)));

    const service = botReady ? new WhatsAppService({
      whatsappProvider: school.whatsappProvider,
      twilioAccountSid: school.twilioAccountSid,
      twilioAuthToken: school.twilioAuthToken,
      whatsappPhoneNumber: school.whatsappPhoneNumber,
      metaAccessToken: school.metaAccessToken,
      metaPhoneNumberId: school.metaPhoneNumberId
    }) : null;

    const sent = [];
    const failed = [];
    const skipped = [];
    const manual = [];

    for (const id of ids) {
      const r = byId.get(id);
      if (!r) { skipped.push({ feeRecordId: id, reason: 'not_found' }); continue; }
      if (!(r.balance > 0)) { skipped.push({ feeRecordId: id, reason: 'no_balance' }); continue; }
      const phone = pickParentPhone(r.Student);
      if (!phone) { skipped.push({ feeRecordId: id, reason: 'no_phone' }); continue; }
      if (reminded.has(id)) { skipped.push({ feeRecordId: id, reason: 'recently_reminded' }); continue; }

      const text = buildReminderMessage({
        schoolName: school.name || 'the school',
        studentName: fullName(r.Student),
        className: classLabel(r.Student),
        termName: r.Term?.name,
        sessionName: r.AcademicSession?.name,
        balance: r.balance,
        loginUrl
      });

      if (!service) {
        manual.push({ feeRecordId: id, name: fullName(r.Student), phone, text });
        continue;
      }

      try {
        await service.send(phone, text);
        sent.push(id);
        await prisma.whatsAppLog.create({
          data: {
            schoolId,
            phoneNumber: phone,
            parentId: r.Student?.parentId || null,
            message: `Fee reminder (FeeRecord ID: ${id})`,
            response: 'SUCCESS',
            intent: 'fee_reminder',
            success: true
          }
        });
      } catch (err) {
        failed.push({ feeRecordId: id, reason: 'send_failed' });
        await prisma.whatsAppLog.create({
          data: {
            schoolId,
            phoneNumber: phone,
            parentId: r.Student?.parentId || null,
            message: `Fee reminder (FeeRecord ID: ${id})`,
            intent: 'fee_reminder',
            success: false,
            errorMessage: String(err?.message || 'Send failed').slice(0, 300)
          }
        }).catch(() => {});
      }
      await sleep(delayMs());
    }

    logAction({
      schoolId,
      userId: req.user.id,
      action: 'SEND_FEE_REMINDERS',
      resource: 'FEE_REMINDER',
      details: { requested: ids.length, sent: sent.length, failed: failed.length, skipped: skipped.length, force },
      ipAddress: req.ip
    });

    if (!service) {
      return res.json({ success: false, code: 'BOT_NOT_CONFIGURED', sent: [], failed: [], skipped, manual });
    }
    res.json({ success: true, sent, failed, skipped, manual: [] });
  } catch (error) {
    console.error('[Fee reminders] send error:', error);
    res.status(500).json({ error: 'Could not send reminders' });
  }
});

module.exports = router;
