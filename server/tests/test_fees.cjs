// Tuition: month maths, statements, input checks and the routes with a mocked database.
const http = require('http');
const express = require('express');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const S = require('path').join(__dirname, '..') + '/';
const reg = (p, exp) => { require.cache[require.resolve(p)] = { id: p, filename: p, loaded: true, exports: exp }; };

const payments = []; let pid = 1;
const students = [
  { id: 1, classId: 1, admissionNumber: 'A1', parentPhone: '08031234567', parentGuardianPhone: null, parentGuardianName: 'Mrs Bello', user: { firstName: 'Aisha', lastName: 'Bello' }, parent: null, status: 'active' },
  { id: 2, classId: 1, admissionNumber: 'A2', parentPhone: null, parentGuardianPhone: null, parentGuardianName: null, user: { firstName: 'Bashir', lastName: 'Danjuma' }, parent: null, status: 'active' }
];
let plan = { classId: 1, monthlyAmount: 5000, startMonth: '2026-10' };
const overrides = [{ studentId: 2, monthlyAmount: 0 }];
const prisma = {
  class: { findFirst: async ({ where }) => (where.id === 1 ? { id: 1 } : null), findMany: async () => [{ id: 1, name: 'Hifz', arm: 'A', quranFeePlan: plan }] },
  student: { findFirst: async ({ where }) => students.find(s => s.id === where.id) || null, findMany: async () => students },
  school: { findUnique: async () => ({ name: 'Al-Huda' }) },
  quranFeePlan: { findFirst: async () => plan, upsert: async ({ create, update }) => { plan = { ...plan, ...create, ...update }; return plan; } },
  quranStudentFee: { findFirst: async ({ where }) => overrides.find(o => o.studentId === where.studentId) || null, findMany: async () => overrides, upsert: async ({ create }) => create, deleteMany: async () => ({}) },
  quranFeePayment: {
    create: async ({ data }) => { const r = { id: pid++, voidedAt: null, ...data }; payments.push(r); return r; },
    update: async ({ where, data }) => Object.assign(payments.find(p => p.id === where.id), data),
    findFirst: async ({ where }) => payments.find(p => p.id === where.id) || null,
    findMany: async ({ where }) => payments.filter(p => (!where.studentId || (where.studentId.in ? where.studentId.in.includes(p.studentId) : p.studentId === where.studentId)))
  },
  auditLog: { create: async () => ({}) }
};
reg(S + 'db.js', prisma);
const factory = require(S + 'routes/quran-fees.js');
const { validPeriod, monthsBetween, monthlyDue, buildStatement, readPayment, readPlan } = factory.helpers;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

// ---- maths
ok(monthsBetween('2026-10', '2027-01').join() === '2026-10,2026-11,2026-12,2027-01', 'months run across a year end');
ok(monthsBetween('2026-12', '2026-10').length === 0, 'end before start is empty');
ok(validPeriod('2026-12') && !validPeriod('2026-13') && !validPeriod('2026-1') && !validPeriod(null), 'period format');
ok(monthlyDue({ planAmount: 5000, override: null, startMonth: '2026-10' }, '2026-09') === 0, 'nothing is charged before the start month');
ok(monthlyDue({ planAmount: 5000, override: 0, startMonth: '2026-10' }, '2026-11') === 0, 'a zero amount means free');
ok(monthlyDue({ planAmount: 5000, override: 2500, startMonth: '2026-10' }, '2026-11') === 2500, 'student amount beats the halaqah amount');
let st = buildStatement({ planAmount: 5000, override: null, startMonth: '2026-10', payments: [{ period: '2026-10', amount: 5000 }, { period: '2026-11', amount: 2000 }], upto: '2026-12' });
ok(st.totalDue === 15000 && st.totalPaid === 7000 && st.outstanding === 8000, 'statement totals: ' + JSON.stringify([st.totalDue, st.totalPaid, st.outstanding]));
ok(st.rows.length === 3 && st.rows[1].balance === 3000, 'month rows');
st = buildStatement({ planAmount: 5000, override: null, startMonth: '2026-10', payments: [{ period: '2026-10', amount: 5000, voidedAt: new Date() }], upto: '2026-10' });
ok(st.totalPaid === 0 && st.outstanding === 5000, 'a voided payment does not count');
st = buildStatement({ planAmount: 5000, override: null, startMonth: '2026-10', payments: [{ period: '2026-10', amount: 8000 }], upto: '2026-10' });
ok(st.balance === -3000 && st.outstanding === 0, 'overpayment is credit, not debt');
st = buildStatement({ planAmount: 0, override: null, startMonth: null, payments: [], upto: '2026-10' });
ok(st.rows.length === 0 && st.outstanding === 0, 'no plan means nothing owed');
st = buildStatement({ planAmount: 5000, override: null, startMonth: '2026-10', payments: [], upto: '2026-09' });
ok(st.outstanding === 0, 'before the start month nothing is owed');
ok(readPayment({ studentId: 1, period: '2026-12', amount: '-5' }).error, 'negative amount refused');
ok(readPayment({ studentId: 1, period: '2026-12', amount: 0 }).error, 'zero amount refused');
ok(readPayment({ studentId: 1, period: '2026-12', amount: 1e9 }).error, 'huge amount refused');
ok(readPayment({ studentId: 1, period: 'Dec', amount: 5 }).error, 'bad month refused');
ok(readPayment({ studentId: 1, period: '2026-12', amount: 5, paidAt: '2999-01-01' }).error, 'future date refused');
ok(readPayment({ studentId: 1, period: '2026-12', amount: 100.456, method: 'bitcoin' }).value.amount === 100.46 && readPayment({ studentId: 1, period: '2026-12', amount: 1, method: 'bitcoin' }).value.method === 'cash', 'rounded to kobo, unknown method becomes cash');
ok(readPlan({ monthlyAmount: -1, startMonth: '2026-10' }).error && readPlan({ monthlyAmount: 5, startMonth: '10' }).error, 'plan checks');

// ---- routes
const ctx = { recordsReadGuard: (req, res, next) => (req.user.role === 'parent' && req.params.studentId !== '1' ? res.status(403).json({ error: 'not your child' }) : next()) };
const app = express(); app.use(cookieParser()); app.use(express.json());
app.use('/q', factory(ctx));
const srv = app.listen(0);
const tok = (role, id = 9) => jwt.sign({ id, role, schoolId: 1 }, process.env.JWT_SECRET || 'x');
const call = (method, path, token, body) => new Promise(rs => {
  const q = http.request({ port: srv.address().port, path, method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) } }, res => { let t = ''; res.on('data', c => t += c); res.on('end', () => { let b; try { b = JSON.parse(t); } catch (e) { b = t; } rs({ s: res.statusCode, b }); }); });
  if (body) q.write(JSON.stringify(body)); q.end();
});
(async () => {
  let r = await call('GET', '/q/fees/ledger?classId=1', null); ok(r.s === 401, 'no token is 401: ' + r.s);
  r = await call('GET', '/q/fees/ledger?classId=1&period=2026-12', tok('teacher')); ok(r.s === 403, 'teacher cannot see the ledger: ' + r.s);
  r = await call('GET', '/q/fees/ledger?classId=1&period=2026-12', tok('parent')); ok(r.s === 403, 'parent cannot see the ledger: ' + r.s);
  r = await call('POST', '/q/fees/payments', tok('principal'), { studentId: 1, period: '2026-12', amount: 5000 }); ok(r.s === 403, 'principal cannot record payments: ' + r.s);
  r = await call('POST', '/q/fees/payments', tok('admin'), { studentId: 99, period: '2026-12', amount: 5000 }); ok(r.s === 404, 'unknown student is 404: ' + r.s);
  r = await call('POST', '/q/fees/payments', tok('admin'), { studentId: 1, period: '2026-12', amount: 0 }); ok(r.s === 400, 'zero amount is 400: ' + r.s);
  r = await call('POST', '/q/fees/payments', tok('admin'), { studentId: 1, period: '2026-10', amount: 5000, method: 'transfer', reference: 'TRX1' });
  ok(r.s === 201 && r.b.receiptNo === 'R000001', 'admin records a payment with a receipt number: ' + JSON.stringify(r.b));
  r = await call('GET', '/q/fees/ledger?classId=1&period=2026-12', tok('principal'));
  const a = r.b.students.find(x => x.id === 1), b = r.b.students.find(x => x.id === 2);
  ok(r.s === 200 && a.outstanding === 10000 && a.totalPaid === 5000, 'ledger: Aisha owes two months: ' + JSON.stringify(a));
  ok(b.outstanding === 0 && b.custom === true && b.whatsappUrl === null, 'ledger: free student owes nothing, no reminder');
  ok(/wa\.me\/234803/.test(a.whatsappUrl || '') && !JSON.stringify(r.b).includes('08031234567'), 'reminder link, raw phone never returned');
  ok(r.b.summary.owing === 1 && r.b.summary.outstanding === 10000, 'ledger summary');
  r = await call('GET', '/q/fees/student/1', tok('parent')); ok(r.s === 200 && r.b.student.name === 'Aisha Bello' && r.b.payments.length === 1, 'parent reads own child statement: ' + r.s);
  r = await call('GET', '/q/fees/student/2', tok('parent')); ok(r.s === 403, 'parent cannot read another child: ' + r.s);
  r = await call('GET', '/q/fees/student/1', tok('teacher')); ok(r.s === 403, 'teacher cannot read a fee statement: ' + r.s);
  r = await call('POST', '/q/fees/payments/1/void', tok('admin'), {}); ok(r.s === 400, 'void needs a reason: ' + r.s);
  r = await call('POST', '/q/fees/payments/1/void', tok('admin'), { reason: 'Entered twice' }); ok(r.s === 200, 'admin voids a payment: ' + r.s);
  r = await call('POST', '/q/fees/payments/1/void', tok('admin'), { reason: 'again' }); ok(r.s === 409, 'cannot void twice: ' + r.s);
  r = await call('GET', '/q/fees/student/1?upto=2026-10', tok('admin'));
  ok(r.b.outstanding === 5000 && r.b.payments[0].voided === true, 'voided payment stays on record but is not counted');
  r = await call('PUT', '/q/fees/plans/1', tok('admin'), { monthlyAmount: 6000, startMonth: '2026-10' }); ok(r.s === 200 && plan.monthlyAmount === 6000, 'admin sets the halaqah fee: ' + r.s);
  r = await call('PUT', '/q/fees/plans/1', tok('principal'), { monthlyAmount: 1, startMonth: '2026-10' }); ok(r.s === 403, 'principal cannot change fees: ' + r.s);
  r = await call('PUT', '/q/fees/plans/7', tok('admin'), { monthlyAmount: 1, startMonth: '2026-10' }); ok(r.s === 404, 'unknown class is 404: ' + r.s);
  r = await call('PUT', '/q/fees/plans/1', tok('admin'), { monthlyAmount: -5, startMonth: '2026-10' }); ok(r.s === 400, 'bad plan is 400: ' + r.s);
  r = await call('PUT', '/q/fees/students/1', tok('admin'), { monthlyAmount: 2500, note: 'Orphan' }); ok(r.s === 200, 'admin sets a student amount: ' + r.s);
  srv.close(); console.log(fail ? fail + ' FAILED' : 'ALL PASSED', pass); process.exit(fail ? 1 : 0);
})();
