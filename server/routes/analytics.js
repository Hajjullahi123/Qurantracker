const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize, denySectionedSubAdmin } = require('../middleware/auth');
const { staffOnly } = require('../utils/access');

// Staff only: students and parents must not read school-wide rankings or at-risk lists.
router.use(staffOnly);

// Helper to check if results are published for any class in the school for a term
async function isTermPublished(schoolId, termId = null) {
  const where = {
    schoolId: parseInt(schoolId),
    isPublished: true
  };

  if (termId) {
    where.termId = parseInt(termId);
  }

  const publications = await prisma.resultPublication.findMany({
    where,
    select: { classId: true }
  });

  if (publications.length > 0) return true;

  // Fallback to legacy flag for current term if no ResultPublication records exist
  const currentTerm = await prisma.term.findFirst({
    where: { isCurrent: true, schoolId: parseInt(schoolId) }
  });

  if (currentTerm && (!termId || parseInt(termId) === currentTerm.id)) {
    const publishedClasses = await prisma.class.findMany({
      where: {
        schoolId: parseInt(schoolId),
        isResultPublished: true
      }
    });
    return publishedClasses.length > 0;
  }

  return false;
}

// Results of one term only (the one asked for, else the current term), for students who are
// still enrolled. Mixing every term ever recorded made these numbers meaningless.
async function resultScope(req) {
  const schoolId = parseInt(req.schoolId);
  let termId = req.query.termId ? parseInt(req.query.termId) : null;
  if (!termId) {
    const current = await prisma.term.findFirst({ where: { schoolId, isCurrent: true }, select: { id: true } });
    termId = current ? current.id : null;
  }
  const where = { schoolId, student: { isDeleted: false, ...(req.query.termId ? {} : { status: { in: ['active', 'ACTIVE'] } }) } };
  if (termId) where.termId = termId;
  // A section administrator sees only the classes in their sections
  if (req.user && req.user.role === 'sub_admin') where.student.classId = { in: req.allowedClassIds || [-1] };
  return where;
}

// Get class-wise performance
router.get('/class-performance', authenticate, async (req, res) => {
  try {
    // Check publication
    if (req.user.role !== 'superadmin' && !await isTermPublished(req.schoolId)) {
      return res.status(403).json({
        error: 'Results Not Published',
        message: 'Statistical insights are only available once results have been officially published.'
      });
    }

    const results = await prisma.result.findMany({
      where: await resultScope(req),
      include: {
        student: { include: { classModel: true } },
        exam: true
      }
    });

    // Group by class and calculate averages
    const classPerformance = {};
    results.forEach(result => {
      const className = result.student.classModel ? `${result.student.classModel.name} ${result.student.classModel.arm}` : 'N/A';
      if (!classPerformance[className]) {
        classPerformance[className] = { total: 0, count: 0 };
      }
      classPerformance[className].total += (result.marks || result.totalScore || 0);
      classPerformance[className].count += 1;
    });

    const data = Object.keys(classPerformance).map(className => ({
      class: className,
      average: (classPerformance[className].total / classPerformance[className].count).toFixed(2)
    }));

    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get subject-wise performance
router.get('/subject-performance', authenticate, async (req, res) => {
  try {
    // Check publication
    if (req.user.role !== 'superadmin' && !await isTermPublished(req.schoolId)) {
      return res.status(403).json({
        error: 'Results Not Published',
        message: 'Statistical insights are only available once results have been officially published.'
      });
    }

    const results = await prisma.result.findMany({
      where: await resultScope(req),
      include: {
        subject: true
      }
    });

    // Group by subject and calculate averages
    const subjectPerformance = {};
    results.forEach(result => {
      const subjectName = result.subject?.name || 'Unknown';
      if (!subjectPerformance[subjectName]) {
        subjectPerformance[subjectName] = { total: 0, count: 0 };
      }
      subjectPerformance[subjectName].total += (result.marks || result.totalScore || 0);
      subjectPerformance[subjectName].count += 1;
    });

    const data = Object.keys(subjectPerformance).map(subjectName => ({
      subject: subjectName,
      average: (subjectPerformance[subjectName].total / subjectPerformance[subjectName].count).toFixed(2)
    }));

    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get grade distribution
router.get('/grade-distribution', authenticate, async (req, res) => {
  try {
    // Check publication
    if (req.user.role !== 'superadmin' && !await isTermPublished(req.schoolId)) {
      return res.status(403).json({
        error: 'Results Not Published',
        message: 'Statistical insights are only available once results have been officially published.'
      });
    }

    const calculateGrade = (marks) => {
      if (marks >= 90) return 'A+';
      if (marks >= 80) return 'A';
      if (marks >= 70) return 'B';
      if (marks >= 60) return 'C';
      if (marks >= 50) return 'D';
      return 'F';
    };

    const results = await prisma.result.findMany({
      where: await resultScope(req)
    });

    const gradeDistribution = { 'A+': 0, 'A': 0, 'B': 0, 'C': 0, 'D': 0, 'F': 0 };
    results.forEach(result => {
      const marks = result.marks || result.totalScore || 0;
      const grade = result.grade || calculateGrade(marks);
      if (gradeDistribution[grade] !== undefined) {
        gradeDistribution[grade] += 1;
      }
    });

    res.json(gradeDistribution);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get top performers
router.get('/top-performers', authenticate, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 10;

    // Check publication
    if (req.user.role !== 'admin' && req.user.role !== 'principal' && !await isTermPublished(req.schoolId)) {
      return res.status(403).json({
        error: 'Results Not Published',
        message: 'Statistical insights are only available once results have been officially published.'
      });
    }

    // Get all results grouped by student
    const results = await prisma.result.findMany({
      where: await resultScope(req),
      include: {
        student: {
          include: {
            user: { select: { firstName: true, lastName: true } },
            classModel: true
          }
        }
      }
    });

    // Calculate average for each student
    const studentAverages = {};
    results.forEach(result => {
      const studentId = result.studentId;
      if (!studentAverages[studentId]) {
        studentAverages[studentId] = {
          student: result.student,
          total: 0,
          count: 0
        };
      }
      studentAverages[studentId].total += result.totalScore || 0;
      studentAverages[studentId].count += 1;
    });

    // Calculate averages and sort
    const topPerformers = Object.values(studentAverages)
      .map(data => ({
        name: data.student.user ? `${data.student.user.firstName} ${data.student.user.lastName}` : (data.student.name || data.student.admissionNumber || 'Student'),
        admissionNumber: data.student.admissionNumber,
        class: data.student.classModel ? `${data.student.classModel.name} ${data.student.classModel.arm}` : 'N/A',
        average: (data.total / data.count).toFixed(2)
      }))
      .sort((a, b) => b.average - a.average)
      .slice(0, limit);

    res.json(topPerformers);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get students needing attention (below 50%)
router.get('/students-at-risk', authenticate, async (req, res) => {
  try {
    // Check publication
    if (req.user.role !== 'admin' && req.user.role !== 'principal' && !await isTermPublished(req.schoolId)) {
      return res.status(403).json({
        error: 'Results Not Published',
        message: 'Statistical insights are only available once results have been officially published.'
      });
    }

    const results = await prisma.result.findMany({
      where: await resultScope(req),
      include: {
        student: {
          include: {
            user: { select: { firstName: true, lastName: true } },
            classModel: true
          }
        }
      }
    });

    // Calculate average for each student
    const studentAverages = {};
    results.forEach(result => {
      const studentId = result.studentId;
      if (!studentAverages[studentId]) {
        studentAverages[studentId] = {
          student: result.student,
          total: 0,
          count: 0
        };
      }
      studentAverages[studentId].total += result.totalScore || 0;
      studentAverages[studentId].count += 1;
    });

    // Filter students with average below 50%
    const atRiskStudents = Object.values(studentAverages)
      .map(data => ({
        name: data.student.user ? `${data.student.user.firstName} ${data.student.user.lastName}` : (data.student.name || data.student.admissionNumber || 'Student'),
        admissionNumber: data.student.admissionNumber,
        class: data.student.classModel ? `${data.student.classModel.name} ${data.student.classModel.arm}` : 'N/A',
        average: (data.total / data.count).toFixed(2)
      }))
      .filter(student => parseFloat(student.average) < 50)
      .sort((a, b) => a.average - b.average);

    res.json(atRiskStudents);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get attendance trends (7-day history)
router.get('/attendance-trends', authenticate, denySectionedSubAdmin, async (req, res) => {
  try {
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    sevenDaysAgo.setHours(0, 0, 0, 0);

    const records = await prisma.attendanceRecord.findMany({
      where: {
        schoolId: req.schoolId,
        date: { gte: sevenDaysAgo }
      },
      select: {
        date: true,
        status: true
      }
    });

    // Group by date
    const trends = {};
    records.forEach(record => {
      const dateStr = record.date.toISOString().split('T')[0];
      if (!trends[dateStr]) {
        trends[dateStr] = { date: dateStr, present: 0, absent: 0, late: 0, excused: 0, total: 0 };
      }
      if (trends[dateStr][record.status] !== undefined) {
        trends[dateStr][record.status]++;
        trends[dateStr].total++;
      }
    });

    res.json(Object.values(trends).sort((a, b) => a.date.localeCompare(b.date)));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get attendance by class summary
router.get('/attendance-by-class', authenticate, denySectionedSubAdmin, async (req, res) => {
  try {
    const { termId, sessionId } = req.query;

    const where = { schoolId: req.schoolId };
    if (termId) where.termId = parseInt(termId);
    if (sessionId) where.academicSessionId = parseInt(sessionId);

    const records = await prisma.attendanceRecord.findMany({
      where,
      include: { class: { select: { name: true, arm: true } } }
    });

    const classSummary = {};
    records.forEach(r => {
      const className = r.class ? `${r.class.name} ${r.class.arm || ''}`.trim() : 'Unknown';
      if (!classSummary[className]) {
        classSummary[className] = { className, present: 0, absent: 0, total: 0 };
      }
      if (r.status === 'present') classSummary[className].present++;
      if (r.status === 'absent') classSummary[className].absent++;
      classSummary[className].total++;
    });

    res.json(Object.values(classSummary));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/analytics/submission-tracking
router.get('/submission-tracking', authenticate, authorize(['admin', 'principal', 'teacher', 'examination_officer']), async (req, res) => {
  try {
    const school = await prisma.school.findUnique({
      where: { id: req.schoolId },
      select: { examMode: true, examModeType: true }
    });

    const { teacherId, termId: reqTermId, sessionId: reqSessionId } = req.query;

    const currentSession = reqSessionId && !isNaN(parseInt(reqSessionId))
      ? await prisma.academicSession.findFirst({ where: { id: parseInt(reqSessionId), schoolId: req.schoolId } })
      : await prisma.academicSession.findFirst({ where: { schoolId: req.schoolId, isCurrent: true } });

    const currentTerm = reqTermId && !isNaN(parseInt(reqTermId))
      ? await prisma.term.findFirst({ where: { id: parseInt(reqTermId), schoolId: req.schoolId } })
      : await prisma.term.findFirst({ where: { schoolId: req.schoolId, isCurrent: true } });

    // Enforce role constraints for teachers
    if (req.user.role === 'teacher') {
      if (!teacherId || parseInt(teacherId) !== req.user.id) {
        return res.status(403).json({ error: 'Unauthorized access to other teacher data' });
      }
    }

    // 1. Get teacher assignments filtered by current term
    const termFilter = currentTerm ? { OR: [{ termId: currentTerm.id }, { termId: null }] } : {};
    
    const assignments = await prisma.teacherAssignment.findMany({
      where: {
        schoolId: req.schoolId,
        ...(teacherId ? { teacherId: parseInt(teacherId) } : {}),
        ...termFilter
      },
      include: {
        teacher: { select: { firstName: true, lastName: true } },
        classSubject: {
          include: {
            class: { select: { id: true, name: true, arm: true } },
            subject: { select: { id: true, name: true } }
          }
        }
      }
    });

    // 2. Get results for current term (filtered to active, non-deleted students)
    let results = [];
    if (currentSession && currentTerm) {
      results = await prisma.result.findMany({
        where: {
          schoolId: req.schoolId,
          academicSessionId: currentSession.id,
          termId: currentTerm.id,
          student: {
            status: { in: ['active', 'ACTIVE'] },
            isDeleted: false
          }
        },
        select: {
          id: true,
          studentId: true,
          classId: true,
          subjectId: true,
          assignment1Score: true,
          assignment2Score: true,
          test1Score: true,
          test2Score: true,
          examScore: true,
          isSubmitted: true
        }
      });
    }

    // 3. Get active student counts per class
    const studentCounts = await prisma.student.groupBy({
      by: ['classId'],
      where: {
        schoolId: req.schoolId,
        status: { in: ['active', 'ACTIVE'] },
        isDeleted: false
      },
      _count: { id: true }
    });

    const studentCountsMap = {};
    studentCounts.forEach(c => studentCountsMap[c.classId] = c._count.id);

    // 4. Track progress (Deduplicated by Class + Subject)
    const processedPairs = new Set();
    const trackingData = [];

    for (const a of assignments) {
      const classId = a.classSubject.class.id;
      const subjectId = a.classSubject.subject.id;
      const pairKey = `${classId}-${subjectId}`;

      // Skip if we've already processed this class-subject pair for this teacher
      if (processedPairs.has(pairKey)) continue;
      processedPairs.add(pairKey);

      const totalStudents = studentCountsMap[classId] || 0;
      const classResults = results.filter(r => r.classId === classId && r.subjectId === subjectId);
      const gradedCount = classResults.length;

      // Calculate how many students actually have the target score filled
      const target = school.examModeType;
      const protocolCount = classResults.filter(r => {
        if (target === 'assignment1') return r.assignment1Score !== null;
        if (target === 'assignment2') return r.assignment2Score !== null;
        if (target === 'test1') return r.test1Score !== null;
        if (target === 'test2') return r.test2Score !== null;
        if (target === 'examination' || target === 'exam') return r.examScore !== null;
        
        // If target is none or unrecognized, count as "matched" if any score is present
        return r.assignment1Score !== null || r.assignment2Score !== null || r.test1Score !== null || r.test2Score !== null || r.examScore !== null || r.isSubmitted;
      }).length;

      const hasAnyScore = classResults.some(r =>
        r.assignment1Score !== null ||
        r.assignment2Score !== null ||
        r.test1Score !== null ||
        r.test2Score !== null ||
        r.examScore !== null
      );

      let status = 'Pending';
      let isTargetFilled = protocolCount >= totalStudents && totalStudents > 0;

      if (isTargetFilled) status = 'Completed';
      else if (hasAnyScore || protocolCount > 0) status = 'Partial';

      trackingData.push({
        id: a.id,
        teacherId: a.teacherId,
        classId,
        subjectId,
        className: `${a.classSubject.class.name} ${a.classSubject.class.arm || ''}`.trim(),
        subjectName: a.classSubject.subject.name,
        teacherName: `${a.teacher.firstName} ${a.teacher.lastName}`,
        totalStudents,
        gradedCount,
        protocolCount,
        status,
        submissionDate: classResults.length > 0 ? classResults[0].submittedAt : null,
        isSubmitted: classResults.every(r => r.isSubmitted) && gradedCount >= totalStudents && totalStudents > 0
      });
    }

    res.json({
      tracking: trackingData,
      config: {
        examMode: school?.examMode,
        examModeType: school?.examModeType,
        term: currentTerm?.name || 'Unknown Term',
        session: currentSession?.name || 'Unknown Session'
      }
    });
  } catch (error) {
    console.error('Submission tracking error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/analytics/cbt-tracking
router.get('/cbt-tracking', authenticate, denySectionedSubAdmin, async (req, res) => {
  try {
    const currentSession = await prisma.academicSession.findFirst({ where: { schoolId: req.schoolId, isCurrent: true } });
    const currentTerm = await prisma.term.findFirst({ where: { schoolId: req.schoolId, isCurrent: true, academicSessionId: currentSession?.id } });

    if (!currentSession || !currentTerm) {
      return res.status(400).json({ error: 'Current session or term not set' });
    }

    const { teacherId } = req.query;

    const exams = await prisma.cBTExam.findMany({
      where: {
        schoolId: req.schoolId,
        academicSessionId: currentSession.id,
        termId: currentTerm.id,
        ...(teacherId ? { teacherId: parseInt(teacherId) } : {})
      },
      include: {
        Class: { select: { id: true, name: true, arm: true } },
        Subject: { select: { name: true } },
        User: { select: { firstName: true, lastName: true } },
        _count: {
          select: { CBTResult: { where: { schoolId: req.schoolId, submittedAt: { not: null } } } }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    const studentCounts = await prisma.student.groupBy({
      by: ['classId'],
      where: { schoolId: req.schoolId },
      _count: { id: true }
    });

    const studentCountsMap = {};
    studentCounts.forEach(c => studentCountsMap[c.classId] = c._count.id);

    const trackingData = exams.map(exam => {
      const totalStudents = studentCountsMap[exam.classId] || 0;
      const completedCount = exam._count.CBTResult || 0;
      const participationRate = totalStudents > 0 ? (completedCount / totalStudents) * 100 : 0;

      return {
        id: exam.id,
        teacherId: exam.teacherId,
        title: exam.title,
        className: `${exam.Class.name} ${exam.Class.arm || ''}`.trim(),
        subjectName: exam.Subject.name,
        teacherName: `${exam.User.firstName} ${exam.User.lastName}`,
        totalStudents,
        completedCount,
        participationRate: participationRate.toFixed(1),
        isPublished: exam.isPublished,
        examType: exam.examType,
        startDate: exam.startDate,
        endDate: exam.endDate,
        createdAt: exam.createdAt
      };
    });

    res.json(trackingData);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/analytics/attendance-tracking
router.get('/attendance-tracking', authenticate, authorize(['admin', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    // 0. HOLIDAY / WEEKEND CHECK
    const school = await prisma.school.findUnique({
      where: { id: req.schoolId },
      select: { weekendDays: true }
    });
    const weekendDaysRaw = school?.weekendDays || "";
    const weekendIndices = weekendDaysRaw.split(',')
      .map(n => n.trim())
      .filter(n => n !== "")
      .map(n => parseInt(n));
    const dayOfWeek = today.getUTCDay();
    const isActuallyWeekend = weekendIndices.includes(dayOfWeek);
    const isActuallyHoliday = isActuallyWeekend; // Attendance tracking is suspended on weekends

    if (isActuallyHoliday) {
       return res.json([]); 
    }

    const classes = await prisma.class.findMany({
      where: { schoolId: req.schoolId },
      include: {
        classTeacher: {
          select: { id: true, firstName: true, lastName: true, email: true }
        }
      }
    });

    const attendanceMarked = await prisma.attendanceRecord.groupBy({
      by: ['classId'],
      where: {
        schoolId: req.schoolId,
        date: today
      }
    });

    const markedClassIds = new Set(attendanceMarked.map(a => a.classId));

    const trackingData = classes.map(c => ({
      classId: c.id,
      className: `${c.name} ${c.arm || ''}`.trim(),
      teacherId: c.classTeacherId,
      teacherName: c.classTeacher ? `${c.classTeacher.firstName} ${c.classTeacher.lastName}` : 'Not Assigned',
      isMarked: markedClassIds.has(c.id)
    }));

    res.json(trackingData);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/analytics/nudge
router.post('/nudge', authenticate, authorize(['admin', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const { teacherId, className, subjectName, targetType } = req.body;
    const { logAction } = require('../utils/audit');

    if (!teacherId) return res.status(400).json({ error: 'Teacher ID required' });

    // 1. Fetch Teacher info
    const teacher = await prisma.user.findFirst({
      where: { id: parseInt(teacherId), schoolId: req.schoolId },
      select: { firstName: true, lastName: true, email: true, role: true }
    });

    if (!teacher) return res.status(404).json({ error: 'Teacher not found' });

    // 2. Log the Nudge (Audit Trail)
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'NUDGE_TEACHER',
      resource: 'SUBMISSION_TRACKING',
      details: {
        teacherName: `${teacher.firstName} ${teacher.lastName}`,
        className,
        subjectName,
        targetType
      },
      ipAddress: req.ip
    });

    // 3. Send real-time notification (Internal Notice) with 24h expiration
    await prisma.notice.create({
      data: {
        schoolId: req.schoolId,
        title: 'Submission Reminder',
        content: `Admin has requested a submission update for ${className} - ${subjectName}. Please complete all scores as soon as possible.`,
        audience: `user:${teacherId}`,
        authorId: req.user.id,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) // 24 hours from now
      }
    });

    res.json({ message: `Teacher ${teacher.firstName} ${teacher.lastName} nudged successfully.` });

  } catch (error) {
    console.error('Nudge error:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/analytics/nudge-attendance
router.post('/nudge-attendance', authenticate, authorize(['admin', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const { teacherId, className } = req.body;
    const { logAction } = require('../utils/audit');

    if (!teacherId) return res.status(400).json({ error: 'Teacher ID required' });

    const teacher = await prisma.user.findFirst({
      where: { id: parseInt(teacherId), schoolId: req.schoolId },
      select: { firstName: true, lastName: true }
    });

    if (!teacher) return res.status(404).json({ error: 'Teacher not found' });

    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'NUDGE_ATTENDANCE',
      resource: 'ATTENDANCE_TRACKING',
      details: {
        teacherName: `${teacher.firstName} ${teacher.lastName}`,
        className
      },
      ipAddress: req.ip
    });

    await prisma.notice.create({
      data: {
        schoolId: req.schoolId,
        title: 'Attendance Marking Reminder',
        content: `Admin has noticed that attendance for ${className} hasn't been marked yet today. Please do so at your earliest convenience.`,
        audience: `user:${teacherId}`,
        authorId: req.user.id,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
      }
    });

    res.json({ message: `Teacher ${teacher.firstName} ${teacher.lastName} nudged successfully.` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/analytics/teacher-precision-stats
router.get('/teacher-precision-stats', authenticate, denySectionedSubAdmin, async (req, res) => {
  try {
    const { teacherId } = req.query;
    if (!teacherId) return res.status(400).json({ error: 'Teacher ID required' });

    const currentTerm = await prisma.term.findFirst({
      where: { schoolId: req.schoolId, isCurrent: true }
    });

    // 1. Get classes assigned to teacher
    const classes = await prisma.class.findMany({
      where: { schoolId: req.schoolId, classTeacherId: parseInt(teacherId) },
      include: {
        students: {
          select: {
            id: true,
            user: { select: { firstName: true, lastName: true } },
            quranRecords: {
              where: { schoolId: req.schoolId },
              orderBy: { createdAt: 'desc' },
              take: 1
            }
          }
        },
        _count: {
          select: {
            quranTargets: {
              where: { termId: currentTerm?.id || 0, schoolId: req.schoolId }
            }
          }
        }
      }
    });

    const stats = classes.map(cls => ({
      className: `${cls.name} ${cls.arm || ''}`.trim(),
      totalStudents: cls.students.length,
      hasTargets: cls._count.quranTargets > 0,
      students: cls.students.map(s => ({
        name: s.user ? `${s.user.firstName} ${s.user.lastName}` : (s.name || s.admissionNumber || 'Student'),
        lastUpdate: s.quranRecords[0]?.createdAt || null
      }))
    }));

    res.json(stats);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/analytics/financial-overview
router.get('/financial-overview', authenticate, authorize(['admin', 'principal', 'superadmin', 'accountant']), async (req, res) => {
  try {
    const { termId, sessionId } = req.query;
    
    if (!termId || !sessionId) {
      return res.status(400).json({ error: 'Term and Session IDs required' });
    }

    const records = await prisma.feeRecord.findMany({
      where: {
        schoolId: req.schoolId,
        termId: parseInt(termId),
        academicSessionId: parseInt(sessionId)
      },
      select: {
        expectedAmount: true,
        paidAmount: true,
        openingBalance: true
      }
    });

    const summary = records.reduce((acc, curr) => {
      acc.expected += (curr.expectedAmount || 0);
      acc.collected += (curr.paidAmount || 0);
      acc.arrears += (curr.openingBalance || 0);
      return acc;
    }, { expected: 0, collected: 0, arrears: 0 });

    res.json(summary);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
