import React, { useEffect, useState } from 'react';
import { api } from '../../api';

export const inputCls = 'w-full bg-white border border-gray-300 rounded-xl px-3 py-2.5 text-base focus:ring-2 focus:ring-indigo-100 focus:border-indigo-500 outline-none';
export const labelCls = 'block text-sm font-semibold text-gray-700 mb-1';
export const btnPrimary = 'px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50';
export const btnGhost = 'px-4 py-2.5 rounded-xl text-sm font-semibold text-gray-700 hover:bg-gray-100';
export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export const PageHeader = ({ title, subtitle, action }) => (
  <div className="flex flex-wrap items-start justify-between gap-3">
    <div>
      <h1 className="text-xl sm:text-2xl font-bold text-gray-900">{title}</h1>
      {subtitle && <p className="text-sm text-gray-600 mt-1 max-w-2xl">{subtitle}</p>}
    </div>
    {action}
  </div>
);

export const Empty = ({ children }) => (
  <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center text-sm text-gray-600">{children}</div>
);

export const Skeleton = () => (
  <div className="space-y-3">{[0, 1, 2].map(i => <div key={i} className="h-20 rounded-2xl bg-gray-100 animate-pulse" />)}</div>
);

// White modal on a light backdrop, scrolls on small screens
export const Modal = ({ title, onClose, children, wide }) => (
  <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center">
    <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
    <div className={`relative w-full ${wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'} bg-white rounded-t-2xl sm:rounded-2xl p-5 sm:p-6 max-h-[92vh] overflow-y-auto space-y-4`}>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-xl font-bold text-gray-900">{title}</h2>
        <button type="button" onClick={onClose} className="text-sm font-semibold text-gray-600 px-3 py-1.5 rounded-lg hover:bg-gray-100">Close</button>
      </div>
      {children}
    </div>
  </div>
);

// Search-as-you-type picker. `url` takes ?q=; `toOption` maps a result to { key, label, sub }.
export const Picker = ({ url, toOption, value, onChange, placeholder = 'Type a name or admission number' }) => {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  useEffect(() => {
    const term = q.trim();
    if (value || term.length < 2) return undefined;
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const res = await api.get(`${url}?q=${encodeURIComponent(term)}`);
        if (alive && res.ok) setResults(await res.json());
      } catch { /* ignore */ }
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [q, url, value]);

  if (value) {
    return (
      <div className="flex items-center justify-between border border-gray-300 rounded-xl px-3 py-2.5 text-base">
        <span>{value.label}{value.sub ? <span className="text-sm text-gray-600"> · {value.sub}</span> : null}</span>
        <button type="button" className="text-sm font-semibold text-indigo-600" onClick={() => { onChange(null); setQ(''); setResults([]); }}>Change</button>
      </div>
    );
  }
  return (
    <>
      <input className={inputCls} placeholder={placeholder} value={q} onChange={e => { setQ(e.target.value); setResults([]); }} />
      {results.length > 0 && (
        <ul className="mt-1 border border-gray-200 rounded-xl divide-y divide-gray-100 bg-white">
          {results.map(r => {
            const o = toOption(r);
            return (
              <li key={o.key}>
                <button type="button" className="w-full text-left px-3 py-2.5 text-base hover:bg-gray-50" onClick={() => onChange(o)}>
                  {o.label} {o.sub && <span className="text-sm text-gray-600">{o.sub}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
};

export const studentOption = (s) => ({ key: s.id, id: s.id, label: s.name, sub: [s.admissionNumber, s.className].filter(Boolean).join(' · ') });
