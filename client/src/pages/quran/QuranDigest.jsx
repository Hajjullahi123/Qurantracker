import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import { toast } from '../../utils/toast';
import { formatDateVerbose } from '../../utils/formatters';

// Weekly parent digest: one WhatsApp message per student, ready to send from the teacher's own phone or WhatsApp Web.
const QuranDigest = () => {
  const [classId, setClassId] = useState('');
  const [sent, setSent] = useState({});
  const [open, setOpen] = useState(null);
  const classesQ = useQuery({ queryKey: ['quranMyClasses'], retry: false, queryFn: async () => { const r = await api.get('/api/quran-tracker/my-classes'); if (!r.ok) throw new Error('x'); return r.json(); } });
  useEffect(() => { if (!classId && classesQ.data?.length) setClassId(String(classesQ.data[0].id)); }, [classesQ.data, classId]);
  const q = useQuery({ queryKey: ['quranDigest', classId], enabled: !!classId, retry: false, refetchOnWindowFocus: false, queryFn: async () => { const r = await api.get(`/api/quran-tracker/digest/class/${classId}`); if (!r.ok) throw new Error('x'); return r.json(); } });
  const students = q.data?.students || [];
  const reachable = students.filter(s => s.whatsappUrl).length;

  const copy = async s => {
    try { await navigator.clipboard.writeText(s.message); toast.success('Message copied'); } catch { toast.error('Could not copy. Select the text and copy it by hand.'); }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-black text-slate-900 text-left mb-0">Weekly Parent Digest</h1>
        <p className="text-sm text-slate-500 max-w-none text-left">A short Qur'an update for each family, covering the last 7 days{q.data ? ` (${formatDateVerbose(q.data.from)} to ${formatDateVerbose(q.data.to)})` : ''}. Tap WhatsApp to open the message, then press send.</p>
      </div>
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 flex flex-wrap items-end gap-4">
        <label className="block"><span className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">Class</span>
          <select value={classId} onChange={e => { setClassId(e.target.value); setSent({}); }} className="border border-slate-200 rounded-xl px-3 py-2 bg-white min-w-[10rem]">
            {(classesQ.data || []).map(c => <option key={c.id} value={c.id}>{`${c.name} ${c.arm || ''}`.trim()}</option>)}
          </select></label>
        {q.data && <div className="ml-auto text-sm text-slate-500"><span className="font-black text-slate-900">{reachable}</span> of {students.length} families have a phone number · <span className="font-black text-slate-900">{Object.keys(sent).length}</span> opened</div>}
      </div>
      {q.isLoading && classId && <div className="h-40 rounded-2xl bg-slate-100 animate-pulse" />}
      {q.isError && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">The digest could not be loaded.</div>}
      <div className="space-y-2">
        {students.map(s => (
          <div key={s.id} className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <button onClick={() => setOpen(open === s.id ? null : s.id)} className="text-left min-w-0">
                <div className="font-black text-slate-900">{s.name} {sent[s.id] && <span className="ml-1 text-[10px] font-black uppercase text-emerald-600">opened</span>}</div>
                <div className="text-xs text-slate-500">{s.entries} entr{s.entries === 1 ? 'y' : 'ies'} this week · {s.phoneMasked ? `${s.parentName || 'Parent'} ${s.phoneMasked}` : 'No parent phone number on file'}</div>
              </button>
              <div className="flex gap-2">
                {s.whatsappUrl && <a href={s.whatsappUrl} target="_blank" rel="noopener noreferrer" onClick={() => setSent(x => ({ ...x, [s.id]: true }))} className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-[11px] font-black uppercase tracking-widest hover:bg-emerald-700">WhatsApp</a>}
                <button onClick={() => copy(s)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-600 text-[11px] font-black uppercase tracking-widest hover:border-slate-300">Copy</button>
              </div>
            </div>
            {open === s.id && <pre className="mt-3 whitespace-pre-wrap text-sm text-slate-700 bg-slate-50 rounded-xl p-3 font-sans text-left">{s.message}</pre>}
          </div>
        ))}
      </div>
    </div>
  );
};

export default QuranDigest;
