/* پایش‌مدرسه — ثبت‌نام آنلاین مدرسهٔ جدید (فرم «ثبت‌نام مدرسه»)
   هیچ وابستگی بیرونی ندارد؛ داده فقط به سرور رسمی پایش (app.payeshschool.ir) فرستاده می‌شود. */
(function () {
  'use strict';
  var ENDPOINT = 'https://app.payeshschool.ir/api/public/register-school';
  var form = document.getElementById('school-register-form');
  if (!form) return;
  var msg = document.getElementById('register-msg');
  var btn = document.getElementById('register-submit');
  /* FE-01: کلیدِ یکتا برای این فرم — اگر شبکه قطع شود و کاربر دوباره بفرستد،
     سرور پاسخ همان درخواست قبلی را برمی‌گرداند (نه درخواست دوم). با موفقیت،
     کلید تازه می‌شود تا ثبت مدرسهٔ دوم واقعاً ثبت شود. */
  var makeKey = function () {
    try {
      if (window.crypto && crypto.randomUUID) return 'web-' + crypto.randomUUID();
      var a = new Uint8Array(16);
      window.crypto.getRandomValues(a);
      return 'web-' + Array.prototype.map.call(a, function (b) { return (b + 256).toString(16).slice(1); }).join('');
    } catch (e) {
      return 'web-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    }
  };
  var idemKey = makeKey();
  var digits = function (v) { return String(v == null ? '' : v).replace(/[۰-۹]/g, function (d) { return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)); }).replace(/[^\d]/g, ''); };
  var faNum = function (v) { return String(v == null ? '' : v).replace(/\d/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'[d]; }); };
  var fail = function (t) { msg.textContent = t; msg.className = 'form-msg err'; };
  var done = function (t) { msg.textContent = t; msg.className = 'form-msg ok'; };

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (!form.checkValidity()) { form.reportValidity(); return; }
    var phone = digits(form.phone.value);
    if (!/^0\d{10}$/.test(phone)) return fail('شمارهٔ تماس را درست وارد کنید (مثل 09121234567).');
    var payload = {
      school_name: String(form.school_name.value || '').trim(),
      school_type: String(form.school_type.value || 'governmental'),
      level: String(form.level.value || ''),
      province: String(form.province.value || '').trim(),
      county: String(form.county.value || '').trim(),
      village: String(form.village.value || '').trim(),
      phone: phone,
      staff_count: digits(form.staff_count.value) || '0',
      student_count: digits(form.student_count.value) || '0',
      manager_name: String(form.manager_name.value || '').trim(),
      description: String(form.description.value || '').trim().slice(0, 500),
      website: String(form.website.value || ''), /* تلهٔ ربات؛ انسان نمی‌بیند */
      idempotency_key: idemKey,
    };
    btn.disabled = true;
    msg.textContent = 'در حال ارسال…';
    msg.className = 'form-msg';
    fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'accept': 'application/json' },
      body: JSON.stringify(payload),
      credentials: 'omit',
      mode: 'cors',
    }).then(function (res) {
      return res.json().catch(function () { return { ok: false, error: 'bad_response' }; }).then(function (j) { return { status: res.status, j: j }; });
    }).then(function (out) {
      btn.disabled = false;
      var j = out.j || {};
      if (out.status === 200 && j.ok) {
        form.reset();
        idemKey = makeKey(); /* موفقیت ⇒ کلید تازه تا ثبت مدرسهٔ بعدی واقعاً انجام شود */
        done('درخواست شما ثبت شد ✓ پس از بررسی، برای هماهنگی ساخت پنل مدرسه با همین شمارهٔ تماس با شما تماس می‌گیریم.');
        return;
      }
      if (out.status === 429) return fail('تعداد درخواست‌های شما زیاد بود؛ کمی بعد دوباره تلاش کنید.');
      if (out.status === 503) return fail('ثبت‌نام آنلاین در حال حاضر در دسترس نیست؛ لطفاً بعداً دوباره تلاش کنید.');
      if (j.error === 'bad_phone') return fail('شمارهٔ تماس پذیرفته نشد.');
      if (j.error === 'bad_school_name' || j.error === 'bad_manager_name' || j.error === 'bad_province' || j.error === 'bad_county') return fail('نام مدرسه، استان، شهرستان و نام مدیر را کامل وارد کنید.');
      fail('ثبت نشد؛ لطفاً ورودی‌ها را بررسی و دوباره تلاش کنید.');
    }).catch(function () {
      btn.disabled = false;
      fail('ارتباط با سرور برقرار نشد؛ اتصال اینترنت خود را بررسی و دوباره تلاش کنید.');
    });
  });
})();
