const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { checkSubscription } = require('../middleware/subscription');
const { logAction } = require('../utils/audit');
const { getTermSubjects, averageOverSubjects } = require('../utils/termSubjects');
const { recalculateStudentFeeChain } = require('../utils/feeCalculations');
const { signVerify, isValidVerify } = require('../utils/verifyToken');
const { publicVerifyLimiter } = require('../utils/publicLimiter');

const { generateAlumniUsername } = require('../utils/usernameGenerator');

// 1. Get students eligible for promotion/graduation from a class (Admin/Principal only)
router.get('/class/:classId/eligibility', authenticate, checkSubscription, authorize(['admin', 'principal']), async (req, res) => {
  try {
    const classId = parseInt(req.params.classId);

    // Get students in this class with their latest results
    const students = await prisma.student.findMany({
      where: {
        classId,
        status: 'active',
        schoolId: req.schoolId
      },
      include: {
        user: {
          select: { firstName: true, lastName: true, username: true, photoUrl: true }
        },
        reportCards: {
          where: { schoolId: req.schoolId },
          orderBy: { createdAt: 'desc' },
          take: 1
        }
      }
    });

    res.json(students);
  } catch (error) {
    console.error('Fetch eligibility error:', error);
    res.status(500).json({ error: 'Failed to fetch students for promotion' });
  }
});

// 2. Batch Promote Students (Admin/Principal only)
// Each student is moved in their own small transaction, so one problem student never blocks the rest
// and a large class cannot hit the database transaction time limit.
class PromotionSkip extends Error {}
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// Brings a student's current and later term bills in line with a class's fee structure.
// Only bills with nothing paid are changed. A bill with payments that differs is flagged for review.
// Used by promotion and by undo, so both follow the same rule.
async function syncFeeBillsToClass(tx, { schoolId, studentId, classId, student, currentTerm }) {
  const feeResult = { updated: 0, noStructure: 0, review: false };
  if (!currentTerm) return feeResult;
  const records = await tx.feeRecord.findMany({
    where: { schoolId, studentId, Term: { startDate: { gte: currentTerm.startDate } } },
    select: { id: true, termId: true, academicSessionId: true, paidAmount: true, expectedAmount: true }
  });
  for (const rec of records) {
    const structure = await tx.classFeeStructure.findFirst({
      where: { schoolId, classId, termId: rec.termId, academicSessionId: rec.academicSessionId },
      select: { amount: true }
    });
    if (!structure) { feeResult.noStructure++; continue; }

    const expected = student.isScholarship
      ? 0
      : Math.max(0, round2((parseFloat(structure.amount) || 0) - (parseFloat(student.feeDiscount) || 0)));
    if (round2(parseFloat(rec.expectedAmount) || 0) === expected) continue;

    if ((parseFloat(rec.paidAmount) || 0) > 0) { feeResult.review = true; continue; }

    await tx.feeRecord.update({ where: { id: rec.id }, data: { expectedAmount: expected } });
    feeResult.updated++;
  }
  if (feeResult.updated > 0) {
    await recalculateStudentFeeChain(schoolId, studentId, tx);
  }
  return feeResult;
}

router.post('/promote', authenticate, checkSubscription, authorize(['admin', 'principal']), async (req, res) => {
  const { studentIds, targetClassId, generateDocuments, graduationYear, programType } = req.body;
  const targetId = parseInt(targetClassId);

  if (!Array.isArray(studentIds) || studentIds.length === 0 || !targetId) {
    return res.status(400).json({ error: 'Student IDs and target class are required' });
  }
  if (studentIds.length > 500) {
    return res.status(400).json({ error: 'Too many students in one request. Promote at most 500 at a time.' });
  }

  try {
    // The target class must belong to THIS school
    const targetClass = await prisma.class.findFirst({
      where: { id: targetId, schoolId: req.schoolId },
      select: { id: true, name: true, arm: true }
    });
    if (!targetClass) {
      return res.status(404).json({ error: 'Target class not found in this school' });
    }
    const targetName = `${targetClass.name}${targetClass.arm ? ` ${targetClass.arm}` : ''}`;

    const currentSession = await prisma.academicSession.findFirst({
      where: { isCurrent: true, schoolId: req.schoolId }
    });
    const currentTerm = await prisma.term.findFirst({
      where: { isCurrent: true, schoolId: req.schoolId },
      select: { id: true, startDate: true }
    });

    const school = await prisma.school.findUnique({
      where: { id: req.schoolId },
      select: { code: true }
    });
    const schoolCode = school?.code || 'SCH';

    const uniqueIds = [...new Set(studentIds.map(Number).filter(n => Number.isInteger(n) && n > 0))];

    // Names, only for readable messages
    const nameRows = await prisma.student.findMany({
      where: { id: { in: uniqueIds }, schoolId: req.schoolId },
      select: { id: true, admissionNumber: true, user: { select: { firstName: true, lastName: true } } }
    });
    const label = (id) => {
      const r = nameRows.find(x => x.id === id);
      const name = r?.user ? `${r.user.firstName} ${r.user.lastName}`.trim() : '';
      return name || r?.admissionNumber || `#${id}`;
    };

    const promoted = [];
    const failed = [];
    const feeStats = { updated: 0, noStructure: 0, review: [] };

    for (const studentId of uniqueIds) {
      try {
        const fee = await prisma.$transaction(async (tx) => {
          const student = await tx.student.findFirst({
            where: { id: studentId, schoolId: req.schoolId },
            select: { classId: true, isScholarship: true, feeDiscount: true }
          });
          if (!student) throw new PromotionSkip('Student not found in this school');
          // Also stops a double click or a repeated request from promoting twice
          if (student.classId === targetId) throw new PromotionSkip(`Already in ${targetName}`);

          await tx.student.update({
            where: { id: studentId, schoolId: req.schoolId },
            data: {
              classId: targetId,
              class: targetName, // Sync legacy string field
              status: 'active'   // Ensure student is visible in the target class after promotion
            }
          });

          await tx.promotionHistory.create({
            data: {
              schoolId: req.schoolId,
              studentId,
              fromClassId: student.classId,
              toClassId: targetId,
              academicSessionId: currentSession?.id,
              type: 'promotion',
              performedBy: req.user.id
            }
          });

          // FEES: bring this student's current and later term bills in line with the NEW class's fee structure.
          const feeResult = await syncFeeBillsToClass(tx, {
            schoolId: req.schoolId, studentId, classId: targetId, student, currentTerm
          });

          // Generate Completion Documents if requested
          if (generateDocuments) {
            const studentInfo = await tx.student.findUnique({
              where: { id: studentId },
              select: { admissionNumber: true }
            });

            const certYear = graduationYear || new Date().getFullYear();
            const certificateNumber = `CERT/${schoolCode}/${certYear}/${studentInfo.admissionNumber}`;
            await tx.certificate.upsert({
              where: { studentId: studentId },
              update: {
                certificateNumber,
                graduationYear: parseInt(certYear),
                programType: programType || null,
                issuedBy: req.user.id
              },
              create: {
                schoolId: req.schoolId,
                studentId: studentId,
                certificateNumber,
                graduationYear: parseInt(certYear),
                programType: programType || null,
                issuedBy: req.user.id
              }
            });

            const testimonialNumber = `TEST/${schoolCode}/${certYear}/${studentInfo.admissionNumber}`;
            await tx.testimonial.upsert({
              where: { studentId: studentId },
              update: {
                testimonialNumber,
                programType: programType || null,
                issuedBy: req.user.id
              },
              create: {
                schoolId: req.schoolId,
                studentId: studentId,
                testimonialNumber,
                conduct: 'Good',
                character: '',
                programType: programType || null,
                issuedBy: req.user.id
              }
            });

            // Also create Alumni record so they appear in Alumni/Document Management
            // but keep their student status as 'active' (unlike /graduate)
            const alumniRef = await tx.alumni.findUnique({
              where: { studentId: studentId },
              select: { alumniId: true }
            });
            const alumniId = alumniRef?.alumniId || `ALM-${certYear}-${studentInfo.admissionNumber}`;

            await tx.alumni.upsert({
              where: { studentId: studentId },
              update: {
                graduationYear: parseInt(certYear),
                programType: programType || null,
                alumniId
              },
              create: {
                schoolId: req.schoolId,
                studentId: studentId,
                graduationYear: parseInt(certYear),
                programType: programType || null,
                alumniId,
                isPublic: false
              }
            });
          }

          return feeResult;
        }, { timeout: 20000, maxWait: 10000 });

        promoted.push(studentId);
        feeStats.updated += fee.updated;
        feeStats.noStructure += fee.noStructure;
        if (fee.review) feeStats.review.push(label(studentId));
      } catch (e) {
        if (!(e instanceof PromotionSkip)) console.error(`Promotion error for student ${studentId}:`, e);
        failed.push({ id: studentId, name: label(studentId), error: e instanceof PromotionSkip ? e.message : 'Unexpected error, see server log' });
      }
    }

    const notes = [];
    if (failed.length > 0) {
      const shown = failed.slice(0, 5).map(f => `${f.name} (${f.error})`).join('; ');
      notes.push(`${failed.length} not promoted: ${shown}${failed.length > 5 ? '; ...' : ''}.`);
    }
    if (feeStats.updated > 0) notes.push(`${feeStats.updated} fee bill(s) updated to ${targetName}'s fee.`);
    if (feeStats.noStructure > 0) notes.push(`${feeStats.noStructure} bill(s) left unchanged because ${targetName} has no fee structure for that term.`);
    if (feeStats.review.length > 0) notes.push(`Review fees in Fee Management (payment already made on a different fee): ${feeStats.review.slice(0, 5).join(', ')}${feeStats.review.length > 5 ? ', ...' : ''}.`);

    const headline = promoted.length > 0 ? `${promoted.length} student(s) promoted to ${targetName}.` : 'No student was promoted.';
    const message = `${headline} ${notes.join(' ')}`.trim();

    if (promoted.length === 0) {
      return res.status(400).json({ error: message, failed: failed.map(f => f.id), failedDetails: failed });
    }

    res.json({
      message,
      promoted,
      failed: failed.map(f => f.id),
      failedDetails: failed,
      fees: { updated: feeStats.updated, noStructure: feeStats.noStructure, needsReview: feeStats.review.length }
    });

    // Log the batch promotion
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'BATCH_PROMOTE',
      resource: 'STUDENT',
      details: {
        count: promoted.length,
        targetClassId: targetId,
        failedCount: failed.length,
        feeBillsUpdated: feeStats.updated,
        feeBillsNeedReview: feeStats.review.length
      },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Promotion error:', error);
    res.status(500).json({ error: 'An error occurred during batch promotion' });
  }
});

// 3. Batch Graduate Students (Migrate to Alumni) (Admin/Principal only)
router.post('/graduate', authenticate, checkSubscription, authorize(['admin', 'principal']), async (req, res) => {
  const { studentIds, graduationYear, programType } = req.body;

  if (!studentIds || !Array.isArray(studentIds) || !graduationYear) {
    return res.status(400).json({ error: 'Student IDs and graduation year are required' });
  }

  try {
    const school = await prisma.school.findUnique({
      where: { id: req.schoolId },
      select: { code: true }
    });

    const currentSession = await prisma.academicSession.findFirst({
      where: {
        isCurrent: true,
        schoolId: req.schoolId
      }
    });

    const graduated = [];
    const failed = [];

    for (const id of studentIds) {
      try {
        await prisma.$transaction(async (tx) => {
          const studentId = parseInt(id);

          // Get current student info to log history
          const student = await tx.student.findFirst({
            where: {
              id: studentId,
              schoolId: req.schoolId
            },
            select: {
              classId: true,
              admissionNumber: true,
              user: { select: { firstName: true, lastName: true } }
            }
          });

          if (!student) {
            throw new Error(`Student ${studentId} not found`);
          }

          // 1. Update student status and remove from class
          await tx.student.update({
            where: {
              id: studentId,
              schoolId: req.schoolId
            },
            data: {
              status: 'alumni',
              classId: null, // No longer in any class
              class: 'Alumni' // Sync legacy string field
            }
          });

          // 2. Create alumni profile
          // Include school code to prevent global collisions
          const schoolCode = school?.code || 'SCH';

          // Generate new format username/alumniId
          const studentFirstName = student.user?.firstName || student.name?.split(' ')[0] || 'Student';
          const studentLastName = student.user?.lastName || student.name?.split(' ').slice(1).join(' ') || student.admissionNumber || '';
          const alumniId = await generateAlumniUsername(
            req.schoolId,
            schoolCode,
            studentFirstName,
            studentLastName,
            graduationYear
          );

          await tx.alumni.upsert({
            where: {
              studentId: studentId
            },
            update: {
              graduationYear: parseInt(graduationYear),
              alumniId: alumniId,
              programType: programType || null
            },
            create: {
              schoolId: req.schoolId,
              studentId,
              graduationYear: parseInt(graduationYear),
              alumniId,
              programType: programType || null
            }
          });

          // 3. Log history
          await tx.promotionHistory.create({
            data: {
              schoolId: req.schoolId,
              studentId,
              fromClassId: student.classId,
              toClassId: null,
              academicSessionId: currentSession?.id,
              type: 'graduation',
              performedBy: req.user.id
            }
          });

          // 4. Generate Certificate & Testimonial (Skipped for Transfer/Expulsion)
          const skipDocuments = programType === 'Transfer/Other' || programType === 'Expulsion';

          if (!skipDocuments) {
            const certificateNumber = `CERT/${schoolCode}/${graduationYear}/${student.admissionNumber}`;
            await tx.certificate.upsert({
              where: { studentId: studentId },
              update: {
                certificateNumber,
                graduationYear: parseInt(graduationYear),
                programType: programType || null,
                issuedBy: req.user.id
              },
              create: {
                schoolId: req.schoolId,
                studentId: studentId,
                certificateNumber,
                graduationYear: parseInt(graduationYear),
                programType: programType || null,
                issuedBy: req.user.id
              }
            });

            const testimonialNumber = `TEST/${schoolCode}/${graduationYear}/${student.admissionNumber}`;
            await tx.testimonial.upsert({
              where: { studentId: studentId },
              update: {
                testimonialNumber,
                programType: programType || null,
                issuedBy: req.user.id
              },
              create: {
                schoolId: req.schoolId,
                studentId: studentId,
                testimonialNumber,
                conduct: 'Good',
                character: '',
                programType: programType || null,
                issuedBy: req.user.id
              }
            });
          }
        });

        graduated.push(parseInt(id));
      } catch (e) {
        console.error(`Graduation error for student ${id}:`, e.message || e);
        failed.push({ id: parseInt(id), error: e.message || 'Unknown error' });
      }
    }

    res.json({
      message: `Successfully graduated ${graduated.length} students to the Alumni Portal.${failed.length > 0 ? ` Failed: ${failed.length}` : ''}`,
      graduated,
      failed,
      errors: failed.length > 0 ? `${failed.length} student(s) failed during graduation. Check server logs for details.` : undefined
    });

    // Log the batch graduation
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'BATCH_GRADUATE',
      resource: 'STUDENT',
      details: {
        count: graduated.length,
        graduationYear: parseInt(graduationYear),
        failedCount: failed.length
      },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Graduation error:', error);
    res.status(500).json({ error: 'An error occurred during batch graduation process' });
  }
});

// Undo a promotion (Admin/Principal only).
// Moves the student back to the class they came from, only when nothing has happened to them since:
// the promotion must be their latest move and they must still be in the class they were promoted to.
// Fee bills follow the old class again. Results, attendance and payments are not touched.
// The undo is written to the history as its own row (type 'undo'), so the record of what happened stays complete.
router.post('/undo', authenticate, checkSubscription, authorize(['admin', 'principal']), async (req, res) => {
  const { historyIds } = req.body;
  if (!Array.isArray(historyIds) || historyIds.length === 0) {
    return res.status(400).json({ error: 'Choose at least one promotion to undo' });
  }
  if (historyIds.length > 500) {
    return res.status(400).json({ error: 'Too many at once. Undo at most 500 at a time.' });
  }

  try {
    const ids = [...new Set(historyIds.map(Number).filter(n => Number.isInteger(n) && n > 0))];
    const currentTerm = await prisma.term.findFirst({
      where: { isCurrent: true, schoolId: req.schoolId },
      select: { id: true, startDate: true }
    });

    const undone = [];
    const failed = [];
    const feeStats = { updated: 0, noStructure: 0, review: [] };
    let documentsKept = 0;

    for (const historyId of ids) {
      let studentLabel = `#${historyId}`;
      try {
        const out = await prisma.$transaction(async (tx) => {
          const row = await tx.promotionHistory.findFirst({
            where: { id: historyId, schoolId: req.schoolId },
            include: { student: { select: { id: true, classId: true, isScholarship: true, feeDiscount: true, admissionNumber: true, user: { select: { firstName: true, lastName: true } } } } }
          });
          if (!row) throw new PromotionSkip('Promotion record not found');
          const st = row.student;
          studentLabel = (st?.user ? `${st.user.firstName} ${st.user.lastName}`.trim() : '') || st?.admissionNumber || studentLabel;

          if (row.type !== 'promotion') throw new PromotionSkip('Only promotions can be undone');
          if (!row.fromClassId || !row.toClassId) throw new PromotionSkip('This record has no class to go back to');

          const already = await tx.promotionHistory.findFirst({
            where: { schoolId: req.schoolId, studentId: row.studentId, type: 'undo', notes: `undo:${row.id}` },
            select: { id: true }
          });
          if (already) throw new PromotionSkip('Already undone');

          // The promotion must be the student's latest move that has not itself been undone
          const moves = await tx.promotionHistory.findMany({
            where: { schoolId: req.schoolId, studentId: row.studentId },
            select: { id: true, type: true, notes: true }
          });
          const undoneMoves = new Set(moves.filter(m => m.type === 'undo' && String(m.notes || '').startsWith('undo:')).map(m => Number(m.notes.slice(5))));
          const lastEffective = moves.filter(m => m.type !== 'undo' && !undoneMoves.has(m.id)).reduce((a, m) => (m.id > a ? m.id : a), 0);
          if (lastEffective !== row.id) throw new PromotionSkip('The student has moved again since. Undo the later move first');
          if (st.classId !== row.toClassId) throw new PromotionSkip('The student is no longer in the class they were promoted to');

          const back = await tx.class.findFirst({
            where: { id: row.fromClassId, schoolId: req.schoolId },
            select: { id: true, name: true, arm: true }
          });
          if (!back) throw new PromotionSkip('The old class no longer exists');
          const backName = `${back.name}${back.arm ? ` ${back.arm}` : ''}`;

          await tx.student.update({
            where: { id: row.studentId, schoolId: req.schoolId },
            data: { classId: back.id, class: backName }
          });

          await tx.promotionHistory.create({
            data: {
              schoolId: req.schoolId,
              studentId: row.studentId,
              fromClassId: row.toClassId,
              toClassId: back.id,
              academicSessionId: row.academicSessionId,
              type: 'undo',
              notes: `undo:${row.id}`,
              performedBy: req.user.id
            }
          });

          const feeResult = await syncFeeBillsToClass(tx, {
            schoolId: req.schoolId, studentId: row.studentId, classId: back.id, student: st, currentTerm
          });

          // Completion documents created at promotion are kept: they may already be printed
          const cert = await tx.certificate.findFirst({ where: { studentId: row.studentId, schoolId: req.schoolId }, select: { id: true } });
          return { feeResult, hasDocs: !!cert, backName };
        }, { timeout: 20000, maxWait: 10000 });

        undone.push(historyId);
        feeStats.updated += out.feeResult.updated;
        feeStats.noStructure += out.feeResult.noStructure;
        if (out.feeResult.review) feeStats.review.push(studentLabel);
        if (out.hasDocs) documentsKept++;
      } catch (e) {
        if (!(e instanceof PromotionSkip)) console.error(`Undo promotion error for record ${historyId}:`, e);
        failed.push({ id: historyId, name: studentLabel, error: e instanceof PromotionSkip ? e.message : 'Unexpected error, see server log' });
      }
    }

    const notes = [];
    if (failed.length > 0) {
      const shown = failed.slice(0, 5).map(f => `${f.name} (${f.error})`).join('; ');
      notes.push(`${failed.length} not undone: ${shown}${failed.length > 5 ? '; ...' : ''}.`);
    }
    if (feeStats.updated > 0) notes.push(`${feeStats.updated} fee bill(s) set back to the old class's fee.`);
    if (feeStats.noStructure > 0) notes.push(`${feeStats.noStructure} bill(s) left unchanged because the old class has no fee structure for that term.`);
    if (feeStats.review.length > 0) notes.push(`Review fees in Fee Management (payment already made on a different fee): ${feeStats.review.slice(0, 5).join(', ')}${feeStats.review.length > 5 ? ', ...' : ''}.`);
    if (documentsKept > 0) notes.push(`${documentsKept} student(s) keep the certificate, testimonial and alumni record created at promotion; remove them in Document Management if they should not exist.`);

    const headline = undone.length > 0 ? `${undone.length} promotion(s) undone.` : 'Nothing was undone.';
    const message = `${headline} ${notes.join(' ')}`.trim();

    if (undone.length === 0) {
      return res.status(400).json({ error: message, failed: failed.map(f => f.id), failedDetails: failed });
    }

    res.json({
      message,
      undone,
      failed: failed.map(f => f.id),
      failedDetails: failed,
      fees: { updated: feeStats.updated, noStructure: feeStats.noStructure, needsReview: feeStats.review.length }
    });

    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'BATCH_UNDO_PROMOTION',
      resource: 'STUDENT',
      details: { historyIds: undone, failedCount: failed.length, feeBillsUpdated: feeStats.updated },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Undo promotion error:', error);
    res.status(500).json({ error: 'An error occurred while undoing the promotion' });
  }
});

// 4. Get Promotion History (Admin/Principal only)
router.get('/history', authenticate, checkSubscription, authorize(['admin', 'principal']), async (req, res) => {
  try {
    const history = await prisma.promotionHistory.findMany({
      where: { schoolId: req.schoolId },
      include: {
        student: {
          include: {
            user: { select: { firstName: true, lastName: true, photoUrl: true } }
          }
        },
        fromClass: true,
        toClass: true,
        academicSession: true
      },
      orderBy: { createdAt: 'desc' }
    });
    // A promotion can be undone while it is still the student's latest move and not already undone
    const latestByStudent = new Map();
    const undoneIds = new Set();
    for (const h of history) {
      if (h.type === 'undo' && typeof h.notes === 'string' && h.notes.startsWith('undo:')) undoneIds.add(Number(h.notes.slice(5)));
    }
    for (const h of history) {
      if (h.type === 'undo' || undoneIds.has(h.id)) continue;
      if (!latestByStudent.has(h.studentId) || h.id > latestByStudent.get(h.studentId)) latestByStudent.set(h.studentId, h.id);
    }
    res.json(history.map(h => ({
      ...h,
      canUndo: h.type === 'promotion' && !!h.fromClassId && !!h.toClassId &&
        latestByStudent.get(h.studentId) === h.id && !undoneIds.has(h.id) &&
        h.student && h.student.classId === h.toClassId
    })));
  } catch (error) {
    console.error('Fetch history error:', error);
    res.status(500).json({ error: 'Failed to fetch promotion history' });
  }
});

// 5. Aggregate Transcript Data (Admin/Principal only)
router.get('/transcript/:studentId', authenticate, checkSubscription, authorize(['admin', 'principal']), async (req, res) => {
  try {
    const studentId = parseInt(req.params.studentId);

    // 1. Get student & school details
    const student = await prisma.student.findFirst({
      where: { id: studentId, schoolId: req.schoolId },
      include: {
        user: { select: { firstName: true, lastName: true, username: true, photoUrl: true } },
        classModel: true,
        school: true,
        alumniProfile: { select: { graduationYear: true, alumniId: true } }
      }
    });

    if (!student) return res.status(404).json({ error: 'Student not found' });

    // 2. Get all results, ordered by session and term
    const results = await prisma.result.findMany({
      where: { studentId, schoolId: req.schoolId },
      include: {
        subject: { select: { name: true, code: true } },
        academicSession: { select: { name: true, id: true } },
        term: { select: { name: true, id: true } }
      },
      orderBy: [
        { academicSessionId: 'asc' },
        { termId: 'asc' }
      ]
    });

    // 3. Get promotion history to show transitions
    const history = await prisma.promotionHistory.findMany({
      where: { studentId, schoolId: req.schoolId },
      include: {
        fromClass: { select: { name: true, arm: true } },
        toClass: { select: { name: true, arm: true } },
        academicSession: { select: { name: true } }
      },
      orderBy: { createdAt: 'asc' }
    });

    // 4. Group results by session and term for easier frontend rendering
    const sessions = {};
    results.forEach(r => {
      const sName = r.academicSession.name;
      const tName = r.term.name;

      if (!sessions[sName]) sessions[sName] = {};
      if (!sessions[sName][tName]) sessions[sName][tName] = { results: [], average: 0 };

      sessions[sName][tName].termId = r.term.id;
      sessions[sName][tName].results.push({
        subjectId: r.subjectId,
        subject: r.subject.name,
        code: r.subject.code,
        score: r.totalScore,
        grade: r.grade,
        position: r.positionInClass
      });
    });

    // Calculate averages per term
    for (const sKey of Object.keys(sessions)) {
      for (const tKey of Object.keys(sessions[sKey])) {
        const term = sessions[sKey][tKey];
        const { all } = await getTermSubjects(prisma, {
          schoolId: req.schoolId, classId: student.classId, termIds: [term.termId], studentIds: [studentId]
        });
        const stats = averageOverSubjects(term.results.map(r => ({ subjectId: r.subjectId, totalScore: r.score })), all);
        term.average = stats.count > 0 ? stats.average.toFixed(2) : 0;
      }
    }

    // Remap alumniProfile -> alumni for frontend compatibility
    const studentData = { ...student, alumni: student.alumniProfile };
    delete studentData.alumniProfile;

    res.json({
      student: studentData,
      academicHistory: sessions,
      promotionHistory: history,
      verifyToken: signVerify('transcript', studentId, ''),
      generatedAt: new Date()
    });
  } catch (error) {
    console.error('Transcript aggregation error:', error);
    res.status(500).json({ error: 'Failed to aggregate transcript data' });
  }
});

// 6. Public Verification Route (Public)
router.get('/verify/:studentId', publicVerifyLimiter, async (req, res) => {
  try {
    const studentId = parseInt(req.params.studentId);

    // Same rule as report QR codes: only the signed link printed on the transcript confirms anything
    if (!isValidVerify('transcript', studentId, '', req.query.t)) {
      return res.json({
        verified: false,
        legacy: true,
        message: 'This link cannot be checked automatically. Ask the school office to confirm the transcript, or ask for a reprint with a new QR code.'
      });
    }

    const student = await prisma.student.findUnique({
      where: { id: studentId },
      include: {
        user: { select: { firstName: true, lastName: true } },
        school: { select: { name: true, logo: true, isActivated: true } },
        alumni: { select: { graduationYear: true } }
      }
    });

    if (!student) return res.status(404).json({ error: 'Verification record not found' });

    res.json({
      verified: true,
      studentName: student.user ? `${student.user.firstName} ${student.user.lastName}` : (student.name || student.admissionNumber || 'Student'),
      schoolName: student.school.name,
      graduationYear: student.alumni?.graduationYear,
      status: student.status,
      lastUpdated: student.updatedAt
    });
  } catch (error) {
    res.status(500).json({ error: 'Verification system error' });
  }
});

module.exports = router;
