const jwt = require('jsonwebtoken');
const fs = require('fs');

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  console.error('FATAL: JWT_SECRET environment variable is not set. Server cannot start securely.');
  process.exit(1);
}
const logFile = 'logs/auth-debug.log';

// Authentication middleware
const authenticate = (req, res, next) => {
  // Debug logging removed for performance in production

  try {
    // Check token in: cookies, authorization header, OR query params (for file uploads)
    const token = req.headers.authorization?.split(' ')[1] ||
      req.cookies.token ||
      req.query.token;

    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      req.user = decoded;
      req.schoolId = decoded.schoolId ? parseInt(decoded.schoolId) : null;

      // DEMO PROTECTION: Prevent modifications by demo_admin
      if (decoded.demo === true || decoded.username === 'demo_admin') {
        const isWriteOperation = ['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method.toUpperCase());
        const isWhitelisted = ['/api/auth/logout', '/api/platform-billing/initialize-subscription'].some(path => req.path.startsWith(path));

        if (isWriteOperation && !isWhitelisted) {
          return res.status(403).json({
            error: 'Action restricted in Demo Mode',
            isDemoRestriction: true,
            message: 'To protect the shared demo environment, editing and deleting are disabled. Purchase a license to unlock full features!'
          });
        }
      }
    } catch (jwtError) {
      console.error(`[Auth] JWT Verification failed: ${jwtError.message}. Token starts with: ${token?.substring(0, 10)}`);
      return res.status(401).json({ error: 'Invalid or expired token' });
    }

    // Keep the real actor for the audit log while an administrator is logged in as someone else
    const proceed = () => {
      if (req.user && req.user.impersonatorId) {
        return require('../utils/audit').runAsImpersonator(req.user.impersonatorId, next);
      }
      return next();
    };

    // Qur'an-only schools may only reach the Qur'an and setup areas. A lookup failure never locks a school out.
    const gate = require('../utils/quranOnlyGate');
    if (req.user && req.schoolId && req.user.role !== 'superadmin' && !gate.isAllowedPath(req.originalUrl)) {
      return gate.blocks(req)
        .then(blocked => (blocked ? res.status(403).json(gate.REFUSAL) : proceed()))
        .catch(err => { console.error('[Auth] Qur\'an-only check failed:', err.message); return proceed(); });
    }
    return proceed();
  } catch (error) {
    console.error(`[Auth] Fatal authentication error: ${error.message}`);
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
};

// Role-based authorization middleware
const authorize = (...roles) => {
  // Flatten roles array in case it's passed as an array
  const allowedRoles = roles.flat();

  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    // Superadmins always have access
    if (req.user.role === 'superadmin') {
      return next();
    }

    if (!allowedRoles.includes(req.user.role)) {
      console.log(`Authorization failed. User ID: ${req.user.id}, Role: ${req.user.role}, Required: ${allowedRoles.join(', ')}`);
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    next();
  };
};

// Optional authentication (doesn't fail if no token)
const optionalAuth = (req, res, next) => {
  try {
    const token = req.cookies.token || req.headers.authorization?.split(' ')[1];

    if (token) {
      const decoded = jwt.verify(token, JWT_SECRET);
      req.user = decoded;
      req.schoolId = decoded.schoolId ? parseInt(decoded.schoolId) : null;
    }
  } catch (error) {
    // Ignore errors for optional auth
  }
  next();
};

// Section scope middleware for sub-admins
// Populates req.assignedSectionIds (section IDs) and req.allowedClassIds (class IDs in those sections)
// Only applies to sub_admin users who have section restrictions.
// FAIL CLOSED: a sub-admin with no sections, or whose sections hold no classes, gets the sentinel id -1,
// which matches nothing. Their scope can never silently widen to the whole school.
const attachSectionScope = async (req, res, next) => {
  try {
    if (req.user && req.user.id && req.user.role === 'sub_admin') {
      const prisma = require('../db');
      const sectionAssignments = await prisma.sectionAdminAccess.findMany({
        where: { userId: req.user.id },
        select: {
          sectionId: true,
          Section: { select: { id: true, name: true, code: true } }
        }
      });

      if (sectionAssignments && sectionAssignments.length > 0) {
        req.assignedSectionIds = sectionAssignments.map(a => a.sectionId);
        const sections = sectionAssignments.map(a => a.Section).filter(Boolean);

        // 1. Fetch classes explicitly assigned to these section IDs
        const linkedClasses = await prisma.class.findMany({
          where: {
            schoolId: req.schoolId,
            sectionId: { in: req.assignedSectionIds }
          },
          select: { id: true, name: true, sectionId: true }
        });

        // 2. For unlinked classes (sectionId: null), check name/code matching and backfill
        const nameConditions = [];
        for (const sec of sections) {
          const secName = sec.name.trim();
          if (secName.length >= 3) {
            nameConditions.push({ name: { startsWith: secName, mode: 'insensitive' } });
          }
          if (sec.code && sec.code.trim().length >= 2) {
            const secCode = sec.code.trim();
            nameConditions.push({ name: { startsWith: secCode, mode: 'insensitive' } });
          }
        }

        let unlinkedClasses = [];
        if (nameConditions.length > 0) {
          unlinkedClasses = await prisma.class.findMany({
            where: {
              schoolId: req.schoolId,
              sectionId: null,
              OR: nameConditions
            },
            select: { id: true, name: true, sectionId: true }
          });

          if (unlinkedClasses.length > 0) {
            for (const cls of unlinkedClasses) {
              const clsLower = cls.name.trim().toLowerCase();
              const matchedSec = sections.find(s => 
                (s.name && s.name.trim().length >= 3 && clsLower.startsWith(s.name.trim().toLowerCase())) ||
                (s.code && s.code.trim().length >= 2 && clsLower.startsWith(s.code.trim().toLowerCase()))
              );
              if (matchedSec) {
                prisma.class.update({
                  where: { id: cls.id },
                  data: { sectionId: matchedSec.id }
                }).catch(() => {});
              }
            }
          }
        }

        const allClasses = [...linkedClasses, ...unlinkedClasses];
        req.allowedClassIds  = allClasses.map(c => c.id);
        req.allowedClassNames = allClasses.map(c => c.name);
        if (req.allowedClassIds.length === 0) {
          req.allowedClassIds = [-1];
          req.allowedClassNames = ['__no_access__'];
        }
      } else {
        // No sections assigned: sees nothing until an administrator assigns sections
        req.assignedSectionIds = [-1];
        req.allowedClassIds = [-1];
        req.allowedClassNames = ['__no_access__'];
      }
    }
  } catch (err) {
    console.error('[SectionScope] Error attaching section scope:', err);
    // A sub-admin whose scope could not be loaded must not carry on unrestricted
    if (req.user && req.user.role === 'sub_admin') {
      return res.status(503).json({ error: 'Could not verify your section access. Please try again.' });
    }
  }
  next();
};

// ---- Feature permissions for sub-admins ----
// The ticks saved on a sub-admin's account (fees, hr, attendance ...) used to hide menu items only.
// This enforces them on the server. An account with NO ticks keeps full feature access (as before).
const PERM_TTL_MS = 15000;
const permCache = new Map(); // userId -> { perms, at }
const clearPermissionCache = (userId) => { if (userId === undefined) permCache.clear(); else permCache.delete(Number(userId)); };

const loadPermissions = async (userId) => {
  const hit = permCache.get(userId);
  if (hit && Date.now() - hit.at < PERM_TTL_MS) return hit.perms;
  const prisma = require('../db');
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { permissions: true } });
  const perms = Array.isArray(u?.permissions) ? u.permissions : [];
  permCache.set(userId, { perms, at: Date.now() });
  return perms;
};

// keys: one permission key, or a list where any one is enough.
// writesOnly: for lookup data other pages read (students, classes, subjects ...) - reads stay open (still section-scoped), changes need the tick.
const requirePermission = (keys, opts = {}) => {
  const wanted = Array.isArray(keys) ? keys : [keys];
  return async (req, res, next) => {
    if (!req.user || req.user.role !== 'sub_admin') return next();
    if (opts.writesOnly && ['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) return next();
    try {
      const perms = await loadPermissions(req.user.id);
      if (perms.length === 0 || wanted.some(k => perms.includes(k))) return next();
      return res.status(403).json({
        error: 'PERMISSION_DENIED',
        message: 'Your administrator has not given your account access to this feature.'
      });
    } catch (err) {
      console.error('[Permissions] check failed:', err);
      return res.status(503).json({ error: 'Could not verify your permissions. Please try again.' });
    }
  };
};

// ---- Guards for routes that take a class or student id (use with router.param) ----
const outsideScope = (res) => res.status(403).json({ error: 'Access denied: this is outside your assigned sections.' });

// :classId must be one of the sub-admin's classes
const sectionClassParam = (req, res, next, value) => {
  if (!req.user || req.user.role !== 'sub_admin') return next();
  const id = parseInt(value);
  if (Number.isInteger(id) && (req.allowedClassIds || []).includes(id)) return next();
  return outsideScope(res);
};

// :studentId must belong to a class in the sub-admin's sections
const sectionStudentParam = async (req, res, next, value) => {
  if (!req.user || req.user.role !== 'sub_admin') return next();
  try {
    const id = parseInt(value);
    if (!Number.isInteger(id)) return outsideScope(res);
    const prisma = require('../db');
    const st = await prisma.student.findFirst({ where: { id, schoolId: req.schoolId }, select: { classId: true } });
    if (st && st.classId && (req.allowedClassIds || []).includes(st.classId)) return next();
    return outsideScope(res);
  } catch (err) {
    console.error('[SectionScope] student guard error:', err);
    return res.status(503).json({ error: 'Could not verify your section access. Please try again.' });
  }
};

// For school-wide endpoints that cannot be limited to sections: a sub-admin may not use them
const denySectionedSubAdmin = (req, res, next) => {
  if (req.user && req.user.role === 'sub_admin') {
    return res.status(403).json({ error: 'This report covers the whole school and is not available to section administrators.' });
  }
  next();
};


module.exports = {
  authenticate,
  authorize,
  optionalAuth,
  attachSectionScope,
  requirePermission,
  clearPermissionCache,
  sectionClassParam,
  sectionStudentParam,
  denySectionedSubAdmin,
  JWT_SECRET
};
