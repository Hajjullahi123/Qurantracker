/**
 * The web address put into messages sent to parents (login link, report link).
 * It must never come straight from the request, or a message sent in the school's name could point anywhere.
 * An address is used only if it is the platform's own, one set in CLIENT_URL / FRONTEND_URL, or localhost.
 */
const BRAND = require('../config/brand');
const DEFAULT_ORIGIN = BRAND.PLATFORM_URL;

function originOf(value) {
  try {
    const u = new URL(String(value));
    return /^https?:$/.test(u.protocol) ? u.origin : null;
  } catch (e) {
    return null;
  }
}

function trustedOrigin(candidate) {
  const configured = [process.env.CLIENT_URL, process.env.FRONTEND_URL].map(originOf).filter(Boolean);
  const o = originOf(candidate);
  if (o) {
    const host = new URL(o).hostname;
    if (host === BRAND.PLATFORM_DOMAIN || host.endsWith('.' + BRAND.PLATFORM_DOMAIN) || host === 'localhost' || configured.includes(o)) {
      return o;
    }
  }
  return configured[0] || DEFAULT_ORIGIN;
}

module.exports = { trustedOrigin, DEFAULT_ORIGIN };
