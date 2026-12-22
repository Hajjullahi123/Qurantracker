import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import { formatDateVerbose } from '../../utils/formatters';

const STATUS_TEXT = {
  Excellent: 'text-emerald-600', Good: 'text-blue-600', Fair: 'text-amber-600', Poor: 'text-rose-600'
};

// One student's Qur'an ledger: juz covered, this week, streak, last entry.
// variant "full" is the student's own card; "compact" fits inside a parent's ward card.
const QuranStudentSummary = ({ studentId, to, variant = 'full', linkLabel = 'Open Qur\'an progress' }) => {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['quranSummary', studentId],
    enabled: !!studentId,
    retry: false,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const res = await api.get(`/api/quran-tracker/summary/student/${studentId}`);
      if (!res.ok) throw new Error('unavailable');
      return res.json();
    }
  });

  if (!studentId || isError) return null; // module off or not allowed: show nothing rather than an error

  const compact = variant === 'compact';
  const juzCount = data?.juzCovered?.length || 0;
  const covered = new Set(data?.juzCovered || []);
  const rev = data?.revision;
  const overdueSet = new Set((rev?.items || []).filter(i => i.overdue).map(i => i.juz));
  const dueList = (rev?.items || []).filter(i => i.overdue || i.dueSoon).slice(0, 6);
  const maxWeek = Math.max(1, ...(data?.weekly || []).map(w => w.count));

  const stat = (label, value, tone = 'text-slate-900') => (
    <div className="min-w-0">
      <span className="block text-[9px] font-black uppercase tracking-widest text-slate-400">{label}</span>
      <span className={`block text-lg font-black ${tone}`}>{value}</span>
    </div>
  );

  return (
    <div className={compact
      ? 'rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4'
      : 'rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 text-white p-5 shadow-lg border border-white/10'}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <span className={`block text-[10px] font-black uppercase tracking-widest ${compact ? 'text-emerald-600' : 'text-white/70'}`}>Academic &amp; Spiritual</span>
          <span className={`block text-base font-black tracking-tight ${compact ? 'text-slate-900' : 'text-white'}`}>Qur'an Progress</span>
        </div>
        {to && (
          <Link to={to} className={`text-[10px] font-black uppercase tracking-widest whitespace-nowrap ${compact ? 'text-emerald-700 hover:underline' : 'text-white/80 hover:text-white'}`}>
            {compact ? 'Details' : linkLabel} &rarr;
          </Link>
        )}
      </div>

      {isLoading ? (
        <div className={`mt-4 h-16 rounded-xl animate-pulse ${compact ? 'bg-emerald-100' : 'bg-white/15'}`} />
      ) : data.totalRecords === 0 ? (
        <p className={`mt-3 text-xs max-w-none text-left ${compact ? 'text-slate-500' : 'text-white/80'}`}>No entries yet. Progress will appear here once the teacher records the first lesson.</p>
      ) : (
        <>
          <div className="mt-4">
            <div className={`flex items-end justify-between text-xs font-bold ${compact ? 'text-slate-600' : 'text-white/90'}`}>
              <span>Juz covered</span>
              <span className="text-base font-black">{juzCount}<span className="opacity-60"> / 30</span></span>
            </div>
            <div className={`mt-1.5 h-2 rounded-full overflow-hidden ${compact ? 'bg-emerald-100' : 'bg-white/20'}`}>
              <div className={`h-2 rounded-full ${compact ? 'bg-emerald-500' : 'bg-white'}`} style={{ width: `${Math.round((juzCount / 30) * 100)}%` }} />
            </div>
            {!compact && (
              <div className="mt-3 grid grid-cols-10 gap-1" aria-label="Juz map">
                {Array.from({ length: 30 }, (_, i) => i + 1).map(n => (
                  <span key={n} title={`Juz ${n}`} className={`h-6 rounded text-[9px] font-black flex items-center justify-center ${overdueSet.has(n) ? 'bg-amber-300 text-amber-900' : covered.has(n) ? 'bg-white text-emerald-700' : 'bg-white/15 text-white/60'}`}>{n}</span>
                ))}
              </div>
            )}
          </div>

          <div className="mt-4 grid grid-cols-3 gap-3">
            <div className={compact ? '' : 'text-white [&_span:first-child]:text-white/60'}>{stat('This week', data.thisWeek, compact ? 'text-slate-900' : 'text-white')}</div>
            <div className={compact ? '' : 'text-white [&_span:first-child]:text-white/60'}>{stat('Streak', `${data.streak} day${data.streak === 1 ? '' : 's'}`, compact ? 'text-slate-900' : 'text-white')}</div>
            <div className={compact ? '' : 'text-white [&_span:first-child]:text-white/60'}>{stat('Average', data.averageStatus || '—', compact ? (STATUS_TEXT[data.averageStatus] || 'text-slate-900') : 'text-white')}</div>
          </div>

          {!compact && (
            <div className="mt-4 flex items-end gap-1 h-10" aria-label="Entries per week, last 8 weeks">
              {data.weekly.map(w => (
                <span key={w.weekStart} title={`${w.count} entries`} className="flex-1 rounded-sm bg-white/70" style={{ height: `${Math.max(8, (w.count / maxWeek) * 100)}%`, opacity: w.count ? 1 : 0.25 }} />
              ))}
            </div>
          )}

          {rev && rev.overdue > 0 && (
            <div className={`mt-3 rounded-xl px-3 py-2 text-xs font-bold ${compact ? 'bg-amber-100 text-amber-800' : 'bg-white/15 text-white'}`}>
              {rev.overdue} juz due for revision
              {!compact && dueList.length > 0 && (
                <span className="block font-medium opacity-90 mt-0.5">
                  {dueList.map(i => `Juz ${i.juz} (${i.daysSince}d)`).join(' · ')}
                </span>
              )}
            </div>
          )}

          <span className={`mt-3 block text-[10px] font-bold ${compact ? 'text-slate-500' : 'text-white/70'}`}>
            Last entry: {data.lastEntry ? formatDateVerbose(data.lastEntry) : '—'}
          </span>
        </>
      )}
    </div>
  );
};

export default QuranStudentSummary;
