import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { api } from '../../api';
import { Modal, Picker, PageHeader, Empty, Skeleton, inputCls, labelCls, btnPrimary, btnGhost, fmtDate, studentOption } from '../../components/ops/OpsUi';

const today = () => new Date().toISOString().slice(0, 10);
const EMPTY = { who: null, visitedAt: today(), complaint: '', treatment: '', outcome: 'returned_to_class', parentNotified: false };
const OUTCOME_STYLE = { returned_to_class: 'bg-green-50 text-green-800 border-green-200', rested: 'bg-blue-50 text-blue-800 border-blue-200', sent_home: 'bg-yellow-50 text-yellow-800 border-yellow-200', referred: 'bg-red-50 text-red-800 border-red-200' };

// Sickbay visits. Confidential: every view and change is logged.
const Sickbay = () => {
  const [rows, setRows] = useState([]);
  const [outcomes, setOutcomes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);
  const [edit, setEdit] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get('/api/sickbay');
      if (!res.ok) throw new Error();
      setRows(await res.json());
    } catch { toast.error('Could not load the visits'); }
    setLoading(false);
  }, []);
  useEffect(() => {
    load();
    (async () => { try { const res = await api.get('/api/sickbay/options'); if (res.ok) setOutcomes((await res.json()).outcomes); } catch { /* defaults */ } })();
  }, [load]);

  const save = async (e) => {
    e.preventDefault();
    if (!form.who) { toast.error('Choose a student'); return; }
    setSaving(true);
    try {
      const res = await api.post('/api/sickbay', { studentId: form.who.id, visitedAt: form.visitedAt, complaint: form.complaint, treatment: form.treatment, outcome: form.outcome, parentNotified: form.parentNotified });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(out.error || 'Could not save'); setSaving(false); return; }
      toast.success('Visit recorded'); setForm(null); load();
    } catch { toast.error('Could not save'); }
    setSaving(false);
  };
  const saveEdit = async (e) => {
    e.preventDefault(); setSaving(true);
    try {
      const res = await api.put(`/api/sickbay/${edit.id}`, { treatment: edit.treatment, outcome: edit.outcome, parentNotified: edit.parentNotified });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(out.error || 'Could not update'); setSaving(false); return; }
      toast.success('Updated'); setEdit(null); load();
    } catch { toast.error('Could not update'); }
    setSaving(false);
  };
  const remove = async (v) => {
    if (!window.confirm(`Remove this visit for ${v.studentName}? It is hidden from lists and logged.`)) return;
    try {
      const res = await api.delete(`/api/sickbay/${v.id}`);
      if (!res.ok) throw new Error();
      toast.success('Removed'); load();
    } catch { toast.error('Could not remove'); }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Sickbay" subtitle="Health visits. Confidential: only admin, principal and sub admins (their own sections) can see these, and every view is logged."
        action={<button type="button" className={btnPrimary} onClick={() => setForm({ ...EMPTY })}>Record visit</button>} />

      {loading ? <Skeleton /> : rows.length === 0 ? <Empty>No visits recorded.</Empty> : (
        <ul className="space-y-3">
          {rows.map(v => (
            <li key={v.id} className="bg-white rounded-2xl border border-gray-200 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-gray-900 text-base">{v.studentName}</span>
                <span className="text-sm text-gray-700">{[v.admissionNumber, v.className].filter(Boolean).join(' · ')}</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${OUTCOME_STYLE[v.outcome] || 'bg-gray-50 text-gray-800 border-gray-200'}`}>{v.outcomeLabel}</span>
                <span className="text-gray-700">{fmtDate(v.visitedAt)}</span>
                {v.parentNotified && <span className="text-xs font-semibold text-green-700">Parent informed</span>}
              </div>
              <p className="mt-2 text-base text-gray-900 whitespace-pre-line break-words">{v.complaint}</p>
              {v.treatment && <p className="mt-1 text-sm text-gray-800"><span className="font-semibold">Treatment:</span> {v.treatment}</p>}
              <div className="mt-2 flex gap-4 text-sm font-semibold">
                <button type="button" className="text-indigo-600 hover:underline" onClick={() => setEdit({ id: v.id, studentName: v.studentName, treatment: v.treatment, outcome: v.outcome, parentNotified: v.parentNotified })}>Update</button>
                <button type="button" className="text-red-600 hover:underline" onClick={() => remove(v)}>Remove</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {form && (
        <Modal title="Record a visit" onClose={() => setForm(null)}>
          <form onSubmit={save} className="space-y-3">
            <div><label className={labelCls}>Student</label><Picker url="/api/sickbay/students" toOption={studentOption} value={form.who} onChange={(who) => setForm({ ...form, who })} /></div>
            <div><label className={labelCls}>Date</label><input type="date" className={inputCls} max={today()} value={form.visitedAt} onChange={e => setForm({ ...form, visitedAt: e.target.value })} required /></div>
            <div><label className={labelCls}>Complaint</label><textarea className={inputCls} rows={3} maxLength={1000} value={form.complaint} onChange={e => setForm({ ...form, complaint: e.target.value })} required /></div>
            <div><label className={labelCls}>Treatment given</label><textarea className={inputCls} rows={2} maxLength={1000} value={form.treatment} onChange={e => setForm({ ...form, treatment: e.target.value })} /></div>
            <div><label className={labelCls}>Outcome</label>
              <select className={inputCls} value={form.outcome} onChange={e => setForm({ ...form, outcome: e.target.value })}>{outcomes.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
            <label className="flex items-center gap-2 text-sm text-gray-800"><input type="checkbox" checked={form.parentNotified} onChange={e => setForm({ ...form, parentNotified: e.target.checked })} /> Parent has been informed</label>
            <div className="flex justify-end gap-2"><button type="button" className={btnGhost} onClick={() => setForm(null)}>Cancel</button><button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Saving…' : 'Save'}</button></div>
          </form>
        </Modal>
      )}

      {edit && (
        <Modal title={`Update: ${edit.studentName}`} onClose={() => setEdit(null)}>
          <form onSubmit={saveEdit} className="space-y-3">
            <div><label className={labelCls}>Treatment given</label><textarea className={inputCls} rows={3} maxLength={1000} value={edit.treatment} onChange={e => setEdit({ ...edit, treatment: e.target.value })} /></div>
            <div><label className={labelCls}>Outcome</label>
              <select className={inputCls} value={edit.outcome} onChange={e => setEdit({ ...edit, outcome: e.target.value })}>{outcomes.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
            <label className="flex items-center gap-2 text-sm text-gray-800"><input type="checkbox" checked={!!edit.parentNotified} onChange={e => setEdit({ ...edit, parentNotified: e.target.checked })} /> Parent has been informed</label>
            <div className="flex justify-end gap-2"><button type="button" className={btnGhost} onClick={() => setEdit(null)}>Cancel</button><button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Saving…' : 'Save'}</button></div>
          </form>
        </Modal>
      )}
    </div>
  );
};

export default Sickbay;
