import React from 'react';

// All thirty juz as one strip of tiles: the memoriser's map. Filled = memorised, gold bar = revision due soon, gold fill = overdue.
const JuzMap = ({ covered = [], overdue = [], dueSoon = [], size = 'md' }) => {
  const have = new Set(covered), late = new Set(overdue), soon = new Set(dueSoon);
  const tile = n => {
    const done = have.has(n);
    const state = late.has(n) ? 'bg-gold-400 text-lapis-900 border-gold-500'
      : done ? 'bg-lapis-700 text-white border-lapis-700'
      : 'bg-white text-slate-400 border-lapis-200';
    const label = late.has(n) ? 'overdue for revision' : soon.has(n) ? 'revision due soon' : done ? 'memorised' : 'not started';
    return (
      <li key={n} title={`Juz ${n}: ${label}`} aria-label={`Juz ${n}: ${label}`}
        className={`relative border text-center font-heading ${size === 'sm' ? 'py-1.5 text-xs' : 'py-2.5 text-[15px]'} ${state}`}>
        {n}
        {soon.has(n) && !late.has(n) && <span className="absolute inset-x-0 bottom-0 h-[4px] bg-gold-400" />}
      </li>
    );
  };
  return (
    <div>
      <ol className="grid grid-cols-6 sm:grid-cols-10 gap-1.5 list-none p-0 m-0">{Array.from({ length: 30 }, (_, i) => tile(i + 1))}</ol>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-slate-500">
        <span className="flex items-center gap-1.5"><i className="w-3 h-3 bg-lapis-700 inline-block" /> Memorised</span>
        <span className="flex items-center gap-1.5"><i className="w-3 h-3 bg-white border border-lapis-200 inline-block relative"><b className="absolute inset-x-0 bottom-0 h-[3px] bg-gold-400" /></i> Revision soon</span>
        <span className="flex items-center gap-1.5"><i className="w-3 h-3 bg-gold-400 inline-block" /> Overdue</span>
        <span className="flex items-center gap-1.5"><i className="w-3 h-3 bg-white border border-lapis-200 inline-block" /> Not started</span>
      </div>
    </div>
  );
};

export default JuzMap;
