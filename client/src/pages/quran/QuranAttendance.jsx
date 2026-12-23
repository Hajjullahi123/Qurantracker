import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { toast } from '../../utils/toast';
import { useAuth } from '../../context/AuthContext';
import { FiCheck, FiSend } from 'react-icons/fi';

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

  const classesQ = useQuery({
    queryKey: ['quranMyClasses'], retry: false,
    queryFn: async () => { const r = await api.get('/api/quran-tracker/my-classes'); if (!r.ok) throw new Error('classes'); return r.json(); }
  });
  useEffect(() => { if (!classId && classesQ.data?.length) setClassId(String(classesQ.data[0].id)); }, [classesQ.data, classId]);

  const dayQ = useQuery({
    queryKey: ['quranAttendance', classId, date], enabled: !!classId, retry: false, refetchOnWindowFocus: false,
    queryFn: async () => { const r = await api.get(`/api/quran-tracker/attendance/class/${classId}?date=${date}`); if (!r.ok) throw new Error('day'); return r.json(); }
  });
  const sumQ = useQuery({
    queryKey: ['quranAttendanceSummary', classId], enabled: !!classId, retry: false, refetchOnWindowFocus: false,
    queryFn: async () => { const r = await api.get(`/api/quran-tracker/attendance/class-summary/${classId}?days=30`); if (!r.ok) throw new Error('summary'); return r.json(); }
  });

  useEffect(() => {
    if (!dayQ.data) return;
    const next = {};
    for (const s of dayQ.data.students) next[s.id] = { status: s.status, note: s.note || '' };
    setMarks(next); setDirty(false); setAlerts([]);
  }, [dayQ.data]);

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
      setDirty(false); setAlerts(data.alerts || []);
      qc.invalidateQueries({ queryKey: ['quranAttendanceSummary', classId] });
      qc.invalidateQueries({ queryKey: ['quranAttendance', classId, date] });
    } catch (e) { toast.error(e.message || 'Could not save attendance'); }
    finally { setSaving(false); }
  };

  const noClasses = classesQ.isSuccess && !classesQ.data?.length;

  return (
    <div className="space-y-5 text-left">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="m-0 max-w-none text-left text-[11px] font-bold uppercase tracking-[.2em] text-gold-600">Halaqah</p>
          <h1 className="m-0 text-left font-heading text-3xl sm:text-4xl text-lapis-800 font-medium leading-tight">Attendance</h1>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-bold uppercase tracking-wider text-slate-600">Halaqah
            <select value={classId} onChange={e => setClassId(e.target.value)} className="block mt-1 min-w-[180px] border border-lapis-200 bg-white px-3 py-2 text-sm text-ink">
              {(classesQ.data || []).map(c => <option key={c.id} value={c.id}>{c.name}{c.arm ? ` ${c.arm}` : ''}</option>)}
            </select>
          </label>
          <label className="text-xs font-bold uppercase tracking-wider text-slate-600">Date
            <input type="date" value={date} max={today()} onChange={e => e.target.value && setDate(e.target.value)} className="block mt-1 border border-lapis-200 bg-white px-3 py-2 text-sm text-ink" />
          </label>
        </div>
      </header>

      {noClasses && <div className="bg-white border-t-2 border-lapis-700 p-6 text-slate-600">No halaqah is linked to you yet. Ask the school administrator to assign you to a class.</div>}

      {classId && (
        <section className="bg-white border-t-2 border-lapis-700 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-lapis-100">
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
              <span className="font-bold text-lapis-700">{counts.present} present</span>
              <span className="font-bold text-gold-700">{counts.late} late</span>
              <span className="font-bold text-rose-700">{counts.absent} absent</span>
              <span className="font-bold text-slate-500">{counts.excused} excused</span>
              {counts.unmarked > 0 && <span className="text-slate-500">{counts.unmarked} not marked</span>}
            </div>
            {canWrite && (
              <div className="flex gap-2">
                <button type="button" onClick={allPresent} disabled={!students.length} className="px-4 py-2 border border-lapis-300 text-lapis-700 text-sm font-bold hover:bg-lapis-50 disabled:opacity-50">Mark the rest present</button>
                <button type="button" onClick={save} disabled={saving || !dirty} className="px-5 py-2 bg-gold-400 text-lapis-900 text-sm font-bold hover:bg-gold-300 disabled:opacity-50 inline-flex items-center gap-2">
                  <FiCheck className="w-4 h-4" /> {saving ? 'Saving…' : 'Save attendance'}
                </button>
              </div>
            )}
          </div>

          {dayQ.isLoading && <div className="h-40 animate-pulse bg-paper" />}
          {dayQ.isError && <p className="p-5 m-0 max-w-none text-left text-rose-700">Could not load this halaqah. Try again.</p>}
          {dayQ.isSuccess && !students.length && <p className="p-5 m-0 max-w-none text-left text-slate-600">There are no active students in this halaqah.</p>}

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
                          {o.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {canWrite && (m.status === 'absent' || m.status === 'excused') && (
                    <input value={m.note || ''} onChange={e => setNote(s.id, e.target.value)} maxLength={200} placeholder="Reason (optional)"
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
          <h2 className="m-0 text-left font-heading text-xl font-medium">Tell the parents of absent students</h2>
          <p className="m-0 mt-1 max-w-none text-left text-sm text-lapis-200">Each button opens WhatsApp with the message written. Check it, then send.</p>
          <ul className="list-none m-0 mt-3 p-0 space-y-2">
            {alerts.map(a => (
              <li key={a.studentId} className="flex items-center justify-between gap-3 border-t border-lapis-600 pt-2">
                <span>{a.name}</span>
                {a.whatsappUrl
                  ? <a href={a.whatsappUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-4 py-1.5 bg-[#25D366] text-white text-xs font-bold"><FiSend className="w-3.5 h-3.5" /> WhatsApp the parent</a>
                  : <span className="text-xs text-lapis-300">No parent phone number on file</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {classId && sumQ.data && (
        <section className="bg-white border-t-2 border-lapis-700 shadow-sm">
          <div className="flex items-baseline justify-between px-5 pt-4 pb-2">
            <h2 className="m-0 text-left font-heading text-xl text-lapis-800 font-medium">Last 30 days</h2>
            <span className="text-sm text-slate-600">{sumQ.data.classRate != null ? `Halaqah rate ${sumQ.data.classRate}%` : 'No marks yet'}{sumQ.data.atRisk ? ` · ${sumQ.data.atRisk} need a follow-up` : ''}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead><tr className="text-[11px] uppercase tracking-wider text-slate-500 border-y border-lapis-100">
                <th className="px-5 py-2 font-bold">Student</th><th className="px-3 py-2 font-bold">Rate</th><th className="px-3 py-2 font-bold">Streak</th><th className="px-3 py-2 font-bold">Absent</th><th className="px-3 py-2 font-bold">Late</th>
              </tr></thead>
              <tbody>
                {sumQ.data.students.map(s => (
                  <tr key={s.id} className="border-b border-lapis-100 last:border-b-0">
                    <td className="px-5 py-2 font-semibold text-ink">{s.name}{s.atRisk && <span className="ml-2 text-[10px] font-bold uppercase tracking-wider text-rose-700">follow up</span>}</td>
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
