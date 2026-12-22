import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { api, API_BASE_URL } from '../../api';
import { useSchoolSettings } from '../../hooks/useSchoolSettings';

// Mirrors the server: which kinds of account each role may manage (the server enforces it either way)
const MANAGEABLE_ROLES = {
  admin: ['sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin', 'teacher', 'higher_student', 'student', 'parent'],
  principal: ['sub_admin', 'accountant', 'examination_officer', 'attendance_admin', 'teacher', 'higher_student', 'student', 'parent'],
  sub_admin: ['teacher', 'higher_student', 'student', 'parent'],
  accountant: ['higher_student', 'student', 'parent'],
  examination_officer: ['higher_student', 'student', 'parent'],
  attendance_admin: ['higher_student', 'student', 'parent']
};
const canManage = (actorRole, targetRole) => (MANAGEABLE_ROLES[actorRole] || []).includes(targetRole);

const UserManagement = () => {
  const { settings: schoolSettings } = useSchoolSettings();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [formData, setFormData] = useState({
    username: '',
    password: '',
    email: '',
    phone: '',
    firstName: '',
    middleName: '',
    lastName: '',
    role: 'teacher',
    admissionNumber: '', // for student
    staffId: '', // for teacher
    specialization: '', // for teacher
    isActive: true,
    classId: '',
    parentEmail: '',
    parentPhone: '',
    dateOfBirth: '',
    gender: '',
    stateOfOrigin: '',
    nationality: 'Nigerian',
    address: '',
    bloodGroup: '',
    genotype: '',
    disability: 'None',
    isScholarship: false,
    feeDiscount: 0,
    parentGuardianName: '',
    permissions: []
  });

  const { user: currentUser, impersonateUser } = useAuth();
  const location = useLocation();

  const logoUrl = schoolSettings?.logoUrl
    ? (schoolSettings.logoUrl.startsWith('http') || schoolSettings.logoUrl.startsWith('https') || schoolSettings.logoUrl.startsWith('data:')
      ? schoolSettings.logoUrl
      : `${API_BASE_URL.endsWith('/') ? API_BASE_URL.slice(0, -1) : API_BASE_URL}${schoolSettings.logoUrl.startsWith('/') ? schoolSettings.logoUrl : '/' + schoolSettings.logoUrl}`)
    : undefined;
  const schoolName = currentUser?.role === 'superadmin' ? "Hirzul Amani" : (schoolSettings?.schoolName || currentUser?.schoolName || currentUser?.school?.name || "Hirzul Amani");
  const [classes, setClasses] = useState([]);
  const [sections, setSections] = useState([]);
  const [selectedSections, setSelectedSections] = useState([]);
  const [expandedRoles, setExpandedRoles] = useState({});
  const [filter, setFilter] = useState('all'); // all, student, teacher, admin
  const [searchTerm, setSearchTerm] = useState('');
  const [photoPreview, setPhotoPreview] = useState(null);
  const [photoFile, setPhotoFile] = useState(null);
  const [generatedCredentials, setGeneratedCredentials] = useState(null);
  const [deleteModal, setDeleteModal] = useState({ show: false, userId: null, userName: '', loading: false, dependencies: null, confirmName: '', forceDeleting: false });
  const [deactivating, setDeactivating] = useState(null);
  const [subAdminSections, setSubAdminSections] = useState([]);
  const [subAdminPanelExpanded, setSubAdminPanelExpanded] = useState(true);
  const handlePrintCredentials = () => {
    const originalTitle = document.title;
    if (generatedCredentials?.username) {
      document.title = `${generatedCredentials.username}_Credentials`;
    }
    window.print();
    document.title = originalTitle;
  };

  useEffect(() => {
    fetchUsers();
    fetchClasses();
    fetchSections();
    fetchSubAdminSections();

    // Read role from URL if present
    const params = new URLSearchParams(location.search);
    const roleParam = params.get('role');
    if (roleParam) {
      setFilter(roleParam);
      // For the 'staff' group, expand all admin-type role sections
      if (roleParam === 'staff') {
        setExpandedRoles(prev => ({ ...prev, admin: true, sub_admin: true, principal: true, examination_officer: true, attendance_admin: true, accountant: true }));
      } else {
        setExpandedRoles(prev => ({ ...prev, [roleParam]: true }));
      }
    }
  }, [location.search]);

  const fetchClasses = async () => {
    try {
      const response = await api.get('/api/classes');
      if (response.ok) {
        const data = await response.json();
        setClasses(Array.isArray(data) ? data : []);
      }
    } catch (error) {
      console.error('Failed to fetch classes:', error);
    }
  };

  const fetchSections = async () => {
    try {
      const response = await api.get('/api/sections');
      if (response.ok) {
        const data = await response.json();
        setSections(Array.isArray(data) ? data : []);
      }
    } catch (error) {
      console.error('Failed to fetch sections:', error);
    }
  };

  const fetchSubAdminSections = async () => {
    try {
      const [assignRes, classRes] = await Promise.all([
        api.get('/api/sections/admin-assignments'),
        api.get('/api/classes')
      ]);
      if (assignRes.ok && classRes.ok) {
        const assignments = await assignRes.json();
        const allClasses = await classRes.json();
        // Group by sub-admin user
        const byUser = {};
        assignments.forEach(a => {
          const uid = a.User?.id;
          if (!uid) return;
          if (!byUser[uid]) byUser[uid] = { user: a.User, sections: [] };
          const sectionClasses = allClasses.filter(c => c.sectionId === a.Section?.id);
          byUser[uid].sections.push({ ...a.Section, classes: sectionClasses });
        });
        setSubAdminSections(Object.values(byUser));
      }
    } catch (error) {
      console.error('Failed to fetch sub-admin sections:', error);
    }
  };

  const handlePhotoChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setPhotoFile(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setPhotoPreview(reader.result);
      };
      reader.readAsDataURL(file);
    }
  };

  const fetchUsers = async () => {
    try {
      const response = await api.get('/api/users');
      if (response.ok) {
        const data = await response.json();
        setUsers(Array.isArray(data) ? data : []);
      } else {
        console.error('Failed to fetch users:', response.status);
        setUsers([]);
      }
    } catch (error) {
      console.error('Failed to fetch users:', error);
      setUsers([]);
    } finally {
      setLoading(false);
    }
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      let response;
      let savedUserId = editingUser?.id;
      if (editingUser) {
        const dataToSend = { ...formData };
        if (!dataToSend.password) delete dataToSend.password;
        // Include new photo if selected
        if (photoFile && photoPreview.startsWith('data:')) {
          dataToSend.photoUrl = photoPreview;
        }
        response = await api.put(`/api/users/${editingUser.id}`, dataToSend);
      } else {
        const dataToSend = { ...formData };
        if (photoPreview && photoPreview.startsWith('data:')) {
          dataToSend.photoUrl = photoPreview;
        }
        response = await api.post('/api/users', dataToSend);
      }

      if (response.ok) {
        const result = await response.json();
        if (!editingUser) savedUserId = result.id;
        const isAdminRole = ['admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin', 'teacher', 'higher_student'].includes(result.role);

        // Save section access for sub_admin
        if ((formData.role === 'sub_admin' || editingUser?.role === 'sub_admin') && savedUserId) {
          await api.post('/api/sections/assign-admin', {
            userId: savedUserId,
            sectionIds: selectedSections
          });
        }

        if (result.generatedCredentials && (isAdminRole || !editingUser)) {
          setGeneratedCredentials({
            name: `${result.firstName} ${result.lastName}`,
            ...result.generatedCredentials
          });
        } else if (!editingUser) {
          alert(`✅ User created successfully!\n\nName: ${result.firstName} ${result.lastName}\nUsername: ${result.username}\nRole: ${result.role.toUpperCase()}`);
        } else {
          alert('User updated successfully!');
        }
        closeModal();
        fetchUsers();
      } else {
        const error = await response.json();
        alert(error.error || `Failed to ${editingUser ? 'update' : 'create'} user`);
      }
    } catch (error) {
      console.error('Error saving user:', error);
      alert(`Error ${editingUser ? 'updating' : 'creating'} user`);
    }
  };

  const handleEdit = async (user) => {
    if (user.id !== currentUser?.id && !canManage(currentUser?.role, user.role)) {
      toast.error('Your role is not allowed to edit this kind of account');
      return;
    }
    setEditingUser(user);
    setFormData({
      username: user.username,
      password: '',
      email: user.email || '',
      phone: user.phone || '',
      firstName: user.firstName,
      middleName: user.middleName || '',
      lastName: user.lastName,
      role: user.role,
      admissionNumber: user.student?.admissionNumber || '',
      staffId: user.teacher?.staffId || '',
      specialization: user.teacher?.specialization || '',
      isActive: user.isActive,
      // Additional student fields for edit
      dateOfBirth: user.student?.dateOfBirth ? user.student.dateOfBirth.split('T')[0] : '',
      gender: user.student?.gender || '',
      stateOfOrigin: user.student?.stateOfOrigin || '',
      nationality: user.student?.nationality || 'Nigerian',
      address: user.student?.address || '',
      bloodGroup: user.student?.bloodGroup || '',
      genotype: user.student?.genotype || '',
      disability: user.student?.disability || 'None',
      isScholarship: user.student?.isScholarship || false,
      feeDiscount: user.student?.feeDiscount || 0,
      parentGuardianName: user.student?.parentGuardianName || '',
      classId: user.student?.classId || '',
      parentEmail: user.student?.parentEmail || '',
      parentPhone: user.student?.parentPhone || '',
      permissions: user.permissions || []
    });
    // Load existing section assignments for sub_admin
    if (user.role === 'sub_admin') {
      try {
        const res = await api.get('/api/sections/admin-assignments');
        if (res.ok) {
          const assignments = await res.json();
          const userSectionIds = assignments
            .filter(a => a.User?.id === user.id)
            .map(a => a.Section?.id);
          setSelectedSections(userSectionIds);
        }
      } catch (err) {
        console.error('Failed to load section assignments:', err);
        setSelectedSections([]);
      }
    } else {
      setSelectedSections([]);
    }
    setShowModal(true);
    if (user.photoUrl) {
      setPhotoPreview(user.photoUrl.startsWith('data:') || user.photoUrl.startsWith('http') ? user.photoUrl : `${API_BASE_URL}${user.photoUrl}`);
    } else {
      setPhotoPreview(null);
    }
  };

  const handleDeleteClick = async (userId) => {
    const user = users.find(u => u.id === userId);
    if (user?.id === currentUser?.id) {
      toast.error('You cannot delete your own account');
      return;
    }
    if (user?.role === 'admin' || !canManage(currentUser?.role, user?.role)) {
      toast.error('Your role is not allowed to delete this kind of account');
      return;
    }
    const userName = `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.username || '';
    setDeleteModal({ show: true, userId, userName, loading: true, dependencies: null, confirmName: '', forceDeleting: false });
    try {
      const response = await api.get(`/api/users/${userId}/dependencies`);
      if (response.ok) {
        const data = await response.json();
        setDeleteModal(prev => ({ ...prev, loading: false, dependencies: data }));
      } else {
        setDeleteModal(prev => ({ ...prev, loading: false, dependencies: { hasDependencies: false, dependencies: {} } }));
      }
    } catch (error) {
      console.error('Error checking dependencies:', error);
      setDeleteModal(prev => ({ ...prev, loading: false, dependencies: { hasDependencies: false, dependencies: {} } }));
    }
  };

  const handleForceDelete = async () => {
    setDeleteModal(prev => ({ ...prev, forceDeleting: true }));
    try {
      const response = await api.delete(`/api/users/${deleteModal.userId}`, {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: true })
      });
      if (response.ok) {
        alert('User deleted successfully');
        fetchUsers();
        setDeleteModal({ show: false, userId: null, userName: '', loading: false, dependencies: null, confirmName: '', forceDeleting: false });
      } else {
        const data = await response.json();
        alert(data.error || 'Failed to delete user');
        setDeleteModal(prev => ({ ...prev, forceDeleting: false }));
      }
    } catch (error) {
      console.error('Error deleting user:', error);
      alert('Failed to delete user');
      setDeleteModal(prev => ({ ...prev, forceDeleting: false }));
    }
  };

  const handleSimpleDelete = async () => {
    setDeleteModal(prev => ({ ...prev, forceDeleting: true }));
    try {
      const response = await api.delete(`/api/users/${deleteModal.userId}`);
      if (response.ok) {
        alert('User deleted successfully');
        fetchUsers();
        setDeleteModal({ show: false, userId: null, userName: '', loading: false, dependencies: null, confirmName: '', forceDeleting: false });
      } else {
        const data = await response.json();
        alert(data.error || 'Failed to delete user');
        setDeleteModal(prev => ({ ...prev, forceDeleting: false }));
      }
    } catch (error) {
      console.error('Error deleting user:', error);
      alert('Failed to delete user');
      setDeleteModal(prev => ({ ...prev, forceDeleting: false }));
    }
  };

  const handleDeactivateToggle = async (userId) => {
    const user = users.find(u => u.id === userId);
    if (!user) return;
    if (user.id === currentUser?.id) {
      toast.error('You cannot lock your own account');
      return;
    }
    if (!canManage(currentUser?.role, user.role)) {
      toast.error('Your role is not allowed to change this kind of account');
      return;
    }
    const newStatus = !user.isActive;
    const action = newStatus ? 'activate' : 'deactivate';
    if (!confirm(`Are you sure you want to ${action} this user?`)) return;
    setDeactivating(userId);
    try {
      const response = await api.put(`/api/users/${userId}`, { isActive: newStatus });
      if (response.ok) {
        alert(`User ${action}d successfully`);
        fetchUsers();
      } else {
        const data = await response.json();
        alert(data.error || `Failed to ${action} user`);
      }
    } catch (error) {
      console.error(`Error ${action} user:`, error);
      alert(`Failed to ${action} user`);
    } finally {
      setDeactivating(null);
    }
  };

  const handleImpersonate = async (userId) => {
    if (!confirm('Are you sure you want to securely log into this account?')) return;
    
    // Fallback if impersonateUser is not correctly pulled from context
    if (typeof impersonateUser !== 'function') {
      alert('Impersonation context not ready. Please refresh the page.');
      return;
    }
    
    const result = await impersonateUser(userId);
    if (result.success) {
      // Redirect to dashboard explicitly so the components reload with new context
      window.location.href = '/dashboard';
    } else {
      alert(result.error || 'Failed to impersonate user');
    }
  };

  const closeModal = () => {
    setShowModal(false);
    setEditingUser(null);
    setPhotoPreview(null);
    setPhotoFile(null);
    setSelectedSections([]);
    setFormData({
      username: '',
      password: '',
      email: '',
      phone: '',
      firstName: '',
      lastName: '',
      role: 'teacher',
      isActive: true,
      classId: '',
      parentEmail: '',
      parentPhone: '',
      dateOfBirth: '',
      gender: '',
      stateOfOrigin: '',
      nationality: 'Nigerian',
      address: '',
      bloodGroup: '',
      genotype: '',
      disability: 'None',
      isScholarship: false,
      feeDiscount: 0,
      parentGuardianName: '',
      permissions: []
    });
  };

  // Helper: build a full display name from available name parts, filtering blanks
  const getDisplayName = (user) => {
    const parts = [
      user.firstName,
      user.lastName,
      user.middleName || user.student?.middleName
    ].filter(part => part && part.trim() !== '');
    return parts.join(' ') || user.username || '(No Name)';
  };

  // Helper: get initials from whatever name parts exist
  const getInitials = (user) => {
    const name = getDisplayName(user);
    const words = name.split(' ').filter(w => w.length > 0);
    if (words.length >= 2) return `${words[0][0]}${words[words.length - 1][0]}`;
    if (words.length === 1) return words[0][0];
    return '?';
  };

  const filteredUsers = users.filter(user => {
    const ADMIN_STAFF_ROLES = ['admin', 'sub_admin', 'examination_officer', 'attendance_admin', 'principal', 'accountant'];
    const matchesRole = filter === 'all' || (filter === 'staff' ? ADMIN_STAFF_ROLES.includes(user.role) : user.role === filter);
    const fullName = getDisplayName(user).toLowerCase();
    const matchesSearch =
      user.username.toLowerCase().includes(searchTerm.toLowerCase()) ||
      fullName.includes(searchTerm.toLowerCase());
    return matchesRole && matchesSearch;
  });

  const toggleRole = (role) => {
    setExpandedRoles(prev => ({
      ...prev,
      [role]: !prev[role]
    }));
  };

  return (
    <div className="space-y-6 print:m-0 print:p-0">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-2 print:hidden">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight leading-none mb-1">Users Management</h1>
          <p className="text-[10px] sm:text-xs text-gray-500 font-bold uppercase tracking-widest">System Access Control Hub</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {/* Import Students button has been hidden as requested */}
          <Link
            to="/dashboard/bulk-staff-upload"
            className="flex-1 sm:flex-none bg-blue-500 text-white px-4 py-3 rounded-2xl hover:brightness-110 flex items-center justify-center shadow-lg transition-all active:scale-95 text-[10px] font-black uppercase tracking-widest"
            title="Add Bulk Staff Record"
          >
            <svg className="w-4 h-4 mr-2 shrink-0 font-bold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
            </svg>
            Add Bulk Staff Record
          </Link>
          <button
            onClick={() => setShowModal(true)}
            className="flex-1 sm:flex-none bg-primary text-white px-4 py-3 rounded-2xl hover:brightness-110 flex items-center justify-center shadow-lg transition-all active:scale-95 text-[10px] font-black uppercase tracking-widest"
          >
            <svg className="w-4 h-4 mr-2 shrink-0 font-bold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M12 4v16m8-8H4" />
            </svg>
            Add Single Staff
          </button>
        </div>
      </div>

      <div className="bg-white p-3 sm:p-5 rounded-2xl shadow-sm border border-gray-100 flex flex-col sm:flex-row gap-4 items-stretch sm:items-center">
        <div className="flex-1 relative group">
          <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 group-focus-within:text-primary transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            type="text"
            placeholder="Search users..."
            className="w-full border-2 border-gray-100 rounded-xl pl-10 pr-4 py-2.5 outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary transition-all text-sm font-medium"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <select
          className="border-2 border-gray-100 rounded-xl px-4 py-2.5 bg-gray-50 font-black text-[10px] uppercase tracking-widest text-gray-700 outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary transition-all cursor-pointer"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">Global Catalog</option>
          <option value="staff">Admin Staff</option>
          <option value="admin">Administrators</option>
          <option value="sub_admin">Sub Admins</option>
          <option value="examination_officer">Exam Officers</option>
          <option value="attendance_admin">Attendance Hub</option>
          <option value="teacher">Instructors</option>
          <option value="higher_student">Higher Inst. Students</option>
          <option value="accountant">Audit/Account</option>
          <option value="principal">Head Office</option>
          <option value="parent">Guardians</option>
          <option value="student">Academy Pool</option>
        </select>
      </div>

      {/* Sub-Admin Section Overview Panel — visible to admin/principal only */}
      {['admin', 'principal', 'superadmin'].includes(currentUser?.role) && subAdminSections.length > 0 && (
        <div className="bg-white rounded-2xl shadow-sm border border-indigo-100 overflow-hidden print:hidden">
          {/* Header */}
          <button
            onClick={() => setSubAdminPanelExpanded(prev => !prev)}
            className="w-full flex items-center justify-between px-5 py-4 bg-gradient-to-r from-indigo-600 to-violet-600 text-white"
          >
            <div className="flex items-center gap-3">
              <div className="p-2 bg-white/20 rounded-xl">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                </svg>
              </div>
              <div className="text-left">
                <div className="text-sm font-black uppercase tracking-widest">Sub-Admin Section Overview</div>
                <div className="text-[10px] text-white/70 font-semibold mt-0.5">{subAdminSections.length} sub-admin{subAdminSections.length !== 1 ? 's' : ''} managing {subAdminSections.reduce((t, s) => t + s.sections.reduce((a, sec) => a + sec.classes.length, 0), 0)} classes across {subAdminSections.reduce((t, s) => t + s.sections.length, 0)} sections</div>
              </div>
            </div>
            <svg className={`w-5 h-5 transition-transform duration-300 ${subAdminPanelExpanded ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {/* Collapsible Body */}
          <div className={`transition-all duration-300 overflow-hidden ${subAdminPanelExpanded ? 'max-h-[2000px] opacity-100' : 'max-h-0 opacity-0'}`}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 p-5">
              {subAdminSections.map(({ user, sections }) => {
                const totalClasses = sections.reduce((acc, sec) => acc + sec.classes.length, 0);
                const initials = `${user.firstName?.[0] || ''}${user.lastName?.[0] || ''}`.toUpperCase() || user.username?.[0]?.toUpperCase();
                return (
                  <div key={user.id} className="bg-gradient-to-br from-indigo-50 to-violet-50 border border-indigo-100 rounded-2xl p-4 flex flex-col gap-3 hover:shadow-md transition-shadow">
                    {/* Sub-admin identity */}
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white font-black text-sm shadow-md shrink-0">
                        {initials}
                      </div>
                      <div className="min-w-0">
                        <div className="font-black text-gray-900 text-sm truncate">{[user.firstName, user.lastName].filter(Boolean).join(' ') || user.username}</div>
                        <div className="text-[10px] text-indigo-600 font-bold font-mono">@{user.username}</div>
                      </div>
                    </div>

                    {/* Stats row */}
                    <div className="flex gap-2">
                      <div className="flex-1 bg-white rounded-xl px-3 py-2 text-center border border-indigo-100">
                        <div className="text-lg font-black text-indigo-600">{sections.length}</div>
                        <div className="text-[9px] font-black text-gray-400 uppercase tracking-widest">Sections</div>
                      </div>
                      <div className="flex-1 bg-white rounded-xl px-3 py-2 text-center border border-violet-100">
                        <div className="text-lg font-black text-violet-600">{totalClasses}</div>
                        <div className="text-[9px] font-black text-gray-400 uppercase tracking-widest">Classes</div>
                      </div>
                    </div>

                    {/* Sections & classes breakdown */}
                    <div className="flex flex-col gap-2">
                      {sections.map(sec => (
                        <div key={sec.id} className="bg-white rounded-xl px-3 py-2 border border-gray-100">
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="text-[10px] font-black text-indigo-700 uppercase tracking-wide">{sec.name || sec.code}</span>
                            <span className="text-[9px] bg-indigo-100 text-indigo-700 font-black px-2 py-0.5 rounded-full">{sec.classes.length} class{sec.classes.length !== 1 ? 'es' : ''}</span>
                          </div>
                          {sec.classes.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {sec.classes.map(cls => (
                                <span key={cls.id} className="text-[9px] bg-violet-50 text-violet-700 border border-violet-100 font-bold px-2 py-0.5 rounded-full">
                                  {cls.name}{cls.arm ? ` ${cls.arm}` : ''}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className="space-y-10">
        {loading ? (
          <div className="flex justify-center items-center h-64 bg-white rounded-2xl shadow-sm">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
          </div>
        ) : (
          ['admin', 'sub_admin', 'examination_officer', 'attendance_admin', 'principal', 'teacher', 'higher_student', 'accountant', 'parent', 'student'].map(role => {
            const ADMIN_STAFF_ROLES = ['admin', 'sub_admin', 'examination_officer', 'attendance_admin', 'principal', 'accountant'];
            const usersInRole = filteredUsers.filter(u => {
              if (role === 'parent') {
                return u.role === 'parent' || u.parent;
              }
              return u.role === role;
            });
            // 'staff' filter shows all admin-type roles
            if (filter === 'staff' && !ADMIN_STAFF_ROLES.includes(role)) return null;
            if (filter !== 'all' && filter !== 'staff' && filter !== role) return null;
            if (usersInRole.length === 0 && filter !== role && !(filter === 'staff' && ADMIN_STAFF_ROLES.includes(role))) return null;

            const isExpanded = expandedRoles[role] || (filter !== 'all' && filter === role) || (filter === 'staff' && ADMIN_STAFF_ROLES.includes(role));

            return (
              <div key={role} className="bg-white rounded-2xl shadow-xl overflow-hidden border border-gray-100 transition-all hover:shadow-2xl">
                {/* Category Header - Clickable for toggle */}
                <div
                  onClick={() => toggleRole(role)}
                  className={`px-4 sm:px-6 py-4 flex flex-col sm:flex-row justify-between sm:items-center cursor-pointer select-none transition-colors border-b border-white/10 ${role === 'admin' ? 'bg-indigo-600 hover:bg-indigo-700' :
                    role === 'sub_admin' ? 'bg-indigo-500 hover:bg-indigo-600' :
                    role === 'examination_officer' ? 'bg-cyan-600 hover:bg-cyan-700' :
                      role === 'attendance_admin' ? 'bg-fuchsia-600 hover:bg-fuchsia-700' :
                        role === 'principal' ? 'bg-purple-600 hover:bg-purple-700' :
                          role === 'teacher' ? 'bg-blue-600 hover:bg-blue-700' :
                            role === 'higher_student' ? 'bg-teal-600 hover:bg-teal-700' :
                              role === 'accountant' ? 'bg-amber-600 hover:bg-amber-700' :
                                role === 'parent' ? 'bg-rose-600 hover:bg-rose-700' :
                                  'bg-emerald-600 hover:bg-emerald-700'
                    } text-white`}
                >
                  <div className="flex items-center gap-3 mb-3 sm:mb-0">
                    <span className="p-2 bg-white/20 rounded-lg shrink-0">
                      {(role === 'admin' || role === 'sub_admin') ? (
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
                      ) : role === 'examination_officer' ? (
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                      ) : role === 'attendance_admin' ? (
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" /></svg>
                      ) : role === 'principal' ? (
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" /></svg>
                      ) : role === 'teacher' ? (
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" /></svg>
                      ) : role === 'higher_student' ? (
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" /></svg>
                      ) : role === 'accountant' ? (
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                      ) : role === 'parent' ? (
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" /></svg>
                      ) : (
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
                      )}
                    </span>
                    <h2 className="text-sm sm:text-lg font-black uppercase tracking-widest leading-none">Catalog: {role === 'higher_student' ? 'Students in Higher Institution' : `${role}s`}</h2>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-4">
                    <div className="bg-white/20 px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider">
                      {usersInRole.length} Members
                    </div>
                    <svg
                      className={`w-6 h-6 transition-transform duration-300 ${isExpanded ? 'rotate-180' : ''}`}
                      fill="none" stroke="currentColor" viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </div>

                <div className={`transition-all duration-300 ${isExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 overflow-hidden max-h-0'}`} style={isExpanded ? {} : { maxHeight: 0, overflow: 'hidden' }}>
                  <div className="overflow-x-auto">
                    <table className="block md:table min-w-full md:divide-y divide-gray-100">
                      <thead className="hidden md:table-header-group bg-gray-50/50">
                        <tr>
                          <th className="px-6 py-4 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">User Profile</th>
                          <th className="px-6 py-4 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">Role Specifics</th>
                          <th className="px-6 py-4 text-center text-[10px] font-black text-gray-400 uppercase tracking-widest">Status</th>
                          <th className="px-6 py-4 text-right text-[10px] font-black text-gray-400 uppercase tracking-widest">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="block md:table-row-group bg-white md:divide-y divide-gray-50 max-md:p-3 max-md:space-y-3">
                        {usersInRole.length === 0 ? (
                          <tr>
                            <td colSpan="4" className="block md:table-cell px-6 py-10 text-center text-gray-400 italic">No {role}s found matching your search...</td>
                          </tr>
                        ) : (
                          usersInRole.map((user) => (
                            <tr key={user.id} className="block md:table-row relative max-md:p-4 max-md:rounded-2xl max-md:border max-md:border-gray-100 max-md:shadow-sm hover:bg-gray-50 transition-colors group">
                              <td className="block md:table-cell px-0 md:px-6 py-0 md:py-4 max-md:pr-24 md:whitespace-nowrap">
                                <div className="flex items-center">
                                  <div className={`h-11 w-11 shrink-0 rounded-2xl flex items-center justify-center text-white font-black shadow-lg transform transition-transform group-hover:rotate-6 overflow-hidden ${role === 'admin' ? 'bg-indigo-500' :
                                    role === 'sub_admin' ? 'bg-indigo-400' :
                                    role === 'examination_officer' ? 'bg-cyan-500' :
                                      role === 'attendance_admin' ? 'bg-fuchsia-500' :
                                        role === 'principal' ? 'bg-purple-500' :
                                          role === 'teacher' ? 'bg-blue-500' :
                                            role === 'higher_student' ? 'bg-teal-500' :
                                              role === 'accountant' ? 'bg-amber-500' :
                                                role === 'parent' ? 'bg-rose-500' :
                                                  'bg-emerald-500'
                                    }`}>
                                    {(() => {
                                      const photoUrl = user.photoUrl || user.student?.photoUrl || user.teacher?.photoUrl;
                                      return photoUrl ? (
                                        <img src={photoUrl.startsWith('data:') || photoUrl.startsWith('http') ? photoUrl : `${API_BASE_URL}${photoUrl}`} alt="" className="w-full h-full object-cover" />
                                      ) : (
                                        <span>{getInitials(user)}</span>
                                      );
                                    })()}
                                  </div>
                                  <div className="ml-4">
                                    <div className="text-sm font-black text-gray-900 uppercase tracking-tighter">{getDisplayName(user)}</div>
                                    <div className="text-xs text-gray-400 font-mono">@{user.username}</div>
                                  </div>
                                </div>
                              </td>
                              <td className="block md:table-cell px-0 md:px-6 pt-3 pb-0 md:py-4 md:whitespace-nowrap text-sm text-gray-600">
                                {role === 'student' && (
                                  <div className="space-y-1">
                                    <div className="flex items-center gap-1.5"><span className="text-[10px] font-black bg-gray-100 px-1.5 py-0.5 rounded text-gray-500">ADM</span> {user.student?.admissionNumber}</div>
                                    <div className="flex items-center gap-1.5"><span className="text-[10px] font-black bg-gray-100 px-1.5 py-0.5 rounded text-gray-500">CLASS</span> {user.student?.classModel?.name || '---'}</div>
                                  </div>
                                )}
                                {role === 'teacher' && (
                                  <div className="space-y-1">
                                    <div className="flex items-center gap-1.5"><span className="text-[10px] font-black bg-gray-100 px-1.5 py-0.5 rounded text-gray-500">STAFF</span> {user.teacher?.staffId}</div>
                                    <div className="flex items-center gap-1.5"><span className="text-[10px] font-black bg-gray-100 px-1.5 py-0.5 rounded text-gray-500">FLD</span> {user.teacher?.specialization || 'General'}</div>
                                  </div>
                                )}
                                {role === 'higher_student' && (
                                  <div className="space-y-1">
                                    <div className="flex items-center gap-1.5"><span className="text-[10px] font-black bg-gray-100 px-1.5 py-0.5 rounded text-gray-500">HE-ID</span> {user.teacher?.staffId}</div>
                                    <div className="flex items-center gap-1.5"><span className="text-[10px] font-black bg-gray-100 px-1.5 py-0.5 rounded text-gray-500">INST</span> {user.teacher?.specialization || '---'}</div>
                                  </div>
                                )}
                                {role === 'accountant' && <div className="text-amber-700 font-bold text-xs bg-amber-50 px-3 py-1 rounded-full w-fit border border-amber-100 tracking-tight">FINANCIAL DEPT</div>}
                                {role === 'principal' && (
                                  <div className="space-y-1">
                                    <div className="text-purple-700 font-bold text-xs bg-purple-50 px-3 py-1 rounded-full w-fit border border-purple-100 tracking-tight text-center">ACADEMIC PRINCIPAL</div>
                                    <div className="flex items-center gap-1.5"><span className="text-[10px] font-black bg-gray-100 px-1.5 py-0.5 rounded text-gray-500">USER</span> {user.username}</div>
                                  </div>
                                )}
                                {role === 'admin' && <div className="text-indigo-700 font-bold text-xs bg-indigo-50 px-3 py-1 rounded-full w-fit border border-indigo-100 tracking-tight">SYSTEM ADMIN</div>}
                                {role === 'sub_admin' && <div className="text-indigo-700 font-bold text-xs bg-indigo-50 px-3 py-1 rounded-full w-fit border border-indigo-100 tracking-tight">SUB ADMIN</div>}
                                {role === 'attendance_admin' && <div className="text-fuchsia-700 font-bold text-xs bg-fuchsia-50 px-3 py-1 rounded-full w-fit border border-fuchsia-100 tracking-tight text-center">ATTENDANCE & ACCESS</div>}
                                {role === 'parent' && (
                                  <div className="space-y-1">
                                    <div className="text-rose-700 font-bold text-xs bg-rose-50 px-3 py-1 rounded-full w-fit border border-rose-100 tracking-tight">GUARDIAN ACCOUNT</div>
                                    {user.parent?.students?.length > 0 && (
                                      <div className="flex flex-col gap-1 mt-1">
                                        {user.parent.students.map(student => (
                                          <div key={student.id} className="flex items-center gap-1.5" title="Linked Ward">
                                            <span className="text-[10px] font-black bg-gray-100 px-1.5 py-0.5 rounded text-gray-500">WARD</span>
                                            <span className="text-xs text-gray-600 truncate max-w-[150px]">{[student.user?.firstName, student.user?.lastName].filter(p => p && p.trim()).join(' ') || '(Unknown)'}</span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className="block md:table-cell max-md:absolute max-md:top-4 max-md:right-4 px-0 md:px-6 py-0 md:py-4 md:whitespace-nowrap text-center">
                                <span className={`px-3 py-1 inline-flex text-[10px] leading-5 font-black rounded-full border ${user.isActive ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'
                                  }`}>
                                  {user.isActive ? 'ACTIVE' : 'LOCKED'}
                                </span>
                              </td>
                              <td className="block md:table-cell px-0 md:px-6 max-md:mt-3 max-md:pt-3 max-md:border-t max-md:border-gray-100 py-0 md:py-4 md:whitespace-nowrap md:text-right text-sm font-medium">
                                <div className="flex flex-wrap items-center md:justify-end gap-2">
                                  {role === 'student' && (
                                    <Link
                                      to="/dashboard/student-management"
                                      state={{ search: user.student?.admissionNumber }}
                                      className="p-2 bg-emerald-50 border border-emerald-200/80 text-emerald-600 hover:bg-emerald-100 hover:text-emerald-700 rounded-xl transition-all shadow-sm flex items-center justify-center min-w-[36px] min-h-[36px] max-md:px-3 max-md:gap-1.5"
                                      title="Manage Full Profile"
                                    >
                                      <svg className="w-5 h-5 shrink-0 stroke-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M10 6H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V8a2 2 0 00-2-2h-5m-4 0V5a2 2 0 114 0v1m-4 0c0 .884-.896 1.75-2.129 2.25M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                                      </svg>
                                    <span className="md:hidden text-xs font-bold">Profile</span>
</Link>
                                  )}
                                  {user.id !== currentUser?.id && (
                                    <>
                                      <button
                                        onClick={() => handleEdit(user)}
                                        className="p-2 bg-blue-50 border border-blue-200/80 text-blue-600 hover:bg-blue-100 hover:text-blue-700 rounded-xl transition-all shadow-sm flex items-center justify-center min-w-[36px] min-h-[36px] max-md:px-3 max-md:gap-1.5"
                                        title="Edit User & Permissions"
                                      >
                                        <svg className="w-5 h-5 shrink-0 stroke-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                        </svg>
                                      <span className="md:hidden text-xs font-bold">Edit</span>
</button>
                                      {currentUser?.role !== 'sub_admin' && ['admin', 'sub_admin', 'principal', 'examination_officer', 'attendance_admin', 'superadmin'].includes(currentUser?.role) && user.role !== 'superadmin' && (
                                        <button
                                          onClick={() => handleImpersonate(user.id)}
                                          className="p-2 bg-indigo-50 border border-indigo-200/80 text-indigo-600 hover:bg-indigo-100 hover:text-indigo-700 rounded-xl transition-all shadow-sm flex items-center justify-center min-w-[36px] min-h-[36px] max-md:px-3 max-md:gap-1.5"
                                          title="Ghost Login (Login As)"
                                        >
                                          <svg className="w-5 h-5 shrink-0 stroke-indigo-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                                          </svg>
                                        <span className="md:hidden text-xs font-bold">Login as</span>
</button>
                                      )}
                                      <button
                                        onClick={() => handleDeactivateToggle(user.id)}
                                        disabled={deactivating === user.id}
                                        className={`p-2 border rounded-xl transition-all shadow-sm flex items-center justify-center min-w-[36px] min-h-[36px] max-md:px-3 max-md:gap-1.5 ${
                                          user.isActive
                                            ? 'bg-amber-50 border-amber-200/80 text-amber-600 hover:bg-amber-100 hover:text-amber-700'
                                            : 'bg-emerald-50 border-emerald-200/80 text-emerald-600 hover:bg-emerald-100 hover:text-emerald-700'
                                        }`}
                                        title={user.isActive ? 'Deactivate User' : 'Activate User'}
                                      >
                                        {deactivating === user.id ? (
                                          <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
                                          </svg>
                                        ) : user.isActive ? (
                                          <svg className="w-5 h-5 shrink-0 stroke-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                                          </svg>
                                        ) : (
                                          <svg className="w-5 h-5 shrink-0 stroke-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                          </svg>
                                        )}
                                      <span className="md:hidden text-xs font-bold">{user.isActive ? 'Deactivate' : 'Activate'}</span>
</button>
                                      <button
                                        onClick={() => handleDeleteClick(user.id)}
                                        className="p-2 bg-rose-50 border border-rose-200/80 text-rose-600 hover:bg-rose-100 hover:text-rose-700 rounded-xl transition-all shadow-sm flex items-center justify-center min-w-[36px] min-h-[36px] max-md:px-3 max-md:gap-1.5"
                                        title="Delete"
                                      >
                                        <svg className="w-5 h-5 shrink-0 stroke-rose-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                        </svg>
                                      <span className="md:hidden text-xs font-bold">Delete</span>
</button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm overflow-y-auto h-full w-full z-[100] flex items-center justify-center p-4">
          <div className="relative bg-white shadow-2xl rounded-[2.5rem] w-full max-w-sm sm:max-w-md p-6 sm:p-10 transform animate-in zoom-in-95 duration-300 border border-gray-100 my-8">
            <div className="flex justify-between items-center mb-8">
              <button onClick={closeModal} className="text-gray-400 hover:text-gray-600 transition-colors">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            
            <form onSubmit={handleSubmit} className="space-y-5" autoComplete="off">
              <div className="flex items-center space-x-4 mb-4 bg-gray-50/50 p-4 rounded-2xl border-2 border-dashed border-gray-100">
                <div className="flex-shrink-0">
                  {photoPreview ? (
                    <img src={photoPreview} alt="Preview" className="w-16 h-16 rounded-full object-cover border-2 border-primary" />
                  ) : (
                    <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center text-gray-400">
                      <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
                    </div>
                  )}
                </div>
                <div className="flex-1">
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">Profile Photo (Optional)</label>
                  <input type="file" accept="image/*" onChange={handlePhotoChange} className="w-full text-xs text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-[10px] file:font-black file:bg-primary/10 file:text-primary hover:file:bg-primary/20 transition-all" />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">Account Category</label>
                <select name="role" value={formData.role} onChange={handleInputChange} disabled={Boolean(editingUser) && currentUser?.role !== 'admin'} className="w-full border-2 border-gray-100 rounded-2xl py-3 px-4 bg-gray-50 font-black focus:ring-4 focus:ring-primary/10 outline-none appearance-none transition-all disabled:opacity-60">
                  {canManage(currentUser?.role, 'teacher') && <option value="teacher">Instructor / Teacher</option>}
                  {canManage(currentUser?.role, 'higher_student') && <option value="higher_student">Student in Higher Institution</option>}
                  {canManage(currentUser?.role, 'examination_officer') && <option value="examination_officer">Examination Officer</option>}
                  {canManage(currentUser?.role, 'attendance_admin') && <option value="attendance_admin">Attendance & Access Admin</option>}
                  {canManage(currentUser?.role, 'accountant') && <option value="accountant">Financial Accountant</option>}
                  {canManage(currentUser?.role, 'principal') && <option value="principal">School Principal</option>}
                  {canManage(currentUser?.role, 'sub_admin') && <option value="sub_admin">Sub Admin</option>}
                  {(currentUser?.role === 'admin' && !editingUser) && <option value="admin">System Admin</option>}
                  {Boolean(editingUser) && !canManage(currentUser?.role, formData.role) && <option value={formData.role}>{formData.role}</option>}
                </select>
                {/* Singleton role warning */}
                {!editingUser && ['admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin'].includes(formData.role) && (() => {
                  const roleLabel = formData.role === 'admin' ? 'System Admin' : formData.role === 'principal' ? 'School Principal' : formData.role === 'examination_officer' ? 'Examination Officer' : formData.role === 'attendance_admin' ? 'Attendance & Access Admin' : 'Financial Accountant';
                  const already = users.some(u => u.role === formData.role);
                  return already ? (
                    <div className="mt-2 flex items-start gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
                      <svg className="w-4 h-4 text-red-500 mt-0.5 shrink-0" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" /></svg>
                      <p className="text-[11px] font-bold text-red-700">A <span className="uppercase">{roleLabel}</span> account already exists for this school. Only one is allowed.</p>
                    </div>
                  ) : null;
                })()}
              </div>

              {/* Sub-Admin Permission Presets & Checkboxes + Section Access */}
              {formData.role === 'sub_admin' && (
                <>
                  <div className="mt-2 mb-1">
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Module Permissions</label>
                  
                  {/* Preset Buttons */}
                  <div className="flex flex-wrap gap-2 mb-3">
                    <button type="button" onClick={() => setFormData(prev => ({ ...prev, permissions: ['students','users','classes','subjects','teacher_assignment','results','report_cards','examinations','results_management','attendance','fees','lesson_plans','resources','cbt','homework','certificates','testimonials','gallery','timetable','hr','notices','promotions','analytics','id_cards','settings','calendar','admissions','departments'] }))}
                      className="text-[10px] font-black px-3 py-1.5 rounded-xl bg-green-100 text-green-700 hover:bg-green-200 transition-all"
                    >✅ Full Access</button>
                    <button type="button" onClick={() => setFormData(prev => ({ ...prev, permissions: ['students','classes','subjects','results','report_cards','attendance','lesson_plans','homework'] }))}
                      className="text-[10px] font-black px-3 py-1.5 rounded-xl bg-blue-100 text-blue-700 hover:bg-blue-200 transition-all"
                    >📚 Academics Only</button>
                    <button type="button" onClick={() => setFormData(prev => ({ ...prev, permissions: ['fees','hr'] }))}
                      className="text-[10px] font-black px-3 py-1.5 rounded-xl bg-purple-100 text-purple-700 hover:bg-purple-200 transition-all"
                    >💰 Finance & HR</button>
                    <button type="button" onClick={() => setFormData(prev => ({ ...prev, permissions: ['students','users','attendance','notices'] }))}
                      className="text-[10px] font-black px-3 py-1.5 rounded-xl bg-amber-100 text-amber-700 hover:bg-amber-200 transition-all"
                    >👥 Student Affairs</button>
                    <button type="button" onClick={() => setFormData(prev => ({ ...prev, permissions: [] }))}
                      className="text-[10px] font-black px-3 py-1.5 rounded-xl bg-red-100 text-red-700 hover:bg-red-200 transition-all"
                    >🚫 Clear All</button>
                  </div>

                  {/* Checkbox Grid */}
                  <div className="grid grid-cols-3 gap-x-3 gap-y-1.5 bg-gray-50 rounded-2xl p-3 border border-gray-100 max-h-[200px] overflow-y-auto">
                    {[
                      { key: 'students', label: '👨🎓 Students' },
                      { key: 'users', label: '👥 Users' },
                      { key: 'classes', label: '🏫 Classes' },
                      { key: 'subjects', label: '📚 Subjects' },
                      { key: 'teacher_assignment', label: '📋 Teacher Assign' },
                      { key: 'results', label: '📝 Results Entry' },
                      { key: 'report_cards', label: '📄 Report Cards' },
                      { key: 'examinations', label: '🎯 Examinations' },
                      { key: 'results_management', label: '📊 Results Mgmt' },
                      { key: 'attendance', label: '📅 Attendance' },
                      { key: 'fees', label: '💰 School Fees' },
                      { key: 'lesson_plans', label: '📖 Lesson Plans' },
                      { key: 'resources', label: '📂 Resources' },
                      { key: 'cbt', label: '💻 CBT Exams' },
                      { key: 'homework', label: '📝 Homework' },
                      { key: 'certificates', label: '🏆 Certificates' },
                      { key: 'testimonials', label: '📜 Testimonials' },
                      { key: 'gallery', label: '🖼️ Gallery' },
                      { key: 'timetable', label: '🕐 Timetable' },
                      { key: 'hr', label: '🧑💼 HR Management' },
                      { key: 'notices', label: '📢 Notices' },
                      { key: 'promotions', label: '🎓 Promotions' },
                      { key: 'analytics', label: '📈 Analytics' },
                      { key: 'id_cards', label: '🪪 ID Cards' },
                      { key: 'settings', label: '⚙️ Settings' },
                      { key: 'calendar', label: '📅 Calendar' },
                      { key: 'admissions', label: '🎒 Admissions' },
                      { key: 'departments', label: '🏛️ Departments' }
                    ].map(({ key, label }) => (
                      <label key={key} className="flex items-center gap-1.5 cursor-pointer group">
                        <input
                          type="checkbox"
                          checked={formData.permissions?.includes(key)}
                          onChange={(e) => {
                            setFormData(prev => ({
                              ...prev,
                              permissions: e.target.checked
                                ? [...(prev.permissions || []), key]
                                : (prev.permissions || []).filter(p => p !== key)
                            }));
                          }}
                          className="w-3.5 h-3.5 rounded accent-blue-600"
                        />
                        <span className="text-[10px] font-bold text-gray-600 group-hover:text-gray-900 transition-colors">{label}</span>
                      </label>
                    ))}
                  </div>
                  <p className="text-[9px] text-gray-400 mt-1.5 ml-1">Selected: {formData.permissions?.length || 0} modules</p>
                </div>

                {/* Section Access */}
                <div className="mt-3">
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Section Access</label>
                  {sections.length === 0 ? (
                    <p className="text-[10px] text-gray-400 italic ml-1">No sections found. Create sections in Settings first.</p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 bg-gray-50 rounded-2xl p-3 border border-gray-100">
                      {sections.map(section => (
                        <label key={section.id} className="flex items-center gap-2 cursor-pointer group">
                          <input
                            type="checkbox"
                            checked={selectedSections.includes(section.id)}
                            onChange={(e) => {
                              setSelectedSections(prev =>
                                e.target.checked
                                  ? [...prev, section.id]
                                  : prev.filter(id => id !== section.id)
                              );
                            }}
                            className="w-3.5 h-3.5 rounded accent-blue-600"
                          />
                          <span className="text-[10px] font-bold text-gray-700 group-hover:text-gray-900 transition-colors">
                            {section.name}{section.code ? ` (${section.code})` : ''}
                          </span>
                          {section.classes?.length > 0 && (
                            <span className="text-[9px] text-gray-400">{section.classes.length} class{section.classes.length !== 1 ? 'es' : ''}</span>
                          )}
                        </label>
                      ))}
                    </div>
                  )}
                  <p className="text-[9px] text-gray-400 mt-1.5 ml-1">
                    {selectedSections.length === 0 ? '⚠ No sections selected — sub-admin will have access to all sections' : `✅ ${selectedSections.length} section${selectedSections.length !== 1 ? 's' : ''} selected`}
                  </p>
                </div>
                </>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">First Name</label>
                  <input type="text" name="firstName" required value={formData.firstName} onChange={handleInputChange} placeholder="First" className="w-full border-2 border-gray-100 rounded-2xl py-2 px-3 focus:ring-4 focus:ring-primary/10 outline-none font-black transition-all text-xs" />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">Middle Name</label>
                  <input type="text" name="middleName" value={formData.middleName} onChange={handleInputChange} placeholder="Middle" className="w-full border-2 border-gray-100 rounded-2xl py-2 px-3 focus:ring-4 focus:ring-primary/10 outline-none font-black transition-all text-xs" />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">Last Name</label>
                  <input type="text" name="lastName" required value={formData.lastName} onChange={handleInputChange} placeholder="Last" className="w-full border-2 border-gray-100 rounded-2xl py-2 px-3 focus:ring-4 focus:ring-primary/10 outline-none font-black transition-all text-xs" />
                </div>
              </div>
              {editingUser && (
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">Identifier @Username</label>
                  <input type="text" name="username" required value={formData.username} onChange={handleInputChange} className="w-full border-2 border-gray-100 rounded-2xl py-3 px-4 bg-gray-100 font-black outline-none" />
                </div>
              )}
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">Secure Password</label>
                <input type="password" name="password" value={formData.password} onChange={handleInputChange} autoComplete="new-password" placeholder={editingUser ? "••••••••" : "Enter secure password"} className="w-full border-2 border-gray-100 rounded-2xl py-3 px-4 focus:ring-4 focus:ring-primary/10 outline-none font-black transition-all" />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">Email Connection</label>
                  <input type="email" name="email" value={formData.email} onChange={handleInputChange} autoComplete="off" placeholder="user@example.com" className="w-full border-2 border-gray-100 rounded-2xl py-3 px-4 focus:ring-4 focus:ring-primary/10 outline-none font-black transition-all" />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">Phone Number</label>
                  <input type="text" name="phone" value={formData.phone} onChange={handleInputChange} placeholder="08012345678" className="w-full border-2 border-gray-100 rounded-2xl py-3 px-4 focus:ring-4 focus:ring-primary/10 outline-none font-black transition-all" />
                </div>
              </div>

              {/* Student Specific Fields */}
              {formData.role === 'student' && (
                <div className="space-y-4 pt-4 border-t border-gray-100">
                  <h4 className="text-[10px] font-black text-primary uppercase tracking-widest ml-1">Student Particulars</h4>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">Admission Number</label>
                      <input type="text" name="admissionNumber" value={formData.admissionNumber} onChange={handleInputChange} className="w-full border-2 border-gray-100 rounded-2xl py-3 px-4 focus:ring-4 focus:ring-primary/10 outline-none font-black" />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">Class</label>
                      <select name="classId" value={formData.classId} onChange={handleInputChange} className="w-full border-2 border-gray-100 rounded-2xl py-3 px-4 focus:ring-4 focus:ring-primary/10 outline-none font-black">
                        <option value="">Unassigned</option>
                        {classes.map(c => (
                          <option key={c.id} value={c.id}>{c.name} {c.arm}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">Parent Name</label>
                      <input type="text" name="parentGuardianName" value={formData.parentGuardianName} onChange={handleInputChange} className="w-full border-2 border-gray-100 rounded-2xl py-3 px-4 focus:ring-4 focus:ring-primary/10 outline-none font-black" />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">Parent Phone</label>
                      <input type="text" name="parentPhone" value={formData.parentPhone} onChange={handleInputChange} className="w-full border-2 border-gray-100 rounded-2xl py-3 px-4 focus:ring-4 focus:ring-primary/10 outline-none font-black" />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">Parent Email</label>
                    <input type="email" name="parentEmail" value={formData.parentEmail} onChange={handleInputChange} className="w-full border-2 border-gray-100 rounded-2xl py-3 px-4 focus:ring-4 focus:ring-primary/10 outline-none font-black" />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">Gender</label>
                      <select name="gender" value={formData.gender} onChange={handleInputChange} className="w-full border-2 border-gray-100 rounded-2xl py-3 px-4 focus:ring-4 focus:ring-primary/10 outline-none font-black">
                        <option value="">Select</option>
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">DOB</label>
                      <input type="date" name="dateOfBirth" value={formData.dateOfBirth} onChange={handleInputChange} className="w-full border-2 border-gray-100 rounded-2xl py-3 px-4 focus:ring-4 focus:ring-primary/10 outline-none font-black" />
                    </div>
                  </div>

                  <div className="flex items-center gap-3 py-2 bg-blue-50/50 p-4 rounded-2xl border-2 border-dashed border-blue-100">
                    <input type="checkbox" id="isScholarship" checked={formData.isScholarship} onChange={(e) => setFormData(prev => ({ ...prev, isScholarship: e.target.checked }))} className="w-6 h-6 accent-primary rounded-lg" />
                    <label htmlFor="isScholarship" className="text-xs font-black text-blue-700 uppercase tracking-tight">On Scholarship (Fees Exempt)</label>
                  </div>
                  {!formData.isScholarship && (
                    <div>
                      <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">Partial Fee Discount (₦)</label>
                      <input 
                        type="number" 
                        min="0"
                        placeholder="e.g. 50000"
                        value={formData.feeDiscount} 
                        onChange={(e) => setFormData(prev => ({ ...prev, feeDiscount: e.target.value }))} 
                        className="w-full border-2 border-gray-100 rounded-2xl py-3 px-4 focus:ring-4 focus:ring-primary/10 outline-none font-black"
                      />
                    </div>
                  )}
                </div>
              )}
              {(formData.role === 'teacher' || formData.role === 'higher_student' || (editingUser && (editingUser.role === 'teacher' || editingUser.role === 'higher_student'))) && (
                <>
                  <div>
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5 ml-1">
                      {formData.role === 'higher_student' ? 'Higher Institution & Course' : 'Specialization / Subject Area'}
                    </label>
                    <input
                      type="text"
                      name="specialization"
                      value={formData.specialization}
                      onChange={handleInputChange}
                      placeholder={formData.role === 'higher_student' ? "e.g., B.Sc Computer Science at University of Lagos" : "e.g., Mathematics, English, Science"}
                      className="w-full border-2 border-gray-100 rounded-2xl py-3 px-4 focus:ring-4 focus:ring-primary/10 outline-none font-black transition-all"
                    />
                  </div>
                </>
              )}
              {editingUser && (
                <div className="flex items-center gap-3 py-2 bg-gray-50 p-4 rounded-2xl border-2 border-dashed border-gray-100">
                  <input type="checkbox" id="isActive" checked={formData.isActive} onChange={(e) => setFormData(prev => ({ ...prev, isActive: e.target.checked }))} className="w-6 h-6 accent-primary rounded-lg" />
                  <label htmlFor="isActive" className="text-sm font-black text-gray-700 uppercase tracking-tight">Active Status Locked</label>
                </div>
              )}
              <div className="flex gap-4 pt-4">
                <button type="button" onClick={closeModal} className="flex-1 bg-gray-100 text-gray-600 font-black py-4 rounded-2xl hover:bg-gray-200 transition-all uppercase text-xs tracking-widest">Cancel</button>
                <button
                  type="submit"
                  disabled={!editingUser && ['admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin'].includes(formData.role) && users.some(u => u.role === formData.role)}
                  className="flex-1 bg-primary text-white font-black py-4 rounded-2xl hover:scale-[1.02] active:scale-95 transition-all shadow-xl shadow-primary/20 uppercase text-xs tracking-widest disabled:opacity-40 disabled:cursor-not-allowed disabled:scale-100"
                >Confirm</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {generatedCredentials && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-xl flex items-center justify-center z-[100] p-4 print:hidden">
          <div className="bg-white p-10 rounded-[3rem] w-full max-w-sm shadow-2xl relative border-4 border-primary/20">
            <h2 className="text-3xl font-black mb-1 text-center text-primary uppercase tracking-tighter">Accredited!</h2>
            <p className="text-center text-gray-400 text-[10px] font-black uppercase tracking-[0.3em] mb-10">Access Protocol Ready</p>
            <div className="space-y-6 mb-10">
              <div className="text-center">
                <p className="text-[10px] font-black text-gray-300 uppercase mb-1">Target Account</p>
                <p className="text-xl font-black text-gray-800 uppercase leading-none">{generatedCredentials.name}</p>
              </div>
              <div className="bg-gray-50 p-6 rounded-[2rem] text-center border-2 border-gray-100">
                <p className="text-[10px] font-black text-primary uppercase mb-2">Handle</p>
                <p className="text-2xl font-black font-mono tracking-tighter mb-4">{generatedCredentials.username}</p>
                <p className="text-[10px] font-black text-rose-500 uppercase mb-2">Secret Code</p>
                <p className="text-4xl font-black font-mono tracking-widest text-rose-600">{generatedCredentials.password}</p>
              </div>
            </div>
            <div className="flex flex-col gap-3">
              <button onClick={handlePrintCredentials} className="w-full bg-primary text-white py-5 rounded-3xl font-black text-lg shadow-2xl shadow-primary/30 hover:scale-[1.03] transition-all">PRINT PASS</button>
              <button onClick={() => setGeneratedCredentials(null)} className="w-full text-gray-400 font-black py-3 uppercase text-[10px] tracking-widest hover:text-gray-600 transition-colors">Dismiss Information</button>
            </div>
          </div>
        </div>
      )}

      {/* Print-only View */}
      {generatedCredentials && (
        <div className="hidden print:flex print:fixed print:inset-0 print:bg-white print:z-[9999] print:items-center print:justify-center print:p-8">
          <div className="w-full text-gray-900 border-[8px] border-primary/10 rounded-[3rem] bg-white max-w-4xl mx-auto p-12 shadow-2xl">
            <div className="flex justify-between items-center mb-10 border-b-4 border-gray-100 pb-8">
              <div className="flex items-center gap-6">
                {logoUrl ? (
                  <img src={logoUrl} alt="Logo" className="w-20 h-20 object-contain" />
                ) : (
                  <div className="w-20 h-20 rounded-2xl bg-primary/10 flex items-center justify-center">
                    <span className="text-3xl font-black text-primary">{schoolName.substring(0, 2).toUpperCase()}</span>
                  </div>
                )}
                <div>
                  <h1 className="text-2xl font-black uppercase tracking-tighter text-gray-900 mb-1">{schoolName}</h1>
                  <h2 className="text-sm font-bold text-gray-500 uppercase tracking-widest">Security ID - Official Credentials</h2>
                </div>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-black uppercase text-gray-400 mb-1">Generation Date</p>
                <p className="text-lg font-black text-gray-900">{new Date().toLocaleDateString()}</p>
              </div>
            </div>

            <div className="flex gap-8 mb-10">
              <div className="flex-1 bg-gray-50 p-8 rounded-[2rem] border-2 border-gray-100">
                <p className="text-[10px] font-black text-gray-400 uppercase mb-2 tracking-widest">Account Holder</p>
                <p className="text-2xl font-black text-gray-900 uppercase tracking-tighter break-all">{generatedCredentials?.name}</p>
              </div>
              <div className="flex-1 bg-gray-50 p-8 rounded-[2rem] border-2 border-gray-100">
                <p className="text-[10px] font-black text-gray-400 uppercase mb-2 tracking-widest">Access Role</p>
                <p className="text-2xl font-black text-primary uppercase tracking-tighter">{generatedCredentials?.role}</p>
              </div>
            </div>

            <div className="bg-gray-900 text-white p-12 rounded-[3rem] text-center shadow-inner">
              <p className="text-[10px] font-black text-white/30 uppercase mb-8 tracking-[1em]">Authentication Payload</p>
              <div className="flex gap-6 mb-2">
                <div className="flex-1 border-r border-white/10 px-4">
                  <p className="text-[10px] font-black uppercase opacity-40 mb-2">Username</p>
                  <p className="text-2xl font-mono font-black tracking-tighter break-all">{generatedCredentials?.username}</p>
                </div>
                <div className="flex-1 px-4">
                  <p className="text-[10px] font-black uppercase opacity-40 mb-2">Access Key</p>
                  <p className="text-2xl font-mono font-black text-rose-400 tracking-[0.2em] break-all">{generatedCredentials?.password}</p>
                </div>
              </div>
            </div>

            <div className="mt-10 text-center">
              <p className="text-[10px] font-black text-gray-400 uppercase max-w-md mx-auto leading-relaxed">Please update your password immediately after initial login. Keep this document in a safe environment.</p>
            </div>
          </div>
        </div>
      )}
      {/* Delete Confirmation Modal */}
      {deleteModal.show && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto">
            {/* Header */}
            <div className="p-6 border-b border-gray-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-red-100 rounded-full flex items-center justify-center">
                  <svg className="w-5 h-5 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" /></svg>
                </div>
                <div>
                  <h3 className="text-lg font-bold text-gray-900">Delete User</h3>
                  <p className="text-sm text-gray-500">{deleteModal.userName}</p>
                </div>
              </div>
            </div>

            {/* Content */}
            <div className="p-6">
              {deleteModal.loading ? (
                <div className="flex flex-col items-center gap-3 py-8">
                  <svg className="w-8 h-8 animate-spin text-gray-400" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path></svg>
                  <p className="text-sm text-gray-500">Checking dependencies...</p>
                </div>
              ) : deleteModal.dependencies?.hasDependencies ? (
                <>
                  {/* Warning Banner */}
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-4">
                    <div className="flex items-start gap-3">
                      <svg className="w-5 h-5 text-amber-600 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" /></svg>
                      <div>
                        <p className="text-sm font-bold text-amber-800">This user has active responsibilities!</p>
                        <p className="text-xs text-amber-700 mt-1">Deleting will permanently remove all associated data. Consider deactivating instead.</p>
                      </div>
                    </div>
                  </div>

                  {/* Dependencies List */}
                  <div className="bg-gray-50 rounded-xl p-4 mb-4">
                    <p className="text-xs font-bold text-gray-500 uppercase mb-3">Linked Records ({deleteModal.dependencies.totalDependencies})</p>
                    <div className="space-y-2">
                      {Object.entries(deleteModal.dependencies.dependencies || {}).filter(([key]) => key !== 'classTeacherDetails').map(([key, value]) => (
                        <div key={key} className="flex justify-between items-center text-sm">
                          <span className="text-gray-600">{key.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase())}</span>
                          <span className="font-bold text-gray-900 bg-white px-2 py-0.5 rounded">{value}</span>
                        </div>
                      ))}
                    </div>
                    {deleteModal.dependencies.dependencies?.classTeacherDetails && (
                      <div className="mt-3 pt-3 border-t border-gray-200">
                        <p className="text-xs font-bold text-gray-500 mb-1">Class Teacher For:</p>
                        <div className="flex flex-wrap gap-1">
                          {deleteModal.dependencies.dependencies.classTeacherDetails.map((cls, i) => (
                            <span key={i} className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-medium">{cls}</span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Deactivation Recommendation */}
                  <div className="bg-green-50 border border-green-200 rounded-xl p-4 mb-4">
                    <p className="text-sm font-bold text-green-800 mb-1">✓ Recommended: Deactivate Instead</p>
                    <p className="text-xs text-green-700">Deactivating preserves all data and allows reactivation later. The user will be unable to log in.</p>
                    <button
                      onClick={() => {
                        handleDeactivateToggle(deleteModal.userId);
                        setDeleteModal({ show: false, userId: null, userName: '', loading: false, dependencies: null, confirmName: '', forceDeleting: false });
                      }}
                      className="mt-3 w-full bg-green-600 text-white text-sm font-bold py-2.5 px-4 rounded-xl hover:bg-green-700 transition-all"
                    >
                      Deactivate User Instead
                    </button>
                  </div>

                  {/* Force Delete Section */}
                  <div className="border border-red-200 rounded-xl p-4">
                    <p className="text-sm font-bold text-red-700 mb-2">⚠ Permanent Deletion</p>
                    <p className="text-xs text-gray-600 mb-3">
                      Type <span className="font-bold text-red-600">"{deleteModal.userName}"</span> to confirm permanent deletion:
                    </p>
                    <input
                      type="text"
                      value={deleteModal.confirmName}
                      onChange={(e) => setDeleteModal(prev => ({ ...prev, confirmName: e.target.value }))}
                      placeholder="Type user's name to confirm..."
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500"
                    />
                    <button
                      onClick={handleForceDelete}
                      disabled={deleteModal.confirmName.trim().toLowerCase() !== deleteModal.userName.trim().toLowerCase() || deleteModal.forceDeleting}
                      className="mt-3 w-full bg-red-600 text-white text-sm font-bold py-2.5 px-4 rounded-xl hover:bg-red-700 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {deleteModal.forceDeleting ? 'Deleting...' : 'Delete Permanently'}
                    </button>
                  </div>
                </>
              ) : (
                /* No dependencies — simple confirmation */
                <div>
                  <p className="text-sm text-gray-600 mb-4">
                    This user has no active responsibilities. Are you sure you want to permanently delete <span className="font-bold">{deleteModal.userName}</span>?
                  </p>
                  <p className="text-xs text-gray-400 mb-4">This action cannot be undone.</p>
                  <div className="flex gap-3">
                    <button
                      onClick={() => setDeleteModal({ show: false, userId: null, userName: '', loading: false, dependencies: null, confirmName: '', forceDeleting: false })}
                      className="flex-1 bg-gray-100 text-gray-700 text-sm font-bold py-2.5 px-4 rounded-xl hover:bg-gray-200 transition-all"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleSimpleDelete}
                      disabled={deleteModal.forceDeleting}
                      className="flex-1 bg-red-600 text-white text-sm font-bold py-2.5 px-4 rounded-xl hover:bg-red-700 transition-all disabled:opacity-50"
                    >
                      {deleteModal.forceDeleting ? 'Deleting...' : 'Delete User'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Footer — Cancel Button (shown when dependencies exist) */}
            {!deleteModal.loading && deleteModal.dependencies?.hasDependencies && (
              <div className="px-6 pb-6">
                <button
                  onClick={() => setDeleteModal({ show: false, userId: null, userName: '', loading: false, dependencies: null, confirmName: '', forceDeleting: false })}
                  className="w-full bg-gray-100 text-gray-700 text-sm font-bold py-2.5 px-4 rounded-xl hover:bg-gray-200 transition-all"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default UserManagement;
