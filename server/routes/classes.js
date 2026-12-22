const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { logAction } = require('../utils/audit');

// Get all classes
router.get('/', authenticate, async (req, res) => {
  try {
    const where = {
      schoolId: req.schoolId,
      isActive: true
    };

    // If teacher, return classes they are form master for OR classes they teach subjects in
    if (req.user.role === 'teacher') {
      const activeTerm = await prisma.term.findFirst({
        where: { schoolId: req.schoolId, isCurrent: true }
      });
      const termFilter = activeTerm ? { OR: [{ termId: activeTerm.id }, { termId: null }] } : {};

      where.OR = [
        { classTeacherId: req.user.id },
        {
          subjects: {
            some: {
              assignments: {
                some: { teacherId: req.user.id, ...termFilter }
              }
            }
          }
        }
      ];
    }

    // Section scope: restrict to classes within the sub-admin's assigned sections.
    // Admins, principals, and superadmins always see ALL classes regardless of
    // section scope — including classes created by sub-admins that were
    // auto-assigned a sectionId on creation.
    const isSectionScopedRole = !['admin', 'principal', 'superadmin'].includes(req.user.role);
    if (isSectionScopedRole && req.assignedSectionIds && req.assignedSectionIds.length > 0) {
      const allowedIds = req.allowedClassIds || [];
      where.OR = [
        { sectionId: { in: req.assignedSectionIds } },
        { id: { in: allowedIds } }
      ];
    }

    const classes = await prisma.class.findMany({
      where,
      include: {
        classTeacher: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            username: true
          }
        },
        _count: {
          select: {
            students: { where: { status: 'active', isDeleted: false } },
            subjects: true
          }
        }
      },
      orderBy: [
        { name: 'asc' },
        { arm: 'asc' }
      ]
    });

    res.json(classes);
  } catch (error) {
    console.error('Get classes error:', error);
    res.status(500).json({ error: 'Failed to fetch classes' });
  }
});


// Get class assigned to the logged-in teacher (or unassigned class for exam officer)
router.get('/my-class', authenticate, async (req, res) => {
  try {
    const userId = parseInt(req.user.id);
    const schoolId = parseInt(req.schoolId);
    const userRole = req.user.role;

    // Examination Officer: access classes without a form master
    if (userRole === 'examination_officer') {
      const requestedClassId = req.query.classId ? parseInt(req.query.classId) : null;

      let whereClause = {
        schoolId: schoolId,
        isActive: true,
        classTeacherId: null
      };

      // If a specific classId is requested, add it to the filter
      if (requestedClassId) {
        whereClause.id = requestedClassId;
      }

      const classData = await prisma.class.findFirst({
        where: whereClause,
        include: {
          students: {
            where: { status: { in: ['active', 'ACTIVE'] }, isDeleted: false },
            include: {
              user: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  email: true,
                  isActive: true
                }
              },
              parent: {
                select: {
                  id: true,
                  userId: true,
                  phone: true,
                  user: {
                    select: {
                      id: true,
                      firstName: true,
                      lastName: true,
                      email: true
                    }
                  }
                }
              }
            }
          },
          _count: {
            select: { students: { where: { status: { in: ['active', 'ACTIVE'] }, isDeleted: false } } }
          }
        },
        orderBy: [{ name: 'asc' }, { arm: 'asc' }]
      });

      if (!classData) {
        return res.status(404).json({
          message: requestedClassId
            ? 'The requested class either has a form master assigned or does not exist'
            : 'No unassigned classes found in this school',
          debug: { userId, schoolId }
        });
      }

      // Sort students alphabetically before returning
      if (classData.students) {
        classData.students.sort((a, b) => {
          const nameA = `${a.user?.firstName || ''} ${a.user?.lastName || ''}`.trim().toLowerCase();
          const nameB = `${b.user?.firstName || ''} ${b.user?.lastName || ''}`.trim().toLowerCase();
          return nameA.localeCompare(nameB);
        });
      }

      console.log(`[MY-CLASS] Exam officer userId=${userId} accessing unassigned class: ${classData.name} ${classData.arm || ''}`);
      return res.json(classData);
    }

    // Standard teacher/principal form master flow
    console.log(`[MY-CLASS] Looking for class with classTeacherId=${userId}, schoolId=${schoolId}, user=${req.user.firstName} ${req.user.lastName}`);

    const classData = await prisma.class.findFirst({
      where: {
        classTeacherId: userId,
        schoolId: schoolId,
        isActive: true
      },
      include: {
        students: {
          where: { status: { in: ['active', 'ACTIVE'] }, isDeleted: false },
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                isActive: true
              }
            },
            parent: {
              select: {
                id: true,
                userId: true,
                phone: true,
                user: {
                  select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    email: true
                  }
                }
              }
            }
          }
        },
        _count: {
          select: { students: { where: { status: { in: ['active', 'ACTIVE'] }, isDeleted: false } } }
        }
      }
    });

    if (!classData) {
      // Debug: log all classes and their classTeacherIds to find the mismatch
      const allClasses = await prisma.class.findMany({
        where: { schoolId, isActive: true },
        select: { id: true, name: true, arm: true, classTeacherId: true }
      });
      console.log(`[MY-CLASS] No class found for userId=${userId}. All classes:`, JSON.stringify(allClasses));
      return res.status(404).json({
        message: 'No class assigned to this teacher',
        debug: { userId, schoolId, classCount: allClasses.length }
      });
    }

    console.log(`[MY-CLASS] Found class: ${classData.name} ${classData.arm || ''} for userId=${userId}`);
    res.json(classData);
  } catch (error) {
    console.error('Get my class error:', error);
    res.status(500).json({ error: 'Failed to fetch your class' });
  }
});

// Get class by ID with students
// Publication overview: every class with its form master, how many students have results, and whether the term's
// results are published. One place for the administration to see which classes are still unpublished.
router.get('/publication-overview', authenticate, authorize(['admin', 'sub_admin', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const { ACTIVE_STUDENT_WHERE } = require('../utils/studentCounts');
    let termId = req.query.termId !== undefined ? parseInt(req.query.termId, 10) : null;
    if (req.query.termId !== undefined && !Number.isInteger(termId)) return res.status(400).json({ error: 'Invalid term' });
    const term = termId
      ? await prisma.term.findFirst({ where: { id: termId, schoolId: req.schoolId }, select: { id: true, name: true, isCurrent: true, academicSession: { select: { name: true } } } })
      : await prisma.term.findFirst({ where: { schoolId: req.schoolId, isCurrent: true }, select: { id: true, name: true, isCurrent: true, academicSession: { select: { name: true } } } });
    if (!term) return res.status(404).json({ error: termId ? 'Term not found' : 'No current term is set' });

    const where = { schoolId: req.schoolId, isActive: true };
    // A sub-admin with assigned sections only sees those classes
    if (req.user.role === 'sub_admin' && Array.isArray(req.allowedClassIds) && req.assignedSectionIds && req.assignedSectionIds.length > 0) {
      where.id = { in: req.allowedClassIds };
    }
    const classes = await prisma.class.findMany({
      where,
      select: { id: true, name: true, arm: true, classTeacherId: true, classTeacher: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: [{ name: 'asc' }, { arm: 'asc' }]
    });
    const ids = classes.map(c => c.id);
    if (ids.length === 0) return res.json({ term, classes: [] });

    const [students, withResults, publications] = await Promise.all([
      prisma.student.groupBy({ by: ['classId'], where: { schoolId: req.schoolId, classId: { in: ids }, ...ACTIVE_STUDENT_WHERE }, _count: { _all: true } }),
      prisma.result.findMany({ where: { schoolId: req.schoolId, termId: term.id, classId: { in: ids } }, select: { classId: true, studentId: true }, distinct: ['classId', 'studentId'] }),
      prisma.resultPublication.findMany({ where: { schoolId: req.schoolId, termId: term.id, classId: { in: ids } } })
    ]);
    const studentCount = Object.fromEntries(students.map(g => [g.classId, g._count._all]));
    const resultCount = {};
    withResults.forEach(r => { resultCount[r.classId] = (resultCount[r.classId] || 0) + 1; });
    const pubOf = Object.fromEntries(publications.map(p => [p.classId, p]));

    res.json({
      term,
      classes: classes.map(c => {
        const pub = pubOf[c.id];
        const formMaster = c.classTeacher ? { id: c.classTeacher.id, name: `${c.classTeacher.firstName} ${c.classTeacher.lastName}`.trim() } : null;
        return {
          id: c.id,
          name: c.name,
          arm: c.arm,
          formMaster,
          students: studentCount[c.id] || 0,
          studentsWithResults: Math.min(resultCount[c.id] || 0, studentCount[c.id] || 0),
          isPublished: !!(pub && pub.isPublished),
          isProgressivePublished: !!(pub && pub.isProgressivePublished),
          publishedAt: pub && pub.isPublished ? pub.updatedAt : null,
          // The examination officer may only publish for classes that have no form master (same rule as publishing itself)
          canPublish: req.user.role !== 'examination_officer' || !c.classTeacherId
        };
      })
    });
  } catch (error) {
    console.error('Publication overview error:', error);
    res.status(500).json({ error: 'Could not load the publication overview' });
  }
});

router.get('/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const classData = await prisma.class.findFirst({
      where: {
        id: parseInt(id),
        schoolId: req.schoolId
      },
      include: {
        classTeacher: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            username: true
          }
        },
        students: {
          where: { status: { in: ['active', 'ACTIVE'] }, isDeleted: false },
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                username: true
              }
            }
          }
        },
        subjects: {
          include: {
            subject: true,
            assignments: {
              where: { schoolId: req.schoolId },
              include: {
                teacher: {
                  select: {
                    id: true,
                    firstName: true,
                    lastName: true
                  }
                }
              }
            }
          }
        }
      }
    });

    if (!classData) {
      return res.status(404).json({ error: 'Class not found' });
    }

    res.json(classData);
  } catch (error) {
    console.error('Get class error:', error);
    res.status(500).json({ error: 'Failed to fetch class' });
  }
});

// Create class (Admin/Principal only)
router.post('/', authenticate, authorize(['admin', 'sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin']), async (req, res) => {
  try {
    const { name, arm, classTeacherId } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'Class name is required' });
    }

    // Check if Teacher is already assigned to another class in THIS school
    if (classTeacherId) {
      const existing = await prisma.class.findFirst({
        where: {
          classTeacherId: parseInt(classTeacherId),
          schoolId: req.schoolId
        }
      });
      if (existing) {
        return res.status(400).json({ error: `Teacher is already Form Master for ${existing.name} ${existing.arm || ''}` });
      }
    }

    // Auto-assign sectionId:
    // 1. Use explicit sectionId from request body (admin choosing a section).
    // 2. Fall back to the sub-admin's assigned section so newly created classes
    //    are immediately visible under their section without manual admin mapping.
    let resolvedSectionId = req.body.sectionId ? parseInt(req.body.sectionId) : null;
    if (!resolvedSectionId && req.assignedSectionIds && req.assignedSectionIds.length > 0) {
      resolvedSectionId = req.assignedSectionIds[0];
    }

    const classData = await prisma.class.create({
      data: {
        schoolId: req.schoolId,
        name,
        arm: arm || null,
        sectionId: resolvedSectionId || null,
        classTeacherId: classTeacherId ? parseInt(classTeacherId) : null,
        expectedSubjects: req.body.expectedSubjects ? parseInt(req.body.expectedSubjects) : 0,
        showPositionOnReport: req.body.showPositionOnReport !== undefined ? req.body.showPositionOnReport : true,
        showFeesOnReport: req.body.showFeesOnReport !== undefined ? req.body.showFeesOnReport : true,
        showAttendanceOnReport: req.body.showAttendanceOnReport !== undefined ? req.body.showAttendanceOnReport : true,
        reportLayout: req.body.reportLayout || null
      },
      include: {
        classTeacher: {
          select: {
            id: true,
            firstName: true,
            lastName: true
          }
        },
        _count: {
          select: {
            students: true,
            subjects: true
          }
        }
      }
    });

    res.status(201).json(classData);

    // Log the creation
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'CREATE',
      resource: 'CLASS',
      details: {
        classId: classData.id,
        name: classData.name,
        arm: classData.arm,
        sectionId: resolvedSectionId
      },
      ipAddress: req.ip
    });
  } catch (error) {
    if (error.code === 'P2002') return res.status(400).json({ error: 'Class name/arm already exists' });
    console.error('Create class error:', error);
    res.status(500).json({ error: 'Failed to create class' });
  }
});


// Update class (Admin/Principal only)
router.put('/:id', authenticate, authorize(['admin', 'sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin']), async (req, res) => {
  try {
    const { id } = req.params;
    const { name, arm, classTeacherId } = req.body;

    // Check if Teacher is already assigned to another class
    if (classTeacherId) {
      const existing = await prisma.class.findFirst({
        where: {
          classTeacherId: parseInt(classTeacherId),
          id: { not: parseInt(id) }, // Exclude current class
          schoolId: req.schoolId
        }
      });

      if (existing) {
        return res.status(400).json({
          error: `Teacher is already Form Master for ${existing.name} ${existing.arm || ''}`
        });
      }
    }

    const classData = await prisma.class.update({
      where: {
        id: parseInt(id),
        schoolId: req.schoolId
      },
      data: {
        name,
        arm,
        classTeacherId: classTeacherId ? parseInt(classTeacherId) : null,
        expectedSubjects: req.body.expectedSubjects ? parseInt(req.body.expectedSubjects) : 0,
        showPositionOnReport: req.body.showPositionOnReport !== undefined ? req.body.showPositionOnReport : undefined,
        showFeesOnReport: req.body.showFeesOnReport !== undefined ? req.body.showFeesOnReport : undefined,
        showAttendanceOnReport: req.body.showAttendanceOnReport !== undefined ? req.body.showAttendanceOnReport : undefined,
        reportLayout: req.body.reportLayout !== undefined ? req.body.reportLayout : undefined,
        assignment1Weight: req.body.assignment1Weight !== undefined ? (req.body.assignment1Weight === null ? null : parseInt(req.body.assignment1Weight)) : undefined,
        assignment2Weight: req.body.assignment2Weight !== undefined ? (req.body.assignment2Weight === null ? null : parseInt(req.body.assignment2Weight)) : undefined,
        test1Weight: req.body.test1Weight !== undefined ? (req.body.test1Weight === null ? null : parseInt(req.body.test1Weight)) : undefined,
        test2Weight: req.body.test2Weight !== undefined ? (req.body.test2Weight === null ? null : parseInt(req.body.test2Weight)) : undefined,
        examWeight: req.body.examWeight !== undefined ? (req.body.examWeight === null ? null : parseInt(req.body.examWeight)) : undefined
      },
      include: {
        classTeacher: {
          select: {
            id: true,
            firstName: true,
            lastName: true
          }
        },
        _count: {
          select: {
            students: true,
            subjects: true
          }
        }
      }
    });

    res.json(classData);

    // Log the update
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'UPDATE',
      resource: 'CLASS',
      details: {
        classId: parseInt(id),
        updates: Object.keys(req.body)
      },
      ipAddress: req.ip
    });
  } catch (error) {
    if (error.code === 'P2002') return res.status(400).json({ error: 'Class name/arm already exists' });
    console.error('Update class error:', error);
    res.status(500).json({ error: 'Failed to update class' });
  }
});

// Delete class (Admin/Principal only)
router.delete('/:id', authenticate, authorize(['admin', 'principal']), async (req, res) => {
  try {
    const { id } = req.params;
    const classId = parseInt(id);

    // Safety guard: block deletion if the class has active students
    const studentCount = await prisma.student.count({
      where: {
        classId,
        schoolId: req.schoolId,
        status: 'active',
        isDeleted: false
      }
    });

    if (studentCount > 0) {
      return res.status(400).json({
        error: `Cannot delete this class — it still has ${studentCount} active student(s) enrolled. Please move or reassign all students before deleting the class.`
      });
    }

    // Soft delete: set isActive to false
    const classData = await prisma.class.update({
      where: {
        id: classId,
        schoolId: req.schoolId
      },
      data: { isActive: false }
    });

    res.json({ message: 'Class deactivated successfully', class: classData });

    // Log the deletion
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'DELETE',
      resource: 'CLASS',
      details: { classId }
      ,
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Delete class error:', error);
    if (error.code === 'P2003') {
      return res.status(400).json({ error: 'Cannot delete class because it has associated records (e.g. Fees, Attendance) that prevent deletion.' });
    }
    res.status(500).json({ error: 'Failed to delete class' });
  }
});

// Toggle result publishing status
router.put('/:id/publish-results', authenticate, authorize(['admin', 'sub_admin', 'teacher', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const { id } = req.params;
    const { isPublished, isProgressivePublished, termId } = req.body;
    const classId = parseInt(id);
    if (Number.isNaN(classId)) {
      return res.status(400).json({ error: 'Invalid class' });
    }
    for (const flag of [isPublished, isProgressivePublished]) {
      if (flag !== undefined && typeof flag !== 'boolean') {
        return res.status(400).json({ error: 'Publish status must be true or false' });
      }
    }

    // The class must be in this school, whoever is asking
    const ownClass = await prisma.class.findFirst({
      where: { id: classId, schoolId: req.schoolId },
      select: { id: true }
    });
    if (!ownClass) {
      return res.status(404).json({ error: 'Class not found' });
    }
    // A sub-admin with assigned sections can only publish for classes in those sections
    if (req.user.role === 'sub_admin' && Array.isArray(req.allowedClassIds) && !req.allowedClassIds.includes(classId)) {
      return res.status(403).json({ error: 'This class is outside your assigned sections' });
    }

    // If teacher, verify it's their class
    if (req.user.role === 'teacher') {
      const classInfo = await prisma.class.findFirst({
        where: { id: classId, schoolId: req.schoolId },
        select: { classTeacherId: true }
      });
      if (!classInfo || parseInt(classInfo.classTeacherId) !== parseInt(req.user.id)) {
        return res.status(403).json({ error: 'You can only publish results for your own class' });
      }
    }

    // If examination officer, verify the class has no form master
    if (req.user.role === 'examination_officer') {
      const classInfo = await prisma.class.findFirst({
        where: { id: classId, schoolId: req.schoolId },
        select: { classTeacherId: true }
      });
      if (!classInfo || classInfo.classTeacherId !== null) {
        return res.status(403).json({ error: 'You can only publish results for classes without a Form Master' });
      }
    }

    // Get current term if termId not provided
    let activeTermId = termId;
    if (!activeTermId) {
      const currentTerm = await prisma.term.findFirst({
        where: { isCurrent: true, schoolId: req.schoolId }
      });
      activeTermId = currentTerm?.id;
    }

    if (!activeTermId) {
      return res.status(400).json({ error: 'Term ID is required for publishing' });
    }
    activeTermId = parseInt(activeTermId, 10);
    if (Number.isNaN(activeTermId)) {
      return res.status(400).json({ error: 'Invalid term' });
    }
    // The term must belong to this school
    const publishTerm = await prisma.term.findFirst({
      where: { id: activeTermId, schoolId: req.schoolId },
      select: { id: true, name: true, academicSessionId: true }
    });
    if (!publishTerm) {
      return res.status(404).json({ error: 'Term not found' });
    }

    // Was this class already published for the term? (parents are emailed only on the change to published)
    const previousPublication = await prisma.resultPublication.findFirst({
      where: { schoolId: req.schoolId, classId, termId: activeTermId },
      select: { isPublished: true }
    });
    const newlyPublished = isPublished === true && !(previousPublication && previousPublication.isPublished);

    // Update ResultPublication (Upsert)
    const updateData = { updatedAt: new Date() };
    if (isPublished !== undefined) updateData.isPublished = isPublished;
    if (isProgressivePublished !== undefined) updateData.isProgressivePublished = isProgressivePublished;

    const createData = {
      schoolId: req.schoolId,
      classId: classId,
      termId: activeTermId,
      isPublished: isPublished || false,
      isProgressivePublished: isProgressivePublished || false,
      updatedAt: new Date()
    };

    const publication = await prisma.resultPublication.upsert({
      where: {
        schoolId_classId_termId: {
          schoolId: req.schoolId,
          classId: classId,
          termId: activeTermId
        }
      },
      update: updateData,
      create: createData
    });

    // Also update the legacy flag for compatibility (only if term results are being published)
    let updatedClass = null;
    if (isPublished !== undefined) {
      updatedClass = await prisma.class.update({
        where: { id: classId, schoolId: req.schoolId },
        data: { isResultPublished: isPublished }
      });
    } else {
      // Fetch class info if not updating legacy flag
      updatedClass = await prisma.class.findFirst({
        where: { id: classId, schoolId: req.schoolId }
      });
    }

    // Send notifications only when the class goes from unpublished to published (non-blocking)
    if (newlyPublished) {
      const { sendResultReleaseNotification } = require('../services/emailService');

      try {
        const currentTerm = publishTerm;
        // The session of the term being published, not whichever session is current now
        const currentSession = await prisma.academicSession.findFirst({ where: { id: publishTerm.academicSessionId, schoolId: req.schoolId } });
        const settings = await prisma.school.findUnique({ where: { id: req.schoolId } });
        const schoolName = settings?.name || process.env.SCHOOL_NAME || 'School Management System';

        const students = await prisma.student.findMany({
          where: {
            classId: classId,
            schoolId: req.schoolId
          },
          include: {
            user: { select: { firstName: true, lastName: true } },
            parent: { include: { user: { select: { email: true } } } }
          }
        });

        students.forEach(async (student) => {
          if (student.parent?.user?.email) {
            try {
              const resultCount = await prisma.result.count({
                where: {
                  studentId: student.id,
                  termId: activeTermId,
                  academicSessionId: currentSession?.id,
                  schoolId: req.schoolId
                }
              });

              const resultData = {
                parentEmail: student.parent.user.email,
                studentName: student.user ? `${student.user.firstName} ${student.user.lastName}` : (student.name || student.admissionNumber || 'Student'),
                termName: currentTerm?.name || 'Current Term',
                sessionName: currentSession?.name || 'Current Session',
                className: `${updatedClass.name} ${updatedClass.arm || ''}`.trim(),
                totalSubjects: resultCount,
                schoolName
              };
              sendResultReleaseNotification(resultData).catch(e => console.error('Result email error:', e));
            } catch (err) {
              console.error('Error in result notification processing for student:', student.id, err);
            }
          }
        });
      } catch (err) {
        console.error('Error initiating result notifications:', err);
      }
    }

    const statusText = isPublished !== undefined
      ? (isPublished ? 'published' : 'unpublished')
      : (isProgressivePublished ? 'published (progressive)' : 'unpublished (progressive)');

    res.json({
      message: `Results ${statusText} successfully for ${activeTermId}`,
      publication
    });

    // Log the publishing action
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: isPublished === true ? 'PUBLISH_RESULTS'
        : isPublished === false ? 'UNPUBLISH_RESULTS'
        : isProgressivePublished ? 'PUBLISH_PROGRESSIVE' : 'UNPUBLISH_PROGRESSIVE',
      resource: 'CLASS',
      details: {
        classId: classId,
        termId: activeTermId,
        emailsSent: newlyPublished
      },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Publish results error:', error);
    res.status(500).json({ error: 'Failed to update result publishing status' });
  }
});

// Get publication status for a class and term
router.get('/:id/publication-status', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { termId } = req.query;
    const classId = parseInt(id);

    if (!termId) {
      return res.status(400).json({ error: 'Term ID is required' });
    }

    const publication = await prisma.resultPublication.findUnique({
      where: {
        schoolId_classId_termId: {
          schoolId: req.schoolId,
          classId: classId,
          termId: parseInt(termId)
        }
      }
    });

    if (!publication) {
      return res.json({ isPublished: false, isProgressivePublished: false });
    }

    res.json(publication);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch publication status' });
  }
});

// Update assessment weights for multiple classes (e.g. by section or class IDs)
router.post('/batch-assessment-weights', authenticate, authorize(['admin', 'sub_admin', 'principal', 'examination_officer']), async (req, res) => {
  try {
    const { classIds, sectionName, assignment1Weight, assignment2Weight, test1Weight, test2Weight, examWeight, resetToDefault } = req.body;
    
    let targetClassIds = [];
    if (Array.isArray(classIds) && classIds.length > 0) {
      targetClassIds = classIds.map(id => parseInt(id));
    } else if (sectionName) {
      const allClasses = await prisma.class.findMany({
        where: { schoolId: req.schoolId, isActive: true }
      });
      const query = sectionName.toLowerCase();
      targetClassIds = allClasses
        .filter(c => {
          const className = c.name.toLowerCase();
          if (query === 'primary') return className.includes('primary') || className.includes('basic') || className.includes('pri');
          if (query === 'jss' || query === 'junior') return className.includes('jss') || className.includes('junior');
          if (query === 'sss' || query === 'senior') return className.includes('sss') || className.includes('senior') || className.includes('ss');
          if (query === 'nursery' || query === 'early_years') return className.includes('nursery') || className.includes('reception') || className.includes('kg') || className.includes('toddler') || className.includes('creche');
          return className.includes(query);
        })
        .map(c => c.id);
    }

    if (targetClassIds.length === 0) {
      return res.status(400).json({ error: 'No matching classes found to update' });
    }

    const updateData = resetToDefault ? {
      assignment1Weight: null,
      assignment2Weight: null,
      test1Weight: null,
      test2Weight: null,
      examWeight: null
    } : {
      assignment1Weight: assignment1Weight !== undefined && assignment1Weight !== null ? parseInt(assignment1Weight) : undefined,
      assignment2Weight: assignment2Weight !== undefined && assignment2Weight !== null ? parseInt(assignment2Weight) : undefined,
      test1Weight: test1Weight !== undefined && test1Weight !== null ? parseInt(test1Weight) : undefined,
      test2Weight: test2Weight !== undefined && test2Weight !== null ? parseInt(test2Weight) : undefined,
      examWeight: examWeight !== undefined && examWeight !== null ? parseInt(examWeight) : undefined
    };

    await prisma.class.updateMany({
      where: {
        id: { in: targetClassIds },
        schoolId: req.schoolId
      },
      data: updateData
    });

    res.json({ message: `Assessment weights updated for ${targetClassIds.length} classes`, count: targetClassIds.length });
  } catch (error) {
    console.error('Batch update class weights error:', error);
    res.status(500).json({ error: 'Failed to update section assessment weights' });
  }
});

module.exports = router;
