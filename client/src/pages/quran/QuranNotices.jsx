import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { toast } from '../../utils/toast';
import { useAuth } from '../../context/AuthContext';
import { FiSend, FiTrash2, FiBookmark } from 'react-icons/fi';
import { t, dateLocale } from '../../i18n';

const CATEGORIES = [
  { key: 'general', label: 'General', chip: 'bg-lapis-50 text-lapis-700' },
  { key: 'urgent', label: 'Urgent', chip: 'bg-rose-100 text-rose-700' },
  { key: 'event', label: 'Event', chip: 'bg-gold-100 text-gold-700' },
  { key: 'holiday', label: 'Holiday', chip: 'bg-emerald-100 text-emerald-700' },
  { key: 'exam', label: 'Exam', chip: 'bg-slate-100 text-slate-700' }
];
const WHOLE_SCHOOL = [
  { value: 'all', label: 'Everyone in the school' },
  { value: 'parent', label: 'All parents' },
  { value: 'student', label: 'All students' },
  { value: 'teacher', label: 'All teachers' }
];
const fmt = d => new Date(d).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
const emptyForm = { title: '', content: '', audience: '', category: 'general', isPinned: false, expiresAt: '' };

// Notices for the whole school or for one halaqah. Teachers post to their own halaqahs; the office posts to anyone.
const QuranNotices = () => {
  const { user } = useAuth();
  const qc = useQueryClient();
  const office = ['admin', 'principal'].includes(user?.role);
  const canPost = office || user?.role === 'teacher';
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [sending, setSending] = useState(false);

  const listQ = useQuery({
    queryKey: ['quran-notices'],
    queryFn: async () => { const r = await api.get('/api/quran-tracker/notices'); if (!r.ok) throw new Error('x'); return r.json(); }
  });
  const classesQ = useQuery({
    queryKey: ['quran-my-classes'],
    enabled: canPost,
    queryFn: async () => { const r = await api.get('/api/quran-tracker/my-classes'); if (!r.ok) throw new Error('x'); return r.json(); }
  });
  const classes = classesQ.data || [];
  const audiences = [
    ...(office ? WHOLE_SCHOOL : []),
    ...classes.map(c => ({ value: `class:${c.id}`, label: `Halaqah: ${[c.name, c.arm].filter(Boolean).join(' ')}` }))
  ];
  const audience = form.audience || audiences[0]?.value || '';

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const submit = async e => {
    e.preventDefault();
    if (!audience) { toast.error('Choose who should get this notice'); return; }
    setSending(true);
    try {
      const r = await api.post('/api/quran-tracker/notices', { ...form, audience, expiresAt: form.expiresAt || undefined });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast.error(d.error || 'Could not post the notice'); return; }
      toast.success(`Notice posted. ${d.recipients || 0} ${d.recipients === 1 ? 'person' : 'people'} notified.`);
      setForm(emptyForm); setOpen(false);
      qc.invalidateQueries({ queryKey: ['quran-notices'] });
    } catch (err) {
      toast.error('Connection problem. Try again.');
    } finally { setSending(false); }
  };
  const remove = async n => {
    if (!window.confirm(`Remove "${n.title}"?`)) return;
    const r = await api.delete(`/api/quran-tracker/notices/${n.id}`);
    if (r.ok) { toast.success('Notice removed'); qc.invalidateQueries({ queryKey: ['quran-notices'] }); }
    else toast.error('Could not remove it');
  };

  const notices = listQ.data || [];
  const noTarget = canPost && classesQ.isSuccess && !audiences.length;
  const field = 'w-full border border-lapis-200 bg-white px-3 py-2 text-slate-800 focus:outline-none focus:border-lapis-600';

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="max-w-none text-left m-0 text-[11px] font-bold uppercase tracking-[.2em] text-gold-600">{t("Notices")}</p>
          <h1 className="m-0 text-left font-heading text-3xl sm:text-4xl text-lapis-800 font-medium leading-tight">{t("Notice board")}</h1>
        </div>
        {canPost && (
          <button type="button" onClick={() => setOpen(o => !o)} className="px-5 py-2 bg-gold-400 text-lapis-900 text-sm font-bold hover:bg-gold-300 inline-flex items-center gap-2">
            <FiSend className="w-4 h-4" /> {open ? t("Close") : t("New notice")}
          </button>
        )}
      </header>

      {noTarget && <div className="bg-white border-t-2 border-lapis-700 p-6 text-slate-600">{t("No halaqah is linked to you yet, so there is nobody to send a notice to. Ask the school administrator to assign you to a class.")}</div>}

      {open && audiences.length > 0 && (
        <form onSubmit={submit} className="bg-white border-t-2 border-gold-400 shadow-sm p-5 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-semibold text-lapis-800">{t("Send to")}<select className={`${field} mt-1`} value={audience} onChange={e => set('audience', e.target.value)}>
                {audiences.map(a => <option key={a.value} value={a.value}>{t(a.label)}</option>)}
              </select>
            </label>
            <label className="block text-sm font-semibold text-lapis-800">{t("Type")}<select className={`${field} mt-1`} value={form.category} onChange={e => set('category', e.target.value)}>
                {CATEGORIES.map(c => <option key={c.key} value={c.key}>{t(c.label)}</option>)}
              </select>
            </label>
          </div>
          <label className="block text-sm font-semibold text-lapis-800">{t("Title")}<input className={`${field} mt-1`} maxLength={120} required value={form.title} onChange={e => set('title', e.target.value)} placeholder={t("e.g. Halaqah moves to 4 pm on Friday")} />
          </label>
          <label className="block text-sm font-semibold text-lapis-800">{t("Message")}<textarea className={`${field} mt-1 min-h-[110px]`} maxLength={2000} required value={form.content} onChange={e => set('content', e.target.value)} />
          </label>
          <div className="flex flex-wrap items-center gap-5">
            <label className="text-sm font-semibold text-lapis-800">{t("Show until (optional)")}<input type="date" className={`${field} mt-1`} value={form.expiresAt} onChange={e => set('expiresAt', e.target.value)} />
            </label>
            {office && (
              <label className="inline-flex items-center gap-2 text-sm font-semibold text-lapis-800">
                <input type="checkbox" checked={form.isPinned} onChange={e => set('isPinned', e.target.checked)} />{" "}{t("Pin to the top")}</label>
            )}
          </div>
          <p className="m-0 max-w-none text-left text-xs text-slate-500">{t("Everyone in the audience gets a phone notification if they have turned notifications on.")}</p>
          <button type="submit" disabled={sending} className="px-6 py-2 bg-lapis-700 text-white text-sm font-bold hover:bg-lapis-800 disabled:opacity-50">{sending ? t("Posting…") : t("Post notice")}</button>
        </form>
      )}

      {listQ.isLoading && <div className="h-40 animate-pulse bg-white" />}
      {listQ.isError && <p className="m-0 max-w-none text-left text-rose-700">{t("Could not load notices. Try again.")}</p>}
      {listQ.isSuccess && notices.length === 0 && <div className="bg-white border-t-2 border-lapis-700 p-6 text-slate-600">{t("There are no notices right now.")}</div>}

      <ul className="list-none m-0 p-0 space-y-3">
        {notices.map(n => {
          const cat = CATEGORIES.find(c => c.key === n.category) || CATEGORIES[0];
          const canRemove = office || n.mine;
          return (
            <li key={n.id} className={`bg-white shadow-sm p-5 border-l-4 ${n.isPinned ? 'border-gold-400' : 'border-lapis-200'}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${cat.chip}`}>{t(cat.label)}</span>
                  <span className="px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600">{n.halaqah ? n.halaqah : n.audience === 'all' ? t("Everyone") : n.audience}</span>
                  {n.isPinned && <FiBookmark className="w-4 h-4 text-gold-600" aria-label={t("Pinned")} />}
                </div>
                {canRemove && <button type="button" onClick={() => remove(n)} className="p-1.5 text-rose-500 hover:text-rose-700" aria-label={t("Remove notice")}><FiTrash2 className="w-4 h-4" /></button>}
              </div>
              <h2 className="m-0 mt-2 text-left font-heading text-xl text-lapis-800 font-medium">{n.title}</h2>
              <p className="m-0 mt-1 max-w-none text-left text-slate-700 whitespace-pre-line">{n.content}</p>
              <p className="m-0 mt-3 max-w-none text-left text-xs text-slate-500">{n.author ? `${n.author} · ` : ''}{fmt(n.createdAt)}{n.expiresAt ? ` · until ${fmt(n.expiresAt)}` : ''}</p>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default QuranNotices;
