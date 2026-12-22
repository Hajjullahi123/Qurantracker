const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authorize } = require('../middleware/auth');
const { logAction } = require('../utils/audit');
const { clean, fullName, parseId, searchStudents } = require('../utils/ops');

// Library: the catalogue, lending and returns. admin, principal, sub_admin and librarian.
const STAFF = ['admin', 'principal', 'sub_admin', 'librarian'];
const DAY = 24 * 3600 * 1000;
const DEFAULT_LOAN_DAYS = 14;
const MAX_LOAN_DAYS = 120;

const bookShape = (b, out) => ({
  id: b.id, title: b.title, author: b.author || '', isbn: b.isbn || '', category: b.category || '', shelf: b.shelf || '',
  copies: b.copies, onLoan: out, available: Math.max(b.copies - out, 0)
});

// Copies of each book currently out
async function outCounts(schoolId, bookIds) {
  const rows = await prisma.libraryLoan.findMany({ where: { schoolId, returnedAt: null, bookId: { in: bookIds } }, select: { bookId: true } });
  const m = new Map();
  rows.forEach(r => m.set(r.bookId, (m.get(r.bookId) || 0) + 1));
  return m;
}

router.get('/books', authorize(STAFF), async (req, res) => {
  try {
    const q = clean(req.query.q, 80);
    const where = { schoolId: req.schoolId, isDeleted: false };
    if (q) where.OR = [{ title: { contains: q, mode: 'insensitive' } }, { author: { contains: q, mode: 'insensitive' } }, { isbn: { contains: q, mode: 'insensitive' } }, { category: { contains: q, mode: 'insensitive' } }];
    const books = await prisma.libraryBook.findMany({ where, orderBy: { title: 'asc' }, take: 300 });
    const out = await outCounts(req.schoolId, books.map(b => b.id));
    res.json(books.map(b => bookShape(b, out.get(b.id) || 0)));
  } catch (err) {
    console.error('[Library] books', err);
    res.status(500).json({ error: 'Could not load the books' });
  }
});

const readBook = (b, partial) => {
  const data = {};
  if (!partial || b.title !== undefined) {
    const title = clean(b.title, 200);
    if (!title) return { error: 'Give the book a title' };
    data.title = title;
  }
  if (b.author !== undefined) data.author = clean(b.author, 150) || null;
  if (b.isbn !== undefined) data.isbn = clean(b.isbn, 30) || null;
  if (b.category !== undefined) data.category = clean(b.category, 80) || null;
  if (b.shelf !== undefined) data.shelf = clean(b.shelf, 40) || null;
  if (b.copies !== undefined || !partial) {
    const n = b.copies === undefined ? 1 : Number(b.copies);
    if (!Number.isInteger(n) || n < 1 || n > 1000) return { error: 'Copies must be a whole number from 1 to 1000' };
    data.copies = n;
  }
  return { data };
};

router.post('/books', authorize(STAFF), async (req, res) => {
  try {
    const { data, error } = readBook(req.body || {}, false);
    if (error) return res.status(400).json({ error });
    const row = await prisma.libraryBook.create({ data: { ...data, schoolId: req.schoolId } });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'CREATE', resource: 'LIBRARY_BOOK', details: { id: row.id }, ipAddress: req.ip });
    res.status(201).json(bookShape(row, 0));
  } catch (err) {
    console.error('[Library] create book', err);
    res.status(500).json({ error: 'Could not save the book' });
  }
});

router.put('/books/:id', authorize(STAFF), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Invalid book' });
    const existing = await prisma.libraryBook.findFirst({ where: { id, schoolId: req.schoolId, isDeleted: false } });
    if (!existing) return res.status(404).json({ error: 'Book not found' });
    const { data, error } = readBook(req.body || {}, true);
    if (error) return res.status(400).json({ error });
    const out = (await outCounts(req.schoolId, [id])).get(id) || 0;
    if (data.copies !== undefined && data.copies < out) return res.status(400).json({ error: `${out} cop${out === 1 ? 'y is' : 'ies are'} on loan, so the total cannot be below ${out}` });
    if (Object.keys(data).length === 0) return res.status(400).json({ error: 'Nothing to change' });
    const row = await prisma.libraryBook.update({ where: { id }, data });
    res.json(bookShape(row, out));
  } catch (err) {
    console.error('[Library] update book', err);
    res.status(500).json({ error: 'Could not update the book' });
  }
});

router.delete('/books/:id', authorize(STAFF), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Invalid book' });
    const existing = await prisma.libraryBook.findFirst({ where: { id, schoolId: req.schoolId, isDeleted: false } });
    if (!existing) return res.status(404).json({ error: 'Book not found' });
    const out = (await outCounts(req.schoolId, [id])).get(id) || 0;
    if (out > 0) return res.status(400).json({ error: 'This book is on loan. Take the returns first' });
    await prisma.libraryBook.update({ where: { id }, data: { isDeleted: true } });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'DELETE', resource: 'LIBRARY_BOOK', details: { id }, ipAddress: req.ip });
    res.json({ success: true });
  } catch (err) {
    console.error('[Library] delete book', err);
    res.status(500).json({ error: 'Could not remove the book' });
  }
});

// Who can borrow: students (search) and staff
router.get('/borrowers', authorize(STAFF), async (req, res) => {
  try {
    const q = clean(req.query.q, 60);
    if (q.length < 2) return res.json([]);
    const students = await searchStudents(prisma, req, q);
    const staff = await prisma.user.findMany({
      where: { schoolId: req.schoolId, isActive: true, role: { notIn: ['student', 'parent', 'superadmin'] }, OR: [{ firstName: { contains: q, mode: 'insensitive' } }, { lastName: { contains: q, mode: 'insensitive' } }] },
      select: { id: true, firstName: true, lastName: true, role: true }, take: 5
    });
    res.json([
      ...students.map(s => ({ type: 'student', id: s.id, name: s.name, detail: [s.admissionNumber, s.className].filter(Boolean).join(' · ') })),
      ...staff.map(u => ({ type: 'staff', id: u.id, name: fullName(u), detail: u.role.replace('_', ' ') }))
    ]);
  } catch (err) {
    console.error('[Library] borrowers', err);
    res.status(500).json({ error: 'Search failed' });
  }
});

const loanShape = (l, now = new Date()) => ({
  id: l.id,
  bookId: l.bookId,
  title: l.book ? l.book.title : '',
  borrower: l.student ? fullName(l.student.user) : fullName(l.borrower),
  borrowerType: l.studentId ? 'student' : 'staff',
  detail: l.student ? (l.student.admissionNumber || '') : '',
  issuedAt: l.issuedAt,
  dueAt: l.dueAt,
  returnedAt: l.returnedAt || null,
  overdue: !l.returnedAt && new Date(l.dueAt) < now,
  daysOverdue: !l.returnedAt && new Date(l.dueAt) < now ? Math.ceil((now - new Date(l.dueAt)) / DAY) : 0
});
const LOAN_INCLUDE = {
  book: { select: { title: true } },
  student: { select: { admissionNumber: true, user: { select: { firstName: true, lastName: true } } } },
  borrower: { select: { firstName: true, lastName: true } }
};

// status: out (default) | overdue | returned
router.get('/loans', authorize(STAFF), async (req, res) => {
  try {
    const status = ['out', 'overdue', 'returned'].includes(req.query.status) ? req.query.status : 'out';
    const where = { schoolId: req.schoolId };
    if (status === 'returned') where.returnedAt = { not: null };
    else where.returnedAt = null;
    if (status === 'overdue') where.dueAt = { lt: new Date() };
    const rows = await prisma.libraryLoan.findMany({ where, include: LOAN_INCLUDE, orderBy: status === 'returned' ? { returnedAt: 'desc' } : { dueAt: 'asc' }, take: 200 });
    res.json(rows.map(l => loanShape(l)));
  } catch (err) {
    console.error('[Library] loans', err);
    res.status(500).json({ error: 'Could not load the loans' });
  }
});

router.post('/loans', authorize(STAFF), async (req, res) => {
  try {
    const b = req.body || {};
    const bookId = parseId(b.bookId);
    if (bookId === null) return res.status(400).json({ error: 'Choose a book' });
    const studentId = b.studentId === undefined || b.studentId === null ? null : parseId(b.studentId);
    const borrowerUserId = b.userId === undefined || b.userId === null ? null : parseId(b.userId);
    if ((studentId === null) === (borrowerUserId === null)) return res.status(400).json({ error: 'Choose one borrower: a student or a staff member' });

    let days = b.days === undefined ? DEFAULT_LOAN_DAYS : Number(b.days);
    if (!Number.isInteger(days) || days < 1 || days > MAX_LOAN_DAYS) return res.status(400).json({ error: `Loan period must be 1 to ${MAX_LOAN_DAYS} days` });

    const book = await prisma.libraryBook.findFirst({ where: { id: bookId, schoolId: req.schoolId, isDeleted: false } });
    if (!book) return res.status(404).json({ error: 'Book not found' });
    if (studentId !== null) {
      const where = { id: studentId, schoolId: req.schoolId, isDeleted: false };
      if (req.user.role === 'sub_admin' && Array.isArray(req.allowedClassIds)) where.classId = { in: req.allowedClassIds };
      if (!(await prisma.student.findFirst({ where, select: { id: true } }))) return res.status(404).json({ error: 'Student not found' });
    } else if (!(await prisma.user.findFirst({ where: { id: borrowerUserId, schoolId: req.schoolId, isActive: true, role: { notIn: ['student', 'parent', 'superadmin'] } }, select: { id: true } }))) {
      return res.status(404).json({ error: 'Staff member not found' });
    }

    const out = (await outCounts(req.schoolId, [bookId])).get(bookId) || 0;
    if (out >= book.copies) return res.status(409).json({ error: 'No copy of this book is available' });
    const sameHolder = await prisma.libraryLoan.findFirst({ where: { schoolId: req.schoolId, bookId, returnedAt: null, ...(studentId !== null ? { studentId } : { borrowerUserId }) } });
    if (sameHolder) return res.status(409).json({ error: 'This person already has a copy of this book' });

    const now = new Date();
    const row = await prisma.libraryLoan.create({
      data: { schoolId: req.schoolId, bookId, studentId, borrowerUserId, issuedAt: now, dueAt: new Date(now.getTime() + days * DAY), issuedById: req.user.id },
      include: LOAN_INCLUDE
    });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'CREATE', resource: 'LIBRARY_LOAN', details: { id: row.id, bookId }, ipAddress: req.ip });
    res.status(201).json(loanShape(row));
  } catch (err) {
    console.error('[Library] issue', err);
    res.status(500).json({ error: 'Could not issue the book' });
  }
});

router.post('/loans/:id/return', authorize(STAFF), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Invalid loan' });
    const loan = await prisma.libraryLoan.findFirst({ where: { id, schoolId: req.schoolId } });
    if (!loan) return res.status(404).json({ error: 'Loan not found' });
    if (loan.returnedAt) return res.status(409).json({ error: 'Already returned' });
    const row = await prisma.libraryLoan.update({ where: { id }, data: { returnedAt: new Date(), returnedById: req.user.id }, include: LOAN_INCLUDE });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'LIBRARY_LOAN', details: { id, returned: true }, ipAddress: req.ip });
    res.json(loanShape(row));
  } catch (err) {
    console.error('[Library] return', err);
    res.status(500).json({ error: 'Could not record the return' });
  }
});

module.exports = router;
