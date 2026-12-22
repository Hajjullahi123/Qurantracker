const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { logAction } = require('../utils/audit');

// An assignment saved before terms existed has no term (termId null) and is shown in every term. When the same teacher
// and class subject also have an assignment in the active term (for example one made by a rollover), they are one
// assignment, not two: keep the active-term row.
function dedupeAssignments(rows) {
  const best = new Map();
  for (const row of rows) {
    const key = `${row.teacherId}:${row.classSubjectId}`;
    const kept = best.get(key);
    if (!kept || (kept.termId === null && row.termId !== null)) best.set(key, row);
  }
  return rows.filter(row => best.get(`${row.teacherId}:${row.classSubjectId}`) === row);
}

// Fold legacy (no term) assignments into the active term: delete the ones the active term already has, and move the rest
// into it. Duplicate rows inside the active term are removed too. Returns what was done.
async function mergeLegacyAssignments(schoolId, activeTerm) {
  const rows = await prisma.teacherAssignment.findMany({
    where: { schoolId, OR: [{ termId: activeTerm.id }, { termId: null }] },
    orderBy: { id: 'asc' }
  });
  const inTerm = new Set();
  const toDelete = [];
  const toMove = [];
  // Rows already in the term come first so they win
  for (const row of rows.filter(x => x.termId === activeTerm.id)) {
    const key = `${row.teacherId}:${row.classSubjectId}`;
    if (inTerm.has(key)) toDelete.push(row.id); else inTerm.add(key);
  }
  for (const row of rows.filter(x => x.termId === null)) {
    const key = `${row.teacherId}:${row.classSubjectId}`;
    if (inTerm.has(key)) toDelete.push(row.id);
    else { inTerm.add(key); toMove.push(row.id); }
  }
  if (toDelete.length) await prisma.teacherAssignment.deleteMany({ where: { schoolId, id: { in: toDelete } } });
  if (toMove.length) {
    await prisma.teacherAssignment.updateMany({
      where: { schoolId, id: { in: toMove } },
      data: { termId: activeTerm.id, academicSessionId: activeTerm.academicSessionId }
    });
  }
  return { removed: toDelete.length, adopted: toMove.length };
}

// Get all teacher assignments with class and subject details
router.get('/', authenticate, async (req, res) => {
  try {
    const activeTerm = await prisma.term.findFirst({
      where: { schoolId: req.schoolId, isCurrent: true }
    });
    const termFilter = activeTerm ? { OR: [{ termId: activeTerm.id }, { termId: null }] } : {};

    // Sub-admin scoping: only return assignments for their allowed classes
    const classScope = (req.user?.role === 'sub_admin' && req.allowedClassIds?.length > 0)
      ? { classSubject: { classId: { in: req.allowedClassIds } } }
      : {};

    const assignments = await prisma.teacherAssignment.findMany({
      where: { schoolId: req.schoolId, ...termFilter, ...classScope },

      include: {
        teacher: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true
          }
        },
        classSubject: {
          include: {
            class: {
              select: {
                id: true,
                name: true,
                arm: true,
                assignment1Weight: true,
                assignment2Weight: true,
                test1Weight: true,
                test2Weight: true,
                examWeight: true
              }
            },
            subject: {
              select: {
                id: true,
                name: true,
                code: true
              }
            }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    // The same teacher and subject is listed once, however many rows the database holds for it
    const legacyCount = assignments.filter(a => a.termId === null).length;
    const distinct = dedupeAssignments(assignments);
    res.set('X-Hidden-Duplicates', String(assignments.length - distinct.length));
    res.set('X-Legacy-Assignments', String(legacyCount));

    // Transform to match frontend expectations
    const transformedAssignments = distinct.map(assignment => ({
      id: assignment.id,
      teacherId: assignment.teacherId,
      classId: assignment.classSubject.class.id,
      subjectId: assignment.classSubject.subject.id,
      classSubjectId: assignment.classSubjectId,
      createdAt: assignment.createdAt,
      teacher: assignment.teacher,
      class: assignment.classSubject.class,
      subject: assignment.classSubject.subject
    }));

    res.json(transformedAssignments);
  } catch (error) {
    console.error('Error fetching assignments:', error);
    res.status(500).json({ error: error.message });
  }
});

// Get assignments for a specific teacher
router.get('/teacher/:teacherId', authenticate, async (req, res) => {
  try {
    const { termId } = req.query;
    let targetTermId = null;

    if (termId && !isNaN(parseInt(termId))) {
      targetTermId = parseInt(termId);
    } else {
      const activeTerm = await prisma.term.findFirst({
        where: { schoolId: req.schoolId, isCurrent: true }
      });
      if (activeTerm) targetTermId = activeTerm.id;
    }

    const termFilter = targetTermId ? { OR: [{ termId: targetTermId }, { termId: null }] } : {};

    const assignments = await prisma.teacherAssignment.findMany({
      where: {
        teacherId: parseInt(req.params.teacherId),
        schoolId: req.schoolId,
        ...termFilter
      },
      include: {
        classSubject: {
          include: {
            class: {
              select: {
                id: true,
                name: true,
                arm: true,
                assignment1Weight: true,
                assignment2Weight: true,
                test1Weight: true,
                test2Weight: true,
                examWeight: true
              }
            },
            subject: {
              select: {
                id: true,
                name: true,
                code: true
              }
            }
          }
        }
      }
    });

    // Transform to match frontend expectations
    const transformedAssignments = dedupeAssignments(assignments).map(assignment => ({
      id: assignment.id,
      teacherId: assignment.teacherId,
      classId: assignment.classSubject.class.id,
      subjectId: assignment.classSubject.subject.id,
      classSubjectId: assignment.classSubjectId,
      createdAt: assignment.createdAt,
      class: assignment.classSubject.class,
      subject: assignment.classSubject.subject
    }));

    res.json(transformedAssignments);
  } catch (error) {
    console.error('Error fetching teacher assignments:', error);
    res.status(500).json({ error: error.message });
  }
});

// Create a new teacher assignment (Admin/Principal/Sub-Admin only)
router.post('/', authenticate, authorize(['admin', 'principal', 'sub_admin']), async (req, res) => {
  try {
    const { teacherId, classSubjectId } = req.body;

    // Validate required fields
    if (!teacherId || !classSubjectId) {
      return res.status(400).json({ error: 'Teacher and class subject are required' });
    }

    const activeTerm = await prisma.term.findFirst({
      where: { schoolId: req.schoolId, isCurrent: true }
    });
    const termId = activeTerm?.id || null;
    const academicSessionId = activeTerm?.academicSessionId || null;

    // Check if assignment already exists for this term
    const existing = await prisma.teacherAssignment.findFirst({
      where: {
        teacherId: parseInt(teacherId),
        classSubjectId: parseInt(classSubjectId),
        schoolId: req.schoolId,
        termId: termId
      }
    });

    if (existing) {
      return res.status(400).json({ error: 'This teacher is already assigned to this subject' });
    }

    // Verify the classSubject exists
    const classSubject = await prisma.classSubject.findFirst({
      where: {
        id: parseInt(classSubjectId),
        schoolId: req.schoolId
      },
      include: {
        class: true,
        subject: true
      }
    });

    if (!classSubject) {
      return res.status(404).json({ error: 'Class subject not found. Please ensure the subject is added to the class first.' });
    }

    // Sub-admin scope check: only allowed classes
    if (req.user.role === 'sub_admin' && req.allowedClassIds?.length > 0) {
      if (!req.allowedClassIds.includes(classSubject.classId)) {
        return res.status(403).json({ error: 'You do not have permission to assign teachers in this class' });
      }
    }

    // Create assignment
    const assignment = await prisma.teacherAssignment.create({
      data: {
        teacherId: parseInt(teacherId),
        classSubjectId: parseInt(classSubjectId),
        schoolId: req.schoolId,
        termId: termId,
        academicSessionId: academicSessionId
      },
      include: {
        teacher: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true
          }
        },
        classSubject: {
          include: {
            class: true,
            subject: true
          }
        }
      }
    });

    // Transform response
    const response = {
      id: assignment.id,
      teacherId: assignment.teacherId,
      classId: assignment.classSubject.class.id,
      subjectId: assignment.classSubject.subject.id,
      classSubjectId: assignment.classSubjectId,
      createdAt: assignment.createdAt,
      teacher: assignment.teacher,
      class: assignment.classSubject.class,
      subject: assignment.classSubject.subject
    };

    res.status(201).json({
      message: 'Teacher assigned successfully',
      assignment: response
    });

    // Log the creation
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'CREATE',
      resource: 'TEACHER_ASSIGNMENT',
      details: {
        teacherId: parseInt(teacherId),
        classSubjectId: parseInt(classSubjectId),
        classId: response.classId,
        subjectId: response.subjectId
      },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Error creating assignment:', error);
    res.status(500).json({ error: error.message });
  }
});

// Update assignment (Edit) (Admin/Principal/Sub-Admin only)
router.put('/:id', authenticate, authorize(['admin', 'principal', 'sub_admin']), async (req, res) => {
  try {
    const assignmentId = parseInt(req.params.id);
    const { teacherId, classSubjectId } = req.body;

    if (!teacherId || !classSubjectId) {
      return res.status(400).json({ error: 'Teacher and class subject are required' });
    }

    // Verify the classSubject exists
    const classSubject = await prisma.classSubject.findFirst({
      where: {
        id: parseInt(classSubjectId),
        schoolId: req.schoolId
      }
    });

    if (!classSubject) {
      return res.status(404).json({ error: 'Class subject not found' });
    }

    // Sub-admin scope check: only allowed classes
    if (req.user.role === 'sub_admin' && req.allowedClassIds?.length > 0) {
      if (!req.allowedClassIds.includes(classSubject.classId)) {
        return res.status(403).json({ error: 'You do not have permission to modify assignments in this class' });
      }
    }

    // Verify the assignment exists AND belongs to this school
    const existingAssignment = await prisma.teacherAssignment.findFirst({
      where: {
        id: assignmentId,
        schoolId: req.schoolId
      }
    });

    if (!existingAssignment) {
      return res.status(404).json({ error: 'Assignment not found' });
    }

    const updated = await prisma.teacherAssignment.update({
      where: { id: assignmentId },
      data: {
        teacherId: parseInt(teacherId),
        classSubjectId: parseInt(classSubjectId)
      },
      include: {
        teacher: {
          select: {
            id: true,
            firstName: true,
            lastName: true
          }
        },
        classSubject: {
          include: {
            class: true,
            subject: true
          }
        }
      }
    });

    // Transform response
    const response = {
      id: updated.id,
      teacherId: updated.teacherId,
      classId: updated.classSubject.class.id,
      subjectId: updated.classSubject.subject.id,
      classSubjectId: updated.classSubjectId,
      createdAt: updated.createdAt,
      teacher: updated.teacher,
      class: updated.classSubject.class,
      subject: updated.classSubject.subject
    };

    res.json({ message: 'Assignment updated successfully', assignment: response });

    // Log the update
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'UPDATE',
      resource: 'TEACHER_ASSIGNMENT',
      details: {
        assignmentId: assignmentId,
        teacherId: parseInt(teacherId),
        classSubjectId: parseInt(classSubjectId)
      },
      ipAddress: req.ip
    });
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(400).json({ error: 'This teacher is already assigned to this subject' });
    }
    if (error.code === 'P2025') {
      return res.status(404).json({ error: 'Assignment not found' });
    }
    console.error('Update assignment error:', error);
    res.status(500).json({ error: 'Failed to update assignment' });
  }
});

// Delete a teacher assignment (Admin/Principal/Sub-Admin only)
router.delete('/:id', authenticate, authorize(['admin', 'principal', 'sub_admin']), async (req, res) => {
  try {
    const assignmentId = parseInt(req.params.id);

    const assignment = await prisma.teacherAssignment.findFirst({
      where: {
        id: assignmentId,
        schoolId: req.schoolId
      },
      include: {
        classSubject: { select: { classId: true } }
      }
    });

    if (!assignment) {
      return res.status(404).json({ error: 'Assignment not found' });
    }

    // Sub-admin scope check: only allowed classes
    if (req.user.role === 'sub_admin' && req.allowedClassIds?.length > 0) {
      if (!req.allowedClassIds.includes(assignment.classSubject?.classId)) {
        return res.status(403).json({ error: 'You do not have permission to remove assignments in this class' });
      }
    }

    await prisma.teacherAssignment.delete({
      where: { id: assignmentId }
    });

    res.json({ message: 'Assignment deleted successfully' });

    // Log the deletion
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'DELETE',
      resource: 'TEACHER_ASSIGNMENT',
      details: {
        assignmentId: assignmentId
      },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Error deleting assignment:', error);
    res.status(500).json({ error: error.message });
  }
});

// Batch create assignments for a teacher (Admin/Principal/Sub-Admin only)
router.post('/batch', authenticate, authorize(['admin', 'principal', 'sub_admin']), async (req, res) => {
  try {
    const { teacherId, classSubjectIds } = req.body;

    if (!teacherId || !classSubjectIds || !Array.isArray(classSubjectIds)) {
      return res.status(400).json({ error: 'Invalid request format' });
    }

    const activeTerm = await prisma.term.findFirst({
      where: { schoolId: req.schoolId, isCurrent: true }
    });
    const termId = activeTerm?.id || null;
    const academicSessionId = activeTerm?.academicSessionId || null;

    // Sub-admin scope: pre-fetch classSubjects to validate allowed classes
    let allowedClassSubjectIds = classSubjectIds;
    if (req.user.role === 'sub_admin' && req.allowedClassIds?.length > 0) {
      const classSubjects = await prisma.classSubject.findMany({
        where: { id: { in: classSubjectIds.map(id => parseInt(id)) }, schoolId: req.schoolId },
        select: { id: true, classId: true }
      });
      allowedClassSubjectIds = classSubjects
        .filter(cs => req.allowedClassIds.includes(cs.classId))
        .map(cs => cs.id);
    }

    const created = [];
    const errors = [];

    for (const classSubjectId of allowedClassSubjectIds) {
      try {
        const existing = await prisma.teacherAssignment.findFirst({
          where: {
            classSubjectId: parseInt(classSubjectId),
            schoolId: req.schoolId,
            termId: termId
          }
        });

        if (existing) {
          errors.push({
            classSubjectId,
            error: 'Subject is already assigned to a teacher for this term'
          });
          continue;
        }

        const result = await prisma.teacherAssignment.create({
          data: {
            teacherId: parseInt(teacherId),
            classSubjectId: parseInt(classSubjectId),
            schoolId: req.schoolId,
            termId: termId,
            academicSessionId: academicSessionId
          },
          include: {
            classSubject: {
              include: {
                class: true,
                subject: true
              }
            }
          }
        });
        created.push(result);
      } catch (error) {
        errors.push({
          classSubjectId,
          error: error.message
        });
      }
    }

    res.json({
      message: `Created ${created.length} assignments`,
      created,
      errors
    });

    // Log the batch action
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'BATCH_CREATE',
      resource: 'TEACHER_ASSIGNMENT',
      details: {
        teacherId: parseInt(teacherId),
        successCount: created.length,
        errorCount: errors.length
      },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Error batch creating assignments:', error);
    res.status(500).json({ error: error.message });
  }
});

// Rollover assignments from a previous term
router.post('/rollover', authenticate, authorize(['admin', 'principal']), async (req, res) => {
  try {
    const { sourceTermId } = req.body;
    if (!sourceTermId) {
      return res.status(400).json({ error: 'Source term ID is required' });
    }

    const activeTerm = await prisma.term.findFirst({
      where: { schoolId: req.schoolId, isCurrent: true }
    });

    if (!activeTerm) {
      return res.status(400).json({ error: 'No currently active term found in the system' });
    }

    if (activeTerm.id === parseInt(sourceTermId)) {
      return res.status(400).json({ error: 'Source term cannot be the same as the active term' });
    }

    // Assignments with no term belong to the active term from now on (moved, not copied, so nothing is doubled)
    await mergeLegacyAssignments(req.schoolId, activeTerm);

    const oldAssignments = await prisma.teacherAssignment.findMany({
      where: { schoolId: req.schoolId, termId: parseInt(sourceTermId) }
    });

    let clonedCount = 0;

    for (const old of oldAssignments) {
      const existing = await prisma.teacherAssignment.findFirst({
        where: {
          teacherId: old.teacherId,
          classSubjectId: old.classSubjectId,
          termId: activeTerm.id,
          schoolId: req.schoolId
        }
      });

      if (!existing) {
        await prisma.teacherAssignment.create({
          data: {
            teacherId: old.teacherId,
            classSubjectId: old.classSubjectId,
            schoolId: req.schoolId,
            termId: activeTerm.id,
            academicSessionId: activeTerm.academicSessionId
          }
        });
        clonedCount++;
      }
    }

    res.json({ message: `Successfully cloned ${clonedCount} assignments to the active term.`, clonedCount });
    
    // Log the action
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'ROLLOVER',
      resource: 'TEACHER_ASSIGNMENT',
      details: { sourceTermId: parseInt(sourceTermId), clonedCount },
      ipAddress: req.ip
    });

  } catch (error) {
    console.error('Error rolling over assignments:', error);
    res.status(500).json({ error: error.message });
  }
});

// How many assignments are stored without a term (the cause of doubled rows); the page offers a tidy-up when this is above zero
router.get('/legacy-count', authenticate, authorize(['admin', 'principal']), async (req, res) => {
  try {
    const rows = await prisma.teacherAssignment.findMany({ where: { schoolId: req.schoolId, termId: null }, select: { id: true } });
    res.json({ count: rows.length });
  } catch (error) {
    console.error('Error counting older assignments:', error);
    res.status(500).json({ error: 'Could not check the assignments' });
  }
});

// One-time tidy-up of doubled assignments (legacy rows with no term next to the same ones in the active term)
router.post('/cleanup', authenticate, authorize(['admin', 'principal']), async (req, res) => {
  try {
    const activeTerm = await prisma.term.findFirst({ where: { schoolId: req.schoolId, isCurrent: true } });
    if (!activeTerm) return res.status(400).json({ error: 'No active term found' });
    const result = await mergeLegacyAssignments(req.schoolId, activeTerm);
    res.json({
      message: result.removed + result.adopted === 0
        ? 'Nothing to tidy up.'
        : `Removed ${result.removed} duplicate assignment${result.removed === 1 ? '' : 's'} and moved ${result.adopted} older one${result.adopted === 1 ? '' : 's'} into the current term.`,
      ...result
    });
    logAction({
      schoolId: req.schoolId, userId: req.user.id, action: 'CLEANUP_ASSIGNMENTS', resource: 'TEACHER_ASSIGNMENT',
      details: { termId: activeTerm.id, ...result }, ipAddress: req.ip
    });
  } catch (error) {
    console.error('Error cleaning up assignments:', error);
    res.status(500).json({ error: 'Could not tidy up the assignments' });
  }
});

// Bulk delete all assignments for the active term
router.delete('/reset/active-term', authenticate, authorize(['admin', 'principal']), async (req, res) => {
  try {
    const activeTerm = await prisma.term.findFirst({
      where: { schoolId: req.schoolId, isCurrent: true }
    });

    if (!activeTerm) {
      return res.status(400).json({ error: 'No active term found' });
    }

    // Assignments with no term are listed under every term, so they are cleared too
    const { count } = await prisma.teacherAssignment.deleteMany({
      where: {
        schoolId: req.schoolId,
        OR: [{ termId: activeTerm.id }, { termId: null }]
      }
    });

    res.json({ message: `Successfully removed all ${count} assignments for the current term.` });

    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'RESET_ASSIGNMENTS',
      resource: 'TEACHER_ASSIGNMENT',
      details: { termId: activeTerm.id, count },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Error resetting assignments:', error);
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
