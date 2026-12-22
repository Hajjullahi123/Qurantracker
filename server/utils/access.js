/**
 * Who may see which student.
 * Staff see students in their school. Everyone else (students, parents, any
 * unlisted role) sees only their own record or their own children.
 */
const STAFF_ROLES = ['admin', 'superadmin', 'sub_admin', 'principal', 'teacher', 'accountant',
  'examination_officer', 'attendance_admin', 'hr_admin', 'staff'];

const isStaff = user => STAFF_ROLES.includes(user?.role);

// Add to a Prisma `where` on Student
const familyScope = user => isStaff(user)
  ? {}
  : { OR: [{ userId: user.id }, { parent: { userId: user.id } }] };

const staffOnly = (req, res, next) => isStaff(req.user)
  ? next()
  : res.status(403).json({ error: 'Insufficient permissions' });

// For routes that take a :studentId parameter
const requireStudentAccess = prisma => async (req, res, next) => {
  if (isStaff(req.user)) return next();
  try {
    const own = await prisma.student.findFirst({
      where: { id: parseInt(req.params.studentId) || -1, schoolId: req.schoolId, ...familyScope(req.user) },
      select: { id: true }
    });
    if (!own) return res.status(403).json({ error: 'Access Denied', message: 'You can only view your own reports.' });
    next();
  } catch (error) {
    console.error('Student access check failed:', error);
    res.status(500).json({ error: 'Failed to check access' });
  }
};

module.exports = { STAFF_ROLES, isStaff, familyScope, staffOnly, requireStudentAccess };
