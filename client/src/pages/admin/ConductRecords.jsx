import React, { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { api } from '../../api';
import { useAuth } from '../../context/AuthContext';

const SEVERITY_STYLE = {
  minor: 'bg-yellow-50 text-yellow-700',
  moderate: 'bg-orange-50 text-orange-700',
  serious: 'bg-red-50 text-red-700'
};
const STATUS_STYLE = { open: 'bg-blue-50 text-blue-700', reviewed: 'bg-purple-50 text-purple-700', closed: 'bg-gray-100 text-gray-600' };
const fmt = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const today = () => new Date().toISOString().slice(0, 10);
const EMPTY = { studentId: null, studentLabel: '', kind: 'incident', category: '', severity: 'minor', occurredAt: today(), description: '', actionTaken: '', parentNotified: false };

// Discipline and welfare. Office staff see everything; a teacher sees and reports only their own entries.
const ConductRecords = () => {
  const { user } = useAuth();
  const reviewer = ['admin', 'principal', 'sub_admin'].includes(user?.role);
  const [rows, setRows] = useState([]);
  const [options, setOptions] = useState({ categories: { incident: [], commendation: [] } });
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const [form, setForm] = useState(null); // null = closed
  const [saving, setSaving] = useState(false);
  const [pick, setPick] = useState({ q: '', results: [] });
  const [review, setReview] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (kind) qs.set('kind', kind);
      if (status) qs.set('status', status);
      const res = await api.get(`/api/conduct?${qs.toString()}`);
      if (!res.ok) throw new Error();
      setRows(await res.json());
    } catch { toast.error('Could not load the records'); }
    setLoading(false);
  }, [kind, status]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    (async () => {
      try { const res = await api.get('/api/conduct/options'); if (res.ok) setOptions(await res.json()); } catch { /* defaults */ }
    })();
  }, []);

  // Student picker
  useEffect(() => {
    const q = pick.q.trim();
    if (!form || q.length < 2 || form.studentId) return undefined;
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const res = await api.get(`/api/conduct/students?q=${encodeURIComponent(q)}`);
        if (alive && res.ok) { const list = await res.json(); setPick(p => ({ ...p, results: list })); }
      } catch { /* ignore */ }
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [pick.q, form]);

  const categories = useMemo(() => (form ? options.categories[form.kind] || [] : []), [form, options]);

  const save = async (e) => {
    e.preventDefault();
    if (!form.studentId) { toast.error('Choose a student'); return; }
    setSaving(true);
    try {
      const res = await api.post('/api/conduct', {
        studentId: form.studentId, kind: form.kind, category: form.category, severity: form.severity,
        occurredAt: form.occurredAt, description: form.description,
        ...(reviewer ? { actionTaken: form.actionTaken, parentNotified: form.parentNotified } : {})
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(body.error || 'Could not save'); setSaving(false); return; }
      toast.success('Record saved');
      setForm(null); setPick({ q: '', results: [] });
      load();
    } catch { toast.error('Could not save'); }
    setSaving(false);
  };

  const saveReview = async (e) => {
    e.preventDefault();
    try {
      const res = await api.put(`/api/conduct/${review.id}`, { status: review.status, severity: review.kind === 'incident' ? review.severity : undefined, actionTaken: review.actionTaken || '', parentNotified: review.parentNotified, sharedWithParent: !!review.sharedWithParent, parentNote: review.parentNote || '' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(body.error || 'Could not update'); return; }
      toast.success('Updated'); setReview(null); load();
    } catch { toast.error('Could not update'); }
  };

  const remove = async (r) => {
    if (!window.confirm(`Remove this record for ${r.studentName}? It is hidden from lists and logged.`)) return;
    try {
      const res = await api.delete(`/api/conduct/${r.id}`);
      if (!res.ok) { toast.error('Could not remove'); return; }
      toast.success('Removed'); load();
    } catch { toast.error('Could not remove'); }
  };

  const input = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:ring-4 focus:ring-primary/10 focus:border-primary outline-none';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-gray-900">Discipline and welfare</h1>
          <p className="text-xs sm:text-sm text-gray-500">
            {reviewer ? 'Confidential. Every view and change is logged.' : 'Confidential. You see only the records you reported.'}
          </p>
        </div>
        <button type="button" onClick={() => setForm({ ...EMPTY })} className="px-4 py-2.5 rounded-xl bg-primary text-white text-sm font-bold hover:opacity-90">
          Add record
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        <select value={kind} onChange={e => setKind(e.target.value)} className={`${input} !w-auto`} aria-label="Type">
          <option value="">All types</option>
          <option value="incident">Incidents</option>
          <option value="commendation">Commendations</option>
        </select>
        <select value={status} onChange={e => setStatus(e.target.value)} className={`${input} !w-auto`} aria-label="Status">
          <option value="">Any status</option>
          <option value="open">Open</option>
          <option value="reviewed">Reviewed</option>
          <option value="closed">Closed</option>
        </select>
      </div>

      {loading ? (
        <div className="space-y-3">{[0, 1, 2].map(i => <div key={i} className="h-24 rounded-2xl bg-gray-100 animate-pulse" />)}</div>
      ) : rows.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center text-sm text-gray-500">No records yet.</div>
      ) : (
        <ul className="space-y-3">
          {rows.map(r => (
            <li key={r.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-gray-900">{r.studentName}</span>
                <span className="text-xs text-gray-500">{[r.admissionNumber, r.className].filter(Boolean).join(' · ')}</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${r.kind === 'commendation' ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-700'}`}>
                  {r.kind === 'commendation' ? 'Commendation' : 'Incident'}
                </span>
                {r.severity && <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${SEVERITY_STYLE[r.severity]}`}>{r.severity}</span>}
                <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${STATUS_STYLE[r.status]}`}>{r.status}</span>
                <span className="text-xs text-gray-500">{r.category} · {fmt(r.occurredAt)}</span>
              </div>
              <p className="mt-2 text-sm text-gray-800 whitespace-pre-line break-words">{r.description}</p>
              {r.actionTaken && <p className="mt-2 text-xs text-gray-600"><span className="font-bold">Action taken:</span> {r.actionTaken}</p>}
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
                <span>
                  Reported by {r.reportedBy}{r.parentNotified ? ' · Parent informed' : ''}
                  {r.sharedWithParent && (
                    <span className={`ml-2 font-semibold ${r.parentSeenAt ? 'text-green-700' : 'text-indigo-700'}`}>
                      · {r.parentSeenAt ? `Read by parent ${fmt(r.parentSeenAt)}` : 'Shared with parent, not read yet'}
                    </span>
                  )}
                </span>
                {reviewer && (
                  <span className="flex gap-3">
                    <button type="button" className="font-bold text-primary" onClick={() => setReview({ ...r })}>Review</button>
                    <button type="button" className="font-bold text-red-600" onClick={() => remove(r)}>Remove</button>
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {form && (
        <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-black/50" onClick={() => setForm(null)} />
          <form onSubmit={save} className="relative w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl p-5 max-h-[92vh] overflow-y-auto space-y-3">
            <h2 className="text-lg font-black text-gray-900">New record</h2>
            <div>
              <label className="text-xs font-bold text-gray-600">Student</label>
              {form.studentId ? (
                <div className="flex items-center justify-between border border-gray-200 rounded-xl px-3 py-2.5 text-sm">
                  <span>{form.studentLabel}</span>
                  <button type="button" className="text-xs font-bold text-primary" onClick={() => { setForm({ ...form, studentId: null, studentLabel: '' }); setPick({ q: '', results: [] }); }}>Change</button>
                </div>
              ) : (
                <>
                  <input className={input} placeholder="Type a name or admission number" value={pick.q} onChange={e => setPick({ q: e.target.value, results: [] })} />
                  {pick.results.length > 0 && (
                    <ul className="mt-1 border border-gray-100 rounded-xl divide-y divide-gray-100">
                      {pick.results.map(s => (
                        <li key={s.id}>
                          <button type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50"
                            onClick={() => setForm({ ...form, studentId: s.id, studentLabel: `${s.name} · ${s.className}` })}>
                            {s.name} <span className="text-xs text-gray-500">{s.admissionNumber} · {s.className}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-gray-600">Type</label>
                <select className={input} value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value, category: '' })}>
                  <option value="incident">Incident</option>
                  <option value="commendation">Commendation</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-600">Date</label>
                <input type="date" className={input} max={today()} value={form.occurredAt} onChange={e => setForm({ ...form, occurredAt: e.target.value })} required />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-gray-600">Category</label>
                <select className={input} value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} required>
                  <option value="">Choose…</option>
                  {categories.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              {form.kind === 'incident' && (
                <div>
                  <label className="text-xs font-bold text-gray-600">Severity</label>
                  <select className={input} value={form.severity} onChange={e => setForm({ ...form, severity: e.target.value })}>
                    <option value="minor">Minor</option><option value="moderate">Moderate</option><option value="serious">Serious</option>
                  </select>
                </div>
              )}
            </div>
            <div>
              <label className="text-xs font-bold text-gray-600">What happened</label>
              <textarea className={input} rows={4} maxLength={2000} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} required />
            </div>
            {reviewer && (
              <>
                <div>
                  <label className="text-xs font-bold text-gray-600">Action taken (optional)</label>
                  <textarea className={input} rows={2} maxLength={1000} value={form.actionTaken} onChange={e => setForm({ ...form, actionTaken: e.target.value })} />
                </div>
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input type="checkbox" checked={form.parentNotified} onChange={e => setForm({ ...form, parentNotified: e.target.checked })} /> Parent has been informed
                </label>
              </>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="px-4 py-2.5 rounded-xl text-sm font-bold text-gray-600 hover:bg-gray-50" onClick={() => setForm(null)}>Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2.5 rounded-xl bg-primary text-white text-sm font-bold disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        </div>
      )}

      {review && (
        <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-black/50" onClick={() => setReview(null)} />
          <form onSubmit={saveReview} className="relative w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl p-5 space-y-3 max-h-[92vh] overflow-y-auto">
            <h2 className="text-lg font-black text-gray-900">Review: {review.studentName}</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-gray-600">Status</label>
                <select className={input} value={review.status} onChange={e => setReview({ ...review, status: e.target.value })}>
                  <option value="open">Open</option><option value="reviewed">Reviewed</option><option value="closed">Closed</option>
                </select>
              </div>
              {review.kind === 'incident' && (
                <div>
                  <label className="text-xs font-bold text-gray-600">Severity</label>
                  <select className={input} value={review.severity || 'minor'} onChange={e => setReview({ ...review, severity: e.target.value })}>
                    <option value="minor">Minor</option><option value="moderate">Moderate</option><option value="serious">Serious</option>
                  </select>
                </div>
              )}
            </div>
            <div>
              <label className="text-xs font-bold text-gray-600">Action taken</label>
              <textarea className={input} rows={3} maxLength={1000} value={review.actionTaken || ''} onChange={e => setReview({ ...review, actionTaken: e.target.value })} />
            </div>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={!!review.parentNotified} onChange={e => setReview({ ...review, parentNotified: e.target.checked })} /> Parent has been informed
            </label>
            <div className="rounded-xl border border-indigo-100 bg-indigo-50 p-3 space-y-2">
              <label className="flex items-start gap-2 text-sm font-semibold text-gray-900">
                <input type="checkbox" className="mt-0.5" checked={!!review.sharedWithParent} onChange={e => setReview({ ...review, sharedWithParent: e.target.checked })} />
                <span>Show on the parent dashboard</span>
              </label>
              <p className="text-xs text-gray-700">
                The parent sees the date, category, what happened, the action taken and your message below. They do not see who reported it.
                {review.kind === 'incident' ? ' Set the status to Reviewed or Closed first.' : ''}
              </p>
              {review.sharedWithParent && (
                <>
                  <label className="text-xs font-semibold text-gray-800">Message to the parent (optional)</label>
                  <textarea className={input} rows={2} maxLength={1000} value={review.parentNote || ''} onChange={e => setReview({ ...review, parentNote: e.target.value })} />
                  {review.parentSeenAt && <p className="text-xs text-green-700 font-semibold">Read by the parent on {fmt(review.parentSeenAt)}</p>}
                </>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="px-4 py-2.5 rounded-xl text-sm font-bold text-gray-600 hover:bg-gray-50" onClick={() => setReview(null)}>Cancel</button>
              <button type="submit" className="px-4 py-2.5 rounded-xl bg-primary text-white text-sm font-bold">Save</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default ConductRecords;
