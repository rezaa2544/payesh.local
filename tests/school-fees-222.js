// ردیف ۲۲۲ — دفتر هزینهٔ دانش‌آموزی: قواعد خالص server/school-fees.js و دسترسی در policy.js
//   FF-01  شکل fee_items (kind/title/amount/applies/due/installments/note)
//   FF-02  شکل fee_assignments (item/student/amount/status/installments)
//   FF-03  شکل fee_payments (assignment/amount/date/receipt/method) + شمارهٔ رسید
//   FF-04  بدهی = assigned − paid؛ waived بخشوده؛ رکورد حذف‌شده شمارش نمی‌شود
//   FF-05  assignmentDebts: به‌تفکیک تخصیص، وضعیت settled
//   FF-06  policy: ولی فقط ردیف‌های فرزند خودش را می‌گرداند؛ دبیر/دانش‌آموز هیچ؛ مدیر همه
// خط آخر: SCHOOL-FEES-222-OK checks=N | FAIL failures=N
'use strict';
const assert = require('node:assert');
const fees = require('../server/school-fees');
const policy = require('../server/policy');

let checks = 0;
const failures = [];
async function check(name, fn) {
  try { fn(); checks++; console.log('ok   ' + name); }
  catch (e) { failures.push(name); console.log('FAIL ' + name + ' — ' + String((e && e.stack) || e).split('\n').slice(0, 3).join(' | ')); }
}

check('FF-01 feeItemIssue', () => {
  assert.strictEqual(fees.feeItemIssue({ kind: 'service', title: 'سرویس مدرسه', amount: 1500000, applies: 'school' }), null);
  assert.strictEqual(fees.feeItemIssue({ kind: 'camp', title: 'اردوی راهیان', amount: 800000, applies: 'class', class_id: 3, due_date: '2026-12-20', installments: 2, mandatory: false }), null);
  assert.strictEqual(fees.feeItemIssue({ kind: 'nope', title: 'x', amount: 1 }), 'bad_kind');
  assert.strictEqual(fees.feeItemIssue({ kind: 'camp', title: 'اردو', amount: 0 }), 'amount');
  assert.strictEqual(fees.feeItemIssue({ kind: 'camp', title: 'اردو', amount: 1.5 }), 'amount');
  assert.strictEqual(fees.feeItemIssue({ kind: 'camp', title: 'اردو', amount: 10, applies: 'class' }), 'class_id');
  assert.strictEqual(fees.feeItemIssue({ kind: 'camp', title: 'اردو', amount: 10, applies: 'student' }), 'student_id');
  assert.strictEqual(fees.feeItemIssue({ kind: 'camp', title: 'اردو', amount: 10, installments: 40 }), 'installments');
  assert.strictEqual(fees.feeItemIssue({ kind: 'camp', title: 'اردو', amount: 10, due_date: '20/12/2026' }), 'bad_date');
  assert.strictEqual(fees.feeItemIssue({ kind: 'camp', title: 'ا', amount: 10 }), 'title');
});

check('FF-02 feeAssignmentIssue', () => {
  assert.strictEqual(fees.feeAssignmentIssue({ item_id: 1, student_id: 7, amount: 500000 }), null);
  assert.strictEqual(fees.feeAssignmentIssue({ item_id: 1, student_id: 7, amount: 500000, status: 'waived', due_date: '2026-12-20' }), null);
  assert.strictEqual(fees.feeAssignmentIssue({ item_id: 1, student_id: 7, amount: 500000, status: 'maybe' }), 'bad_status');
  assert.strictEqual(fees.feeAssignmentIssue({ student_id: 7, amount: 500000 }), 'item_id');
  assert.strictEqual(fees.feeAssignmentIssue({ item_id: 1, amount: 500000 }), 'student_id');
  assert.strictEqual(fees.feeAssignmentIssue({ item_id: 1, student_id: 7, amount: -1 }), 'amount');
});

check('FF-03 feePaymentIssue + receipt', () => {
  assert.strictEqual(fees.feePaymentIssue({ assignment_id: 9, student_id: 7, amount: 100000, date: '2026-11-10', receipt_no: 'R261110-AB12' }), null);
  assert.strictEqual(fees.feePaymentIssue({ assignment_id: 9, student_id: 7, amount: 100000, date: '2026-13-99', receipt_no: 'R261110-AB12' }), 'bad_date');
  assert.strictEqual(fees.feePaymentIssue({ assignment_id: 9, student_id: 7, amount: 100000, date: '2026-11-10', receipt_no: '' }), 'receipt_no');
  assert.strictEqual(fees.feePaymentIssue({ assignment_id: 9, student_id: 7, amount: 100000, date: '2026-11-10', receipt_no: 'R261110-AB12', method: 'card' }), null);
  assert.strictEqual(fees.feePaymentIssue({ assignment_id: 9, student_id: 7, amount: 100000, date: '2026-11-10', receipt_no: 'R261110-AB12', method: 'bitcoin' }), 'bad_method');
  assert.strictEqual(fees.receiptNoIssue('R261110-AB12'), null);
  assert.strictEqual(fees.receiptNoIssue('abc def!!'), 'receipt_no');
  const r = fees.makeReceiptNo(Date.UTC(2026, 10, 10), () => 0.5);
  assert.match(r, /^R\d{6}-[0-9A-F]{4}$/);
});

check('FF-04 debtOf', () => {
  const a = [{ id: 1, amount: 1000 }, { id: 2, amount: 500, status: 'waived' }, { id: 3, amount: 300, deleted: true }];
  const p = [{ assignment_id: 1, amount: 400 }, { assignment_id: 1, amount: 100 }];
  const d = fees.debtOf(a, p);
  assert.deepStrictEqual(d, { assigned: 1000, waived: 500, paid: 500, debt: 500 });
});

check('FF-05 assignmentDebts', () => {
  const a = [{ id: 1, amount: 1000 }, { id: 2, amount: 500, status: 'waived' }];
  const p = [{ assignment_id: 1, amount: 1000 }];
  const rows = fees.assignmentDebts(a, p);
  assert.strictEqual(rows[0].remaining, 0);
  assert.strictEqual(rows[0].settled, true);
  assert.strictEqual(rows[1].remaining, 0);   /* بخشوده */
  assert.strictEqual(rows[1].settled, true);
});

check('FF-06 policy scopes', () => {
  assert.deepStrictEqual(policy.COLLECTIONS.fee_items.write, ['manager']);
  assert.deepStrictEqual(policy.COLLECTIONS.fee_assignments.read, ['manager', 'parent']);
  assert.deepStrictEqual(policy.COLLECTIONS.fee_payments.read, ['manager', 'parent']);
  const parent = { selfId: 50, role: 'parent', studentIds: new Set([7]), classIds: new Set(), all: false };
  const teacher = { selfId: 60, role: 'teacher', studentIds: new Set([7]), classIds: new Set([1]), all: false };
  assert.strictEqual(policy.rowInScope(parent, 'fee_assignments', { student_id: 7 }), true);
  assert.strictEqual(policy.rowInScope(parent, 'fee_assignments', { student_id: 8 }), false);
  assert.strictEqual(policy.rowInScope(parent, 'fee_payments', { student_id: 7 }), true);
  assert.strictEqual(policy.rowInScope(parent, 'fee_items', { title: 'x' }), true);
  assert.strictEqual(policy.rowInScope(teacher, 'fee_assignments', { student_id: 7 }), false);
  assert.strictEqual(policy.canWrite('manager', 'fee_payments'), true);
  assert.strictEqual(policy.canWrite('teacher', 'fee_payments'), false);
  assert.strictEqual(policy.canWrite('parent', 'fee_assignments'), false);
});

console.log(failures.length === 0 ? `SCHOOL-FEES-222-OK checks=${checks}` : `SCHOOL-FEES-222-FAIL checks=${checks} failures=${failures.length}`);
process.exit(failures.length === 0 ? 0 : 1);
