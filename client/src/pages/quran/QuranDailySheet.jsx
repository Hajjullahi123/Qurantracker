import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { toast } from '../../utils/toast';
import SurahPicker from '../../components/quran/SurahPicker';
import { surahInfo, juzOf } from '../../utils/quranData';
import { useAuth } from '../../context/AuthContext';
import { TAGS } from '../../utils/tajweedTags';
import { isNetworkError, saveDraft, loadDraft, clearDraft, cacheSet, cacheGet, outboxAdd, outboxList, flushOutbox } from '../../utils/offlineSheet';
import { t as tr } from '../../i18n';

const STATUSES = ['Poor', 'Fair', 'Good', 'Excellent'];
const STATUS_ON = { Poor: 'bg-rose-600 text-white', Fair: 'bg-amber-500 text-white', Good: 'bg-blue-600 text-white', Excellent: 'bg-emerald-600 text-white' };
const PARTS = [
  { key: 'sabaq', label: 'Sabaq', hint: 'New lesson' },
  { key: 'sabqi', label: 'Sabqi', hint: 'Recent revision' },
  { key: 'manzil', label: 'Manzil', hint: 'Old revision' }
];
const emptyPart = () => ({ surahNumber: '', ayahStart: '', ayahEnd: '', juz: '', pages: '', status: 'Good', tags: [] });
const isFilled = p => !!(p && (p.surahNumber || p.juz || p.pages));
const today = () => new Date().toISOString().slice(0, 10);

const fromRecord = r => r ? ({
  surahNumber: r.surahNumber || '', ayahStart: r.ayahStart || '', ayahEnd: r.ayahEnd || '',
  juz: r.juz || '', pages: r.pages || '', status: r.status || 'Good', existing: true,
  tags: r.tajweedTags ? String(r.tajweedTags).split(',').filter(Boolean) : []
}) : emptyPart();

function Segmented({ value, onChange, disabled }) {
  return (
    <div className="flex gap-1" role="group" aria-label={tr("Performance")}>
      {STATUSES.map(s => (
        <button key={s} type="button" disabled={disabled} onClick={() => onChange(s)}
          className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold border transition ${value === s ? `${STATUS_ON[s]} border-transparent` : 'bg-white text-slate-400 border-slate-200 hover:border-slate-300'}`}>
          {tr(s)}
        </button>
      ))}
    </div>
  );
}

// A small drawer of tajweed notes for one entry; closed by default so the sheet stays short.
function TagPicker({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const on = new Set(value || []);
  const toggle = k => onChange(TAGS.map(t => t.key).filter(x => (x === k ? !on.has(k) : on.has(x))));
  return (
    <div>
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="text-[11px] font-bold text-lapis-700 underline-offset-2 hover:underline">
        {open ? tr("Hide tajweed notes") : on.size ? `Tajweed notes (${on.size})` : tr("Add tajweed notes")}
      </button>
      {open && (
        <div className="mt-1.5 flex flex-wrap gap-1" role="group" aria-label={tr("Tajweed notes")}>
          {TAGS.map(t => (
            <button key={t.key} type="button" aria-pressed={on.has(t.key)} onClick={() => toggle(t.key)}
              className={`px-2 py-1 rounded-full text-[10px] font-bold border transition ${on.has(t.key) ? 'bg-gold-500 text-white border-gold-500' : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300'}`}>
              {tr(t.label)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Daily Hifz sheet: one screen to log Sabaq, Sabqi and Manzil for a whole class.
const QuranDailySheet = () => {
  const qc = useQueryClient();
  const { user } = useAuth();
  const uid = user?.id;
  const [restored, setRestored] = useState(false);
  const [pending, setPending] = useState(() => outboxList(uid).length);
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' && navigator.onLine === false);
  const [classId, setClassId] = useState('');
  const [date, setDate] = useState(today());
  const [rows, setRows] = useState({});
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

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

  const sheetQ = useQuery({
    queryKey: ['quranSheet', classId, date], enabled: !!classId, retry: false, refetchOnWindowFocus: false,
    queryFn: () => readCached(`sheet:${classId}:${date}`, `/api/quran-tracker/sheet/${classId}?date=${date}`)
  });
  const revQ = useQuery({
    queryKey: ['quranRevisionClass', classId], enabled: !!classId, retry: false, refetchOnWindowFocus: false,
    queryFn: () => readCached(`rev:${classId}`, `/api/quran-tracker/revision/class/${classId}`)
  });
  const revBy = useMemo(() => new Map((revQ.data?.students || []).map(s => [s.id, s])), [revQ.data]);

  // Start the editable rows from what the server returned.
  useEffect(() => {
    if (!sheetQ.data) return;
    const next = {};
    for (const s of sheetQ.data.students) {
      next[s.id] = { absent: false, sabaq: fromRecord(s.today.sabaq), sabqi: fromRecord(s.today.sabqi), manzil: fromRecord(s.today.manzil) };
    }
    // Entries typed earlier on this device and not yet saved come back first.
    const draft = loadDraft(uid, classId, date);
    if (draft && draft.rows) {
      for (const id of Object.keys(draft.rows)) if (next[id]) next[id] = draft.rows[id];
      setRows(next); setDirty(true); setRestored(true);
      return;
    }
    setRows(next);
    setDirty(false);
    setRestored(false);
  }, [sheetQ.data]);

  // Keep what has been typed on the device until it is saved.
  useEffect(() => {
    if (dirty && classId && Object.keys(rows).length) saveDraft(uid, classId, date, rows);
  }, [rows, dirty, classId, date, uid]);

  // Send waiting sheets as soon as the connection is back.
  const sendWaiting = async (quiet) => {
    if (!outboxList(uid).length) { setPending(0); return; }
    const r = await flushOutbox(uid, (u, d) => api.post(u, d));
    setPending(r.left);
    if (r.sent) { toast.success(`Sent ${r.sent} saved sheet${r.sent === 1 ? '' : 's'}`); qc.invalidateQueries({ queryKey: ['quranSheet'] }); qc.invalidateQueries({ queryKey: ['quranOverview'] }); }
    if (r.rejected) toast.error(`${r.rejected} saved sheet${r.rejected === 1 ? ' was' : 's were'} refused by the server and removed`);
    if (!quiet && r.left && !r.sent) toast.error('Still no connection. Your sheet is safe on this device.');
  };
  useEffect(() => {
    const on = () => { setOffline(false); sendWaiting(true); };
    const off = () => setOffline(true);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    if (navigator.onLine) sendWaiting(true);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [uid]);

  const patch = (id, part, p) => {
    setRows(r => ({ ...r, [id]: { ...r[id], [part]: { ...r[id][part], ...p } } }));
    setDirty(true);
  };
  const toggleAbsent = id => { setRows(r => ({ ...r, [id]: { ...r[id], absent: !r[id].absent } })); setDirty(true); };
  const continueFrom = (id, sug) => {
    const info = surahInfo(sug.surahNumber);
    patch(id, 'sabaq', { surahNumber: sug.surahNumber, ayahStart: sug.ayahStart, ayahEnd: '', juz: juzOf(sug.surahNumber, sug.ayahStart) || '', surah: info?.en });
  };

  const students = sheetQ.data?.students || [];
  const counts = useMemo(() => {
    let entries = 0, absent = 0;
    for (const s of students) {
      const r = rows[s.id]; if (!r) continue;
      if (r.absent) { absent++; continue; }
      for (const p of PARTS) if (isFilled(r[p.key])) entries++;
    }
    return { entries, absent };
  }, [rows, students]);

  const save = async () => {
    const payload = [];
    for (const s of students) {
      const r = rows[s.id]; if (!r) continue;
      const row = { studentId: s.id, absent: r.absent };
      if (!r.absent) {
        for (const p of PARTS) {
          const v = r[p.key];
          if (isFilled(v) || v.existing) {
            row[p.key] = isFilled(v)
              ? { surahNumber: v.surahNumber || '', ayahStart: v.ayahStart || '', ayahEnd: v.ayahEnd || '', juz: p.key === 'manzil' ? (v.juz || '') : '', pages: v.pages || '', status: v.status, tajweedTags: v.tags || [] }
              : { status: v.status };
          }
        }
      }
      payload.push(row);
    }
    setSaving(true);
    try {
      const res = await api.post('/api/quran-tracker/records/sheet', { classId: Number(classId), date, rows: payload });
      if (res.ok) {
        const data = await res.json();
        toast.success(`Saved ${data.saved} entr${data.saved === 1 ? 'y' : 'ies'}`);
        setDirty(false); setRestored(false); clearDraft(uid, classId, date);
        qc.invalidateQueries({ queryKey: ['quranSheet'] });
        qc.invalidateQueries({ queryKey: ['quranRevisionClass'] });
        qc.invalidateQueries({ queryKey: ['quranOverview'] });
      } else {
        const err = await res.json().catch(() => ({}));
        if (res.status !== 403) toast.error(err.error || 'Could not save the sheet');
      }
    } catch (e) {
      if (isNetworkError(e) && outboxAdd(uid, { classId: Number(classId), date, rows: payload })) {
        clearDraft(uid, classId, date); setDirty(false); setRestored(false); setPending(outboxList(uid).length);
        toast.success('No connection. The sheet is saved on this device and will be sent when you are back online.');
      } else {
        toast.error('Could not save the sheet');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 pb-40 md:pb-24">
      {(offline || pending > 0 || restored) && (
        <div role="status" className="bg-gold-50 border-l-4 border-gold-400 px-4 py-3 text-sm text-slate-700 space-y-1">
          {offline && <p className="m-0 max-w-none text-left font-semibold">{tr("You are offline. You can keep filling the sheet; it is kept on this device.")}</p>}
          {restored && <p className="m-0 max-w-none text-left">{tr("Entries you typed earlier were restored. Save the sheet to send them.")}</p>}
          {pending > 0 && (
            <p className="m-0 max-w-none text-left">
              {pending === 1 ? tr('1 sheet saved on this device, waiting to be sent.') : tr('{n} sheets saved on this device, waiting to be sent.', { n: pending })}{' '}
              <button type="button" onClick={() => sendWaiting(false)} className="font-bold underline text-lapis-700">{tr("Send now")}</button>
            </p>
          )}
        </div>
      )}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-black text-slate-900 text-left mb-0">{tr("Daily Hifz Sheet")}</h1>
          <p className="text-sm text-slate-500 max-w-none text-left">{tr("Record Sabaq, Sabqi and Manzil for the whole class in one go.")}</p>
        </div>
        <Link to="/dashboard/quran-tracker" className="px-4 py-2.5 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-black uppercase tracking-widest hover:border-slate-300">{tr("Open Tracker")}</Link>
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 flex flex-wrap items-end gap-4">
        <label className="block">
          <span className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">{tr("Class")}</span>
          <select value={classId} onChange={e => setClassId(e.target.value)} className="border border-slate-200 rounded-xl px-3 py-2 bg-white min-w-[10rem]">
            {(classesQ.data || []).map(c => <option key={c.id} value={c.id}>{`${c.name} ${c.arm || ''}`.trim()}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">{tr("Date")}</span>
          <input type="date" value={date} max={today()} onChange={e => e.target.value && setDate(e.target.value)} className="border border-slate-200 rounded-xl px-3 py-2 bg-white" />
        </label>
        <div className="text-sm text-slate-500 ml-auto text-right">
          <span className="font-black text-slate-900">{counts.entries}</span> {counts.entries === 1 ? tr("entry") : tr("entries")}
          {counts.absent > 0 && <> · <span className="font-black text-slate-900">{counts.absent}</span>{" "}{tr("absent")}</>}
        </div>
      </div>

      {classesQ.isError && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">{tr("Your classes could not be loaded. The Qur'an module may not be enabled for this school.")}</div>}
      {classesQ.data && classesQ.data.length === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500">
          <p className="max-w-none text-center">{tr("No classes are linked to you in the Qur'an tracker yet. A class teacher, or a teacher assigned to a Qur'an subject in a class, will see that class here.")}</p>
        </div>
      )}
      {sheetQ.isLoading && classId && <div className="h-40 rounded-2xl bg-slate-100 animate-pulse" />}
      {sheetQ.isError && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">{tr("The sheet could not be loaded.")}{" "}<button onClick={() => sheetQ.refetch()} className="font-bold underline">{tr("Try again")}</button></div>}
      {sheetQ.data && students.length === 0 && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500"><p className="max-w-none text-center">{tr("This class has no active students.")}</p></div>}

      <div className="space-y-3">
        {students.map((s, idx) => {
          const r = rows[s.id]; if (!r) return null;
          const rev = revBy.get(s.id);
          const last = s.last ? surahInfo(s.last.surahNumber) : null;
          const sug = s.suggestion ? surahInfo(s.suggestion.surahNumber) : null;
          return (
            <div key={s.id} className={`bg-white rounded-2xl border shadow-sm p-4 transition ${r.absent ? 'border-slate-100 opacity-60' : 'border-slate-100'}`}>
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="font-black text-slate-900 text-left">{idx + 1}. {s.name}</div>
                  <div className="text-xs text-slate-500 text-left">
                    {last ? <>{tr("Last:")}{" "}{last.en} {s.last.ayahStart ? `${s.last.ayahStart}–${s.last.ayahEnd || s.last.ayahStart}` : ''}</> : tr("No lesson recorded yet")}
                    {rev?.overdue > 0 && <span className="ml-2 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">{rev.overdue}{" "}{tr("juz due for revision")}{rev.worst[0] ? ` (Juz ${rev.worst[0].juz}, ${rev.worst[0].daysSince}d)` : ''}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {sug && !r.absent && (
                    <button type="button" onClick={() => continueFrom(s.id, s.suggestion)} className="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-bold hover:bg-emerald-100">{tr("Continue:")}{" "}{sug.en} {s.suggestion.ayahStart}
                    </button>
                  )}
                  <button type="button" onClick={() => toggleAbsent(s.id)} className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border ${r.absent ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-500 border-slate-200'}`}>
                    {r.absent ? tr("Absent") : tr("Mark absent")}
                  </button>
                </div>
              </div>

              {!r.absent && (
                <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-3">
                  {PARTS.map(p => {
                    const v = r[p.key];
                    return (
                      <div key={p.key} className="rounded-xl bg-slate-50 p-3 space-y-2">
                        <div className="text-[10px] font-black uppercase tracking-widest text-slate-400 text-left">{tr(p.label)} <span className="font-medium normal-case tracking-normal text-slate-400">· {tr(p.hint)}</span></div>
                        {p.key === 'manzil' ? (
                          <div className="flex gap-2">
                            <input type="number" min="1" max="30" placeholder={tr("Juz")} value={v.juz} onChange={e => patch(s.id, p.key, { juz: e.target.value })} className="w-full border-0 rounded-xl px-2 py-2 text-sm bg-white shadow-sm" aria-label={tr("Juz")} />
                            <input type="number" min="0" step="0.25" placeholder={tr("Pages")} value={v.pages} onChange={e => patch(s.id, p.key, { pages: e.target.value })} className="w-full border-0 rounded-xl px-2 py-2 text-sm bg-white shadow-sm" aria-label={tr("Pages")} />
                          </div>
                        ) : (
                          <SurahPicker compact value={v} onChange={next => patch(s.id, p.key, next)} />
                        )}
                        {isFilled(v) && <Segmented value={v.status} onChange={st => patch(s.id, p.key, { status: st })} />}
                        {isFilled(v) && <TagPicker value={v.tags} onChange={tags => patch(s.id, p.key, { tags })} />}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {students.length > 0 && (
        <div className="fixed bottom-16 md:bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 px-4 py-3 flex items-center justify-between gap-3">
          <span className="text-sm text-slate-500">{dirty ? tr("Unsaved changes") : tr("All changes saved")}</span>
          <button onClick={save} disabled={saving || !dirty} className="px-6 py-3 bg-emerald-600 text-white rounded-xl text-xs font-black uppercase tracking-widest hover:bg-emerald-700 disabled:opacity-40 transition">
            {saving ? tr("Saving…") : tr("Save sheet")}
          </button>
        </div>
      )}
    </div>
  );
};

export default QuranDailySheet;
