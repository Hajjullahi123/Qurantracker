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
const blank = (grantor = '') => ({ riwayah: 'hafs', riwayahOther: '', scope: 'full', scopeDetail: '', grantor, sanad: '', grantedAt: today(), note: '' });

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

const Row = ({ row, canWithdraw, onWithdraw }) => (
  <li className="py-2.5 flex items-start justify-between gap-3">
    <div className="text-left min-w-0">
      <div className="text-sm font-semibold text-slate-900">{t(row.riwayahLabel)}{row.scope === 'part' && row.scopeDetail ? ` · ${row.scopeDetail}` : ` · ${t('Full Qur\'an')}`}</div>
      <div className="text-xs text-slate-500">{row.serial} · {fmt(row.grantedAt)} · {row.grantor}</div>
      {row.status === 'withdrawn' && <div className="text-[11px] font-bold text-rose-700 mt-0.5">{t('Withdrawn')}</div>}
    </div>
    <div className="flex gap-2 flex-shrink-0">
      <Link to={`/dashboard/quran-ijazah/${row.id}`} className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50">{t('Open')}</Link>
      {canWithdraw && row.status !== 'withdrawn' && <button onClick={() => onWithdraw(row)} className="px-3 py-1.5 rounded-xl border border-rose-200 text-xs font-bold text-rose-700 hover:bg-rose-50">{t('Withdraw')}</button>}
    </div>
  </li>
);

const FamilyView = () => {
  const q = useQuery({ queryKey: ['quranIjazahMine'], retry: false, queryFn: async () => { const r = await api.get('/api/quran-tracker/ijazah/mine'); if (!r.ok) throw new Error('x'); return r.json(); } });
  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl font-black text-slate-900 text-left mb-0">{t('Ijazah')}</h1>
        <p className="text-sm text-slate-500 text-left m-0">{t('Licences to recite or teach, with the chain of narrators.')}</p></div>
      {q.isLoading && <div className="h-32 rounded-2xl bg-slate-100 animate-pulse" />}
      {q.isError && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">{t('Could not load the ijazat. Try again.')}</div>}
      {q.data && q.data.every(s => s.ijazat.length === 0) && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500 text-sm">{t('No ijazah has been granted yet.')}</div>}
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
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const classesQ = useQuery({ queryKey: ['quranMyClasses'], retry: false, queryFn: async () => { const r = await api.get('/api/quran-tracker/my-classes'); if (!r.ok) throw new Error('x'); return r.json(); } });
  useEffect(() => { if (!classId && classesQ.data?.length) setClassId(String(classesQ.data[0].id)); }, [classesQ.data, classId]);
  const listQ = useQuery({ queryKey: ['quranIjazahClass', classId], enabled: !!classId, retry: false, queryFn: async () => { const r = await api.get(`/api/quran-tracker/ijazah/class/${classId}`); if (!r.ok) throw new Error('x'); return r.json(); } });
  const refresh = () => qc.invalidateQueries({ queryKey: ['quranIjazahClass'] });
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const myName = `${user?.firstName || ''} ${user?.lastName || ''}`.trim();

  const grant = async e => {
    e.preventDefault(); setBusy(true);
    try {
      const r = await api.post('/api/quran-tracker/ijazah', { studentId: grantFor.id, ...form });
      if (r.ok) { toast.success('Ijazah granted'); setGrantFor(null); refresh(); }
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

  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl font-black text-slate-900 text-left mb-0">{t('Ijazah')}</h1>
        <p className="text-sm text-slate-500 text-left m-0">{t('Record the licence a student has received, with the riwayah and the chain of narrators written by the sheikh.')}</p></div>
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
              {canGrant && <button onClick={() => { setForm(blank(myName)); setGrantFor(s); }} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black uppercase tracking-widest hover:bg-emerald-700">{t('Grant ijazah')}</button>}
            </div>
            {s.ijazat.length === 0
              ? <p className="max-w-none text-left m-0 mt-1 text-sm text-slate-400">{t('No ijazah yet.')}</p>
              : <ul className="list-none m-0 p-0 mt-1 divide-y divide-slate-100">{s.ijazat.map(r => <Row key={r.id} row={r} canWithdraw={role === 'admin'} onWithdraw={setWithdrawRow} />)}</ul>}
          </section>
        ))}
      </div>

      {grantFor && (
        <Modal title={`${t('Grant ijazah')} · ${grantFor.name}`} onClose={() => setGrantFor(null)}>
          <form onSubmit={grant} className="space-y-3">
            <label className="block">{lbl('Riwayah')}
              <select value={form.riwayah} onChange={e => set('riwayah', e.target.value)} className={inputCls}>{RIWAYAT.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select></label>
            {form.riwayah === 'other' && <label className="block">{lbl('Name of the riwayah')}<input value={form.riwayahOther} maxLength={80} onChange={e => set('riwayahOther', e.target.value)} className={inputCls} /></label>}
            <label className="block">{lbl('It covers')}
              <select value={form.scope} onChange={e => set('scope', e.target.value)} className={inputCls}><option value="full">{t("The full Qur'an")}</option><option value="part">{t('A part of it')}</option></select></label>
            {form.scope === 'part' && <label className="block">{lbl('Which part')}<input value={form.scopeDetail} maxLength={160} onChange={e => set('scopeDetail', e.target.value)} placeholder={t('e.g. Juz 1 to 10')} className={inputCls} /></label>}
            <label className="block">{lbl('Sheikh who grants it')}<input value={form.grantor} maxLength={100} onChange={e => set('grantor', e.target.value)} className={inputCls} /></label>
            <label className="block">{lbl('Chain of narrators')}
              <textarea value={form.sanad} rows={6} onChange={e => set('sanad', e.target.value)} placeholder={t('One name per line')} className={inputCls} />
              <span className="block text-xs text-slate-500 mt-1">{t("Start with the grantor's own teacher and go up, one name per line. Write exactly what the sheikh gives. The app adds no names.")}</span></label>
            <label className="block">{lbl('Date granted')}<input type="date" max={today()} value={form.grantedAt} onChange={e => set('grantedAt', e.target.value)} className={inputCls} /></label>
            <label className="block">{lbl('Note (optional)')}<input value={form.note} maxLength={300} onChange={e => set('note', e.target.value)} className={inputCls} /></label>
            <div className="flex gap-2 pt-1">
              <button type="submit" disabled={busy} className="flex-1 py-3 rounded-xl bg-emerald-600 text-white text-xs font-black uppercase tracking-widest disabled:opacity-40">{busy ? t('Saving…') : t('Grant ijazah')}</button>
              <button type="button" onClick={() => setGrantFor(null)} className="px-5 py-3 rounded-xl border border-slate-200 text-xs font-black uppercase tracking-widest text-slate-600">{t('Cancel')}</button>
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
