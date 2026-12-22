import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api';
import { toast } from '../../utils/toast';

const className = (c) => `${c.name}${c.arm ? ` ${c.arm}` : ''}`;
const when = (d) => (d ? new Date(d).toLocaleDateString() : '');

// One place for the administration to see which classes have published their term results, and to publish
// (or take back) results for several classes at once, for example when a form master has not done it.
const ResultPublication = () => {
  const [terms, setTerms] = useState([]);
  const [termId, setTermId] = useState('');
  const [data, setData] = useState({ term: null, classes: [] });
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('unpublished'); // unpublished, published, all
  const [selected, setSelected] = useState(() => new Set());
  const [confirm, setConfirm] = useState(null); // { publish: bool, classes: [] }
  const [progress, setProgress] = useState(null); // { done, total, failed: [] }

  const load = useCallback(async (id) => {
    setLoading(true);
    try {
      const res = await api.get(`/api/classes/publication-overview${id ? `?termId=${id}` : ''}`);
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        setData(body);
        if (!id && body.term) setTermId(String(body.term.id));
      } else {
        toast.error(body.error || 'Could not load the classes');
      }
    } catch {
      toast.error('Connection problem. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load('');
    api.get('/api/terms').then(async (r) => { if (r.ok) { const t = await r.json(); setTerms(Array.isArray(t) ? t : []); } }).catch(() => {});
  }, [load]);

  const classes = data.classes || [];
  const counts = useMemo(() => ({
    published: classes.filter(c => c.isPublished).length,
    unpublished: classes.filter(c => !c.isPublished).length,
    empty: classes.filter(c => !c.isPublished && c.studentsWithResults === 0).length
  }), [classes]);
  const shown = classes.filter(c => (filter === 'all' ? true : filter === 'published' ? c.isPublished : !c.isPublished));
  const pickable = shown.filter(c => c.canPublish);
  const allPicked = pickable.length > 0 && pickable.every(c => selected.has(c.id));

  const toggle = (id) => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () => setSelected(prev => {
    const n = new Set(prev);
    if (allPicked) pickable.forEach(c => n.delete(c.id)); else pickable.forEach(c => n.add(c.id));
    return n;
  });

  const ask = (publish, list) => setConfirm({ publish, classes: list });

  const run = async () => {
    const { publish, classes: list } = confirm;
    setConfirm(null);
    setProgress({ done: 0, total: list.length, failed: [] });
    const failed = [];
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      try {
        const res = await api.put(`/api/classes/${c.id}/publish-results`, { isPublished: publish, termId: data.term.id });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          failed.push(`${className(c)}: ${body.error || 'not changed'}`);
        }
      } catch {
        failed.push(`${className(c)}: connection problem`);
      }
      setProgress({ done: i + 1, total: list.length, failed: [...failed] });
    }
    const okCount = list.length - failed.length;
    if (okCount > 0) toast.success(`${okCount} class${okCount === 1 ? '' : 'es'} ${publish ? 'published' : 'taken back'}`);
    setSelected(new Set());
    await load(String(data.term.id));
  };

  const termLabel = data.term ? `${data.term.name}${data.term.academicSession ? ` · ${data.term.academicSession.name}` : ''}` : '';

  return (
    <div className="max-w-5xl mx-auto space-y-5 pb-28">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-gray-900">Publish Results</h1>
          <p className="text-sm text-gray-500">
            Parents and students see a class's results only after they are published. Form masters publish their own class from My Class; here the administration can do it for any class.
          </p>
        </div>
        {terms.length > 1 && (
          <select
            value={termId}
            onChange={(e) => { setTermId(e.target.value); setSelected(new Set()); load(e.target.value); }}
            className="rounded-xl border-gray-300 text-sm"
            aria-label="Term"
          >
            {terms.map(t => <option key={t.id} value={t.id}>{t.name}{t.academicSession ? ` · ${t.academicSession.name}` : ''}{t.isCurrent ? ' (current)' : ''}</option>)}
          </select>
        )}
      </div>

      {data.term && (
        <div className="grid grid-cols-3 gap-3">
          {[['Published', counts.published, 'text-emerald-600'], ['Not published', counts.unpublished, 'text-amber-600'], ['No results yet', counts.empty, 'text-gray-500']].map(([label, n, color]) => (
            <div key={label} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
              <p className={`text-3xl font-black ${color}`}>{n}</p>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mt-1">{label}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {[['unpublished', `Not published (${counts.unpublished})`], ['published', `Published (${counts.published})`], ['all', `All (${classes.length})`]].map(([id, label]) => (
          <button key={id} type="button" onClick={() => setFilter(id)}
            className={`px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider border ${filter === id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-gray-600 border-gray-200'}`}>{label}</button>
        ))}
        <span className="text-xs text-gray-500 ml-auto">{termLabel}</span>
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-2.5 bg-gray-50 border-b border-gray-100">
          <input type="checkbox" checked={allPicked} onChange={toggleAll} disabled={pickable.length === 0} className="h-5 w-5 rounded border-gray-300 text-primary" aria-label="Select all shown" />
          <span className="text-xs font-bold text-gray-600 uppercase tracking-wider">Select all shown</span>
        </div>
        {loading && <p className="p-8 text-center text-sm text-gray-500 animate-pulse">Loading classes…</p>}
        {!loading && shown.length === 0 && (
          <p className="p-8 text-center text-sm text-gray-500">
            {filter === 'unpublished' ? 'Every class has published its results for this term.' : 'No classes here.'}
          </p>
        )}
        {!loading && shown.map(c => {
          const pct = c.students > 0 ? Math.round((c.studentsWithResults / c.students) * 100) : 0;
          const incomplete = c.studentsWithResults < c.students;
          return (
            <div key={c.id} className="flex items-center gap-3 px-4 py-3 border-b border-gray-50 last:border-0">
              <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} disabled={!c.canPublish} className="h-5 w-5 rounded border-gray-300 text-primary shrink-0 disabled:opacity-30" aria-label={`Select ${className(c)}`} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-bold text-gray-900">{className(c)}</p>
                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${c.isPublished ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                    {c.isPublished ? `Published ${when(c.publishedAt)}` : 'Not published'}
                  </span>
                </div>
                <p className="text-xs text-gray-500 mt-0.5">
                  Form master: {c.formMaster ? c.formMaster.name : <span className="font-bold text-gray-700">none (the administration publishes)</span>}
                </p>
                <div className="flex items-center gap-2 mt-1.5">
                  <div className="h-1.5 w-28 sm:w-40 bg-gray-100 rounded-full overflow-hidden"><div className={`h-full ${incomplete ? 'bg-amber-400' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} /></div>
                  <span className={`text-xs font-medium ${incomplete ? 'text-amber-700' : 'text-gray-500'}`}>{c.studentsWithResults} of {c.students} students have results</span>
                </div>
              </div>
              {c.canPublish ? (
                c.isPublished ? (
                  <button type="button" onClick={() => ask(false, [c])} className="shrink-0 px-3 py-2 rounded-xl border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50">Take back</button>
                ) : (
                  <button type="button" onClick={() => ask(true, [c])} className="shrink-0 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700">Publish</button>
                )
              ) : (
                <span className="shrink-0 text-[11px] text-gray-400 text-right max-w-[7rem]">Published by the form master</span>
              )}
            </div>
          );
        })}
      </div>

      {selected.size > 0 && (
        <div className="fixed bottom-20 lg:bottom-3 inset-x-3 lg:left-72 z-30">
          <div className="max-w-5xl mx-auto bg-slate-900 text-white rounded-2xl shadow-2xl px-4 py-3 flex flex-wrap items-center gap-3">
            <p className="text-sm font-bold flex-1 min-w-[8rem]">{selected.size} class{selected.size === 1 ? '' : 'es'} selected</p>
            <button type="button" onClick={() => setSelected(new Set())} className="text-xs font-bold text-white/70 underline">Clear</button>
            <button type="button" onClick={() => ask(false, classes.filter(c => selected.has(c.id) && c.isPublished))} disabled={!classes.some(c => selected.has(c.id) && c.isPublished)} className="px-4 py-2 rounded-xl border border-white/30 text-xs font-bold disabled:opacity-30">Take back</button>
            <button type="button" onClick={() => ask(true, classes.filter(c => selected.has(c.id) && !c.isPublished))} disabled={!classes.some(c => selected.has(c.id) && !c.isPublished)} className="px-4 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold disabled:opacity-30">Publish selected</button>
          </div>
        </div>
      )}

      {confirm && (
        <div className="fixed inset-0 bg-slate-900/40 z-[110] flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <h2 className={`text-xl font-bold mb-2 ${confirm.publish ? 'text-emerald-700' : 'text-gray-900'}`}>
              {confirm.publish ? 'Publish results?' : 'Take back results?'}
            </h2>
            <p className="text-sm text-gray-700 mb-3">
              {confirm.publish
                ? `Parents and students will be able to see the ${data.term?.name || 'term'} results of ${confirm.classes.length === 1 ? 'this class' : `these ${confirm.classes.length} classes`} straight away. Parents with an email address on file are told by email.`
                : 'Parents and students will no longer see these results until they are published again.'}
            </p>
            <ul className="text-sm font-bold text-gray-900 bg-gray-50 border border-gray-100 rounded-xl p-3 mb-3 max-h-40 overflow-y-auto space-y-0.5">
              {confirm.classes.map(c => <li key={c.id}>{className(c)}</li>)}
            </ul>
            {confirm.publish && confirm.classes.some(c => c.studentsWithResults < c.students) && (
              <p className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3 mb-3">
                Some of these classes still have students without results: {confirm.classes.filter(c => c.studentsWithResults < c.students).map(c => `${className(c)} (${c.studentsWithResults}/${c.students})`).join(', ')}. Those students will see nothing, or incomplete results.
              </p>
            )}
            <div className="flex gap-3">
              <button type="button" onClick={() => setConfirm(null)} className="flex-1 py-3 text-sm font-semibold text-gray-600">Cancel</button>
              <button type="button" onClick={run} className={`flex-1 py-3 rounded-xl text-xs font-bold uppercase tracking-wider text-white ${confirm.publish ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-slate-800 hover:bg-slate-900'}`}>
                {confirm.publish ? 'Yes, publish' : 'Yes, take back'}
              </button>
            </div>
          </div>
        </div>
      )}

      {progress && (
        <div className="fixed inset-0 bg-slate-900/40 z-[120] flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl w-full max-w-sm p-6 shadow-2xl">
            <h2 className="text-lg font-bold text-gray-900 mb-3">{progress.done < progress.total ? 'Working…' : 'Finished'}</h2>
            <div className="h-2 bg-gray-100 rounded-full overflow-hidden mb-2"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
            <p className="text-sm text-gray-600">{progress.done} of {progress.total} classes</p>
            {progress.failed.length > 0 && (
              <ul className="mt-3 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-100 rounded-xl p-3 space-y-1">
                {progress.failed.map((f, i) => <li key={i}>{f}</li>)}
              </ul>
            )}
            {progress.done >= progress.total && (
              <button type="button" onClick={() => setProgress(null)} className="mt-4 w-full py-3 rounded-xl bg-slate-900 text-white text-xs font-bold uppercase tracking-wider">Close</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ResultPublication;
