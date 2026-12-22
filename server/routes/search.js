const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');

// Roles that work with students across the school. Teachers and parents have their own pages.
const SEARCH_ROLES = ['admin', 'sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin'];

const contains = (q) => ({ contains: q, mode: 'insensitive' });

// Quick search for the Ctrl+K box: students (by name or admission number) and classes of the caller's school.
// A sub admin only finds students and classes of their own sections.
router.get('/', authenticate, authorize(SEARCH_ROLES), async (req, res) => {
  try {
    const schoolId = req.schoolId;
    if (!schoolId) return res.status(400).json({ error: 'No school selected' });

    const q = String(req.query.q || '').trim().slice(0, 60);
    if (q.length < 2) return res.json({ students: [], classes: [] });

    const scoped = Array.isArray(req.allowedClassIds);
    const tokens = q.split(/\s+/).filter(Boolean).slice(0, 3);

    const [students, classes] = await Promise.all([
      prisma.student.findMany({
        where: {
          schoolId,
          isDeleted: false,
          ...(scoped ? { classId: { in: req.allowedClassIds } } : {}),
          // Every word must match the first name, the last name or the admission number
          AND: tokens.map(t => ({
            OR: [
              { admissionNumber: contains(t) },
              { user: { firstName: contains(t) } },
              { user: { lastName: contains(t) } }
            ]
          }))
        },
        select: {
          id: true, admissionNumber: true, status: true,
          user: { select: { firstName: true, lastName: true } },
          classModel: { select: { name: true, arm: true } }
        },
        orderBy: [{ user: { lastName: 'asc' } }, { user: { firstName: 'asc' } }],
        take: 8
      }),
      prisma.class.findMany({
        where: {
          schoolId,
          ...(scoped ? { id: { in: req.allowedClassIds } } : {}),
          name: contains(q)
        },
        select: { id: true, name: true, arm: true },
        take: 5
      })
    ]);

    res.json({
      students: students.map(s => ({
        id: s.id,
        name: s.user ? `${s.user.firstName} ${s.user.lastName}`.trim() : 'Student',
        admissionNumber: s.admissionNumber || '',
        className: s.classModel ? `${s.classModel.name}${s.classModel.arm ? ` ${s.classModel.arm}` : ''}`.trim() : '',
        status: s.status
      })),
      classes: classes.map(c => ({ id: c.id, name: `${c.name}${c.arm ? ` ${c.arm}` : ''}`.trim() }))
    });
  } catch (error) {
    console.error('[Search]', error);
    res.status(500).json({ error: 'Search failed. Please try again.' });
  }
});

module.exports = router;
