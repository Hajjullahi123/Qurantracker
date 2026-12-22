import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import { formatDateVerbose } from '../../utils/formatters';

const KIND = { sabaq: 'New lesson', sabqi: 'Recent revision', manzil: 'Old revision', tajweed: 'Tajweed', other: 'Task' };
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

// Homework for one student: class-wide items and ones set for them. Renders nothing when there is none.
const QuranHomeworkCard = ({ studentId }) => {
  const { data, isError } = useQuery({
    queryKey: ['quran', 'homework/student', studentId], enabled: !!studentId, retry: false, staleTime: 60 * 1000,
    queryFn: async () => { const r = await api.get(`/api/quran-tracker/homework/student/${studentId}`); if (!r.ok) throw new Error('x'); return r.json(); }
  });
  const open = (data || []).filter(h => h.status === 'open');
  if (!studentId || isError || open.length === 0) return null;
  return (
    <div className="bg-white rounded-3xl border border-emerald-100 shadow-sm p-6">
      <h2 className="text-xs font-black uppercase tracking-widest text-emerald-700 text-left mb-4">Homework</h2>
      <ul className="divide-y divide-slate-50">
        {open.map(h => {
          const late = new Date(h.dueDate).getTime() < startOfToday();
          return (
            <li key={h.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
              <div className="min-w-0">
                <div className="font-bold text-slate-800 text-left">{h.summary}</div>
                <div className="text-xs text-slate-400 text-left">{KIND[h.kind]}</div>
              </div>
              <span className={`text-[11px] font-black whitespace-nowrap px-2.5 py-1 rounded-full ${late ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`}>
                {late ? 'Was due ' : 'Due '}{formatDateVerbose(h.dueDate)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default QuranHomeworkCard;
