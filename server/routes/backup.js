const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { checkSubscription } = require('../middleware/subscription');
const { logAction } = require('../utils/audit');
const fs = require('fs');
const path = require('path');
const archiver = require('archiver');

/**
 * @route   GET /api/backup/export
 * @desc    Export ALL data for a specific school as a JSON file
 * @access  Admin only
 */
router.get('/export', authenticate, checkSubscription, authorize(['admin']), async (req, res) => {
  try {
    const schoolId = req.schoolId;

    // Fetch all related data in parallel
    // Fetch all related data sequentially to minimize concurrent database connections on limited tiers
    const school = await prisma.school.findUnique({ where: { id: schoolId } });
    const users = await prisma.user.findMany({ where: { schoolId } });
    const students = await prisma.student.findMany({ where: { schoolId } });
    const teachers = await prisma.teacher.findMany({ where: { schoolId } });
    const classes = await prisma.class.findMany({ where: { schoolId } });
    const subjects = await prisma.subject.findMany({ where: { schoolId } });
    const academicSessions = await prisma.academicSession.findMany({ where: { schoolId } });
    const terms = await prisma.term.findMany({ where: { schoolId } });
    const feeRecords = await prisma.feeRecord.findMany({ where: { schoolId } });
    const feePayments = await prisma.feePayment.findMany({ where: { schoolId } });
    const results = await prisma.result.findMany({ where: { schoolId } });
    const attendance = await prisma.attendanceRecord.findMany({ where: { schoolId } });
    const homework = await prisma.homework.findMany({ where: { schoolId } });
    const learningResources = await prisma.learningResource.findMany({ where: { schoolId } });
    const messages = await prisma.parentTeacherMessage.findMany({ where: { schoolId } });
    const notices = await prisma.notice.findMany({ where: { schoolId } });
    const newsEvents = await prisma.newsEvent.findMany({ where: { schoolId } });
    const gallery = await prisma.galleryImage.findMany({ where: { schoolId } });
    const cbtExams = await prisma.cBTExam.findMany({ where: { schoolId } });
    const alumni = await prisma.alumni.findMany({ where: { schoolId } });
    const auditLogs = await prisma.auditLog.findMany({ where: { schoolId }, take: 500 });

    const backupData = {
      exportDate: new Date().toISOString(),
      version: "1.0.0",
      school,
      data: {
        users,
        students,
        teachers,
        classes,
        subjects,
        academicSessions,
        terms,
        feeRecords,
        feePayments,
        results,
        attendance,
        homework,
        learningResources,
        messages,
        notices,
        newsEvents,
        gallery,
        cbtExams,
        alumni,
        auditLogs
      }
    };

    res.setHeader('Content-disposition', `attachment; filename=backup_${school.slug}_${Date.now()}.json`);
    res.setHeader('Content-type', 'application/json');
    res.send(JSON.stringify(backupData, null, 2));

    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'EXPORT_DATA_JSON',
      resource: 'BACKUP',
      details: { format: 'json' },
      ipAddress: req.ip
    });

  } catch (error) {
    console.error('Export error:', error);
    res.status(500).json({ error: 'Failed to generate data export' });
  }
});

/**
 * @route   GET /api/backup/export-assets
 * @desc    Zips and downloads all uploaded files (photos, etc) for the school
 * @access  Admin only
 */
router.get('/export-assets', authenticate, checkSubscription, authorize(['admin']), async (req, res) => {
  try {
    const school = await prisma.school.findUnique({ where: { id: req.schoolId } });
    const uploadDir = path.join(__dirname, '../uploads');

    // In a multi-tenant system with a shared uploads folder, we ideally prefix files with schoolSlug.
    // If not, we might need to filter files. For now, assuming school-specific subfolders if implemented,
    // or just zipping the whole relevant subset. 
    // CURRENT ARCHITECTURE check: are uploads partitioned?

    const archive = archiver('zip', { zlib: { level: 9 } });
    res.setHeader('Content-disposition', `attachment; filename=assets_${school.slug}_${Date.now()}.zip`);
    res.setHeader('Content-type', 'application/zip');

    archive.pipe(res);

    // If we have a standard naming convention like 'uploads/schoolSlug/...'
    const schoolUploadPath = path.join(uploadDir, school.slug);
    if (fs.existsSync(schoolUploadPath)) {
      archive.directory(schoolUploadPath, false);
    } else {
      // Fallback: If files are mixed, we'd need to pattern match.
      // For security in a real SaaS, we ONLY zip files belonging to this school.
      // Assuming for this MVP we might just zip common ones if they exist.
      archive.append("No specific school assets folder found.", { name: 'README.txt' });
    }

    archive.finalize();

    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'EXPORT_ASSETS_ZIP',
      resource: 'BACKUP',
      details: { format: 'zip' },
      ipAddress: req.ip
    });

  } catch (error) {
    console.error('Assets export error:', error);
    res.status(500).json({ error: 'Failed to generate assets export' });
  }
});

// SECURITY: SQLite download endpoint removed — exposes all tenant data

/**
 * @route   POST /api/backup/trigger
 * @desc    Manually trigger a cloud backup to S3
 * @access  Admin only
 */
router.post('/trigger', authenticate, checkSubscription, authorize(['admin']), async (req, res) => {
  try {
    const { performCloudBackup } = require('../services/BackupService');
    
    // Non-blocking trigger
    performCloudBackup();
    
    res.json({ message: 'Cloud backup triggered successfully. Check status in a few minutes.' });
    
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'TRIGGER_CLOUD_BACKUP',
      resource: 'BACKUP',
      details: { trigger: 'manual' },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Backup trigger error:', error);
    res.status(500).json({ error: 'Failed to trigger backup' });
  }
});

/**
 * @route   GET /api/backup/superadmin/export/:schoolId
 * @desc    Export ALL data for a specific school as a JSON file (Superadmin only)
 * @access  Superadmin only
 */
router.get('/superadmin/export/:schoolId', authenticate, authorize(['superadmin']), async (req, res) => {
  try {
    const schoolId = parseInt(req.params.schoolId, 10);
    if (Number.isNaN(schoolId)) return res.status(400).json({ error: 'Invalid school id' });

    const school = await prisma.school.findUnique({ where: { id: schoolId } });
    if (!school) return res.status(404).json({ error: 'School not found' });

    // Fetch all related data sequentially to minimize concurrent database connections
    // Login credentials (password hashes) are left out of this download
    const users = (await prisma.user.findMany({ where: { schoolId } })).map(({ passwordHash, ...rest }) => rest);
    const students = await prisma.student.findMany({ where: { schoolId } });
    const teachers = await prisma.teacher.findMany({ where: { schoolId } });
    const classes = await prisma.class.findMany({ where: { schoolId } });
    const subjects = await prisma.subject.findMany({ where: { schoolId } });
    const academicSessions = await prisma.academicSession.findMany({ where: { schoolId } });
    const terms = await prisma.term.findMany({ where: { schoolId } });
    const feeRecords = await prisma.feeRecord.findMany({ where: { schoolId } });
    const feePayments = await prisma.feePayment.findMany({ where: { schoolId } });
    const results = await prisma.result.findMany({ where: { schoolId } });
    const attendance = await prisma.attendanceRecord.findMany({ where: { schoolId } });
    const homework = await prisma.homework.findMany({ where: { schoolId } });
    const learningResources = await prisma.learningResource.findMany({ where: { schoolId } });
    const messages = await prisma.parentTeacherMessage.findMany({ where: { schoolId } });
    const notices = await prisma.notice.findMany({ where: { schoolId } });
    const newsEvents = await prisma.newsEvent.findMany({ where: { schoolId } });
    const gallery = await prisma.galleryImage.findMany({ where: { schoolId } });
    const cbtExams = await prisma.cBTExam.findMany({ where: { schoolId } });
    const alumni = await prisma.alumni.findMany({ where: { schoolId } });
    const auditLogs = await prisma.auditLog.findMany({ where: { schoolId }, take: 500 });

    // Payment keys stored on the school record are not part of a data export
    const { paystackSecretKey, flutterwaveSecretKey, ...schoolSafe } = school;

    const backupData = {
      exportDate: new Date().toISOString(),
      version: "1.0.0",
      school: schoolSafe,
      data: {
        users, students, teachers, classes, subjects, academicSessions, terms,
        feeRecords, feePayments, results, attendance, homework, learningResources,
        messages, notices, newsEvents, gallery, cbtExams, alumni, auditLogs
      }
    };

    res.setHeader('Content-disposition', `attachment; filename=backup_${school.slug}_${Date.now()}.json`);
    res.setHeader('Content-type', 'application/json');
    res.send(JSON.stringify(backupData, null, 2));

    logAction({
      schoolId: req.schoolId || req.user.schoolId || 1, // The superadmin's logged-in school scope
      userId: req.user.id,
      action: 'EXPORT_DATA_JSON_SUPERADMIN',
      resource: 'BACKUP',
      details: { format: 'json', targetSchoolId: schoolId },
      ipAddress: req.ip
    });

  } catch (error) {
    console.error('Superadmin Export error:', error);
    res.status(500).json({ error: 'Failed to generate data export' });
  }
});

module.exports = router;
