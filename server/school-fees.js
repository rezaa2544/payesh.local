'use strict';
/* ═══════════════════════════════════════════════════════════════════
   ردیف ۲۲۲ — دفتر هزینهٔ دانش‌آموزی (سرویس، اردو، لوازم، بیمه، تغذیه، …)
   ───────────────────────────────────────────────────────────────────
   خواستهٔ مالک (۱۴۰۵/۰۹/۱۱): دفتر جاریِ هزینهٔ دانش‌آموزی با سررسید/اقساط/بدهکاری.

   جدا از «کمک داوطلبانه / شهریهٔ غیرانتفاعی» (server/school-finance.js) است و
   به آن دست نمی‌زند: آن‌جا رفتار بخشنامهٔ ۱۴۰۵ (شهریهٔ اجباری فقط غیردولتی) حفظ
   شده است؛ این‌جا هزینه‌های «خدمت» است (سرویس، اردو، لوازم، بیمه، تغذیه، سایر)
   که اجباری/اختیاری بودن‌شان در ردیف خود هزینه می‌آید.

   سه کالکشن تازه:
     fee_items        تعریف هزینه (مدیر)
       { kind, title, amount (ریال), applies: 'school'|'class'|'student',
         class_id?, student_id?, mandatory: bool, due_date: 'YYYY-MM-DD',
         installments: int >= 1, active: bool, note? }
     fee_assignments  تخصیص هزینه به دانش‌آموز (مدیر؛ مبلغ snapshot همین لحظه)
       { item_id, student_id, class_id?, title, amount, due_date, installments,
         status: 'open'|'paid'|'waived', note? }
     fee_payments     پرداخت ثبت‌شدهٔ دستی (مدیر؛ بدون پرداخت آنلاین در این فاز)
       { assignment_id, student_id, amount, date: 'YYYY-MM-DD', receipt_no,
         method?: 'cash'|'card'|'transfer'|'other', note? }

   بدهی = assigned − paid (هرگز منفی نمایش داده نمی‌شود). تسویهٔ خودکار نداریم؛
   مدیر یا ثبت پرداخت می‌کند یا وضعیت تخصیص را «waived» (بخشوده) می‌زند.

   این ماژول فقط «خالص» است (بدون node:sqlite) تا تست‌ها همه‌جا اجرا شوند؛
   قاعدهٔ دسترسی در server/policy.js و نشست/همگام‌سازی در server/sync.js است
   (ثبت/حذف با audit خودکار همان‌جا انجام می‌شود).
   ═══════════════════════════════════════════════════════════════════ */

const FEE_KINDS = ['service', 'camp', 'supplies', 'insurance', 'meal', 'uniform', 'other'];
const FEE_KIND_FA = {
  service: 'سرویس', camp: 'اردو', supplies: 'لوازم‌التحریر', insurance: 'بیمه',
  meal: 'تغذیه', uniform: 'لباس فرم', other: 'سایر',
};
const APPLIES = ['school', 'class', 'student'];
const ASSIGN_STATUS = ['open', 'paid', 'waived'];
const PAY_METHODS = ['cash', 'card', 'transfer', 'other'];
const PAY_METHOD_FA = { cash: 'نقدی', card: 'کارت', transfer: 'واریز', other: 'سایر' };
const MAX_AMOUNT = 1e13;              /* ریال — سقف معقول یک ردیف */
const MAX_INSTALLMENTS = 36;          /* اقساط: حداکثر ۳۶ ماه */
const LIMITS = { title: 120, note: 500, receipt: 40 };

const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z'));
const str = (v) => (v == null ? '' : String(v)).trim();
const intOrNull = (v) => {
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
};

/* شکل ردیف «تعریف هزینه» ⇒ کد خطا یا null */
function feeItemIssue(row) {
  if (!row || typeof row !== 'object') return 'bad_row';
  if (!FEE_KINDS.includes(str(row.kind) || 'other')) return 'bad_kind';
  const title = str(row.title);
  if (title.length < 2 || title.length > LIMITS.title) return 'title';
  const amount = Number(row.amount);
  if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_AMOUNT) return 'amount';
  const applies = str(row.applies) || 'school';
  if (!APPLIES.includes(applies)) return 'applies';
  if (applies === 'class' && intOrNull(row.class_id) === null) return 'class_id';
  if (applies === 'student' && intOrNull(row.student_id) === null) return 'student_id';
  if (row.due_date != null && row.due_date !== '' && !isDate(row.due_date)) return 'bad_date';
  const inst = row.installments == null || row.installments === '' ? 1 : Number(row.installments);
  if (!Number.isInteger(inst) || inst < 1 || inst > MAX_INSTALLMENTS) return 'installments';
  if (str(row.note).length > LIMITS.note) return 'too_long';
  return null;
}

/* شکل ردیف «تخصیص» ⇒ کد خطا یا null */
function feeAssignmentIssue(row) {
  if (!row || typeof row !== 'object') return 'bad_row';
  if (intOrNull(row.item_id) === null) return 'item_id';
  if (intOrNull(row.student_id) === null) return 'student_id';
  const amount = Number(row.amount);
  if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_AMOUNT) return 'amount';
  if (row.due_date != null && row.due_date !== '' && !isDate(row.due_date)) return 'bad_date';
  if (row.status && !ASSIGN_STATUS.includes(str(row.status))) return 'bad_status';
  const inst = row.installments == null || row.installments === '' ? 1 : Number(row.installments);
  if (!Number.isInteger(inst) || inst < 1 || inst > MAX_INSTALLMENTS) return 'installments';
  if (str(row.note).length > LIMITS.note) return 'too_long';
  return null;
}

/* شکل ردیف «پرداخت» ⇒ کد خطا یا null */
function feePaymentIssue(row) {
  if (!row || typeof row !== 'object') return 'bad_row';
  if (intOrNull(row.assignment_id) === null) return 'assignment_id';
  if (intOrNull(row.student_id) === null) return 'student_id';
  const amount = Number(row.amount);
  if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_AMOUNT) return 'amount';
  if (!isDate(row.date)) return 'bad_date';
  const receipt = str(row.receipt_no);
  if (!receipt || receipt.length > LIMITS.receipt) return 'receipt_no';
  if (row.method && !PAY_METHODS.includes(str(row.method))) return 'bad_method';
  if (str(row.note).length > LIMITS.note) return 'too_long';
  return null;
}

/* شمارهٔ رسید: پایدار، کوتاه و بدون اطلاعات شخصی — کلاینت می‌سازد (آفلاین) و
   سرور فقط شکل را می‌سنجد. نمونهٔ درست: 1409-04-0007-AB12 */
const RECEIPT_RE = /^[0-9A-Za-z-]{4,40}$/;
function receiptNoIssue(v) {
  const s = str(v);
  if (!s) return 'receipt_no';
  return RECEIPT_RE.test(s) ? null : 'receipt_no';
}

/* بدهی یک دانش‌آموز از روی تخصیص‌ها و پرداخت‌ها (amount snapshot) */
function debtOf(assignments, payments) {
  let assigned = 0, waived = 0, paid = 0;
  for (const a of assignments || []) {
    if (a && a.deleted) continue;
    const amt = Number(a.amount) || 0;
    if (str(a.status) === 'waived') { waived += amt; continue; }
    assigned += amt;
  }
  for (const p of payments || []) {
    if (p && p.deleted) continue;
    paid += Number(p.amount) || 0;
  }
  const debt = Math.max(0, assigned - paid);
  return { assigned, waived, paid, debt };
}

/* بدهی تخصیص‌به‌تخصیص (برای نمایش «چه چیزی مانده») */
function assignmentDebts(assignments, payments) {
  const paidByAssign = new Map();
  for (const p of payments || []) {
    if (!p || p.deleted) continue;
    const k = Number(p.assignment_id);
    if (!Number.isInteger(k)) continue;
    paidByAssign.set(k, (paidByAssign.get(k) || 0) + (Number(p.amount) || 0));
  }
  return (assignments || []).filter(a => a && !a.deleted).map(a => {
    const paid = paidByAssign.get(Number(a.id)) || 0;
    const waived = str(a.status) === 'waived';
    const remaining = waived ? 0 : Math.max(0, (Number(a.amount) || 0) - paid);
    return Object.assign({}, a, { paid, remaining, settled: waived || remaining === 0 });
  });
}

/* شمارهٔ رسید تازه (کلاینت آفلاین هم بتواند بسازد؛ uniqueness با تصادفی کافی) */
function makeReceiptNo(now = Date.now(), rand = Math.random) {
  const d = new Date(now);
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  const ymd = String(d.getFullYear()).slice(2) + pad(d.getMonth() + 1) + pad(d.getDate());
  const rnd = Math.floor(rand() * 0xffff).toString(16).toUpperCase().padStart(4, '0');
  return 'R' + ymd + '-' + rnd;
}

module.exports = {
  FEE_KINDS, FEE_KIND_FA, APPLIES, ASSIGN_STATUS, PAY_METHODS, PAY_METHOD_FA,
  MAX_AMOUNT, MAX_INSTALLMENTS, LIMITS, RECEIPT_RE,
  feeItemIssue, feeAssignmentIssue, feePaymentIssue, receiptNoIssue,
  debtOf, assignmentDebts, makeReceiptNo,
};
