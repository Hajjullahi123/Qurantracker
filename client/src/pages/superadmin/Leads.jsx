import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../api';
import toast from 'react-hot-toast';

const STATUS_LABELS = {
  new: 'New',
  contacted: 'Contacted',
  demo_booked: 'Demo booked',
  demo_done: 'Demo done',
  pilot: 'Pilot',
  paying: 'Paying',
  lost: 'Lost',
  spam: 'Spam'
};
const STATUS_STYLE = {
  new: 'bg-blue-100 text-blue-800',
  contacted: 'bg-amber-100 text-amber-900',
  demo_booked: 'bg-indigo-100 text-indigo-800',
  demo_done: 'bg-purple-100 text-purple-800',
  pilot: 'bg-teal-100 text-teal-800',
  paying: 'bg-green-100 text-green-800',
  lost: 'bg-gray-200 text-gray-700',
  spam: 'bg-red-100 text-red-800'
};

// Nigerian numbers are usually typed 0803...; WhatsApp links need the country code.
const waNumber = (phone) => {
  const d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('234')) return d;
  if (d.startsWith('0')) return `234${d.slice(1)}`;
  return d;
};

const when = (value) => {
  const d = new Date(value);
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 30) return `${days} days ago`;
  return d.toLocaleDateString();
};

const Leads = () => {
  const [leads, setLeads] = useState([]);
  const [counts, setCounts] = useState({});
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState({});

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (search.trim()) params.set('q', search.trim());
      const res = await api.get(`/api/superadmin/leads?${params.toString()}`);
      if (!res.ok) throw new Error();
      const data = await res.json();
      setLeads(data.leads || []);
      setCounts(data.counts || {});
      setNotes(Object.fromEntries((data.leads || []).map(l => [l.id, l.internalNote || ''])));
    } catch (e) {
      toast.error('Could not load leads');
    } finally {
      setLoading(false);
    }
  }, [status, search]);

  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  const update = async (id, body, okMessage) => {
    try {
      const res = await api.patch(`/api/superadmin/leads/${id}`, body);
      if (!res.ok) throw new Error();
      toast.success(okMessage);
      load();
    } catch (e) {
      toast.error('Could not save');
    }
  };

  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-6 pb-24 lg:pb-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Sales Leads</h1>
        <p className="text-sm text-gray-600">Every demo or quote request from the marketing site, newest first.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setStatus('')}
          className={`px-3 py-1.5 rounded-full text-sm font-semibold border ${status === '' ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-700 border-gray-300'}`}
        >
          All ({total})
        </button>
        {Object.keys(STATUS_LABELS).map(s => (
          <button
            key={s}
            onClick={() => setStatus(s)}
            className={`px-3 py-1.5 rounded-full text-sm font-semibold border ${status === s ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-700 border-gray-300'}`}
          >
            {STATUS_LABELS[s]} ({counts[s] || 0})
          </button>
        ))}
      </div>

      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search school, name, email or phone"
        className="w-full sm:max-w-md px-4 py-2.5 border border-gray-300 rounded-lg text-gray-900 bg-white"
      />

      {loading ? (
        <p className="text-gray-600">Loading…</p>
      ) : leads.length === 0 ? (
        <div className="bg-white rounded-lg border border-gray-200 p-8 text-center text-gray-600">
          {total === 0 ? 'No requests yet. They appear here as soon as a visitor submits the form on the marketing site.' : 'No leads match this filter.'}
        </div>
      ) : (
        <div className="space-y-4">
          {leads.map(l => {
            const wa = waNumber(l.phone);
            const changed = (notes[l.id] || '') !== (l.internalNote || '');
            return (
              <div key={l.id} className="bg-white rounded-lg border border-gray-200 shadow-sm p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-gray-900">{l.schoolName}</h2>
                    <p className="text-sm text-gray-600">
                      {[l.fullName, l.role].filter(Boolean).join(' · ') || 'No name given'} · {when(l.createdAt)}
                      {l.kind === 'quick' ? ' · quick message' : ''}
                    </p>
                  </div>
                  <select
                    value={l.status}
                    onChange={(e) => update(l.id, { status: e.target.value }, 'Status updated')}
                    className={`px-3 py-1.5 rounded-lg text-sm font-semibold border-0 ${STATUS_STYLE[l.status] || 'bg-gray-100 text-gray-800'}`}
                    aria-label="Lead status"
                  >
                    {Object.entries(STATUS_LABELS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                  </select>
                </div>

                <dl className="mt-3 grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm text-gray-800">
                  {l.studentCount && <div><dt className="inline font-semibold">Students: </dt><dd className="inline">{l.studentCount}</dd></div>}
                  {l.bestTime && <div><dt className="inline font-semibold">Best time: </dt><dd className="inline">{l.bestTime}</dd></div>}
                  {l.services && <div className="sm:col-span-2"><dt className="inline font-semibold">Interested in: </dt><dd className="inline">{l.services}</dd></div>}
                  {l.notes && <div className="sm:col-span-2"><dt className="inline font-semibold">Their message: </dt><dd className="inline whitespace-pre-wrap">{l.notes}</dd></div>}
                </dl>

                <div className="mt-3 flex flex-wrap gap-2">
                  {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded-lg bg-green-600 text-white text-sm font-semibold">WhatsApp</a>}
                  {l.phone && <a href={`tel:${l.phone}`} className="px-3 py-1.5 rounded-lg bg-gray-800 text-white text-sm font-semibold">Call {l.phone}</a>}
                  {l.email && <a href={`mailto:${l.email}`} className="px-3 py-1.5 rounded-lg bg-white text-gray-800 border border-gray-300 text-sm font-semibold">Email</a>}
                </div>

                <div className="mt-3">
                  <label className="block text-xs font-semibold text-gray-600 mb-1" htmlFor={`note-${l.id}`}>Your private note</label>
                  <textarea
                    id={`note-${l.id}`}
                    rows={2}
                    maxLength={2000}
                    value={notes[l.id] ?? ''}
                    onChange={(e) => setNotes(n => ({ ...n, [l.id]: e.target.value }))}
                    placeholder="e.g. Called Thursday, wants to see CBT"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 bg-white"
                  />
                  {changed && (
                    <button onClick={() => update(l.id, { internalNote: notes[l.id] || '' }, 'Note saved')} className="mt-2 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-sm font-semibold">
                      Save note
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default Leads;
