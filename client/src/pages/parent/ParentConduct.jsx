import React, { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { api } from '../../api';

const SEVERITY_LABEL = { minor: 'Minor', moderate: 'Moderate', serious: 'Serious' };
const SEVERITY_STYLE = {
  minor: 'bg-yellow-50 text-yellow-800 border-yellow-200',
  moderate: 'bg-orange-50 text-orange-800 border-orange-200',
  serious: 'bg-red-50 text-red-800 border-red-200'
};
const fmt = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

// Conduct notices the school has chosen to share with this parent. Read only, apart from "I have read this".
const ParentConduct = () => {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [child, setChild] = useState('');
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true); setFailed(false);
    try {
      const res = await api.get('/api/parent-conduct');
      if (!res.ok) throw new Error();
      setRows(await res.json());
    } catch { setFailed(true); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const children = useMemo(() => {
    const map = new Map();
    rows.forEach(r => map.set(r.studentId, r.studentName));
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [rows]);

  const shown = child ? rows.filter(r => String(r.studentId) === child) : rows;
  const unread = rows.filter(r => !r.seenAt).length;

  const markSeen = async (r) => {
    setBusyId(r.id);
    try {
      const res = await api.post(`/api/parent-conduct/${r.id}/seen`, {});
      if (!res.ok) throw new Error();
      setRows(list => list.map(x => (x.id === r.id ? { ...x, seenAt: new Date().toISOString() } : x)));
      window.dispatchEvent(new Event('conduct-seen'));
    } catch { toast.error('Could not save. Please try again.'); }
    setBusyId(null);
  };

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Conduct and welfare</h1>
        <p className="text-sm text-gray-600 mt-1">
          Notices the school has shared with you about your child's behaviour and achievements.
          {unread > 0 && <span className="ml-1 font-semibold text-indigo-700">{unread} not yet read.</span>}
        </p>
      </div>

      {children.length > 1 && (
        <select value={child} onChange={e => setChild(e.target.value)} aria-label="Child"
          className="border border-gray-300 rounded-xl px-3 py-2.5 text-base bg-white focus:ring-2 focus:ring-indigo-100 focus:border-indigo-500 outline-none">
          <option value="">All my children</option>
          {children.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      )}

      {loading ? (
        <div className="space-y-3">{[0, 1].map(i => <div key={i} className="h-28 rounded-2xl bg-gray-100 animate-pulse" />)}</div>
      ) : failed ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-6 text-center">
          <p className="text-sm text-gray-700">Could not load your notices.</p>
          <button type="button" onClick={load} className="mt-3 px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold">Try again</button>
        </div>
      ) : shown.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center text-sm text-gray-600">
          Nothing to show. When the school shares a conduct notice or a commendation, it will appear here.
        </div>
      ) : (
        <ul className="space-y-4">
          {shown.map(r => {
            const praise = r.kind === 'commendation';
            return (
              <li key={r.id} className={`bg-white rounded-2xl border shadow-sm p-4 sm:p-5 ${r.seenAt ? 'border-gray-200' : 'border-indigo-300 ring-2 ring-indigo-100'}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-gray-900 text-base">{r.studentName}</span>
                  {r.className && <span className="text-sm text-gray-600">{r.className}</span>}
                  {!r.seenAt && <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-indigo-600 text-white">New</span>}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${praise ? 'bg-green-50 text-green-800 border-green-200' : 'bg-gray-50 text-gray-800 border-gray-200'}`}>
                    {praise ? 'Commendation' : 'Conduct notice'}
                  </span>
                  {r.severity && <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${SEVERITY_STYLE[r.severity]}`}>{SEVERITY_LABEL[r.severity]}</span>}
                  <span className="text-gray-700">{r.category} · {fmt(r.occurredAt)}</span>
                </div>
                <p className="mt-3 text-base text-gray-900 whitespace-pre-line break-words">{r.description}</p>
                {r.actionTaken && (
                  <p className="mt-3 text-sm text-gray-800"><span className="font-semibold">Action taken by the school:</span> {r.actionTaken}</p>
                )}
                {r.schoolNote && (
                  <div className="mt-3 rounded-xl bg-indigo-50 border border-indigo-100 p-3 text-sm text-gray-900">
                    <span className="font-semibold">Message from the school:</span> {r.schoolNote}
                  </div>
                )}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-gray-600">Shared on {fmt(r.sharedAt)}</span>
                  {r.seenAt ? (
                    <span className="text-xs font-semibold text-green-700">Read on {fmt(r.seenAt)}</span>
                  ) : (
                    <button type="button" disabled={busyId === r.id} onClick={() => markSeen(r)}
                      className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50">
                      {busyId === r.id ? 'Saving…' : 'I have read this'}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default ParentConduct;
