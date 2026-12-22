// Small helpers shared by the school-operations routes (library, transport, sickbay, inventory)
const clean = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const cleanLong = (v, max) => String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, max);
const className = (c) => (c ? `${c.name}${c.arm ? ` ${c.arm}` : ''}`.trim() : '');
const fullName = (u) => (u ? `${u.firstName} ${u.lastName}`.trim() : '');
const parseId = (v) => { const n = parseInt(v, 10); return Number.isInteger(n) ? n : null; };

// Student search for a picker: active students of this school, a sub admin only inside their own sections
async function searchStudents(prisma, req, rawQuery) {
  const q = clean(rawQuery, 60);
  if (q.length < 2) return [];
  const where = { schoolId: req.schoolId, isDeleted: false, status: 'active' };
  if (req.user.role === 'sub_admin' && Array.isArray(req.allowedClassIds)) where.classId = { in: req.allowedClassIds };
  where.AND = q.split(/\s+/).slice(0, 3).map(t => ({ OR: [
    { admissionNumber: { contains: t, mode: 'insensitive' } },
    { user: { firstName: { contains: t, mode: 'insensitive' } } },
    { user: { lastName: { contains: t, mode: 'insensitive' } } }
  ] }));
  const rows = await prisma.student.findMany({
    where, take: 8,
    select: { id: true, admissionNumber: true, user: { select: { firstName: true, lastName: true } }, classModel: { select: { name: true, arm: true } } }
  });
  return rows.map(r => ({ id: r.id, admissionNumber: r.admissionNumber, name: fullName(r.user) || 'Student', className: className(r.classModel) }));
}

// A sub admin may only act on students in their own sections
const outsideSections = (req, classId) => req.user.role === 'sub_admin' && Array.isArray(req.allowedClassIds) && !req.allowedClassIds.includes(classId);

module.exports = { clean, cleanLong, className, fullName, parseId, searchStudents, outsideSections };
