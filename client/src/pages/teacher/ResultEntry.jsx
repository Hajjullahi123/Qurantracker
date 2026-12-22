import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { api, API_BASE_URL } from '../../api';
import useSchoolSettings from '../../hooks/useSchoolSettings';

const ResultEntry = () => {
  const { user, isDemo } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { settings: schoolSettings } = useSchoolSettings();

  // Data States
  const [academicSessions, setAcademicSessions] = useState([]);
  const [terms, setTerms] = useState([]);
  const [classes, setClasses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [teacherAssignments, setTeacherAssignments] = useState([]);

  // Selection States
  const [selectedSession, setSelectedSession] = useState('');
  const [selectedTerm, setSelectedTerm] = useState('');
  const [selectedClass, setSelectedClass] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('');

  // Class weight override data fetched when a class is selected
  const [selectedClassData, setSelectedClassData] = useState(null);

  // Result Data States
  const [students, setStudents] = useState([]);
  const [results, setResults] = useState({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [notification, setNotification] = useState(null); // { type: 'success' | 'error', message: '' }

  // Target class object — must come AFTER all useState declarations to avoid TDZ
  const currentClassObj = useMemo(() => {
    if (selectedClassData) return selectedClassData;
    if (!selectedClass) return null;
    const foundClass = classes.find(c => Number(c.id) === Number(selectedClass));
    if (foundClass) return foundClass;
    const foundAssign = teacherAssignments.find(ta => Number(ta.class?.id) === Number(selectedClass) || Number(ta.classId) === Number(selectedClass));
    if (foundAssign?.class) return foundAssign.class;
    return null;
  }, [selectedClass, selectedClassData, classes, teacherAssignments]);

  // Effective weights: class-specific overrides take priority over school-level defaults
  const weights = useMemo(() => {
    const cls = currentClassObj;
    const s = schoolSettings;
    return {
      assignment1: cls?.assignment1Weight !== undefined && cls?.assignment1Weight !== null ? Number(cls.assignment1Weight) : (s?.assignment1Weight !== undefined && s?.assignment1Weight !== null ? Number(s.assignment1Weight) : 5),
      assignment2: cls?.assignment2Weight !== undefined && cls?.assignment2Weight !== null ? Number(cls.assignment2Weight) : (s?.assignment2Weight !== undefined && s?.assignment2Weight !== null ? Number(s.assignment2Weight) : 5),
      test1: cls?.test1Weight !== undefined && cls?.test1Weight !== null ? Number(cls.test1Weight) : (s?.test1Weight !== undefined && s?.test1Weight !== null ? Number(s.test1Weight) : 10),
      test2: cls?.test2Weight !== undefined && cls?.test2Weight !== null ? Number(cls.test2Weight) : (s?.test2Weight !== undefined && s?.test2Weight !== null ? Number(s.test2Weight) : 10),
      exam: cls?.examWeight !== undefined && cls?.examWeight !== null ? Number(cls.examWeight) : (s?.examWeight !== undefined && s?.examWeight !== null ? Number(s.examWeight) : 70)
    };
  }, [schoolSettings, currentClassObj]);

  // Initial Data Fetch
  useEffect(() => {
    fetchAcademicSessions();
    fetchClasses();
    fetchSubjects();

    if (user?.role === 'teacher') {
      fetchTeacherAssignments();
    }

    // Parse URL params for pre-selection (e.g. from Dashboard)
    const params = new URLSearchParams(location.search);
    const classIdParam = params.get('classId');
    const subjectIdParam = params.get('subjectId');
    const sessionIdParam = params.get('sessionId');
    const termIdParam = params.get('termId');

    if (classIdParam) setSelectedClass(classIdParam);
    if (subjectIdParam) setSelectedSubject(subjectIdParam);
    if (sessionIdParam) setSelectedSession(sessionIdParam);
    // Only set term from URL if it's a valid non-empty value
    if (termIdParam && termIdParam.trim() !== '') setSelectedTerm(termIdParam);
  }, [location, user]);

  // Fetch Students & Results when criteria are met
  useEffect(() => {
    // Always clear previous results immediately to prevent showing stale scores
    setResults({});

    // Only fetch if all criteria are met AND selectedTerm is a valid numeric ID
    const termIsValid = selectedTerm && selectedTerm.toString().trim() !== '' && !isNaN(parseInt(selectedTerm));
    if (selectedClass && selectedSubject && termIsValid) {
      fetchStudentsAndResults();
    } else {
      setStudents([]);
      setSelectedClassData(null);
    }
  }, [selectedClass, selectedSubject, selectedTerm]);

  // Fetch Terms when Session selected
  useEffect(() => {
    if (selectedSession) {
      fetchTerms(selectedSession);
    }
  }, [selectedSession]);

  // --- Data Fetching Functions ---

  const fetchAcademicSessions = async () => {
    try {
      const response = await api.get('/api/academic-sessions');
      const data = await response.json();
      const sessionsArr = Array.isArray(data) ? data : [];
      setAcademicSessions(sessionsArr);
      // Auto-select current session if not already set
      if (!selectedSession) {
        const current = sessionsArr.find(s => s.isCurrent) || sessionsArr[0];
        if (current) setSelectedSession(current.id);
      }
    } catch (error) {
      console.error('Error fetching sessions:', error);
    }
  };

  const fetchTerms = async (sessionId) => {
    try {
      const response = await api.get(`/api/terms?sessionId=${sessionId}`);
      const data = await response.json();
      const termsArr = Array.isArray(data) ? data : [];
      setTerms(termsArr);
      // Validate if currently selectedTerm belongs to this session
      const termIsValidInSession = termsArr.some(t => String(t.id) === String(selectedTerm));
      if (!termIsValidInSession) {
        // Prefer current (active) term in this session, fallback to first term
        const current = termsArr.find(t => t.isCurrent) || termsArr[0];
        if (current) setSelectedTerm(String(current.id));
        else setSelectedTerm('');
      }
    } catch (error) {
      console.error('Error fetching terms:', error);
    }
  };

  const fetchClasses = async () => {
    try {
      const response = await api.get('/api/classes');
      const data = await response.json();
      setClasses(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Error fetching classes:', error);
    }
  };

  const fetchSubjects = async () => {
    try {
      const response = await api.get('/api/subjects');
      const data = await response.json();
      setSubjects(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Error fetching subjects:', error);
    }
  };

  const fetchTeacherAssignments = async () => {
    try {
      const response = await api.get(`/api/teacher-assignments/teacher/${user.id}`);
      if (response.ok) {
        const data = await response.json();
        setTeacherAssignments(Array.isArray(data) ? data : []);
      }
    } catch (error) {
      console.error('Error fetching teacher assignments:', error);
    }
  };

  const fetchStudentsAndResults = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      // 1. Fetch Students
      const studentsResponse = await api.get(`/api/classes/${selectedClass}`);
      if (!studentsResponse.ok) {
        throw new Error(`Failed to fetch students: ${studentsResponse.statusText}`);
      }
      const classData = await studentsResponse.json();

      // Store class weight overrides for this class
      setSelectedClassData({
        assignment1Weight: classData.assignment1Weight ?? null,
        assignment2Weight: classData.assignment2Weight ?? null,
        test1Weight: classData.test1Weight ?? null,
        test2Weight: classData.test2Weight ?? null,
        examWeight: classData.examWeight ?? null
      });

      // Sort students alphabetically and filter duplicates
      const uniqueStudents = [];
      const studentIds = new Set();
      
      (classData.students || []).forEach(s => {
        if (!studentIds.has(s.id)) {
          studentIds.add(s.id);
          uniqueStudents.push(s);
        }
      });

      const loadedStudents = uniqueStudents.sort((a, b) => {
        const nameA = `${a.user?.firstName} ${a.user?.lastName} ${a.middleName || ''}`.trim().toLowerCase();
        const nameB = `${b.user?.firstName} ${b.user?.lastName} ${b.middleName || ''}`.trim().toLowerCase();
        return nameA.localeCompare(nameB);
      });
      setStudents(loadedStudents);

      // 2. Fetch Existing Results
      const sessionQuery = selectedSession ? `?academicSessionId=${selectedSession}` : '';
      const resultsResponse = await api.get(
        `/api/results/class/${selectedClass}/subject/${selectedSubject}/term/${selectedTerm}${sessionQuery}`
      );
      if (resultsResponse.ok) {
        const resultsData = await resultsResponse.json();
        const resultsMap = {};
        resultsData.forEach(r => resultsMap[r.studentId] = r);
        setResults(resultsMap);
      }
    } catch (error) {
      console.error('Error fetching data:', error);
      setErrorMsg(error.message);
      setStudents([]);
    } finally {
      setLoading(false);
    }
  };

  // --- Computed Dropdown Options (Dynamic Filtering) ---

  const filteredClasses = useMemo(() => {
    // Admin sees all classes
    if (user?.role !== 'teacher') return classes;

    // Teacher sees filtered list
    let relevant = teacherAssignments;

    // If Subject is selected, show only classes assigned for that subject
    if (selectedSubject) {
      relevant = relevant.filter(ta => ta.subject.id === parseInt(selectedSubject));
    }

    // Deduplicate
    const unique = [];
    const seen = new Set();
    relevant.forEach(ta => {
      if (ta.class && !seen.has(ta.class.id)) {
        seen.add(ta.class.id);
        unique.push(ta.class);
      }
    });

    return unique.sort((a, b) => a.name.localeCompare(b.name));
  }, [user, classes, teacherAssignments, selectedSubject]);

  const filteredSubjects = useMemo(() => {
    // Admin sees all subjects
    if (user?.role !== 'teacher') return subjects;

    // Teacher sees filtered list
    let relevant = teacherAssignments;

    // If Class is selected, show only subjects assigned for that class
    if (selectedClass) {
      relevant = relevant.filter(ta => ta.class.id === parseInt(selectedClass));
    }

    // Deduplicate
    const unique = [];
    const seen = new Set();
    relevant.forEach(ta => {
      if (ta.subject && !seen.has(ta.subject.id)) {
        seen.add(ta.subject.id);
        unique.push(ta.subject);
      }
    });

    return unique.sort((a, b) => a.name.localeCompare(b.name));
  }, [user, subjects, teacherAssignments, selectedClass]);

  // Computed display names for the header
  const currentSubjectName = useMemo(() => {
    if (subjects.length > 0) {
      const found = subjects.find(s => s.id === parseInt(selectedSubject));
      if (found) return found.name;
    }
    if (teacherAssignments.length > 0) {
      const found = teacherAssignments.find(ta => ta.subject.id === parseInt(selectedSubject));
      if (found) return found.subject.name;
    }
    return '';
  }, [subjects, teacherAssignments, selectedSubject]);

  const currentClassName = useMemo(() => {
    if (classes.length > 0) {
      const found = classes.find(c => c.id === parseInt(selectedClass));
      if (found) return `${found.name} ${found.arm || ''}`;
    }
    if (teacherAssignments.length > 0) {
      const found = teacherAssignments.find(ta => ta.class.id === parseInt(selectedClass));
      if (found) return `${found.class.name} ${found.class.arm || ''}`;
    }
    return '';
  }, [classes, teacherAssignments, selectedClass]);

  // --- Handlers ---

  // Cell that was just refused (over the maximum or disabled); shown in red for a moment
  const [flashCell, setFlashCell] = useState(null);
  const flashTimer = useRef(null);
  const flashRejected = (studentId, field) => {
    setFlashCell({ studentId, field });
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlashCell(null), 1500);
  };
  useEffect(() => () => clearTimeout(flashTimer.current), []);

  // Keyboard movement on the desktop score table:
  // Enter / Down = next student, Shift+Enter / Up = previous student, Left / Right = previous / next score column.
  // Disabled cells (0% weight) and the demo lock are skipped.
  const SCORE_COLS = 5;
  const handleScoreKeyDown = (e, row, col) => {
    let dRow = 0;
    let dCol = 0;
    if (e.key === 'Enter') dRow = e.shiftKey ? -1 : 1;
    else if (e.key === 'ArrowDown') dRow = 1;
    else if (e.key === 'ArrowUp') dRow = -1;
    else if (e.key === 'ArrowRight') dCol = 1;
    else if (e.key === 'ArrowLeft') dCol = -1;
    else return;
    e.preventDefault(); // stops the number box from stepping its value on Up / Down

    let r = row + dRow;
    let c = col + dCol;
    // Walk past disabled cells in the same direction
    for (let guard = 0; guard < 200; guard++) {
      if (c < 0 || c >= SCORE_COLS || r < 0) return;
      const next = document.querySelector(`input[data-score-row="${r}"][data-score-col="${c}"]`);
      if (!next) return; // past the first or last student
      if (!next.disabled) {
        next.focus();
        return;
      }
      r += dRow;
      c += dCol;
    }
  };
  const scoreCellProps = (row, col) => ({
    'data-score-row': row,
    'data-score-col': col,
    onKeyDown: (e) => handleScoreKeyDown(e, row, col),
    onFocus: (e) => e.target.select()
  });
  const cellFlash = (studentId, field) =>
    flashCell && flashCell.studentId === studentId && flashCell.field === field
      ? ' !border-red-500 !ring-2 !ring-red-300 bg-red-50'
      : '';

  const handleScoreChange = (studentId, field, value) => {
    // 1. Strict Validation
    let numValue = value === '' ? null : parseFloat(value);

    if (numValue !== null) {
      const limits = {
        assignment1Score: weights.assignment1,
        assignment2Score: weights.assignment2,
        test1Score: weights.test1,
        test2Score: weights.test2,
        examScore: weights.exam
      };

      if (limits[field] !== undefined) {
        if (limits[field] === 0) {
          setNotification({
            type: 'error',
            message: `${field.replace('Score', '')} is disabled (0%) in school settings`
          });
          setTimeout(() => setNotification(null), 3000);
          flashRejected(studentId, field);
          return; // REJECT the change
        }

        if (numValue < 0 || numValue > limits[field]) {
          setNotification({
            type: 'error',
            message: `Invalid Score: Maximum for ${field.replace('Score', '')} is ${limits[field]}`
          });
          // Auto-hide error
          setTimeout(() => setNotification(null), 3000);
          flashRejected(studentId, field);
          return; // REJECT the change
        }
      }
    }

    setResults(prev => {
      const current = prev[studentId] || {};
      const updated = { ...current, [field]: numValue };

      // Auto-calculate total and grade
      const val = (k) => updated[k] || 0;

      const total =
        val('assignment1Score') +
        val('assignment2Score') +
        val('test1Score') +
        val('test2Score') +
        val('examScore');

      updated.totalScore = total;
      updated.grade = getGrade(total);

      return { ...prev, [studentId]: updated };
    });
  };

  const getGrade = (score) => {
    if (schoolSettings?.gradingSystem) {
      try {
        const scale = JSON.parse(schoolSettings.gradingSystem);
        const found = scale.find(s => score >= s.min && score <= (s.max || 100));
        return found ? found.grade : 'F';
      } catch (e) {
        console.error('Error parsing grading system in ResultEntry');
      }
    }

    // Fallback
    if (score >= 70) return 'A';
    if (score >= 60) return 'B';
    if (score >= 50) return 'C';
    if (score >= 45) return 'D';
    if (score >= 40) return 'E';
    return 'F';
  };

  const getScoreColor = (score, max) => {
    if (score == null) return '';
    const pct = (score / max) * 100;
    if (pct >= 70) return 'text-green-600 font-bold';
    if (pct >= 50) return 'text-blue-600';
    if (pct < 40) return 'text-red-600 font-bold';
    return 'text-gray-800';
  };

  const handleSave = async () => {
    setSaving(true);
    setNotification(null);
    try {
      // Validate required selections before saving
      if (!selectedSession || !selectedTerm || !selectedClass || !selectedSubject) {
        setNotification({ type: 'error', message: 'Please select Academic Session, Term, Class, and Subject before saving.' });
        setSaving(false);
        return;
      }

      const resultsToSave = students.map(s => {
        const studentRes = results[s.id] || {};
        return {
          studentId: s.id,
          assignment1Score: weights.assignment1 > 0 ? (studentRes.assignment1Score ?? null) : null,
          assignment2Score: weights.assignment2 > 0 ? (studentRes.assignment2Score ?? null) : null,
          test1Score: weights.test1 > 0 ? (studentRes.test1Score ?? null) : null,
          test2Score: weights.test2 > 0 ? (studentRes.test2Score ?? null) : null,
          examScore: weights.exam > 0 ? (studentRes.examScore ?? null) : null,
          totalScore: studentRes.totalScore,
          grade: studentRes.grade
        };
      }).filter(r => r.totalScore !== undefined && r.totalScore !== null);

      if (resultsToSave.length === 0) {
        setNotification({ type: 'error', message: 'No results to save.' });
        setSaving(false);
        return;
      }

      const response = await api.post('/api/results/batch-entry', {
        academicSessionId: parseInt(selectedSession),
        termId: parseInt(selectedTerm),
        classId: parseInt(selectedClass),
        subjectId: parseInt(selectedSubject),
        results: resultsToSave
      });

      const data = await response.json();
      if (response.ok) {
        const successCount = data.success || 0;
        const errorCount = data.errorCount || 0;

        if (successCount > 0 && errorCount === 0) {
          setNotification({ type: 'success', message: `Successfully saved ${successCount} results!` });
        } else if (successCount > 0 && errorCount > 0) {
          setNotification({ type: 'error', message: `Saved ${successCount} results, but ${errorCount} failed. Please review and retry.` });
        } else {
          setNotification({ type: 'error', message: 'No results were saved. Please check your data and try again.' });
        }
        // Refresh data to be sure
        fetchStudentsAndResults();
      } else {
        // Log full error details for debugging
        if (data.errorDetails) {
          console.error('Batch save error details:', data.errorDetails);
        }
        const errorMsg = data.error || (data.errorDetails?.length > 0
          ? `Failed: ${data.errorDetails[0]?.error || 'Unknown error'}`
          : 'Failed to save results. Please try again.');
        throw new Error(errorMsg);
      }
    } catch (error) {
      console.error('Save error:', error);
      setNotification({ type: 'error', message: error.message || 'Error saving results' });
    } finally {
      setSaving(false);
      // Auto-hide notification (longer for errors so teachers can read them)
      setTimeout(() => setNotification(null), 8000);
    }
  };

  return (
    <div className="space-y-6 relative">
      {/* Toast Notification */}
      {notification && (
        <div className={`fixed top-4 right-4 z-50 px-6 py-3 rounded shadow-lg text-white font-medium transition-opacity ${notification.type === 'success' ? 'bg-green-600' : 'bg-red-600'
          }`}>
          {notification.message}
          <button onClick={() => setNotification(null)} className="ml-4 opacity-75 hover:opacity-100 font-bold">✕</button>
        </div>
      )}

      <div className="flex flex-col md:flex-row justify-between items-center gap-4">
        <div className="flex items-center gap-4">
          <button 
            onClick={() => navigate(-1)} 
            className="p-2 hover:bg-gray-100 rounded-full transition-colors flex items-center gap-2 group"
            aria-label="Go back"
          >
            <svg className="w-6 h-6 text-gray-600 group-hover:text-primary transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
            </svg>
            <span className="md:hidden text-xs font-black text-gray-500 group-hover:text-primary tracking-widest uppercase">Back</span>
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-gray-900 leading-none">Result Entry</h1>
            {currentSubjectName && (
              <p className="text-[10px] sm:text-xs text-primary font-black uppercase tracking-widest mt-1">
                {currentSubjectName} {currentClassName && `• ${currentClassName}`}
              </p>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleSave}
            disabled={saving || students.length === 0 || isDemo}
            className={`${isDemo ? 'bg-gray-400 cursor-not-allowed' : 'bg-primary hover:brightness-90'} text-white px-6 py-2 rounded-md disabled:opacity-50 flex items-center shadow-sm`}
          >
            {saving ? (
              <>
                <svg className="animate-spin h-5 w-5 mr-2" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                Saving...
              </>
            ) : (
              <>
                <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
                </svg>
                {isDemo ? 'Save Restricted (Demo)' : 'Save Results'}
              </>
            )}
          </button>
        </div>
      </div>

      {/* Filters Card */}
      <div className="bg-white p-6 rounded-lg shadow border border-gray-100">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Academic Session</label>
              <select
                value={selectedSession}
                onChange={(e) => setSelectedSession(e.target.value)}
                className="w-full border rounded-md px-3 py-2 bg-gray-50 focus:ring-2 focus:ring-primary outline-none"
              >
                <option value="">Select Session</option>
                {(Array.isArray(academicSessions) ? academicSessions : []).map(session => (
                  <option key={session.id} value={session.id}>
                    {session.name} {session.isCurrent && '(Current)'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Term</label>
              <select
                value={selectedTerm}
                onChange={(e) => setSelectedTerm(e.target.value)}
                className="w-full border rounded-md px-3 py-2 bg-gray-50 focus:ring-2 focus:ring-primary outline-none"
              >
                <option value="">Select Term</option>
                {(Array.isArray(terms) ? terms : []).map(term => (
                  <option key={term.id} value={term.id}>
                    {term.name} {term.isCurrent && '(Current)'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Class</label>
              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="w-full border rounded-md px-3 py-2 bg-gray-50 focus:ring-2 focus:ring-primary outline-none"
                disabled={filteredClasses.length === 0}
              >
                <option value="">Select Class</option>
                {(Array.isArray(filteredClasses) ? filteredClasses : []).map(cls => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name} {cls.arm || ''}
                  </option>
                ))}
              </select>
              {user?.role === 'teacher' && filteredClasses.length === 0 && (
                <p className="text-xs text-red-500 mt-1">No classes assigned.</p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Subject</label>
              <select
                value={selectedSubject}
                onChange={(e) => setSelectedSubject(e.target.value)}
                className="w-full border rounded-md px-3 py-2 bg-gray-50 focus:ring-2 focus:ring-primary outline-none"
                disabled={filteredSubjects.length === 0}
              >
                <option value="">Select Subject</option>
                {(Array.isArray(filteredSubjects) ? filteredSubjects : []).map(sub => (
                  <option key={sub.id} value={sub.id}>
                    {sub.name}
                  </option>
                ))}
              </select>
              {user?.role === 'teacher' && filteredSubjects.length === 0 && (
                <p className="text-xs text-red-500 mt-1">No subjects assigned.</p>
              )}
            </div>
          </div>
        </div>

      {/* Excel Download Section */}
      {selectedClass && selectedSubject && selectedTerm && selectedSession && (
        <div className="bg-white p-6 rounded-lg shadow border border-gray-100 mb-6">
          <div className="flex justify-between items-center">
            <div>
              <h2 className="text-lg font-bold text-gray-800 flex items-center gap-2">
                <svg className="w-5 h-5 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4-4m0 0L8 8m4-4v12" />
                </svg>
                Offline Result Entry
              </h2>
              <p className="text-sm text-gray-500 mt-1">
                Download the <strong>Protected Excel Sheet</strong>, fill grades offline, and perform Bulk Upload.
                <br />
                <span className="text-xs text-orange-600">Note: Only score cells are editable. Inputs are validated.</span>
              </p>
            </div>
            <div className="flex gap-3">
              <button
                onClick={async () => {
                  try {
                    const response = await api.get(`/api/scoresheet/class/${selectedClass}/subject/${selectedSubject}?termId=${selectedTerm}&academicSessionId=${selectedSession}`);

                    if (!response.ok) {
                      const errorData = await response.json();
                      throw new Error(errorData.error || 'Download failed');
                    }

                    const blob = await response.blob();
                    const url = window.URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `Scoresheet_Class${selectedClass}.xlsx`;
                    document.body.appendChild(a);
                    a.click();
                    window.URL.revokeObjectURL(url);
                    document.body.removeChild(a);
                    setNotification({ type: 'success', message: 'Excel Scoresheet downloaded.' });
                    setTimeout(() => setNotification(null), 3000);
                  } catch (error) {
                    console.error('Download error:', error);
                    setNotification({ type: 'error', message: error.message || 'Failed to download.' });
                  }
                }}
                className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded shadow flex items-center gap-2 text-sm font-medium"
              >
                Download Excel Template
              </button>
              <button
                onClick={() => navigate('/dashboard/bulk-result-upload')}
                className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded shadow flex items-center gap-2 text-sm font-medium"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                </svg>
                Go to Bulk Upload
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Debug Info */}
      <div className="bg-yellow-50 p-4 rounded text-xs font-mono border border-yellow-200 shadow-sm flex flex-col md:flex-row justify-between">
        <div>
          <span className="font-bold text-yellow-800">Debug Info:</span>
          <span className="ml-2 text-yellow-900">Class ID: {selectedClass || 'None'}</span>
          <span className="ml-2 text-yellow-900">Subject ID: {selectedSubject || 'None'}</span>
          <span className="ml-2 text-yellow-900">Students: {students.length}</span>
        </div>
        <div>
          {errorMsg && <span className="text-red-600 font-bold">Error: {errorMsg}</span>}
        </div>
      </div>

      {/* Main Content Area */}
      {loading ? (
        <div className="bg-white p-12 rounded-lg shadow text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
          <p className="mt-4 text-gray-600">Loading student data...</p>
        </div>
      ) : students.length > 0 ? (
        <div className="bg-white rounded-xl shadow-lg ring-1 ring-black ring-opacity-5 overflow-hidden border border-gray-100">
          {/* Mobile Card View (Hidden on Desktop) */}
          <div className="md:hidden divide-y divide-gray-100 bg-gray-50">
            {(Array.isArray(students) ? students : []).map((student, index) => {
              const studentResult = results[student.id] || {};
              return (
                <div key={student.id} className="p-4 bg-white shadow-sm mb-2 border-y border-gray-100">
                  <div className="flex justify-between items-start mb-4">
                    <div>
                      <h4 className="font-black text-slate-900 uppercase tracking-tight">{student.user?.firstName} {student.user?.lastName}{student.middleName ? ` ${student.middleName}` : ''}</h4>
                      <span className="text-[10px] bg-indigo-50 text-indigo-700 font-bold px-2 py-0.5 rounded-full uppercase tracking-widest">{student.admissionNumber}</span>
                    </div>
                    <div className="text-right flex flex-col items-end">
                      <div className={`text-lg font-black ${getScoreColor(studentResult.totalScore, 100)}`}>
                        {studentResult.totalScore?.toFixed(1) || '-'}
                      </div>
                      <span className={`inline-block px-2 py-0.5 mt-1 rounded text-[10px] font-bold ${studentResult.grade === 'A' ? 'bg-green-100 text-green-800' :
                          studentResult.grade === 'B' ? 'bg-blue-100 text-blue-800' :
                            studentResult.grade === 'C' ? 'bg-yellow-100 text-yellow-800' :
                              studentResult.grade === 'D' ? 'bg-orange-100 text-orange-800' :
                                studentResult.grade === 'F' ? 'bg-red-100 text-red-800' :
                                  'bg-gray-100 text-gray-800'
                          }`}>
                        Grade: {studentResult.grade || '-'}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="flex flex-col">
                      <label className={`text-[10px] font-bold uppercase mb-1 text-center ${weights.assignment1 === 0 ? 'text-gray-400' : 'text-gray-500'}`}>A1 ({weights.assignment1}%)</label>
                      <input
                        type="number"
                        min="0"
                        max={weights.assignment1}
                        step="0.5"
                        placeholder={weights.assignment1 === 0 ? 'N/A' : ''}
                        value={weights.assignment1 === 0 ? '' : (studentResult.assignment1Score ?? '')}
                        onChange={(e) => handleScoreChange(student.id, 'assignment1Score', e.target.value)}
                        disabled={isDemo || weights.assignment1 === 0}
                        className={`border border-gray-300 rounded px-2 py-2 text-sm focus:ring-primary focus:border-primary w-full text-center ${weights.assignment1 === 0 ? 'bg-gray-100/70 text-gray-400 cursor-not-allowed' : 'bg-gray-50/50'}`}
                      />
                    </div>
                    <div className="flex flex-col">
                      <label className={`text-[10px] font-bold uppercase mb-1 text-center ${weights.assignment2 === 0 ? 'text-gray-400' : 'text-gray-500'}`}>A2 ({weights.assignment2}%)</label>
                      <input
                        type="number"
                        min="0"
                        max={weights.assignment2}
                        step="0.5"
                        placeholder={weights.assignment2 === 0 ? 'N/A' : ''}
                        value={weights.assignment2 === 0 ? '' : (studentResult.assignment2Score ?? '')}
                        onChange={(e) => handleScoreChange(student.id, 'assignment2Score', e.target.value)}
                        disabled={isDemo || weights.assignment2 === 0}
                        className={`border border-gray-300 rounded px-2 py-2 text-sm focus:ring-primary focus:border-primary w-full text-center ${weights.assignment2 === 0 ? 'bg-gray-100/70 text-gray-400 cursor-not-allowed' : 'bg-gray-50/50'}`}
                      />
                    </div>
                    <div className="flex flex-col">
                      <label className={`text-[10px] font-bold uppercase mb-1 text-center ${weights.test1 === 0 ? 'text-gray-400' : 'text-gray-500'}`}>T1 ({weights.test1}%)</label>
                      <input
                        type="number"
                        min="0"
                        max={weights.test1}
                        step="0.5"
                        placeholder={weights.test1 === 0 ? 'N/A' : ''}
                        value={weights.test1 === 0 ? '' : (studentResult.test1Score ?? '')}
                        onChange={(e) => handleScoreChange(student.id, 'test1Score', e.target.value)}
                        disabled={isDemo || weights.test1 === 0}
                        className={`border border-gray-300 rounded px-2 py-2 text-sm focus:ring-primary focus:border-primary w-full text-center ${weights.test1 === 0 ? 'bg-gray-100/70 text-gray-400 cursor-not-allowed' : 'bg-gray-50/50'}`}
                      />
                    </div>
                    <div className="flex flex-col">
                      <label className={`text-[10px] font-bold uppercase mb-1 text-center ${weights.test2 === 0 ? 'text-gray-400' : 'text-gray-500'}`}>T2 ({weights.test2}%)</label>
                      <input
                        type="number"
                        min="0"
                        max={weights.test2}
                        step="0.5"
                        placeholder={weights.test2 === 0 ? 'N/A' : ''}
                        value={weights.test2 === 0 ? '' : (studentResult.test2Score ?? '')}
                        onChange={(e) => handleScoreChange(student.id, 'test2Score', e.target.value)}
                        disabled={isDemo || weights.test2 === 0}
                        className={`border border-gray-300 rounded px-2 py-2 text-sm focus:ring-primary focus:border-primary w-full text-center ${weights.test2 === 0 ? 'bg-gray-100/70 text-gray-400 cursor-not-allowed' : 'bg-gray-50/50'}`}
                      />
                    </div>
                    <div className="flex flex-col col-span-2">
                      <label className="text-[10px] font-bold text-primary uppercase mb-1 text-center">Exam ({weights.exam}%)</label>
                      <input
                        type="number"
                        min="0"
                        max={weights.exam}
                        step="0.5"
                        value={studentResult.examScore ?? ''}
                        onChange={(e) => handleScoreChange(student.id, 'examScore', e.target.value)}
                        disabled={isDemo}
                        className="border-2 border-primary/30 rounded px-2 py-2 text-sm font-bold focus:ring-primary focus:border-primary w-full text-center bg-primary/5"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="hidden md:block overflow-x-auto scrollbar-thin scrollbar-thumb-gray-200">
            <table className="min-w-full divide-y divide-gray-200 table-fixed md:table-auto">
              <thead className="bg-primary/5">
                <tr>
                  <th className="px-4 py-4 text-left text-xs font-black text-primary uppercase tracking-widest sticky left-0 bg-white z-30 border-b border-primary/10 shadow-[2px_0_5px_rgba(0,0,0,0.05)] min-w-[220px]">
                    Student Profile
                  </th>
                  <th className="px-4 py-4 text-center text-xs font-bold text-primary uppercase tracking-wider bg-primary/5 z-10">
                    Assgn 1<br /><span className="text-primary/60 text-[10px]">({weights.assignment1}%)</span>
                  </th>
                  <th className="px-4 py-4 text-center text-xs font-bold text-primary uppercase tracking-wider bg-primary/5 z-10">
                    Assgn 2<br /><span className="text-primary/60 text-[10px]">({weights.assignment2}%)</span>
                  </th>
                  <th className="px-4 py-4 text-center text-xs font-bold text-primary uppercase tracking-wider bg-primary/5 z-10">
                    Test 1<br /><span className="text-primary/60 text-[10px]">({weights.test1}%)</span>
                  </th>
                  <th className="px-4 py-4 text-center text-xs font-bold text-primary uppercase tracking-wider bg-primary/5 z-10">
                    Test 2<br /><span className="text-primary/60 text-[10px]">({weights.test2}%)</span>
                  </th>
                  <th className="px-4 py-4 text-center text-xs font-bold text-primary uppercase tracking-wider bg-primary/5 z-10">
                    Exam<br /><span className="text-primary/60 text-[10px]">({weights.exam}%)</span>
                  </th>
                  <th className="px-4 py-4 text-center text-xs font-bold text-primary uppercase tracking-wider bg-indigo-50 z-10 border-l border-indigo-100">
                    Total<br /><span className="text-primary/60 text-[10px]">(100%)</span>
                  </th>
                  <th className="px-4 py-4 text-center text-xs font-bold text-primary uppercase tracking-wider bg-indigo-50 z-10">
                    Grade
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {(Array.isArray(students) ? students : []).map((student, index) => {
                  const studentResult = results[student.id] || {};
                  return (
                    <tr key={student.id} className={index % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                      <td 
                        className="px-4 py-4 text-sm font-bold text-gray-900 sticky left-0 z-20 border-r border-gray-100 shadow-[2px_0_5px_rgba(0,0,0,0.03)]" 
                        style={{ backgroundColor: index % 2 === 0 ? 'white' : '#fcfcfd' }}
                      >
                        <div className="min-w-[180px] md:min-w-0 break-words leading-tight">
                          <p className="font-black text-slate-900 uppercase tracking-tight">{student.user?.firstName} {student.user?.lastName}{student.middleName ? ` ${student.middleName}` : ''}</p>
                          <p className="text-[10px] text-primary font-black uppercase tracking-widest mt-1 opacity-70">{student.admissionNumber}</p>
                        </div>
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap text-center">
                        <input
                          type="number"
                          min="0"
                          max={weights.assignment1}
                          step="0.5"
                          placeholder={weights.assignment1 === 0 ? 'N/A' : ''}
                          value={weights.assignment1 === 0 ? '' : (studentResult.assignment1Score ?? '')}
                          onChange={(e) => handleScoreChange(student.id, 'assignment1Score', e.target.value)}
                          {...scoreCellProps(index, 0)}
                          disabled={isDemo || weights.assignment1 === 0}
                          className={`w-16 border border-gray-300 rounded px-1 py-1 text-center text-sm focus:ring-primary focus:border-primary ${cellFlash(student.id, 'assignment1Score')}${isDemo || weights.assignment1 === 0 ? 'bg-gray-100/70 text-gray-400 cursor-not-allowed' : ''}`}
                        />
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap text-center">
                        <input
                          type="number"
                          min="0"
                          max={weights.assignment2}
                          step="0.5"
                          placeholder={weights.assignment2 === 0 ? 'N/A' : ''}
                          value={weights.assignment2 === 0 ? '' : (studentResult.assignment2Score ?? '')}
                          onChange={(e) => handleScoreChange(student.id, 'assignment2Score', e.target.value)}
                          {...scoreCellProps(index, 1)}
                          disabled={isDemo || weights.assignment2 === 0}
                          className={`w-16 border border-gray-300 rounded px-1 py-1 text-center text-sm focus:ring-primary focus:border-primary ${cellFlash(student.id, 'assignment2Score')}${isDemo || weights.assignment2 === 0 ? 'bg-gray-100/70 text-gray-400 cursor-not-allowed' : ''}`}
                        />
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap text-center">
                        <input
                          type="number"
                          min="0"
                          max={weights.test1}
                          step="0.5"
                          placeholder={weights.test1 === 0 ? 'N/A' : ''}
                          value={weights.test1 === 0 ? '' : (studentResult.test1Score ?? '')}
                          onChange={(e) => handleScoreChange(student.id, 'test1Score', e.target.value)}
                          {...scoreCellProps(index, 2)}
                          disabled={isDemo || weights.test1 === 0}
                          className={`w-16 border border-gray-300 rounded px-1 py-1 text-center text-sm focus:ring-primary focus:border-primary ${cellFlash(student.id, 'test1Score')}${isDemo || weights.test1 === 0 ? 'bg-gray-100/70 text-gray-400 cursor-not-allowed' : ''}`}
                        />
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap text-center">
                        <input
                          type="number"
                          min="0"
                          max={weights.test2}
                          step="0.5"
                          placeholder={weights.test2 === 0 ? 'N/A' : ''}
                          value={weights.test2 === 0 ? '' : (studentResult.test2Score ?? '')}
                          onChange={(e) => handleScoreChange(student.id, 'test2Score', e.target.value)}
                          {...scoreCellProps(index, 3)}
                          disabled={isDemo || weights.test2 === 0}
                          className={`w-16 border border-gray-300 rounded px-1 py-1 text-center text-sm focus:ring-primary focus:border-primary ${cellFlash(student.id, 'test2Score')}${isDemo || weights.test2 === 0 ? 'bg-gray-100/70 text-gray-400 cursor-not-allowed' : ''}`}
                        />
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap text-center">
                        <input
                          type="number"
                          min="0"
                          max={weights.exam}
                          step="0.5"
                          value={studentResult.examScore ?? ''}
                          onChange={(e) => handleScoreChange(student.id, 'examScore', e.target.value)}
                          {...scoreCellProps(index, 4)}
                          disabled={isDemo}
                          className={`w-20 border-2 border-gray-300 rounded px-2 py-1 text-center font-medium focus:ring-primary focus:border-primary ${isDemo ? 'bg-gray-50' : ''}${cellFlash(student.id, 'examScore')}`}
                        />
                      </td>
                      <td className={`px-4 py-3 whitespace-nowrap text-center font-bold text-lg bg-primary/5 border-l ${getScoreColor(studentResult.totalScore, 100)}`}>
                        {studentResult.totalScore?.toFixed(1) || '-'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-center font-bold text-lg bg-primary/5">
                        <span className={`px-3 py-1 rounded-full text-sm ${studentResult.grade === 'A' ? 'bg-green-100 text-green-800' :
                          studentResult.grade === 'B' ? 'bg-blue-100 text-blue-800' :
                            studentResult.grade === 'C' ? 'bg-yellow-100 text-yellow-800' :
                              studentResult.grade === 'D' ? 'bg-orange-100 text-orange-800' :
                                studentResult.grade === 'F' ? 'bg-red-100 text-red-800' :
                                  'bg-gray-100 text-gray-800'
                          }`}>
                          {studentResult.grade || '-'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          
          {/* Bottom Save Button */}
          <div className="p-4 sm:p-6 border-t border-gray-100 flex flex-col sm:flex-row justify-between items-center gap-4 bg-gray-50/80 rounded-b-xl">
            <p className="text-sm text-gray-500 font-medium">Please verify all scores before saving.</p>
            <button
              onClick={handleSave}
              disabled={saving || students.length === 0 || isDemo}
              className={`${isDemo ? 'bg-gray-400 cursor-not-allowed' : 'bg-green-600 hover:bg-green-700'} text-white px-8 py-3 rounded-lg disabled:opacity-50 flex items-center font-bold shadow-md transition-all active:scale-95`}
            >
              {saving ? (
                <>
                  <svg className="animate-spin h-5 w-5 mr-3" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  Saving Results...
                </>
              ) : (
                <>
                  <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
                  </svg>
                  {isDemo ? 'Save Restricted (Demo)' : 'Save All Results'}
                </>
              )}
            </button>
          </div>
        </div>
      ) : selectedClass && selectedSubject && selectedTerm ? (
        <div className="bg-white p-16 rounded-lg shadow-sm border border-gray-100 text-center">
          <svg className="mx-auto h-12 w-12 text-gray-400 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
          </svg>
          <h3 className="text-lg font-medium text-gray-900">No students found</h3>
          <p className="mt-1 text-gray-500">There are no students assigned to this class yet.</p>
        </div>
      ) : (
        <div className="bg-white p-16 rounded-lg shadow-sm border border-gray-100 text-center">
          <svg className="mx-auto h-12 w-12 text-gray-400 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
          </svg>
          <h3 className="text-lg font-medium text-gray-900">Select Criteria</h3>
          <p className="mt-1 text-gray-500">Please select Session, Term, Class, and Subject to start entering results.</p>
        </div>
      )}
    </div>
  );
};

export default ResultEntry;
