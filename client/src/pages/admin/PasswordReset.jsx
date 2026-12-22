import React, { useState, useEffect } from 'react';
import { api } from '../../api';
import useSchoolSettings from '../../hooks/useSchoolSettings';

/* ─────────────────────────── helpers ─────────────────────────── */
const generateRandomPassword = () => {
  const charset = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*';
  return Array.from({ length: 8 }, () => charset[Math.floor(Math.random() * charset.length)]).join('');
};

// Easy to read out or type: no 0/O, 1/l/I
const generateReadablePassword = () => {
  const charset = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint32Array(8);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, b => charset[b % charset.length]).join('');
};

const timeAgo = (value) => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60000));
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs} h ago`;
  return `${Math.round(hrs / 24)} days ago`;
};

const ROLE_LABEL = {
  teacher: 'Teacher',
  admin: 'Admin',
  sub_admin: 'Sub-Admin',
  principal: 'Principal',
  accountant: 'Accountant',
  examination_officer: 'Exam Officer',
  attendance_admin: 'Attendance Admin',
};

const ROLE_COLOR = {
  admin:               'bg-red-100 text-red-800',
  teacher:             'bg-blue-100 text-blue-800',
  student:             'bg-green-100 text-green-800',
  accountant:          'bg-purple-100 text-purple-800',
  parent:              'bg-orange-100 text-orange-800',
  sub_admin:           'bg-indigo-100 text-indigo-800',
  principal:           'bg-pink-100 text-pink-800',
  examination_officer: 'bg-yellow-100 text-yellow-800',
  attendance_admin:    'bg-teal-100 text-teal-800',
};

/* ─────────────────────────── component ─────────────────────────── */
const PasswordReset = () => {
  const [activeTab, setActiveTab] = useState('individual'); // 'individual' | 'bulk'

  /* ── individual state ── */
  const [users, setUsers]               = useState([]);
  const [filteredUsers, setFilteredUsers] = useState([]);
  const [searchTerm, setSearchTerm]     = useState('');
  const [selectedUser, setSelectedUser] = useState(null);
  const [showResetModal, setShowResetModal]           = useState(false);
  const [newPassword, setNewPassword]   = useState('');
  const [showCredentialsModal, setShowCredentialsModal] = useState(false);
  const [resetCredentials, setResetCredentials]       = useState(null);
  const [loadingIndividual, setLoadingIndividual]     = useState(false);
  const [requests, setRequests]   = useState([]);
  const [expandedRoles, setExpandedRoles] = useState(['admin', 'teacher', 'accountant', 'parent', 'student']);

  /* ── bulk state ── */
  const [bulkRole, setBulkRole]         = useState('teacher');
  const [bulkResults, setBulkResults]   = useState([]);
  const [bulkLoading, setBulkLoading]   = useState(false);
  const [bulkDone, setBulkDone]         = useState(false);
  const [bulkSummary, setBulkSummary]   = useState(null);
  const [bulkSearch, setBulkSearch]     = useState('');
  const [showBulkConfirm, setShowBulkConfirm] = useState(false);


  const { settings: schoolSettings } = useSchoolSettings();

  /* ── fetch users ── */
  useEffect(() => { fetchAllUsers(); fetchRequests(); }, []);

  useEffect(() => {
    if (searchTerm) {
      setFilteredUsers(users.filter(u =>
        u.firstName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        u.lastName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        u.username.toLowerCase().includes(searchTerm.toLowerCase()) ||
        u.email?.toLowerCase().includes(searchTerm.toLowerCase())
      ));
    } else {
      setFilteredUsers(users);
    }
  }, [searchTerm, users]);

  const fetchAllUsers = async () => {
    try {
      const res  = await api.get('/api/users');
      const data = await res.json();
      setUsers(data);
      setFilteredUsers(data);
    } catch {
      alert('Failed to fetch users');
    }
  };

  /* ── password reset requests (people who asked the school to reset them) ── */
  const fetchRequests = async () => {
    try {
      const res = await api.get('/api/auth/password-reset-requests');
      if (res.ok) setRequests(await res.json());
    } catch { /* the list is optional, the page still works */ }
  };

  const startResetFromRequest = (request) => {
    const user = users.find(u => u.id === request.userId) ||
      { id: request.userId, firstName: request.name, lastName: '', username: request.username, role: request.role };
    setSelectedUser(user);
    setNewPassword(generateReadablePassword());
    setShowResetModal(true);
  };

  const dismissRequest = async (request) => {
    try {
      await api.post(`/api/auth/password-reset-requests/${request.id}/dismiss`, {});
    } catch { /* ignore, the list is refreshed below */ }
    fetchRequests();
  };

  /* ─── individual reset ─── */
  const handleResetPassword = async () => {
    if (!selectedUser || !newPassword || newPassword.length < 6) return;
    setLoadingIndividual(true);
    try {
      const res    = await api.post('/api/auth/reset-password', { userId: selectedUser.id, newPassword });
      const result = await res.json();
      if (res.ok) {
        setResetCredentials({ name: `${selectedUser.firstName} ${selectedUser.lastName}`, username: result.username, password: result.temporaryPassword, role: selectedUser.role });
        setShowResetModal(false);
        setShowCredentialsModal(true);
        setNewPassword('');
        setSelectedUser(null);
        fetchRequests();
      } else {
        alert(result.error || 'Failed to reset password');
      }
    } catch { alert('Failed to reset password'); }
    finally { setLoadingIndividual(false); }
  };

  const toggleRole = (role) => setExpandedRoles(prev => prev.includes(role) ? prev.filter(r => r !== role) : [...prev, role]);

  /* ─── bulk generate ─── */
  const handleBulkGenerate = async () => {
    setShowBulkConfirm(false);
    setBulkLoading(true);
    setBulkDone(false);
    setBulkResults([]);
    setBulkSummary(null);
    try {
      const res  = await api.post('/api/auth/bulk-reset-passwords', { role: bulkRole });
      const data = await res.json();
      if (res.ok && data.success) {
        setBulkResults(data.results || []);
        setBulkSummary({ reset: data.resetCount, failed: data.failCount });
        setBulkDone(true);
      } else {
        alert(data.error || 'Bulk reset failed');
      }
    } catch { alert('Bulk reset failed'); }
    finally { setBulkLoading(false); }
  };

  /* filtered bulk results */
  const filteredBulk = bulkResults.filter(r =>
    !bulkSearch ||
    r.username?.toLowerCase().includes(bulkSearch.toLowerCase()) ||
    r.role?.toLowerCase().includes(bulkSearch.toLowerCase())
  );

  /* ─── CSV export ─── */
  const exportCSV = () => {
    const rows = [['#', 'Username', 'Role', 'Generated Password', 'Status']];
    filteredBulk.forEach((r, i) =>
      rows.push([i + 1, r.username, ROLE_LABEL[r.role] || r.role, r.defaultPassword || '—', r.status])
    );
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `staff-passwords-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /* ─── print ─── */
  const handlePrint = () => {
    const orig = document.title;
    document.title = `Staff Passwords – ${new Date().toLocaleDateString()}`;
    window.print();
    document.title = orig;
  };

  /* ══════════════════════════════════════════════════════════════ */
  return (
    <div className="space-y-6">

      {/* ── Page Header ── */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Password Management</h1>
          <p className="text-gray-500 text-sm mt-1">Reset individual passwords or generate credentials for all staff</p>
        </div>
      </div>

      {/* ── Tab Switcher ── */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="flex border-b border-gray-200">
          {[
            { id: 'individual', label: 'Individual Reset',     icon: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z' },
            { id: 'bulk',       label: 'Generate All Staff',   icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z' },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-6 py-4 text-sm font-semibold transition-all border-b-2 ${
                activeTab === tab.id
                  ? 'border-primary text-primary bg-primary/5'
                  : 'border-transparent text-gray-500 hover:text-gray-800 hover:bg-gray-50'
              }`}
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d={tab.icon} />
              </svg>
              {tab.label}
            </button>
          ))}
        </div>

        {/* ════════════ TAB: Individual Reset ════════════ */}
        {activeTab === 'individual' && (
          <div className="p-5 space-y-5">
            {/* Requests from people who cannot log in */}
            {requests.length > 0 && (
              <div className="border border-amber-200 bg-amber-50 rounded-lg overflow-hidden">
                <div className="px-5 py-3 flex items-center justify-between border-b border-amber-200">
                  <span className="font-semibold text-amber-900 text-sm">Password reset requests</span>
                  <span className="bg-amber-200 text-amber-900 text-xs font-bold px-2 py-0.5 rounded-full">{requests.length}</span>
                </div>
                <ul className="divide-y divide-amber-200">
                  {requests.map(r => (
                    <li key={r.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900 truncate">{r.name || r.username}</p>
                        <p className="text-xs text-gray-600">
                          <span className="font-mono">{r.username}</span> · {ROLE_LABEL[r.role] || r.role} · {timeAgo(r.requestedAt)}
                          {r.phone ? <> · {r.phone}</> : null}
                        </p>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <button
                          onClick={() => startResetFromRequest(r)}
                          className="bg-primary text-white text-xs font-semibold px-3 py-2 rounded-lg hover:brightness-90 transition-all"
                        >
                          Reset
                        </button>
                        <button
                          onClick={() => dismissRequest(r)}
                          className="bg-white border border-gray-300 text-gray-700 text-xs font-semibold px-3 py-2 rounded-lg hover:bg-gray-50 transition-all"
                        >
                          Dismiss
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Search */}
            <div className="relative">
              <svg className="absolute left-3 top-3 w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="Search by name, username, or email…"
                className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent text-sm"
              />
            </div>

            {/* Users by role */}
            <div className="space-y-4">
              {['admin', 'teacher', 'accountant', 'parent', 'student'].map(role => {
                const roleUsers = filteredUsers.filter(u => u.role === role);
                if (!roleUsers.length) return null;
                const expanded = expandedRoles.includes(role);
                return (
                  <div key={role} className="border border-gray-200 rounded-lg overflow-hidden">
                    <button
                      onClick={() => toggleRole(role)}
                      className="w-full bg-gray-50 px-5 py-3 flex justify-between items-center hover:bg-gray-100 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <svg className={`w-4 h-4 text-gray-400 transition-transform ${expanded ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                        </svg>
                        <span className="font-semibold capitalize text-gray-800 text-sm">{role}s</span>
                        <span className="bg-gray-200 text-gray-600 text-xs font-bold px-2 py-0.5 rounded-full">{roleUsers.length}</span>
                      </div>
                      <span className="text-xs text-primary font-medium">{expanded ? 'Collapse' : 'Expand'}</span>
                    </button>

                    <div className={`overflow-hidden transition-all duration-300 ${expanded ? 'max-h-[2000px]' : 'max-h-0'}`}>
                      <div className="overflow-x-auto">
                        <table className="min-w-full divide-y divide-gray-100">
                          <thead className="bg-gray-50">
                            <tr>
                              <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase">User</th>
                              <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Username</th>
                              <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Email</th>
                              <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500 uppercase">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                            {roleUsers.map(user => (
                              <tr key={user.id} className="hover:bg-gray-50">
                                <td className="px-5 py-3">
                                  <div className="flex items-center gap-3">
                                    <div className="w-9 h-9 rounded-full bg-gradient-to-br from-primary to-primary/70 flex items-center justify-center text-white text-xs font-bold shrink-0">
                                      {user.firstName?.[0]}{user.lastName?.[0]}
                                    </div>
                                    <span className="text-sm font-medium text-gray-900">{user.firstName} {user.lastName}</span>
                                  </div>
                                </td>
                                <td className="px-5 py-3 text-sm font-mono text-gray-700">{user.username}</td>
                                <td className="px-5 py-3 text-sm text-gray-500">{user.email || '—'}</td>
                                <td className="px-5 py-3 text-right">
                                  <button
                                    onClick={() => { setSelectedUser(user); setNewPassword('123456'); setShowResetModal(true); }}
                                    className="inline-flex items-center gap-1.5 bg-primary text-white text-xs font-semibold px-3 py-2 rounded-lg hover:brightness-90 transition-all"
                                  >
                                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                                    </svg>
                                    Reset
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                );
              })}

              {!filteredUsers.length && (
                <div className="text-center py-16 text-gray-400">
                  <svg className="w-14 h-14 mx-auto mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
                  </svg>
                  <p className="text-sm">No users found</p>
                </div>
              )}
            </div>

            {/* Info box */}
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 flex gap-3">
              <svg className="w-5 h-5 text-blue-500 shrink-0 mt-0.5" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
              </svg>
              <p className="text-sm text-blue-700">Reset passwords one at a time. Users will be prompted to change their password on next login.</p>
            </div>
          </div>
        )}

        {/* ════════════ TAB: Bulk Generate ════════════ */}
        {activeTab === 'bulk' && (
          <div className="p-5 space-y-6">

            {/* Controls card */}
            <div className="bg-gradient-to-br from-slate-800 to-slate-900 rounded-xl p-6 text-white">
              <div className="flex items-start gap-4 mb-5">
                <div className="w-12 h-12 bg-white/10 rounded-xl flex items-center justify-center shrink-0">
                  <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                  </svg>
                </div>
                <div>
                  <h2 className="text-lg font-bold">Bulk Password Generator</h2>
                  <p className="text-slate-400 text-sm mt-0.5">
                    Automatically generate passwords for all staff. Each password follows the pattern:
                    <span className="ml-1 font-mono bg-white/10 px-2 py-0.5 rounded text-xs">FirstnameL@123</span>
                  </p>
                </div>
              </div>

              {/* Role selector */}
              <div className="grid grid-cols-2 gap-2 mb-5">
                {[
                  { value: 'teacher',    label: 'Teachers Only' },
                  { value: 'accountant', label: 'Accountants Only' },
                  { value: 'admin',      label: 'Admins Only' },
                  { value: 'all',        label: 'All Staff Roles' },
                ].map(opt => (
                  <button
                    key={opt.value}
                    onClick={() => { setBulkRole(opt.value); setBulkDone(false); setBulkResults([]); }}
                    className={`px-3 py-2.5 rounded-lg text-sm font-semibold border transition-all ${
                      bulkRole === opt.value
                        ? 'bg-white text-slate-900 border-white'
                        : 'bg-white/10 text-white border-white/20 hover:bg-white/20'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* Warning notice */}
              <div className="bg-amber-500/20 border border-amber-400/40 rounded-lg px-4 py-3 flex gap-3 mb-5">
                <svg className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                </svg>
                <p className="text-sm text-amber-200">
                  This will <strong>overwrite existing passwords</strong> for all selected staff. Users will be required to change their password on next login.
                </p>
              </div>

              <button
                onClick={() => setShowBulkConfirm(true)}
                disabled={bulkLoading}
                className="w-full bg-primary hover:brightness-110 text-white font-bold py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {bulkLoading ? (
                  <>
                    <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Generating passwords…
                  </>
                ) : (
                  <>
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                    </svg>
                    Generate Passwords
                  </>
                )}
              </button>
            </div>

            {/* ── Results ── */}
            {bulkDone && bulkResults.length > 0 && (
              <div className="space-y-4">
                {/* Summary banner */}
                <div className="flex flex-wrap gap-3">
                  <div className="flex-1 min-w-[140px] bg-green-50 border border-green-200 rounded-xl p-4 text-center">
                    <p className="text-3xl font-black text-green-600">{bulkSummary?.reset ?? 0}</p>
                    <p className="text-xs text-green-700 font-semibold mt-1">Passwords Generated</p>
                  </div>
                  {(bulkSummary?.failed ?? 0) > 0 && (
                    <div className="flex-1 min-w-[140px] bg-red-50 border border-red-200 rounded-xl p-4 text-center">
                      <p className="text-3xl font-black text-red-600">{bulkSummary.failed}</p>
                      <p className="text-xs text-red-700 font-semibold mt-1">Failed</p>
                    </div>
                  )}
                  <div className="flex-1 min-w-[140px] bg-blue-50 border border-blue-200 rounded-xl p-4 text-center">
                    <p className="text-3xl font-black text-blue-600">{bulkResults.length}</p>
                    <p className="text-xs text-blue-700 font-semibold mt-1">Total Staff</p>
                  </div>
                </div>

                {/* Toolbar */}
                <div className="flex flex-wrap gap-3 items-center justify-between">
                  <div className="relative flex-1 min-w-[200px]">
                    <svg className="absolute left-3 top-2.5 w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                    </svg>
                    <input
                      type="text"
                      value={bulkSearch}
                      onChange={e => setBulkSearch(e.target.value)}
                      placeholder="Filter by username or role…"
                      className="w-full pl-9 pr-4 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-primary focus:border-transparent"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={exportCSV}
                      className="inline-flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-all"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                      Export CSV
                    </button>
                    <button
                      onClick={handlePrint}
                      className="inline-flex items-center gap-2 bg-slate-700 hover:bg-slate-800 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-all"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                      </svg>
                      Print
                    </button>
                  </div>
                </div>

                {/* Results table */}
                <div className="border border-gray-200 rounded-xl overflow-hidden">
                  {/* Print-only header */}
                  <div className="hidden print:block p-6 border-b text-center">
                    <h2 className="text-xl font-bold">{schoolSettings?.schoolName || 'School'} – Staff Credentials</h2>
                    <p className="text-sm text-gray-500 mt-1">Generated on {new Date().toLocaleString()}</p>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-gray-100">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase">#</th>
                          <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Username</th>
                          <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Role</th>
                          <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Generated Password</th>
                          <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {filteredBulk.map((r, idx) => (
                          <tr key={r.userId} className="hover:bg-gray-50">
                            <td className="px-5 py-3 text-sm text-gray-400">{idx + 1}</td>
                            <td className="px-5 py-3 text-sm font-mono font-semibold text-gray-900">{r.username}</td>
                            <td className="px-5 py-3">
                              <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${ROLE_COLOR[r.role] || 'bg-gray-100 text-gray-700'}`}>
                                {ROLE_LABEL[r.role] || r.role}
                              </span>
                            </td>
                            <td className="px-5 py-3">
                              {r.defaultPassword ? (
                                <span className="font-mono text-sm bg-amber-50 border border-amber-200 text-amber-800 px-3 py-1 rounded-lg">
                                  {r.defaultPassword}
                                </span>
                              ) : (
                                <span className="text-gray-400 text-sm">—</span>
                              )}
                            </td>
                            <td className="px-5 py-3">
                              {r.status === 'reset' ? (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 bg-green-50 border border-green-200 px-2.5 py-1 rounded-full">
                                  <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                                    <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                                  </svg>
                                  Generated
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 px-2.5 py-1 rounded-full">
                                  Failed
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {!filteredBulk.length && (
                    <div className="text-center py-10 text-gray-400 text-sm">No results match your filter.</div>
                  )}
                </div>

                {/* Print footer note */}
                <p className="text-xs text-gray-400 text-center print:hidden">
                  Passwords are temporary — staff will be prompted to change them on first login.
                </p>
              </div>
            )}

            {/* Empty state before generation */}
            {!bulkDone && !bulkLoading && (
              <div className="bg-gray-50 border-2 border-dashed border-gray-200 rounded-xl py-14 text-center text-gray-400">
                <svg className="w-14 h-14 mx-auto mb-3 opacity-40" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                </svg>
                <p className="text-sm font-medium">Select a staff group above and click <strong>Generate Passwords</strong></p>
                <p className="text-xs mt-1 text-gray-300">Results will appear here with an export option</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ══════════════ MODALS ══════════════ */}

      {/* ── Bulk Confirm Modal ── */}
      {showBulkConfirm && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6">
            <div className="flex items-center gap-4 mb-5">
              <div className="w-12 h-12 bg-amber-100 rounded-xl flex items-center justify-center shrink-0">
                <svg className="w-6 h-6 text-amber-600" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                </svg>
              </div>
              <div>
                <h3 className="text-lg font-bold text-gray-900">Confirm Bulk Password Reset</h3>
                <p className="text-sm text-gray-500">This cannot be undone</p>
              </div>
            </div>
            <p className="text-sm text-gray-700 mb-6">
              You are about to reset passwords for <strong className="text-gray-900">all {bulkRole === 'all' ? 'staff members' : `${bulkRole}s`}</strong>.
              Each user's password will be set to <span className="font-mono bg-gray-100 px-2 py-0.5 rounded text-xs">FirstnameL@123</span> and they will be required to change it on next login.
            </p>
            <div className="flex gap-3">
              <button
                onClick={handleBulkGenerate}
                className="flex-1 bg-primary text-white font-bold py-3 rounded-xl hover:brightness-90 transition-all"
              >
                Yes, Generate Passwords
              </button>
              <button
                onClick={() => setShowBulkConfirm(false)}
                className="flex-1 bg-gray-100 text-gray-700 font-bold py-3 rounded-xl hover:bg-gray-200 transition-all"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Individual Reset Modal ── */}
      {showResetModal && selectedUser && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full">
            <div className="p-5 border-b flex justify-between items-center">
              <h2 className="text-lg font-bold text-gray-900">Reset Password</h2>
              <button onClick={() => { setShowResetModal(false); setSelectedUser(null); setNewPassword(''); }} className="text-gray-400 hover:text-gray-600">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="bg-gray-50 rounded-lg p-4 flex items-center gap-3">
                <div className="w-11 h-11 rounded-full bg-gradient-to-br from-primary to-primary/70 flex items-center justify-center text-white font-bold">
                  {selectedUser.firstName?.[0]}{selectedUser.lastName?.[0]}
                </div>
                <div>
                  <p className="font-semibold text-gray-900 text-sm">{selectedUser.firstName} {selectedUser.lastName}</p>
                  <p className="text-xs text-gray-500 font-mono">{selectedUser.username}</p>
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded-full capitalize ${ROLE_COLOR[selectedUser.role] || 'bg-gray-100 text-gray-700'}`}>{selectedUser.role}</span>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">New Temporary Password <span className="text-red-500">*</span></label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newPassword}
                    onChange={e => setNewPassword(e.target.value)}
                    className="flex-1 border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-primary focus:border-transparent font-mono"
                    placeholder="Min. 6 characters"
                    minLength="6"
                  />
                  <button
                    type="button"
                    onClick={() => setNewPassword(generateRandomPassword())}
                    title="Generate random password"
                    className="bg-gray-700 text-white px-3 rounded-lg hover:bg-gray-800 transition-colors"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                    </svg>
                  </button>
                </div>
                <p className="text-xs text-gray-400 mt-1">User will be required to change this on next login</p>
              </div>

              <div className="bg-amber-50 border-l-4 border-amber-400 p-3 text-xs text-amber-700">
                ⚠️ This will invalidate the user's current password immediately.
              </div>
            </div>
            <div className="p-5 border-t flex gap-3">
              <button
                onClick={handleResetPassword}
                disabled={loadingIndividual || !newPassword || newPassword.length < 6}
                className="flex-1 bg-primary text-white font-bold py-3 rounded-xl hover:brightness-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loadingIndividual ? 'Resetting…' : 'Reset Password'}
              </button>
              <button
                onClick={() => { setShowResetModal(false); setSelectedUser(null); setNewPassword(''); }}
                className="bg-gray-100 text-gray-700 font-bold px-5 py-3 rounded-xl hover:bg-gray-200 transition-all"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Credentials Display Modal ── */}
      {showCredentialsModal && resetCredentials && (
        <div className="fixed inset-0 bg-black/50 flex items-start justify-center z-50 p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full my-8 print:shadow-none print:max-w-full">
            <div className="p-5 border-b flex justify-between items-center print:hidden">
              <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                <svg className="w-6 h-6 text-green-500" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                </svg>
                Password Reset Successful
              </h2>
              <button onClick={() => setShowCredentialsModal(false)} className="text-gray-400 hover:text-gray-600">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>

            <div className="p-8">
              <div className="text-center mb-6 border-b-2 border-primary pb-5">
                <h1 className="text-2xl font-bold text-primary">Password Reset Confirmation</h1>
                <p className="text-gray-500 text-sm">{schoolSettings?.schoolName || 'School'}</p>
              </div>

              <div className="bg-gradient-to-br from-primary/5 to-primary/10 border-2 border-primary/20 rounded-xl p-5 mb-5 flex items-center gap-4">
                <div className="w-14 h-14 bg-primary rounded-full flex items-center justify-center text-white text-xl font-bold shrink-0">
                  {resetCredentials.name.split(' ').map(n => n[0]).join('')}
                </div>
                <div>
                  <p className="text-xl font-bold text-gray-900">{resetCredentials.name}</p>
                  <p className="text-sm text-gray-500 capitalize">{resetCredentials.role}</p>
                </div>
              </div>

              <div className="space-y-4 mb-6">
                <div className="bg-gray-50 border-2 border-gray-200 rounded-xl p-4">
                  <p className="text-xs font-semibold text-gray-500 mb-1">Username</p>
                  <p className="text-2xl font-bold font-mono text-gray-900 bg-white p-2 rounded-lg">{resetCredentials.username}</p>
                </div>
                <div className="bg-red-50 border-2 border-red-200 rounded-xl p-4">
                  <p className="text-xs font-semibold text-red-600 mb-1">Temporary Password</p>
                  <p className="text-2xl font-bold font-mono text-red-700 bg-white p-2 rounded-lg">{resetCredentials.password}</p>
                  <p className="text-xs text-red-500 mt-2">⚠️ User MUST change this password on next login</p>
                </div>
              </div>

              <div className="bg-amber-50 border-l-4 border-amber-400 p-4 rounded-r-lg mb-4 text-sm text-amber-700">
                <p className="font-bold mb-1">Important:</p>
                <ul className="list-disc list-inside space-y-1">
                  <li>Provide these credentials securely to the user</li>
                  <li>Old password is no longer valid</li>
                </ul>
              </div>

              <p className="text-xs text-center text-gray-400">Reset on {new Date().toLocaleDateString()} at {new Date().toLocaleTimeString()}</p>
            </div>

            <div className="p-5 border-t flex gap-3 print:hidden">
              <button
                onClick={() => { const t = document.title; document.title = `${resetCredentials.username}_Credentials`; window.print(); document.title = t; }}
                className="flex-1 bg-primary text-white font-bold py-3 rounded-xl hover:brightness-90 transition-all flex items-center justify-center gap-2"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
                Print
              </button>
              <button
                onClick={() => { navigator.clipboard.writeText(`Name: ${resetCredentials.name}\nUsername: ${resetCredentials.username}\nPassword: ${resetCredentials.password}`); alert('Copied!'); }}
                className="flex-1 bg-blue-600 text-white font-bold py-3 rounded-xl hover:bg-blue-700 transition-all flex items-center justify-center gap-2"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10" /></svg>
                Copy
              </button>
              <button onClick={() => setShowCredentialsModal(false)} className="bg-gray-100 text-gray-700 font-bold px-5 py-3 rounded-xl hover:bg-gray-200 transition-all">
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PasswordReset;
