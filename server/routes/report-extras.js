const express = require('express');
const router = express.Router();
const { sectionClassParam, sectionStudentParam } = require('../middleware/auth');
router.param('classId', sectionClassParam);
router.param('studentId', sectionStudentParam);
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { requireStudentAccess } = require('../utils/access');
const { logAction } = require('../utils/audit');

const DEFAULT_DOMAINS = [
  { name: 'Punctuality', description: 'Time-keeping and attendance', maxScore: 5 },
  { name: 'Neatness', description: 'Personal grooming and tidiness', maxScore: 5 },
  { name: 'Politeness', description: 'Respect and courtesy towards others', maxScore: 5 },
  { name: 'Honesty', description: 'Truthfulness and integrity', maxScore: 5 },
  { name: 'Relationship with others', description: 'Interpersonal skills and friendliness', maxScore: 5 },
  { name: 'Cooperation', description: 'Teamwork and willingness to help', maxScore: 5 },
  { name: 'Leadership', description: 'Initiative and peer guidance', maxScore: 5 },
  { name: 'Self Control', description: 'Emotional regulation and discipline', maxScore: 5 },
  { name: 'Attentiveness', description: 'Concentration and focus in class', maxScore: 5 },
  { name: 'Reliability', description: 'Dependability in duties', maxScore: 5 },
  { name: 'Perseverance', description: 'Persistence and determination', maxScore: 5 },
  { name: 'Handwriting', description: 'Legibility and handwriting style', maxScore: 5 },
  { name: 'Games/Sports', description: 'Physical agility and sportsmanship', maxScore: 5 },
  { name: 'Crafts', description: 'Creative hands-on skills', maxScore: 5 },
  { name: 'Musical Skills', description: 'Rhythm and musical ability', maxScore: 5 },
  { name: 'Drawing/Painting', description: 'Artistic and visual design skills', maxScore: 5 },
  { name: 'Verbal Communication', description: 'Expression and clarity of speech', maxScore: 5 },
  { name: 'Fluency in Speech', description: 'Speech rate and pronunciation', maxScore: 5 },
  { name: 'Physical Agility', description: 'Coordination and physical stamina', maxScore: 5 }
];

// Get grading domains (psychomotor, etc) - Auto-seeds defaults if empty
router.get('/domains', authenticate, async (req, res) => {
  try {
    let domains = await prisma.psychomotorDomain.findMany({
      where: { schoolId: req.schoolId },
      orderBy: { id: 'asc' }
    });

    if (domains.length === 0) {
      // Auto-seed default domains out-of-the-box
      await prisma.psychomotorDomain.createMany({
        data: DEFAULT_DOMAINS.map(d => ({
          ...d,
          schoolId: req.schoolId,
          isActive: true
        })),
        skipDuplicates: true
      });

      domains = await prisma.psychomotorDomain.findMany({
        where: { schoolId: req.schoolId },
        orderBy: { id: 'asc' }
      });
    }

    res.json(domains);
  } catch (error) {
    console.error('Fetch domains error:', error);
    res.status(500).json({ error: 'Failed to fetch domains' });
  }
});

// Reset domains to default standard set
router.post('/domains/reset', authenticate, authorize(['admin', 'principal']), async (req, res) => {
  try {
    await prisma.psychomotorDomain.deleteMany({
      where: { schoolId: req.schoolId }
    });

    await prisma.psychomotorDomain.createMany({
      data: DEFAULT_DOMAINS.map(d => ({
        ...d,
        schoolId: req.schoolId,
        isActive: true
      })),
      skipDuplicates: true
    });

    const domains = await prisma.psychomotorDomain.findMany({
      where: { schoolId: req.schoolId },
      orderBy: { id: 'asc' }
    });

    res.json(domains);
  } catch (error) {
    console.error('Reset domains error:', error);
    res.status(500).json({ error: 'Failed to reset domains' });
  }
});

// Create a new psychomotor domain
router.post('/domains', authenticate, authorize(['admin', 'principal']), async (req, res) => {
  try {
    const { name, description, maxScore } = req.body;
    if (!name || name.trim() === '') return res.status(400).json({ error: 'Domain name is required' });

    let parsedMaxScore = maxScore ? parseInt(maxScore) : 5;
    if (isNaN(parsedMaxScore) || parsedMaxScore < 1 || parsedMaxScore > 100) {
      return res.status(400).json({ error: 'Max score must be between 1 and 100' });
    }

    const domain = await prisma.psychomotorDomain.create({
      data: {
        schoolId: req.schoolId,
        name: name.trim(),
        description: description?.trim() || null,
        maxScore: parsedMaxScore,
        isActive: true
      }
    });
    res.status(201).json(domain);
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(400).json({ error: 'A domain with this name already exists' });
    }
    res.status(500).json({ error: 'Failed to create domain' });
  }
});

// Update a psychomotor domain
router.put('/domains/:id', authenticate, authorize(['admin', 'principal']), async (req, res) => {
  try {
    const { id } = req.params;
    const { name, description, maxScore, isActive } = req.body;

    if (name !== undefined && name.trim() === '') {
      return res.status(400).json({ error: 'Domain name cannot be empty' });
    }

    let parsedMaxScore = maxScore ? parseInt(maxScore) : undefined;
    if (parsedMaxScore !== undefined && (isNaN(parsedMaxScore) || parsedMaxScore < 1 || parsedMaxScore > 100)) {
      return res.status(400).json({ error: 'Max score must be between 1 and 100' });
    }

    const domain = await prisma.psychomotorDomain.update({
      where: { id: parseInt(id), schoolId: req.schoolId },
      data: {
        name: name?.trim(),
        description: description?.trim() || null,
        maxScore: parsedMaxScore,
        isActive: isActive !== undefined ? !!isActive : undefined
      }
    });
    res.json(domain);
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(400).json({ error: 'A domain with this name already exists' });
    }
    res.status(500).json({ error: 'Failed to update domain' });
  }
});

// Delete a psychomotor domain
router.delete('/domains/:id', authenticate, authorize(['admin', 'principal']), async (req, res) => {
  try {
    const { id } = req.params;
    await prisma.psychomotorDomain.delete({
      where: { id: parseInt(id), schoolId: req.schoolId }
    });
    res.json({ message: 'Domain deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete domain' });
  }
});


// Saved skill ratings and which comments are filled in, for every student in a class.
// '_comments' is a separate key so that older copies of the app, which only look up
// student ids, keep working until they refresh.
router.get('/rating-status/:classId/:termId', authenticate, authorize(['admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const classId = parseInt(req.params.classId);
    const termId = parseInt(req.params.termId);
    if (!classId || !termId) return res.status(400).json({ error: 'Class and term are required' });

    const students = await prisma.student.findMany({
      where: { schoolId: req.schoolId, classId },
      select: { id: true }
    });
    const cards = await prisma.studentReportCard.findMany({
      where: { schoolId: req.schoolId, termId, studentId: { in: students.map(s => s.id) } },
      select: { studentId: true, psychomotorRatings: true, formMasterRemark: true, principalRemark: true }
    });

    const status = {};
    const comments = {};
    for (const card of cards) {
      let parsed = [];
      try {
        parsed = JSON.parse(card.psychomotorRatings || '[]');
      } catch (e) {
        parsed = [];
      }
      status[card.studentId] = Array.isArray(parsed) ? parsed : (parsed?.ratings || []);

      // Same rule as the printed report: the development plan wins when there is one
      const plan = parsed?.developmentPlan || {
        teacherComment: card.formMasterRemark,
        headTeacherComment: card.principalRemark
      };
      comments[card.studentId] = Object.fromEntries(
        Object.entries(plan).map(([key, value]) => [key, Boolean(String(value || '').trim())])
      );
    }
    status._comments = comments;
    res.json(status);
  } catch (error) {
    console.error('Fetch rating status error:', error);
    res.status(500).json({ error: 'Failed to fetch grading status' });
  }
});

// Get remarks/psychomotor for a student in a term
router.get('/:studentId/:termId', authenticate, requireStudentAccess(prisma), async (req, res) => {
  try {
    const { studentId, termId } = req.params;

    const reportExtras = await prisma.studentReportCard.findFirst({
      where: {
        studentId: parseInt(studentId),
        termId: parseInt(termId),
        schoolId: req.schoolId
      }
    });

    if (!reportExtras) {
      // Return empty structure instead of 404 to simplify frontend logic
      return res.json({
        formMasterRemark: '',
        principalRemark: '',
        psychomotorRatings: []
      });
    }

    let ratings = [];
    let developmentPlan = null;
    let progressAtAGlance = null;
    let attendanceOverride = null;

    if (reportExtras.psychomotorRatings) {
      try {
        const parsed = JSON.parse(reportExtras.psychomotorRatings);
        if (Array.isArray(parsed)) {
          ratings = parsed;
        } else if (parsed && typeof parsed === 'object') {
          ratings = Array.isArray(parsed.ratings) ? parsed.ratings : [];
          developmentPlan = parsed.developmentPlan || null;
          progressAtAGlance = parsed.progressAtAGlance || null;
          attendanceOverride = parsed.attendanceOverride || null;
        }
      } catch (e) {
        ratings = [];
      }
    }

    res.json({
      ...reportExtras,
      psychomotorRatings: ratings,
      developmentPlan,
      progressAtAGlance,
      attendanceOverride
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch report details' });
  }
});

// Save remarks/psychomotor
router.post('/save', authenticate, authorize(['admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const {
      studentId,
      termId,
      classId,
      formMasterRemark,
      principalRemark,
      psychomotorRatings,
      developmentPlan,
      progressAtAGlance,
      attendanceOverride
    } = req.body;

    // Get Term to find Session Id
    const term = await prisma.term.findFirst({
      where: {
        id: parseInt(termId),
        schoolId: req.schoolId
      }
    });

    if (!term) return res.status(404).json({ error: 'Term not found' });

    const payloadToStore = (developmentPlan || progressAtAGlance || attendanceOverride) ? {
      ratings: Array.isArray(psychomotorRatings) ? psychomotorRatings : [],
      developmentPlan: developmentPlan || null,
      progressAtAGlance: progressAtAGlance || null,
      attendanceOverride: attendanceOverride || null
    } : psychomotorRatings;

    // Upsert
    const reportCard = await prisma.studentReportCard.upsert({
      where: {
        schoolId_studentId_termId_academicSessionId: {
          schoolId: req.schoolId,
          studentId: parseInt(studentId),
          termId: parseInt(termId),
          academicSessionId: term.academicSessionId
        }
      },
      update: {
        formMasterRemark: developmentPlan?.teacherComment || formMasterRemark,
        principalRemark: developmentPlan?.headTeacherComment || principalRemark,
        psychomotorRatings: JSON.stringify(payloadToStore)
      },
      create: {
        schoolId: req.schoolId,
        studentId: parseInt(studentId),
        termId: parseInt(termId),
        academicSessionId: term.academicSessionId,
        classId: parseInt(classId),
        formMasterRemark: developmentPlan?.teacherComment || formMasterRemark,
        principalRemark: developmentPlan?.headTeacherComment || principalRemark,
        psychomotorRatings: JSON.stringify(payloadToStore)
      }
    });

    res.json(reportCard);

    // Log the action
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'UPDATE',
      resource: 'REPORT_CARD_EXTRAS',
      details: {
        studentId: parseInt(studentId),
        termId: parseInt(termId),
        classId: parseInt(classId),
        hasFormMasterRemark: !!formMasterRemark,
        hasPrincipalRemark: !!principalRemark,
        psychomotorCount: psychomotorRatings?.length || 0
      },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Save report extras error:', error);
    res.status(500).json({ error: 'Failed to save report details' });
  }
});

// Get remark suggestions based on grade
router.get('/suggestions/:grade', authenticate, (req, res) => {
  const { grade } = req.params;
  const { getSuggestedRemarks } = require('../utils/grading');
  const suggestions = getSuggestedRemarks(grade.toUpperCase());
  res.json(suggestions);
});

module.exports = router;
