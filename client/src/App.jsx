import React, { Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { isQuranOnlyUser, quranHomeFor } from './utils/quranOnly';
import AppShell from './components/shell/AppShell';
import ThemeController from './components/ThemeController';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import AppUpdateNotifier from './components/AppUpdateNotifier';

// Standard imports for base/immediate routes to prevent flickering
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import BenchmarkingDashboard from './pages/admin/BenchmarkingDashboard';
import { lazyRetry } from './utils/lazyRetry';

// Lazy load almost everything else to drastically reduce initial bundle size
const StudentList = lazyRetry(() => import('./pages/StudentList'));
const ResultManager = lazyRetry(() => import('./pages/ResultManager'));
const ReportCard = lazyRetry(() => import('./pages/ReportCard'));
const LandingPage = lazyRetry(() => import('./pages/LandingPage'));
const PublicSchoolLandingPage = lazyRetry(() => import('./pages/PublicSchoolLandingPage'));

// After sign-in, Qur'an accounts go straight to their own home; the school website page is not part of this product.
const PostLoginHome = () => {
  const { user } = useAuth();
  if (user && isQuranOnlyUser(user)) return <Navigate to={quranHomeFor(user)} replace />;
  if (user?.role === 'superadmin') return <Navigate to="/dashboard" replace />;
  return <LandingPage />;
};
const PublicCustomPage = lazyRetry(() => import('./pages/PublicCustomPage'));
const MeetOurStaff = lazyRetry(() => import('./pages/MeetOurStaff'));
const MeetHigherStudents = lazyRetry(() => import('./pages/MeetHigherStudents'));
const PublicAdmissions = lazyRetry(() => import('./pages/PublicAdmissions'));
const PublicContact = lazyRetry(() => import('./pages/PublicContact'));
const PrivacyPolicy = lazyRetry(() => import('./pages/PrivacyPolicy'));
const DeleteAccount = lazyRetry(() => import('./pages/DeleteAccount'));
const Contact = lazyRetry(() => import('./pages/Contact'));
const NewsEvents = lazyRetry(() => import('./pages/NewsEvents'));
const Gallery = lazyRetry(() => import('./pages/Gallery'));
const Analytics = lazyRetry(() => import('./pages/Analytics'));
const SchoolPerformance = lazyRetry(() => import('./pages/performance/SchoolPerformance'));
const ClassPerformance = lazyRetry(() => import('./pages/performance/ClassPerformance'));
const StudentPerformance = lazyRetry(() => import('./pages/performance/StudentPerformance'));
const AdvancedAnalytics = lazyRetry(() => import('./pages/admin/AdvancedAnalytics'));
const ExamSubmissionTracker = lazyRetry(() => import('./pages/admin/ExamSubmissionTracker'));
const AttendanceTracker = lazyRetry(() => import('./pages/admin/AttendanceTracker'));
const AuditLog = lazyRetry(() => import('./pages/admin/AuditLog'));
const SectionOverview = lazyRetry(() => import('./pages/admin/SectionOverview'));

const ResultEntry = lazyRetry(() => import('./pages/teacher/ResultEntry'));
const TermReportCard = lazyRetry(() => import('./pages/student/TermReportCard'));
const CumulativeReport = lazyRetry(() => import('./pages/student/CumulativeReport'));
const ProgressiveReport = lazyRetry(() => import('./pages/student/ProgressiveReport'));
const UserManagement = lazyRetry(() => import('./pages/admin/UserManagement'));
const DirectoryExport = lazyRetry(() => import('./pages/admin/DirectoryExport'));
const StudentManagement = lazyRetry(() => import('./pages/admin/StudentManagement'));
const BulkStudentUpload = lazyRetry(() => import('./pages/admin/BulkStudentUpload'));
const BulkStaffUpload = lazyRetry(() => import('./pages/admin/BulkStaffUpload'));
const AcademicSetup = lazyRetry(() => import('./pages/admin/AcademicSetup'));
const SchoolSetupUpload = lazyRetry(() => import('./pages/admin/SchoolSetupUpload'));
const ClassManagement = lazyRetry(() => import('./pages/admin/ClassManagement'));
const ResultPublication = lazyRetry(() => import('./pages/admin/ResultPublication'));
const AlumniManagement = lazyRetry(() => import('./pages/admin/AlumniManagement'));
const SubjectManagement = lazyRetry(() => import('./pages/admin/SubjectManagement'));
const TeacherAssignments = lazyRetry(() => import('./pages/admin/TeacherAssignments'));
const ClassSubjects = lazyRetry(() => import('./pages/admin/ClassSubjects'));
const PromotionManager = lazyRetry(() => import('./pages/admin/PromotionManager'));
const PromotionHistory = lazyRetry(() => import('./pages/admin/PromotionHistory'));
const PeriodSetup = lazyRetry(() => import('./pages/admin/PeriodSetup'));
const AlumniPortal = lazyRetry(() => import('./pages/AlumniPortal'));
const AlumniDirectory = lazyRetry(() => import('./pages/AlumniDirectory'));
const AlumniDashboard = lazyRetry(() => import('./pages/alumni/AlumniDashboard'));
const AlumniLogin = lazyRetry(() => import('./pages/AlumniLogin'));
const AlumniYearbook = lazyRetry(() => import('./pages/AlumniYearbook'));
const TeacherAvailability = lazyRetry(() => import('./pages/admin/TeacherAvailability'));

const BulkResultUpload = lazyRetry(() => import('./pages/teacher/BulkResultUpload'));
const BulkReportDownload = lazyRetry(() => import('./pages/teacher/BulkReportDownload'));
const BroadsheetDownload = lazyRetry(() => import('./pages/teacher/BroadsheetDownload'));
const FeeManagement = lazyRetry(() => import('./pages/accountant/FeeManagement'));
const FeeReminders = lazyRetry(() => import('./pages/accountant/FeeReminders'));
const FeeStructureSetup = lazyRetry(() => import('./pages/admin/FeeStructureSetup'));
const QuickFeeSetup = lazyRetry(() => import('./pages/admin/QuickFeeSetup'));
const MiscellaneousFees = lazyRetry(() => import('./pages/admin/MiscellaneousFees'));
const MiscFeePayments = lazyRetry(() => import('./pages/admin/MiscFeePayments'));
const ExamCardGenerator = lazyRetry(() => import('./pages/student/ExamCardGenerator'));
const ExamCardManagement = lazyRetry(() => import('./pages/admin/ExamCardManagement'));
const IDCardGenerator = lazyRetry(() => import('./pages/IDCardGenerator'));
const TeacherProfile = lazyRetry(() => import('./pages/teacher/TeacherProfile'));
const Settings = lazyRetry(() => import('./pages/admin/Settings'));
const AdmissionsManagement = lazyRetry(() => import('./pages/admin/AdmissionsManagement'));
const SystemSettings = lazyRetry(() => import('./pages/admin/SystemSettings'));
const StudentFees = lazyRetry(() => import('./pages/student/StudentFees'));
const PaymentVerify = lazyRetry(() => import('./pages/student/PaymentVerify'));
const MyClass = lazyRetry(() => import('./pages/teacher/MyClass'));
const EarlyWarning = lazyRetry(() => import('./pages/admin/EarlyWarning'));
const ConductRecords = lazyRetry(() => import('./pages/admin/ConductRecords'));
const MyStudents = lazyRetry(() => import('./pages/teacher/MyStudents'));
const ChangePassword = lazyRetry(() => import('./pages/ChangePassword'));
const PasswordReset = lazyRetry(() => import('./pages/admin/PasswordReset'));

const Attendance = lazyRetry(() => import('./pages/teacher/Attendance'));
const HolidayManager = lazyRetry(() => import('./pages/admin/HolidayManager'));
const Timetable = lazyRetry(() => import('./pages/Timetable'));
const NoticeBoard = lazyRetry(() => import('./pages/admin/NoticeBoard'));
const NewsEventsManagement = lazyRetry(() => import('./pages/admin/NewsEventsManagement'));
const GalleryManagement = lazyRetry(() => import('./pages/admin/GalleryManagement'));
const CustomPages = lazyRetry(() => import('./pages/admin/CustomPages'));
const Homework = lazyRetry(() => import('./pages/Homework'));
const LearningResources = lazyRetry(() => import('./pages/LearningResources'));
const ParentManagement = lazyRetry(() => import('./pages/admin/ParentManagement'));
const StudentProfile = lazyRetry(() => import('./pages/student/StudentProfile'));
const ParentDashboard = lazyRetry(() => import('./pages/parent/ParentDashboard'));
const ParentAttendanceView = lazyRetry(() => import('./pages/parent/ParentAttendanceView'));

const ParentMessages = lazyRetry(() => import('./pages/parent/ParentMessages'));
const TeacherMessages = lazyRetry(() => import('./pages/teacher/TeacherMessages'));
const CBTManagement = lazyRetry(() => import('./pages/cbt/CBTManagement'));
const CBTPortal = lazyRetry(() => import('./pages/cbt/CBTPortal'));
const CBTQuestionBank = lazyRetry(() => import('./pages/cbt/CBTQuestionBank'));
const ArrivalScanner = lazyRetry(() => import('./pages/admin/ArrivalScanner'));
const StaffAttendanceReport = lazyRetry(() => import('./pages/admin/StaffAttendanceReport'));
const SuperAdminDashboard = lazyRetry(() => import('./pages/superadmin/SuperAdminDashboard'));
const LicenseManagement = lazyRetry(() => import('./pages/superadmin/LicenseManagement'));
const SalesLeads = lazyRetry(() => import('./pages/superadmin/Leads'));
const WebsiteSettings = lazyRetry(() => import('./pages/superadmin/WebsiteSettings'));
const GlobalNewsManagement = lazyRetry(() => import('./pages/superadmin/GlobalNewsManagement'));
const GlobalGalleryManagement = lazyRetry(() => import('./pages/superadmin/GlobalGalleryManagement'));
const QuranTracker = lazyRetry(() => import('./pages/teacher/QuranTracker'));
const QuranOverview = lazyRetry(() => import('./pages/quran/QuranOverview'));
const QuranDailySheet = lazyRetry(() => import('./pages/quran/QuranDailySheet'));
const QuranAttendance = lazyRetry(() => import('./pages/quran/QuranAttendance'));
const QuranNotices = lazyRetry(() => import('./pages/quran/QuranNotices'));
const QuranHalaqahs = lazyRetry(() => import('./pages/quran/QuranHalaqahs'));
const QuranFees = lazyRetry(() => import('./pages/quran/QuranFees'));
const QuranSubmissions = lazyRetry(() => import('./pages/quran/QuranSubmissions'));
const QuranWorkload = lazyRetry(() => import('./pages/quran/QuranWorkload'));
const QuranWeekly = lazyRetry(() => import('./pages/quran/QuranWeekly'));
const QuranAssessments = lazyRetry(() => import('./pages/quran/QuranAssessments'));
const QuranReportCard = lazyRetry(() => import('./pages/quran/QuranReportCard'));
const QuranCertificate = lazyRetry(() => import('./pages/quran/QuranCertificate'));
const QuranMushaf = lazyRetry(() => import('./pages/quran/QuranMushaf'));
const QuranLive = lazyRetry(() => import('./pages/quran/QuranLive'));
const QuranIjazah = lazyRetry(() => import('./pages/quran/QuranIjazah'));
const QuranIjazahPrint = lazyRetry(() => import('./pages/quran/QuranIjazahPrint'));
const QuranHomework = lazyRetry(() => import('./pages/quran/QuranHomework'));
const QuranDigest = lazyRetry(() => import('./pages/quran/QuranDigest'));
const QuranProgress = lazyRetry(() => import('./pages/student/QuranProgress'));
const ParentQuranView = lazyRetry(() => import('./pages/parent/ParentQuranView'));
const StudentHome = lazyRetry(() => import('./pages/student/StudentHome'));
const ParentHome = lazyRetry(() => import('./pages/parent/ParentHome'));
const ParentConduct = lazyRetry(() => import('./pages/parent/ParentConduct'));
const StaffCompliance = lazyRetry(() => import('./pages/hr/StaffCompliance'));
const Library = lazyRetry(() => import('./pages/admin/Library'));
const Transport = lazyRetry(() => import('./pages/admin/Transport'));
const Sickbay = lazyRetry(() => import('./pages/admin/Sickbay'));
const Inventory = lazyRetry(() => import('./pages/admin/Inventory'));
const Billing = lazyRetry(() => import('./pages/admin/Billing'));
const ExamConfig = lazyRetry(() => import('./pages/admin/ExamConfig'));
const DemoRedirect = lazyRetry(() => import('./pages/DemoRedirect'));
const ExamRepository = lazyRetry(() => import('./pages/admin/ExamRepository'));
const LessonWorkspace = lazyRetry(() => import('./pages/teacher/LessonWorkspace'));
const CurriculumManagement = lazyRetry(() => import('./pages/admin/CurriculumManagement'));
const StudentNotes = lazyRetry(() => import('./pages/student/StudentNotes'));


const TranscriptView = lazyRetry(() => import('./pages/admin/TranscriptView'));
const CertificateView = lazyRetry(() => import('./pages/admin/CertificateView'));
const TestimonialView = lazyRetry(() => import('./pages/admin/TestimonialView'));
const DocumentBranding = lazyRetry(() => import('./pages/admin/DocumentBranding'));
const CredentialRepository = lazyRetry(() => import('./pages/admin/CredentialRepository'));
const StaffAttendanceConfig = lazyRetry(() => import('./pages/admin/StaffAttendanceConfig'));
const BulkCertificateView = lazyRetry(() => import('./pages/admin/BulkCertificateView'));
const BulkTestimonialView = lazyRetry(() => import('./pages/admin/BulkTestimonialView'));
const HistoryBulkCertificateView = lazyRetry(() => import('./pages/admin/HistoryBulkCertificateView'));
const HistoryBulkTestimonialView = lazyRetry(() => import('./pages/admin/HistoryBulkTestimonialView'));
const DepartmentManagement = lazyRetry(() => import('./pages/admin/DepartmentManagement'));
const DepartmentMonitoring = lazyRetry(() => import('./pages/teacher/DepartmentMonitoring'));
const StaffHRDashboard = lazyRetry(() => import('./pages/hr/StaffHRDashboard'));
const HRAdminDashboard = lazyRetry(() => import('./pages/hr/HRAdminDashboard'));


const TranscriptVerification = lazyRetry(() => import('./pages/TranscriptVerification'));
const CertificateVerification = lazyRetry(() => import('./pages/CertificateVerification'));
const TestimonialVerification = lazyRetry(() => import('./pages/TestimonialVerification'));
const ReportVerification = lazyRetry(() => import('./pages/ReportVerification'));

// Global Loading Fallback
const LoadingFallback = () => (
  <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50">
    <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
    <p className="mt-4 text-gray-500 font-medium font-sans">Loading page assets...</p>
  </div>
);

// Route switch: admin/exam officer get the management page, students get the generator
function ExamCardSwitch() {
  // Access user role from localStorage token to decide which component
  try {
    const token = localStorage.getItem('token');
    if (token) {
      const payload = JSON.parse(atob(token.split('.')[1]));
      if (['admin', 'sub_admin', 'examination_officer', 'accountant'].includes(payload.role)) {
        return <ExamCardManagement />;
      }
    }
  } catch (e) { }
  return <ExamCardGenerator />;
}

import { PWAProvider } from './context/PWAContext';
import { BRAND } from './brand';
import useSchoolSettings from './hooks/useSchoolSettings';

// CRITICAL: RootHandler manages domain-level routing. 
// Do NOT remove settings?.schoolSlug check.
// - On custom domains (e.g. schoolName.com), it must load PublicSchoolLandingPage.
// - On the main platform domain (the platform domain), it must redirect to /login.
const PLATFORM_DOMAINS = BRAND.platformHosts;

const RootHandler = () => {
  const { settings, loading } = useSchoolSettings();
  if (loading) return <LoadingFallback />;
  
  const hostname = window.location.hostname;
  const isMainPlatform = hostname === 'localhost' || hostname === '127.0.0.1' || hostname.startsWith('192.168.') || PLATFORM_DOMAINS.includes(hostname);
  
  // Only show a school's custom landing page when on an actual school custom domain,
  // never when the user is on the main platform domain (the platform domain).
  if (settings?.schoolSlug && !isMainPlatform && settings.schoolId !== 'global-superadmin') {
    return <PublicSchoolLandingPage overrideSlug={settings.schoolSlug} />;
  }
  
  // Always redirect root to login page on the main platform
  return <Navigate to="/login" replace />;
};

function App() {
  return (
    <PWAProvider>
      <AuthProvider>
      <Toaster position="top-right" reverseOrder={false} />
      <ThemeController />
      <AppUpdateNotifier />
      <BrowserRouter>
        <Suspense fallback={<LoadingFallback />}>
          <Routes>
            {/* Public Routes */}
            <Route path="/login" element={<Login />} />
            <Route path="/news-events" element={<NewsEvents />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/privacy" element={<PrivacyPolicy />} />
            <Route path="/delete-account" element={<DeleteAccount />} />
            <Route path="/gallery" element={<Gallery />} />
            {/* Root: a school's own site on its custom domain, otherwise the sign-in page */}
            <Route path="/" element={<RootHandler />} />
            <Route path="/:schoolSlug" element={<PublicSchoolLandingPage />} />
            <Route path="/:schoolSlug/gallery" element={<Gallery />} />
            <Route path="/:schoolSlug/staff" element={<MeetOurStaff />} />
            <Route path="/:schoolSlug/higher-students" element={<MeetHigherStudents />} />
            <Route path="/:schoolSlug/admissions" element={<PublicAdmissions />} />
            <Route path="/:schoolSlug/contact" element={<PublicContact />} />
            <Route path="/:schoolSlug/page/:pageSlug" element={<PublicCustomPage />} />
            <Route path="/:schoolSlug/login" element={<Login />} />
            <Route path="/alumni" element={<AlumniPortal />} />
            <Route path="/alumni/directory" element={<AlumniDirectory />} />
            <Route path="/alumni/yearbook" element={<AlumniYearbook />} />
            <Route path="/alumni/yearbook/:year" element={<AlumniYearbook />} />
            <Route path="/alumni/login" element={<AlumniLogin />} />
            <Route path="/demo" element={<DemoRedirect />} />
            <Route path="/verify/transcript/:studentId" element={<TranscriptVerification />} />
            <Route path="/verify/certificate/:certificateNumber" element={<CertificateVerification />} />
            <Route path="/verify/testimonial/:testimonialNumber" element={<TestimonialVerification />} />
            <Route path="/verify/:type/:studentId/:targetId" element={<ReportVerification />} />
            <Route path="/superadmin" element={<Navigate to="/dashboard/superadmin" replace />} />

            {/* 404 Catch-all */}
            <Route path="*" element={<Navigate to="/" replace />} />

            {/* Protected School Landing Page - After Login */}
            <Route path="/school-home" element={
              <ProtectedRoute>
                <PostLoginHome />
              </ProtectedRoute>
            } />


            {/* Protected Routes - Personal Dashboards */}
            <Route path="/dashboard" element={
              <ProtectedRoute>
                <AppShell />
              </ProtectedRoute>
            }>
              <Route index element={<Dashboard />} />
              <Route path="students" element={<StudentList />} />
              <Route path="results" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'examination_officer']}>
                  <ResultManager />
                </ProtectedRoute>
              } />
              <Route path="results-management" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer']}>
                  <ResultManager />
                </ProtectedRoute>
              } />
              <Route path="report-card" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'parent', 'principal', 'examination_officer']}>
                  <ReportCard />
                </ProtectedRoute>
              } />
              <Route path="report-cards" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'parent', 'principal', 'examination_officer']}>
                  <ReportCard />
                </ProtectedRoute>
              } />
              <Route path="examinations" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer']}>
                  <ExamConfig />
                </ProtectedRoute>
              } />
              <Route path="cbt" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'examination_officer']}>
                  <CBTManagement />
                </ProtectedRoute>
              } />
              <Route path="notices" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin']}>
                  <NoticeBoard />
                </ProtectedRoute>
              } />
              <Route path="lesson-notes" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal']}>
                  <LessonWorkspace />
                </ProtectedRoute>
              } />
              <Route path="gallery" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer']}>
                  <GalleryManagement />
                </ProtectedRoute>
              } />
              <Route path="performance-trends" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'examination_officer']}>
                  <Analytics />
                </ProtectedRoute>
              } />
              <Route path="school-calendar" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer']}>
                  <HolidayManager />
                </ProtectedRoute>
              } />
              <Route path="academic-resources" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'student', 'principal']}>
                  <LearningResources />
                </ProtectedRoute>
              } />
              <Route path="parent-view" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'parent', 'principal']}>
                  <ParentDashboard />
                </ProtectedRoute>
              } />
              <Route path="analytics" element={<Analytics />} />
              <Route path="advanced-analytics" element={<AdvancedAnalytics />} />
              <Route path="class-analytics" element={<AdvancedAnalytics />} />
              <Route path="attendance-tracker" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer']}>
                  <AttendanceTracker />
                </ProtectedRoute>
              } />
              <Route path="exam-tracker" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer']}>
                  <ExamSubmissionTracker />
                </ProtectedRoute>
              } />

              {/* Teacher Routes */}
              <Route path="result-entry" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'examination_officer']}>
                  <ResultEntry />
                </ProtectedRoute>
              } />
              <Route path="attendance" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'examination_officer']}>
                  <Attendance />
                </ProtectedRoute>
              } />
              <Route path="timetable" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'student', 'parent', 'principal', 'examination_officer']}>
                  <Timetable />
                </ProtectedRoute>
              } />
              <Route path="homework" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'student', 'principal']}>
                  <Homework />
                </ProtectedRoute>
              } />
              <Route path="resources" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'student', 'principal']}>
                  <LearningResources />
                </ProtectedRoute>
              } />
              <Route path="bulk-result-upload" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'examination_officer']}>
                  <BulkResultUpload />
                </ProtectedRoute>
              } />
              <Route path="bulk-report-download" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'examination_officer']}>
                  <BulkReportDownload />
                </ProtectedRoute>
              } />
              <Route path="broadsheet" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'examination_officer']}>
                  <BroadsheetDownload />
                </ProtectedRoute>
              } />
              <Route path="cbt-management" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'examination_officer']}>
                  <CBTManagement />
                </ProtectedRoute>
              } />
              <Route path="cbt-bank" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'examination_officer']}>
                  <CBTQuestionBank />
                </ProtectedRoute>
              } />
              <Route path="gate-scan" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'teacher', 'examination_officer', 'attendance_admin']}>
                  <ArrivalScanner />
                </ProtectedRoute>
              } />
              <Route path="bulk-student-upload" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin']}>
                  <BulkStudentUpload />
                </ProtectedRoute>
              } />
              <Route path="bulk-staff-upload" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <BulkStaffUpload />
                </ProtectedRoute>
              } />
              <Route path="staff-attendance" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer', 'attendance_admin']}>
                  <StaffAttendanceReport />
                </ProtectedRoute>
              } />
              <Route path="attendance-rules" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'attendance_admin']}>
                  <StaffAttendanceConfig />
                </ProtectedRoute>
              } />
              <Route path="teacher/messages" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal']}>
                  <TeacherMessages />
                </ProtectedRoute>
              } />
              <Route path="quran-overview" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal']}>
                  <QuranOverview />
                </ProtectedRoute>
              } />
              <Route path="quran-daily" element={
                <ProtectedRoute roles={['admin', 'teacher']}>
                  <QuranDailySheet />
                </ProtectedRoute>
              } />
              <Route path="quran-attendance" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal']}>
                  <QuranAttendance />
                </ProtectedRoute>
              } />
              <Route path="quran-notices" element={
                <ProtectedRoute roles={['admin','sub_admin','principal','teacher','parent','student']}>
                  <QuranNotices />
                </ProtectedRoute>
              } />
              <Route path="quran-halaqahs" element={
                <ProtectedRoute roles={['admin','sub_admin','principal','teacher','parent','student']}>
                  <QuranHalaqahs />
                </ProtectedRoute>
              } />
              <Route path="quran-fees" element={
                <ProtectedRoute roles={['admin','principal','parent','student']}>
                  <QuranFees />
                </ProtectedRoute>
              } />
              <Route path="quran-workload" element={
                <ProtectedRoute roles={['admin','principal','sub_admin']}>
                  <QuranWorkload />
                </ProtectedRoute>
              } />
              <Route path="quran-weekly" element={
                <ProtectedRoute roles={['parent','student']}>
                  <QuranWeekly />
                </ProtectedRoute>
              } />
              <Route path="quran-submissions" element={
                <ProtectedRoute roles={['admin','teacher','parent','student']}>
                  <QuranSubmissions />
                </ProtectedRoute>
              } />
              <Route path="quran-assessments" element={
                <ProtectedRoute roles={['admin', 'teacher']}>
                  <QuranAssessments />
                </ProtectedRoute>
              } />
              <Route path="quran-homework" element={
                <ProtectedRoute roles={['admin', 'teacher']}>
                  <QuranHomework />
                </ProtectedRoute>
              } />
              <Route path="quran-digest" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal']}>
                  <QuranDigest />
                </ProtectedRoute>
              } />
              <Route path="quran-report" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal']}>
                  <QuranReportCard />
                </ProtectedRoute>
              } />
              <Route path="quran-live/:classId" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'student', 'parent']}>
                  <QuranLive />
                </ProtectedRoute>
              } />
              <Route path="quran-mushaf" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'student', 'parent']}>
                  <QuranMushaf />
                </ProtectedRoute>
              } />
              <Route path="quran-ijazah" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'student', 'parent']}>
                  <QuranIjazah />
                </ProtectedRoute>
              } />
              <Route path="quran-ijazah/:id" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'student', 'parent']}>
                  <QuranIjazahPrint />
                </ProtectedRoute>
              } />
              <Route path="quran-certificate/:id" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'student', 'parent']}>
                  <QuranCertificate />
                </ProtectedRoute>
              } />
              <Route path="quran-tracker" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal']}>
                  <QuranTracker />
                </ProtectedRoute>
              } />
              <Route path="academic-workspace" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal']}>
                  <LessonWorkspace />
                </ProtectedRoute>
              } />
              <Route path="exam-repository" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'examination_officer']}>
                  <ExamRepository />
                </ProtectedRoute>
              } />
              <Route path="curriculum-management" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal']}>
                  <CurriculumManagement />
                </ProtectedRoute>
              } />
              <Route path="hr-center" element={
                <ProtectedRoute>
                  <StaffHRDashboard />
                </ProtectedRoute>
              } />
              <Route path="library" element={
                <ProtectedRoute roles={['admin', 'principal', 'sub_admin', 'librarian']}>
                  <Library />
                </ProtectedRoute>
              } />
              <Route path="transport" element={
                <ProtectedRoute roles={['admin', 'principal']}>
                  <Transport />
                </ProtectedRoute>
              } />
              <Route path="sickbay" element={
                <ProtectedRoute roles={['admin', 'principal', 'sub_admin']}>
                  <Sickbay />
                </ProtectedRoute>
              } />
              <Route path="inventory" element={
                <ProtectedRoute roles={['admin', 'principal']}>
                  <Inventory />
                </ProtectedRoute>
              } />
              <Route path="staff-compliance" element={
                <ProtectedRoute roles={['admin', 'hr_admin', 'principal']}>
                  <StaffCompliance />
                </ProtectedRoute>
              } />
              <Route path="hr-admin" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'hr_admin', 'superadmin', 'principal']}>
                  <HRAdminDashboard />
                </ProtectedRoute>
              } />

              {/* Student Routes */}
              <Route path="term-report" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'student', 'teacher', 'parent', 'principal', 'examination_officer']}>
                  <TermReportCard />
                </ProtectedRoute>
              } />
              <Route path="cumulative-report" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'student', 'teacher', 'parent', 'principal', 'examination_officer']}>
                  <CumulativeReport />
                </ProtectedRoute>
              } />
              <Route path="progressive-report" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'student', 'teacher', 'parent', 'principal', 'examination_officer']}>
                  <ProgressiveReport />
                </ProtectedRoute>
              } />
              <Route path="exam-card" element={
                <ProtectedRoute roles={['student', 'admin', 'sub_admin', 'accountant', 'teacher', 'examination_officer']}>
                  <ExamCardSwitch />
                </ProtectedRoute>
              } />
              <Route path="student/quran" element={
                <ProtectedRoute roles={['student']}>
                  <StudentHome />
                </ProtectedRoute>
              } />
              <Route path="quran-progress" element={
                <ProtectedRoute roles={['student']}>
                  <QuranProgress />
                </ProtectedRoute>
              } />
              <Route path="id-cards" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'teacher', 'accountant', 'attendance_admin', 'examination_officer']}>
                  <IDCardGenerator />
                </ProtectedRoute>
              } />
              <Route path="document-branding" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer']}>
                  <DocumentBranding />
                </ProtectedRoute>
              } />
              <Route path="profile" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'examination_officer']}>
                  <TeacherProfile />
                </ProtectedRoute>
              } />
              <Route path="student/profile" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin', 'student', 'parent']}>
                  <StudentProfile />
                </ProtectedRoute>
              } />
              <Route path="my-class" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'examination_officer']}>
                  <MyClass />
                </ProtectedRoute>
              } />
              <Route path="early-warning" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'teacher']}>
                  <EarlyWarning />
                </ProtectedRoute>
              } />
              <Route path="conduct" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'teacher']}>
                  <ConductRecords />
                </ProtectedRoute>
              } />
              <Route path="my-students" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'examination_officer']}>
                  <MyStudents />
                </ProtectedRoute>
              } />
              <Route path="student/fees" element={
                <ProtectedRoute roles={['student', 'parent', 'principal']}>
                  <StudentFees />
                </ProtectedRoute>
              } />
              <Route path="student/fees/verify" element={
                <ProtectedRoute roles={['student']}>
                  <PaymentVerify />
                </ProtectedRoute>
              } />
              <Route path="student/notes" element={
                <ProtectedRoute roles={['student']}>
                  <StudentNotes />
                </ProtectedRoute>
              } />
              <Route path="cbt-portal" element={
                <ProtectedRoute roles={['student']}>
                  <CBTPortal />
                </ProtectedRoute>
              } />
              <Route path="alumni" element={
                <ProtectedRoute roles={['alumni', 'admin', 'sub_admin']}>
                  <AlumniDashboard />
                </ProtectedRoute>
              } />

              {/* Parent Routes */}
              <Route path="parent/attendance" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'parent', 'principal']}>
                  <ParentAttendanceView />
                </ProtectedRoute>
              } />
              <Route path="parent/messages" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'parent', 'principal']}>
                  <ParentMessages />
                </ProtectedRoute>
              } />
              <Route path="parent/conduct" element={
                <ProtectedRoute roles={['parent']}>
                  <ParentConduct />
                </ProtectedRoute>
              } />
              <Route path="parent/quran" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'parent', 'principal']}>
                  <ParentHome />
                </ProtectedRoute>
              } />
              <Route path="parent/quran/ledger" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'parent', 'principal']}>
                  <ParentQuranView />
                </ProtectedRoute>
              } />

              {/* Accountant Routes */}
              <Route path="fees" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'accountant', 'principal']}>
                  <FeeManagement />
                </ProtectedRoute>
              } />
              <Route path="fee-reminders" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'accountant', 'principal']}>
                  <FeeReminders />
                </ProtectedRoute>
              } />
              <Route path="fee-structure" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'accountant', 'principal']}>
                  <FeeStructureSetup />
                </ProtectedRoute>
              } />
              <Route path="quick-fee-setup" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'accountant', 'principal']}>
                  <QuickFeeSetup />
                </ProtectedRoute>
              } />
              <Route path="misc-fees" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'accountant', 'principal']}>
                  <MiscellaneousFees />
                </ProtectedRoute>
              } />
              <Route path="misc-fee-payments" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'accountant', 'principal']}>
                  <MiscFeePayments />
                </ProtectedRoute>
              } />

              {/* Admin Routes */}
              <Route path="users" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin']}>
                  <UserManagement />
                </ProtectedRoute>
              } />
              <Route path="directory-export" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin']}>
                  <DirectoryExport />
                </ProtectedRoute>
              } />
              <Route path="student-management" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin']}>
                  <StudentManagement />
                </ProtectedRoute>
              } />
              <Route path="credential-repository" element={
                <ProtectedRoute roles={['admin', 'principal']}>
                  <CredentialRepository />
                </ProtectedRoute>
              } />
              <Route path="promotions" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer']}>
                  <PromotionManager />
                </ProtectedRoute>
              } />
              <Route path="holidays" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer']}>
                  <HolidayManager />
                </ProtectedRoute>
              } />
              <Route path="promotion-history" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer']}>
                  <PromotionHistory />
                </ProtectedRoute>
              } />
              <Route path="benchmarking" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <BenchmarkingDashboard />
                </ProtectedRoute>
              } />
              <Route path="academic-setup" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin']}>
                  <AcademicSetup />
                </ProtectedRoute>
              } />
              <Route path="school-setup" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <SchoolSetupUpload />
                </ProtectedRoute>
              } />
              <Route path="result-publication" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer']}>
                  <ResultPublication />
                </ProtectedRoute>
              } />
              <Route path="class-management" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <ClassManagement />
                </ProtectedRoute>
              } />
              <Route path="period-setup" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <PeriodSetup />
                </ProtectedRoute>
              } />
              <Route path="subject-management" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <SubjectManagement />
                </ProtectedRoute>
              } />
              <Route path="teacher-assignments" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <TeacherAssignments />
                </ProtectedRoute>
              } />
              <Route path="teacher-availability" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <TeacherAvailability />
                </ProtectedRoute>
              } />
              <Route path="class-subjects" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <ClassSubjects />
                </ProtectedRoute>
              } />

              <Route path="manage-notices" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin']}>
                  <NoticeBoard />
                </ProtectedRoute>
              } />
              <Route path="section-overview" element={
                <ProtectedRoute roles={['admin', 'principal']}>
                  <SectionOverview />
                </ProtectedRoute>
              } />
              <Route path="audit-log" element={
                <ProtectedRoute roles={['admin', 'principal']}>
                  <AuditLog />
                </ProtectedRoute>
              } />
              <Route path="manage-parents" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin']}>
                  <ParentManagement />
                </ProtectedRoute>
              } />
              <Route path="alumni-management" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer']}>
                  <AlumniManagement />
                </ProtectedRoute>
              } />
              <Route path="transcript/:studentId" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <TranscriptView />
                </ProtectedRoute>
              } />
              <Route path="certificate/:studentId" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <CertificateView />
                </ProtectedRoute>
              } />
              <Route path="testimonial/:studentId" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <TestimonialView />
                </ProtectedRoute>
              } />
              <Route path="bulk-certificates/:year" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <BulkCertificateView />
                </ProtectedRoute>
              } />
              <Route path="bulk-testimonials/:year" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <BulkTestimonialView />
                </ProtectedRoute>
              } />
              <Route path="history-bulk-certificates/:classId/:sessionId" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <HistoryBulkCertificateView />
                </ProtectedRoute>
              } />
              <Route path="history-bulk-testimonials/:classId/:sessionId" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <HistoryBulkTestimonialView />
                </ProtectedRoute>
              } />
              <Route path="performance" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer']}>
                  <SchoolPerformance />
                </ProtectedRoute>
              } />
              <Route path="performance/class/:classId" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer', 'teacher']}>
                  <ClassPerformance />
                </ProtectedRoute>
              } />
              <Route path="performance/student/:studentId" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer', 'teacher', 'student', 'parent']}>
                  <StudentPerformance />
                </ProtectedRoute>
              } />
              <Route path="advanced-analytics" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'teacher', 'principal', 'examination_officer']}>
                  <AdvancedAnalytics />
                </ProtectedRoute>
              } />
              <Route path="settings" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <Settings />
                </ProtectedRoute>
              } />
              <Route path="admissions" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <AdmissionsManagement />
                </ProtectedRoute>
              } />
              <Route path="billing" element={
                <ProtectedRoute roles={['admin']}>
                  <Billing />
                </ProtectedRoute>
              } />
              <Route path="system-settings" element={
                <ProtectedRoute roles={['admin']}>
                  <SystemSettings />
                </ProtectedRoute>
              } />
              <Route path="news-events-management" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer']}>
                  <NewsEventsManagement />
                </ProtectedRoute>
              } />
              <Route path="gallery-management" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer']}>
                  <GalleryManagement />
                </ProtectedRoute>
              } />
              <Route path="custom-pages" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <CustomPages />
                </ProtectedRoute>
              } />
              <Route path="password-reset" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <PasswordReset />
                </ProtectedRoute>
              } />
              <Route path="exam-config" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal', 'examination_officer']}>
                  <ExamConfig />
                </ProtectedRoute>
              } />
              <Route path="departments" element={
                <ProtectedRoute roles={['admin', 'sub_admin', 'principal']}>
                  <Suspense fallback={<LoadingFallback />}>
                    <DepartmentManagement />
                  </Suspense>
                </ProtectedRoute>
              } />
              <Route path="department-monitoring" element={
                <ProtectedRoute>
                  <Suspense fallback={<LoadingFallback />}>
                    <DepartmentMonitoring />
                  </Suspense>
                </ProtectedRoute>
              } />


              <Route path="superadmin" element={
                <ProtectedRoute roles={['superadmin']}>
                  <SuperAdminDashboard />
                </ProtectedRoute>
              } />

              <Route path="sales-leads" element={
                <ProtectedRoute roles={['superadmin']}>
                  <SalesLeads />
                </ProtectedRoute>
              } />

              <Route path="license-management" element={
                <ProtectedRoute roles={['superadmin']}>
                  <LicenseManagement />
                </ProtectedRoute>
              } />

              <Route path="website-settings" element={
                <ProtectedRoute roles={['superadmin']}>
                  <WebsiteSettings />
                </ProtectedRoute>
              } />

              <Route path="global-news" element={
                <ProtectedRoute roles={['superadmin']}>
                  <GlobalNewsManagement />
                </ProtectedRoute>
              } />

              <Route path="global-gallery" element={
                <ProtectedRoute roles={['superadmin']}>
                  <GlobalGalleryManagement />
                </ProtectedRoute>
              } />

              {/* Common Routes - All authenticated users */}
              <Route path="change-password" element={<ChangePassword />} />
            </Route>
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider >
    </PWAProvider>
  );
}

export default App;
