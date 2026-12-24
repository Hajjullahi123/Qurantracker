import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api';
import { t } from '../../i18n';

// Buttons a guest needs. Recording, live streaming, inviting and security settings are left out on purpose.
const TOOLBAR = ['microphone', 'camera', 'desktop', 'fullscreen', 'chat', 'raisehand', 'tileview', 'participants-pane', 'settings', 'hangup'];

const loadScript = src => new Promise((resolve, reject) => {
  const existing = document.querySelector(`script[data-live-src="${src}"]`);
  if (existing && window.JitsiMeetExternalAPI) return resolve();
  const el = document.createElement('script');
  el.src = src; el.async = true; el.dataset.liveSrc = src;
  el.onload = () => resolve();
  el.onerror = () => reject(new Error('script'));
  document.head.appendChild(el);
});

const QuranLive = () => {
  const { classId } = useParams();
  const nav = useNavigate();
  const holder = useRef(null);
  const [state, setState] = useState({ status: 'loading', message: '', info: null });

  useEffect(() => {
    let api_ = null, cancelled = false;
    (async () => {
      try {
        const r = await api.post(`/api/quran-tracker/live/${classId}/join`, {});
        const body = await r.json().catch(() => ({}));
        if (cancelled) return;
        if (!r.ok) return setState({ status: 'error', message: body.code === 'not_configured' ? t('Live classes are not set up for this app yet.') : (body.error ? t(body.error) : t('Could not join the live class.')), info: null });
        await loadScript(body.scriptUrl);
        if (cancelled) return;
        if (!window.JitsiMeetExternalAPI) throw new Error('api');
        setState({ status: 'live', message: '', info: body });
        api_ = new window.JitsiMeetExternalAPI(body.domain, {
          roomName: body.roomName, jwt: body.jwt, parentNode: holder.current, width: '100%', height: '100%',
          userInfo: { displayName: body.displayName },
          configOverwrite: { prejoinPageEnabled: true, disableDeepLinking: true, startWithAudioMuted: !body.moderator, startWithVideoMuted: false, disableInviteFunctions: true, doNotStoreRoom: true, toolbarButtons: TOOLBAR },
          interfaceConfigOverwrite: { MOBILE_APP_PROMO: false, SHOW_JITSI_WATERMARK: false, SHOW_BRAND_WATERMARK: false, TOOLBAR_BUTTONS: TOOLBAR }
        });
        api_.addListener('readyToClose', () => nav(-1));
      } catch (e) {
        if (!cancelled) setState({ status: 'error', message: t('The video could not be loaded. Check the connection and try again.'), info: null });
      }
    })();
    return () => { cancelled = true; try { api_ && api_.dispose(); } catch { /* already closed */ } };
  }, [classId, nav]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-black text-slate-900 text-left mb-0">{t('Live class')}{state.info?.className ? ` · ${state.info.className}` : ''}</h1>
          <p className="text-sm text-slate-500 text-left m-0">{state.info?.moderator ? t('You are the host of this class.') : t('Allow the camera and microphone when your phone asks.')}</p>
        </div>
        <button onClick={() => nav(-1)} className="px-4 py-2.5 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-black uppercase tracking-widest">{t('Back')}</button>
      </div>
      {state.status === 'loading' && <div className="h-64 rounded-2xl bg-slate-100 animate-pulse" />}
      {state.status === 'error' && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">{state.message}</div>}
      <div ref={holder} className={state.status === 'live' ? 'w-full rounded-2xl overflow-hidden bg-black' : 'hidden'} style={{ height: 'calc(100vh - 230px)', minHeight: 420 }} dir="ltr" />
    </div>
  );
};
export default QuranLive;
