import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';

// Compact Qur'an progress panel for the admin, principal and teacher dashboards.
const QuranOverviewCard = () => {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['quranOverview'],
    retry: false,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const res = await api.get('/api/quran-tracker/overview');
      if (!res.ok) throw new Error('unavailable');
      return res.json();
    }
  });

  if (isError || (data && data.totals.students === 0)) return null;

  const t = data?.totals;
  const metric = (label, value, tone) => (
    <div className="rounded-xl bg-white border border-emerald-100 p-3">
      <span className="block text-[9px] font-black uppercase tracking-widest text-slate-400">{label}</span>
      <span className={`block text-2xl font-black ${tone}`}>{value}</span>
    </div>
  );

  return (
    <div className="rounded-2xl bg-emerald-50/70 border border-emerald-100 p-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <span className="block text-[10px] font-black uppercase tracking-widest text-emerald-600">Qur'an Progress</span>
          <span className="block text-sm text-slate-600">Last 7 days across {t ? t.classes : '…'} class{t && t.classes === 1 ? '' : 'es'}</span>
        </div>
        <Link to="/dashboard/quran-overview" className="text-[10px] font-black uppercase tracking-widest text-emerald-700 hover:underline">Full overview &rarr;</Link>
      </div>

      {isLoading ? (
        <div className="mt-4 h-20 rounded-xl bg-emerald-100 animate-pulse" />
      ) : (
        <>
          <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-3">
            {metric('Students', t.students, 'text-slate-900')}
            {metric('Updated this week', t.activeThisWeek, 'text-emerald-600')}
            {metric('Not updated', t.notUpdated, t.notUpdated ? 'text-amber-600' : 'text-slate-900')}
            {metric('Entries this week', t.recordsThisWeek, 'text-blue-600')}
          </div>
          {data.attention.length > 0 && (
            <div className="mt-4">
              <span className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">Needs attention</span>
              <ul className="space-y-1">
                {data.attention.slice(0, 3).map(s => (
                  <li key={s.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="font-bold text-slate-800 truncate">{s.name} <span className="font-normal text-slate-400">{s.className}</span></span>
                    <span className="text-xs text-amber-700 whitespace-nowrap">{s.reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default QuranOverviewCard;
