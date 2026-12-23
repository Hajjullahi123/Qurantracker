const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const prisma = require('../db');
const { JWT_SECRET, authenticate, authorize } = require('../middleware/auth');
const { logAction } = require('../utils/audit');
const { validate } = require('../middleware/validate');
const { loginSchema, identifySchema, changePasswordSchema, resetPasswordSchema, forgotPasswordSchema } = require('../schemas/authSchema');
const rateLimit = require('express-rate-limit');
const loginGuard = require('../utils/loginGuard');
const PASSWORD_COST = 12; // bcrypt cost for every new or upgraded password hash

// Helper to construct the unified, rich user object returned during login & /me sessions
const getFullUserPayload = async (userId, schoolId, role) => {
  try {
    // Build a minimal select to avoid loading heavy JSON columns (gradingSystem etc.)
    const schoolSelect = {
      id: true, slug: true, name: true, logoUrl: true,
      motto: true, isActivated: true, packageType: true
    };

    // Role-specific includes — only what's actually needed
    let include = { school: { select: schoolSelect } };
    if (role === 'teacher' || role === 'principal') {
      include.teacher = { select: { id: true, staffId: true, specialization: true, photoUrl: true } };
      include.classesAsTeacher = { select: { id: true, name: true, arm: true } };
    } else if (role === 'student') {
      include.student = {
        select: {
          id: true, admissionNumber: true, photoUrl: true, classId: true,
          classModel: { 
            select: { 
              id: true, name: true, arm: true,
              classTeacher: {
                select: {
                  firstName: true,
                  lastName: true,
                  signatureUrl: true
                }
              }
            } 
          }
        }
      };
    } else if (role === 'parent') {
      include.Parent = {
        select: {
          id: true,
          phone: true,
          address: true,
          parentChildren: {
            select: {
              id: true,
              name: true,
              admissionNumber: true,
              photoUrl: true,
              user: { select: { firstName: true, lastName: true, photoUrl: true } },
              classModel: {
                select: {
                  id: true,
                  name: true,
                  arm: true,
                  classTeacher: {
                    select: {
                      firstName: true,
                      lastName: true,
                      phone: true,
                      photoUrl: true,
                      username: true,
                      teacher: {
                        select: {
                          publicPhone: true,
                          publicEmail: true,
                          publicWhatsapp: true
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      };
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true, username: true, role: true, schoolId: true,
        firstName: true, lastName: true, email: true,
        signatureUrl: true, mustChangePassword: true, photoUrl: true,
        permissions: true,
        departmentAsHead: { select: { id: true, name: true } },
        ...include
      }
    });

    if (!user) return null;

    // Perform essential lookups in parallel
    const [unreadCount, formMasterClass, legacyQuranAccess, unassignedClasses, schoolModuleRow] = await Promise.all([
      // Unread message count
      prisma.parentTeacherMessage.count({
        where: { receiverId: userId, isRead: false, schoolId: schoolId || undefined }
      }).catch(() => 0),
      // Form Master check
      ['teacher', 'principal'].includes(role) ? prisma.class.findFirst({
        where: { classTeacherId: userId, schoolId: schoolId || undefined },
        select: { id: true, name: true }
      }).catch(() => null) : null,
      // Quran access check
      (async () => {
        try {
          if (role === 'admin' || role === 'principal' || role === 'superadmin') return true;
          
          const studentClassId = user?.student?.classId || user?.student?.classModel?.id;
          
          if (role === 'teacher') {
            if (user.departmentAsHead) {
              const deptName = user.departmentAsHead.name.toLowerCase();
              if (deptName.includes('quran') || deptName.includes("qur'an")) {
                return true;
              }
            }

            const quranAssignment = await prisma.teacherAssignment.findFirst({
              where: {
                teacherId: userId,
                schoolId: schoolId || undefined,
                classSubject: {
                  subject: {
                    OR: [
                      { name: { contains: 'quran', mode: 'insensitive' } },
                      { name: { contains: "qur'an", mode: 'insensitive' } }
                    ]
                  }
                }
              },
              select: { id: true }
            }).catch(() => null);
            
            return !!quranAssignment;
          }
          
          if (role === 'student' && studentClassId) {
            const quranSubject = await prisma.classSubject.findFirst({
              where: {
                classId: studentClassId,
                schoolId: schoolId || undefined,
                subject: {
                  name: { contains: 'quran', mode: 'insensitive' }
                }
              },
              select: { id: true }
            }).catch(() => null);

            if (!quranSubject && studentClassId) {
               const quranAltSubject = await prisma.classSubject.findFirst({
                  where: {
                    classId: studentClassId,
                    schoolId: schoolId || undefined,
                    subject: {
                      name: { contains: "qur'an", mode: 'insensitive' }
                    }
                  },
                  select: { id: true }
               }).catch(() => null);
               return !!quranAltSubject;
            }
            return !!quranSubject;
          }
        } catch (e) {
          console.warn('[Auth] Quran access check failed:', e);
        }
        return false;
      })(),
      // Unassigned classes for examination officer
      role === 'examination_officer' ? prisma.class.findMany({
        where: {
          schoolId: schoolId || undefined,
          isActive: true,
          classTeacherId: null
        },
        select: { id: true, name: true, arm: true },
        orderBy: [{ name: 'asc' }, { arm: 'asc' }]
      }).catch(() => []) : null,
      // School-level Qur'an module switch (null = legacy behaviour, true = on, false = off)
      schoolId ? prisma.school.findUnique({ where: { id: schoolId }, select: { quranModule: true, quranOnly: true } }).catch(() => null) : null
    ]);

    // Qur'an module switch. null keeps the old behaviour (access guessed from subject/department names);
    // true opens it to the whole school; false hides it from everyone except the platform superadmin.
    const quranOnly = require('../config/brand').QURAN_ONLY || !!(schoolModuleRow && schoolModuleRow.quranOnly);
    // A Qur'an-only school always has the module on for everyone
    const quranModule = quranOnly ? true : (schoolModuleRow ? (schoolModuleRow.quranModule ?? null) : null);
    let quranAccess = legacyQuranAccess;
    if (quranModule === false && role !== 'superadmin') {
      quranAccess = false;
    } else if (quranModule === true) {
      quranAccess = ['admin', 'principal', 'sub_admin', 'superadmin', 'student', 'parent'].includes(role)
        || !!legacyQuranAccess || !!formMasterClass;
    }

    const parentProfile = user.Parent ? {
      id: user.Parent.id,
      phone: user.Parent.phone,
      address: user.Parent.address,
      students: (user.Parent.parentChildren || []).map(s => ({
        ...s,
        displayName: s.user ? `${s.user.firstName || ''} ${s.user.lastName || ''}`.trim() : (s.name || s.admissionNumber)
      }))
    } : null;

    return {
      id: user.id,
      username: user.username,
      role: user.role,
      schoolId: user.schoolId,
      schoolSlug: user.school?.slug,
      schoolLogo: user.school?.logoUrl,
      schoolName: user.school?.name,
      schoolMotto: user.school?.motto,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      signatureUrl: user.signatureUrl,
      mustChangePassword: user.mustChangePassword,
      teacher: user.teacher,
      student: user.student,
      parent: parentProfile,
      classesAsTeacher: user.classesAsTeacher,
      photoUrl: user.photoUrl,
      unreadMessageCount: unreadCount,
      isFormMaster: !!formMasterClass || (role === 'examination_officer' && unassignedClasses && unassignedClasses.length > 0),
      formMasterClass: formMasterClass || (unassignedClasses && unassignedClasses.length > 0 ? unassignedClasses[0] : null),
      unassignedClasses: unassignedClasses || [],
      hasQuranAccess: quranAccess,
      quranModule: quranModule,
      quranOnly: quranOnly && role !== 'superadmin',
      departmentAsHead: user.departmentAsHead,
      permissions: user.permissions || []
    };
  } catch (err) {
    console.error('[Auth] Failed to generate full user payload, returning fallback:', err);
    // Return basic user info so user can still log in even if complex joins fail
    const fallbackUser = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true, username: true, role: true, schoolId: true,
        firstName: true, lastName: true, email: true,
        signatureUrl: true, mustChangePassword: true, photoUrl: true,
        school: { select: { slug: true, name: true, logoUrl: true } }
      }
    }).catch(() => null);

    if (!fallbackUser) return null;

    return {
      id: fallbackUser.id,
      username: fallbackUser.username,
      role: fallbackUser.role,
      schoolId: fallbackUser.schoolId,
      schoolSlug: fallbackUser.school?.slug,
      schoolLogo: fallbackUser.school?.logoUrl,
      schoolName: fallbackUser.school?.name,
      firstName: fallbackUser.firstName,
      lastName: fallbackUser.lastName,
      email: fallbackUser.email,
      signatureUrl: fallbackUser.signatureUrl,
      mustChangePassword: fallbackUser.mustChangePassword,
      photoUrl: fallbackUser.photoUrl,
      unreadMessageCount: 0,
      isFormMaster: false,
      formMasterClass: null,
      unassignedClasses: [],
      hasQuranAccess: false,
      permissions: []
    };
  }
};// Helper to construct normalized identifier variations (slash vs dash, spaces, leading zeros, 2-digit/4-digit years, and sub-segments)
const getIdentifierVariants = (rawIdentifier) => {
  if (!rawIdentifier || typeof rawIdentifier !== 'string') return [];
  const trimmed = rawIdentifier.trim();
  const noSpace = trimmed.replace(/\s+/g, '');

  const variants = [
    trimmed,
    noSpace,
    noSpace.replace(/[\/\\⁄_.]/g, '-'),
    noSpace.replace(/[\-\\⁄_.]/g, '/'),
    noSpace.replace(/[\/\\⁄\-.]/g, '_'),
    noSpace.replace(/[\/\\⁄\-_]/g, '.')
  ];

  // 4-digit to 2-digit year (e.g. 2026 -> 26, 2025 -> 25)
  const year4Match = noSpace.match(/^(.*?)20(\d\d)(.*?)$/);
  if (year4Match) {
    const y2Str = year4Match[1] + year4Match[2] + year4Match[3];
    variants.push(y2Str);
    variants.push(y2Str.replace(/[\/\\⁄_.]/g, '-'));
    variants.push(y2Str.replace(/[\-\\⁄_.]/g, '/'));
  }

  // 2-digit to 4-digit year (e.g. /26/ -> /2026/)
  const year2Match = noSpace.match(/^(.*?)[/\-._](\d\d)[/\-._](\d+)$/);
  if (year2Match && parseInt(year2Match[2], 10) >= 20 && parseInt(year2Match[2], 10) <= 35) {
    const y4Str = `${year2Match[1]}/20${year2Match[2]}/${year2Match[3]}`;
    variants.push(y4Str);
    variants.push(y4Str.replace(/\//g, '-'));
  }

  // Split into segments by separators (/ \ ⁄ - . _) to find sub-component variations
  const segments = noSpace.split(/[\/\\⁄\-_.]+/).filter(Boolean);
  if (segments.length > 1) {
    const firstPart = segments[0];
    const lastPart = segments[segments.length - 1];

    // Combination of first + last (e.g. DQA/001, DQA-001, DQA001)
    variants.push(`${firstPart}/${lastPart}`);
    variants.push(`${firstPart}-${lastPart}`);
    variants.push(`${firstPart}${lastPart}`);

    for (let i = 1; i < segments.length; i++) {
      const subSegments = segments.slice(i);
      const subStr = subSegments.join('');
      if (subStr.length >= 2) {
        variants.push(subSegments.join('/'));
        variants.push(subSegments.join('-'));
      }
    }
  }

  // Handle leading zero mismatches (e.g. /001 vs /1 vs /01)
  const match = noSpace.match(/^(.*?)[/\-._]?(\d+)$/);
  if (match) {
    const prefix = match[1];
    const numStr = match[2];
    const num = parseInt(numStr, 10);
    if (!isNaN(num)) {
      variants.push(`${prefix}/${num}`);
      variants.push(`${prefix}-${num}`);
      variants.push(`${prefix}/${String(num).padStart(2, '0')}`);
      variants.push(`${prefix}-${String(num).padStart(2, '0')}`);
      variants.push(`${prefix}/${String(num).padStart(3, '0')}`);
      variants.push(`${prefix}-${String(num).padStart(3, '0')}`);
      variants.push(`${prefix}${num}`);
      variants.push(`${prefix}${String(num).padStart(3, '0')}`);
      if (prefix.includes('/')) {
        variants.push(`${prefix.replace(/\//g, '-')}/${String(num).padStart(3, '0')}`);
        variants.push(`${prefix.replace(/\//g, '-')}-${String(num).padStart(3, '0')}`);
      }
    }
  }

  return Array.from(new Set(variants)).filter(Boolean);
};

// Helper to generate phone number variations (+234 vs 0 vs digits only)
const getPhoneVariants = (rawPhone) => {
  if (!rawPhone || typeof rawPhone !== 'string') return [];
  const digits = rawPhone.replace(/\D/g, '');
  if (!digits || digits.length < 6) return [];

  const variants = [digits, rawPhone.trim()];
  if (digits.startsWith('234') && digits.length === 13) {
    const local = '0' + digits.slice(3);
    variants.push(local);
    variants.push(digits.slice(3));
  } else if (digits.startsWith('0') && digits.length === 11) {
    const intl = '234' + digits.slice(1);
    variants.push(intl);
    variants.push(digits.slice(1));
  } else if (digits.length === 10) {
    variants.push('0' + digits);
    variants.push('234' + digits);
  }
  return Array.from(new Set(variants)).filter(Boolean);
};

// Identify school based on username/email/admissionNumber/staffId/rollNo/phone/name
router.post('/identify', validate(identifySchema), async (req, res) => {
  try {
    const { identifier, schoolSlug } = req.body;

    const searchId = identifier.trim();
    const idVariants = getIdentifierVariants(searchId);
    const phoneVariants = getPhoneVariants(searchId);

    if (idVariants.length === 0) {
      return res.status(400).json({ error: 'Valid identifier is required' });
    }

    // Superadmin fast-path (no schoolSlug needed, regardless of schoolId in DB)
    try {
      const superadmin = await prisma.user.findFirst({
        where: {
          role: 'superadmin',
          OR: [
            ...idVariants.map(id => ({ username: { equals: id, mode: 'insensitive' } })),
            ...idVariants.map(id => ({ email: { equals: id, mode: 'insensitive' } }))
          ]
        },
        select: { role: true }
      });
      if (superadmin) {
        return res.json({ schools: [], count: 0, globalAccess: true, message: 'Global admin detected' });
      }
    } catch (e) {
      console.warn('[Identify] Superadmin check error:', e.message);
    }

    // 1. PERFORM STRICT EXACT MATCH LOOKUP FIRST
    const userSelect = { 
      schoolId: true,
      role: true,
      school: { 
        select: { id: true, name: true, slug: true, logoUrl: true } 
      } 
    };

    const studentSelect = {
      schoolId: true,
      school: {
        select: { id: true, name: true, slug: true, logoUrl: true }
      }
    };

    // First attempt: Strict exact credential matching
    const [exactUserMatches, exactStudentMatches, exactTeacherMatches] = await Promise.all([
      prisma.user.findMany({
        where: { 
          OR: [
            ...idVariants.map(id => ({ username: { equals: id, mode: 'insensitive' } })),
            ...idVariants.map(id => ({ email: { equals: id, mode: 'insensitive' } })),
            ...phoneVariants.map(p => ({ phone: { contains: p } }))
          ] 
        },
        select: userSelect
      }).catch(err => []),
      prisma.student.findMany({
        where: { 
          OR: [
            ...idVariants.map(id => ({ admissionNumber: { equals: id, mode: 'insensitive' } })),
            ...idVariants.map(id => ({ parentEmail: { equals: id, mode: 'insensitive' } })),
            ...phoneVariants.map(p => ({ parentPhone: { contains: p } })),
            ...phoneVariants.map(p => ({ parentGuardianPhone: { contains: p } }))
          ]
        },
        select: studentSelect
      }).catch(err => []),
      prisma.teacher.findMany({
        where: { 
          OR: [
            ...idVariants.map(id => ({ staffId: { equals: id, mode: 'insensitive' } })),
            ...idVariants.map(id => ({ publicEmail: { equals: id, mode: 'insensitive' } })),
            ...phoneVariants.map(p => ({ publicPhone: { contains: p } }))
          ]
        },
        select: {
          schoolId: true,
          school: { select: { id: true, name: true, slug: true, logoUrl: true } }
        }
      }).catch(err => [])
    ]);

    let globalUserMatches = exactUserMatches;
    let studentMatches = exactStudentMatches;
    let teacherMatches = exactTeacherMatches;
    let rollNoMatches = [];

    // Check rollNo exact match if columns exist
    try {
      rollNoMatches = await prisma.student.findMany({
        where: { 
          OR: [
            ...idVariants.map(id => ({ rollNo: { equals: id, mode: 'insensitive' } }))
          ]
        },
        select: studentSelect
      });
    } catch (e) {}

    const hasExactMatches = (globalUserMatches.length + studentMatches.length + teacherMatches.length + rollNoMatches.length) > 0;

    // 2. FALLBACK TO FUZZY / PARTIAL / PHONE SEARCH ONLY IF NO EXACT MATCHES
    if (!hasExactMatches) {
      const [fuzzyUserMatches, fuzzyStudentMatches, fuzzyTeacherMatches] = await Promise.all([
        prisma.user.findMany({
          where: { 
            OR: [
              ...idVariants.filter(id => id.length >= 3).map(id => ({ username: { startsWith: id, mode: 'insensitive' } })),
              ...phoneVariants.map(p => ({ phone: { contains: p } })),
              ...phoneVariants.map(p => ({ Parent: { phone: { contains: p } } })),
              ...(searchId.length >= 3 ? [
                { firstName: { contains: searchId, mode: 'insensitive' } },
                { lastName: { contains: searchId, mode: 'insensitive' } }
              ] : [])
            ] 
          },
          select: userSelect
        }).catch(err => []),
        prisma.student.findMany({
          where: { 
            OR: [
              ...idVariants.filter(id => id.length >= 3).map(id => ({ admissionNumber: { startsWith: id, mode: 'insensitive' } })),
              ...idVariants.filter(id => id.length >= 3).map(id => ({ admissionNumber: { endsWith: id, mode: 'insensitive' } })),
              ...idVariants.filter(id => id.length >= 4).map(id => ({ admissionNumber: { contains: id, mode: 'insensitive' } })),
              ...phoneVariants.map(p => ({ parentPhone: { contains: p } })),
              ...phoneVariants.map(p => ({ parentGuardianPhone: { contains: p } })),
              ...(searchId.length >= 3 ? [
                { name: { contains: searchId, mode: 'insensitive' } },
                { parentEmail: { equals: searchId, mode: 'insensitive' } }
              ] : [])
            ]
          },
          select: studentSelect
        }).catch(err => []),
        prisma.teacher.findMany({
          where: { 
            OR: [
              ...idVariants.filter(id => id.length >= 3).map(id => ({ staffId: { startsWith: id, mode: 'insensitive' } })),
              ...idVariants.filter(id => id.length >= 4).map(id => ({ staffId: { contains: id, mode: 'insensitive' } })),
              ...phoneVariants.map(p => ({ publicPhone: { contains: p } }))
            ]
          },
          select: {
            schoolId: true,
            school: { select: { id: true, name: true, slug: true, logoUrl: true } }
          }
        }).catch(err => [])
      ]);

      globalUserMatches = fuzzyUserMatches;
      studentMatches = fuzzyStudentMatches;
      teacherMatches = fuzzyTeacherMatches;

      try {
        rollNoMatches = await prisma.student.findMany({
          where: { 
            OR: [
              ...idVariants.filter(id => id.length >= 3).map(id => ({ rollNo: { startsWith: id, mode: 'insensitive' } })),
              ...idVariants.filter(id => id.length >= 3).map(id => ({ rollNo: { endsWith: id, mode: 'insensitive' } }))
            ]
          },
          select: studentSelect
        });
      } catch (e) {}
    }

    // Check if any matched user has superadmin role
    for (const match of [...globalUserMatches, ...studentMatches, ...teacherMatches, ...rollNoMatches]) {
      if (match?.role === 'superadmin') {
        return res.json({ schools: [], count: 0, globalAccess: true, message: 'Global admin detected' });
      }
    }

    // Aggregate all matching schools and missing school IDs
    const schoolMap = new Map();
    const unresolvedSchoolIds = new Set();

    [...globalUserMatches, ...studentMatches, ...teacherMatches, ...rollNoMatches].forEach(match => {
      if (match?.school?.id) {
        schoolMap.set(match.school.id, match.school);
      } else if (match?.schoolId) {
        unresolvedSchoolIds.add(match.schoolId);
      }
    });

    // Resolve any schoolIds whose relation was null
    if (unresolvedSchoolIds.size > 0) {
      try {
        const fetchedSchools = await prisma.school.findMany({
          where: { id: { in: Array.from(unresolvedSchoolIds) } },
          select: { id: true, name: true, slug: true, logoUrl: true }
        });
        fetchedSchools.forEach(s => schoolMap.set(s.id, s));
      } catch (err) {
        console.error('[Identify] Failed to resolve schoolIds:', err.message);
      }
    }

    // Fallback: If no direct user/student/teacher match was found and identifier has multi-part structure (e.g. DQA/AL/2026/001)
    if (schoolMap.size === 0) {
      const rawParts = searchId.split(/[\/\\⁄\-_.]+/).filter(Boolean);
      if (rawParts.length > 1) {
        const prefix = rawParts[0];
        const suffixNum = rawParts[rawParts.length - 1];
        try {
          // Find school matching the prefix (e.g., an initials prefix of the school name)
          const prefixSchool = await prisma.school.findFirst({
            where: {
              OR: [
                { slug: { equals: prefix, mode: 'insensitive' } },
                { slug: { startsWith: prefix, mode: 'insensitive' } },
                { name: { contains: prefix, mode: 'insensitive' } }
              ]
            },
            select: { id: true, name: true, slug: true, logoUrl: true }
          });

          if (prefixSchool) {
            // Check if there is any student in this school whose admissionNumber/rollNo contains suffixNum or searchId
            const studentInSchool = await prisma.student.findFirst({
              where: {
                schoolId: prefixSchool.id,
                OR: [
                  { admissionNumber: { contains: suffixNum, mode: 'insensitive' } },
                  { admissionNumber: { contains: searchId, mode: 'insensitive' } },
                  { name: { contains: searchId, mode: 'insensitive' } }
                ]
              },
              select: { id: true }
            });

            if (studentInSchool) {
              schoolMap.set(prefixSchool.id, prefixSchool);
            }
          }
        } catch (e) {
          console.warn('[Identify] School prefix fallback error:', e.message);
        }
      }
    }

    const schools = Array.from(schoolMap.values());

    // 2. LOGIC FOR RETURNING MATCHES
    if (schools.length > 0) {
      // If a schoolSlug was provided, check if it's in our matches
      if (schoolSlug) {
        const currentSchoolMatch = schools.find(s => s.slug === schoolSlug);
        if (currentSchoolMatch && schools.length === 1) {
          return res.json({ schools: [currentSchoolMatch], count: 1 });
        }
        return res.json({ 
          schools, 
          count: schools.length,
          message: schools.length > 1 ? 'Multiple accounts found' : 'Account found'
        });
      }

      // If no schoolSlug provided (Central Login / Discovery), return matches
      return res.json({ 
        schools, 
        count: schools.length,
        message: schools.length > 1 ? 'Multiple accounts found' : 'Account found'
      });
    }

    return res.status(404).json({ error: 'Account not found. Check your credentials.' });
  } catch (error) {
    console.error('Identify error:', error);
    res.status(500).json({ error: 'Identification failed' });
  }
});

// Helper function to resolve user within a specific school
async function findUserInSchool(schoolId, searchId, idVariants, phoneVariants, userSelect) {
  // 1. Exact match on username or email
  let user = await prisma.user.findFirst({
    where: {
      schoolId,
      OR: [
        ...idVariants.map(id => ({ username: { equals: id, mode: 'insensitive' } })),
        ...idVariants.map(id => ({ email: { equals: id, mode: 'insensitive' } }))
      ]
    },
    select: userSelect
  });

  // 2. Exact match on student admissionNumber or teacher staffId
  if (!user) {
    const [studentRecord, teacherRecord] = await Promise.all([
      prisma.student.findFirst({
        where: {
          schoolId,
          OR: [
            ...idVariants.map(id => ({ admissionNumber: { equals: id, mode: 'insensitive' } }))
          ]
        },
        select: { id: true, userId: true, name: true, admissionNumber: true, user: { select: userSelect } }
      }).catch(() => null),
      prisma.teacher.findFirst({
        where: {
          schoolId,
          OR: [
            ...idVariants.map(id => ({ staffId: { equals: id, mode: 'insensitive' } }))
          ]
        },
        select: { id: true, userId: true, staffId: true, user: { select: userSelect } }
      }).catch(() => null)
    ]);
    user = studentRecord?.user || teacherRecord?.user;
  }

  // 3. Exact match on rollNo
  if (!user) {
    try {
      const rollRecord = await prisma.student.findFirst({
        where: {
          schoolId,
          OR: [
            ...idVariants.map(id => ({ rollNo: { equals: id, mode: 'insensitive' } }))
          ]
        },
        select: { user: { select: userSelect } }
      });
      user = rollRecord?.user || null;
    } catch (e) {}
  }

  // 4. Exact match on phone number
  if (!user && phoneVariants.length > 0) {
    user = await prisma.user.findFirst({
      where: {
        schoolId,
        OR: [
          ...phoneVariants.map(p => ({ phone: { equals: p } })),
          ...phoneVariants.map(p => ({ Parent: { phone: { equals: p } } }))
        ]
      },
      select: userSelect
    });
  }

  // 5. Fallback: Prefix / partial match ONLY if no exact match exists
  if (!user) {
    user = await prisma.user.findFirst({
      where: {
        schoolId,
        OR: [
          ...idVariants.filter(id => id.length >= 3).map(id => ({ username: { startsWith: id, mode: 'insensitive' } }))
        ]
      },
      select: userSelect
    });
  }

  if (!user) {
    const [studentRecord, teacherRecord] = await Promise.all([
      prisma.student.findFirst({
        where: {
          schoolId,
          OR: [
            ...idVariants.filter(id => id.length >= 3).map(id => ({ admissionNumber: { startsWith: id, mode: 'insensitive' } })),
            ...idVariants.filter(id => id.length >= 3).map(id => ({ admissionNumber: { endsWith: id, mode: 'insensitive' } })),
            ...idVariants.filter(id => id.length >= 4).map(id => ({ admissionNumber: { contains: id, mode: 'insensitive' } })),
            ...phoneVariants.map(p => ({ parentPhone: { contains: p } })),
            ...phoneVariants.map(p => ({ parentGuardianPhone: { contains: p } }))
          ]
        },
        select: { id: true, userId: true, name: true, admissionNumber: true, user: { select: userSelect } }
      }).catch(() => null),
      prisma.teacher.findFirst({
        where: {
          schoolId,
          OR: [
            ...idVariants.filter(id => id.length >= 3).map(id => ({ staffId: { startsWith: id, mode: 'insensitive' } })),
            ...idVariants.filter(id => id.length >= 4).map(id => ({ staffId: { contains: id, mode: 'insensitive' } }))
          ]
        },
        select: { id: true, userId: true, staffId: true, user: { select: userSelect } }
      }).catch(() => null)
    ]);

    let rollNoRecord = null;
    if (!studentRecord) {
      try {
        rollNoRecord = await prisma.student.findFirst({
          where: {
            schoolId,
            OR: [
              ...idVariants.filter(id => id.length >= 3).map(id => ({ rollNo: { startsWith: id, mode: 'insensitive' } })),
              ...idVariants.filter(id => id.length >= 3).map(id => ({ rollNo: { endsWith: id, mode: 'insensitive' } }))
            ]
          },
          select: { id: true, userId: true, name: true, admissionNumber: true, user: { select: userSelect } }
        });
      } catch (e) {}
    }

    const matchedStudent = studentRecord || rollNoRecord;
    user = matchedStudent?.user || teacherRecord?.user;

    if (!user && (matchedStudent || teacherRecord)) {
      const admNo = matchedStudent?.admissionNumber || teacherRecord?.staffId;
      if (admNo) {
        user = await prisma.user.findFirst({
          where: {
            schoolId,
            OR: [
              { username: { equals: admNo, mode: 'insensitive' } },
              ...(matchedStudent?.name ? [
                { firstName: { contains: matchedStudent.name.split(' ')[0], mode: 'insensitive' } }
              ] : [])
            ]
          },
          select: userSelect
        });
      }
    }
  }

  return user;
}

// Login endpoint
router.post('/login', validate(loginSchema), async (req, res) => {
  try {
    let { username, password, schoolSlug } = req.body;

    const searchId = username.trim();
    // Too many wrong passwords for this account (or from this address): stop before touching the database.
    if (loginGuard.lockedFor(searchId, req.ip)) {
      res.set('Retry-After', String(Math.ceil(loginGuard.WINDOW_MS / 1000)));
      return res.status(429).json({ error: 'Too many failed sign-in attempts. Please wait 15 minutes and try again, or ask your school administrator to reset your password.' });
    }
    const idVariants = getIdentifierVariants(searchId);
    const phoneVariants = getPhoneVariants(searchId);

    const userSelect = {
      id: true,
      username: true,
      passwordHash: true,
      role: true,
      firstName: true,
      lastName: true,
      schoolId: true,
      signatureUrl: true,
      mustChangePassword: true,
      photoUrl: true,
      isActive: true,
      departmentAsHead: { select: { id: true, name: true } },
      school: {
        select: {
          name: true,
          slug: true,
          logoUrl: true,
          isActivated: true
        }
      }
    };

    let user;

    // STEP 1: Superadmin check (matches username or email for any superadmin)
    user = await prisma.user.findFirst({
      where: {
        role: 'superadmin',
        OR: [
          ...idVariants.map(id => ({ username: { equals: id, mode: 'insensitive' } })),
          ...idVariants.map(id => ({ email: { equals: id, mode: 'insensitive' } }))
        ]
      },
      select: userSelect
    });

    // STEP 2: Non-superadmin lookup
    if (!user) {
      if (schoolSlug) {
        const school = await prisma.school.findUnique({ 
          where: { slug: schoolSlug },
          select: { id: true } 
        });
        if (school) {
          user = await findUserInSchool(school.id, searchId, idVariants, phoneVariants, userSelect);
        }
      }
      
      // Fallback: Global search if no schoolSlug or if lookup within specified school returned no match
      if (!user) {
        const userMatches = await prisma.user.findMany({
          where: {
            OR: [
              ...idVariants.map(id => ({ username: { equals: id, mode: 'insensitive' } })),
              ...idVariants.map(id => ({ email: { equals: id, mode: 'insensitive' } }))
            ]
          },
          select: userSelect
        });

        if (userMatches.length === 1) {
          user = userMatches[0];
        } else if (userMatches.length > 1) {
          return res.status(400).json({ error: 'Multiple accounts match this username. Please select your school first.' });
        } else {
          if (phoneVariants.length > 0) {
            const phoneMatches = await prisma.user.findMany({
              where: {
                OR: [
                  ...phoneVariants.map(p => ({ phone: { contains: p } })),
                  ...phoneVariants.map(p => ({ Parent: { phone: { contains: p } } }))
                ]
              },
              select: userSelect
            });
            if (phoneMatches.length === 1) {
              user = phoneMatches[0];
            } else if (phoneMatches.length > 1) {
              return res.status(400).json({ error: 'Multiple accounts match this phone number. Please select your school first.' });
            }
          }

          if (!user) {
            const [studentMatches, teacherMatches] = await Promise.all([
              prisma.student.findMany({
                where: {
                  OR: [
                    ...idVariants.map(id => ({ admissionNumber: { equals: id, mode: 'insensitive' } })),
                    ...idVariants.filter(id => id.length >= 3).map(id => ({ admissionNumber: { startsWith: id, mode: 'insensitive' } })),
                    ...phoneVariants.map(p => ({ parentPhone: { contains: p } }))
                  ]
                },
                select: { id: true, user: { select: userSelect } }
              }).catch(() => []),
              prisma.teacher.findMany({
                where: {
                  OR: [
                    ...idVariants.map(id => ({ staffId: { equals: id, mode: 'insensitive' } })),
                    ...idVariants.filter(id => id.length >= 3).map(id => ({ staffId: { startsWith: id, mode: 'insensitive' } }))
                  ]
                },
                select: { id: true, user: { select: userSelect } }
              }).catch(() => [])
            ]);

            const matchedUsers = [...studentMatches, ...teacherMatches].map(m => m.user).filter(Boolean);
            const uniqueUsers = Array.from(new Map(matchedUsers.map(u => [u.id, u])).values());

            if (uniqueUsers.length === 1) {
              user = uniqueUsers[0];
            } else if (uniqueUsers.length > 1) {
              return res.status(400).json({ error: 'Multiple accounts match this ID. Please select your school first.' });
            }
          }
        }
      }
    }

    if (!user || user.isActive === false) {
      loginGuard.recordFailure(searchId, req.ip);
      return res.status(401).json({ error: 'Invalid credentials or inactive account' });
    }

    if (user.schoolId && user.school && user.school.isActivated === false && user.role !== 'superadmin') {
      return res.status(403).json({ error: 'Your school account has been deactivated. Please contact your school administrator or platform support.' });
    }

    // Compare password — handle both bcrypt hashes and plain-text defaults
    let isMatch = false;
    const isBcryptHash = user.passwordHash && (user.passwordHash.startsWith('$2a$') || user.passwordHash.startsWith('$2b$'));
    
    if (isBcryptHash) {
      isMatch = await bcrypt.compare(password, user.passwordHash);
    } else {
      // Plain-text password (schema default or legacy). Compare directly.
      isMatch = (password === user.passwordHash);
      if (isMatch) {
        // Immediately upgrade to a proper bcrypt hash on first successful login
        try {
          const upgradedHash = await bcrypt.hash(password, PASSWORD_COST);
          await prisma.user.update({
            where: { id: user.id },
            data: { passwordHash: upgradedHash }
          });
          console.log(`[Auth] Upgraded plain-text password to bcrypt hash for user ${user.username}`);
        } catch (upgradeErr) {
          console.error('[Auth] Failed to upgrade plain-text password hash:', upgradeErr);
        }
      }
    }
    if (!isMatch) {
      loginGuard.recordFailure(searchId, req.ip);
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    loginGuard.recordSuccess(searchId, req.ip);

    // Keep password hashes strong: older or weaker hashes are upgraded to cost 12 after a successful sign-in.
    // (An earlier version of this code did the opposite and weakened them to cost 8.)
    if (isBcryptHash) {
      try {
        if (bcrypt.getRounds(user.passwordHash) < PASSWORD_COST) {
          const stronger = await bcrypt.hash(password, PASSWORD_COST);
          await prisma.user.update({ where: { id: user.id }, data: { passwordHash: stronger } });
        }
      } catch (err) {
        console.error('[Auth] Failed to upgrade password hash:', err.message);
      }
    }

    // Generate JWT (Trimmed payload for speed)
    // The demo account is marked inside the token so the server can keep it read-only.
    // (The token has no username, so the old username check in authenticate never matched.)
    const isDemoAccount = user.username === 'demo_admin' && user.school?.slug === 'demo';
    const token = jwt.sign(
      { id: user.id, role: user.role, schoolId: user.schoolId, ...(isDemoAccount ? { demo: true } : {}) },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 24 * 60 * 60 * 1000
    });

    const fullUserPayload = await getFullUserPayload(user.id, user.schoolId, user.role);

    res.json({
      success: true,
      token,
      user: fullUserPayload
    });

    // Log login success here (Moved from /me for better performance)
    try {
      logAction({
        schoolId: user.schoolId || 1,
        userId: user.id,
        action: 'LOGIN',
        resource: 'USER',
        details: { username: user.username, role: user.role, method: 'credentials' },
        ipAddress: req.ip
      });
    } catch (e) {
      console.error('[Auth] Failed to log action:', e);
    }
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Login failed' });
  }
});

// Logout endpoint
router.post('/logout', authenticate, (req, res) => {
  logAction({
    schoolId: req.schoolId || 1,
    userId: req.user.id,
    action: 'LOGOUT',
    resource: 'USER',
    details: { username: req.user.username },
    ipAddress: req.ip
  });
  res.clearCookie('token');
  res.json({ success: true, message: 'Logged out successfully' });
});

// GET /api/auth/me - Get current user data
router.get('/me', authenticate, async (req, res) => {
  try {
    const fullUser = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        id: true,
        schoolId: true,
        role: true,
        isActive: true,
        school: { select: { isActivated: true } }
      }
    });

    if (!fullUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (fullUser.schoolId && fullUser.school && fullUser.school.isActivated === false && fullUser.role !== 'superadmin') {
      return res.status(403).json({ error: 'Your school account has been deactivated. Please contact your administrator.' });
    }

    const fullUserPayload = await getFullUserPayload(req.user.id, req.schoolId, req.user.role);
    res.json(fullUserPayload);
  } catch (error) {
    console.error('Me error:', error);
    res.status(500).json({ error: 'Failed to fetch user data' });
  }
});

/**
 * @route   POST /api/auth/change-password
 * @desc    Change current user's password
 * @access  Private
 */
router.post('/change-password', authenticate, validate(changePasswordSchema), async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    // Fetch user from DB
    const user = await prisma.user.findUnique({
      where: { id: req.user.id }
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Verify current password
    const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isMatch) {
      return res.status(400).json({ error: 'Incorrect current password' });
    }

    // Hash new password
    const salt = await bcrypt.genSalt(PASSWORD_COST);
    const newPasswordHash = await bcrypt.hash(newPassword, salt);

    // Update user
    await prisma.user.update({
      where: { id: user.id },
      data: { 
        passwordHash: newPasswordHash,
        mustChangePassword: false // Clear flag if it was set
      }
    });

    // Log the action
    logAction({
      schoolId: user.schoolId || 1,
      userId: user.id,
      action: 'UPDATE',
      resource: 'USER_PASSWORD',
      details: { username: user.username },
      ipAddress: req.ip
    });

    res.json({ success: true, message: 'Password changed successfully' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Failed to change password' });
  }
});

/**
 * @route   POST /api/auth/reset-password
 * @desc    Admin reset user password
 * @access  Private (Admin/Principal only)
 */
router.post('/reset-password', authenticate, authorize(['admin', 'principal']), validate(resetPasswordSchema), async (req, res) => {
  try {
    const { userId, newPassword } = req.body;

    // Find target user to ensure they belong to the current school
    const targetUser = await prisma.user.findFirst({
      where: { id: parseInt(userId), schoolId: req.schoolId }
    });

    if (!targetUser) {
      return res.status(404).json({ error: 'User not found in your school' });
    }

    // Hash new password
    const salt = await bcrypt.genSalt(PASSWORD_COST);
    const passwordHash = await bcrypt.hash(newPassword, salt);

    // Update user
    const updatedUser = await prisma.user.update({
      where: { id: parseInt(userId) },
      data: { 
        passwordHash,
        mustChangePassword: true // Force change on next login
      }
    });

    // Log the action
    logAction({
      schoolId: req.schoolId || (updatedUser.schoolId || 1),
      userId: req.user.id,
      action: 'UPDATE',
      resource: 'USER_PASSWORD_RESET',
      details: { 
        targetUserId: updatedUser.id,
        targetUsername: updatedUser.username,
        resetBy: req.user.username 
      },
      ipAddress: req.ip
    });

    res.json({ 
      success: true, 
      message: 'Password reset successfully',
      username: updatedUser.username,
      temporaryPassword: newPassword // Returning for the admin to show/print
    });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ error: 'Failed to reset password' });
  }
});

/**
 * @route   POST /api/auth/bulk-reset-passwords
 * @desc    Admin bulk-reset all teacher (or all staff) passwords to their default (FirstNameL@123)
 * @access  Private (Admin/Principal only)
 * @body    { role?: 'teacher' | 'all' }  — defaults to 'teacher'
 */
router.post('/bulk-reset-passwords', authenticate, authorize(['admin', 'principal']), async (req, res) => {
  try {
    const { role: targetRole = 'teacher' } = req.body;

    // Determine which roles to reset
    const rolesToReset = targetRole === 'all'
      ? ['teacher', 'admin', 'sub_admin', 'principal', 'accountant', 'examination_officer', 'attendance_admin']
      : ['teacher'];

    // Fetch all matching users in this school
    const users = await prisma.user.findMany({
      where: {
        schoolId: req.schoolId,
        role: { in: rolesToReset },
        isActive: true
      },
      select: { id: true, firstName: true, lastName: true, username: true, role: true }
    });

    if (users.length === 0) {
      return res.json({ success: true, message: 'No users found to reset', resetCount: 0, results: [] });
    }

    const results = [];
    let successCount = 0;
    let failCount = 0;

    for (const user of users) {
      try {
        const cleanFirst = (user.firstName || '').trim();
        const lastInitial = (user.lastName || '').trim().charAt(0).toUpperCase();
        const defaultPassword = `${cleanFirst}${lastInitial}@123`;
        const passwordHash = await bcrypt.hash(defaultPassword, PASSWORD_COST);

        await prisma.user.update({
          where: { id: user.id },
          data: {
            passwordHash,
            mustChangePassword: true  // Prompt them to change on next login
          }
        });

        results.push({
          userId: user.id,
          username: user.username,
          role: user.role,
          defaultPassword,
          status: 'reset'
        });
        successCount++;
      } catch (err) {
        console.error(`[BulkReset] Failed for user ${user.username}:`, err.message);
        results.push({
          userId: user.id,
          username: user.username,
          role: user.role,
          status: 'failed',
          error: err.message
        });
        failCount++;
      }
    }

    // Audit log
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'UPDATE',
      resource: 'BULK_PASSWORD_RESET',
      details: {
        targetRoles: rolesToReset,
        resetBy: req.user.username,
        successCount,
        failCount
      },
      ipAddress: req.ip
    });

    res.json({
      success: true,
      message: `Bulk reset complete. ${successCount} reset, ${failCount} failed.`,
      resetCount: successCount,
      failCount,
      results  // Admin can download/print this list showing each teacher's new password
    });
  } catch (error) {
    console.error('Bulk reset passwords error:', error);
    res.status(500).json({ error: 'Failed to bulk reset passwords' });
  }
});

/**
 * @route   POST /api/auth/impersonate
 * @desc    Admin impersonate a user account (Ghost Login)
 * @access  Private (Admin/Superadmin only)
 */
router.post('/impersonate', authenticate, authorize(['admin', 'sub_admin', 'principal', 'superadmin']), async (req, res) => {
  try {
    const { targetUserId } = req.body;
    
    if (!targetUserId) {
      return res.status(400).json({ error: 'Target user ID is required' });
    }

    const targetUser = await prisma.user.findUnique({
      where: { id: parseInt(targetUserId) }
    });

    if (!targetUser) {
      return res.status(404).json({ error: 'Target user not found' });
    }

    // Ensure they don't impersonate superadmin unless they are superadmin
    if (targetUser.role === 'superadmin' && req.user.role !== 'superadmin') {
      return res.status(403).json({ error: 'Cannot impersonate a superadmin' });
    }

    // Sub-admins cannot impersonate administrative accounts
    if (req.user.role === 'sub_admin' && ['admin', 'sub_admin', 'principal', 'superadmin'].includes(targetUser.role)) {
      return res.status(403).json({ error: 'Sub-admins cannot log in to administrative accounts' });
    }

    // Only allow impersonating users in the same school (superadmin can bypass)
    if (req.user.role !== 'superadmin' && targetUser.schoolId !== req.user.schoolId) {
      return res.status(403).json({ error: 'Cannot impersonate users from other schools' });
    }

    // Section Scope Check for Sub-Admins
    if (req.user.role === 'sub_admin') {
      if (!req.allowedClassIds || req.allowedClassIds.length === 0) {
        return res.status(403).json({ error: 'Sub-admins cannot log in to accounts outside their assigned section scope.' });
      }
      let isAllowed = false;
      if (targetUser.role === 'student') {
        const student = await prisma.student.findUnique({ where: { userId: targetUser.id } });
        isAllowed = student && req.allowedClassIds.includes(student.classId);
      } else if (targetUser.role === 'parent') {
        const parent = await prisma.parent.findUnique({ where: { userId: targetUser.id } });
        if (parent) {
          const parentWards = await prisma.student.findMany({
            where: { parentId: parent.id },
            select: { classId: true }
          });
          isAllowed = parentWards.some(w => w.classId && req.allowedClassIds.includes(w.classId));
        }
      } else if (targetUser.role === 'teacher') {
        const [classCount, assignmentCount] = await Promise.all([
          prisma.class.count({ where: { classTeacherId: targetUser.id, id: { in: req.allowedClassIds } } }),
          prisma.teacherAssignment.count({ where: { teacherId: targetUser.id, classSubject: { classId: { in: req.allowedClassIds } } } })
        ]);
        isAllowed = classCount > 0 || assignmentCount > 0;
      }

      if (!isAllowed) {
        return res.status(403).json({ error: 'Sub-admins cannot log in to accounts outside their assigned section scope.' });
      }
    }

    const fullUser = await getFullUserPayload(targetUser.id, targetUser.schoolId, targetUser.role);

    // Create JWT token with FLAT structure matching the login endpoint
    // so the authenticate middleware can read decoded.id, decoded.role, etc.
    const token = jwt.sign(
      {
        id: targetUser.id,
        role: targetUser.role,
        schoolId: targetUser.schoolId,
        impersonatorId: req.user.id // Mark this as an impersonation session
      },
      JWT_SECRET,
      { expiresIn: '1h' } // Short expiry for impersonation tokens
    );

    // Log the impersonation action
    logAction({
      schoolId: targetUser.schoolId || 1,
      userId: req.user.id,
      action: 'IMPERSONATE',
      resource: 'USER_ACCOUNT',
      details: { 
        targetUserId: targetUser.id,
        targetUsername: targetUser.username
      },
      ipAddress: req.ip
    });

    res.json({ token, user: fullUser });
  } catch (error) {
    console.error('Impersonate error:', error);
    res.status(500).json({ error: 'Failed to impersonate user' });
  }
});


// ─────────────────────────────────────────────────────────────────────────────
// PASSWORD RESET REQUESTS
// A person who cannot log in asks the school to reset their password (no email needed).
// Requests are kept in the audit log, so no database change is required:
//   PASSWORD_RESET_REQUEST   – the request (details: targetUserId, username, name, role)
//   PASSWORD_RESET_DISMISSED – an admin ignored it (details: requestId)
//   USER_PASSWORD_RESET      – the existing admin reset; it also closes the person's open requests
// ─────────────────────────────────────────────────────────────────────────────
const RESET_REQUEST_ACTION = 'PASSWORD_RESET_REQUEST';
const RESET_DISMISS_ACTION = 'PASSWORD_RESET_DISMISSED';
const RESET_REQUEST_DAYS = 14;

const forgotPasswordLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 6, // per visitor address per hour
  message: { error: 'Too many requests. Please try again later or ask the school office directly.' },
  standardHeaders: true,
  legacyHeaders: false
});

const parseLogDetails = (row) => {
  try { return row.details ? JSON.parse(row.details) : {}; } catch (e) { return {}; }
};

// Open requests for a school, newest first
async function pendingResetRequests(schoolId) {
  const since = new Date(Date.now() - RESET_REQUEST_DAYS * 24 * 60 * 60 * 1000);
  const rows = await prisma.auditLog.findMany({
    where: {
      schoolId,
      createdAt: { gte: since },
      OR: [
        { action: RESET_REQUEST_ACTION },
        { action: RESET_DISMISS_ACTION },
        { resource: 'USER_PASSWORD_RESET' }
      ]
    },
    orderBy: { createdAt: 'asc' },
    take: 5000
  });

  const open = new Map();
  for (const row of rows) {
    const d = parseLogDetails(row);
    if (row.action === RESET_REQUEST_ACTION) {
      open.set(row.id, { id: row.id, createdAt: row.createdAt, targetUserId: d.targetUserId });
    } else if (row.action === RESET_DISMISS_ACTION) {
      open.delete(parseInt(d.requestId));
    } else if (row.resource === 'USER_PASSWORD_RESET') {
      for (const [id, r] of open) {
        if (r.targetUserId === d.targetUserId) open.delete(id);
      }
    }
  }
  return Array.from(open.values()).reverse();
}

// Exact matches only (username, email, admission number, staff ID): a request must never land on the wrong person
async function findUserForResetRequest(schoolId, raw) {
  // First six variants only: the text as typed plus slash/dash/underscore/dot spellings.
  // The later variants (year changes, sub-segments) are for searching and could match the wrong person.
  const ids = getIdentifierVariants(String(raw || '').trim()).slice(0, 6);
  if (ids.length === 0) return null;
  const select = { id: true, role: true, username: true, firstName: true, lastName: true };

  const user = await prisma.user.findFirst({
    where: {
      schoolId,
      OR: [
        ...ids.map(id => ({ username: { equals: id, mode: 'insensitive' } })),
        ...ids.map(id => ({ email: { equals: id, mode: 'insensitive' } }))
      ]
    },
    select
  });
  if (user) return user;

  const student = await prisma.student.findFirst({
    where: { schoolId, OR: ids.map(id => ({ admissionNumber: { equals: id, mode: 'insensitive' } })) },
    select: { user: { select } }
  }).catch(() => null);
  if (student?.user) return student.user;

  const teacher = await prisma.teacher.findFirst({
    where: { schoolId, OR: ids.map(id => ({ staffId: { equals: id, mode: 'insensitive' } })) },
    select: { user: { select } }
  }).catch(() => null);
  return teacher?.user || null;
}

/**
 * @route   POST /api/auth/forgot-password
 * @desc    Ask the school to reset a password. Public. Always answers the same, so it cannot be used
 *          to find out who has an account.
 */
router.post('/forgot-password', forgotPasswordLimiter, validate(forgotPasswordSchema), async (req, res) => {
  const reply = {
    success: true,
    message: 'Request received. The school office will reset your password and give you the new one.'
  };
  try {
    const { identifier, schoolSlug } = req.body;
    if (!schoolSlug) return res.json(reply);

    const school = await prisma.school.findFirst({
      where: { slug: { equals: schoolSlug, mode: 'insensitive' } },
      select: { id: true }
    });
    if (!school) return res.json(reply);

    const user = await findUserForResetRequest(school.id, identifier);
    if (!user || user.role === 'superadmin') return res.json(reply);

    // One open request per person per day
    const open = await pendingResetRequests(school.id);
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    if (open.some(r => r.targetUserId === user.id && new Date(r.createdAt).getTime() > dayAgo)) {
      return res.json(reply);
    }

    await logAction({
      schoolId: school.id,
      action: RESET_REQUEST_ACTION,
      resource: 'USER',
      details: {
        targetUserId: user.id,
        username: user.username,
        name: `${user.firstName || ''} ${user.lastName || ''}`.trim(),
        role: user.role
      },
      ipAddress: req.ip
    });

    res.json(reply);
  } catch (error) {
    console.error('Forgot password request error:', error);
    res.json(reply);
  }
});

/**
 * @route   GET /api/auth/password-reset-requests
 * @desc    Open password reset requests for this school
 * @access  Private (Admin/Principal only)
 */
router.get('/password-reset-requests', authenticate, authorize(['admin', 'principal']), async (req, res) => {
  try {
    const pending = await pendingResetRequests(req.schoolId);
    const userIds = [...new Set(pending.map(p => p.targetUserId).filter(Boolean))];
    const users = userIds.length
      ? await prisma.user.findMany({
          where: { id: { in: userIds }, schoolId: req.schoolId },
          select: { id: true, firstName: true, lastName: true, username: true, role: true, phone: true }
        })
      : [];
    const byId = new Map(users.map(u => [u.id, u]));

    res.json(
      pending
        .filter(p => byId.has(p.targetUserId))
        .map(p => {
          const u = byId.get(p.targetUserId);
          return {
            id: p.id,
            requestedAt: p.createdAt,
            userId: u.id,
            name: `${u.firstName || ''} ${u.lastName || ''}`.trim(),
            username: u.username,
            role: u.role,
            phone: u.phone || null
          };
        })
    );
  } catch (error) {
    console.error('List password reset requests error:', error);
    res.status(500).json({ error: 'Failed to load password reset requests' });
  }
});

/**
 * @route   POST /api/auth/password-reset-requests/:id/dismiss
 * @desc    Ignore a request (for example, it was a mistake)
 * @access  Private (Admin/Principal only)
 */
router.post('/password-reset-requests/:id/dismiss', authenticate, authorize(['admin', 'principal']), async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const row = id
      ? await prisma.auditLog.findFirst({ where: { id, schoolId: req.schoolId, action: RESET_REQUEST_ACTION } })
      : null;
    if (!row) return res.status(404).json({ error: 'Request not found' });

    await logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: RESET_DISMISS_ACTION,
      resource: 'USER',
      details: { requestId: id },
      ipAddress: req.ip
    });
    res.json({ success: true });
  } catch (error) {
    console.error('Dismiss password reset request error:', error);
    res.status(500).json({ error: 'Failed to dismiss request' });
  }
});

module.exports = router;
