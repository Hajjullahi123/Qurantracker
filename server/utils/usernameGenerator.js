const prisma = require('../db');

/**
 * Generates a unique alumni username in the format:
 * SCHOOL_CODE/FIRST_3_LETTERS_FIRSTNAME + FIRST_LETTER_LASTNAME/GRADUATION_YEAR
 * Example: AAM/ABDL/2026
 * 
 * @param {number} schoolId 
 * @param {string} schoolCode - e.g. "AAM"
 * @param {string} firstName - e.g. "Abdullahi"
 * @param {string} lastName - e.g. "Lawal"
 * @param {number|string} graduationYear - e.g. 2026
 * @returns {Promise<string>} Unique username
 */
async function generateAlumniUsername(schoolId, schoolCode, firstName, lastName, graduationYear) {
  const f = firstName.substring(0, 3).toUpperCase();
  const l = lastName.substring(0, 1).toUpperCase();
  const namePart = `${f}${l}`;

  // Ensure basic sanitation (remove spaces/special chars if any remain)
  const code = schoolCode.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();

  let baseId = `${code}/${namePart}/${graduationYear}`;
  let uniqueId = baseId;
  let counter = 1;

  // Keep checking until we find a unique username in BOTH the user table
  // AND the alumni table (which has @@unique([schoolId, alumniId])).
  // Without checking alumni, two students with similar names would generate
  // the same alumniId, causing a unique constraint violation on upsert.
  while (true) {
    const [existingUser, existingAlumni] = await Promise.all([
      prisma.user.findFirst({
        where: {
          schoolId: parseInt(schoolId),
          username: uniqueId
        }
      }),
      prisma.alumni.findFirst({
        where: {
          schoolId: parseInt(schoolId),
          alumniId: uniqueId
        }
      })
    ]);

    if (!existingUser && !existingAlumni) {
      break;
    }

    // If exists in either table, append counter: AAM/ABDL/2026/1
    uniqueId = `${baseId}/${counter}`;
    counter++;
  }

  return uniqueId;
}

/**
 * Generates a unique admin username in the format:
 * admin-SCHOOL_CODE-YEAR-RANDOM4
 * Example: admin-aam-2025-8274
 */
async function generateAdminUsername(schoolId, schoolCode, registrationYear) {
  const code = schoolCode.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const year = registrationYear || new Date().getFullYear();
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);

  let baseId = `admin-${code}-${year}-${randomSuffix}`;
  let uniqueId = baseId;
  let counter = 1;

  while (true) {
    const existing = await prisma.user.findFirst({
      where: {
        schoolId: parseInt(schoolId),
        username: uniqueId
      }
    });

    if (!existing) break;

    uniqueId = `${baseId}-${counter}`;
    counter++;
  }

  return uniqueId;
}

/**
 * Generates two random uppercase letters
 */
function generateRandomSuffix() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let result = '';
  for (let i = 0; i < 2; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

/**
 * Generates a unique teacher username in the format:
 * SCHOOL_CODE/TEACHER_INITIALS/STA/SERIAL + RANDOM_2_LETTERS
 * Example: AAM/AL/STA/001AG
 */
async function generateTeacherUsername(schoolId, schoolCode, firstName, lastName) {
  const sCode = schoolCode.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const tInitials = (firstName[0] + lastName[0]).toUpperCase();

  // Find the next serial number for this pattern
  const teachersCount = await prisma.teacher.count({
    where: { schoolId: parseInt(schoolId) }
  });

  const serial = String(teachersCount + 1).padStart(3, '0');
  const randomSuffix = generateRandomSuffix();
  let baseId = `${sCode}/${tInitials}/STA/${serial}${randomSuffix}`;
  let uniqueId = baseId;
  let counter = 1;

  while (true) {
    const existing = await prisma.user.findFirst({
      where: {
        schoolId: parseInt(schoolId),
        username: uniqueId
      }
    });

    if (!existing) break;

    uniqueId = `${baseId}/${counter}`;
    counter++;
  }

  return uniqueId;
}

/**
 * Generates a unique student username/admission number in the format:
 * SCHOOL_CODE/STUDENT_INITIALS/STU/SERIAL + RANDOM_2_LETTERS
 * Example: AAM/JD/STU/050TR
 */
async function generateStudentUsername(schoolId, schoolCode, firstName, lastName) {
  const sCode = schoolCode.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const initials = ((firstName[0] || '') + (lastName[0] || '')).toUpperCase();

  // Find the next serial number for this pattern across the WHOLE school
  const studentCount = await prisma.student.count({
    where: { schoolId: parseInt(schoolId) }
  });

  const serial = String(studentCount + 1).padStart(3, '0');
  const randomSuffix = generateRandomSuffix();
  let baseId = `${sCode}/${initials}/STU/${serial}${randomSuffix}`;
  let uniqueId = baseId;
  let counter = 1;

  while (true) {
    const existing = await prisma.user.findFirst({
      where: {
        schoolId: parseInt(schoolId),
        username: uniqueId.toLowerCase()
      }
    });

    if (!existing) {
      const existingStudent = await prisma.student.findFirst({
        where: {
          schoolId: parseInt(schoolId),
          admissionNumber: uniqueId
        }
      });
      if (!existingStudent) break;
    }

    uniqueId = `${baseId}-${counter}`;
    counter++;
  }

  return uniqueId;
}

/**
 * Generates a unique parent username in the format:
 * SCHOOL_CODE/PAR/YEAR/SERIAL + RANDOM_2_LETTERS
 * Example: AAM/PAR/2026/001AG
 */
async function generateParentUsername(schoolId, schoolCode) {
  const sCode = (schoolCode || 'SCH').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  
  const parentCount = await prisma.parent.count({
    where: { schoolId: parseInt(schoolId) }
  });

  const serial = String(parentCount + 1).padStart(3, '0');
  const randomSuffix = generateRandomSuffix();
  const year = new Date().getFullYear();
  let baseId = `${sCode}/PAR/${year}/${serial}${randomSuffix}`;
  let uniqueId = baseId;
  let counter = 1;

  while (true) {
    const existing = await prisma.user.findFirst({
      where: {
        schoolId: parseInt(schoolId),
        username: uniqueId
      }
    });

    if (!existing) break;

    uniqueId = `${baseId}-${counter}`;
    counter++;
  }

  return uniqueId;
}

/**
 * Generates an auto-assigned email when none is provided
 * Format: userinitials.schoolnamefirstword.fourrandomnumbers@<placeholder domain>
 */
function generateAutoEmail(firstName, lastName, schoolName) {
  const f = (firstName && firstName[0]) ? firstName[0].toLowerCase() : '';
  const l = (lastName && lastName[0]) ? lastName[0].toLowerCase() : '';
  const initials = f + l || 'x';
  
  const schoolFirstWord = schoolName ? schoolName.split(' ')[0].replace(/[^a-zA-Z0-9]/g, '').toLowerCase() : 'school';
  const randomNumbers = Math.floor(1000 + Math.random() * 9000);
  
  return `${initials}.${schoolFirstWord}.${randomNumbers}@${require('../config/brand').PLACEHOLDER_EMAIL_DOMAIN}`;
}

module.exports = {
  generateAlumniUsername,
  generateAdminUsername,
  generateTeacherUsername,
  generateStudentUsername,
  generateParentUsername,
  generateAutoEmail
};
