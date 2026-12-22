const crypto = require('crypto');

// Words that would collide with app pages or API paths if used as a school address
const RESERVED_SLUGS = new Set([
  'login', 'logout', 'api', 'admin', 'superadmin', 'dashboard', 'hirzulamani', 'hirzul-amani', 'demo', 'alumni', 'assets',
  'uploads', 'public', 'static', 'register', 'signup', 'forgot-password', 'reset-password', 'verify',
  'school-home', 'portal', 'app', 'www', 'mail', 'support', 'help', 'ping', 'health', 'sw', 'manifest'
]);

// Keys, tokens and passwords that must never be shown in full or written to the activity log
const SECRET_FIELDS = [
  'platformPaystackKey', 'platformFlutterwaveKey', 'platformSecretKey',
  's3AccessKey', 's3SecretKey', 'geminiApiKey', 'groqApiKey',
  'twilioAccountSid', 'twilioAuthToken', 'metaAccessToken', 'metaVerifyToken'
];
const MASK = '••••';
const SECRET_NAME = /(key|secret|token|password|passwordhash|sid)$/i;

const normalizeSlug = (value) => String(value || '').trim().toLowerCase()
  .replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '');

// Returns an error message, or null when the slug is acceptable
const slugProblem = (slug) => {
  if (!slug || slug.length < 3) return 'The school address (slug) must be at least 3 letters or digits.';
  if (slug.length > 40) return 'The school address (slug) must be 40 characters or fewer.';
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return 'The school address (slug) may only use letters, digits and single dashes.';
  if (RESERVED_SLUGS.has(slug)) return `"${slug}" is reserved by the system. Please choose another address.`;
  return null;
};

const normalizeDomain = (value) => {
  const d = String(value || '').trim().toLowerCase()
    .replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  return d || null;
};

// 8 characters from an unambiguous alphabet, drawn with a cryptographically secure generator
const securePassword = (length = 8) => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < length; i++) out += chars.charAt(crypto.randomInt(chars.length));
  return out;
};

const maskSecret = (value) => {
  if (!value) return '';
  const s = String(value);
  return s.length > 4 ? `${MASK}${s.slice(-4)}` : MASK;
};

const isMasked = (value) => typeof value === 'string' && value.startsWith(MASK);

// Copy of a settings row that is safe to send to the browser
const maskSettings = (row) => {
  if (!row) return row;
  const out = { ...row };
  for (const f of SECRET_FIELDS) if (f in out) out[f] = maskSecret(out[f]);
  return out;
};

// Copy of any object with secret-looking values replaced, for the activity log
const scrub = (obj) => {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(scrub);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SECRET_FIELDS.includes(k) || SECRET_NAME.test(k)) out[k] = v ? '[hidden]' : v;
    else if (v && typeof v === 'object') out[k] = scrub(v);
    else out[k] = v;
  }
  return out;
};

module.exports = { RESERVED_SLUGS, SECRET_FIELDS, MASK, normalizeSlug, slugProblem, normalizeDomain, securePassword, maskSecret, isMasked, maskSettings, scrub };
