/* ═══════════════════════════════════════════════════════════════════
   پنل مالک پلتفرم پایش — SPA ایستا، فارسی/RTL · PR-3 · ردیف ۹۸ · ردیف ۱۲۳ (زیرساخت، ساخت مدرسه)

   • مستقل از client/pages.js و هر فایل client/*؛ بدون CDN، فونت یا
     اسکریپت خارجی؛ فقط درخواست same-origin به /api/platform/v1.
   • هیچ innerHTML/eval؛ همهٔ داده با textContent ساخته می‌شود.
   • توکن فقط در حافظه نگه داشته می‌شود (نه localStorage/cookie).
   • نقش در UI فقط برای پنهان‌کردن دکمه است؛ مرجع اختیار، سرور است
     (PR-2: needRole در لبه + require_actor در دیتابیس).
   ═══════════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var API = '/api/platform/v1';
  var THEME_KEY = 'payesh-owner-panel-theme';
  var TOKEN_RE = /^platform\.v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  var ROLE_LABEL = {
    platform_owner: 'مالک پلتفرم',
    platform_operator: 'اپراتور',
    platform_support: 'پشتیبان فنی',
  };

  /* آینهٔ UI از اختیارات سرور (apps/owner-panel/server/platform-api.js).
     پنهان‌کردن دکمه امنیت نیست؛ سرور در هر حال 403 می‌دهد. */
  var CAPS = {
    platform_owner:    { renew: true,  deleteRequest: true,  createPlan: true,  suspend: true,  approveGrant: true,  revokeGrant: true,  createUser: true,  requestGrant: false,
                         createSchool: true,  infraRegister: true,  infraCheck: true,  infraRequestChange: true,  infraApprove: true },
    platform_operator: { renew: false, deleteRequest: false, createPlan: false, suspend: true,  approveGrant: false, revokeGrant: false, createUser: false, requestGrant: true,
                         createSchool: false, infraRegister: true,  infraCheck: true,  infraRequestChange: true,  infraApprove: false },
    platform_support:  { renew: false, deleteRequest: false, createPlan: false, suspend: false, approveGrant: false, revokeGrant: false, createUser: false, requestGrant: true,
                         createSchool: false, infraRegister: false, infraCheck: false, infraRequestChange: false, infraApprove: false },
  };
  var NO_CAPS = { renew: false, deleteRequest: false, createPlan: false, suspend: false, approveGrant: false, revokeGrant: false, createUser: false, requestGrant: false,
    createSchool: false, infraRegister: false, infraCheck: false, infraRequestChange: false, infraApprove: false };

  var PAGES = [
    { id: 'dashboard', title: 'داشبورد', sec: 'اصلی',           icon: 'M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 9h8V3h-8z' },
    { id: 'schools',   title: 'مدارس',             icon: 'M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6' },
    { id: 'plans',     title: 'پلن و اشتراک', sec: 'کسب‌وکار',      icon: 'M4 6h16v12H4zM4 10h16M8 15h3' },
    { id: 'limits',    title: 'سقف و مصرف',        icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
    { id: 'health',    title: 'سلامت',             icon: 'M3 12h4l3-8 4 16 3-8h4' },
    { id: 'infra',     title: 'زیرساخت',           icon: 'M3 5h18v6H3zM3 13h18v6H3zM7 8h.01M7 16h.01M11 8h6M11 16h6' },
    { id: 'operators', title: 'اپراتورها و مجوز', sec: 'سیستم',  icon: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M17 11l2 2 4-4' },
    { id: 'reports',   title: 'گزارش',             icon: 'M6 2h9l5 5v15H6zM14 2v6h6M9 13h8M9 17h8' },
    { id: 'audit',     title: 'ممیزی',             icon: 'M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z' },
  ];

  /* OWNER_WHATS_NEW:BEGIN — ساخته‌شده با tools/gen-whats-new-179.mjs؛ دستی ویرایش نکنید */
  var OWNER_WHATS_NEW = [{"v":"1.3.13","n":["تغییر رمز از گوشی مطمئن‌تر شد: اگر در لحظهٔ اعمال، خطای گذرای شبکه رخ دهد، تغییر رمز بی‌سروصدا گم نمی‌شود؛ پاکت حفظ می‌شود، در نخستین فرصت دوباره اعمال می‌شود و نتیجه صریح گزارش می‌شود.","تعارض‌های تکراری دیگر صف را شلوغ نمی‌کند: هر موقعیتِ بازِ تعارض حداکثر سه بار دوباره‌آزموده می‌شود؛ پس از آن با نشانِ «نیازمند تصمیم» می‌ماند، ردیف تکراری ساخته نمی‌شود و فهرست پیوستهٔ داده هم قحطی نمی‌شود.","راستی‌آزمایی کامل کانال‌های دانلود: فهرست درستیِ فایل‌ها (SHA256SUMS) حالا همهٔ فایل‌های هر کانال — از جمله فایل وضعیت — را می‌پوشاند و پس از انتشار بازخوانی و دوباره سنجیده می‌شود."]},{"v":"1.3.12","n":["پایداری صف ابری: خطای موقت خواندن صندوقچه (قطعی، شلوغی سرور) دیگر هیچ پاکتی را حذف یا قرنطینهٔ خالی نمی‌کند؛ پاکت سرجایش می‌ماند تا دور بعد و خطا صریح گزارش می‌شود.","بازیابی مطمئن‌تر: پاکتِ ثبت‌های اعمال‌شده فقط پس از ثبت نشانِ مشترک آزاد می‌شود؛ سرور دیگر یا پایگاه بازگردانی‌شدهٔ قدیمی‌تر ثبت را دوباره اعمال نمی‌کند.","سازگاری نسخه‌ها: رسیدهای نسخه‌های پیشین در تشخیص عملیات تکراری هم پذیرفته می‌شوند و با نخستین تطبیق به قالب نسخه‌دار ارتقا می‌یابند.","سلامت داده: شناسهٔ هدف رکورد بخشی از معنای عملیات است — ثبت تکراری با هدفِ متفاوت به‌صراحت رد می‌شود و محتوای رکورد درست دست‌نخورده می‌ماند.","نویسندهٔ یکتای محکم‌تر: اجارهٔ انتشار با نوشتنِ شرطی صادر می‌شود؛ در نبود پشتیبانی صندوقچه، انتشار بسته می‌ماند یا با مجوز صریح مدیر و با نشانِ آشکار ادامه می‌یابد."]},{"v":"1.3.11","n":["استحکام صف ابری مدرسه: هر ارسال گوشی پاکت یکتای خودش را می‌گیرد؛ ارسال هم‌زمان دیگر ثبتی گم نمی‌کند، پاکت خراب قرنطینه و اعلام می‌شود و سقف صف دیگر چیزی را بی‌سروصدا حذف نمی‌کند.","پیشگیری از تکرار داده: عملیات تکراری با همان شناسه ولی محتوای متفاوت به‌صراحت رد می‌شود و محتوای قبلی دست‌نخورده می‌ماند؛ خطای خواندن نشانِ انجام، هرگز دوباره‌اعمالی نمی‌سازد.","نویسندهٔ یکتای صندوقچه: انتشار و اعمال صف فقط با اجارهٔ معتبر سرور فعال انجام می‌شود و سرور جایگزین پس از انقضا نقش را می‌گیرد؛ بدون هزینهٔ نوشتن اضافی روی صندوقچهٔ نسخه‌بندی‌شده.","پنل مالک: بازیابی صریح اتصال صندوقچه با «کلید پیشین» پس از چرخش کلید؛ هیچ مسیر شکستی دیگر داده را بازنویسی نمی‌کند.","اصلاح اعتبارسنجی کانال دریافت پیوستهٔ داده: checksumها از فایل‌های همان اجرا ساخته، بازخوانی و بایت‌به‌بایت مقایسه می‌شوند."]},{"v":"1.3.10","n":["مهاجرت کامل صندوقچهٔ ابری از آروان به ارائه‌دهندهٔ سازگار با S3 (بک‌بلیز B2) با حفظ کارکرد محلی، آفلاین و مجوز سمت سرور؛ کلیدها همچنان هرگز در کلاینت نیستند.","صداقت چراغ دیتابیس پنل مالک: دادهٔ خراب یا پاکت ناخوانای صندوقچه دیگر «نبود شیء» تلقی نمی‌شود؛ پیام دقیق فارسی نشان داده می‌شود و بازنویسی خودکار انجام نمی‌گیرد.","پاک‌سازی خطاهای آزمون و ابزارها: رفع lint و نگهبان مسیر داده، حذف BOM از ابزارهای شبیه‌سازی و هم‌ترازی مانیفست."]},{"v":"1.3.9","n":["افزایش اطمینان همگام‌سازی: رسید پایدار عملیات تکراری، جداسازی کلید درخواست، حل تعارض یکپارچه، بازیابی ارسال جانبی و جلوگیری از حذف تغییرات فاقد تأیید سرور.","بهبود محاسبهٔ محدودهٔ دسترسی با ابطال فوری پس از تغییر عضویت؛ هشدار روشن در خطای ذخیرهٔ محلی و حفظ نسخهٔ عملیات نیازمند بررسی.","پایداری سرعت در شلوغی: انقضای کش محدودهٔ دسترسی با لرزش تصادفی پخش می‌شود تا هیچ موجی از کاربران هم‌زمان بازسازی و مکث ایجاد نکند."]}];
  /* OWNER_WHATS_NEW:END */

  var ERRORS = {
    network: 'ارتباط با سرور برقرار نشد. اتصال شبکه یا Gateway را بررسی کنید.',
    bad_response: 'پاسخ سرور قابل‌خواندن نبود.',
    unauthorized: 'نشست شما معتبر نیست یا منقضی شده است؛ دوباره وارد شوید.',
    role_forbidden: 'نقش شما اجازهٔ این کار را ندارد (سرور درخواست را رد کرد).',
    forbidden: 'لایهٔ داده اجازهٔ این کار را نداد.',
    not_configured: 'API پلتفرم روی سرور پیکربندی نشده است (not_configured).',
    upstream_not_configured: 'آدرس API پلتفرم برای این سرور پنل تنظیم نشده است.',
    upstream_unavailable: 'API پلتفرم در دسترس نیست.',
    rate_limited: 'تعداد درخواست‌ها از سقف گذشت؛ کمی بعد دوباره تلاش کنید.',
    rate_limit_unavailable: 'سامانهٔ سهمیهٔ درخواست در دسترس نیست.',
    reason_too_short: 'دلیل باید دست‌کم ۱۰ نویسه باشد.',
    grant_required: 'برای خواندن محتوا مجوز فعال لازم است.',
    bulk_content_forbidden: 'دریافت انبوه محتوای مدرسه مجاز نیست.',
    tenant_deletion_disabled: 'حذف فوری مدرسه مجاز نیست؛ فقط درخواست حذف با تأیید مالک دوم و مهلت ۲۴ ساعت.',
    four_eyes_required: 'درخواست‌دهندهٔ حذف نمی‌تواند خودش آن را تأیید کند؛ مالک دیگری باید تأیید کند.',
    deletion_delay_pending: 'مهلت ۲۴ ساعتهٔ پس از تأیید هنوز تمام نشده است.',
    confirm_mismatch: 'شناسهٔ تکرارشدهٔ مدرسه با مدرسهٔ انتخاب‌شده یکسان نیست.',
    tenant_not_found: 'مدرسه پیدا نشد.',
    subscription_not_found: 'اشتراک پیدا نشد.',
    request_not_found: 'درخواست پیدا نشد.',
    grant_not_found: 'مجوز پیدا نشد.',
    invalid_scope: 'دامنهٔ مجوز نامعتبر است.',
    invalid_tenant_id: 'شناسهٔ مدرسه نامعتبر است.',
    invalid_input: 'ورودی با قیدهای داده سازگار نیست.',
    conflict: 'این رکورد قبلاً ثبت شده است (برای این مدرسه درخواست باز دیگری وجود دارد).',
    body_too_large: 'حجم درخواست بیش از حد مجاز است.',
    bad_json: 'بدنهٔ درخواست JSON معتبر نیست.',
    login_unavailable: 'صادرکنندهٔ ورود (رمز + TOTP، تصمیم D‑45) روی این سرور نصب نشده است (migration 004)؛ ورود ممکن نیست.',
    login_failed: 'شناسه، رمز یا کد دومرحله‌ای نادرست است. هر کد فقط یک بار پذیرفته می‌شود و پس از ۵ تلاش ناموفق، حساب ۱۵ دقیقه قفل می‌شود.',
    credentials_not_accepted: 'رمز، توکن یا کلید خام پذیرفته نمی‌شود؛ فقط ارجاع به Secret به شکل secret:NAME.',
    credential_must_be_reference: 'Credential باید ارجاع به Secret باشد: secret:NAME.',
    provider_api_not_implemented: 'اتصال به API ارائه‌دهنده هنوز پیاده نشده است (ردیف ۱۲۴)؛ فقط ثبت دستی ممکن است.',
    label_required: 'هر عدد باید برچسب [M] (اندازه‌گیری‌شده) یا [E] (برآورد) داشته باشد.',
    check_cooldown: 'این Endpoint همین الان بررسی شده است؛ بین دو بررسی دستی دست‌کم ۳۰ ثانیه فاصله لازم است.',
    endpoint_disabled: 'این Endpoint غیرفعال است.',
    endpoint_not_found: 'Endpoint پیدا نشد.',
    invalid_endpoint: 'نشانی Endpoint نامعتبر است (فقط http/https/tcp و بدون نام کاربری و رمز).',
    invalid_action: 'نوع درخواست تغییر نامعتبر است.',
    invalid_slug: 'نشانی کوتاه مدرسه نامعتبر است.',
    invalid_display_name: 'نام نامعتبر است.',
    invalid_manager_name: 'نام مدیر نامعتبر است.',
    school_provisioning_not_configured: 'ساخت مدرسه روی این سرور پیکربندی نشده است (اتصال Gateway به پایگاه مدرسه).',
    school_provisioning_failed: 'ساخت سمت مدرسه ناموفق بود؛ مدرسه در حالت «در حال ساخت» مانده است و تلاش دوباره با همان فرم امن است.',
    slug_taken_in_school_db: 'این نشانی کوتاه در پایگاه مدرسه قبلاً گرفته شده است.',
    internal_error: 'خطای داخلی سرور.',
    not_found: 'مسیر روی سرور وجود ندارد.',
  };

  function capsFor(role) { return CAPS[role] || NO_CAPS; }

  function b64urlDecode(s) {
    var b = String(s).replace(/-/g, '+').replace(/_/g, '/');
    while (b.length % 4) b += '=';
    var bin = global.atob(b);
    if (typeof global.TextDecoder === 'function') {
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new global.TextDecoder('utf-8').decode(bytes);
    }
    return bin;
  }

  /* فقط برای نمایش نقش و پنهان‌کردن دکمه؛ امضا را سرور بررسی می‌کند. */
  function decodeClaims(token, now) {
    if (!TOKEN_RE.test(String(token || ''))) return null;
    var c;
    try { c = JSON.parse(b64urlDecode(String(token).split('.')[2])); } catch (e) { return null; }
    if (!c || c.typ !== 'platform' || c.v !== 1) return null;
    if (!UUID_RE.test(String(c.sub || ''))) return null;
    if (!Object.prototype.hasOwnProperty.call(ROLE_LABEL, c.role)) return null;
    if (typeof c.exp !== 'number' || c.exp <= (now || Date.now())) return null;
    return { sub: c.sub, role: c.role, exp: c.exp };
  }

  function faNum(n) {
    if (n === null || n === undefined || n === '') return '—';
    var x = Number(n);
    if (!isFinite(x)) return String(n);
    return new Intl.NumberFormat('fa-IR').format(x);
  }
  function faDate(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { dateStyle: 'medium', timeStyle: 'short' }).format(d);
  }
  function faBytes(n) {
    var x = Number(n);
    if (!isFinite(x)) return '—';
    if (x >= 1073741824) return faNum((x / 1073741824).toFixed(1)) + ' گیگابایت';
    if (x >= 1048576) return faNum((x / 1048576).toFixed(1)) + ' مگابایت';
    if (x >= 1024) return faNum((x / 1024).toFixed(1)) + ' کیلوبایت';
    return faNum(x) + ' بایت';
  }
  /* «۳ دقیقه پیش» — زمان نسبی فارسی برای آخرین ضربان قلب/رویدادها (epoch ms). */
  function faAgo(ms) {
    var x = Number(ms);
    if (!isFinite(x) || x < 0) return '—';
    if (x < 45000) return 'همین حالا';
    var m = Math.round(x / 60000);
    if (m < 60) return faNum(m) + ' دقیقه پیش';
    var hh = Math.round(m / 60);
    if (hh < 24) return faNum(hh) + ' ساعت پیش';
    return faNum(Math.round(hh / 24)) + ' روز پیش';
  }
  function faClock(ms) {
    var d = new Date(Number(ms));
    if (isNaN(d.getTime())) return '—';
    try { return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { timeStyle: 'short' }).format(d); } catch (e) { return '—'; }
  }
  function normDigits(s) {
    return String(s || '').replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
      .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); });
  }
  function requestId() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') return global.crypto.randomUUID();
    return 'op-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
  function shortId(id) { return id ? String(id).slice(0, 8) : '—'; }

  var STATUS_LABEL = {
    active: ['فعال', 'ok'], trialing: ['آزمایشی', 'info'], suspended: ['تعلیق', 'bad'],
    past_due: ['معوق', 'warn'], grace: ['مهلت', 'warn'], canceled: ['لغوشده', 'bad'], expired: ['منقضی', 'bad'],
    disabled: ['غیرفعال', 'bad'], locked: ['قفل', 'bad'],
    pending: ['منتظر تأیید', 'warn'], provisioning: ['در حال ساخت', 'warn'], approved: ['تأییدشده، در مهلت', 'warn'], executed: ['اجراشده (داده نگه‌داری می‌شود)', 'bad'],
  };

  /* ── ردیف ۱۲۳: برچسب‌های صفحهٔ «زیرساخت» ─────────────────────────────
     هر عددی که منبع واقعی ندارد «نامعلوم» نمایش داده می‌شود، نه صفر یا عدد ساختگی.
     هیچ Secret خامی در UI وارد یا نمایش داده نمی‌شود؛ فقط نام ارجاع `secret:NAME`. */
  var INFRA_METRICS = [
    ['capacity_cpu', 'ظرفیت CPU'], ['usage_cpu', 'مصرف CPU'],
    ['capacity_memory', 'ظرفیت حافظه'], ['usage_memory', 'مصرف حافظه'],
    ['capacity_disk', 'ظرفیت دیسک'], ['usage_disk', 'مصرف دیسک'],
    ['capacity_connections', 'ظرفیت اتصال'], ['usage_connections', 'اتصال‌های فعال'],
    ['error_rate', 'نرخ خطا'], ['latency_p95', 'تأخیر p95'],
  ];
  var INFRA_UNITS = { cores: 'هسته', percent: 'درصد', mb: 'مگابایت', gb: 'گیگابایت', count: 'عدد', ms: 'میلی‌ثانیه', ratio: 'نسبت' };
  var INFRA_DEFAULT_UNIT = { capacity_cpu: 'cores', usage_cpu: 'percent', capacity_memory: 'gb', usage_memory: 'gb',
    capacity_disk: 'gb', usage_disk: 'gb', capacity_connections: 'count', usage_connections: 'count', error_rate: 'percent', latency_p95: 'ms' };
  var INFRA_LABEL = { M: ['اندازه‌گیری‌شده [M]', 'ok'], E: ['برآورد [E]', 'warn'], '?': ['بدون داده', ''] };
  var INFRA_PROVIDER_KIND = { host: 'هاست', vps: 'VPS', vpc: 'VPC', db: 'پایگاه داده', storage: 'ذخیره‌سازی', other: 'سایر' };
  var INFRA_SERVICE_KIND = { gateway: 'Gateway', postgres: 'PostgreSQL', host: 'هاست', vps: 'VPS', vpc: 'VPC', storage: 'ذخیره‌سازی', backup: 'پشتیبان', other: 'سایر' };
  var INFRA_HEALTH = { up: ['سالم', 'ok'], down: ['قطع', 'bad'], unknown: ['نامعلوم', ''] };
  var INFRA_CHANGE = {
    disable_provider: 'غیرفعال‌سازی ارائه‌دهنده', enable_provider: 'فعال‌سازی ارائه‌دهنده',
    set_credential_ref: 'تغییر ارجاع Secret', disable_endpoint: 'غیرفعال‌سازی Endpoint',
  };
  var INFRA_CHANGE_STATUS = { pending: ['منتظر تأیید مالک', 'warn'], executed: ['اجراشده', 'ok'], rejected: ['ردشده', 'bad'] };
  /* ── «پایش ناوگان» (بازسازی مانیتورینگ — گزارش کلادفلر، پیشنهاد ۲) ─────
     برچسب‌های وضعیت/رویداد سرویس مانیتور کلادفلر؛ هر مقدار ناشناخته «نامعلوم». */
  var FLEET_DB_LABEL = { synced: ['همگام', 'ok'], pending: ['در انتظار', 'warn'], error: ['خطا', 'bad'], unknown: ['نامعلوم', ''] };
  var FLEET_RELAY_LABEL = { connected: ['وصل', 'ok'], connecting: ['در حال اتصال', 'warn'], disconnected: ['قطع', 'bad'], disabled: ['غیرفعال', ''], unknown: ['نامعلوم', ''] };
  var FLEET_EVENT_LABEL = {
    registered: 'اولین شناسایی', online: 'آنلاین شد', offline: 'آفلاین شد', version: 'تغییر نسخه',
    db_state: 'وضعیت پایگاه داده', relay_state: 'وضعیت رله', infra_up: 'زیرساخت وصل شد', infra_down: 'زیرساخت قطع شد',
  };
  var CREDENTIAL_REF_RE = /^secret:[A-Z][A-Z0-9_]{2,63}$/;
  var CODE_RE = /^[a-z0-9][a-z0-9_-]{1,39}$/;
  var SLUG_RE = /^[a-z0-9][a-z0-9-]{2,39}$/;
  var ENDPOINT_RE = /^(https?|tcp):\/\/[A-Za-z0-9.\-\[\]:]+(:[0-9]{1,5})?(\/[A-Za-z0-9._~\/%-]*)?$/;

  function createApp(opts) {
    var doc = opts.document;
    var win = opts.window || global;
    var fetchImpl = opts.fetch;
    var root = doc.getElementById('app');
    var session = null;
    var current = 'dashboard';
    var flashMsg = null;
    var pending = Promise.resolve();
    /* تایمر تازه‌سازی خودکار «پایش ناوگان»؛ در هر render پاک می‌شود تا صفحهٔ
       دیگر درخواست بی‌جا نزند و هیچ handle بازی نماند. */
    var fleetTimer = null;
    var fleetExpiryTimer = null;

    /* ── DOM ─────────────────────────────────────────────────────────── */
    function h(tag, attrs, kids) {
      var el = doc.createElement(tag);
      if (attrs) {
        Object.keys(attrs).forEach(function (k) {
          var v = attrs[k];
          if (v === null || v === undefined || v === false) return;
          if (k === 'text') el.textContent = String(v);
          else if (k === 'class') el.className = v;
          else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2), v);
          else el.setAttribute(k, v === true ? '' : String(v));
        });
      }
      (kids || []).forEach(function (c) {
        if (c === null || c === undefined || c === false) return;
        el.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c);
      });
      return el;
    }
    function icon(d) {
      var NS = 'http://www.w3.org/2000/svg';
      var svg = doc.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.8');
      svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
      var p = doc.createElementNS(NS, 'path'); p.setAttribute('d', d); svg.appendChild(p);
      return svg;
    }
    function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
    function setState(box, kind, text) {
      clear(box).appendChild(h('div', { class: 'state', 'data-state': kind,
        role: kind === 'error' ? 'alert' : 'status', text: text }));
    }
    function badge(status) {
      var s = STATUS_LABEL[status] || [String(status || '—'), ''];
      return h('span', { class: 'badge ' + s[1], 'data-status': status || '', text: s[0] });
    }
    function table(cols, rows, rowFn) {
      return h('div', { class: 'table-wrap' }, [h('table', null, [
        h('thead', null, [h('tr', null, cols.map(function (c) { return h('th', { scope: 'col', text: c }); }))]),
        h('tbody', null, rows.map(function (r) { return h('tr', null, rowFn(r).map(function (c) {
          return h('td', null, [typeof c === 'string' ? doc.createTextNode(c) : c]); })); })),
      ])]);
    }
    function card(title, kids) { return h('section', { class: 'card' }, [h('h2', { text: title })].concat(kids || [])); }
    function errText(r) {
      var code = r && r.body && r.body.error;
      var base = ERRORS[code] || ERRORS[r && r.kind] || ('خطا' + (r && r.status ? ' (' + faNum(r.status) + ')' : ''));
      var detail = r && r.body && typeof r.body.detail === 'string' ? r.body.detail : '';
      return detail ? base + ' — ' + detail : base;
    }
    function flash(kind, text) { flashMsg = { kind: kind, text: text }; }

    /* ── API: same-origin، بدون cookie، بدون redirect ───────────────── */
    function api(method, path, body, signal) {
      var sentSession = session;
      var headers = { accept: 'application/json', 'x-request-id': requestId() };
      if (sentSession) headers.authorization = 'Bearer ' + sentSession.token;
      var init = { method: method, headers: headers, credentials: 'omit', redirect: 'error', cache: 'no-store' };
      if (signal) init.signal = signal;
      if (body !== undefined) { headers['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
      return Promise.resolve().then(function () { return fetchImpl(API + path, init); }).then(function (res) {
        var ct = String((res.headers && res.headers.get && res.headers.get('content-type')) || '');
        if (ct.indexOf('application/json') !== 0) return { ok: false, status: res.status, kind: 'bad_response', body: null };
        return res.json().then(function (j) {
          var out = { ok: res.status >= 200 && res.status < 300 && j && j.ok !== false, status: res.status, body: j };
          if (res.status === 401 && sentSession && session === sentSession) { session = null; flash('error', ERRORS.unauthorized); render(); }
          return out;
        }, function () { return { ok: false, status: res.status, kind: 'bad_response', body: null }; });
      }, function () { return { ok: false, status: 0, kind: 'network', body: null }; });
    }

    /* ── پوسته ─────────────────────────────────────────────────────── */
    function themeMode() {
      try { var v = win.localStorage.getItem(THEME_KEY); if (v === 'light' || v === 'dark') return v; } catch (e) { /* noop */ }
      return 'system';
    }
    function applyTheme(mode) {
      var el = doc.documentElement;
      if (mode === 'light' || mode === 'dark') el.setAttribute('data-theme', mode);
      else el.removeAttribute('data-theme');
      try { if (mode === 'system') win.localStorage.removeItem(THEME_KEY); else win.localStorage.setItem(THEME_KEY, mode); } catch (e) { /* noop */ }
    }
    function themeButton(compact) {
      var labels = { system: 'پوسته: سیستم', light: 'پوسته: روشن', dark: 'پوسته: تاریک' };
      /* ردیف ۱۸۰: در پای منو فقط آیکن (خورشید/ماه/نیم‌دایره) با برچسب در title */
      var ICON = { system: 'M12 3a9 9 0 1 0 0 18zM12 3a9 9 0 0 1 0 18', light: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
        dark: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z' };
      function paint(btn, mode) {
        if (!compact) { btn.textContent = labels[mode]; return; }
        clear(btn).appendChild(icon(ICON[mode]));
        btn.setAttribute('title', labels[mode]); btn.setAttribute('aria-label', labels[mode]);
      }
      var btn = h('button', { type: 'button', class: compact ? 'btn icon-b sm' : 'btn', 'data-action': 'theme' });
      paint(btn, themeMode());
      btn.addEventListener('click', function () {
        var next = { system: 'light', light: 'dark', dark: 'system' }[themeMode()];
        applyTheme(next);
        paint(btn, next);
      });
      return btn;
    }
    /* «چه چیزهایی تازه است؟» پنل وب مالک — از RELEASE_NOTES.json (مخاطب owner) */
    function whatsNew() {
      var wrap;
      function close() { if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap); }
      var list = h('div', { class: 'wn-list' }, OWNER_WHATS_NEW.map(function (r) {
        return h('section', { class: 'wn-ver' }, [h('h3', null, [h('span', { text: 'نسخهٔ ' }), h('span', { class: 'mono', text: r.v })]),
          h('ul', null, r.n.map(function (t) { return h('li', { text: t }); }))]);
      }));
      var box = h('div', { class: 'modal card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'wn-title', id: 'whats-new' }, [
        h('h2', { id: 'wn-title', text: 'چه چیزهایی تازه است؟' }), list,
        h('div', { class: 'actions' }, [h('button', { type: 'button', class: 'btn primary', 'data-action': 'whats-new-close', text: 'باشه', onclick: close })]),
      ]);
      wrap = h('div', { class: 'modal-backdrop', id: 'dialog-wn', onclick: function (e) { if (e.target === wrap) close(); } }, [box]);
      root.appendChild(wrap);
    }
    function helloText() {
      var hr = new Date().getHours();
      var g = hr < 12 ? 'صبح بخیر' : hr < 17 ? 'روز بخیر' : 'عصر بخیر';
      return g;
    }
    function todayText() {
      /* «چهارشنبه ۴ آذر ۱۴۰۵» — قطعه‌ها جدا، تا ترتیب مرورگرها یکی باشد */
      try {
        var parts = {};
        new Intl.DateTimeFormat('fa-IR-u-ca-persian', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
          .formatToParts(new Date()).forEach(function (x) { parts[x.type] = x.value; });
        return parts.weekday + ' ' + parts.day + ' ' + parts.month + ' ' + parts.year;
      } catch (e) { return ''; }
    }
    function flashEl() {
      if (!flashMsg) return null;
      var el = h('div', { class: 'flash', 'data-kind': flashMsg.kind, role: flashMsg.kind === 'error' ? 'alert' : 'status', text: flashMsg.text });
      flashMsg = null;
      return el;
    }

    function render() {
      if (fleetTimer !== null) { try { win.clearInterval(fleetTimer); } catch (e) { /* noop */ } fleetTimer = null; }
      if (fleetExpiryTimer !== null) { try { win.clearTimeout(fleetExpiryTimer); } catch (e) { /* noop */ } fleetExpiryTimer = null; }
      clear(root);
      if (!session) { renderLogin(); pending = Promise.resolve(); return pending; }
      var caps = capsFor(session.role);
      /* ردیف ۱۸۰ (طرح ۲، مو به مو): لوگو + «پنل مالک»، جستجوی Ctrl K، بخش‌های
         «اصلی / کسب‌وکار / سیستم»، و پای منو با آواتار، نام و نقش. */
      var items = [];
      var search = h('input', { class: 'nav-search', type: 'search', placeholder: 'جستجو در پنل…', 'aria-label': 'جستجو در پنل' });
      PAGES.forEach(function (p) {
        if (p.sec) items.push(h('div', { class: 'nav-sec', text: p.sec }));
        items.push(h('button', { type: 'button', class: 'navitem', 'data-page': p.id,
          'aria-current': p.id === current ? 'page' : null,
          onclick: function () { show(p.id); } }, [icon(p.icon), h('span', { text: p.title })]));
      });
      search.addEventListener('input', function () {
        var q = search.value.trim();
        items.forEach(function (el) {
          if (el.classList.contains('navitem')) el.hidden = !!q && el.textContent.indexOf(q) < 0;
          else el.hidden = !!q;
        });
      });
      search.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter') return;
        var hit = items.filter(function (el) { return el.classList.contains('navitem') && !el.hidden; })[0];
        if (hit) hit.click();
      });
      doc.onkeydown = function (e) { if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); search.focus(); } };
      var who = (ROLE_LABEL[session.role] || 'مالک').slice(0, 1);
      var ROLE_SHORT = { platform_owner: 'مالک', platform_operator: 'اپراتور', platform_support: 'پشتیبان' };
      var nav = h('nav', { class: 'sidebar', 'aria-label': 'بخش‌های پنل' }, [
        h('div', { class: 'brand' }, [h('img', { src: 'icons/logo-mark.png', alt: '' }),
          h('div', {}, [h('b', { text: 'پایش' }), h('small', { text: 'پنل مالک' })])]),
        h('label', { class: 'nav-find' }, [icon('M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3'), search, h('kbd', { text: 'Ctrl K' })]),
      ].concat(items).concat([
        /* پای منو مثل طرح: آواتار، نام و نقش؛ پوسته و خروج آیکن‌های کوچک کنارش */
        h('div', { class: 'nav-foot' }, [h('span', { class: 'av', text: who }),
          h('div', { class: 'nf-t' }, [h('b', { text: ROLE_LABEL[session.role] || 'مالک' }), h('small', { 'data-role': session.role, text: ROLE_SHORT[session.role] || '' })]),
          themeButton(true),
          h('button', { type: 'button', class: 'btn icon-b sm', 'data-action': 'logout', onclick: logout, title: 'خروج', 'aria-label': 'خروج' },
            [icon('M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9')])]),
      ]));
      var page = PAGES.filter(function (p) { return p.id === current; })[0] || PAGES[0];
      var body = h('div', { id: 'page', 'data-page': page.id });
      var main = h('main', { class: 'main' }, [
        h('header', { class: 'topbar' }, [
          h('div', { class: 'hello' }, [
            h('h1', { text: page.id === 'dashboard' ? helloText() : page.title }),
            h('p', { class: 'hello-sub', text: todayText() }),
          ]),
          /* طرح ۲: «✦ نسخهٔ … · تازه‌ها»، زنگ و آواتار */
          h('div', { class: 'who' }, [
            OWNER_WHATS_NEW.length ? h('button', { type: 'button', class: 'btn ver-pill', 'data-action': 'whats-new', onclick: whatsNew },
              [icon('M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 3v4M21 5h-4'), h('span', { class: 'vp-t', text: 'نسخهٔ ' }), h('b', { class: 'mono', text: OWNER_WHATS_NEW[0].v }), h('span', { text: ' · تازه‌ها' })]) : null,
            h('button', { type: 'button', class: 'btn icon-b', 'data-action': 'bell', title: 'سلامت و هشدارها', 'aria-label': 'سلامت و هشدارها', onclick: function () { show('health'); } },
              [icon('M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0')]),
            h('span', { class: 'av me', title: ROLE_LABEL[session.role] || '', text: who }),
          ]),
        ]),
        flashEl(),
        body,
      ]);
      root.appendChild(h('div', { class: 'shell', 'data-caps': Object.keys(caps).filter(function (k) { return caps[k]; }).join(' ') }, [nav, main]));
      pending = Promise.resolve(LOADERS[page.id](body, caps)).catch(function () {
        setState(body, 'error', ERRORS.internal_error);
      });
      return pending;
    }

    function show(id) {
      if (!PAGES.some(function (p) { return p.id === id; })) id = 'dashboard';
      current = id;
      try { if (win.location && win.location.hash !== '#/' + id) win.history.replaceState(null, '', '#/' + id); } catch (e) { /* noop */ }
      return render();
    }
    function logout() { session = null; flash('ok', 'از پنل خارج شدید.'); render(); }
    function setSession(token) {
      var c = decodeClaims(token);
      if (!c) return false;
      session = { token: token, sub: c.sub, role: c.role, exp: c.exp };
      return true;
    }

    /* ── ورود + TOTP (fail-closed) ──────────────────────────────────── */
    function renderLogin() {
      var msg = h('div', { id: 'login-msg' });
      var f = flashEl(); if (f) msg.appendChild(f);
      var idIn = h('input', { class: 'input', name: 'login_id', id: 'login_id', autocomplete: 'username', required: true, dir: 'ltr' });
      var pwIn = h('input', { class: 'input', name: 'password', id: 'password', type: 'password', autocomplete: 'current-password', required: true, dir: 'ltr' });
      var totpIn = h('input', { class: 'input', name: 'totp', id: 'totp', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6', required: true, dir: 'ltr' });
      var submit = h('button', { type: 'submit', class: 'btn primary', text: 'ورود' });
      var form = h('form', { class: 'card', id: 'login-form', novalidate: true }, [
        h('h2', { text: 'ورود به پنل مالک' }),
        h('p', { class: 'notice', text: 'این پنل از برنامهٔ مدرسه جداست. ورود دومرحله‌ای (TOTP) اجباری است.' }),
        msg,
        h('label', { for: 'login_id', text: 'شناسهٔ ورود' }), idIn,
        h('label', { for: 'password', text: 'رمز عبور' }), pwIn,
        h('label', { for: 'totp', text: 'کد دومرحله‌ای ۶ رقمی' }), totpIn,
        h('div', { class: 'row', style: null }, [submit, themeButton()]),
      ]);
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var loginId = String(idIn.value || '').trim();
        var password = String(pwIn.value || '');
        var totp = normDigits(totpIn.value).trim();
        pwIn.value = ''; totpIn.value = '';
        clear(msg);
        if (!loginId || !password) { msg.appendChild(h('div', { class: 'flash', 'data-kind': 'error', role: 'alert', text: 'شناسه و رمز را وارد کنید.' })); return; }
        if (!/^[0-9]{6}$/.test(totp)) { msg.appendChild(h('div', { class: 'flash', 'data-kind': 'error', role: 'alert', text: 'کد دومرحله‌ای باید ۶ رقم باشد.' })); return; }
        submit.disabled = true;
        pending = api('POST', '/auth/login', { login_id: loginId, password: password, totp: totp }).then(function (r) {
          submit.disabled = false;
          var tok = r.ok && r.body && typeof r.body.token === 'string' ? r.body.token : '';
          if (tok && setSession(tok)) { current = 'dashboard'; return render(); }
          var text = r.status === 404 || r.status === 501 ? ERRORS.login_unavailable
            : (r.status === 401 ? ERRORS.login_failed : (r.ok ? ERRORS.bad_response : errText(r)));
          msg.appendChild(h('div', { class: 'flash', 'data-kind': 'error', role: 'alert', text: text }));
        });
      });
      root.appendChild(h('div', { class: 'login' }, [
        h('div', { class: 'brand' }, [h('img', { src: 'icons/logo-mark.png', alt: '' }), h('span', { text: 'پنل مالک پلتفرم پایش' })]),
        form,
      ]));
    }

    /* ── دیالوگ تأیید با دلیل اجباری ────────────────────────────────── */
    function confirmDialog(o) {
      return new Promise(function (resolve) {
        var reason = h('textarea', { class: 'input', id: 'dlg-reason', rows: '3', required: true });
        var retype = o.retype ? h('input', { class: 'input', id: 'dlg-retype', dir: 'ltr', autocomplete: 'off' }) : null;
        var err = h('div', { id: 'dlg-error' });
        var extra = (o.fields || []).map(function (f) { return f.el; });
        function close(v) { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); resolve(v); }
        var ok = h('button', { type: 'submit', class: 'btn ' + (o.danger ? 'danger' : 'primary'), 'data-action': 'dlg-submit', text: o.submit || 'تأیید' });
        var cancel = h('button', { type: 'button', class: 'btn', 'data-action': 'dlg-cancel', text: 'انصراف', onclick: function () { close(null); } });
        var form = h('form', { class: 'modal card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dlg-title', novalidate: true }, [
          h('h2', { id: 'dlg-title', text: o.title }),
        ].concat((o.lines || []).map(function (t) { return h('p', { text: t }); }))
          .concat(extra)
          .concat([
            h('label', { for: 'dlg-reason', text: 'دلیل (اجباری، دست‌کم ۱۰ نویسه)' }), reason,
            retype ? h('label', { for: 'dlg-retype', text: 'برای تأیید دوباره، این مقدار را تایپ کنید: ' + o.retype }) : null,
            retype, err, h('div', { class: 'actions' }, [ok, cancel]),
          ]));
        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          clear(err);
          var r = String(reason.value || '').trim();
          if (r.length < 10) { err.appendChild(h('div', { class: 'flash', 'data-kind': 'error', role: 'alert', text: ERRORS.reason_too_short })); return; }
          if (retype && String(retype.value || '').trim() !== o.retype) { err.appendChild(h('div', { class: 'flash', 'data-kind': 'error', role: 'alert', text: 'مقدار تأیید با مقدار خواسته‌شده یکسان نیست.' })); return; }
          var values = {};
          (o.fields || []).forEach(function (f) { values[f.name] = f.read(); });
          if (o.validate) { var m = o.validate(values); if (m) { err.appendChild(h('div', { class: 'flash', 'data-kind': 'error', role: 'alert', text: m })); return; } }
          close({ reason: r, values: values });
        });
        var wrap = h('div', { class: 'modal-backdrop', id: 'dialog' }, [form]);
        root.appendChild(wrap);
        reason.focus();
      });
    }

    function afterMutation(r, okText) {
      if (r.ok) flash('ok', okText); else flash('error', errText(r));
      return render();
    }

    /* ردیف ۱۸۰ — کارت «مدارس» داشبورد: فقط فراداده (شناسهٔ کوتاه، پلن، وضعیت، پایان اشتراک) */
    var ATTENTION = { suspended: 1, past_due: 1, grace: 1, canceled: 1, expired: 1, disabled: 1, locked: 1 };
    function needsAttention(x) {
      if (ATTENTION[x.status]) return true;
      var end = x.ends_at ? new Date(x.ends_at).getTime() : NaN;
      return isFinite(end) && end - Date.now() < 14 * 86400000;
    }
    function schoolsCard(all) {
      var tab = 'all';
      var listBox = h('div', { class: 'sch-list' });
      var tabs = h('div', { class: 'seg', role: 'tablist', 'aria-label': 'صافی مدارس' });
      function paint() {
        var rows = all.filter(function (x) {
          return tab === 'all' || (tab === 'trial' && x.status === 'trialing') || (tab === 'attention' && needsAttention(x));
        }).slice(0, 5);
        Array.prototype.forEach.call(tabs.children, function (b) { b.setAttribute('aria-selected', b.getAttribute('data-tab') === tab ? 'true' : 'false'); });
        if (!rows.length) {
          return setState(listBox, 'empty', !all.length ? 'هنوز مدرسه‌ای ثبت نشده است.' : tab === 'trial' ? 'مدرسه‌ای در دورهٔ آزمایشی نیست.' : 'همهٔ مدارس روبه‌راه‌اند.');
        }
        clear(listBox).appendChild(table(['مدرسه', 'پلن', 'وضعیت', 'پایان اشتراک'], rows, function (x) {
          return [h('span', { class: 'sch' }, [h('span', { class: 'av', text: String(x.plan_code || 'م').slice(0, 1) }), h('code', { title: x.tenant_id, text: shortId(x.tenant_id) })]),
            x.plan_code || '—', badge(x.status), faDate(x.ends_at)];
        }));
      }
      [['all', 'همه'], ['trial', 'آزمایشی'], ['attention', 'نیازمند توجه']].forEach(function (p) {
        tabs.appendChild(h('button', { type: 'button', role: 'tab', class: 'seg-b', 'data-tab': p[0], text: p[1], onclick: function () { tab = p[0]; paint(); } }));
      });
      paint();
      return h('section', { class: 'card', id: 'dash-schools' }, [
        h('div', { class: 'card-h' }, [h('h2', { text: 'مدارس' }), tabs,
          h('button', { type: 'button', class: 'lnk', 'data-action': 'schools-all', onclick: function () { show('schools'); } },
            [h('span', { text: 'مشاهدهٔ همه' }), icon('M15 18l-6-6 6-6')])]),
        listBox,
      ]);
    }

    /* کارت فشردهٔ «پایش ناوگان» برای داشبورد — از گزارش تجمیعی مانیتور کلادفلر.
       هیچ .notice و هیچ .state ندارد (داشبورد طبق آزمون، notice نمی‌گیرد). */
    function fleetKpiComplete(k) {
      if (!k || typeof k !== 'object') return false;
      var fields = ['schools_total', 'schools_online', 'infra_total', 'infra_ok', 'alerts_open', 'fleet_uptime_pct_24h', 'students_total', 'users_active_total'];
      return fields.every(function (name) { return typeof k[name] === 'number' && isFinite(k[name]) && k[name] >= 0; }) &&
        k.schools_online <= k.schools_total && k.infra_ok <= k.infra_total && k.fleet_uptime_pct_24h <= 100 &&
        !(k.alerts_open === 0 && (k.schools_online < k.schools_total || k.infra_ok < k.infra_total));
    }
    function fleetStrip(rep) {
      var k = rep.kpi || {};
      var stat = function (label, value, sub, metric) {
        return h('div', { class: 'stat', 'data-metric': metric }, [h('span', { text: label }), h('b', { text: value }), h('small', { class: 'delta', text: sub })]);
      };
      var timestamp = Number(rep.generated_at);
      var staleAfter = Number(rep.stale_ms) > 0 ? Math.min(Number(rep.stale_ms), 900000) : 900000;
      var status = !timestamp || timestamp > Date.now() + 60000 || Date.now() - timestamp > staleAfter ? 'stale'
        : (!fleetKpiComplete(k) || !k.schools_total || !k.infra_total ? 'incomplete' : (k.alerts_open > 0 ? 'alerts' : 'ok'));
      var labels = { stale: 'زمان گزارش نامعتبر یا قدیمی است', incomplete: 'دادهٔ پایش کامل نیست', alerts: faNum(k.alerts_open) + ' هشدار باز', ok: 'بدون هشدار' };
      var alertBadge = h('span', { class: 'badge ' + (status === 'ok' ? 'ok' : status === 'alerts' ? 'bad' : 'warn'),
        'data-fleet': 'status', 'data-state': status, text: labels[status] });
      return h('section', { class: 'card', id: 'dash-fleet' }, [
        h('div', { class: 'card-h' }, [h('h2', { text: 'پایش ناوگان' }), alertBadge, h('small', { 'data-fleet': 'generated-at', text: 'آخرین گزارش: ' + faDate(rep.generated_at) }),
          h('button', { type: 'button', class: 'lnk', 'data-action': 'fleet-open', onclick: function () { show('health'); } },
            [h('span', { text: 'گزارش کامل' }), icon('M15 18l-6-6 6-6')])]),
        Number(k.labeled_simulation_count) > 0 ? h('p', { 'data-fleet': 'simulation', role: 'status',
          text: faNum(k.labeled_simulation_count) + ' مدرسه برچسب شبیه‌سازی دارند؛ این داده‌ها نشانهٔ اتصال مدارس واقعی نیستند و در شمارش زیر آمده‌اند.' }) : null,
        h('div', { class: 'stats' }, [
          stat('مدارس آنلاین', faNum(k.schools_online) + ' / ' + faNum(k.schools_total), 'از کل ناوگان', 'fleet-online'),
          stat('پوشش ۲۴ ساعت', faNum(k.fleet_uptime_pct_24h) + '٪', 'ضربان قلب مدارس', 'fleet-uptime24'),
          stat('دانش‌آموزان', faNum(k.students_total), 'روی سرویس مدارس', 'fleet-students'),
          stat('کاربران فعال', faNum(k.users_active_total), 'دستگاه همگام', 'fleet-users'),
          stat('سلامت زیرساخت', faNum(k.infra_ok) + ' / ' + faNum(k.infra_total), 'سرویس‌های کلادفلر', 'fleet-infra'),
        ]),
      ]);
    }

    /* پایش مستقل از خلاصه بارگیری می‌شود؛ شکست، دادهٔ قدیمی را پنهان و
       خودِ خطا را نمایش می‌دهد. render تایمر را در تغییر صفحه پاک می‌کند. */
    function dashboardFleet(body) {
      var target = h('div', { id: 'dash-fleet-holder' }); body.appendChild(target);
      function state(code, text) {
        clear(target).appendChild(h('section', { class: 'card', id: 'dash-fleet' }, [
          h('div', { class: 'card-h' }, [h('h2', { text: 'پایش ناوگان' }),
            h('span', { class: 'badge warn', 'data-fleet': 'status', 'data-state': code, text: text }),
            h('button', { type: 'button', class: 'lnk', 'data-action': 'fleet-open', text: 'گزارش کامل', onclick: function () { show('health'); } })])
        ]));
      }
      var busy = false;
      function refresh() {
        if (busy || target.isConnected === false) return;
        busy = true;
        var controller = typeof win.AbortController === 'function' ? new win.AbortController() : null;
        var timeoutId;
        var timeout = new Promise(function (resolve) {
          timeoutId = win.setTimeout(function () {
            if (controller) controller.abort();
            resolve({ ok: false, kind: 'timeout' });
          }, 10000);
        });
        Promise.race([api('GET', '/health/fleet/report', undefined, controller && controller.signal), timeout]).then(function (f) {
          win.clearTimeout(timeoutId);
          busy = false;
          if (target.isConnected === false) return;
          if (!f || !f.ok || !f.body) return state('unavailable', 'دریافت گزارش پایش ناموفق بود');
          if (f.body.configured === false) return state('unconfigured', 'مانیتور پیکربندی نشده است');
          if (f.body.reachable !== true || !f.body.kpi) return state('unavailable', 'مانیتور در دسترس نیست');
          clear(target).appendChild(fleetStrip(f.body));
          if (fleetExpiryTimer !== null) win.clearTimeout(fleetExpiryTimer);
          var generated = Number(f.body.generated_at);
          var lifetime = Number(f.body.stale_ms) > 0 ? Math.min(Number(f.body.stale_ms), 900000) : 900000;
          if (isFinite(generated) && generated > 0 && Date.now() - generated <= lifetime) {
            fleetExpiryTimer = win.setTimeout(function () {
              fleetExpiryTimer = null;
              if (target.isConnected !== false) state('stale', 'زمان گزارش قدیمی است');
            }, Math.max(1, generated + lifetime - Date.now() + 1));
          }
        }, function () { win.clearTimeout(timeoutId); busy = false; if (target.isConnected !== false) state('unavailable', 'دریافت گزارش پایش ناموفق بود'); });
      }
      state('loading', 'در حال دریافت گزارش پایش…');
      refresh();
      if (typeof win.setInterval === 'function') fleetTimer = win.setInterval(refresh, 30000);
    }

    /* ── صفحه‌ها ───────────────────────────────────────────────────── */
    var LOADERS = {
      dashboard: function (body) {
        var box = h('div'); body.appendChild(box);
        setState(box, 'loading', 'در حال دریافت خلاصه…');
        if (session && session.role === 'platform_owner') dashboardFleet(body);
        return api('GET', '/dashboard').then(function (r) {
          if (!r.ok) return setState(box, 'error', errText(r));
          var d = r.body.dashboard || {};
          var items = [['subscriptions', 'اشتراک‌ها'], ['plans', 'پلن‌ها'], ['active_users', 'کاربران فعال پلتفرم'], ['open_grants', 'مجوزهای باز پشتیبانی']];
          if (items.every(function (i) { return !Number(d[i[0]]); })) return setState(box, 'empty', 'هنوز داده‌ای برای خلاصه وجود ندارد.');
          /* KPI طرح ۲: برچسب ۱۲٫۵، عدد ۲۶، خط توضیح ۱۱٫۵ و آیکن خط‌دار ۱۶ در گوشه */
          var KI = { subscriptions: ['M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6', 'مدرسهٔ دارای اشتراک'],
            plans: ['M4 6h16v12H4zM4 10h16M8 15h3', 'پلن تعریف‌شده'],
            active_users: ['M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.1a4 4 0 0 1 0 7.8M22 21v-1a6 6 0 0 0-4-5.6', 'حساب فعال پلتفرم'],
            open_grants: ['M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z', 'درخواست باز'] };
          clear(box).appendChild(h('div', { class: 'stats' }, items.map(function (i) {
            var k = KI[i[0]];
            return h('div', { class: 'stat', 'data-metric': i[0] }, [h('i', { class: 'k-ic' }, [icon(k[0])]), h('span', { text: i[1] }), h('b', { text: faNum(d[i[0]]) }), h('small', { class: 'delta', text: k[1] })]);
          })));
          /* ردیف ۱۸۰ (طرح ۲، مو به مو): کارت «مدارس» با زبانه‌های همه / آزمایشی / نیازمند توجه */
          /* بدون مسدود کردن KPIها: کارت مدارس وقتی فهرست رسید اضافه می‌شود (خطا ⇒ بدون کارت) */
          api('GET', '/tenants').then(function (t) {
            if (t && t.ok && box.isConnected !== false) box.appendChild(schoolsCard((t.body && t.body.tenants) || []));
          });

        });
      },

      schools: function (body, caps) {
        var box = h('div'); body.appendChild(card('فهرست مدارس', [caps.createSchool ? h('div', { class: 'actions' }, [
          h('button', { type: 'button', class: 'btn primary', 'data-action': 'create-school', text: 'ساخت مدرسه', onclick: function () { createSchool(); } })]) : null, box]));
        var delBox = caps.deleteRequest ? h('div') : null;
        if (delBox) body.appendChild(card('درخواست‌های حذف مدرسه (چهارچشمی + ۲۴ ساعت)', [delBox]));
        setState(box, 'loading', 'در حال دریافت مدارس…');
        if (delBox) setState(delBox, 'loading', 'در حال دریافت درخواست‌های حذف…');
        var calls = [api('GET', '/tenants')];
        if (delBox) calls.push(api('GET', '/tenant-deletions'));
        return Promise.all(calls).then(function (rs) {
          var r = rs[0], d = rs[1];
          var open = {};
          var dels = d && d.ok ? (d.body.requests || []) : [];
          dels.forEach(function (x) { if (x.status === 'pending' || x.status === 'approved') open[x.tenant_id] = x; });
          if (!r.ok) setState(box, 'error', errText(r));
          else if (!(r.body.tenants || []).length) setState(box, 'empty', 'هنوز مدرسه‌ای ثبت نشده است.');
          else clear(box).appendChild(table(['مدرسه', 'پلن', 'وضعیت', 'پایان اشتراک', 'عملیات'], r.body.tenants, function (t) {
            var acts = [];
            if (caps.suspend && t.status !== 'suspended' && t.status !== 'canceled') acts.push(h('button', { type: 'button', class: 'btn', 'data-action': 'suspend', 'data-tenant': t.tenant_id, text: 'تعلیق',
              onclick: function () { suspendTenant(t); } }));
            if (caps.deleteRequest && open[t.tenant_id]) acts.push(h('span', { class: 'badge warn', 'data-deletion': open[t.tenant_id].status, text: 'درخواست حذف باز' }));
            else if (caps.deleteRequest && t.status !== 'canceled') acts.push(h('button', { type: 'button', class: 'btn danger', 'data-action': 'delete-request', 'data-tenant': t.tenant_id, text: 'درخواست حذف',
              onclick: function () { deleteTenant(t); } }));
            return [h('code', { title: t.tenant_id, text: shortId(t.tenant_id) }), t.plan_code || '—', badge(t.status), faDate(t.ends_at),
              acts.length ? h('div', { class: 'actions' }, acts) : h('span', { class: 'badge', text: 'فقط مشاهده' })];
          }));
          if (!delBox) return;
          if (!d.ok) return setState(delBox, 'error', errText(d));
          if (!dels.length) return setState(delBox, 'empty', 'درخواست حذفی ثبت نشده است.');
          clear(delBox).appendChild(table(['مدرسه', 'وضعیت', 'درخواست', 'تأیید', 'اجرا از', 'نگهداری داده تا', 'عملیات'], dels, function (x) {
            var acts = [];
            var mine = session && x.requested_by === session.sub;
            if (x.status === 'pending' && !mine) acts.push(h('button', { type: 'button', class: 'btn primary', 'data-action': 'deletion-approve', 'data-request': x.id, text: 'تأیید (مالک دوم)',
              onclick: function () { approveDeletion(x); } }));
            if (x.status === 'pending' && mine) acts.push(h('span', { class: 'badge', 'data-wait': 'second-owner', text: 'منتظر تأیید مالک دیگر' }));
            if (x.status === 'approved') {
              var due = new Date(x.not_before).getTime() <= Date.now();
              if (due) acts.push(h('button', { type: 'button', class: 'btn danger', 'data-action': 'deletion-execute', 'data-request': x.id, text: 'اجرا',
                onclick: function () { executeDeletion(x); } }));
              else acts.push(h('span', { class: 'badge', 'data-wait': 'delay', text: 'مهلت ۲۴ ساعته در جریان است' }));
            }
            if (x.status === 'pending' || x.status === 'approved') acts.push(h('button', { type: 'button', class: 'btn', 'data-action': 'deletion-cancel', 'data-request': x.id, text: 'لغو',
              onclick: function () { cancelDeletion(x); } }));
            return [h('code', { title: x.tenant_id, text: shortId(x.tenant_id) }), badge(x.status), faDate(x.created_at), faDate(x.approved_at),
              faDate(x.not_before), faDate(x.retain_until), acts.length ? h('div', { class: 'actions' }, acts) : h('span', { text: '—' })];
          }));
          delBox.appendChild(h('p', { class: 'notice', text: 'اجرا یعنی توقف سرویس و لغو اشتراک؛ داده دست‌کم ۱۸۰ روز نگه داشته می‌شود و هیچ داده‌ای از این پنل نابود نمی‌شود.' }));
        });
      },

      plans: function (body, caps) {
        var plansBox = h('div'); var subsBox = h('div');
        var planCard = card('پلن‌ها', [plansBox]);
        if (caps.createPlan) planCard.insertBefore(h('div', { class: 'actions' }, [h('button', { type: 'button', class: 'btn primary', 'data-action': 'create-plan', text: 'پلن جدید', onclick: createPlan })]), plansBox);
        body.appendChild(planCard);
        body.appendChild(card('اشتراک‌ها', [subsBox]));
        setState(plansBox, 'loading', 'در حال دریافت پلن‌ها…');
        setState(subsBox, 'loading', 'در حال دریافت اشتراک‌ها…');
        return Promise.all([api('GET', '/plans'), api('GET', '/subscriptions')]).then(function (rs) {
          var p = rs[0], s = rs[1];
          if (!p.ok) setState(plansBox, 'error', errText(p));
          else if (!(p.body.plans || []).length) setState(plansBox, 'empty', 'هنوز پلنی تعریف نشده است.');
          else clear(plansBox).appendChild(table(['کد', 'نام', 'سقف کاربر', 'سقف هنرجو', 'فضا', 'وضعیت'], p.body.plans, function (x) {
            return [h('code', { text: x.code }), x.name || '—', faNum(x.max_users), faNum(x.max_students), faBytes(Number(x.storage_mb) * 1048576),
              x.archived_at ? h('span', { class: 'badge bad', text: 'بایگانی' }) : h('span', { class: 'badge ok', text: 'فعال' })];
          }));
          if (!s.ok) return setState(subsBox, 'error', errText(s));
          var subs = s.body.subscriptions || [];
          if (!subs.length) return setState(subsBox, 'empty', 'هنوز اشتراکی ثبت نشده است.');
          clear(subsBox).appendChild(table(['مدرسه', 'پلن', 'وضعیت', 'شروع', 'پایان', 'عملیات'], subs, function (x) {
            return [h('code', { title: x.tenant_id, text: shortId(x.tenant_id) }), x.plan_code || '—', badge(x.status), faDate(x.starts_at), faDate(x.ends_at),
              caps.renew ? h('button', { type: 'button', class: 'btn', 'data-action': 'renew', 'data-subscription': x.id, text: 'تمدید', onclick: function () { renew(x); } })
                : h('span', { class: 'badge', text: 'فقط مشاهده' })];
          }));
        });
      },

      limits: function (body) {
        var pick = h('select', { class: 'input', id: 'limits-tenant', 'aria-label': 'انتخاب مدرسه' });
        var detail = h('div', { id: 'limits-detail' });
        var head = h('div');
        body.appendChild(card('سقف و مصرف هر مدرسه', [head, detail]));
        setState(head, 'loading', 'در حال دریافت مدارس…');
        function loadOne(tid) {
          setState(detail, 'loading', 'در حال دریافت سقف و مصرف…');
          return Promise.all([api('GET', '/tenants/' + encodeURIComponent(tid) + '/limits'), api('GET', '/tenants/' + encodeURIComponent(tid) + '/usage')]).then(function (rs) {
            var l = rs[0], u = rs[1];
            if (!l.ok) return setState(detail, 'error', errText(l));
            if (!u.ok) return setState(detail, 'error', errText(u));
            var lim = l.body.limits, use = u.body.usage;
            if (!lim && !use) return setState(detail, 'empty', 'برای این مدرسه هنوز سقف یا مصرفی ثبت نشده است.');
            lim = lim || {}; use = use || {};
            var pct = Number(lim.storage_bytes) > 0 ? Math.round(100 * Number(use.storage_bytes || 0) / Number(lim.storage_bytes)) : null;
            clear(detail).appendChild(table(['شاخص', 'مصرف', 'سقف'], [
              ['کاربران', faNum(use.users_count), faNum(lim.max_users)],
              ['هنرجویان', faNum(use.students_count), faNum(lim.max_students)],
              ['فضای ذخیره‌سازی', faBytes(use.storage_bytes) + (pct === null ? '' : ' (' + faNum(pct) + '٪)'), faBytes(lim.storage_bytes)],
            ], function (row) { return row; }));
            detail.appendChild(h('p', { class: 'notice', text: 'آخرین محاسبهٔ مصرف: ' + faDate(use.last_recalc_at) + ' — تغییر سقف در این نسخه از UI ممکن نیست.' }));
          });
        }
        return api('GET', '/tenants').then(function (r) {
          if (!r.ok) return setState(head, 'error', errText(r));
          var rows = r.body.tenants || [];
          if (!rows.length) { clear(detail); return setState(head, 'empty', 'هنوز مدرسه‌ای ثبت نشده است.'); }
          rows.forEach(function (t) { pick.appendChild(h('option', { value: t.tenant_id, text: shortId(t.tenant_id) + ' · ' + (t.plan_code || '') })); });
          pick.addEventListener('change', function () { pending = loadOne(pick.value); });
          clear(head).appendChild(h('div', null, [h('label', { for: 'limits-tenant', text: 'مدرسه' }), pick]));
          return loadOne(rows[0].tenant_id);
        });
      },

      /* «پایش ناوگان» — بازسازی کامل مانیتورینگ پنل مدیریت (گزارش کلادفلر، پیشنهاد ۲).
         دادهٔ زنده از سرویس مانیتور کلادفلر (Worker + Durable Object روی دامنهٔ اختصاصی
         monitor.payeshschool.ir) می‌آید و بک‌اند مالک آن را پروکسی می‌کند:
           • گزارش KPI: پوشش ۲۴ ساعت/۷ روز، توزیع نسخه، مدارس قدیمی، هشدارهای باز
           • جدول مدارس با وضعیت زنده و پوشش آپ‌تایم هر مدرسه
           • نمودار ضربان قلب ۲۴ ساعت هر مدرسه (SVG درون‌خطی، بدون کتابخانه)
           • خوراک رویدادها (آنلاین/آفلاین/نسخه/پایگاه/رله/زیرساخت)
           • سلامت زیرساخت کلادفلر + خروجی CSV/JSON + تازه‌سازی خودکار ۳۰ ثانیه
         بدون PAYESH_MONITOR_OWNER_TOKEN در محیط بک‌اند ⇒ configured:false و
         راهنمای تنظیم نمایش داده می‌شود (نه خطا). */
      health: function (body) {
        if (!session || session.role !== 'platform_owner') {
          var platformBox = h('div');
          body.appendChild(card('سلامت API پلتفرم (فقط فراداده)', [platformBox]));
          setState(platformBox, 'loading', 'در حال بررسی سلامت…');
          return api('GET', '/health/summary').then(function (r) {
            if (!r.ok) return setState(platformBox, 'error', errText(r));
            var x = r.body;
            clear(platformBox).appendChild(table(['شاخص', 'مقدار'], [
              ['پیکربندی', x.configured ? 'پیکربندی‌شده' : 'پیکربندی‌نشده'],
              ['نمونهٔ سرور', String(x.instance || '—')],
              ['پیش‌فرض محتوا', String(x.content_default || '—')],
              ['وضعیت امنیت', String(x.security || 'UNKNOWN')],
            ], function (row) { return row; }));
          });
        }
        var repBox = h('div');
        var schoolsBox = h('div');
        var chartBox = h('div');
        var evBox = h('div');
        var infraBox = h('div');
        var apiBox = h('div');
        var lastSchools = [];
        var lastReport = null;
        var lastSnapshot = null;
        var loadGeneration = 0;
        var chartGeneration = 0;
        var activeController = null;
        var healthSession = session;
        function maxAge(data) {
          var value = Number(data && data.stale_ms);
          return isFinite(value) && value > 0 ? Math.min(value, 900000) : 900000;
        }
        function freshAt(timestamp, limit) {
          if (typeof timestamp !== 'number' || !isFinite(timestamp) || timestamp <= 0) return false;
          var age = Date.now() - timestamp;
          return age >= -60000 && age <= limit;
        }
        function invalidateFleet(message) {
          lastSchools = []; lastReport = null; lastSnapshot = null; chartGeneration++;
          clear(chartBox);
          [repBox, schoolsBox, evBox, infraBox].forEach(function (box) { setState(box, 'error', message); });
        }
        function scheduleExpiry(rep, snap) {
          var now = Date.now(), deadlines = [rep.generated_at + maxAge(rep), snap.generated_at + maxAge(snap)];
          (snap.schools || []).forEach(function (s) {
            if (s.online === true && freshAt(s.seen_at, maxAge(snap))) deadlines.push(s.seen_at + maxAge(snap));
          });
          (rep.infra || []).forEach(function (i) {
            if (i.ok && i.fresh === true && freshAt(i.checked_at, maxAge(rep))) deadlines.push(i.checked_at + maxAge(rep));
          });
          var wait = Math.max(1, Math.min.apply(null, deadlines) - now + 1);
          fleetExpiryTimer = win.setTimeout(function () {
            fleetExpiryTimer = null;
            if (body.isConnected !== false && session === healthSession) invalidateFleet('دادهٔ پایش منقضی شده است؛ دوباره تازه‌سازی کنید.');
          }, Math.min(wait, 2147483647));
        }

        var refreshBtn = h('button', { type: 'button', class: 'btn primary', 'data-action': 'fleet-refresh', text: 'تازه‌سازی', onclick: function () { pending = loadAll(false); } });
        var csvBtn = h('button', { type: 'button', class: 'btn', 'data-action': 'fleet-csv', text: 'خروجی CSV', onclick: function () { exportFleet('csv'); } });
        var jsonBtn = h('button', { type: 'button', class: 'btn', 'data-action': 'fleet-json', text: 'خروجی JSON', onclick: function () { exportFleet('json'); } });
        body.appendChild(card('پایش ناوگان — وضعیت زندهٔ مدارس', [h('div', { class: 'actions' }, [refreshBtn, csvBtn, jsonBtn]), repBox]));
        body.appendChild(card('مدارس ناوگان', [schoolsBox, chartBox]));
        body.appendChild(card('رویدادها و هشدارها', [evBox]));
        body.appendChild(card('سلامت زیرساخت کلادفلر', [infraBox]));
        body.appendChild(card('سلامت API پلتفرم (فقط فراداده)', [apiBox]));

        function pctBadge(p) {
          var v = Number(p) || 0;
          var kind = v >= 95 ? 'ok' : (v >= 80 ? 'warn' : 'bad');
          return h('span', { class: 'badge ' + kind, 'data-uptime': String(v), text: faNum(v) + '٪' });
        }
        function statTile(metric, label, value, sub) {
          return h('div', { class: 'stat', 'data-metric': metric }, [h('span', { text: label }), h('b', { text: value }), h('small', { class: 'delta', text: sub })]);
        }
        function download(name, text, mime) {
          try {
            if (typeof win.Blob !== 'function' || !win.URL || typeof win.URL.createObjectURL !== 'function') return false;
            var u = win.URL.createObjectURL(new win.Blob([text], { type: mime }));
            var a = h('a', { href: u, download: name });
            doc.body.appendChild(a); a.click(); doc.body.removeChild(a);
            setTimeout(function () { try { win.URL.revokeObjectURL(u); } catch (e) { /* noop */ } }, 2000);
            return true;
          } catch (e) { return false; }
        }
        function exportFleet(kind) {
          if (!lastSchools.length || !lastReport || !lastSnapshot ||
              !freshAt(lastReport.generated_at, maxAge(lastReport)) || !freshAt(lastSnapshot.generated_at, maxAge(lastSnapshot)) ||
              lastSchools.some(function (s) { return s.online === true && !freshAt(s.seen_at, maxAge(lastSnapshot)); })) {
            flash('error', 'دادهٔ تازه‌ای برای خروجی گرفتن نیست.'); render(); return;
          }
          var day = new Date().toISOString().slice(0, 10);
          var done;
          if (kind === 'csv') {
            var head = ['school_id', 'name', 'online', 'last_seen_iso', 'stale_min', 'version', 'students', 'teachers', 'users_active', 'db_state', 'relay_state', 'latency_ms', 'uptime_pct_24h', 'uptime_pct_7d', 'region'];
            var esc = function (v) {
              var text = String(v === null || v === undefined ? '' : v);
              // CSV quoting alone does not stop spreadsheet formula evaluation.
              if (typeof v === 'string' && /^[\s\x00-\x1f]*[=+\-@]/.test(text)) text = "'" + text;
              return '"' + text.replace(/"/g, '""') + '"';
            };
            var lines = lastSchools.map(function (s) {
              return [s.school_id, s.name, s.online ? 1 : 0, new Date(Number(s.seen_at)).toISOString(), Math.round(Number(s.stale_ms) / 60000),
                s.version, s.students, s.teachers, s.users_active, s.db_state, s.relay_state, s.latency_ms, s.uptime_pct_24h, s.uptime_pct_7d, s.region].map(esc).join(',');
            });
            done = download('payesh-fleet-' + day + '.csv', [head.join(',')].concat(lines).join('\n') + '\n', 'text/csv;charset=utf-8');
          } else {
            done = download('payesh-fleet-' + day + '.json', JSON.stringify({ generated_at: Date.now(), kpi: lastReport && lastReport.kpi, schools: lastSchools }, null, 1), 'application/json');
          }
          if (!done) { flash('error', 'مرورگر اجازهٔ ساخت فایل خروجی نداد.'); render(); }
        }

        function paintReport(rep) {
          lastReport = rep;
          var k = rep.kpi || {};
          clear(repBox);
          repBox.appendChild(h('div', { class: 'stats' }, [
            statTile('fleet-online', 'مدارس آنلاین', faNum(k.schools_online) + ' / ' + faNum(k.schools_total), 'ضربان قلب ۱۵ دقیقهٔ اخیر'),
            statTile('fleet-uptime24', 'پوشش ۲۴ ساعت', faNum(k.fleet_uptime_pct_24h) + '٪', 'میانگین ناوگان'),
            statTile('fleet-uptime7d', 'پوشش ۷ روز', faNum(k.fleet_uptime_pct_7d) + '٪', 'میانگین ناوگان'),
            statTile('fleet-students', 'دانش‌آموزان', faNum(k.students_total), 'روی سرویس مدارس'),
            statTile('fleet-users', 'کاربران فعال', faNum(k.users_active_total), 'دستگاه همگام‌شده'),
            statTile('fleet-latency', 'میانگین تأخیر', faNum(k.avg_latency_ms) + ' ms', 'مدارس آنلاین'),
            statTile('fleet-alerts', 'هشدارهای باز', faNum(k.alerts_open),
              typeof k.alerts_open === 'number' && k.alerts_open > 0 ? 'قطعی مدرسه یا زیرساخت'
                : (k.alerts_open === 0 && k.schools_total > 0 && k.infra_total > 0 && k.schools_online === k.schools_total && k.infra_ok === k.infra_total
                  ? 'همه‌چیز سبز است' : 'دادهٔ پایش کامل نیست')),
            statTile('fleet-infra', 'زیرساخت کلادفلر', faNum(k.infra_ok) + ' / ' + faNum(k.infra_total), 'پروب هر ۵ دقیقه'),
          ]));
          var versions = k.versions || {};
          var vkeys = Object.keys(versions).sort();
          repBox.appendChild(h('div', { class: 'actions' }, [h('b', { text: 'توزیع نسخه: ' })].concat(vkeys.length ? vkeys.map(function (v) {
            return h('span', { class: 'badge ' + (v === k.latest_version ? 'ok' : 'warn'), 'data-version': v, text: v + ' × ' + faNum(versions[v]) });
          }) : [h('span', { text: '—' })])));
          if ((k.outdated || []).length) {
            repBox.appendChild(h('p', { class: 'notice', 'data-fleet': 'outdated',
              text: 'مدارس پشت نسخهٔ ' + String(k.latest_version || '?') + ': ' + k.outdated.map(function (o) { return (o.name || o.school_id) + ' (' + o.version + ')'; }).join('، ') }));
          }
          if (rep.definitions && rep.definitions.uptime) {
            repBox.appendChild(h('p', { class: 'notice', 'data-fleet': 'definition', text: 'تعریف پوشش: ' + rep.definitions.uptime + ' — آفلاین: ' + (rep.definitions.offline || '') }));
          }
          if ((rep.worst || []).length) {
            repBox.appendChild(table(['کمترین پوشش ۲۴ ساعت', 'وضعیت'], rep.worst, function (w) {
              return [(w.name || w.school_id) + ' — ' + faNum(w.uptime_pct_24h) + '٪',
                w.online ? h('span', { class: 'badge ok', text: 'آنلاین' }) : h('span', { class: 'badge bad', text: 'آفلاین' })];
            }));
          }
        }

        function paintSchools(snap) {
          lastSchools = snap.schools || [];
          if (!lastSchools.length) { setState(schoolsBox, 'empty', 'هنوز مدرسه‌ای ضربان قلب نفرستاده است.'); return; }
          var rows = lastSchools.slice().sort(function (a, b) {
            if (!!a.online !== !!b.online) return a.online ? 1 : -1;
            return Number(b.seen_at) - Number(a.seen_at);
          });
          clear(schoolsBox).appendChild(table(
            ['وضعیت', 'مدرسه', 'نسخه', 'دانش‌آموز', 'کاربر فعال', 'پایگاه داده', 'رله', 'آخرین ضربان', 'پوشش ۲۴س', 'پوشش ۷ر', 'تأخیر', 'نمودار'],
            rows, function (s) {
              var live = s.online === true && freshAt(s.seen_at, maxAge(snap));
              var dbL = live ? (FLEET_DB_LABEL[s.db_state] || FLEET_DB_LABEL.unknown) : FLEET_DB_LABEL.unknown;
              var rlL = live ? (FLEET_RELAY_LABEL[s.relay_state] || FLEET_RELAY_LABEL.unknown) : FLEET_RELAY_LABEL.unknown;
              return [
                live ? h('span', { class: 'badge ok', 'data-fleet-state': 'online', text: 'آنلاین' })
                  : h('span', { class: 'badge bad', 'data-fleet-state': 'offline', text: 'آفلاین' }),
                h('span', { class: 'sch' }, [h('span', { class: 'av', text: String(s.name || s.school_id || 'م').slice(0, 1) }),
                  h('span', {}, [h('b', { text: s.name || s.school_id }), ' ', h('code', { title: s.school_id, text: shortId(s.school_id) })])]),
                h('code', { text: s.version || '—' }), faNum(s.students), faNum(s.users_active),
                h('span', { class: 'badge ' + dbL[1], 'data-db-state': s.db_state, text: dbL[0] }),
                h('span', { class: 'badge ' + rlL[1], 'data-relay-state': s.relay_state, text: rlL[0] }),
                h('span', { title: faDate(new Date(Number(s.seen_at)).toISOString()), text: faAgo(Number(s.stale_ms)) }),
                pctBadge(s.uptime_pct_24h), pctBadge(s.uptime_pct_7d),
                faNum(s.latency_ms) + ' ms',
                h('button', { type: 'button', class: 'btn sm', 'data-action': 'fleet-chart', 'data-school': s.school_id, text: '۲۴ ساعت',
                  onclick: function () { loadChart(s.school_id, s.name || s.school_id); } }),
              ];
            }));
        }

        function loadChart(schoolId, title) {
          var chartRequest = ++chartGeneration;
          setState(chartBox, 'loading', 'در حال دریافت تاریخچهٔ ' + title + '…');
          pending = api('GET', '/health/fleet/history?school_id=' + encodeURIComponent(schoolId) + '&hours=24').then(function (r) {
            if (chartRequest !== chartGeneration || body.isConnected === false || session !== healthSession || !lastSnapshot) return;
            if (!r.ok) return setState(chartBox, 'error', errText(r));
            if (r.body.reachable !== true) return setState(chartBox, 'empty', 'تاریخچه در دسترس نیست.');
            var buckets = r.body.buckets || [];
            clear(chartBox);
            chartBox.appendChild(h('h3', { text: 'پوشش ۲۴ ساعت — ' + title }));
            if (!buckets.length) { chartBox.appendChild(h('p', { class: 'notice', text: 'در ۲۴ ساعت گذشته ضربان قلبی ثبت نشده است.' })); return; }
            chartBox.appendChild(timelineSvg(buckets, Number(r.body.hours) || 24));
          });
        }

        function timelineSvg(buckets, hours) {
          var NS = 'http://www.w3.org/2000/svg';
          var slots = 144;
          var now = Date.now();
          var span = hours * 3600 * 1000;
          var slotMs = span / slots;
          var mark = new Array(slots).fill(0);
          buckets.forEach(function (b) {
            var idx = Math.floor((Number(b.t) - (now - span)) / slotMs);
            if (idx < 0) idx = 0; if (idx >= slots) idx = slots - 1;
            var v = Number(b.ok) || 0;
            if (v >= 1) mark[idx] = 2; else if (v > 0) mark[idx] = Math.max(mark[idx], 1);
          });
          var svg = doc.createElementNS(NS, 'svg');
          svg.setAttribute('viewBox', '0 0 720 48');
          svg.setAttribute('preserveAspectRatio', 'none');
          svg.setAttribute('role', 'img');
          svg.setAttribute('aria-label', 'نمودار پوشش ضربان قلب در ' + faNum(hours) + ' ساعت اخیر');
          svg.setAttribute('class', 'fleet-chart');
          svg.setAttribute('width', '100%');
          svg.setAttribute('height', '48');
          for (var i = 0; i < slots; i++) {
            var rect = doc.createElementNS(NS, 'rect');
            var hh = mark[i] === 2 ? 38 : (mark[i] === 1 ? 22 : 6);
            rect.setAttribute('x', String(i * 5));
            rect.setAttribute('y', String(44 - hh));
            rect.setAttribute('width', '4');
            rect.setAttribute('height', String(hh));
            rect.setAttribute('rx', '1');
            rect.style.fill = mark[i] === 2 ? 'var(--primary, #0d9488)' : (mark[i] === 1 ? 'var(--warn, #d97706)' : 'var(--line, #e4e4e7)');
            svg.appendChild(rect);
          }
          var wrap = h('div', { 'data-fleet': 'chart' }, [svg,
            h('div', { class: 'actions' }, [
              h('small', { text: faClock(now - span) }),
              h('small', { text: 'چپ: ' + faNum(hours) + ' ساعت پیش — راست: اکنون' }),
              h('small', { text: faClock(now) }),
            ])]);
          return wrap;
        }

        function paintEvents(rep, evs) {
          var list = (evs && evs.length ? evs : (rep && rep.events) || []);
          if (!list.length) { setState(evBox, 'empty', 'رویدادی ثبت نشده است.'); return; }
          clear(evBox).appendChild(table(['زمان', 'مدرسه', 'رویداد', 'تغییر', 'توضیح'], list, function (e) {
            var schoolCell = e.school_id ? h('code', { title: e.school_id, text: String(e.school_id) }) : h('span', { text: '—' });
            var label = FLEET_EVENT_LABEL[e.kind] || String(e.kind || '—');
            var kind = (e.kind === 'offline' || e.kind === 'infra_down') ? 'bad' : (e.kind === 'online' || e.kind === 'infra_up') ? 'ok' : 'warn';
            return [h('span', { title: faDate(new Date(Number(e.ts)).toISOString()), text: faAgo(now_() - Number(e.ts)) }),
              schoolCell, h('span', { class: 'badge ' + kind, 'data-event': String(e.kind), text: label }),
              (e.from || e.to) ? h('code', { text: (e.from || '—') + ' ← ' + (e.to || '—') }) : '—',
              e.note || '—'];
          }));
        }
        function now_() { return Date.now(); }

        function paintInfra(rows) {
          if (!rows || !rows.length) { setState(infraBox, 'empty', 'پروب زیرساخت هنوز اجرا نشده است (هر ۵ دقیقه).'); return; }
          clear(infraBox).appendChild(table(['سرویس', 'نشانی', 'وضعیت', 'کد HTTP', 'تأخیر', 'آخرین پروب'], rows, function (i2) {
            var up = !!i2.ok && i2.fresh === true && lastReport && freshAt(i2.checked_at, maxAge(lastReport));
            return [String(i2.name), h('code', { dir: 'ltr', text: String(i2.url) }),
              up ? h('span', { class: 'badge ok', 'data-infra': String(i2.name), text: 'سالم' })
                : h('span', { class: 'badge bad', 'data-infra': String(i2.name), text: 'قطع/کهنگه' }),
              faNum(i2.status), faNum(i2.ms) + ' ms', faAgo(now_() - Number(i2.checked_at))];
          }));
        }

        function loadAll(silent) {
          var generation = ++loadGeneration;
          if (fleetTimer === null && typeof win.setInterval === 'function') {
            fleetTimer = win.setInterval(function () {
              if (current === 'health' && body.isConnected !== false && session === healthSession) loadAll(true);
            }, 30000);
          }
          if (activeController) activeController.abort();
          activeController = typeof win.AbortController === 'function' ? new win.AbortController() : null;
          var controller = activeController;
          if (fleetExpiryTimer !== null) { win.clearTimeout(fleetExpiryTimer); fleetExpiryTimer = null; }
          lastSchools = []; lastReport = null; lastSnapshot = null; chartGeneration++;
          clear(chartBox);
          setState(repBox, 'loading', 'در حال دریافت گزارش ناوگان…');
          setState(schoolsBox, 'loading', 'در حال دریافت مدارس…');
          setState(evBox, 'loading', 'در حال دریافت رویدادها…');
          setState(infraBox, 'loading', 'در حال دریافت زیرساخت…');
          if (!silent) setState(apiBox, 'loading', 'در حال بررسی سلامت…');
          var timeoutId;
          var timeout = new Promise(function (resolve) {
            timeoutId = win.setTimeout(function () {
              if (controller) controller.abort();
              resolve(null);
            }, 10000);
          });
          var signal = controller && controller.signal;
          return Promise.race([Promise.all([
            api('GET', '/health/fleet/report', undefined, signal),
            api('GET', '/health/fleet', undefined, signal),
            api('GET', '/health/fleet/events?limit=50', undefined, signal),
            api('GET', '/health/summary', undefined, signal),
          ]), timeout]).then(function (rs) {
            win.clearTimeout(timeoutId);
            if (generation !== loadGeneration || body.isConnected === false || session !== healthSession) return;
            activeController = null;
            if (!rs) { invalidateFleet('دریافت دادهٔ پایش به پایان مهلت رسید.'); setState(apiBox, 'error', 'دریافت سلامت به پایان مهلت رسید.'); return; }
            var rep = rs[0], snap = rs[1], evs = rs[2], sum = rs[3];

            if (!sum.ok) setState(apiBox, 'error', errText(sum));
            else {
              var x = sum.body;
              clear(apiBox).appendChild(table(['شاخص', 'مقدار'], [
                ['پیکربندی', h('span', { class: 'badge ' + (x.configured ? 'ok' : 'bad'), 'data-health': 'configured', text: x.configured ? 'پیکربندی‌شده' : 'پیکربندی‌نشده' })],
                ['نمونهٔ سرور', h('code', { text: String(x.instance || '—') })],
                ['پیش‌فرض محتوا', h('span', { class: 'badge ok', text: x.content_default === 'deny' ? 'رد (Default Deny)' : String(x.content_default) })],
                ['وضعیت امنیت', h('span', { class: 'badge warn', 'data-health': 'security', text: String(x.security || 'UNKNOWN') })],
              ], function (row) { return row; }));
            }

            if (!rep.ok) {
              setState(repBox, 'error', errText(rep));
              setState(schoolsBox, 'error', errText(rep));
              setState(evBox, 'error', errText(rep));
              setState(infraBox, 'error', errText(rep));
              return;
            }
            if (rep.body.configured === false) {
              var detail = String(rep.body.detail || 'سرویس مانیتور ناوگان پیکربندی نشده است.');
              [repBox, schoolsBox, evBox, infraBox].forEach(function (b) { setState(b, 'empty', detail); });
              return;
            }
            if (rep.body.reachable !== true) {
              setState(repBox, 'error', 'سرویس مانیتور کلادفلر در دسترس نیست (monitor.payeshschool.ir) — ' + String(rep.body.error || 'monitor_unreachable'));
              setState(schoolsBox, 'empty', 'داده‌ای از مانیتور نرسید.');
              setState(evBox, 'empty', 'داده‌ای از مانیتور نرسید.');
              setState(infraBox, 'empty', 'داده‌ای از مانیتور نرسید.');
              return;
            }
            if (!freshAt(rep.body.generated_at, maxAge(rep.body)) || !fleetKpiComplete(rep.body.kpi) ||
                !snap.ok || !snap.body || snap.body.reachable !== true ||
                !freshAt(snap.body.generated_at, maxAge(snap.body)) || !Array.isArray(snap.body.schools)) {
              invalidateFleet('دادهٔ پایش ناقص یا قدیمی است؛ وضعیت زنده قابل تأیید نیست.');
              return;
            }
            lastSnapshot = snap.body;
            paintReport(rep.body);
            paintSchools(snap.body);
            paintEvents(rep.body, evs.ok && evs.body && evs.body.reachable === true ? evs.body.events : null);
            paintInfra((rep.body.infra || []));
            scheduleExpiry(rep.body, snap.body);
          });
        }
        return loadAll(false);
      },

      operators: function (body, caps) {
        var usersBox = h('div'); var grantsBox = h('div'); var reqBox = h('div');
        var usersCard = card('کاربران پلتفرم', [usersBox]);
        if (caps.createUser) usersCard.insertBefore(h('div', { class: 'actions' }, [h('button', { type: 'button', class: 'btn primary', 'data-action': 'create-user', text: 'کاربر جدید', onclick: createUser })]), usersBox);
        body.appendChild(usersCard);
        var grantsCard = card('مجوزهای پشتیبانی', [grantsBox]);
        if (caps.requestGrant) grantsCard.insertBefore(h('div', { class: 'actions' }, [h('button', { type: 'button', class: 'btn primary', 'data-action': 'request-grant', text: 'درخواست مجوز', onclick: requestGrant })]), grantsBox);
        body.appendChild(grantsCard);
        if (caps.approveGrant) body.appendChild(card('درخواست‌های ثبت‌شده (از دفتر ممیزی)', [reqBox]));
        setState(usersBox, 'loading', 'در حال دریافت کاربران…');
        setState(grantsBox, 'loading', 'در حال دریافت مجوزها…');
        if (caps.approveGrant) setState(reqBox, 'loading', 'در حال دریافت درخواست‌ها…');
        var calls = [api('GET', '/platform-users'), api('GET', '/support-grants')];
        if (caps.approveGrant) calls.push(api('GET', '/audit'));
        return Promise.all(calls).then(function (rs) {
          var u = rs[0], g = rs[1], a = rs[2];
          if (!u.ok) setState(usersBox, 'error', errText(u));
          else if (!(u.body.users || []).length) setState(usersBox, 'empty', 'کاربری ثبت نشده است.');
          else clear(usersBox).appendChild(table(['شناسهٔ ورود', 'نقش', 'وضعیت', 'ایجاد'], u.body.users, function (x) {
            return [h('code', { text: x.login_id }), ROLE_LABEL[x.role] || x.role, badge(x.status), faDate(x.created_at)];
          }));
          if (!g.ok) setState(grantsBox, 'error', errText(g));
          else if (!(g.body.grants || []).length) setState(grantsBox, 'empty', 'هیچ مجوز پشتیبانی ثبت نشده است.');
          else clear(grantsBox).appendChild(table(['مدرسه', 'دامنه', 'پرونده', 'بازه', 'خواندن', 'وضعیت', 'عملیات'], g.body.grants, function (x) {
            var live = !x.revoked_at && new Date(x.ends_at).getTime() > Date.now();
            return [h('code', { title: x.tenant_id, text: shortId(x.tenant_id) }), x.scope === 'content_read' ? 'خواندن محتوا' : 'فراداده', x.case_ref || '—',
              faDate(x.starts_at) + ' تا ' + faDate(x.ends_at), faNum(x.used_reads) + ' / ' + faNum(x.max_actions),
              x.revoked_at ? h('span', { class: 'badge bad', text: 'ابطال‌شده' }) : (live ? h('span', { class: 'badge ok', text: 'فعال' }) : h('span', { class: 'badge', text: 'پایان‌یافته' })),
              caps.revokeGrant && live ? h('button', { type: 'button', class: 'btn danger', 'data-action': 'revoke-grant', 'data-grant': x.id, text: 'ابطال فوری', onclick: function () { revokeGrant(x); } }) : h('span', { text: '—' })];
          }));
          if (!caps.approveGrant) return;
          if (!a.ok) return setState(reqBox, 'error', errText(a));
          var reqs = (a.body.events || []).filter(function (e) { return e.action === 'grant.request'; });
          if (!reqs.length) return setState(reqBox, 'empty', 'درخواست تازه‌ای در دفتر ممیزی نیست.');
          clear(reqBox).appendChild(table(['زمان', 'درخواست‌دهنده', 'مدرسه', 'دلیل', 'عملیات'], reqs, function (e) {
            return [faDate(e.created_at), h('code', { text: shortId(e.actor_ref) }), h('code', { text: shortId(e.tenant_id) }), e.reason || '—',
              h('button', { type: 'button', class: 'btn primary', 'data-action': 'approve-grant', 'data-request': e.subject_ref, text: 'تأیید (چهارچشمی)', onclick: function () { approveGrant(e); } })];
          }));
          reqBox.appendChild(h('p', { class: 'notice', text: 'تأییدکننده نمی‌تواند همان درخواست‌دهنده باشد؛ سرور این قید را اعمال می‌کند.' }));
        });
      },

      reports: function (body) {
        var box = h('div'); body.appendChild(card('گزارش فراداده (فقط‌خواندنی)', [box]));
        setState(box, 'loading', 'در حال ساخت گزارش…');
        return api('GET', '/subscriptions').then(function (r) {
          if (!r.ok) return setState(box, 'error', errText(r));
          var subs = r.body.subscriptions || [];
          if (!subs.length) return setState(box, 'empty', 'داده‌ای برای گزارش نیست.');
          var byStatus = {}, byPlan = {};
          subs.forEach(function (s) { byStatus[s.status] = (byStatus[s.status] || 0) + 1; byPlan[s.plan_code] = (byPlan[s.plan_code] || 0) + 1; });
          clear(box);
          box.appendChild(h('h3', { text: 'اشتراک‌ها بر اساس وضعیت' }));
          box.appendChild(table(['وضعیت', 'تعداد'], Object.keys(byStatus).sort(), function (k) { return [badge(k), faNum(byStatus[k])]; }));
          box.appendChild(h('h3', { text: 'اشتراک‌ها بر اساس پلن' }));
          box.appendChild(table(['پلن', 'تعداد'], Object.keys(byPlan).sort(), function (k) { return [h('code', { text: k }), faNum(byPlan[k])]; }));
          box.appendChild(h('p', { class: 'notice', text: 'خروجی انبوه محتوای مدارس وجود ندارد و ساخته نمی‌شود.' }));
        });
      },

      audit: function (body) {
        var box = h('div'); body.appendChild(card('دفتر ممیزی زنجیره‌هش', [box]));
        setState(box, 'loading', 'در حال دریافت رویدادها…');
        return api('GET', '/audit').then(function (r) {
          if (!r.ok) return setState(box, 'error', errText(r));
          var ev = r.body.events || [];
          if (!ev.length) return setState(box, 'empty', 'هنوز رویدادی ثبت نشده است.');
          var broken = 0;
          for (var i = 0; i + 1 < ev.length; i++) {
            if (Number(ev[i].sequence_id) === Number(ev[i + 1].sequence_id) + 1 && ev[i].previous_hash !== ev[i + 1].event_hash) broken++;
          }
          clear(box).appendChild(h('p', null, [h('span', { class: 'badge ' + (broken ? 'bad' : 'ok'), 'data-chain': broken ? 'broken' : 'continuous',
            text: broken ? 'گسست در زنجیرهٔ هش: ' + faNum(broken) : 'پیوستگی زنجیرهٔ رویدادهای نمایش‌داده‌شده برقرار است' })]));
          box.appendChild(table(['#', 'زمان', 'عمل', 'عامل', 'موضوع', 'دلیل', 'هش'], ev, function (e) {
            return [faNum(e.sequence_id), faDate(e.created_at), h('code', { text: e.action }), h('code', { text: shortId(e.actor_ref) }),
              (e.subject_type || '') + ' ' + shortId(e.subject_ref), e.reason || '—', h('code', { title: e.event_hash || '', text: String(e.event_hash || '').slice(0, 12) })];
          }));
          box.appendChild(h('p', { class: 'notice', text: 'بررسی پیوستگی در مرورگر فقط نشانگر است؛ بازمحاسبهٔ معتبر هش در آزمون سرور انجام می‌شود.' }));
        });
      },
      /* ردیف ۱۲۳ — صفحهٔ «زیرساخت»: فقط Control Plane (ثبت دستی، سلامت، ظرفیت/مصرف، هشدار، تاریخچه).
         عملیات پرخطر فقط درخواست تغییر است و اجرای آن تأیید جداگانهٔ مالک می‌خواهد. */
      infra: function (body, caps) {
        var top = h('div');
        var provBox = h('div'), svcBox = h('div'), epBox = h('div'), alertBox = h('div'), chBox = h('div');
        var regActs = [];
        if (caps.infraRegister) {
          regActs.push(h('button', { type: 'button', class: 'btn', 'data-action': 'infra-add-provider', text: 'ثبت ارائه‌دهنده', onclick: function () { infraAddProvider(); } }));
        }
        body.appendChild(top);
        body.appendChild(card('ارائه‌دهنده‌ها', [regActs.length ? h('div', { class: 'actions' }, regActs) : null, provBox]));
        body.appendChild(card('سرویس‌ها، ظرفیت و مصرف', [svcBox]));
        body.appendChild(card('Endpointها و سلامت', [epBox]));
        body.appendChild(card('هشدارهای باز', [alertBox]));
        body.appendChild(card('درخواست‌های تغییر (تاریخچه)', [chBox]));
        [provBox, svcBox, epBox, alertBox, chBox].forEach(function (b) { setState(b, 'loading', 'در حال دریافت…'); });
        return Promise.all([api('GET', '/infra'), api('GET', '/infra/changes')]).then(function (rs) {
          var r = rs[0], c = rs[1];
          if (!r.ok) {
            [provBox, svcBox, epBox, alertBox].forEach(function (b) { setState(b, 'error', errText(r)); });
          } else {
            var d = r.body || {};
            var auto = !!(d.provisioning && d.provisioning.automated === true);
            clear(top).appendChild(h('p', { class: 'notice', 'data-provisioning': auto ? 'automated' : 'manual',
              text: auto ? 'سرور گزارش Provisioning خودکار داده است؛ این پنل آن را بدون شاهد تأیید نمی‌کند.'
                : 'ساخت خودکار سرور (Provisioning) فعال نیست. ثبت زیرساخت دستی است و عددی که منبع واقعی ندارد «نامعلوم» نمایش داده می‌شود.' }));
            var providers = d.providers || [], services = d.services || [], endpoints = d.endpoints || [], alerts = d.open_alerts || [];
            var provName = {}; providers.forEach(function (p) { provName[p.id] = p.display_name || p.code; });
            var svcName = {}; services.forEach(function (s) { svcName[s.id] = s.name; });

            if (!providers.length) setState(provBox, 'empty', 'هنوز ارائه‌دهنده‌ای ثبت نشده است.');
            else clear(provBox).appendChild(table(['کد', 'نام', 'نوع', 'حالت', 'Credential', 'وضعیت', 'عملیات'], providers, function (p) {
              var acts = [];
              if (caps.infraRegister && p.status === 'active') acts.push(h('button', { type: 'button', class: 'btn', 'data-action': 'infra-add-service', 'data-provider': p.id, text: 'ثبت سرویس', onclick: function () { infraAddService(p); } }));
              if (caps.infraRequestChange) {
                acts.push(p.status === 'active'
                  ? h('button', { type: 'button', class: 'btn danger', 'data-action': 'infra-req-disable-provider', 'data-provider': p.id, text: 'درخواست غیرفعال‌سازی', onclick: function () { infraRequestChange('disable_provider', p.id, p.code, null); } })
                  : h('button', { type: 'button', class: 'btn', 'data-action': 'infra-req-enable-provider', 'data-provider': p.id, text: 'درخواست فعال‌سازی', onclick: function () { infraRequestChange('enable_provider', p.id, p.code, null); } }));
                acts.push(h('button', { type: 'button', class: 'btn', 'data-action': 'infra-req-credential', 'data-provider': p.id, text: 'تغییر ارجاع Secret', onclick: function () { infraRequestCredential(p); } }));
              }
              var cred = p.credential === 'reference' && p.credential_ref
                ? h('code', { 'data-credential': 'reference', dir: 'ltr', title: 'فقط نام Secret روی سرور؛ مقدار آن هرگز به پنل نمی‌رسد', text: p.credential_ref })
                : h('span', { class: 'badge', 'data-credential': 'none', text: 'ندارد' });
              return [h('code', { dir: 'ltr', text: p.code }), p.display_name || '—', INFRA_PROVIDER_KIND[p.kind] || p.kind,
                h('span', { class: 'badge info', 'data-api-mode': p.api_mode, text: p.api_mode === 'manual' ? 'دستی' : String(p.api_mode) }),
                cred, badge(p.status === 'active' ? 'active' : 'disabled'),
                acts.length ? h('div', { class: 'actions' }, acts) : h('span', { class: 'badge', text: 'فقط مشاهده' })];
            }));

            if (!services.length) setState(svcBox, 'empty', 'هنوز سرویسی ثبت نشده است.');
            else {
              clear(svcBox);
              services.forEach(function (s) {
                var m = s.metrics || {};
                var acts = [];
                if (caps.infraRegister) {
                  acts.push(h('button', { type: 'button', class: 'btn', 'data-action': 'infra-add-endpoint', 'data-service': s.id, text: 'ثبت Endpoint', onclick: function () { infraAddEndpoint(s); } }));
                  acts.push(h('button', { type: 'button', class: 'btn', 'data-action': 'infra-record-metric', 'data-service': s.id, text: 'ثبت عدد دستی', onclick: function () { infraRecordMetric(s); } }));
                }
                svcBox.appendChild(h('div', { class: 'infra-service', 'data-service': s.id }, [
                  h('h3', { text: s.name + ' · ' + (INFRA_SERVICE_KIND[s.kind] || s.kind) + ' · ' + (provName[s.provider_id] || shortId(s.provider_id)) + (s.region ? ' · ' + s.region : '') }),
                  h('div', { class: 'stats' }, INFRA_METRICS.map(function (mm) { return metricStat(mm[0], mm[1], m[mm[0]]); })),
                  acts.length ? h('div', { class: 'actions' }, acts) : null,
                ]));
              });
              svcBox.appendChild(h('p', { class: 'notice', text: '«نامعلوم» یعنی هیچ منبع واقعی (API ارائه‌دهنده یا ثبت دستی با برچسب [M]/[E]) برای این عدد نیست. API ارائه‌دهنده‌ها هنوز وصل نیست (ردیف ۱۲۴).' }));
            }

            if (!endpoints.length) setState(epBox, 'empty', 'هنوز Endpointی ثبت نشده است.');
            else clear(epBox).appendChild(table(['نشانی', 'سرویس', 'نوع بررسی', 'سلامت', 'تأخیر', 'آخرین بررسی', 'عملیات'], endpoints, function (e) {
              var hv = e.health || { state: 'unknown' };
              var hs = INFRA_HEALTH[hv.state] || INFRA_HEALTH.unknown;
              var acts = [];
              if (caps.infraCheck && e.enabled) acts.push(h('button', { type: 'button', class: 'btn', 'data-action': 'infra-check', 'data-endpoint': e.id, text: 'بررسی دستی', onclick: function () { infraCheck(e); } }));
              if (caps.infraRequestChange && e.enabled) acts.push(h('button', { type: 'button', class: 'btn danger', 'data-action': 'infra-req-disable-endpoint', 'data-endpoint': e.id, text: 'درخواست غیرفعال‌سازی', onclick: function () { infraRequestChange('disable_endpoint', e.id, e.url, null); } }));
              if (!e.enabled) acts.push(h('span', { class: 'badge bad', text: 'غیرفعال' }));
              return [h('code', { dir: 'ltr', text: e.url }), svcName[e.service_id] || shortId(e.service_id), e.check_kind === 'tcp' ? 'TCP' : 'HTTP',
                h('span', { class: 'badge ' + hs[1], 'data-health': hv.state, text: hs[0] + (hv.state === 'down' && hv.error_code ? ' (' + hv.error_code + ')' : '') }),
                hv.latency_ms === null || hv.latency_ms === undefined ? h('span', { 'data-unknown': 'latency', text: 'نامعلوم' }) : faNum(hv.latency_ms) + ' میلی‌ثانیه',
                hv.checked_at ? faDate(hv.checked_at) : 'هرگز',
                acts.length ? h('div', { class: 'actions' }, acts) : h('span', { class: 'badge', text: 'فقط مشاهده' })];
            }));

            if (!alerts.length) setState(alertBox, 'empty', 'هشدار بازی نیست.');
            else clear(alertBox).appendChild(table(['نوع', 'شدت', 'Endpoint', 'از زمان'], alerts, function (a) {
              return [a.kind === 'endpoint_down' ? 'Endpoint پاسخ نمی‌دهد (۳ شکست پیاپی)' : a.kind,
                h('span', { class: 'badge ' + (a.severity === 'critical' ? 'bad' : 'warn'), 'data-severity': a.severity, text: a.severity === 'critical' ? 'بحرانی' : 'هشدار' }),
                h('code', { title: a.endpoint_id, text: shortId(a.endpoint_id) }), faDate(a.opened_at)];
            }));
          }

          if (!c.ok) setState(chBox, 'error', errText(c));
          else if (!(c.body.changes || []).length) setState(chBox, 'empty', 'هنوز درخواست تغییری ثبت نشده است.');
          else clear(chBox).appendChild(table(['عمل', 'هدف', 'دلیل', 'درخواست‌دهنده', 'وضعیت', 'زمان', 'عملیات'], c.body.changes, function (x) {
            var st = INFRA_CHANGE_STATUS[x.status] || [String(x.status), ''];
            var act = caps.infraApprove && x.status === 'pending'
              ? h('button', { type: 'button', class: 'btn danger', 'data-action': 'infra-approve', 'data-change': x.id, text: 'تأیید و اجرا', onclick: function () { infraApprove(x); } })
              : h('span', { class: 'badge', text: x.status === 'pending' ? 'فقط مالک تأیید می‌کند' : '—' });
            return [INFRA_CHANGE[x.action] || x.action, h('code', { title: x.target_id, text: shortId(x.target_id) }), x.reason || '—',
              h('code', { text: shortId(x.requested_by) }), h('span', { class: 'badge ' + st[1], 'data-change-status': x.status, text: st[0] }),
              faDate(x.decided_at || x.created_at), act];
          }));
        });
      },
    };

    /* ── عملیات ─────────────────────────────────────────────────────── */
    function suspendTenant(t) {
      return confirmDialog({ title: 'تعلیق مدرسه', danger: true, submit: 'تعلیق',
        lines: ['دسترسی مدرسهٔ ' + shortId(t.tenant_id) + ' تعلیق می‌شود و رویداد در دفتر ممیزی ثبت خواهد شد.'] })
        .then(function (d) {
          if (!d) return null;
          return (pending = api('POST', '/tenants/' + encodeURIComponent(t.tenant_id) + '/suspend', { reason: d.reason, idempotency_key: requestId() })
            .then(function (r) { return afterMutation(r, 'مدرسه تعلیق شد.'); }));
        });
    }
    function deleteTenant(t) {
      return confirmDialog({ title: 'درخواست حذف مدرسه', danger: true, submit: 'ثبت درخواست حذف', retype: t.tenant_id,
        lines: [
          'حذف مدرسه چهارچشمی است: درخواست شما باید توسط مالک دیگری تأیید شود.',
          'اجرا دست‌کم ۲۴ ساعت پس از تأیید انجام می‌شود تا مدرسه مطلع شود و امکان بازگشت باشد.',
          'اجرا سرویس را متوقف و اشتراک را لغو می‌کند؛ داده دست‌کم ۱۸۰ روز نگه داشته می‌شود.',
        ] }).then(function (d) {
        if (!d) return null;
        return (pending = api('POST', '/tenants/' + encodeURIComponent(t.tenant_id) + '/deletion-request', { reason: d.reason, confirm_tenant_id: t.tenant_id })
          .then(function (r) { return afterMutation(r, 'درخواست حذف ثبت شد؛ منتظر تأیید مالک دیگر.'); }));
      });
    }
    function approveDeletion(x) {
      return confirmDialog({ title: 'تأیید حذف مدرسه (مالک دوم)', danger: true, submit: 'تأیید', retype: x.tenant_id,
        lines: ['با تأیید شما، اجرای حذف مدرسهٔ ' + shortId(x.tenant_id) + ' زودتر از ۲۴ ساعت بعد ممکن نیست.', 'دلیل درخواست: ' + (x.reason || '—')] })
        .then(function (d) {
          if (!d) return null;
          return (pending = api('POST', '/tenant-deletions/' + encodeURIComponent(x.id) + '/approve', { reason: d.reason })
            .then(function (r) { return afterMutation(r, 'حذف تأیید شد؛ اجرا پس از ۲۴ ساعت ممکن است.'); }));
        });
    }
    function cancelDeletion(x) {
      return confirmDialog({ title: 'لغو درخواست حذف', submit: 'لغو درخواست',
        lines: ['درخواست حذف مدرسهٔ ' + shortId(x.tenant_id) + ' بسته می‌شود و اشتراک دست‌نخورده می‌ماند.'] })
        .then(function (d) {
          if (!d) return null;
          return (pending = api('POST', '/tenant-deletions/' + encodeURIComponent(x.id) + '/cancel', { reason: d.reason })
            .then(function (r) { return afterMutation(r, 'درخواست حذف لغو شد.'); }));
        });
    }
    function executeDeletion(x) {
      return confirmDialog({ title: 'اجرای حذف مدرسه', danger: true, submit: 'اجرا', retype: x.tenant_id,
        lines: ['سرویس مدرسهٔ ' + shortId(x.tenant_id) + ' متوقف و اشتراک‌هایش لغو می‌شود.', 'داده دست‌کم ۱۸۰ روز نگه داشته می‌شود؛ نابودی نهایی خارج از این پنل و با تأیید مالک است.'] })
        .then(function (d) {
          if (!d) return null;
          return (pending = api('POST', '/tenant-deletions/' + encodeURIComponent(x.id) + '/execute', { reason: d.reason })
            .then(function (r) { return afterMutation(r, 'حذف اجرا شد؛ سرویس متوقف و داده نگه داشته شد.'); }));
        });
    }
    function renew(s) {
      var days = h('input', { class: 'input', id: 'dlg-days', inputmode: 'numeric', value: '30', dir: 'ltr' });
      return confirmDialog({ title: 'تمدید اشتراک', submit: 'تمدید',
        lines: ['اشتراک مدرسهٔ ' + shortId(s.tenant_id) + ' (پلن ' + (s.plan_code || '—') + ') تمدید می‌شود.'],
        fields: [{ name: 'days', el: h('div', null, [h('label', { for: 'dlg-days', text: 'تعداد روز' }), days]), read: function () { return Number(normDigits(days.value)); } }],
        validate: function (v) { return Number.isInteger(v.days) && v.days >= 1 && v.days <= 366 ? null : 'تعداد روز باید بین ۱ و ۳۶۶ باشد.'; },
      }).then(function (d) {
        if (!d) return null;
        return (pending = api('POST', '/subscriptions/' + encodeURIComponent(s.id) + '/renew', { reason: d.reason, extend_days: d.values.days, idempotency_key: requestId() })
          .then(function (r) { return afterMutation(r, 'اشتراک تمدید شد.'); }));
      });
    }
    function createPlan() {
      var code = h('input', { class: 'input', id: 'dlg-code', dir: 'ltr' });
      var name = h('input', { class: 'input', id: 'dlg-name' });
      var mb = h('input', { class: 'input', id: 'dlg-mb', inputmode: 'numeric', dir: 'ltr', value: '1024' });
      return confirmDialog({ title: 'پلن جدید', submit: 'ثبت پلن',
        fields: [
          { name: 'code', el: h('div', null, [h('label', { for: 'dlg-code', text: 'کد پلن (لاتین)' }), code]), read: function () { return String(code.value || '').trim(); } },
          { name: 'name', el: h('div', null, [h('label', { for: 'dlg-name', text: 'نام' }), name]), read: function () { return String(name.value || '').trim(); } },
          { name: 'mb', el: h('div', null, [h('label', { for: 'dlg-mb', text: 'فضا (مگابایت)' }), mb]), read: function () { return Number(normDigits(mb.value)); } },
        ],
        validate: function (v) { return /^[a-z0-9_-]{2,40}$/.test(v.code) && v.name && v.mb >= 0 ? null : 'کد، نام و فضا را درست وارد کنید.'; },
      }).then(function (d) {
        if (!d) return null;
        return (pending = api('POST', '/plans', { code: d.values.code, name: d.values.name, storage_mb: d.values.mb, reason: d.reason })
          .then(function (r) { return afterMutation(r, 'پلن ثبت شد.'); }));
      });
    }
    function createUser() {
      var login = h('input', { class: 'input', id: 'dlg-login', dir: 'ltr' });
      var role = h('select', { class: 'input', id: 'dlg-role' }, Object.keys(ROLE_LABEL).map(function (k) { return h('option', { value: k, text: ROLE_LABEL[k] }); }));
      return confirmDialog({ title: 'کاربر جدید پلتفرم', submit: 'ثبت',
        fields: [
          { name: 'login_id', el: h('div', null, [h('label', { for: 'dlg-login', text: 'شناسهٔ ورود' }), login]), read: function () { return String(login.value || '').trim(); } },
          { name: 'role', el: h('div', null, [h('label', { for: 'dlg-role', text: 'نقش' }), role]), read: function () { return role.value; } },
        ],
        validate: function (v) { return v.login_id ? null : 'شناسهٔ ورود را وارد کنید.'; },
      }).then(function (d) {
        if (!d) return null;
        return (pending = api('POST', '/platform-users', { login_id: d.values.login_id, role: d.values.role, reason: d.reason })
          .then(function (r) { return afterMutation(r, 'کاربر ثبت شد.'); }));
      });
    }
    function requestGrant() {
      var tenant = h('input', { class: 'input', id: 'dlg-tenant', dir: 'ltr', placeholder: 'UUID مدرسه' });
      var scope = h('select', { class: 'input', id: 'dlg-scope' }, [h('option', { value: 'metadata', text: 'فراداده' }), h('option', { value: 'content_read', text: 'خواندن محتوا (تک‌رکورد)' })]);
      var caseRef = h('input', { class: 'input', id: 'dlg-case', dir: 'ltr' });
      var notified = h('input', { class: 'input', id: 'dlg-notified', type: 'datetime-local', dir: 'ltr' });
      var hours = h('input', { class: 'input', id: 'dlg-hours', inputmode: 'numeric', dir: 'ltr', value: '4' });
      var startIn = h('input', { class: 'input', id: 'dlg-start', type: 'datetime-local', dir: 'ltr' });
      function iso(v) { var d = new Date(v); return isNaN(d.getTime()) ? '' : d.toISOString(); }
      return confirmDialog({ title: 'درخواست مجوز پشتیبانی', submit: 'ارسال برای تأیید مالک',
        lines: ['مجوز تنها پس از تأیید یک مالک دیگر فعال می‌شود، حداکثر ۷۲ ساعت اعتبار دارد و قابل تمدید نیست.'],
        fields: [
          { name: 'tenant_id', el: h('div', null, [h('label', { for: 'dlg-tenant', text: 'شناسهٔ مدرسه' }), tenant]), read: function () { return String(tenant.value || '').trim(); } },
          { name: 'scope', el: h('div', null, [h('label', { for: 'dlg-scope', text: 'دامنه' }), scope]), read: function () { return scope.value; } },
          { name: 'case_ref', el: h('div', null, [h('label', { for: 'dlg-case', text: 'شمارهٔ پرونده' }), caseRef]), read: function () { return String(caseRef.value || '').trim(); } },
          { name: 'notified', el: h('div', null, [h('label', { for: 'dlg-notified', text: 'زمان واقعی اطلاع‌رسانی به مدرسه' }), notified]), read: function () { return iso(notified.value); } },
          { name: 'starts', el: h('div', null, [h('label', { for: 'dlg-start', text: 'شروع مجوز' }), startIn]), read: function () { return iso(startIn.value); } },
          { name: 'hours', el: h('div', null, [h('label', { for: 'dlg-hours', text: 'مدت (ساعت، حداکثر ۷۲)' }), hours]), read: function () { return Number(normDigits(hours.value)); } },
        ],
        validate: function (v) {
          if (!UUID_RE.test(v.tenant_id)) return ERRORS.invalid_tenant_id;
          if (!v.case_ref) return 'شمارهٔ پرونده را وارد کنید.';
          if (!v.notified || !v.starts) return 'زمان اطلاع‌رسانی و شروع را وارد کنید.';
          if (new Date(v.notified).getTime() >= new Date(v.starts).getTime()) return 'مدرسه باید پیش از شروع مجوز مطلع شده باشد.';
          if (!(v.hours >= 1 && v.hours <= 72)) return 'مدت باید بین ۱ تا ۷۲ ساعت باشد.';
          return null;
        },
      }).then(function (d) {
        if (!d) return null;
        var v = d.values;
        var ends = new Date(new Date(v.starts).getTime() + v.hours * 3600000).toISOString();
        return (pending = api('POST', '/support-grants', { tenant_id: v.tenant_id, scope: v.scope, case_ref: v.case_ref, reason: d.reason,
          school_notified_at: v.notified, starts_at: v.starts, ends_at: ends, max_actions: 3 })
          .then(function (r) { return afterMutation(r, 'درخواست مجوز ثبت شد و منتظر تأیید مالک است.'); }));
      });
    }
    function approveGrant(e) {
      return confirmDialog({ title: 'تأیید درخواست مجوز', submit: 'تأیید',
        lines: ['درخواست ' + shortId(e.subject_ref) + ' برای مدرسهٔ ' + shortId(e.tenant_id) + ' تأیید می‌شود.'] })
        .then(function (d) {
          if (!d) return null;
          return (pending = api('POST', '/support-grants/' + encodeURIComponent(e.subject_ref) + '/approve', { reason: d.reason })
            .then(function (r) { return afterMutation(r, 'درخواست تأیید شد.'); }));
        });
    }
    function revokeGrant(g) {
      return confirmDialog({ title: 'ابطال فوری مجوز', danger: true, submit: 'ابطال',
        lines: ['مجوز ' + shortId(g.id) + ' بلافاصله باطل می‌شود.'] })
        .then(function (d) {
          if (!d) return null;
          return (pending = api('POST', '/support-grants/' + encodeURIComponent(g.id) + '/revoke', { reason: d.reason })
            .then(function (r) { return afterMutation(r, 'مجوز باطل شد.'); }));
        });
    }

    /* ── ردیف ۱۲۳: عملیات صفحهٔ «زیرساخت» و ساخت مدرسه ─────────────── */
    function metricStat(key, title, m) {
      var known = m && m.value !== null && m.value !== undefined;
      var lab = INFRA_LABEL[known ? m.label : '?'] || INFRA_LABEL['?'];
      return h('div', { class: 'stat', 'data-metric': key, 'data-known': known ? 'yes' : 'no' }, [
        h('span', { text: title }),
        h('b', { text: known ? faNum(m.value) + (m.unit ? ' ' + (INFRA_UNITS[m.unit] || m.unit) : '') : 'نامعلوم' }),
        h('small', { class: 'badge ' + lab[1], 'data-label': known ? m.label : '?', text: lab[0] }),
      ]);
    }
    function textField(name, id, label, attrs) {
      var el = h('input', Object.assign({ class: 'input', id: id, autocomplete: 'off' }, attrs || {}));
      return { name: name, el: h('div', null, [h('label', { for: id, text: label }), el]), read: function () { return String(el.value || '').trim(); }, input: el };
    }
    function selectField(name, id, label, map, value) {
      var el = h('select', { class: 'input', id: id }, Object.keys(map).map(function (k) { return h('option', { value: k, text: map[k], selected: k === value }); }));
      return { name: name, el: h('div', null, [h('label', { for: id, text: label }), el]), read: function () { return el.value; }, input: el };
    }
    var SECRET_HINT = 'رمز، توکن یا کلید را هرگز اینجا وارد نکنید. فقط نام Secret تعریف‌شده روی سرور را به شکل secret:NAME بنویسید (مثلاً secret:RADCLOUD_API_TOKEN).';
    function credentialError(v) {
      if (v === '') return null;
      return CREDENTIAL_REF_RE.test(v) ? null : 'فقط ارجاع به Secret پذیرفته می‌شود: secret:NAME (حروف بزرگ لاتین، رقم و _).';
    }

    function infraAddProvider() {
      var code = textField('code', 'dlg-code', 'کد (لاتین، مثلاً radcloud)', { dir: 'ltr' });
      var name = textField('display_name', 'dlg-name', 'نام نمایشی');
      var kind = selectField('kind', 'dlg-kind', 'نوع', INFRA_PROVIDER_KIND, 'host');
      var ref = textField('credential_ref', 'dlg-credref', 'ارجاع Credential (اختیاری)', { dir: 'ltr', placeholder: 'secret:NAME' });
      return confirmDialog({ title: 'ثبت دستی ارائه‌دهنده', submit: 'ثبت',
        lines: ['ثبت دستی است و هیچ سروری ساخته نمی‌شود.', SECRET_HINT],
        fields: [code, name, kind, ref],
        validate: function (v) {
          if (!CODE_RE.test(v.code)) return 'کد باید ۲ تا ۴۰ نویسهٔ لاتین کوچک، رقم، - یا _ باشد.';
          if (v.display_name.length < 2) return 'نام نمایشی را وارد کنید.';
          return credentialError(v.credential_ref);
        },
      }).then(function (d) {
        if (!d) return null;
        var b = { code: d.values.code, display_name: d.values.display_name, kind: d.values.kind, api_mode: 'manual', reason: d.reason };
        if (d.values.credential_ref) b.credential_ref = d.values.credential_ref;
        return (pending = api('POST', '/infra/providers', b).then(function (r) { return afterMutation(r, 'ارائه‌دهنده ثبت شد.'); }));
      });
    }
    function infraAddService(p) {
      var name = textField('name', 'dlg-name', 'نام سرویس');
      var kind = selectField('kind', 'dlg-kind', 'نوع', INFRA_SERVICE_KIND, 'gateway');
      var region = textField('region', 'dlg-region', 'منطقه (اختیاری)', { dir: 'ltr' });
      return confirmDialog({ title: 'ثبت سرویس برای ' + (p.display_name || p.code), submit: 'ثبت',
        fields: [name, kind, region],
        validate: function (v) {
          if (v.name.length < 2) return 'نام سرویس را وارد کنید.';
          return v.region === '' || /^[A-Za-z0-9 ._-]{1,40}$/.test(v.region) ? null : 'منطقه فقط با نویسهٔ لاتین، رقم، فاصله، . _ - مجاز است.';
        },
      }).then(function (d) {
        if (!d) return null;
        return (pending = api('POST', '/infra/services', { provider_id: p.id, name: d.values.name, kind: d.values.kind,
          region: d.values.region || null, reason: d.reason }).then(function (r) { return afterMutation(r, 'سرویس ثبت شد.'); }));
      });
    }
    function infraAddEndpoint(s) {
      var url = textField('url', 'dlg-url', 'نشانی (https://… یا tcp://host:port)', { dir: 'ltr' });
      var kind = selectField('check_kind', 'dlg-checkkind', 'نوع بررسی', { http: 'HTTP', tcp: 'TCP' }, 'http');
      var exp = textField('expected_status', 'dlg-expected', 'کد HTTP مورد انتظار (اختیاری)', { dir: 'ltr', inputmode: 'numeric' });
      return confirmDialog({ title: 'ثبت Endpoint برای ' + s.name, submit: 'ثبت',
        lines: ['نام کاربری و رمز در نشانی پذیرفته نیست. بررسی سلامت فقط یک درخواست کوتاه است، بدنهٔ پاسخ خوانده نمی‌شود و نشانی‌های شبکهٔ داخلی رد می‌شوند.'],
        fields: [url, kind, exp],
        validate: function (v) {
          if (v.url.indexOf('@') >= 0) return 'نام کاربری یا رمز در نشانی مجاز نیست.';
          if (!ENDPOINT_RE.test(v.url)) return 'نشانی باید با http://، https:// یا tcp:// شروع شود.';
          if ((v.check_kind === 'tcp') !== (v.url.indexOf('tcp://') === 0)) return 'نوع بررسی با پروتکل نشانی هم‌خوان نیست.';
          var n = normDigits(v.expected_status);
          if (n !== '' && !(Number(n) >= 100 && Number(n) <= 599)) return 'کد مورد انتظار باید بین ۱۰۰ و ۵۹۹ باشد.';
          return null;
        },
      }).then(function (d) {
        if (!d) return null;
        var n = normDigits(d.values.expected_status);
        return (pending = api('POST', '/infra/endpoints', { service_id: s.id, url: d.values.url, check_kind: d.values.check_kind,
          expected_status: n === '' ? null : Number(n), reason: d.reason }).then(function (r) { return afterMutation(r, 'Endpoint ثبت شد.'); }));
      });
    }
    function infraRecordMetric(s) {
      var names = {}; INFRA_METRICS.forEach(function (m) { names[m[0]] = m[1]; });
      var metric = selectField('metric', 'dlg-metric', 'سنجه', names, 'capacity_cpu');
      var value = textField('value', 'dlg-value', 'مقدار (خالی = نامعلوم)', { dir: 'ltr', inputmode: 'decimal' });
      var unit = selectField('unit', 'dlg-unit', 'یکا', INFRA_UNITS, INFRA_DEFAULT_UNIT.capacity_cpu);
      var label = selectField('label', 'dlg-label', 'برچسب', { M: 'اندازه‌گیری‌شده [M]', E: 'برآورد [E]' }, 'M');
      metric.input.addEventListener('change', function () { unit.input.value = INFRA_DEFAULT_UNIT[metric.input.value] || 'count'; });
      return confirmDialog({ title: 'ثبت دستی عدد برای ' + s.name, submit: 'ثبت',
        lines: ['هر عدد باید برچسب [M] (اندازه‌گیری‌شده) یا [E] (برآورد) داشته باشد. اگر مقدار را نمی‌دانید، آن را خالی بگذارید تا «نامعلوم» ثبت شود.'],
        fields: [metric, value, unit, label],
        validate: function (v) {
          var n = normDigits(v.value);
          return n === '' || (isFinite(Number(n)) && Number(n) >= 0) ? null : 'مقدار باید عدد نامنفی باشد یا خالی بماند.';
        },
      }).then(function (d) {
        if (!d) return null;
        var n = normDigits(d.values.value);
        var b = { service_id: s.id, metric: d.values.metric, unit: d.values.unit, source: 'manual', reason: d.reason };
        if (n === '') b.value = null; else { b.value = Number(n); b.label = d.values.label; }
        return (pending = api('POST', '/infra/metrics', b).then(function (r) { return afterMutation(r, n === '' ? 'سنجه «نامعلوم» ثبت شد.' : 'عدد ثبت شد.'); }));
      });
    }
    function infraCheck(e) {
      return (pending = api('POST', '/infra/endpoints/' + encodeURIComponent(e.id) + '/check', {}).then(function (r) {
        if (r.ok) {
          var c = r.body.check || {};
          flash(c.ok ? 'ok' : 'error', c.ok ? 'Endpoint سالم است' + (c.latency_ms !== null && c.latency_ms !== undefined ? ' (' + faNum(c.latency_ms) + ' میلی‌ثانیه)' : '') + '.'
            : 'Endpoint پاسخ درست نداد' + (c.error_code ? ' (' + c.error_code + ')' : '') + '.');
          return render();
        }
        return afterMutation(r, '');
      }));
    }
    /* مرحلهٔ ۱ از ۲: درخواست. تغییر تا تأیید مالک (مرحلهٔ ۲) هیچ اثری ندارد. */
    function infraRequestChange(action, targetId, targetLabel, payload) {
      return confirmDialog({ title: 'درخواست: ' + INFRA_CHANGE[action], danger: true, submit: 'ثبت درخواست', retype: targetLabel,
        lines: ['این عمل پرخطر است و دو مرحله دارد: (۱) ثبت همین درخواست؛ (۲) تأیید جداگانهٔ مالک پلتفرم. تا تأیید، هیچ تغییری اعمال نمی‌شود.',
          'درخواست و تأیید هر دو در دفتر ممیزی ثبت می‌شوند.'] })
        .then(function (d) {
          if (!d) return null;
          var b = { action: action, target_id: targetId, reason: d.reason };
          if (payload) b.payload = payload;
          return (pending = api('POST', '/infra/changes', b).then(function (r) { return afterMutation(r, 'درخواست ثبت شد؛ منتظر تأیید مالک.'); }));
        });
    }
    function infraRequestCredential(p) {
      var ref = textField('credential_ref', 'dlg-credref', 'ارجاع تازه (خالی = حذف ارجاع)', { dir: 'ltr', placeholder: 'secret:NAME' });
      return confirmDialog({ title: 'درخواست تغییر ارجاع Secret برای ' + p.code, danger: true, submit: 'ادامه',
        lines: [SECRET_HINT], fields: [ref], validate: function (v) { return credentialError(v.credential_ref); } })
        .then(function (d) {
          if (!d) return null;
          return infraRequestChange('set_credential_ref', p.id, p.code, { credential_ref: d.values.credential_ref });
        });
    }
    /* مرحلهٔ ۲ از ۲: فقط مالک؛ بازتایپ شناسهٔ کوتاه هدف اجباری است و هر درخواست یک بار اجرا می‌شود. */
    function infraApprove(x) {
      return confirmDialog({ title: 'تأیید و اجرا: ' + (INFRA_CHANGE[x.action] || x.action), danger: true, submit: 'تأیید و اجرا', retype: shortId(x.target_id),
        lines: ['دلیل درخواست: ' + (x.reason || '—'), 'درخواست‌دهنده: ' + shortId(x.requested_by), 'با تأیید، تغییر بلافاصله اجرا و در ممیزی ثبت می‌شود و قابل تکرار نیست.'] })
        .then(function (d) {
          if (!d) return null;
          return (pending = api('POST', '/infra/changes/' + encodeURIComponent(x.id) + '/approve', { reason: d.reason })
            .then(function (r) { return afterMutation(r, 'تغییر تأیید و اجرا شد.'); }));
        });
    }

    /* ساخت مدرسه (ردیف ۱۲۱ API، فرم در ردیف ۱۲۳). کد فعال‌سازی مدیر فقط یک بار و فقط در همین
       پنجره نشان داده می‌شود؛ در حافظهٔ ماندگار، flash، نشانی یا گزارش ذخیره نمی‌شود. */
    var provisionOps = {};
    function createSchool() {
      var slug = textField('slug', 'dlg-slug', 'نشانی کوتاه مدرسه (لاتین، مثلاً school-12)', { dir: 'ltr' });
      var name = textField('display_name', 'dlg-name', 'نام مدرسه');
      var manager = textField('manager_name', 'dlg-manager', 'نام مدیر اولیه');
      var plan = textField('plan_code', 'dlg-plan', 'کد پلن', { dir: 'ltr', value: 'basic' });
      return confirmDialog({ title: 'ساخت مدرسه', submit: 'ساخت مدرسه',
        lines: ['یک فضای اختصاصی (tenant) با جداسازی RLS و یک مدیر اولیه ساخته می‌شود. کد فعال‌سازی مدیر فقط یک بار نمایش داده می‌شود.'],
        fields: [slug, name, manager, plan],
        validate: function (v) {
          if (!SLUG_RE.test(v.slug)) return 'نشانی کوتاه باید ۳ تا ۴۰ نویسهٔ لاتین کوچک، رقم یا - باشد.';
          if (v.display_name.length < 2) return 'نام مدرسه را وارد کنید.';
          if (v.manager_name.length < 2) return 'نام مدیر را وارد کنید.';
          return v.plan_code ? null : 'کد پلن را وارد کنید.';
        },
      }).then(function (d) {
        if (!d) return null;
        var v = d.values;
        /* تلاش دوباره برای همان نشانی همان شناسهٔ عملیات را می‌فرستد تا مدرسهٔ دوم ساخته نشود */
        var op = provisionOps[v.slug] || (provisionOps[v.slug] = requestId());
        return (pending = api('POST', '/tenants', { provision_op_id: op, slug: v.slug, display_name: v.display_name,
          manager_name: v.manager_name, plan_code: v.plan_code, reason: d.reason }).then(function (r) {
          if (!r.ok) return afterMutation(r, '');
          delete provisionOps[v.slug];
          var m = r.body.manager || {};
          flash('ok', r.body.idempotent ? 'این مدرسه قبلاً با همین درخواست ساخته شده بود.' : 'مدرسه ساخته شد.');
          return Promise.resolve(render()).then(function () { if (m.activation_code) showOnce(v.slug, m.activation_code); });
        }));
      });
    }
    function showOnce(slug, code) {
      var wrap;
      var btn = h('button', { type: 'button', class: 'btn primary', 'data-action': 'once-close', text: 'یادداشت کردم، بستن', onclick: function () { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); } });
      wrap = h('div', { class: 'modal-backdrop', id: 'once' }, [h('div', { class: 'modal card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'once-title' }, [
        h('h2', { id: 'once-title', text: 'کد فعال‌سازی مدیر مدرسهٔ ' + slug }),
        h('p', { text: 'این کد فقط همین یک بار نمایش داده می‌شود و در هیچ جای پنل ذخیره نمی‌شود. آن را از راهی امن به مدیر مدرسه بدهید.' }),
        h('p', null, [h('code', { id: 'activation-code', dir: 'ltr', text: code })]),
        h('div', { class: 'actions' }, [btn]),
      ])]);
      root.appendChild(wrap);
      btn.focus();
    }

    function start() {
      applyTheme(themeMode());
      if (opts.session) setSession(opts.session);
      var m = /^#\/([a-z]+)/.exec(String((win.location && win.location.hash) || ''));
      if (m) current = m[1];
      win.addEventListener('hashchange', function () {
        var mm = /^#\/([a-z]+)/.exec(String(win.location.hash || ''));
        if (mm && mm[1] !== current && session) show(mm[1]);
      });
      return show(current);
    }

    return {
      start: start, show: show, logout: logout, setSession: setSession, applyTheme: applyTheme,
      idle: function () { return pending; },
      get session() { return session ? { sub: session.sub, role: session.role, exp: session.exp } : null; },
    };
  }

  var OwnerPanel = { createApp: createApp, CAPS: CAPS, PAGES: PAGES, ERRORS: ERRORS, ROLE_LABEL: ROLE_LABEL,
    capsFor: capsFor, decodeClaims: decodeClaims, faDate: faDate, faNum: faNum, API: API };
  global.OwnerPanel = OwnerPanel;
  if (typeof module === 'object' && module && module.exports) module.exports = OwnerPanel;

  if (global.document && !global.OWNER_PANEL_NO_AUTOBOOT) {
    var boot = function () {
      if (!global.document.getElementById('app')) return;
      createApp({ document: global.document, window: global, fetch: global.fetch.bind(global) }).start();
    };
    if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
})(typeof window !== 'undefined' ? window : globalThis);
