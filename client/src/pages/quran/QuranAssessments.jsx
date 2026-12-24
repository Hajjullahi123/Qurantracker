import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { toast } from '../../utils/toast';
import { SURAHS } from '../../utils/quranData';
import { KIND_LABEL } from '../../components/quran/QuranAchievements';
import { formatDateVerbose } from '../../utils/formatters';
import { t as tr } from '../../i18n';

const RUBRIC = [['makharij', 'Makharij (articulation)'], ['madd', 'Madd (prolongation)'], ['ghunnah', 'Ghunnah (nasalisation)'], ['waqf', 'Waqf and ibtida (stops)'], ['fluency', 'Fluency']];
const CERT_KINDS = [['juz', 'Juz completed'], ['surah', 'Surah memorised'], ['khatm', "Full Qur'an (Khatm)"], ['excellence', 'Excellence award']];
const today = () => new Date().toISOString().slice(0, 10);
const blankForm = () => ({ kind: 'juz_exam', date: today(), juz: '', surahNumber: '', score: '', maxScore: '100', rubric: { makharij: 3, madd: 3, ghunnah: 3, waqf: 3, fluency: 3 }, remarks: '' });
const inputCls = 'w-full border border-slate-200 rounded-xl px-3 py-2 bg-white';
const label = t => <span className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">{t}</span>;

const Modal = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
    <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-6 max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-black text-slate-900 text-left mb-0">{title}</h2>
        <button onClick={onClose} className="text-slate-400 hover:text-slate-700 text-xl leading-none" aria-label={tr("Close")}>×</button>
      </div>
      {children}
    </div>
  </div>
);

const QuranAssessments = () => {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [classId, setClassId] = useState('');
  const [open, setOpen] = useState(null);        // student id whose history is expanded
  const [addFor, setAddFor] = useState(null);    // student object
  const [certFor, setCertFor] = useState(null);
  const [form, setForm] = useState(blankForm());
  const [cert, setCert] = useState({ kind: 'juz', juz: '', surahNumber: '', title: '', detail: '' });
  const [busy, setBusy] = useState(false);

  const classesQ = useQuery({ queryKey: ['quranMyClasses'], retry: false, queryFn: async () => { const r = await api.get('/api/quran-tracker/my-classes'); if (!r.ok) throw new Error('x'); return r.json(); } });
  useEffect(() => { if (!classId && classesQ.data?.length) setClassId(String(classesQ.data[0].id)); }, [classesQ.data, classId]);
  const listQ = useQuery({ queryKey: ['quranAssessClass', classId], enabled: !!classId, retry: false, queryFn: async () => { const r = await api.get(`/api/quran-tracker/assessments/class/${classId}`); if (!r.ok) throw new Error('x'); return r.json(); } });
  const histQ = useQuery({ queryKey: ['quran', 'assessments/student', open], enabled: !!open, retry: false, queryFn: async () => { const r = await api.get(`/api/quran-tracker/assessments/student/${open}`); if (!r.ok) throw new Error('x'); return r.json(); } });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['quranAssessClass'] }); qc.invalidateQueries({ queryKey: ['quran'] }); qc.invalidateQueries({ queryKey: ['quranReport'] }); };

  const setKind = kind => setForm(f => ({ ...f, kind, maxScore: kind === 'surah_test' ? '10' : '100', score: '' }));

  const saveAssessment = async e => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { studentId: addFor.id, kind: form.kind, date: form.date, remarks: form.remarks };
      if (form.kind === 'juz_exam') body.juz = form.juz;
      if (form.kind === 'surah_test') body.surahNumber = form.surahNumber;
      if (form.kind === 'tajweed') body.rubric = form.rubric; else { body.score = form.score; body.maxScore = form.maxScore; }
      const r = await api.post('/api/quran-tracker/assessments', body);
      if (r.ok) { toast.success('Assessment saved'); setAddFor(null); setForm(blankForm()); refresh(); }
      else if (r.status !== 403) { const err = await r.json().catch(() => ({})); toast.error(err.error || 'Could not save the assessment'); }
    } finally { setBusy(false); }
  };

  const removeAssessment = async id => {
    if (!window.confirm('Delete this assessment?')) return;
    const r = await api.delete(`/api/quran-tracker/assessments/${id}`);
    if (r.ok) { toast.success('Deleted'); refresh(); } else if (r.status !== 403) toast.error('Could not delete');
  };

  const issueCertificate = async e => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.post('/api/quran-tracker/certificates', { studentId: certFor.id, ...cert });
      const data = await r.json().catch(() => ({}));
      if (r.ok) { toast.success(`Certificate ${data.serial} issued`); setCertFor(null); nav(`/dashboard/quran-certificate/${data.id}`); }
      else if (r.status === 409 && data.id) { toast.error(data.error); setCertFor(null); nav(`/dashboard/quran-certificate/${data.id}`); }
      else if (r.status !== 403) toast.error(data.error || 'Could not issue the certificate');
    } finally { setBusy(false); }
  };

  const students = listQ.data || [];
  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-black text-slate-900 text-left mb-0">{tr("Assessments and Certificates")}</h1>
          <p className="text-sm text-slate-500 max-w-none text-left">{tr("Record juz exams, surah tests, tajweed scoring and term exams, then issue certificates.")}</p>
        </div>
        <Link to={`/dashboard/quran-report${classId ? `?classId=${classId}` : ''}`} className="px-4 py-2.5 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-black uppercase tracking-widest hover:border-slate-300">{tr("Report cards")}</Link>
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
        <label className="block max-w-xs">{label('Class')}
          <select value={classId} onChange={e => { setClassId(e.target.value); setOpen(null); }} className={inputCls}>
            {(classesQ.data || []).map(c => <option key={c.id} value={c.id}>{`${c.name} ${c.arm || ''}`.trim()}</option>)}
          </select>
        </label>
      </div>

      {listQ.isLoading && classId && <div className="h-40 rounded-2xl bg-slate-100 animate-pulse" />}
      {listQ.isError && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">{tr("The list could not be loaded.")}</div>}
      {classesQ.data?.length === 0 && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500"><p className="max-w-none text-center">{tr("No classes are linked to you in the Qur'an tracker yet.")}</p></div>}

      <div className="space-y-3">
        {students.map(s => (
          <div key={s.id} className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <button onClick={() => setOpen(open === s.id ? null : s.id)} className="text-left min-w-0">
                <div className="font-black text-slate-900">{s.name}</div>
                <div className="text-xs text-slate-500">
                  {s.count === 1 ? tr('1 assessment') : tr('{n} assessments', { n: s.count })}{s.average != null ? ` · ${tr('average')} ${s.average}%` : ''}
                  {s.latest ? ` · latest: ${KIND_LABEL[s.latest.kind]}${s.latest.percent != null ? ` ${s.latest.percent}%` : ''}` : ''}
                </div>
                {s.juzPassed.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{s.juzPassed.map(j => <span key={j} className="text-[10px] font-black bg-emerald-100 text-emerald-700 rounded-full px-2 py-0.5">{tr("Juz")}{" "}{j} ✓</span>)}</div>}
              </button>
              <div className="flex gap-2">
                <button onClick={() => { setForm(blankForm()); setAddFor(s); }} className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-[11px] font-black uppercase tracking-widest hover:bg-emerald-700">{tr("Add assessment")}</button>
                <button onClick={() => { setCert({ kind: 'juz', juz: s.juzPassed[0] || '', surahNumber: '', title: '', detail: '' }); setCertFor(s); }} className="px-3 py-2 rounded-xl bg-white border border-emerald-200 text-emerald-700 text-[11px] font-black uppercase tracking-widest hover:bg-emerald-50">{tr("Certificate")}</button>
              </div>
            </div>
            {open === s.id && (
              <div className="mt-3 border-t border-slate-50 pt-3">
                {histQ.isLoading ? <div className="h-10 bg-slate-100 rounded animate-pulse" /> : (histQ.data || []).length === 0 ? <p className="text-sm text-slate-500 max-w-none text-left">{tr("Nothing recorded yet.")}</p> : (
                  <ul className="divide-y divide-slate-50 text-sm">
                    {histQ.data.map(a => (
                      <li key={a.id} className="py-2 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-800 text-left">{KIND_LABEL[a.kind]}{a.juz ? ` · Juz ${a.juz}` : ''}{a.surah ? ` · ${a.surah}` : ''}</div>
                          <div className="text-xs text-slate-400 text-left">{formatDateVerbose(a.date)}{a.remarks ? ` · ${a.remarks}` : ''}</div>
                        </div>
                        <div className="flex items-center gap-3 whitespace-nowrap">
                          {a.percent != null && <span className="font-black">{a.score}/{a.maxScore} <span className="text-slate-400">({a.percent}%)</span></span>}
                          {a.passed != null && <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${a.passed ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>{a.passed ? tr("Passed") : tr("Not yet")}</span>}
                          <button onClick={() => removeAssessment(a.id)} className="text-xs text-rose-600 font-bold hover:underline">{tr("Delete")}</button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {addFor && (
        <Modal title={`Assessment: ${addFor.name}`} onClose={() => setAddFor(null)}>
          <form onSubmit={saveAssessment} className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(KIND_LABEL).map(([k, l]) => (
                <button type="button" key={k} onClick={() => setKind(k)} className={`py-2 rounded-xl text-xs font-bold border ${form.kind === k ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-500 border-slate-200'}`}>{l}</button>
              ))}
            </div>
            <label className="block">{label('Date')}<input type="date" required max={today()} value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className={inputCls} /></label>
            {form.kind === 'juz_exam' && <label className="block">{label('Juz examined')}<select required value={form.juz} onChange={e => setForm({ ...form, juz: e.target.value })} className={inputCls}><option value="">{tr("Choose…")}</option>{Array.from({ length: 30 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{tr("Juz")}{" "}{n}</option>)}</select></label>}
            {form.kind === 'surah_test' && <label className="block">{label('Surah tested')}<select required value={form.surahNumber} onChange={e => setForm({ ...form, surahNumber: e.target.value })} className={inputCls}><option value="">{tr("Choose…")}</option>{SURAHS.map(s => <option key={s.n} value={s.n}>{s.n}. {s.en} · {s.ar}</option>)}</select></label>}
            {form.kind === 'tajweed' ? (
              <div className="space-y-2">
                {RUBRIC.map(([k, l]) => (
                  <div key={k} className="flex items-center justify-between gap-3">
                    <span className="text-sm text-slate-700">{l}</span>
                    <div className="flex gap-1">{[0, 1, 2, 3, 4, 5].map(n => (
                      <button type="button" key={n} onClick={() => setForm({ ...form, rubric: { ...form.rubric, [k]: n } })} className={`w-8 h-8 rounded-lg text-xs font-black border ${form.rubric[k] === n ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-500 border-slate-200'}`}>{n}</button>
                    ))}</div>
                  </div>
                ))}
                <div className="text-xs text-slate-500 text-right">{tr("Total")}{" "}{Object.values(form.rubric).reduce((a, b) => a + b, 0)} / 25</div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <label className="block">{label('Score')}<input type="number" required min="0" step="0.5" value={form.score} onChange={e => setForm({ ...form, score: e.target.value })} className={inputCls} /></label>
                <label className="block">{label('Out of')}<input type="number" required min="1" step="0.5" value={form.maxScore} onChange={e => setForm({ ...form, maxScore: e.target.value })} className={inputCls} /></label>
              </div>
            )}
            <label className="block">{label('Remarks (optional)')}<textarea rows={2} maxLength={1000} value={form.remarks} onChange={e => setForm({ ...form, remarks: e.target.value })} className={inputCls} /></label>
            <div className="text-xs text-slate-500">{tr("A score of 50% or more is marked as passed.")}</div>
            <button disabled={busy} className="w-full py-3 bg-emerald-600 text-white rounded-xl text-xs font-black uppercase tracking-widest hover:bg-emerald-700 disabled:opacity-50">{busy ? tr("Saving…") : tr("Save assessment")}</button>
          </form>
        </Modal>
      )}

      {certFor && (
        <Modal title={`Certificate: ${certFor.name}`} onClose={() => setCertFor(null)}>
          <form onSubmit={issueCertificate} className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {CERT_KINDS.map(([k, l]) => (
                <button type="button" key={k} onClick={() => setCert({ ...cert, kind: k })} className={`py-2 rounded-xl text-xs font-bold border ${cert.kind === k ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-500 border-slate-200'}`}>{l}</button>
              ))}
            </div>
            {cert.kind === 'juz' && <label className="block">{label('Juz')}<select required value={cert.juz} onChange={e => setCert({ ...cert, juz: e.target.value })} className={inputCls}><option value="">{tr("Choose…")}</option>{Array.from({ length: 30 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{tr("Juz")}{" "}{n}{certFor.juzPassed.includes(n) ? tr(" ✓ exam passed") : ''}</option>)}</select></label>}
            {cert.kind === 'surah' && <label className="block">{label('Surah')}<select required value={cert.surahNumber} onChange={e => setCert({ ...cert, surahNumber: e.target.value })} className={inputCls}><option value="">{tr("Choose…")}</option>{SURAHS.map(s => <option key={s.n} value={s.n}>{s.n}. {s.en}</option>)}</select></label>}
            {cert.kind === 'excellence' && <label className="block">{label('Title')}<input required maxLength={120} value={cert.title} onChange={e => setCert({ ...cert, title: e.target.value })} placeholder={tr("e.g. Excellence in Tajweed")} className={inputCls} /></label>}
            <label className="block">{label('Note (optional)')}<input maxLength={300} value={cert.detail} onChange={e => setCert({ ...cert, detail: e.target.value })} placeholder={tr("e.g. First Term 2026")} className={inputCls} /></label>
            <div className="text-xs text-slate-500">{tr("Each certificate gets its own number. The same certificate cannot be issued twice.")}</div>
            <button disabled={busy} className="w-full py-3 bg-emerald-600 text-white rounded-xl text-xs font-black uppercase tracking-widest hover:bg-emerald-700 disabled:opacity-50">{busy ? tr("Issuing…") : tr("Issue and open")}</button>
          </form>
        </Modal>
      )}
    </div>
  );
};

export default QuranAssessments;
