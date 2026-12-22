import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiCheckCircle, FiChevronRight, FiRefreshCw } from 'react-icons/fi';
import { api } from '../api';

const TONE = {
  high: { dot: 'bg-red-500', badge: 'bg-red-50 text-red-700', label: 'Urgent' },
  medium: { dot: 'bg-amber-500', badge: 'bg-amber-50 text-amber-700', label: 'To do' },
  info: { dot: 'bg-blue-400', badge: 'bg-blue-50 text-blue-700', label: 'For your information' }
};

// Home board for admins and principals: what needs doing today, each with a button to the place where it is done.
const AttentionBoard = () => {
  const [state, setState] = useState({ loading: true, failed: false, items: [] });

  const load = useCallback(async () => {
    try {
      const res = await api.get('/api/dashboard/attention');
      if (!res.ok) { setState({ loading: false, failed: true, items: [] }); return; }
      const data = await res.json();
      setState({ loading: false, failed: false, items: data.items || [] });
    } catch {
      setState({ loading: false, failed: true, items: [] });
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (state.failed) return null; // the headline cards above still work; no error noise on the home page

  return (
    <section className="bg-white rounded-2xl border border-gray-100 shadow-sm" aria-label="Needs attention">
      <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-gray-100">
        <h2 className="text-sm sm:text-base font-black text-gray-900">Needs attention</h2>
        <button
          type="button"
          onClick={() => { setState(s => ({ ...s, loading: true })); load(); }}
          className="p-2 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-50"
          aria-label="Refresh"
        >
          <FiRefreshCw className={`w-4 h-4 ${state.loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {state.loading && state.items.length === 0 ? (
        <div className="p-5 space-y-3" aria-hidden="true">
          {[0, 1, 2].map(i => <div key={i} className="h-10 rounded-xl bg-gray-100 animate-pulse" />)}
        </div>
      ) : state.items.length === 0 ? (
        <div className="flex items-center gap-3 px-4 sm:px-5 py-6 text-sm text-gray-600">
          <FiCheckCircle className="w-5 h-5 text-green-500 shrink-0" />
          <span>All clear. Nothing needs your attention right now.</span>
        </div>
      ) : (
        <ul className="divide-y divide-gray-100">
          {state.items.map(item => {
            const tone = TONE[item.severity] || TONE.info;
            return (
              <li key={item.key}>
                <Link
                  to={item.link}
                  className="flex items-start gap-3 px-4 sm:px-5 py-3 hover:bg-gray-50 transition-colors"
                >
                  <span className={`mt-1.5 w-2.5 h-2.5 rounded-full shrink-0 ${tone.dot}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-gray-900">{item.title}</span>
                    {item.detail && <span className="block text-xs text-gray-500 mt-0.5 break-words">{item.detail}</span>}
                    <span className={`inline-block mt-1.5 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${tone.badge}`}>{tone.label}</span>
                  </span>
                  <span className="hidden sm:flex items-center gap-1 text-xs font-bold text-primary shrink-0 mt-0.5">
                    {item.action}<FiChevronRight className="w-4 h-4" />
                  </span>
                  <FiChevronRight className="sm:hidden w-4 h-4 text-gray-300 shrink-0 mt-1" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export default AttentionBoard;
