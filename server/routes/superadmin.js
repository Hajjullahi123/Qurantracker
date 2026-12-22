const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { logAction } = require('../utils/audit');
const { generateAdminUsername } = require('../utils/usernameGenerator');
const safety = require('../utils/superadminSafety');
const { isOrgType, normalizeOrgType } = require('../utils/orgTypes');
const { ACTIVE_STUDENT_WHERE } = require('../utils/studentCounts');

// Super admin actions are filed under the super admin's own school (never a hard-coded id),
// except actions about one school, which are filed under that school. Secrets are always hidden.
const record = (req, { action, resource, details, schoolId }) => logAction({
  schoolId: schoolId || req.user?.schoolId || req.schoolId || 1,
  userId: req.user.id,
  action,
  resource,
  details: safety.scrub(details),
  ipAddress: req.ip
});

/**
 * @route   GET /api/superadmin/stats
 * @desc    Get global system statistics and growth analysis
 * @access  SuperAdmin only
 */
router.get('/stats', authenticate, authorize(['superadmin']), async (req, res) => {
  try {
    // Fetch counts in parallel to minimize response time
    const [schoolCount, userCount, studentCount, teacherCount, auditCount] = await Promise.all([
      prisma.school.count(),
      prisma.user.count(),
      prisma.student.count({ where: ACTIVE_STUDENT_WHERE }),
      prisma.teacher.count(),
      prisma.auditLog.count()
    ]);

    // 1. School with most active users
    const schoolActivity = await prisma.school.findMany({
      select: {
        id: true,
        name: true,
        slug: true,
        _count: { select: { users: true } }
      },
      orderBy: { users: { _count: 'desc' } },
      take: 5
    });

    // 2. Schools approaching student quota (>80% used)
    const schools = await prisma.school.findMany({
      select: {
        id: true,
        name: true,
        maxStudents: true,
        _count: { select: { students: { where: ACTIVE_STUDENT_WHERE } } }
      }
    });

    const approachingQuota = schools
      .filter(s => s.maxStudents > 0 && (s._count.students / s.maxStudents) >= 0.8)
      .map(s => ({
        ...s,
        usage: ((s._count.students / s.maxStudents) * 100).toFixed(1)
      }))
      .sort((a, b) => b.usage - a.usage);

    // 3. Licenses expiring soon (next 30 days)
    const thirtyDaysFromNow = new Date();
    thirtyDaysFromNow.setDate(thirtyDaysFromNow.getDate() + 30);

    const expiringSoon = await prisma.school.findMany({
      where: {
        isActivated: true,
        expiresAt: {
          lte: thirtyDaysFromNow,
          gte: new Date()
        }
      },
      select: { id: true, name: true, expiresAt: true }
    });

    res.json({
      schools: schoolCount,
      users: userCount,
      students: studentCount,
      teachers: teacherCount,
      audits: auditCount,
      growthInsights: {
        mostActive: schoolActivity,
        approachingQuota,
        expiringSoon
      }
    });
  } catch (error) {
    console.error('Superadmin stats error:', error);
    res.status(500).json({ error: 'Failed to fetch global stats' });
  }
});

/**
 * @route   GET /api/superadmin/academic-intelligence
 * @desc    Get academic performance metrics across all schools
 * @access  SuperAdmin only
 */
router.get('/academic-intelligence', authenticate, authorize(['superadmin']), async (req, res) => {
  try {
    const { sessionId, termId } = req.query;

    const schools = await prisma.school.findMany({ select: { id: true, name: true, slug: true } });

    const where = {};
    if (termId && !Number.isNaN(parseInt(termId))) where.termId = parseInt(termId);
    if (sessionId && !Number.isNaN(parseInt(sessionId))) where.academicSessionId = parseInt(sessionId);

    // One grouped query for every school and student (average score per student)
    const perStudent = await prisma.result.groupBy({
      by: ['schoolId', 'studentId'],
      where,
      _avg: { totalScore: true },
      _count: { _all: true }
    });

    const bySchool = new Map();
    for (const row of perStudent) {
      const e = bySchool.get(row.schoolId) || { sum: 0, rows: 0, atRisk: 0 };
      const avg = row._avg.totalScore || 0;
      e.sum += avg * row._count._all;
      e.rows += row._count._all;
      // At risk = the student's overall average is below 40 (not just one weak subject)
      if (avg < 40) e.atRisk += 1;
      bySchool.set(row.schoolId, e);
    }

    const intelligence = schools.map(school => {
      const e = bySchool.get(school.id) || { sum: 0, rows: 0, atRisk: 0 };
      return {
        schoolId: school.id,
        schoolName: school.name,
        averagePerformance: e.rows ? parseFloat((e.sum / e.rows).toFixed(2)) : 0,
        atRiskCount: e.atRisk,
        totalDataPoints: e.rows
      };
    });

    res.json(intelligence.sort((a, b) => b.averagePerformance - a.averagePerformance));
  } catch (error) {
    console.error('Cross-school intelligence error:', error);
    res.status(500).json({ error: 'Failed to fetch global academic intelligence' });
  }
});

/**
 * @route   POST /api/superadmin/impersonate/:schoolId
 * @desc    Log in as a school admin for troubleshooting
 * @access  SuperAdmin only
 */
router.post('/impersonate/:schoolId', authenticate, authorize(['superadmin']), async (req, res) => {
  try {
    const schoolId = parseInt(req.params.schoolId);
    const school = await prisma.school.findUnique({ where: { id: schoolId } });

    if (!school) return res.status(404).json({ error: 'School not found' });

    const { JWT_SECRET } = require('../middleware/auth');
    const jwt = require('jsonwebtoken');

    // Find an ACTIVE admin user for this school
    const adminUser = await prisma.user.findFirst({
      where: {
        schoolId,
        role: 'admin',
        isActive: true
      },
      orderBy: { createdAt: 'asc' },
      include: {
        school: true,
        student: true,
        teacher: true
      }
    });

    if (!adminUser) return res.status(404).json({ error: 'No active admin user found for this school' });

    // Sign exactly like standard login
    const token = jwt.sign(
      {
        id: adminUser.id,
        schoolId: adminUser.schoolId,
        username: adminUser.username,
        role: adminUser.role,
        firstName: adminUser.firstName,
        lastName: adminUser.lastName,
        impersonatedBy: req.user.id
      },
      JWT_SECRET,
      { expiresIn: '4h' }
    );

    // Set cookie exactly like standard login
    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 4 * 60 * 60 * 1000 // 4 hours
    });

    res.json({
      success: true,
      token,
      user: {
        id: adminUser.id,
        username: adminUser.username,
        role: adminUser.role,
        firstName: adminUser.firstName,
        lastName: adminUser.lastName,
        schoolId: adminUser.schoolId,
        schoolSlug: adminUser.school?.slug,
        schoolLogo: adminUser.school?.logoUrl,
        schoolName: adminUser.school?.name,
        signatureUrl: adminUser.signatureUrl,
        photoUrl: adminUser.photoUrl
      }
    });

    record(req, {
      action: 'IMPERSONATE_ADMIN',
      resource: 'SCHOOL_USER',
      schoolId,
      details: { schoolId, schoolName: school.name, adminUserId: adminUser.id, adminUsername: adminUser.username }
    });
  } catch (error) {
    console.error('Impersonation error:', error);
    res.status(500).json({ error: 'Failed to impersonate admin' });
  }
});

/**
 * @route   GET /api/superadmin/schools
 * @desc    List all schools with basic info
 * @access  SuperAdmin only
 */
router.get('/schools', authenticate, authorize(['superadmin']), async (req, res) => {
  try {
    const schools = await prisma.school.findMany({
      include: {
        _count: {
          select: {
            users: true,
            students: { where: ACTIVE_STUDENT_WHERE },
            teachers: true
          }
        },
        users: {
          where: { role: 'admin' },
          take: 1,
          orderBy: { createdAt: 'asc' },
          select: { username: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    // Flattening for convenience
    // Payment keys and exam tokens saved on each school are not sent to the browser
    const enrichedSchools = schools.map(({ users, paystackSecretKey, flutterwaveSecretKey, examInvigilatorToken, ...s }) => ({
      ...s,
      adminUsername: users[0]?.username || 'admin'
    }));

    res.json(enrichedSchools);
  } catch (error) {
    console.error('List schools error:', error);
    res.status(500).json({ error: 'Failed to fetch schools' });
  }
});

// Helper to generate a random 8-char password (cryptographically secure)
const generateRandomPassword = () => safety.securePassword(8);

/**
 * @route   POST /api/superadmin/schools
 * @desc    Create a new school entry
 * @access  SuperAdmin only
 */
router.post('/schools', authenticate, authorize(['superadmin']), async (req, res) => {
  try {
    const { name, address, phone, email } = req.body;
    const slug = safety.normalizeSlug(req.body.slug);
    const domain = safety.normalizeDomain(req.body.customDomain);

    if (!name || !String(name).trim() || !slug) {
      return res.status(400).json({ error: 'Name and Slug are required' });
    }
    const slugErr = safety.slugProblem(slug);
    if (slugErr) return res.status(400).json({ error: slugErr });
    if (req.body.orgType !== undefined && !isOrgType(req.body.orgType)) {
      return res.status(400).json({ error: 'Unknown organisation type' });
    }
    const orgType = normalizeOrgType(req.body.orgType);

    // Check if slug exists
    const existing = await prisma.school.findUnique({ where: { slug } });
    if (existing) {
      return res.status(400).json({ error: 'School with this slug already exists' });
    }
    if (domain && await prisma.school.findFirst({ where: { customDomain: domain } })) {
      return res.status(400).json({ error: 'Another school already uses this domain' });
    }

    console.log(`[SuperAdmin] Creating school: ${name} (${slug})`);
    const tempPassword = generateRandomPassword();

    // Generate 3-letter code from name
    const words = name.trim().split(/\s+/).filter(Boolean);
    let rawCode = '';
    if (words.length >= 3) {
      rawCode = (words[0][0] + words[1][0] + words[2][0]).toUpperCase();
    } else if (words.length === 2) {
      rawCode = (words[0][0] + words[1][0] + words[1][1]).toUpperCase();
    } else {
      rawCode = name.substring(0, 3).toUpperCase();
    }
    rawCode = rawCode.replace(/[^A-Z0-9]/g, '');
    if (rawCode.length < 3) rawCode = (rawCode + 'XXX').substring(0, 3);

    // Use a transaction to ensure both school and admin user are created
    const result = await prisma.$transaction(async (tx) => {
      // Ensure code is unique in transaction
      let code = rawCode;
      let counter = 1;
      while (await tx.school.findFirst({ where: { code } })) {
        code = rawCode.substring(0, 2) + counter;
        counter++;
      }

      const newSchool = await tx.school.create({
        data: {
          name,
          slug,
          code,
          address,
          phone,
          email,
          customDomain: domain,
          orgType
        }
      });

      // Create default admin user for this school with prefixed username
      const bcrypt = require('bcryptjs');
      const hashedPassword = await bcrypt.hash(tempPassword, 10);
      const adminUsername = await generateAdminUsername(newSchool.id, code, new Date().getFullYear());

      const adminUser = await tx.user.create({
        data: {
          schoolId: newSchool.id,
          username: adminUsername,
          passwordHash: hashedPassword,
          role: 'admin',
          firstName: 'School',
          lastName: 'Administrator',
          email: email || `admin@${slug}.com`,
          isActive: true
        }
      });

      return { school: newSchool, admin: adminUser };
    });

    const { school, admin } = result;
    console.log(`[SuperAdmin] School created with ID: ${school.id} (Code: ${school.code}) and Admin user created`);

    res.status(201).json({
      school,
      credentials: {
        username: admin.username,
        password: tempPassword,
        schoolSlug: slug
      }
    });

    record(req, {
      action: 'CREATE_SCHOOL',
      resource: 'SCHOOL',
      schoolId: school.id,
      details: { schoolId: school.id, name: school.name, adminCreated: true }
    });
  } catch (error) {
    console.error('Create school error:', error);
    res.status(500).json({ error: 'Failed to create school' });
  }
});

/**
 * @route   POST /api/superadmin/schools/:id/reset-admin
 * @desc    Reset the default admin password for a school
 * @access  SuperAdmin only
 */
router.post('/schools/:id/reset-admin', authenticate, authorize(['superadmin']), async (req, res) => {
  try {
    const schoolId = parseInt(req.params.id);
    const manualPassword = typeof req.body.manualPassword === 'string' ? req.body.manualPassword.trim() : '';

    if (manualPassword && manualPassword.length < 6) {
      return res.status(400).json({ error: 'Manual password must be at least 6 characters' });
    }

    // Use manual password if provided, otherwise generate random one
    const tempPassword = manualPassword || generateRandomPassword();

    const bcrypt = require('bcryptjs');
    const hashedPassword = await bcrypt.hash(tempPassword, 10);

    const school = await prisma.school.findUnique({ where: { id: schoolId } });
    if (!school) return res.status(404).json({ error: 'School not found' });

    // Find the first admin user for this school (regardless of username)
    const existingAdmin = await prisma.user.findFirst({
      where: {
        schoolId,
        role: 'admin'
      },
      orderBy: { createdAt: 'asc' }
    });

    let targetUsername = 'admin';

    if (existingAdmin) {
      targetUsername = existingAdmin.username;
      await prisma.user.update({
        where: { id: existingAdmin.id },
        data: {
          passwordHash: hashedPassword,
          isActive: true,
          mustChangePassword: false
        }
      });
    } else {
      targetUsername = await generateAdminUsername(schoolId, school.code || 'SCH', new Date().getFullYear());

      // Check if this username is already taken in this school
      const usernameConflict = await prisma.user.findUnique({
        where: {
          schoolId_username: {
            schoolId,
            username: targetUsername
          }
        }
      });

      if (usernameConflict) {
        // If 'admin' is taken, append a suffix
        targetUsername = `admin_${school.slug}`;
      }

      await prisma.user.create({
        data: {
          schoolId,
          username: targetUsername,
          passwordHash: hashedPassword,
          role: 'admin',
          firstName: 'School',
          lastName: 'Administrator',
          email: school.email || `admin@${school.slug}.com`,
          isActive: true,
          mustChangePassword: false
        }
      });
    }

    res.json({
      message: 'Admin credentials reset successfully',
      credentials: {
        username: targetUsername,
        password: tempPassword,
        schoolSlug: school.slug
      }
    });

    record(req, {
      action: 'RESET_SCHOOL_ADMIN',
      resource: 'SCHOOL_USER',
      schoolId,
      details: { schoolId, schoolName: school.name, username: targetUsername, passwordChosenManually: !!manualPassword }
    });
  } catch (error) {
    console.error('Reset school admin error:', error);
    res.status(500).json({ error: 'Failed to reset admin credentials' });
  }
});

/**
 * @route   PUT /api/superadmin/schools/:id
 * @desc    Update school details (name, slug, address, phone, email)
 * @access  SuperAdmin only
 */
router.put('/schools/:id', authenticate, authorize(['superadmin']), async (req, res) => {
  try {
    const schoolId = parseInt(req.params.id);
    if (Number.isNaN(schoolId)) return res.status(400).json({ error: 'Invalid school id' });

    const current = await prisma.school.findUnique({ where: { id: schoolId } });
    if (!current) return res.status(404).json({ error: 'School not found' });

    const data = {};
    for (const f of ['name', 'address', 'phone', 'email']) {
      if (req.body[f] !== undefined) data[f] = req.body[f];
    }
    if (data.name !== undefined && !String(data.name).trim()) {
      return res.status(400).json({ error: 'School name cannot be empty' });
    }

    if (req.body.slug !== undefined) {
      const slug = safety.normalizeSlug(req.body.slug);
      if (slug !== current.slug) {
        const slugErr = safety.slugProblem(slug);
        if (slugErr) return res.status(400).json({ error: slugErr });
        const existing = await prisma.school.findFirst({ where: { slug, NOT: { id: schoolId } } });
        if (existing) return res.status(400).json({ error: 'Another school already uses this slug' });
        data.slug = slug;
      }
    }

    if (req.body.orgType !== undefined) {
      if (!isOrgType(req.body.orgType)) return res.status(400).json({ error: 'Unknown organisation type' });
      data.orgType = req.body.orgType;
    }

    // Only touch the custom domain when the form actually sent it (a missing field must not erase it)
    if (req.body.customDomain !== undefined) {
      const domain = safety.normalizeDomain(req.body.customDomain);
      if (domain) {
        const taken = await prisma.school.findFirst({ where: { customDomain: domain, NOT: { id: schoolId } } });
        if (taken) return res.status(400).json({ error: 'Another school already uses this domain' });
      }
      data.customDomain = domain;
    }

    const updatedSchool = await prisma.school.update({ where: { id: schoolId }, data });

    res.json({ message: 'School details updated successfully', school: updatedSchool });

    const changed = {};
    for (const k of Object.keys(data)) changed[k] = { from: current[k] ?? null, to: data[k] ?? null };
    record(req, { action: 'UPDATE_SCHOOL', resource: 'SCHOOL', schoolId, details: { schoolId, changed } });
  } catch (error) {
    console.error('Update school error:', error);
    res.status(500).json({ error: 'Failed to update school details' });
  }
});

/**
 * @route   DELETE /api/superadmin/schools/:id
 * @desc    Hard delete a school and ALL its data
 * @access  SuperAdmin only
 */
router.delete('/schools/:id', authenticate, authorize(['superadmin']), async (req, res) => {
  const schoolId = parseInt(req.params.id);

  if (Number.isNaN(schoolId)) return res.status(400).json({ error: 'Invalid school id' });
  if (schoolId === 1 || schoolId === req.user.schoolId) {
    return res.status(400).json({ error: 'The primary system school (or your own school) cannot be deleted.' });
  }

  try {
    const school = await prisma.school.findUnique({ where: { id: schoolId } });
    if (!school) return res.status(404).json({ error: 'School not found' });

    // The server asks for the school's address to be typed, so a stray or scripted request cannot wipe a school
    if (!req.body || req.body.confirmSlug !== school.slug) {
      return res.status(400).json({ error: 'Confirmation failed. Send the exact school address (slug) to confirm deletion.' });
    }

    console.log(`[SuperAdmin] Starting cascading delete for school: ${school.name} (ID: ${schoolId})`);

    // Perform manual cascading delete in a transaction to handle FK constraints
    await prisma.$transaction(async (tx) => {
      const where = { schoolId };

      // 1. Delete deeply nested records first
      await tx.result.deleteMany({ where });
      await tx.attendanceRecord.deleteMany({ where });
      await tx.staffAttendance.deleteMany({ where });
      await tx.feePayment.deleteMany({ where });
      await tx.feeRecord.deleteMany({ where });
      await tx.onlinePayment.deleteMany({ where });
      await tx.classFeeStructure.deleteMany({ where });
      await tx.miscellaneousFeePayment.deleteMany({ where });
      await tx.miscellaneousFee.deleteMany({ where });
      await tx.examCard.deleteMany({ where });
      await tx.cBTResult.deleteMany({ where });
      await tx.cBTExam.deleteMany({ where });
      await tx.cBTQuestionBank.deleteMany({ where });
      await tx.cBTQuestion.deleteMany({ where: { schoolId } }); // If exists
      await tx.quranRecord.deleteMany({ where });
      await tx.quranTarget.deleteMany({ where });
      await tx.homeworkSubmission.deleteMany({ where });
      await tx.homework.deleteMany({ where });
      await tx.lessonNote.deleteMany({ where });
      await tx.lessonPlan.deleteMany({ where });
      await tx.curriculum.deleteMany({ where });
      await tx.teacherAssignment.deleteMany({ where });
      await tx.classSubject.deleteMany({ where });
      await tx.timetable.deleteMany({ where });
      await tx.examRepository.deleteMany({ where });
      await tx.studentReportCard.deleteMany({ where });
      await tx.resultPublication.deleteMany({ where });
      await tx.promotionHistory.deleteMany({ where });
      await tx.staffAttendance.deleteMany({ where });
      await tx.auditLog.deleteMany({ where });
      await tx.newsEvent.deleteMany({ where });
      await tx.notice.deleteMany({ where });
      await tx.galleryImage.deleteMany({ where });
      await tx.alumniDonation.deleteMany({ where });
      await tx.alumniEvent.deleteMany({ where });
      await tx.alumniStory.deleteMany({ where });
      await tx.alumni.deleteMany({ where });
      await tx.parentTeacherMessage.deleteMany({ where });
      await tx.whatsAppLog.deleteMany({ where });
      await tx.schoolHoliday.deleteMany({ where });
      await tx.counter.deleteMany({ where });
      await tx.psychomotorDomain.deleteMany({ where });
      await tx.certificate.deleteMany({ where });
      await tx.testimonial.deleteMany({ where });

      // 2. Delete main entities
      await tx.student.deleteMany({ where });
      await tx.teacherAvailability.deleteMany({ where });
      await tx.teacher.deleteMany({ where });
      await tx.parent.deleteMany({ where });
      await tx.user.deleteMany({ where });
      await tx.subject.deleteMany({ where });
      await tx.class.deleteMany({ where });
      await tx.term.deleteMany({ where });
      await tx.academicSession.deleteMany({ where });
      await tx.department.deleteMany({ where });

      // 3. Finally delete the school itself
      await tx.school.delete({ where: { id: schoolId } });
    });

    res.json({ message: 'School and all associated data deleted successfully' });
    console.log(`[SuperAdmin] School deleted successfully: ${school.name} (ID: ${schoolId})`);

    // Filed under the super admin's own school: the deleted school's own log entries are gone
    record(req, {
      action: 'DELETE_SCHOOL',
      resource: 'SCHOOL',
      details: { deletedSchoolId: schoolId, name: school.name, slug: school.slug }
    });
  } catch (error) {
    console.error('Delete school error:', error);
    res.status(500).json({ error: 'Failed to delete school. Nothing was removed. Check the server log for the reason.' });
  }
});

/**
 * @route   GET /api/superadmin/demo-preview
 * @desc    The demo school's Qur'an switches and its preview accounts (student, teacher, parent, admin)
 * @access  SuperAdmin only
 */
router.get('/demo-preview', authenticate, authorize(['superadmin']), async (req, res) => {
  try {
    const D = require('../utils/demoPreview');
    const school = await D.findDemoSchool(prisma);
    if (!school) return res.json({ school: null, accounts: [], ready: false });
    const accounts = await D.listAccounts(prisma, school.id);
    res.json({ school, accounts, ready: ['teacher', 'parent', 'student'].every(r => accounts.some(a => a.role === r)) });
  } catch (error) {
    console.error('Demo preview error:', error);
    res.status(500).json({ error: 'Failed to load the demo preview' });
  }
});

/**
 * @route   POST /api/superadmin/demo-preview/setup
 * @desc    Create (or repair) the preview teacher, parent and student in the demo school, with sample Qur'an records.
 *          Safe to repeat: nothing is duplicated and existing demo data is not touched.
 * @access  SuperAdmin only
 */
router.post('/demo-preview/setup', authenticate, authorize(['superadmin']), async (req, res) => {
  try {
    const D = require('../utils/demoPreview');
    const school = await D.findDemoSchool(prisma);
    if (!school) return res.status(404).json({ error: 'The demo school does not exist on this server.' });
    const result = await D.ensurePreview(prisma, school);
    const accounts = await D.listAccounts(prisma, school.id);
    res.json({ school, accounts, ready: true, ...result });
    record(req, { action: 'SETUP_DEMO_PREVIEW', resource: 'SCHOOL', schoolId: school.id, details: { schoolId: school.id, seeded: result.seeded } });
  } catch (error) {
    console.error('Demo preview setup error:', error);
    res.status(500).json({ error: 'Failed to set up the demo preview' });
  }
});

/**
 * @route   PUT /api/superadmin/schools/:id/quran-only
 * @desc    Switch a school to the reduced Qur'an-only app (menus, pages and API areas outside the Qur'an and setup tools are closed).
 *          Turning it on also turns the Qur'an module on for the whole school. Turning it off leaves the module as it is.
 * @access  SuperAdmin only
 */
router.put('/schools/:id/quran-only', authenticate, authorize(['superadmin']), async (req, res) => {
  try {
    const schoolId = parseInt(req.params.id);
    const { enabled } = req.body || {};
    if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be true or false' });
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true } });
    if (!school) return res.status(404).json({ error: 'School not found' });

    await prisma.school.update({ where: { id: schoolId }, data: enabled ? { quranOnly: true, quranModule: true } : { quranOnly: false } });
    try { require('./quran-tracker').helpers.clearModuleCache(schoolId); } catch (e) { /* expires in a minute anyway */ }
    try { require('../utils/quranOnlyGate').clearCache(schoolId); } catch (e) { /* expires in a minute anyway */ }

    res.json({ success: true, schoolId, quranOnly: enabled, ...(enabled ? { quranModule: true } : {}) });
    record(req, { action: 'SET_QURAN_ONLY', resource: 'SCHOOL', schoolId, details: { schoolId, name: school.name, enabled } });
  } catch (error) {
    console.error('Quran-only switch error:', error);
    res.status(500).json({ error: 'Failed to update the Qur\'an-only setting' });
  }
});

/**
 * @route   PUT /api/superadmin/schools/:id/quran-module
 * @desc    Switch the Qur'an module for one school. enabled: true (on for the whole school),
 *          false (hidden and blocked), null (legacy: access follows Qur'an subjects and departments)
 * @access  SuperAdmin only
 */
router.put('/schools/:id/quran-module', authenticate, authorize(['superadmin']), async (req, res) => {
  try {
    const schoolId = parseInt(req.params.id);
    const { enabled } = req.body || {};
    if (![true, false, null].includes(enabled)) {
      return res.status(400).json({ error: 'enabled must be true, false or null' });
    }
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true } });
    if (!school) return res.status(404).json({ error: 'School not found' });

    await prisma.school.update({ where: { id: schoolId }, data: { quranModule: enabled } });
    try { require('./quran-tracker').helpers.clearModuleCache(schoolId); } catch (e) { /* cache is per process; it expires in a minute anyway */ }

    res.json({ success: true, schoolId, quranModule: enabled });
    record(req, { action: 'SET_QURAN_MODULE', resource: 'SCHOOL', schoolId, details: { schoolId, name: school.name, enabled } });
  } catch (error) {
    console.error('Quran module switch error:', error);
    res.status(500).json({ error: 'Failed to update the Qur\'an module setting' });
  }
});

/**
 * @route   POST /api/superadmin/schools/:id/toggle-activation
 * @desc    Activate or Deactivate a school's license access
 * @access  SuperAdmin only
 */
router.post('/schools/:id/toggle-activation', authenticate, authorize(['superadmin']), async (req, res) => {
  try {
    const schoolId = parseInt(req.params.id);
    const school = await prisma.school.findUnique({ where: { id: schoolId } });

    if (!school) return res.status(404).json({ error: 'School not found' });

    if (school.isActivated && (schoolId === 1 || schoolId === req.user.schoolId)) {
      return res.status(400).json({ error: 'The primary system school (or your own school) cannot be deactivated.' });
    }

    const updatedSchool = await prisma.school.update({
      where: { id: schoolId },
      data: { isActivated: !school.isActivated }
    });

    res.json({
      message: `School ${updatedSchool.isActivated ? 'activated' : 'deactivated'} successfully`,
      isActivated: updatedSchool.isActivated
    });

    record(req, {
      action: updatedSchool.isActivated ? 'ACTIVATE_SCHOOL' : 'DEACTIVATE_SCHOOL',
      resource: 'SCHOOL',
      schoolId,
      details: { schoolId, name: school.name }
    });
  } catch (error) {
    console.error('Toggle school activation error:', error);
    res.status(500).json({ error: 'Failed to update school status' });
  }
});

/**
 * @route   GET /api/superadmin/global-settings
 * @desc    Get global developer settings
 * @access  Public (for login page)
 */
router.get('/global-settings', authenticate, authorize(['superadmin']), async (req, res) => {
  try {
    let settings = await prisma.globalSettings.findFirst();
    if (!settings) {
      // Create default if not exists
      settings = await prisma.globalSettings.create({
        data: { id: 1 }
      });
    }
    // Keys and tokens are masked: the browser only ever sees the last 4 characters
    res.json(safety.maskSettings(settings));
  } catch (error) {
    console.error('Get global settings error:', error);
    res.status(500).json({ error: 'Failed to fetch global settings' });
  }
});

/**
 * @route   POST /api/superadmin/global-settings
 * @desc    Update global developer settings
 * @access  SuperAdmin only
 */
router.post('/global-settings', authenticate, authorize(['superadmin']), async (req, res) => {
  try {
    // A secret that comes back masked or empty means "leave it as it is"
    const body = { ...req.body };
    for (const f of safety.SECRET_FIELDS) {
      if (body[f] === undefined || body[f] === null || body[f] === '' || safety.isMasked(body[f])) delete body[f];
    }
    const {
      facebookUrl, instagramUrl, whatsappUrl, websiteUrl,
      contactPhone, contactEmail,
      platformPaystackKey, platformFlutterwaveKey, platformSecretKey,
      basicPrice, standardPrice, premiumPrice,
      s3AccessKey, s3SecretKey, s3BucketName, s3Region, enableAutoBackup, backupRetentionDays,
      latestAppVersion, apkDownloadUrl, geminiApiKey, groqApiKey,
      whatsappProvider, whatsappPhoneNumber, twilioAccountSid, twilioAuthToken,
      metaAccessToken, metaPhoneNumberId, metaBusinessAccountId, metaVerifyToken
    } = body;

    const settings = await prisma.globalSettings.upsert({
      where: { id: 1 },
      update: {
        facebookUrl,
        instagramUrl,
        whatsappUrl,
        websiteUrl,
        contactPhone,
        contactEmail,
        platformPaystackKey,
        platformFlutterwaveKey,
        platformSecretKey,
        basicPrice: parseFloat(basicPrice) || undefined,
        standardPrice: parseFloat(standardPrice) || undefined,
        premiumPrice: parseFloat(premiumPrice) || undefined,
        s3AccessKey,
        s3SecretKey,
        s3BucketName,
        s3Region,
        enableAutoBackup: enableAutoBackup === true || enableAutoBackup === 'true',
        backupRetentionDays: parseInt(backupRetentionDays) || undefined,
        latestAppVersion: latestAppVersion || undefined,
        apkDownloadUrl: apkDownloadUrl || undefined,
        geminiApiKey: geminiApiKey || undefined,
        groqApiKey: groqApiKey || undefined,
        whatsappProvider: whatsappProvider || undefined,
        whatsappPhoneNumber: whatsappPhoneNumber || undefined,
        twilioAccountSid: twilioAccountSid || undefined,
        twilioAuthToken: twilioAuthToken || undefined,
        metaAccessToken: metaAccessToken || undefined,
        metaPhoneNumberId: metaPhoneNumberId || undefined,
        metaBusinessAccountId: metaBusinessAccountId || undefined,
        metaVerifyToken: metaVerifyToken || undefined
      },
      create: {
        id: 1,
        facebookUrl,
        instagramUrl,
        whatsappUrl,
        websiteUrl,
        contactPhone,
        contactEmail,
        platformPaystackKey,
        platformFlutterwaveKey,
        platformSecretKey,
        basicPrice: parseFloat(basicPrice) || 50000,
        standardPrice: parseFloat(standardPrice) || 120000,
        premiumPrice: parseFloat(premiumPrice) || 250000,
        s3AccessKey,
        s3SecretKey,
        s3BucketName,
        s3Region,
        enableAutoBackup: enableAutoBackup === true || enableAutoBackup === 'true',
        backupRetentionDays: parseInt(backupRetentionDays) || 30,
        latestAppVersion: latestAppVersion || "1.0.0",
        apkDownloadUrl,
        geminiApiKey: geminiApiKey || undefined,
        groqApiKey: groqApiKey || undefined,
        whatsappProvider: whatsappProvider || "twilio",
        whatsappPhoneNumber,
        twilioAccountSid,
        twilioAuthToken,
        metaAccessToken,
        metaPhoneNumberId,
        metaBusinessAccountId,
        metaVerifyToken
      }
    });

    res.json({ message: 'Global settings updated successfully', settings: safety.maskSettings(settings) });

    // Only the names of the fields that were sent are kept, never their values
    record(req, {
      action: 'UPDATE_GLOBAL_SETTINGS',
      resource: 'GLOBAL_SETTINGS',
      details: { fields: Object.keys(body), secretsChanged: safety.SECRET_FIELDS.filter(f => body[f] !== undefined) }
    });
  } catch (error) {
    console.error('Update global settings error:', error);
    res.status(500).json({ error: 'Failed to update global settings' });
  }
});

/**
 * @route   GET /api/superadmin/audit
 * @desc    Get global audit logs for all schools
 * @access  SuperAdmin only
 */
router.get('/audit', authenticate, authorize(['superadmin']), async (req, res) => {
  try {
    const { schoolId, action, resource, startDate, endDate } = req.query;
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 50, 1), 200);
    const offset = Math.max(parseInt(req.query.offset) || 0, 0);

    const where = {};
    if (schoolId && !Number.isNaN(parseInt(schoolId))) where.schoolId = parseInt(schoolId);
    if (action) where.action = action;
    if (resource) where.resource = resource;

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
            select: { name: true, slug: true }
          }
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset
      }),
      prisma.auditLog.count({ where })
    ]);

    // Enrich with user details
    const userIds = [...new Set(logs.map(log => log.userId).filter(Boolean))];
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, firstName: true, lastName: true, username: true, role: true }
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
      limit,
      offset
    });
  } catch (error) {
    console.error('Superadmin audit logs error:', error);
    res.status(500).json({ error: 'Failed to fetch global audit logs' });
  }
});

module.exports = router;
