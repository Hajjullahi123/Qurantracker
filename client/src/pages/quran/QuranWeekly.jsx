import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import { t, dateLocale } from '../../i18n';

const fmt = key => { const d = new Date(`${key}T00:00:00Z`); return isNaN(d) ? key : d.toLocaleDateString(dateLocale('en-GB'), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); };

// The weekly updates a family has received from the school.
const QuranWeekly = () => {
  const q = useQuery({
    queryKey: ['quranWeekly'], retry: false,
    queryFn: async () => { const r = await api.get('/api/quran-tracker/digest/mine'); if (!r.ok) throw new Error('x'); return r.json(); }
  });
  const rows = q.data || [];
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-black text-slate-900 text-left mb-0">{t("Weekly Updates")}</h1>
        <p className="text-sm text-slate-500 max-w-none text-left">{t("A short Qur'an summary sent by the school each week.")}</p>
      </div>
      {q.isLoading && <div className="h-32 rounded-2xl bg-slate-100 animate-pulse" />}
      {q.isError && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">{t("The updates could not be loaded.")}{" "}<button onClick={() => q.refetch()} className="font-bold underline">{t("Try again")}</button></div>}
      {q.data && rows.length === 0 && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500"><p className="max-w-none text-center">{t("No weekly update has been sent yet. When the school sends one, it appears here.")}</p></div>}
      <div className="space-y-3">
        {rows.map(r => (
          <div key={r.id} className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
            <div className="flex items-baseline justify-between gap-3 flex-wrap">
              <div className="font-black text-slate-900 text-left">{r.studentName}</div>
              <div className="text-xs text-slate-500">{fmt(r.weekKey)}</div>
            </div>
            <pre className="mt-2 whitespace-pre-wrap text-sm text-slate-700 font-sans text-left">{r.message}</pre>
          </div>
        ))}
      </div>
    </div>
  );
};

export default QuranWeekly;
