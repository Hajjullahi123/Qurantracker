import React from 'react';

/** Small building blocks shared by the school, class and student performance views. */

export const fmt = (v, digits = 1) => (v === null || v === undefined || Number.isNaN(Number(v)) ? '–' : Number(v).toFixed(digits).replace(/\.0$/, ''));

export const tone = (average, atRiskBelow = 50, passMark = 40) =>
  average === null || average === undefined ? 'slate' : average < passMark ? 'rose' : average < atRiskBelow ? 'amber' : average >= 70 ? 'emerald' : 'blue';

const TONE_TEXT = { rose: 'text-rose-600', amber: 'text-amber-600', emerald: 'text-emerald-600', blue: 'text-blue-600', slate: 'text-slate-500' };
const TONE_BAR = { rose: 'bg-rose-500', amber: 'bg-amber-500', emerald: 'bg-emerald-500', blue: 'bg-blue-500', slate: 'bg-slate-300' };
export const toneText = t => TONE_TEXT[t] || TONE_TEXT.slate;
export const toneBar = t => TONE_BAR[t] || TONE_BAR.slate;

/** ▲ 3.3 / ▼ 2.0 / – compared with the last term */
export const Delta = ({ value, suffix = '', invert = false }) => {
  if (value === null || value === undefined) return <span className="text-slate-300 text-xs font-bold" title="No earlier term to compare with">–</span>;
  if (value === 0) return <span className="text-slate-400 text-xs font-bold">no change</span>;
  const good = invert ? value < 0 : value > 0;
  return (
    <span className={`text-xs font-black ${good ? 'text-emerald-600' : 'text-rose-600'}`} title="Change since the previous term">
      {value > 0 ? '▲' : '▼'} {Math.abs(value)}{suffix}
    </span>
  );
};

export const Card = ({ title, subtitle, right, children, className = '' }) => (
  <section className={`bg-white rounded-2xl border border-slate-200 shadow-sm ${className}`}>
    {(title || right) && (
      <header className="flex items-start justify-between gap-3 px-4 sm:px-5 pt-4 sm:pt-5">
        <div className="min-w-0">
          <h2 className="text-sm font-black uppercase tracking-wider text-slate-700">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        {right}
      </header>
    )}
    <div className="p-4 sm:p-5">{children}</div>
  </section>
);

export const StatTile = ({ label, value, unit = '', delta, deltaSuffix = '', note, color = 'slate' }) => (
  <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm min-w-0">
    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400 truncate">{label}</p>
    <p className={`text-2xl sm:text-3xl font-black mt-1 ${toneText(color)}`}>{value}<span className="text-base font-bold">{value !== '–' ? unit : ''}</span></p>
    <div className="mt-1 min-h-[1rem] flex items-center gap-2">
      {delta !== undefined && <Delta value={delta} suffix={deltaSuffix} />}
      {note && <span className="text-[11px] text-slate-400">{note}</span>}
    </div>
  </div>
);

/** One labelled horizontal bar. value is 0-100 unless max is given. */
export const BarRow = ({ label, value, max = 100, color = 'blue', right, sub }) => {
  const pct = Math.max(0, Math.min(100, ((Number(value) || 0) / (max || 1)) * 100));
  return (
    <div className="py-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-semibold text-slate-800 truncate">{label}{sub && <span className="ml-2 text-xs font-normal text-slate-400">{sub}</span>}</span>
        <span className="shrink-0 font-black text-slate-700">{right ?? fmt(value)}</span>
      </div>
      <div className="h-2 bg-slate-100 rounded-full overflow-hidden mt-1">
        <div className={`h-full rounded-full ${toneBar(color)}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
};

/** Line chart for a handful of terms. points: [{ label, value }] oldest first. */
export const TrendChart = ({ points, passMark = 40, height = 150 }) => {
  const pts = (points || []).filter(p => p.value !== null && p.value !== undefined);
  if (pts.length === 0) return <p className="text-sm text-slate-400">No earlier terms to chart yet.</p>;
  const W = 320; const H = height; const padX = 24; const padTop = 16; const padBottom = 30;
  const x = i => (pts.length === 1 ? W / 2 : padX + (i * (W - padX * 2)) / (pts.length - 1));
  // Zoom to the range the values use, so small changes between terms are visible
  const vals = pts.map(p => p.value);
  const lo = Math.max(0, Math.floor(Math.min(...vals, passMark) - 5));
  const hi = Math.min(100, Math.max(Math.ceil(Math.max(...vals) + 5), lo + 10));
  const y = v => padTop + (1 - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (H - padTop - padBottom);
  const short = l => String(l).split(' · ')[0].replace('First', '1st').replace('Second', '2nd').replace('Third', '3rd');
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Average by term">
      <line x1={padX} x2={W - padX} y1={y(passMark)} y2={y(passMark)} stroke="#f43f5e" strokeDasharray="4 4" strokeWidth="1" opacity="0.5" />
      <text x={W - padX} y={y(passMark) - 3} textAnchor="end" fontSize="8" fill="#f43f5e" opacity="0.8">pass {passMark}</text>
      {pts.length > 1 && <path d={path} fill="none" stroke="#2563eb" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
      {pts.map((p, i) => (
        <g key={`${p.label}-${i}`}>
          <circle cx={x(i)} cy={y(p.value)} r="4" fill="#2563eb" stroke="#fff" strokeWidth="2" />
          <text x={x(i)} y={y(p.value) - 9} textAnchor="middle" fontSize="10" fontWeight="700" fill="#1e293b">{fmt(p.value)}</text>
          <text x={x(i)} y={H - 10} textAnchor="middle" fontSize="8.5" fill="#64748b">{short(p.label)}</text>
        </g>
      ))}
    </svg>
  );
};

export const PositionBadge = ({ position, of }) => (
  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-xs font-black">
    {position === 1 ? '🥇' : position === 2 ? '🥈' : position === 3 ? '🥉' : '#'}{position}{of ? <span className="font-semibold text-slate-400">/{of}</span> : null}
  </span>
);

export const Empty = ({ children }) => (
  <div className="text-center text-sm text-slate-500 py-10">{children}</div>
);

export const Loading = ({ children = 'Loading…' }) => (
  <div className="text-center text-sm text-slate-500 py-16">{children}</div>
);

export const ErrorBox = ({ children }) => (
  <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3 text-sm">{children}</div>
);

export const Definitions = ({ thresholds }) => (
  <p className="text-[11px] leading-relaxed text-slate-400">
    How these numbers are worked out: a student's average is their total score divided by the subjects the class takes that term (a missing score counts as zero, as on the report card).
    A subject is passed at {thresholds?.passMark ?? 40} or more. A student is at risk when the average is below {thresholds?.atRiskBelow ?? 50}.
    Positions are shared when averages are equal. Attendance counts late as present and leaves excused days out.
  </p>
);
