const express = require('express');
const router = express.Router();
const prisma = require('../db');

// The old one-off "emergency-db-fix" route was removed: it was guarded only by a word written in the code
// and could be reached by any logged-in user.

const { authenticate, authorize } = require('../middleware/auth');
const { performFullBackup } = require('../services/backupService');

/**
 * @route   POST /api/system/backup
 * @desc    Triggers a manual database backup to S3
 * @access  SuperAdmin Only
 */
router.post('/backup', authenticate, authorize(['superadmin']), async (req, res) => {
  try {
    await performFullBackup();
    res.json({ message: 'Backup process initiated successfully' });
  } catch (error) {
    console.error('Manual backup error:', error);
    res.status(500).json({ error: 'Manual backup failed' });
  }
});

module.exports = router;
