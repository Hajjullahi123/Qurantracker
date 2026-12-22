const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { logAction } = require('../utils/audit');
const multer = require('multer');
const path = require('path');

// Use memory storage for Base64 DB persistence (survives Render's ephemeral filesystem)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
  fileFilter: (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png/;
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);

    if (extname && mimetype) {
      return cb(null, true);
    } else {
      cb(new Error('Only image files (JPEG, JPG, PNG) are allowed'));
    }
  }
});

// Helper: convert buffer to data URI
function fileToBase64(file) {
  const base64 = file.buffer.toString('base64');
  return `data:${file.mimetype};base64,${base64}`;
}

// Upload a teacher photo (school admin, or the teacher themself). Used by the yearbook.
router.post('/:id/photo', authenticate, authorize(['admin', 'principal', 'superadmin', 'teacher', 'examination_officer']), (req, res, next) => {
  upload.single('photo')(req, res, (err) => {
    if (!err) return next();
    res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'The photo must be under 5MB' : 'Please choose a JPG or PNG photo' });
  });
}, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No photo provided' });
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid teacher' });

    const teacher = await prisma.teacher.findFirst({ where: { id, schoolId: req.schoolId } });
    if (!teacher) return res.status(404).json({ error: 'Teacher not found' });

    const isAdmin = ['admin', 'principal', 'superadmin'].includes(req.user.role);
    if (!isAdmin && teacher.userId !== req.user.id) {
      return res.status(403).json({ error: 'You can only change your own photo' });
    }

    const photoUrl = fileToBase64(req.file);
    await prisma.user.update({ where: { id: teacher.userId }, data: { photoUrl } });
    await prisma.teacher.update({ where: { id: teacher.id }, data: { photoUrl } });

    res.json({ message: 'Photo uploaded successfully', photoUrl });
    logAction({
      schoolId: req.schoolId, userId: req.user.id, action: 'UPDATE', resource: 'TEACHER_PHOTO',
      details: { teacherId: teacher.id }, ipAddress: req.ip
    });
  } catch (error) {
    console.error('Teacher photo error:', error);
    res.status(500).json({ error: 'Failed to upload photo' });
  }
});

// Get all teachers (Admin/Principal/Sub-Admin)
router.get('/', authenticate, authorize(['admin', 'sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin']), async (req, res) => {
  try {
    const where = { schoolId: req.schoolId };

    if (req.user.role === 'sub_admin') {
      if (req.allowedClassIds && req.allowedClassIds.length > 0) {
        where.user = {
          OR: [
            { classesAsTeacher: { some: { id: { in: req.allowedClassIds } } } },
            { teacherAssignments: { some: { classSubject: { classId: { in: req.allowedClassIds } } } } }
          ]
        };
      } else {
        where.id = -1;
      }
    }

    const teachers = await prisma.teacher.findMany({
      where,
      include: { user: true }
    });
    res.json(teachers);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch teachers' });
  }
});

// Update teacher profile
router.put('/profile', authenticate, authorize(['teacher', 'examination_officer', 'admin', 'principal']), upload.single('photo'), async (req, res) => {
  try {
    const userId = req.user.id;
    const { specialization, staffId, email, firstName, lastName } = req.body;

    // Update user basic info
    const userUpdateData = {
      email: email || undefined,
      firstName: firstName || undefined,
      lastName: lastName || undefined
    };

    // Remove undefined values
    Object.keys(userUpdateData).forEach(key =>
      userUpdateData[key] === undefined && delete userUpdateData[key]
    );

    // If photo uploaded, process here
    if (req.file) {
      const photoUrl = fileToBase64(req.file);
      userUpdateData.photoUrl = photoUrl;
    }

    const updatedUser = await prisma.user.update({
      where: {
        id: userId,
        schoolId: req.schoolId
      },
      data: userUpdateData
    });

    let updatedTeacher = null;
    // Check if user is a teacher (either by role or if they have a teacher profile)
    const existingTeacher = await prisma.teacher.findUnique({ where: { userId } });

    if (req.user.role === 'teacher' || existingTeacher) {
      // Update teacher specific info
      const teacherUpdateData = {
        specialization: specialization !== undefined ? specialization : undefined,
        staffId: staffId !== undefined ? staffId : undefined,
        publicPhone: req.body.publicPhone !== undefined ? req.body.publicPhone : undefined,
        publicEmail: req.body.publicEmail !== undefined ? req.body.publicEmail : undefined,
        publicWhatsapp: req.body.publicWhatsapp !== undefined ? req.body.publicWhatsapp : undefined
      };

      if (userUpdateData.photoUrl) {
        teacherUpdateData.photoUrl = userUpdateData.photoUrl;
      }

      // Remove undefined values
      Object.keys(teacherUpdateData).forEach(key =>
        teacherUpdateData[key] === undefined && delete teacherUpdateData[key]
      );

      // Use upsert instead of update to handle cases where teacher record might be missing
      updatedTeacher = await prisma.teacher.upsert({
        where: {
          userId: userId
        },
        update: teacherUpdateData,
        create: {
          ...teacherUpdateData,
          userId: userId,
          schoolId: req.schoolId,
          staffId: staffId || req.user.username // Fallback staffId
        }
      });
    }

    res.json({
      message: 'Profile updated successfully',
      user: updatedUser,
      teacher: updatedTeacher
    });

    // Log the update
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'UPDATE',
      resource: 'TEACHER_PROFILE',
      details: {
        teacherId: updatedTeacher ? updatedTeacher.id : 'N/A',
        updates: [...Object.keys(req.body), ...(req.file ? ['photo'] : [])],
        method: 'base64_database_storage'
      },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Error updating teacher profile:', error);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// NEW: Simple Base64 Signature Upload
router.post('/signature-base64', authenticate, authorize(['teacher', 'examination_officer', 'admin', 'principal']), async (req, res) => {
  console.log('===Base64 teacher signature upload received===');

  try {
    const { imageData } = req.body;

    if (!imageData) {
      return res.status(400).json({ error: 'No image data provided' });
    }

    // Update database with base64 data to the User model
    await prisma.user.update({
      where: { id: req.user.id },
      data: {
        signatureUrl: imageData
      }
    });

    res.json({ success: true, signatureUrl: imageData });

    // Log the action
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'UPDATE',
      resource: 'TEACHER_SIGNATURE',
      details: {
        method: 'base64_database_storage'
      },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Error uploading teacher signature:', error);
    res.status(500).json({ error: 'Failed to save signature: ' + error.message });
  }
});

// Admin upload photo for teacher
router.post('/:id/photo', authenticate, authorize(['admin', 'superadmin']), upload.single('photo'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No photo provided' });
    }

    const teacherId = parseInt(req.params.id);
    const photoUrl = fileToBase64(req.file);

    const updated = await prisma.teacher.update({
      where: { id: teacherId, schoolId: req.schoolId },
      data: { photoUrl },
      include: { user: true }
    });

    // Also sync to user model
    await prisma.user.update({
      where: { id: updated.userId },
      data: { photoUrl }
    });

    res.json({ message: 'Photo uploaded successfully', photoUrl });

    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'UPDATE',
      resource: 'TEACHER_PHOTO',
      details: { teacherId, method: 'admin_upload' },
      ipAddress: req.ip
    });
  } catch (error) {
    console.error('Teacher photo upload error:', error);
    res.status(500).json({ error: 'Failed to upload photo' });
  }
});

module.exports = router;
