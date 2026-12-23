import React from 'react';

// A thin progress ring with the figure in the middle.
const Ring = ({ value = 0, max = 1, size = 120, stroke = 9, label, sub, dark = false }) => {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const pct = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`${label ?? value} ${sub || ''}`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={dark ? '#1F3F70' : '#E5ECF7'} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#C9A24A" strokeWidth={stroke} strokeDasharray={c} strokeDashoffset={c * (1 - pct)} strokeLinecap="butt" />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center leading-none">
        <div>
          <span className={`block font-heading text-3xl ${dark ? 'text-white' : 'text-lapis-800'}`}>{label ?? value}</span>
          {sub && <span className={`block mt-1 text-[10px] font-bold tracking-widest uppercase ${dark ? 'text-lapis-200' : 'text-slate-500'}`}>{sub}</span>}
        </div>
      </div>
    </div>
  );
};

export default Ring;
