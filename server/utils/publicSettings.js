// Removes credentials from a school settings object before it leaves the server.
// Pattern based, so a new "...Secret"/"...ApiKey" column is hidden by default.
const SECRET = /(secret|password|apikey|accesstoken|authtoken|verifytoken|licensekey|invigilatortoken|accountsid|phonenumberid|smsusername)/i;
const SAFE = ['requireExamInvigilatorToken', 'mustChangePassword'];

const stripSecrets = settings => Object.fromEntries(
  Object.entries(settings).filter(([key]) => SAFE.includes(key) || !SECRET.test(key))
);

// Only this school's admin/principal (or a superadmin) may receive the keys
const mayManageSettings = (user, schoolId) =>
  user?.role === 'superadmin' ||
  (['admin', 'principal'].includes(user?.role) && Number(user.schoolId) === Number(schoolId));

module.exports = { stripSecrets, mayManageSettings };
