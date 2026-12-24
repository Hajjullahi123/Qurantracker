import React, { useEffect, useRef, useState } from 'react';
import { api, API_BASE_URL } from '../../api';
import { t } from '../../i18n';

// Plays a saved recitation. Recordings kept by the app itself need the sign-in, which an <audio> tag cannot send,
// so they are fetched with it and played from memory. Older disk files and cloud links play directly.
const RecitationPlayer = ({ url, className = 'w-full h-9' }) => {
  const [blobUrl, setBlobUrl] = useState(null);
  const [state, setState] = useState('idle'); // idle | loading | error
  const current = useRef(null);
  const protectedPath = typeof url === 'string' && url.startsWith('/api/');

  useEffect(() => () => { if (current.current) URL.revokeObjectURL(current.current); }, []);
  useEffect(() => { // a different recording: forget the old one
    if (current.current) { URL.revokeObjectURL(current.current); current.current = null; }
    setBlobUrl(null); setState('idle');
  }, [url]);

  if (!url) return null;
  if (!protectedPath) {
    const src = /^https?:|^data:/.test(url) ? url : `${API_BASE_URL || ''}${url}`;
    return <audio controls preload="none" src={src} className={className} />;
  }
  if (blobUrl) return <audio controls autoPlay src={blobUrl} className={className} />;

  const load = async () => {
    setState('loading');
    try {
      const res = await api.get(url);
      if (!res.ok) throw new Error('x');
      const blob = await res.blob();
      current.current = URL.createObjectURL(blob);
      setBlobUrl(current.current);
    } catch { setState('error'); }
  };
  return (
    <button type="button" onClick={load} disabled={state === 'loading'}
      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 text-[11px] font-black uppercase tracking-widest hover:bg-emerald-100 disabled:opacity-60">
      <span aria-hidden="true">{state === 'loading' ? '…' : '▶'}</span>
      {state === 'loading' ? t("Loading") : state === 'error' ? t("Could not load. Try again") : t("Play recitation")}
    </button>
  );
};

export default RecitationPlayer;
