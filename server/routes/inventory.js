const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authorize } = require('../middleware/auth');
const { logAction } = require('../utils/audit');
const { clean, parseId } = require('../utils/ops');

// School inventory: supplies, equipment and stock levels, with a record of every change. admin and principal.
const MANAGERS = ['admin', 'principal'];
const MAX_QTY = 1000000;

const shape = (i) => ({
  id: i.id, name: i.name, category: i.category || '', location: i.location || '', unit: i.unit || '',
  quantity: i.quantity, minQuantity: i.minQuantity, low: i.minQuantity > 0 && i.quantity <= i.minQuantity
});
const nonNegInt = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= MAX_QTY ? n : null; };

router.get('/items', authorize(MANAGERS), async (req, res) => {
  try {
    const q = clean(req.query.q, 80);
    const where = { schoolId: req.schoolId, isDeleted: false };
    if (q) where.OR = [{ name: { contains: q, mode: 'insensitive' } }, { category: { contains: q, mode: 'insensitive' } }, { location: { contains: q, mode: 'insensitive' } }];
    const rows = await prisma.inventoryItem.findMany({ where, orderBy: { name: 'asc' }, take: 500 });
    let out = rows.map(shape);
    if (req.query.low === '1') out = out.filter(i => i.low);
    res.json(out);
  } catch (err) {
    console.error('[Inventory] list', err);
    res.status(500).json({ error: 'Could not load the items' });
  }
});

router.post('/items', authorize(MANAGERS), async (req, res) => {
  try {
    const b = req.body || {};
    const name = clean(b.name, 120);
    if (!name) return res.status(400).json({ error: 'Give the item a name' });
    const quantity = b.quantity === undefined ? 0 : nonNegInt(b.quantity);
    const minQuantity = b.minQuantity === undefined ? 0 : nonNegInt(b.minQuantity);
    if (quantity === null || minQuantity === null) return res.status(400).json({ error: 'Quantities must be whole numbers of zero or more' });
    const row = await prisma.inventoryItem.create({
      data: { schoolId: req.schoolId, name, category: clean(b.category, 60) || null, location: clean(b.location, 80) || null, unit: clean(b.unit, 20) || null, quantity, minQuantity }
    });
    if (quantity > 0) {
      await prisma.inventoryMovement.create({ data: { schoolId: req.schoolId, itemId: row.id, change: quantity, quantityAfter: quantity, reason: 'Opening stock', byId: req.user.id } });
    }
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'CREATE', resource: 'INVENTORY_ITEM', details: { id: row.id }, ipAddress: req.ip });
    res.status(201).json(shape(row));
  } catch (err) {
    console.error('[Inventory] create', err);
    res.status(500).json({ error: 'Could not save the item' });
  }
});

// Details and the reorder level. Stock itself changes only through /move so every change is recorded.
router.put('/items/:id', authorize(MANAGERS), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Invalid item' });
    const existing = await prisma.inventoryItem.findFirst({ where: { id, schoolId: req.schoolId, isDeleted: false } });
    if (!existing) return res.status(404).json({ error: 'Item not found' });
    const b = req.body || {};
    const data = {};
    if (b.name !== undefined) { const name = clean(b.name, 120); if (!name) return res.status(400).json({ error: 'Give the item a name' }); data.name = name; }
    if (b.category !== undefined) data.category = clean(b.category, 60) || null;
    if (b.location !== undefined) data.location = clean(b.location, 80) || null;
    if (b.unit !== undefined) data.unit = clean(b.unit, 20) || null;
    if (b.minQuantity !== undefined) { const n = nonNegInt(b.minQuantity); if (n === null) return res.status(400).json({ error: 'The reorder level must be a whole number of zero or more' }); data.minQuantity = n; }
    if (Object.keys(data).length === 0) return res.status(400).json({ error: 'Nothing to change' });
    res.json(shape(await prisma.inventoryItem.update({ where: { id }, data })));
  } catch (err) {
    console.error('[Inventory] update', err);
    res.status(500).json({ error: 'Could not update the item' });
  }
});

router.delete('/items/:id', authorize(MANAGERS), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Invalid item' });
    const existing = await prisma.inventoryItem.findFirst({ where: { id, schoolId: req.schoolId, isDeleted: false } });
    if (!existing) return res.status(404).json({ error: 'Item not found' });
    await prisma.inventoryItem.update({ where: { id }, data: { isDeleted: true } });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'DELETE', resource: 'INVENTORY_ITEM', details: { id }, ipAddress: req.ip });
    res.json({ success: true });
  } catch (err) {
    console.error('[Inventory] delete', err);
    res.status(500).json({ error: 'Could not remove the item' });
  }
});

// Stock in (+) or out (-). Stock cannot go below zero, and the check and the change are one database step,
// so two people taking the last items at once cannot both succeed.
router.post('/items/:id/move', authorize(MANAGERS), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Invalid item' });
    const b = req.body || {};
    const change = Number(b.change);
    if (!Number.isInteger(change) || change === 0 || Math.abs(change) > MAX_QTY) return res.status(400).json({ error: 'Enter a whole number, positive for stock in and negative for stock out' });
    const reason = clean(b.reason, 200);
    if (reason.length < 3) return res.status(400).json({ error: 'Give a short reason' });
    const existing = await prisma.inventoryItem.findFirst({ where: { id, schoolId: req.schoolId, isDeleted: false } });
    if (!existing) return res.status(404).json({ error: 'Item not found' });

    const guard = change < 0 ? { quantity: { gte: -change } } : { quantity: { lte: MAX_QTY - change } };
    const done = await prisma.inventoryItem.updateMany({ where: { id, schoolId: req.schoolId, isDeleted: false, ...guard }, data: { quantity: { increment: change } } });
    if (done.count === 0) return res.status(409).json({ error: change < 0 ? 'Not enough in stock' : 'That would exceed the maximum quantity' });
    const after = await prisma.inventoryItem.findFirst({ where: { id, schoolId: req.schoolId } });
    await prisma.inventoryMovement.create({ data: { schoolId: req.schoolId, itemId: id, change, quantityAfter: after.quantity, reason, byId: req.user.id } });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'INVENTORY_STOCK', details: { id, change }, ipAddress: req.ip });
    res.json(shape(after));
  } catch (err) {
    console.error('[Inventory] move', err);
    res.status(500).json({ error: 'Could not record the change' });
  }
});

router.get('/items/:id/movements', authorize(MANAGERS), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Invalid item' });
    const item = await prisma.inventoryItem.findFirst({ where: { id, schoolId: req.schoolId } });
    if (!item) return res.status(404).json({ error: 'Item not found' });
    const rows = await prisma.inventoryMovement.findMany({ where: { schoolId: req.schoolId, itemId: id }, orderBy: { createdAt: 'desc' }, take: 100 });
    res.json(rows.map(m => ({ id: m.id, change: m.change, quantityAfter: m.quantityAfter, reason: m.reason, at: m.createdAt })));
  } catch (err) {
    console.error('[Inventory] movements', err);
    res.status(500).json({ error: 'Could not load the history' });
  }
});

module.exports = router;
