const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authorize } = require('../middleware/auth');
const { logAction } = require('../utils/audit');
const { clean, cleanLong, fullName, className, parseId, searchStudents } = require('../utils/ops');

// School transport: routes, vehicles, drivers and which students ride which route. admin and principal.
const MANAGERS = ['admin', 'principal'];

const shape = (r, riders) => ({
  id: r.id, name: r.name, vehicle: r.vehicle || '', driverName: r.driverName || '', driverPhone: r.driverPhone || '', notes: r.notes || '', riders
});

router.get('/routes', authorize(MANAGERS), async (req, res) => {
  try {
    const routes = await prisma.transportRoute.findMany({ where: { schoolId: req.schoolId, isDeleted: false }, orderBy: { name: 'asc' } });
    const assigned = await prisma.transportAssignment.findMany({ where: { schoolId: req.schoolId }, select: { routeId: true } });
    const count = new Map();
    assigned.forEach(a => count.set(a.routeId, (count.get(a.routeId) || 0) + 1));
    res.json(routes.map(r => shape(r, count.get(r.id) || 0)));
  } catch (err) {
    console.error('[Transport] routes', err);
    res.status(500).json({ error: 'Could not load the routes' });
  }
});

const readRoute = (b, partial) => {
  const data = {};
  if (!partial || b.name !== undefined) {
    const name = clean(b.name, 100);
    if (!name) return { error: 'Give the route a name' };
    data.name = name;
  }
  if (b.vehicle !== undefined) data.vehicle = clean(b.vehicle, 80) || null;
  if (b.driverName !== undefined) data.driverName = clean(b.driverName, 100) || null;
  if (b.driverPhone !== undefined) {
    const phone = clean(b.driverPhone, 30);
    if (phone && !/^[0-9+()\-\s]{6,30}$/.test(phone)) return { error: 'The driver phone number is not valid' };
    data.driverPhone = phone || null;
  }
  if (b.notes !== undefined) data.notes = cleanLong(b.notes, 500) || null;
  return { data };
};

router.post('/routes', authorize(MANAGERS), async (req, res) => {
  try {
    const { data, error } = readRoute(req.body || {}, false);
    if (error) return res.status(400).json({ error });
    const row = await prisma.transportRoute.create({ data: { ...data, schoolId: req.schoolId } });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'CREATE', resource: 'TRANSPORT_ROUTE', details: { id: row.id }, ipAddress: req.ip });
    res.status(201).json(shape(row, 0));
  } catch (err) {
    console.error('[Transport] create', err);
    res.status(500).json({ error: 'Could not save the route' });
  }
});

router.put('/routes/:id', authorize(MANAGERS), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Invalid route' });
    const existing = await prisma.transportRoute.findFirst({ where: { id, schoolId: req.schoolId, isDeleted: false } });
    if (!existing) return res.status(404).json({ error: 'Route not found' });
    const { data, error } = readRoute(req.body || {}, true);
    if (error) return res.status(400).json({ error });
    if (Object.keys(data).length === 0) return res.status(400).json({ error: 'Nothing to change' });
    const row = await prisma.transportRoute.update({ where: { id }, data });
    res.json(shape(row, 0));
  } catch (err) {
    console.error('[Transport] update', err);
    res.status(500).json({ error: 'Could not update the route' });
  }
});

// Removing a route also frees its riders
router.delete('/routes/:id', authorize(MANAGERS), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Invalid route' });
    const existing = await prisma.transportRoute.findFirst({ where: { id, schoolId: req.schoolId, isDeleted: false } });
    if (!existing) return res.status(404).json({ error: 'Route not found' });
    await prisma.transportAssignment.deleteMany({ where: { schoolId: req.schoolId, routeId: id } });
    await prisma.transportRoute.update({ where: { id }, data: { isDeleted: true } });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'DELETE', resource: 'TRANSPORT_ROUTE', details: { id }, ipAddress: req.ip });
    res.json({ success: true });
  } catch (err) {
    console.error('[Transport] delete', err);
    res.status(500).json({ error: 'Could not remove the route' });
  }
});

router.get('/routes/:id/students', authorize(MANAGERS), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Invalid route' });
    const route = await prisma.transportRoute.findFirst({ where: { id, schoolId: req.schoolId, isDeleted: false } });
    if (!route) return res.status(404).json({ error: 'Route not found' });
    const rows = await prisma.transportAssignment.findMany({
      where: { schoolId: req.schoolId, routeId: id },
      include: { student: { select: { admissionNumber: true, user: { select: { firstName: true, lastName: true } }, classModel: { select: { name: true, arm: true } } } } }
    });
    res.json(rows.map(a => ({
      studentId: a.studentId, name: fullName(a.student && a.student.user) || 'Student', admissionNumber: a.student ? a.student.admissionNumber : '',
      className: a.student ? className(a.student.classModel) : '', pickupPoint: a.pickupPoint || ''
    })));
  } catch (err) {
    console.error('[Transport] riders', err);
    res.status(500).json({ error: 'Could not load the riders' });
  }
});

router.get('/students', authorize(MANAGERS), async (req, res) => {
  try { res.json(await searchStudents(prisma, req, req.query.q)); } catch (err) { console.error('[Transport] search', err); res.status(500).json({ error: 'Search failed' }); }
});

// Put a student on a route. A student rides one route; assigning again moves them.
router.post('/routes/:id/students', authorize(MANAGERS), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const studentId = parseId((req.body || {}).studentId);
    if (id === null || studentId === null) return res.status(400).json({ error: 'Choose a route and a student' });
    const route = await prisma.transportRoute.findFirst({ where: { id, schoolId: req.schoolId, isDeleted: false } });
    if (!route) return res.status(404).json({ error: 'Route not found' });
    const student = await prisma.student.findFirst({ where: { id: studentId, schoolId: req.schoolId, isDeleted: false }, select: { id: true } });
    if (!student) return res.status(404).json({ error: 'Student not found' });
    const pickupPoint = clean((req.body || {}).pickupPoint, 100) || null;
    const existing = await prisma.transportAssignment.findFirst({ where: { schoolId: req.schoolId, studentId } });
    if (existing) await prisma.transportAssignment.update({ where: { id: existing.id }, data: { routeId: id, pickupPoint } });
    else await prisma.transportAssignment.create({ data: { schoolId: req.schoolId, routeId: id, studentId, pickupPoint } });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'TRANSPORT_ASSIGNMENT', details: { routeId: id, studentId, moved: !!existing }, ipAddress: req.ip });
    res.status(existing ? 200 : 201).json({ success: true, moved: !!existing });
  } catch (err) {
    console.error('[Transport] assign', err);
    res.status(500).json({ error: 'Could not assign the student' });
  }
});

router.delete('/students/:studentId', authorize(MANAGERS), async (req, res) => {
  try {
    const studentId = parseId(req.params.studentId);
    if (studentId === null) return res.status(400).json({ error: 'Invalid student' });
    const existing = await prisma.transportAssignment.findFirst({ where: { schoolId: req.schoolId, studentId } });
    if (!existing) return res.status(404).json({ error: 'This student is not on a route' });
    await prisma.transportAssignment.delete({ where: { id: existing.id } });
    await logAction({ schoolId: req.schoolId, userId: req.user.id, action: 'DELETE', resource: 'TRANSPORT_ASSIGNMENT', details: { studentId }, ipAddress: req.ip });
    res.json({ success: true });
  } catch (err) {
    console.error('[Transport] unassign', err);
    res.status(500).json({ error: 'Could not remove the student' });
  }
});

module.exports = router;
