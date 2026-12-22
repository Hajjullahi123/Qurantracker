import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiBell } from 'react-icons/fi';
import { api } from '../api';

const REFRESH_MS = 2 * 60 * 1000;

// Bell in the top bar. Shows how many things need attention and where to go for each.
const NotificationBell = () => {
  const navigate = useNavigate();
  const [data, setData] = useState({ total: 0, items: [] });
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const failedRef = useRef(false);

  const load = useCallback(async () => {
    if (failedRef.current || document.hidden) return;
    try {
      const res = await api.get('/api/dashboard/notifications');
      if (!res.ok) { failedRef.current = true; return; } // stop asking after an error, so no repeated error popups
      setData(await res.json());
    } catch {
      failedRef.current = true;
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const go = (link) => { setOpen(false); navigate(link); };

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        onClick={() => { setOpen(o => !o); if (!open) load(); }}
        className="relative p-2 rounded-xl text-gray-600 hover:bg-gray-100 hover:text-primary transition-colors"
        aria-label={data.total > 0 ? `${data.total} items need attention` : 'No new notifications'}
        aria-expanded={open}
      >
        <FiBell className="w-5 h-5" />
        {data.total > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
            {data.total > 99 ? '99+' : data.total}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-72 sm:w-80 max-w-[calc(100vw-1.5rem)] bg-white rounded-2xl shadow-xl border border-gray-100 z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 text-sm font-bold text-gray-800">Needs your attention</div>
          {data.items.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-gray-500">You are all caught up.</div>
          ) : (
            <ul className="max-h-80 overflow-y-auto divide-y divide-gray-50">
              {data.items.map(item => (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => go(item.link)}
                    className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-gray-50 transition-colors"
                  >
                    <span className="min-w-[28px] h-7 px-2 rounded-full bg-primary/10 text-primary text-xs font-bold flex items-center justify-center">{item.count}</span>
                    <span className="text-sm text-gray-700">{item.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
