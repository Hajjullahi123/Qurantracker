import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { API_BASE_URL } from '../api';

// Motion is on by default and switched off for visitors who ask their device to reduce motion.
const STYLES = `
@keyframes lh-marquee { from { transform: translateX(0); } to { transform: translateX(-50%); } }
@keyframes lh-shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
@keyframes lh-ring { 0% { transform: scale(1); opacity: .55; } 100% { transform: scale(1.9); opacity: 0; } }
.lh-track { display: flex; width: max-content; animation: lh-marquee var(--lh-duration, 40s) linear infinite; }
.lh-marquee:hover .lh-track, .lh-marquee:focus-within .lh-track, .lh-marquee:active .lh-track { animation-play-state: paused; }
.lh-banner { background-image: linear-gradient(110deg, rgba(255,255,255,0) 35%, rgba(255,255,255,.28) 50%, rgba(255,255,255,0) 65%); background-size: 200% 100%; animation: lh-shimmer 6s linear infinite; }
.lh-ring { animation: lh-ring 2.2s ease-out infinite; }
@media (prefers-reduced-motion: reduce) {
  .lh-track, .lh-banner, .lh-ring { animation: none !important; }
  .lh-marquee { overflow-x: auto !important; }
}
`;

export const HighlightStyles = () => <style>{STYLES}</style>;

const goTo = (id) => (e) => {
  const el = document.getElementById(id);
  if (el) { e.preventDefault(); el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
};

const photoSrc = (photo) => {
  if (!photo) return null;
  return photo.startsWith('data:') || photo.startsWith('http') ? photo : `${API_BASE_URL}${photo}`;
};
const initials = (name) => (name || '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();

/* ---------- Slim bar at the very top: only shown when online admissions are switched on ---------- */
export const AdmissionsBanner = ({ href, onDismiss }) => (
  <div className="fixed top-0 inset-x-0 z-[60] h-10 bg-emerald-700 text-white" role="region" aria-label="Admissions">
    <div className="lh-banner h-full flex items-center justify-center gap-3 px-10 text-sm">
      <span className="font-semibold truncate">Admissions are open</span>
      <Link to={href} className="shrink-0 px-3 py-1 rounded-full bg-white text-emerald-800 font-bold text-xs hover:bg-emerald-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
        Apply online →
      </Link>
    </div>
    <button
      type="button"
      onClick={onDismiss}
      aria-label="Dismiss admissions notice"
      className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
    >
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
    </button>
  </div>
);

/* ---------- Four action tiles inside the hero, so they are on the first phone screen ---------- */
const tileBase = 'relative block text-left rounded-2xl p-4 sm:p-5 shadow-xl transition hover:-translate-y-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-white motion-reduce:hover:translate-y-0';

export const QuickLinks = ({ admissionsOpen, admissionsHref, guideUrl, portalHref, hasPerformers, hasNews, showPerformers = true }) => {
  const guideHref = guideUrl ? (guideUrl.startsWith('http') || guideUrl.startsWith('data:') ? guideUrl : `${API_BASE_URL}${guideUrl}`) : null;
  return (
    <div className={`mt-6 sm:mt-10 grid grid-cols-2 ${showPerformers ? 'md:grid-cols-4' : 'md:grid-cols-3'} gap-3 sm:gap-4 reveal-up delay-300`}>
      {showPerformers && (
      <a href="#top-performers" onClick={goTo('top-performers')} className={`${tileBase} bg-gradient-to-br from-amber-400 to-amber-500 text-gray-900`}>
        <span className="relative inline-flex w-10 h-10 items-center justify-center mb-2" aria-hidden="true">
          <span className="lh-ring absolute inset-0 rounded-full bg-white/70"></span>
          <span className="relative text-3xl motion-safe:animate-bounce">🏆</span>
        </span>
        <span className="block font-extrabold text-base sm:text-lg leading-tight">Top Performers</span>
        <span className="block text-xs sm:text-sm font-medium text-gray-800 mt-0.5">{hasPerformers ? 'Meet our best students' : 'Our academic stars'}</span>
      </a>
      )}

      {admissionsOpen ? (
        <Link to={admissionsHref} className={`${tileBase} bg-emerald-600 text-white`}>
          <span className="absolute top-3 right-3 px-2 py-0.5 rounded-full bg-white text-emerald-800 text-[11px] font-bold">OPEN</span>
          <span className="block text-3xl mb-2" aria-hidden="true">📝</span>
          <span className="block font-extrabold text-base sm:text-lg leading-tight">Admissions</span>
          <span className="block text-xs sm:text-sm font-medium text-white/90 mt-0.5">Apply online today</span>
        </Link>
      ) : guideHref ? (
        <a href={guideHref} target="_blank" rel="noreferrer" className={`${tileBase} bg-white text-gray-900`}>
          <span className="block text-3xl mb-2" aria-hidden="true">📝</span>
          <span className="block font-extrabold text-base sm:text-lg leading-tight">Admission Guide</span>
          <span className="block text-xs sm:text-sm font-medium text-gray-600 mt-0.5">How to apply</span>
        </a>
      ) : (
        <Link to="/contact" className={`${tileBase} bg-white text-gray-900`}>
          <span className="block text-3xl mb-2" aria-hidden="true">📞</span>
          <span className="block font-extrabold text-base sm:text-lg leading-tight">Contact Us</span>
          <span className="block text-xs sm:text-sm font-medium text-gray-600 mt-0.5">Ask about admission</span>
        </Link>
      )}

      {hasNews ? (
        <a href="#news" onClick={goTo('news')} className={`${tileBase} bg-white text-gray-900`}>
          <span className="block text-3xl mb-2" aria-hidden="true">📢</span>
          <span className="block font-extrabold text-base sm:text-lg leading-tight">News &amp; Events</span>
          <span className="block text-xs sm:text-sm font-medium text-gray-600 mt-0.5">What is happening</span>
        </a>
      ) : (
        <Link to="/news-events" className={`${tileBase} bg-white text-gray-900`}>
          <span className="block text-3xl mb-2" aria-hidden="true">📢</span>
          <span className="block font-extrabold text-base sm:text-lg leading-tight">News &amp; Events</span>
          <span className="block text-xs sm:text-sm font-medium text-gray-600 mt-0.5">What is happening</span>
        </Link>
      )}

      <Link to={portalHref} className={`${tileBase} bg-white text-gray-900${showPerformers ? '' : ' col-span-2 md:col-span-1'}`}>
        <span className="block text-3xl mb-2" aria-hidden="true">🎓</span>
        <span className="block font-extrabold text-base sm:text-lg leading-tight">Parent &amp; Student Portal</span>
        <span className="block text-xs sm:text-sm font-medium text-gray-600 mt-0.5">Results, fees, notices</span>
      </Link>
    </div>
  );
};

/* ---------- Sliding ribbon of the school's top pupils, just under the hero ---------- */
const RibbonItem = ({ student, onSelect, hidden }) => {
  const src = photoSrc(student.photo);
  return (
    <button
      type="button"
      onClick={() => onSelect(student)}
      tabIndex={hidden ? -1 : 0}
      aria-hidden={hidden ? 'true' : undefined}
      className="flex items-center gap-3 mr-4 pl-2 pr-5 py-2 rounded-full bg-white border border-gray-200 shadow-sm hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
    >
      <span className="w-11 h-11 rounded-full overflow-hidden bg-primary/10 flex items-center justify-center shrink-0">
        {src ? <img src={src} alt="" className="w-full h-full object-cover" loading="lazy" /> : <span className="text-sm font-bold text-primary">{initials(student.name)}</span>}
      </span>
      <span className="text-left">
        <span className="block text-sm font-bold text-gray-900 leading-tight whitespace-nowrap">{student.name}</span>
        <span className="block text-xs text-gray-600 whitespace-nowrap">{student.class} · <span className="font-semibold text-primary">{student.average}</span></span>
      </span>
    </button>
  );
};

export const PerformersRibbon = ({ students, onSelect, compact }) => {
  if (!students || students.length === 0) return null;
  const loop = students.length >= 3; // too few to scroll: show them still
  const items = loop ? [...students, ...students] : students;
  return (
    <section className={compact ? 'mt-6 sm:mt-10 rounded-2xl bg-white/85 backdrop-blur border border-white/60 shadow-xl py-3 overflow-hidden text-left' : 'bg-gradient-to-b from-amber-50 to-white border-b border-amber-100 py-4'} aria-label="Top performers">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm sm:text-base font-bold text-gray-900 flex items-center gap-2"><span aria-hidden="true">🏆</span> Our top performers</h2>
        <a href="#top-performers" onClick={goTo('top-performers')} className="text-sm font-semibold text-primary hover:underline">See all ↓</a>
      </div>
      <div className="lh-marquee overflow-hidden" style={{ '--lh-duration': `${Math.max(students.length * 7, 24)}s` }}>
        <div className={loop ? 'lh-track' : 'flex justify-center flex-wrap gap-y-2 px-4'}>
          {items.map((s, i) => (
            <RibbonItem key={`${s.id ?? s.name}-${i}`} student={s} onSelect={onSelect} hidden={loop && i >= students.length} />
          ))}
        </div>
      </div>
    </section>
  );
};

/* ---------- Alumni link, in the strip below the hero ---------- */
export const AlumniStrip = ({ slug }) => (
  <section className="bg-gradient-to-b from-gray-50 to-white border-b border-gray-100 py-4" aria-label="Alumni">
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
      <p className="text-sm sm:text-base font-semibold text-gray-800 flex items-center gap-2"><span aria-hidden="true">🎓</span> Former students: stay connected</p>
      <Link to={slug ? `/alumni?school=${encodeURIComponent(slug)}` : '/alumni'} className="shrink-0 px-5 py-2 rounded-full bg-primary text-white font-bold text-sm hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">Alumni Network →</Link>
    </div>
  </section>
);

/* ---------- Footer column that folds on phones and is always open from tablet width up ---------- */
export const FooterGroup = ({ title, children }) => {
  const [wide, setWide] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(min-width: 768px)');
    const update = () => setWide(mq.matches);
    update();
    if (mq.addEventListener) mq.addEventListener('change', update); else mq.addListener(update);
    return () => { if (mq.removeEventListener) mq.removeEventListener('change', update); else mq.removeListener(update); };
  }, []);
  return (
    <details open={wide || open} onToggle={(e) => { if (!wide) setOpen(e.currentTarget.open); }} className="group">
      <summary
        onClick={(e) => { if (wide) e.preventDefault(); }}
        className="list-none flex items-center justify-between text-lg font-bold text-gray-900 mb-0 md:mb-4 border-b border-gray-200 pb-2 cursor-pointer md:cursor-default"
      >
        {title}
        <svg className="w-5 h-5 text-gray-500 transition-transform group-open:rotate-180 md:hidden" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
      </summary>
      <div className="pt-4 md:pt-0">{children}</div>
    </details>
  );
};
