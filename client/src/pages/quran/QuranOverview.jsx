import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { formatDateVerbose } from '../../utils/formatters';
import { toCsv, downloadCsv } from '../../utils/csv';
import { hijriDate } from '../../utils/hijri';

const classCols = [
  { header: 'Class', value: c => c.name }, { header: 'Students', value: c => c.students },
  { header: 'Updated this week', value: c => c.activeThisWeek }, { header: 'Not updated', value: c => c.notUpdated },
  { header: 'Entries (7 days)', value: c => c.recordsThisWeek }, { header: 'Entries (30 days)', value: c => c.recordsThisMonth },
  { header: 'Average juz covered', value: c => c.averageJuzCovered }, { header: 'Students with revision overdue', value: c => c.revisionOverdueStudents },
  { header: 'Quality (30 days)', value: c => c.averageStatus }, { header: 'Target set', value: c => (c.hasTarget ? 'Yes' : 'No') },
  { header: 'Last entry', value: c => (c.lastEntry ? String(c.lastEntry).slice(0, 10) : '') }
];
const studentCols = [
  { header: 'Student', value: s => s.name }, { header: 'Class', value: s => s.className },
  { header: 'Entries (7 days)', value: s => s.week }, { header: 'Entries (30 days)', value: s => s.month },
  { header: 'Juz covered', value: s => s.juzCovered }, { header: 'Juz overdue for revision', value: s => s.revisionOverdue },
  { header: 'Quality (30 days)', value: s => s.averageStatus }, { header: 'Last entry', value: s => (s.last ? String(s.last).slice(0, 10) : '') }
];
const stamp = () => new Date().toISOString().slice(0, 10);

const STATUS_TONE = { Excellent: 'text-emerald-600', Good: 'text-blue-600', Fair: 'text-amber-600', Poor: 'text-rose-600' };

// Qur'an module home for heads, sub-admins and teachers: the whole picture on one page.
const QuranOverview = () => {
  const { user } = useAuth();
  const canWrite = ['admin', 'teacher'].includes(user?.role);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['quranOverview', 'page'],
    retry: false,
    queryFn: async () => {
      const res = await api.get('/api/quran-tracker/overview');
      if (!res.ok) throw new Error('unavailable');
      return res.json();
    }
  });

  const t = data?.totals;
  const metric = (label, value, tone = 'text-slate-900') => (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
      <span className="block text-[10px] font-black uppercase tracking-widest text-slate-400">{label}</span>
      <span className={`block text-3xl font-black ${tone}`}>{value}</span>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-black text-slate-900 text-left mb-0">Qur'an Overview</h1>
          <p className="text-sm text-slate-500 max-w-none text-left">Progress, activity and who needs a follow-up. Figures cover the last 7 days unless stated.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
        {canWrite && <Link to="/dashboard/quran-daily" className="px-5 py-3 bg-white border border-emerald-200 text-emerald-700 rounded-xl text-xs font-black uppercase tracking-widest hover:bg-emerald-50 transition">Daily Hifz Sheet</Link>}
        {data && t.students > 0 && <>
          <button onClick={() => downloadCsv(`quran-classes-${stamp()}.csv`, toCsv(data.classes, classCols))} className="px-4 py-3 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-black uppercase tracking-widest hover:border-emerald-300">Classes CSV</button>
          <button onClick={() => downloadCsv(`quran-students-${stamp()}.csv`, toCsv(data.studentRows || [], studentCols))} className="px-4 py-3 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-black uppercase tracking-widest hover:border-emerald-300">Students CSV</button>
        </>}
        <Link to="/dashboard/quran-tracker" className="px-5 py-3 bg-emerald-600 text-white rounded-xl text-xs font-black uppercase tracking-widest hover:bg-emerald-700 transition">Open Tracker</Link>
        </div>
      </div>

      {isLoading && <div className="h-40 rounded-2xl bg-slate-100 animate-pulse" />}

      {isError && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">
          The Qur'an overview could not be loaded. It may not be enabled for this school.{' '}
          <button onClick={() => refetch()} className="font-bold underline">Try again</button>
        </div>
      )}

      {data && t.students === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500">
          <p className="max-w-none text-center">No classes are linked to you in the Qur'an tracker yet. A class teacher, or a teacher assigned to a Qur'an subject in a class, will see that class here.</p>
        </div>
      )}

      {data && t.students > 0 && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-7 gap-3">
            {metric('Classes', t.classes)}
            {metric('Students', t.students)}
            {metric('Updated this week', t.activeThisWeek, 'text-emerald-600')}
            {metric('Not updated', t.notUpdated, t.notUpdated ? 'text-amber-600' : 'text-slate-900')}
            {metric('Entries this week', t.recordsThisWeek, 'text-blue-600')}
            {metric('Entries (30 days)', t.recordsThisMonth, 'text-indigo-600')}
            {metric('Revision overdue', t.revisionOverdueStudents ?? 0, t.revisionOverdueStudents ? 'text-amber-600' : 'text-slate-900')}
          </div>

          {t.classesWithoutTarget > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-800">
              {t.classesWithoutTarget} class{t.classesWithoutTarget === 1 ? ' has' : 'es have'} no Qur'an target for the current term. Set targets in the Tracker so progress can be measured.
            </div>
          )}

          {data.trend && data.trend.some(w => w.count > 0) && (
            <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-black uppercase tracking-widest text-slate-500 text-left mb-0">Entries per week, last 8 weeks</h2>
                {hijriDate(new Date()) && <span className="text-xs text-slate-400">Today: {hijriDate(new Date())}</span>}
              </div>
              <div className="flex items-end gap-2 h-24">
                {data.trend.map(w => {
                  const max = Math.max(1, ...data.trend.map(x => x.count));
                  return (
                    <div key={w.weekStart} className="flex-1 flex flex-col items-center justify-end h-full" title={`Week from ${w.weekStart}: ${w.count} entries`}>
                      <span className="text-[10px] font-black text-slate-500">{w.count || ''}</span>
                      <span className="w-full rounded-t bg-emerald-400" style={{ height: `${w.count ? Math.max(6, (w.count / max) * 100) : 3}%`, opacity: w.count ? 1 : 0.25 }} />
                      <span className="text-[10px] font-bold text-slate-400 mt-1">{w.weekStart.slice(5)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] font-black uppercase tracking-widest text-slate-400 border-b border-slate-100">
                  <th className="px-4 py-3">Class</th>
                  <th className="px-4 py-3 text-right">Students</th>
                  <th className="px-4 py-3 text-right">Updated this week</th>
                  <th className="px-4 py-3 text-right">Entries (7 d)</th>
                  <th className="px-4 py-3 text-right">Avg juz covered</th>
                  <th className="px-4 py-3 text-right">Revision overdue</th>
                  <th className="px-4 py-3">Quality (30 d)</th>
                  <th className="px-4 py-3">Target</th>
                  <th className="px-4 py-3">Last entry</th>
                </tr>
              </thead>
              <tbody>
                {data.classes.map(c => (
                  <tr key={c.id} className="border-b border-slate-50 last:border-0">
                    <td className="px-4 py-3 font-bold text-slate-900">{c.name}</td>
                    <td className="px-4 py-3 text-right">{c.students}</td>
                    <td className="px-4 py-3 text-right">
                      <span className="font-bold">{c.activeThisWeek}</span>
                      <span className="text-slate-400"> / {c.students}</span>
                    </td>
                    <td className="px-4 py-3 text-right">{c.recordsThisWeek}</td>
                    <td className="px-4 py-3 text-right">{c.averageJuzCovered}</td>
                    <td className={`px-4 py-3 text-right font-bold ${c.revisionOverdueStudents ? 'text-amber-600' : 'text-slate-400'}`}>{c.revisionOverdueStudents ?? 0}</td>
                    <td className={`px-4 py-3 font-bold ${STATUS_TONE[c.averageStatus] || 'text-slate-400'}`}>{c.averageStatus || '—'}</td>
                    <td className="px-4 py-3">{c.hasTarget ? <span className="text-emerald-600 font-bold">Set</span> : <span className="text-amber-600 font-bold">Missing</span>}</td>
                    <td className="px-4 py-3 text-slate-500">{c.lastEntry ? formatDateVerbose(c.lastEntry) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5">
            <h2 className="text-sm font-black uppercase tracking-widest text-slate-500 text-left mb-3">Needs attention</h2>
            {data.attention.length === 0 ? (
              <p className="text-sm text-slate-500 max-w-none text-left">Everyone has a recent entry. Nothing to follow up.</p>
            ) : (
              <ul className="divide-y divide-slate-50">
                {data.attention.map(s => (
                  <li key={s.id} className="py-2 flex items-center justify-between gap-3 text-sm">
                    <span className="font-bold text-slate-800">{s.name} <span className="font-normal text-slate-400">{s.className}</span></span>
                    <span className="text-xs font-bold text-amber-700">{s.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default QuranOverview;
