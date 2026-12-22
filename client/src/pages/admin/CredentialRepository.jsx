import React, { useState, useEffect } from 'react';
import { api } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { useSchoolSettings } from '../../hooks/useSchoolSettings';
import toast from 'react-hot-toast';
import { Search, Printer, Filter, Shield, Key, User, Download, Eye, EyeOff } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';

const CredentialRepository = () => {
  const { user } = useAuth();
  const { settings: schoolSettings } = useSchoolSettings();
  // Short address to type, plus the full school login link for the QR code
  const shortHost = window.location.host.replace(/^www\./, '');
  const loginUrl = schoolSettings?.schoolSlug
    ? `${window.location.origin}/${schoolSettings.schoolSlug}/login`
    : `${window.location.origin}/login`;
  const [students, setStudents] = useState([]);
  const [parents, setParents] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewType, setViewType] = useState('students'); // 'students', 'parents', or 'teachers'
  const [selectedClass, setSelectedClass] = useState('all');
  const [showPasswords, setShowPasswords] = useState({});
  const [sortMode, setSortMode] = useState('alpha'); // 'alpha' | 'class'
  const [selected, setSelected] = useState({ students: {}, parents: {}, teachers: {} });

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      setLoading(true);
      const [studentsRes, classesRes, parentsRes, teachersRes] = await Promise.all([
        api.get('/api/students'),
        api.get('/api/classes'),
        api.get('/api/parents'),
        api.get('/api/users?role=teacher')
      ]);

      if (studentsRes.ok) {
        const studentsData = await studentsRes.json();
        setStudents(Array.isArray(studentsData) ? studentsData : []);
      }
      
      if (classesRes.ok) {
        const classesData = await classesRes.json();
        setClasses(Array.isArray(classesData) ? classesData : []);
      }

      if (parentsRes.ok) {
        const parentsData = await parentsRes.json();
        setParents(Array.isArray(parentsData) ? parentsData : []);
      }

      if (teachersRes.ok) {
        const teachersData = await teachersRes.json();
        setTeachers(Array.isArray(teachersData) ? teachersData : []);
      }
    } catch (error) {
      console.error('Error fetching data:', error);
      toast.error('Failed to load credentials repository');
    } finally {
      setLoading(false);
    }
  };

  const togglePasswordVisibility = (id) => {
    setShowPasswords(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  const getClassName = (classId) => {
    if (!classId) return 'Unassigned';
    const foundClass = classes.find(c => c.id === classId || c.id === parseInt(classId));
    return foundClass ? `${foundClass.name} ${foundClass.arm || ''}` : 'Unknown Class';
  };

  // ---- Ordering helpers (A-Z or class-wise) ----
  const nameOf = (item) => (viewType === 'teachers'
    ? `${item.firstName || ''} ${item.lastName || ''}`
    : `${item.user?.firstName || ''} ${item.user?.lastName || ''}`).trim();

  // Position of a class in the school's own class list (unknown classes go last)
  const classOrder = (classId) => {
    const i = classes.findIndex(c => c.id === classId || c.id === parseInt(classId));
    return i === -1 ? 9999 : i;
  };

  // A ward's class label for display (parents view)
  const wardClassLabel = (ward) => (ward.classModel
    ? `${ward.classModel.name} ${ward.classModel.arm || ''}`.trim()
    : getClassName(ward.classId).trim());

  // A parent is grouped under the class of their lowest-ordered ward
  const primaryWard = (parent) => (parent.students || [])
    .slice()
    .sort((a, b) => classOrder(a.classId) - classOrder(b.classId))[0];

  const groupInfo = (item) => {
    if (viewType === 'students') return { order: classOrder(item.classId), label: getClassName(item.classId).trim() };
    if (viewType === 'parents') {
      const w = primaryWard(item);
      return w ? { order: classOrder(w.classId), label: wardClassLabel(w) } : { order: 10000, label: 'No linked ward' };
    }
    return { order: 0, label: 'Staff' };
  };

  const buildGroups = (list) => {
    if (sortMode !== 'class' || viewType === 'teachers') return [{ key: 'all', label: null, items: list }];
    const out = [];
    list.forEach(item => {
      const g = groupInfo(item);
      const last = out[out.length - 1];
      if (last && last.label === g.label) last.items.push(item);
      else out.push({ key: `${g.order}-${g.label}`, label: g.label, items: [item] });
    });
    return out;
  };

  const filteredRaw = viewType === 'students' 
    ? students.filter(student => {
        const matchesSearch = 
          `${student.user?.firstName} ${student.user?.lastName}`.toLowerCase().includes(searchQuery.toLowerCase()) ||
          student.admissionNumber?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          student.user?.username?.toLowerCase().includes(searchQuery.toLowerCase());
        
        const matchesClass = selectedClass === 'all' || student.classId?.toString() === selectedClass;
        return matchesSearch && matchesClass;
      })
    : viewType === 'parents'
    ? parents.filter(parent => {
        const q = searchQuery.toLowerCase();
        const matchesSearch = 
          `${parent.user?.firstName} ${parent.user?.lastName}`.toLowerCase().includes(q) ||
          (parent.phone?.toLowerCase() || '').includes(q) ||
          parent.user?.username?.toLowerCase().includes(q) ||
          (parent.students || []).some(w => `${w.user?.firstName || ''} ${w.user?.lastName || ''}`.toLowerCase().includes(q));
        const matchesClass = selectedClass === 'all' || (parent.students || []).some(w => w.classId?.toString() === selectedClass);
        return matchesSearch && matchesClass;
      })
    : teachers.filter(teacher => {
        const matchesSearch = 
          `${teacher.firstName} ${teacher.lastName}`.toLowerCase().includes(searchQuery.toLowerCase()) ||
          teacher.teacher?.staffId?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          teacher.username?.toLowerCase().includes(searchQuery.toLowerCase());
        return matchesSearch;
      });

  const filteredData = [...filteredRaw].sort((a, b) => {
    if (sortMode === 'class' && viewType !== 'teachers') {
      const d = groupInfo(a).order - groupInfo(b).order;
      if (d) return d;
    }
    return nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: 'base' });
  });

  // ---- Checkbox selection (kept separately for each tab) ----
  const selMap = selected[viewType] || {};
  const isSel = (id) => !!selMap[id];
  const setMany = (ids, value) => setSelected(prev => {
    const m = { ...(prev[viewType] || {}) };
    ids.forEach(id => { if (value) m[id] = true; else delete m[id]; });
    return { ...prev, [viewType]: m };
  });
  const clearSelection = () => setSelected(prev => ({ ...prev, [viewType]: {} }));
  const visibleIds = filteredData.map(i => i.id);
  const selectedItems = filteredData.filter(i => isSel(i.id));
  const selectedCount = selectedItems.length;
  const allVisibleSelected = visibleIds.length > 0 && selectedCount === visibleIds.length;
  const screenGroups = buildGroups(filteredData);
  // Print only what is ticked; with nothing ticked, print everything shown
  const printGroups = buildGroups(selectedCount > 0 ? selectedItems : filteredData);

  const handlePrint = () => {
    window.print();
  };

  if (loading) {
    return (
      <div className="min-h-[400px] flex flex-col items-center justify-center space-y-4">
        <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
        <p className="text-gray-500 font-medium animate-pulse">Loading Credential Repository...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-20">
      {/* Header - Hidden on Print */}
      <div className="print:hidden space-y-6">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <div className="p-2 bg-indigo-100 rounded-lg">
                <Shield className="w-5 h-5 text-indigo-600" />
              </div>
              <h1 className="text-2xl font-black text-gray-900 tracking-tight">Credential Repository</h1>
            </div>
            <p className="text-gray-500 text-sm font-medium">
              View and print {viewType} login credentials in bulk for distribution.
            </p>
          </div>
          <button
            onClick={handlePrint}
            className="flex items-center gap-2 bg-indigo-600 text-white px-6 py-3 rounded-xl font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-100 active:scale-95"
          >
            <Printer size={20} />
            {selectedCount > 0 ? `Print Selected (${selectedCount})` : 'Print All Filtered'}
          </button>
        </div>

        {/* View Switcher */}
        <div className="flex p-1 bg-gray-100 rounded-2xl w-full sm:w-fit overflow-x-auto">
          <button
            onClick={() => setViewType('students')}
            className={`flex-1 sm:flex-none px-8 py-3 rounded-xl font-black uppercase text-[10px] tracking-widest transition-all whitespace-nowrap ${
              viewType === 'students' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            Students
          </button>
          <button
            onClick={() => setViewType('parents')}
            className={`flex-1 sm:flex-none px-8 py-3 rounded-xl font-black uppercase text-[10px] tracking-widest transition-all whitespace-nowrap ${
              viewType === 'parents' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            Parents
          </button>
          <button
            onClick={() => setViewType('teachers')}
            className={`flex-1 sm:flex-none px-8 py-3 rounded-xl font-black uppercase text-[10px] tracking-widest transition-all whitespace-nowrap ${
              viewType === 'teachers' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            Teachers
          </button>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-white p-4 rounded-2xl shadow-sm border border-gray-100">
          <div className="relative col-span-1 md:col-span-2">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-5 h-5" />
            <input
              type="text"
              placeholder={`Search by name, ${viewType === 'students' ? 'admission no' : viewType === 'parents' ? 'phone, ward' : 'staff ID'}, or username...`}
              className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          {(viewType === 'students' || viewType === 'parents') && (
            <div className="relative">
              <Filter className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-5 h-5" />
              <select
                className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all appearance-none"
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
              >
                <option value="all">{viewType === 'parents' ? 'All Classes (by ward)' : 'All Classes'}</option>
                {classes.map(c => (
                  <option key={c.id} value={c.id}>{c.name} {c.arm}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Sort + selection toolbar - Hidden on Print */}
      <div className="print:hidden flex flex-wrap items-center gap-4 bg-white p-4 rounded-2xl shadow-sm border border-gray-100">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-black uppercase tracking-widest text-gray-400">Sort</span>
          <div className="flex p-1 bg-gray-100 rounded-xl">
            <button
              onClick={() => setSortMode('alpha')}
              className={`px-4 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all ${sortMode === 'alpha' || viewType === 'teachers' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
            >
              A to Z
            </button>
            {viewType !== 'teachers' && (
              <button
                onClick={() => setSortMode('class')}
                className={`px-4 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all ${sortMode === 'class' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
              >
                Class-wise
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4 ml-auto">
          <label className="flex items-center gap-2 text-sm font-bold text-gray-700 cursor-pointer select-none">
            <input
              type="checkbox"
              className="w-5 h-5 accent-indigo-600"
              checked={allVisibleSelected}
              disabled={filteredData.length === 0}
              onChange={() => setMany(visibleIds, !allVisibleSelected)}
            />
            Select all shown ({filteredData.length})
          </label>
          {selectedCount > 0 && (
            <button onClick={clearSelection} className="text-sm font-bold text-red-600 hover:text-red-700">
              Clear selection ({selectedCount})
            </button>
          )}
        </div>
      </div>

      {/* Stats - Hidden on Print */}
      <div className="print:hidden flex gap-4 overflow-x-auto pb-2">
        <div className="bg-white px-4 py-2 rounded-full border border-gray-200 text-xs font-bold text-gray-600 flex items-center gap-2 whitespace-nowrap">
          <User size={14} className="text-blue-500" />
          Showing {filteredData.length} {viewType.charAt(0).toUpperCase() + viewType.slice(1)}
        </div>
        {selectedCount > 0 && (
          <div className="bg-indigo-50 px-4 py-2 rounded-full border border-indigo-200 text-xs font-bold text-indigo-700 flex items-center gap-2 whitespace-nowrap">
            {selectedCount} selected for printing
          </div>
        )}
        <div className="bg-white px-4 py-2 rounded-full border border-gray-200 text-xs font-bold text-gray-600 flex items-center gap-2 whitespace-nowrap">
          <Key size={14} className="text-amber-500" />
          Passwords Masked by Default
        </div>
      </div>

      {/* Credentials Grid - Screen View */}
      <div className="print:hidden space-y-8">
        {filteredData.length > 0 ? (
          screenGroups.map(group => (
            <div key={group.key}>
              {group.label && (
                <label className="flex items-center gap-3 mb-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    className="w-5 h-5 accent-indigo-600"
                    checked={group.items.every(i => isSel(i.id))}
                    onChange={() => setMany(group.items.map(i => i.id), !group.items.every(i => isSel(i.id)))}
                  />
                  <span className="text-sm font-black uppercase tracking-wider text-gray-800">{group.label}</span>
                  <span className="text-xs font-bold text-gray-400">{group.items.length}</span>
                </label>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {group.items.map(item => (
            <div key={item.id} className={`bg-white p-5 rounded-2xl shadow-sm border transition-all group ${isSel(item.id) ? 'border-indigo-500 ring-2 ring-indigo-200' : 'border-gray-100 hover:border-indigo-200'}`}>
              <div className="flex justify-between items-start mb-4">
                <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  className="w-5 h-5 accent-indigo-600 cursor-pointer"
                  checked={isSel(item.id)}
                  onChange={() => setMany([item.id], !isSel(item.id))}
                  aria-label="Select for printing"
                />
                <div className="w-10 h-10 bg-indigo-50 rounded-xl flex items-center justify-center text-indigo-600 font-black">
                  {viewType === 'teachers' 
                    ? `${item.firstName?.[0] || ''}${item.lastName?.[0] || ''}`
                    : `${item.user?.firstName?.[0] || ''}${item.user?.lastName?.[0] || ''}`
                  }
                </div>
                </div>
                <button 
                  onClick={() => togglePasswordVisibility(item.id)}
                  className="p-2 text-gray-400 hover:text-indigo-600 transition-colors"
                >
                  {showPasswords[item.id] ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              <h3 className="font-bold text-gray-900 truncate">
                {viewType === 'teachers' ? `${item.firstName} ${item.lastName}` : `${item.user?.firstName} ${item.user?.lastName}`}
              </h3>
              <p className={`text-[10px] text-gray-400 font-bold uppercase tracking-widest ${viewType === 'parents' ? 'mb-1' : 'mb-4'}`}>
                {viewType === 'students' 
                  ? `${getClassName(item.classId)} • ${item.admissionNumber}`
                  : viewType === 'parents' 
                    ? `Parent Portal • ${item.phone || 'No Phone'}`
                    : `Staff Portal • ${item.teacher?.staffId || 'No ID'}`
                }
              </p>
              {viewType === 'parents' && (
                <p className="max-w-none text-left text-xs text-gray-600 leading-snug mb-4">
                  {(item.students || []).length > 0
                    ? item.students.map(w => `${w.user?.firstName || ''} ${w.user?.lastName || ''} (${wardClassLabel(w)})`).join(', ')
                    : 'No linked ward'}
                </p>
              )}
              
              <div className="space-y-2">
                <div className="bg-gray-50 rounded-lg p-2 flex justify-between items-center">
                  <span className="text-[9px] font-black text-gray-400 uppercase">Username</span>
                  <span className="text-xs font-mono font-bold text-gray-700">
                    {viewType === 'teachers' ? item.username : item.user?.username}
                  </span>
                </div>
                <div className="bg-gray-50 rounded-lg p-2 flex justify-between items-center">
                  <span className="text-[9px] font-black text-gray-400 uppercase">Password</span>
                  <span className="text-xs font-mono font-bold text-gray-700">
                    {showPasswords[item.id] 
                      ? (viewType === 'students' ? (item.user?.tempPassword || '123456') 
                         : viewType === 'parents' ? 'parent123'
                         : `${item.firstName}${(item.lastName ? item.lastName.charAt(0).toUpperCase() : '')}@123`) 
                      : '••••••••'
                    }
                  </span>
                </div>
              </div>
            </div>
                ))}
              </div>
            </div>
          ))
        ) : (
          <div className="py-20 text-center">
            <div className="w-16 h-16 bg-gray-50 rounded-full flex items-center justify-center mx-auto mb-4">
              <Shield className="w-8 h-8 text-gray-300" />
            </div>
            <h3 className="text-lg font-bold text-gray-900">No matching {viewType} found</h3>
            <p className="text-gray-500">Adjust your search or filters to find specific credentials.</p>
          </div>
        )}
      </div>

      {/* PRINT AREA - Visible only when printing */}
      <div className="hidden print:block font-sans">
        <div className="text-center mb-3 pb-2 border-b-2 border-gray-200">
          <h1 className="text-xl font-black uppercase tracking-tighter text-gray-900 mb-0.5">
            {schoolSettings?.schoolName || 'Hirzul Amani'}
          </h1>
          <h2 className="text-sm font-bold text-gray-600 italic">{viewType.charAt(0).toUpperCase() + viewType.slice(1)} Login Credentials Repository</h2>
          <p className="text-[10px] text-gray-400 mt-0.5">Generated on {new Date().toLocaleDateString()} {(viewType === 'students' || viewType === 'parents') && `• ${selectedClass === 'all' ? 'All Classes' : getClassName(selectedClass).trim()}`}{selectedCount > 0 && ` • ${selectedCount} selected`}</p>
        </div>

        <div className="grid grid-cols-2 gap-0 border-l border-t border-gray-300">
          {printGroups.map(group => (
            <React.Fragment key={group.key}>
              {group.label && (
                <div className="col-span-2 px-3 py-1 bg-gray-100 border-r border-b border-gray-300 text-[10px] font-black uppercase tracking-widest text-gray-700 break-after-avoid">
                  {group.label} ({group.items.length})
                </div>
              )}
              {group.items.map(item => (
            <div key={item.id} className="px-3 py-2 border-r border-b border-gray-300 flex flex-col gap-1.5 break-inside-avoid relative">
              <div className="absolute top-2 right-2 opacity-[0.05] pointer-events-none">
                 <Shield size={40} />
              </div>

              {/* Card Header (School Name & Logo) */}
              <div className="flex items-center gap-2 pb-1 border-b border-gray-100">
                {schoolSettings?.logoUrl ? (
                  <img src={schoolSettings.logoUrl} alt="Logo" className="w-5 h-5 object-contain grayscale" />
                ) : (
                  <Shield className="w-4 h-4 text-indigo-600" />
                )}
                <div className="flex-1 min-w-0">
                  <h4 className="text-[10px] font-black uppercase text-gray-800 tracking-tighter leading-tight truncate">
                    {schoolSettings?.schoolName || 'Hirzul Amani'}
                  </h4>
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center gap-2 mb-0.5">
                   <h3 className="text-sm font-black uppercase text-gray-900 leading-none">
                     {viewType === 'teachers' ? `${item.firstName} ${item.lastName}` : `${item.user?.firstName} ${item.user?.lastName}`}
                   </h3>
                   <span className="text-[9px] font-mono font-bold bg-gray-100 px-1.5 rounded border border-gray-200 whitespace-nowrap">
                     {viewType === 'students' ? item.admissionNumber : viewType === 'parents' ? (item.phone || 'No Phone') : item.teacher?.staffId || 'Staff'}
                   </span>
                </div>
                <p className="max-w-none text-left text-[8px] font-black text-indigo-600 uppercase tracking-widest mb-0.5">
                  Type: {viewType === 'students' ? `Student (${getClassName(item.classId)})` : viewType === 'parents' ? 'Parent Guardian' : 'Staff / Teacher'}
                </p>
                {viewType === 'parents' && (item.students || []).length > 0 && (
                  <p className="max-w-none text-left text-[8.5px] font-semibold text-gray-700 leading-tight mb-0.5">
                    Wards: {item.students.map(w => `${w.user?.firstName || ''} ${w.user?.lastName || ''} (${wardClassLabel(w)})`).join(', ')}
                  </p>
                )}
                
                <div className="grid grid-cols-2 gap-x-3 mt-1">
                  <div className="border-b border-gray-200 py-0.5 min-w-0">
                    <span className="block text-[7px] uppercase font-black text-gray-400 leading-none mb-0.5">Username</span>
                    <span className="block text-[11px] font-mono font-bold text-gray-800 break-all leading-tight">
                      {viewType === 'teachers' ? item.username : item.user?.username}
                    </span>
                  </div>
                  <div className="border-b border-gray-200 py-0.5 min-w-0">
                    <span className="block text-[7px] uppercase font-black text-gray-400 leading-none mb-0.5">Default Password</span>
                    <span className="block text-[11px] font-mono font-bold text-gray-800 break-all leading-tight">
                      {viewType === 'students' ? (item.user?.tempPassword || '123456') 
                        : viewType === 'parents' ? 'parent123'
                        : `${item.firstName}${(item.lastName ? item.lastName.charAt(0).toUpperCase() : '')}@123`
                      }
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-1.5 border-t border-gray-200 flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <p className="max-w-none text-left text-[7px] font-bold uppercase tracking-wider text-gray-500 leading-none">Log in at</p>
                  <p className="max-w-none text-left text-[13px] font-black text-gray-900 leading-tight">{shortHost}</p>
                  <p className="max-w-none text-left text-[8.5px] font-semibold text-gray-900 leading-tight mt-0.5">
                    Scan the QR code or type the address above. Change your password after your first login.
                  </p>
                  <p className="max-w-none text-left text-[8.5px] font-black uppercase tracking-wider text-indigo-700 leading-tight mt-1">Install the app on your phone</p>
                  <p className="max-w-none text-left text-[8.5px] text-gray-800 leading-tight">
                    <span className="font-bold">Android (Chrome):</span> open the link, tap the green <span className="font-bold">Install App</span> button beside the username box, then tap <span className="font-bold">Install</span>.
                  </p>
                  <p className="max-w-none text-left text-[8.5px] text-gray-800 leading-tight">
                    <span className="font-bold">iPhone (Safari):</span> open the link, tap <span className="font-bold">Install App</span> and follow the steps shown (<span className="font-bold">Share</span>, then <span className="font-bold">Add to Home Screen</span>).
                  </p>
                </div>
                <div className="flex-none text-center">
                  <QRCodeSVG value={loginUrl} size={64} level="M" marginSize={0} bgColor="#ffffff" fgColor="#000000" />
                  <p className="max-w-none text-center text-[7px] font-bold text-gray-600 mt-0.5 leading-none">Scan to open</p>
                </div>
              </div>
            </div>
              ))}
            </React.Fragment>
          ))}
        </div>
        
        <div className="mt-3 text-center text-[9px] text-gray-400 italic">
          &copy; {new Date().getFullYear()} {schoolSettings?.schoolName}. Standard security policies apply. Logins are tracked for safety.
        </div>
      </div>

      <style jsx="true">{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 15mm;
          }
          body {
            background: white !important;
            color: black !important;
            -webkit-print-color-adjust: exact;
          }
          .print-grid {
             display: grid;
             grid-template-columns: repeat(2, 1fr);
          }
        }
      `}</style>
    </div>
  );
};

export default CredentialRepository;
