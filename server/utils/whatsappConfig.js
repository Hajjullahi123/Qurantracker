const prisma = require('../db');
const WhatsAppService = require('../services/WhatsAppService');

// First value that is really set ('NONE' is what the settings screen stores for "no key")
const pick = (...values) => values.find(v => v && v !== 'NONE');

/**
 * The settings a WhatsAppService needs, from a school's own keys with the platform's keys as the fallback.
 * Returns null when the provider's keys are incomplete. Pure: no database, no network.
 */
function buildWhatsAppConfig(school, globalSettings) {
  if (!school) return null;
  const g = globalSettings || {};
  const provider = school.whatsappProvider || g.whatsappProvider || 'twilio';

  if (provider === 'meta') {
    const config = {
      whatsappProvider: 'meta',
      metaAccessToken: pick(school.metaAccessToken, g.metaAccessToken),
      metaPhoneNumberId: pick(school.metaPhoneNumberId, g.metaPhoneNumberId)
    };
    return config.metaAccessToken && config.metaPhoneNumberId ? config : null;
  }

  const config = {
    whatsappProvider: 'twilio',
    twilioAccountSid: pick(school.twilioAccountSid, g.twilioAccountSid, process.env.TWILIO_ACCOUNT_SID),
    twilioAuthToken: pick(school.twilioAuthToken, g.twilioAuthToken, process.env.TWILIO_AUTH_TOKEN),
    whatsappPhoneNumber: pick(school.whatsappPhoneNumber, g.whatsappPhoneNumber, process.env.TWILIO_PHONE_NUMBER)
  };
  return config.twilioAccountSid && config.twilioAuthToken && config.whatsappPhoneNumber ? config : null;
}

/**
 * Gets a configured WhatsAppService instance for a school, 
 * falling back to global platform settings if school-specific keys are missing.
 * @param {number} schoolId - The ID of the school
 * @returns {Promise<WhatsAppService|null>} - The configured service or null if no keys found
 */
async function getWhatsAppHandler(schoolId) {
  try {
    // 1. Fetch School Settings
    const school = await prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        whatsappBotEnabled: true,
        whatsappProvider: true,
        whatsappPhoneNumber: true,
        twilioAccountSid: true,
        twilioAuthToken: true,
        metaAccessToken: true,
        metaPhoneNumberId: true,
        metaBusinessAccountId: true,
        metaVerifyToken: true
      }
    });

    if (!school) return null;

    // 2. Fetch Global Settings (Fallback)
    const globalSettings = await prisma.globalSettings.findFirst({
      select: {
        whatsappProvider: true,
        whatsappPhoneNumber: true,
        twilioAccountSid: true,
        twilioAuthToken: true,
        metaAccessToken: true,
        metaPhoneNumberId: true,
        metaBusinessAccountId: true,
        metaVerifyToken: true
      }
    });

    // 3. School keys first, then the platform's
    const config = buildWhatsAppConfig(school, globalSettings);
    if (!config) return null;

    // 4. Initialise the service with the settings object it expects
    return new WhatsAppService(config);
  } catch (error) {
    console.error('[WhatsAppConfig] Error initializing handler:', error);
    return null;
  }
}

module.exports = { getWhatsAppHandler, buildWhatsAppConfig };
