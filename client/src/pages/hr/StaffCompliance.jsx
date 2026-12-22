import React, { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { api } from '../../api';

const STATE_STYLE = {
  valid: 'bg-green-50 text-green-800 border-green-200',
  'no-expiry': 'bg-gray-50 text-gray-700 border-gray-200',
  expiring: 'bg-yellow-50 text-yellow-800 border-yellow-200',
  expired: 'bg-red-50 text-red-800 border-red-200'
};
const STATE_LABEL = { valid: 'Valid', 'no-expiry': 'No expiry', expiring: 'Expiring soon', expired: 'Expired' };
const fmt = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const toInput = (iso) => (iso ? new Date(iso).toISOString().slice(0, 10) : '');
const EMPTY = { kind: 'qualification', title: '', issuer: '', reference: '', issuedAt: '', expiresAt: '', notes: '', verified: false };

// Staff compliance file: what each staff member has on record, what is missing, and what is about to expire.
const StaffCompliance = () => {
  const [summary, setSummary] = useState(null);
  const [options, setOptions] = useState({ kinds: [] });
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null); // { staff, items } | null
  const [form, setForm] = useState(null); // item being added or edited
  const [saving, setSaving] = useState(false);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/api/staff-compliance/summary');
      if (!res.ok) throw new Error();
      setSummary(await res.json());
    } catch { toast.error('Could not load the staff files'); }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadSummary();
    (async () => {
      try { const res = await api.get('/api/staff-compliance/options'); if (res.ok) setOptions(await res.json()); } catch { /* defaults */ }
    })();
  }, [loadSummary]);

  const openFile = async (userId) => {
    try {
      const res = await api.get(`/api/staff-compliance/staff/${userId}`);
      if (!res.ok) throw new Error();
      setOpen(await res.json()); setForm(null);
    } catch { toast.error('Could not open the file'); }
  };

  const rows = useMemo(() => {
    const list = summary ? summary.staff : [];
    const term = q.trim().toLowerCase();
    return list.filter(r => {
      if (term && !r.name.toLowerCase().includes(term)) return false;
      if (filter === 'expired') return r.expired > 0;
      if (filter === 'expiring') return r.expiring > 0;
      if (filter === 'incomplete') return !r.complete;
      return true;
    });
  }, [summary, filter, q]);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body = { ...form, issuedAt: form.issuedAt || null, expiresAt: form.expiresAt || null };
      const res = form.id
        ? await api.put(`/api/staff-compliance/${form.id}`, body)
        : await api.post('/api/staff-compliance', { ...body, userId: open.staff.id });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(out.error || 'Could not save'); setSaving(false); return; }
      toast.success('Saved');
      await openFile(open.staff.id);
      loadSummary();
    } catch { toast.error('Could not save'); }
    setSaving(false);
  };

  const remove = async (item) => {
    if (!window.confirm(`Remove "${item.title}" from this file? It is hidden and logged.`)) return;
    try {
      const res = await api.delete(`/api/staff-compliance/${item.id}`);
      if (!res.ok) throw new Error();
      toast.success('Removed');
      await openFile(open.staff.id);
      loadSummary();
    } catch { toast.error('Could not remove'); }
  };

  const input = 'w-full bg-white border border-gray-300 rounded-xl px-3 py-2.5 text-base focus:ring-2 focus:ring-indigo-100 focus:border-indigo-500 outline-none';
  const label = 'block text-sm font-semibold text-gray-700 mb-1';
  const t = summary ? summary.totals : null;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Staff compliance file</h1>
        <p className="text-sm text-gray-600 mt-1">
          Identity and background checks, references, qualifications, registrations and training for every staff member. Confidential: every view and change is logged.
        </p>
      </div>

      {t && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            ['Staff', t.staff, 'text-gray-900', 'all'],
            ['Complete files', t.complete, 'text-green-700', 'all'],
            ['Expiring soon', t.withExpiring, 'text-yellow-700', 'expiring'],
            ['With expired items', t.withExpired, 'text-red-700', 'expired']
          ].map(([name, n, color, f]) => (
            <button key={name} type="button" onClick={() => setFilter(f)} className="text-left bg-white rounded-2xl border border-gray-200 p-4 hover:border-indigo-300">
              <p className={`text-2xl font-bold ${color}`}>{n}</p>
              <p className="text-sm text-gray-700 mt-0.5">{name}</p>
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <input className={`${input} !w-auto flex-1 min-w-[12rem]`} placeholder="Search by name" value={q} onChange={e => setQ(e.target.value)} aria-label="Search staff" />
        <select className={`${input} !w-auto`} value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter">
          <option value="all">All staff</option>
          <option value="incomplete">Incomplete files</option>
          <option value="expiring">Expiring soon</option>
          <option value="expired">Expired items</option>
        </select>
      </div>

      {loading ? (
        <div className="space-y-3">{[0, 1, 2].map(i => <div key={i} className="h-20 rounded-2xl bg-gray-100 animate-pulse" />)}</div>
      ) : rows.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center text-sm text-gray-600">No staff match.</div>
      ) : (
        <ul className="space-y-3">
          {rows.map(r => (
            <li key={r.userId} className="bg-white rounded-2xl border border-gray-200 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-bold text-gray-900 text-base">{r.name} <span className="text-sm font-normal text-gray-600 capitalize">{r.role.replace('_', ' ')}</span></p>
                <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs font-semibold">
                  {r.complete && <span className="px-2 py-0.5 rounded-full border bg-green-50 text-green-800 border-green-200">Complete</span>}
                  {r.expired > 0 && <span className="px-2 py-0.5 rounded-full border bg-red-50 text-red-800 border-red-200">{r.expired} expired</span>}
                  {r.expiring > 0 && <span className="px-2 py-0.5 rounded-full border bg-yellow-50 text-yellow-800 border-yellow-200">{r.expiring} expiring soon</span>}
                  {r.missing.length > 0 && <span className="px-2 py-0.5 rounded-full border bg-gray-50 text-gray-800 border-gray-200">Missing: {r.missing.join(', ')}</span>}
                  <span className="px-2 py-0.5 text-gray-600">{r.items} on file</span>
                </div>
              </div>
              <button type="button" onClick={() => openFile(r.userId)} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700">Open file</button>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => { setOpen(null); setForm(null); }} />
          <div className="relative w-full sm:max-w-2xl bg-white rounded-t-2xl sm:rounded-2xl p-5 sm:p-6 max-h-[92vh] overflow-y-auto space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-gray-900">{open.staff.name}</h2>
                <p className="text-sm text-gray-600 capitalize">{open.staff.role.replace('_', ' ')}</p>
              </div>
              <button type="button" className="text-sm font-semibold text-gray-600 px-3 py-1.5 rounded-lg hover:bg-gray-100" onClick={() => { setOpen(null); setForm(null); }}>Close</button>
            </div>

            {!form && (
              <button type="button" onClick={() => setForm({ ...EMPTY })} className="px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700">Add item</button>
            )}

            {form && (
              <form onSubmit={save} className="rounded-xl border border-indigo-100 bg-indigo-50 p-4 space-y-3">
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className={label}>Kind</label>
                    <select className={input} value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value })}>
                      {options.kinds.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={label}>Title</label>
                    <input className={input} maxLength={150} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} required />
                  </div>
                  <div>
                    <label className={label}>Issued by</label>
                    <input className={input} maxLength={150} value={form.issuer} onChange={e => setForm({ ...form, issuer: e.target.value })} />
                  </div>
                  <div>
                    <label className={label}>Reference or number</label>
                    <input className={input} maxLength={100} value={form.reference} onChange={e => setForm({ ...form, reference: e.target.value })} />
                  </div>
                  <div>
                    <label className={label}>Issue date</label>
                    <input type="date" className={input} value={form.issuedAt} onChange={e => setForm({ ...form, issuedAt: e.target.value })} />
                  </div>
                  <div>
                    <label className={label}>Expiry date</label>
                    <input type="date" className={input} value={form.expiresAt} onChange={e => setForm({ ...form, expiresAt: e.target.value })} />
                  </div>
                </div>
                <div>
                  <label className={label}>Notes</label>
                  <textarea className={input} rows={2} maxLength={1000} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} />
                </div>
                <label className="flex items-center gap-2 text-sm text-gray-800">
                  <input type="checkbox" checked={!!form.verified} onChange={e => setForm({ ...form, verified: e.target.checked })} /> I have seen the original and verified it
                </label>
                <div className="flex justify-end gap-2">
                  <button type="button" className="px-4 py-2.5 rounded-xl text-sm font-semibold text-gray-700 hover:bg-white" onClick={() => setForm(null)}>Cancel</button>
                  <button type="submit" disabled={saving} className="px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button>
                </div>
              </form>
            )}

            {open.items.length === 0 ? (
              <p className="text-sm text-gray-600 py-4 text-center">Nothing on file yet.</p>
            ) : (
              <ul className="space-y-3">
                {open.items.map(i => (
                  <li key={i.id} className="rounded-xl border border-gray-200 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-gray-900">{i.title}</span>
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${STATE_STYLE[i.state]}`}>{STATE_LABEL[i.state]}</span>
                      {i.verifiedAt && <span className="text-xs font-semibold text-green-700">Verified {fmt(i.verifiedAt)}</span>}
                    </div>
                    <p className="text-sm text-gray-700 mt-1">
                      {i.kindLabel}{i.issuer ? ` · ${i.issuer}` : ''}{i.reference ? ` · ${i.reference}` : ''}
                    </p>
                    {(i.issuedAt || i.expiresAt) && (
                      <p className="text-sm text-gray-700">{i.issuedAt ? `Issued ${fmt(i.issuedAt)}` : ''}{i.issuedAt && i.expiresAt ? ' · ' : ''}{i.expiresAt ? `Expires ${fmt(i.expiresAt)}` : ''}</p>
                    )}
                    {i.notes && <p className="text-sm text-gray-800 mt-1 whitespace-pre-line">{i.notes}</p>}
                    <div className="mt-2 flex gap-4 text-sm font-semibold">
                      <button type="button" className="text-indigo-600 hover:underline" onClick={() => setForm({ id: i.id, kind: i.kind, title: i.title, issuer: i.issuer, reference: i.reference, issuedAt: toInput(i.issuedAt), expiresAt: toInput(i.expiresAt), notes: i.notes, verified: !!i.verifiedAt })}>Edit</button>
                      <button type="button" className="text-red-600 hover:underline" onClick={() => remove(i)}>Remove</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default StaffCompliance;
