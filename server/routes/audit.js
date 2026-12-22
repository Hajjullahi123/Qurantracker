const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');

// What each sub-admin has been doing lately (Admin/Principal only)
router.get('/subadmin-activity', authenticate, authorize(['admin', 'principal']), async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days) || 7, 1), 90);
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const subAdmins = await prisma.user.findMany({
      where: { schoolId: req.schoolId, role: 'sub_admin' },
      select: { id: true, firstName: true, lastName: true, username: true, isActive: true }
    });
    const ids = subAdmins.map(u => u.id);
    if (ids.length === 0) return res.json({ days, people: [] });

    const [rows, lastSeen] = await Promise.all([
      prisma.auditLog.groupBy({
        by: ['userId', 'action', 'resource'],
        where: { schoolId: req.schoolId, userId: { in: ids }, createdAt: { gte: since } },
        _count: { _all: true }
      }),
      prisma.auditLog.groupBy({
        by: ['userId'],
        where: { schoolId: req.schoolId, userId: { in: ids } },
        _max: { createdAt: true }
      })
    ]);

    const lastById = new Map(lastSeen.map(r => [r.userId, r._max.createdAt]));
    const people = subAdmins.map(u => {
      const mine = rows.filter(r => r.userId === u.id);
      const actions = {};
      const resources = {};
      let total = 0;
      for (const r of mine) {
        const n = r._count._all;
        total += n;
        actions[r.action] = (actions[r.action] || 0) + n;
        resources[r.resource] = (resources[r.resource] || 0) + n;
      }
      return {
        id: u.id,
        name: `${u.firstName} ${u.lastName}`.trim(),
        username: u.username,
        isActive: u.isActive,
        total,
        actions,
        topResources: Object.entries(resources).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([resource, count]) => ({ resource, count })),
        lastActive: lastById.get(u.id) || null
      };
    }).sort((a, b) => b.total - a.total);

    res.json({ days, people });
  } catch (error) {
    console.error('Sub-admin activity error:', error);
    res.status(500).json({ error: 'Failed to load sub-admin activity' });
  }
});

// Get all audit logs (Admin/Principal only)
router.get('/', authenticate, authorize(['admin', 'principal']), async (req, res) => {
  try {
    const { action, resource, userId, startDate, endDate, limit = 50, offset = 0 } = req.query;

    const where = {
      schoolId: req.schoolId
    };

    if (action) where.action = action;
    if (resource) where.resource = resource;
    if (userId) where.userId = parseInt(userId);

    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) where.createdAt.gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        where.createdAt.lte = end;
      }
    }

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        include: {
          school: {
            select: { name: true }
          }
        },
        orderBy: { createdAt: 'desc' },
        take: parseInt(limit),
        skip: parseInt(offset)
      }),
      prisma.auditLog.count({ where })
    ]);

    // Fetch user details manually to avoid complex includes if users are deleted
    const userIds = [...new Set(logs.map(log => log.userId).filter(Boolean))];
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, firstName: true, lastName: true, username: true }
    });

    const userMap = users.reduce((acc, user) => {
      acc[user.id] = user;
      return acc;
    }, {});

    const enrichedLogs = logs.map(log => ({
      ...log,
      user: log.userId ? userMap[log.userId] : null
    }));

    res.json({
      logs: enrichedLogs,
      total,
      limit: parseInt(limit),
      offset: parseInt(offset)
    });
  } catch (error) {
    console.error('Get audit logs error:', error);
    res.status(500).json({ error: 'Failed to fetch audit logs' });
  }
});

module.exports = router;
