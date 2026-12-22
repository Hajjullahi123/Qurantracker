import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api';

const LEVEL = {
  high: { label: 'Needs a conversation', dot: 'bg-red-500', badge: 'bg-red-50 text-red-700' },
  watch: { label: 'Keep an eye on', dot: 'bg-amber-500', badge: 'bg-amber-50 text-amber-700' }
};

// Students whose attendance, marks or fees suggest they may be struggling. A starting point for a conversation, not a verdict.
const EarlyWarning = () => {
  const [state, setState] = useState({ loading: true, failed: false, term: null, items: [], total: 0 });
  const [classFilter, setClassFilter] = useState('');
  const [level, setLevel] = useState('');

  const load = useCallback(async () => {
    setState(s => ({ ...s, loading: true, failed: false }));
    try {
      const res = await api.get('/api/early-warning');
      if (!res.ok) throw new Error();
      const data = await res.json();
      setState({ loading: false, failed: false, term: data.term, items: data.items || [], total: data.total || 0 });
    } catch {
      setState(s => ({ ...s, loading: false, failed: true }));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const classes = useMemo(() => [...new Set(state.items.map(i => i.className).filter(Boolean))].sort(), [state.items]);
  const shown = state.items.filter(i => (!classFilter || i.className === classFilter) && (!level || i.level === level));
  const input = 'border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:ring-4 focus:ring-primary/10 focus:border-primary outline-none bg-white';

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl sm:text-2xl font-black text-gray-900">Students to watch</h1>
        <p className="text-xs sm:text-sm text-gray-500">
          {state.term ? `${state.term.name}. ` : ''}Based on attendance over the last 30 days, marks compared with last term, and low averages. It points to students who may need support; it decides nothing.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <select className={input} value={classFilter} onChange={e => setClassFilter(e.target.value)} aria-label="Class">
          <option value="">All classes</option>
          {classes.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className={input} value={level} onChange={e => setLevel(e.target.value)} aria-label="Level">
          <option value="">All levels</option>
          <option value="high">Needs a conversation</option>
          <option value="watch">Keep an eye on</option>
        </select>
      </div>

      {state.loading ? (
        <div className="space-y-3">{[0, 1, 2].map(i => <div key={i} className="h-20 rounded-2xl bg-gray-100 animate-pulse" />)}</div>
      ) : state.failed ? (
        <div className="bg-white rounded-2xl border border-gray-100 p-6 text-sm text-gray-600">
          Could not load the list. <button type="button" className="font-bold text-primary" onClick={load}>Try again</button>
        </div>
      ) : shown.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center text-sm text-gray-500">
          {state.items.length === 0 ? 'No student is flagged right now.' : 'No student matches these filters.'}
        </div>
      ) : (
        <>
          {state.total > state.items.length && (
            <p className="text-xs text-gray-500">Showing the {state.items.length} students with the strongest signals out of {state.total}.</p>
          )}
          <ul className="space-y-3">
            {shown.map(s => {
              const tone = LEVEL[s.level] || LEVEL.watch;
              return (
                <li key={s.studentId} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`w-2.5 h-2.5 rounded-full ${tone.dot}`} aria-hidden="true" />
                    <span className="font-bold text-gray-900">{s.name}</span>
                    <span className="text-xs text-gray-500">{[s.admissionNumber, s.className].filter(Boolean).join(' · ')}</span>
                    <span className={`ml-auto text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${tone.badge}`}>{tone.label}</span>
                  </div>
                  <ul className="mt-2 space-y-1 text-sm text-gray-700 list-disc pl-5">
                    {s.reasons.map(r => <li key={r}>{r}</li>)}
                  </ul>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
};

export default EarlyWarning;
