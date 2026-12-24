import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { toast } from '../../utils/toast';
import { useAuth } from '../../context/AuthContext';
import { FiCheck, FiSend } from 'react-icons/fi';
import { isNetworkError, saveDraft, loadDraft, clearDraft, cacheSet, cacheGet, outboxAdd, outboxList, flushOutbox } from '../../utils/offlineSheet';
import { t } from '../../i18n';

const OPTIONS = [
  { key: 'present', label: 'Present', on: 'bg-lapis-700 text-white border-lapis-700' },
  { key: 'late', label: 'Late', on: 'bg-gold-400 text-lapis-900 border-gold-400' },
  { key: 'absent', label: 'Absent', on: 'bg-rose-700 text-white border-rose-700' },
  { key: 'excused', label: 'Excused', on: 'bg-slate-500 text-white border-slate-500' }
];
const today = () => new Date().toISOString().slice(0, 10);

// Halaqah attendance: one tap per student, saved for the day, with a message ready for the parents of absent students.
const QuranAttendance = () => {
  const { user } = useAuth();
  const qc = useQueryClient();
  const canWrite = ['admin', 'teacher'].includes(user?.role);
  const [classId, setClassId] = useState('');
  const [date, setDate] = useState(today());
  const [marks, setMarks] = useState({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [alerts, setAlerts] = useState([]);
  const uid = user?.id;
  const [restored, setRestored] = useState(false);
  const [pending, setPending] = useState(() => outboxList(uid).filter(i => i.kind === 'attendance').length);
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' && navigator.onLine === false);

  // Loads from the server and keeps a copy on this device; with no connection the last copy is used.
  const readCached = async (name, url) => {
    try {
      const r = await api.get(url);
      if (!r.ok) throw new Error(name);
      const d = await r.json();
      cacheSet(uid, name, d);
      return d;
    } catch (e) {
      if (isNetworkError(e)) { const c = cacheGet(uid, name); if (c) return c; }
      throw e;
    }
  };

  const classesQ = useQuery({
    queryKey: ['quranMyClasses'], retry: false,
    queryFn: () => readCached('classes', '/api/quran-tracker/my-classes')
  });
  useEffect(() => { if (!classId && classesQ.data?.length) setClassId(String(classesQ.data[0].id)); }, [classesQ.data, classId]);

  const dayQ = useQuery({
    queryKey: ['quranAttendance', classId, date], enabled: !!classId, retry: false, refetchOnWindowFocus: false,
    queryFn: () => readCached(`att:${classId}:${date}`, `/api/quran-tracker/attendance/class/${classId}?date=${date}`)
  });
  const sumQ = useQuery({
    queryKey: ['quranAttendanceSummary', classId], enabled: !!classId, retry: false, refetchOnWindowFocus: false,
    queryFn: () => readCached(`attsum:${classId}`, `/api/quran-tracker/attendance/class-summary/${classId}?days=30`)
  });

  useEffect(() => {
    if (!dayQ.data) return;
    const next = {};
    for (const s of dayQ.data.students) next[s.id] = { status: s.status, note: s.note || '' };
    // Marks typed earlier on this device and not yet saved come back first.
    const draft = loadDraft(uid, classId, date, 'attendance');
    if (draft && draft.rows) {
      for (const id of Object.keys(draft.rows)) if (next[id] !== undefined) next[id] = draft.rows[id];
      setMarks(next); setDirty(true); setRestored(true); setAlerts([]);
      return;
    }
    setMarks(next); setDirty(false); setAlerts([]); setRestored(false);
  }, [dayQ.data]);

  // Keep what has been marked on the device until it is saved.
  useEffect(() => {
    if (dirty && classId && Object.keys(marks).length) saveDraft(uid, classId, date, marks, 'attendance');
  }, [marks, dirty, classId, date, uid]);

  // Send waiting sheets as soon as the connection is back.
  const sendWaiting = async quiet => {
    if (!outboxList(uid).length) { setPending(0); return; }
    const r = await flushOutbox(uid, (u, d) => api.post(u, d));
    setPending(outboxList(uid).filter(i => i.kind === 'attendance').length);
    if (r.sent) { toast.success(`Sent ${r.sent} saved sheet${r.sent === 1 ? '' : 's'}`); qc.invalidateQueries({ queryKey: ['quranAttendance'] }); qc.invalidateQueries({ queryKey: ['quranAttendanceSummary'] }); }
    if (r.rejected) toast.error(`${r.rejected} saved sheet${r.rejected === 1 ? ' was' : 's were'} refused by the server and removed`);
    if (!quiet && r.left && !r.sent) toast.error('Still no connection. Your marks are safe on this device.');
  };
  useEffect(() => {
    const on = () => { setOffline(false); sendWaiting(true); };
    const off = () => setOffline(true);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    if (navigator.onLine) sendWaiting(true);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [uid]);

  const students = dayQ.data?.students || [];
  const setStatus = (id, status) => { setMarks(m => ({ ...m, [id]: { ...(m[id] || { note: '' }), status } })); setDirty(true); };
  const setNote = (id, note) => { setMarks(m => ({ ...m, [id]: { ...(m[id] || { status: null }), note } })); setDirty(true); };
  const allPresent = () => { setMarks(m => { const n = { ...m }; for (const s of students) if (!n[s.id]?.status) n[s.id] = { status: 'present', note: '' }; return n; }); setDirty(true); };

  const counts = useMemo(() => {
    const c = { present: 0, late: 0, absent: 0, excused: 0, unmarked: 0 };
    for (const s of students) { const st = marks[s.id]?.status; if (st) c[st]++; else c.unmarked++; }
    return c;
  }, [students, marks]);

  const save = async () => {
    const rows = students.filter(s => marks[s.id]?.status).map(s => ({ studentId: s.id, status: marks[s.id].status, note: marks[s.id].note || '' }));
    if (!rows.length) { toast.error('Mark at least one student first.'); return; }
    setSaving(true);
    try {
      const res = await api.post('/api/quran-tracker/attendance/sheet', { classId: Number(classId), date, rows });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save attendance');
      toast.success(`Attendance saved for ${data.saved} student${data.saved === 1 ? '' : 's'}.`);
      setDirty(false); setRestored(false); clearDraft(uid, classId, date, 'attendance'); setAlerts(data.alerts || []);
      qc.invalidateQueries({ queryKey: ['quranAttendanceSummary', classId] });
      qc.invalidateQueries({ queryKey: ['quranAttendance', classId, date] });
    } catch (e) {
      if (isNetworkError(e) && outboxAdd(uid, { kind: 'attendance', classId: Number(classId), date, rows })) {
        clearDraft(uid, classId, date, 'attendance'); setDirty(false); setRestored(false);
        setPending(outboxList(uid).filter(i => i.kind === 'attendance').length);
        toast.success('No connection. Attendance is saved on this device and will be sent when you are back online. Parent messages for absent students are not available until then.');
      } else toast.error(e.message || 'Could not save attendance');
    }
    finally { setSaving(false); }
  };

  const noClasses = classesQ.isSuccess && !classesQ.data?.length;

  return (
    <div className="space-y-5 text-left">
      {(offline || pending > 0 || restored) && (
        <div role="status" className="bg-gold-50 border-l-4 border-gold-400 px-4 py-3 text-sm text-slate-700 space-y-1">
          {offline && <p className="m-0 max-w-none text-left font-semibold">{t("You are offline. You can keep marking; it is kept on this device.")}</p>}
          {restored && <p className="m-0 max-w-none text-left">{t("Marks you made earlier were restored. Save to send them.")}</p>}
          {pending > 0 && (
            <p className="m-0 max-w-none text-left">
              {pending === 1 ? t('1 attendance sheet saved on this device, waiting to be sent.') : t('{n} attendance sheets saved on this device, waiting to be sent.', { n: pending })}{' '}
              <button type="button" onClick={() => sendWaiting(false)} className="font-bold underline text-lapis-700">{t("Send now")}</button>
            </p>
          )}
        </div>
      )}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="m-0 max-w-none text-left text-[11px] font-bold uppercase tracking-[.2em] text-gold-600">{t("Halaqah")}</p>
          <h1 className="m-0 text-left font-heading text-3xl sm:text-4xl text-lapis-800 font-medium leading-tight">{t("Attendance")}</h1>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-bold uppercase tracking-wider text-slate-600">{t("Halaqah")}<select value={classId} onChange={e => setClassId(e.target.value)} className="block mt-1 min-w-[180px] border border-lapis-200 bg-white px-3 py-2 text-sm text-ink">
              {(classesQ.data || []).map(c => <option key={c.id} value={c.id}>{c.name}{c.arm ? ` ${c.arm}` : ''}</option>)}
            </select>
          </label>
          <label className="text-xs font-bold uppercase tracking-wider text-slate-600">{t("Date")}<input type="date" value={date} max={today()} onChange={e => e.target.value && setDate(e.target.value)} className="block mt-1 border border-lapis-200 bg-white px-3 py-2 text-sm text-ink" />
          </label>
        </div>
      </header>

      {noClasses && <div className="bg-white border-t-2 border-lapis-700 p-6 text-slate-600">{t("No halaqah is linked to you yet. Ask the school administrator to assign you to a class.")}</div>}

      {classId && (
        <section className="bg-white border-t-2 border-lapis-700 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-lapis-100">
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
              <span className="font-bold text-lapis-700">{counts.present}{" "}{t("present")}</span>
              <span className="font-bold text-gold-700">{counts.late}{" "}{t("late")}</span>
              <span className="font-bold text-rose-700">{counts.absent}{" "}{t("absent")}</span>
              <span className="font-bold text-slate-500">{counts.excused}{" "}{t("excused")}</span>
              {counts.unmarked > 0 && <span className="text-slate-500">{counts.unmarked}{" "}{t("not marked")}</span>}
            </div>
            {canWrite && (
              <div className="flex gap-2">
                <button type="button" onClick={allPresent} disabled={!students.length} className="px-4 py-2 border border-lapis-300 text-lapis-700 text-sm font-bold hover:bg-lapis-50 disabled:opacity-50">{t("Mark the rest present")}</button>
                <button type="button" onClick={save} disabled={saving || !dirty} className="px-5 py-2 bg-gold-400 text-lapis-900 text-sm font-bold hover:bg-gold-300 disabled:opacity-50 inline-flex items-center gap-2">
                  <FiCheck className="w-4 h-4" /> {saving ? t("Saving…") : t("Save attendance")}
                </button>
              </div>
            )}
          </div>

          {dayQ.isLoading && <div className="h-40 animate-pulse bg-paper" />}
          {dayQ.isError && <p className="p-5 m-0 max-w-none text-left text-rose-700">{t("Could not load this halaqah. Try again.")}</p>}
          {dayQ.isSuccess && !students.length && <p className="p-5 m-0 max-w-none text-left text-slate-600">{t("There are no active students in this halaqah.")}</p>}

          <ul className="list-none m-0 p-0">
            {students.map(s => {
              const m = marks[s.id] || {};
              return (
                <li key={s.id} className="px-5 py-3 border-b border-lapis-100 last:border-b-0">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="font-heading text-lg text-lapis-800 leading-tight">{s.name}</span>
                    <div className="flex gap-1" role="group" aria-label={`Attendance for ${s.name}`}>
                      {OPTIONS.map(o => (
                        <button key={o.key} type="button" disabled={!canWrite} onClick={() => setStatus(s.id, o.key)} aria-pressed={m.status === o.key}
                          className={`px-3 py-1.5 text-xs font-bold border transition-colors ${m.status === o.key ? o.on : 'bg-white text-slate-600 border-lapis-200 hover:bg-lapis-50'} disabled:cursor-default`}>
                          {t(o.label)}
                        </button>
                      ))}
                    </div>
                  </div>
                  {canWrite && (m.status === 'absent' || m.status === 'excused') && (
                    <input value={m.note || ''} onChange={e => setNote(s.id, e.target.value)} maxLength={200} placeholder={t("Reason (optional)")}
                      className="mt-2 w-full sm:max-w-md border border-lapis-200 px-3 py-1.5 text-sm text-ink" />
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {alerts.length > 0 && (
        <section className="bg-lapis-800 text-white border-t-[3px] border-gold-400 p-5">
          <h2 className="m-0 text-left font-heading text-xl font-medium">{t("Tell the parents of absent students")}</h2>
          <p className="m-0 mt-1 max-w-none text-left text-sm text-lapis-200">{t("Each button opens WhatsApp with the message written. Check it, then send.")}</p>
          <ul className="list-none m-0 mt-3 p-0 space-y-2">
            {alerts.map(a => (
              <li key={a.studentId} className="flex items-center justify-between gap-3 border-t border-lapis-600 pt-2">
                <span>{a.name}</span>
                {a.whatsappUrl
                  ? <a href={a.whatsappUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-4 py-1.5 bg-[#25D366] text-white text-xs font-bold"><FiSend className="w-3.5 h-3.5" />{" "}{t("WhatsApp the parent")}</a>
                  : <span className="text-xs text-lapis-300">{t("No parent phone number on file")}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {classId && sumQ.data && (
        <section className="bg-white border-t-2 border-lapis-700 shadow-sm">
          <div className="flex items-baseline justify-between px-5 pt-4 pb-2">
            <h2 className="m-0 text-left font-heading text-xl text-lapis-800 font-medium">{t("Last 30 days")}</h2>
            <span className="text-sm text-slate-600">{sumQ.data.classRate != null ? t('Halaqah rate {n}%', { n: sumQ.data.classRate }) : t("No marks yet")}{sumQ.data.atRisk ? ` · ${t('{n} need a follow-up', { n: sumQ.data.atRisk })}` : ''}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead><tr className="text-[11px] uppercase tracking-wider text-slate-500 border-y border-lapis-100">
                <th className="px-5 py-2 font-bold">{t("Student")}</th><th className="px-3 py-2 font-bold">{t("Rate")}</th><th className="px-3 py-2 font-bold">{t("Streak")}</th><th className="px-3 py-2 font-bold">{t("Absent")}</th><th className="px-3 py-2 font-bold">{t("Late")}</th>
              </tr></thead>
              <tbody>
                {sumQ.data.students.map(s => (
                  <tr key={s.id} className="border-b border-lapis-100 last:border-b-0">
                    <td className="px-5 py-2 font-semibold text-ink">{s.name}{s.atRisk && <span className="ml-2 text-[10px] font-bold uppercase tracking-wider text-rose-700">{t("follow up")}</span>}</td>
                    <td className="px-3 py-2">{s.rate != null ? `${s.rate}%` : '–'}</td>
                    <td className="px-3 py-2">{s.streak}</td>
                    <td className="px-3 py-2">{s.absent}</td>
                    <td className="px-3 py-2">{s.late}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};

export default QuranAttendance;
