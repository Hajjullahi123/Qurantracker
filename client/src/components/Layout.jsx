import React, { useState, useEffect } from 'react';
import useAppBadge from '../hooks/useAppBadge';
import { Link, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { FiMenu, FiX, FiLogOut, FiSearch, FiDownload } from 'react-icons/fi';
import NotificationBell from './NotificationBell';
import CommandPalette from './CommandPalette';
import { useAuth } from '../context/AuthContext';
import { api } from '../api';
import { API_BASE_URL } from '../config';
import toast from 'react-hot-toast';
import { useSchoolSettings } from '../hooks/useSchoolSettings';
import DemoTour from './DemoTour';
import CollapsibleMenu from './CollapsibleMenu';
import { usePWA } from '../context/PWAContext';
import PWAInstallButton from './PWAInstallButton';
import { tidyMenu } from '../utils/menuTidy';
import { isQuranOnlyUser, quranOnlyPathAllowed, quranHomeFor } from '../utils/quranOnly';

const Layout = () => {
  const { user, logout, isImpersonating, returnToAdmin } = useAuth();
  const { isInstallable, installApp, isInstalled } = usePWA();
  const isDemo = user?.username === 'demo_admin';
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [hasQuranAccess, setHasQuranAccess] = useState(user?.hasQuranAccess || false);
  const [isFormMasterDynamic, setIsFormMasterDynamic] = useState(user?.isFormMaster || false);
  const [unreadCount, setUnreadCount] = useState(user?.unreadMessageCount || 0);
  const [pendingResets, setPendingResets] = useState(0);
  const [conductUnread, setConductUnread] = useState(0);
  // Sub-admins: the sections this person is limited to (null until loaded)
  const [scopeSections, setScopeSections] = useState(null);
  useEffect(() => {
    if (user?.role !== 'sub_admin') return undefined;
    let off = false;
    api.get('/api/sections')
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!off && Array.isArray(d)) setScopeSections(d.map(s => s.name)); })
      .catch(() => {});
    return () => { off = true; };
  }, [user?.id, user?.role]);

  const userId = user?.id;
  const userRole = user?.role;
  const studentClassId = user?.student?.classId;

  // Update local state when user object changes (e.g. after fresh /me fetch)
  useEffect(() => {
    if (user) {
      setHasQuranAccess(user.hasQuranAccess || false);
      setIsFormMasterDynamic(user.isFormMaster || false);
      setUnreadCount(user.unreadMessageCount || 0);
    }
  }, [user]);

  // Admin and principal: how many people are waiting for a password reset
  useEffect(() => {
    if (!user?.id || !['admin', 'principal'].includes(user.role)) return undefined;
    let isMounted = true;
    const fetchPendingResets = async () => {
      try {
        const response = await api.get('/api/auth/password-reset-requests');
        if (response.ok && isMounted) {
          const list = await response.json();
          setPendingResets(Array.isArray(list) ? list.length : 0);
        }
      } catch (error) { /* the badge is optional */ }
    };
    fetchPendingResets();
    const timer = setInterval(fetchPendingResets, 300000);
    return () => { isMounted = false; clearInterval(timer); };
  }, [user?.id, user?.role]);

  // Handle polling for dynamic updates (like unread messages) if necessary
  useEffect(() => {
    let isMounted = true;
    let interval;

    // Fetch unread messages count periodically
    const fetchUnreadCount = async () => {
      try {
        const response = await api.get('/api/messages/unread-count');
        if (response.ok && isMounted) {
          const data = await response.json();
          setUnreadCount(data.count);
        }
      } catch (error) {
        console.error('Error fetching unread count:', error);
      }
    };

    const onVisible = () => { if (document.visibilityState === 'visible') fetchUnreadCount(); };

    if (user?.id && !isQuranOnlyUser(user)) {
      // Secondary role detection for polling
      const hasParentProfile = !!(user?.role === 'parent' || user?.parent);
      const hasTeacherProfile = !!(user?.role === 'teacher' || user?.teacher);

      // Only poll for new messages for relevant roles
      if (hasParentProfile || hasTeacherProfile) {
        // Check now, then every 2 minutes, and whenever the app comes back to the screen
        fetchUnreadCount();
        interval = setInterval(fetchUnreadCount, 120000);
        document.addEventListener('visibilitychange', onVisible);
      }
    }

    return () => {
      isMounted = false;
      if (interval) clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, userRole, studentClassId]);

  // Parents: conduct notices the school has shared and they have not read yet
  useEffect(() => {
    if (!userId || userRole !== 'parent' || user?.quranOnly) return undefined;
    let alive = true;
    const load = async () => {
      try {
        const res = await api.get('/api/parent-conduct/unread-count');
        if (res.ok && alive) setConductUnread((await res.json()).count || 0);
      } catch { /* the badge is optional */ }
    };
    load();
    const timer = setInterval(load, 120000);
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    window.addEventListener('conduct-seen', load);
    document.addEventListener('visibilitychange', onVisible);
    return () => { alive = false; clearInterval(timer); window.removeEventListener('conduct-seen', load); document.removeEventListener('visibilitychange', onVisible); };
  }, [userId, userRole]);

  // Anything waiting for this person: unread messages, plus conduct notices for parents
  const alertTotal = (unreadCount || 0) + (userRole === 'parent' ? (conductUnread || 0) : 0);
  const hasAlert = alertTotal > 0;
  useAppBadge(hasAlert ? alertTotal : 0);

  const handleSignOut = async () => {
    const result = await logout();
    const slug = result?.schoolSlug;
    navigate(slug ? `/${slug}/login` : '/login');
  };

  const handleDashboardExit = () => {
    // The platform administrator has no school home page: leaving means signing out, back to the main login
    if (user?.role === 'superadmin') { handleSignOut(); return; }
    // Navigate to school home instead of logging out
    const slug = user?.schoolSlug || user?.school?.slug || localStorage.getItem('schoolSlug');
    if (slug && slug !== 'undefined' && slug !== 'null' && slug !== '') {
      navigate('/school-home');
    } else {
      navigate('/school-home');
    }
  };

  // Permission key mapping for sub_admin sidebar filtering
  const PERMISSION_PATH_MAP = {
    '/dashboard/student-management': 'students',
    '/students': 'students',
    '/dashboard/users': 'users',
    '/users': 'users',
    '/dashboard/class-management': 'classes',
    '/classes': 'classes',
    '/dashboard/subject-management': 'subjects',
    '/subjects': 'subjects',
    '/dashboard/teacher-assignments': 'teacher_assignment',
    '/teacher-assignment': 'teacher_assignment',
    '/dashboard/result-entry': 'results',
    '/dashboard/results': 'results_management',
    '/dashboard/result-publication': 'results_management',
    '/results': 'results_management',
    '/dashboard/report-card': 'report_cards',
    '/dashboard/report-cards': 'report_cards',
    '/report-cards': 'report_cards',
    '/dashboard/term-report': 'report_cards',
    '/dashboard/cumulative-report': 'report_cards',
    '/dashboard/progressive-report': 'report_cards',
    '/dashboard/examinations': 'examinations',
    '/examinations': 'examinations',
    '/dashboard/exam-config': 'examinations',
    '/dashboard/exam-tracker': 'examinations',
    '/dashboard/results-management': 'results_management',
    '/results-management': 'results_management',
    '/dashboard/broadsheet': 'results_management',
    '/dashboard/compiled-broadsheet': 'results_management',
    '/dashboard/attendance': 'attendance',
    '/attendance': 'attendance',
    '/dashboard/attendance-tracker': 'attendance',
    '/dashboard/attendance-rules': 'attendance',
    '/dashboard/gate-scan': 'attendance',
    '/dashboard/staff-attendance': 'attendance',
    '/dashboard/fees': 'fees',
    '/fees': 'fees',
    '/dashboard/lesson-notes': 'lesson_plans',
    '/dashboard/academic-workspace': 'lesson_plans',
    '/dashboard/lesson-workspace': 'lesson_plans',
    '/dashboard/curriculum': 'lesson_plans',
    '/dashboard/curriculum-management': 'lesson_plans',
    '/dashboard/resources': 'resources',
    '/dashboard/academic-resources': 'resources',
    '/dashboard/cbt': 'cbt',
    '/dashboard/cbt-management': 'cbt',
    '/dashboard/cbt-bank': 'cbt',
    '/dashboard/question-bank': 'cbt',
    '/dashboard/homework': 'homework',
    '/dashboard/certificates': 'certificates',
    '/dashboard/testimonials': 'testimonials',
    '/dashboard/gallery': 'gallery',
    '/dashboard/gallery-management': 'gallery',
    '/dashboard/timetable': 'timetable',
    '/dashboard/period-setup': 'timetable',
    '/dashboard/teacher-availability': 'timetable',
    '/dashboard/hr-admin': 'hr',
    '/dashboard/hr-center': 'hr',
    '/dashboard/hr': 'hr',
    '/dashboard/payroll': 'hr',
    '/dashboard/manage-notices': 'notices',
    '/dashboard/notices': 'notices',
    '/dashboard/promotions': 'promotions',
    '/dashboard/promotion-history': 'promotions',
    '/dashboard/analytics': 'analytics',
    '/dashboard/performance': 'analytics',
    '/dashboard/advanced-analytics': 'analytics',
    '/dashboard/performance-trends': 'analytics',
    '/dashboard/class-analytics': 'analytics',
    '/dashboard/id-cards': 'id_cards',
    '/dashboard/settings': 'settings',
    '/dashboard/academic-setup': 'settings',
    '/dashboard/school-setup': 'settings',
    '/dashboard/school-calendar': 'calendar',
    '/dashboard/holidays': 'calendar',
    '/school-calendar': 'calendar',
    '/dashboard/admissions': 'admissions',
    '/dashboard/manage-parents': 'students',
    '/dashboard/credential-repository': 'users',
    '/dashboard/directory-export': 'users',
    '/dashboard/password-reset': 'users',
    '/dashboard/alumni-management': 'users',
    '/dashboard/news-events': 'notices',
    '/dashboard/news-events-management': 'notices',
    '/dashboard/custom-pages': 'notices',
    '/dashboard/webpages': 'notices',
    '/dashboard/document-branding': 'settings',
    '/dashboard/departments': 'departments',
    '/dashboard/exam-repository': 'examinations',
    '/dashboard/quran-progress': 'students'
  };

  // Check if a sub_admin has permission for a given path
  const hasSubAdminPermission = (path) => {
    if (user?.role !== 'sub_admin') return true;
    if (!user.permissions || user.permissions.length === 0) return true; // empty = full access (backward compat)
    const permKey = PERMISSION_PATH_MAP[path];
    if (!permKey) return true; // paths not in the map are always accessible (dashboard, profile, notifications, messages, etc.)
    return user.permissions.includes(permKey);
  };

  let menuItems = [];
  const isFormMaster = (['teacher', 'principal'].includes(user?.role) && user?.classesAsTeacher && user.classesAsTeacher.length > 0) || isFormMasterDynamic || user?.isFormMaster || (user?.role === 'examination_officer' && user?.unassignedClasses?.length > 0);


  // Logic-based Dashboard Link
  if (user?.role === 'superadmin') {
    menuItems.push(
      {
        path: '/dashboard/superadmin',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
          </svg>
        ),
        label: 'System Overview'
      },
      {
        path: '/dashboard/superadmin#schools',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
          </svg>
        ),
        label: 'School Management'
      },
      {
        path: '/dashboard/superadmin#platform',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924-1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        ),
        label: 'Platform Control'
      },
      {
        path: '/dashboard/superadmin#audits',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
        ),
        label: 'Global Activity Logs'
      },
      {
        path: '/dashboard/superadmin#academic',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
          </svg>
        ),
        label: 'Platform Intel'
      },
      {
        path: '/dashboard/sales-leads',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l9 6 9-6M5 6h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2z" />
          </svg>
        ),
        label: 'Sales Leads'
      },
      {
        path: '/dashboard/id-cards',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
          </svg>
        ),
        label: 'My ID Card'
      },
      {
        type: 'group',
        label: 'Website Management',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" />
          </svg>
        ),
        items: [
          {
            path: '/dashboard/website-settings',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924-1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              </svg>
            ),
            label: 'Website Settings'
          },
          {
            path: '/dashboard/global-news',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
              </svg>
            ),
            label: 'Global News & Events'
          },
          {
            path: '/dashboard/global-gallery',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
            ),
            label: 'Global Gallery'
          }
        ]
      }
    );
  } else if (user?.role === 'alumni') {
    menuItems.push({
      path: '/dashboard/alumni',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
        </svg>
      ),
      label: 'Alumni Dashboard'
    });
  } else {
    menuItems.push({
      path: '/dashboard',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
        </svg>
      ),
      label: 'Dashboard'
    });
  }

  // Everyone (except superadmin and alumni) gets My Profile right after Dashboard
  if (user?.role !== 'superadmin' && user?.role !== 'alumni') {
    menuItems.push({
      path: '/dashboard/profile',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
        </svg>
      ),
      label: 'My Profile'
    });
  }


  // HOD Monitoring Override
  if (user?.departmentAsHead) {
    menuItems.push({
      type: 'group',
      label: 'Department Oversight',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
        </svg>
      ),
      items: [
        {
          path: '/dashboard/department-monitoring',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
            </svg>
          ),
          label: 'HOD Oversight Hub'
        }
      ]
    });
  }



  // Academic Setup Group
  if (user?.role === 'admin' || user?.role === 'sub_admin' || user?.role === 'principal' || user?.role === 'examination_officer' || user?.role === 'attendance_admin') {
    // Academic Setup Group - NOT for examination officer or attendance admin
    if (user?.role !== 'examination_officer' && user?.role !== 'attendance_admin') {
      menuItems.push({
        type: 'group',
        label: 'Academic Setup',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
          </svg>
        ),
        items: [
          {
            path: '/dashboard/academic-setup',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
            ),
            label: 'Overview (Sessions & Terms)'
          },
          {
            path: '/dashboard/school-setup',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
              </svg>
            ),
            label: 'School Setup Wizard'
          },
          {
            path: '/dashboard/class-management',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
              </svg>
            ),
            label: 'Class Management'
          },
          {
            path: '/dashboard/subject-management',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
              </svg>
            ),
            label: 'Subject Management'
          },
          {
            path: '/dashboard/class-subjects',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
              </svg>
            ),
            label: 'Class-Subject Assignment'
          },
          {
            path: '/dashboard/teacher-assignments',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
              </svg>
            ),
            label: 'Teacher Assignments'
          },
          {
            path: '/dashboard/exam-config',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924-1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            ),
            label: 'Exam & Early Years Setup'
          },
          {
            path: '/dashboard/exam-tracker',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            ),
            label: 'CA Submission Tracker'
          },
          {
            path: '/dashboard/attendance-tracker',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
              </svg>
            ),
            label: 'Attendance Tracker'
          },
          {
            path: '/dashboard/holidays',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
            ),
            label: 'Holiday Calendar'
          }
        ].filter(item => {
          if (item.path === '/dashboard/school-setup' && !['admin', 'principal'].includes(user?.role)) {
            return false;
          }
          if (['examination_officer', 'attendance_admin'].includes(user?.role)) {
            return false;
          }
          return true;
        })
      });
    } // end: not examination_officer (Academic Setup)




    // User Management Group - NOT for examination officer or attendance admin
    if (user?.role !== 'examination_officer' && user?.role !== 'attendance_admin') {
      menuItems.push({
        type: 'group',
        label: 'User Management',
        badge: pendingResets > 0 ? pendingResets : null,
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
          </svg>
        ),
        items: [
          {
            path: '/dashboard/users',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
              </svg>
            ),
            label: 'All Users'
          },
          {
            path: '/dashboard/student-management',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
            ),
            label: 'Students'
          },
          {
            path: '/dashboard/conduct',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
            ),
            label: 'Discipline & Welfare'
          },
          {
            path: '/dashboard/manage-parents',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
            ),
            label: 'Parents'
          },
          {
            path: '/dashboard/users?role=teacher',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
              </svg>
            ),
            label: 'Teachers'
          },
          {
            path: '/dashboard/users?role=staff',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            ),
            label: 'Admin Staff'
          },
          {
            path: '/dashboard/credential-repository',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
              </svg>
            ),
            label: 'Credential Repository'
          },
          {
            path: '/dashboard/directory-export',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4-4m0 0L8 8m4-4v12" />
              </svg>
            ),
            label: 'Directory Export'
          },
          {
            path: '/dashboard/password-reset',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            ),
            label: 'Password Reset',
            badge: pendingResets > 0 ? pendingResets : null
          },
          {
            path: '/dashboard/alumni-management',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l9-5-9-5-9 5 9 5z" />
              </svg>
            ),
            label: 'Alumni Management'
          }
        ]
      });
      
      // Admissions Management (Moved out of User Management)
      menuItems.push({
        path: '/dashboard/admissions',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
        ),
        label: 'Admissions Management'
      });
    } // end: not examination_officer

    // (Moved to after Timetable & Scheduling)


    // Exam Tracker and Result Entry as standalone items for examination officer
    if (user?.role === 'examination_officer') {
      menuItems.push({
        path: '/dashboard/exam-tracker',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        ),
        label: 'CA Submission Tracker'
      });
      menuItems.push({
        path: '/dashboard/result-entry',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
          </svg>
        ),
        label: 'Global Result Entry'
      });
    }
  }


  // --- STAFF SELF-SERVICE (HR HUB) ---
  const hrHubItem = {
    path: '/dashboard/hr-center',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
    label: 'HR Hub'
  };

  if (user?.role === 'teacher' || user?.teacher || user?.role === 'principal' || isFormMaster) {
    const teacherItems = [];

    // Profile moved to the top of the sidebar

    // Form Master specific items
    if (isFormMaster) {
      teacherItems.push({
        path: '/dashboard/my-class',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
          </svg>
        ),
        label: 'My Class'
      });
      teacherItems.push({
        path: '/dashboard/performance/class/mine',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
          </svg>
        ),
        label: 'Class Performance'
      });
      teacherItems.push({
        path: '/dashboard/my-students',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
          </svg>
        ),
        label: 'My Students'
      });
      teacherItems.push({
        path: '/dashboard/attendance',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h.01M16 12h.01M8 12h.01M8 16h.01M16 16h.01" />
          </svg>
        ),
        label: 'Class Attendance'
      });
      teacherItems.push({
        path: '/dashboard/teacher/messages',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
          </svg>
        ),
        label: 'Parent Messaging',
        badge: unreadCount > 0 ? unreadCount : null
      });
    }

    teacherItems.push({
      type: 'group',
      label: 'Student Support',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
        </svg>
      ),
      items: [
        {
          path: '/dashboard/early-warning',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          ),
          label: 'Students to Watch'
        },
        {
          path: '/dashboard/conduct',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
            </svg>
          ),
          label: 'Discipline & Welfare'
        }
      ]
    });

    teacherItems.push({
      path: '/dashboard/result-entry',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
        </svg>
      ),
      label: 'Result Entry'
    });

    teacherItems.push({
      type: 'group',
      label: 'Curriculum & Content',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
        </svg>
      ),
      items: [
        {
          path: '/dashboard/homework',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
            </svg>
          ),
          label: 'Assignments'
        },
        {
          path: '/dashboard/resources',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
            </svg>
          ),
          label: 'E-Learning'
        },
        {
          path: '/dashboard/academic-workspace',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
            </svg>
          ),
          label: 'Lesson Workspace'
        },
        {
          path: '/dashboard/exam-repository',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
          ),
          label: 'Exam Repository'
        }
      ]
    });

    teacherItems.push({
      type: 'group',
      label: 'CBT & Exams',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
        </svg>
      ),
      items: [
        {
          path: '/dashboard/cbt-management',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
          ),
          label: 'CBT / Exams'
        },
        {
          path: '/dashboard/cbt-bank',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4" />
            </svg>
          ),
          label: 'Question Bank'
        }
      ]
    });

    teacherItems.push({
      path: '/dashboard/bulk-result-upload',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4-4m0 0L8 8m4-4v12" />
        </svg>
      ),
      label: 'Bulk Result Upload'
    });
    teacherItems.push({
      type: 'group',
      label: 'Academic Reports',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      ),
      items: [
        {
          path: '/dashboard/term-report',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
          ),
          label: 'Term Report'
        },
        {
          path: '/dashboard/cumulative-report',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
          ),
          label: 'Cumulative Report'
        },
        {
          path: '/dashboard/progressive-report',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z" />
            </svg>
          ),
          label: 'Progressive Report'
        },
        {
          path: '/dashboard/bulk-report-download',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
          ),
          label: 'Bulk Report Download'
        },
        {
          path: '/dashboard/broadsheet',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
          ),
          label: 'Compiled Broadsheet'
        }
      ]
    });




    // Only show Quran Tracker for teachers who have Quran access
    if (hasQuranAccess) {
      teacherItems.push({
        path: '/dashboard/quran-tracker',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
          </svg>
        ),
        label: "Qur'an Tracker"
      });
    }

    if (user?.role !== 'examination_officer') {
      teacherItems.push(hrHubItem);
    }

    if (user?.role === 'teacher') {
      menuItems.push(...teacherItems);
    } else {
      menuItems.push({
        type: 'group',
        label: 'Teacher Dashboard',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l9-5-9-5-9 5 9 5z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
          </svg>
        ),
        items: teacherItems
      });
    }
  }

  // Add Accountant items
  if (user?.role === 'accountant') {
    menuItems.push({
      path: '/dashboard/fees',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
      label: 'Fee Management'
    });
    menuItems.push({
      path: '/dashboard/fee-reminders',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
        </svg>
      ),
      label: 'Fee Reminders'
    });
    menuItems.push({
      path: '/dashboard/fee-structure',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
      label: 'Fee Structure'
    });
    menuItems.push({
      path: '/dashboard/misc-fees',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
        </svg>
      ),
      label: 'Miscellaneous Fees'
    });
    menuItems.push({
      path: '/dashboard/misc-fee-payments',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2z" />
        </svg>
      ),
      label: 'Misc Fee Payments'
    });
    menuItems.push(hrHubItem);
  }

  // Add Staff HR access if they don't have it via other groups
  const staffRoles = ['hr_admin', 'staff', 'examination_officer', 'attendance_admin', 'registrar', 'librarian'];
  if (staffRoles.includes(user?.role) && user?.role !== 'teacher' && user?.role !== 'accountant') {
     // Check if hrHubItem is already added
     const hasHrHub = menuItems.some(item => item.path === '/dashboard/hr-center' || (item.items && item.items.some(sub => sub.path === '/dashboard/hr-center')));
     if (!hasHrHub) {
        menuItems.push(hrHubItem);
     }
  }

  if (user?.role === 'librarian') {
    menuItems.push({
      path: '/dashboard/library',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.247 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
        </svg>
      ),
      label: 'Library'
    });
  }

  // The HR administrator manages payroll and staff files; the admin-only block below never reaches this role
  if (user?.role === 'hr_admin') {
    const hrIcon = (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
      </svg>
    );
    menuItems.push({ path: '/dashboard/hr-admin', icon: hrIcon, label: 'Payroll & Personnel' });
    menuItems.push({ path: '/dashboard/staff-compliance', icon: hrIcon, label: 'Staff Compliance' });
  }

  // Add Student items
  if (user?.role === 'student') {
    menuItems.push({
      path: '/dashboard/student/profile',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
        </svg>
      ),
      label: 'My Profile'
    });
    menuItems.push({
      path: '/dashboard/analytics',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
        </svg>
      ),
      label: 'Performance Analytics'
    });
    menuItems.push({
      path: '/dashboard/student/fees',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
        </svg>
      ),
      label: 'My Fees'
    });
    menuItems.push({
      path: '/dashboard/cbt-portal',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
        </svg>
      ),
      label: 'Online Exams'
    });
    menuItems.push({
      path: '/dashboard/homework',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
        </svg>
      ),
      label: 'Assignments'
    });
    menuItems.push({
      path: '/dashboard/student/notes',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
        </svg>
      ),
      label: 'Lesson Notes'
    });
    menuItems.push({
      path: '/dashboard/resources',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
        </svg>
      ),
      label: 'E-Learning'
    });

    // Only show Quran Progress for students whose class has Quran subject
    if (hasQuranAccess) {
      menuItems.push({
        path: '/dashboard/quran-progress',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
          </svg>
        ),
        label: 'Qur\'an Progress'
      });
    }
  }

  // Add Parent items
  if (user?.role === 'parent' || user?.parent) {
    const parentItems = [
      {
        path: '/dashboard/parent-view?view=parent',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
          </svg>
        ),
        label: 'Parent Overview'
      },
      {
        path: '/dashboard/parent/attendance?view=parent',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
          </svg>
        ),
        label: 'Ward Attendance'
      },
      {
        path: '/dashboard/term-report?view=parent',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
        ),
        label: 'Ward Results'
      },
      {
        path: '/dashboard/parent/messages?view=parent',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
          </svg>
        ),
        label: 'Ward Messages',
        badge: unreadCount > 0 ? unreadCount : null
      },
      ...(user?.role === 'parent' ? [{
        path: '/dashboard/parent/conduct?view=parent',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
          </svg>
        ),
        label: 'Ward Conduct',
        badge: conductUnread > 0 ? conductUnread : null
      }] : []),
      {
        path: '/dashboard/parent/quran?view=parent',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.247 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
          </svg>
        ),
        label: 'Ward Qur\'an Progress'
      }
    ];

    // The Qur'an entry is hidden when the platform owner has switched the module off for this school
    const visibleParentItems = user?.quranModule === false
      ? parentItems.filter(i => !String(i.path || '').includes('/parent/quran'))
      : parentItems;

    if (user?.role === 'parent') {
      menuItems.push(...visibleParentItems);
    } else {
      menuItems.push({
        type: 'group',
        label: 'Parent Dashboard',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
          </svg>
        ),
        items: visibleParentItems
      });
    }
  }

  // Add Admin-only items
  // Add Admin/Principal/ExamOfficer/AttendanceAdmin items
  // Add Admin/Principal/ExamOfficer/AttendanceAdmin/SubAdmin items
  if (user?.role === 'admin' || user?.role === 'sub_admin' || user?.role === 'principal' || user?.role === 'examination_officer' || user?.role === 'attendance_admin') {

    // Fee Management Group - ADMIN ONLY
    if (user?.role === 'admin') {
      menuItems.push({
        type: 'group',
        label: 'Fee Management',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        ),
        items: [
          {
            path: '/dashboard/fees',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
            ),
            label: 'Fee Records'
          },
          {
            path: '/dashboard/fee-structure',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
              </svg>
            ),
            label: 'Fee Structure'
          },
          {
            path: '/dashboard/quick-fee-setup',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
            ),
            label: 'Quick Fee Setup'
          },
          {
            path: '/dashboard/fee-reminders',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
              </svg>
            ),
            label: 'Fee Reminders'
          },
          {
            path: '/dashboard/misc-fees',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
            ),
            label: 'Miscellaneous Fees'
          },
          {
            path: '/dashboard/misc-fee-payments',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2z" />
              </svg>
            ),
            label: 'Misc Fee Payments'
          }
        ]
      });
    }

    if (true) { // Allow all admin-level roles to see items in this group
      menuItems.push({
        type: 'group',
        label: 'Academic Management',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
          </svg>
        ),
        items: [
          {
            path: '/dashboard/exam-config',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924-1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            ),
            label: 'Exam & Early Years Setup'
          },
          {
            path: '/dashboard/exam-repository',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            ),
            label: 'Exam Repository'
          },
          {
            path: '/dashboard/academic-workspace',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
              </svg>
            ),
            label: 'Lesson Workspace'
          },
          {
            path: '/dashboard/curriculum-management',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
              </svg>
            ),
            label: 'Curriculum (Syllabus)'
          },
          {
            path: '/dashboard/document-branding',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
              </svg>
            ),
            label: 'Document Branding'
          },
          {
            path: '/dashboard/broadsheet',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
              </svg>
            ),
            label: 'Compiled Broadsheet'
          }
        ]
      });
    }

    // Leadership & Department Oversight (Moved after Academic Management)
    if (user?.role === 'admin' || user?.role === 'principal') {
      menuItems.push({
        type: 'group',
        label: 'Departments & HODs',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
          </svg>
        ),
        items: [
          {
            path: '/dashboard/departments',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
              </svg>
            ),
            label: 'Academic Departments'
          },
          {
            path: '/dashboard/benchmarking',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
              </svg>
            ),
            label: 'Strategic Benchmarking'
          }
        ]
      });
    }

    // Timetable & Scheduling Group - NOT for examination officer or attendance admin
    if (true) { // Allow all admin-level roles to see items in this group
      menuItems.push({
        type: 'group',
        label: 'Timetable & Scheduling',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        ),
        items: [
          {
            path: '/dashboard/timetable',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            ),
            label: 'Timetable Management'
          },
          {
            path: '/dashboard/period-setup',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
            ),
            label: 'Period Setup'
          },
          {
            path: '/dashboard/teacher-availability',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
            ),
            label: 'Teacher Availability'
          }
        ]
      });
    } // end timetable guard

    // --- HUMAN RESOURCES MANAGEMENT (ADMIN/PRINCIPAL/HR_ADMIN) ---
    // Rearranged: Now appears after Timetable & Scheduling
    if (user?.role === 'admin' || user?.role === 'principal' || user?.role === 'hr_admin') {
      menuItems.push({
        type: 'group',
        label: 'Human Resources',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
          </svg>
        ),
        items: [
          {
            path: '/dashboard/hr-admin',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
              </svg>
            ),
            label: 'Payroll & Personnel'
          },
          {
            path: '/dashboard/staff-compliance',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
            ),
            label: 'Staff Compliance'
          }
        ]
      });
    }

    // School operations: library, transport, sickbay, inventory
    if (['admin', 'principal', 'sub_admin'].includes(user?.role)) {
      const opsItems = [
        { path: '/dashboard/library', icon: (<svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.247 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" /></svg>), label: 'Library' },
        ...(user.role !== 'sub_admin' ? [{ path: '/dashboard/transport', icon: (<svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h8m-8 4h8M5 17h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2zm2 0v2m10-2v2" /></svg>), label: 'Transport' }] : []),
        { path: '/dashboard/sickbay', icon: (<svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" /></svg>), label: 'Sickbay' },
        ...(user.role !== 'sub_admin' ? [{ path: '/dashboard/inventory', icon: (<svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" /></svg>), label: 'Inventory' }] : [])
      ];
      menuItems.push({
        type: 'group',
        label: 'School Operations',
        icon: (<svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" /></svg>),
        items: opsItems
      });
    }

    // CBT & Exams (Restricted for attendance admin)
    if (user?.role !== 'attendance_admin') {
      menuItems.push({
        type: 'group',
        label: 'CBT & Exams',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
        </svg>
      ),
      items: [
        {
          path: '/dashboard/exam-config',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924-1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          ),
          label: 'Exam & Early Years Setup'
        },
        {
          path: '/dashboard/cbt-management',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
          ),
          label: 'CBT / Exams'
        },
        {
          path: '/dashboard/cbt-bank',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4" />
            </svg>
          ),
          label: 'Question Bank'
        }
      ]
    });
    } // end CBT guard

    // Attendance & Access - NOT for examination officer
    if (user?.role !== 'examination_officer') {
      menuItems.push({
        type: 'group',
        label: 'Attendance & Access',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h.01M16 12h.01M8 12h.01M8 16h.01M16 16h.01" />
          </svg>
        ),
        items: [
          {
            path: '/dashboard/gate-scan',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h.01M16 12h.01M8 12h.01M8 16h.01M16 16h.01" />
              </svg>
            ),
            label: 'Safe Arrival'
          },
          {
            path: '/dashboard/staff-attendance',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            ),
            label: 'Staff Attendance'
          },
          {
            path: '/dashboard/attendance-rules',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924-1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              </svg>
            ),
            label: 'Attendance Rules'
          }
        ]
      });
    } // end attendance guard (Restricted for exam officer, but open to attendance_admin)

    // Exam Officer specific items for result management
    if (user?.role === 'examination_officer') {
    // Profile moved to the top of the sidebar
      menuItems.push({
        path: '/dashboard/bulk-result-upload',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4-4m0 0L8 8m4-4v12" />
          </svg>
        ),
        label: 'Bulk Result Upload'
      });
      menuItems.push({
        type: 'group',
        label: 'Academic Reports',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
        ),
        items: [
          {
            path: '/dashboard/term-report',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            ),
            label: 'Term Report'
          },
          {
            path: '/dashboard/cumulative-report',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            ),
            label: 'Cumulative Report'
          },
          {
            path: '/dashboard/progressive-report',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z" />
              </svg>
            ),
            label: 'Progressive Report'
          },
          {
            path: '/dashboard/bulk-report-download',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            ),
            label: 'Bulk Report Download'
          }
        ]
      });
      menuItems.push({
        path: '/dashboard/exam-card',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 5v2m0 4v2m0 4v2M5 5a2 2 0 00-2 2v3a2 2 0 110 4v3a2 2 0 002 2h14a2 2 0 002-2v-3a2 2 0 110-4V7a2 2 0 00-2-2H5z" />
          </svg>
        ),
        label: 'Exam Cards'
      });
    }



    // Promotion & Graduation Group - NOT for examination officer or attendance admin
    if (true) { // Allow all admin-level roles to see items in this group
      menuItems.push({
        type: 'group',
        label: 'Promotion & Graduation',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
          </svg>
        ),
        items: [
          {
            path: '/dashboard/promotions',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
              </svg>
            ),
            label: 'Promote Students'
          },
          {
            path: '/dashboard/promotion-history',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            ),
            label: 'Promotion History'
          }
        ]
      });
    } // end promotion guard

    // Content Management Group - NOT for examination officer or attendance admin
    if (true) { // Allow all admin-level roles to see items in this group
      menuItems.push({
        type: 'group',
        label: 'Content Management',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
        ),
        items: [
          {
            path: '/dashboard/news-events-management',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
              </svg>
            ),
            label: 'News & Events'
          },
          {
            path: '/dashboard/gallery-management',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
            ),
            label: 'Gallery'
          },
          {
            path: '/dashboard/manage-notices',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
              </svg>
            ),
            label: 'Notices'
          },
          {
            path: '/dashboard/custom-pages',
            icon: (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
              </svg>
            ),
            label: 'Webpages & Themes'
          }
        ]
      });
    } // end content guard



    // Analytics Group (Restricted for attendance admin)
    if (user?.role !== 'attendance_admin') {
      menuItems.push({
        type: 'group',
        label: 'Statistical Insights',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
        </svg>
      ),
      items: [
        {
          path: '/dashboard/performance',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
            </svg>
          ),
          label: 'School Performance'
        },
        {
          path: '/dashboard/advanced-analytics',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
          ),
          label: 'Performance Trends'
        },
        {
          path: '/dashboard/class-analytics',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.488 9H15V3.512A9.025 9.025 0 0120.488 9z" />
            </svg>
          ),
          label: 'Class Analytics'
        },
        ...(['admin', 'sub_admin', 'principal'].includes(user?.role) ? [{
          path: '/dashboard/early-warning',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          ),
          label: 'Students to Watch'
        }] : [])
      ]
    });
    } // end analytics guard

    // Publishing term results for any class (form masters publish their own from My Class)
    if (['admin', 'sub_admin', 'principal', 'examination_officer'].includes(user?.role)) {
      menuItems.push({
        path: '/dashboard/result-publication',
        icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
        ),
        label: 'Publish Results'
      });
    }

    // Every staff role has its own card; admins, sub admins, principals and attendance officers can also print for others
    if (['admin', 'sub_admin', 'principal', 'teacher', 'accountant', 'attendance_admin', 'examination_officer'].includes(user?.role)) {
      menuItems.push({
        path: '/dashboard/id-cards', icon: (
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
          </svg>
        ), label: 'ID Cards'
      });
    }



    if (user?.role === 'admin') {
      menuItems.push(
        {
          path: '/dashboard/section-overview', icon: (
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zm10 0a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zm10 0a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
            </svg>
          ), label: 'Section Overview'
        },
        {
          path: '/dashboard/audit-log', icon: (
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
          ), label: 'Audit Log'
        },
        {
          path: '/dashboard/settings', icon: (
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924-1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          ), label: 'Settings'
        }
      );
    }

  }

  // Final Reports Group for Students and Parents (who don't have bulk download access)
  if (['student', 'parent'].includes(user?.role)) {
    menuItems.push({
      type: 'group',
      label: 'Reports',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      ),
      items: [
        {
          path: '/dashboard/term-report',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
          ),
          label: 'Term Report'
        },
        {
          path: '/dashboard/cumulative-report',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
          ),
          label: 'Cumulative Report'
        },
        {
          path: '/dashboard/progressive-report',
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z" />
            </svg>
          ),
          label: 'Progressive Report'
        }
      ]
    });
  }

  // Qur'an module: overview for heads and teachers; the tracker itself for principal and teachers,
  // and for admin and sub-admin once the platform owner has switched the module on for the school.
  const quranIcon = (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
    </svg>
  );
  if (hasQuranAccess && ['admin', 'sub_admin', 'principal', 'teacher'].includes(user?.role)) {
    menuItems.push({ path: '/dashboard/quran-overview', icon: quranIcon, label: "Qur'an Overview" });
  }
  if (hasQuranAccess && user?.quranModule === true && ['admin', 'sub_admin'].includes(user?.role)) {
    menuItems.push({ path: '/dashboard/quran-tracker', icon: quranIcon, label: "Qur'an Tracker" });
  }
  if (hasQuranAccess && (user?.role === 'teacher' || (user?.role === 'admin' && user?.quranModule === true))) {
    menuItems.push({ path: '/dashboard/quran-daily', icon: quranIcon, label: 'Daily Hifz Sheet' });
    menuItems.push({ path: '/dashboard/quran-assessments', icon: quranIcon, label: 'Qur\'an Assessments' });
    menuItems.push({ path: '/dashboard/quran-homework', icon: quranIcon, label: 'Qur\'an Homework' });
  }
  if (hasQuranAccess && (['principal', 'teacher'].includes(user?.role) || (['admin', 'sub_admin'].includes(user?.role) && user?.quranModule === true))) {
    menuItems.push({ path: '/dashboard/quran-report', icon: quranIcon, label: 'Qur\'an Report Cards' });
    menuItems.push({ path: '/dashboard/quran-digest', icon: quranIcon, label: 'Parent Digest' });
  }
  if (hasQuranAccess && (['principal', 'teacher'].includes(user?.role))) {
    menuItems.push({
      path: '/dashboard/quran-tracker',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
        </svg>
      ),
      label: 'Qur\'an Tracker'
    });
  }

  // One entry per page: drop repeats across groups, empty groups, and one-item folders
  menuItems = tidyMenu(menuItems);

  // Filter items for sub_admin based on permissions
  if (user?.role === 'sub_admin' && user.permissions && user.permissions.length > 0) {
    menuItems = menuItems.filter(item => {
      if (item.type === 'group') {
        // Filter sub-items within groups
        const filteredSubItems = item.items.filter(sub => hasSubAdminPermission(sub.path));
        if (filteredSubItems.length === 0) return false;
        item.items = filteredSubItems;
        return true;
      }
      return hasSubAdminPermission(item.path);
    });
  }

  // Qur'an-only school: a reduced menu, whatever the role
  const quranOnlyUser = isQuranOnlyUser(user);
  if (quranOnlyUser) {
    const q = (path, label) => ({ path, icon: quranIcon, label });
    const role = user.role;
    const items = [];
    if (role === 'student') items.push(q('/dashboard/student/quran', "My Qur'an"));
    else if (role === 'parent') items.push(q('/dashboard/parent/quran', "My Children's Qur'an"));
    else if (['admin', 'sub_admin', 'principal', 'teacher'].includes(role)) {
      items.push(q('/dashboard/quran-overview', "Qur'an Overview"), q('/dashboard/quran-tracker', "Qur'an Tracker"));
      if (['admin', 'teacher'].includes(role)) items.push(q('/dashboard/quran-daily', 'Daily Hifz Sheet'), q('/dashboard/quran-assessments', "Qur'an Assessments"), q('/dashboard/quran-homework', "Qur'an Homework"));
      items.push(q('/dashboard/quran-report', "Qur'an Report Cards"), q('/dashboard/quran-digest', 'Parent Digest'));
    }
    if (['admin', 'sub_admin', 'principal'].includes(role)) {
      const setup = [
        q('/dashboard/users', 'Users'), q('/dashboard/student-management', 'Students'), q('/dashboard/manage-parents', 'Parents'),
        q('/dashboard/class-management', 'Classes'), q('/dashboard/teacher-assignments', 'Teacher Assignments'),
        q('/dashboard/manage-notices', 'Notices'), q('/dashboard/settings', 'Settings')
      ];
      items.push({ type: 'group', label: 'School Setup', icon: quranIcon, items: setup });
    }
    items.push({
      path: '/dashboard/profile', label: 'My Profile',
      icon: (<svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>)
    });
    menuItems = items;
  }
  const quranOnlyBlocked = quranOnlyUser && !quranOnlyPathAllowed(location.pathname);
  useEffect(() => {
    if (quranOnlyBlocked) navigate(quranHomeFor(user), { replace: true });
  }, [quranOnlyBlocked, user?.role]);

  // Pages for the Ctrl+K box, taken from the menu this person actually sees
  const paletteEnabled = !!user && !['student', 'parent', 'alumni'].includes(user.role);
  const palettePages = [];
  menuItems.forEach(item => {
    if (item.type === 'group') (item.items || []).forEach(sub => sub.path && !sub.path.includes('#') && palettePages.push({ label: sub.label, path: sub.path }));
    else if (item.path && !item.path.includes('#')) palettePages.push({ label: item.label, path: item.path });
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    if (!paletteEnabled) return undefined;
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen(o => !o); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paletteEnabled]);

  // An alumnus with a password the school generated must choose their own before anything else
  useEffect(() => {
    if (user?.role === 'alumni' && user.mustChangePassword && !location.pathname.endsWith('/change-password')) {
      navigate('/dashboard/change-password', { replace: true, state: { forced: true } });
    }
  }, [user, location.pathname]);

  const { settings: schoolSettings } = useSchoolSettings();
  const resolvePhoto = (u) => (u ? (u.startsWith('data:') || u.startsWith('http') ? u : `${API_BASE_URL}${u}`) : null);
  const logoUrl = schoolSettings?.logoUrl
    ? (schoolSettings.logoUrl.startsWith('http') || schoolSettings.logoUrl.startsWith('https') || schoolSettings.logoUrl.startsWith('data:')
      ? schoolSettings.logoUrl
      : `${API_BASE_URL.endsWith('/') ? API_BASE_URL.slice(0, -1) : API_BASE_URL}${schoolSettings.logoUrl.startsWith('/') ? schoolSettings.logoUrl : '/' + schoolSettings.logoUrl}`)
    : undefined;
  const schoolName = user?.role === 'superadmin' ? "Hirzul Amani" : (schoolSettings?.schoolName || user?.schoolName || user?.school?.name || "Hirzul Amani");
  const schoolMotto = user?.role === 'superadmin' ? "Global Management Console" : (schoolSettings?.schoolMotto || user?.schoolMotto || user?.school?.motto || "Management System");

  return (
    <div className="flex h-screen bg-gray-50 overflow-hidden print:h-auto print:overflow-visible print:block">
      {paletteEnabled && <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} pages={palettePages} role={user.role} />}
      {/* Mobile Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <div
        className={`
          fixed lg:sticky lg:top-0 lg:h-screen lg:shrink-0 inset-y-0 left-0 z-[60]
          w-64 text-white shadow-2xl flex flex-col transition-all duration-500 ease-in-out lg:overflow-hidden
          ${user?.role === 'superadmin' ? 'bg-gradient-to-b from-slate-800 to-slate-900 border-r border-slate-700' : 'bg-gradient-to-b from-secondary to-primary'} 
          print:hidden
          ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
          ${!sidebarOpen ? 'hidden lg:flex' : 'flex'}
        `}
      >
        {/* Mobile Close Button */}
        <div className="lg:hidden absolute top-4 right-4 group">
          <button
            onClick={() => setSidebarOpen(false)}
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 transition-all flex items-center gap-2 group-active:scale-95"
          >
            <span className="text-xs font-black uppercase tracking-widest hidden group-hover:block">Close</span>
            <FiX className="w-6 h-6" />
          </button>
        </div>

        <div className="p-6 border-b border-white/20 relative group">
          <div className="absolute inset-0 bg-white/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500"></div>
          <div className="flex items-center space-x-3 relative z-10">
            <div className="w-12 h-12 bg-white rounded-xl flex items-center justify-center shadow-lg overflow-hidden group-hover:scale-105 transition-transform duration-500">
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt="Logo"
                  className="w-full h-full object-contain p-1"
                  onError={(e) => {
                    e.target.onerror = null;
                    e.target.style.display = 'none';
                    e.target.parentElement.innerHTML = `<span class="text-2xl font-bold text-primary">${schoolName?.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() || 'SM'}</span>`;
                  }}
                />
              ) : (
                <span className="text-2xl font-bold text-primary">
                  {schoolName?.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() || 'SM'}
                </span>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <h1 className="text-sm font-black tracking-widest leading-tight uppercase truncate">{schoolName}</h1>
              <p className="text-[10px] text-white/60 uppercase tracking-tighter truncate">{schoolMotto}</p>
            </div>
          </div>
        </div>

        {/* Signed-in person: round photo (or initials), name and role. Opens the profile page. */}
        {user && (() => {
          const canOpenProfile = user.role !== 'superadmin' && user.role !== 'alumni';
          const photo = resolvePhoto(user.photoUrl);
          const showPhoto = photo && user.photoUrl !== schoolSettings?.logoUrl && photo !== logoUrl;
          const inner = (
            <>
              <span className="w-10 h-10 rounded-full bg-white/15 border-2 border-white/40 flex items-center justify-center text-sm font-bold overflow-hidden shrink-0">
                {showPhoto ? <img src={photo} alt="" className="w-full h-full object-cover" /> : <span>{user.firstName?.[0]}{user.lastName?.[0]}</span>}
              </span>
              <span className="min-w-0 flex-1 text-left leading-tight">
                <span className="block text-sm font-bold truncate">{user.firstName} {user.lastName}</span>
                <span className="block text-[11px] text-white/60 capitalize truncate">{String(user.role || '').replace(/_/g, ' ')}</span>
              </span>
            </>
          );
          return canOpenProfile ? (
            <Link to="/dashboard/profile" onClick={() => setSidebarOpen(false)} className="mx-3 mt-4 flex items-center gap-3 rounded-xl bg-white/10 hover:bg-white/20 px-3 py-2.5 transition-colors" title="My profile">
              {inner}
            </Link>
          ) : (
            <div className="mx-3 mt-4 flex items-center gap-3 rounded-xl bg-white/10 px-3 py-2.5">{inner}</div>
          );
        })()}

        <nav className="mt-4 flex-1 overflow-y-auto custom-scrollbar px-3 space-y-1">
          {menuItems.map((item, index) => (
            item.type === 'group' ? (
              <CollapsibleMenu
                key={`group-${index}`}
                icon={item.icon}
                label={item.label}
                items={item.items}
                badge={item.badge}
              />
            ) : (
              <Link
                key={item.path}
                to={item.path}
                onClick={() => setSidebarOpen(false)}
                className={`flex items-center gap-3 px-3 py-3 text-base rounded-xl transition-all duration-200 ${location.pathname + (location.hash || "") === item.path
                  ? 'bg-white/20 text-white font-bold shadow-sm'
                  : 'text-white/80 hover:bg-white/10 hover:text-white'
                  }`}
              >
                <span className="flex-shrink-0">{item.icon}</span>
                <span className="flex-1">{item.label}</span>
                {item.badge && (
                  <span className="bg-red-500 text-white text-xs px-2 py-0.5 rounded-full font-bold">
                    {item.badge}
                  </span>
                )}
              </Link>
            )
          ))}
        </nav>

        <div className="p-4 border-t border-white/20 space-y-2 pb-2 sm:pb-4">
          {/* PWA Install Button */}
          <PWAInstallButton variant="button" className="w-full mb-2" />

          {/* Change Password - Available to ALL users */}
          <Link
            to="/dashboard/change-password"
            onClick={() => setSidebarOpen(false)}
            className="w-full flex items-center justify-center space-x-2 bg-white/10 hover:bg-white/20 text-white py-3 rounded-xl text-base font-semibold transition-colors"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
            </svg>
            <span>Change Password</span>
          </Link>

          {/* Exit/Logout Button */}
          <button
            onClick={handleDashboardExit}
            className="w-full flex items-center justify-center space-x-2 bg-black/20 hover:bg-black/30 text-white py-3 rounded-xl text-base font-semibold transition-colors"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            <span>{user?.role === 'superadmin' ? 'Sign out' : 'Exit Dashboard'}</span>
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col overflow-y-auto overflow-x-hidden custom-scrollbar pb-[safe-area-inset-bottom] print:overflow-visible print:h-auto print:block">
        
        {/* Impersonation Banner */}
        {isImpersonating && (
          <div className="impersonation-banner bg-red-600 text-white px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between text-sm shadow-lg z-[100] gap-3 print:hidden">
            <div className="flex items-center gap-2 font-bold">
              <svg className="w-5 h-5 animate-pulse" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
              <span>You are currently impersonating {user?.firstName} {user?.lastName}.</span>
            </div>
            <button
              onClick={() => returnToAdmin()}
              className="bg-white text-red-600 px-4 py-1.5 rounded font-black text-xs uppercase tracking-widest hover:bg-gray-100 transition-colors shadow flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <FiLogOut /> Return to Admin
            </button>
          </div>
        )}

        {/* Demo Mode Banner */}
        {user?.username === 'demo_admin' && (
          <div className="bg-gradient-to-r from-amber-600 to-amber-500 text-white px-4 py-2 flex items-center justify-between text-xs font-black uppercase tracking-widest shadow-lg z-50">
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-2">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                DEMO MODE ACTIVE
              </span>
              <span className="hidden md:inline opacity-75 font-medium">| YOU ARE EXPLORING A PRE-CONFIGURED PREMIUM ENVIRONMENT</span>
            </div>
            <button
              onClick={() => navigate('/dashboard/billing')}
              className="bg-white text-amber-600 px-4 py-1 rounded-full text-[10px] hover:bg-gray-100 transition-colors shadow-sm"
            >
              UPGRADE NOW
            </button>
          </div>
        )}
        {/* Header */}
        <header className="bg-white/80 backdrop-blur-lg sticky top-0 shadow-sm border-b border-gray-100 z-40 print:hidden transition-all duration-300">
          <div className="px-3 sm:px-6 lg:px-8 py-2 sm:py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center space-x-1 sm:space-x-3 min-w-0 flex-1">
                {/* Mobile Hamburger Menu */}
                <button
                  onClick={() => setSidebarOpen(true)}
                  className="lg:hidden p-1.5 sm:p-2 rounded-lg hover:bg-gray-100 transition-all flex items-center gap-1.5 active:scale-95 group shrink-0"
                >
                  <div className="relative p-1 bg-gray-50 rounded group-hover:bg-primary/10 transition-colors">
                    <FiMenu className="w-5 h-5 sm:w-6 sm:h-6 text-gray-700 group-hover:text-primary transition-colors" />
                    {hasAlert && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-white" aria-label="You have new notifications" />}
                  </div>
                  <span className="hidden min-[400px]:inline text-[10px] sm:text-xs font-black uppercase tracking-[0.1em] text-gray-500 group-hover:text-primary">Menu</span>
                </button>

                <div className="min-w-0 flex-1 flex items-center gap-2.5">
                  {logoUrl && (
                    <img src={logoUrl} alt="" className="w-9 h-9 sm:w-10 sm:h-10 lg:hidden rounded-lg object-contain bg-white border border-gray-100 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-lg lg:text-2xl font-bold text-gray-800 truncate max-w-full sm:max-w-[300px] lg:max-w-none">{schoolName}</h2>
                    <p className="text-[10px] sm:text-xs lg:text-sm text-gray-600 truncate max-w-full sm:max-w-[300px] lg:max-w-none">{schoolMotto}</p>
                  </div>
                </div>
              </div>
              <div className="flex items-center space-x-2 sm:space-x-4 shrink-0">
                {user?.role === 'sub_admin' && scopeSections && (
                  <div
                    className={`hidden md:block text-right px-3 py-1.5 rounded-xl border ${scopeSections.length ? 'bg-indigo-50 border-indigo-100' : 'bg-red-50 border-red-200'}`}
                    title={scopeSections.length ? 'You can only see and change data in these sections' : 'Ask your administrator to assign you to a section'}
                  >
                    <p className={`max-w-none text-right text-[10px] font-bold uppercase tracking-wide ${scopeSections.length ? 'text-indigo-600' : 'text-red-600'}`}>
                      {scopeSections.length ? 'Viewing' : 'No sections assigned'}
                    </p>
                    <p className={`max-w-[220px] text-right text-xs font-semibold truncate ${scopeSections.length ? 'text-indigo-900' : 'text-red-700'}`}>
                      {scopeSections.length ? scopeSections.join(', ') : 'Nothing is visible yet'}
                    </p>
                  </div>
                )}
                <div className="text-right hidden md:block">
                  <p className="text-xs sm:text-sm font-semibold text-gray-700">Academic Context</p>
                  <p className="text-[10px] sm:text-xs text-gray-500">
                    {schoolSettings?.currentSession?.name || `${new Date().getFullYear()}/${new Date().getFullYear() + 1}`}
                    {schoolSettings?.currentTerm && <span className="mx-1">•</span>}
                    {schoolSettings?.currentTerm?.name}
                  </p>
                </div>

                <div className="flex items-center gap-1 sm:gap-3 pl-1.5 sm:pl-4 border-l border-gray-200">
                  {/* Items that need attention (not for students and parents) */}
                  {paletteEnabled && user.role !== 'superadmin' && (
                    <button
                      type="button"
                      onClick={() => setPaletteOpen(true)}
                      className="p-2 rounded-lg text-gray-500 hover:text-gray-800 hover:bg-gray-100"
                      aria-label="Quick search (Ctrl+K)"
                      title="Quick search (Ctrl+K)"
                    >
                      <FiSearch className="w-5 h-5" />
                    </button>
                  )}
                  {user && !['student', 'parent', 'alumni', 'superadmin'].includes(user.role) && <NotificationBell />}

                  {/* Who is signed in (text only: the school logo is the only picture in this bar) */}
                  <div className="text-right hidden md:block leading-tight">
                    <p className="text-sm font-semibold text-gray-900 truncate max-w-[140px]">{user?.firstName} {user?.lastName}</p>
                    <p className="text-xs text-gray-500 capitalize">{String(user?.role || '').replace(/_/g, ' ')}</p>
                  </div>

                  {!isInstalled && (
                    <button
                      type="button"
                      onClick={installApp}
                      className="hidden sm:flex p-2 rounded-lg text-emerald-700 hover:bg-emerald-50"
                      aria-label="Install the app"
                      title="Install the app"
                    >
                      <FiDownload className="w-5 h-5" />
                    </button>
                  )}

                  {/* Sign out: always visible, red, with a word on wider screens */}
                  <button
                    type="button"
                    onClick={handleSignOut}
                    aria-label="Sign out"
                    title="Sign out"
                    className="flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 text-red-600 hover:bg-red-600 hover:text-white hover:border-red-600 px-2.5 py-2 text-sm font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                  >
                    <FiLogOut className="w-5 h-5" />
                    <span className="hidden sm:inline">Sign out</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 bg-gray-50 p-2 sm:p-6 lg:p-8 print:p-0 print:bg-white print:overflow-visible pb-20 lg:pb-8">
          {quranOnlyBlocked ? null : <Outlet />}
        </main>

        {/* Footer */}
        <footer className="bg-white border-t border-gray-200 py-4 px-8 print:hidden">
          <div className="flex items-center justify-between text-sm text-gray-600">
            <p>© {new Date().getFullYear()} {schoolName}. All rights reserved.</p>
            <p className="flex items-center space-x-2">
              <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></span>
              <span>System Active</span>
            </p>
          </div>
        </footer>
      </div>
      <DemoTour isDemo={isDemo} />

      {/* Mobile Bottom Navigation */}
      {user?.role !== 'superadmin' && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 bg-white/80 backdrop-blur-lg border-t border-gray-200 px-2 py-2 flex items-center justify-around z-50 shadow-[0_-4px_10px_rgba(0,0,0,0.05)] pb-[safe-area-inset-bottom] print:hidden">
          {(() => {
            const bottomItems = [
              {
                path: '/dashboard', label: 'Home', icon: (
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
                  </svg>
                )
              }
            ];

            if (user?.role === 'parent' || user?.parent) {
              bottomItems.push(
                {
                  path: '/dashboard/parent/attendance?view=parent', label: 'Attendance', icon: (
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
                    </svg>
                  )
                },
                {
                  path: '/dashboard/term-report?view=parent', label: 'Results', icon: (
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                  )
                },
                {
                  path: '/dashboard/parent/messages?view=parent', label: 'Messages', icon: (
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                    </svg>
                  ), badge: unreadCount
                }
              );
            } else if (user?.role === 'student' || user?.student) {
              bottomItems.push(
                {
                  path: '/dashboard/analytics', label: 'Analytics', icon: (
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                    </svg>
                  )
                },
                {
                  path: '/dashboard/homework', label: 'Tasks', icon: (
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                    </svg>
                  )
                },
                {
                  path: '/dashboard/student/profile', label: 'Profile', icon: (
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                    </svg>
                  )
                }
              );
            } else if (user?.role === 'teacher' || user?.teacher) {
              bottomItems.push(
                {
                  path: '/dashboard/attendance', label: 'Attendance', icon: (
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
                    </svg>
                  )
                }
              );

              if (isFormMaster) {
                bottomItems.push({
                  path: '/dashboard/teacher/messages', label: 'Messaging', icon: (
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                    </svg>
                  ), badge: unreadCount
                });
              }

              bottomItems.push(
                {
                  path: '/dashboard/result-entry', label: 'Grades', icon: (
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                    </svg>
                  )
                },
                {
                  path: '/dashboard/profile', label: 'Profile', icon: (
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                    </svg>
                  )
                }
              );
            } else {
              bottomItems.push(
                {
                  path: '/dashboard/profile', label: 'Profile', icon: (
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                    </svg>
                  )
                }
              );
            }

            if (quranOnlyUser) {
              bottomItems.length = 0;
              bottomItems.push(
                { path: quranHomeFor(user), label: "Qur'an", icon: quranIcon },
                { path: '/dashboard/profile', label: 'Profile', icon: (<svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>) }
              );
            }
            // Always add a "More/Menu" button at the end to help users uncover the sidebar
            bottomItems.push({
              isAction: true,
              onClick: () => setSidebarOpen(true),
              label: 'Full Menu',
              icon: (
                <div className="relative p-1.5 bg-secondary/10 rounded-lg">
                  <svg className="w-6 h-6 text-secondary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h7" />
                  </svg>
                  {hasAlert && <span className="absolute top-0 right-0 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-white" />}
                </div>
              )
            });

            return bottomItems.map((item, idx) => {
              if (item.isAction) {
                return (
                  <button
                    key={idx}
                    onClick={item.onClick}
                    className="flex flex-col items-center justify-center space-y-1 text-gray-400 hover:text-secondary transition-all active:scale-95"
                  >
                    {item.icon}
                    <span className="text-[10px] font-black uppercase tracking-tighter leading-none">{item.label}</span>
                  </button>
                );
              }

              const isActive = location.pathname === item.path.split('?')[0];
              return (
                <Link
                  key={idx}
                  to={item.path}
                  className={`flex flex-col items-center justify-center space-y-1 relative transition-all duration-300 ${isActive ? 'text-secondary scale-110' : 'text-gray-400 hover:text-gray-600'}`}
                >
                  <div className="relative">
                    {item.icon}
                    {item.badge > 0 && (
                      <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[10px] w-4 h-4 rounded-full flex items-center justify-center font-bold border-2 border-white">
                        {item.badge}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] font-medium leading-none">{item.label}</span>
                  {isActive && (
                    <div className="absolute -bottom-1 w-1 h-1 bg-secondary rounded-full" />
                  )}
                </Link>
              );
            });
          })()}
        </div>
      )}
    </div>
  );
};

export default Layout;
