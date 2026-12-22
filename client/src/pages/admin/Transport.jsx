import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { api } from '../../api';
import { Modal, Picker, PageHeader, Empty, Skeleton, inputCls, labelCls, btnPrimary, btnGhost, studentOption } from '../../components/ops/OpsUi';

const EMPTY = { name: '', vehicle: '', driverName: '', driverPhone: '', notes: '' };

// School transport: routes, vehicles, drivers and riders
const Transport = () => {
  const [routes, setRoutes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(null); // { route, riders, who, pickup }

  const load = useCallback(async () => {
    try {
      const res = await api.get('/api/transport/routes');
      if (!res.ok) throw new Error();
      setRoutes(await res.json());
    } catch { toast.error('Could not load the routes'); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const openRoute = async (route) => {
    try {
      const res = await api.get(`/api/transport/routes/${route.id}/students`);
      if (!res.ok) throw new Error();
      setOpen({ route, riders: await res.json(), who: null, pickup: '' });
    } catch { toast.error('Could not load the riders'); }
  };

  const save = async (e) => {
    e.preventDefault(); setSaving(true);
    try {
      const res = form.id ? await api.put(`/api/transport/routes/${form.id}`, form) : await api.post('/api/transport/routes', form);
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(out.error || 'Could not save'); setSaving(false); return; }
      toast.success('Saved'); setForm(null); load();
    } catch { toast.error('Could not save'); }
    setSaving(false);
  };
  const removeRoute = async (r) => {
    if (!window.confirm(`Remove route "${r.name}"? Its ${r.riders} rider${r.riders === 1 ? '' : 's'} will be taken off it.`)) return;
    try {
      const res = await api.delete(`/api/transport/routes/${r.id}`);
      if (!res.ok) throw new Error();
      toast.success('Removed'); load();
    } catch { toast.error('Could not remove'); }
  };
  const addRider = async () => {
    if (!open.who) { toast.error('Choose a student'); return; }
    try {
      const res = await api.post(`/api/transport/routes/${open.route.id}/students`, { studentId: open.who.id, pickupPoint: open.pickup });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(out.error || 'Could not add'); return; }
      toast.success(out.moved ? 'Moved from their previous route' : 'Added');
      await openRoute(open.route); load();
    } catch { toast.error('Could not add'); }
  };
  const dropRider = async (r) => {
    try {
      const res = await api.delete(`/api/transport/students/${r.studentId}`);
      if (!res.ok) throw new Error();
      await openRoute(open.route); load();
    } catch { toast.error('Could not remove'); }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Transport" subtitle="Routes, vehicles, drivers and which students ride each route. A student rides one route at a time."
        action={<button type="button" className={btnPrimary} onClick={() => setForm({ ...EMPTY })}>Add route</button>} />

      {loading ? <Skeleton /> : routes.length === 0 ? <Empty>No routes yet. Add the first one.</Empty> : (
        <ul className="space-y-3">
          {routes.map(r => (
            <li key={r.id} className="bg-white rounded-2xl border border-gray-200 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-bold text-gray-900 text-base">{r.name}</p>
                <p className="text-sm text-gray-700">{[r.vehicle, r.driverName, r.driverPhone].filter(Boolean).join(' · ') || 'No vehicle or driver recorded'}</p>
                <p className="text-sm font-semibold text-indigo-700 mt-1">{r.riders} rider{r.riders === 1 ? '' : 's'}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-sm font-semibold">
                <button type="button" className={btnPrimary} onClick={() => openRoute(r)}>Riders</button>
                <button type="button" className="text-indigo-600 hover:underline" onClick={() => setForm({ id: r.id, name: r.name, vehicle: r.vehicle, driverName: r.driverName, driverPhone: r.driverPhone, notes: r.notes })}>Edit</button>
                <button type="button" className="text-red-600 hover:underline" onClick={() => removeRoute(r)}>Remove</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {form && (
        <Modal title={form.id ? 'Edit route' : 'Add route'} onClose={() => setForm(null)}>
          <form onSubmit={save} className="space-y-3">
            <div><label className={labelCls}>Route name</label><input className={inputCls} maxLength={100} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required /></div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div><label className={labelCls}>Vehicle</label><input className={inputCls} maxLength={80} value={form.vehicle} onChange={e => setForm({ ...form, vehicle: e.target.value })} /></div>
              <div><label className={labelCls}>Driver</label><input className={inputCls} maxLength={100} value={form.driverName} onChange={e => setForm({ ...form, driverName: e.target.value })} /></div>
              <div><label className={labelCls}>Driver phone</label><input className={inputCls} maxLength={30} value={form.driverPhone} onChange={e => setForm({ ...form, driverPhone: e.target.value })} /></div>
            </div>
            <div><label className={labelCls}>Notes</label><textarea className={inputCls} rows={2} maxLength={500} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></div>
            <div className="flex justify-end gap-2"><button type="button" className={btnGhost} onClick={() => setForm(null)}>Cancel</button><button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Saving…' : 'Save'}</button></div>
          </form>
        </Modal>
      )}

      {open && (
        <Modal title={`${open.route.name}: riders`} onClose={() => setOpen(null)} wide>
          <div className="rounded-xl border border-indigo-100 bg-indigo-50 p-4 space-y-3">
            <label className={labelCls}>Add a student</label>
            <Picker url="/api/transport/students" toOption={studentOption} value={open.who} onChange={(who) => setOpen({ ...open, who })} />
            <input className={inputCls} placeholder="Pickup point (optional)" maxLength={100} value={open.pickup} onChange={e => setOpen({ ...open, pickup: e.target.value })} />
            <button type="button" className={btnPrimary} onClick={addRider}>Add to this route</button>
          </div>
          {open.riders.length === 0 ? <p className="text-sm text-gray-600 text-center py-3">No riders yet.</p> : (
            <ul className="divide-y divide-gray-100">
              {open.riders.map(r => (
                <li key={r.studentId} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-gray-900">{r.name}</p>
                    <p className="text-sm text-gray-700">{[r.admissionNumber, r.className, r.pickupPoint && `Pickup: ${r.pickupPoint}`].filter(Boolean).join(' · ')}</p>
                  </div>
                  <button type="button" className="text-sm font-semibold text-red-600 hover:underline" onClick={() => dropRider(r)}>Remove</button>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}
    </div>
  );
};

export default Transport;
