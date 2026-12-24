// Ijazah records: a licence to recite or teach a riwayah, with the chain of narrators (sanad) given by the granting sheikh.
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
function readIjazah(body, now = new Date()) {
  const b = body && typeof body === 'object' ? body : {};
  if (!Object.prototype.hasOwnProperty.call(RIWAYAT, b.riwayah)) return { error: 'Choose a riwayah' };
  let riwayahOther = null;
  if (b.riwayah === 'other') {
    riwayahOther = blank(b.riwayahOther) ? '' : clean(b.riwayahOther);
    if (riwayahOther.length < 2 || riwayahOther.length > 80) return { error: 'Write the name of the riwayah (2 to 80 characters)' };
  }
  if (!SCOPES.includes(b.scope)) return { error: 'Choose what the ijazah covers' };
  let scopeDetail = null;
  if (b.scope === 'part') {
    scopeDetail = blank(b.scopeDetail) ? '' : clean(b.scopeDetail);
    if (scopeDetail.length < 3 || scopeDetail.length > 160) return { error: 'Say which part it covers (3 to 160 characters)' };
  }
  const grantor = blank(b.grantor) ? '' : clean(b.grantor);
  if (grantor.length < 2 || grantor.length > 100) return { error: 'Write the name of the sheikh who grants it (2 to 100 characters)' };
  const chain = parseChain(b.sanad);
  if (chain.length < 1) return { error: "Write the chain of narrators, one name per line, starting with the grantor's own teacher" };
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
  return { value: { riwayah: b.riwayah, riwayahOther, scope: b.scope, scopeDetail, grantor, sanad: chain, grantedAt, note } };
}

const nextSerial = (lastSerial, year) => {
  const n = lastSerial ? parseInt(String(lastSerial).split('-').pop(), 10) : 0;
  return `QI-${year}-${String((Number.isFinite(n) ? n : 0) + 1).padStart(4, '0')}`;
};

const nameOf = u => `${u?.firstName || ''} ${u?.lastName || ''}`.trim();
const summary = r => ({ id: r.id, serial: r.serial, riwayah: r.riwayah, riwayahLabel: riwayahLabel(r), scope: r.scope, scopeDetail: r.scopeDetail, grantor: r.grantor, grantedAt: r.grantedAt, status: r.status });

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
        select: { id: true, user: { select: { firstName: true, lastName: true } }, quranIjazahs: { orderBy: { grantedAt: 'desc' } } }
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
        const dupe = await prisma.quranIjazah.findFirst({ where: { schoolId: req.schoolId, studentId, riwayah: v.riwayah, riwayahOther: v.riwayahOther, scope: 'full', status: 'issued' }, select: { id: true, serial: true } });
        if (dupe) return res.status(409).json({ error: `This ijazah was already issued (${dupe.serial}).`, id: dupe.id });
      }
      const year = new Date().getFullYear();
      let created = null;
      for (let attempt = 0; attempt < 5 && !created; attempt++) {
        const last = await prisma.quranIjazah.findFirst({ where: { schoolId: req.schoolId, serial: { startsWith: `QI-${year}-` } }, orderBy: { serial: 'desc' }, select: { serial: true } });
        try {
          created = await prisma.quranIjazah.create({
            data: { schoolId: req.schoolId, studentId, issuedById: req.user.id, riwayah: v.riwayah, riwayahOther: v.riwayahOther, scope: v.scope, scopeDetail: v.scopeDetail, grantor: v.grantor, sanad: JSON.stringify(v.sanad), grantedAt: v.grantedAt, note: v.note, serial: nextSerial(last?.serial, year) }
          });
        } catch (e) {
          if (e && e.code === 'P2002') continue; // serial taken by a parallel request: try the next one
          throw e;
        }
      }
      if (!created) return res.status(503).json({ error: 'Could not allocate an ijazah number. Please try again.' });
      res.status(201).json(summary(created));
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'CREATE', resource: 'QURAN_IJAZAH', details: { id: created.id, studentId, serial: created.serial }, ipAddress: req.ip });
    } catch (error) {
      console.error('Error granting ijazah:', error);
      res.status(500).json({ error: 'Failed to grant the ijazah' });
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
      const st = row.student;
      res.json({
        ...summary(row),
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
      const updated = await prisma.quranIjazah.update({ where: { id: row.id }, data: { status: 'withdrawn', withdrawnAt: new Date(), withdrawnReason: reason } });
      res.json(summary(updated));
      logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'QURAN_IJAZAH', details: { id: row.id, serial: row.serial, studentId: row.studentId, withdrawn: true }, ipAddress: req.ip });
    } catch (error) {
      console.error('Error withdrawing ijazah:', error);
      res.status(500).json({ error: 'Failed to withdraw the ijazah' });
    }
  });

  return router;
};
module.exports.helpers = { readIjazah, nextSerial, riwayahLabel, readChain, parseChain, RIWAYAT };
