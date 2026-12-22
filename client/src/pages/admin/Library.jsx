import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { api } from '../../api';
import { Modal, Picker, PageHeader, Empty, Skeleton, inputCls, labelCls, btnPrimary, btnGhost, fmtDate } from '../../components/ops/OpsUi';

const EMPTY_BOOK = { title: '', author: '', isbn: '', category: '', shelf: '', copies: 1 };

// Library: catalogue, lending and returns
const Library = () => {
  const [tab, setTab] = useState('books');
  const [books, setBooks] = useState([]);
  const [loans, setLoans] = useState([]);
  const [loanFilter, setLoanFilter] = useState('out');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [bookForm, setBookForm] = useState(null);
  const [issue, setIssue] = useState(null); // { book, who, days }
  const [saving, setSaving] = useState(false);

  const loadBooks = useCallback(async () => {
    try {
      const res = await api.get(`/api/library/books?q=${encodeURIComponent(q.trim())}`);
      if (!res.ok) throw new Error();
      setBooks(await res.json());
    } catch { toast.error('Could not load the books'); }
  }, [q]);
  const loadLoans = useCallback(async () => {
    try {
      const res = await api.get(`/api/library/loans?status=${loanFilter}`);
      if (!res.ok) throw new Error();
      setLoans(await res.json());
    } catch { toast.error('Could not load the loans'); }
  }, [loanFilter]);

  useEffect(() => { const t = setTimeout(async () => { setLoading(true); await loadBooks(); setLoading(false); }, 250); return () => clearTimeout(t); }, [loadBooks]);
  useEffect(() => { if (tab === 'loans') loadLoans(); }, [tab, loadLoans]);

  const saveBook = async (e) => {
    e.preventDefault(); setSaving(true);
    try {
      const body = { ...bookForm, copies: Number(bookForm.copies) };
      const res = bookForm.id ? await api.put(`/api/library/books/${bookForm.id}`, body) : await api.post('/api/library/books', body);
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(out.error || 'Could not save'); setSaving(false); return; }
      toast.success('Saved'); setBookForm(null); loadBooks();
    } catch { toast.error('Could not save'); }
    setSaving(false);
  };
  const removeBook = async (b) => {
    if (!window.confirm(`Remove "${b.title}" from the catalogue?`)) return;
    try {
      const res = await api.delete(`/api/library/books/${b.id}`);
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(out.error || 'Could not remove'); return; }
      toast.success('Removed'); loadBooks();
    } catch { toast.error('Could not remove'); }
  };
  const doIssue = async (e) => {
    e.preventDefault();
    if (!issue.who) { toast.error('Choose who is borrowing'); return; }
    setSaving(true);
    try {
      const body = { bookId: issue.book.id, days: Number(issue.days), ...(issue.who.type === 'staff' ? { userId: issue.who.id } : { studentId: issue.who.id }) };
      const res = await api.post('/api/library/loans', body);
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(out.error || 'Could not issue'); setSaving(false); return; }
      toast.success(`Issued to ${out.borrower}`); setIssue(null); loadBooks();
    } catch { toast.error('Could not issue'); }
    setSaving(false);
  };
  const doReturn = async (l) => {
    try {
      const res = await api.post(`/api/library/loans/${l.id}/return`, {});
      if (!res.ok) throw new Error();
      toast.success('Returned'); loadLoans(); loadBooks();
    } catch { toast.error('Could not record the return'); }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Library" subtitle="Catalogue, lending and returns for students and staff."
        action={<button type="button" className={btnPrimary} onClick={() => setBookForm({ ...EMPTY_BOOK })}>Add book</button>} />

      <div className="flex gap-2">
        {[['books', 'Books'], ['loans', 'Loans']].map(([k, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className={`px-4 py-2 rounded-xl text-sm font-semibold ${tab === k ? 'bg-indigo-600 text-white' : 'bg-white border border-gray-300 text-gray-800 hover:bg-gray-50'}`}>{label}</button>
        ))}
      </div>

      {tab === 'books' ? (
        <>
          <input className={inputCls} placeholder="Search title, author, ISBN or category" value={q} onChange={e => setQ(e.target.value)} aria-label="Search books" />
          {loading ? <Skeleton /> : books.length === 0 ? <Empty>No books yet. Add the first one.</Empty> : (
            <ul className="space-y-3">
              {books.map(b => (
                <li key={b.id} className="bg-white rounded-2xl border border-gray-200 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-gray-900 text-base">{b.title}</p>
                    <p className="text-sm text-gray-700">{[b.author, b.category, b.shelf && `Shelf ${b.shelf}`].filter(Boolean).join(' · ')}</p>
                    <p className={`text-sm font-semibold mt-1 ${b.available === 0 ? 'text-red-700' : 'text-green-700'}`}>{b.available} of {b.copies} available</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-sm font-semibold">
                    <button type="button" disabled={b.available === 0} className={btnPrimary} onClick={() => setIssue({ book: b, who: null, days: 14 })}>Issue</button>
                    <button type="button" className="text-indigo-600 hover:underline" onClick={() => setBookForm({ id: b.id, title: b.title, author: b.author, isbn: b.isbn, category: b.category, shelf: b.shelf, copies: b.copies })}>Edit</button>
                    <button type="button" className="text-red-600 hover:underline" onClick={() => removeBook(b)}>Remove</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <>
          <select className={`${inputCls} !w-auto`} value={loanFilter} onChange={e => setLoanFilter(e.target.value)} aria-label="Loan filter">
            <option value="out">On loan</option><option value="overdue">Overdue</option><option value="returned">Returned</option>
          </select>
          {loans.length === 0 ? <Empty>Nothing here.</Empty> : (
            <ul className="space-y-3">
              {loans.map(l => (
                <li key={l.id} className="bg-white rounded-2xl border border-gray-200 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-gray-900 text-base">{l.title}</p>
                    <p className="text-sm text-gray-700">{l.borrower} <span className="capitalize">({l.borrowerType})</span>{l.detail ? ` · ${l.detail}` : ''}</p>
                    <p className="text-sm text-gray-700">Issued {fmtDate(l.issuedAt)} · Due {fmtDate(l.dueAt)}{l.returnedAt ? ` · Returned ${fmtDate(l.returnedAt)}` : ''}</p>
                    {l.overdue && <p className="text-sm font-semibold text-red-700 mt-1">{l.daysOverdue} day{l.daysOverdue === 1 ? '' : 's'} overdue</p>}
                  </div>
                  {!l.returnedAt && <button type="button" className={btnPrimary} onClick={() => doReturn(l)}>Mark returned</button>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {bookForm && (
        <Modal title={bookForm.id ? 'Edit book' : 'Add book'} onClose={() => setBookForm(null)}>
          <form onSubmit={saveBook} className="space-y-3">
            <div><label className={labelCls}>Title</label><input className={inputCls} maxLength={200} value={bookForm.title} onChange={e => setBookForm({ ...bookForm, title: e.target.value })} required /></div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div><label className={labelCls}>Author</label><input className={inputCls} maxLength={150} value={bookForm.author} onChange={e => setBookForm({ ...bookForm, author: e.target.value })} /></div>
              <div><label className={labelCls}>ISBN</label><input className={inputCls} maxLength={30} value={bookForm.isbn} onChange={e => setBookForm({ ...bookForm, isbn: e.target.value })} /></div>
              <div><label className={labelCls}>Category</label><input className={inputCls} maxLength={80} value={bookForm.category} onChange={e => setBookForm({ ...bookForm, category: e.target.value })} /></div>
              <div><label className={labelCls}>Shelf</label><input className={inputCls} maxLength={40} value={bookForm.shelf} onChange={e => setBookForm({ ...bookForm, shelf: e.target.value })} /></div>
              <div><label className={labelCls}>Copies</label><input type="number" min={1} max={1000} className={inputCls} value={bookForm.copies} onChange={e => setBookForm({ ...bookForm, copies: e.target.value })} required /></div>
            </div>
            <div className="flex justify-end gap-2"><button type="button" className={btnGhost} onClick={() => setBookForm(null)}>Cancel</button><button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Saving…' : 'Save'}</button></div>
          </form>
        </Modal>
      )}

      {issue && (
        <Modal title={`Issue "${issue.book.title}"`} onClose={() => setIssue(null)}>
          <form onSubmit={doIssue} className="space-y-3">
            <div>
              <label className={labelCls}>Borrower (student or staff)</label>
              <Picker url="/api/library/borrowers" placeholder="Type a name or admission number" value={issue.who}
                toOption={(r) => ({ key: `${r.type}-${r.id}`, id: r.id, type: r.type, label: r.name, sub: `${r.type === 'staff' ? 'Staff' : 'Student'}${r.detail ? ` · ${r.detail}` : ''}` })}
                onChange={(who) => setIssue({ ...issue, who })} />
            </div>
            <div><label className={labelCls}>Loan period (days)</label><input type="number" min={1} max={120} className={inputCls} value={issue.days} onChange={e => setIssue({ ...issue, days: e.target.value })} required /></div>
            <div className="flex justify-end gap-2"><button type="button" className={btnGhost} onClick={() => setIssue(null)}>Cancel</button><button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Issuing…' : 'Issue book'}</button></div>
          </form>
        </Modal>
      )}
    </div>
  );
};

export default Library;
