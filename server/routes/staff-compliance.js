const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { logAction } = require('../utils/audit');

// Staff compliance file ("single central record"): checks, qualifications, registrations, training, references.
//   admin, hr_admin, principal   read and manage every staff member's file
//   everyone else                 nothing
// No superadmin bypass: running the platform does not entitle anyone to read a school's staff files.
const authorize = (roles) => (req, res, next) => (
  req.user && roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Insufficient permissions' })
);
const MANAGERS = ['admin', 'hr_admin', 'principal'];
const NOT_STAFF = ['student', 'parent', 'superadmin'];

const KINDS = {
  identity_check: 'Identity check',
  background_check: 'Background or police check',
  reference: 'Reference',
  qualification: 'Qualification',
  registration: 'Professional registration',
  training: 'Training or certificate',
  medical_clearance: 'Medical clearance',
  contract: 'Contract or appointment letter',
  other: 'Other'
};
// What a complete file holds at minimum
const REQUIRED = ['identity_check', 'background_check', 'reference', 'qualification'];
const WARN_DAYS = 60;
const DAY = 24 * 3600 * 1000;

const clean = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const cleanLong = (v, max) => String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, max);
const parseDate = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

// valid | expiring | expired | no-expiry
const expiryState = (item, now = new Date()) => {
  if (!item.expiresAt) return 'no-expiry';
  const left = new Date(item.expiresAt).getTime() - now.getTime();
  if (left < 0) return 'expired';
  return left <= WARN_DAYS * DAY ? 'expiring' : 'valid';
};

const shape = (i) => ({
  id: i.id,
  userId: i.userId,
  kind: i.kind,
  kindLabel: KINDS[i.kind] || i.kind,
  title: i.title,
  issuer: i.issuer || '',
  reference: i.reference || '',
  issuedAt: i.issuedAt,
  expiresAt: i.expiresAt,
  verifiedAt: i.verifiedAt,
  notes: i.notes || '',
  state: expiryState(i)
});

router.get('/options', authorize(MANAGERS), (req, res) => {
  res.json({ kinds: Object.entries(KINDS).map(([value, label]) => ({ value, label })), required: REQUIRED, warnDays: WARN_DAYS });
});

// One row per active staff member: how complete and current their file is
router.get('/summary', authorize(MANAGERS), async (req, res) => {
  try {
    const [staff, items] = await Promise.all([
      prisma.user.findMany({
        where: { schoolId: req.schoolId, isActive: true, role: { notIn: NOT_STAFF } },
        select: { id: true, firstName: true, lastName: true, role: true },
        orderBy: { firstName: 'asc' }
      }),
      prisma.staffComplianceItem.findMany({ where: { schoolId: req.schoolId, isDeleted: false } })
    ]);
    const byUser = new Map();
    items.forEach(i => { if (!byUser.has(i.userId)) byUser.set(i.userId, []); byUser.get(i.userId).push(i); });
    const now = new Date();
    const rows = staff.map(u => {
      const own = byUser.get(u.id) || [];
      const states = own.map(i => expiryState(i, now));
      // A required kind counts only while a current (not expired) item of that kind is on file
      const missing = REQUIRED.filter(k => !own.some(i => i.kind === k && expiryState(i, now) !== 'expired'));
      return {
        userId: u.id,
        name: `${u.firstName} ${u.lastName}`.trim(),
        role: u.role,
        items: own.length,
        expired: states.filter(s => s === 'expired').length,
        expiring: states.filter(s => s === 'expiring').length,
        missing: missing.map(k => KINDS[k]),
        complete: missing.length === 0 && !states.includes('expired')
      };
    });
    res.json({
      totals: {
        staff: rows.length,
        complete: rows.filter(r => r.complete).length,
        withExpired: rows.filter(r => r.expired > 0).length,
        withExpiring: rows.filter(r => r.expiring > 0).length
      },
      staff: rows
    });
  } catch (err) {
    console.error('[Compliance] summary', err);
    res.status(500).json({ error: 'Could not load the summary' });
  }
});

// One staff member's file (every look is logged)
router.get('/staff/:userId', authorize(MANAGERS), async (req, res) => {
  try {
    const userId = parseInt(req.params.userId, 10);
    if (!Number.isInteger(userId)) return res.status(400).json({ error: 'Invalid staff member' });
    const user = await prisma.user.findFirst({ where: { id: userId, schoolId: req.schoolId, role: { notIn: NOT_STAFF } }, select: { id: true, firstName: true, lastName: true, role: true } });
    if (!user) return res.status(404).json({ error: 'Staff member not found' });
    const items = await prisma.staffComplianceItem.findMany({ where: { schoolId: req.schoolId, userId, isDeleted: false }, orderBy: { createdAt: 'desc' } });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'VIEW', resource: 'STAFF_COMPLIANCE', details: { staffId: userId }, ipAddress: req.ip });
    res.json({ staff: { id: user.id, name: `${user.firstName} ${user.lastName}`.trim(), role: user.role }, items: items.map(shape) });
  } catch (err) {
    console.error('[Compliance] file', err);
    res.status(500).json({ error: 'Could not load the file' });
  }
});

const readBody = (b, partial) => {
  const data = {};
  const err = (m) => ({ error: m });
  if (!partial || b.kind !== undefined) {
    if (!Object.prototype.hasOwnProperty.call(KINDS, b.kind)) return err('Choose what kind of item this is');
    data.kind = b.kind;
  }
  if (!partial || b.title !== undefined) {
    const title = clean(b.title, 150);
    if (!title) return err('Give the item a title');
    data.title = title;
  }
  if (b.issuer !== undefined) data.issuer = clean(b.issuer, 150) || null;
  if (b.reference !== undefined) data.reference = clean(b.reference, 100) || null;
  if (b.notes !== undefined) data.notes = cleanLong(b.notes, 1000) || null;
  for (const f of ['issuedAt', 'expiresAt']) {
    if (b[f] !== undefined) {
      const d = parseDate(b[f]);
      if (d === undefined) return err('Invalid date');
      data[f] = d;
    }
  }
  if (data.issuedAt && data.expiresAt && data.expiresAt < data.issuedAt) return err('The expiry date cannot be before the issue date');
  return { data };
};

router.post('/', authorize(MANAGERS), async (req, res) => {
  try {
    const b = req.body || {};
    const userId = parseInt(b.userId, 10);
    if (!Number.isInteger(userId)) return res.status(400).json({ error: 'Choose a staff member' });
    const user = await prisma.user.findFirst({ where: { id: userId, schoolId: req.schoolId, role: { notIn: NOT_STAFF } }, select: { id: true } });
    if (!user) return res.status(404).json({ error: 'Staff member not found' });
    const { data, error } = readBody(b, false);
    if (error) return res.status(400).json({ error });
    if (b.verified === true) { data.verifiedAt = new Date(); data.verifiedById = req.user.id; }
    const row = await prisma.staffComplianceItem.create({ data: { ...data, schoolId: req.schoolId, userId, createdById: req.user.id } });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'CREATE', resource: 'STAFF_COMPLIANCE', details: { id: row.id, staffId: userId, kind: row.kind }, ipAddress: req.ip });
    res.status(201).json(shape(row));
  } catch (err) {
    console.error('[Compliance] create', err);
    res.status(500).json({ error: 'Could not save the item' });
  }
});

router.put('/:id', authorize(MANAGERS), async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid item' });
    const existing = await prisma.staffComplianceItem.findFirst({ where: { id, schoolId: req.schoolId, isDeleted: false } });
    if (!existing) return res.status(404).json({ error: 'Item not found' });
    const b = req.body || {};
    const { data, error } = readBody(b, true);
    if (error) return res.status(400).json({ error });
    // Check the date order against what is stored when only one of the two changed
    const issued = data.issuedAt !== undefined ? data.issuedAt : existing.issuedAt;
    const expires = data.expiresAt !== undefined ? data.expiresAt : existing.expiresAt;
    if (issued && expires && expires < issued) return res.status(400).json({ error: 'The expiry date cannot be before the issue date' });
    if (b.verified === true) { data.verifiedAt = new Date(); data.verifiedById = req.user.id; }
    if (b.verified === false) { data.verifiedAt = null; data.verifiedById = null; }
    if (Object.keys(data).length === 0) return res.status(400).json({ error: 'Nothing to change' });
    const row = await prisma.staffComplianceItem.update({ where: { id }, data });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'STAFF_COMPLIANCE', details: { id, staffId: existing.userId, changed: Object.keys(data) }, ipAddress: req.ip });
    res.json(shape(row));
  } catch (err) {
    console.error('[Compliance] update', err);
    res.status(500).json({ error: 'Could not update the item' });
  }
});

// Hidden, never erased, and logged
router.delete('/:id', authorize(MANAGERS), async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid item' });
    const existing = await prisma.staffComplianceItem.findFirst({ where: { id, schoolId: req.schoolId, isDeleted: false } });
    if (!existing) return res.status(404).json({ error: 'Item not found' });
    await prisma.staffComplianceItem.update({ where: { id }, data: { isDeleted: true } });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'DELETE', resource: 'STAFF_COMPLIANCE', details: { id, staffId: existing.userId }, ipAddress: req.ip });
    res.json({ success: true });
  } catch (err) {
    console.error('[Compliance] delete', err);
    res.status(500).json({ error: 'Could not remove the item' });
  }
});

module.exports = router;
module.exports.expiryState = expiryState;
