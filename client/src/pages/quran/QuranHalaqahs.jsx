import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { toast } from '../../utils/toast';
import { FiVideo, FiClock, FiEdit2 } from 'react-icons/fi';
import { Link } from 'react-router-dom';
import { t } from '../../i18n';

const DAYS = [
  ['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']
];
const dayLabel = k => t((DAYS.find(d => d[0] === k) || [k, k])[1]);
const when = h => {
  const days = h.days.length ? h.days.map(dayLabel).join(', ') : t('No days set');
  const time = h.startTime ? ` · ${h.startTime}${h.endTime ? ` to ${h.endTime}` : ''}` : '';
  return days + time;
};

function EditForm({ h, onDone }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ level: h.level || '', days: h.days, startTime: h.startTime || '', endTime: h.endTime || '', meetingUrl: h.meetingUrl || '', notes: h.notes || '' });
  const [saving, setSaving] = useState(false);
  const field = 'w-full border border-lapis-200 bg-white px-3 py-2 text-slate-800 focus:outline-none focus:border-lapis-600';
  const toggle = k => setF(x => ({ ...x, days: x.days.includes(k) ? x.days.filter(d => d !== k) : [...x.days, k] }));
  const submit = async e => {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await api.put(`/api/quran-tracker/halaqahs/${h.classId}`, f);
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast.error(d.error || 'Could not save'); return; }
      toast.success('Halaqah details saved');
      qc.invalidateQueries({ queryKey: ['quran-halaqahs'] });
      onDone();
    } catch { toast.error('Connection problem. Try again.'); } finally { setSaving(false); }
  };
  return (
    <form onSubmit={submit} className="mt-4 pt-4 border-t border-lapis-100 space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block text-sm font-semibold text-lapis-800">{t("Level")}<input className={`${field} mt-1`} maxLength={40} value={f.level} onChange={e => setF({ ...f, level: e.target.value })} placeholder={t("e.g. Hifz, Nazirah, Tajweed")} />
        </label>
        <label className="block text-sm font-semibold text-lapis-800">{t("Starts")}<input type="time" className={`${field} mt-1`} value={f.startTime} onChange={e => setF({ ...f, startTime: e.target.value })} />
        </label>
        <label className="block text-sm font-semibold text-lapis-800">{t("Ends")}<input type="time" className={`${field} mt-1`} value={f.endTime} onChange={e => setF({ ...f, endTime: e.target.value })} />
        </label>
      </div>
      <div>
        <p className="m-0 max-w-none text-left text-sm font-semibold text-lapis-800">{t("Class days")}</p>
        <div className="mt-1 flex flex-wrap gap-2">
          {DAYS.map(([k, l]) => (
            <button key={k} type="button" aria-pressed={f.days.includes(k)} onClick={() => toggle(k)}
              className={`px-3 py-1.5 text-sm font-bold border ${f.days.includes(k) ? 'bg-lapis-700 text-white border-lapis-700' : 'bg-white text-lapis-700 border-lapis-200'}`}>{t(l)}</button>
          ))}
        </div>
      </div>
      <label className="block text-sm font-semibold text-lapis-800">{t("Online class link (optional)")}<input className={`${field} mt-1`} maxLength={300} value={f.meetingUrl} onChange={e => setF({ ...f, meetingUrl: e.target.value })} placeholder={t("https://meet.google.com/… or https://zoom.us/j/…")} />
        <span className="block mt-1 text-xs font-normal text-slate-500">{t("Create the meeting in Google Meet, Zoom or Jitsi and paste its link. Parents and students of this halaqah can open it from here. Do not use a link that asks for a password in the address.")}</span>
      </label>
      <label className="block text-sm font-semibold text-lapis-800">{t("Note for parents (optional)")}<input className={`${field} mt-1`} maxLength={300} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} placeholder={t("e.g. Join five minutes early with your mushaf")} />
      </label>
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="px-5 py-2 bg-lapis-700 text-white text-sm font-bold hover:bg-lapis-800 disabled:opacity-50">{saving ? t("Saving…") : t("Save")}</button>
        <button type="button" onClick={onDone} className="px-5 py-2 border border-lapis-300 text-lapis-700 text-sm font-bold hover:bg-lapis-50">{t("Cancel")}</button>
      </div>
    </form>
  );
}

// Each halaqah's teacher, level, class times and online class link.
const QuranHalaqahs = () => {
  const [editing, setEditing] = useState(null);
  const q = useQuery({
    queryKey: ['quran-halaqahs'],
    queryFn: async () => { const r = await api.get('/api/quran-tracker/halaqahs'); if (!r.ok) throw new Error('x'); return r.json(); }
  });
  const list = q.data || [];
  const liveQ = useQuery({ queryKey: ['quranLiveConfig'], retry: false, staleTime: 5 * 60 * 1000, queryFn: async () => { const r = await api.get('/api/quran-tracker/live/config'); if (!r.ok) throw new Error('x'); return r.json(); } });
  const liveOn = !!liveQ.data?.enabled;
  return (
    <div className="space-y-5">
      <header>
        <p className="max-w-none text-left m-0 text-[11px] font-bold uppercase tracking-[.2em] text-gold-600">{t("Classes")}</p>
        <h1 className="m-0 text-left font-heading text-3xl sm:text-4xl text-lapis-800 font-medium leading-tight">{t("Halaqahs")}</h1>
      </header>

      {q.isLoading && <div className="h-40 animate-pulse bg-white" />}
      {q.isError && <p className="m-0 max-w-none text-left text-rose-700">{t("Could not load halaqahs. Try again.")}</p>}
      {q.isSuccess && list.length === 0 && <div className="bg-white border-t-2 border-lapis-700 p-6 text-slate-600">{t("No halaqah is linked to you yet.")}</div>}

      <ul className="list-none m-0 p-0 grid gap-4 md:grid-cols-2">
        {list.map(h => (
          <li key={h.classId} className={`bg-white shadow-sm p-5 border-t-2 ${h.today ? 'border-gold-400' : 'border-lapis-700'}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="m-0 text-left font-heading text-2xl text-lapis-800 font-medium leading-tight">{h.name}</h2>
                <p className="m-0 mt-1 max-w-none text-left text-sm text-slate-600">{h.teacher ? `Teacher: ${h.teacher}` : t("No teacher assigned yet")}{h.level ? ` · ${h.level}` : ''}</p>
              </div>
              {h.today && <span className="px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider bg-gold-100 text-gold-700">{t("Today")}</span>}
            </div>
            <p className="m-0 mt-3 max-w-none text-left text-sm text-slate-700 inline-flex items-center gap-2"><FiClock className="w-4 h-4 text-lapis-600" />{when(h)}</p>
            {h.notes && <p className="m-0 mt-2 max-w-none text-left text-sm text-slate-600">{h.notes}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {liveOn && <Link to={`/dashboard/quran-live/${h.classId}`} className="px-5 py-2 bg-lapis-700 text-white text-sm font-bold hover:bg-lapis-800 inline-flex items-center gap-2"><FiVideo className="w-4 h-4" />{" "}{t("Join live class")}</Link>}
              {h.meetingUrl
                ? <a href={h.meetingUrl} target="_blank" rel="noopener noreferrer" className="px-5 py-2 bg-gold-400 text-lapis-900 text-sm font-bold hover:bg-gold-300 inline-flex items-center gap-2"><FiVideo className="w-4 h-4" />{" "}{t("Join online class")}</a>
                : (!liveOn && <span className="text-sm text-slate-500">{t("No online class link yet")}</span>)}
              {h.canEdit && editing !== h.classId && (
                <button type="button" onClick={() => setEditing(h.classId)} className="px-4 py-2 border border-lapis-300 text-lapis-700 text-sm font-bold hover:bg-lapis-50 inline-flex items-center gap-2"><FiEdit2 className="w-4 h-4" />{" "}{t("Edit")}</button>
              )}
            </div>
            {editing === h.classId && <EditForm h={h} onDone={() => setEditing(null)} />}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default QuranHalaqahs;
