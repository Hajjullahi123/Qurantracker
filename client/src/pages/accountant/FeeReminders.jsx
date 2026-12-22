import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { api } from '../../api';
import { formatCurrency } from '../../utils/formatters';

const BATCH = 25; // the server accepts up to 40 per request

const REASONS = {
  no_phone: 'No valid phone number',
  no_balance: 'Nothing owed',
  not_found: 'Record not found',
  recently_reminded: 'Reminded recently',
  send_failed: 'Message could not be sent'
};

const daysAgo = iso => {
  if (!iso) return '';
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (d <= 0) return 'today';
  return d === 1 ? 'yesterday' : `${d} days ago`;
};

const FeeReminders = () => {
  const [sessions, setSessions] = useState([]);
  const [terms, setTerms] = useState([]);
  const [classes, setClasses] = useState([]);
  const [sessionId, setSessionId] = useState('');
  const [termId, setTermId] = useState('');
  const [classId, setClassId] = useState('');
  const [minBalance, setMinBalance] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState(null);
  const [report, setReport] = useState(null);
  const [manual, setManual] = useState([]);

  // Sessions, terms and classes once
  useEffect(() => {
    (async () => {
      try {
        const [s, t, c] = await Promise.all([
          api.get('/api/academic-sessions'), api.get('/api/terms'), api.get('/api/classes')
        ]);
        const sess = s.ok ? await s.json() : [];
        const trm = t.ok ? await t.json() : [];
        const cls = c.ok ? await c.json() : [];
        setSessions(Array.isArray(sess) ? sess : []);
        setTerms(Array.isArray(trm) ? trm : []);
        setClasses(Array.isArray(cls) ? cls : []);
        const curS = (Array.isArray(sess) ? sess : []).find(x => x.isCurrent) || sess[0];
        const curT = (Array.isArray(trm) ? trm : []).find(x => x.isCurrent) || trm[0];
        if (curS) setSessionId(String(curS.id));
        if (curT) setTermId(String(curT.id));
        if (!curS || !curT) setLoading(false);
      } catch {
        setError('Could not load terms and sessions.');
        setLoading(false);
      }
    })();
  }, []);

  const load = useCallback(async () => {
    if (!sessionId || !termId) return;
    setLoading(true); setError(''); setReport(null); setManual([]);
    try {
      const q = new URLSearchParams({ academicSessionId: sessionId, termId });
      if (classId) q.set('classId', classId);
      if (minBalance) q.set('minBalance', minBalance);
      const res = await api.get(`/api/fee-reminders/debtors?${q}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not load fee balances');
      setData(body);
      // Start with everyone who can be messaged now ticked
      setSelected(new Set(body.debtors.filter(d => d.hasPhone && !d.recentlyReminded).map(d => d.feeRecordId)));
    } catch (e) {
      setError(e.message || 'Could not load fee balances');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [sessionId, termId, classId, minBalance]);

  useEffect(() => { load(); }, [load]);

  const debtors = data?.debtors || [];
  const sendable = useMemo(() => debtors.filter(d => d.hasPhone && !d.recentlyReminded), [debtors]);
  const noPhone = debtors.filter(d => !d.hasPhone).length;
  const recent = debtors.filter(d => d.recentlyReminded).length;

  const toggle = id => setSelected(prev => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });
  const selectAllSendable = () => setSelected(new Set(sendable.map(d => d.feeRecordId)));
  const clearAll = () => setSelected(new Set());

  const send = async () => {
    const ids = [...selected];
    if (ids.length === 0) return;
    if (!window.confirm(`Send a WhatsApp fee reminder to ${ids.length} parent${ids.length === 1 ? '' : 's'}?`)) return;

    setSending(true); setReport(null); setManual([]);
    const total = { sent: 0, failed: 0, skipped: [] };
    const manualList = [];
    try {
      for (let i = 0; i < ids.length; i += BATCH) {
        setProgress({ done: i, total: ids.length });
        const res = await api.post('/api/fee-reminders/send', {
          feeRecordIds: ids.slice(i, i + BATCH),
          origin: window.location.origin
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || 'Sending stopped');
        total.sent += (body.sent || []).length;
        total.failed += (body.failed || []).length;
        total.skipped.push(...(body.skipped || []));
        manualList.push(...(body.manual || []));
        if (body.code === 'BOT_NOT_CONFIGURED') {
          // Nothing can be sent automatically; hand over the messages for manual sending
          setManual(manualList);
          setReport({ manualOnly: true, skipped: total.skipped });
          setSending(false); setProgress(null);
          return;
        }
      }
      setReport(total);
      await load();
    } catch (e) {
      setError(e.message || 'Sending stopped');
      setReport(total);
    } finally {
      setSending(false); setProgress(null);
    }
  };

  const nameFor = id => debtors.find(d => d.feeRecordId === id)?.name || `Record ${id}`;

  return (
    <div className="space-y-5 pb-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">Fee Reminders</h1>
        <p className="text-sm text-slate-500 mt-1">
          Send a WhatsApp reminder to parents who still owe fees. The same parent is not messaged again within {data?.repeatDays || 3} days.
        </p>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <label className="text-xs font-bold text-slate-500 uppercase tracking-wide">Session
          <select value={sessionId} onChange={e => setSessionId(e.target.value)} className="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-normal normal-case text-slate-900">
            {sessions.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-bold text-slate-500 uppercase tracking-wide">Term
          <select value={termId} onChange={e => setTermId(e.target.value)} className="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-normal normal-case text-slate-900">
            {terms.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-bold text-slate-500 uppercase tracking-wide">Class
          <select value={classId} onChange={e => setClassId(e.target.value)} className="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-normal normal-case text-slate-900">
            <option value="">All classes</option>
            {classes.map(c => <option key={c.id} value={c.id}>{c.name} {c.arm || ''}</option>)}
          </select>
        </label>
        <label className="text-xs font-bold text-slate-500 uppercase tracking-wide">Owing more than (₦)
          <input type="number" min="0" inputMode="numeric" value={minBalance} onChange={e => setMinBalance(e.target.value)} placeholder="0" className="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-normal text-slate-900" />
        </label>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3 text-sm">{error}</div>}

      {/* Summary */}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><p className="text-[11px] font-bold text-slate-400 uppercase">Owing</p><p className="text-2xl font-black text-slate-900">{data.total}</p></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><p className="text-[11px] font-bold text-slate-400 uppercase">Total owed</p><p className="text-2xl font-black text-rose-600">{formatCurrency(data.totalOwed)}</p></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><p className="text-[11px] font-bold text-slate-400 uppercase">Can be messaged</p><p className="text-2xl font-black text-emerald-600">{sendable.length}</p></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><p className="text-[11px] font-bold text-slate-400 uppercase">No phone / reminded</p><p className="text-2xl font-black text-amber-600">{noPhone} / {recent}</p></div>
        </div>
      )}

      {/* Result of the last send */}
      {report && !report.manualOnly && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-sm text-emerald-900 space-y-1">
          <p className="font-bold">{report.sent} reminder{report.sent === 1 ? '' : 's'} sent{report.failed ? `, ${report.failed} failed` : ''}{report.skipped.length ? `, ${report.skipped.length} skipped` : ''}.</p>
          {report.skipped.slice(0, 8).map(s => (
            <p key={s.feeRecordId} className="text-xs">{nameFor(s.feeRecordId)}: {REASONS[s.reason] || s.reason}</p>
          ))}
        </div>
      )}

      {/* Manual mode: no WhatsApp bot set up for this school */}
      {manual.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-3">
          <p className="text-sm font-bold text-amber-900">WhatsApp sending is not set up for this school, so nothing was sent automatically.</p>
          <p className="text-xs text-amber-800">Tap Open WhatsApp on each row. The message is already written; you only press send.</p>
          <div className="space-y-2">
            {manual.map(m => (
              <div key={m.feeRecordId} className="flex items-center justify-between gap-3 bg-white rounded-lg border border-amber-200 p-3">
                <span className="text-sm font-semibold text-slate-800 truncate">{m.name}</span>
                <a href={`https://wa.me/${m.phone}?text=${encodeURIComponent(m.text)}`} target="_blank" rel="noopener noreferrer" className="shrink-0 px-3 py-2 bg-green-600 text-white text-xs font-bold rounded-lg hover:bg-green-700">Open WhatsApp</a>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="text-center py-16 text-slate-500 text-sm">Loading fee balances…</div>
      ) : data && debtors.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500 text-sm">No outstanding balances for this selection.</div>
      ) : data && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 p-3 border-b border-slate-100 bg-slate-50">
            <button onClick={selectAllSendable} className="px-3 py-1.5 text-xs font-bold rounded-lg bg-slate-900 text-white">Select all who can be messaged ({sendable.length})</button>
            <button onClick={clearAll} className="px-3 py-1.5 text-xs font-bold rounded-lg bg-white border border-slate-300 text-slate-700">Clear</button>
            <span className="ml-auto text-xs text-slate-500">{selected.size} selected</span>
          </div>
          <ul className="divide-y divide-slate-100">
            {debtors.map(d => {
              const blocked = !d.hasPhone;
              return (
                <li key={d.feeRecordId} className={`flex items-start gap-3 p-3 sm:p-4 ${blocked ? 'bg-slate-50/60' : ''}`}>
                  <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-blue-600" checked={selected.has(d.feeRecordId)} disabled={blocked} onChange={() => toggle(d.feeRecordId)} aria-label={`Select ${d.name}`} />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-slate-900 truncate">{d.name}</p>
                    <p className="text-xs text-slate-500">{d.className}{d.admissionNumber ? ` · ${d.admissionNumber}` : ''}</p>
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {blocked
                        ? <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-bold">No valid phone</span>
                        : <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">{d.phoneMasked}</span>}
                      {d.recentlyReminded && <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">Reminded {daysAgo(d.lastReminderAt)}</span>}
                    </div>
                  </div>
                  <p className="font-black text-rose-600 text-sm sm:text-base shrink-0">{formatCurrency(d.balance)}</p>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Action bar */}
      <div className="sticky bottom-3 z-30 bg-white border border-slate-200 shadow-lg rounded-2xl p-3 sm:p-4 flex items-center justify-between gap-3">
        <div className="text-sm text-slate-600 min-w-0">
          {sending && progress ? `Sending ${progress.done} of ${progress.total}…` : `${selected.size} parent${selected.size === 1 ? '' : 's'} selected`}
        </div>
        <button onClick={send} disabled={sending || selected.size === 0} className="shrink-0 px-5 py-3 bg-green-600 text-white font-black text-sm rounded-xl disabled:opacity-40 hover:bg-green-700">
          {sending ? 'Sending…' : 'Send WhatsApp reminders'}
        </button>
      </div>
    </div>
  );
};

export default FeeReminders;
