const express = require('express');
// Two routers: publicRouter (no login: parents and applicants) and router (staff, mounted behind login)
const router = express.Router();
const publicRouter = express.Router();
const prisma = require('../db');
const https = require('https');
const crypto = require('crypto');
const path = require('path');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const { uploadFile } = require('../services/storageService');
const { sendEmail } = require('../services/emailService');
const WhatsAppService = require('../services/WhatsAppService');
const { authenticate, authorize } = require('../middleware/auth');
const { generateAdmissionNumber, getUniqueAdmissionNumber } = require('../utils/studentUtils');
const { createOrUpdateFeeRecordWithOpening } = require('../utils/feeCalculations');
const { logAction } = require('../utils/audit');
const { limiter } = require('../utils/memoryLimiter');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 } // 5MB max
});

// Helper: send multi-channel notifications
const sendAdmissionsNotification = async (school, app, type = 'payment_confirmed') => {
  const whatsappConfig = {
    whatsappProvider: school.whatsappProvider,
    twilioAccountSid: school.twilioAccountSid,
    twilioAuthToken: school.twilioAuthToken,
    whatsappPhoneNumber: school.whatsappPhoneNumber,
    metaAccessToken: school.metaAccessToken,
    metaPhoneNumberId: school.metaPhoneNumberId
  };

  const candidateName = `${app.candidateFirstName} ${app.candidateLastName}`;
  
  let subject = '';
  let emailHtml = '';
  let smsMessage = '';
  let whatsappMessage = '';

  if (type === 'payment_confirmed') {
    subject = `Admission Application Form Purchased - ${school.name}`;
    
    smsMessage = `Hello ${app.parentName}, payment for ${candidateName}'s admission form was successful. Use Application Code: ${app.applicationCode} to fill the form at ${process.env.CLIENT_URL || 'http://localhost:5173'}/${school.slug}/admissions.`;
    
    whatsappMessage = `Hello *${app.parentName}*,\n\nYour payment for *${candidateName}*'s admission form has been received successfully.\n\n🔑 *Application Code*: \`${app.applicationCode}\`\n\nPlease visit the portal to complete the detailed application form.\n\nThank you,\n*${school.name}*`;

    emailHtml = `
      <div style="font-family: sans-serif; padding: 20px; color: #333;">
        <h2 style="color: #1e40af;">Admission Form Payment Confirmed</h2>
        <p>Hello <strong>${app.parentName}</strong>,</p>
        <p>Thank you for purchasing the admission application form for <strong>${candidateName}</strong>.</p>
        <div style="background-color: #f3f4f6; padding: 15px; border-radius: 8px; margin: 20px 0;">
          <p style="margin: 0; font-size: 16px;">🔑 Your Unique Application Code: <strong style="font-size: 18px; color: #1e40af;">${app.applicationCode}</strong></p>
        </div>
        <p>Please use this code to access, fill out, and submit the complete application form on our school website.</p>
        <p>If you paid offline, please note that it might take up to 24 hours for the administration to verify and unlock your form code.</p>
        <br/>
        <p>Best regards,</p>
        <p><strong>${school.name}</strong></p>
      </div>
    `;
  } else if (type === 'admitted') {
    subject = `Congratulations! Admission Offer - ${school.name}`;
    
    smsMessage = `Congratulations ${app.parentName}! ${candidateName} has been offered admission to ${school.name}. Please check your email or login to the portal for details.`;
    
    whatsappMessage = `Congratulations *${app.parentName}*! 🎉\n\nWe are pleased to inform you that *${candidateName}* has been offered admission to *${school.name}* for the class *${app.gradeLevel}*.\n\nPlease check your email for the official offer letter and next steps.\n\nBest regards,\n*${school.name}*`;

    emailHtml = `
      <div style="font-family: sans-serif; padding: 20px; color: #333;">
        <h2 style="color: #16a34a;">Congratulations! Admission Offered</h2>
        <p>Hello <strong>${app.parentName}</strong>,</p>
        <p>We are absolutely thrilled to inform you that <strong>${candidateName}</strong> has been offered admission into <strong>${app.gradeLevel}</strong> at <strong>${school.name}</strong>.</p>
        <p>Our admissions committee was highly impressed by your application, and we believe your child will make an outstanding addition to our school family.</p>
        <div style="background-color: #f0fdf4; border-left: 4px solid #16a34a; padding: 15px; margin: 20px 0;">
          <p style="margin: 0;"><strong>Next Steps:</strong></p>
          <p style="margin: 5px 0 0 0;">An administrative staff member will reach out to you shortly with details regarding fee payments, uniform collection, and the resumption date.</p>
        </div>
        <br/>
        <p>Warmest regards,</p>
        <p><strong>${school.name} Admissions Desk</strong></p>
      </div>
    `;
  }

  // 1. Send Email
  // A failed message must never undo the payment or the admission it reports
  if (app.parentEmail) {
    try {
      await sendEmail(app.parentEmail, subject, emailHtml);
    } catch (e) {
      console.error('[Admissions-Email] Failed to send email:', e.message);
    }
  }

  // 2. Send SMS (if SMS is enabled)
  if (school.enableSMS && school.smsUsername && school.smsApiKey && app.parentPhone) {
    try {
      const AfricasTalking = require('africastalking');
      const at = AfricasTalking({ apiKey: school.smsApiKey, username: school.smsUsername });
      await at.SMS.send({
        to: [app.parentPhone],
        message: smsMessage,
        from: school.smsSenderId || undefined
      });
      console.log(`[Admissions-SMS] Notification sent to ${app.parentPhone}`);
    } catch (e) {
      console.error('[Admissions-SMS] Failed to send SMS:', e.message);
    }
  }

  // 3. Send WhatsApp (if WhatsApp bot is enabled)
  if (school.whatsappBotEnabled && app.parentPhone) {
    try {
      const whatsapp = new WhatsAppService(whatsappConfig);
      await whatsapp.send(app.parentPhone, WhatsAppService.formatMessage(whatsappMessage));
      console.log(`[Admissions-WhatsApp] Notification sent to ${app.parentPhone}`);
    } catch (e) {
      console.error('[Admissions-WhatsApp] Failed to send WhatsApp:', e.message);
    }
  }
};

// Application codes: 8 characters from an alphabet without look-alikes (no 0/O, 1/I), drawn with a secure generator.
// Older codes (ADM-YYYY-12345) stay valid: they are only ever looked up, never regenerated.
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomChars = (n) => Array.from({ length: n }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');
const generateAppCode = () => `ADM-${new Date().getFullYear()}-${randomChars(8)}`;
const generatePaymentReference = () => `ADM-PAY-${Date.now()}-${randomChars(10)}`;

// Limits for the public pages: general use, wrong codes (guessing), and new applications
const publicLimit = limiter({ windowMs: 15 * 60 * 1000, max: 300, message: 'Too many requests. Please try again in a few minutes.' });
const wrongCodeLimit = limiter({ windowMs: 15 * 60 * 1000, max: 15, countWhen: (status) => status === 404, message: 'Too many wrong codes. Please wait a few minutes and try again.' });
const newApplicationLimit = limiter({ windowMs: 60 * 60 * 1000, max: 10, message: 'Too many applications from this connection. Please try again later.' });
const codeGuard = [publicLimit, wrongCodeLimit];

const cleanCode = (raw) => {
  const code = String(raw || '').trim();
  return code.length >= 6 && code.length <= 40 && /^[A-Za-z0-9-]+$/.test(code) ? code : null;
};
const digitsOf = (value) => String(value || '').replace(/\D/g, '');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Checks the applicant's details. requireAll: every required field must be present (new application or submit).
// Returns { error } or { data } holding only fields that were sent, trimmed.
const APPLICANT_TEXT = {
  parentName: 120, parentAddress: 300, candidateFirstName: 80, candidateLastName: 80,
  candidateMiddleName: 80, gradeLevel: 100, previousSchool: 150
};
const checkApplicant = (body, { requireAll } = {}) => {
  const b = body && typeof body === 'object' ? body : {};
  const data = {};
  const labels = {
    parentName: 'Parent name', parentAddress: 'Address', candidateFirstName: 'Candidate first name',
    candidateLastName: 'Candidate last name', candidateMiddleName: 'Middle name', gradeLevel: 'Grade level', previousSchool: 'Previous school'
  };
  for (const [field, max] of Object.entries(APPLICANT_TEXT)) {
    if (b[field] === undefined || b[field] === null) continue;
    if (typeof b[field] !== 'string') return { error: `${labels[field]} is not valid` };
    const value = b[field].trim();
    if (value.length > max) return { error: `${labels[field]} is too long` };
    data[field] = value;
  }
  if (b.parentEmail !== undefined && b.parentEmail !== null) {
    const email = typeof b.parentEmail === 'string' ? b.parentEmail.trim() : '';
    if (!EMAIL_RE.test(email) || email.length > 120) return { error: 'Please enter a valid email address' };
    data.parentEmail = email;
  }
  if (b.parentPhone !== undefined && b.parentPhone !== null) {
    const phone = typeof b.parentPhone === 'string' ? b.parentPhone.trim() : '';
    const digits = digitsOf(phone);
    if (!/^[0-9+()\s-]+$/.test(phone) || digits.length < 7 || digits.length > 15) return { error: 'Please enter a valid phone number' };
    data.parentPhone = phone;
  }
  if (b.gender !== undefined && b.gender !== null) {
    const gender = String(b.gender).trim().toLowerCase();
    if (!['male', 'female'].includes(gender)) return { error: 'Gender must be male or female' };
    data.gender = gender;
  }
  if (b.dateOfBirth !== undefined && b.dateOfBirth !== null && b.dateOfBirth !== '') {
    const dob = new Date(b.dateOfBirth);
    if (Number.isNaN(dob.getTime()) || dob > new Date() || dob.getFullYear() < 1980) return { error: 'Please enter a valid date of birth' };
    data.dateOfBirth = dob;
  }
  if (requireAll) {
    const missing = ['parentName', 'parentEmail', 'parentPhone', 'candidateFirstName', 'candidateLastName', 'gradeLevel'].filter(f => !data[f]);
    if (missing.length) return { error: 'Missing required field details' };
  }
  return { data };
};

// Creates an application, drawing a new code if the first one is already taken
const createApplication = async (data) => {
  for (let attempt = 0; attempt < 5; attempt++) {
    const applicationCode = generateAppCode();
    try {
      const created = await prisma.admissionApplication.create({ data: { ...data, applicationCode } });
      return created;
    } catch (e) {
      const target = e && e.meta && e.meta.target ? String(e.meta.target) : '';
      if (!(e && e.code === 'P2002' && target.includes('applicationCode'))) throw e;
    }
  }
  throw new Error('Could not create a unique application code');
};

// Talks to Paystack or Flutterwave; resolves with the parsed reply, rejects on network error or timeout
const gatewayCall = (options, body) => new Promise((resolve, reject) => {
  const request = https.request({ port: 443, ...options }, (response) => {
    let raw = '';
    response.on('data', chunk => { raw += chunk; });
    response.on('end', () => {
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error('Unreadable reply from the payment provider')); }
    });
  });
  request.setTimeout(15000, () => request.destroy(new Error('The payment provider did not answer in time')));
  request.on('error', reject);
  if (body) request.write(body);
  request.end();
});

// Where the gateway sends the parent back to: the configured site address, else the address the page was opened from
const clientBase = (req) => {
  const configured = String(process.env.CLIENT_URL || '').replace(/\/+$/, '');
  if (configured) return configured;
  try {
    const origin = new URL(req.headers.origin);
    if (['http:', 'https:'].includes(origin.protocol)) return origin.origin;
  } catch (e) { /* no usable Origin header */ }
  return 'http://localhost:5173';
};

// What a parent or applicant may see: the application without internal fields
const publicApplication = (application) => {
  const { examAnswers, paymentReference, ...safe } = application;
  return safe;
};

// Uploads: only pictures and PDFs, and the file must really be one (name, declared type and first bytes all agree)
const IMAGE_TYPES = { 'image/jpeg': ['.jpg', '.jpeg'], 'image/png': ['.png'], 'image/webp': ['.webp'] };
const DOCUMENT_TYPES = { ...IMAGE_TYPES, 'application/pdf': ['.pdf'] };
const startsWith = (buffer, bytes, offset = 0) => buffer && buffer.length >= offset + bytes.length && bytes.every((b, i) => buffer[offset + i] === b);
const looksLikeFile = (file) => {
  const b = file.buffer;
  switch (file.mimetype) {
    case 'image/jpeg': return startsWith(b, [0xFF, 0xD8, 0xFF]);
    case 'image/png': return startsWith(b, [0x89, 0x50, 0x4E, 0x47]);
    case 'image/webp': return startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8);
    case 'application/pdf': return startsWith(b, [0x25, 0x50, 0x44, 0x46]);
    default: return false;
  }
};
const fileAllowed = (file, allowed) => {
  const extensions = allowed[file.mimetype];
  return Boolean(extensions) && extensions.includes(path.extname(file.originalname || '').toLowerCase()) && looksLikeFile(file);
};
// Turns upload errors (file too big, unexpected field) into a plain 400 instead of a server error
const acceptUpload = (middleware) => (req, res, next) => middleware(req, res, (err) => {
  if (!err) return next();
  const tooBig = err.code === 'LIMIT_FILE_SIZE';
  res.status(400).json({ error: tooBig ? 'The file is larger than 5MB.' : 'The upload could not be read.' });
});

/**
 * @route   GET /api/admissions/public/check
 * @desc    Public checker for candidates to check their admission status and interview date
 */
publicRouter.get('/public/check', codeGuard, async (req, res) => {
  const code = cleanCode(req.query.code);

  if (!req.query.code) {
    return res.status(400).json({ error: 'Application token/code is required' });
  }
  if (!code) {
    return res.status(404).json({ error: 'No application found with this token.' });
  }

  try {
    const application = await prisma.admissionApplication.findUnique({
      where: { applicationCode: code },
      select: {
        applicationCode: true,
        candidateFirstName: true,
        candidateLastName: true,
        gradeLevel: true,
        status: true,
        interviewDate: true,
        interviewVenue: true,
        examinationDate: true,
        examVenue: true,
        batchName: true,
        examScore: true,
        examTotalMarks: true,
        examCorrectAnswers: true,
        examTotalQuestions: true,
        examPassed: true,
        examSubmittedAt: true,
        adminRemarks: true,
        paymentStatus: true
      }
    });

    if (!application) {
      return res.status(404).json({ error: 'No application found with this token.' });
    }

    res.json({ success: true, application });
  } catch (error) {
    console.error('Admission check error:', error);
    res.status(500).json({ error: 'Failed to retrieve application status' });
  }
});

/**
 * @route   GET /api/admissions/exam/:code
 * @desc    Fetch entrance exam questions for an applicant. The clock starts here and is kept by the server.
 */
publicRouter.get('/exam/:code', codeGuard, async (req, res) => {
  const code = cleanCode(req.params.code);
  const invigilatorToken = req.headers['x-invigilator-token'] || req.query.invigilatorToken;

  if (!code) return res.status(404).json({ error: 'Invalid application code' });

  try {
    const application = await prisma.admissionApplication.findUnique({
      where: { applicationCode: code },
      include: {
        School: {
          select: {
            id: true,
            name: true,
            enableAdmissionExam: true,
            admissionExamPassMark: true,
            admissionExamDuration: true,
            requireExamInvigilatorToken: true,
            examInvigilatorToken: true
          }
        }
      }
    });

    if (!application) {
      return res.status(404).json({ error: 'Invalid application code' });
    }

    if (!application.School?.enableAdmissionExam) {
      return res.status(400).json({ error: 'Entrance examination is not enabled for this school.' });
    }

    if (application.paymentStatus !== 'paid') {
      return res.status(400).json({ error: 'Application form payment must be confirmed before taking the examination.' });
    }

    // Check if invigilator token is required for this school
    if (application.School.requireExamInvigilatorToken) {
      const validToken = (application.School.examInvigilatorToken || '').trim().toUpperCase();
      const suppliedToken = String(invigilatorToken || '').trim().toUpperCase();

      if (!suppliedToken || !validToken || suppliedToken !== validToken) {
        return res.status(403).json({
          error: 'An invigilator session token is required to start this exam in the testing center.',
          requireToken: true
        });
      }
    }

    // If already submitted exam, return score summary
    if (application.examSubmittedAt) {
      return res.json({
        alreadyTaken: true,
        examScore: application.examScore,
        examTotalMarks: application.examTotalMarks,
        examCorrectAnswers: application.examCorrectAnswers,
        examTotalQuestions: application.examTotalQuestions,
        examPassed: application.examPassed,
        examSubmittedAt: application.examSubmittedAt,
        examVenue: application.examVenue,
        batchName: application.batchName
      });
    }

    // Fetch active exam questions for this school
    const questions = await prisma.admissionExamQuestion.findMany({
      where: {
        schoolId: application.schoolId,
        isActive: true
      },
      orderBy: { id: 'asc' }
    });

    if (questions.length === 0) {
      return res.status(400).json({ error: 'No examination questions have been configured yet. Please contact the admissions office.' });
    }

    // The clock starts the first time the questions are opened and is never restarted by a reload
    const durationMinutes = application.School.admissionExamDuration || 60;
    let startedAt = application.examStartedAt;
    if (!startedAt) {
      startedAt = new Date();
      await prisma.admissionApplication.updateMany({
        where: { id: application.id, examStartedAt: null },
        data: { examStartedAt: startedAt }
      });
      const fresh = await prisma.admissionApplication.findUnique({ where: { id: application.id }, select: { examStartedAt: true } });
      if (fresh && fresh.examStartedAt) startedAt = fresh.examStartedAt;
    }
    const remainingMs = new Date(startedAt).getTime() + durationMinutes * 60000 - Date.now();
    if (remainingMs <= 0) {
      return res.status(403).json({ error: 'Your exam time has ended. Please contact the admissions office.', timeUp: true });
    }

    // Sanitize questions - DO NOT return correctOption to candidate
    const sanitizedQuestions = questions.map((q, idx) => {
      let parsedOptions = [];
      try {
        parsedOptions = typeof q.options === 'string' ? JSON.parse(q.options) : q.options;
      } catch (e) {
        parsedOptions = [];
      }
      return {
        id: q.id,
        index: idx + 1,
        questionText: q.questionText,
        questionType: q.questionType,
        options: parsedOptions,
        points: q.points
      };
    });

    res.json({
      success: true,
      alreadyTaken: false,
      candidateName: `${application.candidateFirstName} ${application.candidateLastName}`,
      gradeLevel: application.gradeLevel,
      // Minutes still left, so a reload or a second tab continues the same clock
      durationMinutes: Math.max(1, Math.ceil(remainingMs / 60000)),
      remainingSeconds: Math.floor(remainingMs / 1000),
      passMark: application.School.admissionExamPassMark || 50,
      totalQuestions: sanitizedQuestions.length,
      questions: sanitizedQuestions
    });
  } catch (error) {
    console.error('Fetch entrance exam error:', error);
    res.status(500).json({ error: 'Failed to load entrance exam' });
  }
});

/**
 * @route   POST /api/admissions/exam/:code/submit
 * @desc    Submit answers for entrance examination and auto-score
 */
const EXAM_GRACE_MS = 3 * 60 * 1000;
publicRouter.post('/exam/:code/submit', codeGuard, async (req, res) => {
  const code = cleanCode(req.params.code);
  const { answers } = req.body || {};

  if (!code) return res.status(404).json({ error: 'Application not found' });
  if (answers !== undefined && answers !== null && (typeof answers !== 'object' || Array.isArray(answers) || Object.keys(answers).length > 500)) {
    return res.status(400).json({ error: 'The answers are not in a valid format.' });
  }

  try {
    const application = await prisma.admissionApplication.findUnique({
      where: { applicationCode: code },
      include: {
        School: {
          select: {
            id: true,
            name: true,
            enableAdmissionExam: true,
            admissionExamPassMark: true,
            admissionExamDuration: true
          }
        }
      }
    });

    if (!application) {
      return res.status(404).json({ error: 'Application not found' });
    }
    if (!application.School?.enableAdmissionExam) {
      return res.status(400).json({ error: 'Entrance examination is not enabled for this school.' });
    }
    if (application.paymentStatus !== 'paid') {
      return res.status(400).json({ error: 'Application form payment must be confirmed before taking the examination.' });
    }
    if (application.examSubmittedAt) {
      return res.status(400).json({ error: 'This exam has already been submitted and cannot be retaken.' });
    }
    // An exam can only be submitted after it was started (which is where the invigilator token is checked)
    if (!application.examStartedAt) {
      return res.status(400).json({ error: 'This exam has not been started.' });
    }
    const allowedMs = (application.School.admissionExamDuration || 60) * 60000 + EXAM_GRACE_MS;
    if (Date.now() > new Date(application.examStartedAt).getTime() + allowedMs) {
      return res.status(403).json({ error: 'Your exam time has ended. Please contact the admissions office.', timeUp: true });
    }

    // Fetch all active questions with correct answers
    const questions = await prisma.admissionExamQuestion.findMany({
      where: {
        schoolId: application.schoolId,
        isActive: true
      }
    });

    let totalPossibleMarks = 0;
    let earnedScore = 0;
    let correctCount = 0;
    const kept = {};

    questions.forEach(q => {
      const qPoints = q.points || 1.0;
      totalPossibleMarks += qPoints;

      const raw = answers ? answers[q.id] : null;
      const candidateAnswer = (typeof raw === 'string' || typeof raw === 'number') ? String(raw).trim().slice(0, 20) : null;
      if (candidateAnswer) kept[q.id] = candidateAnswer;
      if (candidateAnswer && candidateAnswer.toUpperCase() === String(q.correctOption).trim().toUpperCase()) {
        earnedScore += qPoints;
        correctCount += 1;
      }
    });

    const passMarkPercentage = application.School?.admissionExamPassMark ?? 50;
    const scorePercentage = totalPossibleMarks > 0 ? (earnedScore / totalPossibleMarks) * 100 : 0;
    const passed = scorePercentage >= passMarkPercentage;
    const roundedScore = Math.round(earnedScore * 10) / 10;

    // Only the first submission counts, even if two arrive together
    const claim = await prisma.admissionApplication.updateMany({
      where: { id: application.id, examSubmittedAt: null },
      data: {
        examScore: roundedScore,
        examTotalMarks: totalPossibleMarks,
        examCorrectAnswers: correctCount,
        examTotalQuestions: questions.length,
        examPassed: passed,
        examSubmittedAt: new Date(),
        examAnswers: JSON.stringify(kept)
      }
    });
    if (claim.count !== 1) {
      return res.status(400).json({ error: 'This exam has already been submitted and cannot be retaken.' });
    }

    res.json({
      success: true,
      score: roundedScore,
      totalMarks: totalPossibleMarks,
      correctAnswers: correctCount,
      totalQuestions: questions.length,
      percentage: Math.round(scorePercentage * 10) / 10,
      passed,
      passMark: passMarkPercentage
    });
  } catch (error) {
    console.error('Submit entrance exam error:', error);
    res.status(500).json({ error: 'Failed to submit entrance exam' });
  }
});

/**
 * @route   POST /api/admissions/initialize-payment
 * @desc    Initialize admission form payment or register offline payment request
 */
publicRouter.post('/initialize-payment', publicLimit, newApplicationLimit, async (req, res) => {
  const body = req.body || {};
  const { schoolSlug, provider = 'paystack' } = body;

  if (typeof schoolSlug !== 'string' || !schoolSlug.trim() || schoolSlug.length > 100) {
    return res.status(400).json({ error: 'Missing required field details' });
  }
  const checked = checkApplicant(body, { requireAll: true });
  if (checked.error) return res.status(400).json({ error: checked.error });
  if (!['paystack', 'flutterwave', 'offline'].includes(provider)) {
    return res.status(400).json({ error: 'Unknown payment method' });
  }
  const details = {
    ...checked.data,
    gender: checked.data.gender || 'male',
    dateOfBirth: checked.data.dateOfBirth || new Date()
  };

  try {
    const school = await prisma.school.findUnique({ where: { slug: schoolSlug.trim() } });
    if (!school) return res.status(404).json({ error: 'School not found' });

    const price = Number(school.admissionFormPrice) || 0;
    const reference = generatePaymentReference();
    const base = { schoolId: school.id, ...details, status: 'draft', paymentReference: reference };

    // Free form (price is 0): paid straight away
    if (price <= 0) {
      const newApp = await createApplication({ ...base, paymentStatus: 'paid' });
      await sendAdmissionsNotification(school, newApp, 'payment_confirmed');
      return res.json({ success: true, applicationCode: newApp.applicationCode, paymentStatus: 'paid', price: 0 });
    }

    // Offline payment request: the school confirms it later
    if (provider === 'offline') {
      const newApp = await createApplication({ ...base, paymentStatus: 'pending' });
      return res.json({
        success: true,
        applicationCode: newApp.applicationCode,
        paymentStatus: 'pending',
        isOffline: true,
        reference,
        price,
        bankName: school.bankName,
        accountName: school.accountName,
        accountNumber: school.accountNumber
      });
    }

    // Online payment gateway
    const secretKey = provider === 'paystack' ? school.paystackSecretKey : school.flutterwaveSecretKey;
    if (!secretKey) {
      return res.status(400).json({ error: `${provider === 'paystack' ? 'Paystack' : 'Flutterwave'} is not configured` });
    }

    const newApp = await createApplication({ ...base, paymentStatus: 'pending' });
    const returnUrl = `${clientBase(req)}/${encodeURIComponent(schoolSlug.trim())}/admissions?verify=${encodeURIComponent(reference)}`;

    try {
      if (provider === 'paystack') {
        const reply = await gatewayCall({
          hostname: 'api.paystack.co',
          path: '/transaction/initialize',
          method: 'POST',
          headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' }
        }, JSON.stringify({
          email: details.parentEmail,
          amount: Math.round(price * 100),
          reference,
          callback_url: returnUrl,
          metadata: { applicationCode: newApp.applicationCode }
        }));
        if (reply.status && reply.data && reply.data.authorization_url) {
          return res.json({ success: true, authorization_url: reply.data.authorization_url, reference });
        }
        console.error('Paystack initialize refused:', reply && reply.message);
      } else {
        const reply = await gatewayCall({
          hostname: 'api.flutterwave.com',
          path: '/v3/payments',
          method: 'POST',
          headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' }
        }, JSON.stringify({
          tx_ref: reference,
          amount: price,
          currency: 'NGN',
          redirect_url: returnUrl,
          customer: { email: details.parentEmail, name: details.parentName, phone_number: details.parentPhone },
          meta: { applicationCode: newApp.applicationCode },
          customizations: {
            title: `${school.name} Admission Form`,
            logo: school.logoUrl ? `${process.env.BASE_URL || ''}${school.logoUrl}` : null
          }
        }));
        if (reply.status === 'success' && reply.data && reply.data.link) {
          return res.json({ success: true, authorization_url: reply.data.link, reference });
        }
        console.error('Flutterwave initialize refused:', reply && reply.message);
      }
    } catch (gatewayError) {
      console.error('Payment gateway error:', gatewayError.message);
    }

    // The gateway did not give a payment page: remove the unpaid application so nothing is left behind
    await prisma.admissionApplication.deleteMany({ where: { id: newApp.id, paymentStatus: 'pending' } });
    return res.status(502).json({ error: 'The payment provider could not start the payment. Please try again.' });
  } catch (error) {
    console.error('Initialize admission error:', error);
    res.status(500).json({ error: 'Failed to initialize application' });
  }
});

/**
 * @route   POST /api/admissions/verify-payment
 * @desc    Verify payment reference with the gateway (amount, reference and school must match)
 */
publicRouter.post('/verify-payment', publicLimit, wrongCodeLimit, async (req, res) => {
  const { reference, schoolSlug, provider } = req.body || {};

  if (typeof reference !== 'string' || typeof schoolSlug !== 'string' || !reference || !schoolSlug || reference.length > 100) {
    return res.status(400).json({ error: 'Missing verification fields' });
  }
  if (!['paystack', 'flutterwave'].includes(provider)) {
    return res.status(400).json({ error: 'Unknown payment method' });
  }

  try {
    const school = await prisma.school.findUnique({ where: { slug: schoolSlug } });
    if (!school) return res.status(404).json({ error: 'School not found' });

    const application = await prisma.admissionApplication.findUnique({
      where: { paymentReference: reference }
    });

    // The reference must belong to an application of this school
    if (!application || application.schoolId !== school.id) {
      return res.status(404).json({ error: 'Application reference not found' });
    }
    if (application.paymentStatus === 'paid') {
      return res.json({ success: true, applicationCode: application.applicationCode });
    }

    const secretKey = provider === 'paystack' ? school.paystackSecretKey : school.flutterwaveSecretKey;
    if (!secretKey) return res.status(400).json({ error: 'This payment method is not configured' });

    const price = Number(school.admissionFormPrice) || 0;
    let verified = false;
    try {
      if (provider === 'paystack') {
        const reply = await gatewayCall({
          hostname: 'api.paystack.co',
          path: `/transaction/verify/${encodeURIComponent(reference)}`,
          method: 'GET',
          headers: { Authorization: `Bearer ${secretKey}` }
        });
        const d = reply && reply.data;
        verified = Boolean(reply && reply.status && d && d.status === 'success' && d.reference === reference && Number(d.amount) >= Math.round(price * 100));
      } else {
        const reply = await gatewayCall({
          hostname: 'api.flutterwave.com',
          path: `/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`,
          method: 'GET',
          headers: { Authorization: `Bearer ${secretKey}` }
        });
        const d = reply && reply.data;
        verified = Boolean(reply && reply.status === 'success' && d && d.status === 'successful' && d.tx_ref === reference
          && Number(d.amount) >= price && (!d.currency || d.currency === 'NGN'));
      }
    } catch (gatewayError) {
      console.error('Payment verification gateway error:', gatewayError.message);
      return res.status(502).json({ error: 'Could not reach the payment provider. Please try again in a moment.' });
    }

    if (!verified) {
      return res.status(400).json({ error: 'Payment verification failed' });
    }

    // Mark paid once; the message goes out only for the request that made the change
    const claim = await prisma.admissionApplication.updateMany({
      where: { id: application.id, paymentStatus: { not: 'paid' } },
      data: { paymentStatus: 'paid' }
    });
    if (claim.count === 1) {
      await sendAdmissionsNotification(school, { ...application, paymentStatus: 'paid' }, 'payment_confirmed');
    }
    res.json({ success: true, applicationCode: application.applicationCode });
  } catch (error) {
    console.error('Verify payment error:', error);
    res.status(500).json({ error: 'Verification failed' });
  }
});

/**
 * @route   GET /api/admissions/application/:code
 * @desc    Get details of a specific application form by code
 */
publicRouter.get('/application/:code', codeGuard, async (req, res) => {
  const code = cleanCode(req.params.code);
  if (!code) return res.status(404).json({ error: 'Invalid application code' });

  try {
    const application = await prisma.admissionApplication.findUnique({
      where: { applicationCode: code },
      include: {
        School: {
          select: {
            name: true,
            slug: true,
            admissionFormPrice: true,
            enableAdmissionExam: true,
            admissionExamPassMark: true,
            admissionExamDuration: true,
            defaultInterviewDate: true,
            defaultInterviewVenue: true,
            defaultExaminationDate: true,
            defaultExamVenue: true,
            requireExamInvigilatorToken: true
          }
        }
      }
    });

    if (!application) {
      return res.status(404).json({ error: 'Invalid application code' });
    }

    res.json(publicApplication(application));
  } catch (error) {
    console.error('Get application error:', error);
    res.status(500).json({ error: 'Failed to retrieve application details' });
  }
});

/**
 * @route   POST /api/admissions/application/:code/save
 * @desc    Save/update draft details of application
 */
publicRouter.post('/application/:code/save', codeGuard, async (req, res) => {
  const code = cleanCode(req.params.code);
  if (!code) return res.status(404).json({ error: 'Application not found' });

  const checked = checkApplicant(req.body);
  if (checked.error) return res.status(400).json({ error: checked.error });

  try {
    const application = await prisma.admissionApplication.findUnique({
      where: { applicationCode: code }
    });

    if (!application) return res.status(404).json({ error: 'Application not found' });
    if (application.status !== 'draft') {
      return res.status(400).json({ error: 'Application has already been submitted and cannot be edited.' });
    }

    // Only the fields that were sent change, and only the ones a parent may edit
    const saved = await prisma.admissionApplication.updateMany({
      where: { applicationCode: code, status: 'draft' },
      data: checked.data
    });
    if (saved.count !== 1) {
      return res.status(400).json({ error: 'Application has already been submitted and cannot be edited.' });
    }
    const updated = await prisma.admissionApplication.findUnique({ where: { applicationCode: code } });

    res.json({ success: true, application: publicApplication(updated) });
  } catch (error) {
    console.error('Save application error:', error);
    res.status(500).json({ error: 'Failed to save application' });
  }
});

/**
 * @route   POST /api/admissions/application/:code/submit
 * @desc    Submit application (transitions to submitted, locks edits)
 */
publicRouter.post('/application/:code/submit', codeGuard, async (req, res) => {
  const code = cleanCode(req.params.code);
  if (!code) return res.status(404).json({ error: 'Application not found' });

  try {
    const application = await prisma.admissionApplication.findUnique({
      where: { applicationCode: code },
      include: {
        School: {
          select: {
            defaultInterviewDate: true,
            defaultInterviewVenue: true,
            defaultExaminationDate: true,
            defaultExamVenue: true
          }
        }
      }
    });

    if (!application) return res.status(404).json({ error: 'Application not found' });
    if (application.status !== 'draft') {
      return res.status(400).json({ error: 'This application has already been submitted.' });
    }
    if (application.paymentStatus !== 'paid') {
      return res.status(400).json({ error: 'Please clear payment before submitting the application.' });
    }
    const incomplete = ['candidateFirstName', 'candidateLastName', 'parentName', 'parentPhone', 'gradeLevel']
      .some(field => !String(application[field] || '').trim());
    if (incomplete) {
      return res.status(400).json({ error: 'Please complete the candidate and parent details before submitting.' });
    }

    // Only the first submission counts
    const claim = await prisma.admissionApplication.updateMany({
      where: { applicationCode: code, status: 'draft', paymentStatus: 'paid' },
      data: {
        status: 'submitted',
        interviewDate: application.School?.defaultInterviewDate || null,
        interviewVenue: application.School?.defaultInterviewVenue || null,
        examinationDate: application.School?.defaultExaminationDate || null,
        examVenue: application.School?.defaultExamVenue || null
      }
    });
    if (claim.count !== 1) {
      return res.status(400).json({ error: 'This application has already been submitted.' });
    }
    const updated = await prisma.admissionApplication.findUnique({ where: { applicationCode: code } });

    res.json({ success: true, application: publicApplication(updated) });
  } catch (error) {
    console.error('Submit application error:', error);
    res.status(500).json({ error: 'Failed to submit application' });
  }
});

/**
 * @route   POST /api/admissions/application/:code/upload
 * @desc    Upload documents (only while the application is still a draft)
 */
publicRouter.post('/application/:code/upload', codeGuard, acceptUpload(upload.fields([
  { name: 'passport', maxCount: 1 },
  { name: 'birthCert', maxCount: 1 },
  { name: 'reportCard', maxCount: 1 }
])), async (req, res) => {
  const code = cleanCode(req.params.code);
  if (!code) return res.status(404).json({ error: 'Application not found' });

  try {
    const application = await prisma.admissionApplication.findUnique({
      where: { applicationCode: code }
    });

    if (!application) return res.status(404).json({ error: 'Application not found' });
    if (application.status !== 'draft') {
      return res.status(400).json({ error: 'Application has already been submitted. Documents can no longer be changed.' });
    }

    const files = req.files || {};
    const slots = [
      ['passport', 'passportPhotoUrl', IMAGE_TYPES, 'The passport photo must be a JPG, PNG or WEBP picture.'],
      ['birthCert', 'birthCertUrl', DOCUMENT_TYPES, 'The birth certificate must be a PDF, JPG, PNG or WEBP file.'],
      ['reportCard', 'reportCardUrl', DOCUMENT_TYPES, 'The report card must be a PDF, JPG, PNG or WEBP file.']
    ];
    for (const [field, , allowed, message] of slots) {
      if (files[field] && !fileAllowed(files[field][0], allowed)) {
        return res.status(400).json({ error: message });
      }
    }

    const updateData = {};
    for (const [field, column] of slots) {
      if (files[field]) updateData[column] = await uploadFile(files[field][0], `admissions/${code}/${field}`);
    }
    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    await prisma.admissionApplication.update({
      where: { applicationCode: code },
      data: updateData
    });
    const updated = await prisma.admissionApplication.findUnique({ where: { applicationCode: code } });

    res.json({ success: true, application: publicApplication(updated) });
  } catch (error) {
    console.error('Upload documents error:', error);
    res.status(500).json({ error: 'Failed to upload documents' });
  }
});

/**
 * @route   POST /api/admissions/application/:code/upload-payment-proof
 * @desc    Upload proof of offline payment (only while the payment is still pending)
 */
publicRouter.post('/application/:code/upload-payment-proof', codeGuard, acceptUpload(upload.single('paymentProof')), async (req, res) => {
  const code = cleanCode(req.params.code);
  if (!code) return res.status(404).json({ error: 'Application not found' });

  try {
    const application = await prisma.admissionApplication.findUnique({
      where: { applicationCode: code }
    });

    if (!application) return res.status(404).json({ error: 'Application not found' });
    if (application.paymentStatus === 'paid') {
      return res.status(400).json({ error: 'Payment has already been confirmed.' });
    }
    if (application.status !== 'draft') {
      return res.status(400).json({ error: 'Application has already been submitted.' });
    }
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    if (!fileAllowed(req.file, DOCUMENT_TYPES)) {
      return res.status(400).json({ error: 'The payment proof must be a PDF, JPG, PNG or WEBP file.' });
    }

    const proofUrl = await uploadFile(req.file, `admissions/${code}/paymentProof`);

    await prisma.admissionApplication.update({
      where: { applicationCode: code },
      data: { paymentProofUrl: proofUrl }
    });
    const updated = await prisma.admissionApplication.findUnique({ where: { applicationCode: code } });

    res.json({ success: true, paymentProofUrl: proofUrl, application: publicApplication(updated) });
  } catch (error) {
    console.error('Upload payment proof error:', error);
    res.status(500).json({ error: 'Failed to upload payment proof' });
  }
});

/* ── ADMINISTRATIVE DASHBOARD ENDPOINTS [PROTECTED] ── */

/**
 * @route   POST /api/admissions/admin/generate-token
 * @desc    Manually generate a printable admission token
 */
router.post('/admin/generate-token', authenticate, authorize(['admin', 'principal', 'superadmin']), async (req, res) => {
  try {
    const { purchaserName, purchaserPhone, gradeLevel } = req.body;
    
    // Generate token in format: [2 nums][3 letters][3 nums][2-digit year]
    // e.g. 42ABC78926
    const randomNums = (len) => String(crypto.randomInt(Math.pow(10, len))).padStart(len, '0');
    const randomLetters = (len) => {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      let result = '';
      for(let i=0; i<len; i++) result += chars.charAt(crypto.randomInt(chars.length));
      return result;
    };
    
    const year = new Date().getFullYear().toString().slice(-2);
    const code = `${randomNums(2)}${randomLetters(3)}${randomNums(3)}${year}`;

    // Create draft application with empty strings for required strings to bypass schema constraints
    const app = await prisma.admissionApplication.create({
      data: {
        schoolId: req.schoolId,
        applicationCode: code,
        parentName: purchaserName || 'Admin Generated',
        parentPhone: purchaserPhone || '',
        parentEmail: '',
        candidateFirstName: '',
        candidateLastName: '',
        gender: 'male',
        dateOfBirth: new Date('2000-01-01'),
        gradeLevel: gradeLevel || '',
        paymentStatus: 'paid',
        status: 'draft'
      }
    });

    res.json({ success: true, applicationCode: code, application: app });
  } catch (error) {
    console.error('Error generating token:', error);
    res.status(500).json({ error: 'Failed to generate token' });
  }
});

/**
 * @route   POST /api/admissions/admin/create-candidate
 * @desc    Directly register a prospective student from the admin dashboard
 */
router.post('/admin/create-candidate', authenticate, authorize(['admin', 'principal', 'superadmin']), async (req, res) => {
  try {
    const {
      candidateFirstName,
      candidateLastName,
      candidateMiddleName,
      gender,
      dateOfBirth,
      gradeLevel,
      previousSchool,
      parentName,
      parentPhone,
      parentEmail,
      parentAddress,
      paymentStatus,
      status,
      batchName,
      examinationDate,
      examVenue,
      interviewDate,
      interviewVenue
    } = req.body;

    if (!candidateFirstName || !candidateLastName || !gradeLevel || !parentName || !parentPhone) {
      return res.status(400).json({ error: 'Please provide Candidate Names, Grade Level, Parent Name, and Parent Phone.' });
    }

    const dobValue = dateOfBirth ? new Date(dateOfBirth) : null;
    if (dobValue && (Number.isNaN(dobValue.getTime()) || dobValue > new Date())) {
      return res.status(400).json({ error: 'Please enter a valid date of birth.' });
    }
    if (gender && !['male', 'female'].includes(String(gender).toLowerCase())) {
      return res.status(400).json({ error: 'Gender must be male or female.' });
    }
    if (status && !['draft', 'submitted', 'under_review'].includes(status)) {
      return res.status(400).json({ error: 'Status must be draft, submitted or under_review.' });
    }
    if (paymentStatus && !['paid', 'pending'].includes(paymentStatus)) {
      return res.status(400).json({ error: 'Payment status must be paid or pending.' });
    }
    for (const value of [examinationDate, interviewDate]) {
      if (value && Number.isNaN(new Date(value).getTime())) {
        return res.status(400).json({ error: 'Please enter valid dates.' });
      }
    }

    // Generate unique code: [2 nums][3 letters][3 nums][2-digit year]
    const randomNums = (len) => String(crypto.randomInt(Math.pow(10, len))).padStart(len, '0');
    const randomLetters = (len) => {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      let result = '';
      for (let i = 0; i < len; i++) result += chars.charAt(crypto.randomInt(chars.length));
      return result;
    };

    const year = new Date().getFullYear().toString().slice(-2);
    const code = `${randomNums(2)}${randomLetters(3)}${randomNums(3)}${year}`;

    // Get school defaults if specific dates/venues not provided
    const school = await prisma.school.findUnique({
      where: { id: req.schoolId },
      select: {
        defaultExaminationDate: true,
        defaultExamVenue: true,
        defaultInterviewDate: true,
        defaultInterviewVenue: true
      }
    });

    const newCandidate = await prisma.admissionApplication.create({
      data: {
        schoolId: req.schoolId,
        applicationCode: code,
        candidateFirstName: candidateFirstName.trim(),
        candidateLastName: candidateLastName.trim(),
        candidateMiddleName: candidateMiddleName ? candidateMiddleName.trim() : null,
        gender: gender ? String(gender).toLowerCase() : 'male',
        dateOfBirth: dobValue || new Date('2010-01-01'),
        gradeLevel: gradeLevel.trim(),
        previousSchool: previousSchool ? previousSchool.trim() : null,
        parentName: parentName.trim(),
        parentPhone: parentPhone.trim(),
        parentEmail: parentEmail ? parentEmail.trim() : '',
        parentAddress: parentAddress ? parentAddress.trim() : null,
        paymentStatus: paymentStatus || 'paid',
        status: status || 'submitted',
        batchName: batchName ? batchName.trim() : null,
        examinationDate: examinationDate ? new Date(examinationDate) : (school?.defaultExaminationDate || null),
        examVenue: examVenue ? examVenue.trim() : (school?.defaultExamVenue || null),
        interviewDate: interviewDate ? new Date(interviewDate) : (school?.defaultInterviewDate || null),
        interviewVenue: interviewVenue ? interviewVenue.trim() : (school?.defaultInterviewVenue || null)
      }
    });

    res.json({ success: true, applicationCode: code, application: newCandidate });
  } catch (error) {
    console.error('Direct candidate registration error:', error);
    res.status(500).json({ error: 'Failed to register candidate.' });
  }
});

/**
 * @route   GET /api/admissions/admin/list
 * @desc    Retrieve admissions applications for the current school.
 *          Sub-admins with section restrictions only see applications
  *          whose gradeLevel matches a class name within their assigned sections.
 */
router.get('/admin/list', authenticate, authorize(['admin', 'principal', 'superadmin']), async (req, res) => {
  try {
    const { schoolId } = req;
    const user = req.user;
    let whereClause = { schoolId };

    // Section scope: use pre-computed class names from attachSectionScope middleware
    // If req.allowedClassNames is set, the sub-admin has section restrictions
    if (user?.role === 'sub_admin' && req.allowedClassNames && req.allowedClassNames.length > 0) {
      // Filter applications where gradeLevel matches one of the allowed class names
      whereClause.gradeLevel = { in: req.allowedClassNames };
    }

    const list = await prisma.admissionApplication.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' }
    });
    res.json(list);
  } catch (error) {
    console.error('Get applications list error:', error);
    res.status(500).json({ error: 'Failed to retrieve applications' });
  }
});


/**
 * @route   PUT /api/admissions/admin/:id/interview
 * @desc    Reschedule or set interview date for an application
 */
router.put('/admin/:id/interview', authenticate, authorize(['admin', 'principal', 'superadmin']), async (req, res) => {
  const { id } = req.params;
  const { interviewDate, interviewVenue } = req.body;

  try {
    const application = await prisma.admissionApplication.findFirst({
      where: { id: parseInt(id), schoolId: req.schoolId }
    });

    if (!application) {
      return res.status(404).json({ error: 'Application not found' });
    }

    const updateData = {};
    if (interviewDate !== undefined) updateData.interviewDate = interviewDate ? new Date(interviewDate) : null;
    if (interviewVenue !== undefined) updateData.interviewVenue = interviewVenue ? interviewVenue.trim() : null;

    const updated = await prisma.admissionApplication.update({
      where: { id: parseInt(id) },
      data: updateData
    });

    res.json({ success: true, application: updated });
  } catch (error) {
    console.error('Update interview date error:', error);
    res.status(500).json({ error: 'Failed to update interview date' });
  }
});

/**
 * @route   PUT /api/admissions/admin/:id/examination-date
 * @desc    Set or reschedule examination date, venue, and batch for an application
 */
router.put('/admin/:id/examination-date', authenticate, authorize(['admin', 'principal', 'superadmin']), async (req, res) => {
  const { id } = req.params;
  const { examinationDate, examVenue, batchName } = req.body;

  try {
    const application = await prisma.admissionApplication.findFirst({
      where: { id: parseInt(id), schoolId: req.schoolId }
    });

    if (!application) {
      return res.status(404).json({ error: 'Application not found' });
    }

    const updateData = {};
    if (examinationDate !== undefined) updateData.examinationDate = examinationDate ? new Date(examinationDate) : null;
    if (examVenue !== undefined) updateData.examVenue = examVenue ? examVenue.trim() : null;
    if (batchName !== undefined) updateData.batchName = batchName ? batchName.trim() : null;

    const updated = await prisma.admissionApplication.update({
      where: { id: parseInt(id) },
      data: updateData
    });

    res.json({ success: true, application: updated });
  } catch (error) {
    console.error('Update examination date error:', error);
    res.status(500).json({ error: 'Failed to update examination date' });
  }
});

/**
 * @route   POST /api/admissions/admin/bulk-schedule
 * @desc    Bulk assign examination date, venue, batch, and interview date to multiple applicants
 */
router.post('/admin/bulk-schedule', authenticate, authorize(['admin', 'principal', 'superadmin']), async (req, res) => {
  const { applicationIds, examinationDate, examVenue, interviewDate, interviewVenue, batchName } = req.body;

  if (!Array.isArray(applicationIds) || applicationIds.length === 0) {
    return res.status(400).json({ error: 'Please select at least one applicant to schedule.' });
  }

  try {
    const updateData = {};
    if (examinationDate !== undefined) updateData.examinationDate = examinationDate ? new Date(examinationDate) : null;
    if (examVenue !== undefined) updateData.examVenue = examVenue ? examVenue.trim() : null;
    if (interviewDate !== undefined) updateData.interviewDate = interviewDate ? new Date(interviewDate) : null;
    if (interviewVenue !== undefined) updateData.interviewVenue = interviewVenue ? interviewVenue.trim() : null;
    if (batchName !== undefined) updateData.batchName = batchName ? batchName.trim() : null;

    const numericIds = applicationIds.map(id => parseInt(id)).filter(id => !isNaN(id));

    const result = await prisma.admissionApplication.updateMany({
      where: {
        id: { in: numericIds },
        schoolId: req.schoolId
      },
      data: updateData
    });

    res.json({ success: true, count: result.count, message: `Successfully scheduled ${result.count} applicant(s).` });
  } catch (error) {
    console.error('Bulk schedule error:', error);
    res.status(500).json({ error: 'Failed to bulk schedule applicants.' });
  }
});

/**
 * @route   PUT /api/admissions/admin/:id/exam-score
 * @desc    Manually record or override entrance exam score (for paper or CBT exams)
 */
router.put('/admin/:id/exam-score', authenticate, authorize(['admin', 'principal', 'superadmin']), async (req, res) => {
  const { id } = req.params;
  const { examScore, examTotalMarks, examPassed, adminRemarks } = req.body;

  try {
    const application = await prisma.admissionApplication.findFirst({
      where: { id: parseInt(id), schoolId: req.schoolId },
      include: { School: { select: { admissionExamPassMark: true } } }
    });

    if (!application) {
      return res.status(404).json({ error: 'Application not found' });
    }

    const scoreNum = examScore !== undefined && examScore !== null && examScore !== '' ? Number(examScore) : null;
    const totalNum = examTotalMarks !== undefined && examTotalMarks !== null && examTotalMarks !== '' ? Number(examTotalMarks) : (application.examTotalMarks || 100);

    if ((scoreNum !== null && (!Number.isFinite(scoreNum) || scoreNum < 0)) || !Number.isFinite(totalNum) || totalNum <= 0) {
      return res.status(400).json({ error: 'Score and total marks must be valid numbers.' });
    }
    if (scoreNum !== null && scoreNum > totalNum) {
      return res.status(400).json({ error: 'The score cannot be more than the total marks.' });
    }

    let passBool = examPassed;
    if (passBool === undefined && scoreNum !== null && totalNum > 0) {
      const passPct = application.School?.admissionExamPassMark || 50;
      passBool = (scoreNum / totalNum) * 100 >= passPct;
    }

    const updated = await prisma.admissionApplication.update({
      where: { id: parseInt(id) },
      data: {
        examScore: scoreNum,
        examTotalMarks: totalNum,
        examPassed: passBool !== undefined ? Boolean(passBool) : null,
        examSubmittedAt: scoreNum !== null ? (application.examSubmittedAt || new Date()) : null,
        adminRemarks: adminRemarks !== undefined ? adminRemarks : application.adminRemarks
      }
    });

    res.json({ success: true, application: updated });
  } catch (error) {
    console.error('Update exam score error:', error);
    res.status(500).json({ error: 'Failed to update exam score' });
  }
});

/**
 * @route   GET /api/admissions/admin/exam-questions
 * @desc    List all entrance exam questions for current school
 */
router.get('/admin/exam-questions', authenticate, authorize(['admin', 'principal', 'superadmin']), async (req, res) => {
  try {
    const questions = await prisma.admissionExamQuestion.findMany({
      where: { schoolId: req.schoolId },
      orderBy: { createdAt: 'desc' }
    });
    res.json(questions);
  } catch (error) {
    console.error('List exam questions error:', error);
    res.status(500).json({ error: 'Failed to retrieve exam questions' });
  }
});

/**
 * @route   POST /api/admissions/admin/exam-questions
 * @desc    Create a new entrance exam question
 */
router.post('/admin/exam-questions', authenticate, authorize(['admin', 'principal', 'superadmin']), async (req, res) => {
  const { questionText, questionType = 'multiple_choice', options, correctOption, points = 1.0, isActive = true } = req.body;

  if (!questionText || !options || !correctOption) {
    return res.status(400).json({ error: 'Question text, options, and correct option are required' });
  }

  try {
    const optionsString = typeof options === 'string' ? options : JSON.stringify(options);
    const question = await prisma.admissionExamQuestion.create({
      data: {
        schoolId: req.schoolId,
        questionText: questionText.trim(),
        questionType,
        options: optionsString,
        correctOption: String(correctOption).trim().toUpperCase(),
        points: Number(points) || 1.0,
        isActive: !!isActive
      }
    });

    res.status(201).json({ success: true, question });
  } catch (error) {
    console.error('Create exam question error:', error);
    res.status(500).json({ error: 'Failed to create exam question' });
  }
});

/**
 * @route   PUT /api/admissions/admin/exam-questions/:id
 * @desc    Update an entrance exam question
 */
router.put('/admin/exam-questions/:id', authenticate, authorize(['admin', 'principal', 'superadmin']), async (req, res) => {
  const { id } = req.params;
  const { questionText, questionType, options, correctOption, points, isActive } = req.body;

  try {
    const existing = await prisma.admissionExamQuestion.findFirst({
      where: { id: parseInt(id), schoolId: req.schoolId }
    });

    if (!existing) {
      return res.status(404).json({ error: 'Question not found' });
    }

    const updateData = {};
    if (questionText !== undefined) updateData.questionText = questionText.trim();
    if (questionType !== undefined) updateData.questionType = questionType;
    if (options !== undefined) updateData.options = typeof options === 'string' ? options : JSON.stringify(options);
    if (correctOption !== undefined) updateData.correctOption = String(correctOption).trim().toUpperCase();
    if (points !== undefined) updateData.points = Number(points);
    if (isActive !== undefined) updateData.isActive = !!isActive;

    const updated = await prisma.admissionExamQuestion.update({
      where: { id: parseInt(id) },
      data: updateData
    });

    res.json({ success: true, question: updated });
  } catch (error) {
    console.error('Update exam question error:', error);
    res.status(500).json({ error: 'Failed to update exam question' });
  }
});

/**
 * @route   DELETE /api/admissions/admin/exam-questions/:id
 * @desc    Delete an entrance exam question
 */
router.delete('/admin/exam-questions/:id', authenticate, authorize(['admin', 'principal', 'superadmin']), async (req, res) => {
  const { id } = req.params;

  try {
    const existing = await prisma.admissionExamQuestion.findFirst({
      where: { id: parseInt(id), schoolId: req.schoolId }
    });

    if (!existing) {
      return res.status(404).json({ error: 'Question not found' });
    }

    await prisma.admissionExamQuestion.delete({
      where: { id: parseInt(id) }
    });

    res.json({ success: true, message: 'Question deleted successfully' });
  } catch (error) {
    console.error('Delete exam question error:', error);
    res.status(500).json({ error: 'Failed to delete exam question' });
  }
});

/**
 * @route   PUT /api/admissions/admin/:id/status
 * @desc    Move an application between review stages, or confirm an offline payment.
 *          "admitted" is only set by the convert route, which creates the student.
 */
const REVIEW_STATUSES = ['submitted', 'under_review', 'rejected'];
router.put('/admin/:id/status', authenticate, authorize(['admin', 'principal', 'superadmin']), async (req, res) => {
  const appId = parseInt(req.params.id, 10);
  const { status, paymentStatus } = req.body || {};

  if (Number.isNaN(appId)) return res.status(400).json({ error: 'Invalid application' });
  if (status && !REVIEW_STATUSES.includes(status)) {
    return res.status(400).json({ error: `Status must be one of: ${REVIEW_STATUSES.join(', ')}. Use "Convert to student" to admit an applicant.` });
  }
  if (paymentStatus && paymentStatus !== 'paid') {
    return res.status(400).json({ error: 'Only "paid" can be set here.' });
  }

  try {
    const application = await prisma.admissionApplication.findFirst({
      where: { id: appId, schoolId: req.schoolId }
    });

    if (!application) return res.status(404).json({ error: 'Application not found' });
    if (status && application.status === 'admitted') {
      return res.status(400).json({ error: 'This applicant has already been admitted and converted to a student.' });
    }
    if (status && application.status === 'draft') {
      return res.status(400).json({ error: 'This application has not been submitted yet.' });
    }

    const updateData = {};
    if (status) updateData.status = status;

    // Admin manually verifying offline payment
    const confirmsPayment = paymentStatus === 'paid' && application.paymentStatus !== 'paid';
    if (confirmsPayment) {
      updateData.paymentStatus = 'paid';
      updateData.paymentProofUrl = null;
    }

    if (Object.keys(updateData).length === 0) {
      return res.json({ success: true, application });
    }

    await prisma.admissionApplication.update({
      where: { id: application.id },
      data: updateData
    });
    const updated = await prisma.admissionApplication.findFirst({ where: { id: application.id, schoolId: req.schoolId } });

    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: confirmsPayment ? 'ADMISSION_PAYMENT_CONFIRMED' : 'ADMISSION_STATUS_CHANGE',
      resource: 'ADMISSION_APPLICATION',
      details: { applicationId: application.id, from: application.status, to: updated.status, paymentConfirmed: confirmsPayment },
      ipAddress: req.ip
    });

    if (confirmsPayment) {
      const school = await prisma.school.findUnique({ where: { id: req.schoolId } });
      await sendAdmissionsNotification(school, updated, 'payment_confirmed');
    }

    res.json({ success: true, application: updated });
  } catch (error) {
    console.error('Update status error:', error);
    res.status(500).json({ error: 'Failed to update status' });
  }
});

/**
 * @route   POST /api/admissions/admin/:id/convert
 * @desc    Convert an admitted applicant into an active Student/User/Parent.
 *          Everything is created in one step: either the whole family is created, or nothing is.
 */
class ConvertProblem extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const sameEmail = (email) => ({ equals: email, mode: 'insensitive' });

router.post('/admin/:id/convert', authenticate, authorize(['admin', 'principal', 'superadmin']), async (req, res) => {
  const appId = parseInt(req.params.id, 10);
  const classId = parseInt(req.body && req.body.classId, 10);
  const override = req.body && req.body.admissionNumberOverride;

  if (Number.isNaN(appId)) return res.status(400).json({ error: 'Invalid application' });
  if (Number.isNaN(classId)) return res.status(400).json({ error: 'Class placement is required' });
  if (override !== undefined && override !== null && override !== '' &&
      !(typeof override === 'string' && /^[A-Za-z0-9._\/-]{1,40}$/.test(override.trim()))) {
    return res.status(400).json({ error: 'The admission number may contain only letters, numbers and . _ / -' });
  }

  try {
    const schoolId = req.schoolId;
    const school = await prisma.school.findUnique({ where: { id: schoolId } });
    const classPlacement = await prisma.class.findFirst({ where: { id: classId, schoolId } });

    if (!school) return res.status(404).json({ error: 'School not found' });
    if (!classPlacement) return res.status(404).json({ error: 'Target Class not found' });

    const applicant = await prisma.admissionApplication.findFirst({
      where: { id: appId, schoolId }
    });

    if (!applicant) return res.status(404).json({ error: 'Application not found' });
    if (applicant.status === 'admitted') {
      return res.status(409).json({ error: 'This applicant has already been admitted and converted to a student.' });
    }
    if (!['submitted', 'under_review'].includes(applicant.status)) {
      return res.status(400).json({ error: applicant.status === 'rejected'
        ? 'This application was rejected. Move it back to review before admitting.'
        : 'This application has not been submitted yet.' });
    }
    if (applicant.paymentStatus !== 'paid') {
      return res.status(400).json({ error: 'Applicant form has not been paid yet.' });
    }

    const phoneDigits = digitsOf(applicant.parentPhone);
    if (phoneDigits.length < 7) {
      return res.status(400).json({ error: 'The parent phone number on this application is not valid. Please correct it first.' });
    }
    const sanitizedPhone = applicant.parentPhone.replace(/[^\d+]/g, '');
    const last10 = phoneDigits.slice(-10);

    // 1. Generate Admission Number
    let uniqueAdmissionNumber = override ? override.trim() : '';
    if (!uniqueAdmissionNumber) {
      const baseCode = generateAdmissionNumber(
        school.code || 'SCH',
        new Date().getFullYear(),
        classPlacement.name,
        classPlacement.arm
      );
      uniqueAdmissionNumber = await getUniqueAdmissionNumber(prisma, baseCode, classPlacement.id, schoolId);
    }

    const existingStudent = await prisma.student.findFirst({
      where: { schoolId, admissionNumber: uniqueAdmissionNumber }
    });
    if (existingStudent) {
      return res.status(400).json({ error: `Admission number ${uniqueAdmissionNumber} already exists.` });
    }

    const username = uniqueAdmissionNumber.toLowerCase();
    const existingUsername = await prisma.user.findFirst({ where: { schoolId, username } });
    if (existingUsername) {
      return res.status(400).json({ error: `The username ${username} is already in use. Enter a different admission number.` });
    }

    // Passwords are hashed before the transaction opens so it stays short
    const studentHash = await bcrypt.hash('123456', 10);
    const parentHash = await bcrypt.hash('123456', 10);

    const studentName = applicant.candidateMiddleName
      ? `${applicant.candidateFirstName} ${applicant.candidateMiddleName} ${applicant.candidateLastName}`
      : `${applicant.candidateFirstName} ${applicant.candidateLastName}`;

    const student = await prisma.$transaction(async (tx) => {
      // Claim the application first: a second click or a second admin cannot convert it again
      const claim = await tx.admissionApplication.updateMany({
        where: { id: applicant.id, schoolId, status: { in: ['submitted', 'under_review'] } },
        data: { status: 'admitted' }
      });
      if (claim.count !== 1) {
        throw new ConvertProblem('This applicant has already been admitted and converted to a student.', 409);
      }

      // 2. Student account. No email: the parent's address belongs to the parent account.
      const user = await tx.user.create({
        data: {
          schoolId,
          firstName: applicant.candidateFirstName,
          lastName: applicant.candidateLastName,
          middleName: applicant.candidateMiddleName,
          username,
          email: null,
          passwordHash: studentHash,
          role: 'student',
          mustChangePassword: false
        }
      });

      // 3. Parent: an existing parent with the same phone number (last 10 digits) or the same email, else a new one
      let parentId = null;
      const phoneMatches = await tx.parent.findMany({ where: { schoolId, phone: { contains: last10 } } });
      let matchingParent = phoneMatches.find(p => digitsOf(p.phone).slice(-10) === last10) || null;
      if (!matchingParent && applicant.parentEmail) {
        matchingParent = await tx.parent.findFirst({
          where: { schoolId, user: { email: sameEmail(applicant.parentEmail) } }
        });
      }

      if (matchingParent) {
        parentId = matchingParent.id;
      } else {
        let pUsername = `parent_${phoneDigits}`;
        if (await tx.user.findFirst({ where: { schoolId, username: pUsername } })) {
          pUsername = `${pUsername}_${randomChars(4).toLowerCase()}`;
        }
        const emailTaken = applicant.parentEmail
          ? await tx.user.findFirst({ where: { schoolId, email: sameEmail(applicant.parentEmail) } })
          : true;
        const pUser = await tx.user.create({
          data: {
            schoolId,
            firstName: applicant.parentName.split(' ')[0] || 'Parent',
            lastName: applicant.parentName.split(' ').slice(1).join(' ') || 'Guardian',
            username: pUsername,
            email: emailTaken ? null : applicant.parentEmail,
            passwordHash: parentHash,
            role: 'parent',
            mustChangePassword: false
          }
        });
        const parent = await tx.parent.create({
          data: { schoolId, userId: pUser.id, phone: sanitizedPhone, address: applicant.parentAddress }
        });
        parentId = parent.id;
      }

      // 4. Student profile
      const created = await tx.student.create({
        data: {
          schoolId,
          userId: user.id,
          admissionNumber: uniqueAdmissionNumber,
          classId: classPlacement.id,
          middleName: applicant.candidateMiddleName,
          dateOfBirth: applicant.dateOfBirth,
          gender: applicant.gender,
          parentGuardianName: applicant.parentName,
          parentGuardianPhone: applicant.parentPhone,
          parentEmail: applicant.parentEmail,
          address: applicant.parentAddress,
          parentId,
          nationality: 'Nigerian',
          name: studentName,
          rollNo: uniqueAdmissionNumber,
          photoUrl: applicant.passportPhotoUrl
        }
      });

      // 5. Fee record for the new student
      const currentTerm = await tx.term.findFirst({
        where: { isCurrent: true, schoolId },
        include: { academicSession: true }
      });
      if (currentTerm) {
        const feeStructure = await tx.classFeeStructure.findFirst({
          where: {
            classId: classPlacement.id,
            termId: currentTerm.id,
            academicSessionId: currentTerm.academicSessionId,
            schoolId
          }
        });
        if (feeStructure) {
          await createOrUpdateFeeRecordWithOpening({
            prisma: tx,
            schoolId,
            studentId: created.id,
            classId: classPlacement.id,
            termId: currentTerm.id,
            academicSessionId: currentTerm.academicSessionId,
            openingBalance: 0,
            expectedAmount: feeStructure.totalAmount || 0,
            clearedByUserId: null
          });
        }
      }
      return created;
    }, { timeout: 20000, maxWait: 5000 });

    logAction({
      schoolId,
      userId: req.user.id,
      action: 'ADMISSION_CONVERTED',
      resource: 'ADMISSION_APPLICATION',
      details: { applicationId: applicant.id, studentId: student.id, admissionNumber: uniqueAdmissionNumber, classId: classPlacement.id },
      ipAddress: req.ip
    });

    // 6. Congratulations message (Email, SMS, WhatsApp). The student exists whether or not it is delivered.
    try {
      await sendAdmissionsNotification(school, applicant, 'admitted');
    } catch (notifyError) {
      console.error('Admission notification failed:', notifyError.message);
    }

    res.json({ success: true, studentId: student.id, admissionNumber: uniqueAdmissionNumber });
  } catch (error) {
    if (error instanceof ConvertProblem) {
      return res.status(error.status).json({ error: error.message });
    }
    if (error && error.code === 'P2002') {
      return res.status(409).json({ error: 'An account with this admission number, username or email already exists.' });
    }
    console.error('Convert applicant error:', error);
    res.status(500).json({ error: 'Failed to convert applicant to student' });
  }
});

module.exports = router;
module.exports.publicRouter = publicRouter;
// Used by the tests to start every case with fresh limits
module.exports.resetLimits = () => [publicLimit, wrongCodeLimit, newApplicationLimit].forEach(l => l.reset());
