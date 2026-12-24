import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { toast } from '../../utils/toast';
import SurahPicker from '../../components/quran/SurahPicker';
import { formatDateVerbose } from '../../utils/formatters';
import { t as tr } from '../../i18n';

const KINDS = [['sabaq', 'New lesson'], ['sabqi', 'Recent revision'], ['manzil', 'Old revision'], ['tajweed', 'Tajweed'], ['other', 'Other']];
const KIND_LABEL = Object.fromEntries(KINDS);
const inDays = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const blank = () => ({ kind: 'sabaq', surahNumber: '', ayahStart: '', ayahEnd: '', juz: '', pages: '', instructions: '', dueDate: inDays(1), studentId: '' });
const inputCls = 'w-full border border-slate-200 rounded-xl px-3 py-2 bg-white';
const lbl = t => <span className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">{tr(t)}</span>;
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

const QuranHomework = () => {
  const qc = useQueryClient();
  const [classId, setClassId] = useState('');
  const [form, setForm] = useState(blank());
  const [busy, setBusy] = useState(false);

  const classesQ = useQuery({ queryKey: ['quranMyClasses'], retry: false, queryFn: async () => { const r = await api.get('/api/quran-tracker/my-classes'); if (!r.ok) throw new Error('x'); return r.json(); } });
  useEffect(() => { if (!classId && classesQ.data?.length) setClassId(String(classesQ.data[0].id)); }, [classesQ.data, classId]);
  const listQ = useQuery({ queryKey: ['quranHomeworkClass', classId], enabled: !!classId, retry: false, queryFn: async () => { const r = await api.get(`/api/quran-tracker/homework/class/${classId}`); if (!r.ok) throw new Error('x'); return r.json(); } });
  const studentsQ = useQuery({ queryKey: ['quranSheet', classId, 'names'], enabled: !!classId, retry: false, queryFn: async () => { const r = await api.get(`/api/quran-tracker/sheet/${classId}`); if (!r.ok) throw new Error('x'); return (await r.json()).students; } });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['quranHomeworkClass'] }); qc.invalidateQueries({ queryKey: ['quran'] }); };

  const save = async e => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.post('/api/quran-tracker/homework', { ...form, classId: Number(classId) });
      if (r.ok) { toast.success('Homework set'); setForm({ ...blank(), kind: form.kind }); refresh(); }
      else if (r.status !== 403) { const err = await r.json().catch(() => ({})); toast.error(err.error || 'Could not save the homework'); }
    } finally { setBusy(false); }
  };
  const setStatus = async (id, status) => {
    const r = await api.put(`/api/quran-tracker/homework/${id}`, { status });
    if (r.ok) refresh(); else if (r.status !== 403) toast.error('Could not update');
  };
  const remove = async id => {
    if (!window.confirm('Delete this homework?')) return;
    const r = await api.delete(`/api/quran-tracker/homework/${id}`);
    if (r.ok) { toast.success('Deleted'); refresh(); } else if (r.status !== 403) toast.error('Could not delete');
  };

  const items = listQ.data || [];
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-black text-slate-900 text-left mb-0">{tr("Qur'an Homework")}</h1>
        <p className="text-sm text-slate-500 max-w-none text-left">{tr("Set the next lesson or revision for a class or one student. Students and parents see it in their Qur'an page.")}</p>
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
        <label className="block max-w-xs">{lbl('Class')}
          <select value={classId} onChange={e => setClassId(e.target.value)} className={inputCls}>
            {(classesQ.data || []).map(c => <option key={c.id} value={c.id}>{`${c.name} ${c.arm || ''}`.trim()}</option>)}
          </select>
        </label>
      </div>
      {classesQ.data?.length === 0 && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500"><p className="max-w-none text-center">{tr("No classes are linked to you in the Qur'an tracker yet.")}</p></div>}

      {classId && (
        <form onSubmit={save} className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            {KINDS.map(([k, l]) => <button type="button" key={k} onClick={() => setForm({ ...form, kind: k })} className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${form.kind === k ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-500 border-slate-200'}`}>{tr(l)}</button>)}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>{lbl('Surah and ayahs')}<SurahPicker value={form} onChange={next => setForm({ ...form, ...next })} /></div>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="block">{lbl('Juz (optional)')}<input type="number" min="1" max="30" value={form.juz} onChange={e => setForm({ ...form, juz: e.target.value })} className={inputCls} /></label>
                <label className="block">{lbl('Pages (optional)')}<input type="number" min="0" step="0.25" value={form.pages} onChange={e => setForm({ ...form, pages: e.target.value })} className={inputCls} /></label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">{lbl('Due')}<input type="date" required value={form.dueDate} onChange={e => setForm({ ...form, dueDate: e.target.value })} className={inputCls} /></label>
                <label className="block">{lbl('For')}
                  <select value={form.studentId} onChange={e => setForm({ ...form, studentId: e.target.value })} className={inputCls}>
                    <option value="">{tr("Whole class")}</option>
                    {(studentsQ.data || []).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
              </div>
            </div>
          </div>
          <label className="block">{lbl('Note (optional)')}<input maxLength={500} value={form.instructions} onChange={e => setForm({ ...form, instructions: e.target.value })} placeholder={tr("e.g. Recite to a parent twice a day")} className={inputCls} /></label>
          <button disabled={busy} className="px-6 py-3 bg-emerald-600 text-white rounded-xl text-xs font-black uppercase tracking-widest hover:bg-emerald-700 disabled:opacity-50">{busy ? tr("Saving…") : tr("Set homework")}</button>
        </form>
      )}

      {listQ.isLoading && classId && <div className="h-24 rounded-2xl bg-slate-100 animate-pulse" />}
      <div className="space-y-2">
        {items.map(h => {
          const late = h.status === 'open' && new Date(h.dueDate).getTime() < startOfToday();
          return (
            <div key={h.id} className={`bg-white rounded-2xl border shadow-sm p-4 flex items-center justify-between gap-3 flex-wrap ${h.status === 'open' ? 'border-slate-100' : 'border-slate-100 opacity-60'}`}>
              <div className="min-w-0">
                <div className="font-black text-slate-900 text-left">{h.summary}</div>
                <div className="text-xs text-slate-500 text-left">{tr(KIND_LABEL[h.kind])} · {h.studentName ? tr('For {name}', { name: h.studentName }) : tr("Whole class")} · <span className={late ? 'text-rose-600 font-bold' : ''}>{tr("due")}{" "}{formatDateVerbose(h.dueDate)}</span>{h.status !== 'open' ? ` · ${h.status}` : ''}</div>
              </div>
              <div className="flex gap-3 text-xs font-bold">
                {h.status === 'open' ? <button onClick={() => setStatus(h.id, 'done')} className="text-emerald-700 hover:underline">{tr("Mark done")}</button> : <button onClick={() => setStatus(h.id, 'open')} className="text-slate-600 hover:underline">{tr("Reopen")}</button>}
                <button onClick={() => remove(h.id)} className="text-rose-600 hover:underline">{tr("Delete")}</button>
              </div>
            </div>
          );
        })}
        {listQ.data && items.length === 0 && <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500"><p className="max-w-none text-center">{tr("No homework set for this class yet.")}</p></div>}
      </div>
    </div>
  );
};

export default QuranHomework;
