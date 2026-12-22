import React, { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { api, API_BASE_URL } from '../../api';
import useSchoolSettings from '../../hooks/useSchoolSettings';
import { useReactToPrint } from 'react-to-print';
import { QRCodeSVG } from 'qrcode.react';
import { formatDateVerbose } from '../../utils/formatters';

const CumulativeReport = () => {
  const { user } = useAuth();
  const { settings: schoolSettings } = useSchoolSettings();
  const [reportData, setReportData] = useState(null);   // single report
  const [bulkReports, setBulkReports] = useState([]);   // bulk reports array
  const [sessions, setSessions] = useState([]);
  const [classes, setClasses] = useState([]);
  const [classStudents, setClassStudents] = useState([]);
  const [selectedSession, setSelectedSession] = useState('');
  const [searchMode, setSearchMode] = useState('admission'); // 'admission', 'class', 'bulk'
  const [admissionNumber, setAdmissionNumber] = useState('');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const getStudentDisplayName = (student) => {
    if (!student) return 'Unknown Student';
    const fName = (student.user?.firstName || '').trim();
    const lName = (student.user?.lastName || '').trim();
    const mName = (student.middleName || '').trim();
    const legacyName = (student.name || '').trim();
    if (fName || lName) return `${fName} ${mName} ${lName}`.replace(/\s+/g, ' ').trim();
    return legacyName || mName || `Student (${student.admissionNumber || student.id})`;
  };

  const printRef = useRef();

  const getDocumentTitle = () => {
    const session = sessions.find(s => s.id.toString() === selectedSession);
    const sessionName = session ? session.name.replace(/\s+/g, '_') : 'Session';
    
    if (searchMode === 'bulk' && bulkReports && bulkReports.length > 0) {
      const cls = classes.find(c => c.id.toString() === selectedClassId);
      const className = cls ? cls.name.replace(/\s+/g, '_') : 'Class';
      return `Cumulative_Reports_${className}_${sessionName}`.replace(/[^a-zA-Z0-9_]/g, '');
    }
    
    if (reportData && reportData.student) {
      const studentName = getStudentDisplayName(reportData.student).replace(/\s+/g, '_');
      const admNo = (reportData.student.admissionNumber || '').replace(/[^a-zA-Z0-9]/g, '_');
      return `Cumulative_Report_${studentName}_${admNo}_${sessionName}`.replace(/[^a-zA-Z0-9_]/g, '');
    }
    
    return `Cumulative_Reports_${sessionName}`;
  };

  const handlePrint = useReactToPrint({ 
    contentRef: printRef,
    documentTitle: getDocumentTitle()
  });

  const location = useLocation();
  const queryParams = new URLSearchParams(location.search);
  const isParentView = queryParams.get('view') === 'parent' || user?.role === 'parent';

  useEffect(() => {
    if (user?.role === 'student' && user?.student?.id) {
      setSelectedStudentId(user.student.id);
    } else if (user?.role === 'teacher') {
      setSearchMode('class');
    }
  }, [user]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const studentIdParam = params.get('studentId');
    if (studentIdParam && isParentView) {
      setSelectedStudentId(studentIdParam);
      setSearchMode('class');
    }
  }, [location, isParentView]);

  useEffect(() => {
    fetchSessions();
    if (isParentView) {
      fetchMyWards();
    } else if (user?.role !== 'student') {
      fetchClasses();
    }
  }, [user, isParentView]);

  const fetchMyWards = async () => {
    try {
      const response = await api.get('/api/parents/my-wards');
      const data = await response.json();
      const wards = Array.isArray(data) ? data : [];
      setClassStudents(wards);
      if (wards.length === 1) {
        setSelectedStudentId(wards[0].id.toString());
      }
    } catch (error) {
      console.error('Error fetching wards:', error);
    }
  };

  const fetchSessions = async () => {
    try {
      const response = await api.get('/api/academic-sessions');
      const data = await response.json();
      const sessionsArray = Array.isArray(data) ? data : [];
      setSessions(sessionsArray);
      const currentSession = sessionsArray.find(s => s.isCurrent);
      if (currentSession) setSelectedSession(currentSession.id.toString());
    } catch (error) {
      console.error('Error fetching sessions:', error);
    }
  };

  const fetchClasses = async () => {
    try {
      const response = await api.get('/api/classes');
      const data = await response.json();
      const classesArray = Array.isArray(data) ? data : [];

      let displayClasses = classesArray;
      if (user?.role === 'teacher') {
        displayClasses = classesArray.filter(
          (c) => Number(c.classTeacherId) === Number(user.id) || Number(c.classTeacher?.id) === Number(user.id)
        );
      }

      setClasses(displayClasses);
      if (user?.role === 'teacher' && displayClasses.length > 0) {
        setSelectedClassId(displayClasses[0].id.toString());
      }
    } catch (error) {
      console.error('Error fetching classes:', error);
    }
  };

  useEffect(() => {
    if (selectedClassId) {
      fetchClassStudents(selectedClassId);
    } else {
      setClassStudents([]);
    }
  }, [selectedClassId]);

  const fetchClassStudents = async (classId) => {
    try {
      const response = await api.get(`/api/students?classId=${classId}`);
      const data = await response.json();
      setClassStudents(data);
    } catch (error) {
      console.error('Error fetching students:', error);
    }
  };

  const fetchCumulativeReport = async () => {
    if (!selectedSession) { alert('Please select an academic session'); return; }
    setLoading(true);
    setError(null);
    setReportData(null);
    setBulkReports([]);

    try {
      // BULK mode
      if (searchMode === 'bulk') {
        if (!selectedClassId) { alert('Please select a class for bulk generation.'); setLoading(false); return; }
        const response = await api.get(`/api/reports/bulk-cumulative/${selectedClassId}/${selectedSession}`);
        if (!response.ok) {
          const err = await response.json();
          throw new Error(err.error || 'Failed to generate bulk cumulative reports');
        }
        const data = await response.json();
        if (data.reports && data.reports.length > 0) {
          setBulkReports(data.reports);
        } else {
          setError('No students or results found for this class and session.');
        }
        return;
      }

      // SINGLE mode
      let targetStudentId = selectedStudentId;
      if (user?.role !== 'student' && searchMode === 'admission' && admissionNumber) {
        const lookupRes = await api.get(`/api/students/lookup?admissionNumber=${admissionNumber}`);
        if (!lookupRes.ok) throw new Error('Student not found with this Admission Number');
        const student = await lookupRes.json();
        targetStudentId = student.id;
      }
      if (!targetStudentId) { alert('Please select a student or enter a valid admission number'); setLoading(false); return; }

      const response = await api.get(`/api/reports/cumulative/${targetStudentId}/${selectedSession}`);
      if (response.ok) {
        const data = await response.json();
        setReportData(data);
      } else {
        const err = await response.json();
        if (response.status === 403 && err.error === 'Result Not Published') {
          setError(err.message);
        } else {
          setError(err.error || 'Failed to fetch report');
        }
      }
    } catch (err) {
      console.error('Error fetching report:', err);
      setError(err.message || 'Failed to fetch report');
    } finally {
      setLoading(false);
    }
  };

  const buildLogoUrl = (logoUrl) => {
    if (!logoUrl) return null;
    if (logoUrl.startsWith('data:') || logoUrl.startsWith('http')) return logoUrl;
    const base = API_BASE_URL.endsWith('/') ? API_BASE_URL.slice(0, -1) : API_BASE_URL;
    return `${base}${logoUrl.startsWith('/') ? logoUrl : '/' + logoUrl}`;
  };

  const buildPhotoUrl = (photoUrl) => {
    if (!photoUrl) return null;
    if (photoUrl.startsWith('data:') || photoUrl.startsWith('http')) return photoUrl;
    const base = API_BASE_URL.endsWith('/') ? API_BASE_URL.slice(0, -1) : API_BASE_URL;
    return `${base}${photoUrl.startsWith('/') ? photoUrl : '/' + photoUrl}`;
  };

  // Renders a single report card — works for single or bulk
  const renderCard = (data, index, total) => {
    const ss = data.schoolSettings || schoolSettings;
    const rs = data.reportSettings || {};
    const logoUri = buildLogoUrl(ss?.logoUrl);
    const photoUri = buildPhotoUrl(data.student?.user?.photoUrl || data.student?.photoUrl);
    const isLast = index === total - 1;
    const reportColor = rs.reportColorScheme || ss?.reportColorScheme || ss?.primaryColor;
    const reportFont = rs.reportFontFamily || ss?.reportFontFamily || 'serif';
    const layoutRawDB = (data.student?.classModel?.reportLayout && data.student.classModel.reportLayout.trim() !== '') 
      ? data.student.classModel.reportLayout 
      : ((rs?.reportLayout && rs.reportLayout.trim() !== '') 
          ? rs.reportLayout 
          : (ss?.reportLayout || 'classic'));
    const isExplicitNonEarlyYears = /^(classic|modern|minimal)$/i.test(layoutRawDB);
    const isEarlyYearsReport = layoutRawDB.startsWith('early_years') || (!isExplicitNonEarlyYears && /early|nursery|kg|kindergarten|reception|playgroup|toddler|creche|pre-k|ركن|الركن|روضة|الروضة|تمهيدي|حضانة/i.test(data.student?.class || ''));
    const layoutRaw = isEarlyYearsReport ? 'early_years' : layoutRawDB;
    const layout = layoutRaw;
    const showPosition = rs.showPositionOnReport !== undefined ? rs.showPositionOnReport : ss?.showPositionOnReport !== false;
    const borderStyle = layout === 'minimal' ? 'border-[2px] border-gray-400' : layout === 'modern' ? 'border-[6px] rounded-2xl' : 'border-[12px]';

    return (
      <div
        key={data.student?.id || index}
        className={`relative bg-white p-6 mb-12 print:mb-0 print:p-0 shadow-2xl print:shadow-none text-black ${borderStyle} emerald-print-A4 mx-auto w-[210mm] min-w-[210mm]`}
        style={{ pageBreakAfter: 'always', breakAfter: 'page', padding: '8mm', fontFamily: reportFont, borderColor: layout !== 'minimal' ? reportColor : undefined }}
      >
        {/* BACKGROUND WATERMARK */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-[0.03] rotate-[-35deg] overflow-hidden z-0 print:opacity-[0.05]">
            <img src={logoUri} alt="" className="w-[800px] h-auto grayscale filter blur-[1px]" />
        </div>

        <div className="relative z-10 space-y-2 print:space-y-1">
          {/* HEADER */}
          <div className="grid grid-cols-[96px_1fr_96px] items-start gap-4 mb-2">
            <div className="w-24 h-24 flex-shrink-0">
              {ss?.logoUrl && (
                <img
                  src={ss.logoUrl.startsWith('data:') || ss.logoUrl.startsWith('http') ? ss.logoUrl : `${API_BASE_URL.endsWith('/') ? API_BASE_URL.slice(0, -1) : API_BASE_URL}${ss.logoUrl.startsWith('/') ? ss.logoUrl : '/' + ss.logoUrl}`}
                  alt="Logo"
                  className="w-full h-full object-contain"
                />
              )}
            </div>

            <div className="text-center flex flex-col items-center justify-center">
              <h1 className="text-2xl font-black uppercase tracking-wider leading-none mb-1" style={{ color: '#000000' }}>
                {ss?.name || 'SCHOOL NAME'}
              </h1>
              <p className="text-xs font-black italic text-gray-800 mb-1 uppercase tracking-normal w-full text-center">{ss?.motto || 'Excellence and Dedication'}</p>
              <p className="text-[9px] font-black text-gray-600 max-w-[500px] leading-tight text-center">{ss?.address || 'School Address Location'} | TEL: {ss?.phone || '000'} | Email: {ss?.email || 'email@school.com'}</p>

              <div className="mt-1 border-b-2 inline-block px-4 pb-0" style={{ borderColor: reportColor }}>
                <h2 className="text-lg font-black uppercase tracking-wider">
                  {isEarlyYearsReport ? 'ANNUAL EARLY YEARS DEVELOPMENTAL REPORT' : 'ANNUAL CUMULATIVE PERFORMANCE REPORT'}
                </h2>
              </div>
            </div>

            <div className="w-24 h-28 border-2 border-black bg-gray-50 flex-shrink-0 relative overflow-hidden">
              {(() => {
                const photo = data.student?.user?.photoUrl || data.student?.photoUrl;
                return photo ? (
                  <img src={photo.startsWith('http') || photo.startsWith('data:') ? photo : `${API_BASE_URL}${photo}`} alt="Student" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-[8px] text-gray-400">
                    <svg className="w-8 h-8 mb-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                    </svg>
                    NO PHOTO
                  </div>
                );
              })()}
            </div>
          </div>

          {/* STUDENT BIO */}
          {layout === 'modern' ? (
            <div className="grid grid-cols-4 gap-2 mb-4">
              <div className="col-span-1 bg-gray-50 p-2 rounded-xl border-l-4" style={{ borderLeftColor: reportColor }}>
                <p className="text-[8px] font-black text-black uppercase tracking-tighter mb-0.5">Full Name</p>
                <p className="text-[11px] font-black leading-tight break-words text-black">{data.student?.name}</p>
              </div>
              <div className="col-span-1 bg-gray-50 p-2 rounded-xl">
                <p className="text-[8px] font-black text-black uppercase tracking-tighter mb-0.5">Admission No</p>
                <p className="text-[11px] font-black leading-none text-black">{data.student?.admissionNumber}</p>
              </div>
              <div className="col-span-1 bg-gray-50 p-2 rounded-xl">
                <p className="text-[8px] font-black text-black uppercase tracking-tighter mb-0.5">Academic Session</p>
                <p className="text-[11px] font-black leading-none text-black">{data.session?.name}</p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-4 border-2 border-black divide-x-2 divide-black text-sm font-bold uppercase bg-gray-50 mb-1">
              <div className="p-1"><span className="text-gray-500">NAME:</span> <span className="font-black text-black">{data.student?.name}</span></div>
              <div className="p-1"><span className="text-gray-500">ADM NO:</span> {data.student?.admissionNumber}</div>
              <div className="p-1"><span className="text-gray-500">CLASS:</span> {data.student?.class}</div>
              <div className="p-1"><span className="text-gray-500">SESSION:</span> {data.session?.name}</div>
            </div>
          )}

          {/* CUMULATIVE SCORE TABLE OR EARLY YEARS DEVELOPMENTAL SUMMARY */}
          {isEarlyYearsReport ? (
            <div className="space-y-3">
              {/* RATING SCALE KEY */}
              <div className="border border-black p-2 bg-gray-50 rounded-sm">
                <div className="text-[9px] font-black uppercase text-gray-700 mb-1">RATING SCALE LEGEND:</div>
                <div className="grid grid-cols-4 gap-1 text-[8px] font-bold text-center">
                  <div className="bg-emerald-100 border border-emerald-400 text-emerald-900 p-1 rounded">A - Achieved Target</div>
                  <div className="bg-blue-100 border border-blue-400 text-blue-900 p-1 rounded">P - Progressing Well</div>
                  <div className="bg-amber-100 border border-amber-400 text-amber-900 p-1 rounded">W - Working Towards</div>
                  <div className="bg-gray-100 border border-gray-400 text-gray-700 p-1 rounded">NA - Not Assessed Yet</div>
                </div>
              </div>

              {/* EARLY YEARS DOMAINS & SKILLS TABLE */}
              {data.earlyYearsDomains && data.earlyYearsDomains.length > 0 ? (
                <div className="space-y-2">
                  {data.earlyYearsDomains.map((domain, dIdx) => (
                    <div key={domain.id || dIdx} className="border-2 border-black rounded-sm overflow-hidden bg-white" style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                      <div className="bg-emerald-900 text-white px-3 py-1 font-black text-[10px] uppercase flex justify-between items-center">
                        <span>{domain.name}</span>
                        <span className="text-[8px] font-bold text-emerald-200">Domain {dIdx + 1}</span>
                      </div>
                      <table className="w-full text-[9px] border-collapse font-bold uppercase text-center">
                        <thead className="bg-gray-100 border-b border-black text-gray-800">
                          <tr>
                            <th className="p-1 text-left pl-3 w-[45%] border-r border-black">SKILL / LEARNING OUTCOME</th>
                            <th className="p-1 w-[13%] border-r border-black">1ST TERM</th>
                            <th className="p-1 w-[13%] border-r border-black">2ND TERM</th>
                            <th className="p-1 w-[13%] border-r border-black">3RD TERM</th>
                            <th className="p-1 w-[16%] bg-emerald-800 text-white">ANNUAL</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200">
                          {(domain.skills || []).map((skill, sIdx) => {
                            const getBadgeClass = (val) => {
                              if (val === 'A') return 'bg-emerald-100 text-emerald-900 border-emerald-300';
                              if (val === 'P') return 'bg-blue-100 text-blue-900 border-blue-300';
                              if (val === 'W') return 'bg-amber-100 text-amber-900 border-amber-300';
                              return 'text-gray-500';
                            };
                            return (
                              <tr key={skill.id || sIdx} className={`${sIdx % 2 === 1 ? 'bg-gray-50' : 'bg-white'} divide-x divide-gray-200 h-5`}>
                                <td className="p-1 text-left pl-3 font-extrabold text-[9px] border-r border-black">{skill.name}</td>
                                <td className="p-1 border-r border-black">{skill.term1 || '—'}</td>
                                <td className="p-1 border-r border-black">{skill.term2 || '—'}</td>
                                <td className="p-1 border-r border-black">{skill.term3 || '—'}</td>
                                <td className="p-1 font-black bg-gray-50">
                                  <span className={`px-1.5 py-0.5 rounded border text-[9px] font-black ${getBadgeClass(skill.annual)}`}>
                                    {skill.annual || '—'}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="border border-black p-3 bg-gray-50 rounded text-center text-xs font-bold text-gray-600 uppercase">
                  Early Years Developmental Ratings Recorded in Term Reports
                </div>
              )}

              {/* ANNUAL DEVELOPMENT REMARKS & SUBJECT COMMENTS */}
              <div className="border-2 border-black p-3 bg-white rounded-sm space-y-2">
                {data.earlyYearsComments?.literacyComment && (
                  <div>
                    <span className="text-[9px] font-black uppercase text-gray-700 block mb-0.5">LITERACY & LANGUAGE DEVELOPMENT COMMENT:</span>
                    <p className="text-xs font-medium italic text-gray-900 bg-gray-50 p-2 border border-gray-200 rounded">
                      {data.earlyYearsComments.literacyComment}
                    </p>
                  </div>
                )}

                {data.earlyYearsComments?.numeracyComment && (
                  <div>
                    <span className="text-[9px] font-black uppercase text-gray-700 block mb-0.5">NUMERACY & COGNITIVE DEVELOPMENT COMMENT:</span>
                    <p className="text-xs font-medium italic text-gray-900 bg-gray-50 p-2 border border-gray-200 rounded">
                      {data.earlyYearsComments.numeracyComment}
                    </p>
                  </div>
                )}

                <div>
                  <span className="text-[9px] font-black uppercase text-gray-700 block mb-0.5">ANNUAL DEVELOPMENTAL PROGRESS REMARK:</span>
                  <p className="text-xs font-medium italic text-gray-900 bg-gray-50 p-2 border border-gray-200 rounded min-h-[40px]">
                    {data.overallRemark || data.earlyYearsComments?.overallRemark || 'The child has demonstrated satisfactory holistic growth across cognitive, socio-emotional, physical, and creative developmental domains over the academic session.'}
                  </p>
                </div>

                {data.earlyYearsComments?.recommendedNextSteps && (
                  <div>
                    <span className="text-[9px] font-black uppercase text-gray-700 block mb-0.5">RECOMMENDED NEXT STEPS & SUPPORT AT HOME:</span>
                    <p className="text-xs font-medium italic text-gray-900 bg-gray-50 p-2 border border-gray-200 rounded">
                      {data.earlyYearsComments.recommendedNextSteps}
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="border-2 border-black rounded-sm overflow-hidden">
              <table className="w-full text-[10px] uppercase font-bold text-center border-collapse">
                <thead className="bg-black text-white border-b-2 border-black" style={{ backgroundColor: '#000000' }}>
                  <tr className="divide-x divide-white/20">
                    <th className="p-0.5 text-left w-[35%] bg-emerald-900 border-r-2 border-black tracking-tight">SUBJECT</th>
                    <th className="p-0.5 w-[12%] tracking-tight">1st TERM</th>
                    <th className="p-0.5 w-[12%] tracking-tight">2nd TERM</th>
                    <th className="p-0.5 w-[12%] tracking-tight">3rd TERM</th>
                    <th className="p-0.5 w-[15%] bg-emerald-700 tracking-tight">ANNUAL AVG</th>
                    <th className="p-0.5 w-[14%] bg-gray-900 border-l border-white/20 tracking-tight">GRADE</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-300">
                  {(() => {
                    const subs = data.subjects || [];
                    return subs.map((sub, idx) => (
                      <tr key={idx} className={`${idx % 2 === 1 ? 'bg-gray-50' : 'bg-white'} divide-x divide-gray-300`}>
                        <td className="p-1 text-left pl-3 font-extrabold border-r-2 border-black text-[9px] h-5">{sub.isEmpty ? '\u00A0' : (sub.name || '')}</td>
                        <td className="p-1 text-[9px] h-5">{sub.isEmpty ? '' : (sub.term1 !== null && sub.term1 !== undefined ? sub.term1 : '-')}</td>
                        <td className="p-1 text-[9px] h-5">{sub.isEmpty ? '' : (sub.term2 !== null && sub.term2 !== undefined ? sub.term2 : '-')}</td>
                        <td className="p-1 text-[9px] h-5">{sub.isEmpty ? '' : (sub.term3 !== null && sub.term3 !== undefined ? sub.term3 : '-')}</td>
                        <td className="p-1 font-black bg-gray-50 text-[9px] h-5">{sub.isEmpty ? '' : (sub.average !== null && sub.average !== undefined ? sub.average.toFixed(1) : '-')}</td>
                        <td className={`p-1 font-black text-[9px] h-5 ${sub.grade === 'F' ? 'text-red-600' : 'text-emerald-900'}`}>{sub.isEmpty ? '' : (sub.grade || '')}</td>
                      </tr>
                    ));
                  })()}
                </tbody>
                <tfoot className="border-t-2 border-black bg-gray-200 divide-x divide-black">
                  <tr className="font-black">
                    <td className="p-2 text-right pr-6 uppercase border-r-2 border-black">ANNUAL PERFORMANCE SUMMARY</td>
                    <td className="p-2" colSpan={3}>
                      <div className="flex justify-around text-xs">
                        <span>AVERAGE: {data.overallAverage !== null && data.overallAverage !== undefined ? `${data.overallAverage.toFixed(2)}%` : 'N/A'}</span>
                      </div>
                    </td>
                    <td className="p-2 text-white text-xs border-l-2 border-black" colSpan={2} style={{ backgroundColor: data.overallGrade === 'N/A' ? '#6b7280' : (reportColor || '#064e3b') }}>
                      OVERALL GRADE: {data.overallGrade || 'N/A'}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* PROMOTION & SUMMARY */}
          <div className="grid grid-cols-[65%_34%] gap-2 mt-1">
            <div className="border-2 border-black rounded-lg p-3 bg-gray-50 space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase text-gray-600">PROMOTION STATUS:</span>
                <span className={`text-lg font-black italic tracking-widest ${data.isPromoted === null ? 'text-gray-500' : (data.isPromoted ? 'text-emerald-700' : 'text-red-600')}`}>
                  {data.nextClass?.toUpperCase() || 'RESULT PENDING'}
                </span>
              </div>
              <div className="border-t border-gray-300 pt-2">
                <span className="text-[10px] font-bold text-gray-500 block mb-1 uppercase">PRINCIPAL'S REMARK:</span>
                <p className="text-xs font-black italic leading-tight text-emerald-900">{data.overallRemark || 'N/A'}</p>
              </div>
            </div>
            <div className="border-2 border-black rounded-lg p-3 bg-gray-100 flex flex-col justify-center text-center">
              <h4 className="text-[10px] font-bold text-gray-500 uppercase mb-2">OFFICIAL SEAL / STAMP</h4>
              <div className="w-16 h-16 border-2 border-dashed border-gray-400 rounded-full mx-auto flex items-center justify-center opacity-30">
                <span className="text-[8px] font-black">STAMP HERE</span>
              </div>
            </div>
          </div>

          {/* SIGNATURES */}
          <div className="mt-4 grid grid-cols-2 gap-8 items-end p-2 print:mt-2">
            <div className="space-y-2 text-center">
              <div className="border-b-2 border-black py-1 min-h-[30px] flex items-center justify-center">
                {data.student?.formMasterSignatureUrl ? (
                  <img src={buildPhotoUrl(data.student.formMasterSignatureUrl)} alt="Teacher Signature" className="h-[40px] w-auto mix-blend-multiply" />
                ) : (
                  <span className="font-signature italic text-lg">{data.student?.formMaster}</span>
                )}
              </div>
              <span className="text-[9px] font-black block uppercase text-gray-600">CLASS TEACHER'S SIGNATURE</span>
            </div>
            <div className="space-y-2 text-center">
              <div className="border-b-2 border-black py-1 min-h-[30px] flex items-center justify-center">
                {data.session?.principalSignatureUrl ? (
                  <img src={buildPhotoUrl(data.session.principalSignatureUrl)} alt="Principal Signature" className="h-[50px] w-auto mix-blend-multiply" />
                ) : (
                  <span className="text-[8px] text-gray-300">No Signature Uploaded</span>
                )}
              </div>
              <span className="text-[9px] font-black block uppercase text-gray-600">PRINCIPAL'S SIGNATURE</span>
            </div>
          </div>

          {/* FOOTER */}
          <div className="pt-2 border-t border-gray-300 space-y-1">
            <div className="flex justify-between items-center bg-transparent">
              <div className="flex items-center gap-4">
                <div className="group/qr relative bg-white p-1 rounded-lg shadow-sm border border-gray-100 transition-all hover:shadow-md">
                  <QRCodeSVG 
                    value={`${window.location.origin}/verify/cumulative/${data.student?.id}/${data.session?.id}${data.verifyToken ? `?t=${data.verifyToken}` : ''}`}
                    size={45}
                    level="H"
                    includeMargin={false}
                    className="grayscale hover:grayscale-0 transition-all duration-500 cursor-help"
                  />
                </div>
                <div className="space-y-0.5">
                  <div className="text-[8px] font-black text-slate-900 flex items-center gap-1 uppercase tracking-tighter">
                    <svg className="w-2.5 h-2.5 text-emerald-600" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M2.166 4.9L10 1.55l7.834 3.35a1 1 0 01.583.912v5.188a10 10 0 01-5.188 8.163l-3.229 1.737a1 1 0 01-.912 0l-3.229-1.737A10 10 0 011.583 11V5.812a1 1 0 01.583-.912z" clipRule="evenodd" />
                    </svg>
                    DIGITALLY VERIFIED REPORT
                  </div>
                  <div className="text-[7px] font-bold text-gray-400 tracking-tight">SCAN TO AUTHENTICATE THIS DOCUMENT</div>
                </div>
              </div>

              <div className="text-right">
                <div className="text-[8px] font-black text-slate-900 uppercase tracking-tighter">Academic Session</div>
                <div className="text-[7px] font-bold text-gray-400">{data.session?.name} • GEN: {formatDateVerbose(new Date())}</div>
              </div>
            </div>

            <p className="text-[7px] text-gray-500 text-center font-medium leading-tight border-t border-gray-100 pt-1">
              Report integrity: Published reports should be locked against unauthorised changes. Assessment templates and rating schemes should be configurable by school administrators.
            </p>
          </div>
        </div>
      </div>
    );
  };

  const hasReports = reportData || bulkReports.length > 0;
  const allReports = bulkReports.length > 0 ? bulkReports : (reportData ? [reportData] : []);

  return (
    <div className="space-y-6 pb-20">


      {/* Header Section - Glassmorphism */}
      <div className="relative group overflow-hidden rounded-[32px] p-1 bg-gradient-to-br from-indigo-600 via-primary to-emerald-600 shadow-2xl no-print">
        <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/carbon-fibre.png')] opacity-10 mix-blend-overlay"></div>
        <div className="relative bg-white/5 backdrop-blur-sm p-6 sm:p-8 rounded-[31px] text-white flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="min-w-0 text-center sm:text-left">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-white/10 rounded-full border border-white/20 mb-3">
              <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse"></span>
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/80">Annual Performance</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tighter italic mb-1 uppercase text-white">Cumulative Reports</h1>
            <p className="text-xs sm:text-sm text-white/70 font-medium tracking-wide">Three-Term Holistic Academic Summary</p>
          </div>
          
          {hasReports && (
            <button 
              onClick={handlePrint} 
              className="group/btn bg-white text-primary px-6 py-4 rounded-[24px] font-black uppercase tracking-widest text-xs shadow-xl hover:scale-105 active:scale-95 transition-all flex items-center gap-3 border border-white"
            >
              <svg className="w-5 h-5 transition-transform group-hover/btn:rotate-12" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
              </svg>
              Print Master {bulkReports.length > 1 ? 'Bundle' : 'Report'}
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      {user?.role === 'teacher' && classes.length === 0 ? (
        <div className="bg-white p-12 rounded-[32px] shadow-2xl text-center border border-slate-100 no-print group overflow-hidden relative">
          <div className="absolute inset-0 bg-gradient-to-br from-amber-500/5 to-transparent opacity-50"></div>
          <div className="w-24 h-24 bg-amber-100 rounded-[28px] flex items-center justify-center mx-auto mb-6 relative">
            <svg className="w-12 h-12 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <h3 className="text-2xl font-black text-slate-900 uppercase tracking-tight relative">Access Restricted</h3>
          <p className="text-slate-500 mt-2 font-medium max-w-sm mx-auto relative text-sm">Form Master permission required to access cumulative annual reports.</p>
        </div>
      ) : (
        <div className="bg-white p-6 sm:p-8 rounded-[32px] shadow-xl border border-slate-100 mb-6 no-print">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-end">
            <div className="space-y-2">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] ml-2">Academic Session</label>
              <select 
                value={selectedSession} 
                onChange={(e) => setSelectedSession(e.target.value)} 
                className="w-full bg-slate-50 border-white rounded-2xl px-4 py-4 text-sm font-bold shadow-inner focus:ring-2 focus:ring-indigo-500 transition-all cursor-pointer"
              >
                <option value="">Select Target Session</option>
                {sessions.map((s) => (<option key={s.id} value={s.id}>{s.name}</option>))}
              </select>
            </div>

            {user?.role === 'student' || isParentView ? (
              <div className="md:col-span-2 flex flex-col sm:flex-row items-end gap-4">
                {isParentView && (
                  <div className="flex-1 w-full space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] ml-2">Selected Ward</label>
                    {classStudents.length === 1 ? (
                      <div className="w-full bg-slate-100 border-white rounded-2xl px-4 py-4 text-sm font-bold text-slate-700 shadow-inner">
                        {getStudentDisplayName(classStudents[0])}
                      </div>
                    ) : (
                      <select 
                        value={selectedStudentId} 
                        onChange={(e) => setSelectedStudentId(e.target.value)} 
                        className="w-full bg-slate-50 border-white rounded-2xl px-4 py-4 text-sm font-bold shadow-inner focus:ring-2 focus:ring-indigo-500 transition-all cursor-pointer"
                      >
                        <option value="">Choose Ward</option>
                        {classStudents.map((ward) => (
                          <option key={ward.id} value={ward.id}>{getStudentDisplayName(ward)}</option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
                <button 
                  onClick={fetchCumulativeReport} 
                  disabled={!selectedSession || !selectedStudentId || loading}
                  className="bg-slate-900 text-white h-[54px] px-8 rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-xl active:scale-95 disabled:bg-slate-200 disabled:text-slate-400 transition-all w-full sm:w-auto"
                >
                  {loading ? 'Analyzing Data...' : isParentView ? 'Fetch Report' : 'View Cumulative Insights'}
                </button>
              </div>
            ) : (
              <div className="col-span-1 md:col-span-2 space-y-6 pt-4 border-t border-slate-50">
                <div className="flex flex-wrap gap-4">
                  {(user?.role !== 'teacher' ? ['admission', 'class', 'bulk'] : ['class', 'bulk']).map(mode => (
                    <label 
                      key={mode}
                      className={`flex items-center gap-3 px-5 py-3 rounded-2xl border transition-all cursor-pointer font-black text-[10px] uppercase tracking-widest ${searchMode === mode ? 'bg-slate-900 border-slate-900 text-white shadow-xl scale-105' : 'bg-slate-50 border-slate-100 text-slate-400 hover:bg-slate-100'}`}
                    >
                      <input 
                        type="radio" 
                        className="hidden" 
                        value={mode} 
                        checked={searchMode === mode} 
                        onChange={(e) => setSearchMode(e.target.value)} 
                      />
                      {mode === 'admission' ? 'By ID' : mode === 'class' ? 'Single' : 'Bulk Generation'}
                    </label>
                  ))}
                </div>

                {searchMode === 'admission' && user?.role !== 'teacher' ? (
                  <div className="flex gap-3 items-end">
                    <div className="flex-1 space-y-2">
                       <label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] ml-2">Admission Number</label>
                      <input 
                        type="text" 
                        value={admissionNumber} 
                        onChange={(e) => setAdmissionNumber(e.target.value)} 
                        className="w-full bg-slate-50 border-white rounded-2xl px-5 py-4 text-sm font-bold shadow-inner focus:ring-2 focus:ring-indigo-500 transition-all font-mono" 
                        placeholder="ENTER STUDENT ID" 
                      />
                    </div>
                    <button 
                      onClick={fetchCumulativeReport} 
                      disabled={loading || !selectedSession} 
                      className="bg-primary text-white h-[54px] px-10 rounded-2xl font-black uppercase tracking-widest text-xs shadow-xl active:scale-95 disabled:bg-slate-200 transition-all"
                    >
                      {loading ? 'Searching...' : 'GENERATE'}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 items-end">
                    <div className="space-y-2">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] ml-2">Target Class</label>
                      <select 
                        value={selectedClassId} 
                        onChange={(e) => setSelectedClassId(e.target.value)} 
                        className="w-full bg-slate-50 border-white rounded-2xl px-4 py-4 text-sm font-bold shadow-inner focus:ring-2 focus:ring-indigo-500 transition-all"
                      >
                        <option value="">Select Level</option>
                        {classes.map((cls) => (<option key={cls.id} value={cls.id}>{cls.name}</option>))}
                      </select>
                    </div>
                    {searchMode !== 'bulk' && (
                      <div className="space-y-2">
                         <label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] ml-2">Student Name</label>
                        <select 
                          value={selectedStudentId} 
                          onChange={(e) => setSelectedStudentId(e.target.value)} 
                          className="w-full bg-slate-50 border-white rounded-2xl px-4 py-4 text-sm font-bold shadow-inner focus:ring-2 focus:ring-indigo-500 transition-all" 
                          disabled={!selectedClassId}
                        >
                          <option value="">Choose Student</option>
                          {classStudents.map((student) => (
                            <option key={student.id} value={student.id}>{getStudentDisplayName(student)}</option>
                          ))}
                        </select>
                      </div>
                    )}
                    <button 
                      onClick={fetchCumulativeReport} 
                      disabled={loading || !selectedClassId || !selectedSession || (searchMode !== 'bulk' && !selectedStudentId)} 
                      className={`h-[54px] rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-xl active:scale-95 disabled:bg-slate-200 transition-all px-8 ${searchMode === 'bulk' ? 'bg-indigo-600 text-white shadow-indigo-200' : 'bg-primary text-white'}`}
                    >
                      {loading ? 'Processing...' : searchMode === 'bulk' ? `Generate all Reports` : 'Generate'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Error */}
      {error && <div className="bg-red-50 text-red-600 p-4 rounded-md no-print">{error}</div>}

      {/* Bulk info bar */}
      {bulkReports.length > 1 && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-md p-3 flex justify-between items-center no-print">
          <span className="text-emerald-800 font-semibold">✅ {bulkReports.length} reports generated. Click "Print All" to print.</span>
        </div>
      )}

      {/* Report(s) Display */}
      {hasReports && (
        <div className="report-card-mobile-wrapper overflow-x-auto pb-8 print:overflow-visible" ref={printRef}>
          {allReports.map((data, idx) => (
            <div key={data.student?.id || idx} className="report-card-scaler origin-top-left sm:origin-top scale-[0.45] xs:scale-[0.55] sm:scale-100 transition-transform duration-500 mb-20 last:mb-0 print:mb-0">
              {renderCard(data, idx, allReports.length)}
            </div>
          ))}
        </div>
      )}

      {/* Empty state */}
      {!hasReports && !loading && !error && (
        <div className="bg-white rounded-lg shadow p-12 text-center no-print">
          <svg className="w-16 h-16 text-gray-400 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
          <p className="text-gray-500 text-lg font-medium">Select a session and student to generate their Annual Cumulative Report</p>
        </div>
      )}

      <style>{`
        @media print {
          @page { 
            size: A4; 
            margin: 0; 
          }
          .no-print { display: none !important; }
          body { background: white !important; margin: 0; padding: 0; }
          .min-h-screen { background: white !important; padding: 0 !important; }
          
          .emerald-border-A4 { 
            width: 210mm !important;
            height: 297mm !important;
            max-height: 297mm !important;
            overflow: hidden !important;
            margin: 0 auto !important;
            padding: 8mm !important;
            box-sizing: border-box !important;
            border: 6px solid #065f46 !important; 
            -webkit-print-color-adjust: exact; 
          }

          table { border-collapse: collapse !important; width: 100% !important; }
          td, th { border: 1px solid black !important; padding: 4px !important; }
          * { box-sizing: border-box !important; }
          .bg-emerald-800 { background-color: #065f46 !important; -webkit-print-color-adjust: exact; }
          .bg-emerald-900 { background-color: #064e3b !important; -webkit-print-color-adjust: exact; }
          .bg-gray-900 { background-color: #111827 !important; -webkit-print-color-adjust: exact; }
          .bg-gray-200 { background-color: #e5e7eb !important; -webkit-print-color-adjust: exact; }
          .bg-gray-100 { background-color: #f3f4f6 !important; -webkit-print-color-adjust: exact; }
          .bg-gray-50 { background-color: #f9fafb !important; -webkit-print-color-adjust: exact; }
        }
        * { box-sizing: border-box !important; }
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        @media screen and (max-width: 640px) {
          .report-card-mobile-wrapper {
             min-height: auto !important;
             padding-bottom: 0px !important;
          }
          .report-card-scaler {
             width: 210mm;
             margin-left: 0;
             transform-origin: top left;
          }
          @media screen and (max-width: 400px) { 
            .report-card-scaler { 
              transform: scale(0.42); 
              margin-bottom: calc((0.42 - 1) * 297mm) !important;
            } 
          }
          @media screen and (min-width: 401px) and (max-width: 500px) { 
            .report-card-scaler { 
              transform: scale(0.52); 
              margin-bottom: calc((0.52 - 1) * 297mm) !important;
            } 
          }
          @media screen and (min-width: 501px) and (max-width: 639px) { 
            .report-card-scaler { 
              transform: scale(0.7); 
              margin-bottom: calc((0.70 - 1) * 297mm) !important;
            } 
          }
        }
        
        @media print {
          .report-card-scaler { 
            transform: none !important; 
            width: auto !important;
            margin: 0 !important;
            margin-bottom: 0 !important;
          }
          .report-card-mobile-wrapper {
            overflow: visible !important;
            padding: 0 !important;
          }
        }
      `}</style>
    </div>
  );
};

export default CumulativeReport;
// Cache invalidation update
