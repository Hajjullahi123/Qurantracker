import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../api';

const Stat = ({ label, value }) => (
  <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
    <div className="text-[10px] font-black uppercase tracking-widest text-slate-400 text-left">{label}</div>
    <div className="text-2xl font-black text-slate-900 text-left">{value}</div>
  </div>
);

// Office view: who leads which halaqah, how much each teacher carries and where work is falling behind.
const QuranWorkload = () => {
  const q = useQuery({
    queryKey: ['quranWorkload'], retry: false,
    queryFn: async () => { const r = await api.get('/api/quran-tracker/workload'); if (!r.ok) throw new Error('x'); return r.json(); }
  });
  const d = q.data;
  const flagged = d ? d.teachers.filter(t => t.flags.length).length : 0;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-black text-slate-900 text-left mb-0">Teacher Workload</h1>
        <p className="text-sm text-slate-500 max-w-none text-left">Students per teacher and the last 7 days of work. A halaqah is led by its Class Teacher, which you set in Class Management.</p>
      </div>

      {q.isLoading && <div className="h-40 rounded-2xl bg-slate-100 animate-pulse" />}
      {q.isError && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">The workload could not be loaded. <button onClick={() => q.refetch()} className="font-bold underline">Try again</button></div>}

      {d && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Stat label="Teachers" value={d.totals.teachers} />
            <Stat label="Students" value={d.totals.students} />
            <Stat label="Average load" value={`${d.totals.averageLoad} students`} />
            <Stat label="Need attention" value={flagged} />
          </div>

          {d.unassigned.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 text-left">
              <p className="font-black max-w-none text-left m-0">Halaqahs with no Class Teacher</p>
              <p className="max-w-none text-left mt-1 mb-2">Parents cannot message these halaqahs and no teacher will see them. Set a Class Teacher in <Link to="/dashboard/class-management" className="font-bold underline">Class Management</Link>.</p>
              <ul className="list-disc ml-5 space-y-0.5">{d.unassigned.map(c => <li key={c.id}>{c.name} ({c.students} student{c.students === 1 ? '' : 's'})</li>)}</ul>
            </div>
          )}

          {d.teachers.length === 0 && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500"><p className="max-w-none text-center">No active teachers yet. Add teachers under Teachers &amp; staff.</p></div>}

          {d.teachers.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] font-black uppercase tracking-widest text-slate-400 border-b border-slate-100">
                    <th className="px-4 py-3">Teacher</th>
                    <th className="px-3 py-3">Halaqahs</th>
                    <th className="px-3 py-3 text-right">Students</th>
                    <th className="px-3 py-3 text-right">Entries</th>
                    <th className="px-3 py-3 text-right">Sheet days</th>
                    <th className="px-3 py-3 text-right">Attendance days</th>
                    <th className="px-3 py-3 text-right">Recitations waiting</th>
                    <th className="px-3 py-3 text-right">Median reply</th>
                    <th className="px-3 py-3">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {d.teachers.map(t => (
                    <tr key={t.id} className="border-b border-slate-50 align-top">
                      <td className="px-4 py-3 font-black text-slate-900 whitespace-nowrap">{t.name}</td>
                      <td className="px-3 py-3 text-slate-600">{t.halaqahs.length ? t.halaqahs.map(h => `${h.name} (${h.students})`).join(', ') : <span className="text-slate-400">None</span>}</td>
                      <td className="px-3 py-3 text-right font-bold">{t.students}</td>
                      <td className="px-3 py-3 text-right">{t.entriesWeek}</td>
                      <td className="px-3 py-3 text-right">{t.sheetDaysWeek}</td>
                      <td className="px-3 py-3 text-right">{t.attendanceDaysWeek}</td>
                      <td className="px-3 py-3 text-right">{t.pendingRecitations}{t.oldestPendingDays !== null && t.pendingRecitations > 0 ? <span className="text-slate-400 text-xs"> (oldest {t.oldestPendingDays}d)</span> : null}</td>
                      <td className="px-3 py-3 text-right">{t.medianReviewHours === null ? <span className="text-slate-400">n/a</span> : `${t.medianReviewHours} h`}</td>
                      <td className="px-3 py-3">
                        {t.flags.length ? <div className="flex flex-wrap gap-1">{t.flags.map(f => <span key={f} className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">{f}</span>)}</div> : <span className="text-emerald-600 text-xs font-bold">On track</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-slate-400 max-w-none text-left">Entries, sheet days and attendance days cover the last 7 days. Median reply is how long teachers took to answer a recitation in the last 30 days.</p>
        </>
      )}
    </div>
  );
};

export default QuranWorkload;
