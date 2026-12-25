// Ijazah records: a licence to recite or teach a riwayah, with the chain of narrators (sanad) given by the granting sheikh.
// A teacher who has no chain going back to the Prophet (peace be upon him) may instead issue a certificate of memorisation (kind 'certificate').
// It has no chain, is numbered QC-, and goes through the same approval by the administrator.
// Mounted inside routes/quran-tracker.js so it shares the module gate and the class-access rules.
// The school writes the chain. The app never adds names to it.
const express = require('express');
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { isStaff, familyScope } = require('../utils/access');
const { logAction } = require('../utils/audit');

const RIWAYAT = {
  hafs: "Hafs from 'Asim",
  shuabah: "Shu'bah from 'Asim",
  warsh: 'Warsh from Nafi',
  qalun: 'Qalun from Nafi',
  duri: "Ad-Duri from Abu 'Amr",
  susi: "As-Susi from Abu 'Amr",
  ibn_dhakwan: 'Ibn Dhakwan from Ibn Amir',
  hisham: 'Hisham from Ibn Amir',
  khalaf: 'Khalaf from Hamzah',
  other: 'Other'
};
const SCOPES = ['full', 'part'];
const KINDS = ['ijazah', 'certificate'];
const kindOf = v => (v === 'certificate' ? 'certificate' : 'ijazah');
const PREFIX = { ijazah: 'QI', certificate: 'QC' };
// A teacher's ijazah waits for the administrator. These roles approve or reject it (an ijazah they issue themselves needs no second look).
const REVIEW_ROLES = ['admin', 'principal'];
const FAMILY_VISIBLE = ['issued', 'withdrawn']; // students and parents never see one that is waiting or rejected
const MAX_CHAIN = 60;
const DAY = 24 * 3600 * 1000;

const blank = v => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
const clean = v => String(v).replace(/\s+/g, ' ').trim();

// ---- pure helpers (exported for tests) -------------------------------------
function riwayahLabel(row) {
  if (!row) return '';
  return row.riwayah === 'other' ? (row.riwayahOther || RIWAYAT.other) : (RIWAYAT[row.riwayah] || row.riwayah);
}

function parseChain(raw) {
  if (Array.isArray(raw)) return raw.map(x => clean(x ?? '')).filter(Boolean);
  if (typeof raw === 'string') return raw.split(/\r?\n/).map(clean).filter(Boolean);
  return [];
}

function readChain(stored) {
  try { const v = JSON.parse(stored); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}

// Returns { value } or { error }. `now` is injectable for tests.
// `kind` is fixed when the record is created; a certificate needs no chain and stores an empty one.
function readIjazah(body, now = new Date(), kind = kindOf(body && body.kind)) {
  const b = body && typeof body === 'object' ? body : {};
  const cert = kind === 'certificate';
  if (!Object.prototype.hasOwnProperty.call(RIWAYAT, b.riwayah)) return { error: 'Choose a riwayah' };
  let riwayahOther = null;
  if (b.riwayah === 'other') {
    riwayahOther = blank(b.riwayahOther) ? '' : clean(b.riwayahOther);
    if (riwayahOther.length < 2 || riwayahOther.length > 80) return { error: 'Write the name of the riwayah (2 to 80 characters)' };
  }
  if (!SCOPES.includes(b.scope)) return { error: cert ? 'Choose what the certificate covers' : 'Choose what the ijazah covers' };
  let scopeDetail = null;
  if (b.scope === 'part') {
    scopeDetail = blank(b.scopeDetail) ? '' : clean(b.scopeDetail);
    if (scopeDetail.length < 3 || scopeDetail.length > 160) return { error: 'Say which part it covers (3 to 160 characters)' };
  }
  const grantor = blank(b.grantor) ? '' : clean(b.grantor);
  if (grantor.length < 2 || grantor.length > 100) return { error: cert ? 'Write the name of the teacher who certifies it (2 to 100 characters)' : 'Write the name of the sheikh who grants it (2 to 100 characters)' };
  const chain = cert ? [] : parseChain(b.sanad);
  if (!cert && chain.length < 1) return { error: "Write the chain of narrators, one name per line, starting with the grantor's own teacher" };
  if (chain.length > MAX_CHAIN) return { error: `The chain can have at most ${MAX_CHAIN} names` };
  if (chain.some(n => n.length > 100)) return { error: 'Each name in the chain can be at most 100 characters' };
  let grantedAt = now;
  if (!blank(b.grantedAt)) {
    grantedAt = new Date(`${String(b.grantedAt).slice(0, 10)}T00:00:00.000Z`);
    if (Number.isNaN(grantedAt.getTime())) return { error: 'A valid date is required' };
    if (grantedAt.getTime() > now.getTime() + DAY) return { error: 'Date cannot be in the future' };
  }
  const note = blank(b.note) ? null : clean(b.note);
  if (note && note.length > 300) return { error: 'The note can be at most 300 characters' };
  return { value: { kind, riwayah: b.riwayah, riwayahOther, scope: b.scope, scopeDetail, grantor, sanad: chain, grantedAt, note } };
}

const nextSerial = (lastSerial, year, kind = 'ijazah') => {
  const n = lastSerial ? parseInt(String(lastSerial).split('-').pop(), 10) : 0;
  return `${PREFIX[kindOf(kind)]}-${year}-${String((Number.isFinite(n) ? n : 0) + 1).padStart(4, '0')}`;
};

const nameOf = u => `${u?.firstName || ''} ${u?.lastName || ''}`.trim();
const summary = r => ({ id: r.id, kind: kindOf(r.kind), serial: r.serial, riwayah: r.riwayah, riwayahLabel: riwayahLabel(r), scope: r.scope, scopeDetail: r.scopeDetail, grantor: r.grantor, grantedAt: r.grantedAt, status: r.status, issuedById: r.issuedById, issuedAt: r.issuedAt, reviewedAt: r.reviewedAt || null, rejectedReason: r.rejectedReason || null });

const reviewerNames = async (rows) => {
  const ids = [...new Set(rows.map(r => r.reviewedById).filter(Number.isInteger))];
  if (!ids.length) return {};
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true } });
  return Object.fromEntries(users.map(u => [u.id, nameOf(u)]));
};

module.exports = function createIjazahRouter(ctx) {
  const router = express.Router();
  const { WRITE_ROLES, TRACKER_STAFF, staffTracker, canAccessClass, accessibleStudent, denied } = ctx;

  async function canReadStudent(req, studentId) {
    if (!Number.isInteger(studentId)) return false;
    if (isStaff(req.user)) return TRACKER_STAFF.includes(req.user.role) && !!(await accessibleStudent(req, studentId));
    return !!(await prisma.student.findFirst({ where: { id: studentId, schoolId: req.schoolId, ...familyScope(req.user) }, select: { id: true } }));
  }

  // Staff: the students of one halaqah with the ijazat each already holds.
  router.get('/ijazah/class/:classId', authenticate, staffTracker, async (req, res) => {
    try {
      const classId = parseInt(req.params.classId);
      if (!Number.isInteger(classId)) return res.status(400).json({ error: 'Class is required' });
      if (!(await canAccessClass(req, classId))) return denied(res);
      const students = await prisma.student.findMany({
        where: { schoolId: req.schoolId, classId, status: 'active' },
        select: { id: true, admissionNumber: true, user: { select: { firstName: true, lastName: true } }, quranIjazahs: { orderBy: { grantedAt: 'desc' } } },
        orderBy: { user: { firstName: 'asc' } }
      });
      res.json(students.map(s => ({ id: s.id, name: nameOf(s.user) || s.admissionNumber || `Student ${s.id}`, ijazat: s.quranIjazahs.map(summary) })));
    } catch (error) {
      console.error('Error fetching ijazat:', error);
      res.status(500).json({ error: 'Failed to fetch ijazat' });
    }
  });

  // Students and parents: the ijazat of their own children.
  router.get('/ijazah/mine', authenticate, async (req, res) => {
    try {
      if (isStaff(req.user)) return denied(res);
      const kids = await prisma.student.findMany({
        where: { schoolId: req.schoolId, ...familyScope(req.user) },
        select: { id: true, user: { select: { firstName: true, lastName: true } }, quranIjazahs: { where: { status: { in: FAMILY_VISIBLE } }, orderBy: { grantedAt: 'desc' } } }
      });
      res.json(kids.map(s => ({ id: s.id, name: nameOf(s.user) || `Student ${s.id}`, ijazat: s.quranIjazahs.map(summary) })));
    } catch (error) {
      console.error('Error fetching own ijazat:', error);
      res.status(500).json({ error: 'Failed to fetch ijazat' });
    }
  });

  router.post('/ijazah', authenticate, authorize(WRITE_ROLES), async (req, res) => {
    try {
      const studentId = parseInt((req.body || {}).studentId);
      if (!Number.isInteger(studentId)) return res.status(400).json({ error: 'Student is required' });
      const parsed = readIjazah(req.body);
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      if (!(await accessibleStudent(req, studentId))) return denied(res);
      const v = parsed.value;
      if (v.scope === 'full') {
        const dupe = await prisma.quranIjazah.findFirst({ where: { schoolId: req.schoolId, studentId, kind: v.kind, riwayah: v.riwayah, riwayahOther: v.riwayahOther, scope: 'full', status: { in: ['pending', 'issued'] } }, select: { id: true, serial: true, status: true } });
        if (dupe) return res.status(409).json({ error: dupe.status === 'pending' ? `This ${v.kind === 'certificate' ? 'certificate' : 'ijazah'} is already waiting for approval (${dupe.serial}).` : `This ${v.kind === 'certificate' ? 'certificate' : 'ijazah'} was already issued (${dupe.serial}).`, id: dupe.id });
      }
      const year = new Date().getFullYear();
      const selfApproved = REVIEW_ROLES.includes(req.user.role);
      let created = null;
      for (let attempt = 0; attempt < 5 && !created; attempt++) {
        const last = await prisma.quranIjazah.findFirst({ where: { schoolId: req.schoolId, serial: { startsWith: `${PREFIX[v.kind]}-${year}-` } }, orderBy: { serial: 'desc' }, select: { serial: true } });
        try {
          created = await prisma.quranIjazah.create({
            data: { schoolId: req.schoolId, studentId, issuedById: req.user.id, kind: v.kind, riwayah: v.riwayah, riwayahOther: v.riwayahOther, scope: v.scope, scopeDetail: v.scopeDetail, grantor: v.grantor, sanad: JSON.stringify(v.sanad), grantedAt: v.grantedAt, note: v.note, serial: nextSerial(last?.serial, year, v.kind), status: selfApproved ? 'issued' : 'pending', reviewedById: selfApproved ? req.user.id : null, reviewedAt: selfApproved ? new Date() : null }
          });
        } catch (e) {
          if (e && e.code === 'P2002') continue; // serial taken by a parallel request: try the next one
          throw e;
        }
      }
      if (!created) return res.status(503).json({ error: 'Could not allocate a number. Please try again.' });
      res.status(201).json(summary(created));
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'CREATE', resource: 'QURAN_IJAZAH', details: { id: created.id, studentId, serial: created.serial, status: created.status }, ipAddress: req.ip });
    } catch (error) {
      console.error('Error granting ijazah:', error);
      res.status(500).json({ error: 'Failed to grant the ijazah' });
    }
  });

  // The administrator's queue: what teachers issued that still waits for a decision (or was rejected). Counts for both.
  router.get('/ijazah/review', authenticate, authorize(REVIEW_ROLES), async (req, res) => {
    try {
      const want = req.query.status === 'rejected' ? 'rejected' : 'pending';
      const [rows, pending, rejected] = await Promise.all([
        prisma.quranIjazah.findMany({
          where: { schoolId: req.schoolId, status: want },
          orderBy: { issuedAt: want === 'pending' ? 'asc' : 'desc' }, take: 200,
          include: { student: { select: { id: true, admissionNumber: true, user: { select: { firstName: true, lastName: true } }, classModel: { select: { name: true, arm: true } } } }, issuedBy: { select: { firstName: true, lastName: true } } }
        }),
        prisma.quranIjazah.count({ where: { schoolId: req.schoolId, status: 'pending' } }),
        prisma.quranIjazah.count({ where: { schoolId: req.schoolId, status: 'rejected' } })
      ]);
      const names = await reviewerNames(rows);
      res.json({
        counts: { pending, rejected },
        items: rows.map(r => ({
          ...summary(r), sanad: readChain(r.sanad), note: r.note,
          studentId: r.studentId, studentName: nameOf(r.student?.user) || r.student?.admissionNumber || `Student ${r.studentId}`,
          className: r.student?.classModel ? `${r.student.classModel.name} ${r.student.classModel.arm || ''}`.trim() : '',
          issuedBy: nameOf(r.issuedBy), reviewedBy: names[r.reviewedById] || ''
        }))
      });
    } catch (error) {
      console.error('Error fetching ijazah review queue:', error);
      res.status(500).json({ error: 'Failed to fetch the ijazat waiting for approval' });
    }
  });

  // One ijazah with what the print page needs.
  router.get('/ijazah/:id', authenticate, async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid ijazah' });
      const row = await prisma.quranIjazah.findFirst({
        where: { id, schoolId: req.schoolId },
        include: { student: { select: { id: true, admissionNumber: true, user: { select: { firstName: true, lastName: true } }, classModel: { select: { name: true, arm: true } } } }, issuedBy: { select: { firstName: true, lastName: true } } }
      });
      if (!row || !(await canReadStudent(req, row.studentId))) return res.status(404).json({ error: 'Ijazah not found' });
      if (!isStaff(req.user) && !FAMILY_VISIBLE.includes(row.status)) return res.status(404).json({ error: 'Ijazah not found' });
      const st = row.student;
      const names = await reviewerNames([row]);
      res.json({
        ...summary(row),
        riwayahOther: row.riwayahOther, reviewedBy: names[row.reviewedById] || '',
        sanad: readChain(row.sanad), note: row.note, issuedAt: row.issuedAt, withdrawnAt: row.withdrawnAt, withdrawnReason: row.withdrawnReason,
        studentName: nameOf(st?.user) || 'Student', admissionNumber: st?.admissionNumber || '',
        className: st?.classModel ? `${st.classModel.name} ${st.classModel.arm || ''}`.trim() : '',
        issuedBy: nameOf(row.issuedBy)
      });
    } catch (error) {
      console.error('Error fetching ijazah:', error);
      res.status(500).json({ error: 'Failed to fetch the ijazah' });
    }
  });

  // Only the head may withdraw one. The record stays, marked as withdrawn, with the reason.
  router.post('/ijazah/:id/withdraw', authenticate, authorize(['admin']), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const reason = blank((req.body || {}).reason) ? '' : clean(req.body.reason);
      if (reason.length < 3 || reason.length > 300) return res.status(400).json({ error: 'Write the reason (3 to 300 characters)' });
      const row = Number.isInteger(id) ? await prisma.quranIjazah.findFirst({ where: { id, schoolId: req.schoolId }, select: { id: true, serial: true, studentId: true, status: true } }) : null;
      if (!row) return res.status(404).json({ error: 'Ijazah not found' });
      if (row.status === 'withdrawn') return res.status(409).json({ error: 'This ijazah was already withdrawn.' });
      if (row.status !== 'issued') return res.status(409).json({ error: 'Only an approved ijazah can be withdrawn. Reject one that is still waiting.' });
      const updated = await prisma.quranIjazah.update({ where: { id: row.id }, data: { status: 'withdrawn', withdrawnAt: new Date(), withdrawnReason: reason } });
      res.json(summary(updated));
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'QURAN_IJAZAH', details: { id: row.id, serial: row.serial, studentId: row.studentId, withdrawn: true }, ipAddress: req.ip });
    } catch (error) {
      console.error('Error withdrawing ijazah:', error);
      res.status(500).json({ error: 'Failed to withdraw the ijazah' });
    }
  });

  // Approve: the ijazah becomes valid and families can see and print it.
  router.post('/ijazah/:id/approve', authenticate, authorize(REVIEW_ROLES), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const row = Number.isInteger(id) ? await prisma.quranIjazah.findFirst({ where: { id, schoolId: req.schoolId }, select: { id: true, serial: true, studentId: true, status: true } }) : null;
      if (!row) return res.status(404).json({ error: 'Ijazah not found' });
      if (row.status !== 'pending') return res.status(409).json({ error: row.status === 'issued' ? 'This ijazah is already approved.' : 'Only an ijazah that is waiting for approval can be approved.' });
      const updated = await prisma.quranIjazah.update({ where: { id: row.id }, data: { status: 'issued', reviewedById: req.user.id, reviewedAt: new Date(), rejectedReason: null } });
      res.json(summary(updated));
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'QURAN_IJAZAH', details: { id: row.id, serial: row.serial, studentId: row.studentId, approved: true }, ipAddress: req.ip });
    } catch (error) {
      console.error('Error approving ijazah:', error);
      res.status(500).json({ error: 'Failed to approve the ijazah' });
    }
  });

  // Reject: stays on record with the reason, so the teacher can correct it and send it again.
  router.post('/ijazah/:id/reject', authenticate, authorize(REVIEW_ROLES), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const reason = blank((req.body || {}).reason) ? '' : clean(req.body.reason);
      if (reason.length < 3 || reason.length > 300) return res.status(400).json({ error: 'Write the reason (3 to 300 characters)' });
      const row = Number.isInteger(id) ? await prisma.quranIjazah.findFirst({ where: { id, schoolId: req.schoolId }, select: { id: true, serial: true, studentId: true, status: true } }) : null;
      if (!row) return res.status(404).json({ error: 'Ijazah not found' });
      if (row.status !== 'pending') return res.status(409).json({ error: 'Only an ijazah that is waiting for approval can be rejected.' });
      const updated = await prisma.quranIjazah.update({ where: { id: row.id }, data: { status: 'rejected', reviewedById: req.user.id, reviewedAt: new Date(), rejectedReason: reason } });
      res.json(summary(updated));
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'QURAN_IJAZAH', details: { id: row.id, serial: row.serial, studentId: row.studentId, rejected: true }, ipAddress: req.ip });
    } catch (error) {
      console.error('Error rejecting ijazah:', error);
      res.status(500).json({ error: 'Failed to reject the ijazah' });
    }
  });

  // The teacher who issued it corrects it (while it waits, or after a rejection) and sends it for approval again.
  router.put('/ijazah/:id', authenticate, authorize(WRITE_ROLES), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const row = Number.isInteger(id) ? await prisma.quranIjazah.findFirst({ where: { id, schoolId: req.schoolId } }) : null;
      if (!row) return res.status(404).json({ error: 'Ijazah not found' });
      if (row.issuedById !== req.user.id) return denied(res);
      if (!['pending', 'rejected'].includes(row.status)) return res.status(409).json({ error: 'Only an ijazah that is waiting or was rejected can be changed.' });
      if (!(await accessibleStudent(req, row.studentId))) return denied(res);
      const parsed = readIjazah(req.body, new Date(), kindOf(row.kind)); // the kind is fixed when it is created
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      const v = parsed.value;
      const updated = await prisma.quranIjazah.update({
        where: { id: row.id },
        data: { riwayah: v.riwayah, riwayahOther: v.riwayahOther, scope: v.scope, scopeDetail: v.scopeDetail, grantor: v.grantor, sanad: JSON.stringify(v.sanad), grantedAt: v.grantedAt, note: v.note, status: 'pending', reviewedById: null, reviewedAt: null, rejectedReason: null }
      });
      res.json(summary(updated));
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'QURAN_IJAZAH', details: { id: row.id, serial: row.serial, studentId: row.studentId, resubmitted: true }, ipAddress: req.ip });
    } catch (error) {
      console.error('Error resubmitting ijazah:', error);
      res.status(500).json({ error: 'Failed to send the ijazah for approval' });
    }
  });

  return router;
};
module.exports.helpers = { KINDS, kindOf, readIjazah, nextSerial, riwayahLabel, readChain, parseChain, RIWAYAT };
