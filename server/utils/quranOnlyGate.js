// "Qur'an-only" schools: the platform owner switches a school to a reduced app. Besides hiding menus in the client,
// the server refuses every API area outside this list, so a typed link or a script cannot reach fees, results and so on.
const prisma = require('../db');
const BRAND = require('../config/brand');

// First path segment after /api/. Setup tools stay (people, classes, terms, notices, branding); everything else is blocked.
const ALLOWED = new Set([
  'auth', 'quran-tracker', 'users', 'students', 'classes', 'parents', 'teachers', 'teacher-assignments',
  'subjects', 'class-subjects', 'sections', 'terms', 'academic-sessions', 'notices', 'settings', 'upload',
  'bulk-upload', 'school-setup', 'push', 'license', 'system', 'platform-billing', 'public', 'public-school',
  'public-global-settings', 'public-inquiry', 'public-superadmin', 'payments', 'custom-pages', 'messages'
]);

const TTL = 60 * 1000;
const cache = new Map();

const isAllowedPath = originalUrl => {
  const path = String(originalUrl || '').split('?')[0];
  if (!path.startsWith('/api/')) return true; // not an API call: nothing to gate
  return ALLOWED.has(path.slice(5).split('/')[0]);
};

async function schoolIsQuranOnly(schoolId) {
  if (BRAND.QURAN_ONLY) return true; // this product is Qur'an-only for every school
  const hit = cache.get(schoolId);
  if (hit && hit.exp > Date.now()) return hit.v;
  const row = await prisma.school.findUnique({ where: { id: schoolId }, select: { quranOnly: true } });
  const v = !!(row && row.quranOnly);
  cache.set(schoolId, { v, exp: Date.now() + TTL });
  return v;
}

// true when this request must be refused
async function blocks(req) {
  if (!req.schoolId || !req.user || req.user.role === 'superadmin') return false;
  if (isAllowedPath(req.originalUrl)) return false;
  return schoolIsQuranOnly(req.schoolId);
}

const clearCache = schoolId => { if (schoolId === undefined) cache.clear(); else cache.delete(schoolId); };

const REFUSAL = { error: "This part of the system is not available for a Qur'an-only school.", quranOnly: true };

module.exports = { blocks, isAllowedPath, clearCache, REFUSAL, ALLOWED };
