import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';

/**
 * Animated reminder shown on a Form Master's dashboard while the final results of
 * their class for the current term are still unpublished. Students, wards and parents
 * can only see results after the Form Master publishes them.
 */
const FormMasterPublishNotice = ({ classId, className }) => {
  const [state, setState] = useState('loading'); // loading | pending | done
  const [termName, setTermName] = useState('');
  const [showSteps, setShowSteps] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const termRes = await api.get('/api/terms/current');
        if (!termRes.ok) return;
        const term = await termRes.json();
        if (!term?.id) return;
        const pubRes = await api.get(`/api/classes/${classId}/publication-status?termId=${term.id}`);
        if (!pubRes.ok || cancelled) return;
        const pub = await pubRes.json();
        if (cancelled) return;
        setTermName(term.name || '');
        setState(pub?.isPublished ? 'done' : 'pending');
      } catch (e) {
        /* stay hidden if the status cannot be read */
      }
    };
    if (classId) load();
    return () => { cancelled = true; };
  }, [classId]);

  if (state !== 'pending') return null;

  const label = className || 'your class';
  const message = `Attention Form Master: ${label} ${termName ? termName + ' ' : ''}results are NOT published yet. Parents, wards and students can only see results after you publish them.`;

  return (
    <div className="fm-notice relative overflow-hidden rounded-2xl border-2 border-amber-400 bg-amber-50 shadow-lg" role="alert">
      <style>{`
        @keyframes fm-marquee { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        @keyframes fm-ring { 0% { box-shadow: 0 0 0 0 rgba(245,158,11,.55); } 100% { box-shadow: 0 0 0 14px rgba(245,158,11,0); } }
        @keyframes fm-wiggle { 0%,86%,100% { transform: rotate(0); } 90% { transform: rotate(-14deg); } 94% { transform: rotate(12deg); } 97% { transform: rotate(-8deg); } }
        .fm-track { display: flex; width: max-content; animation: fm-marquee 28s linear infinite; }
        .fm-notice:hover .fm-track { animation-play-state: paused; }
        .fm-ring { animation: fm-ring 1.6s ease-out infinite; }
        .fm-bell { animation: fm-wiggle 3s ease-in-out infinite; transform-origin: 50% 10%; }
        @media (prefers-reduced-motion: reduce) {
          .fm-track { animation: none; width: auto; }
          .fm-dup { display: none; }
          .fm-ring, .fm-bell { animation: none; }
        }
      `}</style>

      {/* Scrolling headline */}
      <div className="bg-amber-500 text-white overflow-hidden" aria-hidden="true">
        <div className="fm-track py-2 text-xs sm:text-sm font-extrabold uppercase tracking-wide whitespace-nowrap">
          <span className="px-8">{message}</span>
          <span className="px-8 fm-dup">{message}</span>
        </div>
      </div>

      <div className="p-4 sm:p-5">
        <div className="flex items-start gap-3 sm:gap-4">
          <div className="fm-ring flex-shrink-0 w-11 h-11 rounded-full bg-amber-500 text-white flex items-center justify-center">
            <svg className="fm-bell w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0a3 3 0 11-6 0" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="font-black text-amber-900 text-base sm:text-lg leading-tight">
              Your class results are not published
            </h3>
            <p className="text-sm text-amber-900/80 mt-1">
              Parents, wards and students <strong>cannot see</strong> {label}{termName ? ` ${termName}` : ''} results until you publish them.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Link to="/dashboard/my-class" className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-bold transition-colors">
                Go to My Class &rarr;
              </Link>
              <button type="button" onClick={() => setShowSteps(v => !v)} aria-expanded={showSteps} className="px-4 py-2 rounded-xl bg-white border border-amber-300 text-amber-800 text-xs sm:text-sm font-bold hover:bg-amber-100 transition-colors">
                {showSteps ? 'Hide steps' : 'How to publish'}
              </button>
            </div>

            {showSteps && (
              <ol className="mt-4 space-y-2 text-sm text-amber-950 list-decimal pl-5">
                <li>Open <strong>My Class</strong> from the menu (or tap <em>Go to My Class</em> above).</li>
                <li>Check that every subject score, attendance and remark for your students is complete.</li>
                <li>At the top right, click <strong>Publish Final</strong> (green button) and confirm. Use <strong>Publish Progressive</strong> only for mid-term results.</li>
                <li>The button changes to <strong>Unpublish Final</strong>. Results are now visible to students, wards and parents. You can unpublish later if a correction is needed.</li>
              </ol>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default FormMasterPublishNotice;
