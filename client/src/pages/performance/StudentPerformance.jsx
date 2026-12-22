import React from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import StudentPerformancePanel from '../../components/performance/StudentPerformancePanel';

const StudentPerformance = () => {
  const { studentId } = useParams();
  const navigate = useNavigate();
  return (
    <div className="space-y-4 pb-10">
      <button onClick={() => navigate(-1)} className="text-xs font-bold text-blue-600 hover:underline">← Back</button>
      <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">Student Performance</h1>
      <StudentPerformancePanel studentId={studentId} />
    </div>
  );
};

export default StudentPerformance;
