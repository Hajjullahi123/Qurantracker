// Who sees which pages in the app shell. Paths match the routes in App.jsx and the Qur'an-only allow-list.
const D = '/dashboard';

export const navFor = user => {
  const role = user?.role;
  if (role === 'superadmin') {
    return { primary: [{ to: `${D}/superadmin`, label: 'Platform', icon: 'platform' }], manage: [] };
  }
  if (role === 'student') {
    return { primary: [{ to: `${D}/student/quran`, label: 'Home', icon: 'home' }, { to: `${D}/quran-progress`, label: 'My ledger', icon: 'book' }, { to: `${D}/quran-halaqahs`, label: 'Halaqahs', icon: 'layers' }, { to: `${D}/quran-notices`, label: 'Notices', icon: 'bell' }, { to: `${D}/quran-fees`, label: 'Fees', icon: 'cash' }, { to: `${D}/quran-submissions`, label: 'Recite', icon: 'mic' }, { to: `${D}/quran-weekly`, label: 'Weekly', icon: 'file' }, { to: `${D}/quran-mushaf`, label: 'Mushaf', icon: 'book' }, { to: `${D}/quran-ijazah`, label: 'Ijazah', icon: 'file' }], manage: [] };
  }
  if (role === 'parent') {
    return { primary: [{ to: `${D}/parent/quran`, label: 'Home', icon: 'home' }, { to: `${D}/parent/quran/ledger`, label: 'Full ledger', icon: 'book' }, { to: `${D}/parent/messages`, label: 'Messages', icon: 'mail' }, { to: `${D}/quran-halaqahs`, label: 'Halaqahs', icon: 'layers' }, { to: `${D}/quran-notices`, label: 'Notices', icon: 'bell' }, { to: `${D}/quran-fees`, label: 'Fees', icon: 'cash' }, { to: `${D}/quran-submissions`, label: 'Recite', icon: 'mic' }, { to: `${D}/quran-weekly`, label: 'Weekly', icon: 'file' }, { to: `${D}/quran-mushaf`, label: 'Mushaf', icon: 'book' }, { to: `${D}/quran-ijazah`, label: 'Ijazah', icon: 'file' }], manage: [] };
  }
  if (['admin', 'sub_admin', 'principal'].includes(role)) {
    // School office: people and classes up front, the Qur'an teaching pages grouped in one menu.
    const writer = role === 'admin';
    const quran = [
      { to: `${D}/quran-tracker`, label: 'Tracker', icon: 'book' },
      { to: `${D}/quran-attendance`, label: 'Attendance', icon: 'attend' },
      ...(writer ? [
        { to: `${D}/quran-daily`, label: 'Daily sheet', icon: 'sheet' },
        { to: `${D}/quran-submissions`, label: 'Recitations', icon: 'mic' },
        { to: `${D}/quran-homework`, label: 'Homework', icon: 'pen' },
        { to: `${D}/quran-assessments`, label: 'Assessments', icon: 'check' }
      ] : []),
      { to: `${D}/quran-mushaf`, label: 'Mushaf', icon: 'book' }, { to: `${D}/quran-ijazah`, label: 'Ijazah', icon: 'file' },
      { to: `${D}/quran-report`, label: 'Reports', icon: 'file' },
      { to: `${D}/quran-digest`, label: 'Parent digest', icon: 'mail' },
      { to: `${D}/quran-workload`, label: 'Teacher workload', icon: 'users' },
      { to: `${D}/quran-halaqahs`, label: 'Halaqahs', icon: 'layers' }, { to: `${D}/quran-notices`, label: 'Notices', icon: 'bell' },
      ...(['admin', 'principal'].includes(role) ? [{ to: `${D}/quran-fees`, label: 'Fees', icon: 'cash' }] : []),
      { to: `${D}/settings`, label: 'School settings', icon: 'cog' }
    ];
    return {
      primary: [
        { to: `${D}/quran-overview`, label: 'Home', icon: 'home' },
        { to: `${D}/student-management`, label: 'Students', icon: 'users' },
        { to: `${D}/users`, label: 'Teachers & staff', icon: 'users' },
        { to: `${D}/manage-parents`, label: 'Parents', icon: 'users' },
        { to: `${D}/class-management`, label: 'Classes', icon: 'layers' }
      ],
      manage: quran,
      manageLabel: "Qur'an & more"
    };
  }
  if (role === 'teacher') {
    const writer = ['admin', 'teacher'].includes(role);
    const primary = [
      { to: `${D}/quran-overview`, label: 'Home', icon: 'home' },
      { to: `${D}/quran-tracker`, label: 'Tracker', icon: 'book' }
    ];
    if (writer) {
      primary.push(
        { to: `${D}/quran-daily`, label: 'Daily sheet', icon: 'sheet' },
        { to: `${D}/quran-attendance`, label: 'Attendance', icon: 'attend' },
        { to: `${D}/quran-submissions`, label: 'Recitations', icon: 'mic' },
        { to: `${D}/quran-homework`, label: 'Homework', icon: 'pen' },
        { to: `${D}/quran-assessments`, label: 'Assessments', icon: 'check' }
      );
    }
    primary.push(
      { to: `${D}/quran-mushaf`, label: 'Mushaf', icon: 'book' }, { to: `${D}/quran-ijazah`, label: 'Ijazah', icon: 'file' },
      { to: `${D}/quran-report`, label: 'Reports', icon: 'file' },
      { to: `${D}/quran-digest`, label: 'Parent digest', icon: 'mail' },
      { to: `${D}/teacher/messages`, label: 'Messages', icon: 'mail' },
      { to: `${D}/quran-halaqahs`, label: 'Halaqahs', icon: 'layers' }, { to: `${D}/quran-notices`, label: 'Notices', icon: 'bell' }
    );
    const manage = ['admin', 'sub_admin', 'principal'].includes(role) ? [
      { to: `${D}/student-management`, label: 'Students', icon: 'users' },
      { to: `${D}/manage-parents`, label: 'Parents', icon: 'users' },
      { to: `${D}/class-management`, label: 'Classes', icon: 'layers' },
      { to: `${D}/teacher-assignments`, label: 'Teacher assignments', icon: 'link' },
      { to: `${D}/users`, label: 'Users', icon: 'users' },
      { to: `${D}/manage-notices`, label: 'Notices', icon: 'bell' },
      { to: `${D}/settings`, label: 'Settings', icon: 'cog' }
    ] : [];
    return { primary, manage };
  }
  return { primary: [], manage: [] };
};

export const ROLE_LABEL = {
  superadmin: 'Platform owner', admin: 'Head', sub_admin: 'Section head', principal: 'Principal',
  teacher: 'Teacher', student: 'Student', parent: 'Parent'
};
