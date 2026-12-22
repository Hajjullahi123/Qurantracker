/**
 * Small, dependency-free helpers for the alumni routes.
 * Kept apart from the routes so they can be unit tested without a database.
 */
const crypto = require('crypto');

const LINK_FIELDS = ['linkedinUrl', 'twitterUrl', 'portfolioUrl'];

// Only plain web links. Anything else (javascript:, data:, file:, ...) is refused
// because these links are shown to visitors on the public alumni pages.
function cleanUrl(value) {
  if (typeof value !== 'string') return null;
  const t = value.trim();
  if (!t || t.length > 500 || !/^https?:\/\//i.test(t)) return null;
  try {
    const u = new URL(t);
    return u.protocol === 'http:' || u.protocol === 'https:' ? t : null;
  } catch (e) {
    return null;
  }
}

// Returns { values } with only the link fields that were sent, or { error }.
function normaliseLinks(body = {}) {
  const values = {};
  for (const key of LINK_FIELDS) {
    if (body[key] === undefined) continue;
    if (body[key] === null || String(body[key]).trim() === '') { values[key] = null; continue; }
    const c = cleanUrl(body[key]);
    if (!c) return { error: 'Links must start with http:// or https://' };
    values[key] = c;
  }
  return { values };
}

// Profile pictures: an uploaded image (data URI) or a web link.
function cleanImage(value) {
  if (typeof value !== 'string') return null;
  if (/^data:image\/(png|jpe?g|gif);base64,/i.test(value)) return value;
  return cleanUrl(value);
}

// Random password from a cryptographically secure source, without look-alike characters.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
function generatePassword(length = 10) {
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return out;
}

// What a visitor who is not school staff may see about an alumnus.
function publicProfile(a) {
  const user = a.student && a.student.user ? a.student.user : null;
  return {
    id: a.id,
    graduationYear: a.graduationYear,
    currentJob: a.currentJob || null,
    currentCompany: a.currentCompany || null,
    university: a.university || null,
    courseOfStudy: a.courseOfStudy || null,
    bio: a.bio || null,
    skills: a.skills || null,
    achievements: a.achievements || null,
    programType: a.programType || null,
    linkedinUrl: cleanUrl(a.linkedinUrl),
    twitterUrl: cleanUrl(a.twitterUrl),
    portfolioUrl: cleanUrl(a.portfolioUrl),
    // one copy of the photo only (the list used to send it twice)
    profilePicture: a.profilePicture || (user && user.photoUrl) || (a.student && a.student.photoUrl) || null,
    student: { user: { firstName: user ? user.firstName : null, lastName: user ? user.lastName : null } }
  };
}

module.exports = { cleanUrl, normaliseLinks, cleanImage, generatePassword, publicProfile, LINK_FIELDS };
