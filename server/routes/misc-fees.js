const express = require('express');
const router = express.Router();
const { sectionClassParam, sectionStudentParam } = require('../middleware/auth');
router.param('classId', sectionClassParam);
router.param('studentId', sectionStudentParam);
const prisma = require('../db');
const { authenticate, authorize } = require('../middleware/auth');
const { isStaff, familyScope, staffOnly, requireStudentAccess } = require('../utils/access');

// Get all miscellaneous fees
router.get('/', authenticate, async (req, res) => {
  try {
    const { sessionId, termId } = req.query;

    const where = { schoolId: parseInt(req.schoolId) };
    if (sessionId) where.academicSessionId = parseInt(sessionId);
    if (termId) where.termId = parseInt(termId);

    const fees = await prisma.miscellaneousFee.findMany({
      where,
      include: {
        AcademicSession: true,
        Term: true
      },
      orderBy: { createdAt: 'desc' }
    });

    // Parse classIds from JSON string
    const formattedFees = fees.map(fee => ({
      ...fee,
      classIds: JSON.parse(fee.classIds || '[]')
    }));

    res.json(formattedFees);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create new miscellaneous fee
router.post('/', authenticate, authorize(['admin', 'superadmin', 'accountant']), async (req, res) => {
  try {
    const { title, description, amount, isCompulsory, classIds, academicSessionId, termId } = req.body;

    const fee = await prisma.miscellaneousFee.create({
      data: {
        schoolId: parseInt(req.schoolId),
        title,
        description,
        amount: parseFloat(amount),
        isCompulsory: !!isCompulsory,
        classIds: JSON.stringify(classIds || []),
        academicSessionId: academicSessionId ? parseInt(academicSessionId) : null,
        termId: termId ? parseInt(termId) : null,
        updatedAt: new Date()
      }
    });

    res.status(201).json({
      ...fee,
      classIds: JSON.parse(fee.classIds)
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update miscellaneous fee
router.put('/:id', authenticate, authorize(['admin', 'superadmin', 'accountant']), async (req, res) => {
  try {
    const { id } = req.params;
    const { title, description, amount, isCompulsory, classIds, academicSessionId, termId } = req.body;

    const fee = await prisma.miscellaneousFee.update({
      where: {
        id: parseInt(id),
        schoolId: parseInt(req.schoolId)
      },
      data: {
        title,
        description,
        amount: parseFloat(amount),
        isCompulsory: !!isCompulsory,
        classIds: JSON.stringify(classIds || []),
        academicSessionId: academicSessionId ? parseInt(academicSessionId) : null,
        termId: termId ? parseInt(termId) : null,
        updatedAt: new Date()
      }
    });

    res.json({
      ...fee,
      classIds: JSON.parse(fee.classIds)
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete miscellaneous fee
router.delete('/:id', authenticate, authorize(['admin', 'superadmin', 'accountant']), async (req, res) => {
  try {
    const { id } = req.params;

    await prisma.miscellaneousFee.delete({
      where: {
        id: parseInt(id),
        schoolId: parseInt(req.schoolId)
      }
    });

    res.json({ message: 'Fee deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get detailed analytics (per fee, per class, per student)
router.get('/detailed-analytics', authenticate, staffOnly, async (req, res) => {
  try {
    const { sessionId, termId } = req.query;

    const where = { schoolId: parseInt(req.schoolId) };
    if (sessionId) where.academicSessionId = parseInt(sessionId);
    if (termId) where.termId = parseInt(termId);

    const fees = await prisma.miscellaneousFee.findMany({
      where,
      include: { MiscellaneousFeePayment: { include: { Student: { include: { user: {
                  select: { firstName: true, lastName: true }
                }
              }
            }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    const classes = await prisma.class.findMany({
      where: { schoolId: parseInt(req.schoolId) },
      include: {
        students: {
          include: {
            user: {
              select: { firstName: true, lastName: true }
            }
          }
        }
      }
    });

    const detailedData = fees.map(fee => {
      const classIds = JSON.parse(fee.classIds || '[]');
      const applicableClasses = classes.filter(c => classIds.includes(c.id.toString()));

      const classesData = applicableClasses.map(cls => {
        const studentsInClass = cls.students.map(student => {
          const studentPayments = fee.MiscellaneousFeePayment.filter(p => p.studentId === student.id);
          const totalPaid = studentPayments.reduce((sum, p) => sum + p.amount, 0);
          return {
            id: student.id,
            name: student.user ? `${student.user.firstName} ${student.user.lastName}` : (student.name || student.admissionNumber || 'Student'),
            admissionNumber: student.admissionNumber,
            totalPaid,
            balance: fee.amount - totalPaid,
            payments: studentPayments.map(p => ({
              id: p.id,
              amount: p.amount,
              date: p.paymentDate,
              method: p.paymentMethod,
              receiptNumber: p.receiptNumber
            }))
          };
        });

        const totalExpected = fee.amount * cls.students.length;
        const totalReceived = studentsInClass.reduce((sum, s) => sum + s.totalPaid, 0);

        return {
          id: cls.id,
          name: cls.name,
          arm: cls.arm,
          totalExpected,
          totalReceived,
          outstanding: totalExpected - totalReceived,
          students: studentsInClass
        };
      });

      const totalExpected = classesData.reduce((sum, c) => sum + c.totalExpected, 0);
      const totalReceived = classesData.reduce((sum, c) => sum + c.totalReceived, 0);

      return {
        id: fee.id,
        title: fee.title,
        amount: fee.amount,
        isCompulsory: fee.isCompulsory,
        totalExpected,
        totalReceived,
        outstanding: totalExpected - totalReceived,
        classes: classesData
      };
    });

    // Patch: Ensure student.user exists to prevent frontend crashes
    const patchedData = detailedData.map(fee => ({
      ...fee,
      classes: fee.classes.map(cls => ({
        ...cls,
        students: cls.students.map(student => ({
          ...student,
          user: student.user || { firstName: 'Student', lastName: '' }
        }))
      }))
    }));

    res.json(patchedData);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get analytics (total expected, received, outstanding)
router.get('/analytics', authenticate, staffOnly, async (req, res) => {
  try {
    const fees = await prisma.miscellaneousFee.findMany({
      where: { schoolId: parseInt(req.schoolId) },
      include: { MiscellaneousFeePayment: true }
    });

    const classes = await prisma.class.findMany({
      where: { schoolId: parseInt(req.schoolId) },
      include: {
        students: true
      }
    });

    let totalExpected = 0;
    let totalReceived = 0;

    fees.forEach(fee => {
      const classIds = JSON.parse(fee.classIds || '[]');

      // Calculate expected amount based on assigned classes
      const relevantClasses = classes.filter(c => classIds.includes(c.id.toString()));
      const studentCount = relevantClasses.reduce((sum, c) => sum + c.students.length, 0);

      totalExpected += fee.amount * studentCount;

      // Calculate received amount
      const received = fee.MiscellaneousFeePayment.reduce((sum, payment) => sum + payment.amount, 0);
      totalReceived += received;
    });

    const outstanding = totalExpected - totalReceived;

    res.json({
      totalExpected,
      totalReceived,
      outstanding
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get student's misc fee obligations
router.get('/student/:studentId', authenticate, requireStudentAccess(prisma), async (req, res) => {
  try {
    const { studentId } = req.params;

    const student = await prisma.student.findUnique({
      where: { id: parseInt(studentId) }
    });

    if (!student || student.schoolId !== parseInt(req.schoolId)) {
      return res.status(404).json({ error: 'Student not found' });
    }

    // Get all fees applicable to this student's class
    const fees = await prisma.miscellaneousFee.findMany({
      where: { schoolId: parseInt(req.schoolId) },
      include: { MiscellaneousFeePayment: { where: { studentId: parseInt(studentId) } } }
    });

    const applicableFees = fees.filter(fee => {
      const classIds = JSON.parse(fee.classIds || '[]');
      return classIds.includes(student.classId?.toString());
    }).map(fee => {
      const totalPaid = fee.MiscellaneousFeePayment.reduce((sum, p) => sum + p.amount, 0);
      return {
        id: fee.id,
        title: fee.title,
        description: fee.description,
        amount: fee.amount,
        isCompulsory: fee.isCompulsory,
        paid: totalPaid,
        balance: fee.amount - totalPaid,
        payments: fee.MiscellaneousFeePayment
      };
    });

    res.json(applicableFees);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Record payment
router.post('/payments', authenticate, authorize(['admin', 'superadmin', 'accountant']), async (req, res) => {
  try {
    const { studentId, feeId, amount, paymentMethod, receiptNumber } = req.body;

    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ error: 'A valid positive payment amount is required' });
    }

    const payment = await prisma.miscellaneousFeePayment.create({
      data: {
        schoolId: parseInt(req.schoolId),
        studentId: parseInt(studentId),
        feeId: parseInt(feeId),
        amount: parsedAmount,
        paymentMethod,
        receiptNumber,
        recordedBy: req.user.id
      },
      include: { Student: { include: { user: true } }, MiscellaneousFee: true }
    });

    // Patch: Ensure student.user exists to prevent frontend crashes in older versions
    const patchedPayment = {
      ...payment,
      student: {
        ...payment.Student,
        user: payment.Student?.user || { firstName: 'Student', lastName: '' }
      },
      fee: payment.MiscellaneousFee
    };

    res.status(201).json(patchedPayment);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get payment history
router.get('/payments', authenticate, async (req, res) => {
  try {
    const { studentId, feeId } = req.query;

    const where = { schoolId: parseInt(req.schoolId) };
    if (studentId) where.studentId = parseInt(studentId);
    if (feeId) where.feeId = parseInt(feeId);
    // Students and parents only ever see their own payments
    if (!isStaff(req.user)) where.Student = familyScope(req.user);

    const payments = await prisma.miscellaneousFeePayment.findMany({
      where,
      include: { Student: { include: { user: true } }, MiscellaneousFee: true },
      orderBy: { createdAt: 'desc' }
    });

    // Patch: Ensure student.user exists to prevent frontend crashes in older versions
    const patchedPayments = payments.map(p => ({
      ...p,
      student: {
        ...p.Student,
        user: p.Student?.user || { firstName: 'Student', lastName: '' }
      },
      fee: p.MiscellaneousFee
    }));

    res.json(patchedPayments);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete payment
router.delete('/payments/:id', authenticate, authorize(['admin', 'superadmin', 'accountant']), async (req, res) => {
  try {
    const { id } = req.params;

    await prisma.miscellaneousFeePayment.delete({
      where: {
        id: parseInt(id),
        schoolId: parseInt(req.schoolId)
      }
    });

    res.json({ message: 'Payment deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get receipt data
router.get('/receipt/:paymentId', authenticate, async (req, res) => {
  try {
    const { paymentId } = req.params;

    const payment = await prisma.miscellaneousFeePayment.findUnique({
      where: { id: parseInt(paymentId) },
      include: { Student: { include: { user: true, classModel: true } }, MiscellaneousFee: true, School: true }
    });

    if (!payment || payment.schoolId !== parseInt(req.schoolId)) {
      return res.status(404).json({ error: 'Payment not found' });
    }

    if (!isStaff(req.user)) {
      const own = await prisma.student.findFirst({
        where: { id: payment.studentId, schoolId: parseInt(req.schoolId), ...familyScope(req.user) },
        select: { id: true }
      });
      if (!own) return res.status(404).json({ error: 'Payment not found' });
    }

    // Patch: Ensure student.user exists to prevent frontend crashes in older versions
    const patchedPayment = {
      ...payment,
      student: {
        ...payment.Student,
        user: payment.Student?.user || { firstName: 'Student', lastName: '' }
      },
      fee: payment.MiscellaneousFee,
      school: payment.School
    };

    res.json(patchedPayment);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
