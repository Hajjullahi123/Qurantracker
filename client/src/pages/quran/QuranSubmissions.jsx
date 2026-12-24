import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { toast } from '../../utils/toast';
import { useAuth } from '../../context/AuthContext';
import SurahPicker from '../../components/quran/SurahPicker';
import AudioCapture from '../../components/quran/AudioCapture';
import { surahInfo } from '../../utils/quranData';
import RecitationPlayer from '../../components/quran/RecitationPlayer';
import { t as tr, dateLocale } from '../../i18n';

const RATING_ON = { Poor: 'bg-rose-600 text-white border-rose-600', Fair: 'bg-amber-500 text-white border-amber-500', Good: 'bg-lapis-600 text-white border-lapis-600', Excellent: 'bg-emerald-600 text-white border-emerald-600' };
const field = 'w-full border border-lapis-200 bg-white px-3 py-2 text-slate-800 focus:outline-none focus:border-lapis-600';
const fmt = d => new Date(d).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });
const getJson = async url => { const r = await api.get(url); if (!r.ok) throw new Error('x'); return r.json(); };
const lesson = s => {
  const info = s.surahNumber ? surahInfo(s.surahNumber) : null;
  if (!info) return 'Recitation';
  const a = s.ayahStart ? ` ${s.ayahStart}${s.ayahEnd && s.ayahEnd !== s.ayahStart ? `–${s.ayahEnd}` : ''}` : '';
  return `${info.en}${a}`;
};

function Feedback({ s, tags }) {
  if (s.status !== 'reviewed') return <p className="m-0 mt-2 max-w-none text-left text-sm text-slate-500">{tr("Waiting for the teacher.")}</p>;
  return (
    <div className="mt-3 bg-paper border-l-4 border-gold-400 p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {s.rating && <span className={`px-2 py-0.5 text-xs font-bold border ${RATING_ON[s.rating]}`}>{tr(s.rating)}</span>}
        {s.tajweedTags.map(t => <span key={t} className="px-2 py-0.5 text-xs font-bold bg-lapis-50 text-lapis-700">{tr(tags[t] || t)}</span>)}
      </div>
      {s.feedbackText && <p className="m-0 max-w-none text-left text-sm text-slate-800 whitespace-pre-line">{s.feedbackText}</p>}
      {s.feedbackAudioUrl && <RecitationPlayer url={s.feedbackAudioUrl} />}
    </div>
  );
}

function SendForm({ studentId, onSent, enabled }) {
  const [pick, setPick] = useState({ surahNumber: '', ayahStart: '', ayahEnd: '' });
  const [file, setFile] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async e => {
    e.preventDefault();
    if (!file) { toast.error('Record or choose a recitation first'); return; }
    const fd = new FormData();
    fd.append('studentId', studentId);
    if (pick.surahNumber) fd.append('surahNumber', pick.surahNumber);
    if (pick.ayahStart) fd.append('ayahStart', pick.ayahStart);
    if (pick.ayahEnd) fd.append('ayahEnd', pick.ayahEnd);
    if (note.trim()) fd.append('note', note.trim());
    fd.append('audio', file);
    setBusy(true);
    try {
      const r = await api.post('/api/quran-tracker/submissions', fd);
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast.error(d.error || 'Could not send the recitation'); return; }
      toast.success('Recitation sent to the teacher');
      setFile(null); setNote(''); setPick({ surahNumber: '', ayahStart: '', ayahEnd: '' }); onSent();
    } catch { toast.error('Connection problem. Try again.'); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="bg-white border-t-2 border-gold-400 shadow-sm p-5 space-y-4">
      <h2 className="m-0 text-left font-heading text-xl text-lapis-800 font-medium">{tr("Send a recitation")}</h2>
      {!enabled && <p className="m-0 max-w-none text-left text-sm text-rose-700">{tr("Audio storage is not set up yet. Ask the school administrator.")}</p>}
      <div><p className="m-0 mb-1 max-w-none text-left text-sm font-semibold text-lapis-800">{tr("What did you recite? (optional)")}</p><SurahPicker value={pick} onChange={setPick} /></div>
      <AudioCapture value={file} onChange={setFile} />
      <label className="block text-sm font-semibold text-lapis-800">{tr("Note for the teacher (optional)")}<input className={`${field} mt-1`} maxLength={300} value={note} onChange={e => setNote(e.target.value)} />
      </label>
      <button type="submit" disabled={busy || !enabled} className="px-6 py-2 bg-gold-400 text-lapis-900 text-sm font-bold hover:bg-gold-300 disabled:opacity-50">{busy ? tr("Sending…") : tr("Send to the teacher")}</button>
    </form>
  );
}

function Family() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const isParent = user?.role === 'parent';
  const wardsQ = useQuery({ queryKey: ['quran-sub-wards'], enabled: isParent, queryFn: () => getJson('/api/parents/my-wards') });
  const kids = isParent ? (wardsQ.data || []).map(w => ({ id: w.id, name: `${w.user?.firstName || ''} ${w.user?.lastName || ''}`.trim() })) : (user?.student?.id ? [{ id: user.student.id, name: `${user.firstName} ${user.lastName}` }] : []);
  const [pick, setPick] = useState(null);
  const id = pick || kids[0]?.id;
  const cfgQ = useQuery({ queryKey: ['quran-sub-config'], queryFn: () => getJson('/api/quran-tracker/submissions/config') });
  const listQ = useQuery({ queryKey: ['quran-sub-family', id], enabled: !!id, queryFn: () => getJson(`/api/quran-tracker/submissions/student/${id}`) });
  const tags = cfgQ.data?.tags || {};
  const remove = async s => {
    if (!window.confirm('Take back this recitation?')) return;
    const r = await api.delete(`/api/quran-tracker/submissions/${s.id}`);
    if (r.ok) { toast.success('Removed'); listQ.refetch(); } else toast.error('Could not remove it');
  };
  return (
    <div className="space-y-5">
      <header>
        <p className="max-w-none text-left m-0 text-[11px] font-bold uppercase tracking-[.2em] text-gold-600">{tr("Recitation")}</p>
        <h1 className="m-0 text-left font-heading text-3xl sm:text-4xl text-lapis-800 font-medium leading-tight">{tr("Recite to your teacher")}</h1>
      </header>
      {kids.length > 1 && (
        <div role="tablist" className="flex flex-wrap gap-2">
          {kids.map(k => <button key={k.id} role="tab" aria-selected={k.id === id} onClick={() => setPick(k.id)} className={`px-4 py-2 text-sm font-semibold border ${k.id === id ? 'bg-lapis-700 text-white border-lapis-700' : 'bg-white text-lapis-700 border-lapis-200'}`}>{k.name}</button>)}
        </div>
      )}
      {!id && !wardsQ.isLoading && <div className="bg-white border-t-2 border-lapis-700 p-6 text-slate-600">{tr("No student is linked to this account.")}</div>}
      {id && <SendForm studentId={id} enabled={cfgQ.data ? cfgQ.data.audioStorage : true} onSent={() => qc.invalidateQueries({ queryKey: ['quran-sub-family', id] })} />}
      {listQ.isLoading && <div className="h-24 animate-pulse bg-white" />}
      <ul className="list-none m-0 p-0 space-y-3">
        {(listQ.data || []).map(s => (
          <li key={s.id} className="bg-white shadow-sm p-4 border-l-4 border-lapis-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-heading text-lg text-lapis-800">{lesson(s)}</span>
              <span className="text-xs text-slate-500">{fmt(s.createdAt)}{s.status === 'pending' ? tr(" · waiting") : ''}</span>
            </div>
            {s.note && <p className="m-0 max-w-none text-left text-sm text-slate-600">{s.note}</p>}
            <RecitationPlayer url={s.audioUrl} className="w-full h-9 mt-2" />
            <Feedback s={s} tags={tags} />
            {s.status === 'pending' && <button type="button" onClick={() => remove(s)} className="mt-2 text-xs font-bold text-rose-700 underline">{tr("Take back")}</button>}
          </li>
        ))}
        {listQ.isSuccess && listQ.data.length === 0 && <li className="bg-white border-t-2 border-lapis-700 p-5 text-slate-600">{tr("No recitations sent yet.")}</li>}
      </ul>
    </div>
  );
}

function ReviewForm({ s, cfg, onDone }) {
  const [rating, setRating] = useState(s.rating || '');
  const [tags, setTags] = useState(s.tajweedTags || []);
  const [text, setText] = useState(s.feedbackText || '');
  const [voice, setVoice] = useState(null);
  const [busy, setBusy] = useState(false);
  const toggle = k => setTags(t => (t.includes(k) ? t.filter(x => x !== k) : [...t, k]));
  const send = async e => {
    e.preventDefault();
    if (!rating && !tags.length && !text.trim() && !voice && !s.feedbackAudioUrl) { toast.error('Add a rating, a note, a message or a voice note'); return; }
    setBusy(true);
    try {
      if (voice) {
        const fd = new FormData(); fd.append('audio', voice);
        const r = await api.post(`/api/quran-tracker/submissions/${s.id}/feedback-audio`, fd);
        if (!r.ok) { const d = await r.json().catch(() => ({})); toast.error(d.error || 'Could not save the voice note'); return; }
      }
      if (rating || tags.length || text.trim()) {
        const r = await api.put(`/api/quran-tracker/submissions/${s.id}/review`, { rating, tajweedTags: tags, feedbackText: text });
        if (!r.ok) { const d = await r.json().catch(() => ({})); toast.error(d.error || 'Could not save the feedback'); return; }
      }
      toast.success('Feedback sent'); onDone();
    } catch { toast.error('Connection problem. Try again.'); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={send} className="mt-3 pt-3 border-t border-lapis-100 space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label={tr("Rating")}>
        {(cfg.ratings || []).map(r => <button key={r} type="button" aria-pressed={rating === r} onClick={() => setRating(rating === r ? '' : r)} className={`px-3 py-1.5 text-sm font-bold border ${rating === r ? RATING_ON[r] : 'bg-white text-lapis-700 border-lapis-200'}`}>{tr(r)}</button>)}
      </div>
      <div>
        <p className="m-0 mb-1 max-w-none text-left text-sm font-semibold text-lapis-800">{tr("Tajweed to work on")}</p>
        <div className="flex flex-wrap gap-2">
          {Object.entries(cfg.tags || {}).map(([k, l]) => <button key={k} type="button" aria-pressed={tags.includes(k)} onClick={() => toggle(k)} className={`px-2.5 py-1 text-xs font-bold border ${tags.includes(k) ? 'bg-lapis-700 text-white border-lapis-700' : 'bg-white text-lapis-700 border-lapis-200'}`}>{tr(l)}</button>)}
        </div>
      </div>
      <label className="block text-sm font-semibold text-lapis-800">{tr("Message")}<textarea className={`${field} mt-1 min-h-[80px]`} maxLength={1000} value={text} onChange={e => setText(e.target.value)} />
      </label>
      <div><p className="m-0 mb-1 max-w-none text-left text-sm font-semibold text-lapis-800">{tr("Voice note (optional)")}</p><AudioCapture value={voice} onChange={setVoice} /></div>
      <button type="submit" disabled={busy} className="px-5 py-2 bg-lapis-700 text-white text-sm font-bold hover:bg-lapis-800 disabled:opacity-50">{busy ? tr("Sending…") : tr("Send feedback")}</button>
    </form>
  );
}

function Teacher() {
  const qc = useQueryClient();
  const [classId, setClassId] = useState('');
  const [status, setStatus] = useState('pending');
  const [open, setOpen] = useState(null);
  const classesQ = useQuery({ queryKey: ['quran-sub-classes'], queryFn: () => getJson('/api/quran-tracker/my-classes') });
  const cfgQ = useQuery({ queryKey: ['quran-sub-config'], queryFn: () => getJson('/api/quran-tracker/submissions/config') });
  const classes = classesQ.data || [];
  const cid = classId || (classes[0] ? String(classes[0].id) : '');
  const listQ = useQuery({ queryKey: ['quran-sub-queue', cid, status], enabled: !!cid, queryFn: () => getJson(`/api/quran-tracker/submissions?classId=${cid}&status=${status}`) });
  const done = () => { setOpen(null); qc.invalidateQueries({ queryKey: ['quran-sub-queue'] }); };
  const cfg = cfgQ.data || { tags: {}, ratings: [] };
  return (
    <div className="space-y-5">
      <header>
        <p className="max-w-none text-left m-0 text-[11px] font-bold uppercase tracking-[.2em] text-gold-600">{tr("Recitation")}</p>
        <h1 className="m-0 text-left font-heading text-3xl sm:text-4xl text-lapis-800 font-medium leading-tight">{tr("Recitations to review")}</h1>
      </header>
      <div className="bg-white shadow-sm p-4 flex flex-wrap items-end gap-4">
        <label className="block text-sm font-semibold text-lapis-800">{tr("Halaqah")}<select className={`${field} mt-1 min-w-[10rem]`} value={cid} onChange={e => { setClassId(e.target.value); setOpen(null); }}>
            {classes.map(c => <option key={c.id} value={c.id}>{`${c.name} ${c.arm || ''}`.trim()}</option>)}
          </select>
        </label>
        <div role="tablist" className="flex gap-2">
          {[['pending', 'Waiting'], ['reviewed', 'Answered']].map(([k, l]) => <button key={k} role="tab" aria-selected={status === k} onClick={() => { setStatus(k); setOpen(null); }} className={`px-4 py-2 text-sm font-semibold border ${status === k ? 'bg-lapis-700 text-white border-lapis-700' : 'bg-white text-lapis-700 border-lapis-200'}`}>{l}</button>)}
        </div>
      </div>
      {classesQ.isSuccess && classes.length === 0 && <div className="bg-white border-t-2 border-lapis-700 p-6 text-slate-600">{tr("No halaqah is linked to you yet.")}</div>}
      {listQ.isLoading && <div className="h-24 animate-pulse bg-white" />}
      <ul className="list-none m-0 p-0 space-y-3">
        {(listQ.data || []).map(s => (
          <li key={s.id} className="bg-white shadow-sm p-4 border-l-4 border-gold-400">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-heading text-lg text-lapis-800">{s.student} <span className="text-slate-500 text-base">· {lesson(s)}</span></span>
              <span className="text-xs text-slate-500">{fmt(s.createdAt)}</span>
            </div>
            {s.note && <p className="m-0 max-w-none text-left text-sm text-slate-600">{s.note}</p>}
            <RecitationPlayer url={s.audioUrl} className="w-full h-9 mt-2" />
            {s.status === 'reviewed' && <Feedback s={s} tags={cfg.tags} />}
            <button type="button" onClick={() => setOpen(open === s.id ? null : s.id)} className="mt-3 px-4 py-1.5 bg-lapis-700 text-white text-xs font-bold">{open === s.id ? tr("Close") : s.status === 'reviewed' ? tr("Edit feedback") : tr("Give feedback")}</button>
            {open === s.id && <ReviewForm s={s} cfg={cfg} onDone={done} />}
          </li>
        ))}
        {listQ.isSuccess && listQ.data.length === 0 && <li className="bg-white border-t-2 border-lapis-700 p-5 text-slate-600">{status === 'pending' ? tr("Nothing is waiting for you.") : tr("No answered recitations yet.")}</li>}
      </ul>
    </div>
  );
}

const QuranSubmissions = () => {
  const { user } = useAuth();
  return ['admin', 'teacher'].includes(user?.role) ? <Teacher /> : <Family />;
};

export default QuranSubmissions;
