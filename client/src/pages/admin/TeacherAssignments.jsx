import React, { useState, useEffect } from 'react';
import { api } from '../../api';
import { useAuth } from '../../context/AuthContext';

const TeacherAssignments = () => {
  const { user } = useAuth();
  const [assignments, setAssignments] = useState([]);
  const [olderCount, setOlderCount] = useState(0); // assignments saved before terms existed (they cause doubled rows)
  const [teachers, setTeachers] = useState([]);
  const [classes, setClasses] = useState([]);
  const [classSubjects, setClassSubjects] = useState([]);
  const [terms, setTerms] = useState([]);
  const [showForm, setShowForm] = useState(true);
  const [showRollover, setShowRollover] = useState(false);
  const [selectedRolloverTermId, setSelectedRolloverTermId] = useState('');

  const [formData, setFormData] = useState({
    teacherId: '',
    classSubjectIds: [],
    selectedClassId: '', // Helper for filtering subjects
    selectedSubjectId: '' // Helper for filtering classes (By Subject mode)
  });
  const [editingId, setEditingId] = useState(null);
  const [assignMode, setAssignMode] = useState('byClass'); // 'byClass' or 'bySubject'
  const [groupBy, setGroupBy] = useState('class'); // 'teacher' or 'class'

  useEffect(() => {
    fetchAssignments();
    fetchOlderCount();
    fetchTeachers();
    fetchClasses();
    fetchAllClassSubjects();
    fetchTerms();
  }, []);

  const fetchTerms = async () => {
    try {
      const response = await api.get('/api/terms');
      const data = await response.json();
      setTerms(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Error fetching terms:', error);
    }
  };


  const fetchAssignments = async () => {
    try {
      const response = await api.get(`/api/teacher-assignments?t=${Date.now()}`);
      const data = await response.json();
      setAssignments(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Error fetching assignments:', error);
    }
  };

  const fetchOlderCount = async () => {
    if (!['admin', 'principal'].includes(user?.role)) return;
    try {
      const response = await api.get('/api/teacher-assignments/legacy-count');
      if (response.ok) setOlderCount((await response.json()).count || 0);
    } catch (error) { /* the banner is only a hint */ }
  };

  const fetchTeachers = async () => {
    try {
      const response = await api.get('/api/users?role=teacher');
      const data = await response.json();
      setTeachers(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Error fetching teachers:', error);
    }
  };

  const fetchClasses = async () => {
    try {
      const response = await api.get(`/api/classes?t=${Date.now()}`);
      const data = await response.json();
      setClasses(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Error fetching classes:', error);
    }
  };

  const fetchAllClassSubjects = async () => {
    try {
      const response = await api.get(`/api/class-subjects?t=${Date.now()}`);
      const data = await response.json();
      setClassSubjects(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Error fetching class subjects:', error);
    }
  };


  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      if (formData.classSubjectIds.length === 0) {
        return alert(assignMode === 'bySubject' ? "Please select at least one class." : "Please select at least one subject.");
      }

      if (editingId) {
        const payload = {
          teacherId: formData.teacherId,
          classSubjectId: formData.classSubjectIds[0]
        };
        const response = await api.put(`/api/teacher-assignments/${editingId}`, payload);
        const result = await response.json();
        
        if (response.ok) {
          alert('Assignment updated!');
          setFormData({ teacherId: '', classSubjectIds: [], selectedClassId: '', selectedSubjectId: '' });
          setEditingId(null);
          setShowForm(false);
          fetchAssignments();
          fetchAllClassSubjects();
          fetchClasses();
        } else {
          alert(`Error: ${result.error}`);
        }
      } else {
        if (formData.classSubjectIds.length === 1) {
          const payload = {
            teacherId: formData.teacherId,
            classSubjectId: formData.classSubjectIds[0]
          };
          const response = await api.post('/api/teacher-assignments', payload);
          const result = await response.json();
          if (response.ok) {
            alert('Teacher assigned successfully!');
            setFormData({ teacherId: '', classSubjectIds: [], selectedClassId: '', selectedSubjectId: '' });
            setEditingId(null);
            setShowForm(false);
            fetchAssignments();
            fetchAllClassSubjects();
            fetchClasses();
          } else {
            alert(`Error: ${result.error}`);
          }
        } else {
          const payload = {
            teacherId: formData.teacherId,
            classSubjectIds: formData.classSubjectIds
          };
          const response = await api.post('/api/teacher-assignments/batch', payload);
          const result = await response.json();
          if (response.ok) {
            alert('Teachers assigned successfully!');
            setFormData({ teacherId: '', classSubjectIds: [], selectedClassId: '', selectedSubjectId: '' });
            setEditingId(null);
            setShowForm(false);
            fetchAssignments();
            fetchAllClassSubjects();
            fetchClasses();
          } else {
            alert(`Error: ${result.error}`);
          }
        }
      }
    } catch (error) {
      console.error('Error saving assignment:', error);
      alert(`Failed to save assignment: ${error.message || error}`);
    }
  };

  const handleEdit = (assignment) => {
    setFormData({
      teacherId: assignment.teacherId,
      classSubjectIds: [assignment.classSubjectId],
      selectedClassId: assignment.classId,
      selectedSubjectId: ''
    });
    setEditingId(assignment.id);
    setAssignMode('byClass');
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDelete = async (id) => {
    if (!confirm('Are you sure you want to remove this assignment?')) return;

    try {
      const response = await api.delete(`/api/teacher-assignments/${id}`);

      if (response.ok) {
        alert('Assignment removed successfully!');
        fetchAssignments();
        fetchAllClassSubjects();
        fetchClasses();
      } else {
        const errorData = await response.json().catch(() => ({ error: 'Unknown error occurred' }));
        alert(`Failed to delete assignment: ${errorData.error || 'Please check if this assignment is in use.'}`);
      }
    } catch (error) {
      console.error('Error deleting assignment:', error);
      alert('Failed to delete assignment');
    }
  };

  const handleCleanup = async () => {
    if (!window.confirm('Tidy up the assignments? Doubled rows are removed and older assignments are moved into the current term. Nobody loses a subject they teach.')) return;
    try {
      const response = await api.post('/api/teacher-assignments/cleanup', {});
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        alert(data.message || 'Done');
        fetchAssignments();
        fetchOlderCount();
      } else {
        alert(data.error || 'Could not tidy up the assignments');
      }
    } catch (error) {
      alert('Could not tidy up the assignments. Check your connection and try again.');
    }
  };

  const handleRollover = async () => {
    if (!selectedRolloverTermId) return alert('Please select a source term to duplicate from.');
    const sourceTerm = terms.find(t => t.id === parseInt(selectedRolloverTermId));
    if (!confirm(`Are you sure you want to duplicate all assignments from ${sourceTerm?.name} into the ${activeTerm?.name || 'current'} term?`)) return;

    try {
      const response = await api.post('/api/teacher-assignments/rollover', { sourceTermId: selectedRolloverTermId });
      const result = await response.json();
      if (response.ok) {
        alert(result.message);
        setShowRollover(false);
        fetchAssignments();
      } else {
        alert(result.error);
      }
    } catch (error) {
       alert('Failed to execute rollover process');
    }
  };

  const handleReset = async () => {
    if (!confirm(`DANGER: This will permanently delete ALL teacher assignments for the ${activeTerm?.name || 'current'} term. \n\nAre you absolutely sure?`)) return;
    
    try {
      const response = await api.delete('/api/teacher-assignments/reset/active-term');
      const result = await response.json();
      if (response.ok) {
        alert(result.message);
        fetchAssignments();
        fetchAllClassSubjects();
        fetchClasses();
      } else {
        alert(result.error);
      }
    } catch (error) {
      alert('Failed to reset assignments');
    }
  };

  // Group assignments based on selection
  const groupedAssignments = (Array.isArray(assignments) ? assignments : []).reduce((acc, assignment) => {
    if (groupBy === 'teacher') {
      const teacherName = assignment.teacher ? [assignment.teacher.firstName, assignment.teacher.lastName, assignment.teacher.middleName].filter(Boolean).join(' ') : 'Unidentified Teacher';
      if (!acc[teacherName]) {
        acc[teacherName] = {
          title: teacherName,
          subtitle: assignment.teacher?.email || 'No email',
          assignments: []
        };
      }
      acc[teacherName].assignments.push(assignment);
    } else {
      const className = assignment.class ? `${assignment.class.name} ${assignment.class.arm || ''}` : 'Unidentified Class';
      
      const matchedClass = classes.find(c => c.id === assignment.classId);
      const studentCount = matchedClass?._count?.students ?? 0;
      
      // Calculate unassigned count dynamically
      const classSubjectsForClass = classSubjects.filter(cs => cs.classId === assignment.classId);
      const assignedIds = new Set(assignments.filter(a => a.classId === assignment.classId).map(a => a.classSubjectId));
      const dynamicUnassignedCount = classSubjectsForClass.filter(cs => !assignedIds.has(cs.id)).length;

      if (!acc[className]) {
        acc[className] = {
          title: className,
          subtitle: `${studentCount} Student${studentCount !== 1 ? 's' : ''}`,
          classId: assignment.classId,
          unassignedCount: dynamicUnassignedCount,
          totalCount: classSubjectsForClass.length,
          assignments: []
        };
      }
      acc[className].assignments.push(assignment);
    }
    return acc;
  }, {});

  // Get available class subjects for form
  const availableClassSubjects = classSubjects.filter(cs => {
    if (!formData.selectedClassId) return false;
    if (cs.classId !== parseInt(formData.selectedClassId)) return false;
    // If editing, include the currently assigned one
    if (editingId) {
      const currentAssignment = assignments.find(a => a.id === editingId);
      if (currentAssignment && currentAssignment.classSubjectId === cs.id) return true;
    }
    // Only show unassigned subjects
    return !cs.isAssigned;
  });

  // Get unique subjects across all classes for "By Subject" mode
  const uniqueSubjects = [...new Map(
    classSubjects.map(cs => [cs.subject.id, cs.subject])
  ).values()].sort((a, b) => a.name.localeCompare(b.name));

  // Get available classes for the selected subject (By Subject mode)
  const availableClassesForSubject = formData.selectedSubjectId
    ? classSubjects.filter(cs => {
        if (cs.subject.id !== parseInt(formData.selectedSubjectId)) return false;
        // Only show unassigned
        return !cs.isAssigned;
      })
    : [];

  const activeTerm = terms.find(t => t.isCurrent);

  return (
    <div className="space-y-6">
      {olderCount > 0 && ['admin', 'principal'].includes(user?.role) && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-sm text-amber-900">
            <strong>{olderCount} older assignment{olderCount === 1 ? '' : 's'}</strong> from before terms were set up {olderCount === 1 ? 'is' : 'are'} still stored without a term. They can make a subject look assigned twice. Tidying up removes the doubles and keeps one assignment per teacher and subject.
          </p>
          <button type="button" onClick={handleCleanup} className="shrink-0 bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 rounded-lg text-sm font-bold">Tidy up now</button>
        </div>
      )}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-gray-900">Teacher-Subject Assignments</h1>
          <p className="text-[12px] md:text-sm text-gray-500 font-medium">
            Configuring: <span className="text-primary font-bold">{activeTerm ? `${activeTerm.name} (${activeTerm.academicSession?.name})` : 'No Active Term Set'}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <div className="bg-gray-100 p-1 rounded-md flex flex-1 md:flex-none">
            <button
              onClick={() => setGroupBy('class')}
              className={`flex-1 px-3 py-1.5 text-xs md:text-sm rounded-md transition-all ${groupBy === 'class' ? 'bg-white shadow text-primary font-medium' : 'text-gray-600 hover:text-gray-900'}`}
            >
              By Class
            </button>
            <button
              onClick={() => setGroupBy('teacher')}
              className={`flex-1 px-3 py-1.5 text-xs md:text-sm rounded-md transition-all ${groupBy === 'teacher' ? 'bg-white shadow text-primary font-medium' : 'text-gray-600 hover:text-gray-900'}`}
            >
              By Teacher
            </button>
          </div>
          <button
            onClick={handleReset}
            className="text-red-600 hover:text-red-700 font-bold px-2.5 py-1.5 text-[10px] md:text-xs border border-red-200 rounded-md bg-red-50 flex-none"
          >
            Reset Term
          </button>
          <button
            onClick={() => setShowRollover(!showRollover)}
            className="flex-1 md:flex-none bg-indigo-50 text-indigo-700 px-4 py-2 rounded-md hover:bg-indigo-100 font-bold border border-indigo-200 text-sm"
          >
            {showRollover ? 'Hide' : 'Clone from Previous Term'}
          </button>
          <button
            onClick={() => {
              if (showForm) {
                setShowForm(false);
              } else {
                setShowForm(true);
                setShowRollover(false);
              }
              if (showForm) {
                setEditingId(null);
                setFormData({ teacherId: '', classSubjectIds: [], selectedClassId: '', selectedSubjectId: '' });
              }
            }}
            className="flex-1 md:flex-none bg-primary text-white px-6 py-2 rounded-md hover:brightness-90 text-sm font-bold shadow-sm"
          >
            {showForm ? 'Cancel' : '+ Assign Teacher'}
          </button>
        </div>
      </div>

      {/* Rollover Utility Box */}
      {showRollover && (
        <div className="bg-white p-6 rounded-lg shadow border border-indigo-100">
           <h3 className="text-lg font-bold text-indigo-900 mb-2">Clone Previous Term Assignments</h3>
           <p className="text-sm text-gray-500 mb-4">Select an older term to duplicate its teacher assignments into the current active term. This will not duplicate assignments that already exist in the active term.</p>
           <div className="flex flex-col md:flex-row gap-4">
             <select 
               value={selectedRolloverTermId}
               onChange={(e) => setSelectedRolloverTermId(e.target.value)}
               className="border border-gray-300 rounded-md px-4 py-2 min-w-[300px]"
             >
               <option value="">Select a Source Term...</option>
               {terms.filter(t => !t.isCurrent).map(term => (
                 <option key={term.id} value={term.id}>
                   {term.name} ({term.academicSession?.name || 'Session'})
                 </option>
               ))}
             </select>
             <button 
               onClick={handleRollover}
               className="bg-indigo-600 text-white font-bold px-6 py-2 rounded-md hover:bg-indigo-700"
             >
               Clone Assignments
             </button>
             <button 
               onClick={() => setShowRollover(false)}
               className="bg-gray-100 text-gray-600 font-bold px-6 py-2 rounded-md hover:bg-gray-200"
             >
               Cancel
             </button>
           </div>
        </div>
      )}

      {/* Assignment Form */}
      {showForm && (
        <div id="assignment-form" className="bg-white p-6 rounded-lg shadow transition-all duration-500">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-4">
            <h3 className="text-lg font-semibold">{editingId ? 'Edit Assignment' : 'Assign Teacher to Subject'}</h3>
            {!editingId && (
              <div className="bg-gray-100 p-1 rounded-md flex">
                <button
                  type="button"
                  onClick={() => {
                    setAssignMode('byClass');
                    setFormData(prev => ({ ...prev, classSubjectIds: [], selectedClassId: '', selectedSubjectId: '' }));
                  }}
                  className={`px-3 py-1.5 text-xs md:text-sm rounded-md transition-all ${assignMode === 'byClass' ? 'bg-white shadow text-primary font-medium' : 'text-gray-600 hover:text-gray-900'}`}
                >
                  By Class
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAssignMode('bySubject');
                    setFormData(prev => ({ ...prev, classSubjectIds: [], selectedClassId: '', selectedSubjectId: '' }));
                  }}
                  className={`px-3 py-1.5 text-xs md:text-sm rounded-md transition-all ${assignMode === 'bySubject' ? 'bg-white shadow text-primary font-medium' : 'text-gray-600 hover:text-gray-900'}`}
                >
                  By Subject
                </button>
              </div>
            )}
          </div>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Teacher <span className="text-red-500">*</span>
                </label>
                <select
                  value={formData.teacherId}
                  onChange={(e) => setFormData({ ...formData, teacherId: e.target.value })}
                  className="w-full border rounded-md px-3 py-2"
                  required
                >
                  <option value="">Select Teacher</option>
                  {[...teachers].sort((a, b) => [a.firstName, a.lastName, a.middleName].filter(Boolean).join(' ').localeCompare([b.firstName, b.lastName, b.middleName].filter(Boolean).join(' '))).map((teacher) => (
                    <option key={teacher.id} value={teacher.id}>
                      {[teacher.firstName, teacher.lastName, teacher.middleName].filter(Boolean).join(' ')}
                    </option>
                  ))}
                </select>
              </div>
              {assignMode === 'byClass' && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Class <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={formData.selectedClassId}
                    onChange={(e) => setFormData({ ...formData, selectedClassId: e.target.value, classSubjectIds: [] })}
                    className="w-full border rounded-md px-3 py-2"
                    required
                  >
                    <option value="">Select Class</option>
                    {classes.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name} {cls.arm || ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {assignMode === 'bySubject' && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Subject <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={formData.selectedSubjectId}
                    onChange={(e) => setFormData({ ...formData, selectedSubjectId: e.target.value, classSubjectIds: [] })}
                    className="w-full border rounded-md px-3 py-2"
                    required
                  >
                    <option value="">Select Subject</option>
                    {uniqueSubjects.map((subject) => (
                      <option key={subject.id} value={subject.id}>
                        {subject.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            
            {/* By Class mode: Subject checkboxes */}
            {assignMode === 'byClass' && (
              <div className="mt-4">
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Subjects <span className="text-red-500">*</span>
                </label>
                {formData.selectedClassId ? (
                  availableClassSubjects.length > 0 ? (
                    <>
                      <label className="flex items-center space-x-2 mb-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={availableClassSubjects.length > 0 && availableClassSubjects.every(cs => formData.classSubjectIds.includes(cs.id))}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setFormData(prev => ({ ...prev, classSubjectIds: availableClassSubjects.map(cs => cs.id) }));
                            } else {
                              setFormData(prev => ({ ...prev, classSubjectIds: [] }));
                            }
                          }}
                          className="rounded text-primary focus:ring-primary w-4 h-4"
                        />
                        <span className="text-sm font-bold text-primary">Assign All ({availableClassSubjects.length} subjects)</span>
                      </label>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      {availableClassSubjects.map((cs) => (
                        <label key={cs.id} className="flex items-center space-x-2 border rounded p-2 hover:bg-gray-50 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={formData.classSubjectIds.includes(cs.id)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setFormData(prev => ({ ...prev, classSubjectIds: [...prev.classSubjectIds, cs.id] }));
                              } else {
                                setFormData(prev => ({ ...prev, classSubjectIds: prev.classSubjectIds.filter(id => id !== cs.id) }));
                              }
                            }}
                            className="rounded text-primary focus:ring-primary w-4 h-4"
                          />
                          <span className="text-sm font-medium text-gray-700">{cs.subject.name}</span>
                        </label>
                      ))}
                    </div>
                    </>
                  ) : (
                    <p className="text-sm text-orange-600 mt-1">
                      No unassigned subjects available for this class
                    </p>
                  )
                ) : (
                  <p className="text-sm text-gray-500 mt-1 bg-gray-50 p-3 rounded-md border border-gray-100">
                    Please select a class first to view available subjects.
                  </p>
                )}
              </div>
            )}

            {/* By Subject mode: Class checkboxes */}
            {assignMode === 'bySubject' && (
              <div className="mt-4">
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Classes <span className="text-red-500">*</span>
                </label>
                {formData.selectedSubjectId ? (
                  availableClassesForSubject.length > 0 ? (
                    <>
                      <label className="flex items-center space-x-2 mb-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={availableClassesForSubject.length > 0 && availableClassesForSubject.every(cs => formData.classSubjectIds.includes(cs.id))}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setFormData(prev => ({ ...prev, classSubjectIds: availableClassesForSubject.map(cs => cs.id) }));
                            } else {
                              setFormData(prev => ({ ...prev, classSubjectIds: [] }));
                            }
                          }}
                          className="rounded text-primary focus:ring-primary w-4 h-4"
                        />
                        <span className="text-sm font-bold text-primary">Select All ({availableClassesForSubject.length} classes)</span>
                      </label>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        {availableClassesForSubject.map((cs) => (
                          <label key={cs.id} className="flex items-center space-x-2 border rounded p-2 hover:bg-gray-50 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={formData.classSubjectIds.includes(cs.id)}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setFormData(prev => ({ ...prev, classSubjectIds: [...prev.classSubjectIds, cs.id] }));
                                } else {
                                  setFormData(prev => ({ ...prev, classSubjectIds: prev.classSubjectIds.filter(id => id !== cs.id) }));
                                }
                              }}
                              className="rounded text-primary focus:ring-primary w-4 h-4"
                            />
                            <span className="text-sm font-medium text-gray-700">{cs.class.name} {cs.class.arm || ''}</span>
                          </label>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className="text-sm text-orange-600 mt-1">
                      This subject is already assigned to a teacher in all configured classes.
                    </p>
                  )
                ) : (
                  <p className="text-sm text-gray-500 mt-1 bg-gray-50 p-3 rounded-md border border-gray-100">
                    Please select a subject first to view available classes.
                  </p>
                )}
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="submit"
                className="bg-primary text-white px-6 py-2 rounded-md hover:brightness-90"
              >
                {editingId ? 'Update Assignment' : 'Assign Teacher'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setEditingId(null);
                  setFormData({ teacherId: '', classSubjectIds: [], selectedClassId: '', selectedSubjectId: '' });
                }}
                className="bg-gray-500 text-white px-6 py-2 rounded-md hover:bg-gray-600"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Assignments List - Grouped */}
      <div className="space-y-4">
        {Object.entries(groupedAssignments).sort().map(([key, data]) => (
          <div key={key} className="bg-white rounded-lg shadow-sm border border-gray-100 overflow-hidden">
            <div className="p-3 md:p-4 bg-primary/5 border-b border-primary/10 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
              <div className="flex flex-col">
                <h3 className="text-md md:text-lg font-bold text-primary leading-tight">{data.title}</h3>
                <p className="text-[11px] md:text-sm text-primary/70 font-medium">
                  {data.subtitle}
                  {groupBy === 'class' && data.unassignedCount !== undefined && (
                    <span className={`ml-3 px-2 py-0.5 rounded text-xs font-bold ${data.unassignedCount === 0
                        ? 'bg-green-100 text-green-700'
                        : 'bg-red-100 text-red-700'
                      }`}>
                      {data.unassignedCount} More Subject{data.unassignedCount !== 1 ? 's' : ''} Needed
                    </span>
                  )}
                </p>
              </div>
              <span className="bg-primary/10 text-primary text-xs px-2 py-1 rounded-full">{data.assignments.length} Assigned</span>
            </div>
            <div className="p-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {data.assignments.sort((a, b) => (a.subject?.name || '').localeCompare(b.subject?.name || '')).map((assignment) => (
                  <div
                    key={assignment.id}
                    className="border border-gray-200 rounded-lg p-3 hover:shadow-md transition-shadow"
                  >
                    <div className="flex justify-between items-start">
                      <div className="flex-1">
                        {groupBy === 'teacher' ? (
                          <>
                            <p className="font-medium text-gray-900">{assignment.subject?.name || 'Unknown Subject'}</p>
                            <p className="text-sm text-gray-600">{assignment.class?.name || 'Unidentified'} {assignment.class?.arm || ''}</p>
                          </>
                        ) : (
                          <>
                            <p className="font-medium text-gray-900">{assignment.subject?.name || 'Unknown Subject'}</p>
                            <p className="text-sm text-gray-600">Tr. {[assignment.teacher?.firstName, assignment.teacher?.lastName, assignment.teacher?.middleName].filter(Boolean).join(' ') || 'Unidentified'}</p>
                          </>
                        )}
                      </div>
                      <div className="flex">
                        <button
                          onClick={() => handleEdit(assignment)}
                          className="text-blue-600 hover:text-blue-900 mx-2"
                          title="Edit assignment"
                        >
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                          </svg>
                        </button>
                        <button
                          onClick={() => handleDelete(assignment.id)}
                          className="text-red-600 hover:text-red-900"
                          title="Remove assignment"
                        >
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              {data.assignments.length === 0 && (
                <p className="text-gray-500 text-center py-4">No assignments yet</p>
              )}
            </div>

            {/* Unassigned Subjects for Class View */}
            {groupBy === 'class' && data.classId && (
              <div className="px-4 pb-4">
                {classSubjects
                  .filter(cs => cs.classId === data.classId && 
                    !assignments.some(a => a.classSubjectId === cs.id))
                  .length > 0 && (
                  <div className="mt-2 pt-4 border-t border-gray-100">
                    <h4 className="text-xs font-bold text-orange-600 uppercase tracking-wider mb-3">
                      Pending Teacher Assignment ({
                        classSubjects.filter(cs => cs.classId === data.classId && 
                          !assignments.some(a => a.classSubjectId === cs.id)).length
                      })
                    </h4>
                    <div className="grid grid-cols-1 xs:grid-cols-2 md:grid-cols-2 lg:grid-cols-4 gap-3">
                      {classSubjects
                        .filter(cs => cs.classId === data.classId && 
                          !assignments.some(a => a.classSubjectId === cs.id))
                        .map(cs => (
                          <div key={cs.id} className="border border-orange-100 bg-orange-50/50 rounded-lg p-2.5 flex justify-between items-center group hover:border-orange-200 transition-colors">
                            <div className="flex flex-col min-w-0">
                              <span className="text-[13px] font-bold text-gray-800 truncate">{cs.subject.name}</span>
                              <span className="text-[9px] text-orange-500 font-bold uppercase">Unassigned</span>
                            </div>
                            <button
                              onClick={() => {
                                setFormData({ 
                                  ...formData, 
                                  selectedClassId: cs.classId.toString(), 
                                  classSubjectIds: [cs.id],
                                  selectedSubjectId: ''
                                });
                                setAssignMode('byClass');
                                setShowForm(true);
                                setTimeout(() => {
                                  const formElement = document.getElementById('assignment-form');
                                  if (formElement) {
                                    formElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                    formElement.classList.add('ring-4', 'ring-primary', 'ring-offset-2');
                                    setTimeout(() => {
                                      formElement.classList.remove('ring-4', 'ring-primary', 'ring-offset-2');
                                    }, 1500);
                                  }
                                }, 100);
                              }}
                              className="bg-white text-primary border border-primary/20 w-8 h-8 flex items-center justify-center rounded-full hover:bg-primary hover:text-white transition-all text-[10px] font-bold shadow-sm shrink-0 ml-2"
                              title="Assign Teacher"
                            >
                              +
                            </button>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        {Object.keys(groupedAssignments).length === 0 && (
          <div className="bg-white rounded-lg shadow p-8 text-center">
            <p className="text-gray-500">No teacher assignments yet. Click "+ Assign Teacher" to create one.</p>
          </div>
        )}
      </div>

      {/* Info Box */}
      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
        <div className="flex">
          <svg className="w-5 h-5 text-blue-600 mr-3" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
          </svg>
          <div>
            <h4 className="text-sm font-medium text-blue-900">About Teacher Assignments</h4>
            <p className="text-sm text-blue-700 mt-1">
              First, ensure subjects are added to classes via <strong>Class Subject Management</strong>. Then assign teachers here.
              Teachers will only see their assigned classes when entering results.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TeacherAssignments;
