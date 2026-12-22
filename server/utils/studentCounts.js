/**
 * One rule for "how many students does a school have".
 * Only enrolled students count: alumni, graduated, withdrawn or soft-deleted
 * records stay in the database but are not counted.
 * Used by the super admin dashboard, licence usage and the student-limit check,
 * so every screen shows the same number.
 */
const ACTIVE_STUDENT_WHERE = {
  status: { in: ['active', 'ACTIVE'] },
  isDeleted: false
};

module.exports = { ACTIVE_STUDENT_WHERE };
