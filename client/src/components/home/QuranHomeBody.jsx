import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import { SURAHS } from '../../utils/quranData';
import { hijriDate } from '../../utils/hijri';
import JuzMap from './JuzMap';
import Ring from './Ring';
import { t, dateLocale } from '../../i18n';

const LANES = [
  { key: 'sabaq', title: 'Sabaq', note: 'New lesson', types: ['sabaq', 'memorization'] },
  { key: 'sabqi', title: 'Sabqi', note: 'Recent revision', types: ['sabqi', 'revision'] },
  { key: 'manzil', title: 'Manzil', note: 'Long-term revision', types: ['manzil'] }
];
const TONE = { Excellent: 'text-lapis-700 border-lapis-700', Good: 'text-steel-700 border-steel-500', Fair: 'text-gold-700 border-gold-400', Poor: 'text-red-700 border-red-400' };
const dayText = d => new Date(d).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });
const place = r => {
  const s = r.surahNumber ? SURAHS[r.surahNumber - 1] : null;
  const name = s?.en || r.surah || (r.juz ? `Juz ${r.juz}` : 'Entry');
  const ayahs = r.ayahStart ? `${r.ayahStart}${r.ayahEnd && r.ayahEnd !== r.ayahStart ? `–${r.ayahEnd}` : ''}` : '';
  return { name, ar: s?.ar, ayahs };
};

const Section = ({ title, aside, children }) => (
  <section className="border-t-2 border-lapis-700 bg-white">
    <div className="flex items-baseline justify-between gap-3 px-4 sm:px-5 pt-3 pb-2">
      <h2 className="font-heading text-xl text-lapis-800 m-0">{title}</h2>
      {aside}
    </div>
    <div className="px-4 sm:px-5 pb-5">{children}</div>
  </section>
);

// One memoriser's page: the juz map, the three lanes, revision that is due, homework and the last eight weeks.
// Used for a student's own home and for each child on a parent's home.
const QuranHomeBody = ({ studentId, ledgerTo }) => {
  const get = (key, path) => useQuery({ // eslint-disable-line react-hooks/rules-of-hooks
    queryKey: [key, studentId], enabled: !!studentId, retry: false, staleTime: 60 * 1000,
    queryFn: async () => { const r = await api.get(path); if (!r.ok) throw new Error('unavailable'); return r.json(); }
  });
  const summary = get('homeSummary', `/api/quran-tracker/summary/student/${studentId}`);
  const records = get('homeRecords', `/api/quran-tracker/records/${studentId}`);
  const homework = get('homeHomework', `/api/quran-tracker/homework/student/${studentId}`);
  const attendance = get('homeAttendance', `/api/quran-tracker/attendance/student/${studentId}?days=30`);

  if (summary.isLoading) return <div className="h-72 bg-white border-t-2 border-lapis-700 animate-pulse" />;
  if (summary.isError) {
    return <div className="bg-white border-t-2 border-gold-400 p-6 text-sm text-slate-600 max-w-none">{t("The Qur'an record could not be loaded. Please try again in a moment.")}</div>;
  }
  const s = summary.data;
  const rev = s.revision || { items: [] };
  const overdue = rev.items.filter(i => i.overdue).map(i => i.juz);
  const dueSoon = rev.items.filter(i => i.dueSoon).map(i => i.juz);
  const due = rev.items.filter(i => i.overdue || i.dueSoon).slice(0, 6);
  const list = Array.isArray(records.data) ? records.data : [];
  const open = (homework.data || []).filter(h => h.status !== 'done').slice(0, 4);
  const weekly = s.weekly || [];
  const maxWeek = Math.max(1, ...weekly.map(w => w.count));

  return (
    <div className="space-y-5">
      {/* Figures: one ruled band instead of four cards */}
      <section className="bg-lapis-800 text-white">
        <div className="flex flex-col sm:flex-row sm:items-center gap-5 sm:gap-8 p-5 sm:p-6">
          <Ring dark value={s.juzCovered.length} max={30} size={112} label={s.juzCovered.length} sub={t("of 30 juz")} />
          <dl className="grid grid-cols-3 gap-x-6 gap-y-1 flex-1 m-0">
            {[['Day streak', s.streak], ['This week', s.thisWeek], ['Pages', s.pagesMemorised]].map(([k, v]) => (
              <div key={k} className="border-l-2 border-gold-400 pl-3">
                <dd className="font-heading text-3xl leading-none m-0">{v}</dd>
                <dt className="text-[10.5px] font-bold uppercase tracking-widest text-lapis-200 mt-1">{t(k)}</dt>
              </div>
            ))}
          </dl>
          <div className="text-xs text-lapis-200 sm:text-right max-w-none">
            <p className="max-w-none text-left sm:text-right text-lapis-200 m-0">{t("Last entry")}</p>
            <p className="max-w-none text-left sm:text-right text-white font-semibold m-0">{s.lastEntry ? dayText(s.lastEntry) : t("None yet")}</p>
            {hijriDate(new Date()) && <p className="max-w-none text-left sm:text-right text-gold-300 mt-1 m-0">{hijriDate(new Date())}</p>}
          </div>
        </div>
      </section>

      <Section title={t("The thirty juz")} aside={<span className="text-xs text-slate-500">{s.juzCovered.length}{" "}{t("memorised ·")}{" "}{rev.overdue || 0}{" "}{t("overdue")}</span>}>
        <JuzMap covered={s.juzCovered} overdue={overdue} dueSoon={dueSoon} />
      </Section>

      <div className="grid lg:grid-cols-5 gap-5">
        <div className="lg:col-span-3">
          <Section title={t("Latest by lane")} aside={ledgerTo && <Link to={ledgerTo} className="text-xs font-bold text-lapis-600 hover:text-lapis-800 underline underline-offset-4">{t("Full ledger")}</Link>}>
            <ul className="list-none p-0 m-0 divide-y divide-lapis-100">
              {LANES.map(l => {
                const r = list.find(x => l.types.includes(x.type));
                const p = r && place(r);
                return (
                  <li key={l.key} className="grid grid-cols-[84px_1fr_auto] gap-3 items-center py-3">
                    <div className="text-left"><span className="block font-heading text-lg text-lapis-800 leading-tight">{t(l.title)}</span><span className="block text-[10.5px] text-slate-500">{t(l.note)}</span></div>
                    {r ? (
                      <div className="min-w-0 text-left">
                        <p className="max-w-none text-left m-0 text-[15px] font-semibold text-ink truncate">{r.surahNumber ? <Link to={`/dashboard/quran-mushaf?surah=${r.surahNumber}&from=${r.ayahStart || 1}&to=${r.ayahEnd || r.ayahStart || 1}`} className="hover:underline">{p.name}</Link> : p.name}{p.ayahs && <span className="font-normal text-slate-500">{" "}{t("· ayah")}{" "}{p.ayahs}</span>} {p.ar && <span lang="ar" dir="rtl" className="font-quran text-lapis-600 ml-1">{p.ar}</span>}</p>
                        <p className="max-w-none text-left m-0 text-xs text-slate-500">{dayText(r.date)}{r.teacher && ` · ${r.teacher.firstName}`}</p>
                      </div>
                    ) : <p className="max-w-none text-left m-0 text-sm text-slate-400">{t("Nothing recorded yet")}</p>}
                    {r && <span className={`text-[11px] font-bold uppercase tracking-wider border-b-2 pb-0.5 ${TONE[r.status] || 'text-slate-500 border-slate-300'}`}>{t(r.status)}</span>}
                  </li>
                );
              })}
            </ul>
          </Section>
        </div>

        <div className="lg:col-span-2 space-y-5">
          <Section title={t("Revision due")}>
            {due.length === 0
              ? <p className="max-w-none text-left m-0 text-sm text-slate-500">{t("Nothing is due. Every juz you have memorised was recited recently.")}</p>
              : <ul className="list-none p-0 m-0 divide-y divide-lapis-100">
                {due.map(i => (
                  <li key={i.juz} className="flex items-center justify-between py-2.5 text-sm">
                    <span className="font-heading text-lg text-lapis-800">{t("Juz")}{" "}{i.juz}</span>
                    <span className={`text-xs font-bold uppercase tracking-wider ${i.overdue ? 'text-gold-700' : 'text-slate-500'}`}>{i.overdue ? t('Overdue · {n} days', { n: i.daysSince }) : t('Due soon · {n} days', { n: i.daysSince })}</span>
                  </li>
                ))}
              </ul>}
          </Section>
          <Section title={t("Homework")}>
            {open.length === 0
              ? <p className="max-w-none text-left m-0 text-sm text-slate-500">{t("No homework set.")}</p>
              : <ul className="list-none p-0 m-0 divide-y divide-lapis-100">
                {open.map(h => (
                  <li key={h.id} className="py-2.5 text-left">
                    <p className="max-w-none text-left m-0 text-sm font-semibold text-ink">{h.summary || h.instructions || t("Homework")}</p>
                    {h.dueDate && <p className="max-w-none text-left m-0 text-xs text-slate-500">{t("Due")}{" "}{dayText(h.dueDate)}{h.instructions && h.summary ? ` · ${h.instructions}` : ''}</p>}
                  </li>
                ))}
              </ul>}
          </Section>
        </div>
      </div>

      {attendance.data?.summary && attendance.data.summary.total > 0 && (
        <Section title={t("Attendance")} aside={<span className="text-xs text-slate-500">{t("last 30 days")}</span>}>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-left">
            {[
              ['Attendance', attendance.data.summary.rate != null ? `${attendance.data.summary.rate}%` : '–'],
              ['In a row', attendance.data.summary.streak],
              ['Absent', attendance.data.summary.absent],
              ['Late', attendance.data.summary.late]
            ].map(([k, v]) => (
              <div key={k} className="border-l-2 border-gold-400 pl-3">
                <p className="m-0 max-w-none text-left font-heading text-3xl text-lapis-800 leading-none">{v}</p>
                <p className="m-0 mt-1 max-w-none text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">{k}</p>
              </div>
            ))}
          </div>
        </Section>
      )}

      <Section title={t("Last eight weeks")} aside={<span className="text-xs text-slate-500">{t("entries per week")}</span>}>
        <div className="flex items-end gap-2 h-24" role="img" aria-label={t("Entries per week for the last eight weeks")}>
          {weekly.map(w => (
            <div key={w.weekStart} className="flex-1 flex flex-col justify-end items-center h-full" title={`Week of ${w.weekStart}: ${w.count}`}>
              <span className="text-[10px] font-bold text-slate-500">{w.count || ''}</span>
              <span className="w-full max-w-[44px] bg-lapis-700" style={{ height: `${w.count ? Math.max(8, (w.count / maxWeek) * 100) : 3}%`, opacity: w.count ? 1 : 0.2 }} />
              <span className="text-[10px] text-slate-400 mt-1">{w.weekStart.slice(5)}</span>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
};

export default QuranHomeBody;
