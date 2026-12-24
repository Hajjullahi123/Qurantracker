import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { toast } from '../../utils/toast';
import { useAuth } from '../../context/AuthContext';
import { FiPrinter, FiSend } from 'react-icons/fi';
import { t, dateLocale } from '../../i18n';

const naira = n => `₦${Number(n || 0).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
const thisMonth = () => new Date().toISOString().slice(0, 7);
const monthName = p => { const [y, m] = p.split('-').map(Number); return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(dateLocale(), { month: 'short', year: 'numeric', timeZone: 'UTC' }); };
const fmtDate = d => new Date(d).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
const METHODS = [['cash', 'Cash'], ['transfer', 'Bank transfer'], ['pos', 'POS'], ['cheque', 'Cheque'], ['other', 'Other']];
const field = 'w-full border border-lapis-200 bg-white px-3 py-2 text-slate-800 focus:outline-none focus:border-lapis-600';

const getJson = async url => { const r = await api.get(url); if (!r.ok) throw new Error('x'); return r.json(); };

// A printable receipt for one payment. Only this block shows when printing.
function Receipt({ st, p, onClose }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-auto print:static print:bg-transparent print:p-0">
      <style>{'@media print { body * { visibility: hidden } #ha-receipt, #ha-receipt * { visibility: visible } #ha-receipt { position: absolute; left: 0; top: 0; width: 100% } }'}</style>
      <div className="bg-white w-full max-w-md shadow-xl">
        <div id="ha-receipt" className="p-6">
          <p className="m-0 max-w-none text-center text-xs uppercase tracking-widest text-slate-500">{t("Payment receipt")}</p>
          <h2 className="m-0 mt-1 text-center font-heading text-2xl text-lapis-800 font-medium">{st.school || t("School")}</h2>
          <dl className="mt-5 text-sm grid grid-cols-[auto,1fr] gap-x-4 gap-y-2">
            <dt className="text-slate-500">{t("Receipt no.")}</dt><dd className="m-0 font-bold">{p.receiptNo}</dd>
            <dt className="text-slate-500">{t("Student")}</dt><dd className="m-0 font-bold">{st.student.name}</dd>
            <dt className="text-slate-500">{t("For month")}</dt><dd className="m-0">{monthName(p.period)}</dd>
            <dt className="text-slate-500">{t("Amount")}</dt><dd className="m-0 font-bold">{naira(p.amount)}</dd>
            <dt className="text-slate-500">{t("Method")}</dt><dd className="m-0 capitalize">{t(p.method)}{p.reference ? ` · ${p.reference}` : ''}</dd>
            <dt className="text-slate-500">{t("Date")}</dt><dd className="m-0">{fmtDate(p.paidAt)}</dd>
          </dl>
          <p className="m-0 mt-5 max-w-none text-center text-xs text-slate-500">{t("Jazakumullahu khayran.")}</p>
        </div>
        <div className="px-6 pb-6 flex gap-2 print:hidden">
          <button type="button" onClick={() => window.print()} className="px-5 py-2 bg-lapis-700 text-white text-sm font-bold inline-flex items-center gap-2"><FiPrinter className="w-4 h-4" />{" "}{t("Print")}</button>
          <button type="button" onClick={onClose} className="px-5 py-2 border border-lapis-300 text-lapis-700 text-sm font-bold">{t("Close")}</button>
        </div>
      </div>
    </div>
  );
}

function Statement({ st, canWrite, onChanged }) {
  const [receipt, setReceipt] = useState(null);
  const [voiding, setVoiding] = useState(null);
  const [reason, setReason] = useState('');
  const doVoid = async () => {
    const r = await api.post(`/api/quran-tracker/fees/payments/${voiding}/void`, { reason });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { toast.error(d.error || 'Could not void'); return; }
    toast.success('Payment voided'); setVoiding(null); setReason(''); onChanged();
  };
  return (
    <div className="mt-3 space-y-4">
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead><tr className="text-left text-xs uppercase tracking-wider text-slate-500"><th className="py-1 pr-3">{t("Month")}</th><th className="py-1 pr-3 text-right">{t("Due")}</th><th className="py-1 pr-3 text-right">{t("Paid")}</th><th className="py-1 text-right">{t("Balance")}</th></tr></thead>
          <tbody>
            {st.rows.map(r => (
              <tr key={r.period} className="border-t border-lapis-100">
                <td className="py-1.5 pr-3">{monthName(r.period)}</td>
                <td className="py-1.5 pr-3 text-right">{naira(r.due)}</td>
                <td className="py-1.5 pr-3 text-right">{naira(r.paid)}</td>
                <td className={`py-1.5 text-right font-bold ${r.balance > 0 ? 'text-rose-700' : 'text-lapis-700'}`}>{r.balance < 0 ? `${naira(-r.balance)} credit` : naira(r.balance)}</td>
              </tr>
            ))}
            {st.rows.length === 0 && <tr><td colSpan={4} className="py-3 text-slate-500">{t("No fee has been set for this halaqah yet.")}</td></tr>}
          </tbody>
          {st.rows.length > 0 && <tfoot><tr className="border-t-2 border-lapis-200 font-bold"><td className="py-2">{t("Total")}</td><td className="py-2 pr-3 text-right">{naira(st.totalDue)}</td><td className="py-2 pr-3 text-right">{naira(st.totalPaid)}</td><td className={`py-2 text-right ${st.outstanding > 0 ? 'text-rose-700' : 'text-lapis-700'}`}>{naira(st.outstanding)}</td></tr></tfoot>}
        </table>
      </div>
      {st.payments.length > 0 && (
        <ul className="list-none m-0 p-0 text-sm">
          {st.payments.map(p => (
            <li key={p.id} className={`py-2 border-t border-lapis-100 flex flex-wrap items-center justify-between gap-2 ${p.voided ? 'opacity-60' : ''}`}>
              <span className={p.voided ? 'line-through' : ''}>{fmtDate(p.paidAt)} · {naira(p.amount)}{" "}{t("for")}{" "}{monthName(p.period)} · {t(p.method)}{p.receiptNo ? ` · ${p.receiptNo}` : ''}</span>
              <span className="flex gap-2">
                {p.voided ? <span className="text-xs text-slate-500">{t("Voided:")}{" "}{p.voidReason}</span> : (
                  <>
                    <button type="button" onClick={() => setReceipt(p)} className="text-lapis-700 font-bold underline">{t("Receipt")}</button>
                    {canWrite && <button type="button" onClick={() => setVoiding(p.id)} className="text-rose-700 font-bold underline">{t("Void")}</button>}
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {voiding && (
        <div className="bg-rose-50 border-l-4 border-rose-400 p-3 space-y-2">
          <label className="block text-sm font-semibold text-rose-900">{t("Why is this payment being voided?")}<input className={`${field} mt-1`} maxLength={200} value={reason} onChange={e => setReason(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <button type="button" onClick={doVoid} disabled={!reason.trim()} className="px-4 py-1.5 bg-rose-700 text-white text-sm font-bold disabled:opacity-50">{t("Void payment")}</button>
            <button type="button" onClick={() => { setVoiding(null); setReason(''); }} className="px-4 py-1.5 border border-rose-300 text-rose-800 text-sm font-bold">{t("Cancel")}</button>
          </div>
        </div>
      )}
      {receipt && <Receipt st={st} p={receipt} onClose={() => setReceipt(null)} />}
    </div>
  );
}

function PayForm({ studentId, period, defaultAmount, onDone }) {
  const [f, setF] = useState({ period, amount: defaultAmount > 0 ? String(defaultAmount) : '', method: 'cash', reference: '' });
  const [busy, setBusy] = useState(false);
  const submit = async e => {
    e.preventDefault(); setBusy(true);
    try {
      const r = await api.post('/api/quran-tracker/fees/payments', { studentId, ...f });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast.error(d.error || 'Could not record the payment'); return; }
      toast.success(`Payment recorded. Receipt ${d.receiptNo}`); onDone();
    } catch { toast.error('Connection problem. Try again.'); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="bg-paper border border-lapis-100 p-3 grid gap-3 sm:grid-cols-4 items-end">
      <label className="block text-sm font-semibold text-lapis-800">{t("For month")}<input type="month" required className={`${field} mt-1`} value={f.period} onChange={e => setF({ ...f, period: e.target.value })} /></label>
      <label className="block text-sm font-semibold text-lapis-800">{t("Amount (₦)")}<input type="number" min="1" step="0.01" required className={`${field} mt-1`} value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} /></label>
      <label className="block text-sm font-semibold text-lapis-800">{t("Method")}<select className={`${field} mt-1`} value={f.method} onChange={e => setF({ ...f, method: e.target.value })}>{METHODS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select></label>
      <label className="block text-sm font-semibold text-lapis-800">{t("Reference")}<input className={`${field} mt-1`} maxLength={60} value={f.reference} onChange={e => setF({ ...f, reference: e.target.value })} placeholder={t("optional")} /></label>
      <div className="sm:col-span-4"><button type="submit" disabled={busy} className="px-5 py-2 bg-gold-400 text-lapis-900 text-sm font-bold hover:bg-gold-300 disabled:opacity-50">{busy ? t("Saving…") : t("Record payment")}</button></div>
    </form>
  );
}

function StudentPanel({ s, period, canWrite, onChanged }) {
  const q = useQuery({ queryKey: ['quran-fee-student', s.id, period], queryFn: () => getJson(`/api/quran-tracker/fees/student/${s.id}?upto=${period}`) });
  const [custom, setCustom] = useState('');
  const refresh = () => { q.refetch(); onChanged(); };
  const saveCustom = async clear => {
    const r = await api.put(`/api/quran-tracker/fees/students/${s.id}`, { monthlyAmount: clear ? null : custom });
    if (r.ok) { toast.success(clear ? 'Back to the halaqah amount' : 'Student amount saved'); setCustom(''); refresh(); } else toast.error('Could not save');
  };
  if (q.isLoading) return <div className="h-24 animate-pulse bg-white" />;
  if (q.isError) return <p className="m-0 max-w-none text-left text-rose-700">{t("Could not load this statement.")}</p>;
  return (
    <div className="space-y-3">
      {canWrite && <PayForm studentId={s.id} period={period} defaultAmount={s.monthBalance > 0 ? s.monthBalance : 0} onDone={refresh} />}
      <Statement st={q.data} canWrite={canWrite} onChanged={refresh} />
      {canWrite && (
        <div className="flex flex-wrap items-end gap-2 pt-2 border-t border-lapis-100">
          <label className="text-sm font-semibold text-lapis-800">{t("Different monthly amount for this student (₦)")}<input type="number" min="0" step="0.01" className={`${field} mt-1 w-48`} value={custom} onChange={e => setCustom(e.target.value)} placeholder={q.data.customAmount ? String(q.data.monthlyAmount) : t("e.g. 2500, or 0 for free")} />
          </label>
          <button type="button" disabled={custom === ''} onClick={() => saveCustom(false)} className="px-4 py-2 bg-lapis-700 text-white text-sm font-bold disabled:opacity-50">{t("Save")}</button>
          {q.data.customAmount && <button type="button" onClick={() => saveCustom(true)} className="px-4 py-2 border border-lapis-300 text-lapis-700 text-sm font-bold">{t("Use the halaqah amount")}</button>}
        </div>
      )}
    </div>
  );
}

function Office({ canWrite }) {
  const qc = useQueryClient();
  const [classId, setClassId] = useState('');
  const [period, setPeriod] = useState(thisMonth());
  const [open, setOpen] = useState(null);
  const [plan, setPlan] = useState({ amount: '', start: '' });
  const plansQ = useQuery({ queryKey: ['quran-fee-plans'], queryFn: () => getJson('/api/quran-tracker/fees/plans') });
  const classes = plansQ.data || [];
  const cid = classId || (classes[0] ? String(classes[0].classId) : '');
  const ledgerQ = useQuery({ queryKey: ['quran-fee-ledger', cid, period], enabled: !!cid, queryFn: () => getJson(`/api/quran-tracker/fees/ledger?classId=${cid}&period=${period}`) });
  const L = ledgerQ.data;
  const reload = () => { qc.invalidateQueries({ queryKey: ['quran-fee-ledger'] }); qc.invalidateQueries({ queryKey: ['quran-fee-plans'] }); };
  const savePlan = async e => {
    e.preventDefault();
    const r = await api.put(`/api/quran-tracker/fees/plans/${cid}`, { monthlyAmount: plan.amount, startMonth: plan.start });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { toast.error(d.error || 'Could not save'); return; }
    toast.success('Halaqah fee saved'); setPlan({ amount: '', start: '' }); reload();
  };
  return (
    <div className="space-y-5">
      <header>
        <p className="max-w-none text-left m-0 text-[11px] font-bold uppercase tracking-[.2em] text-gold-600">{t("Tuition")}</p>
        <h1 className="m-0 text-left font-heading text-3xl sm:text-4xl text-lapis-800 font-medium leading-tight">{t("Fees")}</h1>
      </header>
      <div className="bg-white shadow-sm p-4 flex flex-wrap items-end gap-4">
        <label className="block text-sm font-semibold text-lapis-800">{t("Halaqah")}<select className={`${field} mt-1 min-w-[10rem]`} value={cid} onChange={e => { setClassId(e.target.value); setOpen(null); }}>
            {classes.map(c => <option key={c.classId} value={c.classId}>{c.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold text-lapis-800">{t("Month")}<input type="month" className={`${field} mt-1`} value={period} onChange={e => e.target.value && setPeriod(e.target.value)} />
        </label>
      </div>

      {L && !L.hasPlan && (
        <div className="bg-white border-t-2 border-gold-400 p-5 text-slate-700">
          <p className="m-0 max-w-none text-left font-semibold">{t("No monthly fee is set for this halaqah yet.")}</p>
          {!canWrite && <p className="m-0 mt-1 max-w-none text-left text-sm">{t("Ask the administrator to set it.")}</p>}
        </div>
      )}
      {canWrite && L && (
        <form onSubmit={savePlan} className="bg-white shadow-sm p-4 flex flex-wrap items-end gap-3">
          <p className="m-0 w-full max-w-none text-left text-sm text-slate-600">{L.hasPlan ? `Current fee: ${naira(L.monthlyAmount)} a month, from ${monthName(L.startMonth)}.` : t("Set the monthly fee for this halaqah.")}</p>
          <label className="text-sm font-semibold text-lapis-800">{t("Monthly fee (₦)")}<input type="number" min="0" step="0.01" required className={`${field} mt-1 w-40`} value={plan.amount} onChange={e => setPlan({ ...plan, amount: e.target.value })} /></label>
          <label className="text-sm font-semibold text-lapis-800">{t("First month charged")}<input type="month" required className={`${field} mt-1`} value={plan.start} onChange={e => setPlan({ ...plan, start: e.target.value })} /></label>
          <button type="submit" className="px-5 py-2 bg-lapis-700 text-white text-sm font-bold hover:bg-lapis-800">{L.hasPlan ? t("Change fee") : t("Save fee")}</button>
        </form>
      )}

      {L && L.hasPlan && (
        <>
          <div className="grid grid-cols-3 gap-3">
            {[['Collected this month', naira(L.summary.collectedThisMonth)], ['Owed up to this month', naira(L.summary.outstanding)], ['Students owing', `${L.summary.owing} of ${L.summary.students}`]].map(([k, v]) => (
              <div key={k} className="bg-white border-t-2 border-lapis-700 p-3"><p className="m-0 max-w-none text-left text-[11px] uppercase tracking-wider text-slate-500">{k}</p><p className="m-0 max-w-none text-left font-heading text-xl text-lapis-800">{v}</p></div>
            ))}
          </div>
          <ul className="list-none m-0 p-0 bg-white shadow-sm">
            {L.students.map(s => (
              <li key={s.id} className="border-b border-lapis-100 last:border-b-0 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="font-heading text-lg text-lapis-800">{s.name}</span>
                    {s.custom && <span className="ml-2 px-1.5 py-0.5 text-[10px] font-bold uppercase bg-gold-100 text-gold-700">{t("Own amount")}</span>}
                    <p className="m-0 max-w-none text-left text-xs text-slate-500">{t("This month:")}{" "}{naira(s.monthPaid)}{" "}{t("of")}{" "}{naira(s.monthlyDue)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`font-bold ${s.outstanding > 0 ? 'text-rose-700' : 'text-lapis-700'}`}>{s.outstanding > 0 ? `Owes ${naira(s.outstanding)}` : t("Clear")}</span>
                    {s.whatsappUrl && <a href={s.whatsappUrl} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 border border-lapis-300 text-lapis-700 text-xs font-bold hover:bg-lapis-50 inline-flex items-center gap-1"><FiSend className="w-3 h-3" />{" "}{t("Remind")}</a>}
                    <button type="button" onClick={() => setOpen(open === s.id ? null : s.id)} className="px-3 py-1.5 bg-lapis-700 text-white text-xs font-bold">{open === s.id ? t("Close") : canWrite ? t("Open / pay") : t("Statement")}</button>
                  </div>
                </div>
                {open === s.id && <div className="mt-3"><StudentPanel s={s} period={period} canWrite={canWrite} onChanged={reload} /></div>}
              </li>
            ))}
            {L.students.length === 0 && <li className="p-5 text-slate-600">{t("There are no active students in this halaqah.")}</li>}
          </ul>
        </>
      )}
      {plansQ.isError && <p className="m-0 max-w-none text-left text-rose-700">{t("Could not load the halaqahs. Try again.")}</p>}
    </div>
  );
}

function Family() {
  const { user } = useAuth();
  const isParent = user?.role === 'parent';
  const wardsQ = useQuery({ queryKey: ['quran-fee-wards'], enabled: isParent, queryFn: () => getJson('/api/parents/my-wards') });
  const kids = isParent ? (wardsQ.data || []).map(w => ({ id: w.id, name: `${w.user?.firstName || ''} ${w.user?.lastName || ''}`.trim() })) : (user?.student?.id ? [{ id: user.student.id, name: `${user.firstName} ${user.lastName}` }] : []);
  const [pick, setPick] = useState(null);
  const id = pick || kids[0]?.id;
  const q = useQuery({ queryKey: ['quran-fee-family', id], enabled: !!id, queryFn: () => getJson(`/api/quran-tracker/fees/student/${id}`) });
  return (
    <div className="space-y-5">
      <header>
        <p className="max-w-none text-left m-0 text-[11px] font-bold uppercase tracking-[.2em] text-gold-600">{t("Tuition")}</p>
        <h1 className="m-0 text-left font-heading text-3xl sm:text-4xl text-lapis-800 font-medium leading-tight">{t("Fees")}</h1>
      </header>
      {kids.length > 1 && (
        <div role="tablist" className="flex flex-wrap gap-2">
          {kids.map(k => <button key={k.id} role="tab" aria-selected={k.id === id} onClick={() => setPick(k.id)} className={`px-4 py-2 text-sm font-semibold border ${k.id === id ? 'bg-lapis-700 text-white border-lapis-700' : 'bg-white text-lapis-700 border-lapis-200'}`}>{k.name}</button>)}
        </div>
      )}
      {!id && !wardsQ.isLoading && <div className="bg-white border-t-2 border-lapis-700 p-6 text-slate-600">{t("No student is linked to this account.")}</div>}
      {q.isLoading && <div className="h-32 animate-pulse bg-white" />}
      {q.isError && <p className="m-0 max-w-none text-left text-rose-700">{t("Could not load the statement. Try again.")}</p>}
      {q.data && (
        <section className="bg-white border-t-2 border-lapis-700 shadow-sm p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="m-0 font-heading text-2xl text-lapis-800 font-medium">{q.data.student.name}</h2>
            <p className={`m-0 font-bold ${q.data.outstanding > 0 ? 'text-rose-700' : 'text-lapis-700'}`}>{q.data.outstanding > 0 ? `Balance to pay: ${naira(q.data.outstanding)}` : t("Fees are up to date")}</p>
          </div>
          {q.data.monthlyAmount !== null && <p className="m-0 mt-1 max-w-none text-left text-sm text-slate-600">{t("Monthly fee:")}{" "}{naira(q.data.monthlyAmount)}</p>}
          <Statement st={q.data} canWrite={false} onChanged={() => {}} />
        </section>
      )}
    </div>
  );
}

const QuranFees = () => {
  const { user } = useAuth();
  return ['admin', 'principal'].includes(user?.role) ? <Office canWrite={user.role === 'admin'} /> : <Family />;
};

export default QuranFees;
