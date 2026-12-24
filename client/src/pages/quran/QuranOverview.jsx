import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { formatDateVerbose } from '../../utils/formatters';
import { toCsv, downloadCsv } from '../../utils/csv';
import { hijriDate } from '../../utils/hijri';
import Ring from '../../components/home/Ring';
import { t as tr, dateLocale } from '../../i18n';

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

const TONE = { Excellent: 'text-lapis-700', Good: 'text-steel-700', Fair: 'text-gold-700', Poor: 'text-red-700' };

const Section = ({ title, aside, children }) => (
  <section className="border-t-2 border-lapis-700 bg-white">
    <div className="flex items-baseline justify-between gap-3 px-4 sm:px-5 pt-3 pb-2">
      <h2 className="font-heading text-xl text-lapis-800 m-0">{title}</h2>
      {aside}
    </div>
    <div className="px-4 sm:px-5 pb-5">{children}</div>
  </section>
);

// Home for heads, section heads and teachers: the whole halaqah picture on one page.
const QuranOverview = () => {
  const { user } = useAuth();
  const canWrite = ['admin', 'teacher'].includes(user?.role);
  const isOffice = ['admin', 'sub_admin', 'principal'].includes(user?.role);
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
  const maxWeek = Math.max(1, ...(data?.trend || []).map(x => x.count));
  const today = new Date().toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="text-left">
          <p className="max-w-none text-left m-0 text-[11px] font-bold uppercase tracking-[.2em] text-gold-600">{today}{hijriDate(new Date()) ? ` · ${hijriDate(new Date())}` : ''}</p>
          <h1 className="m-0 text-left font-heading text-3xl sm:text-4xl text-lapis-800 font-medium leading-tight">{isOffice ? tr("School office") : tr("Halaqah overview")}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canWrite && <Link to="/dashboard/quran-daily" className="px-5 py-2.5 bg-gold-400 text-lapis-900 text-sm font-bold hover:bg-gold-300">{tr("Record today's hifz")}</Link>}
          <Link to="/dashboard/quran-tracker" className="px-5 py-2.5 bg-lapis-700 text-white text-sm font-bold hover:bg-lapis-800">{tr("Open tracker")}</Link>
        </div>
      </header>

      {isOffice && (
        <section className="bg-white border-t-2 border-lapis-700 shadow-sm">
          <div className="px-5 pt-4 pb-2 text-left">
            <h2 className="m-0 text-left font-heading text-xl text-lapis-800 font-medium">{tr("Set up your school")}</h2>
            <p className="m-0 max-w-none text-left text-sm text-slate-600">{tr("Work through these in order. Each opens the page where you do it.")}</p>
          </div>
          <ol className="list-none m-0 p-0 grid sm:grid-cols-2 lg:grid-cols-5 border-t border-lapis-100">
            {[
              { n: 1, t: 'Create classes', d: 'Add each halaqah or class.', to: '/dashboard/class-management', done: (t?.classes || 0) > 0 },
              { n: 2, t: 'Register teachers', d: 'Add a teacher account for each ustadh or ustadha.', to: '/dashboard/users?role=teacher' },
              { n: 3, t: 'Register students', d: 'One at a time or from a spreadsheet.', to: '/dashboard/student-management', done: (t?.students || 0) > 0 },
              { n: 4, t: 'Create parents', d: 'Make a parent account from each student, or in bulk.', to: '/dashboard/manage-parents' },
              { n: 5, t: 'Assign teachers', d: 'Put each teacher on their classes.', to: '/dashboard/teacher-assignments' }
            ].map(x => (
              <li key={x.n} className="border-b lg:border-b-0 lg:border-r last:border-r-0 border-lapis-100">
                <Link to={x.to} className="block h-full p-4 text-left hover:bg-lapis-50 transition-colors">
                  <span className="flex items-center gap-2">
                    <span className={`w-6 h-6 flex items-center justify-center text-xs font-bold ${x.done ? 'bg-gold-400 text-lapis-900' : 'bg-lapis-700 text-white'}`}>{x.done ? '✓' : x.n}</span>
                    <span className="font-heading text-lg text-lapis-800 leading-tight">{tr(x.t)}</span>
                  </span>
                  <span className="block mt-1.5 text-sm text-slate-600">{tr(x.d)}</span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}

      {isLoading && <div className="h-64 bg-white border-t-2 border-lapis-700 animate-pulse" />}

      {isError && (
        <div className="bg-white border-t-2 border-gold-400 p-5 text-sm text-slate-700 max-w-none">{tr("The overview could not be loaded. It may not be switched on for this school.")}{' '}
          <button onClick={() => refetch()} className="font-bold underline text-lapis-700">{tr("Try again")}</button>
        </div>
      )}

      {data && t.students === 0 && (
        <div className="bg-white border-t-2 border-lapis-700 p-8 text-center text-slate-600">
          <p className="max-w-none text-center m-0">{tr("No class is linked to you yet. A class teacher, or a teacher assigned to a Qur'an subject in a class, sees that class here.")}</p>
        </div>
      )}

      {data && t.students > 0 && (
        <>
          <section className="bg-lapis-800 text-white">
            <div className="flex flex-col md:flex-row md:items-center gap-6 md:gap-10 p-5 sm:p-6">
              <Ring dark value={t.activeThisWeek} max={t.students} size={124} label={t.activeThisWeek} sub={tr('of {n} recorded', { n: t.students })} />
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-4 flex-1 m-0">
                {[['Entries this week', t.recordsThisWeek], ['Entries, 30 days', t.recordsThisMonth], ['Revision overdue', t.revisionOverdueStudents ?? 0, 'students'], ['Halaqat', t.classes]].map(([k, v, unit]) => (
                  <div key={k} className="border-l-2 border-gold-400 pl-3">
                    <dd className="font-heading text-3xl leading-none m-0">{v}{unit && <span className="text-xs font-sans text-lapis-200 ml-1">{tr(unit)}</span>}</dd>
                    <dt className="text-[10.5px] font-bold uppercase tracking-widest text-lapis-200 mt-1">{tr(k)}</dt>
                  </div>
                ))}
              </dl>
            </div>
          </section>

          {t.classesWithoutTarget > 0 && (
            <div className="border-l-4 border-gold-400 bg-gold-50 px-4 py-3 text-sm text-gold-800 max-w-none text-left">
              {t.classesWithoutTarget === 1 ? tr('1 class has no Qur\'an target for this term. Set one in the tracker so progress can be measured.') : tr('{n} classes have no Qur\'an target for this term. Set one in the tracker so progress can be measured.', { n: t.classesWithoutTarget })}</div>
          )}

          <div className="grid lg:grid-cols-5 gap-5">
            <div className="lg:col-span-3">
              <Section title={tr("Halaqat")} aside={
                <span className="flex gap-3 text-xs">
                  <button onClick={() => downloadCsv(`quran-classes-${stamp()}.csv`, toCsv(data.classes, classCols))} className="font-bold text-lapis-600 hover:text-lapis-800 underline underline-offset-4">{tr("Classes CSV")}</button>
                  <button onClick={() => downloadCsv(`quran-students-${stamp()}.csv`, toCsv(data.studentRows || [], studentCols))} className="font-bold text-lapis-600 hover:text-lapis-800 underline underline-offset-4">{tr("Students CSV")}</button>
                </span>}>
                <ul className="list-none p-0 m-0 divide-y divide-lapis-100">
                  {data.classes.map(c => {
                    const share = c.students ? c.activeThisWeek / c.students : 0;
                    return (
                      <li key={c.id} className="py-3">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="font-heading text-lg text-lapis-800 leading-tight">{c.name}</span>
                          <span className={`text-[11px] font-bold uppercase tracking-wider ${TONE[c.averageStatus] || 'text-slate-400'}`}>{c.averageStatus ? tr(c.averageStatus) : tr("No grade")}</span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-3">
                          <div className="flex-1 h-2 bg-lapis-100" role="img" aria-label={tr('{a} of {n} students recorded this week', { a: c.activeThisWeek, n: c.students })}>
                            <div className="h-full bg-lapis-700" style={{ width: `${Math.round(share * 100)}%` }} />
                          </div>
                          <span className="text-xs text-slate-600 tabular-nums whitespace-nowrap">{c.activeThisWeek}/{c.students}{" "}{tr("this week")}</span>
                        </div>
                        <p className="max-w-none text-left m-0 mt-1 text-xs text-slate-500">{tr("Average")}{" "}{c.averageJuzCovered}{" "}{tr("juz ·")}{" "}{c.recordsThisWeek}{" "}{tr("entries this week")}{c.revisionOverdueStudents > 0 && <span className="text-gold-700 font-semibold"> · {c.revisionOverdueStudents}{" "}{tr("with revision overdue")}</span>}
                          {!c.hasTarget && <span>{" "}{tr("· no target")}</span>}
                          {c.lastEntry && <span>{" "}{tr("· last entry")}{" "}{String(c.lastEntry).slice(0, 10)}</span>}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              </Section>
            </div>

            <div className="lg:col-span-2">
              <Section title={tr("Needs a follow-up")} aside={<span className="text-xs text-slate-500">{data.attention.length ? tr('{n} students', { n: data.attention.length }) : ''}</span>}>
                {data.attention.length === 0
                  ? <p className="max-w-none text-left m-0 text-sm text-slate-500">{tr("No one needs a follow-up right now.")}</p>
                  : <ul className="list-none p-0 m-0 divide-y divide-lapis-100">
                    {data.attention.map(a => (
                      <li key={a.id} className="py-2.5 text-left">
                        <p className="max-w-none text-left m-0 text-[15px] font-semibold text-ink">{a.name}</p>
                        <p className="max-w-none text-left m-0 text-xs text-slate-500"><span className="text-gold-700 font-semibold">{tr(a.reason)}</span>{a.className && ` · ${a.className}`}</p>
                      </li>
                    ))}
                  </ul>}
              </Section>
            </div>
          </div>

          {data.trend && data.trend.some(w => w.count > 0) && (
            <Section title={tr("Last eight weeks")} aside={<span className="text-xs text-slate-500">{tr("entries per week")}</span>}>
              <div className="flex items-end gap-2 h-28" role="img" aria-label={tr("Entries per week for the last eight weeks")}>
                {data.trend.map(w => (
                  <div key={w.weekStart} className="flex-1 flex flex-col items-center justify-end h-full" title={`Week from ${w.weekStart}: ${w.count} entries`}>
                    <span className="text-[10px] font-bold text-slate-500">{w.count || ''}</span>
                    <span className="w-full max-w-[44px] bg-lapis-700" style={{ height: `${w.count ? Math.max(6, (w.count / maxWeek) * 100) : 3}%`, opacity: w.count ? 1 : 0.2 }} />
                    <span className="text-[10px] text-slate-400 mt-1">{w.weekStart.slice(5)}</span>
                  </div>
                ))}
              </div>
            </Section>
          )}
        </>
      )}
    </div>
  );
};

export default QuranOverview;
