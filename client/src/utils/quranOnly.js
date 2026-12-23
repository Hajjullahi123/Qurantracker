// Qur'an-only schools: which pages stay open, and where each role lands. The server enforces the same boundary for API calls.
const OPEN = [
  '/dashboard/quran-', '/dashboard/student/quran', '/dashboard/parent/quran',
  '/dashboard/profile', '/dashboard/change-password', '/dashboard/parent/messages', '/dashboard/teacher/messages',
  '/dashboard/users', '/dashboard/student-management', '/dashboard/class-management', '/dashboard/class-subjects',
  '/dashboard/teacher-assignments', '/dashboard/manage-parents', '/dashboard/manage-notices', '/dashboard/academic-setup',
  '/dashboard/settings', '/dashboard/billing', '/dashboard/superadmin'
];

export const isQuranOnlyUser = user => !!user && user.quranOnly === true && user.role !== 'superadmin';

export const quranOnlyPathAllowed = pathname => {
  const p = String(pathname || '').replace(/\/+$/, '');
  return OPEN.some(o => (o.endsWith('-') ? p.startsWith(o) : p === o || p.startsWith(o + '/')));
};

export const quranHomeFor = user => {
  switch (user?.role) {
    case 'student': return '/dashboard/student/quran';
    case 'parent': return '/dashboard/parent/quran';
    case 'admin': case 'sub_admin': case 'principal': case 'teacher': return '/dashboard/quran-overview';
    default: return '/dashboard/profile';
  }
};
