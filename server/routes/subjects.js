const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { logAction } = require('../utils/audit');

// Get all subjects
router.get('/', authenticate, async (req, res) => {
  try {
    // Sub-admin scoping: show only subjects for their assigned sections OR school-wide subjects (sectionId = null)
    const sectionFilter = (req.user?.role === 'sub_admin' && req.assignedSectionIds?.length > 0)
      ? { OR: [{ sectionId: { in: req.assignedSectionIds } }, { sectionId: null }] }
      : {};

    const subjects = await prisma.subject.findMany({
      where: { schoolId: req.schoolId, ...sectionFilter },
      include: { section: { select: { id: true, name: true } } }
    });
    res.json(subjects);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create subject (Admin/Sub-Admin/Principal only)
router.post('/', authenticate, authorize(['admin', 'sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin']), async (req, res) => {
  try {
    const { name, code } = req.body;

    // Validate required fields
    if (!name || name.trim() === '') {
      return res.status(400).json({ error: 'Subject name is required' });
    }

    // A section administrator may only create subjects inside their own sections
    if (req.user.role === 'sub_admin') {
      const newSectionId = parseInt(req.body.sectionId);
      if (!newSectionId || !(req.assignedSectionIds || []).includes(newSectionId)) {
        return res.status(403).json({ error: 'Access denied: choose one of your own sections for this subject. Subjects for all sections are created by the school administrator.' });
      }
    }

    // Check if subject with same name already exists
    const existingByName = await prisma.subject.findFirst({
      where: {
        schoolId: req.schoolId,
        name: name.trim()
      }
    });

    if (existingByName) {
      return res.status(400).json({
        error: `A subject named "${name}" already exists. Please use a different name or edit the existing subject.`
      });
    }

    // Check if subject with same code already exists (if code is provided)
    if (code && code.trim() !== '') {
      const existingByCode = await prisma.subject.findFirst({
        where: {
          schoolId: req.schoolId,
          code: code.trim()
        }
      });

      if (existingByCode) {
        return res.status(400).json({
          error: `A subject with code "${code}" already exists (${existingByCode.name}). Please use a different code.`
        });
      }
    }

    const subject = await prisma.subject.create({
      data: {
        schoolId: req.schoolId,
        name: name.trim(),
        code: code?.trim() === '' ? null : code?.trim(),
        departmentId: req.body.departmentId ? parseInt(req.body.departmentId) : null,
        sectionId: req.body.sectionId ? parseInt(req.body.sectionId) : null
      }
    });

    res.json(subject);

    // Log creation
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'CREATE',
      resource: 'SUBJECT',
      details: {
        subjectId: subject.id,
        name: subject.name,
        code: subject.code
      },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Subject creation error:', error);

    // Handle Prisma unique constraint errors (backup in case validation missed something)
    if (error.code === 'P2002') {
      const field = error.meta?.target?.[1] || 'field';
      if (field === 'code') {
        return res.status(400).json({ error: 'A subject with this code already exists' });
      }
      return res.status(400).json({ error: 'This subject already exists in the system' });
    }

    res.status(500).json({ error: 'Failed to create subject. Please try again.' });
  }
});

// Update subject (Admin/Sub-Admin/Principal only)
router.put('/:id', authenticate, authorize(['admin', 'sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin']), async (req, res) => {
  try {
    const { id } = req.params;
    const { name, code, departmentId, sectionId } = req.body;

    // A section administrator may only edit subjects that belong to their own sections, and keep them there
    if (req.user.role === 'sub_admin') {
      const assigned = req.assignedSectionIds || [];
      const existing = await prisma.subject.findFirst({
        where: { id: parseInt(id), schoolId: req.schoolId },
        select: { sectionId: true }
      });
      if (!existing) return res.status(404).json({ error: 'Subject not found' });
      const newSectionId = sectionId ? parseInt(sectionId) : null;
      if (!existing.sectionId || !assigned.includes(existing.sectionId) || !newSectionId || !assigned.includes(newSectionId)) {
        return res.status(403).json({ error: 'Access denied: you can only edit subjects that belong to your own sections.' });
      }
    }

    const subject = await prisma.subject.update({
      where: {
        id: parseInt(id),
        schoolId: req.schoolId
      },
      data: {
        name,
        code: code?.trim() === '' ? null : code,
        departmentId: departmentId ? parseInt(departmentId) : null,
        sectionId: sectionId ? parseInt(sectionId) : null
      },
      include: { section: { select: { id: true, name: true } } }
    });
    res.json(subject);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete subject (Admin/Principal only)
router.delete('/:id', authenticate, authorize(['admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin']), async (req, res) => {
  try {
    const { id } = req.params;
    const subjectId = parseInt(id);

    // Perform a pre-check for dependencies to provide specific feedback
    const [resultCount, timetableCount, homeworks, resources, cbtExams, classSubjects] = await Promise.all([
      prisma.result.count({ where: { subjectId, schoolId: req.schoolId } }),
      prisma.timetable.count({ where: { subjectId, schoolId: req.schoolId } }),
      prisma.homework.findMany({
        where: { subjectId, schoolId: req.schoolId },
        include: { Class: { select: { name: true, arm: true } } }
      }),
      prisma.learningResource.findMany({
        where: { subjectId, schoolId: req.schoolId },
        include: { Class: { select: { name: true, arm: true } } }
      }),
      prisma.cBTExam.findMany({
        where: { subjectId, schoolId: req.schoolId },
        include: { Class: { select: { name: true, arm: true } } }
      }),
      prisma.classSubject.findMany({
        where: { subjectId, schoolId: req.schoolId },
        include: { class: { select: { name: true, arm: true } } }
      })
    ]);

    const dependencies = [];
    if (resultCount > 0) dependencies.push(`${resultCount} Student Result(s)`);
    if (timetableCount > 0) dependencies.push(`${timetableCount} Timetable Entry/Entries`);

    if (homeworks.length > 0) {
      const classNames = [...new Set(homeworks.map(h => `${h.Class?.name}${h.Class?.arm ? ` ${h.Class.arm}` : ''}`))].join(', ');
      dependencies.push(`Homework Assignment(s) for: ${classNames}`);
    }
    if (resources.length > 0) {
      const classNames = [...new Set(resources.map(r => `${r.Class?.name}${r.Class?.arm ? ` ${r.Class.arm}` : ''}`))].join(', ');
      dependencies.push(`Learning Resource(s) for: ${classNames}`);
    }
    if (cbtExams.length > 0) {
      const classNames = [...new Set(cbtExams.map(e => `${e.Class?.name}${e.Class?.arm ? ` ${e.Class.arm}` : ''}`))].join(', ');
      dependencies.push(`CBT Exam(s) for: ${classNames}`);
    }
    if (classSubjects.length > 0) {
      const classNames = classSubjects.map(cs => `${cs.class?.name}${cs.class?.arm ? ` ${cs.class.arm}` : ''}`).join(', ');
      dependencies.push(`Class Assignment(s) for: ${classNames}`);
    }

    if (dependencies.length > 0) {
      return res.status(400).json({
        error: `Cannot delete subject. It is currently linked to:\n- ${dependencies.join('\n- ')}\n\nHOW TO FIX:\n1. Go to the respective modules (Results, Timetable, LMS, CBT, or Class Subjects).\n2. Remove the entries for this subject in the classes listed above.\n3. Once all links are removed, you can delete the subject here.`
      });
    }

    await prisma.subject.delete({
      where: {
        id: subjectId,
        schoolId: req.schoolId
      }
    });
    res.json({ message: 'Subject deleted successfully' });

    // Log deletion
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'DELETE',
      resource: 'SUBJECT',
      details: {
        subjectId: subjectId
      },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Subject deletion error:', error);
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
