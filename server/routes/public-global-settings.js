const express = require('express');
const router = express.Router();
const prisma = require('../db');

// Only what the login page and the app-update notice need. Never send the whole settings row:
// it also holds payment, storage, messaging and AI keys.
const PUBLIC_FIELDS = {
  id: true, facebookUrl: true, instagramUrl: true, whatsappUrl: true, websiteUrl: true,
  contactPhone: true, contactEmail: true, latestAppVersion: true, apkDownloadUrl: true
};

router.get('/global-settings', async (req, res) => {
  try {
    const settings = await prisma.globalSettings.findFirst({ select: PUBLIC_FIELDS });
    res.json(settings || { id: 1 });
  } catch (error) {
    console.error('[GlobalSettings] Error fetching settings:', error.message);
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
});

module.exports = router;
module.exports.PUBLIC_FIELDS = PUBLIC_FIELDS;
