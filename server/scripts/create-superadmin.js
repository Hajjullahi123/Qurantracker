// Creates (or resets) the platform owner account for this deployment.
// The username and password come from the environment so they are never written in a file or a command history:
//   SUPERADMIN_USERNAME=owner SUPERADMIN_PASSWORD='<a long passphrase>' npm run create-superadmin --prefix server
// The account must change its password at first sign-in.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const bcrypt = require('bcryptjs');
const prisma = require('../db');

const username = String(process.env.SUPERADMIN_USERNAME || '').trim();
const password = String(process.env.SUPERADMIN_PASSWORD || '');
const email = String(process.env.SUPERADMIN_EMAIL || '').trim() || null;

function problem() {
  if (!/^[A-Za-z0-9._-]{4,40}$/.test(username)) return 'SUPERADMIN_USERNAME must be 4 to 40 letters, digits, dots, dashes or underscores.';
  if (password.length < 12) return 'SUPERADMIN_PASSWORD must be at least 12 characters.';
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) return 'SUPERADMIN_PASSWORD needs a lower-case letter, an upper-case letter and a digit.';
  if (password.toLowerCase().includes(username.toLowerCase())) return 'SUPERADMIN_PASSWORD must not contain the username.';
  return null;
}

(async () => {
  const bad = problem();
  if (bad) { console.error('Not created: ' + bad); process.exit(1); }
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const existing = await prisma.user.findFirst({ where: { role: 'superadmin', username } });
    if (existing) {
      await prisma.user.update({ where: { id: existing.id }, data: { passwordHash, schoolId: null, isActive: true, mustChangePassword: true } });
      console.log(`Superadmin "${username}" already existed. Password reset; it must be changed at next sign-in.`);
    } else {
      await prisma.user.create({
        data: { schoolId: null, username, passwordHash, email, role: 'superadmin', firstName: 'Platform', lastName: 'Owner', isActive: true, mustChangePassword: true }
      });
      console.log(`Superadmin "${username}" created. It must change its password at first sign-in.`);
    }
  } catch (e) {
    console.error('Failed: ' + e.message);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
})();
