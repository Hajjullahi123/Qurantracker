const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { NOT_ASSIGNED, NOT_IN_CLASS, canEnterScores, ownsScoreRow } = require('../utils/scoreAccess');
const { logAction } = require('../utils/audit');
const { calculateTotalScore, getGrade, calculateClassAverage, calculatePositions, resolveClassWeights } = require('../utils/grading');
const { signVerify, isValidVerify } = require('../utils/verifyToken');
const { ACTIVE_STUDENT_WHERE } = require('../utils/studentCounts');
const multer = require('multer');
const ExcelJS = require('exceljs');
const { uploadFile } = require('../services/storageService');
const storage = multer.memoryStorage();
const upload = multer({ storage: storage, limits: { fileSize: 5 * 1024 * 1024 } });

// ============ SHARED HELPERS ============

// Seconds a submission may arrive after the exam clock ran out (slow network, auto-submit at 0)
const GRACE_SECONDS = 120;

// Error that carries an HTTP status. Everything else is logged and answered with a generic message.
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendError(res, error) {
  if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
  if (error && error.code === 'P2002') return res.status(409).json({ error: 'This record already exists.' });
  if (error && (error.code === 'P2003' || error.code === 'P2014')) {
    return res.status(409).json({ error: 'This record is linked to other records and cannot be changed this way.' });
  }
  console.error('[CBT Error]:', error);
  return res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

const EXAM_STAFF = ['superadmin', 'admin', 'sub_admin', 'teacher', 'principal', 'examination_officer'];
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// Load an exam of the caller's school. A teacher may only work on exams they created.
async function loadStaffExam(req, examId, extra = {}) {
  if (!Number.isInteger(examId)) throw new HttpError(400, 'Invalid exam');
  const exam = await prisma.cBTExam.findFirst({ where: { id: examId, schoolId: req.schoolId }, ...extra });
  if (!exam) throw new HttpError(404, 'Exam not found');
  if (req.user.role === 'teacher' && exam.teacherId !== req.user.id) {
    throw new HttpError(403, 'This exam belongs to another teacher');
  }
  return exam;
}

// Questions, scores and answers must not change once a student has started or handed in
async function assertNoSubmissions(req, examId) {
  const attempts = await prisma.cBTResult.count({
    where: { examId, schoolId: req.schoolId }
  });
  if (attempts > 0) {
    throw new HttpError(409, 'Students have already started or submitted this exam, so its questions cannot change now. Delete their results first if you really need to change the questions.');
  }
}

// Check one question and return it in the shape that is stored
function normalizeQuestion(q) {
  if (!q || typeof q !== 'object') throw new HttpError(400, 'Every question must be an object');
  const text = typeof q.questionText === 'string' ? q.questionText.trim() : '';
  if (!text) throw new HttpError(400, 'Every question needs question text');
  const points = q.points === undefined || q.points === null || q.points === '' ? 1 : Number(q.points);
  if (!Number.isFinite(points) || points <= 0 || points > 100) {
    throw new HttpError(400, 'Points must be a number above 0 and up to 100');
  }

  if (q.questionType === 'essay') {
    return { questionText: text, questionType: 'essay', options: [], correctOption: 'essay', points };
  }

  const options = Array.isArray(q.options) ? q.options : null;
  if (!options || options.length < 2 || options.length > 10) {
    throw new HttpError(400, 'A multiple choice question needs between 2 and 10 options');
  }
  const ids = new Set();
  for (const o of options) {
    if (!o || typeof o.id !== 'string' || !o.id || ids.has(o.id)) {
      throw new HttpError(400, 'Every option needs its own id');
    }
    ids.add(o.id);
  }
  if (typeof q.correctOption !== 'string' || !ids.has(q.correctOption)) {
    throw new HttpError(400, 'The correct option must be one of the options');
  }
  return {
    questionText: text,
    questionType: q.questionType || 'multiple_choice',
    options,
    correctOption: q.correctOption,
    points
  };
}

// Check exam settings. With partial=true only the fields that are present are checked.
function normalizeExamInput(body, partial = false) {
  const out = {};
  if (!partial || body.title !== undefined) {
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) throw new HttpError(400, 'The exam needs a title');
    out.title = title;
  }
  if (!partial || body.durationMinutes !== undefined) {
    const d = parseInt(body.durationMinutes, 10);
    if (!Number.isInteger(d) || d < 1 || d > 600) throw new HttpError(400, 'Duration must be between 1 and 600 minutes');
    out.durationMinutes = d;
  }
  if (!partial || body.totalMarks !== undefined) {
    const t = Number(body.totalMarks);
    if (!Number.isFinite(t) || t <= 0 || t > 1000) throw new HttpError(400, 'Total marks must be a number above 0 and up to 1000');
    out.totalMarks = t;
  }
  for (const f of ['startDate', 'endDate']) {
    // On an update, a date that is not in the request stays as it is. Sending null or '' clears it.
    if (partial && body[f] === undefined) continue;
    if (body[f]) {
      const d = new Date(body[f]);
      if (Number.isNaN(d.getTime())) throw new HttpError(400, `${f === 'startDate' ? 'Start' : 'End'} date is not valid`);
      out[f] = d;
    } else {
      out[f] = null;
    }
  }
  if (out.startDate && out.endDate && out.endDate <= out.startDate) {
    throw new HttpError(400, 'The end date must be after the start date');
  }
  return out;
}

// Seconds left on an unfinished attempt, from the server clock
function remainingSeconds(exam, result, now = new Date()) {
  const allowed = exam.durationMinutes * 60;
  const used = Math.floor((now.getTime() - new Date(result.startedAt).getTime()) / 1000);
  return Math.max(0, allowed - used);
}

// ============ ATTEMPTS: SAVED ANSWERS, SCORING, EXPIRY ============

// CBTResult.answers holds the answers as JSON {questionId: answer}. One reserved key, "_meta", carries attempt
// details (tab leaves, essay marks, auto-close) so that no extra database column is needed.
const META_KEY = '_meta';

function parseStored(raw) {
  let obj = {};
  if (raw) {
    try {
      const p = JSON.parse(raw);
      if (p && typeof p === 'object' && !Array.isArray(p)) obj = p;
    } catch (e) { /* unreadable: treated as no answers */ }
  }
  const meta = obj[META_KEY] && typeof obj[META_KEY] === 'object' && !Array.isArray(obj[META_KEY]) ? obj[META_KEY] : {};
  const answers = {};
  for (const [k, v] of Object.entries(obj)) if (k !== META_KEY) answers[k] = v;
  return { answers, meta };
}

function packStored(answers, meta) {
  return JSON.stringify({ ...answers, [META_KEY]: meta || {} });
}

// Only answers to questions of this exam count, and only plain text
function cleanAnswers(exam, raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const answers = {};
  for (const q of exam.CBTQuestion) {
    const a = src[q.id];
    if (typeof a === 'string' && a.length <= 5000) answers[q.id] = a;
  }
  return answers;
}

// Score an attempt out of the exam's total marks. Every question carries its points; an essay earns what the
// teacher gave it and nothing until then.
function scoreAttempt(exam, answers, essayMarks = {}) {
  let earned = 0;
  let allPoints = 0;
  let correct = 0;
  let essayCount = 0;
  let essayMarked = 0;
  for (const q of exam.CBTQuestion) {
    allPoints += q.points;
    if (q.questionType === 'essay') {
      essayCount++;
      const m = essayMarks[q.id];
      if (typeof m === 'number' && Number.isFinite(m)) {
        essayMarked++;
        earned += Math.min(q.points, Math.max(0, m));
      }
      continue;
    }
    if (answers[q.id] !== undefined && answers[q.id] === q.correctOption) {
      earned += q.points;
      correct++;
    }
  }
  const total = Number(exam.totalMarks) > 0 ? Number(exam.totalMarks) : 100;
  return {
    score: allPoints > 0 ? round2((earned / allPoints) * total) : 0,
    correctCount: correct,
    essayCount,
    essayMarked,
    essayPending: essayCount > 0 && essayMarked < essayCount
  };
}

const isExpired = (exam, attempt, now = new Date()) =>
  Math.floor((now.getTime() - new Date(attempt.startedAt).getTime()) / 1000) > exam.durationMinutes * 60 + GRACE_SECONDS;

// Close an open attempt once. A second request at the same moment finds nothing to close.
async function closeAttempt(exam, attempt, answers, submittedAt, extraMeta = {}) {
  const meta = { ...parseStored(attempt.answers).meta, ...extraMeta };
  const s = scoreAttempt(exam, answers, meta.essayMarks || {});
  const closed = await prisma.cBTResult.updateMany({
    where: { id: attempt.id, submittedAt: null },
    data: {
      score: s.score,
      totalQuestions: exam.CBTQuestion.length,
      correctAnswers: s.correctCount,
      answers: packStored(answers, meta),
      submittedAt
    }
  });
  return { closed: closed.count > 0, ...s };
}

// Attempts whose time ran out without a submission (phone died, browser closed) are marked from the answers
// that were saved while the student wrote. `exam` must include its questions.
async function finalizeExpiredAttempts(req, exam, now = new Date()) {
  const open = await prisma.cBTResult.findMany({
    where: { examId: exam.id, schoolId: req.schoolId, submittedAt: null }
  });
  let count = 0;
  for (const a of open) {
    if (!isExpired(exam, a, now)) continue;
    const deadline = new Date(new Date(a.startedAt).getTime() + exam.durationMinutes * 60 * 1000);
    const { answers } = parseStored(a.answers);
    const r = await closeAttempt(exam, a, cleanAnswers(exam, answers), deadline, { autoClosed: true });
    if (r.closed) count++;
  }
  return count;
}

// ---- Small in-memory limiters (one server process) ----
function makeWindowCounter(windowMs) {
  const hits = new Map();
  const prune = (key, now) => {
    const list = (hits.get(key) || []).filter(t => now - t < windowMs);
    if (list.length) hits.set(key, list); else hits.delete(key);
    return list;
  };
  return {
    count: (key, now = Date.now()) => prune(key, now).length,
    add: (key, now = Date.now()) => { const l = prune(key, now); l.push(now); hits.set(key, l); },
    clear: (key) => hits.delete(key),
    reset: () => hits.clear()
  };
}
const TOKEN_MAX_FAILS = 6;
const tokenFails = makeWindowCounter(10 * 60 * 1000);
const progressHits = makeWindowCounter(60 * 1000);
const PROGRESS_PER_MINUTE = 30;

// Make sure a bank question is a proper question and return the values to store.
// A correct option typed in another letter case than the option ids is matched to the id.
function parseOptionList(options) {
  if (typeof options !== 'string') return options;
  try { return JSON.parse(options); } catch (e) { throw new HttpError(400, 'The options are not valid'); }
}
function matchCorrectOption(options, correct) {
  if (!Array.isArray(options) || typeof correct !== 'string') return correct;
  if (options.some(o => o && o.id === correct)) return correct;
  const hit = options.filter(o => o && typeof o.id === 'string' && o.id.toLowerCase() === correct.trim().toLowerCase());
  return hit.length === 1 ? hit[0].id : correct;
}
function normalizeBankQuestion(input) {
  const qType = input.questionType === 'essay' ? 'essay' : 'multiple_choice';
  if (qType === 'essay') {
    const q = normalizeQuestion({ ...input, questionType: 'essay' });
    const opts = input.options === undefined || input.options === null ? [] : input.options;
    return { ...q, options: typeof opts === 'string' ? opts : JSON.stringify(opts) };
  }
  const options = parseOptionList(input.options);
  const q = normalizeQuestion({
    ...input,
    questionType: 'multiple_choice',
    options,
    correctOption: matchCorrectOption(options, input.correctOption)
  });
  return { ...q, options: JSON.stringify(q.options) };
}

// A subject or class of this school only
async function assertSchoolSubjectClass(req, subjectId, classId) {
  if (subjectId !== undefined && subjectId !== null) {
    const sid = parseInt(subjectId, 10);
    const subject = Number.isInteger(sid) ? await prisma.subject.findFirst({ where: { id: sid, schoolId: req.schoolId } }) : null;
    if (!subject) throw new HttpError(400, 'Choose a subject of your school');
  }
  if (classId !== undefined && classId !== null && classId !== '') {
    const cid = parseInt(classId, 10);
    const cls = Number.isInteger(cid) ? await prisma.class.findFirst({ where: { id: cid, schoolId: req.schoolId } }) : null;
    if (!cls) throw new HttpError(400, 'Choose a class of your school');
  }
}



// Public Verification Endpoint for Scanned QR Code Result Card
router.get('/verify-result/:id', async (req, res) => {
  try {
    const resultId = parseInt(req.params.id);
    // Only a QR code printed by the school carries a valid signature; counting through ids confirms nothing
    if (!Number.isInteger(resultId) || !isValidVerify('cbt', resultId, '', req.query.t)) {
      return res.status(403).json({ valid: false, error: 'This verification link is not valid. Please scan the QR code printed on the result slip.' });
    }
    const result = await prisma.cBTResult.findUnique({
      where: { id: resultId },
      include: {
        CBTExam: {
          include: {
            Class: true,
            Subject: true,
            Term: true,
            AcademicSession: true
          }
        },
        Student: {
          include: {
            user: { select: { firstName: true, lastName: true } }
          }
        },
        School: { select: { name: true, logoUrl: true } }
      }
    });

    if (!result || !result.submittedAt) {
      return res.status(404).json({ valid: false, error: 'Result record not found' });
    }

    res.json({
      valid: true,
      resultId: result.id,
      schoolName: result.School?.name || 'School System',
      studentName: result.Student?.user ? `${result.Student.user.firstName} ${result.Student.user.lastName}` : result.Student?.name,
      admissionNumber: result.Student?.admissionNumber,
      examTitle: result.CBTExam?.title,
      subjectName: result.CBTExam?.Subject?.name,
      className: result.CBTExam?.Class?.name,
      termName: result.CBTExam?.Term?.name,
      academicSession: result.CBTExam?.AcademicSession?.name,
      score: result.score,
      totalMarks: result.CBTExam?.totalMarks || 100,
      totalQuestions: result.totalQuestions,
      correctAnswers: result.correctAnswers,
      submittedAt: result.submittedAt
    });
  } catch (error) {
    console.error('[CBT verify]', error);
    res.status(500).json({ valid: false, error: 'Could not verify this result right now' });
  }
});

// ============ TEACHER ROUTES ============

// Download Bulk Question Template (Excel .xlsx)
router.get('/template/questions', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const school = await prisma.school.findUnique({ where: { id: req.schoolId } });
    const schoolName = school?.name || 'SCHOOL MANAGEMENT SYSTEM';

    const workbook = new ExcelJS.Workbook();
    workbook.creator = schoolName;
    workbook.created = new Date();

    const worksheet = workbook.addWorksheet('CBT Questions');

    // Setup column widths
    worksheet.columns = [
      { width: 55 }, // Question Text
      { width: 25 }, // Option A
      { width: 25 }, // Option B
      { width: 25 }, // Option C
      { width: 25 }, // Option D
      { width: 32 }, // Correct Option
      { width: 12 }  // Points
    ];

    // Row 1: School Name Banner Header (Merged A1:G1)
    worksheet.mergeCells('A1:G1');
    const r1 = worksheet.getCell('A1');
    r1.value = schoolName.toUpperCase();
    r1.font = { name: 'Calibri', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
    r1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E1B4B' } };
    r1.alignment = { horizontal: 'center', vertical: 'middle' };
    worksheet.getRow(1).height = 36;

    // Row 2: Document Subtitle (Merged A2:G2)
    worksheet.mergeCells('A2:G2');
    const r2 = worksheet.getCell('A2');
    r2.value = 'COMPUTER BASED TESTING (CBT) & THEORY QUESTIONS IMPORT TEMPLATE';
    r2.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF475569' } };
    r2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    r2.alignment = { horizontal: 'center', vertical: 'middle' };
    worksheet.getRow(2).height = 24;

    // Row 3: Metadata & Instructions (Merged A3:G3)
    worksheet.mergeCells('A3:G3');
    const r3 = worksheet.getCell('A3');
    r3.value = `TEMPLATE METADATA: ${schoolName} | Generated: ${new Date().toLocaleDateString()} | INSTRUCTION: Enter questions below. For CBT, Correct Option must be a, b, c, or d. For Essay, leave options blank and set Correct Option to "essay".`;
    r3.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF334155' } };
    r3.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    r3.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    worksheet.getRow(3).height = 26;

    // Row 4: Blank spacing row
    worksheet.getRow(4).height = 10;

    // Row 5: Column Headers
    const headers = [
      'Question Text',
      'Option A',
      'Option B',
      'Option C',
      'Option D',
      'Correct Option (a, b, c, d, or essay)',
      'Points'
    ];

    const headerRow = worksheet.getRow(5);
    headerRow.height = 28;
    headers.forEach((headerText, colIndex) => {
      const cell = headerRow.getCell(colIndex + 1);
      cell.value = headerText;
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'medium', color: { argb: 'FF312E81' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
      };
    });

    // Sample Row 1: CBT Question
    const sample1 = worksheet.getRow(6);
    sample1.values = [
      'What is the capital of France?',
      'Berlin',
      'Madrid',
      'Paris',
      'London',
      'c',
      1
    ];

    // Sample Row 2: Essay Question
    const sample2 = worksheet.getRow(7);
    sample2.values = [
      'Explain the process of photosynthesis in green plants in detail.',
      '',
      '',
      '',
      '',
      'essay',
      5
    ];

    // Format Data Rows (6 & 7)
    [6, 7].forEach(rowNum => {
      const row = worksheet.getRow(rowNum);
      row.height = 24;
      for (let col = 1; col <= 7; col++) {
        const cell = row.getCell(col);
        cell.font = { name: 'Calibri', size: 10 };
        cell.alignment = { vertical: 'middle', wrapText: true };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
        };
      }
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=CBT_Questions_Template.xlsx');
    await workbook.xlsx.write(res);
  } catch (error) {
    sendError(res, error);
  }
});

// Bulk Upload Questions
router.post('/:id/questions/bulk', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), upload.single('file'), async (req, res) => {
  try {
    const examId = parseInt(req.params.id);
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    // Verify school and ownership
    await loadStaffExam(req, examId);
    await assertNoSubmissions(req, examId);

    const workbook = new ExcelJS.Workbook();
    let rows = [];

    if (req.file.originalname.endsWith('.csv')) {
      const csvStr = req.file.buffer.toString();
      const stream = require('stream');
      const bufferStream = new stream.PassThrough();
      bufferStream.end(req.file.buffer);
      await workbook.csv.read(bufferStream);
    } else {
      await workbook.xlsx.load(req.file.buffer);
    }

    const worksheet = workbook.worksheets[0];
    let headerRowNumber = 1;

    // Find the row containing column headers
    worksheet.eachRow((row, rowNumber) => {
      const firstCell = row.getCell(1).value?.toString()?.toLowerCase() || '';
      if (firstCell.includes('question text') || firstCell.includes('question')) {
        headerRowNumber = rowNumber;
      }
    });

    const headerRow = worksheet.getRow(headerRowNumber);
    const expectedHeaders = ['Question Text', 'Option A', 'Option B', 'Option C', 'Option D', 'Correct Option'];
    const actualHeaders = [
      headerRow.getCell(1).value?.toString() || '',
      headerRow.getCell(2).value?.toString() || '',
      headerRow.getCell(3).value?.toString() || '',
      headerRow.getCell(4).value?.toString() || '',
      headerRow.getCell(5).value?.toString() || '',
      headerRow.getCell(6).value?.toString() || ''
    ];

    const isValidHeader = expectedHeaders.every((h, i) => actualHeaders[i].toLowerCase().includes(h.toLowerCase()));
    if (!isValidHeader) {
      return res.status(400).json({ error: 'Invalid file format. Please use the correct CBT Questions Template.' });
    }

    worksheet.eachRow((row, rowNumber) => {
      if (rowNumber <= headerRowNumber) return; // Skip title, metadata & header rows

      const questionText = row.getCell(1).value?.toString()?.trim();
      const optA = row.getCell(2).value?.toString()?.trim() || '';
      const optB = row.getCell(3).value?.toString()?.trim() || '';
      const optC = row.getCell(4).value?.toString()?.trim() || '';
      const optD = row.getCell(5).value?.toString()?.trim() || '';
      const correct = row.getCell(6).value?.toString()?.trim()?.toLowerCase();
      const points = parseFloat(row.getCell(7).value) || 1;

      if (questionText && correct) {
        const isEssay = correct === 'essay';
        if (!isEssay && (!optA || !optB || !optC || !optD || !['a', 'b', 'c', 'd'].includes(correct))) return;

        rows.push({
          questionText,
          questionType: isEssay ? 'essay' : 'multiple_choice',
          options: isEssay ? [] : [
            { id: 'a', text: optA },
            { id: 'b', text: optB },
            { id: 'c', text: optC },
            { id: 'd', text: optD }
          ],
          correctOption: isEssay ? 'essay' : correct,
          points
        });
      }
    });

    if (rows.length === 0) return res.status(400).json({ error: 'No valid questions found in file' });

    const { saveToBank } = req.body;
    const saveToBankBool = saveToBank === 'true' || saveToBank === true;

    // Transaction to create questions (and optionally bank questions)
    const result = await prisma.$transaction(async (tx) => {
      const createdQuestions = await Promise.all(
        rows.map(q => tx.cBTQuestion.create({
          data: {
            schoolId: req.schoolId,
            examId,
            questionText: q.questionText,
            options: JSON.stringify(q.options),
            correctOption: q.correctOption,
            points: q.points
          }
        }))
      );

      if (saveToBankBool) {
        await Promise.all(
          rows.map(q => tx.cBTQuestionBank.create({
            data: {
              schoolId: req.schoolId,
              teacherId: req.user.id,
              subjectId: exam.subjectId,
              classId: exam.classId,
              questionText: q.questionText,
              options: JSON.stringify(q.options),
              correctOption: q.correctOption,
              points: q.points
            }
          }))
        );
      }

      return createdQuestions;
    });

    res.json({
      message: `Successfully imported ${result.length} questions${saveToBankBool ? ' and saved to bank' : ''}`,
      count: result.length
    });

    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'IMPORT',
      resource: 'CBT_QUESTIONS',
      details: { examId, count: result.length },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Bulk upload error:', error);
    sendError(res, error);
  }
});

// Get all exams created by teacher or all for admin/principal
router.get('/teacher', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const { termId } = req.query;
    const where = { schoolId: req.schoolId };
    if (req.user.role === 'teacher') {
      where.teacherId = req.user.id;
    }
    if (termId) {
      where.termId = parseInt(termId);
    }

    const exams = await prisma.cBTExam.findMany({
      where,
      include: {
        Class: true,
        Subject: true,
        _count: {
          select: {
            CBTQuestion: { where: { schoolId: req.schoolId } },
            CBTResult: { where: { schoolId: req.schoolId, submittedAt: { not: null } } }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    // Normalize for frontend compatibility
    const normalized = exams.map(e => ({
      ...e,
      class: e.Class,
      subject: e.Subject,
      _count: { questions: e._count?.CBTQuestion || 0, results: e._count?.CBTResult || 0 },
      Class: undefined,
      Subject: undefined
    }));

    res.json(normalized);
  } catch (error) {
    sendError(res, error);
  }
});

// Create Exam (Admin/Principal/Teacher)
router.post('/', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const {
      description, classId, subjectId,
      examType, randomizeQuestions, randomizeOptions, token
    } = req.body;
    const input = normalizeExamInput(req.body);
    const classIdInt = parseInt(classId, 10);
    const subjectIdInt = parseInt(subjectId, 10);
    if (!Number.isInteger(classIdInt) || !Number.isInteger(subjectIdInt)) {
      return res.status(400).json({ error: 'Choose a class and a subject' });
    }
    // The class and subject must belong to this school
    const [classRow, subjectRow] = await Promise.all([
      prisma.class.findFirst({ where: { id: classIdInt, schoolId: req.schoolId }, select: { id: true } }),
      prisma.subject.findFirst({ where: { id: subjectIdInt, schoolId: req.schoolId }, select: { id: true } })
    ]);
    if (!classRow || !subjectRow) return res.status(400).json({ error: 'Class or subject not found in this school' });

    // Validation for teachers
    if (req.user.role === 'teacher') {
      const assignment = await prisma.teacherAssignment.findFirst({
        where: {
          schoolId: req.schoolId,
          teacherId: req.user.id,
          classSubject: {
            classId: classIdInt,
            subjectId: subjectIdInt
          }
        }
      });
      if (!assignment) {
        return res.status(403).json({ error: 'You are not assigned to teach this subject in this class' });
      }
    }

    // Get current session and term
    const currentSession = await prisma.academicSession.findFirst({
      where: {
        isCurrent: true,
        schoolId: req.schoolId
      }
    });
    const currentTerm = await prisma.term.findFirst({
      where: {
        isCurrent: true,
        schoolId: req.schoolId
      }
    });

    if (!currentSession || !currentTerm) {
      return res.status(400).json({ error: 'No active session or term found for this school' });
    }

    const exam = await prisma.cBTExam.create({
      data: {
        schoolId: req.schoolId,
        title: input.title,
        description,
        classId: classIdInt,
        subjectId: subjectIdInt,
        teacherId: req.user.id,
        academicSessionId: currentSession.id,
        termId: currentTerm.id,
        durationMinutes: input.durationMinutes,
        totalMarks: input.totalMarks,
        startDate: input.startDate,
        endDate: input.endDate,
        isPublished: false,
        randomizeQuestions: randomizeQuestions !== undefined ? !!randomizeQuestions : true,
        randomizeOptions: randomizeOptions !== undefined ? !!randomizeOptions : true,
        examType: examType || 'examination',
        token: token || null
      }
    });

    res.json(exam);
  } catch (error) {
    sendError(res, error);
  }
});

// Update Exam Details
router.put('/:id', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const examId = parseInt(req.params.id);
    const {
      description,
      examType, randomizeQuestions, randomizeOptions, token
    } = req.body;

    const current = await loadStaffExam(req, examId);
    const input = normalizeExamInput(req.body, true);

    // Once students have started or handed in, the length and the total marks are fixed
    const changesLength = input.durationMinutes !== undefined && input.durationMinutes !== current.durationMinutes;
    const changesMarks = input.totalMarks !== undefined && Number(input.totalMarks) !== Number(current.totalMarks);
    if (changesLength || changesMarks) {
      const attempts = await prisma.cBTResult.count({ where: { examId, schoolId: req.schoolId } });
      if (attempts > 0) {
        throw new HttpError(409, 'Students have already started or submitted this exam, so its duration and total marks cannot change now.');
      }
    }

    const updated = await prisma.cBTExam.update({
      where: { id: examId },
      data: {
        title: input.title,
        description,
        durationMinutes: input.durationMinutes,
        totalMarks: input.totalMarks,
        startDate: input.startDate,
        endDate: input.endDate,
        examType,
        randomizeQuestions: randomizeQuestions !== undefined ? !!randomizeQuestions : undefined,
        randomizeOptions: randomizeOptions !== undefined ? !!randomizeOptions : undefined,
        token: token !== undefined ? (token || null) : undefined
      }
    });

    res.json(updated);
  } catch (error) {
    sendError(res, error);
  }
});

// Add Questions to Exam (Admin/Principal/Teacher)
router.post('/:id/questions', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const examId = parseInt(req.params.id);
    const { saveToBank } = req.body;

    // Verify ownership
    const exam = await loadStaffExam(req, examId);
    if (!Array.isArray(req.body.questions) || req.body.questions.length === 0 || req.body.questions.length > 500) {
      return res.status(400).json({ error: 'Send between 1 and 500 questions' });
    }
    const questions = req.body.questions.map(normalizeQuestion);
    await assertNoSubmissions(req, examId);

    // ... inside transaction ...
    const createdQuestions = await prisma.$transaction(async (tx) => {
      const examQuestions = await Promise.all(
        questions.map(q => tx.cBTQuestion.create({
          data: {
            schoolId: req.schoolId,
            examId,
            questionText: q.questionText,
            questionType: q.questionType,
            options: JSON.stringify(q.options), // array [{"id":"a", "text":"..."}]
            correctOption: q.correctOption,
            points: q.points
          }
        }))
      );

      if (saveToBank) {
        await Promise.all(
          questions.map(q => tx.cBTQuestionBank.create({
            data: {
              schoolId: req.schoolId,
              teacherId: req.user.id,
              subjectId: exam.subjectId,
              classId: exam.classId,
              questionText: q.questionText,
              questionType: q.questionType,
              options: JSON.stringify(q.options),
              correctOption: q.correctOption,
              points: q.points
            }
          }))
        );
      }

      return examQuestions;
    });

    res.json(createdQuestions);

    // Log action
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'CREATE',
      resource: 'CBT_QUESTIONS',
      details: {
        examId: examId,
        count: createdQuestions.length
      },
      ipAddress: req.ip
    });
  } catch (error) {
    sendError(res, error);
  }
});


// Update a question
router.put('/:id/questions/:questionId', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const examId = parseInt(req.params.id);
    const qId = parseInt(req.params.questionId);
    await loadStaffExam(req, examId);
    const q = normalizeQuestion(req.body);
    await assertNoSubmissions(req, examId);

    // The question must belong to this exam
    const found = await prisma.cBTQuestion.findFirst({ where: { id: qId, examId, schoolId: req.schoolId }, select: { id: true } });
    if (!found) return res.status(404).json({ error: 'Question not found in this exam' });

    const updated = await prisma.cBTQuestion.update({
      where: { id: qId },
      data: {
        questionText: q.questionText,
        questionType: q.questionType,
        options: JSON.stringify(q.options),
        correctOption: q.correctOption,
        points: q.points
      }
    });
    res.json(updated);
  } catch (error) {
    sendError(res, error);
  }
});

// Delete a single question
router.delete('/:id/questions/:questionId', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const examId = parseInt(req.params.id);
    const qId = parseInt(req.params.questionId);
    await loadStaffExam(req, examId);
    await assertNoSubmissions(req, examId);
    const found = await prisma.cBTQuestion.findFirst({ where: { id: qId, examId, schoolId: req.schoolId }, select: { id: true } });
    if (!found) return res.status(404).json({ error: 'Question not found in this exam' });
    await prisma.cBTQuestion.delete({ where: { id: qId } });
    res.json({ message: 'Question deleted' });
  } catch (error) {
    sendError(res, error);
  }
});

// Publish Exam (Admin/Principal/Teacher)
router.put('/:id/publish', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const examId = parseInt(req.params.id);
    const { isPublished } = req.body;
    if (typeof isPublished !== 'boolean') return res.status(400).json({ error: 'isPublished must be true or false' });

    await loadStaffExam(req, examId);
    if (isPublished) {
      const questionCount = await prisma.cBTQuestion.count({ where: { examId, schoolId: req.schoolId } });
      if (questionCount === 0) return res.status(400).json({ error: 'Add at least one question before publishing' });
    }

    const updatedExam = await prisma.cBTExam.update({
      where: { id: examId },
      data: { isPublished }
    });
    res.json(updatedExam);

    // Log action
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'PUBLISH',
      resource: 'CBT_EXAM',
      details: {
        examId: examId,
        isPublished
      },
      ipAddress: req.ip
    });
  } catch (error) {
    sendError(res, error);
  }
});

// ============ STUDENT ROUTES ============

// Get Available Exams for Student
router.get('/student/available', authenticate, authorize(['student']), async (req, res) => {
  try {
    // Get student's class
    const student = await prisma.student.findFirst({
      where: {
        userId: req.user.id,
        schoolId: req.schoolId
      },
      include: { classModel: true }
    });

    if (!student || !student.classId) {
      return res.json([]);
    }

    // Get current active term for the school
    const currentTerm = await prisma.term.findFirst({
      where: { schoolId: req.schoolId, isCurrent: true }
    });

    // Only exams of the current term. With no current term set, old exams must not come back, so only
    // exams that have not ended are listed.
    const termWhere = currentTerm
      ? { termId: currentTerm.id }
      : { OR: [{ endDate: null }, { endDate: { gte: new Date() } }] };

    const availableExams = await prisma.cBTExam.findMany({
      where: {
        schoolId: req.schoolId,
        classId: student.classId,
        isPublished: true,
        ...termWhere
      },
      include: {
        Subject: true,
        CBTResult: {
          where: {
            studentId: student.id,
            schoolId: req.schoolId
          }
        }
      }
    });

    // Normalize for frontend compatibility
    const normalized = availableExams.map(e => ({
      ...e,
      subject: e.Subject,
      results: e.CBTResult.filter(r => r.submittedAt),
      inProgress: e.CBTResult.some(r => !r.submittedAt),
      hasToken: !!e.token, // Return hasToken boolean securely
      token: undefined,    // Strip the secret token so students can't inspect it!
      Subject: undefined,
      CBTResult: undefined
    }));

    res.json(normalized);
  } catch (error) {
    sendError(res, error);
  }
});

// ============ QUESTION BANK ROUTES ============

// Upload Question Attachment (Images / Diagrams)
router.post('/bank/upload-attachment', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), upload.single('attachment'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const attachmentUrl = await uploadFile(req.file, 'questions');
    res.json({ attachmentUrl });
  } catch (error) {
    console.error('Question attachment upload error:', error);
    sendError(res, error);
  }
});

// Get Questions from Bank
router.get('/bank', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const { subjectId, teacherId, classId, questionType } = req.query;
    const where = { schoolId: req.schoolId };

    if (subjectId && !isNaN(parseInt(subjectId))) where.subjectId = parseInt(subjectId);
    if (classId && !isNaN(parseInt(classId))) where.classId = parseInt(classId);
    if (questionType && ['multiple_choice', 'essay'].includes(questionType)) {
      where.questionType = questionType;
    }

    // Teachers usually only see their own bank questions unless they are admin
    if (req.user.role === 'teacher') {
      where.teacherId = req.user.id;
    } else if (teacherId && !isNaN(parseInt(teacherId))) {
      where.teacherId = parseInt(teacherId);
    }

    const questions = await prisma.cBTQuestionBank.findMany({
      where,
      include: {
        Subject: true,
        User: {
          select: { firstName: true, lastName: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    // Normalize relation names for frontend compatibility
    const normalized = questions.map(q => ({
      ...q,
      subject: q.Subject,
      teacher: q.User,
      Subject: undefined,
      User: undefined
    }));

    res.json(normalized);
  } catch (error) {
    console.error('Question bank fetch error:', error);
    sendError(res, error);
  }
});

// Add Single Question to Bank
router.post('/bank', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const { subjectId, classId } = req.body;
    if (!subjectId) throw new HttpError(400, 'Subject is required');
    await assertSchoolSubjectClass(req, subjectId, classId || null);

    // Same checks as a question typed straight into an exam
    const q = normalizeBankQuestion(req.body);

    const newBankQuestion = await prisma.cBTQuestionBank.create({
      data: {
        schoolId: req.schoolId,
        teacherId: req.user.id,
        subjectId: parseInt(subjectId),
        classId: classId ? parseInt(classId) : null,
        questionText: q.questionText,
        questionType: q.questionType,
        options: q.options,
        correctOption: q.correctOption,
        points: q.points
      },
      include: {
        Subject: true,
        User: {
          select: { firstName: true, lastName: true }
        }
      }
    });

    const normalized = {
      ...newBankQuestion,
      subject: newBankQuestion.Subject,
      teacher: newBankQuestion.User,
      Subject: undefined,
      User: undefined
    };

    res.json(normalized);
  } catch (error) {
    console.error('Create bank question error:', error);
    sendError(res, error);
  }
});

// Update Question in Bank
router.put('/bank/:id', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new HttpError(400, 'Invalid question ID');

    // Only a question of this school
    const existing = await prisma.cBTQuestionBank.findFirst({ where: { id, schoolId: req.schoolId } });
    if (!existing) throw new HttpError(404, 'Question not found');

    if (req.user.role === 'teacher' && existing.teacherId !== req.user.id) {
      throw new HttpError(403, 'Unauthorized to edit this question');
    }

    const { subjectId, classId, questionText, questionType, options, correctOption, points } = req.body;
    await assertSchoolSubjectClass(req, subjectId || null, classId || null);

    const q = normalizeBankQuestion({
      questionText: questionText !== undefined ? questionText : existing.questionText,
      questionType: questionType || existing.questionType,
      options: options !== undefined ? options : existing.options,
      correctOption: correctOption !== undefined ? correctOption : existing.correctOption,
      points: points !== undefined ? points : existing.points
    });

    const updated = await prisma.cBTQuestionBank.update({
      where: { id },
      data: {
        subjectId: subjectId ? parseInt(subjectId) : existing.subjectId,
        classId: classId !== undefined ? (classId ? parseInt(classId) : null) : existing.classId,
        questionText: q.questionText,
        questionType: q.questionType,
        options: q.options,
        correctOption: q.correctOption,
        points: q.points
      },
      include: {
        Subject: true,
        User: {
          select: { firstName: true, lastName: true }
        }
      }
    });

    const normalized = {
      ...updated,
      subject: updated.Subject,
      teacher: updated.User,
      Subject: undefined,
      User: undefined
    };

    res.json(normalized);

  } catch (error) {
    console.error('Update bank question error:', error);
    sendError(res, error);
  }
});

// Bulk Upload to Question Bank
router.post('/bank/upload', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const { subjectId, classId } = req.body;

    if (!subjectId) return res.status(400).json({ error: 'Subject is required' });

    const workbook = new ExcelJS.Workbook();
    let rows = [];

    if (req.file.originalname.endsWith('.csv')) {
      const stream = require('stream');
      const bufferStream = new stream.PassThrough();
      bufferStream.end(req.file.buffer);
      await workbook.csv.read(bufferStream);
    } else {
      await workbook.xlsx.load(req.file.buffer);
    }

    const worksheet = workbook.worksheets[0];
    let headerRowNumber = 1;

    // Find the row containing column headers
    worksheet.eachRow((row, rowNumber) => {
      const firstCell = row.getCell(1).value?.toString()?.toLowerCase() || '';
      if (firstCell.includes('question text') || firstCell.includes('question')) {
        headerRowNumber = rowNumber;
      }
    });

    const headerRow = worksheet.getRow(headerRowNumber);
    const expectedHeaders = ['Question Text', 'Option A', 'Option B', 'Option C', 'Option D', 'Correct Option'];
    const actualHeaders = [
      headerRow.getCell(1).value?.toString() || '',
      headerRow.getCell(2).value?.toString() || '',
      headerRow.getCell(3).value?.toString() || '',
      headerRow.getCell(4).value?.toString() || '',
      headerRow.getCell(5).value?.toString() || '',
      headerRow.getCell(6).value?.toString() || ''
    ];

    const isValidHeader = expectedHeaders.every((h, i) => actualHeaders[i].toLowerCase().includes(h.toLowerCase()));
    if (!isValidHeader) {
      return res.status(400).json({ error: 'Invalid file format. Please use the correct CBT Questions Template.' });
    }

    worksheet.eachRow((row, rowNumber) => {
      if (rowNumber <= headerRowNumber) return; // Skip title, metadata & header rows

      const questionText = row.getCell(1).value?.toString()?.trim();
      const optA = row.getCell(2).value?.toString()?.trim() || '';
      const optB = row.getCell(3).value?.toString()?.trim() || '';
      const optC = row.getCell(4).value?.toString()?.trim() || '';
      const optD = row.getCell(5).value?.toString()?.trim() || '';
      const correct = row.getCell(6).value?.toString()?.trim()?.toLowerCase();
      const points = parseFloat(row.getCell(7).value) || 1;

      if (questionText && correct) {
        const isEssay = correct === 'essay';
        if (!isEssay && (!optA || !optB || !optC || !optD || !['a', 'b', 'c', 'd'].includes(correct))) return;

        rows.push({
          questionText,
          questionType: isEssay ? 'essay' : 'multiple_choice',
          options: isEssay ? '[]' : JSON.stringify([
            { id: 'a', text: optA },
            { id: 'b', text: optB },
            { id: 'c', text: optC },
            { id: 'd', text: optD }
          ]),
          correctOption: isEssay ? 'essay' : correct,
          points
        });
      }
    });

    if (rows.length === 0) return res.status(400).json({ error: 'No valid questions found in file' });

    // Transaction to create bank questions
    const createdQuestions = await prisma.$transaction(
      rows.map(q => prisma.cBTQuestionBank.create({
        data: {
          schoolId: req.schoolId,
          teacherId: req.user.id,
          subjectId: parseInt(subjectId),
          classId: classId ? parseInt(classId) : null,
          questionText: q.questionText,
          questionType: q.questionType,
          options: q.options,
          correctOption: q.correctOption,
          points: q.points
        }
      }))
    );

    res.json({ message: `Successfully added ${createdQuestions.length} questions to bank`, count: createdQuestions.length });

    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'IMPORT',
      resource: 'CBT_BANK',
      details: { subjectId, count: createdQuestions.length },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Bank upload error:', error);
    sendError(res, error);
  }
});

// Download Question Bank (CSV) - Admin/Principal only for all, teachers for theirs
router.get('/bank/download', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const { subjectId } = req.query;
    const where = { schoolId: req.schoolId };
    if (subjectId && !isNaN(parseInt(subjectId))) where.subjectId = parseInt(subjectId);
    if (req.user.role === 'teacher') where.teacherId = req.user.id;

    const questions = await prisma.cBTQuestionBank.findMany({
      where,
      include: { Subject: true, User: true }
    });

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Question Bank');

    worksheet.columns = [
      { header: 'Subject', key: 'subject', width: 20 },
      { header: 'Question Text', key: 'questionText', width: 50 },
      { header: 'Option A', key: 'a', width: 25 },
      { header: 'Option B', key: 'b', width: 25 },
      { header: 'Option C', key: 'c', width: 25 },
      { header: 'Option D', key: 'd', width: 25 },
      { header: 'Correct Option', key: 'correctOption', width: 15 },
      { header: 'Points', key: 'points', width: 10 },
      { header: 'Created By', key: 'teacher', width: 20 }
    ];

    questions.forEach(q => {
      let opts = [];
      let guide = '';
      try {
        if (typeof q.options === 'string') {
          const parsed = JSON.parse(q.options);
          if (Array.isArray(parsed)) opts = parsed;
          else if (parsed && typeof parsed === 'object') guide = parsed.markingGuide || '';
        } else if (Array.isArray(q.options)) {
          opts = q.options;
        } else if (q.options && typeof q.options === 'object') {
          guide = q.options.markingGuide || '';
        }
      } catch (e) {}

      const isEssay = q.questionType === 'essay';

      worksheet.addRow({
        subject: q.Subject?.name || 'N/A',
        questionText: q.questionText,
        a: isEssay ? (guide ? `[Marking Guide]: ${guide}` : 'Theory / Essay Paper') : (Array.isArray(opts) ? opts.find(o => o.id === 'a')?.text || '' : ''),
        b: isEssay ? '' : (Array.isArray(opts) ? opts.find(o => o.id === 'b')?.text || '' : ''),
        c: isEssay ? '' : (Array.isArray(opts) ? opts.find(o => o.id === 'c')?.text || '' : ''),
        d: isEssay ? '' : (Array.isArray(opts) ? opts.find(o => o.id === 'd')?.text || '' : ''),
        correctOption: q.correctOption,
        points: q.points,
        teacher: q.User ? `${q.User.firstName} ${q.User.lastName}` : 'Unknown'
      });
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=CBT_Question_Bank.xlsx');
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('Bank download error:', error);
    sendError(res, error);
  }
});

// Bulk Delete Questions by Subject from Bank
// IMPORTANT: This must come BEFORE /bank/:id to prevent Express matching 'subject' as an id
router.delete('/bank/subject/:subjectId', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const subjectId = parseInt(req.params.subjectId);
    if (isNaN(subjectId)) return res.status(400).json({ error: 'Invalid subject ID' });

    const where = {
      schoolId: req.schoolId,
      subjectId: subjectId
    };

    if (req.user.role === 'teacher') {
      where.teacherId = req.user.id;
    }

    const { count } = await prisma.cBTQuestionBank.deleteMany({ where });
    res.json({ message: `Successfully deleted ${count} questions from bank`, count });

    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'DELETE',
      resource: 'CBT_BANK_SUBJECT',
      details: { subjectId, count },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Bulk delete by subject error:', error);
    sendError(res, error);
  }
});

// Delete Question from Bank
router.delete('/bank/:id', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid question ID' });

    // Only a question of this school
    const question = await prisma.cBTQuestionBank.findFirst({ where: { id, schoolId: req.schoolId } });

    if (!question) return res.status(404).json({ error: 'Question not found' });
    if (req.user.role === 'teacher' && question.teacherId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    await prisma.cBTQuestionBank.delete({ where: { id } });
    res.json({ message: 'Question deleted from bank' });
  } catch (error) {
    sendError(res, error);
  }
});

// Delete Exam (Admin/Principal/Teacher)
router.delete('/:id', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const examId = parseInt(req.params.id);
    await loadStaffExam(req, examId);
    const resultCount = await prisma.cBTResult.count({ where: { examId, schoolId: req.schoolId } });
    if (resultCount > 0) {
      return res.status(409).json({ error: `This exam has ${resultCount} student result(s). Delete those results first.` });
    }
    await prisma.cBTExam.delete({ where: { id: examId } });
    res.json({ message: 'Exam deleted' });

    // Log action
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'DELETE',
      resource: 'CBT_EXAM',
      details: {
        examId: examId
      },
      ipAddress: req.ip
    });
  } catch (error) {
    sendError(res, error);
  }
});

// Get Exam Details (with questions for teacher)
router.get('/:id', authenticate, async (req, res) => {
  try {
    // Only exam staff may read an exam with its answers. Students start an exam with POST /:id/start,
    // which also starts their clock; parents and other roles have no reason to open it.
    if (!EXAM_STAFF.includes(req.user.role)) {
      return res.status(403).json({ error: 'You are not allowed to open this exam this way' });
    }
    const examId = parseInt(req.params.id);
    const exam = await loadStaffExam(req, examId, {
      include: {
        CBTQuestion: { where: { schoolId: req.schoolId } },
        Class: true,
        Subject: true
      }
    });

    // Normalize relation names for frontend
    res.json({
      ...exam,
      questions: exam.CBTQuestion,
      class: exam.Class,
      subject: exam.Subject,
      CBTQuestion: undefined,
      Class: undefined,
      Subject: undefined
    });
  } catch (error) {
    sendError(res, error);
  }
});

// Get Exam Results (Teacher/Admin/Principal View)
router.get('/:id/results', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const examId = parseInt(req.params.id);

    // Verify ownership/access
    const exam = await prisma.cBTExam.findFirst({
      where: {
        id: examId,
        schoolId: req.schoolId
      },
      include: { Class: true, Subject: true, CBTQuestion: { where: { schoolId: req.schoolId } } }
    });

    if (!exam) return res.status(404).json({ error: 'Exam not found' });
    if (req.user.role === 'teacher' && exam.teacherId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    // Attempts that ran out of time without a submission are closed and marked first
    await finalizeExpiredAttempts(req, exam);

    const results = await prisma.cBTResult.findMany({
      where: {
        examId,
        schoolId: req.schoolId,
        submittedAt: { not: null }
      },
      include: {
        Student: {
          include: {
            user: {
              select: {
                firstName: true,
                lastName: true,
                schoolId: true
              }
            }
          }
        }
      },
      orderBy: { score: 'desc' }
    });

    // Normalize
    const normalizedExam = { ...exam, class: exam.Class, subject: exam.Subject, Class: undefined, Subject: undefined, CBTQuestion: undefined };
    const normalizedResults = results.map(r => {
      const st = parseStored(r.answers);
      const sc = scoreAttempt(exam, cleanAnswers(exam, st.answers), st.meta.essayMarks || {});
      return {
        ...r,
        answers: JSON.stringify(st.answers),
        leaves: st.meta.leaves || 0,
        essayPending: sc.essayPending,
        autoClosed: !!st.meta.autoClosed,
        student: r.Student,
        Student: undefined,
        verifyToken: signVerify('cbt', r.id, '')
      };
    });

    res.json({ exam: normalizedExam, results: normalizedResults });
  } catch (error) {
    sendError(res, error);
  }
});

// Download Exam Results (CSV - Admin/Principal/Teacher)
router.get('/:id/results/download', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const examId = parseInt(req.params.id);

    const [exam, schoolSettings] = await Promise.all([
      prisma.cBTExam.findFirst({
        where: { id: examId, schoolId: req.schoolId },
        include: {
          Class: true,
          Subject: true,
          AcademicSession: true,
          Term: true,
          School: true,
          CBTQuestion: { where: { schoolId: req.schoolId } }
        }
      }),
      prisma.school.findUnique({
        where: { id: req.schoolId }
      })
    ]);

    if (!exam) return res.status(404).json({ error: 'Exam not found' });
    if (req.user.role === 'teacher' && exam.teacherId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized' });
    }
    await finalizeExpiredAttempts(req, exam);

    const results = await prisma.cBTResult.findMany({
      where: { examId, schoolId: req.schoolId, submittedAt: { not: null } },
      include: {
        Student: {
          include: {
            user: {
              select: { firstName: true, lastName: true }
            }
          }
        }
      },
      orderBy: { score: 'desc' }
    });

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('CBT Results');

    const schoolName = schoolSettings?.name || exam.School?.name || 'SCHOOL MANAGEMENT SYSTEM';
    const examTitle = exam.title || 'CBT Assessment';
    const subjectName = exam.Subject?.name || 'N/A';
    const className = exam.Class?.name || 'N/A';
    const termName = exam.Term?.name || 'N/A';
    const sessionName = exam.AcademicSession?.name || 'N/A';

    // 1. School Header Row (Row 1)
    const titleRow = worksheet.addRow([schoolName.toUpperCase()]);
    worksheet.mergeCells('A1:K1');
    titleRow.font = { name: 'Calibri', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
    titleRow.alignment = { horizontal: 'center', vertical: 'middle' };
    titleRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
    titleRow.height = 36;

    // 2. Subheader Row (Row 2)
    const subTitleRow = worksheet.addRow(['CBT EXAMINATION & ASSESSMENT RESULTS REPORT']);
    worksheet.mergeCells('A2:K2');
    subTitleRow.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF1E3A8A' } };
    subTitleRow.alignment = { horizontal: 'center', vertical: 'middle' };
    subTitleRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
    subTitleRow.height = 24;

    // 3. Blank Row (Row 3)
    worksheet.addRow([]);

    // 4. Metadata Block (Rows 4 - 6)
    const totalQCount = results[0]?.totalQuestions || exam.totalMarks || 'N/A';
    worksheet.addRow(['Exam Title:', examTitle, '', 'Academic Session:', sessionName, '', 'Total Questions:', totalQCount]);
    worksheet.addRow(['Subject Name:', subjectName, '', 'Term:', termName, '', 'Time Allowed:', `${exam.durationMinutes || 60} Minutes`]);
    worksheet.addRow(['Class Level:', className, '', 'Total Candidates:', results.length, '', 'Total Obtainable Score:', exam.totalMarks || 100]);

    // Style Metadata block
    for (let r = 4; r <= 6; r++) {
      const row = worksheet.getRow(r);
      row.font = { name: 'Calibri', size: 10 };
      [1, 4, 7].forEach(colIdx => {
        const cell = row.getCell(colIdx);
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF334155' } };
      });
      [2, 5, 8].forEach(colIdx => {
        const cell = row.getCell(colIdx);
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
      });
    }

    // 5. Statistics Summary Box Header (Row 7 to 9)
    worksheet.addRow([]); // Row 7 blank
    
    const totalCandidates = results.length;
    const scoresArr = results.map(r => r.score);
    const avgScore = totalCandidates > 0 ? (scoresArr.reduce((a, b) => a + b, 0) / totalCandidates).toFixed(1) : 0;
    const maxScore = totalCandidates > 0 ? Math.max(...scoresArr) : 0;
    const minScore = totalCandidates > 0 ? Math.min(...scoresArr) : 0;
    const passCount = results.filter(r => (exam.totalMarks > 0 ? (r.score / exam.totalMarks) >= 0.5 : r.score >= 50)).length;
    const failCount = totalCandidates - passCount;

    const statsHeader = worksheet.addRow(['EXAM PERFORMANCE SUMMARY']);
    worksheet.mergeCells('A9:K9');
    statsHeader.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    statsHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    statsHeader.alignment = { horizontal: 'left', vertical: 'middle' };
    statsHeader.height = 22;

    const statsRow = worksheet.addRow([
      `Candidates: ${totalCandidates}`,
      `Class Avg: ${avgScore}`,
      `Highest Score: ${maxScore}`,
      `Lowest Score: ${minScore}`,
      `Pass Rate: ${totalCandidates > 0 ? ((passCount / totalCandidates) * 100).toFixed(1) : 0}% (${passCount} Passed / ${failCount} Failed)`
    ]);
    worksheet.mergeCells('E10:K10');
    statsRow.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };

    worksheet.addRow([]); // Row 11 blank

    // 6. Data Table Headers (Row 12)
    const tableHeaderRow = worksheet.addRow([
      'S/N',
      'Student Name',
      'Admission Number',
      'Total Questions',
      'Passed (Correct)',
      'Failed (Incorrect)',
      'Unattempted (Skipped)',
      'Score Obtained',
      'Percentage (%)',
      'Time Taken',
      'Submission Date & Time'
    ]);

    tableHeaderRow.height = 28;
    tableHeaderRow.eachCell((cell) => {
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FF94A3B8' } },
        bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
        left: { style: 'thin', color: { argb: 'FF334155' } },
        right: { style: 'thin', color: { argb: 'FF334155' } }
      };
    });

    // 7. Add Data Rows (Row 13+)
    results.forEach((r, index) => {
      const studentName = r.Student?.user 
        ? `${r.Student.user.firstName} ${r.Student.user.lastName}` 
        : (r.Student?.name || 'N/A');
      const admissionNum = r.Student?.admissionNumber || 'N/A';
      
      const totalQ = r.totalQuestions || 0;
      const correctQ = r.correctAnswers || 0;

      // Parse answers to compute attempted vs unattempted
      let attemptedCount = correctQ;
      if (r.answers) {
        try {
          const parsed = parseStored(r.answers).answers;
          attemptedCount = Object.keys(parsed).filter(k => parsed[k] !== undefined && parsed[k] !== null && parsed[k] !== '').length;
        } catch (e) {}
      } else {
        attemptedCount = totalQ;
      }

      const unattemptedQ = Math.max(0, totalQ - attemptedCount);
      const failedQ = Math.max(0, attemptedCount - correctQ);

      const percentage = exam.totalMarks > 0 ? ((r.score / exam.totalMarks) * 100).toFixed(2) : '0.00';

      // Compute Total Time Taken
      let timeTakenStr = 'N/A';
      if (r.startedAt && r.submittedAt) {
        const start = new Date(r.startedAt).getTime();
        const end = new Date(r.submittedAt).getTime();
        const diffSecs = Math.max(0, Math.floor((end - start) / 1000));
        if (diffSecs > 0) {
          const m = Math.floor(diffSecs / 60);
          const s = diffSecs % 60;
          timeTakenStr = `${m}m ${s < 10 ? '0' : ''}${s}s`;
        }
      }

      const subDateStr = r.submittedAt 
        ? new Date(r.submittedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
        : 'N/A';

      const row = worksheet.addRow([
        index + 1,
        studentName,
        admissionNum,
        totalQ,
        correctQ,
        failedQ,
        unattemptedQ,
        r.score,
        `${percentage}%`,
        timeTakenStr,
        subDateStr
      ]);

      row.height = 20;

      row.eachCell((cell, colNumber) => {
        cell.font = { name: 'Calibri', size: 10 };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
        };

        if (colNumber === 1 || colNumber === 3) {
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
        } else if (colNumber === 2) {
          cell.alignment = { horizontal: 'left', vertical: 'middle' };
          cell.font = { name: 'Calibri', size: 10, bold: true };
        } else if (colNumber >= 4 && colNumber <= 8) {
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
          if (colNumber === 5) cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF16A34A' } };
          if (colNumber === 6) cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FADC2626' } };
          if (colNumber === 7) cell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF64748B' } };
          if (colNumber === 8) cell.font = { name: 'Calibri', size: 10, bold: true };
        } else {
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
        }
      });
    });

    // Set Column Widths
    worksheet.columns = [
      { key: 'sn', width: 6 },
      { key: 'name', width: 28 },
      { key: 'adm', width: 18 },
      { key: 'totalQ', width: 15 },
      { key: 'passedQ', width: 18 },
      { key: 'failedQ', width: 18 },
      { key: 'unattemptedQ', width: 22 },
      { key: 'score', width: 15 },
      { key: 'percentage', width: 15 },
      { key: 'timeTaken', width: 15 },
      { key: 'submissionDate', width: 24 }
    ];

    const safeExamTitle = exam.title.replace(/[^\x00-\x7F]/g, '').replace(/\s+/g, '_') || 'Exam';
    
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="CBT_Results_${safeExamTitle}.xlsx"`);

    await workbook.xlsx.write(res);
    res.end();

  } catch (error) {
    console.error('CBT Results download error:', error);
    sendError(res, error);
  }
});

// Import CBT scores into student results (Admin/Principal/Teacher)
router.post('/:id/results/import', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const examId = parseInt(req.params.id);

    // 1. Get Exam, submitted results, class and school settings
    const base = await loadStaffExam(req, examId, { include: { CBTQuestion: { where: { schoolId: req.schoolId } } } });
    await finalizeExpiredAttempts(req, base);
    const exam = await loadStaffExam(req, examId, {
      include: { CBTResult: { where: { schoolId: req.schoolId, submittedAt: { not: null } } } }
    });

    // A paper with essays only goes to the report once its essays are marked, otherwise it would understate the student
    const submittedAll = exam.CBTResult || [];
    exam.CBTResult = submittedAll.filter(r => {
      const st = parseStored(r.answers);
      return !scoreAttempt(base, cleanAnswers(base, st.answers), st.meta.essayMarks || {}).essayPending;
    });
    const waitingForEssays = submittedAll.length - exam.CBTResult.length;
    const [schoolSettings, classData] = await Promise.all([
      prisma.school.findUnique({
        where: { id: req.schoolId },
        select: {
          gradingSystem: true,
          assignment1Weight: true, assignment2Weight: true, test1Weight: true, test2Weight: true, examWeight: true
        }
      }),
      prisma.class.findFirst({ where: { id: exam.classId, schoolId: req.schoolId } })
    ]);

    if (!exam.CBTResult || exam.CBTResult.length === 0) {
      return res.status(400).json({
        error: waitingForEssays > 0
          ? `${waitingForEssays} result(s) still need essay marking. Mark the essays first, then import.`
          : 'No results found to import'
      });
    }

    const scoreScope = {
      classId: exam.classId, subjectId: exam.subjectId,
      termId: exam.termId, academicSessionId: exam.academicSessionId
    };
    if (!await canEnterScores(prisma, req, scoreScope)) {
      return res.status(403).json({ error: NOT_ASSIGNED });
    }
    for (const cbtRes of exam.CBTResult) {
      if (!await ownsScoreRow(prisma, req, { ...scoreScope, studentId: cbtRes.studentId })) {
        return res.status(403).json({ error: `${NOT_IN_CLASS}. Ask an admin to import these results.` });
      }
    }

    // 2. Which report column does this exam feed, and how many marks is that column worth?
    const examType = exam.examType || 'examination';
    let targetField = 'examScore';
    let weightKey = 'examWeight';
    if (examType === 'test1' || examType === 'first_test') { targetField = 'test1Score'; weightKey = 'test1Weight'; }
    else if (examType === 'test2' || examType === 'second_test') { targetField = 'test2Score'; weightKey = 'test2Weight'; }
    else if (examType === 'assignment1') { targetField = 'assignment1Score'; weightKey = 'assignment1Weight'; }
    else if (examType === 'assignment2') { targetField = 'assignment2Score'; weightKey = 'assignment2Weight'; }

    const columnMax = Number(resolveClassWeights(schoolSettings, classData)[weightKey]);
    if (!Number.isFinite(columnMax) || columnMax <= 0) {
      return res.status(400).json({
        error: `This exam feeds "${targetField.replace('Score', '')}", which is set to 0% in the school settings. Change the exam type or the weights first.`
      });
    }
    const examMax = Number(exam.totalMarks) > 0 ? Number(exam.totalMarks) : 100;

    // CBT score (out of the exam's total marks) -> marks in the report column, never above the column maximum
    const toColumn = (cbtScore) => {
      const scaled = (Number(cbtScore) / examMax) * columnMax;
      return round2(Math.min(columnMax, Math.max(0, scaled)));
    };

    // 3. Import each result, one by one, so the class totals below are calculated from the final numbers
    let replaced = 0;
    const replacedNames = [];
    for (const cbtRes of exam.CBTResult) {
      const existing = await prisma.result.findUnique({
        where: {
          schoolId_studentId_subjectId_termId_academicSessionId: {
            schoolId: req.schoolId,
            studentId: cbtRes.studentId,
            subjectId: exam.subjectId,
            termId: exam.termId,
            academicSessionId: exam.academicSessionId
          }
        }
      });

      const score = toColumn(cbtRes.score);

      if (existing) {
        if (existing[targetField] !== null && existing[targetField] !== undefined && existing[targetField] !== score) {
          replaced++;
          replacedNames.push(cbtRes.studentId);
        }
        const updatedScores = {
          assignment1Score: existing.assignment1Score,
          assignment2Score: existing.assignment2Score,
          test1Score: existing.test1Score,
          test2Score: existing.test2Score,
          examScore: existing.examScore,
          [targetField]: score
        };

        const totalScore = calculateTotalScore(
          updatedScores.assignment1Score,
          updatedScores.assignment2Score,
          updatedScores.test1Score,
          updatedScores.test2Score,
          updatedScores.examScore
        );

        await prisma.result.update({
          where: { id: existing.id },
          data: {
            [targetField]: score,
            totalScore,
            grade: getGrade(totalScore, schoolSettings.gradingSystem)
          }
        });
      } else {
        await prisma.result.create({
          data: {
            schoolId: req.schoolId,
            studentId: cbtRes.studentId,
            classId: exam.classId,
            subjectId: exam.subjectId,
            termId: exam.termId,
            academicSessionId: exam.academicSessionId,
            [targetField]: score,
            totalScore: score, // only one component so far
            grade: getGrade(score, schoolSettings.gradingSystem),
            teacherId: req.user.id
          }
        });
      }
    }

    // 4. Recalculate class averages and positions
    await calculateClassAverage(prisma, exam.classId, exam.subjectId, exam.termId, req.schoolId);
    await calculatePositions(prisma, exam.classId, exam.subjectId, exam.termId, req.schoolId);

    const count = exam.CBTResult.length;
    res.json({
      message: `Imported ${count} scores into the "${targetField.replace('Score', '')}" column, scaled from ${examMax} marks to ${columnMax}.` +
        (replaced > 0 ? ` ${replaced} existing score(s) were replaced.` : '') +
        (waitingForEssays > 0 ? ` ${waitingForEssays} result(s) were left out because their essays are not marked yet.` : ''),
      count,
      waitingForEssays,
      replaced,
      columnMax,
      examMax
    });

    // Log action
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'IMPORT',
      resource: 'CBT_TO_RESULTS',
      details: { examId, count, replaced, replacedStudentIds: replacedNames, type: examType, columnMax, examMax },
      ipAddress: req.ip
    });
  } catch (error) {
    sendError(res, error);
  }
});


// Import questions from bank to exam
router.post('/:id/import-from-bank', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const examId = parseInt(req.params.id);
    const { questionIds } = req.body;

    // Verify exam exists, belongs to this school and (for teachers) to them
    await loadStaffExam(req, examId);
    await assertNoSubmissions(req, examId);

    if (!Array.isArray(questionIds) || questionIds.length === 0 || questionIds.length > 500) {
      return res.status(400).json({ error: 'Choose between 1 and 500 questions' });
    }
    const wantedIds = questionIds.map(id => parseInt(id, 10)).filter(Number.isInteger);

    // Get bank questions
    const bankQuestions = await prisma.cBTQuestionBank.findMany({
      where: {
        id: { in: wantedIds },
        schoolId: req.schoolId
      }
    });

    if (bankQuestions.length === 0) {
      return res.status(400).json({ error: 'No valid bank questions found' });
    }

    // A multiple choice question whose correct option is not one of its options could never be answered
    // correctly, so it is left out (a difference in letter case is repaired).
    const ready = [];
    let skipped = 0;
    for (const bq of bankQuestions) {
      if (bq.questionType === 'essay') { ready.push({ bq, correctOption: 'essay' }); continue; }
      let opts;
      try { opts = JSON.parse(bq.options); } catch (e) { opts = null; }
      const correctOption = matchCorrectOption(opts, bq.correctOption);
      if (Array.isArray(opts) && opts.some(o => o && o.id === correctOption)) ready.push({ bq, correctOption });
      else skipped++;
    }
    if (ready.length === 0) {
      return res.status(400).json({ error: 'None of these bank questions can be used: their correct option is not one of their options. Edit them in the bank first.' });
    }

    // Add to exam questions
    const createdQuestions = await prisma.$transaction(
      ready.map(({ bq, correctOption }) => prisma.cBTQuestion.create({
        data: {
          schoolId: req.schoolId,
          examId,
          questionText: bq.questionText,
          questionType: bq.questionType || 'multiple_choice',
          options: bq.options,
          correctOption,
          points: bq.points || 1
        }
      }))
    );

    res.json({
      message: `Successfully imported ${createdQuestions.length} questions from bank` +
        (skipped ? `. ${skipped} could not be used because their correct option is missing; edit them in the bank.` : ''),
      count: createdQuestions.length,
      skipped
    });

    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'IMPORT',
      resource: 'CBT_QUESTIONS',
      details: {
        examId: examId,
        source: 'QUESTION_BANK',
        count: createdQuestions.length
      },
      ipAddress: req.ip
    });

  } catch (error) {
    sendError(res, error);
  }
});

// Load an exam for the logged in student and check everything a student must satisfy to take it
async function loadExamForStudent(req, examId) {
  const student = await prisma.student.findFirst({
    where: { userId: req.user.id, schoolId: req.schoolId }
  });
  if (!student) throw new HttpError(404, 'Student profile not found');

  const exam = await prisma.cBTExam.findFirst({
    where: { id: examId, schoolId: req.schoolId },
    include: { CBTQuestion: { where: { schoolId: req.schoolId }, orderBy: { id: 'asc' } } }
  });
  if (!exam) throw new HttpError(404, 'Exam not found');
  if (!exam.isPublished) throw new HttpError(403, 'This exam is not available');
  if (!student.classId || student.classId !== exam.classId) {
    throw new HttpError(403, 'This exam is not for your class');
  }
  return { student, exam };
}

// Start (or resume) an exam. The server records the start time; the clock runs from here, not from the browser.
router.post('/:id/start', authenticate, authorize(['student']), async (req, res) => {
  try {
    const examId = parseInt(req.params.id);
    const { student, exam } = await loadExamForStudent(req, examId);
    const now = new Date();

    const key = { schoolId_examId_studentId: { schoolId: req.schoolId, examId, studentId: student.id } };
    let attempt = await prisma.cBTResult.findUnique({ where: key });

    if (attempt && attempt.submittedAt) {
      throw new HttpError(400, 'You have already submitted this exam and cannot retake it.');
    }

    // Time ran out before this student came back: mark what was saved instead of leaving the attempt open
    if (attempt && isExpired(exam, attempt, now)) {
      const deadline = new Date(new Date(attempt.startedAt).getTime() + exam.durationMinutes * 60 * 1000);
      await closeAttempt(exam, attempt, cleanAnswers(exam, parseStored(attempt.answers).answers), deadline, { autoClosed: true });
      throw new HttpError(400, 'Your time for this exam is over. The answers you had saved were marked and sent to your teacher.');
    }

    if (!attempt) {
      // First start: the token and the exam window apply now
      if (exam.token && exam.token.trim() !== '') {
        const guardKey = `${student.id}:${examId}`;
        if (tokenFails.count(guardKey) >= TOKEN_MAX_FAILS) {
          return res.status(429).json({
            error: 'too_many_attempts',
            message: 'Too many wrong tokens. Wait 10 minutes, or ask the invigilator to help you.'
          });
        }
        const provided = req.headers['x-exam-token'] || req.query.token || (req.body && req.body.token);
        if (!provided || String(provided).trim().toLowerCase() !== exam.token.trim().toLowerCase()) {
          if (provided) tokenFails.add(guardKey);
          return res.status(403).json({
            error: 'token_required',
            message: 'Invalid or missing Exam Access Token. Please enter the correct token from the invigilator.'
          });
        }
        tokenFails.clear(guardKey);
      }
      if (exam.startDate && new Date(exam.startDate) > now) {
        throw new HttpError(403, `Exam starts at ${new Date(exam.startDate).toLocaleString()}`);
      }
      if (exam.endDate && new Date(exam.endDate) < now) {
        throw new HttpError(403, 'Exam has ended and is no longer accessible');
      }
      if (exam.CBTQuestion.length === 0) throw new HttpError(400, 'This exam has no questions yet');

      try {
        attempt = await prisma.cBTResult.create({
          data: {
            schoolId: req.schoolId,
            examId,
            studentId: student.id,
            score: 0,
            totalQuestions: exam.CBTQuestion.length,
            correctAnswers: 0,
            startedAt: now,
            submittedAt: null
          }
        });
      } catch (e) {
        // Two start requests at the same moment: use the one that won
        if (e && e.code === 'P2002') attempt = await prisma.cBTResult.findUnique({ where: key });
        else throw e;
        if (!attempt) throw e;
      }
    }

    const questions = exam.CBTQuestion.map(q => ({
      id: q.id,
      questionText: q.questionText,
      options: q.options, // a string, the portal parses it
      questionType: q.questionType,
      points: q.points
      // correctOption is never sent to a student
    }));

    res.json({
      ...exam,
      token: undefined,
      CBTQuestion: undefined,
      questions,
      attemptId: attempt.id,
      startedAt: attempt.startedAt,
      remainingSeconds: remainingSeconds(exam, attempt, now),
      // Answers saved on the server, so a student can carry on from another device
      savedAnswers: cleanAnswers(exam, parseStored(attempt.answers).answers),
      leaves: parseStored(attempt.answers).meta.leaves || 0
    });
  } catch (error) {
    sendError(res, error);
  }
});

// Save the answers while the student writes, so nothing is lost if the phone dies or the browser closes.
// The same request carries how many times the student left the exam tab.
router.put('/:id/progress', authenticate, authorize(['student']), async (req, res) => {
  try {
    const examId = parseInt(req.params.id);
    if (progressHits.count(`u${req.user.id}`) >= PROGRESS_PER_MINUTE) {
      res.set('Retry-After', '30');
      return res.status(429).json({ error: 'Saving too often. Please wait a few seconds.' });
    }
    progressHits.add(`u${req.user.id}`);

    const { student, exam } = await loadExamForStudent(req, examId);
    const now = new Date();
    const attempt = await prisma.cBTResult.findUnique({
      where: { schoolId_examId_studentId: { schoolId: req.schoolId, examId, studentId: student.id } }
    });
    if (!attempt) throw new HttpError(409, 'This exam was not started.');
    if (attempt.submittedAt) throw new HttpError(409, 'You have already submitted this exam.');
    if (isExpired(exam, attempt, now)) throw new HttpError(409, 'Your time for this exam is over. Submit now.');

    const stored = parseStored(attempt.answers);
    const body = req.body || {};
    const answers = body.answers && typeof body.answers === 'object' && !Array.isArray(body.answers)
      ? cleanAnswers(exam, body.answers)
      : stored.answers;
    const leaves = Math.min(999, Math.max(Number(stored.meta.leaves) || 0, parseInt(body.leaves, 10) || 0));

    const saved = await prisma.cBTResult.updateMany({
      where: { id: attempt.id, submittedAt: null },
      data: { answers: packStored(answers, { ...stored.meta, leaves }) }
    });
    if (saved.count === 0) throw new HttpError(409, 'You have already submitted this exam.');

    res.json({ saved: true, savedAt: now, remainingSeconds: remainingSeconds(exam, attempt, now) });
  } catch (error) {
    sendError(res, error);
  }
});

// Submit Exam
router.post('/:id/submit', authenticate, authorize(['student']), async (req, res) => {
  try {
    const examId = parseInt(req.params.id);
    const { student, exam } = await loadExamForStudent(req, examId);
    const now = new Date();

    const attempt = await prisma.cBTResult.findUnique({
      where: { schoolId_examId_studentId: { schoolId: req.schoolId, examId, studentId: student.id } }
    });
    if (!attempt) throw new HttpError(409, 'This exam was not started. Please open it from your exam list and start again.');
    if (attempt.submittedAt) {
      throw new HttpError(400, 'You have already submitted this exam and cannot retake it.');
    }

    // The exam clock is the server's: duration from the recorded start, plus a short grace for slow networks.
    // After that the attempt is still closed, but only the answers saved before the deadline count.
    const usedSeconds = Math.floor((now.getTime() - new Date(attempt.startedAt).getTime()) / 1000);
    const late = isExpired(exam, attempt, now);
    const deadline = new Date(new Date(attempt.startedAt).getTime() + exam.durationMinutes * 60 * 1000);

    const answers = late
      ? cleanAnswers(exam, parseStored(attempt.answers).answers)
      : cleanAnswers(exam, req.body && req.body.answers);

    const closed = await closeAttempt(exam, attempt, answers, late ? deadline : now, late ? { autoClosed: true } : {});
    if (!closed.closed) {
      throw new HttpError(400, 'You have already submitted this exam and cannot retake it.');
    }

    const result = await prisma.cBTResult.findUnique({ where: { id: attempt.id } });
    res.json({
      ...result,
      answers: undefined,
      essayQuestions: closed.essayCount,
      manualMarkingNeeded: closed.essayPending,
      lateClosed: late,
      totalMarks: exam.totalMarks
    });

    // Log submission
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'SUBMIT',
      resource: 'CBT_EXAM',
      details: {
        examId,
        studentId: student.id,
        score: closed.score,
        total: exam.CBTQuestion.length,
        usedSeconds,
        late
      },
      ipAddress: req.ip
    });
  } catch (error) {
    sendError(res, error);
  }
});

// ============ INVIGILATION AND ESSAY MARKING (staff) ============

// Who has not started, who is writing, who has handed in
router.get('/:id/live', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const examId = parseInt(req.params.id);
    const exam = await loadStaffExam(req, examId, { include: { CBTQuestion: { where: { schoolId: req.schoolId } } } });
    const now = new Date();
    await finalizeExpiredAttempts(req, exam, now);

    const [students, attempts] = await Promise.all([
      prisma.student.findMany({
        where: { schoolId: req.schoolId, classId: exam.classId, ...ACTIVE_STUDENT_WHERE },
        include: { user: { select: { firstName: true, lastName: true } } }
      }),
      prisma.cBTResult.findMany({ where: { examId, schoolId: req.schoolId } })
    ]);
    const byStudent = new Map(attempts.map(a => [a.studentId, a]));

    const rows = students.map(st => {
      const name = st.user ? `${st.user.firstName} ${st.user.lastName}` : (st.name || 'Student');
      const row = { studentId: st.id, name, admissionNumber: st.admissionNumber || '', status: 'not_started' };
      const a = byStudent.get(st.id);
      if (!a) return row;
      const { answers, meta } = parseStored(a.answers);
      row.resultId = a.id;
      row.leaves = meta.leaves || 0;
      if (a.submittedAt) {
        row.status = 'submitted';
        row.score = a.score;
        row.essayPending = scoreAttempt(exam, cleanAnswers(exam, answers), meta.essayMarks || {}).essayPending;
        row.autoClosed = !!meta.autoClosed;
      } else {
        row.status = 'writing';
        row.remainingSeconds = remainingSeconds(exam, a, now);
        row.answered = Object.values(answers).filter(v => typeof v === 'string' && v !== '').length;
        row.lastSavedAt = a.updatedAt || a.startedAt;
      }
      return row;
    });
    rows.sort((x, y) => x.name.localeCompare(y.name));

    res.json({
      exam: { id: exam.id, title: exam.title, durationMinutes: exam.durationMinutes, totalQuestions: exam.CBTQuestion.length },
      now,
      summary: {
        total: rows.length,
        notStarted: rows.filter(r => r.status === 'not_started').length,
        writing: rows.filter(r => r.status === 'writing').length,
        submitted: rows.filter(r => r.status === 'submitted').length,
        leftTab: rows.filter(r => r.leaves > 0).length
      },
      students: rows
    });
  } catch (error) {
    sendError(res, error);
  }
});

// Essay questions and the students' answers, for marking
router.get('/:id/essays', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const examId = parseInt(req.params.id);
    const exam = await loadStaffExam(req, examId, { include: { CBTQuestion: { where: { schoolId: req.schoolId } } } });
    await finalizeExpiredAttempts(req, exam);

    const essays = exam.CBTQuestion.filter(q => q.questionType === 'essay');
    const attempts = await prisma.cBTResult.findMany({
      where: { examId, schoolId: req.schoolId, submittedAt: { not: null } },
      include: { Student: { include: { user: { select: { firstName: true, lastName: true } } } } }
    });

    const rows = attempts.map(a => {
      const { answers, meta } = parseStored(a.answers);
      const marks = meta.essayMarks || {};
      const name = a.Student && a.Student.user ? `${a.Student.user.firstName} ${a.Student.user.lastName}` : 'Student';
      const essayAnswers = {};
      essays.forEach(q => { essayAnswers[q.id] = typeof answers[q.id] === 'string' ? answers[q.id] : ''; });
      return {
        resultId: a.id,
        name,
        admissionNumber: (a.Student && a.Student.admissionNumber) || '',
        answers: essayAnswers,
        marks,
        pending: essays.some(q => typeof marks[q.id] !== 'number'),
        score: a.score
      };
    });
    rows.sort((x, y) => x.name.localeCompare(y.name));

    res.json({
      exam: { id: exam.id, title: exam.title, totalMarks: exam.totalMarks },
      questions: essays.map(q => ({ id: q.id, questionText: q.questionText, options: q.options, points: q.points })),
      attempts: rows
    });
  } catch (error) {
    sendError(res, error);
  }
});

// Give marks to the essay answers of one student. A mark of null takes a mark back.
router.put('/results/:id/essay-marks', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const resultId = parseInt(req.params.id);
    if (!Number.isInteger(resultId)) throw new HttpError(400, 'Invalid result');

    const result = await prisma.cBTResult.findFirst({
      where: { id: resultId, schoolId: req.schoolId },
      include: { CBTExam: { include: { CBTQuestion: { where: { schoolId: req.schoolId } } } } }
    });
    if (!result) throw new HttpError(404, 'Result not found');
    const exam = { ...result.CBTExam };
    if (req.user.role === 'teacher' && exam.teacherId !== req.user.id) {
      throw new HttpError(403, 'This exam belongs to another teacher');
    }
    if (!result.submittedAt) throw new HttpError(409, 'The student has not handed in yet');

    const incoming = req.body && req.body.marks;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) throw new HttpError(400, 'Send the marks to give');

    const essays = new Map(exam.CBTQuestion.filter(q => q.questionType === 'essay').map(q => [String(q.id), q]));
    const stored = parseStored(result.answers);
    const marks = { ...(stored.meta.essayMarks || {}) };
    for (const [qid, value] of Object.entries(incoming)) {
      const q = essays.get(String(qid));
      if (!q) throw new HttpError(400, 'One of the marks is for a question that is not an essay of this exam');
      if (value === null || value === '') { delete marks[q.id]; continue; }
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0 || n > q.points) {
        throw new HttpError(400, `The mark for an essay must be between 0 and ${q.points}`);
      }
      marks[q.id] = round2(n);
    }

    const meta = { ...stored.meta, essayMarks: marks, markedBy: req.user.id, markedAt: new Date().toISOString() };
    const answers = cleanAnswers(exam, stored.answers);
    const s = scoreAttempt(exam, answers, marks);

    await prisma.cBTResult.updateMany({
      where: { id: result.id, schoolId: req.schoolId },
      data: { score: s.score, correctAnswers: s.correctCount, answers: packStored(answers, meta) }
    });

    res.json({ resultId: result.id, score: s.score, essayPending: s.essayPending, marks });

    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'ESSAY_MARKS',
      resource: 'CBT_RESULT',
      details: { resultId: result.id, examId: exam.id, score: s.score },
      ipAddress: req.ip
    });
  } catch (error) {
    sendError(res, error);
  }
});

// Delete a Result (Admin/Principal/Teacher)
router.delete('/results/:id', authenticate, authorize(['superadmin', 'admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const resultId = parseInt(req.params.id);

    // Verify ownership/permission
    const result = await prisma.cBTResult.findFirst({
      where: { id: resultId, schoolId: req.schoolId },
      include: { CBTExam: true }
    });

    if (!result) return res.status(404).json({ error: 'Result not found' });

    if (req.user.role === 'teacher' && result.CBTExam.teacherId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized to delete this result' });
    }

    await prisma.cBTResult.delete({
      where: { id: resultId }
    });

    res.json({ message: 'Result deleted' });

    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'DELETE',
      resource: 'CBT_RESULT',
      details: { resultId },
      ipAddress: req.ip
    });
  } catch (error) {
    sendError(res, error);
  }
});

// Lets the tests start from clean limiters
router.__resetLimits = () => { tokenFails.reset(); progressHits.reset(); };

module.exports = router;
