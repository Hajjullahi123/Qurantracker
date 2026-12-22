import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api';
import { toast } from '../../utils/toast';
import PageHeader from '../../components/ui/PageHeader';
import EmptyState from '../../components/ui/EmptyState';
import ResponsiveTable from '../../components/ui/ResponsiveTable';
import { SkeletonRows } from '../../components/ui/Loading';

const PromotionHistory = () => {
  const navigate = useNavigate();
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedClasses, setExpandedClasses] = useState(new Set());
  const [undoing, setUndoing] = useState(false);

  const toggleClassExpansion = (classId) => {
    setExpandedClasses(prev => {
      const next = new Set(prev);
      if (next.has(classId)) {
        next.delete(classId);
      } else {
        next.add(classId);
      }
      return next;
    });
  };

  useEffect(() => {
    fetchHistory();
  }, []);

  const fetchHistory = async () => {
    try {
      const response = await api.get('/api/promotion/history');
      const data = await response.json();
      if (Array.isArray(data)) {
        setHistory(data);
      } else {
        console.error('Expected array for promotion history, got:', data);
        setHistory([]);
      }
    } catch (error) {
      toast.error('Failed to load promotion history');
      setHistory([]);
    } finally {
      setLoading(false);
    }
  };

  // Move students back to the class they were promoted from (only allowed while the promotion is their latest move)
  const undoPromotions = async (items) => {
    const ids = items.filter(i => i.canUndo).map(i => i.id);
    if (ids.length === 0) return;
    const who = ids.length === 1
      ? `${items.find(i => i.id === ids[0]).student?.user?.firstName || 'this student'}`
      : `${ids.length} students`;
    if (!window.confirm(`Undo the promotion of ${who}? They go back to their previous class and their fee bills follow the old class again. Results, attendance and payments are not changed.`)) return;
    setUndoing(true);
    try {
      const response = await api.post('/api/promotion/undo', { historyIds: ids });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Undo failed');
      toast.success(data.message);
      await fetchHistory();
    } catch (error) {
      toast.error(error.message || 'Undo failed');
    } finally {
      setUndoing(false);
    }
  };

  const filteredHistory = Array.isArray(history) ? history.filter(item => {
    const fullName = `${item.student.user.firstName} ${item.student.user.lastName}`.toLowerCase();
    return fullName.includes(searchTerm.toLowerCase());
  }) : [];

  const exportToCSV = () => {
    const headers = ['Date', 'Student', 'From Class', 'To Class', 'Session', 'Type', 'Performed By'];
    const rows = filteredHistory.map(item => [
      new Date(item.createdAt).toLocaleDateString(),
      `${item.student.user.firstName} ${item.student.user.lastName}`,
      item.fromClass ? `${item.fromClass.name} ${item.fromClass.arm}` : 'N/A',
      item.toClass ? `${item.toClass.name} ${item.toClass.arm}` : 'Graduated',
      item.academicSession ? item.academicSession.name : 'N/A',
      item.type.toUpperCase(),
      `Admin ID: ${item.performedBy}`
    ]);

    const csvContent = "data:text/csv;charset=utf-8,"
      + [headers, ...rows].map(e => e.join(",")).join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `promotion_history_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const groupedHistory = filteredHistory.reduce((acc, item) => {
    const classId = item.fromClass ? item.fromClass.id : 'unknown';
    const sessionId = item.academicSession ? item.academicSession.id : 'unknown';
    const sessionName = item.academicSession ? item.academicSession.name : 'Unknown Session';
    const key = `${classId}_${sessionId}`;

    if (!acc[key]) {
      acc[key] = {
        classId,
        sessionId,
        name: `${item.fromClass ? `${item.fromClass.name} ${item.fromClass.arm || ''}` : 'Unknown/Others'} (${sessionName})`,
        items: []
      };
    }
    acc[key].items.push(item);
    return acc;
  }, {});

  const sortedGroupKeys = Object.keys(groupedHistory).sort((a, b) => {
    return groupedHistory[a].name.localeCompare(groupedHistory[b].name);
  });

  const className = (c) => (c ? `${c.name} ${c.arm || ''}`.trim() : null);

  const historyColumns = [
    {
      key: 'student',
      header: 'Student',
      primary: true,
      render: (item) => `${item.student?.user?.firstName || ''} ${item.student?.user?.lastName || ''}`.trim() || 'Student'
    },
    { key: 'date', header: 'Date', render: (item) => new Date(item.createdAt).toLocaleDateString() },
    {
      key: 'transition',
      header: 'Transition',
      render: (item) => (
        <span className="inline-flex items-center gap-2 flex-wrap justify-end">
          <span className="text-gray-500">{className(item.fromClass) || 'N/A'}</span>
          <svg className="w-4 h-4 text-gray-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
          <span className="font-semibold text-primary">
            {item.toClass ? className(item.toClass) : <span className="text-accent italic">GRADUATED</span>}
          </span>
        </span>
      )
    },
    { key: 'session', header: 'Session', render: (item) => item.academicSession?.name || 'N/A' },
    {
      key: 'type',
      header: 'Type',
      align: 'center',
      render: (item) => (
        <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-widest ${item.type === 'promotion' ? 'bg-green-100 text-green-700' :
          item.type === 'graduation' ? 'bg-blue-100 text-blue-700' : 'bg-amber-100 text-amber-700'}`}>
          {item.type}
        </span>
      )
    },
    { key: 'by', header: 'Performed By', hideOnMobile: true, className: 'text-gray-500 text-xs', render: (item) => `Admin (ID: ${item.performedBy})` },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (item) => (item.type === 'promotion' || item.type === 'graduation') ? (
        <div className="flex justify-end gap-3 flex-wrap">
          <button onClick={() => navigate(`/dashboard/certificate/${item.student.id}`)} className="text-blue-600 hover:text-blue-900 text-sm font-medium" title="View Certificate">Certificate</button>
          <button onClick={() => navigate(`/dashboard/testimonial/${item.student.id}`)} className="text-purple-600 hover:text-purple-900 text-sm font-medium" title="View Testimonial">Testimonial</button>
          {item.canUndo && (
            <button onClick={() => undoPromotions([item])} disabled={undoing} className="text-red-600 hover:text-red-800 text-sm font-medium disabled:opacity-50" title="Move the student back to the previous class">Undo</button>
          )}
        </div>
      ) : null
    }
  ];

  return (
    <div className="max-w-7xl mx-auto p-4 sm:p-6">
      <PageHeader
        title="Promotion & Graduation History"
        description="Audit trail of student academic transitions"
        actions={(
          <button
            onClick={exportToCSV}
            className="bg-green-600 hover:bg-green-700 text-white px-5 py-2.5 rounded-xl font-bold shadow-lg transition-all flex items-center space-x-2"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
            <span>Export to CSV</span>
          </button>
        )}
      />

      <div className="bg-white rounded-2xl shadow-xl border border-gray-100 overflow-hidden">
        <div className="p-6 border-b border-gray-100 bg-gray-50 flex items-center justify-between">
          <div className="relative w-full max-w-md">
            <input
              type="text"
              placeholder="Search by student name..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border-gray-300 focus:ring-primary focus:border-primary"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <svg className="w-5 h-5 text-gray-400 absolute left-3 top-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
          </div>
          <div className="text-sm text-gray-500 font-medium">
            Showing {filteredHistory.length} records
          </div>
        </div>

        <div className="overflow-x-auto p-4 space-y-4">
          {loading ? (
            <SkeletonRows rows={6} />
          ) : sortedGroupKeys.length > 0 ? (
            sortedGroupKeys.map((groupKey) => {
              const group = groupedHistory[groupKey];
              const isExpanded = expandedClasses.has(groupKey);
              return (
                <div key={groupKey} className="bg-white rounded-lg shadow overflow-hidden border border-gray-100">
                  <button
                    onClick={() => toggleClassExpansion(groupKey)}
                    className="w-full flex justify-between items-center p-4 bg-gray-50 hover:bg-gray-100 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-lg text-gray-800">
                        {group.name}
                      </span>
                      <span className="bg-primary/10 text-primary text-xs px-2 py-1 rounded-full font-medium">
                        {group.items.length} Records
                      </span>
                    </div>
                    <svg
                      className={`w-5 h-5 text-gray-500 transform transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-gray-200">
                      {(group.classId !== 'unknown' && group.sessionId !== 'unknown') && (
                        <div className="p-3 bg-white flex justify-end items-center gap-3 border-b border-gray-200">
                          <span className="text-sm font-semibold text-gray-700 mr-auto ml-2">Bulk Actions:</span>
                          {group.items.some(i => i.canUndo) && (
                            <button
                              onClick={(e) => { e.stopPropagation(); undoPromotions(group.items); }}
                              disabled={undoing}
                              className="bg-red-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-red-700 font-medium transition-colors shadow-sm disabled:opacity-50"
                            >
                              Undo promotions ({group.items.filter(i => i.canUndo).length})
                            </button>
                          )}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/dashboard/history-bulk-certificates/${group.classId}/${group.sessionId}`);
                            }}
                            className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-blue-700 font-medium transition-colors shadow-sm"
                          >
                            Print Certificates
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/dashboard/history-bulk-testimonials/${group.classId}/${group.sessionId}`);
                            }}
                            className="bg-purple-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-purple-700 font-medium transition-colors shadow-sm"
                          >
                            Print Testimonials
                          </button>
                        </div>
                      )}
                      <ResponsiveTable
                        columns={historyColumns}
                        rows={group.items}
                      />
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <EmptyState
              title={searchTerm ? 'No matching records' : 'No promotions yet'}
              message={searchTerm ? 'Try a different name.' : 'Promoted and graduated students will be listed here.'}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default PromotionHistory;
