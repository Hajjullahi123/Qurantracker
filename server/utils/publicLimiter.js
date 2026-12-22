const rateLimit = require('express-rate-limit');

// For public verification pages: enough for a real person checking documents, too slow for counting through numbers
const publicVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  message: { verified: false, error: 'Too many verification attempts. Please try again in a few minutes.' },
  standardHeaders: true,
  legacyHeaders: false
});

module.exports = { publicVerifyLimiter };
