import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useReactToPrint } from 'react-to-print';
import { api } from '../../api';
import useSchoolSettings from '../../hooks/useSchoolSettings';
import SchoolLetterhead from '../../components/quran/SchoolLetterhead';
import { KIND_LABEL } from '../../components/quran/QuranAchievements';
import { formatDateVerbose } from '../../utils/formatters';
import { t as tr } from '../../i18n';

const STATUS_TONE = { Excellent: '#047857', Good: '#1d4ed8', Fair: '#b45309', Poor: '#be123c' };

const Stat = ({ label, value, sub }) => (
  <div className="border border-gray-300 rounded-md px-3 py-2 text-center">
    <div className="text-[8px] font-black uppercase tracking-widest text-gray-500">{tr(label)}</div>
    <div className="text-xl font-black text-gray-900 leading-tight">{value}</div>
    {sub && <div className="text-[9px] text-gray-500">{tr(sub)}</div>}
  </div>
);

// One student's printable page.
export const ReportCardPage = ({ card, settings, color, remark, onRemark, signatories, last = false }) => {
  const covered = new Set(card.juzCovered);
  const passed = new Set(card.juzPassed);
  const overdue = new Set(card.revision.items.map(i => i.juz));
  const exams = card.assessments.slice(0, 10);
  return (
    <div className="report-page bg-white text-black w-[210mm] min-h-[296mm] mx-auto p-8 border-[10px] flex flex-col" style={{ borderColor: color, breakAfter: last ? 'auto' : 'page' }}>
      <SchoolLetterhead settings={settings} color={color} title={tr("Qur'an Hifz Report")} />

      <div className="grid grid-cols-3 gap-3 mt-4 text-[11px]">
        <div><span className="text-gray-500">{tr("Name")}</span><div className="font-black text-sm text-gray-900">{card.student.name}</div></div>
        <div><span className="text-gray-500">{tr("Admission No.")}</span><div className="font-black text-sm text-gray-900">{card.student.admissionNumber}</div></div>
        <div><span className="text-gray-500">{tr("Class")}</span><div className="font-black text-sm text-gray-900">{card.student.className || '—'}</div></div>
        <div className="col-span-3 text-gray-600">{tr("Period:")}{" "}<b className="text-gray-900">{card.period.label}</b> ({formatDateVerbose(card.period.from)}{" "}{tr("to")}{" "}{formatDateVerbose(card.period.to)})</div>
      </div>

      <div className="grid grid-cols-6 gap-2 mt-4">
        <Stat label="Juz covered" value={`${card.juzCovered.length}/30`} />
        <Stat label="Juz passed" value={card.juzPassed.length} />
        <Stat label="Pages" value={card.pagesMemorised} />
        <Stat label="Entries" value={card.entries} />
        <Stat label="Performance" value={<span style={{ color: STATUS_TONE[card.averageStatus] }}>{card.averageStatus || '—'}</span>} />
        <Stat label="Exam average" value={card.assessmentAverage != null ? `${card.assessmentAverage}%` : '—'} />
      </div>

      <div className="mt-4">
        <div className="text-[9px] font-black uppercase tracking-widest text-gray-500 mb-1">{tr("Juz map")}</div>
        <div className="grid grid-cols-10 gap-1">
          {Array.from({ length: 30 }, (_, i) => i + 1).map(n => (
            <div key={n} className="h-7 rounded text-[10px] font-black flex items-center justify-center border"
              style={covered.has(n)
                ? { background: overdue.has(n) ? '#fde68a' : '#d1fae5', borderColor: passed.has(n) ? '#047857' : '#a7f3d0', color: '#064e3b', borderWidth: passed.has(n) ? 2 : 1 }
                : { background: '#f3f4f6', borderColor: '#e5e7eb', color: '#9ca3af' }}>
              {n}{passed.has(n) ? '✓' : ''}
            </div>
          ))}
        </div>
        <div className="mt-1 text-[9px] text-gray-500">{tr("Green: covered. ✓ with dark border: exam passed. Amber: due for revision.")}</div>
      </div>

      {card.revision.overdue > 0 && (
        <div className="mt-3 text-[11px] border border-amber-300 bg-amber-50 rounded px-3 py-2">
          <b>{card.revision.overdue}{" "}{tr("juz due for revision:")}</b> {card.revision.items.map(i => `Juz ${i.juz} (${i.daysSince} days)`).join(', ')}
        </div>
      )}

      <div className="mt-4">
        <div className="text-[9px] font-black uppercase tracking-widest text-gray-500 mb-1">{tr("Exams and tests this period")}</div>
        {exams.length === 0 ? <div className="text-[11px] text-gray-500">{tr("None recorded.")}</div> : (
          <table className="w-full text-[11px] border-collapse">
            <thead><tr className="bg-gray-100 text-left"><th className="border border-gray-300 px-2 py-1">{tr("Date")}</th><th className="border border-gray-300 px-2 py-1">{tr("Type")}</th><th className="border border-gray-300 px-2 py-1">{tr("Detail")}</th><th className="border border-gray-300 px-2 py-1 text-right">{tr("Score")}</th><th className="border border-gray-300 px-2 py-1">{tr("Result")}</th></tr></thead>
            <tbody>
              {exams.map(e => (
                <tr key={e.id}>
                  <td className="border border-gray-300 px-2 py-1">{formatDateVerbose(e.date)}</td>
                  <td className="border border-gray-300 px-2 py-1">{KIND_LABEL[e.kind]}</td>
                  <td className="border border-gray-300 px-2 py-1">{[e.juz && `Juz ${e.juz}`, e.surah, e.rubric && `Makharij ${e.rubric.makharij}, Madd ${e.rubric.madd}, Ghunnah ${e.rubric.ghunnah}, Waqf ${e.rubric.waqf}, Fluency ${e.rubric.fluency}`].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="border border-gray-300 px-2 py-1 text-right font-bold">{e.score != null ? `${e.score}/${e.maxScore} (${e.percent}%)` : '—'}</td>
                  <td className="border border-gray-300 px-2 py-1 font-bold" style={{ color: e.passed ? '#047857' : e.passed === false ? '#be123c' : '#6b7280' }}>{e.passed == null ? '—' : e.passed ? tr("Passed") : tr("Not yet")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {card.certificates.length > 0 && (
        <div className="mt-3 text-[11px]"><b>{tr("Certificates:")}</b> {card.certificates.map(c => c.title).join('; ')}</div>
      )}

      <div className="mt-4 flex-1">
        <div className="text-[9px] font-black uppercase tracking-widest text-gray-500 mb-1">{tr("Teacher's remark")}</div>
        <textarea value={remark || ''} onChange={e => onRemark(e.target.value)} rows={3} placeholder={tr("Type a remark for this student (printed on the report)")}
          className="w-full border border-gray-300 rounded p-2 text-[12px] print:hidden" />
        <div className="hidden print:block min-h-[3.5rem] border border-gray-300 rounded p-2 text-[12px] whitespace-pre-wrap">{remark}</div>
      </div>

      <div className="grid grid-cols-2 gap-10 mt-8 text-[11px]">
        {signatories.map(s => (<div key={s} className="border-t border-gray-500 pt-1 text-center text-gray-600">{s}</div>))}
      </div>
    </div>
  );
};

const QuranReportCard = () => {
  const [params, setParams] = useSearchParams();
  const { settings } = useSchoolSettings();
  const [classId, setClassId] = useState(params.get('classId') || '');
  const [termId, setTermId] = useState(params.get('termId') || '');
  const [studentId, setStudentId] = useState(params.get('studentId') || '');
  const [remarks, setRemarks] = useState({});
  const printRef = useRef(null);
  const print = useReactToPrint({ contentRef: printRef, documentTitle: 'Quran_Hifz_Reports', pageStyle: '@page { size: A4 portrait; margin: 0 } @media print { .report-page { margin: 0 !important; } }' });
  const color = settings?.reportColorScheme || settings?.primaryColor || '#064e3b';

  const classesQ = useQuery({ queryKey: ['quranMyClasses'], retry: false, queryFn: async () => { const r = await api.get('/api/quran-tracker/my-classes'); if (!r.ok) throw new Error('x'); return r.json(); } });
  const termsQ = useQuery({ queryKey: ['terms-all'], retry: false, queryFn: async () => { const r = await api.get('/api/terms'); if (!r.ok) throw new Error('x'); const d = await r.json(); return Array.isArray(d) ? d : (d.terms || []); } });
  useEffect(() => { if (!classId && classesQ.data?.length) setClassId(String(classesQ.data[0].id)); }, [classesQ.data, classId]);

  const cardsQ = useQuery({
    queryKey: ['quranReport', classId, termId], enabled: !!classId, retry: false, refetchOnWindowFocus: false,
    queryFn: async () => { const r = await api.get(`/api/quran-tracker/report/class/${classId}${termId ? `?termId=${termId}` : ''}`); if (!r.ok) throw new Error('x'); return r.json(); }
  });
  const cards = useMemo(() => (cardsQ.data || []).filter(c => !studentId || String(c.student.id) === String(studentId)), [cardsQ.data, studentId]);
  useEffect(() => { setParams({ ...(classId && { classId }), ...(termId && { termId }), ...(studentId && { studentId }) }, { replace: true }); }, [classId, termId, studentId]); // eslint-disable-line

  return (
    <div className="space-y-5">
      <div className="print:hidden">
        <h1 className="text-2xl font-black text-slate-900 text-left mb-0">{tr("Qur'an Report Cards")}</h1>
        <p className="text-sm text-slate-500 max-w-none text-left">{tr("One A4 page per student. Add a remark, then print or save as PDF.")}</p>
        <div className="mt-4 bg-white rounded-2xl border border-slate-100 shadow-sm p-4 flex flex-wrap items-end gap-4">
          <label className="block"><span className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">{tr("Class")}</span>
            <select value={classId} onChange={e => { setClassId(e.target.value); setStudentId(''); }} className="border border-slate-200 rounded-xl px-3 py-2 bg-white min-w-[10rem]">
              {(classesQ.data || []).map(c => <option key={c.id} value={c.id}>{`${c.name} ${c.arm || ''}`.trim()}</option>)}
            </select></label>
          <label className="block"><span className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">{tr("Period")}</span>
            <select value={termId} onChange={e => setTermId(e.target.value)} className="border border-slate-200 rounded-xl px-3 py-2 bg-white min-w-[10rem]">
              <option value="">{tr("Last 120 days")}</option>
              {(termsQ.data || []).map(t => <option key={t.id} value={t.id}>{t.name}{t.academicSession?.name ? ` (${t.academicSession.name})` : ''}</option>)}
            </select></label>
          <label className="block"><span className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">{tr("Student")}</span>
            <select value={studentId} onChange={e => setStudentId(e.target.value)} className="border border-slate-200 rounded-xl px-3 py-2 bg-white min-w-[12rem]">
              <option value="">{tr("All students ({n})", { n: cardsQ.data?.length || 0 })}</option>
              {(cardsQ.data || []).map(c => <option key={c.student.id} value={c.student.id}>{c.student.name}</option>)}
            </select></label>
          <button onClick={() => print()} disabled={!cards.length} className="ml-auto px-6 py-3 bg-emerald-600 text-white rounded-xl text-xs font-black uppercase tracking-widest hover:bg-emerald-700 disabled:opacity-40">{cards.length > 1 ? tr('Print {n} reports', { n: cards.length }) : tr('Print report')}</button>
        </div>
        {cardsQ.isLoading && <div className="mt-4 h-40 rounded-2xl bg-slate-100 animate-pulse" />}
        {cardsQ.isError && <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">{tr("The reports could not be loaded.")}</div>}
      </div>

      <div ref={printRef} className="space-y-6 print:space-y-0 overflow-x-auto">
        {cards.map((card, i) => (
          <ReportCardPage key={card.student.id} last={i === cards.length - 1} card={card} settings={settings} color={color}
            remark={remarks[card.student.id]} onRemark={v => setRemarks(r => ({ ...r, [card.student.id]: v }))}
            signatories={['Class teacher', 'Head of school']} />
        ))}
      </div>
    </div>
  );
};

export default QuranReportCard;
