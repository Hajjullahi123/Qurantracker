// Kinds of organisation the platform serves, with the words each one uses.
// The keys match server/utils/orgTypes.js and are stored on School.orgType.

export const DEFAULT_ORG_TYPE = 'school';

export const ORG_TYPES = {
  school: {
    key: 'school',
    label: 'School',
    short: 'Primary, secondary and private schools',
    terms: { institution: 'School', student: 'Student', students: 'Students', teacher: 'Teacher', teachers: 'Teachers', class: 'Class', classes: 'Classes', parent: 'Parent', term: 'Term', session: 'Session', head: 'Principal', admission: 'Admissions' },
    pitch: 'Results, fees, attendance, CBT, admissions, HR and a parent portal in one place.',
    gets: ['Report cards and result computation', 'Fees, online payments and receipts', 'Attendance and staff HR', 'CBT exams and admissions', 'Parent portal and a free school website']
  },
  nursery: {
    key: 'nursery',
    label: 'Nursery & Primary',
    short: 'Nursery, kindergarten and early-years schools',
    terms: { institution: 'School', student: 'Pupil', students: 'Pupils', teacher: 'Teacher', teachers: 'Teachers', class: 'Class', classes: 'Classes', parent: 'Parent', term: 'Term', session: 'Session', head: 'Head Teacher', admission: 'Admissions' },
    pitch: 'Early-years report formats, simple fee collection and a parent portal that parents actually use.',
    gets: ['Early-years report cards', 'Fee collection and receipts', 'Daily attendance', 'Parent messages and notices', 'A free school website']
  },
  islamiyya: {
    key: 'islamiyya',
    label: 'Islamiyya & Quran School',
    short: 'Islamiyya, Quran and Arabic schools',
    terms: { institution: 'School', student: 'Learner', students: 'Learners', teacher: 'Teacher', teachers: 'Teachers', class: 'Class', classes: 'Classes', parent: 'Parent', term: 'Term', session: 'Session', head: 'Head', admission: 'Enrolment' },
    pitch: 'Keep records, attendance, results and fees in order for your classes, with parents kept informed.',
    gets: ['Class lists and attendance', 'Termly results and reports', 'Fees and receipts', 'Notices to parents', 'A free school website']
  },
  tutorial: {
    key: 'tutorial',
    label: 'Tutorial & Exam-Prep Centre',
    short: 'Lesson centres, JAMB, WAEC and NECO preparation',
    terms: { institution: 'Centre', student: 'Student', students: 'Students', teacher: 'Tutor', teachers: 'Tutors', class: 'Group', classes: 'Groups', parent: 'Guardian', term: 'Cycle', session: 'Year', head: 'Director', admission: 'Registration' },
    pitch: 'Run groups, mock exams and fees from one dashboard, and let students practise on computer-based tests.',
    gets: ['Registration and groups', 'CBT mock exams with automatic marking', 'Fees and receipts', 'Attendance', 'Progress reports for guardians']
  },
  vocational: {
    key: 'vocational',
    label: 'Vocational & Skills Centre',
    short: 'Skills, trade and apprenticeship training',
    terms: { institution: 'Centre', student: 'Trainee', students: 'Trainees', teacher: 'Instructor', teachers: 'Instructors', class: 'Cohort', classes: 'Cohorts', parent: 'Guardian', term: 'Cycle', session: 'Year', head: 'Director', admission: 'Enrolment' },
    pitch: 'Manage cohorts, instructors, attendance and payment instalments, and issue certificates.',
    gets: ['Cohorts and attendance', 'Instalment fees and receipts', 'Assessments and results', 'Certificates', 'Instructor records']
  },
  ict: {
    key: 'ict',
    label: 'ICT & Training Academy',
    short: 'Computer, coding and professional training',
    terms: { institution: 'Academy', student: 'Trainee', students: 'Trainees', teacher: 'Instructor', teachers: 'Instructors', class: 'Cohort', classes: 'Cohorts', parent: 'Guardian', term: 'Cycle', session: 'Year', head: 'Director', admission: 'Enrolment' },
    pitch: 'Enrol trainees, run cohorts and CBT assessments, collect fees online and issue certificates.',
    gets: ['Enrolment and cohorts', 'CBT assessments', 'Online fee payment', 'Certificates', 'A free academy website']
  }
};

export const ORG_TYPE_LIST = Object.values(ORG_TYPES);

export const getOrgType = (key) => ORG_TYPES[key] || ORG_TYPES[DEFAULT_ORG_TYPE];

// The words to use for a given type; anything unknown falls back to the school wording
export const termsFor = (key) => getOrgType(key).terms;
