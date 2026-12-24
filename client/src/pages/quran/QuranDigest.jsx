import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { toast } from '../../utils/toast';
import { formatDateVerbose } from '../../utils/formatters';
import { useAuth } from '../../context/AuthContext';
import { t } from '../../i18n';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hourLabel = h => `${((h + 11) % 12) + 1}:00 ${h < 12 ? 'am' : 'pm'}`;

// Office only: switch the automatic weekly update on, choose the day and hour, or send this week's now.
function AutoSchedule({ canEdit }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['quranDigestSchedule'], retry: false, queryFn: async () => { const r = await api.get('/api/quran-tracker/digest/schedule'); if (!r.ok) throw new Error('x'); return r.json(); } });
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (q.data) setForm({ enabled: q.data.enabled, weekday: q.data.weekday, hour: q.data.hour }); }, [q.data]);
  if (q.isError || !form) return null;
  const dirty = form.enabled !== q.data.enabled || form.weekday !== q.data.weekday || form.hour !== q.data.hour;
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.put('/api/quran-tracker/digest/schedule', form);
      if (r.ok) { toast.success(form.enabled ? 'Automatic weekly update saved' : 'Automatic weekly update is off'); qc.invalidateQueries({ queryKey: ['quranDigestSchedule'] }); }
      else { const e = await r.json().catch(() => ({})); toast.error(e.error || 'Could not save'); }
    } catch { toast.error('Could not save'); } finally { setBusy(false); }
  };
  const sendNow = async () => {
    if (!window.confirm('Send this week\'s update to every family now?')) return;
    setBusy(true);
    try {
      const r = await api.post('/api/quran-tracker/digest/run-now', {});
      if (r.ok) { const d = await r.json(); toast.success(d.created ? `Update stored for ${d.created} student${d.created === 1 ? '' : 's'}; ${d.pushed} parent${d.pushed === 1 ? '' : 's'} notified` : 'Nothing new to send today'); qc.invalidateQueries({ queryKey: ['quranDigestSchedule'] }); }
      else { const e = await r.json().catch(() => ({})); toast.error(e.error || 'Could not send'); }
    } catch { toast.error('Could not send'); } finally { setBusy(false); }
  };
  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 space-y-3">
      <div>
        <div className="font-black text-slate-900 text-left">{t("Automatic weekly update")}</div>
        <p className="text-xs text-slate-500 max-w-none text-left m-0">{t("Each week the app stores a summary for every student and sends the parent a notification. Parents read it under Weekly in the app. A halaqah with no entries that week is skipped. Times use")}{" "}{q.data.timezone}.</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex items-center gap-2 text-sm font-bold text-slate-700">
          <input type="checkbox" disabled={!canEdit} checked={form.enabled} onChange={e => setForm(f => ({ ...f, enabled: e.target.checked }))} className="w-4 h-4" />{" "}{t("Send automatically")}</label>
        <label className="block"><span className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">{t("Day")}</span>
          <select disabled={!canEdit} value={form.weekday} onChange={e => setForm(f => ({ ...f, weekday: Number(e.target.value) }))} className="border border-slate-200 rounded-xl px-3 py-2 bg-white">{DAYS.map((d, i) => <option key={d} value={i}>{t(d)}</option>)}</select></label>
        <label className="block"><span className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">{t("From")}</span>
          <select disabled={!canEdit} value={form.hour} onChange={e => setForm(f => ({ ...f, hour: Number(e.target.value) }))} className="border border-slate-200 rounded-xl px-3 py-2 bg-white">{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</select></label>
        {canEdit && <button onClick={save} disabled={busy || !dirty} className="px-4 py-2.5 bg-emerald-600 text-white rounded-xl text-xs font-black uppercase tracking-widest hover:bg-emerald-700 disabled:opacity-40">{t("Save")}</button>}
        {canEdit && <button onClick={sendNow} disabled={busy} className="px-4 py-2.5 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-black uppercase tracking-widest hover:border-slate-300 disabled:opacity-40">{t("Send this week's update now")}</button>}
      </div>
      {q.data.lastRunKey && <p className="text-xs text-slate-500 max-w-none text-left m-0">{t("Last sent:")}{" "}{formatDateVerbose(q.data.lastRunKey)}</p>}
    </div>
  );
}

// Weekly parent digest: one WhatsApp message per student, ready to send from the teacher's own phone or WhatsApp Web.
const QuranDigest = () => {
  const { user } = useAuth();
  const office = ['admin', 'principal', 'sub_admin'].includes(user?.role);
  const [classId, setClassId] = useState('');
  const [sent, setSent] = useState({});
  const [open, setOpen] = useState(null);
  const classesQ = useQuery({ queryKey: ['quranMyClasses'], retry: false, queryFn: async () => { const r = await api.get('/api/quran-tracker/my-classes'); if (!r.ok) throw new Error('x'); return r.json(); } });
  useEffect(() => { if (!classId && classesQ.data?.length) setClassId(String(classesQ.data[0].id)); }, [classesQ.data, classId]);
  const q = useQuery({ queryKey: ['quranDigest', classId], enabled: !!classId, retry: false, refetchOnWindowFocus: false, queryFn: async () => { const r = await api.get(`/api/quran-tracker/digest/class/${classId}`); if (!r.ok) throw new Error('x'); return r.json(); } });
  const students = q.data?.students || [];
  const reachable = students.filter(s => s.whatsappUrl).length;

  const copy = async s => {
    try { await navigator.clipboard.writeText(s.message); toast.success('Message copied'); } catch { toast.error('Could not copy. Select the text and copy it by hand.'); }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-black text-slate-900 text-left mb-0">{t("Weekly Parent Digest")}</h1>
        <p className="text-sm text-slate-500 max-w-none text-left">{t("A short Qur'an update for each family, covering the last 7 days")}{q.data ? ` (${formatDateVerbose(q.data.from)} to ${formatDateVerbose(q.data.to)})` : ''}{t(". Tap WhatsApp to open the message, then press send.")}</p>
      </div>
      {office && <AutoSchedule canEdit={user.role === 'admin'} />}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 flex flex-wrap items-end gap-4">
        <label className="block"><span className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">{t("Class")}</span>
          <select value={classId} onChange={e => { setClassId(e.target.value); setSent({}); }} className="border border-slate-200 rounded-xl px-3 py-2 bg-white min-w-[10rem]">
            {(classesQ.data || []).map(c => <option key={c.id} value={c.id}>{`${c.name} ${c.arm || ''}`.trim()}</option>)}
          </select></label>
        {q.data && <div className="ml-auto text-sm text-slate-500"><span className="font-black text-slate-900">{reachable}</span>{" "}{t("of")}{" "}{students.length}{" "}{t("families have a phone number ·")}{" "}<span className="font-black text-slate-900">{Object.keys(sent).length}</span>{" "}{t("opened")}</div>}
      </div>
      {q.isLoading && classId && <div className="h-40 rounded-2xl bg-slate-100 animate-pulse" />}
      {q.isError && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">{t("The digest could not be loaded.")}</div>}
      <div className="space-y-2">
        {students.map(s => (
          <div key={s.id} className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <button onClick={() => setOpen(open === s.id ? null : s.id)} className="text-left min-w-0">
                <div className="font-black text-slate-900">{s.name} {sent[s.id] && <span className="ml-1 text-[10px] font-black uppercase text-emerald-600">{t("opened")}</span>}</div>
                <div className="text-xs text-slate-500">{s.entries === 1 ? t('1 entry this week ·') : t('{n} entries this week ·', { n: s.entries })}{" "}{s.phoneMasked ? `${s.parentName || 'Parent'} ${s.phoneMasked}` : t("No parent phone number on file")}</div>
              </button>
              <div className="flex gap-2">
                {s.whatsappUrl && <a href={s.whatsappUrl} target="_blank" rel="noopener noreferrer" onClick={() => setSent(x => ({ ...x, [s.id]: true }))} className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-[11px] font-black uppercase tracking-widest hover:bg-emerald-700">{t("WhatsApp")}</a>}
                <button onClick={() => copy(s)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-600 text-[11px] font-black uppercase tracking-widest hover:border-slate-300">{t("Copy")}</button>
              </div>
            </div>
            {open === s.id && <pre className="mt-3 whitespace-pre-wrap text-sm text-slate-700 bg-slate-50 rounded-xl p-3 font-sans text-left">{s.message}</pre>}
          </div>
        ))}
      </div>
    </div>
  );
};

export default QuranDigest;
