const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { requireClassAccess } = require('../utils/classAccess');
const { logAction } = require('../utils/audit');
const multer = require('multer');
const path = require('path');

// Use memory storage for Base64 DB persistence (survives Render's ephemeral filesystem)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 } // 15MB
});

// Helper: convert buffer to data URI
function fileToBase64(file) {
  const base64 = file.buffer.toString('base64');
  return `data:${file.mimetype};base64,${base64}`;
}

// ============ HOMEWORK ============

// Get Homework for a specific class
router.get('/homework/class/:classId', authenticate, requireClassAccess(prisma), async (req, res) => {
  try {
    const { classId } = req.params;
    const { termId } = req.query;

    const whereClause = { classId: parseInt(classId), schoolId: req.schoolId };
    if (termId) {
      whereClause.termId = parseInt(termId);
    }

    const homeworks = await prisma.homework.findMany({
      where: whereClause,
      include: {
        subject: { select: { name: true } },
        teacher: { select: { firstName: true, lastName: true } },
        _count: { select: { submissions: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    // If student, check if they've submitted
    if (req.user.role === 'student') {
      const student = await prisma.student.findUnique({ where: { userId: req.user.id } });
      if (student) {
        const homeworksWithStatus = await Promise.all(homeworks.map(async (hw) => {
          const submission = await prisma.homeworkSubmission.findUnique({
            where: { homeworkId_studentId: { homeworkId: hw.id, studentId: student.id } }
          });
          return { ...hw, submitted: !!submission, submission };
        }));
        return res.json(homeworksWithStatus);
      }
    }

    res.json(homeworks);
  } catch (error) {
    console.error('Get homework error:', error);
    res.status(500).json({ error: 'Failed to fetch homework' });
  }
});

// Create Homework (Teacher)
router.post('/homework', authenticate, authorize(['teacher', 'admin']), upload.single('file'), async (req, res) => {
  try {
    const { classId, subjectId, title, description, dueDate, externalUrl, termId, sessionId } = req.body;

    let fileUrl = externalUrl || null;
    let fileName = null;

    if (req.file) {
      // Store as Base64 in DB
      fileUrl = fileToBase64(req.file);
      fileName = req.file.originalname;
    }

    const ownClass = await prisma.class.findFirst({ where: { id: parseInt(classId), schoolId: req.schoolId }, select: { id: true } });
    if (!ownClass) return res.status(404).json({ error: 'Class not found' });

    // TEACHER CHECK: Ensure teacher is assigned to this class and subject
    if (req.user.role === 'teacher') {
      const assignment = await prisma.teacherAssignment.findFirst({
        where: {
          teacherId: req.user.id,
          classSubject: {
            classId: parseInt(classId),
            subjectId: parseInt(subjectId)
          }
        }
      });

      if (!assignment) {
        return res.status(403).json({ error: 'Unauthorized: You are not assigned to teach this subject in this class.' });
      }
    }

    // If termId or sessionId is missing, try to get current active ones
    let finalTermId = termId ? parseInt(termId) : null;
    let finalSessionId = sessionId ? parseInt(sessionId) : null;

    if (!finalTermId || !finalSessionId) {
      const currentTerm = await prisma.term.findFirst({
        where: { schoolId: req.schoolId, isCurrent: true },
        include: { academicSession: true }
      });
      if (currentTerm) {
        if (!finalTermId) finalTermId = currentTerm.id;
        if (!finalSessionId) finalSessionId = currentTerm.academicSessionId;
      }
    }

    const homework = await prisma.homework.create({
      data: {
        schoolId: req.schoolId,
        classId: parseInt(classId),
        subjectId: parseInt(subjectId),
        teacherId: req.user.id,
        termId: finalTermId,
        sessionId: finalSessionId,
        title,
        description,
        fileUrl,
        fileName,
        dueDate: dueDate ? new Date(dueDate) : null
      }
    });

    res.status(201).json(homework);
    logAction({
      schoolId: req.schoolId, userId: req.user.id, action: 'CREATE', resource: 'HOMEWORK',
      details: { homeworkId: homework.id, title, method: 'base64_database_storage' }, ipAddress: req.ip
    });
  } catch (error) {
    console.error('Create homework error:', error);
    res.status(500).json({ error: 'Failed' });
  }
});

// Submit Homework (Student)
router.post('/homework/:id/submit', authenticate, authorize(['student']), upload.single('file'), async (req, res) => {
  try {
    const homeworkId = parseInt(req.params.id);
    const student = await prisma.student.findUnique({ where: { userId: req.user.id } });

    if (!student) return res.status(404).json({ error: 'Student record not found' });
    const target = await prisma.homework.findFirst({
      where: { id: homeworkId, schoolId: req.schoolId, classId: student.classId || -1 },
      select: { id: true }
    });
    if (!target) return res.status(404).json({ error: 'Homework not found for your class' });
    if (!req.file) return res.status(400).json({ error: 'Please upload a file' });

    const fileUrl = fileToBase64(req.file);
    const fileName = req.file.originalname;

    const submission = await prisma.homeworkSubmission.upsert({
      where: { homeworkId_studentId: { homeworkId, studentId: student.id } },
      update: {
        fileUrl,
        fileName,
        submittedAt: new Date()
      },
      create: {
        schoolId: req.schoolId,
        homeworkId,
        studentId: student.id,
        fileUrl,
        fileName
      }
    });

    res.json(submission);
  } catch (error) {
    console.error('Submit homework error:', error);
    res.status(500).json({ error: 'Failed' });
  }
});

// Get Submissions for a Homework (Teacher)
router.get('/homework/:id/submissions', authenticate, authorize(['teacher', 'admin']), async (req, res) => {
  try {
    const homeworkId = parseInt(req.params.id);
    const hw = await prisma.homework.findFirst({ where: { id: homeworkId, schoolId: req.schoolId }, select: { teacherId: true } });
    if (!hw) return res.status(404).json({ error: 'Not found' });
    if (req.user.role === 'teacher' && hw.teacherId !== req.user.id) {
      return res.status(403).json({ error: 'Only the teacher who set this homework can view its submissions' });
    }
    const submissions = await prisma.homeworkSubmission.findMany({
      where: { homeworkId, schoolId: req.schoolId },
      include: {
        student: {
          include: { user: { select: { firstName: true, lastName: true } } }
        }
      }
    });
    res.json(submissions);
  } catch (error) {
    res.status(500).json({ error: 'Failed' });
  }
});

// Grade Submission (Teacher)
router.put('/submissions/:id/grade', authenticate, authorize(['teacher', 'admin']), async (req, res) => {
  try {
    const { id } = req.params;
    const { grade, feedback } = req.body;

    const found = await prisma.homeworkSubmission.findFirst({
      where: { id: parseInt(id), schoolId: req.schoolId },
      include: { Homework: { select: { teacherId: true } } }
    });
    if (!found) return res.status(404).json({ error: 'Not found' });
    if (req.user.role === 'teacher' && found.Homework.teacherId !== req.user.id) {
      return res.status(403).json({ error: 'Only the teacher who set this homework can grade it' });
    }

    const submission = await prisma.homeworkSubmission.update({
      where: { id: parseInt(id) },
      data: { grade, feedback, gradedBy: req.user.id }
    });

    res.json(submission);
  } catch (error) {
    res.status(500).json({ error: 'Failed to grade' });
  }
});

// Delete Homework
router.delete('/homework/:id', authenticate, authorize(['teacher', 'admin']), async (req, res) => {
  try {
    const { id } = req.params;
    const hw = await prisma.homework.findFirst({ where: { id: parseInt(id), schoolId: req.schoolId } });

    if (!hw) return res.status(404).json({ error: 'Not found' });
    if (req.user.role === 'teacher' && hw.teacherId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    await prisma.homework.delete({ where: { id: parseInt(id) } });
    res.json({ message: 'Deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed' });
  }
});

// ============ LEARNING RESOURCES ============

// Get Resources
router.get('/resources/class/:classId', authenticate, requireClassAccess(prisma), async (req, res) => {
  try {
    const { classId } = req.params;
    const { termId } = req.query;

    const whereClause = { classId: parseInt(classId), schoolId: req.schoolId };
    if (termId) {
      whereClause.termId = parseInt(termId);
    }

    const resources = await prisma.learningResource.findMany({
      where: whereClause,
      include: {
        subject: { select: { name: true } },
        teacher: { select: { firstName: true, lastName: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
    res.json(resources);
  } catch (error) {
    res.status(500).json({ error: 'Failed' });
  }
});

// Create Resource (Teacher)
router.post('/resources', authenticate, authorize(['teacher', 'admin']), upload.single('file'), async (req, res) => {
  try {
    const { classId, subjectId, title, description, type, externalUrl, termId, sessionId } = req.body;

    let fileUrl = externalUrl || null;
    let fileName = null;

    if (req.file) {
      fileUrl = fileToBase64(req.file);
      fileName = req.file.originalname;
    }

    const ownClass = await prisma.class.findFirst({ where: { id: parseInt(classId), schoolId: req.schoolId }, select: { id: true } });
    if (!ownClass) return res.status(404).json({ error: 'Class not found' });

    // TEACHER CHECK: Ensure teacher is assigned to this class and subject
    if (req.user.role === 'teacher') {
      const assignment = await prisma.teacherAssignment.findFirst({
        where: {
          teacherId: req.user.id,
          classSubject: {
            classId: parseInt(classId),
            subjectId: parseInt(subjectId)
          }
        }
      });

      if (!assignment) {
        return res.status(403).json({ error: 'Unauthorized: You are not assigned to teach this subject in this class.' });
      }
    }

    // Current Term/Session fallback
    let finalTermId = termId ? parseInt(termId) : null;
    let finalSessionId = sessionId ? parseInt(sessionId) : null;

    if (!finalTermId || !finalSessionId) {
      const currentTerm = await prisma.term.findFirst({
        where: { schoolId: req.schoolId, isCurrent: true },
        include: { academicSession: true }
      });
      if (currentTerm) {
        if (!finalTermId) finalTermId = currentTerm.id;
        if (!finalSessionId) finalSessionId = currentTerm.academicSessionId;
      }
    }

    const resource = await prisma.learningResource.create({
      data: {
        schoolId: req.schoolId,
        classId: parseInt(classId),
        subjectId: parseInt(subjectId),
        teacherId: req.user.id,
        termId: finalTermId,
        sessionId: finalSessionId,
        title,
        description,
        fileUrl,
        fileName,
        type: type || 'note'
      }
    });

    res.status(201).json(resource);
  } catch (error) {
    console.error('Create resource error:', error);
    res.status(500).json({ error: 'Failed' });
  }
});

// Update Resource
router.put('/resources/:id', authenticate, authorize(['teacher', 'admin']), upload.single('file'), async (req, res) => {
  try {
    const { id } = req.params;
    const { classId, subjectId, title, description, type, externalUrl } = req.body;

    const existing = await prisma.learningResource.findFirst({ where: { id: parseInt(id), schoolId: req.schoolId } });
    if (!existing) return res.status(404).json({ error: 'Resource not found' });

    // Authorization check
    if (req.user.role === 'teacher' && existing.teacherId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized to edit this resource' });
    }

    const newClassId = classId ? parseInt(classId) : existing.classId;
    const newSubjectId = subjectId ? parseInt(subjectId) : existing.subjectId;
    if (newClassId !== existing.classId || newSubjectId !== existing.subjectId) {
      const allowed = req.user.role === 'teacher'
        ? await prisma.teacherAssignment.findFirst({ where: { teacherId: req.user.id, schoolId: req.schoolId, classSubject: { classId: newClassId, subjectId: newSubjectId } } })
        : await prisma.class.findFirst({ where: { id: newClassId, schoolId: req.schoolId } });
      if (!allowed) return res.status(403).json({ error: 'You cannot move this material to that class and subject' });
    }

    let fileUrl = externalUrl || existing.fileUrl;
    let fileName = existing.fileName;

    if (req.file) {
      fileUrl = fileToBase64(req.file);
      fileName = req.file.originalname;
    } else if (externalUrl) {
      fileName = null;
    }

    const updated = await prisma.learningResource.update({
      where: { id: parseInt(id) },
      data: {
        classId: classId ? parseInt(classId) : existing.classId,
        subjectId: subjectId ? parseInt(subjectId) : existing.subjectId,
        title: title || existing.title,
        description: description || existing.description,
        type: type || existing.type,
        fileUrl,
        fileName
      }
    });

    res.json(updated);
  } catch (error) {
    console.error('Update resource error:', error);
    res.status(500).json({ error: 'Failed to update resource' });
  }
});

// Delete Resource
router.delete('/resources/:id', authenticate, authorize(['teacher', 'admin']), async (req, res) => {
  try {
    const { id } = req.params;
    const resource = await prisma.learningResource.findFirst({ where: { id: parseInt(id), schoolId: req.schoolId } });

    if (!resource) return res.status(404).json({ error: 'Not found' });
    if (req.user.role === 'teacher' && resource.teacherId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    await prisma.learningResource.delete({ where: { id: parseInt(id) } });
    res.json({ message: 'Deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed' });
  }
});

module.exports = router;
