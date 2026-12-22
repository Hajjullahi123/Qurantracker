import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { api } from '../../api';
import { Modal, PageHeader, Empty, Skeleton, inputCls, labelCls, btnPrimary, btnGhost, fmtDate } from '../../components/ops/OpsUi';

const EMPTY = { name: '', category: '', location: '', unit: '', quantity: 0, minQuantity: 0 };

// School inventory: stock levels with a record of every change
const Inventory = () => {
  const [items, setItems] = useState([]);
  const [q, setQ] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);
  const [move, setMove] = useState(null); // { item, direction: 'in'|'out', amount, reason }
  const [history, setHistory] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get(`/api/inventory/items?q=${encodeURIComponent(q.trim())}${lowOnly ? '&low=1' : ''}`);
      if (!res.ok) throw new Error();
      setItems(await res.json());
    } catch { toast.error('Could not load the items'); }
  }, [q, lowOnly]);
  useEffect(() => { const t = setTimeout(async () => { setLoading(true); await load(); setLoading(false); }, 250); return () => clearTimeout(t); }, [load]);

  const save = async (e) => {
    e.preventDefault(); setSaving(true);
    try {
      const body = form.id
        ? { name: form.name, category: form.category, location: form.location, unit: form.unit, minQuantity: Number(form.minQuantity) }
        : { ...form, quantity: Number(form.quantity), minQuantity: Number(form.minQuantity) };
      const res = form.id ? await api.put(`/api/inventory/items/${form.id}`, body) : await api.post('/api/inventory/items', body);
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(out.error || 'Could not save'); setSaving(false); return; }
      toast.success('Saved'); setForm(null); load();
    } catch { toast.error('Could not save'); }
    setSaving(false);
  };
  const doMove = async (e) => {
    e.preventDefault(); setSaving(true);
    try {
      const n = Number(move.amount);
      const res = await api.post(`/api/inventory/items/${move.item.id}/move`, { change: move.direction === 'out' ? -n : n, reason: move.reason });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(out.error || 'Could not record'); setSaving(false); return; }
      toast.success(`Now ${out.quantity}${out.unit ? ` ${out.unit}` : ''}`); setMove(null); load();
    } catch { toast.error('Could not record'); }
    setSaving(false);
  };
  const remove = async (i) => {
    if (!window.confirm(`Remove "${i.name}" from the inventory?`)) return;
    try { const res = await api.delete(`/api/inventory/items/${i.id}`); if (!res.ok) throw new Error(); toast.success('Removed'); load(); } catch { toast.error('Could not remove'); }
  };
  const showHistory = async (i) => {
    try {
      const res = await api.get(`/api/inventory/items/${i.id}/movements`);
      if (!res.ok) throw new Error();
      setHistory({ item: i, rows: await res.json() });
    } catch { toast.error('Could not load the history'); }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Inventory" subtitle="Supplies and equipment with stock levels. Stock changes are recorded with a reason, and an item flags when it reaches its reorder level."
        action={<button type="button" className={btnPrimary} onClick={() => setForm({ ...EMPTY })}>Add item</button>} />

      <div className="flex flex-wrap gap-2 items-center">
        <input className={`${inputCls} !w-auto flex-1 min-w-[12rem]`} placeholder="Search name, category or location" value={q} onChange={e => setQ(e.target.value)} aria-label="Search items" />
        <label className="flex items-center gap-2 text-sm font-semibold text-gray-800"><input type="checkbox" checked={lowOnly} onChange={e => setLowOnly(e.target.checked)} /> Low stock only</label>
      </div>

      {loading ? <Skeleton /> : items.length === 0 ? <Empty>{lowOnly ? 'Nothing is low on stock.' : 'No items yet. Add the first one.'}</Empty> : (
        <ul className="space-y-3">
          {items.map(i => (
            <li key={i.id} className={`bg-white rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${i.low ? 'border-yellow-300' : 'border-gray-200'}`}>
              <div className="min-w-0">
                <p className="font-bold text-gray-900 text-base">{i.name}</p>
                <p className="text-sm text-gray-700">{[i.category, i.location].filter(Boolean).join(' · ') || 'No category or location'}</p>
                <p className="mt-1 text-sm">
                  <span className="text-xl font-bold text-gray-900">{i.quantity}</span> <span className="text-gray-700">{i.unit}</span>
                  {i.minQuantity > 0 && <span className="text-gray-600"> · reorder at {i.minQuantity}</span>}
                  {i.low && <span className="ml-2 text-xs font-semibold px-2 py-0.5 rounded-full border bg-yellow-50 text-yellow-800 border-yellow-200">Low stock</span>}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-sm font-semibold">
                <button type="button" className={btnPrimary} onClick={() => setMove({ item: i, direction: 'in', amount: 1, reason: '' })}>Stock in or out</button>
                <button type="button" className="text-indigo-600 hover:underline" onClick={() => showHistory(i)}>History</button>
                <button type="button" className="text-indigo-600 hover:underline" onClick={() => setForm({ id: i.id, name: i.name, category: i.category, location: i.location, unit: i.unit, minQuantity: i.minQuantity })}>Edit</button>
                <button type="button" className="text-red-600 hover:underline" onClick={() => remove(i)}>Remove</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {form && (
        <Modal title={form.id ? 'Edit item' : 'Add item'} onClose={() => setForm(null)}>
          <form onSubmit={save} className="space-y-3">
            <div><label className={labelCls}>Name</label><input className={inputCls} maxLength={120} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required /></div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div><label className={labelCls}>Category</label><input className={inputCls} maxLength={60} value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} /></div>
              <div><label className={labelCls}>Location</label><input className={inputCls} maxLength={80} value={form.location} onChange={e => setForm({ ...form, location: e.target.value })} /></div>
              <div><label className={labelCls}>Unit (boxes, pieces…)</label><input className={inputCls} maxLength={20} value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} /></div>
              {!form.id && <div><label className={labelCls}>Opening stock</label><input type="number" min={0} className={inputCls} value={form.quantity} onChange={e => setForm({ ...form, quantity: e.target.value })} /></div>}
              <div><label className={labelCls}>Reorder level</label><input type="number" min={0} className={inputCls} value={form.minQuantity} onChange={e => setForm({ ...form, minQuantity: e.target.value })} /></div>
            </div>
            <div className="flex justify-end gap-2"><button type="button" className={btnGhost} onClick={() => setForm(null)}>Cancel</button><button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Saving…' : 'Save'}</button></div>
          </form>
        </Modal>
      )}

      {move && (
        <Modal title={`${move.item.name}: ${move.item.quantity} in stock`} onClose={() => setMove(null)}>
          <form onSubmit={doMove} className="space-y-3">
            <div className="flex gap-2">
              {[['in', 'Stock in'], ['out', 'Stock out']].map(([k, label]) => (
                <button key={k} type="button" onClick={() => setMove({ ...move, direction: k })}
                  className={`px-4 py-2 rounded-xl text-sm font-semibold ${move.direction === k ? 'bg-indigo-600 text-white' : 'bg-white border border-gray-300 text-gray-800'}`}>{label}</button>
              ))}
            </div>
            <div><label className={labelCls}>How many</label><input type="number" min={1} className={inputCls} value={move.amount} onChange={e => setMove({ ...move, amount: e.target.value })} required /></div>
            <div><label className={labelCls}>Reason</label><input className={inputCls} maxLength={200} placeholder={move.direction === 'out' ? 'Issued to JSS 1' : 'Delivery from supplier'} value={move.reason} onChange={e => setMove({ ...move, reason: e.target.value })} required /></div>
            <div className="flex justify-end gap-2"><button type="button" className={btnGhost} onClick={() => setMove(null)}>Cancel</button><button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Saving…' : 'Record'}</button></div>
          </form>
        </Modal>
      )}

      {history && (
        <Modal title={`${history.item.name}: history`} onClose={() => setHistory(null)} wide>
          {history.rows.length === 0 ? <p className="text-sm text-gray-600 text-center py-3">No changes recorded.</p> : (
            <ul className="divide-y divide-gray-100">
              {history.rows.map(m => (
                <li key={m.id} className="py-3 flex items-center justify-between gap-3">
                  <div><p className="font-semibold text-gray-900">{m.reason}</p><p className="text-sm text-gray-700">{fmtDate(m.at)}</p></div>
                  <p className="text-right"><span className={`font-bold ${m.change > 0 ? 'text-green-700' : 'text-red-700'}`}>{m.change > 0 ? '+' : ''}{m.change}</span><span className="block text-sm text-gray-700">now {m.quantityAfter}</span></p>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}
    </div>
  );
};

export default Inventory;
