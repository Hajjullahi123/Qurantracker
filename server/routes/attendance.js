const express = require('express');
const router = express.Router();
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { requireStudentAccess } = require('../utils/access');
const { logAction } = require('../utils/audit');
const { makeScanCode, parseScanCode, isValidScanCode } = require('../utils/scanCode');
const {
  schoolToday, schoolDateString, toSchoolDate, formatSchoolTime, lateMinutesFor, ipAllowed
} = require('../utils/schoolTime');

// Roles allowed to override weekend / holiday / term / inactive-day blocks when marking.
const OVERRIDE_ROLES = ['admin', 'principal', 'sub_admin', 'attendance_admin'];
// Roles allowed to scan STAFF in (clock them in). Any scanner user may scan students.
const STAFF_SCAN_ROLES = ['admin', 'sub_admin', 'principal', 'attendance_admin', 'staff'];
const MARKABLE_STATUSES = ['present', 'absent', 'late', 'excused'];
// Everyone who can be clocked in at the gate: every login that is not a student, parent, alumnus or the platform owner
const NON_STAFF_ROLES = ['student', 'parent', 'alumni', 'superadmin'];
// Roles that open the gate page (the page route and the statistics must allow the same people as the scan)
const GATE_ROLES = ['admin', 'sub_admin', 'teacher', 'principal', 'staff', 'attendance_admin', 'accountant', 'examination_officer'];

// Helper to get current session and term (centralized logic)
async function getCurrentSessionAndTerm(schoolId) {
  const session = await prisma.academicSession.findFirst({
    where: { isCurrent: true, schoolId }
  });
  const term = await prisma.term.findFirst({
    where: { isCurrent: true, schoolId }
  });
  return { session, term };
}

// Staff Attendance Helpers
function calculateLateMinutes(checkInTime, expectedArrivalTime) {
  // Uses the school's clock, not the server's (see utils/schoolTime.js)
  return lateMinutesFor(checkInTime, expectedArrivalTime);
}

function determineStaffStatus(checkInTime, lateMinutes) {
  if (!checkInTime) return 'absent';
  if (lateMinutes > 30) return 'late';
  return 'present';
}

// 1. Get Attendance Sheet for a Class (on a specific date)
router.get('/class/:classId', authenticate, authorize(['admin', 'sub_admin', 'teacher', 'principal', 'attendance_admin', 'accountant', 'examination_officer']), async (req, res) => {
  try {
    const { classId } = req.params;
    const { date } = req.query; // YYYY-MM-DD

    // TEACHER SCOPE CHECK: Ensure teacher is assigned to this class
    // Principals and Admins bypass this
    if (req.user.role === 'teacher') {
      const classInfo = await prisma.class.findFirst({
        where: { id: parseInt(classId), schoolId: req.schoolId }
      });

      console.log(`[ATTENDANCE DEBUG] Teacher ${req.user.id} attempting access to class ${classId}. Class found: ${classInfo ? 'Yes' : 'No'}. Assigned teacher ID: ${classInfo?.classTeacherId}`);

      if (!classInfo || parseInt(classInfo.classTeacherId) !== parseInt(req.user.id)) {
        console.warn(`[ATTENDANCE WARNING] Access Denied for Teacher ${req.user.id} on class ${classId}.`);
        return res.status(403).json({
          error: 'Access Denied',
          message: 'You are not the assigned Class Teacher (Form Master) for this class.'
        });
      }
    }

    // SECTION SCOPE CHECK: sub-admins with section restrictions
    if (req.allowedClassIds && req.allowedClassIds.length > 0) {
      if (!req.allowedClassIds.includes(parseInt(classId))) {
        return res.status(403).json({
          error: 'Access Denied',
          message: 'This class is outside your assigned section scope.'
        });
      }
    }

    // Default to today if no date provided, but consistently use UTC midnight
    const queryDate = date ? toSchoolDate(date) : schoolToday();
    if (!queryDate) return res.status(400).json({ error: 'Invalid date. Use YYYY-MM-DD.' });

    // Ensure session and term exist (optional check for sheet, mandatory for marking)
    const { session, term } = await getCurrentSessionAndTerm(req.schoolId);
    if (!session || !term) {
      console.warn(`[ATTENDANCE WARNING] Fetch attempt for class ${classId} without active session.`);
      // We don't block FETCHing the sheet, but we return the info so frontend can warn
    }


    // Get all students in this class for THIS school
    const students = await prisma.student.findMany({
      where: {
        classId: parseInt(classId),
        schoolId: req.schoolId
      },
      select: {
        id: true,
        admissionNumber: true,
        photoUrl: true,
        middleName: true,
        name: true,
        user: { select: { firstName: true, lastName: true, photoUrl: true } }
      },
      orderBy: [
        { user: { firstName: 'asc' } },
        { user: { lastName: 'asc' } },
        { middleName: 'asc' }
      ]
    });

    // Get existing attendance for these students on this date
    // We fetch ALL records for this date to simple map them
    const existingRecords = await prisma.attendanceRecord.findMany({
      where: {
        classId: parseInt(classId),
        date: queryDate,
        schoolId: req.schoolId
      }
    });

    // Create a map for easy lookup
    const recordMap = new Map();
    existingRecords.forEach(r => recordMap.set(r.studentId, r));

    // Combine data: Return student list with their status attached
    const result = students.map(student => {
      if (!student.user) student.user = { firstName: student.name || `Student ${student.admissionNumber || student.id}`, lastName: '' };
      const record = recordMap.get(student.id);
      return {
        studentId: student.id,
        name: `${student.user.firstName} ${student.user.lastName} ${student.middleName || ''}`.trim(),
        admissionNumber: student.admissionNumber,
        photoUrl: student.user.photoUrl || student.photoUrl,
        status: record ? record.status : 'pending', // 'pending' means not marked yet
        notes: record ? record.notes : '',
        id: record ? record.id : null // Existing record ID if any
      };
    });

    // SECTION & CLASS ATTENDANCE RULES CHECK
    const targetClass = await prisma.class.findFirst({
      where: { id: parseInt(classId), schoolId: req.schoolId },
      include: { section: true }
    });

    const dayOfWeek = queryDate.getUTCDay();
    let isHoliday = false;
    let holidayInfo = null;
    let sectionRules = null;

    const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const currentDayName = dayNames[dayOfWeek];

    if (targetClass?.section) {
      let parsedActiveDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
      if (targetClass.section.attendanceDays) {
        try {
          parsedActiveDays = typeof targetClass.section.attendanceDays === 'string'
            ? JSON.parse(targetClass.section.attendanceDays)
            : targetClass.section.attendanceDays;
        } catch (e) {
          console.error('[ATTENDANCE] Error parsing section attendanceDays:', e);
        }
      }

      sectionRules = {
        sectionId: targetClass.section.id,
        sectionName: targetClass.section.name,
        expectedArrivalTime: targetClass.section.expectedArrivalTime || '07:30',
        lateCutoffTime: targetClass.section.lateCutoffTime || '08:15',
        lateGraceMinutes: targetClass.section.lateGraceMinutes ?? 15,
        attendanceDays: parsedActiveDays
      };

      if (Array.isArray(parsedActiveDays) && parsedActiveDays.length > 0 && !parsedActiveDays.includes(currentDayName)) {
        isHoliday = true;
        holidayInfo = {
          name: `${targetClass.section.name} Inactive Day (${currentDayName})`,
          type: 'section_inactive_day',
          description: `${currentDayName} is configured as an inactive attendance day for ${targetClass.section.name}.`
        };
      }
    }

    // Fetch school settings for weekend configuration
    const school = await prisma.school.findUnique({
      where: { id: req.schoolId },
      select: { name: true, weekendDays: true }
    });

    // Determine weekend indices, defaulting to Sunday (0) and Saturday (6) if not set
    const weekendDaysRaw = school?.weekendDays || "";
    const weekendIndices = weekendDaysRaw.split(',')
      .map(n => n.trim())
      .filter(n => n !== "")
      .map(n => parseInt(n));

    if (weekendIndices.includes(dayOfWeek) && !isHoliday) {
      isHoliday = true;
      holidayInfo = {
        name: dayNames[dayOfWeek],
        type: 'weekend'
      };
    }

    const holidayRecord = await prisma.schoolHoliday.findFirst({
      where: { schoolId: req.schoolId, date: queryDate }
    });

    if (holidayRecord) {
      if (holidayRecord.type === 'weekend') {
        if (weekendIndices.includes(dayOfWeek)) {
          isHoliday = true;
          holidayInfo = {
            name: holidayRecord.name || dayNames[dayOfWeek],
            type: 'weekend',
            description: holidayRecord.description
          };
        }
      } else {
        isHoliday = true;
        holidayInfo = {
          name: holidayRecord.name,
          type: holidayRecord.type,
          description: holidayRecord.description
        };
      }
    }

    res.json({
      date: queryDate,
      students: result,
      isHoliday,
      holidayInfo,
      sectionRules,
      session: session ? { id: session.id, name: session.name } : null,
      term: term ? { id: term.id, name: term.name, startDate: term.startDate, endDate: term.endDate } : null
    });

  } catch (error) {
    console.error('Get class attendance error:', error);
    res.status(500).json({ error: 'Failed to fetch attendance sheet' });
  }
});

// 2. Mark Attendance (Bulk Upsert)
router.post('/mark', authenticate, authorize(['admin', 'sub_admin', 'teacher', 'principal', 'attendance_admin', 'accountant', 'examination_officer']), async (req, res) => {
  try {
    const { classId, date, records } = req.body;
    // Only admin-level roles may override weekend / holiday / term / inactive-day blocks.
    const adminOverride = req.body.adminOverride === true && OVERRIDE_ROLES.includes(req.user.role);

    const classIdInt = parseInt(classId);
    if (!classIdInt) return res.status(400).json({ error: 'A class is required' });

    const targetDate = date ? toSchoolDate(date) : schoolToday();
    if (!targetDate) return res.status(400).json({ error: 'Invalid date. Use YYYY-MM-DD.' });

    if (targetDate.getTime() > schoolToday().getTime()) {
      return res.status(400).json({ error: 'Attendance cannot be marked for a future date.' });
    }

    const dateDiff = (Date.now() - targetDate.getTime()) / (1000 * 60 * 60);

    if (req.user.role === 'teacher' && dateDiff > 48) {
      return res.status(403).json({ error: 'Marking window closed. Attendance for this date is locked (48h limit).' });
    }

    // SECTION SCOPE CHECK: sub-admins with section restrictions
    if (req.allowedClassIds && req.allowedClassIds.length > 0 && !req.allowedClassIds.includes(classIdInt)) {
      return res.status(403).json({ error: 'This class is outside your assigned section scope.' });
    }

    // SECTION ACTIVE DAYS CHECK
    const targetClass = await prisma.class.findFirst({
      where: { id: classIdInt, schoolId: req.schoolId },
      include: { section: true }
    });
    if (!targetClass) return res.status(404).json({ error: 'Class not found' });

    const dayOfWeek = targetDate.getUTCDay();
    const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const currentDayName = dayNames[dayOfWeek];

    if (targetClass?.section?.attendanceDays) {
      let parsedActiveDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
      try {
        parsedActiveDays = typeof targetClass.section.attendanceDays === 'string'
          ? JSON.parse(targetClass.section.attendanceDays)
          : targetClass.section.attendanceDays;
      } catch (e) {}

      if (Array.isArray(parsedActiveDays) && parsedActiveDays.length > 0 && !parsedActiveDays.includes(currentDayName) && !adminOverride) {
        return res.status(403).json({
          error: `Cannot mark attendance. ${currentDayName} is an inactive attendance day for section "${targetClass.section.name}".`
        });
      }
    }

    // HOLIDAY / WEEKEND CHECK (Global check for all users)
    // Fetch school settings for weekend configuration
    const school = await prisma.school.findUnique({
      where: { id: req.schoolId },
      select: { weekendDays: true }
    });

    const weekendDaysRaw = school?.weekendDays || "";
    const weekendIndices = weekendDaysRaw.split(',')
      .map(n => n.trim())
      .filter(n => n !== "")
      .map(n => parseInt(n));

    const holidayRecord = await prisma.schoolHoliday.findFirst({
      where: { schoolId: req.schoolId, date: targetDate }
    });

    // Logical gate: 
    // 1. If it's a configured weekend day (dynamic setting), it's blocked.
    // 2. If it's a database holiday record, it's blocked UNLESS it's a 'weekend' type record 
    //    that is no longer in the dynamic weekend setting.
    const isActuallyWeekend = weekendIndices.includes(dayOfWeek);
    const isActuallyHoliday = holidayRecord && (holidayRecord.type !== 'weekend' || isActuallyWeekend);

    if ((isActuallyHoliday || isActuallyWeekend) && !adminOverride) {
      const reason = isActuallyHoliday ? `Holiday: ${holidayRecord?.name || 'School Holiday'}` : "Weekend";
      return res.status(403).json({
        error: `Cannot mark attendance on ${reason}.`
      });
    }

    // TEACHER SCOPE CHECK
    if (req.user.role === 'teacher') {
      const classInfo = await prisma.class.findFirst({
        where: { id: parseInt(classId), schoolId: req.schoolId }
      });
      if (!classInfo || parseInt(classInfo.classTeacherId) !== parseInt(req.user.id)) {
        return res.status(403).json({ error: 'Unauthorized: You can only mark attendance for your assigned classes.' });
      }
    }

    if (!records || !Array.isArray(records)) {
      return res.status(400).json({ error: 'Invalid records format' });
    }

    const { session, term } = await getCurrentSessionAndTerm(req.schoolId);
    if (!session || !term) {
      return res.status(400).json({ error: 'No active academic session or term found' });
    }

    // targetDate is already normalized to UTC midnight above

    // TERM DATE BOUNDARY CHECK: the date must be within the current term (calendar dates, school clock)
    const termStartDate = toSchoolDate(schoolDateString(new Date(term.startDate)));
    const termEndDate = toSchoolDate(schoolDateString(new Date(term.endDate)));

    if ((targetDate < termStartDate || targetDate > termEndDate) && !adminOverride) {
      const fmt = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
      return res.status(400).json({
        error: `Date out of term range. The current term (${term.name}) runs from ${fmt(termStartDate)} to ${fmt(termEndDate)}. Attendance can only be marked within this period.`
      });
    }

    // RECORD VALIDATION: only real statuses are saved ("pending"/unmarked rows are skipped),
    // one row per student, and every student must belong to this class.
    if (records.length > 1000) {
      return res.status(400).json({ error: 'Too many records in one request.' });
    }
    const cleanedMap = new Map();
    for (const r of records) {
      const sid = parseInt(r && r.studentId);
      if (!sid || !MARKABLE_STATUSES.includes(r.status)) continue;
      cleanedMap.set(sid, {
        studentId: sid,
        status: r.status,
        notes: typeof r.notes === 'string' ? r.notes.slice(0, 500) : undefined
      });
    }
    const cleaned = Array.from(cleanedMap.values());
    if (cleaned.length === 0) {
      return res.status(400).json({ error: 'Mark at least one student before saving.' });
    }

    const ids = cleaned.map(r => r.studentId);
    const inClass = await prisma.student.findMany({
      where: { id: { in: ids }, classId: classIdInt, schoolId: req.schoolId },
      select: { id: true }
    });
    if (inClass.length !== ids.length) {
      return res.status(400).json({ error: 'Some students do not belong to this class. Refresh the sheet and try again.' });
    }

    // What was saved before, so we only alert parents about real changes and can log what changed.
    const previous = await prisma.attendanceRecord.findMany({
      where: { schoolId: req.schoolId, date: targetDate, studentId: { in: ids } },
      select: { studentId: true, status: true }
    });
    const prevMap = new Map(previous.map(p => [p.studentId, p.status]));
    const changes = cleaned
      .filter(r => prevMap.get(r.studentId) !== r.status)
      .map(r => ({ studentId: r.studentId, from: prevMap.get(r.studentId) || null, to: r.status }));
    const changedIds = new Set(changes.map(c => c.studentId));

    // We use a transaction because we might be updating many rows
    await prisma.$transaction(
      cleaned.map(record => {
        return prisma.attendanceRecord.upsert({
          where: {
            schoolId_studentId_date: {
              schoolId: req.schoolId,
              studentId: record.studentId,
              date: targetDate
            }
          },
          update: {
            status: record.status,
            notes: record.notes,
            classId: classIdInt,
          },
          create: {
            schoolId: req.schoolId,
            studentId: record.studentId,
            classId: parseInt(classId),
            academicSessionId: session.id,
            termId: term.id,
            date: targetDate,
            status: record.status,
            notes: record.notes
          }
        });
      })
    );

    // 4. Send alerts (non-blocking / background)
    res.json({ message: 'Attendance marked successfully' });

    // Alert parents only about real changes, and only for today's sheet (not for corrections to past days).
    const isTodaySheet = targetDate.getTime() === schoolToday().getTime();
    const markedRecords = isTodaySheet
      ? cleaned.filter(r => changedIds.has(r.studentId) && (r.status === 'absent' || r.status === 'present'))
      : [];
    if (markedRecords.length > 0) {
      // Process in background using an async IIFE or setImmediate
      (async () => {
        try {
          // Get school settings once
          const settings = await prisma.school.findUnique({
            where: { id: req.schoolId }
          });
          const schoolName = settings?.name || settings?.schoolName || 'School System';

          for (const record of markedRecords) {
            try {
              const student = await prisma.student.findFirst({
                where: { id: record.studentId, schoolId: req.schoolId },
                include: {
                  user: { select: { firstName: true, lastName: true } },
                  parent: { include: { user: { select: { email: true } } } },
                  classModel: { select: { name: true, arm: true } }
                }
              });

              if (!student) continue;
              if (!student.user) student.user = { firstName: student.name || `Student ${student.admissionNumber || student.id}`, lastName: '' };

              // ABSENCE ALERT
              if (record.status === 'absent') {
                // Email Alert
                if (student.parent?.user?.email) {
                  const { sendAbsenceAlert } = require('../services/emailService');
                  await sendAbsenceAlert({
                    parentEmail: student.parent.user.email,
                    studentName: `${student.user.firstName} ${student.user.lastName} ${student.middleName || ''}`.trim(),
                    date: targetDate.toLocaleDateString(),
                    className: `${student.classModel?.name} ${student.classModel?.arm || ''}`.trim(),
                    schoolName
                  }).catch(e => console.error('Absence email error:', e));
                }

                // SMS Alert
                if (student.parent?.phone) {
                  const { sendAbsenceSMS } = require('../services/smsService');
                  await sendAbsenceSMS({
                    phone: student.parent.phone,
                    studentName: student.user.firstName,
                    date: targetDate.toLocaleDateString(),
                    schoolName,
                    schoolId: req.schoolId
                  }).catch(e => console.error('Absence SMS error:', e));
                }

                // In-App Alert
                if (student.parent?.userId) {
                  await prisma.parentTeacherMessage.create({
                    data: {
                      schoolId: req.schoolId,
                      senderId: req.user.id,
                      receiverId: student.parent.userId,
                      senderRole: req.user.role,
                      studentId: student.id,
                      subject: 'Absence Notification',
                      message: `Automatic Alert: ${student.user.firstName} ${student.user.lastName} ${student.middleName || ''}`.trim() + ` was marked ABSENT today (${targetDate.toLocaleDateString()}).`,
                      messageType: 'attendance',
                      isRead: false
                    }
                  }).catch(e => console.error('In-app notification error:', e));
                }
              }

              // SAFE ARRIVAL ALERT
              if (record.status === 'present') {
                // Check if already notified today for arrival
                const existingArrivalMsg = await prisma.parentTeacherMessage.findFirst({
                  where: {
                    receiverId: student.parent?.userId,
                    studentId: student.id,
                    subject: 'Safe Arrival Alert',
                    createdAt: { gte: targetDate }
                  }
                });

                if (!existingArrivalMsg && student.parent?.userId) {
                  const arrivalTime = formatSchoolTime(new Date());

                  // In-App Notification
                  await prisma.parentTeacherMessage.create({
                    data: {
                      schoolId: req.schoolId,
                      senderId: req.user.id,
                      receiverId: student.parent.userId,
                      senderRole: req.user.role,
                      studentId: student.id,
                      subject: 'Safe Arrival Alert',
                      message: `${student.user.firstName} has arrived safely at school (${arrivalTime}).`,
                      messageType: 'attendance',
                      isRead: false
                    }
                  }).catch(e => console.error('In-app arrival notification error:', e));

                  // SMS Alert
                  if (settings?.enableSMS && student.parent.phone) {
                    const { sendArrivalSMS } = require('../services/smsService');
                    await sendArrivalSMS({
                      phone: student.parent.phone,
                      studentName: student.user.firstName,
                      time: arrivalTime,
                      schoolName,
                      schoolId: req.schoolId
                    }).catch(e => console.error('Arrival SMS error:', e));
                  }

                  // Email Alert
                  if (student.parent.user?.email) {
                    const { sendArrivalAlert } = require('../services/emailService');
                    await sendArrivalAlert({
                      parentEmail: student.parent.user.email,
                      studentName: student.user.firstName,
                      time: arrivalTime,
                      className: `${student.classModel?.name} ${student.classModel?.arm || ''}`.trim(),
                      schoolName
                    }).catch(e => console.error('Arrival email error:', e));
                  }
                }
              }
            } catch (err) {
              console.error('Error in alert processing individual student:', err);
            }
          }
        } catch (error) {
          console.error('Background alert processing major failure:', error);
        }
      })();
    }

    // Log the action
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'MARK_ATTENDANCE',
      resource: 'ATTENDANCE',
      details: {
        classId: parseInt(classId),
        date: targetDate,
        recordCount: cleaned.length,
        changedCount: changes.length,
        changes: changes.slice(0, 200)
      },
      ipAddress: req.ip
    });

  } catch (error) {
    console.error('Mark attendance error:', error);
    res.status(500).json({ error: 'Failed to mark attendance' });
  }
});

// 3. Get Student Stats (Summary)
router.get('/student/:studentId/summary', authenticate, requireStudentAccess(prisma), async (req, res) => {
  try {
    const { studentId } = req.params;
    const { session, term } = await getCurrentSessionAndTerm(req.schoolId);

    if (!session || !term) return res.json({ present: 0, absent: 0, late: 0, unmarked: 0, total: 0 });

    const stats = await prisma.attendanceRecord.groupBy({
      by: ['status'],
      where: {
        studentId: parseInt(studentId),
        schoolId: req.schoolId,
        academicSessionId: session.id,
        termId: term.id
      },
      _count: {
        status: true
      }
    });

    // Format: { present: 45, absent: 2, late: 1, unmarked: 3 }
    const summary = {
      present: 0,
      absent: 0,
      late: 0,
      excused: 0,
      unmarked: 0,
      total: 0
    };

    let studentRecordedDays = 0;
    stats.forEach(s => {
      if (summary[s.status] !== undefined) {
        summary[s.status] = s._count.status;
        studentRecordedDays += s._count.status;
      }
    });

    // Get the student's class to find total class attendance days
    const student = await prisma.student.findFirst({
      where: { id: parseInt(studentId), schoolId: req.schoolId },
      select: { classId: true }
    });

    if (student?.classId) {
      const classAttendanceDays = await prisma.attendanceRecord.groupBy({
        by: ['date'],
        where: {
          schoolId: req.schoolId,
          classId: student.classId,
          academicSessionId: session.id,
          termId: term.id
        }
      });
      const totalClassDays = classAttendanceDays.length;
      summary.unmarked = Math.max(0, totalClassDays - studentRecordedDays);
      summary.total = totalClassDays;
    } else {
      summary.total = studentRecordedDays;
    }

    res.json(summary);

  } catch (error) {
    console.error('Get student stats error:', error);
    res.status(500).json({ error: 'Failed to fetch student stats' });
  }
});

// Download attendance report (Admin/Principal only)
router.get('/download', authenticate, authorize(['admin', 'sub_admin', 'teacher', 'principal', 'attendance_admin', 'accountant', 'examination_officer']), async (req, res) => {
  try {
    const { classId, startDate, endDate, termId, sessionId } = req.query;

    // Build the where clause dynamically
    const where = { schoolId: req.schoolId };

    // TEACHER SCOPE CHECK
    if (req.user.role === 'teacher') {
      if (classId) {
        const classInfo = await prisma.class.findFirst({
          where: { id: parseInt(classId), schoolId: req.schoolId }
        });
        if (!classInfo || parseInt(classInfo.classTeacherId) !== parseInt(req.user.id)) {
          return res.status(403).json({ error: 'Unauthorized: You can only download records for your own class.' });
        }
        where.classId = parseInt(classId);
      } else {
        // Force filter to their assigned class if no classId provided
        const myClass = await prisma.class.findFirst({
          where: { classTeacherId: req.user.id, schoolId: req.schoolId }
        });
        if (!myClass) {
          return res.status(403).json({ error: 'You are not assigned to any class.' });
        }
        where.classId = myClass.id;
      }
    } else if (classId) {
      where.classId = parseInt(classId);
    }

    // SECTION SCOPE CHECK: sub-admins with section restrictions
    if (req.allowedClassIds && req.allowedClassIds.length > 0) {
      if (classId && !req.allowedClassIds.includes(parseInt(classId))) {
        return res.status(403).json({ error: 'Access Denied: This class is outside your assigned section scope.' });
      }
      if (!classId) {
        // Restrict download to their sections only
        where.classId = { in: req.allowedClassIds };
      }
    }

    if (termId) {
      where.termId = parseInt(termId);
    }

    if (sessionId) {
      where.academicSessionId = parseInt(sessionId);
    }

    // Date range filter
    if (startDate || endDate) {
      where.date = {};
      if (startDate) {
        where.date.gte = new Date(startDate);
      }
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999); // Include the end date
        where.date.lte = end;
      }
    }

    // Fetch attendance records with related data
    const records = await prisma.attendanceRecord.findMany({
      where,
      include: {
        student: {
          include: {
            user: { select: { firstName: true, lastName: true } },
            classModel: { select: { name: true, arm: true } }
          }
        },
        academicSession: { select: { name: true } },
        term: { select: { name: true } },
        class: { select: { name: true, arm: true } }
      },
      orderBy: [
        { date: 'desc' },
        { student: { user: { lastName: 'asc' } } }
      ]
    });

    // Convert to CSV format
    const csvHeader = 'Date,Student Name,Admission Number,Class,Session,Term,Status,Notes\n';

    const csvRows = records.map(record => {
      const date = record.date.toISOString().split('T')[0];
      if (!record.student.user) record.student.user = { firstName: record.student.name || `Student ${record.student.admissionNumber || record.student.id}`, lastName: '' };
      const studentName = `${record.student.user.firstName} ${record.student.user.lastName} ${record.student.middleName || ''}`.trim();
      const admissionNumber = record.student.admissionNumber || '';
      const className = `${record.class.name} ${record.class.arm || ''}`.trim();
      const session = record.academicSession.name;
      const term = record.term.name;
      const status = record.status;
      const notes = (record.notes || '').replace(/,/g, ';'); // Replace commas in notes

      return `${date},"${studentName}",${admissionNumber},"${className}",${session},${term},${status},"${notes}"`;
    });

    const csv = csvHeader + csvRows.join('\n');

    // Set headers for file download
    const filename = `attendance_${Date.now()}.csv`;
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);

    // Log the download
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'DOWNLOAD',
      resource: 'ATTENDANCE_RECORDS',
      details: {
        filters: req.query
      },
      ipAddress: req.ip
    });

  } catch (error) {
    console.error('Download attendance error:', error);
    res.status(500).json({ error: 'Failed to download attendance records' });
  }
});

// Security codes for the QR of cards (see utils/scanCode.js).
// Administrators can get codes for any number in their school; everybody else only for their own number.
const CARD_ADMIN_ROLES = ['admin', 'sub_admin', 'principal', 'attendance_admin'];
router.post('/card-codes', authenticate, async (req, res) => {
  try {
    const ids = req.body && req.body.ids;
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 2000) {
      return res.status(400).json({ error: 'Send between 1 and 2000 numbers' });
    }
    if (ids.some(i => typeof i !== 'string' || i.trim() === '' || i.trim().length > 64)) {
      return res.status(400).json({ error: 'Every number must be text of at most 64 characters' });
    }

    let allowed = null; // null = any number of this school
    if (!CARD_ADMIN_ROLES.includes(req.user.role)) {
      const [student, teacher, user] = await Promise.all([
        prisma.student.findFirst({ where: { userId: req.user.id, schoolId: req.schoolId }, select: { admissionNumber: true } }),
        prisma.teacher.findFirst({ where: { userId: req.user.id, schoolId: req.schoolId }, select: { staffId: true } }),
        prisma.user.findFirst({ where: { id: req.user.id, schoolId: req.schoolId }, select: { username: true, email: true } })
      ]);
      allowed = new Set([student?.admissionNumber, teacher?.staffId, user?.username, user?.email]
        .filter(Boolean).map(v => String(v).trim().toLowerCase()));
    }

    const codes = {};
    for (const raw of ids) {
      const id = raw.trim();
      if (allowed && !allowed.has(id.toLowerCase())) continue;
      codes[raw] = makeScanCode(req.schoolId, id);
    }
    res.json({ codes });
  } catch (error) {
    console.error('[CARD CODES ERROR]', error);
    res.status(500).json({ error: 'Could not prepare the card codes' });
  }
});

// 4. Student Scan (Safe-Arrival Notification)
router.post('/scan', authenticate, authorize(GATE_ROLES), async (req, res) => {
  try {
    const rawId = req.body && req.body.admissionNumber;
    // A card's QR holds NUMBER~CODE (80 characters at most); a typed or reader-entered number is shorter
    if (typeof rawId !== 'string' || rawId.trim() === '' || rawId.trim().length > 96) {
      return res.status(400).json({ error: 'Invalid ID', message: 'Scan or type a valid ID.' });
    }
    const parsed = parseScanCode(rawId);
    if (!parsed.id || parsed.id.length > 64) {
      return res.status(400).json({ error: 'Invalid ID', message: 'Scan or type a valid ID.' });
    }
    // Where the text came from: the camera, a hand-held reader or the keyboard. Only the camera path can be fed a made-up QR.
    const source = req.body.source === 'camera' ? 'camera' : 'typed';
    if (parsed.signed && !isValidScanCode(req.schoolId, parsed.id, parsed.code)) {
      // A code that is present but wrong is never treated as a plain number
      return res.status(400).json({ error: 'Invalid card', message: 'This card\'s security code is not valid. Check the printed number or reprint the card.' });
    }
    const unsignedCamera = !parsed.signed && source === 'camera';
    if (unsignedCamera && process.env.REQUIRE_SIGNED_CAMERA === 'true') {
      return res.status(400).json({ error: 'Unsigned card', message: 'This is an old card without a security code. Reprint it, or type the number.' });
    }
    // The number is compared without regard to upper or lower case, so cards still work for numbers typed or imported in mixed case
    const scannedId = parsed.id;
    const sameId = { equals: scannedId, mode: 'insensitive' };

    // 0. HOLIDAY / WEEKEND CHECK
    const today = schoolToday();
    const dayOfWeek = today.getUTCDay();

    const schoolSettings = await prisma.school.findUnique({
      where: { id: req.schoolId },
      select: { weekendDays: true, name: true, staffExpectedArrivalTime: true, enableSMS: true, staffClockInMode: true, authorizedIP: true }
    });
    const weekendDaysRaw = schoolSettings?.weekendDays || "";
    const weekendIndices = weekendDaysRaw.split(',')
      .map(n => n.trim())
      .filter(n => n !== "")
      .map(n => parseInt(n));

    const holidayRecord = await prisma.schoolHoliday.findFirst({
      where: { schoolId: req.schoolId, date: today }
    });

    if (holidayRecord || weekendIndices.includes(dayOfWeek)) {
      const reason = holidayRecord ? `Holiday: ${holidayRecord.name}` : "Weekend";
      return res.status(403).json({
        error: 'School is closed',
        message: `Attendance is not recorded on ${reason}.`
      });
    }

    const { session, term } = await getCurrentSessionAndTerm(req.schoolId);
    if (!session || !term) {
      return res.status(400).json({ error: 'No active academic session or term found' });
    }

    // 1. Find the student
    const student = await prisma.student.findFirst({
      where: {
        schoolId: req.schoolId,
        admissionNumber: sameId
      },
      include: {
        user: { select: { firstName: true, lastName: true } },
        classModel: true,
        parent: { include: { user: { select: { email: true, firstName: true } } } }
      }
    });

    if (student && !student.user) student.user = { firstName: student.name || `Student ${student.admissionNumber || student.id}`, lastName: '' };

    // 4. Handle Scan (Student or Staff)
    if (!student) {
      // Step 1: Check Teacher.staffId
      const teacherByStaffId = await prisma.teacher.findFirst({
        where: { schoolId: req.schoolId, staffId: sameId },
        include: { user: true }
      });

      let staffUser = teacherByStaffId?.user;

      if (!staffUser) {
        // Step 2: Fallback to User.username or User.email
        staffUser = await prisma.user.findFirst({
          where: {
            schoolId: req.schoolId,
            role: { notIn: NON_STAFF_ROLES },
            OR: [
              { username: sameId },
              { email: sameId }
            ]
          }
        });
      }

      if (staffUser) {
        // Only admin-level scanners and gate staff may clock STAFF in; teachers can scan students only.
        if (!STAFF_SCAN_ROLES.includes(req.user.role)) {
          return res.status(403).json({
            error: 'Not allowed',
            message: 'Only the admin, principal, attendance officer or gate staff can scan staff members.'
          });
        }
        // Nobody clocks themselves in through the scanner (admin and principal have their own check-in).
        if (staffUser.id === req.user.id && !['admin', 'principal'].includes(req.user.role)) {
          return res.status(403).json({
            error: 'Not allowed',
            message: 'You cannot clock yourself in. Ask another staff member to scan you.'
          });
        }

        // Check if user is active
        if (!staffUser.isActive) {
          return res.status(403).json({ 
            error: 'Account inactive', 
            message: `${staffUser.firstName}'s staff account is deactivated. Please contact the administration.` 
          });
        }

        const staffSettings = await prisma.school.findUnique({
          where: { id: req.schoolId },
          select: { staffExpectedArrivalTime: true, staffClockInMode: true, authorizedIP: true }
        });

        // Network restriction (same setting as the staff self check-in: "Office Network Only")
        if (staffSettings?.staffClockInMode === 'ip_locked' && staffSettings.authorizedIP) {
          if (!ipAllowed(req, staffSettings.authorizedIP)) {
            console.warn(`[SCAN WARNING] Network restriction: staff scan for ${staffUser.id} from unauthorized address`);
            return res.status(403).json({
              error: 'Unauthorized Location',
              message: 'Staff scanning is only allowed from the school network.'
            });
          }
        }

        const checkInTime = new Date();
        const expectedArrivalTime = staffSettings?.staffExpectedArrivalTime || '07:00';
        const lateMinutes = calculateLateMinutes(checkInTime, expectedArrivalTime) || 0;
        const status = determineStaffStatus(checkInTime, lateMinutes);

        // Check if already scanned today
        const existingStaffRecord = await prisma.staffAttendance.findUnique({
          where: {
            schoolId_userId_date: {
              schoolId: req.schoolId,
              userId: staffUser.id,
              date: today
            }
          }
        });

        const alreadyStaff = (record) => res.status(400).json({
          error: 'User already scanned today',
          alreadyScanned: true,
          arrivedAt: record && record.checkInTime ? formatSchoolTime(record.checkInTime) : null,
          message: `${staffUser.firstName} already arrived${record && record.checkInTime ? ` at ${formatSchoolTime(record.checkInTime)}` : ''}`
        });

        if (existingStaffRecord && existingStaffRecord.checkInTime) {
          return alreadyStaff(existingStaffRecord);
        }

        try {
          // Only one request can write the arrival: either we create the day's record, or we fill in a record
          // that has no check-in yet. A second scan at the same moment finds nothing to change.
          let won = false;
          if (existingStaffRecord) {
            const changed = await prisma.staffAttendance.updateMany({
              where: { id: existingStaffRecord.id, checkInTime: null },
              data: { checkInTime, status, lateMinutes: Math.floor(lateMinutes) }
            });
            won = changed.count > 0;
          } else {
            try {
              await prisma.staffAttendance.create({
                data: {
                  schoolId: req.schoolId,
                  userId: staffUser.id,
                  date: today,
                  checkInTime,
                  status,
                  lateMinutes: Math.floor(lateMinutes)
                }
              });
              won = true;
            } catch (createError) {
              if (createError && createError.code !== 'P2002') throw createError;
            }
          }
          if (!won) {
            const current = await prisma.staffAttendance.findUnique({
              where: { schoolId_userId_date: { schoolId: req.schoolId, userId: staffUser.id, date: today } }
            });
            return alreadyStaff(current);
          }

          logAction({
            schoolId: req.schoolId,
            userId: req.user.id,
            action: 'STAFF_SCAN_ARRIVAL',
            resource: 'STAFF_ATTENDANCE',
            details: { staffUserId: staffUser.id, status, lateMinutes },
            ipAddress: req.ip
          });

          return res.json({
            message: `${staffUser.firstName} (Staff) arrival logged`,
            isStaff: true,
            unsignedCard: unsignedCamera,
            staff: {
              name: `${staffUser.firstName} ${staffUser.lastName}`,
              role: staffUser.role,
              status,
              isLate: status === 'late',
              lateMinutes: Math.floor(lateMinutes)
            }
          });
        } catch (dbError) {
          console.error('[SCAN ERROR] Database error during staff attendance save:', dbError);
          return res.status(500).json({ error: 'Database error', message: 'Failed to save staff attendance record.' });
        }
      }

      return res.status(404).json({ error: 'ID not recognized (not a student or staff)' });
    }

    // 2. Mark Attendance
    const studentName = student.user?.firstName || student.name || 'Student';

    // Only students who are currently enrolled arrive at the gate
    if (student.status && student.status !== 'active') {
      return res.status(403).json({
        error: 'Student not active',
        message: `${studentName} is not an active student (status: ${student.status}). No attendance was recorded.`
      });
    }

    const recordKey = { schoolId_studentId_date: { schoolId: req.schoolId, studentId: student.id, date: today } };
    const existingStudentRecord = await prisma.attendanceRecord.findUnique({ where: recordKey });

    const alreadyStudent = (record) => res.status(400).json({
      error: 'Student already scanned today',
      alreadyScanned: true,
      arrivedAt: record && (record.updatedAt || record.createdAt) ? formatSchoolTime(record.updatedAt || record.createdAt) : null,
      message: `${studentName} already arrived today.`
    });

    // Present or late means the student is already in. An excused day is a decision somebody made, so it is not overwritten.
    if (existingStudentRecord && ['present', 'late'].includes(existingStudentRecord.status)) {
      return alreadyStudent(existingStudentRecord);
    }
    if (existingStudentRecord && existingStudentRecord.status === 'excused') {
      return res.status(409).json({
        error: 'Student excused today',
        message: `${studentName} is marked excused today. Change it in the attendance register if the student has arrived.`
      });
    }

    // Only one request can record the arrival (and send the parent alerts): either it creates the day's record,
    // or it changes a record that is still "absent". A second scan at the same moment changes nothing.
    let won = false;
    if (existingStudentRecord) {
      const changed = await prisma.attendanceRecord.updateMany({
        where: { id: existingStudentRecord.id, status: { notIn: ['present', 'late', 'excused'] } },
        data: { status: 'present', notes: 'Arrived via scan' }
      });
      won = changed.count > 0;
    } else {
      try {
        await prisma.attendanceRecord.create({
          data: {
            schoolId: req.schoolId,
            studentId: student.id,
            classId: student.classId,
            academicSessionId: session.id,
            termId: term.id,
            date: today,
            status: 'present',
            notes: 'Arrived via scan'
          }
        });
        won = true;
      } catch (createError) {
        if (!createError || createError.code !== 'P2002') throw createError;
      }
    }
    if (!won) {
      return alreadyStudent(await prisma.attendanceRecord.findUnique({ where: recordKey }));
    }

    // 3. Trigger Notification (Non-blocking)
    const schoolName = schoolSettings?.name || schoolSettings?.schoolName || 'Your School';

    if (student.parent?.userId) {
      const arrivalTime = formatSchoolTime(new Date());

      // In-App Notification
      await prisma.parentTeacherMessage.create({
        data: {
          schoolId: req.schoolId,
          senderId: req.user.id,
          receiverId: student.parent.userId,
          senderRole: req.user.role,
          studentId: student.id,
          subject: 'Safe Arrival Alert',
          message: `${student.user?.firstName || student.name || 'Student'} has arrived safely at school today (${arrivalTime}).`,
          messageType: 'attendance',
          isRead: false
        }
      }).catch(e => console.error('In-app notification error:', e));

      // SMS Alert (if enabled)
      if (schoolSettings?.enableSMS && student.parent.phone) {
        const { sendArrivalSMS } = require('../services/smsService');
        sendArrivalSMS({
          phone: student.parent.phone,
          studentName: student.user?.firstName || student.name || 'Student',
          time: arrivalTime,
          schoolName,
          schoolId: req.schoolId
        }).catch(e => console.error('Arrival SMS error:', e));
      }

      // Email Alert
      if (student.parent.user?.email) {
        const { sendArrivalAlert } = require('../services/emailService');
        sendArrivalAlert({
          parentEmail: student.parent.user.email,
          studentName: student.user?.firstName || student.name || 'Student',
          time: arrivalTime,
          className: student.classModel?.name || 'N/A',
          schoolName
        }).catch(e => console.error('Arrival email error:', e));
      }
    }

    res.json({
      message: `${student.user?.firstName || student.name || 'Student'} arrival logged successfully`,
      unsignedCard: unsignedCamera,
      student: {
        name: `${student.user?.firstName || student.name || 'Student'} ${student.user?.lastName || ''}`.trim(),
        class: student.classModel?.name,
        admissionNumber: student.admissionNumber
      }
    });

    // Log the action
    logAction({
      schoolId: req.schoolId,
      userId: req.user.id,
      action: 'SCAN_ARRIVAL',
      resource: 'ATTENDANCE',
      details: {
        studentId: student.id,
        admissionNumber: student.admissionNumber
      },
      ipAddress: req.ip
    });

  } catch (error) {
    console.error('Scan arrival error:', error);
    res.status(500).json({ error: 'Failed to process arrival scan' });
  }
});

// 5. Get Arrival Statistics for Gate Scanner
router.get('/arrival-stats', authenticate, authorize(GATE_ROLES), async (req, res) => {
  try {
    const { days = 5 } = req.query;
    const numDays = parseInt(days);

    // Generate dates for the last N days
    const dailyStats = [];
    const classes = await prisma.class.findMany({
      where: { schoolId: req.schoolId },
      include: {
        _count: {
          select: { students: true }
        }
      },
      orderBy: { name: 'asc' }
    });

    const staffTotal = await prisma.user.count({
      where: {
        schoolId: req.schoolId,
        role: { in: ['teacher', 'admin', 'principal', 'accountant'] },
        isActive: true
      }
    });

    const school = await prisma.school.findUnique({
      where: { id: req.schoolId },
      select: { weekendDays: true }
    });

    for (let i = 0; i < numDays; i++) {
      const date = new Date(schoolToday().getTime() - i * 24 * 60 * 60 * 1000);

      // 1. Get Student Stats per Class for this date
      const studentArrivals = await prisma.attendanceRecord.groupBy({
        by: ['classId'],
        where: {
          schoolId: req.schoolId,
          date: date,
          status: 'present'
        },
        _count: {
          studentId: true
        }
      });

      const studentArrivalMap = new Map();
      studentArrivals.forEach(a => studentArrivalMap.set(a.classId, a._count.studentId));

      const studentStats = classes.map(c => {
        const scanned = studentArrivalMap.get(c.id) || 0;
        const total = c._count.students;
        return {
          classId: c.id,
          className: `${c.name} ${c.arm || ''}`.trim(),
          total,
          scanned,
          unscanned: Math.max(0, total - scanned)
        };
      });

      // 2. Get Staff Stats for this date
      const staffArrivals = await prisma.staffAttendance.count({
        where: {
          schoolId: req.schoolId,
          date: date,
          checkInTime: { not: null }
        }
      });

      const staffStats = {
        total: staffTotal,
        scanned: staffArrivals,
        unscanned: Math.max(0, staffTotal - staffArrivals)
      };

      // Check for holiday/weekend
      const holidayRecord = await prisma.schoolHoliday.findUnique({
        where: {
          schoolId_date: {
            schoolId: req.schoolId,
            date: date
          }
        }
      });
      const weekendDaysRaw = school.weekendDays ?? "0,6";
      const weekendDays = weekendDaysRaw.split(',')
        .map(d => d.trim())
        .filter(d => d !== "")
        .map(d => parseInt(d));
      const isWeekend = weekendDays.includes(date.getUTCDay());
      const isHoliday = !!holidayRecord || isWeekend;
      const holidayName = holidayRecord?.name || (isWeekend ? 'Weekend' : null);

      // Only add to dailyStats if there was any scanning activity (staff or students) 
      // OR if it's today
      if (staffArrivals > 0 || studentArrivals.length > 0 || i === 0) {
        dailyStats.push({
          date: date.toISOString(),
          isHoliday,
          holidayName,
          studentStats,
          staffStats
        });
      }
    }

    res.json(dailyStats);

  } catch (error) {
    console.error('Get arrival stats error:', error);
    res.status(500).json({ error: 'Failed to fetch arrival statistics' });
  }
});

module.exports = router;
