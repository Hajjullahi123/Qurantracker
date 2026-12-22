import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiSearch, FiUser, FiUsers, FiFileText } from 'react-icons/fi';
import { api } from '../api';

const SEARCH_ROLES = ['admin', 'sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin'];

// Ctrl+K (or the search button in the top bar): jump to any page in the menu, or find a student or class by name.
// `pages` is the list [{ label, path }] built from the menu the person already sees, so it never offers a page they cannot open.
const CommandPalette = ({ open, onClose, pages, role }) => {
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState({ students: [], classes: [] });
  const [active, setActive] = useState(0);
  const canSearchPeople = SEARCH_ROLES.includes(role);

  useEffect(() => {
    if (open) {
      setQuery(''); setFound({ students: [], classes: [] }); setActive(0);
      setTimeout(() => inputRef.current && inputRef.current.focus(), 30);
    }
  }, [open]);

  // Ask the server for people, a moment after typing stops
  useEffect(() => {
    if (!open || !canSearchPeople) return undefined;
    const q = query.trim();
    if (q.length < 2) { setFound({ students: [], classes: [] }); return undefined; }
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const res = await api.get(`/api/search?q=${encodeURIComponent(q)}`);
        if (!alive || !res.ok) return;
        setFound(await res.json());
      } catch { /* the page list still works */ }
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [query, open, canSearchPeople]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = [];
    (found.students || []).forEach(s => list.push({
      key: `s${s.id}`, icon: FiUser, title: s.name,
      sub: [s.admissionNumber, s.className, s.status && s.status !== 'active' ? s.status : ''].filter(Boolean).join(' · '),
      go: `/dashboard/student-management?q=${encodeURIComponent(s.admissionNumber || s.name)}`
    }));
    (found.classes || []).forEach(c => list.push({
      key: `c${c.id}`, icon: FiUsers, title: c.name, sub: 'Class',
      go: `/dashboard/student-management?q=${encodeURIComponent(c.name)}`
    }));
    const pageHits = (q ? pages.filter(p => p.label.toLowerCase().includes(q)) : pages).slice(0, q ? 8 : 10);
    pageHits.forEach(p => list.push({ key: `p${p.path}`, icon: FiFileText, title: p.label, sub: 'Page', go: p.path }));
    return list;
  }, [query, found, pages]);

  useEffect(() => { setActive(0); }, [query, found]);

  if (!open) return null;

  const choose = (row) => { if (!row) return; onClose(); navigate(row.go); };
  const onKeyDown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, rows.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(rows[active]); }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center pt-[8vh] px-3" role="dialog" aria-modal="true" aria-label="Quick search">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative w-full max-w-xl bg-white rounded-2xl shadow-2xl overflow-hidden" onKeyDown={onKeyDown}>
        <div className="flex items-center gap-3 px-4 border-b border-gray-100">
          <FiSearch className="w-5 h-5 text-gray-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={canSearchPeople ? 'Search a student, a class or a page…' : 'Search a page…'}
            className="w-full py-4 text-base outline-none bg-transparent"
            autoComplete="off"
            spellCheck="false"
          />
          <kbd className="hidden sm:block text-[10px] font-bold text-gray-400 border border-gray-200 rounded px-1.5 py-0.5">Esc</kbd>
        </div>
        <ul className="max-h-[60vh] overflow-y-auto py-2">
          {rows.length === 0 ? (
            <li className="px-4 py-6 text-sm text-gray-500 text-center">Nothing found for “{query.trim()}”.</li>
          ) : rows.map((r, i) => (
            <li key={r.key}>
              <button
                type="button"
                onClick={() => choose(r)}
                onMouseEnter={() => setActive(i)}
                className={`w-full flex items-center gap-3 px-4 py-2.5 text-left ${i === active ? 'bg-primary/10' : 'hover:bg-gray-50'}`}
              >
                <r.icon className="w-4 h-4 text-gray-400 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-gray-900 truncate">{r.title}</span>
                  {r.sub && <span className="block text-xs text-gray-500 truncate">{r.sub}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};

export default CommandPalette;
