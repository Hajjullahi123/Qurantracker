import React, { useState, useEffect, useRef } from 'react';
import { api, API_BASE_URL } from '../../api';
import useSchoolSettings from '../../hooks/useSchoolSettings';
import { printParentSlips, pwaInstallMessage, buildShortLoginHost } from '../../utils/printParentSlips';
import ResponsiveTable from '../../components/ui/ResponsiveTable';
import EmptyState from '../../components/ui/EmptyState';
import { SkeletonRows } from '../../components/ui/Loading';

const ParentManagement = () => {
  const { settings: schoolSettings } = useSchoolSettings();
  const [parents, setParents] = useState([]);
  const [students, setStudents] = useState([]);
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedClassId, setSelectedClassId] = useState('');

  // Modals
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  // Data
  const [createData, setCreateData] = useState({
    firstName: '', lastName: '', email: '', phone: '', address: '', studentIds: []
  });
  const [createSearchTerm, setCreateSearchTerm] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState(null);

  // Bulk phone update state
  const [showBulkPhoneModal, setShowBulkPhoneModal] = useState(false);
  const [bulkPhoneFile, setBulkPhoneFile] = useState(null);
  const [bulkPhoneLoading, setBulkPhoneLoading] = useState(false);
  const [bulkPhoneResults, setBulkPhoneResults] = useState(null);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const bulkFileRef = useRef(null);

  const [editData, setEditData] = useState({
    id: '', firstName: '', lastName: '', email: '', phone: '', address: ''
  });

  const [linkData, setLinkData] = useState({
    parentId: '',
    studentId: ''
  });

  const [deleteParent, setDeleteParent] = useState(null);

  useEffect(() => {
    fetchParents();
    fetchStudents();
    fetchClasses();
  }, []);

  const fetchClasses = async () => {
    try {
      const res = await api.get('/api/classes');
      if (res.ok) setClasses(await res.json());
    } catch (e) { console.error('Error fetching classes'); }
  };

  const fetchParents = async () => {
    setLoading(true);
    try {
      const res = await api.get('/api/parents');
      if (res.ok) setParents(await res.json());
    } catch (e) { alert('Error fetching parents'); }
    finally { setLoading(false); }
  };

  const fetchStudents = async () => {
    try {
      const res = await api.get('/api/students');
      if (res.ok) setStudents(await res.json());
    } catch (e) { console.error('Error fetching students'); }
  };

  const [showCredentialsModal, setShowCredentialsModal] = useState(false);
  const [parentCredentials, setParentCredentials] = useState(null);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/api/parents/register', createData);
      if (res.ok) {
        const data = await res.json();
        // If students were selected, link them now
        if (createData.studentIds && createData.studentIds.length > 0) {
          for (const studentId of createData.studentIds) {
            try {
              await api.post('/api/parents/link-student', {
                parentId: data.parentId,
                studentId
              });
            } catch (linkErr) {
              console.error('Failed to link student:', studentId, linkErr);
            }
          }
        }
        const wardNames = students
          .filter(st => (createData.studentIds || []).includes(String(st.id)))
          .map(st => {
            const n = st.user ? `${st.user.firstName || ''} ${st.user.lastName || ''}`.trim() : '';
            return n || (st.name || '').trim();
          })
          .filter(Boolean);
        setParentCredentials({
          name: `${createData.firstName} ${createData.lastName}`,
          username: data.credentials.username,
          password: data.credentials.password,
          linkedStudents: createData.studentIds.length,
          wards: wardNames
        });
        setShowCreateModal(false);
        setShowCredentialsModal(true);
        setCreateData({ firstName: '', lastName: '', email: '', phone: '', address: '', studentIds: [] });
        setCreateSearchTerm('');
        fetchParents();
        fetchStudents();
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to register');
      }
    } catch (e) { alert('Error creating parent'); }
  };

  // Sync all parents by matching parentGuardianPhone on student records
  const handleSyncAll = async () => {
    if (!confirm('This will automatically link students to parents based on matching phone numbers in student records. Continue?')) return;
    setIsSyncing(true);
    setSyncResult(null);
    try {
      const res = await api.post('/api/parents/sync-by-phone');
      if (res.ok) {
        const data = await res.json();
        setSyncResult(data);
        fetchParents();
        fetchStudents();
      } else {
        const err = await res.json();
        alert(err.error || 'Sync failed');
      }
    } catch (e) {
      alert('Sync error: ' + e.message);
    } finally {
      setIsSyncing(false);
    }
  };

  // Download pre-populated phone template
  const handleDownloadPhoneTemplate = async () => {
    setDownloadingTemplate(true);
    try {
      const res = await api.get('/api/parents/phone-template');
      if (res.ok) {
        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'Parent_Phone_Numbers_Template.xlsx';
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to download template');
      }
    } catch (e) {
      alert('Error downloading template: ' + e.message);
    } finally {
      setDownloadingTemplate(false);
    }
  };

  // Upload bulk phone numbers
  const handleBulkPhoneUpload = async () => {
    if (!bulkPhoneFile) {
      alert('Please select a file first');
      return;
    }
    setBulkPhoneLoading(true);
    setBulkPhoneResults(null);
    try {
      const formData = new FormData();
      formData.append('file', bulkPhoneFile);
      const res = await fetch(`${API_BASE_URL}/api/parents/bulk-update-phones`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: formData
      });
      if (res.ok) {
        const data = await res.json();
        setBulkPhoneResults(data);
        fetchParents();
      } else {
        const err = await res.json();
        alert(err.error || 'Upload failed');
      }
    } catch (e) {
      alert('Upload error: ' + e.message);
    } finally {
      setBulkPhoneLoading(false);
    }
  };

  const toggleStudentInCreate = (studentId) => {
    const id = studentId.toString();
    setCreateData(prev => ({
      ...prev,
      studentIds: prev.studentIds.includes(id)
        ? prev.studentIds.filter(s => s !== id)
        : [...prev.studentIds, id]
    }));
  };

  const handleEdit = async (e) => {
    e.preventDefault();
    try {
      const res = await api.put(`/api/parents/${editData.id}`, {
        firstName: editData.firstName,
        lastName: editData.lastName,
        email: editData.email,
        phone: editData.phone,
        address: editData.address
      });
      if (res.ok) {
        alert('Parent updated successfully!');
        setShowEditModal(false);
        setEditData({ id: '', firstName: '', lastName: '', email: '', phone: '', address: '' });
        fetchParents();
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to update');
      }
    } catch (e) { alert('Error updating parent'); }
  };

  const handleDelete = async () => {
    try {
      const res = await api.delete(`/api/parents/${deleteParent.id}`);
      if (res.ok) {
        alert('Parent deleted successfully!');
        setShowDeleteModal(false);
        setDeleteParent(null);
        fetchParents();
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to delete');
      }
    } catch (e) { alert('Error deleting parent'); }
  };

  const handleLink = async () => {
    try {
      const res = await api.post('/api/parents/link-student', linkData);
      if (res.ok) {
        alert('Student linked successfully!');
        setShowLinkModal(false);
        setLinkData({ parentId: '', studentId: '' });
        fetchParents();
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to link student');
      }
    } catch (e) {
      alert('Error linking student');
    }
  };

  const handleUnlink = async (studentId) => {
    try {
      const res = await api.post('/api/parents/unlink-student', { studentId });
      if (res.ok) {
        alert('Student unlinked successfully!');
        fetchParents();
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to unlink student');
      }
    } catch (e) {
      alert('Error unlinking student');
    }
  };

  const openEditModal = (parent) => {
    setEditData({
      id: parent.id,
      firstName: parent.user?.firstName || '',
      lastName: parent.user?.lastName || '',
      email: parent.user?.email || '',
      phone: parent.phone || '',
      address: parent.address || ''
    });
    setShowEditModal(true);
  };

  const openLinkModal = (parent) => {
    setLinkData({ parentId: parent.id, studentId: '' });
    setShowLinkModal(true);
  };

  const openDeleteModal = (parent) => {
    setDeleteParent(parent);
    setShowDeleteModal(true);
  };

  const filteredParents = parents.filter(p => {
    if (!selectedClassId) return true;
    return p.students?.some(s => {
      const sClassId = s.classId || s.classModel?.id;
      return sClassId?.toString() === selectedClassId.toString();
    });
  });

  // Columns of the parents list: a table on large screens, one card per parent on phones
  const parentColumns = [
    {
      key: 'parent',
      header: 'Parent',
      primary: true,
      render: (p) => (
        <div className="flex items-center gap-2">
          <div className="h-8 w-8 rounded-full bg-gradient-to-br from-primary to-primary/90 flex items-center justify-center text-white font-bold text-xs flex-shrink-0 overflow-hidden">
            {p.user?.photoUrl ? (
              <img src={p.user.photoUrl.startsWith('data:') || p.user.photoUrl.startsWith('http') ? p.user.photoUrl : `${API_BASE_URL}${p.user.photoUrl}`} alt="" className="w-full h-full object-cover" />
            ) : (
              <span>{p.user?.firstName?.[0]}{p.user?.lastName?.[0]}</span>
            )}
          </div>
          <div className="min-w-0 text-left">
            <div className="text-sm font-medium text-gray-900 truncate">{p.user?.firstName} {p.user?.lastName}</div>
            <div className="text-xs text-gray-500 truncate">{p.address || 'No address'}</div>
          </div>
        </div>
      )
    },
    {
      key: 'contact',
      header: 'Contact',
      render: (p) => (
        <div>
          <div className="text-sm text-gray-900 truncate">{p.phone}</div>
          <div className="text-xs text-gray-500 truncate">{p.user?.email || 'No email'}</div>
        </div>
      )
    },
    {
      key: 'wards',
      header: 'Wards',
      render: (p) => (
        <div className="flex flex-wrap gap-2 justify-end md:justify-start">
          {p.students?.length > 0 ? p.students.map(s => (
            <div key={s.id} className="group relative inline-flex items-center gap-1 text-xs bg-indigo-50 text-indigo-700 px-3 py-1.5 rounded-full border border-indigo-200 font-medium transition-all hover:bg-indigo-100">
              <span>
                {(() => {
                  const userName = s.user ? `${s.user.firstName || ''} ${s.user.lastName || ''}`.trim() : '';
                  const legacyName = (s.name || '').trim();
                  const middleName = (s.middleName || '').trim();
                  let baseName = userName.length >= legacyName.length ? userName : legacyName;
                  if (!baseName && middleName) baseName = middleName;
                  if (!baseName) return `Wrd#${s.id}`;
                  return baseName;
                })()} ({s.classModel?.name || 'No Class'})
              </span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (confirm(`Unlink ${s.user?.firstName} from this parent?`)) {
                    handleUnlink(s.id);
                  }
                }}
                className="ml-1 hover:bg-red-500 hover:text-white rounded-full p-0.5 transition-colors"
                title="Unlink student"
                aria-label="Unlink student"
              >
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          )) : <span className="text-xs text-gray-400">No wards linked</span>}
        </div>
      )
    },
    { key: 'username', header: 'Username', render: (p) => <span className="text-sm text-gray-900 font-mono break-all">{p.user?.username}</span> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (p) => (
        <>
          <button onClick={() => openLinkModal(p)} className="text-blue-600 hover:text-blue-900 font-medium text-sm flex items-center gap-1" title="Add Student">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6v6m0 0v6m0-6h6m-6 0H6" /></svg>
            Add Student
          </button>
          <button onClick={() => openEditModal(p)} className="text-primary hover:text-primary-dark font-medium text-sm flex items-center gap-1" title="Edit Parent">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
            Edit
          </button>
          <button onClick={() => openDeleteModal(p)} className="text-red-600 hover:text-red-900 font-medium text-sm flex items-center gap-1" title="Delete Parent">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
            Delete
          </button>
        </>
      )
    }
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight leading-none mb-1">Parent Management</h1>
          <p className="text-[10px] sm:text-xs text-gray-500 font-bold uppercase tracking-widest">Home-School Connectivity Hub</p>
        </div>
        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
          <button
            onClick={handleDownloadPhoneTemplate}
            disabled={downloadingTemplate}
            className="flex-1 sm:flex-none bg-emerald-600 text-white px-4 py-3 rounded-2xl hover:brightness-110 flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 text-[10px] font-black uppercase tracking-widest transition-all active:scale-95 disabled:opacity-50"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            {downloadingTemplate ? 'Downloading...' : '📥 Phone Template'}
          </button>
          <button
            onClick={() => { setShowBulkPhoneModal(true); setBulkPhoneFile(null); setBulkPhoneResults(null); }}
            className="flex-1 sm:flex-none bg-amber-600 text-white px-4 py-3 rounded-2xl hover:brightness-110 flex items-center justify-center gap-2 shadow-lg shadow-amber-600/20 text-[10px] font-black uppercase tracking-widest transition-all active:scale-95"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
            </svg>
            📤 Upload Phones
          </button>
          <button
            onClick={() => setShowCreateModal(true)}
            className="flex-1 sm:flex-none bg-primary text-white px-4 py-3 rounded-2xl hover:brightness-110 flex items-center justify-center gap-2 shadow-lg shadow-primary/20 text-[10px] font-black uppercase tracking-widest transition-all active:scale-95"
          >
            <svg className="w-4 h-4 font-bold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
            </svg>
            Register Parent
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white p-3 sm:p-5 rounded-2xl shadow-sm border border-gray-100 flex flex-col sm:flex-row gap-4 justify-between items-center z-10 relative">
        <div className="flex-1 w-full max-w-sm relative group">
          <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 group-focus-within:text-primary transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
             <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
          </svg>
          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="w-full border-2 border-gray-100 rounded-xl pl-10 pr-4 py-2.5 bg-gray-50 font-black text-[10px] uppercase tracking-widest text-gray-700 outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary transition-all cursor-pointer appearance-none"
          >
            <option value="">Filter by Class Pool</option>
            {classes.map(c => (
              <option key={c.id} value={c.id}>{c.name} {c.arm || ''}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Parent List - Responsive with Vertical Scroll */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden max-h-[600px] overflow-y-auto">
        {loading ? (
          <SkeletonRows rows={6} />
        ) : (
          <ResponsiveTable
            columns={parentColumns}
            rows={filteredParents}
            emptyState={<EmptyState title="No parents found" message="Try a different search or class filter, or add a parent account." />}
          />
        )}
      </div>

      {/* Create Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-[100] animate-in fade-in duration-300">
          <div className="bg-white rounded-[2.5rem] shadow-2xl p-8 w-full max-w-sm sm:max-w-lg max-h-[90vh] overflow-y-auto animate-in zoom-in-95 duration-300 border border-gray-100">
            <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
              <svg className="w-6 h-6 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
              </svg>
              Register New Parent
            </h3>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-1">First Name *</label>
                  <input type="text" className="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-primary focus:border-transparent" required
                    value={createData.firstName} onChange={e => setCreateData({ ...createData, firstName: e.target.value })} />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Surname *</label>
                  <input type="text" className="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-primary focus:border-transparent" required
                    value={createData.lastName} onChange={e => setCreateData({ ...createData, lastName: e.target.value })} />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Phone Number (Login Username) (Optional)</label>
                <input type="text" className="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-primary focus:border-transparent"
                  value={createData.phone} onChange={e => setCreateData({ ...createData, phone: e.target.value })} />
                <p className="text-xs text-gray-500 mt-1">Used for login. If empty, a Parent ID will be generated.</p>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Email</label>
                <input type="email" className="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-primary focus:border-transparent"
                  value={createData.email} onChange={e => setCreateData({ ...createData, email: e.target.value })} />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Address</label>
                <input type="text" className="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-primary focus:border-transparent"
                  value={createData.address} onChange={e => setCreateData({ ...createData, address: e.target.value })} />
              </div>
              <div className="bg-blue-50 border-l-4 border-blue-500 p-3 rounded">
                <p className="text-xs text-blue-700">Default password: <strong>parent123</strong> (Parent will be required to change on first login)</p>
              </div>

              {/* NEW: Student Selection for Linkage */}
              <div className="space-y-3 pt-4 border-t border-gray-100">
                <label className="block text-sm font-bold text-gray-700">Link Wards (Optional)</label>
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Search students by name or admission #..."
                    className="w-full border border-gray-300 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
                    value={createSearchTerm}
                    onChange={(e) => setCreateSearchTerm(e.target.value)}
                  />
                  <svg className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                </div>
                
                <div className="max-h-40 overflow-y-auto border border-gray-100 rounded-xl divide-y divide-gray-50 bg-gray-50/30">
                  {students
                    .filter(s => {
                      const search = createSearchTerm.toLowerCase();
                      if (!search) return false; // Don't show all by default to save space
                      return `${s.user?.firstName} ${s.user?.lastName}`.toLowerCase().includes(search) || 
                             s.admissionNumber?.toLowerCase().includes(search);
                    })
                    .map(s => {
                      const isSelected = createData.studentIds.includes(s.id.toString());
                      return (
                        <div 
                          key={s.id} 
                          onClick={() => toggleStudentInCreate(s.id)}
                          className={`p-3 flex justify-between items-center cursor-pointer transition-colors ${isSelected ? 'bg-primary/5' : 'hover:bg-gray-50'}`}
                        >
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center text-[10px] font-bold overflow-hidden">
                              {s.user?.photoUrl ? <img src={s.user.photoUrl.startsWith('data') ? s.user.photoUrl : `${API_BASE_URL}${s.user.photoUrl}`} alt="" className="w-full h-full object-cover" /> : s.user?.firstName?.[0]}
                            </div>
                            <div>
                              <div className="text-xs font-bold text-gray-800">{s.user?.firstName} {s.user?.lastName}</div>
                              <div className="text-[10px] text-gray-500">{s.admissionNumber} • {s.classModel?.name || 'No Class'}</div>
                            </div>
                          </div>
                          <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center transition-all ${isSelected ? 'bg-primary border-primary text-white' : 'border-gray-300'}`}>
                            {isSelected && <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" /></svg>}
                          </div>
                        </div>
                      );
                    })}
                  {createSearchTerm && students.filter(s => {
                    const search = createSearchTerm.toLowerCase();
                    return `${s.user?.firstName} ${s.user?.lastName}`.toLowerCase().includes(search) || s.admissionNumber?.toLowerCase().includes(search);
                  }).length === 0 && (
                    <div className="p-4 text-center text-xs text-gray-400 italic">No matching students found</div>
                  )}
                  {!createSearchTerm && createData.studentIds.length === 0 && (
                    <div className="p-4 text-center text-xs text-gray-400">Search for students to link them to this parent</div>
                  )}
                  {!createSearchTerm && createData.studentIds.length > 0 && (
                     <div className="p-2 bg-primary/5">
                        <p className="text-[10px] font-bold text-primary uppercase tracking-widest px-2 mb-2">Selected Wards:</p>
                        {students.filter(s => createData.studentIds.includes(s.id.toString())).map(s => (
                           <div key={s.id} className="flex items-center justify-between p-2 rounded-lg bg-white mb-1 shadow-sm border border-primary/10">
                              <span className="text-[10px] font-bold text-gray-700">{s.user?.firstName} {s.user?.lastName}</span>
                              <button type="button" onClick={() => toggleStudentInCreate(s.id)} className="text-red-500 hover:text-red-700"><svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" /></svg></button>
                           </div>
                        ))}
                     </div>
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-2 mt-6">
                <button type="button" onClick={() => setShowCreateModal(false)} className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 font-medium">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-primary text-white rounded-lg hover:brightness-90 font-semibold">Register Parent</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {showEditModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-[100] animate-in fade-in duration-300">
          <div className="bg-white rounded-[2.5rem] shadow-2xl p-8 w-full max-w-sm sm:max-w-lg max-h-[90vh] overflow-y-auto animate-in zoom-in-95 duration-300 border border-gray-100">
            <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
              <svg className="w-6 h-6 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
              </svg>
              Edit Parent Information
            </h3>
            <form onSubmit={handleEdit} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-1">First Name *</label>
                  <input type="text" className="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-primary focus:border-transparent" required
                    value={editData.firstName} onChange={e => setEditData({ ...editData, firstName: e.target.value })} />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Surname *</label>
                  <input type="text" className="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-primary focus:border-transparent" required
                    value={editData.lastName} onChange={e => setEditData({ ...editData, lastName: e.target.value })} />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Phone Number (Optional)</label>
                <input type="text" className="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-primary focus:border-transparent"
                  value={editData.phone} onChange={e => setEditData({ ...editData, phone: e.target.value })} />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Email</label>
                <input type="email" className="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-primary focus:border-transparent"
                  value={editData.email} onChange={e => setEditData({ ...editData, email: e.target.value })} />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Address</label>
                <input type="text" className="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-primary focus:border-transparent"
                  value={editData.address} onChange={e => setEditData({ ...editData, address: e.target.value })} />
              </div>
              <div className="flex justify-end gap-2 mt-6">
                <button type="button" onClick={() => setShowEditModal(false)} className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 font-medium">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-primary text-white rounded-lg hover:brightness-90 font-semibold">Update Parent</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Link Student Modal - Improved Searchable Interface */}
      {showLinkModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-[100] animate-in fade-in duration-300">
          <div className="bg-white rounded-[2.5rem] shadow-2xl w-full max-w-sm sm:max-w-4xl max-h-[90vh] overflow-hidden flex flex-col border border-gray-100 animate-in zoom-in-95 duration-300">
            {/* Header */}
            <div className="p-6 sm:p-8 border-b border-gray-100 bg-gray-50/50">
              <div className="flex justify-between items-center">
                <div>
                  <h3 className="text-xl font-black text-gray-900 flex items-center gap-2 uppercase tracking-tighter">
                    <svg className="w-5 h-5 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                    </svg>
                    Account Linkage
                  </h3>
                  <p className="text-[10px] font-bold text-gray-400 mt-1 uppercase tracking-widest">
                    Assigning Student to <strong>{parents.find(p => p.id === parseInt(linkData.parentId))?.user?.firstName} {parents.find(p => p.id === parseInt(linkData.parentId))?.user?.lastName}</strong>
                  </p>
                </div>
                <button
                  onClick={() => {
                    setShowLinkModal(false);
                    setLinkData({ parentId: '', studentId: '' });
                  }}
                  className="p-2 hover:bg-gray-100 rounded-full transition-colors"
                >
                  <svg className="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Search Bar */}
            <div className="p-4 border-b border-gray-200 bg-gray-50">
              <div className="relative">
                <svg className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                <input
                  type="text"
                  placeholder="Search by name, admission number, or class..."
                  className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  value={linkData.searchTerm || ''}
                  onChange={(e) => setLinkData({ ...linkData, searchTerm: e.target.value })}
                />
              </div>
            </div>

            {/* Student List */}
            <div className="flex-1 overflow-y-auto p-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {students
                  .filter(s => {
                    // Filter by search term
                    const searchTerm = (linkData.searchTerm || '').toLowerCase();
                    if (!searchTerm) return true;

                    const fullName = `${s.user?.firstName} ${s.user?.lastName}`.toLowerCase();
                    const admission = s.admissionNumber?.toLowerCase() || '';
                    const className = `${s.classModel?.name} ${s.classModel?.arm}`.toLowerCase();

                    return fullName.includes(searchTerm) ||
                      admission.includes(searchTerm) ||
                      className.includes(searchTerm);
                  })
                  .map(s => {
                    const isSelected = linkData.studentId === s.id.toString();
                    const isAlreadyLinked = s.parentId !== null;

                    return (
                      <div
                        key={s.id}
                        onClick={() => {
                          if (!isAlreadyLinked) {
                            setLinkData({ ...linkData, studentId: s.id.toString() });
                          }
                        }}
                        className={`
                          relative p-4 rounded-lg border-2 cursor-pointer transition-all
                          ${isSelected ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-blue-300 hover:bg-gray-50'}
                          ${isAlreadyLinked ? 'opacity-50 cursor-not-allowed' : ''}
                        `}
                      >
                        {isSelected && (
                          <div className="absolute top-2 right-2 bg-blue-600 text-white rounded-full p-1">
                            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                            </svg>
                          </div>
                        )}

                        <div className="flex items-center gap-3">
                          {/* Student Avatar */}
                          <div className="h-12 w-12 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center text-white text-lg font-bold flex-shrink-0 overflow-hidden">
                            {(s.user?.photoUrl || s.photoUrl) ? (
                              <img
                                src={(s.user?.photoUrl || s.photoUrl).startsWith('data:') || (s.user?.photoUrl || s.photoUrl).startsWith('http') ? (s.user?.photoUrl || s.photoUrl) : `${API_BASE_URL}${(s.user?.photoUrl || s.photoUrl)}`}
                                alt=""
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span>{s.user?.firstName?.[0]}{s.user?.lastName?.[0]}</span>
                            )}
                          </div>

                          {/* Student Info */}
                          <div className="flex-1 min-w-0">
                            <h4 className="font-semibold text-gray-900 truncate">
                              {s.user?.firstName} {s.user?.lastName}
                            </h4>
                            <p className="text-sm text-gray-600">
                              {s.classModel?.name} {s.classModel?.arm}
                            </p>
                            <p className="text-xs text-gray-500 truncate">
                              {s.admissionNumber}
                            </p>
                          </div>

                          {/* Status Badge */}
                          {isAlreadyLinked && (
                            <div className="flex-shrink-0">
                              <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-yellow-100 text-yellow-800">
                                <svg className="w-3 h-3 mr-1" fill="currentColor" viewBox="0 0 20 20">
                                  <path fillRule="evenodd" d="M13.477 14.89A6 6 0 015.11 6.524l8.367 8.368zm1.414-1.414L6.524 5.11a6 6 0 018.367 8.367zM18 10a8 8 0 11-16 0 8 8 0 0116 0z" clipRule="evenodd" />
                                </svg>
                                Linked
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>

              {/* No Results */}
              {students.filter(s => {
                const searchTerm = (linkData.searchTerm || '').toLowerCase();
                if (!searchTerm) return true;
                const fullName = `${s.user?.firstName} ${s.user?.lastName}`.toLowerCase();
                const admission = s.admissionNumber?.toLowerCase() || '';
                const className = `${s.classModel?.name} ${s.classModel?.arm}`.toLowerCase();
                return fullName.includes(searchTerm) || admission.includes(searchTerm) || className.includes(searchTerm);
              }).length === 0 && (
                  <div className="text-center py-12">
                    <svg className="w-16 h-16 text-gray-300 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                    </svg>
                    <p className="text-gray-500">No students found matching your search</p>
                  </div>
                )}
            </div>

            {/* Footer */}
            <div className="p-6 border-t border-gray-200 bg-gray-50">
              <div className="flex justify-between items-center">
                <div className="text-sm text-gray-600">
                  {linkData.studentId ? (
                    <span className="text-blue-600 font-medium">
                      ✓ Student selected
                    </span>
                  ) : (
                    <span>Select a student to link</span>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      setShowLinkModal(false);
                      setLinkData({ parentId: '', studentId: '' });
                    }}
                    className="px-6 py-2 border border-gray-300 rounded-lg hover:bg-gray-100 font-medium transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleLink}
                    disabled={!linkData.studentId}
                    className={`px-6 py-2 rounded-lg font-semibold transition-colors ${linkData.studentId
                      ? 'bg-blue-600 text-white hover:bg-blue-700'
                      : 'bg-gray-300 text-gray-500 cursor-not-allowed'
                      }`}
                  >
                    Link Student
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteModal && deleteParent && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg shadow-xl p-6 w-full max-w-md">
            <div className="flex items-center gap-3 mb-4">
              <div className="bg-red-100 p-3 rounded-full">
                <svg className="w-6 h-6 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </div>
              <h3 className="text-lg font-bold text-gray-900">Delete Parent Account?</h3>
            </div>
            <p className="text-gray-700 mb-4">
              Are you sure you want to delete <strong>{deleteParent.user?.firstName} {deleteParent.user?.lastName}</strong>?
            </p>
            <div className="bg-yellow-50 border-l-4 border-yellow-400 p-3 rounded mb-4">
              <p className="text-sm text-yellow-700">
                <strong>Warning:</strong> This will delete the parent account and unlink all students. This action cannot be undone.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowDeleteModal(false)} className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 font-medium">Cancel</button>
              <button onClick={handleDelete} className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 font-semibold">Delete Parent</button>
            </div>
          </div>
        </div>
      )}

      {/* Parent Credentials Modal */}
      {showCredentialsModal && parentCredentials && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-[100] animate-in fade-in duration-300">
          <div className="bg-white rounded-[2.5rem] shadow-2xl p-8 w-full max-w-sm sm:max-w-md animate-in zoom-in-95 duration-300 border border-gray-100">
            <div className="text-center mb-6">
              <div className="bg-green-100 rounded-full p-4 w-16 h-16 mx-auto mb-4 flex items-center justify-center">
                <svg className="w-8 h-8 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <h3 className="text-2xl font-bold text-gray-900 mb-2">Parent Account Created!</h3>
              <p className="text-gray-600">Below are the login credentials for {parentCredentials.name}</p>
            </div>

            <div className="bg-gradient-to-r from-primary/5 to-primary/10 border-2 border-primary/20 rounded-lg p-6 mb-6">
              <div className="space-y-4">
                <div>
                  <label className="text-sm font-semibold text-gray-700 block mb-1">Username (Login ID)</label>
                  <div className="bg-white rounded-lg p-3 border border-primary/30">
                    <span className="text-lg font-mono font-bold text-gray-900">{parentCredentials.username}</span>
                  </div>
                </div>
                <div>
                  <label className="text-sm font-semibold text-gray-700 block mb-1">Temporary Password</label>
                  <div className="bg-white rounded-lg p-3 border border-primary/30">
                    <span className="text-lg font-mono font-bold text-gray-900">{parentCredentials.password}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-yellow-50 border-l-4 border-yellow-400 p-4 rounded mb-6">
              <p className="text-sm text-yellow-800">
                <strong>Important:</strong> The parent must change this password on first login for security.
              </p>
            </div>

            <div className="flex gap-2">
              <button
                onClick={() => {
                  const text = `Parent Login Credentials\n\nName: ${parentCredentials.name}\nUsername: ${parentCredentials.username}\nPassword: ${parentCredentials.password}\n\nPlease change password on first login.\n\n${pwaInstallMessage(buildShortLoginHost())}`;
                  navigator.clipboard.writeText(text);
                  alert('Credentials copied to clipboard!');
                }}
                className="flex-1 px-4 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-semibold flex items-center justify-center gap-2"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
                Copy
              </button>
              <button
                onClick={async () => {
                  try {
                    await printParentSlips({
                      settings: schoolSettings,
                      apiBase: API_BASE_URL,
                      layout: 'single',
                      slips: [{
                        parentName: parentCredentials.name,
                        wards: parentCredentials.wards || [],
                        username: parentCredentials.username,
                        password: parentCredentials.password,
                        isNewAccount: true
                      }]
                    });
                  } catch (e) {
                    console.error('Print error:', e);
                    alert('Could not open the print dialog.');
                  }
                }}
                className="flex-1 px-4 py-3 bg-primary text-white rounded-lg hover:brightness-90 font-semibold flex items-center justify-center gap-2"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                </svg>
                Print
              </button>
              <button
                onClick={() => {
                  setShowCredentialsModal(false);
                  setParentCredentials(null);
                }}
                className="flex-1 px-4 py-3 bg-gray-500 text-white rounded-lg hover:bg-gray-600 font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Phone Upload Modal */}
      {showBulkPhoneModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-[100] animate-in fade-in duration-300">
          <div className="bg-white rounded-[2.5rem] shadow-2xl p-6 sm:p-8 w-full max-w-lg animate-in zoom-in-95 duration-300 border border-gray-100 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-black text-gray-900">📤 Bulk Phone Number Upload</h3>
              <button onClick={() => setShowBulkPhoneModal(false)} className="text-gray-400 hover:text-gray-600 text-2xl leading-none">&times;</button>
            </div>

            {!bulkPhoneResults ? (
              <div>
                <div className="bg-blue-50 border-l-4 border-blue-400 p-4 rounded mb-4">
                  <p className="text-sm text-blue-800">
                    <strong>Instructions:</strong> First download the Phone Template using the green button, fill in/update the phone numbers in the highlighted column, then upload the file here.
                  </p>
                </div>

                <div className="border-2 border-dashed border-gray-200 rounded-2xl p-6 text-center mb-4 hover:border-primary/50 transition-colors">
                  <input
                    ref={bulkFileRef}
                    type="file"
                    accept=".xlsx,.xls"
                    onChange={(e) => setBulkPhoneFile(e.target.files[0])}
                    className="hidden"
                  />
                  <svg className="w-10 h-10 mx-auto text-gray-400 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                  </svg>
                  <button
                    onClick={() => bulkFileRef.current?.click()}
                    className="text-primary font-bold text-sm hover:underline"
                  >
                    Click to select file
                  </button>
                  {bulkPhoneFile && (
                    <p className="text-sm text-gray-600 mt-2 font-medium">📎 {bulkPhoneFile.name}</p>
                  )}
                </div>

                <div className="flex gap-3">
                  <button
                    onClick={() => setShowBulkPhoneModal(false)}
                    className="flex-1 px-4 py-3 bg-gray-100 text-gray-700 rounded-2xl hover:bg-gray-200 font-bold text-sm transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleBulkPhoneUpload}
                    disabled={!bulkPhoneFile || bulkPhoneLoading}
                    className="flex-1 px-4 py-3 bg-amber-600 text-white rounded-2xl hover:brightness-110 font-bold text-sm transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {bulkPhoneLoading ? (
                      <><div className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full"></div> Processing...</>
                    ) : (
                      'Upload & Update'
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div>
                {/* Results Summary */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
                  <div className="bg-green-50 rounded-xl p-3 text-center border border-green-200">
                    <div className="text-2xl font-black text-green-700">{bulkPhoneResults.updated?.length || 0}</div>
                    <div className="text-[10px] font-bold text-green-600 uppercase tracking-wider">Updated</div>
                  </div>
                  <div className="bg-blue-50 rounded-xl p-3 text-center border border-blue-200">
                    <div className="text-2xl font-black text-blue-700">{bulkPhoneResults.created?.length || 0}</div>
                    <div className="text-[10px] font-bold text-blue-600 uppercase tracking-wider">Created</div>
                  </div>
                  <div className="bg-gray-50 rounded-xl p-3 text-center border border-gray-200">
                    <div className="text-2xl font-black text-gray-700">{bulkPhoneResults.skipped?.length || 0}</div>
                    <div className="text-[10px] font-bold text-gray-600 uppercase tracking-wider">Skipped</div>
                  </div>
                  <div className="bg-red-50 rounded-xl p-3 text-center border border-red-200">
                    <div className="text-2xl font-black text-red-700">{bulkPhoneResults.failed?.length || 0}</div>
                    <div className="text-[10px] font-bold text-red-600 uppercase tracking-wider">Failed</div>
                  </div>
                </div>

                {/* Created accounts with credentials */}
                {bulkPhoneResults.created?.length > 0 && (
                  <div className="mb-4">
                    <h4 className="text-sm font-bold text-blue-800 mb-2">✨ New Parent Accounts Created</h4>
                    <div className="bg-blue-50 rounded-xl border border-blue-200 overflow-hidden">
                      <div className="max-h-40 overflow-y-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-blue-100 sticky top-0">
                            <tr>
                              <th className="px-3 py-2 text-left font-bold">Student</th>
                              <th className="px-3 py-2 text-left font-bold">Username</th>
                              <th className="px-3 py-2 text-left font-bold">Password</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-blue-100">
                            {bulkPhoneResults.created.map((c, i) => (
                              <tr key={i} className="hover:bg-blue-50">
                                <td className="px-3 py-2">{c.studentName}</td>
                                <td className="px-3 py-2 font-mono font-bold">{c.username}</td>
                                <td className="px-3 py-2 font-mono">{c.password}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {/* Updated list */}
                {bulkPhoneResults.updated?.length > 0 && (
                  <div className="mb-4">
                    <h4 className="text-sm font-bold text-green-800 mb-2">✅ Phone Numbers Updated</h4>
                    <div className="bg-green-50 rounded-xl border border-green-200 overflow-hidden">
                      <div className="max-h-32 overflow-y-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-green-100 sticky top-0">
                            <tr>
                              <th className="px-3 py-2 text-left font-bold">Student</th>
                              <th className="px-3 py-2 text-left font-bold">Old Phone</th>
                              <th className="px-3 py-2 text-left font-bold">New Phone</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-green-100">
                            {bulkPhoneResults.updated.map((u, i) => (
                              <tr key={i} className="hover:bg-green-50">
                                <td className="px-3 py-2">{u.studentName}</td>
                                <td className="px-3 py-2 text-gray-500 line-through">{u.oldPhone || '—'}</td>
                                <td className="px-3 py-2 font-bold text-green-700">{u.newPhone}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {/* Failed list */}
                {bulkPhoneResults.failed?.length > 0 && (
                  <div className="mb-4">
                    <h4 className="text-sm font-bold text-red-800 mb-2">❌ Failed</h4>
                    <div className="bg-red-50 rounded-xl border border-red-200 p-3 max-h-32 overflow-y-auto">
                      {bulkPhoneResults.failed.map((f, i) => (
                        <div key={i} className="text-xs text-red-700 mb-1">
                          <strong>{f.regNumber || 'Unknown'}:</strong> {f.error}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex gap-3">
                  {bulkPhoneResults.created?.length > 0 && (
                    <button
                      onClick={() => {
                        const lines = bulkPhoneResults.created.map(c => `${c.studentName} | Parent: ${c.parentName} | Username: ${c.username} | Password: ${c.password}`);
                        navigator.clipboard.writeText('NEW PARENT ACCOUNTS\n' + lines.join('\n'));
                        alert('Credentials copied to clipboard!');
                      }}
                      className="flex-1 px-4 py-3 bg-blue-600 text-white rounded-2xl hover:brightness-110 font-bold text-sm flex items-center justify-center gap-2"
                    >
                      📋 Copy Credentials
                    </button>
                  )}
                  <button
                    onClick={() => setShowBulkPhoneModal(false)}
                    className="flex-1 px-4 py-3 bg-gray-500 text-white rounded-2xl hover:bg-gray-600 font-bold text-sm"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ParentManagement;
