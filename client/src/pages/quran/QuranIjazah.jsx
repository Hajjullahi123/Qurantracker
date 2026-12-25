import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../utils/toast';
import { t, dateLocale } from '../../i18n';

export const RIWAYAT = [
  ['hafs', "Hafs from 'Asim"], ['shuabah', "Shu'bah from 'Asim"], ['warsh', 'Warsh from Nafi'], ['qalun', 'Qalun from Nafi'],
  ['duri', "Ad-Duri from Abu 'Amr"], ['susi', "As-Susi from Abu 'Amr"], ['ibn_dhakwan', 'Ibn Dhakwan from Ibn Amir'],
  ['hisham', 'Hisham from Ibn Amir'], ['khalaf', 'Khalaf from Hamzah'], ['other', 'Other']
];
const today = () => new Date().toISOString().slice(0, 10);
const inputCls = 'w-full border border-slate-200 rounded-xl px-3 py-2 bg-white';
const lbl = text => <span className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">{t(text)}</span>;
const fmt = d => new Date(d).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
const blank = (grantor = '', kind = 'ijazah') => ({ kind, riwayah: 'hafs', riwayahOther: '', scope: 'full', scopeDetail: '', grantor, sanad: '', grantedAt: today(), note: '' });

// A certificate of memorisation is not an ijazah: it carries no chain. A small tag keeps the two apart in every list.
const KindTag = ({ row }) => row.kind === 'certificate'
  ? <span className="inline-block mr-1.5 px-1.5 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-[10px] font-black uppercase tracking-wider text-sky-800 align-middle">{t('Certificate')}</span>
  : null;

const Modal = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
    <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-6 max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-black text-slate-900 text-left mb-0">{title}</h2>
        <button onClick={onClose} className="text-slate-400 hover:text-slate-700 text-xl leading-none" aria-label={t('Close')}>×</button>
      </div>
      {children}
    </div>
  </div>
);

// Where an ijazah stands. Families only ever see approved and withdrawn ones, so for them this shows nothing new.
const StatusNote = ({ row, staff }) => {
  if (row.status === 'pending') return (
    <div className="mt-1 rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-amber-900 text-left">
      <b>{t('Under review')}</b> · {t('Waiting for the administrator to approve it.')}
    </div>
  );
  if (row.status === 'rejected') return (
    <div className="mt-1 rounded-lg bg-rose-50 border border-rose-200 px-2.5 py-1.5 text-[11px] text-rose-900 text-left">
      <b>{t('Rejected')}</b>{row.rejectedReason ? <> · {t('Reason')}: {row.rejectedReason}</> : null}
    </div>
  );
  if (row.status === 'withdrawn') return <div className="text-[11px] font-bold text-rose-700 mt-0.5">{t('Withdrawn')}</div>;
  if (staff) return <div className="text-[11px] font-bold text-emerald-700 mt-0.5">{t('Approved')}</div>;
  return null;
};

const Row = ({ row, staff, canWithdraw, onWithdraw, canEdit, onEdit }) => (
  <li className="py-2.5 flex items-start justify-between gap-3">
    <div className="text-left min-w-0">
      <div className="text-sm font-semibold text-slate-900"><KindTag row={row} />{t(row.riwayahLabel)}{row.scope === 'part' && row.scopeDetail ? ` · ${row.scopeDetail}` : ` · ${t('Full Qur\'an')}`}</div>
      <div className="text-xs text-slate-500">{row.serial} · {fmt(row.grantedAt)} · {row.grantor}</div>
      <StatusNote row={row} staff={staff} />
    </div>
    <div className="flex flex-wrap justify-end gap-2 flex-shrink-0">
      {canEdit && ['pending', 'rejected'].includes(row.status) && <button onClick={() => onEdit(row)} className="px-3 py-1.5 rounded-xl border border-amber-300 text-xs font-bold text-amber-800 hover:bg-amber-50">{row.status === 'rejected' ? t('Edit and send again') : t('Edit')}</button>}
      <Link to={`/dashboard/quran-ijazah/${row.id}`} className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50">{['pending', 'rejected'].includes(row.status) ? t('Preview') : t('Open')}</Link>
      {canWithdraw && row.status === 'issued' && <button onClick={() => onWithdraw(row)} className="px-3 py-1.5 rounded-xl border border-rose-200 text-xs font-bold text-rose-700 hover:bg-rose-50">{t('Withdraw')}</button>}
    </div>
  </li>
);

// The administrator's queue: what teachers issued, waiting for a decision. Rejected ones stay listed with the reason.
const ReviewPanel = ({ onChanged }) => {
  const qc = useQueryClient();
  const [which, setWhich] = useState('pending');
  const [rejectRow, setRejectRow] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ['quranIjazahReview', which], retry: false, queryFn: async () => { const r = await api.get(`/api/quran-tracker/ijazah/review?status=${which}`); if (!r.ok) throw new Error('x'); return r.json(); } });
  const done = () => { qc.invalidateQueries({ queryKey: ['quranIjazahReview'] }); qc.invalidateQueries({ queryKey: ['quranIjazahClass'] }); onChanged && onChanged(); };
  const approve = async row => {
    setBusy(true);
    try {
      const r = await api.post(`/api/quran-tracker/ijazah/${row.id}/approve`, {});
      if (r.ok) { toast.success(row.kind === 'certificate' ? 'Certificate approved' : 'Ijazah approved'); done(); }
      else if (r.status !== 403) { const err = await r.json().catch(() => ({})); toast.error(err.error || 'Could not approve the ijazah'); done(); }
    } finally { setBusy(false); }
  };
  const reject = async e => {
    e.preventDefault(); setBusy(true);
    try {
      const r = await api.post(`/api/quran-tracker/ijazah/${rejectRow.id}/reject`, { reason });
      if (r.ok) { toast.success(rejectRow.kind === 'certificate' ? 'Certificate rejected' : 'Ijazah rejected'); setRejectRow(null); setReason(''); done(); }
      else if (r.status !== 403) { const err = await r.json().catch(() => ({})); toast.error(err.error || 'Could not reject the ijazah'); }
    } finally { setBusy(false); }
  };
  const counts = q.data?.counts || { pending: 0, rejected: 0 };
  const pill = (id, label, n) => <button onClick={() => setWhich(id)} className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest border ${which === id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'}`}>{t(label)} ({n})</button>;

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500 text-left m-0">{t('Check what the teacher wrote. An approved ijazah or certificate becomes valid and the family can see and print it. A rejected one goes back to the teacher with your reason.')}</p>
      <div className="flex gap-2">{pill('pending', 'Waiting for approval', counts.pending)}{pill('rejected', 'Rejected', counts.rejected)}</div>
      {q.isLoading && <div className="h-32 rounded-2xl bg-slate-100 animate-pulse" />}
      {q.isError && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">{t('Could not load the ijazat. Try again.')}</div>}
      {q.data && q.data.items.length === 0 && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500 text-sm">{which === 'pending' ? t('Nothing is waiting for approval.') : t('No rejected ijazat.')}</div>}
      {(q.data?.items || []).map(r => (
        <section key={r.id} className="rounded-2xl border border-slate-100 bg-white shadow-sm p-4 text-left">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-black text-slate-900 mb-0">{r.studentName}</h2>
              <div className="text-xs text-slate-500">{[r.className, r.serial].filter(Boolean).join(' · ')}</div>
            </div>
            <div className="text-xs text-slate-500 text-right">{t('Issued by')} {r.issuedBy || '—'}<br />{fmt(r.issuedAt)}</div>
          </div>
          <div className="mt-2 text-sm text-slate-900 font-semibold"><KindTag row={r} />{t(r.riwayahLabel)}{r.scope === 'part' && r.scopeDetail ? ` · ${r.scopeDetail}` : ` · ${t('Full Qur\'an')}`}</div>
          <div className="text-xs text-slate-600">{r.kind === 'certificate' ? t('Teacher who certifies it') : t('Sheikh who grants it')}: {r.grantor} · {fmt(r.grantedAt)}</div>
          {r.kind === 'certificate'
            ? <div className="mt-1 text-[11px] text-sky-800">{t('A certificate of memorization has no chain of narrators.')}</div>
            : <details className="mt-2">
              <summary className="cursor-pointer text-xs font-bold text-slate-600">{t('Chain of narrators')} ({r.sanad.length})</summary>
              <ol className="mt-1 mb-0 pl-5 text-xs text-slate-700 space-y-0.5">{r.sanad.map((n, i) => <li key={i}>{n}</li>)}</ol>
            </details>}
          {r.note && <div className="mt-2 text-xs italic text-slate-600">{r.note}</div>}
          {which === 'rejected' && <div className="mt-2 rounded-lg bg-rose-50 border border-rose-200 px-2.5 py-1.5 text-[11px] text-rose-900"><b>{t('Rejected')}</b>{r.reviewedBy ? ` · ${r.reviewedBy}` : ''}{r.rejectedReason ? <> · {t('Reason')}: {r.rejectedReason}</> : null}</div>}
          <div className="mt-3 flex flex-wrap gap-2">
            {which === 'pending' && <>
              <button disabled={busy} onClick={() => approve(r)} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black uppercase tracking-widest hover:bg-emerald-700 disabled:opacity-40">{t('Approve')}</button>
              <button disabled={busy} onClick={() => { setReason(''); setRejectRow(r); }} className="px-4 py-2 rounded-xl border border-rose-200 text-rose-700 text-xs font-black uppercase tracking-widest hover:bg-rose-50 disabled:opacity-40">{t('Reject')}</button>
            </>}
            <Link to={`/dashboard/quran-ijazah/${r.id}`} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-black uppercase tracking-widest text-slate-600 hover:bg-slate-50">{t('Preview')}</Link>
          </div>
        </section>
      ))}
      {rejectRow && (
        <Modal title={`${rejectRow.kind === 'certificate' ? t('Reject certificate') : t('Reject ijazah')} · ${rejectRow.serial}`} onClose={() => setRejectRow(null)}>
          <form onSubmit={reject} className="space-y-3">
            <p className="text-sm text-slate-600 text-left m-0">{t('The teacher will see your reason and can correct it and send it again.')}</p>
            <label className="block">{lbl('Reason')}<textarea value={reason} rows={3} maxLength={300} onChange={e => setReason(e.target.value)} className={inputCls} /></label>
            <div className="flex gap-2">
              <button type="submit" disabled={busy || reason.trim().length < 3} className="flex-1 py-3 rounded-xl bg-rose-700 text-white text-xs font-black uppercase tracking-widest disabled:opacity-40">{t('Reject')}</button>
              <button type="button" onClick={() => setRejectRow(null)} className="px-5 py-3 rounded-xl border border-slate-200 text-xs font-black uppercase tracking-widest text-slate-600">{t('Cancel')}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

const FamilyView = () => {
  const q = useQuery({ queryKey: ['quranIjazahMine'], retry: false, queryFn: async () => { const r = await api.get('/api/quran-tracker/ijazah/mine'); if (!r.ok) throw new Error('x'); return r.json(); } });
  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl font-black text-slate-900 text-left mb-0">{t('Ijazah')}</h1>
        <p className="text-sm text-slate-500 text-left m-0">{t('Licences to recite or teach, and certificates of memorization.')}</p></div>
      {q.isLoading && <div className="h-32 rounded-2xl bg-slate-100 animate-pulse" />}
      {q.isError && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">{t('Could not load the ijazat. Try again.')}</div>}
      {q.data && q.data.every(s => s.ijazat.length === 0) && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500 text-sm">{t('No ijazah or certificate has been granted yet.')}</div>}
      {q.data && q.data.filter(s => s.ijazat.length).map(s => (
        <section key={s.id} className="rounded-2xl border border-slate-100 bg-white shadow-sm p-4">
          <h2 className="text-base font-black text-slate-900 text-left mb-1">{s.name}</h2>
          <ul className="list-none m-0 p-0 divide-y divide-slate-100">{s.ijazat.map(r => <Row key={r.id} row={r} />)}</ul>
        </section>
      ))}
    </div>
  );
};

const StaffView = ({ role }) => {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [classId, setClassId] = useState('');
  const [grantFor, setGrantFor] = useState(null);
  const [form, setForm] = useState(blank());
  const [withdrawRow, setWithdrawRow] = useState(null);
  const [editRow, setEditRow] = useState(null); // an ijazah the teacher is correcting before sending it for approval again
  const [view, setView] = useState('students');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const classesQ = useQuery({ queryKey: ['quranMyClasses'], retry: false, queryFn: async () => { const r = await api.get('/api/quran-tracker/my-classes'); if (!r.ok) throw new Error('x'); return r.json(); } });
  useEffect(() => { if (!classId && classesQ.data?.length) setClassId(String(classesQ.data[0].id)); }, [classesQ.data, classId]);
  const listQ = useQuery({ queryKey: ['quranIjazahClass', classId], enabled: !!classId, retry: false, queryFn: async () => { const r = await api.get(`/api/quran-tracker/ijazah/class/${classId}`); if (!r.ok) throw new Error('x'); return r.json(); } });
  const refresh = () => qc.invalidateQueries({ queryKey: ['quranIjazahClass'] });
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const myName = `${user?.firstName || ''} ${user?.lastName || ''}`.trim();
  const isReviewer = ['admin', 'principal'].includes(role);
  // shares its cache with the review panel, so the tab badge and the list always agree
  const pendingQ = useQuery({ queryKey: ['quranIjazahReview', 'pending'], enabled: isReviewer, retry: false, queryFn: async () => { const r = await api.get('/api/quran-tracker/ijazah/review?status=pending'); if (!r.ok) throw new Error('x'); return r.json(); } });
  const closeGrant = () => { setGrantFor(null); setEditRow(null); };
  const startEdit = async (student, row) => {
    const r = await api.get(`/api/quran-tracker/ijazah/${row.id}`);
    if (!r.ok) { toast.error('Could not open the ijazah'); return; }
    const d = await r.json();
    setForm({ kind: d.kind || 'ijazah', riwayah: d.riwayah, riwayahOther: d.riwayahOther || '', scope: d.scope, scopeDetail: d.scopeDetail || '', grantor: d.grantor, sanad: (d.sanad || []).join('\n'), grantedAt: String(d.grantedAt).slice(0, 10), note: d.note || '' });
    setEditRow(row); setGrantFor(student);
  };

  const grant = async e => {
    e.preventDefault(); setBusy(true);
    try {
      const r = editRow ? await api.put(`/api/quran-tracker/ijazah/${editRow.id}`, form) : await api.post('/api/quran-tracker/ijazah', { studentId: grantFor.id, ...form });
      if (r.ok) {
        const d = await r.json().catch(() => ({}));
        toast.success(editRow ? 'Sent to the administrator for approval again' : d.status === 'pending' ? 'Sent to the administrator for approval' : form.kind === 'certificate' ? 'Certificate granted' : 'Ijazah granted');
        closeGrant(); refresh(); qc.invalidateQueries({ queryKey: ['quranIjazahReview'] });
      }
      else if (r.status !== 403) { const err = await r.json().catch(() => ({})); toast.error(err.error || 'Could not grant the ijazah'); }
    } finally { setBusy(false); }
  };
  const withdraw = async e => {
    e.preventDefault(); setBusy(true);
    try {
      const r = await api.post(`/api/quran-tracker/ijazah/${withdrawRow.id}/withdraw`, { reason });
      if (r.ok) { toast.success('Ijazah withdrawn'); setWithdrawRow(null); setReason(''); refresh(); }
      else if (r.status !== 403) { const err = await r.json().catch(() => ({})); toast.error(err.error || 'Could not withdraw the ijazah'); }
    } finally { setBusy(false); }
  };
  const canGrant = ['admin', 'teacher'].includes(role);
  const isCert = form.kind === 'certificate';
  const all = (listQ.data || []).flatMap(s => s.ijazat);
  const nWaiting = all.filter(i => i.status === 'pending').length;
  const nRejected = all.filter(i => i.status === 'rejected').length;
  const nToReview = pendingQ.data?.counts?.pending || 0;

  const header = (
    <div><h1 className="text-2xl font-black text-slate-900 text-left mb-0">{t('Ijazah')}</h1>
      <p className="text-sm text-slate-500 text-left m-0">{t('Record the licence a student has received, with the riwayah and the chain of narrators written by the sheikh. A teacher with no chain can issue a certificate of memorization instead.')}</p></div>
  );
  const tabs = isReviewer ? (
    <div className="flex gap-2">
      {[['students', t('Students')], ['review', `${t('Waiting for approval')}${nToReview ? ` (${nToReview})` : ''}`]].map(([id, label]) => (
        <button key={id} onClick={() => setView(id)} className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest border ${view === id ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-white text-slate-600 border-slate-200'}`}>{label}</button>
      ))}
    </div>
  ) : null;
  if (isReviewer && view === 'review') return <div className="space-y-4">{header}{tabs}<ReviewPanel /></div>;

  return (
    <div className="space-y-4">
      {header}
      {tabs}
      {isReviewer && nToReview > 0 && <button onClick={() => setView('review')} className="w-full text-left rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-900">{nToReview} {t('ijazat and certificates are waiting for your approval.')} <span className="underline">{t('Review them')}</span></button>}
      {!isReviewer && (nWaiting > 0 || nRejected > 0) && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-700 text-left space-y-1">
          {nWaiting > 0 && <div>{nWaiting} {t('under review by the administrator.')}</div>}
          {nRejected > 0 && <div className="font-bold text-rose-700">{nRejected} {t('rejected. Open it to see the reason, correct it and send it again.')}</div>}
        </div>
      )}
      <label className="block max-w-xs">{lbl('Halaqah')}
        <select value={classId} onChange={e => setClassId(e.target.value)} className={inputCls}>
          {(classesQ.data || []).map(c => <option key={c.id} value={c.id}>{c.name} {c.arm || ''}</option>)}
        </select></label>
      {classesQ.data && classesQ.data.length === 0 && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500 text-sm">{t('No class is linked to you in the Qur\'an tracker yet.')}</div>}
      {listQ.isLoading && classId && <div className="h-32 rounded-2xl bg-slate-100 animate-pulse" />}
      {listQ.isError && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">{t('Could not load the ijazat. Try again.')}</div>}
      <div className="space-y-3">
        {(listQ.data || []).map(s => (
          <section key={s.id} className="rounded-2xl border border-slate-100 bg-white shadow-sm p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-black text-slate-900 text-left mb-0">{s.name}</h2>
              {canGrant && (
                <div className="flex flex-wrap justify-end gap-2">
                  <button onClick={() => { setForm(blank(myName, 'ijazah')); setGrantFor(s); }} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black uppercase tracking-widest hover:bg-emerald-700">{t('Grant ijazah')}</button>
                  <button onClick={() => { setForm(blank(myName, 'certificate')); setGrantFor(s); }} className="px-4 py-2 rounded-xl border border-sky-300 bg-sky-50 text-sky-900 text-xs font-black uppercase tracking-widest hover:bg-sky-100">{t('Memorization certificate')}</button>
                </div>
              )}
            </div>
            {s.ijazat.length === 0
              ? <p className="max-w-none text-left m-0 mt-1 text-sm text-slate-400">{t('No ijazah or certificate yet.')}</p>
              : <ul className="list-none m-0 p-0 mt-1 divide-y divide-slate-100">{s.ijazat.map(r => <Row key={r.id} row={r} staff canWithdraw={role === 'admin'} onWithdraw={setWithdrawRow} canEdit={canGrant && r.issuedById === user?.id} onEdit={row => startEdit(s, row)} />)}</ul>}
          </section>
        ))}
      </div>

      {grantFor && (
        <Modal title={`${editRow ? (isCert ? t('Edit certificate') : t('Edit ijazah')) : (isCert ? t('Memorization certificate') : t('Grant ijazah'))} · ${grantFor.name}`} onClose={closeGrant}>
          <form onSubmit={grant} className="space-y-3">
            {isCert && <p className="text-sm text-sky-900 bg-sky-50 border border-sky-200 rounded-xl px-3 py-2 text-left m-0">{t('This certificate says the student has memorized the Qur\'an or a part of it. It is not an ijazah and has no chain of narrators.')}{isReviewer ? '' : ` ${t('The administrator must approve it before the family can see it.')}`}</p>}
            <label className="block">{lbl('Riwayah')}
              <select value={form.riwayah} onChange={e => set('riwayah', e.target.value)} className={inputCls}>{RIWAYAT.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select></label>
            {form.riwayah === 'other' && <label className="block">{lbl('Name of the riwayah')}<input value={form.riwayahOther} maxLength={80} onChange={e => set('riwayahOther', e.target.value)} className={inputCls} /></label>}
            <label className="block">{lbl('It covers')}
              <select value={form.scope} onChange={e => set('scope', e.target.value)} className={inputCls}><option value="full">{t("The full Qur'an")}</option><option value="part">{t('A part of it')}</option></select></label>
            {form.scope === 'part' && <label className="block">{lbl('Which part')}<input value={form.scopeDetail} maxLength={160} onChange={e => set('scopeDetail', e.target.value)} placeholder={t('e.g. Juz 1 to 10')} className={inputCls} /></label>}
            <label className="block">{lbl(isCert ? 'Teacher who certifies it' : 'Sheikh who grants it')}<input value={form.grantor} maxLength={100} onChange={e => set('grantor', e.target.value)} className={inputCls} /></label>
            {!isCert && <label className="block">{lbl('Chain of narrators')}
              <textarea value={form.sanad} rows={6} onChange={e => set('sanad', e.target.value)} placeholder={t('One name per line')} className={inputCls} />
              <span className="block text-xs text-slate-500 mt-1">{t("Start with the grantor's own teacher and go up, one name per line. Write exactly what the sheikh gives. The app adds no names.")}</span></label>}
            <label className="block">{lbl('Date granted')}<input type="date" max={today()} value={form.grantedAt} onChange={e => set('grantedAt', e.target.value)} className={inputCls} /></label>
            <label className="block">{lbl('Note (optional)')}<input value={form.note} maxLength={300} onChange={e => set('note', e.target.value)} className={inputCls} /></label>
            <div className="flex gap-2 pt-1">
              <button type="submit" disabled={busy} className="flex-1 py-3 rounded-xl bg-emerald-600 text-white text-xs font-black uppercase tracking-widest disabled:opacity-40">{busy ? t('Saving…') : editRow ? t('Send for approval') : isCert ? (isReviewer ? t('Grant certificate') : t('Send for approval')) : t('Grant ijazah')}</button>
              <button type="button" onClick={closeGrant} className="px-5 py-3 rounded-xl border border-slate-200 text-xs font-black uppercase tracking-widest text-slate-600">{t('Cancel')}</button>
            </div>
          </form>
        </Modal>
      )}
      {withdrawRow && (
        <Modal title={`${t('Withdraw ijazah')} · ${withdrawRow.serial}`} onClose={() => setWithdrawRow(null)}>
          <form onSubmit={withdraw} className="space-y-3">
            <p className="text-sm text-slate-600 text-left m-0">{t('The record stays and is marked as withdrawn, with the reason.')}</p>
            <label className="block">{lbl('Reason')}<textarea value={reason} rows={3} maxLength={300} onChange={e => setReason(e.target.value)} className={inputCls} /></label>
            <div className="flex gap-2">
              <button type="submit" disabled={busy || reason.trim().length < 3} className="flex-1 py-3 rounded-xl bg-rose-700 text-white text-xs font-black uppercase tracking-widest disabled:opacity-40">{t('Withdraw')}</button>
              <button type="button" onClick={() => setWithdrawRow(null)} className="px-5 py-3 rounded-xl border border-slate-200 text-xs font-black uppercase tracking-widest text-slate-600">{t('Cancel')}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

const QuranIjazah = () => {
  const { user } = useAuth();
  return ['parent', 'student'].includes(user?.role) ? <FamilyView /> : <StaffView role={user?.role} />;
};
export default QuranIjazah;
