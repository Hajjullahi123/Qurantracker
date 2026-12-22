const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { reportClassIdFor, teacherCanSeeClass } = require('../utils/reportClass');
const { NOT_ASSIGNED, NOT_IN_CLASS, NOT_VALID, canEnterScores, ownsScoreRow, scoreContextOk, studentFitsClass } = require('../utils/scoreAccess');
const { logAction } = require('../utils/audit');
const {
  calculateTotalScore,
  getGrade,
  validateScores,
  calculateClassAverage,
  calculatePositions,
  resolveClassWeights
} = require('../utils/grading');

// A problem with the scores themselves (a box over its maximum, for example) is told to the person as it is.
// A database or code error is logged here and the person gets a plain message.
const isSystemError = (error) => Boolean(error && (error.code || (error.name && error.name.startsWith('Prisma'))));
const PLAIN_FAILURE = 'The score could not be saved. Please try again.';
const MAX_BATCH_ROWS = 300;

// Get results for a student (Dashboard view)
// Parents and students see only their own, and only published terms. Publication is checked against the
// class the student was in for each term (a promoted student's old terms stay visible).
// Staff: admin, principal, sub-admin, examination officer and (assigned classes only) teachers.
const RESULT_STAFF_ROLES = ['admin', 'superadmin', 'principal', 'sub_admin', 'examination_officer', 'teacher'];

router.get('/', authenticate, async (req, res) => {
  try {
    const { studentId, termId, academicSessionId } = req.query;

    if (!studentId) {
      return res.status(400).json({ error: 'Student ID is required' });
    }

    const role = req.user.role;
    const isFamily = role === 'student' || role === 'parent';
    if (!isFamily && !RESULT_STAFF_ROLES.includes(role)) {
      return res.status(403).json({ error: 'Access Denied', message: 'Your role cannot view student results.' });
    }

    const sid = parseInt(studentId);
    // Extra filter for family accounts: only (class, term) pairs that are published
    let publishedPairs = null;

    if (isFamily) {
      let parentId = undefined;

      // If parent, find the linked Parent record to get parentId
      if (role === 'parent') {
        const parentRecord = await prisma.parent.findFirst({
          where: { userId: req.user.id, schoolId: req.schoolId }
        });
        if (!parentRecord) {
          return res.status(403).json({ error: 'Parent record not found' });
        }
        parentId = parentRecord.id;
      }

      const student = await prisma.student.findFirst({
        where: {
          userId: role === 'student' ? req.user.id : undefined,
          parentId: role === 'parent' ? parentId : undefined,
          id: sid,
          schoolId: req.schoolId
        },
        select: { id: true, classId: true }
      });

      if (!student) {
        return res.status(403).json({ error: 'Unauthorized Access' });
      }

      if (termId) {
        // One term: it must be published for the class the student was in during that term
        const tid = parseInt(termId);
        const classForTerm = (await reportClassIdFor(prisma, { schoolId: req.schoolId, studentId: sid, termId: tid })) || student.classId;
        const publication = classForTerm
          ? await prisma.resultPublication.findUnique({
              where: { schoolId_classId_termId: { schoolId: req.schoolId, classId: classForTerm, termId: tid } }
            })
          : null;
        if (!publication || !publication.isPublished) {
          return res.status(403).json({
            error: 'Result Not Published',
            message: 'The result for this class and term has not been published.'
          });
        }
      } else {
        // All terms: keep only the (class, term) pairs of this student's results that are published
        const pairs = await prisma.result.findMany({
          where: { schoolId: req.schoolId, studentId: sid },
          select: { classId: true, termId: true },
          distinct: ['classId', 'termId']
        });
        if (pairs.length === 0) {
          return res.json([]);
        }
        const publications = await prisma.resultPublication.findMany({
          where: {
            schoolId: req.schoolId,
            isPublished: true,
            OR: pairs.map(p => ({ classId: p.classId, termId: p.termId }))
          },
          select: { classId: true, termId: true }
        });
        if (publications.length === 0) {
          return res.status(403).json({
            error: 'Result Not Published',
            message: 'No results have been published for this class yet.'
          });
        }
        publishedPairs = publications;
      }
    } else if (role === 'teacher') {
      // Teachers: only students of a class they teach (same rule as the report routes)
      const target = await prisma.student.findFirst({
        where: { id: sid, schoolId: req.schoolId },
        select: { classId: true }
      });
      const allowed = target && await teacherCanSeeClass(prisma, req.user.id, target.classId, req.schoolId);
      if (!allowed) {
        return res.status(403).json({
          error: 'Access Denied',
          message: 'You can only view results of students in your assigned class.'
        });
      }
    }

    const where = {
      schoolId: req.schoolId,
      studentId: sid
    };

    if (termId) where.termId = parseInt(termId);
    if (publishedPairs) {
      where.OR = publishedPairs.map(p => ({ classId: p.classId, termId: p.termId }));
    }

    if (academicSessionId) where.academicSessionId = parseInt(academicSessionId);

    // Section scope: verify the requested student is in an allowed class
    if (req.allowedClassIds && req.allowedClassIds.length > 0) {
      const student = await prisma.student.findFirst({
        where: { id: sid, schoolId: req.schoolId },
        select: { classId: true }
      });
      if (student && !req.allowedClassIds.includes(student.classId)) {
        return res.status(403).json({
          error: 'Access Denied',
          message: 'This student is outside your assigned section scope.'
        });
      }
    }

    const results = await prisma.result.findMany({
      where,
      include: {
        subject: true,
        academicSession: true,
        term: true
      },
      orderBy: { createdAt: 'desc' }
    });

    res.json(results);
  } catch (error) {
    console.error('Error fetching student results:', error);
    res.status(500).json({ error: 'Failed to fetch results' });
  }
});

// Get results for a specific class, subject, and term (for teachers)
router.get('/class/:classId/subject/:subjectId/term/:termId',
  authenticate,
  authorize(['admin', 'teacher', 'examination_officer']),
  async (req, res) => {
    try {
      const { classId, subjectId, termId } = req.params;
      const { academicSessionId, sessionId } = req.query;

      let effectiveSessionId = academicSessionId || sessionId;

      // If effectiveSessionId is not passed in query, resolve it from the term record
      if (!effectiveSessionId || isNaN(parseInt(effectiveSessionId))) {
        const termRecord = await prisma.term.findUnique({
          where: { id: parseInt(termId) },
          select: { academicSessionId: true }
        });
        if (termRecord) {
          effectiveSessionId = termRecord.academicSessionId;
        }
      }

      const whereClause = {
        schoolId: req.schoolId,
        classId: parseInt(classId),
        subjectId: parseInt(subjectId),
        termId: parseInt(termId)
      };

      if (effectiveSessionId && !isNaN(parseInt(effectiveSessionId))) {
        whereClause.academicSessionId = parseInt(effectiveSessionId);
      }

      whereClause.student = {
        status: { in: ['active', 'ACTIVE'] },
        isDeleted: false
      };

      const results = await prisma.result.findMany({
        where: whereClause,
        include: {
          student: {
            include: {
              user: {
                select: {
                  firstName: true,
                  lastName: true
                }
              }
            }
          }
        },
        orderBy: {
          student: {
            user: {
              firstName: 'asc'
            }
          }
        }
      });

      res.json(results);
    } catch (error) {
      console.error('Error fetching results:', error);
      res.status(500).json({ error: 'Failed to fetch results' });
    }
  });

// Create or update a single result
const SCORE_FIELDS = ['assignment1Score', 'assignment2Score', 'test1Score', 'test2Score', 'examScore'];
const isEmptyScore = v => v === null || v === undefined;
const isCleared = scores => SCORE_FIELDS.every(f => isEmptyScore(scores[f]));
// A stored total with no component scores (e.g. an imported total) is kept
const canRemove = row => !row.totalScore || SCORE_FIELDS.some(f => !isEmptyScore(row[f]));

router.post('/entry', authenticate, authorize(['admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const {
      studentId,
      academicSessionId,
      termId,
      classId,
      subjectId,
      assignment1Score,
      assignment2Score,
      test1Score,
      test2Score,
      examScore
    } = req.body;

    if (!await canEnterScores(prisma, req, { classId, subjectId, termId })) {
      return res.status(403).json({ error: NOT_ASSIGNED });
    }
    if (!await scoreContextOk(prisma, req, { classId, subjectId, termId, academicSessionId })) {
      return res.status(400).json({ error: NOT_VALID });
    }
    if (!await ownsScoreRow(prisma, req, { studentId, classId, subjectId, termId, academicSessionId })) {
      return res.status(403).json({ error: NOT_IN_CLASS });
    }
    if (!await studentFitsClass(prisma, req, { studentId, classId, subjectId, termId, academicSessionId })) {
      return res.status(400).json({ error: NOT_IN_CLASS });
    }

    // Get school weights and class custom weights
    const school = await prisma.school.findUnique({
      where: { id: req.schoolId },
      select: {
        assignment1Weight: true,
        assignment2Weight: true,
        test1Weight: true,
        test2Weight: true,
        examWeight: true,
        gradingSystem: true
      }
    });

    const classData = classId ? await prisma.class.findUnique({
      where: { id: parseInt(classId) },
      select: {
        assignment1Weight: true,
        assignment2Weight: true,
        test1Weight: true,
        test2Weight: true,
        examWeight: true
      }
    }) : null;

    const effectiveWeights = resolveClassWeights(school, classData);

    // Validate scores
    const validatedScores = validateScores(
      assignment1Score,
      assignment2Score,
      test1Score,
      test2Score,
      examScore,
      effectiveWeights
    );

    // Calculate total and grade
    const totalScore = calculateTotalScore(
      validatedScores.assignment1Score,
      validatedScores.assignment2Score,
      validatedScores.test1Score,
      validatedScores.test2Score,
      validatedScores.examScore
    );

    const grade = getGrade(totalScore, school.gradingSystem);

    // Fetch existing result for audit purposes
    const existingResult = await prisma.result.findUnique({
      where: {
        schoolId_studentId_subjectId_termId_academicSessionId: {
          schoolId: req.schoolId,
          studentId: parseInt(studentId),
          subjectId: parseInt(subjectId),
          termId: parseInt(termId),
          academicSessionId: parseInt(academicSessionId)
        }
      }
    });

    // All boxes empty: remove the record so the subject shows blank, not 0
    if (isCleared(validatedScores)) {
      if (existingResult && canRemove(existingResult)) {
        await prisma.result.delete({ where: { id: existingResult.id } });
        await calculatePositions(prisma, parseInt(classId), parseInt(subjectId), parseInt(termId), req.schoolId);
      }
      return res.json({ removed: true });
    }

    // Upsert result
    const result = await prisma.result.upsert({
      where: {
        schoolId_studentId_subjectId_termId_academicSessionId: {
          schoolId: req.schoolId,
          studentId: parseInt(studentId),
          subjectId: parseInt(subjectId),
          termId: parseInt(termId),
          academicSessionId: parseInt(academicSessionId)
        }
      },
      update: {
        ...validatedScores,
        totalScore,
        grade,
        teacherId: req.user.id
      },
      create: {
        schoolId: req.schoolId,
        studentId: parseInt(studentId),
        academicSessionId: parseInt(academicSessionId),
        termId: parseInt(termId),
        classId: parseInt(classId),
        subjectId: parseInt(subjectId),
        ...validatedScores,
        totalScore,
        grade,
        teacherId: req.user.id
      },
      include: {
        student: {
          include: {
            user: {
              select: {
                firstName: true,
                lastName: true
              }
            }
          }
        }
      }
    });

    res.json(result);

    // After saving, recalculate class statistics for this subject
    try {
      const avg = await calculateClassAverage(prisma, parseInt(classId), parseInt(subjectId), parseInt(termId), req.schoolId);
      await prisma.result.updateMany({
        where: {
          schoolId: req.schoolId,
          classId: parseInt(classId),
          subjectId: parseInt(subjectId),
          termId: parseInt(termId)
        },
        data: { classAverage: avg }
      });
      await calculatePositions(prisma, parseInt(classId), parseInt(subjectId), parseInt(termId), req.schoolId);
    } catch (calcError) {
      console.error('Recalculation error:', calcError);
    }

    // Log the entry/update with detailed audit trail
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: existingResult ? 'UPDATE_SCORE' : 'CREATE_SCORE',
      resource: 'RESULT',
      details: {
        studentId: parseInt(studentId),
        subjectId: parseInt(subjectId),
        termId: parseInt(termId),
        previousScores: existingResult ? {
          assignment1: existingResult.assignment1Score,
          assignment2: existingResult.assignment2Score,
          test1: existingResult.test1Score,
          test2: existingResult.test2Score,
          exam: existingResult.examScore,
          total: existingResult.totalScore
        } : null,
        newScores: {
          assignment1: validatedScores.assignment1Score,
          assignment2: validatedScores.assignment2Score,
          test1: validatedScores.test1Score,
          test2: validatedScores.test2Score,
          exam: validatedScores.examScore,
          total: totalScore
        }
      },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Error saving result:', error);
    if (isSystemError(error)) return res.status(500).json({ error: PLAIN_FAILURE });
    res.status(400).json({ error: error.message || 'Failed to save result' });
  }
});

// Batch entry for multiple students
router.post('/batch-entry', authenticate, authorize(['admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const {
      academicSessionId,
      termId,
      classId,
      subjectId,
      results
    } = req.body;

    // Validate required fields before processing any rows
    const parsedSessionId = parseInt(academicSessionId);
    const parsedTermId = parseInt(termId);
    const parsedClassId = parseInt(classId);
    const parsedSubjectId = parseInt(subjectId);

    if (isNaN(parsedSessionId) || isNaN(parsedTermId) || isNaN(parsedClassId) || isNaN(parsedSubjectId)) {
      return res.status(400).json({ error: 'Missing required fields: academicSessionId, termId, classId, and subjectId are all required.' });
    }

    if (!Array.isArray(results) || results.length === 0) {
      return res.status(400).json({ error: 'No results data provided.' });
    }

    if (results.length > MAX_BATCH_ROWS) {
      return res.status(400).json({ error: `Send at most ${MAX_BATCH_ROWS} scores at a time.` });
    }

    if (!await canEnterScores(prisma, req, { classId, subjectId, termId })) {
      return res.status(403).json({ error: NOT_ASSIGNED });
    }
    if (!await scoreContextOk(prisma, req, { classId, subjectId, termId, academicSessionId })) {
      return res.status(400).json({ error: NOT_VALID });
    }

    // The scores as they are now, so every change can be recorded with its previous value
    const rowStudentIds = results.map(r => parseInt(r && r.studentId, 10)).filter(Number.isInteger);
    const beforeRows = await prisma.result.findMany({
      where: {
        schoolId: req.schoolId,
        subjectId: parsedSubjectId,
        termId: parsedTermId,
        academicSessionId: parsedSessionId,
        studentId: { in: rowStudentIds }
      }
    });
    const before = new Map(beforeRows.map(r => [r.studentId, r]));
    const scoreSnapshot = (r) => r ? {
      assignment1: r.assignment1Score, assignment2: r.assignment2Score, test1: r.test1Score,
      test2: r.test2Score, exam: r.examScore, total: r.totalScore
    } : null;

    const savedResults = [];
    const errors = [];
    let clearedCount = 0;

    // Get school weights and class custom weights
    const school = await prisma.school.findUnique({
      where: { id: req.schoolId },
      select: {
        assignment1Weight: true,
        assignment2Weight: true,
        test1Weight: true,
        test2Weight: true,
        examWeight: true,
        gradingSystem: true
      }
    });

    const targetClassId = classId || (results && results[0] && results[0].classId);
    const classData = targetClassId ? await prisma.class.findUnique({
      where: { id: parseInt(targetClassId) },
      select: {
        assignment1Weight: true,
        assignment2Weight: true,
        test1Weight: true,
        test2Weight: true,
        examWeight: true
      }
    }) : null;

    const effectiveWeights = resolveClassWeights(school, classData);

    for (const resultData of results) {
      try {
        if (!resultData || typeof resultData !== 'object') throw new Error('Row is not valid');
        if (!await ownsScoreRow(prisma, req, { studentId: resultData.studentId, classId, subjectId, termId, academicSessionId })) {
          throw new Error(NOT_IN_CLASS);
        }
        if (!await studentFitsClass(prisma, req, { studentId: resultData.studentId, classId, subjectId, termId, academicSessionId })) {
          throw new Error(NOT_IN_CLASS);
        }

        // Validate scores
        const validatedScores = validateScores(
          resultData.assignment1Score,
          resultData.assignment2Score,
          resultData.test1Score,
          resultData.test2Score,
          resultData.examScore,
          effectiveWeights
        );

        // Calculate total and grade
        const totalScore = calculateTotalScore(
          validatedScores.assignment1Score,
          validatedScores.assignment2Score,
          validatedScores.test1Score,
          validatedScores.test2Score,
          validatedScores.examScore
        );

        const grade = getGrade(totalScore, school.gradingSystem);

        // All boxes empty: remove the record so the subject shows blank, not 0
        if (isCleared(validatedScores)) {
          const where = {
            schoolId: req.schoolId,
            studentId: parseInt(resultData.studentId),
            subjectId: parsedSubjectId,
            termId: parsedTermId,
            academicSessionId: parsedSessionId
          };
          const existing = await prisma.result.findFirst({ where });
          if (existing && canRemove(existing)) {
            await prisma.result.delete({ where: { id: existing.id } });
            logAction({
              schoolId: req.schoolId,
              userId: req.user.id,
              action: 'CLEAR_SCORE',
              resource: 'RESULT',
              details: { studentId: parseInt(resultData.studentId), subjectId: parsedSubjectId, termId: parsedTermId, previousScores: scoreSnapshot(existing), newScores: null },
              ipAddress: req.ip
            });
          }
          clearedCount++;
          continue;
        }

        // Upsert result
        const result = await prisma.result.upsert({
          where: {
            schoolId_studentId_subjectId_termId_academicSessionId: {
              schoolId: req.schoolId,
              studentId: parseInt(resultData.studentId),
              subjectId: parsedSubjectId,
              termId: parsedTermId,
              academicSessionId: parsedSessionId
            }
          },
          update: {
            ...validatedScores,
            totalScore,
            grade,
            teacherId: req.user.id
          },
          create: {
            schoolId: req.schoolId,
            studentId: parseInt(resultData.studentId),
            academicSessionId: parsedSessionId,
            termId: parsedTermId,
            classId: parsedClassId,
            subjectId: parsedSubjectId,
            ...validatedScores,
            totalScore,
            grade,
            teacherId: req.user.id
          }
        });

        savedResults.push(result);

        // Record the change with the score it replaced (rows that did not change are not recorded)
        const previous = before.get(parseInt(resultData.studentId));
        const now = scoreSnapshot(result);
        const was = scoreSnapshot(previous);
        if (!was || JSON.stringify(was) !== JSON.stringify(now)) {
          logAction({
            schoolId: req.schoolId,
            userId: req.user.id,
            action: previous ? 'UPDATE_SCORE' : 'CREATE_SCORE',
            resource: 'RESULT',
            details: {
              studentId: parseInt(resultData.studentId),
              subjectId: parsedSubjectId,
              termId: parsedTermId,
              previousScores: was,
              newScores: now
            },
            ipAddress: req.ip
          });
        }
      } catch (error) {
        if (isSystemError(error)) console.error('Batch entry row error:', error);
        errors.push({
          studentId: resultData && resultData.studentId,
          error: isSystemError(error) ? PLAIN_FAILURE : error.message
        });
      }
    }

    // Calculate positions and class average after batch entry (Must be school-aware? Usually classId is enough but schoolId is safer)
    if (savedResults.length + clearedCount > 0) {
      await calculatePositions(prisma, parsedClassId, parsedSubjectId, parsedTermId, req.schoolId);
      const classAverage = await calculateClassAverage(prisma, parsedClassId, parsedSubjectId, parsedTermId, req.schoolId);

      // Update class average for all results
      await prisma.result.updateMany({
        where: {
          schoolId: req.schoolId,
          classId: parsedClassId,
          subjectId: parsedSubjectId,
          termId: parsedTermId
        },
        data: {
          classAverage
        }
      });
    }

    // Return appropriate status: 400 if ALL rows failed, 200 otherwise
    const statusCode = savedResults.length + clearedCount === 0 ? 400 : 200;

    res.status(statusCode).json({
      success: savedResults.length + clearedCount,
      errorCount: errors.length,
      savedResults,
      errorDetails: errors,
      ...(savedResults.length + clearedCount === 0 && errors.length > 0 ? { error: `All ${errors.length} result(s) failed to save. First error: ${errors[0]?.error || 'Unknown error'}` } : {})
    });

    // Log the batch action
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'BATCH_UPSERT',
      resource: 'RESULT_ENHANCED',
      details: {
        classId: parsedClassId,
        subjectId: parsedSubjectId,
        termId: parsedTermId,
        successCount: savedResults.length,
        errorCount: errors.length
      },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Error in batch entry:', error);
    res.status(500).json({ error: 'Failed to process batch entry' });
  }
});

// Submit results (lock for editing)
router.post('/submit', authenticate, authorize(['admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const { classId, subjectId, termId } = req.body;

    if (!await canEnterScores(prisma, req, { classId, subjectId, termId })) {
      return res.status(403).json({ error: NOT_ASSIGNED });
    }
    if (!await scoreContextOk(prisma, req, { classId, subjectId, termId })) {
      return res.status(400).json({ error: NOT_VALID });
    }

    // Update all results for this class/subject/term to submitted
    const updated = await prisma.result.updateMany({
      where: {
        schoolId: req.schoolId,
        classId: parseInt(classId),
        subjectId: parseInt(subjectId),
        termId: parseInt(termId)
      },
      data: {
        isSubmitted: true,
        submittedAt: new Date()
      }
    });

    res.json({
      message: 'Results submitted successfully',
      count: updated.count
    });

    // Log the submission
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'SUBMIT_RESULTS',
      resource: 'RESULT_ENHANCED',
      details: {
        classId: parseInt(classId),
        subjectId: parseInt(subjectId),
        termId: parseInt(termId),
        count: updated.count
      },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Error submitting results:', error);
    res.status(500).json({ error: 'Failed to submit results' });
  }
});

module.exports = router;
