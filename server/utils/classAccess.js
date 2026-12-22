const { isStaff, familyScope } = require('./access');

// Staff may open any class in their school; students and parents only the
// class of their own record or their own child. Expects a :classId parameter.
const requireClassAccess = prisma => async (req, res, next) => {
  if (isStaff(req.user)) return next();
  try {
    const own = await prisma.student.findFirst({
      where: { classId: parseInt(req.params.classId) || -1, schoolId: req.schoolId, ...familyScope(req.user) },
      select: { id: true }
    });
    if (!own) return res.status(403).json({ error: 'You can only view materials for your own class' });
    next();
  } catch (error) {
    console.error('Class access check failed:', error);
    res.status(500).json({ error: 'Failed to check access' });
  }
};

module.exports = { requireClassAccess };
