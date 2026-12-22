import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import { formatDateVerbose } from '../../utils/formatters';
import { hijriDate } from '../../utils/hijri';
import { toCsv, downloadCsv } from '../../utils/csv';
import { SURAHS, surahByName } from '../../utils/quranData';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = m => MONTHS[Number(m.slice(5, 7)) - 1];
const scoreLabel = s => (s === null || s === undefined ? '' : s >= 3.5 ? 'Excellent' : s >= 2.5 ? 'Good' : s >= 1.5 ? 'Fair' : 'Poor');

const recordColumns = [
  { header: 'Date', value: r => String(r.date).slice(0, 10) },
  { header: 'Hijri date', value: r => hijriDate(r.date) },
  { header: 'Type', value: r => r.type },
  { header: 'Surah', value: r => (r.surahNumber && SURAHS[r.surahNumber - 1]?.en) || surahByName(r.surah || '')?.en || r.surah || '' },
  { header: 'Ayah from', value: r => r.ayahStart },
  { header: 'Ayah to', value: r => r.ayahEnd },
  { header: 'Juz', value: r => r.juz },
  { header: 'Pages', value: r => r.pages },
  { header: 'Status', value: r => r.status },
  { header: 'Teacher note', value: r => r.comments }
];

// Private to the student and family: pace, 6-month trend, badges, and a CSV of the records. Never a ranking.
const QuranInsights = ({ studentId, records = [], studentName = 'student' }) => {
  const { data, isError } = useQuery({
    queryKey: ['quranSummary', studentId], enabled: !!studentId, retry: false, staleTime: 60 * 1000,
    queryFn: async () => { const r = await api.get(`/api/quran-tracker/summary/student/${studentId}`); if (!r.ok) throw new Error('x'); return r.json(); }
  });
  if (!studentId || isError || !data || data.totalRecords === 0) return null;

  const pace = data.pace;
  const maxMonth = Math.max(1, ...data.monthly.map(m => m.count));
  const earned = data.badges.list.filter(b => b.earned).length;
  const exportCsv = () => downloadCsv(`quran-records-${studentName.replace(/\s+/g, '-')}.csv`, toCsv(records, recordColumns));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-6">
        <h2 className="text-xs font-black uppercase tracking-widest text-emerald-700 text-left mb-3">Pace</h2>
        {!pace ? (
          <p className="text-sm text-slate-500 max-w-none text-left">A pace estimate appears once lessons are recorded with the surah and ayah range.</p>
        ) : (
          <>
            <div className="flex items-end justify-between text-sm font-bold text-slate-600">
              <span>{pace.ayahsMemorised.toLocaleString()} of 6,236 ayahs</span>
              <span className="text-xl font-black text-slate-900">{pace.percent}%</span>
            </div>
            <div className="mt-1.5 h-2.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-2.5 rounded-full bg-emerald-500" style={{ width: `${Math.max(1, pace.percent)}%` }} /></div>
            {pace.complete ? (
              <p className="mt-3 text-sm font-bold text-emerald-700 max-w-none text-left">The whole Qur'an has been covered. Alhamdulillah.</p>
            ) : pace.reliable ? (
              <p className="mt-3 text-sm text-slate-600 max-w-none text-left">
                About <span className="font-black text-slate-900">{pace.ayahsPerWeek} new ayahs a week</span>.{' '}
                {pace.projectedDate
                  ? <>At this pace the Qur'an is complete around <span className="font-black text-slate-900">{formatDateVerbose(pace.projectedDate)}</span>.</>
                  : <>At this pace it would take more than 10 years, so steady daily lessons will help.</>}
              </p>
            ) : (
              <p className="mt-3 text-sm text-slate-500 max-w-none text-left">A finish date needs at least two weeks of lessons with 3 or more entries. It is an estimate, not a promise.</p>
            )}
          </>
        )}

        <h2 className="text-xs font-black uppercase tracking-widest text-emerald-700 text-left mt-6 mb-3">Last 6 months</h2>
        <div className="flex items-end gap-2 h-20">
          {data.monthly.map(m => (
            <div key={m.month} className="flex-1 flex flex-col items-center justify-end h-full" title={`${m.count} entries${m.averageScore ? `, average ${scoreLabel(m.averageScore)}` : ''}`}>
              <span className="text-[10px] font-black text-slate-500">{m.count || ''}</span>
              <span className="w-full rounded-t bg-emerald-400" style={{ height: `${m.count ? Math.max(6, (m.count / maxMonth) * 100) : 3}%`, opacity: m.count ? 1 : 0.25 }} />
              <span className="text-[10px] font-bold text-slate-400 mt-1">{monthLabel(m.month)}</span>
            </div>
          ))}
        </div>
        {records.length > 0 && (
          <button onClick={exportCsv} className="mt-5 px-4 py-2 rounded-xl border border-slate-200 text-[11px] font-black uppercase tracking-widest text-slate-600 hover:border-emerald-300 hover:text-emerald-700">Download records (CSV)</button>
        )}
      </div>

      <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-black uppercase tracking-widest text-emerald-700 text-left mb-0">Milestones</h2>
          <span className="text-xs font-bold text-slate-400">{earned} of {data.badges.list.length} earned</span>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          {data.badges.list.map(b => (
            <div key={b.key} className={`rounded-2xl p-3 text-center border ${b.earned ? (b.kind === 'juz' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800') : 'bg-slate-50 border-slate-100 text-slate-300'}`}>
              <span className="block text-xl font-black leading-none">{b.target}</span>
              <span className="block text-[9px] font-black uppercase tracking-widest mt-1">{b.kind === 'juz' ? (b.target === 30 ? 'Khatm' : 'Juz') : 'Day streak'}</span>
            </div>
          ))}
        </div>
        {data.badges.next && (
          <p className="mt-4 text-sm text-slate-600 max-w-none text-left">Next: <span className="font-black text-slate-900">{data.badges.next.label}</span>, {data.badges.next.remaining} {data.badges.next.unit} to go.</p>
        )}
        <p className="mt-2 text-xs text-slate-400 max-w-none text-left">Current streak {data.streak} day{data.streak === 1 ? '' : 's'} · best {data.longestStreak}. Milestones are private to the student and family.</p>
      </div>
    </div>
  );
};

export default QuranInsights;
