const express = require('express');
const router = express.Router();
const prisma = require('../db');

// Sales leads from the marketing site. Mounted behind authenticate + authorize('superadmin').
const STATUSES = ['new', 'contacted', 'demo_booked', 'demo_done', 'pilot', 'paying', 'lost', 'spam'];

// GET /api/superadmin/leads?status=new&q=school  -> { leads, counts }
router.get('/', async (req, res) => {
  try {
    const where = {};
    if (typeof req.query.status === 'string' && STATUSES.includes(req.query.status)) where.status = req.query.status;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
    if (q) {
      where.OR = [
        { schoolName: { contains: q, mode: 'insensitive' } },
        { fullName: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q } }
      ];
    }
    const [leads, grouped] = await Promise.all([
      prisma.platformLead.findMany({ where, orderBy: { createdAt: 'desc' }, take: 300 }),
      prisma.platformLead.groupBy({ by: ['status'], _count: { _all: true } })
    ]);
    const counts = Object.fromEntries(STATUSES.map(s => [s, 0]));
    for (const g of grouped) counts[g.status] = g._count._all;
    res.json({ leads, counts });
  } catch (error) {
    console.error('Leads list error:', error.message);
    res.status(500).json({ error: 'Failed to load leads' });
  }
});

// PATCH /api/superadmin/leads/:id  { status?, internalNote? }
router.patch('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid lead' });
    const data = {};
    if (req.body.status !== undefined) {
      if (!STATUSES.includes(req.body.status)) return res.status(400).json({ error: 'Unknown status' });
      data.status = req.body.status;
      if (req.body.status !== 'new') data.contactedAt = new Date();
    }
    if (req.body.internalNote !== undefined) {
      if (typeof req.body.internalNote !== 'string') return res.status(400).json({ error: 'Invalid note' });
      data.internalNote = req.body.internalNote.trim().slice(0, 2000) || null;
    }
    if (!Object.keys(data).length) return res.status(400).json({ error: 'Nothing to update' });
    const existing = await prisma.platformLead.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Lead not found' });
    if (data.contactedAt && existing.contactedAt) delete data.contactedAt; // keep the first contact time
    const lead = await prisma.platformLead.update({ where: { id }, data });
    res.json(lead);
  } catch (error) {
    console.error('Lead update error:', error.message);
    res.status(500).json({ error: 'Failed to update lead' });
  }
});

module.exports = router;
module.exports.STATUSES = STATUSES;
