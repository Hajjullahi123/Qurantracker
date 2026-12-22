import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import { formatDateVerbose } from '../../utils/formatters';

export const KIND_LABEL = { juz_exam: 'Juz exam', surah_test: 'Surah test', tajweed: 'Tajweed', term_exam: 'Term exam' };

const useStudentList = (path, studentId) => useQuery({
  queryKey: ['quran', path, studentId], enabled: !!studentId, retry: false, staleTime: 60 * 1000,
  queryFn: async () => { const r = await api.get(`/api/quran-tracker/${path}/${studentId}`); if (!r.ok) throw new Error('unavailable'); return r.json(); }
});

// Assessments and certificates for one student. Shown to the student and the parent; renders nothing if there is nothing yet.
const QuranAchievements = ({ studentId }) => {
  const a = useStudentList('assessments/student', studentId);
  const c = useStudentList('certificates/student', studentId);
  const assessments = a.data || [];
  const certs = c.data || [];
  if (!studentId || (a.isError && c.isError) || (!assessments.length && !certs.length)) return null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-6">
        <h2 className="text-xs font-black uppercase tracking-widest text-slate-400 text-left mb-4">Exams and tests</h2>
        {assessments.length === 0 ? <p className="text-sm text-slate-500 max-w-none text-left">No exams recorded yet.</p> : (
          <ul className="divide-y divide-slate-50">
            {assessments.slice(0, 8).map(x => (
              <li key={x.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <div className="font-bold text-slate-800 text-left">{KIND_LABEL[x.kind]}{x.juz ? ` · Juz ${x.juz}` : ''}{x.surah ? ` · ${x.surah}` : ''}</div>
                  <div className="text-xs text-slate-400 text-left">{formatDateVerbose(x.date)}{x.remarks ? ` · ${x.remarks}` : ''}</div>
                </div>
                <div className="text-right whitespace-nowrap">
                  {x.percent != null && <span className="font-black text-slate-900">{x.score}/{x.maxScore} <span className="text-slate-400 font-bold">({x.percent}%)</span></span>}
                  {x.passed != null && <span className={`ml-2 text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${x.passed ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>{x.passed ? 'Passed' : 'Not yet'}</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-6">
        <h2 className="text-xs font-black uppercase tracking-widest text-slate-400 text-left mb-4">Certificates</h2>
        {certs.length === 0 ? <p className="text-sm text-slate-500 max-w-none text-left">No certificates yet. Each juz completed and exam passed brings one closer.</p> : (
          <ul className="divide-y divide-slate-50">
            {certs.map(x => (
              <li key={x.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <div className="font-bold text-slate-800 text-left">{x.title}</div>
                  <div className="text-xs text-slate-400 text-left">{formatDateVerbose(x.issuedAt)} · {x.serial}</div>
                </div>
                <Link to={`/dashboard/quran-certificate/${x.id}`} className="text-[10px] font-black uppercase tracking-widest text-emerald-700 hover:underline whitespace-nowrap">View &amp; print</Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export default QuranAchievements;
