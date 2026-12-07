/* ═══════════════════════════════════════════════════════════════════
   پایش-لوکال — نماها (بدون چارچوب)
   هر تابع یک رشتهٔ HTML برمی‌گرداند. کنش‌ها با data-act مدیریت می‌شوند.
   ═══════════════════════════════════════════════════════════════════ */
'use strict';

const PAGES = {};

/* ردیف/FE-01: «school» در سلامت سرور رشتهٔ نام است و در بوت‌استرپ شیء — یک خوانندهٔ دوحالته */
function schoolNameOf(v) {
  if (!v) return '';
  return typeof v === 'string' ? v : (v.name || '');
}

/* ردیف ۱۷۹: طرح «مینیمال حرفه‌ای» با پوستهٔ روشن / تاریک / سیستم به انتخاب کاربر.
   انتخاب در localStorage «payesh.theme» می‌ماند (بدون آن = پیرو سیستم‌عامل) و پیش از ساخته
   شدن صفحه روی <html data-theme> می‌نشیند تا رنگ اشتباه چشمک نزند. */
const THEME_KEY = 'payesh.theme';
const THEME_LABEL = { system: 'پوسته: سیستم', light: 'پوسته: روشن', dark: 'پوسته: تاریک' };
const THEME_ICON = { system: '🌓', light: '☀️', dark: '🌙' };
function themeMode() {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch (e) { return 'system'; }
}
function applyTheme(mode) {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const el = document.documentElement;
  if (mode === 'light' || mode === 'dark') el.setAttribute('data-theme', mode);
  else el.removeAttribute('data-theme');
}
function nextThemeMode(mode) { return { system: 'light', light: 'dark', dark: 'system' }[mode] || 'light'; }
function setThemeMode(mode) {
  try {
    if (mode === 'light' || mode === 'dark') localStorage.setItem(THEME_KEY, mode);
    else localStorage.removeItem(THEME_KEY);
  } catch (e) { /* حالت خصوصی مرورگر: فقط همین صفحه */ }
  applyTheme(mode);
}
function themeButtonHtml(extraClass) {
  const m = themeMode();
  return `<button class="btn sm ghost ${extraClass || ''}" data-act="theme-cycle" data-theme-mode="${m}" title="${THEME_LABEL[m]}">${THEME_ICON[m]} ${THEME_LABEL[m]}</button>`;
}
try { applyTheme(themeMode()); } catch (e) { /* محیط آزمون بدون DOM */ }
/* ردیف ۱۶۱: پیوندهای دانلود همیشه مستقیم به خودِ فایل‌اند، نه صفحهٔ انتشار یا صفحهٔ معرفی */
const NATIVE_APK_URL = 'https://github.com/rezaa2544/payesh.local/releases/download/native-continuous/payesh-native.apk';
const TAILSCALE_WIN_URL = 'https://pkgs.tailscale.com/stable/tailscale-setup-latest.exe';
window.PAGES = PAGES;

/* ── اجزای کوچک ─────────────────────────────────────────────────── */
/* ردیف ۱۶۶: زنگ‌های شیفت این هفته (schedule.js)؛ بی آن، همهٔ زنگ‌ها */
function pageBellRows() { return typeof schedBellRows === 'function' ? schedBellRows() : list('bell_schedules'); }

function pageHead(title, sub, actions) {
  return `<div class="topbar">
    <div><h2>${esc(title)}</h2>${sub ? `<div class="small muted">${esc(sub)}</div>` : ''}</div>
    <div class="row no-print">${actions || ''}</div>
  </div>`;
}
/* ردیف ۱۸۵: کارت‌های صفحه ستونی کنار هم (styles.css .flow)؛ داشبورد مدیر چیدمان خودش را دارد. */
function flowHtml(view) {
  return /dashboard-topbar/.test(String(view || '')) ? view : `<div class="flow">${view}</div>`;
}
function card(body, cls = '') { return `<div class="card ${cls}">${body}</div>`; }
function empty(msg) { return `<div class="card center muted" style="padding:26px">${esc(msg)}</div>`; }
function badge(text, kind = '') { return `<span class="badge ${kind}">${esc(text)}</span>`; }

const ROLE_FA = {
  manager: 'مدیر', vice: 'معاون', teacher: 'دبیر', parent: 'ولی', student: 'دانش‌آموز',
  counselor: 'مشاور', staff: 'کارمند', office: 'اجرایی', guard: 'نگهبان',
};

/* حالت گوشی/بدون سرور (در app.js تعریف می‌شود) */
function isPhoneMode() { return typeof PHONE_MODE !== 'undefined' && PHONE_MODE; }

/* ردیف UI-QUICK (دستور مالک): «منو را دسته‌بندی کامل کن» — گروه‌های منو برای همهٔ نقش‌ها.
   «پیکربندی» = چیزی که مدیر در آغاز سال وارد/چیده می‌کند (کاربران، کلاس‌ها، برنامهٔ هفتگی با
   روزهای فعال و زنگ‌ها)؛ «خروجی» = گزارش‌ها و خروجی‌ها؛ «کارهای روزانه» = کارهای پرتکرار روز؛
   «دیگر» = تنظیمات و موارد سیستم. «سلامت» از منوی مدیر حذف شد: صفحهٔ #/health در وب وجود ندارد
   (در اپ نیتیو صفحهٔ بومی دارد و همان‌جا زیر «دیگر» است). معاون/قائم‌مقام = منوی مدیر
   (هم‌تراز با permRole در اپ نیتیو و با تست roles_187). */
const NAV_GROUPS = {
  manager: [
    ['', [['home', '🏠', 'داشبورد']]],
    ['کارهای روزانه', [['followup', '⚠️', 'پیگیری'], ['leaves', '📨', 'مرخصی‌ها'], ['pmsgs', '💬', 'پیام اولیا'], ['cqueue', '📨', 'ارجاع مشاور'], ['announcements', '📢', 'اطلاعیه‌ها'], ['fees', '💰', 'هزینه‌ها'], ['sms', '✉️', 'پیامک']]],
    ['پیکربندی', [['users', '👥', 'کاربران'], ['classes', '🏛️', 'کلاس‌ها'], ['schedule', '🗓️', 'برنامهٔ هفتگی']]],
    ['خروجی', [['reports', '📑', 'گزارش‌ها'], ['attendance-report', '✅', 'حضور']]],
    ['دیگر', [['health', '🩺', 'سلامت'], ['network', '🌐', 'شبکه'], ['cloud', '☁️', 'حافظهٔ ابری'], ['system', '⚙️', 'سیستم']]],
  ],
  teacher: [
    ['', [['home', '🏠', 'امروز']]],
    ['کارهای روزانه', [['schedule', '🗓️', 'برنامه'], ['attendance', '✅', 'حضور'], ['grades', '📝', 'نمره'], ['students', '👥', 'دانش‌آموزان'], ['pmsgs', '💬', 'پیام اولیا'], ['announcements', '📢', 'اطلاعیه‌ها']]],
    ['دیگر', [['system', '⚙️', 'سیستم']]],
  ],
  parent: [
    ['', [['home', '👨‍👩‍👦', 'فرزندان']]],
    ['کارهای روزانه', [['schedule', '🗓️', 'برنامه'], ['leaves', '📨', 'مرخصی'], ['announcements', '📢', 'اطلاعیه‌ها']]],
    ['دیگر', [['system', '⚙️', 'سیستم']]],
  ],
  student: [
    ['', [['home', '🏠', 'خانه']]],
    ['کارهای روزانه', [['schedule', '🗓️', 'برنامه'], ['record', '📁', 'پرونده'], ['announcements', '📢', 'اطلاعیه‌ها']]],
    ['دیگر', [['system', '⚙️', 'سیستم']]],
  ],
  /* ترتیب قبلی منو حفظ شده: «صف ارجاع» اولین آیتم است؛ گروه‌بندی روی همان ترتیب چیده شده */
  counselor: [
    ['کارهای روزانه', [['cqueue', '📨', 'صف ارجاع'], ['cstudents', '🎓', 'دانش‌آموزان'], ['pmsgs', '💬', 'پیام و ملاقات'], ['announcements', '📢', 'اطلاعیه‌ها']]],
    ['دیگر', [['home', '🏠', 'خانه'], ['system', '⚙️', 'سیستم']]],
  ],
  fallback: [
    ['', [['home', '🏠', 'خانه']]],
    ['کارهای روزانه', [['announcements', '📢', 'اطلاعیه‌ها']]],
    ['دیگر', [['system', '⚙️', 'سیستم']]],
  ],
};

function navGroups(role) {
  const r = (role === 'manager' || role === 'vice' || role === 'deputy') ? 'manager'
    : NAV_GROUPS[role] ? role : 'fallback';
  /* روی گوشی «شبکه» و «حافظهٔ ابری» معنا ندارد (سروری در کار نیست) */
  const drop = isPhoneMode() ? new Set(['network', 'cloud']) : new Set();
  return NAV_GROUPS[r].map(([title, items]) => [title, items.filter(([route]) => !drop.has(route))])
    .filter(([, items]) => items.length);
}

function navConfig(role) {
  const flat = [];
  for (const [, items] of navGroups(role)) flat.push(...items);
  return flat;
}

/* نوار همیشگیِ بالای برنامه: نسخه + چراغ وضعیت (سبز = به‌روز، کهربایی = نسخهٔ تازه،
   آبی = در حال دانلود) — همان چیزی که در نسخهٔ کامل بالای صفحه دیده می‌شود. */
function updateBarHtml() {
  const cur = (S.server && S.server.version) || (typeof CLIENT_VERSION !== 'undefined' ? CLIENT_VERSION : '');
  const st = S.upd || {};
  const busy = st.status === 'downloading' || st.status === 'installing';
  const ready = st.status === 'ready';
  const avail = !!(S.remote && S.remote.available);
  const latest = st.latest || (S.remote && (S.remote.remote_version || S.remote.version)) || '';
  const dot = busy ? '#2563eb' : (ready || avail) ? '#f59e0b' : '#16a34a';
  const text = busy ? ('در حال دانلود ' + fa(st.percent || 0) + '٪')
    : ready ? ('نسخهٔ ' + esc(latest) + ' آمادهٔ نصب است')
    : avail ? ('نسخهٔ تازهٔ ' + esc(latest) + ' موجود است')
    : 'برنامه به‌روز است';
  const isManager = S.role === 'manager';
  const bundled = typeof BUNDLED !== 'undefined' && BUNDLED;
  if (busy || ready) {
    const body = updateBarBody();
    if (body) return body;
  }
  const calm = !busy && !ready && !avail;
  return `<div class="updbar${calm ? ' is-ok' : ''}" id="update-bar" dir="rtl">
    <span class="upd-dot" style="background:${dot}" title="${esc(text)}"></span>
    <span class="small">نسخهٔ <b class="ltr">${esc(cur)}</b><span class="${calm ? 'sr-only' : ''}"> — ${text}</span></span>
    ${calm ? `<button type="button" class="upd-new" data-act="whats-new-all" title="همهٔ تغییرات نسخه‌ها">· تازه‌ها</button>` : ''}
    ${isManager && !bundled && (avail || ready)
      ? `<button class="btn xs primary" data-act="${ready ? 'update-install' : 'update-now'}">${ready ? 'نصب و راه‌اندازی دوباره' : 'دانلود و نصب'}</button>`
      : ''}
    ${isManager && !bundled && !avail && !ready && !busy
      ? `<button class="icon-b xs" data-act="update-recheck" title="بررسی آپدیت" aria-label="بررسی آپدیت">${typeof d2Ico === 'function' ? d2Ico('sync') : '↻'}</button>`
      : ''}
  </div>`;
}

/* Row 180 (طرح ۲ مو به مو): جستجوی سریع نوار کناری — مدیر در «کاربران»،
   دبیر/معاون/مشاور در «دانش‌آموزان»؛ Ctrl K کادر را فعال می‌کند. */
function sideSearchRoute(role) {
  if (role === 'manager') return 'users';
  return navConfig(role).some(([r]) => r === 'students') ? 'students' : '';
}
function sideSearchHtml(role) {
  const route = sideSearchRoute(role);
  if (!route) return '';
  return `<label class="d2-search" for="side-q">${typeof d2Ico === 'function' ? d2Ico('search') : ''}<input id="side-q" type="search" data-focus-key="side-q" data-side-search="${route}" placeholder="${route === 'users' ? 'جستجوی دانش‌آموز…' : 'جستجوی دانش‌آموز…'}" value="${esc(S.q || '')}" autocomplete="off" aria-label="جستجو"><kbd class="ltr">Ctrl K</kbd></label>`;
}
/* وقتی برنامه به‌روز است، نوار نسخه یک برچسب کوچک در پایین نوار کناری است
   (طرح: «نسخه · تازه‌ها»)؛ فقط نسخهٔ تازه/دانلود/آمادهٔ نصب بالای صفحه می‌آید. */
function updateBarIsCalm(html) { return /class="updbar is-ok"/.test(html || ''); }

function shellHtml(view) {
  const role = S.role || 'student';
  const nav = navConfig(role);
  const cloudDot = role === 'manager' && !(S.server && S.server.cloudReady) && !(S.server && S.server.publicUrl);
  /* ردیف UI-QUICK: نسخهٔ دسکتاپ سرگروه‌ها را می‌سازد («پیکربندی»، «خروجی»، «کارهای روزانه»، «دیگر»)؛
     نوار پایین گوشی بدون سرگروه می‌ماند (جای کم است). */
  const mkNavItem = ([r, ico, label]) => {
    const on = S.route === r || (r === 'home' && ['home', 'child', 'record'].includes(S.route));
    const dot = r === 'cloud' && cloudDot ? '<span class="d2-dot" title="حافظهٔ ابری هنوز تنظیم نشده" aria-label="نیاز به تنظیم"></span>' : '';
    return `<a class="navitem ${on ? 'on' : ''}" href="#/${r}"><span>${ico}</span>${esc(label)}${dot}</a>`;
  };
  const mkNav = (mobile) => mobile
    ? nav.map(([r, ico, label]) => {
      const on = S.route === r || (r === 'home' && ['home', 'child', 'record'].includes(S.route));
      return `<a class="bn ${on ? 'on' : ''}" href="#/${r}"><span class="ico">${ico}</span>${esc(label)}</a>`;
    }).join('')
    : navGroups(role).map(([title, items]) =>
      `${title ? `<div class="navgroup">${esc(title)}</div>` : ''}${items.map(mkNavItem).join('')}`).join('');
  const upd = updateBarHtml();
  const calm = updateBarIsCalm(upd);
  return `
  <div class="shell">
    <aside class="sidebar">
      <div class="brand d2-brand"><img class="d2-logo brand-mark" src="/icons/logo-mark.png" alt="پایش"><span class="d2-bn"><b>${esc(schoolNameOf(S.server.school) || 'پایش-لوکال')}</b><small>${esc(role === 'manager' ? 'مدیر مدرسه' : (ROLE_FA[role] || role))}</small></span></div>
      ${sideSearchHtml(role)}
      <nav class="d2-nav">${mkNav(false)}</nav>
      <div class="d2-foot">
        ${calm ? upd : ''}
        ${syncStatePillHtml()}
        <div class="d2-acc"><span class="avatar">${esc(String(S.user ? S.user.name : '').trim().charAt(0))}</span><span class="d2-bn"><b>${esc(S.user ? S.user.name : '')}</b><small>${esc(ROLE_FA[role] || role)}</small></span></div>
        <div class="d2-theme">${themeButtonHtml('theme-side')}</div>
      </div>
    </aside>
    <main class="main">${canonicalBarHtml()}${calm ? '' : upd}${offlineBarHtml()}${flowHtml(view)}</main>
  </div>
  <nav class="bottomnav">${mkNav(true)}</nav>`;
}

/* نوار آدرس عمومی:
   اگر آدرس ثابتِ کارآمدی ثبت نشده، مدیر یک یادآوری کوچک می‌بیند (قابل بستن). */
function canonicalBarHtml() {
  /* روی گوشی هیچ آدرس/شبکه‌ای در کار نیست — هیچ نواری نشان نمی‌دهیم */
  if (typeof PHONE_MODE !== 'undefined' && PHONE_MODE) return '';
  const pub = S.server && S.server.publicUrl;
  if (pub) {
    try { if (location.origin === new URL(pub).origin) return ''; } catch (e) { return ''; }
    if (localStorage.getItem('payesh.originbar.off') === pub) return '';
    return `<div class="banner warn" id="origin-bar">
      <div>🌐 آدرس رسمی برنامه این است؛ با همان هم می‌توانید از هر اینترنتی وارد شوید:
        <span class="ltr small" style="font-weight:700">${esc(pub.replace(/^https?:\/\//, ''))}</span></div>
      <button class="btn sm primary" data-act="transfer">انتقال به آدرس رسمی</button>
    </div>`;
  }
  if (S.role !== 'manager') return '';
  /* هیچ پیام «فقط شبکهٔ مدرسه» نداریم: هر دستگاه خودش کار می‌کند و حافظهٔ
     مشترک ابری همه‌جا در دسترس است. فقط اگر خودِ حافظه تنظیم نشده باشد،
     یک یادآوری کوچک با دکمهٔ تنظیم خودکار نشان می‌دهیم. */
  if (S.server && S.server.cloudReady) return '';
  /* طرح ۲: بالای داشبورد هیچ نواری نیست؛ یادآوری فقط در صفحهٔ «حافظهٔ ابری»
     (و یک نقطهٔ کوچک کنار همان گزینه در نوار کناری). */
  if (S.route !== 'cloud') return '';
  if (localStorage.getItem('payesh.originbar.off') === 'none') return '';
  return `<div class="banner warn" id="origin-bar">
    <div>☁️ حافظهٔ مشترک ابری هنوز آماده نیست — با یک کلیک خودکار تنظیم می‌شود؛ بعد از آن گوشی و خانه هم به همه‌چیز دسترسی دارند.</div>
    <button class="btn sm primary" data-act="cloud-phone-check">تنظیم خودکار</button>
    <button class="btn sm ghost" data-act="originbar-off">بستن</button>
  </div>`;
}

/* نوار آپدیت:
   ۱) اگر نسخهٔ تازه‌ای در مخزن منتشر شده (S.remote) — مدیر با یک کلیک همان
      بخش‌های تغییرکرده را روی خود سیستم می‌نشاند.
   ۲) وگرنه اگر فایل‌های همین دستگاه با سرور فرق دارند (S.update) — دلتای
      مرورگر اعمال می‌شود. */
function updateBarBody() {
  /* در نسخهٔ بسته‌بندی‌شده (APK) فایل‌ها داخل خود برنامه‌اند؛ آپدیت با نصب APK تازه است */
  if (typeof BUNDLED !== 'undefined' && BUNDLED) return '';
  const r = S.remote;
  const st = S.upd;
  /* حین دانلود، نوار پیشرفت نشان داده می‌شود (مثل k3-reval) */
  if (st && (st.status === 'downloading' || st.status === 'installing')) {
    const pct = Math.max(0, Math.min(100, Number(st.percent) || 0));
    return `<div class="banner info" id="update-bar">
      <div style="flex:1;min-width:200px">
        <div>⬇️ ${st.status === 'installing' ? 'در حال نصب نسخهٔ' : 'در حال دانلود نسخهٔ'} <b>${esc(st.latest || '')}</b>
          ${st.totalKb ? ' — ' + fa(st.receivedKb || 0) + ' از ' + fa(st.totalKb) + ' کیلوبایت' : ''}</div>
        <div style="height:8px;background:#e5e7eb;border-radius:999px;overflow:hidden;margin-top:6px">
          <div style="width:${pct}%;height:100%;background:#6366f1;transition:width .3s"></div></div>
      </div>
      <span class="small" style="font-weight:700">${fa(pct)}٪</span>
    </div>`;
  }
  if (st && st.status === 'ready') {
    return `<div class="banner info" id="update-bar">
      <div>✅ نسخهٔ <b>${esc(st.latest)}</b> دانلود شد و آمادهٔ نصب است${st.mode === 'patch' && st.savedMb ? ` — ${fa(st.savedMb)} مگابایت کم‌تر از نصب کامل` : ''}</div>
      <button class="btn sm primary" data-act="update-install">نصب و راه‌اندازی دوباره</button>
      <button class="btn sm ghost" data-act="update-later">بعداً</button>
    </div>`;
  }
  if (r && r.available && !isUpdateDismissed(r.remote_version)) {
    const kb = Math.max(1, Math.round((r.total_size || 0) / 1024));
    const n = (r.changed || []).length;
    const bits = [];
    if (r.counts && r.counts.client) bits.push(`${fa(r.counts.client)} فایل رابط`);
    if (r.counts && r.counts.server) bits.push(`${fa(r.counts.server)} فایل برنامه`);
    const saved = st && st.mode === 'patch' && st.savedMb ? ` · ${fa(st.savedMb)} مگابایت کم‌تر از نصب کامل` : '';
    return `<div class="banner info" id="update-bar">
      <div>🎁 نسخهٔ <b>${esc(r.remote_version)}</b> منتشر شده — فقط ${fa(n)} فایل تغییر کرده (${fa(kb)} کیلوبایت${bits.length ? ' · ' + bits.join('، ') : ''})${saved}</div>
      <button class="btn sm primary" data-act="update-now">دانلود و نصب (یک کلیک)</button>
      <button class="btn sm ghost" data-act="update-later">بعداً</button>
    </div>`;
  }
  if (!S.update) return '';
  const n = (S.update.changed || []).length;
  const kb = Math.round((S.update.total_size || 0) / 1024);
  return `<div class="banner info" id="update-bar">
    <div>🎁 نسخهٔ <b>${esc(S.update.version)}</b> آماده است — ${fa(n)} فایل تغییر کرده (${fa(kb)} کیلوبایت)</div>
    <button class="btn sm primary" data-act="update-apply">به‌روزرسانی</button>
  </div>`;
}
function isUpdateDismissed(version) {
  try { return localStorage.getItem('payesh.upd.dismiss') === String(version); } catch (e) { return false; }
}
/* ردیف/FE-01 (بند ۷): وضعیت «ذخیره‌شده روی دستگاه / در انتظار همگام‌سازی /
   همگام‌شده» همیشه در پایین نوار کناری برای کاربر قابل تشخیص است.
   منبع: S.online (آبزور کامپوننت اتصال) و S.queue (صف پایدار IndexedDB). */
function syncStatePillHtml() {
  if (!S.user) return '';
  if (S.queueStorageError || S.reviewStorageError) return '<div class="d2-syncpill is-pending" data-sync-state="storage-error" role="alert">⚠️ ذخیرهٔ ماندگار ناموفق؛ برنامه را نبندید</div>';
  if (S.queueSaving) return '<div class="d2-syncpill is-pending" data-sync-state="saving" role="status">⏳ در حال ذخیره روی دستگاه</div>';
  const q = (S.queue && S.queue.length) || 0;
  const off = !S.online || S.offline;
  if (off) {
    return '<div class="d2-syncpill is-device" data-sync-state="device" role="status" title="سرور مدرسه در دسترس نیست؛ تغییرات روی همین دستگاه می‌مانند و با اولین اتصال ارسال می‌شوند">💾 ذخیره‌شده روی دستگاه</div>';
  }
  if (q > 0) {
    return '<div class="d2-syncpill is-pending" data-sync-state="pending" role="status" title="' + fa(q) + ' تغییر هنوز به سرور نرسیده؛ برنامه آن‌ها را خودکار ارسال می‌کند">⏳ ' + fa(q) + ' تغییر در انتظار همگام‌سازی</div>';
  }
  return '<div class="d2-syncpill is-synced" data-sync-state="synced" role="status" title="همهٔ تغییرات این دستگاه با سرور همگام شده‌اند">✅ همگام‌شده</div>';
}
function offlineBarHtml() {
  if (S.online) return '';
  const q = S.queue.length;
  if (S.offline) {
    return `<div class="banner warn">📴 سیستم مدرسه در دسترس نیست — همهٔ فایل‌های برنامه روی همین دستگاه است و آخرین اطلاعات نمایش داده می‌شود.
      ${q ? `${fa(q)} تغییر در صف مانده و با اولین اتصال ارسال می‌شود.` : ''}
      <button class="btn sm ghost" data-act="retry">اتصال دوباره</button></div>`;
  }
  return `<div class="banner warn">📴 آفلاین هستید — برنامه کار می‌کند و ${fa(q)} تغییر در صف است. با وصل شدن شبکه خودکار ارسال می‌شود.</div>`;
}
function updateTopChrome() {
  const bar = $('#update-bar');
  const html = updateBarHtml();
  const calm = updateBarIsCalm(html);
  const foot = $('.sidebar .d2-foot');
  const inFoot = !!(bar && foot && foot.contains(bar));
  if (bar && (!html || inFoot === (calm && !!foot))) { bar.outerHTML = html || '<div id="update-bar" hidden></div>'; return; }
  if (bar) bar.remove();
  if (!html) return;
  if (calm && foot) { foot.insertAdjacentHTML('afterbegin', html); return; }
  const main = $('.main');
  if (main) main.insertAdjacentHTML('afterbegin', html);
}


/* جایگزینی صفحه با نگه‌داشتن فوکوس و صفحه‌کلید (تنها یک نسخه در app.js هست،
   ولی صفحه‌های ورود این‌جا ساخته می‌شوند؛ پس هر دو مسیر از همین می‌گذرند) */
function setApp(html) {
  const root = $('#app');
  if (!root) return;
  const snap = (typeof focusSnapshot === 'function') ? focusSnapshot() : null;
  root.innerHTML = html;
  if (snap && typeof focusRestore === 'function') focusRestore(snap);
}

/* ══════════════ صفحه‌های ورود ══════════════ */
function renderSetup() {
  setApp(`
  <div class="auth">
    <img class="logo-img" src="/icons/logo.png" alt="پایش — سامانهٔ مدیریت مدرسه">
    <h1>راه‌اندازی پایش-لوکال</h1>
    <div class="sub">این فرم فقط یک‌بار پر می‌شود؛ بعد از آن همیشه صفحهٔ ورود می‌آید.</div>
    <form data-form="setup" class="card">
      <label class="field"><span>نام مدرسه</span><input class="input" name="school_name" required placeholder="دبیرستان کاردانش ..."></label>
      <div class="row">
        <label class="field grow"><span>نوع مدرسه</span>
          <select class="input" name="school_type">
            <option>کاردانش</option><option>فنی و حرفه‌ای</option><option>متوسطه دوم</option>
            <option>متوسطه اول</option><option>ابتدایی</option>
          </select></label>
        <label class="field grow"><span>سال تحصیلی</span><input class="input" name="school_year" value="۱۴۰۵–۱۴۰۶"></label>
      </div>
      <label class="field"><span>نام مدیر</span><input class="input" name="manager_name" required placeholder="نام و نام خانوادگی"></label>
      <label class="field"><span>شمارهٔ همراه مدیر (نام کاربری ورود)</span><input class="input ltr" name="phone" inputmode="numeric" data-digits placeholder="09xxxxxxxxx"></label>
      <label class="field"><span>رمز عبور مدیر</span><input class="input ltr" type="password" name="password" minlength="4" required autocomplete="new-password" placeholder="حداقل ۴ نویسه"></label>
      <label class="field"><span>تکرار رمز عبور</span><input class="input ltr" type="password" name="password2" minlength="4" required autocomplete="new-password"></label>
      <button class="btn primary block" type="submit">ایجاد مدرسه</button>
      <p class="small muted center" style="margin-top:10px">بعد از این، با «شمارهٔ همراه + رمز عبور» وارد می‌شوید.</p>
    </form>
    <div class="card tight small muted center">
      محل ذخیرهٔ داده: <span class="ltr">${esc((S.server && S.server.dataDir) || '—')}</span>
      ${S.deviceToken ? '<div style="margin-top:6px;color:#b45309">این دستگاه قبلاً به مدرسه وصل بوده باشد؛ اگر دادهٔ قبلی را می‌خواهید، پیش از ساخت مدرسهٔ تازه به مدیر اطلاع دهید.</div>' : ''}
    </div>
  </div>`)
}

function claimCard() {
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(location.host || '');
  if (!local) return '';
  if (!(S.server && S.server.setupDone)) return '';
  const noPassword = S.server.hasPassword === false;
  /* پیش‌فرض: اگر رمزی وجود دارد، فقط یک لینک کم‌رنگ؛ اگر ندارد، فرم باز */
  if (!noPassword && !S.claimOpen) {
    return `<p class="small center" style="margin-top:8px"><a href="#" data-act="claim-open">رمز عبور را نمی‌دانم (فقط روی همین رایانه)</a></p>`;
  }
  return `
    <form data-form="claim" class="card">
      <div class="card-title">${noPassword ? 'حساب مدیر هنوز رمز عبور ندارد' : 'تعیین رمز تازهٔ مدیر'}</div>
      <p class="small muted">چون این رایانه خودِ رایانهٔ مدرسه است، از همین‌جا رمز مدیر را می‌سازید و بلافاصله وارد می‌شوید. از گوشی‌های دیگر این کار ممکن نیست.</p>
      <label class="field"><span>شمارهٔ همراه مدیر</span>
        <input class="input ltr" name="phone" inputmode="numeric" data-digits placeholder="09xxxxxxxxx" value="${esc(S.claimPhone || '')}"></label>
      <label class="field"><span>رمز عبور تازه</span>
        <input class="input ltr" type="password" name="password" autocomplete="new-password" placeholder="••••"></label>
      <button class="btn primary block" type="submit">ساختن رمز و ورود</button>
    </form>`;
}

function renderPair() {
  const href = location.hash;
  /* کد پیوند می‌تواند از سه راه بیاید: #/join/CODE (کارت قدیمی)،
     #/pair=CODE (QR یا پیوند کوتاه) و #/pair?c=CODE (پیوند دستی) */
  const m = href.match(/#\/(?:join|pair)[=\/]?([A-Za-z0-9-]{4,})/) || href.match(/[?&]c=([A-Za-z0-9-]{4,})/);
  const pre = m ? m[1].replace(/-/g, '').toUpperCase() : '';
  /* پیش‌فرض همیشه «شمارهٔ همراه + رمز عبور»؛ کد پیوند فقط راهِ سریعِ فرعی است */
  let mode = 'password';
  if (pre) mode = 'pair';
  else if (S.loginMode) mode = S.loginMode;
  else if (S.server && S.server.setupDone && S.server.hasPassword === false) mode = 'pair';
  const body = mode === 'pair' ? `
      <label class="field"><span>کد پیوند</span>
        <input class="input code-input" name="code" value="${esc(pre)}" maxlength="12" placeholder="XXXX-XXXX" autocomplete="off"></label>
      <button class="btn primary block" type="submit">ورود و ثبت این دستگاه</button>
      <div class="row" style="gap:8px;margin-top:8px">
        <button class="btn grow" type="button" data-act="scan-camera">📷 اسکن با دوربین</button>
        <button class="btn grow" type="button" data-act="scan-gallery">🖼️ عکس از گالری</button>
      </div>
      <p class="small muted center" style="margin-top:10px">کد روی کارتی است که مدیر از «کاربران → کارت پیوند» چاپ می‌کند.<br>هر کد تا وقتی مدیر «کد تازه» نسازد کار می‌کند.</p>
      <p class="small center" style="margin-top:6px"><a href="#" data-act="login-mode" data-id="password">ورود با شمارهٔ همراه و رمز عبور</a></p>
      ${pre ? scanLandingHtml(pre) : ''}`
    : `
      <label class="field"><span>شمارهٔ همراه، کد ملی یا نام کاربری</span>
        <input class="input ltr" name="phone" data-login data-focus-key="phone"
          autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false"
          maxlength="32" placeholder="09xxxxxxxxx" autofocus></label>
      <label class="field"><span>رمز عبور</span>
        <input class="input ltr" type="password" name="password" data-focus-key="password"
          autocomplete="new-password" autocorrect="off" autocapitalize="none" spellcheck="false" placeholder="••••••"></label>
      <button class="btn primary block" type="submit">ورود</button>
      <div class="row" style="gap:8px;margin-top:10px">
        <button class="btn grow" type="button" data-act="login-mode" data-id="pair">کارت پیوند</button>
        <button class="btn grow" type="button" data-act="scan-open">📷 اسکن QR</button>
      </div>`;

  /* ردیف/FE-01: /api/health «school» را رشتهٔ نام می‌دهد و /api/bootstrap شیء را — هر دو را می‌پذیریم */
  const schoolLabel = schoolNameOf(S.server.school);
  setApp(`
  <div class="auth">
    <img class="logo-img" src="/icons/logo.png" alt="پایش — سامانهٔ مدیریت مدرسه">
    <h1>ورود به پایش</h1>
    <div class="sub">${schoolLabel ? esc(schoolLabel) : 'سامانهٔ مدرسه'}</div>
    <form data-form="${mode === 'pair' ? 'pair' : 'login'}" class="card" autocomplete="off">${body}</form>
    ${claimCard()}
    <div class="card tight small muted">
      سرور: <span class="ltr">${esc(location.host)}</span> · نسخه ${esc(S.server.version || '')}
      ${S.user ? '' : `<br><a href="#" data-act="forget-device">دستگاه دیگری انتخاب شود</a>`}
    </div>
  </div>`)
}

/* ── راهنمای اسکنِ QR روی کارت پیوند ──────────────────────────────
   کاربر QR را با دوربین گوشی می‌اسکند و به همین صفحه می‌رسد. اگر برنامه
   نصب باشد با یک دکمه باز و خودکار وارد می‌شود؛ اگر نصب نباشد همین‌جا
   نصبش می‌کنیم و بعد از نصب همان دکمه او را وارد حسابش می‌کند. */
function pairDeepLink(code) {
  const host = (typeof location !== 'undefined' ? location.origin : '');
  return 'payesh://pair?c=' + encodeURIComponent(String(code || '')) + '&h=' + encodeURIComponent(host);
}
function scanLandingHtml(code) {
  const plain = String(code || '').replace(/[^0-9A-Za-z]/g, '');
  const apk = NATIVE_APK_URL; /* row 161: direct file, never the release page */
  const bundled = typeof window !== 'undefined' && window.PAYESH_BUNDLED === true;
  if (bundled) return '';
  return `<div class="card tight" style="margin-top:12px;text-align:right">
      <b>📷 با اسکن این کد چه می‌شود؟</b>
      <div class="small muted" style="margin-top:6px;line-height:1.9">
        ۱) اگر برنامهٔ پایش روی این گوشی نصب است، دکمهٔ زیر را بزنید — بدون رمز وارد حساب خودتان می‌شوید.<br>
        ۲) اگر نصب نیست، اول «نصب برنامه» را بزنید؛ بعد از نصب برگردید و همان دکمهٔ اول را بزنید.<br>
        کد پیوند: <b class="ltr">${esc(plain.replace(/^(.{4})(.{4})$/, '$1-$2'))}</b>
      </div>
      <a class="btn primary block" style="margin-top:10px" href="${esc(pairDeepLink(plain))}" data-deeplink="1">باز کردن برنامه و ورود خودکار</a>
      <a class="btn block" style="margin-top:8px" href="${esc(apk)}" rel="noopener">⬇️ نصب برنامه (اندروید)</a>
      <button class="btn ghost block" style="margin-top:8px" type="button" data-act="pair-here">ورود در همین مرورگر (آیفون و رایانه)</button>
    </div>`;
}

function renderTransfer(code) {
  setApp(`
  <div class="auth">
    <img class="logo-img" src="/icons/logo.png" alt="پایش — سامانهٔ مدیریت مدرسه">
    <h1>انتقال به آدرس رسمی</h1>
    <div class="sub">برای ادامه، رمز عبور خودتان را وارد کنید</div>
    <form data-form="transfer" class="card">
      <input type="hidden" name="code" value="${esc(code)}">
      <label class="field"><span>رمز عبور</span>
        <input class="input ltr" type="password" name="password" autocomplete="current-password" placeholder="رمز عبور"></label>
      <button class="btn primary block" type="submit">فعال‌سازی روی این آدرس</button>
      <p class="small muted center" style="margin-top:10px">بعد از این، با شمارهٔ همراه و همین رمز وارد می‌شوید.</p>
    </form>
    <div class="card tight small muted center">
      <a href="#/" data-act="forget-device">انصراف</a>
    </div>
  </div>`)
}

function renderLock() {
  const pw = (S.unlockMode || localStorage.getItem('payesh.authmode')) === 'password';
  const user = (localStorage.getItem('payesh.lastname') || '');
  /* مالکِ وضعیت پایدار (ردیف ۷۴ وب): ثبت‌های ارسال‌نشدهٔ کاربر دیگری روی
     دستگاه مانده — تا وقتی آن کاربر یک‌بار وارد و همگام نشود، ورودِ
     کاربر تازه داده‌ای برای نمایش ندارد و هیچ نوشته‌ای به سرور تازه نمی‌رود. */
  const blocked = localStorage.getItem('payesh.state.blocked') === '1';
  setApp(`
  <div class="auth">
    <img class="logo-img" src="/icons/logo.png" alt="پایش — سامانهٔ مدیریت مدرسه">
    <h1>پایش</h1>
    ${blocked ? '<div class="card" style="border-color:#b45309;margin-bottom:10px"><div class="small" style="color:#b45309">🕒 روی این دستگاه ثبت‌های ارسال‌نشدهٔ کاربر دیگری هست — آن کاربر باید یک بار وارد شود تا ارسال شوند؛ پس از آن این کاربر می‌تواند وارد شود.</div></div>' : ''}
    <div class="sub">${user ? esc(user) + ' — ' : ''}رمز عبور خود را وارد کنید</div>
    <form data-form="unlock" class="card">
      <label class="field"><input class="input ltr" type="password" name="password" autocomplete="current-password" placeholder="رمز عبور" autofocus></label>
      <button class="btn primary block" type="submit">ورود</button>
    </form>
    <div class="center" style="margin-top:8px"><a href="#" class="small" data-act="forget-device">این دستگاه من نیست</a></div>
  </div>`)
}

/* صفحهٔ ورود «بدون سرور»: روی گوشی و هر رایانه‌ای که به سیستم مدرسه
   دسترسی ندارد، همین صفحه می‌آید — نه پیام بن‌بست «سرور در دسترس نیست». */
/* نسخهٔ نصب‌شده — برای اینکه کاربر بداند نسخهٔ تازه روی گوشی است یا نه */
function buildStamp() {
  const v = (typeof CLIENT_VERSION !== 'undefined' && CLIENT_VERSION) || '';
  const b = (typeof window !== 'undefined' && window.PAYESH_BUILD) || '';
  return (v ? 'نسخهٔ ' + fa(v) : '') + (b && b.indexOf(v) !== 0 ? ' · ساخت ' + b : '');
}

function renderPhoneLogin(force) {
  /* محیط در حال بسته‌شدن (پنجره/وب‌ویو) یا نشست فعال: صفحهٔ ورود گوشی نباید
     روی کارِ کاربرِ واردشده بنشیند — bootِ دوباره (مثلاً «تلاش مجدد») وسط نشست
     نباید کاربر را به ورود برگرداند. */
  if (typeof document === 'undefined') return;
  if (typeof S !== 'undefined' && S && S.session && S.user) return;
  /* اگر همین صفحه روی نمایش است، دوباره نساز: بازسازیِ نابهنگام، فوکوس را
     می‌برد و صفحه‌کلید گوشی بسته می‌شود. */
  if (!force && document.querySelector('form[data-form="phone-login"]')) return;
  const last = (window.PayeshPhone && window.PayeshPhone.lastUser && window.PayeshPhone.lastUser()) || null;
  const cloud = (window.PayeshPhone && window.PayeshPhone.storedConfig
      && (window.PayeshPhone.storedConfig() || window.PayeshPhone.bakedConfig()))
    || window.PAYESH_CLOUD || {};
  const cloudLine = cloud.endpoint
    ? `حافظهٔ مشترک: <span class="ltr">${esc(String(cloud.endpoint).replace(/^https?:\/\//, ''))}</span>` +
      (cloud.bucket ? ` · صندوقچه <span class="ltr">${esc(cloud.bucket)}</span>` : ' · صندوقچه خودکار')
    : 'حافظهٔ مشترک در برنامه تنظیم نشده';
  setApp(`
  <div class="auth">
    <img class="logo-img" src="/icons/logo.png" alt="پایش — سامانهٔ مدیریت مدرسه">
    <h1>ورود به پایش</h1>
    <div class="sub">شمارهٔ همراه (یا کد ملی) و رمزی که مدیر مدرسه برایتان ساخته است</div>
    <form data-form="phone-login" class="card" autocomplete="off">
      <label class="field"><span>شمارهٔ همراه (یا کد ملی)</span>
        <input class="input ltr" name="phone" data-focus-key="phone" inputmode="numeric"
          autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false"
          maxlength="11" placeholder="09xxxxxxxxx" value="${esc((last && last.phone) || '')}"></label>
      <label class="field"><span>رمز عبور</span>
        <input class="input ltr" type="password" name="password" data-focus-key="password"
          autocomplete="new-password" autocorrect="off" autocapitalize="none" spellcheck="false"
          placeholder="رمز عبور"></label>
      <button class="btn primary block" type="submit">ورود</button>
      <div class="small muted center" style="margin-top:6px;font-size:11px">${cloudLine}</div>
      <div class="small muted center" style="margin-top:2px;font-size:10px;opacity:.75">${esc(buildStamp())}</div>
    </form>
    <details class="center small" style="margin-top:12px;max-width:420px">
      <summary style="cursor:pointer">پیام خطا داد؟ اینجا را باز کنید</summary>
      <div class="muted" style="margin-top:8px;text-align:right;line-height:1.9">
        ۱) اینترنت گوشی را روشن کنید (داده همراه یا وای‌فای).<br>
        ۲) اگر بازهم نشد، یک‌بار در <b>سیستم مدرسه</b> برنامه را باز کنید تا تنظیم‌ها و اجازهٔ دسترسی خودکار انجام شود.<br>
        ۳) بعد همین‌جا دوباره «ورود» را بزنید.
      </div>
      <div class="row" style="margin-top:10px"><button class="btn sm" type="button" data-act="phone-diagnose">بررسی دقیق اتصال</button></div>
      <div id="diag-out" class="small" style="margin-top:8px;text-align:right;line-height:2"></div>
    </details>
    <div class="center small" style="margin-top:14px">
      <button class="btn sm ghost" data-act="retry">تلاش مجدد برای اتصال به سیستم مدرسه</button>
    </div>
  </div>`)
}

function renderOffline() {
  renderPhoneLogin();
}

/* تشخیص محل فیزیکی، مطابق مدل کلاس/محل مورد استفاده در برنامهٔ هفتگی. */
function dashboardIsRoom(c) {
  return !!c && (String(c.kind || '') === 'room' || (!c.kind && !c.grade && !c.branch));
}

/* ══════════════ داشبورد مدیر ══════════════ */
/* ردیف ۱۸۰ — آیکن‌های خطی طرح ۲ (lucide) */
function d2Ico(name, size) {
  const P = {
    sync: '<path d="M21 12a9 9 0 0 0-15-6.7L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15 6.7l3-2.7"/><path d="M16 16h5v5"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    back: '<path d="m9 18 6-6-6-6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  };
  const z = size || 18;
  return `<svg viewBox="0 0 24 24" width="${z}" height="${z}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
}

/* ردیف ۲۳۶: یک پیاده‌سازی برای هر دو مصرف — داشبورد و کلیک روی پایه (همان فهرست زنده) */
function dashboardCohorts() {
  const students = sortBy(list('users').filter(rosterStudent), 'name');
  const classes = sortBy(list('classes'), 'name');
  const today = todayISO();
  const attToday = list('attendance').filter(a => a.date === today);
  /* پوشش حضور مدرسه بر مبنای پایه/رشته است، نه نام محل برگزاری. */
  const cohortClasses = classes.filter(c => !dashboardIsRoom(c));
  const coverageByKey = new Map();
  /* ردیف ۲۰۴: «پایه دهم» و «دهم» یک گروه‌اند (همان قاعدهٔ صفحهٔ پایه و رشته) */
  const cohortKey = (grade, branch, classId) => (grade || branch)
    ? 'cohort|' + gradeKey(grade) + '\u001f' + defKey(branch)
    : 'class|' + (Number(classId) || 'unknown');
  const ensureCoverage = (grade, branch, classId, name) => {
    const g = String(grade || '').trim(), b = String(branch || '').trim();
    const key = cohortKey(g, b, classId);
    if (!coverageByKey.has(key)) coverageByKey.set(key, { key, grade: g, branch: b, classIds: new Set(), students: new Map(), fallbackName: String(name || '').trim() });
    const group = coverageByKey.get(key);
    if (Number(classId)) group.classIds.add(Number(classId));
    if (!group.fallbackName && name) group.fallbackName = String(name).trim();
    return group;
  };
  cohortClasses.forEach(c => {
    if (String(c.grade || '').trim() || String(c.branch || '').trim()) ensureCoverage(c.grade, c.branch, c.id, c.name);
  });
  students.forEach(student => {
    const cls = byId('classes', student.class_id) || {};
    /* ردیف ۲۰۴: پایه و رشته اول از گروه خود دانش‌آموز، بعد از فیلد خودش (field یا branch) */
    const place = stuPlace(student);
    const grade = place.g.trim();
    const branch = place.b.trim();
    const group = ensureCoverage(grade, branch, student.class_id, cls.name || student.name);
    group.students.set(Number(student.id), student);
  });
  return [...coverageByKey.values()].map(group => {
    const records = attToday.filter(a => group.classIds.has(Number(a.class_id)) || group.students.has(Number(a.student_id)));
    const checked = new Set(records.map(a => Number(a.student_id)).filter(Boolean)).size || records.length;
    const roster = group.students.size;
    const ratio = roster ? Math.min(100, Math.round(checked * 100 / roster)) : 0;
    const tone = !roster ? (checked ? 'amber' : '') : checked >= roster ? 'green' : checked ? 'amber' : 'red';
    return { group, records, checked, roster, ratio, tone,
      present: records.filter(a => a.status === 'present').length,
      absent: records.filter(a => a.status === 'absent').length,
      late: records.filter(a => a.status === 'late').length };
  }).sort((a, b) => alphaCompare(a.group.grade, b.group.grade) || alphaCompare(a.group.branch, b.group.branch) || alphaCompare(a.group.fallbackName, b.group.fallbackName));
}

/* ردیف ۲۳۶: در حال برگزاری‌های این زنگ (همان محاسبهٔ جدول «پوشش محل‌های برگزاری») */
function dashboardRooms() {
  const classes = sortBy(list('classes'), 'name');
  const rooms = classes.filter(dashboardIsRoom);
  const bellNow = currentBell();
  const todaySlots = bellNow ? list('schedule').filter(s => Number(s.weekday) === weekdayIndex() && Number(s.bell_order) === Number(bellNow.order)) : [];
  return {
    bellNow,
    rooms: rooms.map(room => {
      const active = todaySlots.filter(s => {
        const scheduledClass = byId('classes', s.class_id) || {};
        const roomId = Number(s.room_id) || (scheduledClass.kind === 'room' ? Number(s.class_id) : 0);
        return roomId === Number(room.id);
      });
      const slot = active[0] || null;
      const cohort = slot ? (byId('classes', slot.class_id) || {}) : {};
      const grade = String((slot && slot.grade) || cohort.grade || '').trim();
      const branch = String((slot && slot.branch) || cohort.branch || '').trim();
      return { room, slot, grade, branch,
        subject: slot ? (byId('subjects', slot.subject_id) || {}).name || '—' : '—',
        teacher: slot ? (byId('users', slot.teacher_id) || {}).name || '—' : '—' };
    }),
  };
}

/* ردیف ۲۳۶: فهرست دانش‌آموزان — همان جدول «پایه و رشته» (شماره، نام، پایه، رشته/کلاس، کد ملی، همراه) */
function studentRosterHtml(students, field) {
  const list2 = sortBy(students, 'name');
  const cols = field
    ? ['#', 'نام و نام خانوادگی', 'پایه', 'رشته', 'کد ملی', 'همراه']
    : ['#', 'نام و نام خانوادگی', 'پایه', 'کلاس', 'کد ملی', 'همراه'];
  const placeOf = u => { const p = stuPlace(u); const c = u.class_id ? byId('classes', u.class_id) : null; return { g: p.g, b: p.b, cls: (c && c.kind !== 'room') ? (c.name || '') : '' }; };
  const rows = list2.slice(0, 400).map((u, i) => {
    const p = placeOf(u);
    return `<tr><td class="small muted">${fa(i + 1)}</td><td><strong>${esc(u.name || '—')}</strong></td><td>${esc(p.g || '—')}</td><td>${esc(field ? (p.b || '—') : (p.cls || '—'))}</td><td class="small ltr" dir="ltr">${esc(u.national_id || '—')}</td><td class="small ltr" dir="ltr">${esc(u.phone || '—')}</td></tr>`;
  }).join('');
  return `${list2.length ? `<div class="table-wrap"><table><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="small muted">دانش‌آموزی در این گروه نیست.</div>'}${list2.length > 400 ? `<div class="small muted" style="margin-top:6px">و ${fa(list2.length - 400)} نفر دیگر</div>` : ''}`;
}
function openStudentsModal(title, students, field) {
  S.modalTitle = title;
  modal(studentRosterHtml(students, field));
}
function dashCohortModal(key) {
  const hit = dashboardCohorts().find(x => x.group.key === key);
  if (!hit) return;
  const title = ['دانش‌آموزان', hit.group.grade, hit.group.branch].filter(Boolean).join(' ');
  openStudentsModal(title, [...hit.group.students.values()], !!hit.group.branch);
}
function dashRoomModal(roomId) {
  const hit = dashboardRooms().rooms.find(r => Number(r.room.id) === Number(roomId));
  if (!hit || !hit.slot) return;
  const cls = byId('classes', hit.slot.class_id) || {};
  const g = String(hit.grade || '').trim(), b = String(hit.branch || '').trim();
  const students = sortBy(list('users').filter(rosterStudent).filter(u => {
    if (g || b) {
      const p = stuPlace(u);
      return String(gradeKey(p.g)) === String(gradeKey(g)) && String(defKey(p.b)) === String(defKey(b));
    }
    return Number(u.class_id) === Number(hit.slot.class_id);
  }), 'name');
  openStudentsModal(['دانش‌آموزان', g, b || cls.name].filter(Boolean).join(' '), students, !!b);
}

/* ردیف UI-QUICK: «یک نگاه به امروز» — شاخص‌های پرتکرار مدیر، همه با محاسبات محافظت‌شده
   (هر خطا فقط همان کارت را صفر می‌کند؛ داشبورد هرگز از کار نمی‌افتد). */
function quickMini(ico, href, value, sub, tone) {
  const t = tone || (Number(value) > 0 ? 'warn' : 'ok');
  return `<a class="quick-mini ${t}" href="#/${href}"><span class="qm-ico" aria-hidden="true">${ico}</span><span class="qm-t"><b>${fa(Number(value) || 0)}</b><small>${esc(sub)}</small></span></a>`;
}
function todayStripHtml() {
  let unreadMsgs = 0, openRefs = 0, followups = 0, leavesPending = 0, sessionsToday = 0;
  try { unreadMsgs = pmsgSorted(list('parent_msgs').filter(pmsgRecipient)).filter(m => (m.status || 'open') === 'open').length; } catch (e) { unreadMsgs = 0; }
  try { openRefs = list('counselor_refs').filter(r => r && r.status === 'open').length; } catch (e) { openRefs = 0; }
  try { followups = followupCount(); } catch (e) { followups = 0; }
  try { leavesPending = leavePendingCount(); } catch (e) { leavesPending = 0; }
  try { sessionsToday = list('schedule').filter(x => Number(x.weekday) === weekdayIndex()).length; } catch (e) { sessionsToday = 0; }
  return `<div class="quick-strip" id="dash-today-strip" aria-label="یک نگاه به امروز">
    ${quickMini('🗓️', 'schedule', sessionsToday, 'زنگ چیده‌شده برای امروز', sessionsToday > 0 ? 'ok' : 'ok')}
    ${quickMini('⚠️', 'followup', followups, 'دانش‌آموز نیازمند پیگیری')}
    ${quickMini('📨', 'leaves', leavesPending, 'درخواست مرخصی در انتظار تأیید')}
    ${quickMini('💬', 'pmsgs', unreadMsgs, 'پیام بی‌پاسخ اولیا')}
    ${quickMini('🧭', 'cqueue', openRefs, 'ارجاع باز به مشاور')}
  </div>`;
}

function managerHome() {
  const students = sortBy(list('users').filter(rosterStudent), 'name');
  const today = todayISO();
  const attToday = list('attendance').filter(a => a.date === today);
  const present = attToday.filter(a => a.status === 'present').length;
  const absent = attToday.filter(a => a.status === 'absent').length;
  const late = attToday.filter(a => a.status === 'late').length;
  const coverage = dashboardCohorts();
  const doneCount = coverage.filter(x => x.checked > 0).length;

  /* پوشش محل‌های برگزاری: محل‌هایی که همین زنگ در آن‌ها واقعاً برنامه در حال اجراست سبزند. */
  const { rooms, bellNow } = dashboardRooms();
  const recentAnn = sortBy(list('announcements'), 'date').reverse().slice(0, 3);

  const dashboardDay = weekdayIndex();
  const currentBellLabel = bellNow ? (bellNow.label || 'زنگ ' + fa(bellNow.order)) : 'بین زنگ‌های درسی';

  /* Row 180 «مینیمال حرفه‌ای» (طرح ۲، مو به مو): سلام + «امروز · زنگ»، سپس `.mgrid`:
     «حضور امروز» (حلقه) کنار «هفتهٔ جاری»، «غایبان و تأخیرها» کنار «اطلاعیه‌ها». */
  const hour = now().getHours();
  const hello = (hour < 12 ? 'صبح بخیر' : hour < 17 ? 'ظهر بخیر' : hour < 20 ? 'عصر بخیر' : 'شب بخیر') +
    (S.user && String(S.user.name || '').trim() ? '، ' + String(S.user.name).trim() : '');
  const pct = students.length ? Math.min(100, Math.round(present * 100 / students.length)) : 0;
  const perDay = new Map();
  list('attendance').forEach(a => {
    const d = String(a.date || '').slice(0, 10);
    if (d.length < 10 || d > today) return;
    const x = perDay.get(d) || [0, 0];
    x[0] += 1; if (a.status === 'present' || a.status === 'late') x[1] += 1;
    perDay.set(d, x);
  });
  const week = [...perDay.keys()].sort().slice(-6).map(d => [d, Math.round(perDay.get(d)[1] * 100 / perDay.get(d)[0])]);
  const dayLetter = iso => (J_DAYS[weekdayIndex(new Date(iso + 'T12:00:00'))] || ' ').charAt(0);
  const away = attToday.filter(a => (a.status === 'absent' || a.status === 'late') && byId('users', a.student_id))
    .map(a => { const st = byId('users', a.student_id); return [st.name || '', (byId('classes', a.class_id || st.class_id) || {}).name || '', a.status]; })
    .slice(0, 5);
  const chev = '<svg class="d2-chev" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="m15 18-6-6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const cardH = (title, sub, route) => `<div class="card-h"><h3>${esc(title)}${sub ? ` <small>${esc(sub)}</small>` : ''}</h3>${route ? `<a class="lnk" href="#/${route}">همه ${chev}</a>` : ''}</div>`;

  return `
  <div class="topbar dashboard-topbar d2-top">
    <div class="hello"><h2>${esc(hello)}</h2>
      <p class="dashboard-now" aria-label="وضعیت زنگ جاری"><span class="dashboard-now-date">${esc(J_DAYS[dashboardDay] + '، ' + fa(jdate(today)))}</span> · <span class="dashboard-now-line"><span class="dashboard-now-kicker">الان در</span><strong>${esc(currentBellLabel)}</strong></span>${bellNow ? ' <span class="muted">در حال برگزاری</span>' : ''}</p></div>
    <div class="dashboard-topbar-left top-act">
      <div class="row no-print">
        <button class="btn sm primary" data-act="goto" data-route="announcements">＋ اطلاعیهٔ جدید</button>
        <a class="icon-b${recentAnn.length ? ' dot' : ''}" href="#/announcements" title="اطلاعیه‌ها" aria-label="اطلاعیه‌ها">${d2Ico('bell')}</a>
        <span class="avatar me" aria-hidden="true">${esc(String((S.user && S.user.name) || 'م').trim().charAt(0))}</span>
      </div>
    </div>
  </div>
  ${leavePendingCount() ? `<a class="card dash-leaves" id="dash-leaves" href="#/leaves" style="display:flex;align-items:center;gap:10px;text-decoration:none;border-inline-start:4px solid #d97706">
    <span aria-hidden="true">📨</span><b>${fa(leavePendingCount())} درخواست مرخصی در انتظار تأیید</b><span class="small muted" style="margin-inline-start:auto">بررسی ←</span></a>` : ''}
  <div class="mgrid" id="dash-mgrid">
    <section class="card mhero" id="dash-hero">
      <div class="ring" style="--p:${pct}"><div><b>${fa(pct)}٪</b><small>حاضر</small></div></div>
      <div class="hero-t"><h3>حضور امروز</h3><p>${fa(present)} نفر از ${fa(students.length)} دانش‌آموز</p>
        <div class="chips"><span class="chip c-ok">حاضر ${fa(present)}</span><span class="chip c-bad">غایب ${fa(absent)}</span><span class="chip c-warn">تأخیر ${fa(late)}</span></div></div>
    </section>
    <section class="card mweek" id="dash-week">${cardH('هفتهٔ جاری', 'درصد حضور')}
      ${week.length ? `<div class="bars">${week.map(([d, v]) => `<div class="bar${d === today ? ' on' : ''}" title="${fa(v)}٪"><i style="height:${Math.max(4, v)}%"></i><span>${esc(dayLetter(d))}</span></div>`).join('')}</div>` : '<div class="small muted d2-empty">هنوز حضوری ثبت نشده است</div>'}
    </section>
    <section class="card mlist" id="dash-away">${cardH('غایبان و تأخیرها', '', 'attendance-report')}
      ${away.length ? `<ul class="lst">${away.map(([n, c, st]) => `<li><span class="av">${esc(String(n).trim().charAt(0) || '؟')}</span><div class="nm"><b>${esc(n)}</b><small>${esc(c)}</small></div><span class="badge ${st === 'late' ? 'amber' : 'red'}">${st === 'late' ? 'تأخیر' : 'غایب'}</span></li>`).join('')}</ul>` : '<div class="small muted d2-empty">امروز غیبت یا تأخیری ثبت نشده است</div>'}
    </section>
    <section class="card mlist" id="dash-recent">${cardH('اطلاعیه‌ها', '', 'announcements')}
      ${recentAnn.length ? `<ul class="lst">${recentAnn.map(a => `<li><span class="n-ic">${'<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>'}</span><div class="nm"><b>${esc(a.title)}</b><small>${esc(fa(jdate(a.date)))}</small></div><a class="d2-go" href="#/announcements" aria-label="باز کردن">${chev}</a></li>`).join('')}</ul>` : '<div class="small muted d2-empty">اطلاعیه‌ای نیست</div>'}
    </section>
  </div>
  ${todayStripHtml()}

  <div class="dashboard-coverage-grid">
  <section id="dashboard-attendance-coverage">${card(`<div class="row between" style="margin-bottom:10px"><div><b class="dashboard-card-title">پوشش حضور امروز · پایه و رشته</b><div class="small muted">تعداد دانش‌آموزانی که حضورشان برای امروز ثبت شده است.</div></div><span class="badge ${doneCount ? 'green' : 'amber'}">${fa(doneCount)} از ${fa(coverage.length)} گروه دارای ثبت</span></div>
    ${coverage.length ? `<div class="table-wrap dashboard-table-wrap"><table class="dashboard-table dashboard-attendance-table"><thead><tr><th>پایه</th><th>رشته</th><th>تعداد</th><th>حاضر / غایب / تأخیر</th><th>پوشش</th></tr></thead><tbody>
      ${coverage.map(({ group, records, checked, roster, ratio, tone, present: p, absent: a, late: l }) => `<tr data-dashboard-cohort="${esc(group.key)}">
        <td><button type="button" class="dash-link" data-act="dash-cohort" data-key="${esc(group.key)}">${esc(group.grade || '—')}</button></td><td><strong>${esc(group.branch || (group.grade ? '—' : group.fallbackName || '—'))}</strong></td>
        <td><strong>${fa(p)} / ${fa(roster)}</strong></td>
        <td><span class="dash-status-counts"><span class="badge green">${fa(p)} حاضر</span><span class="badge red">${fa(a)} غایب</span><span class="badge amber">${fa(l)} تأخیر</span></span></td>
        <td><span class="badge ${tone}">${roster ? fa(ratio) + '٪' : records.length ? 'ثبت دارد' : 'بدون دانش‌آموز'}</span></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="dashboard-empty">هنوز پایه یا رشته‌ای برای پوشش حضور تعریف نشده است.</div>'}`)}</section>

  <section id="dashboard-room-coverage">${card(`<div class="row between" style="margin-bottom:10px"><div><b class="dashboard-card-title">${isFieldSchoolNow() ? 'پوشش محل‌های برگزاری' : 'پوشش کلاس‌ها'}</b><div class="small muted">${bellNow ? 'وضعیت محل‌ها در زنگ ' + esc(bellNow.label || fa(bellNow.order)) + ' · ' + esc(clock24(bellNow.start) || bellNow.start || '') : 'در حال حاضر زنگ درسی فعالی نیست.'}</div></div><span class="badge ${rooms.some(r => r.slot) ? 'green' : ''}">${fa(rooms.length)} کلاس / محل</span></div>
    ${rooms.length ? `<div class="table-wrap dashboard-table-wrap"><table class="dashboard-table dashboard-room-table"><thead><tr><th>${isFieldSchoolNow() ? 'محل برگزاری' : 'کلاس / محل'}</th><th>وضعیت</th><th>پایه و رشته</th><th>درس</th><th>دبیر</th></tr></thead><tbody>
      ${rooms.map(({ room, slot, grade, branch, subject, teacher }) => {
        const status = slot ? 'در حال برگزاری' : bellNow ? 'خالی در این زنگ' : 'خالی اکنون';
        return `<tr class="dashboard-room-row ${slot ? 'is-occupied' : ''}" data-room-id="${esc(room.id)}">
          <td>${slot ? `<button type="button" class="dash-link" data-act="dash-room" data-id="${esc(room.id)}">${esc(room.name || '—')}</button>` : `<strong>${esc(room.name || '—')}</strong>`}</td><td><span class="badge ${slot ? 'green' : ''}">${status}</span></td>
          <td>${slot ? `<strong>${esc(grade || '—')}${branch ? ' · ' + esc(branch) : ''}</strong>` : '<span class="muted">—</span>'}</td>
          <td>${esc(subject)}</td><td>${esc(teacher)}</td></tr>`;
      }).join('')}
      </tbody></table></div>` : `<div class="dashboard-empty">${isFieldSchoolNow() ? 'هنوز محل برگزاری تعریف نشده است.' : 'هنوز کلاس یا محل برگزاری تعریف نشده است.'}</div>`}`)}</section>
  </div>

  `;
}

function statCard(ico, num, label, tone = '') {
  return `<div class="card tight stat">
    <div class="ico">${ico}</div>
    <div><div class="num" style="color:${tone === 'red' ? 'var(--red)' : tone === 'green' ? 'var(--green)' : tone === 'amber' ? 'var(--amber)' : 'inherit'}">${num}</div><div class="lbl">${esc(label)}</div></div>
  </div>`;
}

/* ══════════════ خانهٔ دبیر ══════════════ */
function teacherScheduleFor(day) {
  const active = typeof schedWorkDays === 'function' ? schedWorkDays() : [0, 1, 2, 3, 4, 5];
  if (!active.includes(Number(day))) return [];
  return list('schedule').filter(s => Number(s.teacher_id) === Number(S.user.id) && Number(s.weekday) === Number(day));
}
function currentBell() {
  const bells = sortBy(pageBellRows().filter(b => String(b.type || 'lesson') === 'lesson'), 'order');
  const m = nowMin();
  return bells.find(b => m >= toMin(b.start) && m <= toMin(b.end)) || null;
}
function nextBell() {
  const bells = sortBy(pageBellRows().filter(b => String(b.type || 'lesson') === 'lesson'), 'order');
  const m = nowMin();
  return bells.find(b => toMin(b.start) > m) || null;
}
function attendanceFor(classId, date) {
  return list('attendance').filter(a => Number(a.class_id) === Number(classId) && a.date === date);
}

function teacherHome() {
  const day = weekdayIndex();
  const rows = teacherScheduleFor(day);
  const bells = new Map(pageBellRows().map(b => [Number(b.order), b]));
  const cur = currentBell();
  const nxt = nextBell();
  const today = todayISO();

  const slotCard = (s, highlight) => {
    const b = bells.get(Number(s.bell_order)) || {};
    const cls = byId('classes', s.class_id) || {};
    const subj = byId('subjects', s.subject_id) || {};
    const done = attendanceFor(s.class_id, today).length > 0;
    return `<div class="item" style="${highlight ? 'border-color:var(--primary);background:var(--soft)' : ''}">
      <div style="width:64px;text-align:center">
        <div style="font-weight:800">${esc((clock24(b.start) || b.start) || '')}</div>
        <div class="small muted">${esc((clock24(b.end) || b.end) || '')}</div>
      </div>
      <div class="grow">
        <div class="t">${esc(cls.name || '—')}</div>
        <div class="s">${esc(subj.name || '—')} ${highlight ? '· زنگ جاری' : ''}</div>
      </div>
      ${done ? badge('ثبت شده', 'green') : badge('ثبت نشده', 'red')}
      <a class="btn sm primary" href="#/attendance/${s.class_id}/${s.bell_order}">ثبت</a>
    </div>`;
  };

  return `
  ${pageHead('امروز من', J_DAYS[day] + '، ' + jdate(today), `<button class="btn sm" data-act="sync">🔄</button>`)}
  ${cur ? card(`<div class="row between"><div><div class="small muted">زنگ جاری</div><b style="font-size:17px">${esc(clock24(cur.start) || cur.start)} – ${esc(clock24(cur.end) || cur.end)}</b></div>
      <div class="badge purple">${esc(cur.label || '')}</div></div>`) :
    card(`<div class="row between"><div><div class="small muted">زنگ جاری</div><b>${nxt ? 'زنگ بعدی: ' + esc(clock24(nxt.start) || nxt.start) : 'زنگ درسی در جریان نیست'}</b></div></div>`)}
  ${card(`<div class="row between" style="margin-bottom:8px"><b>برنامهٔ امروز</b><span class="small muted">${fa(rows.length)} زنگ</span></div>
    ${rows.length ? `<div class="list">${rows.map(s => slotCard(s, cur && Number(s.bell_order) === Number(cur.order))).join('')}</div>` : '<div class="muted small">امروز کلاسی در برنامه ندارید.</div>'}`)}
  ${card(`<div class="row"><a class="btn grow" href="#/grades">📝 ثبت نمره</a><a class="btn grow" href="#/students">👥 دانش‌آموزان</a><a class="btn grow" href="#/announcements">📢 اطلاعیهٔ کلاس</a></div>`)}
  ${homeworkCard(myTeachClassIds(), { canAdd: true })}`;
}

/* ══════════════ حضور و غیاب ══════════════ */
const ATT_LABEL = { present: 'حاضر', absent: 'غایب', late: 'تأخیر', early_exit: 'خروج', excused: 'موجه' };

PAGES.attendance = (params) => {
  const clsId = Number(params[0] || 0);
  const bell = params[1] || '';
  const date = todayISO();
  if (!clsId) {
    const mine = new Set(list('schedule').filter(x => Number(x.teacher_id) === Number(S.user.id)).map(x => Number(x.class_id)));
    const classes = sortBy(list('classes').filter(c => S.role !== 'teacher' || mine.has(Number(c.id))), 'name');
    return pageHead('حضور و غیاب', 'کلاس را انتخاب کنید') + card(classes.length
      ? `<div class="list">${classes.map(c => {
          const n = classRosterCount(c.id);
          const done = attendanceFor(c.id, date).length;
          return `<a class="item" href="#/attendance/${c.id}">
            <div class="grow"><div class="t">${esc(c.name)}</div><div class="s">${fa(n)} دانش‌آموز · ${fa(c.grade || '')}</div></div>
            ${badge(done ? 'ثبت‌شده' : 'ثبت‌نشده', done ? 'green' : 'amber')}</a>`;
        }).join('')}</div>`
      : empty('کلاسی به شما تخصیص نیافته است.'));
  }

  const roster = classRoster(clsId);
  const existing = new Map(attendanceFor(clsId, date).map(a => [Number(a.student_id), a]));
  const cls = byId('classes', clsId) || {};
  const draft = S.attDraft && S.attDraft.key === clsId + ':' + date ? S.attDraft : (S.attDraft = { key: clsId + ':' + date, map: new Map() });
  /* ردیف ۱۹۷: مرخصی تأییدشدهٔ امروز — برچسب «مرخصی» و پیش‌فرض «موجه» برای تمام‌روز */
  const leaveOf = (sid) => leaveApprovedOn(sid, date);
  const statusOf = (sid) => {
    if (draft.map.has(sid)) return draft.map.get(sid);
    const e = existing.get(sid);
    return e ? e.status : attDefaultStatus(sid, date);
  };
  const counts = { present: 0, absent: 0, late: 0, early_exit: 0 };
  roster.forEach(s => { const v = statusOf(s.id); if (counts[v] != null) counts[v]++; });

  if (!roster.length) return pageHead('حضور و غیاب', cls.name || '') + empty('دانش‌آموزی برای این کلاس ثبت نشده است.');
  /* ردیف ۱۹۷ Q10: روز تعطیل ⇒ حضوری ثبت نمی‌شود؛ غیرحضوری ⇒ فقط «حاضر» (کلاس مجازی) */
  const off = dayOffOf(date);
  if (off && off.kind === 'closed') return pageHead('حضور و غیاب', cls.name || '') + dayOffBanner(date, 'att');

  /* ردیف ۱۸۰ — طرح ۲: سر صفحه با برگشت، تراشهٔ کلاس‌ها، سه کارت خلاصه، «همه حاضرند؟» با
     «همه حاضر ✓» بنفش، ردیف هر دانش‌آموز (آواتار، نام، «ردیف n»، گروه دکمه‌های خط‌دار)،
     دکمهٔ مشکی تمام‌عرض «ثبت حضور · n نفر». کلاس‌ها و data-act ها همان قبلی است. */
  const mineCls = S.role === 'teacher'
    ? sortBy(list('classes').filter(c => list('schedule').some(x => Number(x.teacher_id) === Number(S.user.id) && Number(x.class_id) === Number(c.id))), 'name')
    : [];
  return `<div class="d2-top att-top"><div class="hello"><h1>حضور و غیاب</h1><p>${esc(cls.name || '')} · ${esc(fa(jdate(date)))}</p></div>
    <a class="icon-b" href="#/home" title="بازگشت" aria-label="بازگشت">${d2Ico('back')}</a></div>
  ${off ? dayOffBanner(date, 'att') : ''}
  ${mineCls.length > 1 ? `<div class="kid-chips">${[...mineCls].sort((a, b) => (Number(b.id) === clsId) - (Number(a.id) === clsId)).map(c => `<a class="kid-chip sq${Number(c.id) === clsId ? ' on' : ''}" href="#/attendance/${c.id}">${esc(c.name)}</a>`).join('')}</div>` : ''}
  <div class="att-sum">
    <div><b class="c-ok">${fa(counts.present)}</b><span>حاضر</span></div>
    <div><b class="c-warn">${fa(counts.late)}</b><span>تأخیر</span></div>
    <div><b class="c-bad">${fa(counts.absent)}</b><span>غایب</span></div>
  </div>
  <div class="att-allrow"><span class="small muted">همه حاضرند؟</span>
    <button class="lnk-b muted" data-act="att-all" data-status="absent">همه غایب</button>
    <button class="lnk-b" data-act="att-all" data-status="present">همه حاضر ${d2Ico('check', 15)}</button></div>
  <div id="att-list" class="att-d2">${roster.map((s, i) => {
      const v = statusOf(s.id);
      return `<div class="att-row" data-sid="${s.id}">
        <span class="avatar">${esc(String(s.name || '؟').trim().charAt(0))}</span>
        <div class="att-name"><b>${esc(s.name)}</b><small>ردیف ${fa(i + 1)}</small>${leaveOf(s.id) ? `<small class="att-leave" style="color:#b45309;font-weight:700">${esc(leaveTagFa(leaveOf(s.id)))}</small>` : ''}</div>
        <div class="att-btns">
          <button class="att-btn ${v === 'present' ? 'on-p' : ''}" data-act="att-set" data-s="present">حاضر</button>
          <button class="att-btn ${v === 'late' ? 'on-l' : ''}" data-act="att-set" data-s="late">تأخیر</button>
          <button class="att-btn ${v === 'absent' ? 'on-a' : ''}" data-act="att-set" data-s="absent">غایب</button>
          <button class="att-btn ${v === 'early_exit' ? 'on-e' : ''}" data-act="att-set" data-s="early_exit">خروج</button>
          ${leaveOf(s.id) || v === 'excused' ? `<button class="att-btn ${v === 'excused' ? 'on-p' : ''}" data-act="att-set" data-s="excused">موجه</button>` : ''}
        </div>
      </div>`;
    }).join('')}</div>
  <button class="btn primary block att-save" data-act="att-save" data-class="${clsId}" data-bell="${esc(bell)}">${d2Ico('check', 18)} ثبت حضور · ${fa(roster.length)} نفر</button>`;
};

/* ══════════════ نمرات ══════════════ */
/* ردیف ۱۹۷ Q08/Q09 — سه شیوهٔ ارزشیابی (همتای server/grade-scheme.js و Dart grade_scheme.dart):
   عددی ۰–۲۰ با نوبت؛ پودمانی برای دروس شایستگی هنرستان (۵ پودمان، شایستگی ۱/۲/۳ × ۵ + مستمر
   ۰–۵، قبولی ۱۲، وگرنه «ناتمام»)؛ توصیفی برای ابتدایی (خیلی خوب / خوب / قابل قبول / نیاز به تلاش بیشتر). */
const DESC_LEVELS = ['خیلی خوب', 'خوب', 'قابل قبول', 'نیاز به تلاش بیشتر'];
const COMPETENCY_FA = { 1: 'عدم احراز شایستگی', 2: 'احراز شایستگی', 3: 'بالاتر از حد انتظار' };
const MODULE_TERMS = ['پودمان ۱', 'پودمان ۲', 'پودمان ۳', 'پودمان ۴', 'پودمان ۵'];
const NUMERIC_TERMS = ['نوبت اول', 'نوبت دوم', 'پایانی', 'شهریور'];
/* ردیف ۱۹۷ (Q13 / F40، F39) — همتای server/grade-scheme.js: «غ» غیبت غیرموجه در امتحان = صفر،
   «م» غیبت موجه (بی‌نمره تا امتحان دوباره)؛ exam: national = امتحان نهایی کشوری (فقط مدیر، فقط
   «پایانی»)؛ پایانی زیر ۱۰ = تجدیدی ⇒ «شهریور»؛ شهریور جای پایانی را می‌گیرد. */
const FINAL_TERM = 'پایانی';
const RETAKE_TERM = 'شهریور';
const PASS_MARK = 10;
function courseOutcome(finalScore, retakeScore) {
  const f = finalScore == null || finalScore === '' ? null : Number(finalScore);
  const r = retakeScore == null || retakeScore === '' ? null : Number(retakeScore);
  if (f == null || !isFinite(f)) return { status: 'pending', score: null };
  if (f >= PASS_MARK) return { status: 'pass', score: f };
  if (r == null || !isFinite(r)) return { status: 'retake', score: f };
  return r >= PASS_MARK ? { status: 'pass_retake', score: r } : { status: 'failed', score: r };
}
/* نمرهٔ پایانیِ یک درس (نهایی کشوری بر داخلی مقدم است) و شهریور، از ردیف‌های همان درس */
function courseFinalOf(gs) {
  const num = (g) => (g && g.score != null && String(g.score) !== '' ? Number(g.score) : null);
  const finals = gs.filter(g => String(g.term) === FINAL_TERM && g.kind !== 'descriptive' && g.kind !== 'module');
  const nat = finals.find(g => g.exam === 'national');
  const fin = nat || finals.find(g => g.absent !== 'excused') || null;
  const ret = gs.find(g => String(g.term) === RETAKE_TERM && num(g) != null) || null;
  return { final: num(fin), national: nat ? num(nat) : null, retake: ret ? num(ret) : null, outcome: courseOutcome(num(fin), ret ? num(ret) : null) };
}
const OUTCOME_FA = { retake: 'تجدیدی', pass_retake: 'قبول در شهریور', failed: 'مردود' };
/* دانش‌آموز×درس‌های تجدیدی (پایانی زیر ۱۰ و هنوز بی‌شهریور) — برای «شهریور» و کارت مدیر */
function retakeRows(classId, subjectId) {
  const by = new Map();
  for (const g of list('grades')) {
    if (classId != null && Number(g.class_id) !== Number(classId)) continue;
    if (subjectId != null && Number(g.subject_id) !== Number(subjectId)) continue;
    const k = g.student_id + ':' + g.subject_id;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(g);
  }
  const out = [];
  by.forEach((gs, k) => {
    const c = courseFinalOf(gs);
    if (c.outcome.status === 'retake' || c.outcome.status === 'pass_retake' || c.outcome.status === 'failed') {
      const [sid, sub] = k.split(':').map(Number);
      out.push({ student_id: sid, subject_id: sub, class_id: Number(gs[0].class_id), final: c.final, retake: c.retake, status: c.outcome.status });
    }
  });
  return out;
}
function gradeSchemeOf(subject) {
  const school = byId('schools', 1) || {};
  const lv = String(school.level || '');
  if (/ابتدا|دبستان/.test(lv)) return 'descriptive';
  if (subject && subject.modular === true) return 'modular';
  if (subject && subject.modular === false) return 'numeric';
  if (['vocational', 'kardanesh'].includes(String(school.school_type || '')) && subject && subject.workshop) return 'modular';
  return 'numeric';
}
function moduleOfTerm(t) {
  const m = /^پودمان\s*([1-5])$/.exec(String(t == null ? '' : t).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0)).trim());
  return m ? Number(m[1]) : null;
}
/* نمره‌ای که در میانگین می‌آید: فقط عددی (سطح توصیفی عدد ندارد؛ پودمان با نتیجهٔ درس) */
function avgScoreOf(g) {
  if (!g || g.kind === 'descriptive' || g.kind === 'module') return null;
  if (g.score == null || String(g.score).trim() === '') return null;
  const n = Number(g.score);
  return isFinite(n) ? n : null;
}
/* ردیف ۱۹۷ F20/F24: میانگین یا null (نمایش «—»، نه ۰) */
function avgOfGrades(gs) {
  const v = gs.map(avgScoreOf).filter(x => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/* ══════════════ ردیف ۲۲۳ — تحلیل خودکار تحصیلی (client/insights.js) ══════════════
   موتور خالص روی نمره‌های تأییدشده و حضور؛ همتای Dart در packages/payesh_sync،
   بردار مشترک docs/cloud/contracts/insights-vectors.json (tests/insights-223.js).
   هیچ توصیه‌ای فراتر از همین داده‌ها تولید نمی‌شود؛ نقش‌محور است. */
function insightsInput() {
  return { grades: list('grades'), attendance: list('attendance'), subjects: list('subjects') };
}
function insightsAllMap() {
  const I = typeof PayeshInsights !== 'undefined' ? PayeshInsights : null;
  if (!I) return {};
  /* یک بار برای کل مدرسه تحلیل می‌کنیم (O(n))؛ صفحات per-student همین Map را می‌خوانند */
  try {
    const rep = I.analyzeAll(insightsInput());
    const map = {};
    for (const s of rep.students) map[Number(s.student_id)] = s;
    return map;
  } catch (e) { return {}; }
}
function insightsPresetReason(r) {
  const bits = [];
  if (r.weak.length) bits.push('ضعف درسی: ' + r.weak.map(w => w.name + ' (میانگین ' + w.avg + ')').join('، '));
  if (r.declining.length) bits.push('روند نزولی در: ' + r.declining.map(d => d.name).join('، '));
  if (r.high_absence) bits.push('غیبت بالا (' + Math.round(r.attendance.pct * 100) + '٪ از ' + fa(r.attendance.sessions) + ' جلسه)');
  return 'تحلیل خودکار: ' + (bits.join('؛ ') || 'نیازمند رسیدگی');
}
function insightsCard(studentId) {
  const r = insightsAllMap()[Number(studentId)];
  const noData = !r || (r.grade_count === 0 && r.attendance.sessions === 0);
  let inner;
  if (noData) {
    inner = '<div class="small muted">هنوز نمره یا حضوری ثبت نشده تا تحلیلی انجام شود.</div>';
  } else if (!r.needs_attention) {
    inner = '<div class="small" style="color:#166534">✓ سیگنالی از ضعف درسی، روند نزولی یا غیبت بالا دیده نمی‌شود.</div>';
  } else {
    inner = r.reasons.map(t => `<div class="small" style="margin-top:4px">• ${esc(t)}</div>`).join('');
  }
  let action = '';
  if (r && r.needs_attention) {
    if (S.role === 'manager' || S.role === 'teacher') { /* authz: cref-add فقط مدیر/دبیر */
      action = `<button class="btn sm primary" data-act="cref-add" data-id="${Number(studentId)}" data-reason="${esc(insightsPresetReason(r))}" style="margin-top:8px">📨 ارجاع به مشاور (با همین علت)</button>`;
    } else {
      action = `<a class="btn sm ghost" href="#/pmsgs" style="margin-top:8px">💬 هماهنگی با مدرسه</a>`;
    }
  }
  return card(`<b>📈 تحلیل خودکار تحصیلی</b>
    ${inner}
    ${action}
    <div class="small muted" style="margin-top:6px">بر پایهٔ نمره‌های تأییدشده و حضورِ ثبت‌شدهٔ همین مدرسه است — هیچ توصیهٔ فراتر از این داده‌ها نیست.</div>`, 'tight');
}
function gradeValueText(g) {
  if (g && g.kind === 'descriptive') return g.level || '—';
  if (g && g.absent === 'unexcused') return 'غ (۰)';
  if (g && g.absent === 'excused') return 'موجه';
  return g && g.score != null && String(g.score) !== '' ? fa(g.score) : '—';
}
/* نتیجهٔ درس پودمانی یک دانش‌آموز از ۵ پودمان */
function moduleResultOf(classId, subjectId, sid) {
  const scores = [null, null, null, null, null];
  list('grades').filter(g => Number(g.class_id) === Number(classId) && Number(g.subject_id) === Number(subjectId) && Number(g.student_id) === Number(sid))
    .forEach(g => { const k = moduleOfTerm(g.term); if (k && g.score != null) scores[k - 1] = Number(g.score); });
  const failed = [], missing = [];
  scores.forEach((x, i) => { if (x == null) missing.push(i + 1); else if (x < 12) failed.push(i + 1); });
  const passed = !failed.length && !missing.length;
  const average = passed ? Math.round(scores.reduce((a, b) => a + b, 0) / 5 * 100) / 100 : null;
  const label = passed ? 'قبول — ' + fa(average).replace('.', '٫')
    : failed.length ? 'ناتمام (' + failed.map(k => 'پودمان ' + fa(k)).join('، ') + ')'
    : 'در حال ارزشیابی (' + fa(5 - missing.length) + ' از ۵ پودمان)';
  return { scores, failed, missing, passed, average, label };
}
/* ردیف ۱۹۷ (Q13 / F39): «تجدیدی‌های شهریور» برای مدیر — همهٔ مدرسه */
function retakeCard() {
  const rows = retakeRows(null, null);
  if (!rows.length) return '';
  const waiting = rows.filter(r => r.status === 'retake').length;
  return card(`<div class="row between"><b>تجدیدی‌ها (امتحان شهریور)</b>${badge(fa(waiting) + ' منتظر شهریور', waiting ? 'amber' : 'green')}</div>
    <div class="table-wrap" data-retake style="margin-top:8px"><table><thead><tr><th>دانش‌آموز</th><th>درس</th><th>پایانی</th><th>شهریور</th><th>نتیجه</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td>${esc((byId('users', r.student_id) || {}).name || '—')}</td><td>${esc((byId('subjects', r.subject_id) || {}).name || '—')}</td>
      <td>${r.final == null ? '—' : fa(r.final)}</td><td>${r.retake == null ? '—' : fa(r.retake)}</td><td>${esc(OUTCOME_FA[r.status] || '')}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="small muted" style="margin-top:6px">نمرهٔ شهریور را در «ثبت نمره» با نوبت «شهریور» وارد کنید.</div>`);
}
PAGES.grades = (params) => {
  if (S.role === 'teacher' || S.role === 'manager') {
    const classes = sortBy(S.role === 'manager' ? list('classes') :
      list('classes').filter(c => teacherScheduleFor(0).concat(teacherScheduleFor(1), teacherScheduleFor(2), teacherScheduleFor(3), teacherScheduleFor(4)).some(s => Number(s.class_id) === Number(c.id))), 'name');
    if (!classes.length) return pageHead('ثبت نمره') + empty('کلاسی به شما تخصیص نیافته است.');
    const sel = S.gradeSel || (S.gradeSel = { class: classes[0].id, subject: '', term: 'نوبت اول' });
    const subjects = sortBy(list('subjects'), 'name');
    if (!sel.subject) {
      const sc = list('schedule').find(s => Number(s.class_id) === Number(sel.class));
      sel.subject = sc ? sc.subject_id : (subjects[0] && subjects[0].id);
    }
    /* ردیف ۱۹۷ Q08: درس پودمانی با «پودمان ۱ تا ۵»، درس دیگر با نوبت */
    const scheme = gradeSchemeOf(byId('subjects', sel.subject) || {});
    const terms = scheme === 'modular' ? MODULE_TERMS : NUMERIC_TERMS;
    if (!terms.includes(sel.term)) sel.term = terms[0];
    const retakeOnly = scheme === 'numeric' && sel.term === RETAKE_TERM;
    const retakeIds = retakeOnly ? new Set(retakeRows(sel.class, sel.subject).map(r => Number(r.student_id))) : null;
    /* ردیف ۲۱۲: دانش‌آموز گروه «پایه + رشته» (بی‌کلاس) هم در برگهٔ نمرهٔ گروهش هست —
       همان قاعدهٔ واحد `classRoster` همهٔ صفحه‌ها (هم‌قاعده با `classMember` اپ بومی). */
    const roster = classRoster(sel.class).filter(u => !retakeIds || retakeIds.has(Number(u.id)));
    const subject = byId('subjects', sel.subject) || {};
    const existing = new Map(list('grades')
      .filter(g => Number(g.class_id) === Number(sel.class) && Number(g.subject_id) === Number(sel.subject) && String(g.term) === String(sel.term))
      .map(g => [Number(g.student_id), g]));
    const draft = (S.gradeDraft && S.gradeDraft.key === sel.class + ':' + sel.subject + ':' + sel.term)
      ? S.gradeDraft : (S.gradeDraft = { key: sel.class + ':' + sel.subject + ':' + sel.term, map: new Map() });
    const valOf = (sid) => {
      if (draft.map.has(sid)) return draft.map.get(sid);
      const e = existing.get(sid);
      if (!e) return '';
      if (scheme === 'descriptive') return e.level || '';
      if (scheme === 'modular') return e.competency != null ? e.competency : '';
      if (e.absent === 'unexcused') return 'غ';
      if (e.absent === 'excused') return 'م';
      return e.practical_score != null ? e.practical_score : e.score;
    };
    const isWorkshop = !!subject.workshop;
    const stateBadge = (e) => e && e.exam === 'national' ? badge('نهایی کشوری', 'purple')
      : e ? badge(e.status === 'approved' ? 'تأییدشده' : 'در انتظار', e.status === 'approved' ? 'green' : 'amber') : badge('جدید', '');
    const scale = scheme === 'modular' ? 'ارزشیابی پودمانی — شایستگی (۱ تا ۳) × ۵ + مستمر (۰ تا ۵)، قبولی هر پودمان ۱۲'
      : scheme === 'descriptive' ? 'ارزشیابی کیفی‌ـ‌توصیفی (ابتدایی)'
      : (isWorkshop ? 'درس کارگاهی — نمرهٔ عملی' : 'نمره از ۲۰') + ' · غیبت غیرموجه در امتحان: «غ» (نمرهٔ صفر) · غیبت موجه: «م»';
    const national = scheme === 'numeric' && sel.term === FINAL_TERM;
    const natChecked = national && [...existing.values()].some(g => g.exam === 'national');
    const sheet = scheme === 'modular'
      ? `<div class="table-wrap"><table data-grade-modular><thead><tr><th>دانش‌آموز</th><th style="width:170px">شایستگی</th><th style="width:90px">مستمر (۰–۵)</th><th>نمرهٔ پودمان</th><th>نتیجهٔ درس</th><th style="width:90px">وضعیت</th></tr></thead><tbody>
        ${roster.map(s => {
          const e = existing.get(s.id);
          const c = valOf(s.id);
          const m = e && e.continuous != null ? e.continuous : '';
          const r = moduleResultOf(sel.class, sel.subject, s.id);
          return `<tr><td>${esc(s.name)}</td>
            <td><select class="input" style="padding:.3rem" data-grade="${s.id}"><option value="">—</option>${[1, 2, 3].map(k => `<option value="${k}" ${String(c) === String(k) ? 'selected' : ''}>${fa(k)} — ${COMPETENCY_FA[k]}</option>`).join('')}</select></td>
            <td><input class="input ltr" style="padding:.3rem" inputmode="decimal" data-grade-cont="${s.id}" value="${esc(m)}" placeholder="—"></td>
            <td class="small">${e && e.score != null ? fa(e.score) + (Number(e.score) < 12 ? ' (زیر ۱۲)' : '') : '—'}</td>
            <td class="small"><b style="color:${r.passed ? 'var(--green,#15803d)' : r.failed.length ? 'var(--red,#b91c1c)' : 'inherit'}">${esc(r.label)}</b></td>
            <td>${stateBadge(e)}</td></tr>`;
        }).join('')}
      </tbody></table></div>`
      : `<table><thead><tr><th>دانش‌آموز</th><th style="width:${scheme === 'descriptive' ? 190 : 110}px">${scheme === 'descriptive' ? 'ارزشیابی' : 'نمره'}</th><th style="width:90px">وضعیت</th></tr></thead><tbody>
        ${roster.map(s => {
          const e = existing.get(s.id);
          const field = scheme === 'descriptive'
            ? `<select class="input" style="padding:.3rem" data-grade="${s.id}"><option value="">—</option>${DESC_LEVELS.map(l => `<option ${valOf(s.id) === l ? 'selected' : ''}>${l}</option>`).join('')}</select>`
            : `<input class="input ltr" style="padding:.3rem" data-grade="${s.id}" value="${esc(valOf(s.id))}" placeholder="—" aria-label="نمرهٔ ${esc(s.name)}"${e && e.exam === 'national' && S.role !== 'manager' ? ' disabled title="نمرهٔ امتحان نهایی کشوری فقط با مدیر است"' : ''}>`;
          return `<tr><td>${esc(s.name)}</td>
            <td>${field}</td>
            <td>${stateBadge(e)}</td></tr>`;
        }).join('')}
      </tbody></table>`;

    return `${pageHead('ثبت نمره', subject.name || 'یک درس را انتخاب کنید')}
    <div class="card tight">
      <div class="row grade-pick">
        <label class="field grow" style="margin:0"><span>پایه / رشته</span>
          <select class="input" id="g-class">${classes.map(c => `<option value="${c.id}" ${Number(c.id) === Number(sel.class) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label class="field grow" style="margin:0"><span>درس</span>
          <select class="input" id="g-subject">${subjects.map(s => `<option value="${s.id}" ${Number(s.id) === Number(sel.subject) ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
        <label class="field grow" style="margin:0"><span>${scheme === 'modular' ? 'پودمان' : 'نوبت'}</span>
          <select class="input" id="g-term">${terms.map(t => `<option ${t === sel.term ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <button class="btn sm" data-act="grade-reload" style="align-self:end">نمایش</button>
      </div>
    </div>
    ${card(`<div class="row between" style="margin-bottom:8px"><b>${esc(subject.name || '')}</b>
        <span class="small muted">${scale}</span></div>
      ${national && S.role === 'manager' ? `<label class="small" style="display:flex;gap:6px;align-items:center;margin-bottom:8px"><input type="checkbox" id="g-national" ${natChecked ? 'checked' : ''}> نمرهٔ <b>امتحان نهایی کشوری</b> است (از کارنامهٔ رسمی؛ جدا از نمرهٔ داخلی و فقط با مدیر)</label>` : ''}
      ${retakeOnly ? '<div class="small muted" style="margin-bottom:8px">فقط دانش‌آموزانی که نمرهٔ پایانی این درس را زیر ۱۰ گرفته‌اند (تجدیدی) — نمرهٔ شهریور جای پایانی را می‌گیرد.</div>' : ''}
      ${roster.length ? `${sheet}
      <button class="btn primary block" style="margin-top:12px" data-act="grade-save">${scheme === 'descriptive' ? 'ثبت ارزشیابی' : 'ثبت نمرات'}</button>` :
        `<div class="muted small">${retakeOnly ? 'در این درس دانش‌آموز تجدیدی نیست.' : 'دانش‌آموزی در این کلاس نیست.'}</div>`}
    `)}
    ${S.role === 'manager' ? retakeCard() : ''}`;
  }
  return pageHead('نمرات') + empty('دسترسی ندارید.');
};

/* ══════════════ دانش‌آموزان دبیر ══════════════ */
PAGES.students = () => {
  const insMap = insightsAllMap();
  const myClasses = new Set(list('schedule').filter(s => Number(s.teacher_id) === Number(S.user.id)).map(s => Number(s.class_id)));
  /* ردیف ۱۸۷: همهٔ دانش‌آموزان فقط برای مدیر/معاون (سرور هم همین را می‌دهد) */
  const all = S.role === 'manager';
  /* ردیف ۲۱۲: دبیر دانش‌آموزان گروه‌های پایه+رشتهٔ خودش را هم می‌بیند (کلاس‌محور
     `class_id` داشت؛ رشته‌محور ندارد و فهرستش خالی می‌ماند). */
  const myField = u => [...myClasses].some(id => placeMemberOfClass(byId('classes', id), u));
  const students = sortBy(list('users').filter(u => rosterStudent(u) && (all || myClasses.has(Number(u.class_id)) || myField(u))), 'name');
  const q = (S.q || '').trim();
  const rows = students.filter(s => !q || String(s.name).includes(q));
  return `${pageHead(all ? 'دانش‌آموزان مدرسه' : 'دانش‌آموزان من', fa(students.length) + ' نفر', '')}
  <div class="card tight"><input class="input" id="q-search" data-focus-key="q-search" data-search="q" placeholder="جستجو…" value="${esc(q)}"></div>
  ${rows.length ? card(`<div class="list">${rows.map(s => {
    const cls = byId('classes', s.class_id) || {};
    const g = list('grades').filter(x => Number(x.student_id) === Number(s.id));
    const avg = avgOfGrades(g); /* ردیف ۱۹۷ F24: بی‌نمره ⇒ «—» */
    return `<div class="item"><div class="grow"><div class="t">${esc(s.name)}</div><div class="s">${esc(cls.name || '')}</div></div>
      <span class="badge">معدل ${avg == null ? '—' : fa(avg.toFixed(1))}</span>
      ${(insMap[Number(s.id)] || {}).needs_attention ? '<span class="badge red">⚠️ نیازمند رسیدگی</span>' : ''}
      ${S.role === 'teacher' ? `<button class="btn sm ghost" data-act="disc-add" data-id="${s.id}">انضباط</button>
      <button class="btn sm ghost" data-act="cref-add" data-id="${s.id}">ارجاع به مشاور</button>` : ''}</div>`;
  }).join('')}</div>`) : (students.length ? empty('دانش‌آموزی یافت نشد.')
    /* ردیف ۱۹۷ (F19): «۰ نفر» بی‌توضیح نماند */
    : empty(all ? 'دانش‌آموزی ثبت نشده.' : 'هنوز در برنامهٔ هفتگی زنگی به نام شما ثبت نشده است؛ دانش‌آموزانِ کلاس‌هایی که درس می‌دهید پس از ثبت برنامه اینجا می‌آیند. از مدیر بخواهید برنامهٔ شما را ثبت کند.'))}`;
};

/* ══════════════ مدیر: کاربران ══════════════ */
/* ردیف ۲۰۳: «نام» و «نام خانوادگی» جدا — name همهٔ نام را دارد؛ نام خانوادگیِ ثبت‌شده از
   انتهای آن بریده می‌شود، وگرنه پیش از آخرین کلمه (دو کلمه اگر آخری «زاده/نژاد/پور…» باشد). */
function splitName(u) {
  const norm = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  const n = norm(u && u.name), l = norm(u && u.last_name), f = norm(u && u.first_name);
  const words = n ? n.split(' ') : [];
  const key = v => (typeof impNorm === 'function' ? impNorm(v) : v);
  if (l) {
    if (!n) return { first: f, last: l };
    const lw = l.split(' ').length;
    if (words.length > lw && key(words.slice(words.length - lw).join(' ')) === key(l)) {
      return { first: words.slice(0, words.length - lw).join(' '), last: l };
    }
    if (key(n) === key(l)) return { first: f, last: l };
    return { first: n, last: l };
  }
  if (words.length < 2) return { first: n, last: '' };
  const tails = ['زاده', 'نژاد', 'پور', 'فر', 'راد', 'نیا', 'وند', 'منش', 'کیا', 'دوست', 'فرد', 'مقدم', 'لو', 'زاد', 'آبادی', 'اصل', 'خواه', 'پناه', 'تبار'];
  let cut = words.length - 1;
  if (words.length >= 3 && tails.indexOf(key(words[words.length - 1])) > -1) cut--;
  return { first: words.slice(0, cut).join(' '), last: words.slice(cut).join(' ') };
}
/* نام کامل — اگر «نام» خودش نام خانوادگی را داشته باشد، دوباره تکرار نمی‌شود
   (باگ: «آرسام سعیدی سعیدی»). */
function fullName(u) {
  const n = String((u && u.name) || '').replace(/\s+/g, ' ').trim();
  const l = String((u && u.last_name) || '').replace(/\s+/g, ' ').trim();
  if (!l) return n;
  if (!n) return l;
  const nn = impNorm(n), ll = impNorm(l);
  if (nn === ll) return n;
  if (nn.endsWith(' ' + ll)) return n;
  if (nn.split(' ').indexOf(ll) > -1) return n;
  return n + ' ' + l;
}

PAGES.users = () => {
  if (S.role !== 'manager') return pageHead('کاربران') + empty('دسترسی ندارید.');
  const q = (S.q || '').trim();
  const role = S.roleFilter || '';
  let users = list('users');
  if (role) users = users.filter(u => u.role === role);
  /* ردیف ۱۸۵: دانش‌آموزان بر اساس پایه و رشته جدا می‌شوند ('-' = بدون پایه/رشته) */
  const gradeOf = u => String((byId('classes', u.class_id) || {}).grade || u.grade || '').trim();
  const branchOf = u => String((byId('classes', u.class_id) || {}).branch || u.field || u.branch || '').trim();
  const gf = role === 'student' ? String(S.gradeFilter || '') : '';
  const bf = role === 'student' ? String(S.branchFilter || '') : '';
  /* ردیف ۲۰۴: همان قاعدهٔ صفحهٔ پایه و رشته — «پایه دهم»، «۱۰» و «دهم» یک گزینه‌اند و هر سه را می‌گیرند */
  const hit = (v, want, key) => !want || (want === '-' ? !v : key(v) === key(want));
  if (gf || bf) users = users.filter(u => hit(gradeOf(u), gf, gradeKey) && hit(branchOf(u), bf, defKey));
  const studentsAll = list('users').filter(u => rosterStudent(u));
  const optsOf = (kind, of) => {
    const key = kind === 'grade' ? gradeKey : defKey;
    const m = new Map();
    for (const v of [...lookupList(kind).map(l => String(l.name || '').trim()), ...studentsAll.map(of)]) {
      if (v && key(v) && !m.has(key(v))) m.set(key(v), v);
    }
    const lvl = v => (kind === 'grade' && typeof impGradeLevel === 'function' ? impGradeLevel(v) : 0);
    return [...m.values()].sort((a, b) => (lvl(a) - lvl(b)) || a.localeCompare(b, 'fa'));
  };
  const filterSel = (id, key, all, none, opts, cur) => `<select class="input" id="${id}" data-set="${key}">
      <option value="">${all}</option>${opts.map(o => `<option value="${esc(o)}" ${cur === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
      <option value="-" ${cur === '-' ? 'selected' : ''}>${none}</option></select>`;
  if (q) users = users.filter(u => String(u.name).includes(q) || String(u.phone || '').includes(q) || String(u.national_id || '').includes(q));
  users = sortBy(users, 'name').slice(0, 300);

  const picked = S.picked instanceof Set ? S.picked : new Set();
  const pickedVisible = users.filter(u => picked.has(Number(u.id)));
  const allPicked = users.length > 0 && pickedVisible.length === users.length;

  const openIssues = importIssueRows();
  const fuCount = followupCount();

  return `${pageHead('کاربران', fa(list('users').length) + ' کاربر',
    `<button class="btn sm" data-act="import-open">📥 ورود دسته‌ای (اکسل/CSV)</button>
     <button class="btn sm primary" data-act="user-add">+ کاربر جدید</button>`)}

  ${fuCount ? `<div class="card tight" style="border-color:#fcd34d;background:#fffbeb">
    <div class="row between" style="gap:8px;flex-wrap:wrap">
      <div><b>🕒 ${fa(fuCount)} مورد نیاز به پیگیری دارد</b>
        <div class="small muted" style="margin-top:4px">${fa(openIssues.length)} ردیف از ورود دسته‌ای + ${fa(fuCount - openIssues.length)} دانش‌آموز که ${isFieldSchoolNow() ? 'پایه یا رشته‌اش' : 'کلاسش'} درست نیست (رشته یا پایه‌اش حذف شده یا پایه نداشت).</div></div>
      <span class="row" style="gap:8px;flex-wrap:wrap">
        <a class="btn sm ghost" href="#/followup">صفحهٔ پیگیری</a>
        <button class="btn sm" data-act="issues-open">مشاهده و اصلاح</button>
      </span>
    </div></div>` : ''}

  <div class="card tight wide filter-bar" id="usr-filters">
    <input class="input" id="q-search" data-focus-key="q-search" data-search="q" placeholder="جستجوی نام، شماره یا کد ملی…" value="${esc(q)}">
    <div class="pill-tabs">
      ${[['', 'همه'], ['student', 'دانش‌آموز'], ['teacher', 'دبیر'], ['parent', 'ولی'], ['manager', 'مدیر'], ['vice', 'معاون'], ['counselor', 'مشاور'], ['staff', 'کارمند'], ['office', 'اجرایی'], ['guard', 'نگهبان']].map(([v, t]) =>
        `<span class="pill ${role === v ? 'on' : ''}" data-act="role-filter" data-role="${v}">${t}</span>`).join('')}
    </div>
    ${role === 'student' ? filterSel('usr-grade-filter', 'gradeFilter', 'همهٔ پایه‌ها', 'بدون پایه', optsOf('grade', gradeOf), gf)
      + filterSel('usr-branch-filter', 'branchFilter', 'همهٔ رشته‌ها', 'بدون رشته', optsOf('branch', branchOf), bf) : ''}
  </div>

  ${picked.size ? `<div class="card tight" style="border-color:#b91c1c">
    <div class="row between">
      <b>${fa(picked.size)} کاربر انتخاب شده</b>
      <span class="row" style="gap:8px">
        <button class="btn sm ghost" data-act="pick-clear">لغو انتخاب</button>
        <button class="btn sm" style="background:#b91c1c;color:#fff" data-act="users-bulk-delete">حذف انتخاب‌شده‌ها</button>
      </span>
    </div></div>` : ''}

  ${card(`<div class="small muted" style="margin-bottom:6px">کاربری و رمز هر نفر داخل دکمهٔ <b>«کاربری»</b> است — همان‌جا می‌بینید، عوض می‌کنید یا حساب را حذف می‌کنید. نام کاربری همان <b>شمارهٔ همراه</b> است (اگر شماره نبود، <b>کد ملی</b>) و رمز اولیه <b>کد ملی</b>. این جدول را فقط مدیر می‌بیند.</div>
  <div class="table-wrap"><table><thead><tr>
    <th style="width:34px"><input type="checkbox" data-pick="all" ${allPicked ? 'checked' : ''} title="انتخاب همه"></th>
    <th>نام و نام خانوادگی</th><th>نقش</th><th>پایه</th><th>رشته</th>${S.roleFilter === 'parent' ? '<th>ولیِ چه دانش‌آموزی</th>' : ''}<th>عملیات</th></tr></thead><tbody>
    ${users.map(u => {
      /* پایه و رشته از گروه ثبت‌نام (کلاس) خوانده می‌شود؛ برای ولی، از فرزندش */
      const link = u.role === 'parent' ? list('parent_links').find(l => Number(l.parent_id) === Number(u.id)) : null;
      const kids = u.role === 'parent' ? list('parent_links').filter(l => Number(l.parent_id) === Number(u.id)).map(l => byId('users', l.student_id)).filter(Boolean) : [];
      const subject = (u.role === 'parent' && kids.length) ? kids[0] : u;
      const grp = byId('classes', subject.class_id) || {};
      const gr = String(grp.grade || subject.grade || '');
      const br = String(grp.branch || subject.field || subject.branch || '');
      return `<tr${picked.has(Number(u.id)) ? ' style="background:#fef2f2"' : ''}>
      <td><input type="checkbox" data-pick="user" value="${u.id}" ${picked.has(Number(u.id)) ? 'checked' : ''}></td>
      <td><strong>${esc(fullName(u))}</strong></td>
      <td>${u.role === 'student' ? '<span class="muted">—</span>' : badge(ROLE_FA[u.role] || u.role, u.role === 'manager' ? 'purple' : '')}</td>
      <td class="small">${gr ? esc(gr) : '<span class="muted">—</span>'}</td>
      <td class="small">${br ? esc(br) : '<span class="muted">—</span>'}</td>
      ${S.roleFilter === 'parent' ? `<td class="small">${kids.length ? kids.map(k => esc(fullName(k))).join('، ') : '<span class="muted">—</span>'}</td>` : ''}
      <td class="nowrap">
        <button class="btn sm primary" data-act="user-full" data-id="${u.id}">مشخصات کامل</button>
        <button class="btn sm" data-act="user-creds" data-id="${u.id}">کاربری</button>
        <button class="btn sm" data-act="pair-code" data-id="${u.id}">کارت پیوند</button>
        <button class="btn sm ghost" data-act="user-edit" data-id="${u.id}">ویرایش</button>
        <button class="btn sm ghost" data-act="user-delete" data-id="${u.id}" style="color:#b91c1c">حذف</button>
      </td>
    </tr>`;
    }).join('')}
  </tbody></table></div>${users.length ? '' : empty('کاربری با این مشخصات پیدا نشد.')}`, 'wide')}`;
};

/* ══════════════ پیگیری ردیف‌های ناتمامِ ورود دسته‌ای ══════════════
   هر ردیفی که ساخته نشد یا مشخصاتش ناقص بود اینجا می‌ماند: دلیلش را
   می‌بینید، با یک دکمه فرم کاربر با همان اطلاعات باز می‌شود تا کاملش
   کنید، و بعد «حل شد» می‌زنید. */
/* ردیف ۲۰۵: «در سامانه هست؟» — همان قاعدهٔ ستون «وضعیت»؛ «ثبت موقت در لیست» هم از همین می‌پرسد */
function importIssueExisting(r) {
  return list('users').find(u =>
    (r.national_id && String(u.national_id || '') === String(r.national_id)) ||
    (r.phone && String(u.phone || '') === String(r.phone)) ||
    (!r.national_id && !r.phone && String(u.name || '') === String(r.name)));
}
/** ردیفی که هنوز ساخته نشده و ثبت موقت هم نشده ⇒ «ثبت موقت در لیست» دارد */
function importIssueCanTemp(r) {
  if (r.temp_user_id && byId('users', Number(r.temp_user_id))) return false;
  return !importIssueExisting(r);
}
function importIssuesTableHtml(all) {
  const picked = S.issuePicked instanceof Set ? S.issuePicked : new Set();
  const canTemp = all.filter(importIssueCanTemp);
  const allPicked = canTemp.length > 0 && canTemp.every(r => picked.has(Number(r.id)));
  const rows = all.map(r => {
    const temp = r.temp_user_id && byId('users', Number(r.temp_user_id));
    const existed = temp ? null : importIssueExisting(r);
    const can = !temp && !existed;
    return `<tr>
      <td>${can ? `<input type="checkbox" data-issue-pick="row" value="${esc(r.id)}" ${picked.has(Number(r.id)) ? 'checked' : ''} title="انتخاب برای ثبت موقت">` : ''}</td>
      <td><b>${esc(r.name || '—')}</b>
        ${r.national_id ? `<div class="small muted ltr">${esc(r.national_id)}</div>` : ''}</td>
      <td class="small ltr">${esc(r.phone || '—')}</td>
      <td class="small">${(r.reasons || []).slice(0, 4).map(x => `<div>⚠️ ${esc(x)}</div>`).join('') || '—'}</td>
      <td class="small">${temp ? badge('ثبت موقت — در فهرست', 'amber') : existed ? badge('در سامانه هست', 'green') : badge('ساخته نشده', 'red')}</td>
      <td class="nowrap">
        <button class="btn sm" data-act="issue-fix" data-id="${esc(r.id)}">${existed || temp ? 'اصلاح' : 'ساختن کاربر'}</button>
        ${can ? `<button class="btn sm" data-act="issue-temp" data-id="${esc(r.id)}" title="با همان اطلاعات درستش در فهرست کاربران و ${isFieldSchoolNow() ? 'پایه و رشته‌اش' : 'کلاسش'} ثبت می‌شود و در پیگیری می‌ماند">ثبت موقت در لیست</button>` : ''}
        <button class="btn sm ghost" data-act="issue-done" data-id="${esc(r.id)}">حل شد</button>
      </td></tr>`;
  }).join('');
  return `${canTemp.length ? `<div class="row" style="gap:8px;margin-bottom:6px;align-items:center">
      <label class="small row" style="gap:6px;align-items:center"><input type="checkbox" data-issue-pick="all" ${allPicked ? 'checked' : ''}> انتخاب همهٔ ردیف‌های ساخته‌نشده (${fa(canTemp.length)})</label>
      ${picked.size ? `<button class="btn sm primary" data-act="issues-temp">ثبت موقت ${fa(picked.size)} ردیف انتخاب‌شده</button>` : ''}
    </div>` : ''}<div class="table-wrap" style="max-height:52vh;overflow:auto"><table><thead><tr>
      <th style="width:34px"></th><th>نام</th><th>شمارهٔ همراه</th><th>دلیل</th><th>وضعیت</th><th></th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

function importIssuesHtml() {
  const all = importIssueRows();
  return `<div class="small muted" style="margin-bottom:8px;line-height:2">
      این فهرست برای ردیف‌هایی است که در ورود دسته‌ای ساخته نشدند یا مشخصاتشان کامل نبود.
      با «ساختن/اصلاح» فرم کاربر با همان اطلاعات باز می‌شود؛ بعد از ذخیره، ردیف از این فهرست برداشته می‌شود.
      «ثبت موقت در لیست» دانش‌آموز را با همان اطلاعات درستش در فهرست می‌گذارد و ردیف برای تکمیل همین‌جا می‌ماند.
    </div>
    ${all.length ? importIssuesTableHtml(all) + `<div class="row" style="margin-top:10px;gap:8px">
        <button class="btn ghost" data-act="modal-close">بستن</button>
        <button class="btn primary grow" data-act="issues-clear">همه را حل‌شده کن</button>
      </div>`
      : `<div class="center" style="padding:16px 0"><div style="font-size:32px">✅</div>
         <b>هیچ ردیفی برای پیگیری نمانده</b></div>
         <button class="btn primary block" data-act="modal-close" style="margin-top:10px">باشه</button>`}`;
}

function actImportIssues() {
  S.modalTitle = 'نیازمند پیگیری — ورود دسته‌ای';
  modal(importIssuesHtml());
}

/* ══════════════ «نیازمند پیگیری» — یک جای مشخص و همیشه در دسترس ══════
   دو دسته با هم نشان داده می‌شوند:
     ۱) ردیف‌های ورود دسته‌ای که ساخته نشدند یا مشخصاتشان کامل نبود
     ۲) دانش‌آموزانی که کلاسشان معتبر نیست — رشته/پایه‌شان حذف شده،
        در فایل نبود، یا کلاسشان پایه ندارد
   مورد دوم از خودِ داده حساب می‌شود، پس هر دانش‌آموزی که با حذف رشته
   بی‌کلاس شود بی‌درنگ همین‌جا ظاهر می‌شود.
   ═══════════════════════════════════════════════════════════════════ */
function importIssueRows() {
  return sortBy(list('import_issues').filter(r => r.status !== 'done'), 'name');
}

/** چرا این دانش‌آموز کلاس درست ندارد؟ رشتهٔ خالی برچسب نمی‌خورد. */
function followupStudentReason(u) {
  if (!u || u.role !== 'student') return '';
  if (u.followup_ack) return '';
  const c = u.class_id ? byId('classes', u.class_id) : null;
  if (!c) {
    /* رشته‌محور (پایهٔ ۱۰ به بالا): پایه و رشتهٔ خودِ دانش‌آموز کافی است (همان قاعدهٔ اپ) */
    const own = String(u.followup_reason || '').trim();
    const sg = String(u.grade || '').trim();
    const sf = String(u.field || u.branch || '').trim();
    const lvl = typeof impGradeLevel === 'function' ? impGradeLevel(sg) : 0;
    const gNames = lookupList('grade').map(l => String(l.name));
    const bNames = lookupList('branch').map(l => String(l.name));
    const key = (x) => typeof gradeKey === 'function' ? gradeKey(x) : String(x || '').trim();
    const nb = (x) => String(x || '').replace(/\s+/g, ' ').replace(/ي/g, 'ی').replace(/ك/g, 'ک').trim();
    const gradeOk = lvl >= 10 && (!gNames.length || gNames.some(g => key(g) === key(sg)));
    if (gradeOk && !own) return '';
    /* ردیف ۲۰۵: دلیلِ کهنهٔ «کلاس/پایه/رشته حذف شد» با پایه و رشتهٔ تعریف‌شده دیگر نمی‌ماند */
    if (gradeOk && sf && (!bNames.length || bNames.some(b => nb(b) === nb(sf))) && /کلاس|پایه|رشته/.test(own)) return '';
    if (own && typeof isFieldSchoolNow === 'function' && isFieldSchoolNow()) {
      return own.replace('کلاس تازه انتخاب کنید', 'پایه و رشتهٔ درست را انتخاب کنید').replace('کلاسش پاک شده بود', 'پایه و رشته‌اش پاک شده بود');
    }
    return own || 'پایه و رشته ندارد';
  }
  const gradeNames = lookupList('grade').map(l => String(l.name));
  const branchNames = lookupList('branch').map(l => String(l.name));
  const g = String(c.grade || '').trim();
  const b = String(c.branch || '').trim();
  if (!g) return u.followup_reason || 'پایه‌اش در فایل نبود';
  if (gradeNames.length && gradeNames.indexOf(g) < 0) return 'پایه‌اش تعریف نشده («' + g + '»)';
  if (b && branchNames.length && branchNames.indexOf(b) < 0) return 'رشته‌اش تعریف نشده («' + b + '»)';
  /* کلاس سالم است: دلیلِ کهنه نباید او را در فهرست نگه دارد */
  return '';
}

function followupStudents() {
  const out = [];
  for (const u of list('users')) {
    if (u.role !== 'student') continue;
    const r = followupStudentReason(u);
    if (r) out.push({ user: u, reason: r });
  }
  out.sort((a, b) => alphaCompare(a.user.name, b.user.name));
  return out;
}

function followupCount() {
  return followupStudents().length + importIssueRows().length;
}

function classOptionList(selectedId) {
  const classes = sortBy(list('classes'), 'name');
  return classes.map(c => `<option value="${c.id}" ${Number(selectedId) === Number(c.id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
}

/* ══════════════ ردیف ۲۲۴: قواعد هشدار انضباطی خودکار (فقط مدیر) ══════════════
   موتور: window.PayeshDisciplineRules (client/discipline-rules.js) — آفلاین روی دادهٔ خودِ مدرسه.
   متن داخلی فقط همین‌جا (صفحهٔ مدیر) دیده می‌شود؛ ولی/دانش‌آموز هرگز آن را نمی‌بینند —
   برای ولی فقط «پیام هشدار بیرونی» از پنل پیامک و با تأیید مدیر (data-act=disc-sms). */
function disciplineRulesConfig() {
  const D = typeof PayeshDisciplineRules !== 'undefined' ? PayeshDisciplineRules : null;
  const row = list('app_settings').find(r => r && !r.deleted && String(r.key) === 'discipline_rules');
  if (!row) return D ? Object.assign({}, D.DEFAULTS) : {};
  return D ? D.opts(row) : Object.assign({}, row);
}
function decliningNamesMap() {
  const out = {};
  const rep = insightsAllMap();
  for (const id of Object.keys(rep)) {
    const r = rep[id];
    if (r && Array.isArray(r.declining) && r.declining.length) out[id] = r.declining.map(d => String(d.name || '')).filter(Boolean);
  }
  return out;
}
function disciplineAlertAll() {
  const D = typeof PayeshDisciplineRules !== 'undefined' ? PayeshDisciplineRules : null;
  if (!D) return { students: [] };
  try {
    return D.analyzeAll({
      now: todayISO(),
      discipline: list('discipline'),
      attendance: list('attendance'),
      insights: decliningNamesMap(),
    }, disciplineRulesConfig());
  } catch (e) { return { students: [] }; }
}
/* ردیف ۲۲۴: دکمهٔ «پیام به ولی (با تأیید)» — متن بیرونیِ بی‌جزئیات را در پنل پیامک پیش‌پر می‌کند؛
   ارسال فقط با دکمهٔ «ارسال پیامک» خودِ مدیر انجام می‌شود (api/admin/sms/send). */
function actDiscSms(sid) {
  const hit = disciplineAlertAll().students.find(x => Number(x.student_id) === Number(sid) && x.level !== 'none');
  const st = byId('users', Number(sid));
  if (!st) return toast('این دانش‌آموز پیدا نشد', 'err');
  const links = list('parent_links').filter(l => Number(l.student_id) === Number(sid));
  let to = '';
  for (const l of links) {
    const p = byId('users', Number(l.parent_id));
    const ph = p && String(p.phone || '').replace(/\D/g, '');
    if (ph && /^09\d{9}$/.test(ph)) { to = ph; break; }
  }
  if (!to) return toast('شمارهٔ همراه هیچ ولی‌ای برای این دانش‌آموز ثبت نشده — از «کاربران» ثبت کنید', 'err');
  const ext = (hit && typeof PayeshDisciplineRules !== 'undefined' ? PayeshDisciplineRules.EXTERNAL_MESSAGE : 'ولیِ محترم؛ با توجه به گزارش‌های این ماهِ فرزندتان، خواهشمند است برای هماهنگی با مدرسه تماس بگیرید.');
  S.smsPrefill = { purpose: 'custom', to, student: st.name || '', message: ext };
  go('sms');
}

function disciplineAlertCard() {
  const hits = disciplineAlertAll().students.filter(s => s.level !== 'none');
  const shown = hits.slice(0, 12);
  return card(
    `<div class="row between" style="margin-bottom:8px"><b>🚨 هشدار انضباطی خودکار (پنجرهٔ ۳۰روزه)</b>
       <span class="small muted">${fa(hits.length)} نفر</span></div>` +
    (hits.length
      ? `<div class="list">${shown.map(s => {
          const u = byId('users', s.student_id) || {};
          const crit = s.level === 'critical';
          return `<div class="item"><div class="grow"><div class="t">${esc(u.name || ('دانش‌آموز ' + s.student_id))} ${badge(crit ? 'بحرانی' : 'هشدار', crit ? 'red' : 'amber')}</div>
            <div class="s">${esc(s.reasons.join(' · '))}</div></div>
            <button class="btn sm ghost" data-act="disc-sms" data-id="${s.student_id}">📨 پیام به ولی (با تأیید)</button></div>`;
        }).join('')}</div>
        ${hits.length > shown.length ? `<div class="small muted" style="margin-top:6px">و ${fa(hits.length - shown.length)} نفر دیگر…</div>` : ''}
        <div class="small muted" style="margin-top:8px;line-height:2">فقط همین‌جا دیده می‌شود. اگر لازم شد، «پیام به ولی» یک متن بیرونی جدا و بی‌جزئیات باز می‌کند که شما پیش از ارسال می‌بینیدش؛ شمارهٔ ولی از پرونده می‌آید. قواعد در «تنظیمات» قابل تغییر و خاموش است.</div>`
      : `<div class="small muted">هیچ دانش‌آموزی از آستانه‌های انضباطی رد نشده است. ✅</div>`),
    hits.length ? 'wide' : ''
  );
}

PAGES.followup = () => {
  if (S.role !== 'manager') return pageHead('نیازمند پیگیری') + empty('دسترسی ندارید.');
  const studs = followupStudents();
  const issues = importIssueRows();
  const total = studs.length + issues.length;

  const gradeNames = alphaSort(lookupList('grade').map(l => String(l.name)).filter(g => !(typeof impGradeLevel === 'function') || impGradeLevel(g)));
  const baseBranchNames = alphaSort(lookupList('branch').map(l => String(l.name)));
  const studRows = studs.map(({ user, reason }) => {
    /* رشته از متن دلیل («رشته: نقشه‌کشی») برداشته می‌شود تا مدیر فقط پایه را بزند */
    const m = String(reason || '').match(/رشته:\s*([^)\n]+)/);
    const brGuess = m ? String(m[1]).replace(/\(.*$/, '').trim() : '';
    const cur = byId('classes', user.class_id) || {};
    const gSel = String(cur.grade || '');
    const bSel = String(cur.branch || brGuess || '');
    /* رشتهٔ استخراج‌شده از اکسل حتی اگر هنوز «تعریف» نشده باشد در فهرست می‌آید */
    const fuBranches = bSel && baseBranchNames.indexOf(bSel) < 0 ? baseBranchNames.concat([bSel]) : baseBranchNames;
    const gradeNames2 = gSel && gradeNames.indexOf(gSel) < 0 ? gradeNames.concat([gSel]) : gradeNames;
    return `<tr>
      <td><b>${esc(user.name)}</b>
        <div class="small muted ltr">${esc(user.phone || user.national_id || '')}</div></td>
      <td class="small">⚠️ ${esc(reason)}</td>
      <td class="nowrap">
        <select class="input" id="fu-grade-${user.id}" style="min-width:104px">
          <option value="">— پایه —</option>${gradeNames2.map(g => `<option value="${esc(g)}" ${g === gSel ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>
        <select class="input" id="fu-branch-${user.id}" style="min-width:118px">
          <option value="">— رشته —</option>${fuBranches.map(b => `<option value="${esc(b)}" ${b === bSel ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>
      </td>
      <td class="nowrap">
        <button class="btn sm primary" data-act="followup-assign" data-id="${user.id}">ذخیره</button>
        <button class="btn sm ghost" data-act="followup-ack" data-id="${user.id}" title="بی‌کلاس بماند">حل شد</button>
      </td></tr>`;
  }).join('');

  const insMap = insightsAllMap();
  const attention = list('users')
    .filter(u => rosterStudent(u))
    .map(u => ({ u, r: insMap[Number(u.id)] }))
    .filter(x => x.r && x.r.needs_attention)
    .sort((a, b) => (b.r.weak.length + b.r.declining.length + (b.r.high_absence ? 1 : 0)) -
                    (a.r.weak.length + a.r.declining.length + (a.r.high_absence ? 1 : 0)));
  const shown = attention.slice(0, 12);
  const attentionCard = card(
    `<div class="row between" style="margin-bottom:8px"><b>📈 تحلیل خودکار — نیازمند رسیدگی</b>
       <span class="small muted">${fa(attention.length)} نفر</span></div>` +
    (attention.length
      ? `<div class="list">${shown.map(({ u, r }) => `<div class="item"><div class="grow"><div class="t">${esc(u.name)}</div><div class="s">${esc(r.reasons.join(' · '))}</div></div>
          <button class="btn sm ghost" data-act="cref-add" data-id="${u.id}" data-reason="${esc(insightsPresetReason(r))}">ارجاع به مشاور</button></div>`).join('')}</div>
        ${attention.length > shown.length ? `<div class="small muted" style="margin-top:6px">و ${fa(attention.length - shown.length)} نفر دیگر…</div>` : ''}`
      : `<div class="small muted">سیگنالی از ضعف درسی، روند نزولی یا غیبت بالا نیست. ✅</div>`),
    attention.length ? 'wide' : ''
  );

  const studentsCard = card(
    `<div class="row between" style="margin-bottom:8px"><b>دانش‌آموزانی که پایه/رشته‌شان کامل نیست</b>
       <span class="small muted">${fa(studs.length)} نفر</span></div>` +
    (studs.length
      ? `<div class="table-wrap"><table><thead><tr>
           <th>دانش‌آموز</th><th>دلیل</th><th style="min-width:190px">پایه و رشته</th><th></th>
         </tr></thead><tbody>${studRows}</tbody></table></div>`
      : `<div class="small muted">پایه و رشتهٔ همهٔ دانش‌آموزان کامل است. ✅</div>`),
    studs.length ? 'wide' : ''
  );

  const issuesCard = card(
    `<div class="row between" style="margin-bottom:8px"><b>ردیف‌های ورود دسته‌ای</b>
       <span class="small muted">${fa(issues.length)} ردیف</span></div>` +
    (issues.length
      ? importIssuesTableHtml(issues) +
        `<div class="row" style="margin-top:10px;gap:8px">
           <button class="btn primary" data-act="issues-clear">همه را حل‌شده کن</button></div>`
      : `<div class="small muted">ردیف ناتمامی از ورود دسته‌ای نمانده. ✅</div>`),
    issues.length ? 'wide' : ''
  );

  return `${pageHead('نیازمند پیگیری', fa(total) + ' مورد برای رسیدگی',
      `<button class="btn sm" data-act="import-open">📥 ورود دسته‌ای</button>`)}
  <div class="small muted" style="margin-bottom:10px;line-height:2">
    هر چیزی که کامل نیست اینجا جمع می‌شود: ردیف‌های ورود دسته‌ای که ساخته نشدند،
    دانش‌آموزانی که پایه یا رشته‌شان کامل نیست (مثلاً رشته‌شان حذف شده یا پایه‌اش در فایل نبود)،
    تحلیل خودکارِ تحصیلی (ضعف درسی، روند نزولی، غیبت بالا) که با یک لمس به مشاور ارجاع می‌دهد،
    و هشدار انضباطی خودکار (تذکر/غیبت در پنجرهٔ ۳۰ روزه؛ بحرانی = تذکر + غیبت کافی) — فقط برای مدیر و قابل خاموش/تنظیم در «تنظیمات».
    تا اینجا باشند جایی گم نمی‌شوند.
  </div>
  ${studentsCard}
  ${attentionCard}
  ${disciplineAlertCard()}
  ${issuesCard}`;
};

/* ══════════════ تعریف‌ها (پایه، رشته) ══════════════ */
/* فقط تعریف‌های واقعیِ ثبت‌شده نمایش داده می‌شوند؛ هیچ فهرست پیش‌فرضی در کار
   نیست تا چیزی که حذف شده دیگر برنگردد. */
const LOOKUP_FA = { grade: 'پایه', branch: 'رشته' };

/* فقط چیزی که واقعاً تعریف شده برمی‌گردد. فهرست پیش‌فرضی در کار نیست،
   وگرنه رشته‌ای که مدیر حذف کرده دوباره پایین صفحه ظاهر می‌شد. */
function lookupList(kind) {
  return sortBy(list('lookups').filter(l => String(l.kind) === String(kind)), 'name');
}

/* ردیف ۲۰۴: یک قاعده برای همهٔ شمارها (همان برنامهٔ بومی): «پایه دهم»، «۱۰» و «دهم» یک پایه‌اند؛
   پایه/رشتهٔ دانش‌آموز اول از کلاس خودش، بعد از فیلد خودش؛ دانش‌آموزِ غیرفعال شمرده نمی‌شود. */
function defKey(v) { return (typeof impNorm === 'function' ? impNorm(v) : String(v || '').trim()).replace(/\s+/g, ''); }
function gradeKey(v) {
  const l = typeof impGradeLevel === 'function' ? impGradeLevel(v) : 0;
  return l ? 'L' + l : defKey(v);
}
/* «دانش‌آموزِ غیرفعال/حذف‌شده» — یک تعریف، نه چند تعریف.
   سرور همین فیلد را جاهای مختلف متفاوت می‌خواند: `server/index.js` صفر و
   `false` را غیرفعال می‌داند، `server/scope.js` رشتهٔ `'false'` را، و
   `server/roster.js` فقط `false`/`deleted: true`. مرورگر همهٔ شکل‌های شناخته‌شده
   را غیرفعال می‌شمارد تا هیچ‌کدام از این ردیف‌ها در فهرست/شمارش نیاید. */
function inactiveStudentRow(u) {
  if (!u) return true;
  const a = u.active;
  if (a === false || a === 0 || a === 'false' || a === '0') return true;
  const d = u.deleted;
  return d === true || d === 'true';
}
function rosterStudent(u) { return !!u && u.role === 'student' && !inactiveStudentRow(u); }
/* عضویت در «گروه پایه + رشته» — مدرسهٔ رشته‌محور (هنرستان/متوسطهٔ دوم) برای دانش‌آموز
   «کلاس» نمی‌سازد؛ او با پایه و رشته جایش را پیدا می‌کند. همان قاعده‌ای که
   `server/roster.js` (`memberOfClass`) و `classMember` اپ بومی دارند:
   `class_id` خودِ دانش‌آموز همیشه مقدم است، دانش‌آموز غیرفعال/حذف‌شده و
   «نیازمند پیگیری» عضو هیچ گروهی نیست، و کلاس/اتاق بدون پایه و رشته گروه ندارد. */
function placeMemberOfClass(cls, u) {
  if (!cls || !u) return false;
  if (String(cls.kind || '') === 'room') return false;
  if (!rosterStudent(u)) return false;
  if (Number(u.class_id) || 0) return false;
  if (String(u.followup_reason || '').trim()) return false;
  const g = String(cls.grade || '').trim();
  const b = String(cls.branch || '').trim();
  if (!g || !b) return false;
  const ug = gradeKey(u.grade);
  const ub = defKey(u.field || u.branch);
  return ug !== '' && ub !== '' && ug === gradeKey(g) && ub === defKey(b);
}
/* یک قاعده برای «دانش‌آموزان یک کلاس/گروه» در همهٔ صفحه‌ها: `class_id` خودش،
   یا عضویت گروه پایه+رشته (`placeMemberOfClass`). پیش‌تر هر صفحه فیلتر خودش
   را داشت: بعضی `active !== false` (ردیفِ `active: 0` را جا می‌گذاشتند)، بعضی
   هیچ فیلتری نداشتند — پس شمارِ کلاس با فهرست همان کلاس یکی نبود، کارنامه
   دانش‌آموز غیرفعال را چاپ می‌کرد و در مدرسهٔ رشته‌محور فهرست گروه خالی بود. */
function classRoster(classId) {
  const cls = byId('classes', classId) || {};
  return sortBy(list('users').filter(u => rosterStudent(u) &&
    (Number(u.class_id) === Number(classId) || placeMemberOfClass(cls, u))), 'name');
}
function classRosterCount(classId) {
  const cls = byId('classes', classId) || {};
  return list('users').filter(u => rosterStudent(u) &&
    (Number(u.class_id) === Number(classId) || placeMemberOfClass(cls, u))).length;
}
function stuPlace(u) {
  const c = u.class_id ? byId('classes', u.class_id) : null;
  const inCls = c && String(c.kind || '') !== 'room';
  const g = inCls && c.grade ? String(c.grade) : String(u.grade || '');
  const b = inCls && c.branch ? String(c.branch) : String(u.field || u.branch || '');
  return { g, b };
}
function isFieldSchoolNow() {
  const lvl = String((S.server.school && S.server.school.level) || '');
  if (lvl) return /متوسطهٔ? ?دوم/.test(lvl);
  return list('classes').some(c => String(c.mode || '') === 'field' || (String(c.kind || '') !== 'room' && String(c.branch || '')));
}

/* یک ردیف تعریف با دکمه‌های ویرایش و حذف */
function lookupRowHtml(row, kind, field) {
  const grade = kind === 'grade';
  const key = v => (grade ? gradeKey(v) : defKey(v));
  const k = key(row.name);
  const used = list('classes').filter(c => String(c.kind || '') !== 'room' && key(grade ? c.grade : c.branch) === k).length;
  const others = new Set();
  let students = 0;
  for (const u of list('users')) {
    if (!rosterStudent(u)) continue;
    const p = stuPlace(u);
    if (key(grade ? p.g : p.b) !== k) continue;
    students++;
    const o = grade ? defKey(p.b) : gradeKey(p.g);
    if (o) others.add(o);
  }
  for (const c of list('classes')) {
    if (String(c.kind || '') === 'room' || key(grade ? c.grade : c.branch) !== k) continue;
    const o = grade ? defKey(c.branch) : gradeKey(c.grade);
    if (o) others.add(o);
  }
  /* ردیف ۲۰۴: مدرسهٔ رشته‌محور «کلاس» ندارد — رشته در چند پایه است، پایه چند رشته دارد */
  const sub = field
    ? (others.size ? (grade ? fa(others.size) + ' رشته' : 'در ' + fa(others.size) + ' پایه') : (students ? '' : 'بدون استفاده'))
    : (used ? fa(used) + ' کلاس از این مورد استفاده می‌کند' : 'بدون استفاده');
  const actions = `<button class="btn sm ghost" data-act="def-edit" data-id="${row.id}">ویرایش</button>
       <button class="btn sm ghost" style="color:#b91c1c" data-act="def-delete" data-id="${row.id}">حذف</button>`;
  return `<div class="item"><div class="grow"><div class="t">${esc(row.name)}${students ? ' ' + badge(fa(students) + ' دانش‌آموز', 'green') : ''}</div>
      <div class="s">${sub}</div></div>
    ${actions}</div>`;
}

/* ردیف ۲۰۴: دانش‌آموزانی که هیچ پایه/رشتهٔ تعریف‌شده‌ای شمرده نشده‌اند — تا جمع ستون‌ها درست باشد */
function unassignedHtml(kind) {
  const grade = kind === 'grade';
  const defs = new Set(lookupList(kind).map(l => (grade ? gradeKey(l.name) : defKey(l.name))).filter(Boolean));
  const n = list('users').filter(u => {
    if (!rosterStudent(u)) return false;
    const p = stuPlace(u);
    const v = grade ? gradeKey(p.g) : defKey(p.b);
    return !v || !defs.has(v);
  }).length;
  if (!n) return '';
  return `<div class="item"><div class="grow"><div class="t">بدون ${LOOKUP_FA[kind]} ${badge(fa(n) + ' دانش‌آموز', 'amber')}</div>
      <div class="s">${LOOKUP_FA[kind]} خالی یا ناشناخته — از «کاربران» یا «پیگیری» درست کنید</div></div></div>`;
}

/* ══════════════ مدیر: کلاس‌ها و تعریف‌ها ══════════════ */
PAGES.classes = () => {
  if (S.role !== 'manager') return pageHead('کلاس‌ها') + empty('دسترسی ندارید.');
  const all = sortBy(list('classes'), 'name');
  const subjects = sortBy(list('subjects'), 'name');
  const countOf = id => classRosterCount(id);
  /* گروه‌های خودکارِ ورود دسته‌ایِ قدیمی (kind='group') دیگر کلاس نیستند؛
     کلاس فقط چیزی است که مدیر خودش ساخته است. */
  const rooms = sortBy(all.filter(c => String(c.kind || '') === 'room'), 'name');
  const isFieldSchool = isFieldSchoolNow();

  const roomsCard = card(
    `<div class="row between" style="margin-bottom:8px"><b>🏫 کلاس‌ها و کارگاه‌ها (محل برگزاری)</b>
       <span class="row" style="gap:6px">
         <span class="small muted">${fa(rooms.length)} مورد</span>
         <button class="btn sm primary" data-act="room-add">+ کلاس/کارگاه</button></span></div>
     <div class="small muted" style="margin-bottom:8px;line-height:2">فقط نام لازم است؛ همین نام در برنامهٔ هفتگی به هر زنگ داده می‌شود.</div>
     ${rooms.length ? `<div class="table-wrap"><table><thead><tr><th>نام</th><th>دانش‌آموز</th><th></th></tr></thead><tbody>
       ${rooms.map(c => `<tr><td><b>${esc(c.name)}</b></td><td>${fa(countOf(c.id))}</td>
         <td class="nowrap"><button class="btn sm ghost" data-act="room-edit" data-id="${esc(c.id)}">ویرایش</button>
         <button class="btn sm ghost" data-act="class-delete" data-id="${esc(c.id)}" style="color:#b91c1c">حذف</button></td></tr>`).join('')}
     </tbody></table></div>` : `<div class="small muted">${isFieldSchool ? 'هنوز محل برگزاری تعریف نشده است.' : 'هنوز کلاس یا کارگاهی تعریف نشده است.'}</div>`}`);

  const headerAction = isFieldSchool
    ? ''
    : `<button class="btn sm primary" data-act="class-add">+ کلاس جدید</button>`;
  /* ردیف ۱۸۵: سه ستون کنار هم — پایه‌ها راست، رشته‌ها وسط، کلاس و محل برگزاری چپ */
  /* ردیف ۲۰۴: در مدرسهٔ رشته‌محور «کلاس» فقط محل برگزاری است */
  return `${pageHead(isFieldSchool ? 'پایه‌ها، رشته‌ها و محل برگزاری' : 'کلاس‌ها و تعریف‌ها', '', headerAction)}

  ${card(`<div class="row between" style="margin-bottom:8px"><b>پایه‌ها</b>
      <button class="btn sm" data-act="def-add" data-kind="grade">+ پایه</button></div>
    <div class="list">${lookupList('grade').map(r => lookupRowHtml(r, 'grade', isFieldSchool)).join('')}${unassignedHtml('grade')}</div>`)}

  ${isFieldSchool ? card(`<div class="row between" style="margin-bottom:8px"><b>رشته‌ها</b>
      <button class="btn sm" data-act="def-add" data-kind="branch">+ رشته</button></div>
    <div class="list">${lookupList('branch').map(r => lookupRowHtml(r, 'branch', true)).join('')}${unassignedHtml('branch')}</div>`) : ''}

  ${roomsCard}

  ${card(`<div class="row between" style="margin-bottom:8px"><b>دروس</b>
      <button class="btn sm" data-act="subject-add">+ درس</button></div>
    ${subjects.length ? `<div class="list">${subjects.map(sub => `<div class="item">
        <div class="grow"><div class="t">${esc(sub.name)}${sub.workshop ? ' <span class="badge purple">کارگاهی</span>' : ''}${gradeSchemeOf(sub) === 'modular' ? ' <span class="badge green">پودمانی</span>' : gradeSchemeOf(sub) === 'descriptive' ? ' <span class="badge green">توصیفی</span>' : ''}</div>
        <div class="s">${fa(list('schedule').filter(x => Number(x.subject_id) === Number(sub.id)).length)} زنگ در برنامه</div></div>
        <button class="btn sm ghost" data-act="subject-edit" data-id="${sub.id}">ویرایش</button>
        <button class="btn sm ghost" style="color:#b91c1c" data-act="subject-delete" data-id="${sub.id}">حذف</button>
      </div>`).join('')}</div>` : empty('درسی تعریف نشده.')}`)}`;
};

/* ══════════════ ردیف ۲۲۵: پنل پیامک (مدیر) ══════════════
   رسمی‌سازی server/sms.js — هدف‌های اعلامی + تاریخچه (sms_log، فقط مدیر) + ارسال آزمایشی/دستی.
   پیش‌فرض خاموش؛ با PAYESH_SMS_CONSOLE=1 بدون HTTP واقعی تست می‌شود.
   ستون «ارسال خودکار» هنوز به flowها وصل نشده؛ این صفحه: وضعیت، قالب‌ها، پیش‌نمایش، تست، تاریخچه و فیلتر. */
const SMS_PURPOSES = [
  ['absent', 'غیبت دانش‌آموز'], ['late', 'تأخیر'], ['fee_due', 'سررسید هزینه'],
  ['exam_tomorrow', 'امتحان فردا'], ['dayoff', 'تعطیلی مدرسه'], ['notice', 'اطلاعیه'], ['custom', 'متن سفارشی'],
];
const SMS_PURPOSE_FA = Object.fromEntries(SMS_PURPOSES);
const SMS_TEMPLATES = {
  absent: 'پایش — {student} امروز در {class} غایب ثبت شد. برای علت با مدرسه هماهنگ کنید.',
  late: 'پایش — {student} امروز با تأخیر وارد {class} شد.',
  fee_due: 'پایش — برای {student} هزینهٔ «{title}» به مبلغ {amount} ریال ثبت شده؛ سررسید: {date}.',
  exam_tomorrow: 'پایش — {student} فردا ({date}) امتحان «{subject}» دارد.',
  dayoff: 'پایش — فردا ({date}) مدرسه تعطیل است.',
};

PAGES.sms = () => {
  if (S.role !== 'manager') return pageHead('پیامک') + empty('دسترسی ندارید.');
  const P = S.smsPrefill || {};  /* ردیف ۲۲۴: پیش‌پر از دکمهٔ «پیام به ولی (با تأیید)» */
  const ready = !!(S.server && S.server.login && S.server.login.sms);
  const logs = list('sms_log').filter(r => r && !r.deleted).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  const filt = S.smsFilter || '';
  const shown = filt ? logs.filter(r => String(r.purpose) === filt) : logs;
  const counts = {};
  for (const r of logs) counts[r.purpose] = (counts[r.purpose] || 0) + 1;
  const today = todayISO();
  const todayCount = logs.filter(r => String(r.at || '').slice(0, 10) === today).length;

  const statusCard = card(`<div class="row between"><div><b>پنل پیامک</b>
      <div class="small muted" style="margin-top:2px">${ready
        ? 'آمادهٔ ارسال است. با همان «پیوند پنل» مالک در «تنظیمات» کار می‌کند؛ برای توسعه/تست با <code dir="ltr">PAYESH_SMS_CONSOLE=1</code> هیچ HTTP واقعی زده نمی‌شود.'
        : 'خاموش است (پیش‌فرض). پس از وصل شدن پنل («تنظیمات ← پنل پیامک» در پنل مالک) خودکار روشن می‌شود؛ تا آن زمان هیچ پیامکی — حتی آزمایشی — ارسال نمی‌شود.'}</div></div>
      ${badge(ready ? 'آماده' : 'خاموش', ready ? 'green' : 'amber')}</div>
    <div class="small muted" style="margin-top:8px">ورود با کد پیامکی (OTP) همیشه همان مسیر خودش را دارد و از این صفحه مستقل است. این صفحه برای «پیامک‌های اعلامی» است؛ سقف ${fa(20)} پیامک اعلامی در روز برای هر شماره.</div>`);

  const tplCard = card(`<b>قالب‌های پیش‌فرض</b><div class="small muted" style="margin:6px 0">جای‌نگهدارها پر می‌شوند: {student} نام دانش‌آموز · {class} کلاس · {date} تاریخ · {amount} مبلغ · {title} عنوان هزینه · {subject} درس · {message} متن خودتان.</div>
    <div class="list">${SMS_PURPOSES.filter(([k]) => SMS_TEMPLATES[k]).map(([k, t]) => `<div class="item"><div class="grow"><div class="t">${esc(t)}</div><div class="s">${esc(k === 'notice' ? '' : SMS_TEMPLATES[k] || '')}</div></div></div>`).join('')}</div>`);

  const sendCard = card(`<b>ارسال دستی / آزمایشی</b>
    <form data-form="sms-send" class="row" style="gap:8px;flex-wrap:wrap;align-items:end;margin-top:8px">
      <label class="field" style="min-width:160px"><span>هدف *</span><select class="input" name="purpose" id="sms-purpose">${SMS_PURPOSES.map(([k, t]) => `<option value="${k}" ${P.purpose === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <label class="field" style="min-width:150px"><span>شماره (۰۹…) *</span><input class="input ltr" name="to" inputmode="numeric" required maxlength="11" placeholder="09121234567" value="${esc(P.to || '')}"></label>
      <label class="field" style="min-width:130px"><span>دانش‌آموز</span><input class="input" name="student" placeholder="نام دانش‌آموز" value="${esc(P.student || '')}"></label>
      <label class="field" style="min-width:110px"><span>کلاس</span><input class="input" name="className" placeholder="مثلاً دوم ب"></label>
      <label class="field" style="min-width:120px"><span>تاریخ</span><input class="input ltr" name="date" type="date" value="${esc(today)}"></label>
      <label class="field" style="min-width:120px"><span>درس/عنوان</span><input class="input" name="title" placeholder="مثلاً ریاضی"></label>
      <label class="field" style="min-width:110px"><span>مبلغ (ریال)</span><input class="input ltr" name="amount" inputmode="numeric" placeholder="0"></label>
      <label class="field grow" style="min-width:220px;flex-basis:100%"><span>متن (فقط اطلاعیه/سفارشی)</span><input class="input" name="message" placeholder="متن پیامک — برای «اطلاعیه» و «متن سفارشی» الزامی است" value="${esc(P.message || '')}"></label>
      <button class="btn" type="button" data-act="sms-preview">پیش‌نمایش</button>
      <button class="btn primary" type="submit">ارسال پیامک</button>
    </form>
    <form data-form="sms-test" class="row" style="gap:8px;align-items:end;margin-top:10px">
      <label class="field grow" style="min-width:180px"><span>پیامک آزمایشی به (۰۹…)</span><input class="input ltr" name="to" inputmode="numeric" required maxlength="11" placeholder="09121234567"></label>
      <button class="btn" type="submit">ارسال آزمایشی</button>
    </form>`);

  const filterChips = `<div class="row" style="gap:6px;flex-wrap:wrap;margin:8px 0">
      <button class="btn sm ${filt === '' ? 'primary' : ''}" data-act="sms-filter" data-purpose="">همه (${fa(logs.length)})</button>
      ${SMS_PURPOSES.map(([k, t]) => counts[k] ? `<button class="btn sm ${filt === k ? 'primary' : ''}" data-act="sms-filter" data-purpose="${k}">${esc(t)} (${fa(counts[k])})</button>` : '').join('')}
    </div>`;
  const logRows = shown.slice(0, 100).map(r => `<tr>
      <td class="small">${esc(r.at ? jdate(r.at) + ' · ' + String(r.at).slice(11, 16) : '—')}</td>
      <td>${badge(SMS_PURPOSE_FA[r.purpose] || r.purpose || '—', r.ok ? '' : 'amber')}</td>
      <td class="small ltr" dir="ltr">${esc(String(r.to || '').slice(0, 4))}***${esc(String(r.to || '').slice(-3))}</td>
      <td class="small">${esc(r.message || '')}</td>
      <td>${r.ok ? badge('رسید', 'green') : badge('ناموفق', 'red')}</td>
    </tr>`).join('');
  const histCard = card(`<div class="row between"><b>تاریخچهٔ ارسال</b><span class="small muted">امروز ${fa(todayCount)} پیامک</span></div>
    ${filterChips}
    ${shown.length ? `<div class="table-wrap"><table><thead><tr><th>زمان</th><th>هدف</th><th>شماره</th><th>متن</th><th>وضعیت</th></tr></thead><tbody>${logRows}</tbody></table></div>`
      : '<div class="small muted">هنوز پیامکی ثبت نشده است.</div>'}`);

  S.smsPrefill = null;
  return `${pageHead('پنل پیامک', 'اطلاعیه‌های موعدی و هشدارها — با همان پنل مالک', '')}
  <div class="flow">${statusCard}${tplCard}${sendCard}${histCard}</div>`;
};

/* ══════════════ ردیف ۲۲۲: دفتر هزینهٔ دانش‌آموزی (مدیر + ولی) ══════════════
   همتای server/school-fees.js — کالکشن‌ها: fee_items · fee_assignments · fee_payments
   ثبت دستی (بدون درگاه)؛ بدهی = تخصیص − پرداخت؛ «بخشوده» در ردیف تخصیص (status='waived') */
const FEE_KINDS = ['service', 'camp', 'supplies', 'insurance', 'meal', 'uniform', 'other'];
const FEE_KIND_FA = { service: 'سرویس', camp: 'اردو', supplies: 'لوازم‌التحریر', insurance: 'بیمه', meal: 'تغذیه', uniform: 'لباس فرم', other: 'سایر' };
const FEE_APPLIES_FA = { school: 'همهٔ دانش‌آموزان', class: 'یک کلاس', student: 'یک دانش‌آموز' };
const FEE_METHOD_FA = { cash: 'نقدی', card: 'کارت', transfer: 'واریز', other: 'سایر' };

const feeList = c => list(c).filter(r => r && !r.deleted);
const feeAssignmentsOf = sid => feeList('fee_assignments').filter(a => Number(a.student_id) === Number(sid));
const feePaymentsOf = sid => feeList('fee_payments').filter(p => Number(p.student_id) === Number(sid));
const feeDebtOf = (assignments, payments) => {
  let assigned = 0, waived = 0, paid = 0;
  for (const a of assignments) {
    if (String(a.status) === 'waived') waived += Number(a.amount) || 0;
    else assigned += Number(a.amount) || 0;
  }
  for (const p of payments) paid += Number(p.amount) || 0;
  return { assigned, waived, paid, debt: Math.max(0, assigned - paid) };
};
/* به‌تفکیک تخصیص (ماندهٔ هر کدام) */
function feeAssignmentDebts(assignments, payments) {
  const paidBy = new Map();
  for (const p of payments) {
    const k = Number(p.assignment_id);
    if (Number.isInteger(k)) paidBy.set(k, (paidBy.get(k) || 0) + (Number(p.amount) || 0));
  }
  return assignments.map(a => {
    const paid = paidBy.get(Number(a.id)) || 0;
    const waived = String(a.status) === 'waived';
    const remaining = waived ? 0 : Math.max(0, (Number(a.amount) || 0) - paid);
    return Object.assign({}, a, { paid, remaining, settled: waived || remaining === 0 });
  });
}
const feeReceiptNo = () => {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  const ymd = String(d.getFullYear()).slice(2) + pad(d.getMonth() + 1) + pad(d.getDate());
  return 'R' + ymd + '-' + Math.floor(Math.random() * 0xffff).toString(16).toUpperCase().padStart(4, '0');
};
const feeItemTitle = a => {
  const it = byId('fee_items', Number(a.item_id)) || {};
  return a.title || it.title || (FEE_KIND_FA[it.kind] || 'هزینه');
};

/* کارت ولی: هزینه‌ها و بدهکاریِ فلان فرزند (فقط خواندنی) */
function feeChildCard(k) {
  const assigns = feeAssignmentDebts(feeAssignmentsOf(k.id), feePaymentsOf(k.id));
  if (!assigns.length) return '';
  const t = feeDebtOf(assigns, feePaymentsOf(k.id));
  return card(`<b data-child="fees">💰 هزینه‌ها و اقساط</b><div class="table-wrap" style="margin-top:8px"><table><thead><tr><th>عنوان</th><th>سررسید</th><th>مبلغ (ریال)</th><th>پرداخت‌شده</th><th>مانده</th></tr></thead><tbody>
    ${assigns.map(a => `<tr><td>${esc(feeItemTitle(a))}${String(a.status) === 'waived' ? ' <span class="badge">بخشوده</span>' : ''}</td><td class="small">${esc(a.due_date ? jdate(a.due_date) : '—')}${Number(a.installments) > 1 ? ` · ${fa(a.installments)} قسط` : ''}</td><td>${fa(Number(a.amount || 0).toLocaleString('en-US'))}</td><td>${fa(Number(a.paid || 0).toLocaleString('en-US'))}</td><td><b>${fa(Number(a.remaining || 0).toLocaleString('en-US'))}</b></td></tr>`).join('')}
  </tbody></table></div>
  <div class="row between" style="margin-top:6px"><span class="small muted">فقط برای دیدن است؛ ثبت پرداخت با دفتر مدرسه است.</span><span class="small">ماندهٔ کل: <b>${fa(t.debt.toLocaleString('en-US'))} ریال</b></span></div>`, 'tight');
}

PAGES.fees = () => {
  if (S.role !== 'manager') return pageHead('هزینه‌ها') + empty('دسترسی ندارید.');
  const items = feeList('fee_items').sort((a, b) => String(b.due_date || '').localeCompare(String(a.due_date || '')));
  const assigns = feeList('fee_assignments');
  const pays = feeList('fee_payments');
  const students = sortBy(list('users').filter(u => rosterStudent(u)), 'name');
  const classes = sortBy(list('classes').filter(c => String(c.kind || 'class') !== 'room'), 'name');
  const tot = feeDebtOf(assigns, pays);
  const openAssigns = feeAssignmentDebts(assigns, pays).filter(a => !a.settled);
  const payerCount = new Set(assigns.map(a => Number(a.student_id))).size;

  /* ── بخش ۱: تعریف هزینه‌ها ── */
  const itemsRows = items.map(it => `<tr>
      <td><b>${esc(it.title || '')}</b><div class="small muted">${esc(FEE_KIND_FA[it.kind] || 'سایر')}${it.mandatory === false ? ' · اختیاری' : ' · اجباری'}</div></td>
      <td>${fa(Number(it.amount || 0).toLocaleString('en-US'))}</td>
      <td class="small">${esc(FEE_APPLIES_FA[it.applies] || 'همه')}${it.applies === 'class' ? ' · ' + esc((byId('classes', Number(it.class_id)) || {}).name || '') : ''}${it.applies === 'student' ? ' · ' + esc((byId('users', Number(it.student_id)) || {}).name || '') : ''}</td>
      <td class="small">${esc(it.due_date ? jdate(it.due_date) : '—')}${Number(it.installments) > 1 ? ` · ${fa(it.installments)} قسط` : ''}</td>
      <td>${it.active === false ? badge('غیرفعال', 'amber') : badge('فعال', 'green')}</td>
      <td class="nowrap"><button class="btn sm ghost" data-act="fee-item-edit" data-id="${esc(it.id)}">ویرایش</button>
        <button class="btn sm ghost" data-act="fee-item-toggle" data-id="${esc(it.id)}">${it.active === false ? 'فعال' : 'غیرفعال'}</button>
        <button class="btn sm ghost" data-act="fee-item-del" data-id="${esc(it.id)}" style="color:#b91c1c">حذف</button></td>
    </tr>`).join('');
  const itemsCard = card(`<div class="row between" style="margin-bottom:8px"><b>تعریف هزینه‌ها</b>
      <button class="btn sm primary" data-act="fee-item-add">+ هزینهٔ جدید</button></div>
    ${items.length ? `<div class="table-wrap"><table><thead><tr><th>عنوان</th><th>مبلغ (ریال)</th><th>مشمول</th><th>سررسید</th><th>وضعیت</th><th></th></tr></thead><tbody>${itemsRows}</tbody></table></div>`
      : '<div class="small muted">هنوز هزینه‌ای تعریف نشده است. «+ هزینهٔ جدید» را بزنید (سرویس، اردو، لوازم، بیمه، تغذیه، لباس فرم یا سایر).</div>'}`);

  /* ── بخش ۲: تخصیص به دانش‌آموزان ── */
  const assignCard = card(`<div class="row between" style="margin-bottom:8px"><b>تخصیص هزینه</b><span class="small muted">${fa(assigns.length)} تخصیص · ${fa(payerCount)} دانش‌آموز</span></div>
    <form data-form="fee-assign" class="row" style="gap:8px;flex-wrap:wrap;align-items:end">
      <label class="field grow" style="min-width:180px"><span>هزینه *</span><select class="input" name="item_id" required>
        <option value="">— انتخاب —</option>
        ${items.filter(i => i.active !== false).map(i => `<option value="${esc(i.id)}">${esc(i.title)} — ${fa(Number(i.amount || 0).toLocaleString('en-US'))} ریال</option>`).join('')}
      </select></label>
      <label class="field" style="min-width:150px"><span>مشمول *</span><select class="input" name="scope">
        <option value="school">همهٔ دانش‌آموزان</option>
        <option value="class">یک کلاس</option>
        <option value="student">یک دانش‌آموز</option>
      </select></label>
      <label class="field" style="min-width:150px"><span>کلاس</span><select class="input" name="class_id">
        <option value="">—</option>
        ${classes.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}
      </select></label>
      <label class="field" style="min-width:180px"><span>دانش‌آموز</span><select class="input" name="student_id">
        <option value="">—</option>
        ${students.map(u => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}
      </select></label>
      <button class="btn primary" type="submit">تخصیص بزن</button>
    </form>
    <div class="small muted" style="margin-top:6px">برای «همه» یا «کلاس» به ازای هر دانش‌آموز یک تخصیص با همان مبلغِ تعریف‌شده ساخته می‌شود (مبلغ در لحظهٔ تخصیص snapshot می‌شود).</div>`);

  /* ── بخش ۳: ثبت پرداخت ── */
  const openOptions = openAssigns.slice(0, 400).map(a => {
    const u = byId('users', Number(a.student_id)) || {};
    return `<option value="${esc(a.id)}">${esc(u.name || '—')} — ${esc(feeItemTitle(a))} — مانده ${fa(Number(a.remaining || 0).toLocaleString('en-US'))}</option>`;
  }).join('');
  const payCard = card(`<b>ثبت پرداخت (دستی)</b>
    ${openAssigns.length ? `<form data-form="fee-pay" class="row" style="gap:8px;flex-wrap:wrap;align-items:end;margin-top:8px">
      <label class="field grow" style="min-width:260px"><span>تخصیص باز *</span><select class="input" name="assignment_id" required>
        <option value="">— انتخاب —</option>${openOptions}
      </select></label>
      <label class="field" style="min-width:140px"><span>مبلغ (ریال) *</span><input class="input ltr" name="amount" inputmode="numeric" required placeholder="0"></label>
      <label class="field" style="min-width:150px"><span>تاریخ</span><input class="input ltr" name="date" type="date" value="${esc(todayISO())}"></label>
      <label class="field" style="min-width:110px"><span>روش</span><select class="input" name="method">${Object.entries(FEE_METHOD_FA).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></label>
      <label class="field" style="min-width:120px"><span>شمارهٔ رسید</span><input class="input ltr" name="receipt_no" value="${esc(feeReceiptNo())}"></label>
      <button class="btn primary" type="submit">ثبت پرداخت</button>
    </form>` : '<div class="small muted" style="margin-top:6px">تخصیصِ پرداخت‌نشده‌ای نیست.</div>'}`);

  /* ── بخش ۴: بدهکاران ── */
  const perStudent = students.map(u => {
    const a = feeAssignmentsOf(u.id), p = feePaymentsOf(u.id);
    const t = feeDebtOf(a, p);
    return Object.assign({}, u, t, { count: a.length });
  }).filter(r => r.count > 0).sort((a, b) => b.debt - a.debt);
  const debtors = perStudent.filter(r => r.debt > 0);
  const debtRows = perStudent.map(r => `<tr><td>${esc(r.name)}</td><td class="small">${esc((byId('classes', Number(r.class_id)) || {}).name || '—')}</td><td>${fa(r.assigned.toLocaleString('en-US'))}</td><td>${fa(r.paid.toLocaleString('en-US'))}</td><td><b>${fa(r.debt.toLocaleString('en-US'))}</b></td></tr>`).join('');
  const debtCard = card(`<div class="row between" style="margin-bottom:8px"><b>بدهکاران و تسویه‌ها</b>
      <button class="btn sm" data-act="print">چاپ</button></div>
    <div class="small muted" style="margin-bottom:6px">تخصیص ${fa(tot.assigned.toLocaleString('en-US'))} − پرداخت ${fa(tot.paid.toLocaleString('en-US'))} = <b>ماندهٔ ${fa(tot.debt.toLocaleString('en-US'))} ریال</b> (بخشوده ${fa(tot.waived.toLocaleString('en-US'))}) · ${fa(debtors.length)} بدهکار</div>
    ${perStudent.length ? `<div class="table-wrap"><table><thead><tr><th>دانش‌آموز</th><th>کلاس</th><th>تخصیص (ریال)</th><th>پرداخت‌شده</th><th>مانده</th></tr></thead><tbody>${debtRows}</tbody></table></div>` : '<div class="small muted">هنوز تخصیصی ثبت نشده.</div>'}
    ${openAssigns.length ? `<div class="table-wrap" style="margin-top:10px"><table><thead><tr><th>دانش‌آموز</th><th>هزینه</th><th>مانده (ریال)</th><th>سررسید</th><th></th></tr></thead><tbody>
      ${openAssigns.slice(0, 200).map(a => {
        const u = byId('users', Number(a.student_id)) || {};
        return `<tr><td>${esc(u.name || '—')}</td><td class="small">${esc(feeItemTitle(a))}${Number(a.installments) > 1 ? ` · ${fa(a.installments)} قسط` : ''}</td><td>${fa(Number(a.remaining || 0).toLocaleString('en-US'))}</td><td class="small">${esc(a.due_date ? jdate(a.due_date) : '—')}</td><td class="nowrap"><button class="btn sm ghost" data-act="fee-item-waive" data-id="${esc(a.id)}">بخشودگی</button> <button class="btn sm ghost" data-act="fee-assign-del" data-id="${esc(a.id)}" style="color:#b91c1c">حذف</button></td></tr>`;
      }).join('')}
    </tbody></table></div>` : ''}`);

  return `${pageHead('دفتر هزینهٔ دانش‌آموزی', 'سرویس · اردو · لوازم · بیمه · تغذیه — ثبت دستی؛ بدون درگاه آنلاین', '')}
  <div class="grid">
    ${statCard('📌', fa(items.length), 'هزینهٔ تعریف‌شده')}
    ${statCard('🧾', fa(assigns.length), 'تخصیص')}
    ${statCard('💰', fa(tot.debt.toLocaleString('en-US')), 'ماندهٔ کل (ریال)', tot.debt > 0 ? 'amber' : 'green')}
  </div>
  <div class="flow">${itemsCard}${assignCard}${payCard}${debtCard}</div>`;
};

/* فرم/عملیات هزینهٔ تازه و ویرایش (مودال) */
function feeItemFormHtml(it) {
  const e = it && it.id;
  const sel = (name, pairs, val) => `<select class="input" name="${name}">${pairs.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(val == null ? '' : val) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  const classes = sortBy(list('classes').filter(c => String(c.kind || 'class') !== 'room'), 'name').map(c => [c.id, c.name]);
  const students = sortBy(list('users').filter(u => rosterStudent(u)), 'name').map(u => [u.id, u.name]);
  return `<form data-form="fee-item">
    ${e ? `<input type="hidden" name="id" value="${esc(it.id)}">` : ''}
    <div class="row">
      <label class="field grow"><span>نوع هزینه *</span>${sel('kind', FEE_KINDS.map(k => [k, FEE_KIND_FA[k]]), e ? it.kind : 'service')}</label>
      <label class="field grow"><span>عنوان *</span><input class="input" name="title" required value="${esc(e ? it.title : '')}" placeholder="مثلاً سرویس مدرسهٔ برگشتی"></label>
    </div>
    <div class="row">
      <label class="field grow"><span>مبلغ (ریال) *</span><input class="input ltr" name="amount" inputmode="numeric" required value="${esc(e ? it.amount : '')}" placeholder="0"></label>
      <label class="field" style="min-width:120px"><span>سررسید</span><input class="input ltr" name="due_date" type="date" value="${esc(e ? (it.due_date || '') : '')}"></label>
      <label class="field" style="min-width:100px"><span>اقساط</span><input class="input ltr" name="installments" inputmode="numeric" value="${esc(e ? (it.installments || 1) : 1)}"></label>
    </div>
    <div class="row">
      <label class="field grow"><span>مشمول *</span>${sel('applies', Object.entries(FEE_APPLIES_FA), e ? it.applies : 'school')}</label>
      <label class="field grow"><span>کلاس (اگر مشمول کلاس است)</span>${sel('class_id', [['', '—'], ...classes], e ? it.class_id : '')}</label>
      <label class="field grow"><span>دانش‌آموز (اگر مشمول یک نفر است)</span>${sel('student_id', [['', '—'], ...students], e ? it.student_id : '')}</label>
    </div>
    <div class="row" style="margin-top:2px">
      <label class="row small" style="gap:6px;align-items:center"><input type="checkbox" name="mandatory" ${e && it.mandatory === false ? '' : 'checked'}> هزینهٔ اجباری (با برداشتن تیک: اختیاری)</label>
      <label class="row small" style="gap:6px;align-items:center"><input type="checkbox" name="active" ${e && it.active === false ? '' : 'checked'}> فعال</label>
    </div>
    <label class="field"><span>توضیح (اختیاری)</span><input class="input" name="note" value="${esc(e ? (it.note || '') : '')}" maxlength="500"></label>
    <div class="small muted" style="line-height:2">هزینهٔ خدمتی است (سرویس/اردو/…)؛ این فرم هرگز «شهریه» نمی‌سازد — شهریه فقط برای مدرسهٔ غیردولتی در بخش کمک‌ها ثبت می‌شود (بخشنامهٔ ۱۴۰۵).</div>
    <button class="btn primary block" style="margin-top:10px">${e ? 'ذخیرهٔ تغییرات' : 'ثبت هزینه'}</button>
  </form>`;
}
/* ردیف ۲۲۵: پیش‌نمایش پیامک با همان فیلدهای فرم «ارسال دستی» */
async function actSmsPreview() {
  const form = document.querySelector('form[data-form="sms-send"]');
  if (!form) return;
  const f = form.elements;
  const purpose = String(f.purpose.value || 'notice');
  const amount = digitsOnly(f.amount.value);
  const vars = {
    student: String(f.student.value || '').trim(),
    class: String(f.className.value || '').trim(),
    date: jdate(String(f.date.value || '')),
    title: String(f.title.value || '').trim(),
    subject: String(f.title.value || '').trim(),
    amount: amount ? fa(Number(amount).toLocaleString('en-US')) : '',
    message: String(f.message.value || '').trim(),
  };
  try {
    const r = await api('/api/admin/sms/preview', { method: 'POST', body: JSON.stringify({ purpose, vars, message: vars.message }) });
    if (r && r.ok) modal('<div style="line-height:2"><b>پیش‌نمایش پیامک</b><div class="card tight" style="margin-top:8px">' + esc(r.message) + '</div><div class="small muted" style="margin-top:6px">هنوز ارسال نشده است.</div></div>', { title: 'پیش‌نمایش' });
    else toast('پیش‌نمایش ممکن نشد', 'err');
  } catch (e) { toast(e.message || 'پیش‌نمایش ممکن نشد', 'err'); }
}

function actFeeItemAdd() { S.modalTitle = 'هزینهٔ جدید'; modal(feeItemFormHtml(null)); }
function actFeeItemEdit(id) {
  const it = byId('fee_items', Number(id));
  if (!it) return toast('پیدا نشد', 'err');
  S.modalTitle = 'ویرایش — ' + (it.title || '');
  modal(feeItemFormHtml(it));
}
function actFeeItemToggle(id) {
  const it = byId('fee_items', Number(id));
  if (!it) return;
  putLocal('fee_items', Object.assign({}, it, { active: it.active === false }));
  toast(it.active === false ? 'فعال شد' : 'غیرفعال شد', 'ok');
  saveCache(); render();
}
function actFeeItemDel(id) {
  const it = byId('fee_items', Number(id));
  if (!it) return;
  const used = feeList('fee_assignments').filter(a => Number(a.item_id) === Number(it.id)).length;
  if (used) return toast('این هزینه ' + fa(used) + ' تخصیص دارد؛ اول تخصیص‌ها را حذف کنید یا «غیرفعال» بزنید.', 'err');
  if (!confirm('هزینهٔ «' + (it.title || '') + '» حذف شود؟')) return;
  removeLocal('fee_items', it.id);
  toast('حذف شد', 'ok');
  saveCache(); render();
}
/* ══════════════ برنامه و زنگ ══════════════ */
PAGES.schedule = () => (typeof window.schedPage === 'function' ? window.schedPage() : empty('برنامه در دسترس نیست.'));

/* ══════════════ گزارش‌ها ══════════════ */
PAGES.reports = () => {
  if (S.role !== 'manager') return pageHead('گزارش‌ها') + empty('دسترسی ندارید.');
  const today = todayISO();
  const classes = sortBy(list('classes'), 'name');
  const att = list('attendance');
  const week = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - i); return d.toISOString().slice(0, 10); });
  const rows = classes.map(c => {
    const rowsC = att.filter(a => Number(a.class_id) === Number(c.id) && week.includes(a.date));
    const p = rowsC.filter(a => a.status === 'present').length;
    const ab = rowsC.filter(a => a.status === 'absent').length;
    const lt = rowsC.filter(a => a.status === 'late').length;
    const pct = rowsC.length ? Math.round(p / rowsC.length * 100) : 0;
    return { c, p, ab, lt, pct, n: rowsC.length };
  });
  return `${pageHead('گزارش‌ها', 'هفتهٔ اخیر', `<button class="btn sm" data-act="print">🖨️ چاپ</button>`)}
  ${card(`<b>حضور هفتگی به تفکیک ${isFieldSchoolNow() ? 'پایه و رشته' : 'کلاس'}</b>
    <div class="table-wrap"><table><thead><tr><th>${isFieldSchoolNow() ? 'پایه و رشته' : 'کلاس'}</th><th>ثبت</th><th>حاضر</th><th>غایب</th><th>تأخیر</th><th>درصد</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td>${esc(r.c.name)}</td><td>${fa(r.n)}</td><td>${fa(r.p)}</td><td>${fa(r.ab)}</td><td>${fa(r.lt)}</td>
      <td>${badge(fa(r.pct) + '٪', r.pct >= 90 ? 'green' : r.pct >= 75 ? 'amber' : 'red')}</td></tr>`).join('')}
    </tbody></table></div>`)}
  ${card(`<div class="row between"><b>${isFieldSchoolNow() ? 'کارنامهٔ پایه و رشته' : 'کارنامهٔ کلاسی'}</b>
      <select class="input" style="max-width:240px" id="rc-class" data-set="repClass">
        ${classes.map(c => `<option value="${c.id}" ${Number(S.repClass) === Number(c.id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
      </select></div>
    <div class="table-wrap" style="margin-top:8px">${classReportTable(Number(S.repClass || (classes[0] && classes[0].id)))}</div>
    <div class="small muted" style="margin-top:8px">میانگین‌ها از نمرات ثبت‌شده محاسبه می‌شوند؛ برای چاپ، دکمهٔ «چاپ» بالا.</div>`)}`;
};

function classReportTable(classId) {
  const roster = classRoster(classId);
  const subs = [...new Set(list('grades').filter(g => Number(g.class_id) === Number(classId)).map(g => g.subject_id))]
    .sort((a, b) => alphaCompare((byId('subjects', a) || {}).name, (byId('subjects', b) || {}).name));
  const att = list('attendance').filter(a => Number(a.class_id) === Number(classId));
  if (!roster.length) return '<div class="muted small">دانش‌آموزی نیست.</div>';
  return `<table><thead><tr><th>دانش‌آموز</th>${subs.map(id => `<th>${esc((byId('subjects', id) || {}).name || '')}</th>`).join('')}<th>معدل</th><th>حضور</th></tr></thead><tbody>
    ${roster.map(s => {
      const gs = list('grades').filter(g => Number(g.student_id) === Number(s.id));
      const cells = subs.map(id => { const g = gs.find(x => Number(x.subject_id) === Number(id)); return `<td>${g ? esc(gradeValueText(g)) : '—'}</td>`; }).join('');
      /* ردیف ۱۹۷ F20/F24: بی‌نمره/بی‌حضور ⇒ «—» نه ۰ */
      const avg = avgOfGrades(gs);
      const a = att.filter(x => Number(x.student_id) === Number(s.id));
      const pct = a.length ? Math.round(a.filter(x => x.status === 'present').length / a.length * 100) : null;
      return `<tr><td><strong>${esc(s.name)}</strong></td>${cells}<td><b>${avg == null ? '—' : fa(avg.toFixed(2))}</b></td><td>${pct == null ? '—' : fa(pct) + '٪'}</td></tr>`;
    }).join('')}
  </tbody></table>`;
}

/* ══════════════ حضور — نمای مدیر ══════════════ */
PAGES['attendance-report'] = () => {
  if (S.role !== 'manager') return pageHead('حضور') + empty('دسترسی ندارید.');
  const date = S.attDate || todayISO();
  const all = list('attendance').filter(a => a.date === date);
  const byClass = sortBy(list('classes'), 'name').map(c => ({ c, rows: all.filter(a => Number(a.class_id) === Number(c.id)) }));
  return `${pageHead('حضور و غیاب', jdate(date), jalaliDateControl('', date, { id: 'att-date', target: 'attDate', bindState: true, maxWidth: '180px', focusKey: 'att-date' }))}
  ${byClass.map(({ c, rows }) => card(`<div class="row between"><b>${esc(c.name)}</b>
      <span class="small muted">${rows.length ? fa(rows.filter(r => r.status === 'present').length) + ' حاضر از ' + fa(rows.length) : 'ثبت نشده'}</span></div>
    ${rows.length ? `<div class="row" style="margin-top:6px">${rows.filter(r => r.status !== 'present').map(r => `<span class="badge red">${esc((byId('users', r.student_id) || {}).name || '')} · ${ATT_LABEL[r.status] || r.status}</span>`).join(' ') || '<span class="small muted">همه حاضر</span>'}</div>` : ''}`)).join('')}`;
};

/* ══════════════ اطلاعیه‌ها ══════════════ */
/* ══════════════ ردیف ۱۹۷ (Q10 / F36): روز تعطیل یا غیرحضوری ══════════════
   همتای server/school-calendar.js و Dart school_calendar.dart. آن روز غیبت/تأخیر ثبت نمی‌شود،
   اطلاعیهٔ «مهم» برای همه (اولیا) منتشر می‌شود و امتحان‌های داخلی آن روز جابه‌جا می‌شوند. */
const DAY_OFF_FA = { closed: 'تعطیل', remote: 'غیرحضوری' };
function dayOffOf(date) {
  const d = String(date || '').slice(0, 10);
  return list('calendar').find(r => String(r.date) === d && DAY_OFF_FA[r.kind]) || null;
}
function dayOffBanner(date, key) {
  const off = dayOffOf(date);
  if (!off) return '';
  return `<div class="card tight" data-dayoff="${esc(key || 'banner')}" style="border-color:#f59e0b;background:#fffbeb">
    <b>${off.kind === 'closed' ? '⛔' : '💻'} ${esc(jdate(off.date))} — ${DAY_OFF_FA[off.kind]}</b>
    <div class="small" style="margin-top:4px">${esc(off.reason || '')}</div>
    <div class="small muted" style="margin-top:4px">در این روز غیبت و تأخیر ثبت نمی‌شود${off.kind === 'remote' ? '؛ حضور در کلاس مجازی را می‌توانید «حاضر» بزنید' : ''}.</div></div>`;
}
function dayOffCard() {
  const today = todayISO();
  const rows = sortBy(list('calendar').filter(r => DAY_OFF_FA[r.kind] && String(r.date) >= today), 'date');
  return card(`<div class="row between"><b>🗓️ تعطیلی و غیرحضوری</b>
      <button class="btn sm" data-act="dayoff-add">+ اعلام تعطیلی / غیرحضوری</button></div>
    <div class="small muted" style="margin-top:4px">برای روزهایی مثل آلودگی هوا یا کمبود انرژی: غیبت نمی‌خورد، اولیا با اطلاعیه باخبر می‌شوند و امتحان‌های داخلی آن روز جابه‌جا می‌شوند.</div>
    ${rows.length ? `<div class="list" style="margin-top:8px">${rows.map(r => `<div class="item" data-dayoff-row="${r.id}"><div class="grow">
      <div class="t">${esc(jdate(r.date))} · ${badge(DAY_OFF_FA[r.kind], r.kind === 'closed' ? 'red' : 'amber')}</div>
      <div class="s">${esc(r.reason || '')}${r.exams_to ? ' · امتحان‌ها به ' + esc(jdate(r.exams_to)) : ''}</div></div>
      <button class="btn sm ghost" style="color:#b91c1c" data-act="dayoff-delete" data-id="${r.id}">لغو</button></div>`).join('')}</div>`
      : '<div class="small muted" style="margin-top:8px">روزی اعلام نشده است.</div>'}`, 'tight');
}

/* ══════════════ ردیف ۱۹۷ (Q12 / F21): تقویم امتحان ══════════════
   همتای Dart school_exams.dart. مدیر ثبت/حذف می‌کند؛ دانش‌آموز امتحان کلاس خودش، پایه×رشتهٔ خودش
   یا امتحان کل مدرسه (بی‌کلاس و بی‌پایه) را در «امروز» می‌بیند. نهایی (national) با روز تعطیل جابه‌جا نمی‌شود. */
const EXAM_KIND_FA = { internal: 'داخلی', national: 'نهایی' };
function examLabel(e) {
  const sub = (byId('subjects', e.subject_id) || {}).name || '';
  const t = String(e.title || '').trim();
  return sub && t ? sub + ' — ' + t : (sub || t || 'امتحان');
}
function examAudience(e) {
  if (e.class_id) return (byId('classes', e.class_id) || {}).name || 'یک کلاس';
  if (String(e.grade || '').trim()) return 'پایهٔ ' + fa(e.grade) + (String(e.branch || '').trim() ? ' ' + e.branch : '');
  return 'همهٔ مدرسه';
}
function examIsFor(e, classId, grade, branch) {
  if (e.class_id) return Number(e.class_id) === Number(classId);
  const g = String(e.grade || '').trim();
  if (!g) return true;
  return g === String(grade || '').trim() && String(e.branch || '').trim() === String(branch || '').trim();
}
function examsUpcoming(filter) {
  const today = todayISO();
  return list('exams').filter(e => !e.deleted && String(e.date || '') >= today && (!filter || filter(e)))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || Number(a.id) - Number(b.id));
}
function myStudentExams(k) {
  const u = k || S.user || {};
  const cls = byId('classes', u.class_id) || {};
  const grade = String(u.grade || cls.grade || '').trim();
  const branch = String(u.branch || cls.branch || '').trim();
  return examsUpcoming(e => examIsFor(e, u.class_id, grade, branch));
}
function examsCard() {
  const rows = examsUpcoming();
  return card(`<div class="row between"><b>📝 امتحان‌ها</b>
      <button class="btn sm" data-act="exam-add">+ افزودن امتحان</button></div>
    <div class="small muted" style="margin-top:4px">دانش‌آموزان امتحان‌های کلاس و پایهٔ خودشان را در صفحهٔ «امروز» می‌بینند.</div>
    ${rows.length ? `<div class="list" style="margin-top:8px">${rows.map(e => `<div class="item" data-exam-row="${e.id}"><div class="grow">
      <div class="t">${esc(jdate(e.date))} · ${badge(EXAM_KIND_FA[e.kind] || 'داخلی', e.kind === 'national' ? 'red' : 'green')}</div>
      <div class="s">${esc(examLabel(e))} · ${esc(examAudience(e))}</div></div>
      <button class="btn sm ghost" style="color:#b91c1c" data-act="exam-delete" data-id="${e.id}">حذف</button></div>`).join('')}</div>`
      : '<div class="small muted" style="margin-top:8px">امتحانی ثبت نشده است.</div>'}`, 'tight');
}
function studentExamsCard(rows) {
  return card(`<b>📝 امتحان‌های پیش رو</b>
    ${rows.length ? `<div class="list" data-exam-list="1" style="margin-top:8px">${rows.slice(0, 6).map(e => `<div class="item"><div style="width:84px" class="small"><b>${esc(jdate(e.date))}</b></div>
      <div class="grow"><div class="t">${esc(examLabel(e))}</div></div>${e.kind === 'national' ? badge('نهایی', 'red') : ''}</div>`).join('')}</div>`
      : '<div class="small muted" style="margin-top:8px">امتحانی اعلام نشده.</div>'}`, 'tight');
}

/* ردیف ۱۹۷ (Q12 / F19): کلاس‌هایی که این کاربر می‌بیند/برایشان می‌نویسد — دبیر: کلاس‌های برنامه‌اش؛
   دانش‌آموز: کلاس خودش؛ ولی: کلاس فرزندان. اطلاعیهٔ کلاس (class_id) فقط برای همین‌ها و نویسنده. */
function myTeachClassIds() {
  const me = Number(S.user && S.user.id);
  const ids = new Set(list('schedule').filter(s => Number(s.teacher_id) === me).map(s => Number(s.class_id)).filter(Boolean));
  if (S.user && S.user.class_id) ids.add(Number(S.user.class_id));
  return ids;
}
function myClassIdsAll() {
  if (S.role === 'teacher') return myTeachClassIds();
  const ids = new Set();
  if (S.user && S.user.class_id) ids.add(Number(S.user.class_id));
  if (S.role === 'parent') myChildren().forEach(k => { if (k.class_id) ids.add(Number(k.class_id)); });
  return ids;
}
function annVisible(a) {
  if (!a || a.deleted) return false;
  if (a.class_id == null || a.class_id === '' || S.role === 'manager') return true;
  if (Number(a.author_id) === Number(S.user && S.user.id)) return true;
  return myClassIdsAll().has(Number(a.class_id));
}
function visibleAnnouncements() { return list('announcements').filter(annVisible); }
function annCanChange(a) { return S.role === 'manager' || (S.role === 'teacher' && Number(a.author_id) === Number(S.user && S.user.id)); }

/* ردیف ۱۹۷ (F19 / F21 / F27): تکلیف‌های کلاس — دبیر می‌نویسد؛ دانش‌آموز و ولی می‌بینند */
const DISC_KIND_FA = { positive: 'تشویق', negative: 'تذکر', note: 'یادداشت' };
function homeworkFor(classIds) {
  return list('homework').filter(h => !h.deleted && (!classIds || classIds.has(Number(h.class_id))))
    .sort((a, b) => String(b.due || b.date || '').localeCompare(String(a.due || a.date || '')) || Number(b.id) - Number(a.id));
}
function homeworkCard(classIds, opts) {
  const o = opts || {};
  const rows = (o.rows || homeworkFor(classIds)).slice(0, o.limit || 8);
  const me = Number(S.user && S.user.id);
  return card(`<div class="row between"><b>📚 تکلیف‌ها</b>${o.canAdd ? '<button class="btn sm primary" data-act="hw-add">+ تکلیف</button>' : ''}</div>
    ${rows.length ? `<div class="list" data-hw-list="1">${rows.map(h => {
      const c = byId('classes', h.class_id) || {};
      const sub = byId('subjects', h.subject_id) || {};
      return `<div class="item"><div class="grow"><div class="t">${esc(h.title || '')}</div>
        <div class="s">${esc([c.name, sub.name].filter(Boolean).join(' · '))}${h.due ? ' · مهلت ' + esc(jdate(h.due)) : ''}</div>
        ${h.body ? `<div class="small" style="white-space:pre-wrap;margin-top:4px">${esc(h.body)}</div>` : ''}</div>
        ${o.canAdd && (S.role === 'manager' || Number(h.author_id) === me) ? `<button class="btn sm ghost" style="color:#b91c1c" data-act="hw-delete" data-id="${h.id}">حذف</button>` : ''}</div>`;
    }).join('')}</div>` : '<div class="small muted">تکلیفی ثبت نشده.</div>'}`, 'tight');
}
function disciplineCard(studentIds, opts) {
  const o = opts || {};
  const rows = list('discipline').filter(d => !d.deleted && studentIds.has(Number(d.student_id)))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || Number(b.id) - Number(a.id)).slice(0, o.limit || 10);
  return card(`<b data-disc="${esc(o.key || 'card')}">🧭 انضباط${o.limit && o.limit < 10 ? ' (آخرین موارد)' : ''}</b>
    ${rows.length ? `<div class="list" data-disc-list="1">${rows.map(d => `<div class="item"><div class="grow"><div class="t">${esc(DISC_KIND_FA[d.kind] || 'یادداشت')}${studentIds.size > 1 ? ' · ' + esc((byId('users', d.student_id) || {}).name || '') : ''}</div>
      <div class="s">${esc(d.note || '')}</div></div>${badge(jdate(d.date || ''), d.kind === 'positive' ? 'green' : d.kind === 'negative' ? 'red' : '')}</div>`).join('')}</div>` : '<div class="small muted">موردی ثبت نشده.</div>'}`, 'tight');
}

PAGES.announcements = () => {
  const rows = sortBy(visibleAnnouncements(), 'date').reverse();
  /* ردیف ۱۹۷ (F19): دبیرِ بی‌کلاس (هنوز در برنامهٔ هفتگی نیست) اطلاعیه‌ای نمی‌تواند بدهد */
  const canWrite = S.role === 'manager' || (S.role === 'teacher' && myTeachClassIds().size > 0);
  return `${pageHead('اطلاعیه‌ها', fa(rows.length) + ' مورد', canWrite ? `<button class="btn sm primary" data-act="ann-add">${S.role === 'teacher' ? '+ اطلاعیهٔ کلاس' : '+ اطلاعیه'}</button>` : '')}
  ${S.role === 'manager' ? dayOffCard() + examsCard() : dayOffBanner(todayISO(), 'today') + dayOffBanner(new Date(Date.now() + 86400000).toISOString().slice(0, 10), 'tomorrow')}
  ${rows.length ? rows.map(a => card(`<div class="row between"><b>${esc(a.title)}</b>${badge(jdate(a.date), a.severity === 'important' ? 'red' : a.severity === 'info' ? 'purple' : '')}</div>
    ${a.class_id ? `<div class="small muted" data-ann-class="${esc(a.class_id)}">ویژهٔ ${esc((byId('classes', a.class_id) || {}).name || 'یک کلاس')}</div>` : ''}
    <div class="small" style="margin-top:6px;white-space:pre-wrap">${esc(a.body)}</div>
    ${annCanChange(a) ? `<div class="row" style="gap:8px;margin-top:8px">
      <button class="btn sm ghost" data-act="ann-edit" data-id="${a.id}">ویرایش</button>
      <button class="btn sm ghost" style="color:#b91c1c" data-act="ann-delete" data-id="${a.id}">حذف</button>
    </div>` : ''}`)).join('') : empty('اطلاعیه‌ای ثبت نشده.')}`;
};

/* ══════════════ ولی ══════════════ */
function myChildren() {
  const links = list('parent_links').filter(l => Number(l.parent_id) === Number(S.user.id));
  return links.map(l => byId('users', l.student_id)).filter(Boolean);
}

PAGES.home = (params) => {
  if (S.role === 'manager') return managerHome();
  /* ردیف ۱۹۷ Q10: «امروز/فردا تعطیل یا غیرحضوری است» بالای خانهٔ همه */
  const off = dayOffBanner(todayISO(), 'today') + dayOffBanner(new Date(Date.now() + 86400000).toISOString().slice(0, 10), 'tomorrow');
  if (S.role === 'teacher') return off + teacherHome();
  if (S.role === 'parent') return off + parentHome();
  if (S.role === 'student') return off + studentHome();
  return off + staffHome();
};

/* ردیف ۱۸۷: خانهٔ مشاور، نگهبان، کارمند و اجرایی (صفحه‌های عمومیِ p2) — تازه‌ترین اطلاعیه‌ها
   و برای مشاور شمارِ ارجاع‌های باز */
function staffHome() {
  const anns = visibleAnnouncements().slice()
    .sort((a, b) => String(b.created_at || b.date || '').localeCompare(String(a.created_at || a.date || ''))).slice(0, 3);
  const open = S.role === 'counselor' ? list('counselor_refs').filter(r => r.status === 'open').length : 0;
  return `${pageHead('خانه', esc(ROLE_FA[roleTitle()] || ''))}
  ${S.role === 'counselor' ? card(`<div class="row between"><b>📨 صف ارجاع</b>${badge(fa(open) + ' باز', open ? 'amber' : 'green')}</div>
    <a class="btn sm" href="#/cqueue" style="margin-top:8px">دیدن صف</a>`, 'tight') : ''}
  ${S.role === 'counselor' ? (() => { const pm = list('parent_msgs').filter(m => pmsgRecipient(m) && (m.status || 'open') === 'open').length;
    return card(`<div class="row between"><b data-home="pmsgs">💬 پیام و وقت ملاقات</b>${badge(fa(pm) + ' بی‌پاسخ', pm ? 'amber' : 'green')}</div>
    <div class="row" style="gap:8px;margin-top:8px"><a class="btn sm" href="#/pmsgs">پیام‌ها</a><a class="btn sm" href="#/cstudents">دانش‌آموزان</a></div>`, 'tight'); })() : ''}
  ${card(`<div class="row between"><b>📢 تازه‌ترین اطلاعیه‌ها</b><a class="small" href="#/announcements">همه</a></div>
    ${anns.length ? `<div class="list">${anns.map(a => `<div class="item"><div class="grow"><div class="t">${esc(a.title || '')}</div>
      <div class="s">${esc(String(a.body || '').slice(0, 120))}</div></div></div>`).join('')}</div>` : '<div class="small muted">اطلاعیه‌ای نیست.</div>'}`)}`;
}

function parentHome() {
  const params = S.params || [];
  /* ردیف ۱۸۰ — طرح ۲ «مینیمال حرفه‌ای» در گوشی، مو به مو: تاریخ کم‌رنگ بالای «سلام»، زنگوله؛
     تراشهٔ فرزندان (#/home/<id> انتخاب می‌کند)، دو کاشی فرزند انتخاب‌شده (حضور، معدل بنفش)،
     «برنامهٔ امروز» با زنگ جاری بنفش و «اکنون»، تازه‌ترین اطلاعیه، مرخصی / اطلاعیه‌ها. */
  const kids = myChildren();
  const pick = Number((params || [])[0] || 0);
  const k = kids.find(x => Number(x.id) === pick) || kids[0];
  const today = todayISO();
  const day = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه'][(new Date(today + 'T12:00:00').getDay() + 1) % 7];
  const notes = visibleAnnouncements().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || Number(b.id) - Number(a.id));
  const head = `<div class="d2-top ph-top"><div class="hello"><p class="ph-date">${esc(day)} ${esc(fa(jdate(today)))}</p><h1>سلام، ${esc(S.user ? S.user.name : '')}</h1></div>
    <div class="row"><button class="icon-b" data-act="sync" title="همگام‌سازی" aria-label="همگام‌سازی">${d2Ico('sync')}</button>
    <a class="icon-b${notes.length ? ' dot' : ''}" href="#/announcements" title="اطلاعیه‌ها" aria-label="اطلاعیه‌ها">${d2Ico('bell')}</a></div></div>`;
  if (!kids.length) return head + empty('فرزندی به حساب شما متصل نیست — با دفتر مدرسه تماس بگیرید.') + cloudCard(kids)
    + `<div class="ph-acts"><a class="btn grow" href="#/leaves">درخواست مرخصی</a><a class="btn grow" href="#/announcements">اطلاعیه‌ها</a></div>`;
  const chips = `<div class="kid-chips">${kids.map(x => {
    const c = byId('classes', x.class_id) || {};
    const first = String(x.name || '').trim().split(/\s+/)[0] || '';
    return `<a class="kid-chip${Number(x.id) === Number(k.id) ? ' on' : ''}" href="#/home/${x.id}"><i>${esc(first.charAt(0) || '؟')}</i>${esc(String(x.name || '').trim())}${c.name ? ' · ' + esc(c.name) : ''}</a>`;
  }).join('')}</div>`;
  const cls = byId('classes', k.class_id) || {};
  const g = list('grades').filter(x => Number(x.student_id) === Number(k.id) && x.status === 'approved');
  const avgN = avgOfGrades(g);
  const avg = avgN == null ? 0 : avgN;
  const att = list('attendance').filter(x => Number(x.student_id) === Number(k.id));
  const pct = att.length ? Math.round(att.filter(x => x.status === 'present').length / att.length * 100) : 0;
  const avgTone = avg >= 15 ? 'green' : avg >= 10 ? 'amber' : 'red';
  const pctTone = pct >= 90 ? 'green' : 'amber';
  const tiles = `<div class="ph-tiles">
    <a class="ph-tile" href="#/child/${k.id}" data-tone="${pctTone}"><span>حضور</span><b>${att.length ? fa(pct) + '٪' : '—'}</b><small>${!att.length ? 'هنوز ثبت نشده' : pct >= 100 ? 'بدون غیبت' : fa(att.length) + ' جلسهٔ ثبت‌شده'}</small></a>
    <a class="ph-tile v" href="#/child/${k.id}" data-tone="${avgTone}"><span>میانگین نمره</span><b>${avgN != null ? fa(avg.toFixed(1)) : '—'}</b><small>${g.length ? fa(g.length) + ' نمرهٔ تأییدشده' : 'نمرهٔ تأییدشده‌ای نیست'}</small></a></div>`;
  const wd = (new Date(today + 'T12:00:00').getDay() + 1) % 7;
  const bells = new Map(pageBellRows().filter(b => !b.is_break).map(b => [Number(b.order), b]));
  const cur = typeof currentBell === 'function' ? currentBell() : null;
  const slots = list('schedule').filter(x => Number(x.weekday) === wd && (Number(x.class_id) === Number(k.class_id)
      || (cls.grade && String(x.grade || '') === String(cls.grade) && String(x.branch || '') === String(cls.branch || ''))))
    .sort((a, b) => Number(a.bell_order) - Number(b.bell_order));
  const plan = card(`<div class="card-h"><h3>برنامهٔ امروز</h3>${slots.length ? `<span class="small muted" style="margin-inline-start:auto">${fa(slots.length)} زنگ</span>` : ''}</div>
    ${slots.length ? `<ul class="ph-plan">${slots.map(x => {
      const b = bells.get(Number(x.bell_order)) || {};
      const now = cur && Number(cur.order) === Number(x.bell_order);
      const sub = byId('subjects', x.subject_id) || {};
      const t = byId('users', x.teacher_id) || {};
      return `<li class="${now ? 'now' : ''}"><time>${esc(fa(b.start || '—'))}</time><i></i><div class="grow"><b>${esc(sub.name || '—')}</b>${t.name ? `<small>${esc(t.name)}</small>` : ''}</div>${now ? '<span class="now-pill">اکنون</span>' : ''}</li>`;
    }).join('')}</ul>` : '<div class="small muted" style="padding:10px 0">امروز زنگ درسی در برنامه نیست.</div>'}`, 'd2c');
  const n = notes[0];
  const note = n ? `<a class="card d2c ph-note" href="#/announcements"><span class="n-ic">${d2Ico('chat')}</span><div class="grow"><b>${esc(n.title || '')}</b><small>${esc(fa(jdate(n.date || '')))}${n.body ? ' · ' + esc(String(n.body).replace(/\n/g, ' ')) : ''}</small></div></a>` : '';
  return `${head}${chips}${tiles}${plan}${note}${cloudCard(kids)}
  <div class="ph-acts"><a class="btn grow" href="#/leaves">درخواست مرخصی</a><a class="btn grow" href="#/announcements">اطلاعیه‌ها</a></div>`;
}

/* ── وضعیت آفلاین و صندوقچهٔ ابری ──
   دادهٔ نمایش‌داده‌شده همان آخرین همگام‌سازی این دستگاه است؛ ثبت‌ها در صف
   می‌مانند و اولین سیستم/دستگاهی که روشن شود آن‌ها را اعمال می‌کند. */
function cloudCard(kids) {
  const q = (S.queue || []).length;
  const ob = S.outbox || {};
  if (!q && !ob.pending) return '';
  const rows = [];
  if (q) rows.push(`<div class="small" style="margin-top:6px">📤 <b>${fa(q)}</b> تغییر روی همین دستگاه ثبت شده و هنوز اعمال نشده.</div>`);
  if (ob.pending) rows.push(`<div class="small" style="margin-top:6px">📦 <b>${fa(ob.pending)}</b> ثبت از دستگاه‌های دیگر در صندوقچهٔ ابری منتظر است.</div>`);
  if (ob.last_drain) rows.push(`<div class="small muted" style="margin-top:4px">آخرین اعمال: ${esc(jdate(ob.last_drain))}</div>`);
  return card(`<div class="row between"><b>📥 صندوقچهٔ ابری</b>${badge('در انتظار اعمال', 'amber')}</div>
    ${rows.join('')}
    <div class="small muted" style="margin-top:6px">لازم نیست کاری کنید: اولین سیستمی که روشن شود (مدرسه، خانه یا گوشیِ کادر) خودش این‌ها را اعمال می‌کند.</div>`);
}

PAGES.child = (params) => {
  const kids = myChildren();
  const k = byId('users', Number(params[0])) || kids[0];
  if (!k) return pageHead('پرونده') + empty('برای حساب شما فرزندی ثبت نشده است.');
  const cls = byId('classes', k.class_id) || {};
  const grades = list('grades').filter(g => Number(g.student_id) === Number(k.id));
  const att = list('attendance').filter(a => Number(a.student_id) === Number(k.id)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  /* ردیف ۱۹۷ F20/F24: بی‌حضور/بی‌نمره ⇒ «—» نه ۰ */
  const pct = att.length ? Math.round(att.filter(a => a.status === 'present').length / att.length * 100) : null;
  const avg = avgOfGrades(grades);
  const internships = list('internships').filter(i => Number(i.student_id) === Number(k.id));
  /* ردیف ۱۹۷ (Q12 / F27): صفحهٔ فرزند = هشدار غیبت امروز، کارنامه، انضباط، تکلیف‌های باز،
     امتحان‌های پیش رو، کمک‌های ثبت‌شده (فقط خواندنی) و پیام/وقت ملاقات با مدرسه، دبیر یا مشاور */
  const today = todayISO();
  const todaySt = (att.find(a => String(a.date) === today) || {}).status;
  const cset = k.class_id ? new Set([Number(k.class_id)]) : new Set();
  const openHw = homeworkFor(cset).filter(h => !h.due || String(h.due) >= today);
  const rc = reportCardOf(grades);
  const contrib = list('contributions').filter(c => !c.deleted && Number(c.student_id) === Number(k.id))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  return `${pageHead(k.name, cls.name || '', `<a class="btn sm" href="#/home">بازگشت</a>`)}
  ${todaySt === 'absent' || todaySt === 'late' || todaySt === 'early_exit' ? `<div class="card tight" data-child="today-${esc(todaySt)}" style="border:1px solid #fecaca;background:#fef2f2">
    <b>⚠️ ${esc(k.name)} امروز «${esc(ATT_LABEL[todaySt] || todaySt)}» ثبت شده است.</b>
    <div class="small muted" style="margin-top:4px">اگر اشتباه است یا علتی دارد، از «پیام به مدرسه» پایین همین صفحه خبر دهید.</div></div>` : ''}
  <div class="grid">
    ${statCard('📊', avg == null ? '—' : fa(avg.toFixed(1)), 'معدل', avg == null ? '' : avg >= 15 ? 'green' : avg >= 10 ? '' : 'red')}
    ${statCard('✅', pct == null ? '—' : fa(pct) + '٪', 'حضور', pct == null ? '' : pct >= 90 ? 'green' : 'amber')}
    ${statCard('📝', fa(grades.length), 'نمره ثبت‌شده')}
  </div>
  ${insightsCard(k.id)}
  ${card(`<b>کارنامه</b>${rc.length ? `<div class="table-wrap" data-child="report-card" style="margin-top:8px"><table><thead><tr><th>عنوان درس</th><th>میانگین / ارزشیابی</th></tr></thead><tbody>
    ${rc.map(r => `<tr><td>${esc(r.subject)}</td><td><b>${esc(r.value)}</b></td></tr>`).join('')}</tbody></table></div>`
    : '<div class="small muted" data-child="report-empty" style="margin-top:8px">هنوز نمره‌ای ثبت نشده.</div>'}`, 'tight')}
  <div data-child="homework">${homeworkCard(cset, { limit: 6, rows: openHw })}</div>
  <div data-child="exams">${studentExamsCard(myStudentExams(k))}</div>
  <div data-child="discipline">${disciplineCard(new Set([Number(k.id)]), { key: 'child' })}</div>
  ${pmsgThreadsCard(k)}
  ${contrib.length ? card(`<b data-child="contrib">💳 کمک‌ها و پرداخت‌های ثبت‌شده</b><div class="table-wrap" style="margin-top:8px"><table><thead><tr><th>تاریخ</th><th>مبلغ (ریال)</th><th>بابت</th></tr></thead><tbody>
    ${contrib.map(c => `<tr><td>${esc(jdate(c.date || ''))}</td><td>${fa(Number(c.amount || 0).toLocaleString('en-US'))}</td><td class="small">${esc(c.purpose || (c.kind === 'tuition' ? 'شهریه' : 'کمک داوطلبانه'))}</td></tr>`).join('')}
  </tbody></table></div><div class="small muted" style="margin-top:6px">فقط برای دیدن است؛ ثبت و اصلاح با دفتر مدرسه است.</div>`, 'tight') : ''}
  ${feeChildCard(k)}
  ${card(`<b>نمرات</b><div class="table-wrap" style="margin-top:8px"><table><thead><tr><th>درس</th><th>نوبت</th><th>نمره</th><th>وضعیت</th></tr></thead><tbody>
    ${grades.map(g => `<tr><td>${esc((byId('subjects', g.subject_id) || {}).name || '—')}</td><td class="small">${esc(g.term || '')}</td>
      <td><b>${esc(gradeValueText(g))}</b>${g.practical_score != null ? `<span class="small muted"> (عملی ${fa(g.practical_score)})</span>` : ''}</td>
      <td>${badge(g.status === 'approved' ? 'تأییدشده' : 'در انتظار', g.status === 'approved' ? 'green' : 'amber')}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">نمره‌ای ثبت نشده</td></tr>'}
  </tbody></table></div>`)}
  ${card(`<b>حضور و غیاب</b><div class="table-wrap" style="margin-top:8px"><table><thead><tr><th>تاریخ</th><th>وضعیت</th></tr></thead><tbody>
    ${att.slice(0, 12).map(a => `<tr><td>${esc(jdate(a.date))}</td><td>${badge(ATT_LABEL[a.status] || a.status, a.status === 'present' ? 'green' : a.status === 'absent' ? 'red' : 'amber')}</td></tr>`).join('') || '<tr><td colspan="2" class="muted">ثبت نشده</td></tr>'}
  </tbody></table></div>`)}
  ${internships.length ? card(`<b>کارآموزی</b><div class="table-wrap" style="margin-top:8px"><table><thead><tr><th>تاریخ</th><th>ساعت</th><th>محل</th><th>وضعیت</th></tr></thead><tbody>
    ${internships.map(i => `<tr><td>${esc(jdate(i.date))}</td><td>${fa(i.hours)}</td><td class="small">${esc(i.location || '')}</td>
      <td>${badge(i.status === 'approved' ? 'تأییدشده' : 'در انتظار', i.status === 'approved' ? 'green' : 'amber')}</td></tr>`).join('')}
  </tbody></table></div>`) : ''}`;
};

/* ══════════════ ردیف ۱۹۷ (Q12 / F27، F29): پیام ولی، وقت ملاقات، میز مشاور ══════════════
   همتای server/parent-msgs.js و packages/payesh_sync/lib/src/family_counsel.dart — همان ثابت‌ها
   و همان سنجش‌ها (آزمون: tests/family-counsel-197.js F07/F08). سدِ نهایی سرور است. */
const PMSG_TO = ['school', 'teacher', 'counselor'];
const PMSG_TO_FA = { school: 'مدرسه (مدیر/معاون)', teacher: 'دبیر', counselor: 'مشاور' };
const PMSG_KINDS = ['message', 'appointment'];
const PMSG_KIND_FA = { message: 'پیام', appointment: 'درخواست وقت ملاقات' };
const PMSG_STATUSES = ['open', 'answered', 'scheduled', 'closed'];
const PMSG_STATUS_FA = { open: 'در انتظار پاسخ', answered: 'پاسخ داده شد', scheduled: 'وقت ملاقات تعیین شد', closed: 'بسته شد' };
const CNOTE_KINDS = ['session', 'guidance'];
const CNOTE_KIND_FA = { session: 'جلسهٔ مشاوره', guidance: 'هدایت تحصیلی' };
const GUIDANCE_TRACKS = ['ریاضی و فیزیک', 'علوم تجربی', 'علوم انسانی', 'علوم و معارف اسلامی', 'فنی‌وحرفه‌ای', 'کاردانش'];
const PMSG_LIMITS = { text: 1000, reply: 1000, note: 2000 };
const PMSG_ISSUE_FA = {
  student_required: 'دانش‌آموز را انتخاب کنید',
  bad_to: 'گیرنده را درست انتخاب کنید (وقت ملاقات با مدرسه یا مشاور است)',
  bad_kind: 'نوع را درست انتخاب کنید',
  teacher_required: 'دبیر را انتخاب کنید',
  text_required: 'متن را بنویسید',
  text_too_long: 'متن طولانی است',
  bad_date: 'تاریخ را درست انتخاب کنید',
  bad_time: 'ساعت را مثل ۱۰:۳۰ بنویسید',
  bad_status: 'این وضعیت مجاز نیست',
  appt_required: 'برای تعیین وقت، روز ملاقات را انتخاب کنید',
  bad_track: 'رشتهٔ پیشنهادی را از فهرست انتخاب کنید',
  bad_guidance: 'امتیاز هر بخش هدایت تحصیلی عددی بین ۰ تا ۱۰۰ است',
};
/* ردیف ۱۹۷ (Q13 / F39) — همتای server/parent-msgs.js: امتیاز رشته از ۱۰۰ طبق آیین‌نامهٔ هدایت
   تحصیلی (شورای عالی آموزش و پرورش، جلسهٔ ۹۲۷): عملکرد تحصیلی ۳۵، آزمون‌های رغبت و استعداد ۳۰،
   نظر مشاور ۱۰، علاقهٔ دانش‌آموز ۱۰، نظر دبیران ۱۰، نظر اولیا ۵ — هر بخش درصد (۰ تا ۱۰۰). */
const GUIDANCE_WEIGHTS = { academic: 35, tests: 30, counselor: 10, student: 10, teachers: 10, parents: 5 };
const GUIDANCE_PART_FA = { academic: 'عملکرد تحصیلی (هفتم، هشتم، نهم×۳)', tests: 'آزمون‌های رغبت و استعداد', counselor: 'نظر مشاور',
  student: 'علاقهٔ دانش‌آموز', teachers: 'نظر دبیران', parents: 'نظر اولیا' };
function _gPct(v) {
  if (v == null || String(v).trim() === '') return null;
  const n = Number(String(v).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0)).replace('٫', '.'));
  return isFinite(n) ? n : NaN;
}
function guidanceIssue(scores) {
  if (scores == null) return '';
  if (typeof scores !== 'object' || Array.isArray(scores)) return 'bad_guidance';
  for (const k of Object.keys(scores)) if (!(k in GUIDANCE_WEIGHTS)) return 'bad_guidance';
  for (const k of Object.keys(GUIDANCE_WEIGHTS)) {
    const v = _gPct(scores[k]);
    if (v != null && (Number.isNaN(v) || v < 0 || v > 100)) return 'bad_guidance';
  }
  return '';
}
function guidanceTotal(scores) {
  if (!scores || guidanceIssue(scores)) return null;
  let t = 0;
  for (const k of Object.keys(GUIDANCE_WEIGHTS)) {
    const v = _gPct(scores[k]);
    if (v == null) return null;
    t += v * GUIDANCE_WEIGHTS[k] / 100;
  }
  return Math.round(t * 100) / 100;
}
const _pmStr = v => (v == null ? '' : String(v)).trim();
const _pmIsDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !!leaveIsoOk(v);
const _pmPos = v => v != null && /^\d{1,15}$/.test(String(v)) && Number(v) > 0;
function pmsgIssue(row) {
  if (!_pmPos(row.student_id)) return 'student_required';
  const to = _pmStr(row.to);
  if (!PMSG_TO.includes(to)) return 'bad_to';
  const kind = _pmStr(row.kind) || 'message';
  if (!PMSG_KINDS.includes(kind)) return 'bad_kind';
  if (to === 'teacher' ? !_pmPos(row.teacher_id) : _pmStr(row.teacher_id) !== '') return 'teacher_required';
  if (kind === 'appointment' && to === 'teacher') return 'bad_to';
  const t = _pmStr(row.text);
  if (!t) return 'text_required';
  if (t.length > PMSG_LIMITS.text || _pmStr(row.reply).length > PMSG_LIMITS.reply) return 'text_too_long';
  if (_pmStr(row.want_date) && !_pmIsDate(row.want_date)) return 'bad_date';
  if (_pmStr(row.appt_date) && !_pmIsDate(row.appt_date)) return 'bad_date';
  if (_pmStr(row.appt_time) && !/^([01]\d|2[0-3]):[0-5]\d$/.test(_pmStr(row.appt_time))) return 'bad_time';
  if (_pmStr(row.appt_time) && !_pmStr(row.appt_date)) return 'bad_date';
  const st = _pmStr(row.status) || 'open';
  if (!PMSG_STATUSES.includes(st)) return 'bad_status';
  if (st === 'scheduled' && (kind !== 'appointment' || !_pmStr(row.appt_date))) return 'appt_required';
  return '';
}
function cnoteIssue(row) {
  if (!_pmPos(row.student_id)) return 'student_required';
  const k = _pmStr(row.kind) || 'session';
  if (!CNOTE_KINDS.includes(k)) return 'bad_kind';
  if (_pmStr(row.date) && !_pmIsDate(row.date)) return 'bad_date';
  const t = _pmStr(row.text);
  if (!t && k === 'session') return 'text_required';
  if (t.length > PMSG_LIMITS.note) return 'text_too_long';
  if (k === 'guidance' && !GUIDANCE_TRACKS.includes(_pmStr(row.track))) return 'bad_track';
  if (row.scores != null && k !== 'guidance') return 'bad_guidance';
  return guidanceIssue(row.scores);
}
function pmsgRecipient(row) {
  const me = Number(S.user && S.user.id);
  if (S.role === 'manager') return true;
  if (S.role === 'teacher') return row.to === 'teacher' && Number(row.teacher_id) === me;
  if (S.role === 'counselor') return row.to === 'counselor';
  return false;
}
/* دبیرهای کلاس فرزند از برنامهٔ هفتگی — ولی نام دبیر را نمی‌بیند، «دبیرِ <درس>» را می‌بیند */
function pmsgTeachersOf(k) {
  const by = new Map();
  for (const s of list('schedule')) {
    if (!k || Number(s.class_id) !== Number(k.class_id) || !s.teacher_id) continue;
    const t = Number(s.teacher_id);
    if (!by.has(t)) by.set(t, new Set());
    const n = (byId('subjects', s.subject_id) || {}).name;
    if (n) by.get(t).add(n);
  }
  return [...by.entries()].map(([id, subs]) => ({ id, label: subs.size ? 'دبیرِ ' + [...subs].sort().join('، ') : 'دبیر' }))
    .sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
}
function pmsgToLabel(m) {
  if (m.to !== 'teacher') return PMSG_TO_FA[m.to] || m.to || '';
  const subs = new Set(list('schedule').filter(s => Number(s.teacher_id) === Number(m.teacher_id))
    .map(s => (byId('subjects', s.subject_id) || {}).name).filter(Boolean));
  return subs.size ? 'دبیرِ ' + [...subs].sort().join('، ') : 'دبیر';
}
function pmsgSorted(rows) {
  return rows.filter(m => !m.deleted).sort((a, b) =>
    (a.status === 'open' || !a.status ? 0 : 1) - (b.status === 'open' || !b.status ? 0 : 1) ||
    String(b.created_at || '').localeCompare(String(a.created_at || '')) || Number(b.id) - Number(a.id));
}
function pmsgRowHtml(m, opts) {
  const o = opts || {};
  const st = m.status || 'open';
  const who = o.showStudent ? esc((byId('users', m.student_id) || {}).name || '') + ' · ' : '';
  return `<div class="item" data-pmsg-row="${m.id}"><div class="grow">
    <div class="t">${who}${esc(PMSG_KIND_FA[m.kind] || 'پیام')} به ${esc(pmsgToLabel(m))}</div>
    <div class="small" style="white-space:pre-wrap;margin-top:2px">${esc(m.text || '')}</div>
    ${m.want_date ? `<div class="small muted">روز دلخواه: ${esc(jdate(m.want_date))}</div>` : ''}
    ${m.reply ? `<div class="small" style="margin-top:4px;white-space:pre-wrap">↩️ ${esc(m.reply)}</div>` : ''}
    ${st === 'scheduled' && m.appt_date ? `<div class="small" data-pmsg-appt="${m.id}" style="margin-top:4px">📅 وقت ملاقات: <b>${esc(jdate(m.appt_date))}${m.appt_time ? ' ساعت ' + esc(fa(m.appt_time)) : ''}</b></div>` : ''}
    ${o.canReply && st !== 'closed' ? `<button class="btn sm" style="margin-top:6px" data-act="pmsg-reply" data-id="${m.id}">پاسخ / تعیین وضعیت</button>` : ''}
  </div>${badge(PMSG_STATUS_FA[st] || st, st === 'open' ? 'amber' : st === 'closed' ? '' : 'green')}</div>`;
}
/* کارت پیام‌ها در صفحهٔ فرزند (ولی) */
function pmsgThreadsCard(k) {
  const rows = pmsgSorted(list('parent_msgs').filter(m => Number(m.student_id) === Number(k.id)));
  const can = S.role === 'parent';
  return card(`<div class="row between"><b data-child="msgs">💬 پیام و وقت ملاقات</b>
      ${can ? `<button class="btn sm primary" data-act="pmsg-add" data-id="${k.id}">+ پیام / درخواست ملاقات</button>` : ''}</div>
    <div class="small muted" style="margin-top:4px">به مدرسه، دبیرِ یک درس یا مشاور بنویسید؛ پاسخ همین‌جا می‌آید. هر دو ولیِ دانش‌آموز این گفتگوها را می‌بینند.</div>
    ${rows.length ? `<div class="list" style="margin-top:8px">${rows.map(m => pmsgRowHtml(m)).join('')}</div>` : '<div class="small muted" style="margin-top:8px">هنوز پیامی نفرستاده‌اید.</div>'}`, 'tight');
}

/* صندوق گیرنده‌ها: مدیر همه، دبیر پیام‌های خودش، مشاور «به مشاور» */
PAGES.pmsgs = () => {
  if (!['manager', 'teacher', 'counselor'].includes(S.role)) return pageHead('پیام اولیا') + empty('دسترسی ندارید.');
  const rows = pmsgSorted(list('parent_msgs').filter(pmsgRecipient));
  const open = rows.filter(m => (m.status || 'open') === 'open').length;
  const title = S.role === 'counselor' ? 'پیام و وقت ملاقات' : 'پیام اولیا';
  return `${pageHead(title, fa(open) + ' پیامِ بی‌پاسخ', S.role === 'counselor' ? `<button class="btn sm primary" data-act="pmsg-add">+ تعیین وقت برای اولیا</button>` : '')}
  ${rows.length ? card(`<div class="list" data-pmsg-list="1">${rows.map(m => pmsgRowHtml(m, { showStudent: true, canReply: true })).join('')}</div>`, 'tight')
    : empty(S.role === 'teacher' ? 'پیامی از اولیا برای شما نیامده است.' : 'پیامی نیامده است.')}`;
};

/* ردیف ۱۹۷ (F29): میز مشاور — همهٔ دانش‌آموزان (جستجو با نام) → پروندهٔ فقط‌خواندنی + یادداشت‌ها */
PAGES.cstudents = () => {
  if (S.role !== 'counselor' && S.role !== 'manager') return pageHead('دانش‌آموزان') + empty('دسترسی ندارید.');
  const q = String(S.cq || '').trim();
  const rows = sortBy(list('users').filter(u => rosterStudent(u) && !u.deleted && (!q || String(u.name || '').includes(q))), 'name');
  return `${pageHead('دانش‌آموزان', fa(rows.length) + ' نفر')}
  <div class="card tight"><input class="input" id="cq-search" data-focus-key="cq-search" data-search="cq" placeholder="جستجوی نام…" value="${esc(q)}"></div>
  ${rows.length ? card(`<div class="list" data-cst-list="1">${rows.slice(0, 300).map(u => `<a class="item" href="#/cstudent/${u.id}" data-cst-row="${u.id}"><div class="grow">
    <div class="t">${esc(u.name || '')}</div><div class="s">${esc([(byId('classes', u.class_id) || {}).name, u.grade, u.branch].filter(Boolean).join(' · '))}</div></div><span class="small muted">پرونده ←</span></a>`).join('')}</div>`, 'tight')
    : empty('دانش‌آموزی پیدا نشد.')}`;
};
PAGES.cstudent = (params) => {
  if (S.role !== 'counselor' && S.role !== 'manager') return pageHead('پرونده') + empty('دسترسی ندارید.');
  const k = byId('users', Number((params || [])[0]));
  if (!k || k.role !== 'student') return pageHead('پرونده') + empty('دانش‌آموز پیدا نشد.');
  const cls = byId('classes', k.class_id) || {};
  const grades = list('grades').filter(g => Number(g.student_id) === Number(k.id));
  const att = list('attendance').filter(a => Number(a.student_id) === Number(k.id));
  const pct = att.length ? Math.round(att.filter(a => a.status === 'present').length / att.length * 100) : null;
  const n = st => att.filter(a => a.status === st).length;
  const rc = reportCardOf(grades);
  const avg = meanOrNull(grades.map(gradeAvgScore));
  const notes = list('counselor_notes').filter(x => !x.deleted && Number(x.student_id) === Number(k.id))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || Number(b.id) - Number(a.id));
  const isC = S.role === 'counselor';
  return `${pageHead(k.name, [cls.name, k.grade, k.branch].filter(Boolean).join(' · '), `<a class="btn sm" href="#/cstudents">بازگشت</a>`)}
  <div class="grid">${statCard('✅', pct == null ? '—' : fa(pct) + '٪', 'حضور', pct == null ? '' : pct >= 90 ? 'green' : 'amber')}
    ${statCard('🎓', avg == null ? '—' : fa1(avg), 'معدل', avg == null ? '' : avg >= 12 ? 'green' : 'amber')}
    ${statCard('⏰', fa(n('absent')) + ' / ' + fa(n('late')), 'غیبت / تأخیر')}</div>
  ${card(`<b>کارنامه</b>${rc.length ? `<div class="table-wrap" data-cst="report-card" style="margin-top:8px"><table><thead><tr><th>عنوان درس</th><th>میانگین / ارزشیابی</th></tr></thead><tbody>
    ${rc.map(r => `<tr><td>${esc(r.subject)}</td><td><b>${esc(r.value)}</b></td></tr>`).join('')}</tbody></table></div>` : '<div class="small muted" style="margin-top:8px">هنوز نمره‌ای ثبت نشده.</div>'}`, 'tight')}
  ${disciplineCard(new Set([Number(k.id)]), { key: 'cstudent' })}
  ${isC ? card(`<div class="row between"><b data-cst="notes">🗂️ یادداشت‌های مشاوره (فقط شما می‌بینید)</b>
      <div class="row" style="gap:6px"><button class="btn sm" data-act="pmsg-add" data-id="${k.id}">📅 وقت برای اولیا</button>
      <button class="btn sm primary" data-act="cnote-add" data-id="${k.id}">+ یادداشت</button></div></div>
    ${notes.length ? `<div class="list" style="margin-top:8px">${notes.map(x => `<div class="item" data-cnote-row="${x.id}"><div class="grow">
      <div class="t">${esc(CNOTE_KIND_FA[x.kind || 'session'] || '')}${x.track ? ' · رشتهٔ پیشنهادی: <b>' + esc(x.track) + '</b>' : ''}${guidanceTotal(x.scores) != null ? ' · <span data-guidance-total>امتیاز هدایت: <b>' + fa(guidanceTotal(x.scores)) + '</b> از ۱۰۰</span>' : ''}</div>
      <div class="small" style="white-space:pre-wrap">${esc(x.text || x.note || '')}</div></div>${badge(jdate(x.date || ''), '')}</div>`).join('')}</div>`
      : '<div class="small muted" style="margin-top:8px">یادداشتی ثبت نشده.</div>'}`, 'tight') : ''}`;
};

function actPmsgAdd(pick) {
  if (S.role === 'counselor') {
    const studs = sortBy(list('users').filter(u => rosterStudent(u) && !u.deleted), 'name');
    S.modalTitle = 'تعیین وقت ملاقات برای اولیا';
    return modal(`<form data-form="pmsg">
      <label class="field"><span>دانش‌آموز</span><select class="input" name="student_id" required>
        <option value="">— انتخاب —</option>${studs.map(k => `<option value="${k.id}" ${Number(k.id) === Number(pick) ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select></label>
      <label class="field"><span>روز ملاقات</span>${jalaliDateControl('appt_date', todayISO(), { required: true })}</label>
      <label class="field"><span>ساعت (اختیاری)</span><input class="input" name="appt_time" placeholder="10:30" dir="ltr"></label>
      <label class="field"><span>موضوع</span><textarea class="input" name="text" required maxlength="${PMSG_LIMITS.text}" placeholder="مثلاً جلسهٔ هدایت تحصیلی"></textarea></label>
      <button class="btn primary block">ثبت وقت</button></form>`);
  }
  const k = byId('users', Number(pick)) || myChildren()[0];
  if (!k) return toast('برای حساب شما فرزندی ثبت نشده است', 'err');
  const teachers = pmsgTeachersOf(k);
  S.modalTitle = 'پیام / درخواست ملاقات — ' + (k.name || '');
  modal(`<form data-form="pmsg"><input type="hidden" name="student_id" value="${k.id}">
    <label class="field"><span>به</span><select class="input" name="to" required>
      ${PMSG_TO.map(t => `<option value="${t}">${esc(PMSG_TO_FA[t])}</option>`).join('')}</select></label>
    <label class="field"><span>دبیر (اگر «دبیر» را انتخاب کرده‌اید)</span><select class="input" name="teacher_id">
      <option value="">—</option>${teachers.map(t => `<option value="${t.id}">${esc(t.label)}</option>`).join('')}</select></label>
    <label class="field"><span>نوع</span><select class="input" name="kind">
      ${PMSG_KINDS.map(t => `<option value="${t}">${esc(PMSG_KIND_FA[t])}</option>`).join('')}</select></label>
    <label class="field"><span>روز دلخواه برای ملاقات (اختیاری)</span>${jalaliDateControl('want_date', '', {})}</label>
    <label class="field"><span>متن</span><textarea class="input" name="text" required maxlength="${PMSG_LIMITS.text}"></textarea></label>
    <div class="small muted">وقت ملاقات با مدرسه یا مشاور است؛ با دبیر فقط پیام.</div>
    <button class="btn primary block" style="margin-top:8px">فرستادن</button></form>`);
}
function actPmsgReply(id) {
  const m = byId('parent_msgs', Number(id));
  if (!m || !pmsgRecipient(m)) return;
  const canSched = m.kind === 'appointment' && (S.role === 'counselor' || S.role === 'manager');
  S.modalTitle = 'پاسخ به ' + ((byId('users', m.student_id) || {}).name || 'اولیا');
  modal(`<form data-form="pmsg-reply"><input type="hidden" name="id" value="${m.id}">
    <div class="small" style="white-space:pre-wrap;margin-bottom:8px">${esc(m.text || '')}</div>
    <label class="field"><span>پاسخ</span><textarea class="input" name="reply" maxlength="${PMSG_LIMITS.reply}">${esc(m.reply || '')}</textarea></label>
    <label class="field"><span>وضعیت</span><select class="input" name="status">
      <option value="answered">${PMSG_STATUS_FA.answered}</option>
      ${canSched ? `<option value="scheduled" ${m.status === 'scheduled' ? 'selected' : ''}>${PMSG_STATUS_FA.scheduled}</option>` : ''}
      <option value="closed">${PMSG_STATUS_FA.closed}</option></select></label>
    ${canSched ? `<label class="field"><span>روز ملاقات</span>${jalaliDateControl('appt_date', m.appt_date || m.want_date || '', {})}</label>
    <label class="field"><span>ساعت (اختیاری)</span><input class="input" name="appt_time" value="${esc(m.appt_time || '')}" placeholder="10:30" dir="ltr"></label>` : ''}
    <button class="btn primary block">ثبت</button></form>`);
}
function actCnoteAdd(pick) {
  const k = byId('users', Number(pick));
  if (!k || S.role !== 'counselor') return;
  S.modalTitle = 'یادداشت مشاوره — ' + (k.name || '');
  modal(`<form data-form="cnote"><input type="hidden" name="student_id" value="${k.id}">
    <label class="field"><span>نوع</span><select class="input" name="kind">
      ${CNOTE_KINDS.map(t => `<option value="${t}">${esc(CNOTE_KIND_FA[t])}</option>`).join('')}</select></label>
    <label class="field"><span>رشتهٔ پیشنهادی (برای هدایت تحصیلی)</span><select class="input" name="track">
      <option value="">—</option>${GUIDANCE_TRACKS.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}</select></label>
    <details data-guidance-scores><summary class="small">امتیاز رشته (هدایت تحصیلی، اختیاری — هر بخش ٪)</summary>
      ${Object.keys(GUIDANCE_WEIGHTS).map(g => `<label class="field"><span>${esc(GUIDANCE_PART_FA[g])} — وزن ${fa(GUIDANCE_WEIGHTS[g])}</span><input class="input ltr" name="g_${g}" inputmode="decimal" placeholder="۰ تا ۱۰۰"></label>`).join('')}
      <div class="small muted">امتیاز = Σ (درصد هر بخش × وزن) ÷ ۱۰۰ — وقتی هر شش بخش پر شود.</div></details>
    <label class="field"><span>روز</span>${jalaliDateControl('date', todayISO(), {})}</label>
    <label class="field"><span>شرح</span><textarea class="input" name="text" maxlength="${PMSG_LIMITS.note}"></textarea></label>
    <button class="btn primary block">ثبت</button></form>`);
}

/* ══════════════ صف ارجاع مشاور (ردیف ۱۸۷ — تعریفِ p2) ══════════════
   مدیر/معاون دانش‌آموز را ارجاع می‌دهد؛ مشاور فقط همین صف را می‌بیند: نام، پایه/رشته،
   علت و الگوی حضورِ ۳۰ روز اخیر — نه نمره و نه پروندهٔ کامل. */
function crefPattern(studentId) {
  const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const rows = list('attendance').filter(a => Number(a.student_id) === Number(studentId) && String(a.date || '') >= since);
  const n = st => rows.filter(a => a.status === st).length;
  return { absent: n('absent'), late: n('late'), exit: n('early_exit') };
}
PAGES.cqueue = () => {
  if (S.role !== 'manager' && S.role !== 'counselor') return pageHead('صف ارجاع') + empty('دسترسی ندارید.');
  const isMgr = S.role === 'manager';
  const refs = list('counselor_refs').slice().sort((a, b) =>
    (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) ||
    String(b.referred_at || '').localeCompare(String(a.referred_at || '')));
  const open = refs.filter(r => r.status === 'open').length;
  const rows = refs.map(r => {
    const st = byId('users', r.student_id) || {};
    const p = crefPattern(r.student_id);
    const who = [st.grade, st.branch].filter(Boolean).join(' · ');
    return card(`<div class="row between"><b>${esc(st.name || ('دانش‌آموز ' + fa(r.student_id)))}</b>
        ${badge(r.status === 'open' ? 'باز' : 'پیگیری شد', r.status === 'open' ? 'amber' : 'green')}</div>
      <div class="small muted">${esc(who)}${who ? ' · ' : ''}ارجاع: ${esc(jdate(String(r.referred_at || '').slice(0, 10)))}</div>
      <div class="small" style="margin-top:4px">${esc(r.reason || '')}</div>
      <div class="small muted" style="margin-top:4px">۳۰ روز اخیر: غیبت ${fa(p.absent)} · تأخیر ${fa(p.late)} · خروج زودهنگام ${fa(p.exit)}</div>
      ${r.note ? `<div class="small" style="margin-top:4px">📝 ${esc(r.note)}</div>` : ''}
      ${r.status === 'open' ? `<div class="row" style="margin-top:8px;gap:8px">
        <button class="btn sm primary" data-act="cref-done" data-id="${r.id}">پیگیری شد</button></div>` : ''}`, 'tight');
  }).join('');
  return `${pageHead('صف ارجاع', fa(open) + ' ارجاعِ باز', isMgr ? `<button class="btn sm primary" data-act="cref-add">+ ارجاع به مشاور</button>` : '')}
  ${rows || empty(isMgr ? 'هنوز دانش‌آموزی به مشاور ارجاع نشده است.' : 'دانش‌آموزی به شما ارجاع نشده است.')}`;
};

function actCrefAdd(pick, presetReason) {
  /* ردیف ۱۸۷ (F19): دبیر فقط دانش‌آموزانِ کلاس‌های خودش */
  /* ردیف ۲۲۳: «ارجاع خودکار» — علت از سیگنال‌های تحلیل خودکار پر می‌شود؛ مدیر/دبیر فقط تأیید می‌کند */
  const preset = String(presetReason || '').trim();
  const mine = S.role === 'teacher' ? myTeachClassIds() : null;
  /* ردیف ۲۱۲: دبیر دانش‌آموز گروه «پایه + رشته»ٔ کلاس‌های خودش را هم می‌بیند */
  const inScope = u => !mine || mine.has(Number(u.class_id))
    || [...mine].some(id => placeMemberOfClass(byId('classes', id), u));
  const studs = sortBy(list('users').filter(u => rosterStudent(u) && inScope(u)), 'name');
  S.modalTitle = 'ارجاع به مشاور';
  modal(`<form data-form="cref">
    <label class="field"><span>دانش‌آموز</span><select class="input" name="student_id" required>
      <option value="">— انتخاب —</option>${studs.map(k => `<option value="${k.id}" ${Number(k.id) === Number(pick) ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}
    </select></label>
    <label class="field"><span>علت ارجاع</span><textarea class="input" name="reason" required placeholder="مثلاً تأخیر مکرر در این ماه">${esc(preset)}</textarea></label>
    <button class="btn primary block">ثبت ارجاع</button>
  </form>`);
}

/* ردیف ۱۹۷ (Q02 / F25، F28): مرخصی کامل — روزانه (یک روز یا بازه) یا ساعتی (خروج زودهنگام /
   ورود دیرتر)، نوع، و پیوست گواهی. همان قواعد packages/payesh_sync/lib/src/leave_spec.dart و
   server/policy.js `leaveIssue`. */
const LEAVE_TYPES = [['sick', 'استعلاجی (بیماری)'], ['family', 'خانوادگی'], ['personal', 'شخصی / ضروری'], ['travel', 'سفر'], ['other', 'سایر']];
const LEAVE_MAX_DAYS = 31;
const LEAVE_ATTACH_MAX = 60000;
const LEAVE_ISSUE_FA = {
  bad_date: 'تاریخ را درست انتخاب کنید',
  bad_range: 'تاریخ پایان نباید پیش از تاریخ شروع باشد',
  range_too_long: 'هر درخواست حداکثر ۳۱ روز است',
  bad_kind: 'نوع مرخصی (روزانه/ساعتی) درست نیست',
  bad_time: 'ساعت شروع و پایان را درست بنویسید (مثلاً ۱۰:۰۰ تا ۱۲:۳۰)',
  bad_type: 'نوع مرخصی شناخته نشد',
  reason_too_long: 'علت بیش از ۵۰۰ نویسه است',
  bad_attachment: 'پیوست باید عکس (JPG/PNG) و کم‌حجم باشد',
  leave_decided: 'این درخواست بررسی شده و دیگر تغییر نمی‌کند',
  approval_denied: 'تأیید یا رد مرخصی فقط با مدیر/معاون است',
};
function leaveIsoOk(v) {
  const t = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
  const d = new Date(t + 'T00:00:00Z');
  return isNaN(d) || d.toISOString().slice(0, 10) !== t ? null : d;
}
function leaveIssue(d) {
  const from = leaveIsoOk(d.date);
  if (!from) return 'bad_date';
  const kind = String(d.kind || 'day');
  if (kind !== 'day' && kind !== 'hours') return 'bad_kind';
  const to = String(d.date_to || '');
  if (kind === 'day' && to) {
    const t = leaveIsoOk(to);
    if (!t) return 'bad_date';
    if (t < from) return 'bad_range';
    if (Math.round((t - from) / 86400000) + 1 > LEAVE_MAX_DAYS) return 'range_too_long';
  }
  if (kind === 'hours') {
    const hm = /^([01]\d|2[0-3]):[0-5]\d$/;
    const a = String(d.time_from || ''), b = String(d.time_to || '');
    if (!hm.test(a) || !hm.test(b) || a >= b) return 'bad_time';
    if (to && to !== String(d.date)) return 'bad_range';
  }
  if (d.type && !LEAVE_TYPES.some(([k]) => k === d.type)) return 'bad_type';
  if (String(d.reason || '').trim().length > 500) return 'reason_too_long';
  const att = String(d.attachment || '');
  if (att && (att.length > LEAVE_ATTACH_MAX || !/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(att))) return 'bad_attachment';
  return null;
}
function leaveDays(l) {
  const a = leaveIsoOk(l.date), b = leaveIsoOk(l.date_to);
  return a && b && b >= a ? Math.round((b - a) / 86400000) + 1 : 1;
}
function leaveWhenFa(l) {
  if (l.kind === 'hours') return `${jdate(l.date)} · ساعت ${fa(l.time_from || '')} تا ${fa(l.time_to || '')}`;
  if (l.date_to && l.date_to !== l.date) return `${jdate(l.date)} تا ${jdate(l.date_to)} (${fa(leaveDays(l))} روز)`;
  return jdate(l.date);
}
function leaveTypeFa(t) { const x = LEAVE_TYPES.find(([k]) => k === t); return x ? x[1] : ''; }
function leaveCovers(l, iso) {
  if (!l || !l.date) return false;
  const to = (l.kind === 'hours' || !l.date_to) ? l.date : l.date_to;
  return iso >= l.date && iso <= to;
}
function leaveApprovedOn(sid, iso) {
  const ls = list('leaves').filter(l => Number(l.student_id) === Number(sid) && l.status === 'approved' && leaveCovers(l, iso));
  return ls.find(l => l.kind !== 'hours') || ls[0] || null;
}
function leaveTagFa(l) {
  if (l.kind === 'hours') return 'مرخصی ساعتی ' + fa(l.time_from || '') + ' تا ' + fa(l.time_to || '');
  return l.type ? 'مرخصی (' + leaveTypeFa(l.type).split(' ')[0] + ')' : 'مرخصی';
}
function attDefaultStatus(sid, iso) {
  const l = leaveApprovedOn(sid, iso);
  return l && l.kind !== 'hours' ? 'excused' : 'present';
}
function leavePendingCount() { return list('leaves').filter(l => !l.status || l.status === 'pending').length; }

PAGES.leaves = () => {
  /* ردیف ۱۸۷: تأیید/رد مرخصی فقط با مدیر/معاون (server/policy.js) */
  const canManage = S.role === 'manager';
  const mine = S.role === 'parent' ? myChildren().map(k => Number(k.id)) : [Number(S.user.id)];
  let rows = list('leaves');
  if (!canManage) rows = rows.filter(l => mine.includes(Number(l.student_id)));
  /* ردیف ۱۹۷: «در انتظار» همیشه بالا، بعد تازه‌ترین روز */
  const pend = l => (!l.status || l.status === 'pending') ? 0 : 1;
  rows = rows.sort((a, b) => pend(a) - pend(b) || String(b.date || '').localeCompare(String(a.date || '')) || String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const waiting = rows.filter(l => pend(l) === 0).length;
  const sub = fa(rows.length) + ' درخواست' + (waiting ? ' · ' + fa(waiting) + ' در انتظار' : '');
  return `${pageHead('مرخصی و غیبت موجه', sub, `<button class="btn sm primary" data-act="leave-add" aria-label="${canManage ? 'ثبت مرخصی' : 'درخواست مرخصی'}">${canManage ? '+ ثبت مرخصی' : '+ درخواست'}</button>`)}
  ${rows.length ? rows.map(l => card(`<div class="row between"><b>${esc((byId('users', l.student_id) || {}).name || '')}</b>
      ${badge(l.status === 'approved' ? 'تأییدشده' : l.status === 'rejected' ? 'رد شده' : 'در انتظار', l.status === 'approved' ? 'green' : l.status === 'rejected' ? 'red' : 'amber')}</div>
    <div class="small muted" data-leave-when="${l.id}">${esc(leaveWhenFa(l))}${l.type ? ' · ' + esc(leaveTypeFa(l.type)) : ''}${l.reason ? ' · ' + esc(l.reason) : ''}</div>
    ${l.attachment ? `<div style="margin-top:6px"><button class="btn sm ghost" data-act="leave-att" data-id="${l.id}">📎 دیدن گواهی پیوست</button></div>` : ''}
    ${canManage ? `<div class="row" style="gap:8px;margin-top:8px">
      <button class="btn sm" data-act="leave-set" data-id="${l.id}" data-status="approved">تأیید</button>
      <button class="btn sm ghost" data-act="leave-set" data-id="${l.id}" data-status="rejected">رد</button>
      <button class="btn sm ghost" style="color:#b91c1c" data-act="leave-delete" data-id="${l.id}">حذف</button>
    </div>` : ''}`)).join('') : empty('درخواستی ثبت نشده.')}`;
};

/* مشخصات شناسنامه‌ای و خانوادگی — همان فیلدهایی که از اکسل (یا فرم
   کاربر) ذخیره می‌شوند؛ هر کدام پر بود، نمایش داده می‌شود. */
function userDetailRows(u) {
  const rows = [];
  const add = (label, v) => {
    const t = (v === undefined || v === null) ? '' : String(v).trim();
    if (t && t !== '—') rows.push([label, t]);
  };
  add('تاریخ تولد', u.birth_date ? (typeof impIsoToJalali === 'function' ? impIsoToJalali(u.birth_date) : u.birth_date) : '');
  add('جنسیت', u.gender);
  add('شمارهٔ شناسنامه', [u.shenasname_seri, u.shenasname_serial].filter(x => x && String(x).trim()).join(' — '));
  add('نام پدر', u.father_name);
  add('کد ملی پدر', u.father_nid);
  add('همراه پدر', u.father_phone);
  add('نام مادر', u.mother_name);
  add('کد ملی مادر', u.mother_nid);
  add('همراه مادر', u.mother_phone);
  add('سرپرست', u.guardian);
  add('معدل سال گذشته', u.last_gpa != null ? fa(u.last_gpa) : '');
  add('درس‌های تجدیدی', u.failed_count != null ? fa(u.failed_count) : '');
  add('حمایتی', u.covered);
  add('نوع حمایت', u.org_type);
  add('درصد حمایت', u.org_percent != null ? fa(u.org_percent) + '٪' : '');
  add('استعداد', u.talent);
  add('تلفن ثابت', u.landline);
  add('شمارهٔ همراه', u.phone);
  add('کد ملی', u.national_id);
  add('محل سکونت', [u.residence, u.village].filter(x => x && String(x).trim() && String(x).trim() !== '—').join(' — '));
  add('وضعیت سکونت', u.residence_status);
  add('نشانی', u.address);
  add('خواهر', u.sisters != null ? fa(u.sisters) : '');
  add('برادر', u.brothers != null ? fa(u.brothers) : '');
  add('پایه', u.grade);
  add('رشته', u.field);
  add('تحصیلات پدر', u.father_edu);
  add('شغل پدر', u.father_job);
  add('وضعیت حیات پدر', u.father_alive);
  add('تحصیلات مادر', u.mother_edu);
  add('شغل مادر', u.mother_job);
  add('وضعیت حیات مادر', u.mother_alive);
  add('همراه سرپرست', u.guardian_phone);
  add('وضعیت حیات سرپرست', u.guardian_alive);
  add('مدرک', u.degree);
  add('درس تخصصی', u.subject);
  return rows;
}

PAGES.record = () => {
  const k = S.user;
  const grades = list('grades').filter(g => Number(g.student_id) === Number(k.id));
  const att = list('attendance').filter(a => Number(a.student_id) === Number(k.id));
  const pct = att.length ? Math.round(att.filter(a => a.status === 'present').length / att.length * 100) : null;
  const details = userDetailRows(k);
  /* ردیف ۱۹۷ (Q12 / F21): معدل و کارنامه — هر درس یک سطر: میانگین نمره‌های عددی (یک رقم اعشار)
     وگرنه آخرین نمرهٔ توصیفی؛ معدل = میانگین درس‌های عددی، نبودِ نمره = «—» */
  const rc = reportCardOf(grades);
  const avg = meanOrNull(grades.map(gradeAvgScore));
  return `${pageHead('پروندهٔ من', (byId('classes', k.class_id) || {}).name || '')}
  <div class="grid">${statCard('✅', pct == null ? '—' : fa(pct) + '٪', 'حضور', pct == null ? '' : pct >= 90 ? 'green' : 'amber')}
    ${statCard('📝', fa(grades.length), 'نمره')}
    <span data-rec="average">${statCard('🎓', avg == null ? '—' : fa1(avg), 'معدل', avg == null ? '' : avg >= 12 ? 'green' : 'amber')}</span></div>
  ${insightsCard(k.id)}
  ${card(`<b>کارنامه</b>${rc.length ? `<div class="table-wrap" data-rec="report-card" style="margin-top:8px"><table><thead><tr><th>عنوان درس</th><th>میانگین / ارزشیابی</th></tr></thead><tbody>
    ${rc.map(r => `<tr><td>${esc(r.subject)}</td><td><b>${esc(r.value)}</b></td></tr>`).join('')}</tbody></table></div>`
    : '<div class="small muted" data-rec="report-empty" style="margin-top:8px">هنوز نمره‌ای ثبت نشده.</div>'}`, 'tight')}
  ${disciplineCard(new Set([Number(k.id)]), { key: 'record' })}
  ${details.length ? card(`<b>مشخصات</b><div class="table-wrap" style="margin-top:8px"><table><tbody>
    ${details.map(([l, v]) => `<tr><td class="small muted" style="width:40%">${esc(l)}</td><td class="small">${esc(fa(v))}</td></tr>`).join('')}
  </tbody></table></div>`) : ''}
  ${card(`<div class="table-wrap"><table><thead><tr><th>درس</th><th>نمره</th><th>وضعیت</th></tr></thead><tbody>
    ${grades.map(g => `<tr><td>${esc((byId('subjects', g.subject_id) || {}).name || '')}${moduleOfTerm(g.term) ? ' — ' + esc(g.term) : ''}</td><td><b>${esc(gradeValueText(g))}</b></td>
      <td>${badge(g.status === 'approved' ? 'تأییدشده' : 'در انتظار', g.status === 'approved' ? 'green' : 'amber')}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">—</td></tr>'}
  </tbody></table></div>`)}`;
};

/* ردیف ۱۹۷ (Q12 / F21): کارنامهٔ دانش‌آموز — همتای StudentRecord.reportCard در Dart */
function fa1(n) { return fa(n.toFixed(1)).replace('.', '٫'); }
/* همتای averageScore در grade_scheme.dart: توصیفی و پودمانی عدد معدل ندارند */
function gradeAvgScore(g) {
  if (!g || g.kind === 'descriptive' || g.kind === 'module') return null;
  if (g.score == null || String(g.score).trim() === '') return null;
  const v = Number(g.score);
  return Number.isFinite(v) ? v : null;
}
function meanOrNull(vals) {
  const v = vals.filter(x => x != null);
  return v.length ? v.reduce((t, x) => t + x, 0) / v.length : null;
}
function reportCardOf(grades) {
  const by = new Map();
  for (const g of grades) {
    const name = (byId('subjects', g.subject_id) || {}).name || '—';
    if (!by.has(name)) by.set(name, []);
    by.get(name).push(g);
  }
  return [...by.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map(subject => {
    const gs = by.get(subject);
    /* ردیف ۱۹۷ (Q13 / F39، F40): شهریور در میانگین نمی‌آید — جای پایانی را می‌گیرد؛ «غ»، تجدیدی،
       قبول در شهریور / مردود و نمرهٔ نهایی کشوری کنار نمره نوشته می‌شوند */
    const c = courseFinalOf(gs);
    let num = meanOrNull(gs.filter(g => String(g.term) !== RETAKE_TERM).map(gradeAvgScore));
    if (c.outcome.status === 'pass_retake' || c.outcome.status === 'failed') num = c.outcome.score;
    const notes = [];
    if (c.national != null) notes.push('نهایی کشوری ' + fa1(c.national));
    if (OUTCOME_FA[c.outcome.status]) notes.push(OUTCOME_FA[c.outcome.status]);
    if (gs.some(g => g.absent === 'unexcused')) notes.push('غ');
    const base = num != null ? fa1(num) : gradeValueText(gs[gs.length - 1]);
    return { subject, num, status: c.outcome.status, value: notes.length ? base + ' · ' + notes.join(' · ') : base };
  });
}

/* ردیف ۱۹۷ (Q12 / F21): خانهٔ دانش‌آموز = «امروز» + تکلیف‌های باز + امتحان‌های پیش رو + آخرین انضباط.
   پرونده (معدل، کارنامه، انضباط کامل) دیگر این‌جا تکرار نمی‌شود — صفحهٔ «پروندهٔ من» است. */
function studentHome() {
  const k = S.user || {};
  const today = todayISO();
  const cls = k.class_id ? new Set([Number(k.class_id)]) : new Set();
  const open = homeworkFor(cls).filter(h => !h.due || String(h.due) >= today);
  return studentHomeCard()
    + `<div data-home="homework">${homeworkCard(cls, { limit: 6, rows: open })}</div>`
    + `<div data-home="exams">${studentExamsCard(myStudentExams(k))}</div>`
    + `<div data-home="discipline">${disciplineCard(new Set([Number(k.id)]), { limit: 3, key: 'home' })}</div>`;
}
function studentHomeCard() {
  const day = weekdayIndex();
  const cls = byId('classes', S.user.class_id) || {};
  const grade = String(S.user.grade || cls.grade || '').trim();
  const branch = String(S.user.branch || cls.branch || '').trim();
  const activeDays = typeof schedWorkDays === 'function' ? schedWorkDays() : [0, 1, 2, 3, 4, 5];
  const rows = list('schedule').filter(s => activeDays.includes(Number(day)) && Number(s.weekday) === day && (
    (Number(s.class_id) && Number(s.class_id) === Number(S.user.class_id)) ||
    (grade && String(s.grade || '').trim() === grade && String(s.branch || '').trim() === branch)
  ));
  const bells = new Map(pageBellRows().map(b => [Number(b.order), b]));
  const cur = currentBell();
  return `${pageHead('امروز', J_DAYS[day] + '، ' + jdate(todayISO()), `<button class="btn sm" data-act="sync">🔄</button>`)}
  ${cur ? card(`<div class="small muted">زنگ جاری</div><b>${esc(cur.start)} – ${esc(cur.end)}</b>`) : ''}
  ${card(`<b>برنامهٔ امروز</b><div class="list" style="margin-top:8px">
    ${rows.map(s => { const b = bells.get(Number(s.bell_order)) || {}; const subj = byId('subjects', s.subject_id) || {}; const t = byId('users', s.teacher_id) || {};
      return `<div class="item"><div style="width:56px" class="small"><b>${esc(b.start || '')}</b></div><div class="grow"><div class="t">${esc(subj.name || '')}</div><div class="s">${esc(t.name || '')}</div></div></div>`;
    }).join('') || '<div class="muted small">برنامه‌ای نیست.</div>'}
  </div>`)}`;
}

/* ══════════════ سیستم ══════════════ */
/* ══════════════ مدیر: شبکه و دسترسی ══════════════ */
/* ── کارت «دسترسی از هر اینترنتی» ──────────────────────────────────
   همهٔ کاربران اینترنت خودشان را دارند؛ پس مدرسه باید یک آدرس عمومی
   ثابت داشته باشد. تونل از خود سیستم مدرسه به بیرون باز می‌شود. */
function publicAccessCard(n) {
  const p = n.public || {};
  const ts = (p.tailscale || {});
  const on = !!p.public_url;
  const busy = S.tunnelBusy;
  let state;
  if (on) {
    state = badge('فعال — ' + (/ts\.net$/.test(p.public_url) ? 'Tailscale' : 'دستی'), 'green');
  } else if (ts.installed && !ts.logged_in) {
    state = badge('Tailscale نصب است، وارد نشده', 'amber');
  } else if (!ts.installed) {
    state = badge('ابزاری نصب نیست', 'red');
  } else {
    state = badge('خاموش', 'amber');
  }

  let body;
  if (on) {
    body = `<div class="small muted" style="margin-top:8px">آدرس شما، از هر اینترنتی (خانه، مسافرت، موبایل) کار می‌کند:</div>
      <div class="ltr" style="background:var(--soft);padding:10px;border-radius:8px;margin-top:6px;font-weight:700;word-break:break-all">${esc(p.public_url)}</div>
      <div class="row" style="margin-top:10px;flex-wrap:wrap;gap:6px">
        <button class="btn sm" data-act="copy-url" data-id="${esc(p.public_url)}">کپی آدرس</button>
        <button class="btn sm" data-act="tunnel-refresh">${busy ? '…' : 'بازبینی'}</button>
        <button class="btn sm ghost" data-act="tunnel-off">قطع دسترسی اینترنتی</button>
      </div>`;
  } else if (ts.installed && !ts.logged_in) {
    body = `<div class="small muted" style="margin-top:8px">Tailscale نصب است ولی وارد حساب نشده. یک‌بار وارد شوید (مرورگر باز می‌شود) و بعد دکمهٔ فعال‌سازی را بزنید.</div>
      <div class="row" style="margin-top:10px;flex-wrap:wrap;gap:6px">
        <button class="btn sm primary" data-act="tunnel-login">ورود به Tailscale</button>
        <button class="btn sm" data-act="tunnel-refresh">بازبینی وضعیت</button>
      </div>`;
  } else if (ts.installed) {
    body = `<div class="small muted" style="margin-top:8px">Tailscale نصب و آماده است. با یک کلیک آدرس ثابت عمومی ساخته می‌شود (همان آدرسی که بعد از این، همه از هر اینترنتی وارد می‌شوند).</div>
      <div class="row" style="margin-top:10px;flex-wrap:wrap;gap:6px">
        <button class="btn sm primary" data-act="tunnel-enable">${busy ? 'در حال فعال‌سازی…' : 'فعال‌سازی آدرس عمومی'}</button>
        <button class="btn sm ghost" data-act="tunnel-refresh">بازبینی</button>
      </div>`;
  } else {
    body = `<ol class="small" style="margin:8px 0 0;padding-inline-start:18px;line-height:2">
        <li><a href="${esc(ts.download || TAILSCALE_WIN_URL)}" target="_blank">Tailscale</a> را روی همین سیستم نصب کنید (رایگان، بدون کارت بانکی).</li>
        <li>با حساب رایگان وارد شوید و برگردید؛ بقیه‌اش یک کلیک است.</li>
      </ol>
      <div class="row" style="margin-top:10px;flex-wrap:wrap;gap:6px">
        <button class="btn sm primary" data-act="tunnel-login">ورود / نصب Tailscale</button>
        <button class="btn sm ghost" data-act="tunnel-refresh">بازبینی</button>
      </div>`;
  }

  return card(`<div class="row between"><b>🌍 دسترسی از هر اینترنتی (تونل)</b>${state}</div>
    <div class="small muted" style="margin-top:6px">هیچ کاربری لازم نیست روی مودم مدرسه باشد: سیستم مدرسه یک تونل خروجی می‌سازد و همه با یک آدرس HTTPS ثابت وصل می‌شوند.</div>
    ${body}
    <div class="small muted" style="margin-top:10px">🔒 با فعال شدن آدرس عمومی، سرور از اینترنت دیده می‌شود: رمز عبور همهٔ کاربران را جدی بگیرید و دستگاه‌های ناشناس را از «دستگاه‌ها» باطل کنید.</div>`);
}

/* ردیف ۱۹۷ (Q13 / F14): صفحه‌های بسیار فنی (تونل/Tailscale، صندوقچهٔ آفلاین، CORS) برای مدیر مدرسه
   پشت «تنظیمات پیشرفته» — بسته به‌طور پیش‌فرض؛ کارهای روزمره (آدرس، QR، شبکهٔ محلی) بیرون می‌مانند. */
function advancedBox(id, inner) {
  const open = S.advOpen && S.advOpen[id] ? ' open' : '';
  return `<details class="card adv-box" data-adv="${esc(id)}"${open} style="margin-top:12px">
    <summary style="cursor:pointer;font-weight:600">⚙️ تنظیمات پیشرفته (فنی)</summary>
    <div class="small muted" style="margin:6px 0 4px">معمولاً لازم نیست؛ فقط اگر پشتیبانی یا راهنما گفت باز کنید.</div>
    ${inner}</details>`;
}

PAGES.network = () => {
  if (S.role !== 'manager') return pageHead('شبکه') + empty('دسترسی ندارید.');
  const pub = S.server.publicUrl || '';
  const n = S.network || {};
  const tun = n.tunnel || {};
  const status = !pub
    ? badge('تنظیم نشده', 'amber')
    : (tun.reachable ? badge('در دسترس از اینترنت', 'green') : badge('در دسترس نیست', 'red'));
  return `${pageHead('شبکه و دسترسی', 'هر کاربر اینترنت خودش را دارد؛ همه باید از یک آدرس ثابت وارد شوند',
    `<button class="btn sm" data-act="net-refresh">بازبینی</button>`)}
  ${card(`<div class="row between"><b>آدرس رسمی (HTTPS)</b>${status}</div>
    <div class="small muted" style="margin-top:8px">این آدرس را روی همهٔ گوشی‌ها و رایانه‌ها باز کنید. بدون آن، برنامه فقط داخل Wi-Fi مدرسه کار می‌کند.</div>
    <form data-form="network" style="margin-top:10px">
      <input class="input ltr" name="public_url" value="${esc(pub)}" placeholder="https://payesh.school.ts.net" inputmode="url" autocomplete="off">
      <button class="btn primary block" style="margin-top:8px">ذخیرهٔ آدرس</button>
    </form>
    ${tun.reachable ? `<div class="small muted" style="margin-top:8px">آخرین بررسی: ${esc(tun.latency_ms != null ? fa(tun.latency_ms) + ' میلی‌ثانیه' : '—')}${tun.same_server === false ? ' · ⚠ پاسخ از سرور دیگری آمد' : ''}</div>`
      : (tun.configured ? `<div class="small muted" style="margin-top:8px;color:var(--red,#b91c1c)">این آدرس از اینترنت باز نشد — سیستم مدرسه روشن و به اینترنت وصل باشد. (جزئیات فنی در «تنظیمات پیشرفته» پایین صفحه.)</div>` : '')}
  `)}
  ${pub ? card(`<div class="row between" style="align-items:flex-start">
      <div><b>کد QR برای نصب سریع</b>
        <div class="small muted" style="margin-top:6px">این کد را روی تخته بزنید یا در گروه بفرستید؛ با دوربین گوشی باز می‌شود.</div>
        <div class="row" style="margin-top:8px"><a class="btn sm" href="${esc(pub)}" target="_blank">باز کردن</a>
          <button class="btn sm" data-act="copy-url" data-id="${esc(pub)}">کپی آدرس</button></div>
      </div>
      <img alt="QR" src="/api/qr?text=${encodeURIComponent(pub)}&scale=6" style="width:150px;height:150px;border-radius:10px;background:#fff;padding:6px">
    </div>`) : ''}
  ${card(`<div class="row between" style="align-items:flex-start">
      <div><b>آدرس‌های شبکهٔ محلی</b>
        <div class="small muted" style="margin-top:6px">
          ${(n.lan_urls || []).map(u => `<div class="ltr">${esc(u)}</div>`).join('') || '<div>—</div>'}
          <div style="margin-top:6px">این آدرس‌ها فقط وقتی گوشی به همان Wi-Fi مدرسه وصل است کار می‌کنند.</div>
          <div style="margin-top:4px">اگر گوشی با همین Wi-Fi هم وصل نشد، احتمالاً Wi-Fi مدرسه اجازهٔ ارتباط دستگاه‌ها با هم را نمی‌دهد (Client Isolation) — در این حالت فقط آدرس رسمی HTTPS بالا کار می‌کند.</div>
        </div>
        ${(n.lan_urls || []).length ? `<div class="row" style="margin-top:8px">
          <button class="btn sm" data-act="copy-url" data-id="${esc(n.lan_urls[0])}">کپی آدرس محلی</button>
          <a class="btn sm" href="${esc(n.lan_urls[0])}" target="_blank">باز کردن</a></div>` : ''}
      </div>
      ${(n.lan_urls || []).length ? `<img alt="QR" src="/api/qr?text=${encodeURIComponent(n.lan_urls[0])}&scale=6" style="width:150px;height:150px;border-radius:10px;background:#fff;padding:6px">` : ''}
    </div>
    ${(n.lan_urls || []).length ? `<div class="small muted" style="margin-top:6px">گوشی داخل مدرسه: این کد را با دوربین گوشی اسکن کنید — بدون تایپ هیچ آدرسی باز می‌شود.</div>` : ''}`)}
  ${advancedBox('network', publicAccessCard(n) + card(`<div class="row between"><b>📥 صندوقچهٔ آفلاین</b>${(S.outbox && S.outbox.pending) ? badge('در انتظار اعمال', 'amber') : badge('خالی', 'green')}</div>
    <div class="small muted" style="margin-top:6px">وقتی بعضی دستگاه‌ها خاموش‌اند، ثبت‌هایشان این‌جا می‌ماند و اولین دستگاهی که روشن شود (مدرسه، خانه یا گوشیِ کادر) خودکار اعمالشان می‌کند — لازم نیست کسی کاری کند.</div>
    <div class="row" style="margin-top:8px"><button class="btn sm" data-act="outbox-sync">بررسی و اعمال اکنون</button></div>`))}

  `;
};

/* ── کارت به‌روزرسانی ──────────────────────────────────────────────── */
function updateCard() {
  const r = S.remote || {};
  const last = r.last || S.updateLast || null;
  const running = S.server && S.server.version;
  let line;
  if (!r.ok && r.error) {
    line = `<div class="small" style="color:var(--amber,#b45309);margin-top:6px">منبع آپدیت در دسترس نیست (${esc(r.error === 'source_unreachable' ? 'اینترنت یا آینه' : r.error)}). برنامه بدون آپدیت هم کار می‌کند.</div>`;
  } else if (r.available) {
    const kb = Math.max(1, Math.round((r.total_size || 0) / 1024));
    line = `<div class="small" style="margin-top:6px">نسخهٔ <b>${esc(r.remote_version)}</b> منتشر شده است — ${fa((r.changed || []).length)} فایل تغییر کرده، مجموع ${fa(kb)} کیلوبایت${r.needs_restart ? ' · پس از نصب، برنامه خودکار دوباره راه می‌افتد' : ''}.</div>`;
  } else if (r.ok) {
    line = `<div class="small muted" style="margin-top:6px">برنامه به‌روز است.${r.checked_at ? ' آخرین بررسی: ' + esc(jdate(r.checked_at)) : ''}</div>`;
  } else {
    line = `<div class="small muted" style="margin-top:6px">برای دیدن نسخهٔ تازه، «بررسی آپدیت» را بزنید.</div>`;
  }
  const st = S.upd || {};
  const stLine = st && st.status && st.status !== 'idle'
    ? `<div class="small" style="margin-top:6px">
        ${st.status === 'downloading' ? `⬇️ در حال دانلود ${fa(st.percent || 0)}٪ (${fa(st.receivedKb || 0)} از ${fa(st.totalKb || 0)} کیلوبایت)`
          : st.status === 'ready' ? '✅ دانلود شد و آمادهٔ نصب است'
          : st.status === 'installing' ? '⚙️ در حال نصب…'
          : st.status === 'error' ? `⚠️ ${esc(st.errorText || 'به‌روزرسانی انجام نشد')}`
          : st.status === 'latest' ? '✅ برنامه به‌روز است'
          : esc(st.status)}
      </div>`
    : '';
  const metaLine = (st && st.latest)
    ? `<div class="small muted" style="margin-top:4px">
        نسخهٔ منتشرشده: <b>${esc(st.latest)}</b>
        ${st.sizeKb ? ' · دانلود: ' + fa(st.sizeKb) + ' کیلوبایت' : ''}
        ${st.fullMb ? ' · نصب‌کنندهٔ کامل: ' + fa(st.fullMb) + ' مگابایت' : ''}
        ${st.mode === 'patch' && st.savedMb ? ' · صرفه‌جویی ' + fa(st.savedMb) + ' مگابایت' : ''}
        ${st.checkedAt ? ' · آخرین بررسی: ' + esc(jdate(st.checkedAt)) : ''}
      </div>`
    : '';
  const lastLine = last && last.applied !== false && last.version
    ? `<div class="small muted" style="margin-top:6px">آخرین به‌روزرسانی نصب‌شده: ${esc(last.version)}${last.at ? ' — ' + esc(jdate(last.at)) : ''}${last.files != null ? ' (' + fa(last.files) + ' فایل، ' + fa(Math.max(1, Math.round((last.bytes || 0) / 1024))) + ' کیلوبایت)' : ''}</div>`
    : '';
  return card(`<b>به‌روزرسانی برنامه</b>
    <div class="small muted" style="margin-top:4px">نسخهٔ در حال اجرا: <b>${esc(running || '—')}</b>${r.remote_version && r.remote_version !== running ? ' · منتشرشده: <b>' + esc(r.remote_version) + '</b>' : ''}</div>
    ${line}${metaLine}${stLine}${lastLine}
    <div class="row" style="margin-top:10px;flex-wrap:wrap;gap:6px">
      <button class="btn sm" data-act="update-recheck">${S.remoteBusy ? '…' : 'بررسی آپدیت'}</button>
      ${r.available && st.status !== 'ready' ? `<button class="btn sm primary" data-act="update-now">دانلود و نصب (یک کلیک)</button>` : ''}
      ${r.available && st.status !== 'ready' ? `<button class="btn sm ghost" data-act="update-download">فقط دانلود</button>` : ''}
      ${st.status === 'ready' ? `<button class="btn sm primary" data-act="update-install">نصب نسخهٔ ${esc(st.latest || '')}</button>` : ''}
      ${last && last.version ? `<button class="btn sm ghost" data-act="update-rollback">بازگشت به نسخهٔ قبل</button>` : ''}
    </div>
    <form data-form="update" class="row" style="margin-top:12px;flex-wrap:wrap;gap:8px;align-items:flex-end">
      <label class="field grow" style="min-width:220px"><span>منبع آپدیت (اختیاری)</span>
        <input class="input ltr" name="base" placeholder="https://…/payesh.local/main/" value="${esc(r.base || '')}"></label>
      <button class="btn sm" type="submit">ذخیره</button>
    </form>
    <div class="small muted" style="margin-top:6px">${r.bases && r.bases.length ? 'آینه‌ها: ' + r.bases.map(b => esc(b.replace(/^https?:\/\//, '').replace(/\/$/, ''))).join(' · ') : ''}</div>
    <label class="row" style="margin-top:10px;gap:8px;align-items:center">
      <input type="checkbox" data-act="update-auto" ${r.auto ? 'checked' : ''}> <span class="small">بررسی خودکار نسخهٔ تازه (پیشنهاد می‌شود)</span>
    </label>
    <label class="row" style="margin-top:6px;gap:8px;align-items:center">
      <input type="checkbox" data-act="update-autoapply" ${r.auto_apply ? 'checked' : ''}> <span class="small">نصب خودکار بدون پرسش (شب‌ها، فقط فایل‌های تغییرکرده)</span>
    </label>
    <div class="small muted" style="margin-top:8px">هیچ‌وقت داده‌های مدرسه (پوشهٔ data) دست نمی‌خورد؛ نسخهٔ قبلی برای بازگشت نگه داشته می‌شود.</div>`);
}

function clientUpdateCard() {
  return card(`<b>به‌روزرسانی برنامه</b>
    <div class="small muted" style="margin-top:6px">${S.update ? `نسخهٔ ${esc(S.update.version)} آماده است؛ فقط فایل‌های تغییرکرده دانلود می‌شود.` : 'برنامه به‌روز است.'}</div>
    <div class="row" style="margin-top:8px">
      <button class="btn sm" data-act="update-check">بررسی به‌روزرسانی</button>
      ${S.update ? `<button class="btn sm primary" data-act="update-apply">اعمال (${Math.round((S.update.total_size || 0) / 1024)}KB)</button>` : ''}
    </div>
    <div class="small muted" style="margin-top:8px">به‌روزرسانی خود سیستم را مدیر انجام می‌دهد؛ دستگاه شما خودکار تازه می‌شود.</div>`);
}

PAGES.system = () => {
  const isManager = S.role === 'manager';
  const dev = S.boot && S.boot.counts;
  return `${pageHead('سیستم', 'نسخه ' + esc(S.server.version || '') , '')}
  ${card(`<div class="row between"><b>وضعیت</b>${S.online ? badge('متصل', 'green') : badge('آفلاین', 'amber')}</div>
    <div class="small muted" style="margin-top:6px">
      کاربر: ${esc(S.user.name)} · نقش: ${esc(ROLE_FA[roleTitle()] || roleTitle())}<br>
      آخرین همگام‌سازی: ${S.lastSync ? esc(jdate(S.lastSync) + ' ' + time24(new Date(S.lastSync))) : '—'}<br>
      تغییرات در صف: ${fa(S.queue.length)}
    </div>
    <div class="row" style="margin-top:10px">
      <button class="btn sm" data-act="sync">همگام‌سازی</button>
      <button class="btn sm" data-act="lock">🔒 خروج</button>
      <button class="btn sm ghost" data-act="whats-new-all">✦ همهٔ تغییرات نسخه‌ها</button>
      ${themeButtonHtml()}
    </div>`)}
  ${liveCard()}
  ${isManager ? phoneAccessCard() : ''}
  ${accountCard()}
  ${!isManager && BACKUP_ROLES_FA.indexOf(S.role) >= 0 ? mirrorCard() : ''}
  ${isManager ? updateCard() : clientUpdateCard()}
  ${isManager ? managerSystemSections() : ''}
  ${card(`<b>راهنمای دستگاه‌ها</b><div class="small muted" style="margin-top:6px">
    ${S.server.publicUrl
      ? `آدرس رسمی را روی گوشی باز کنید و «افزودن به صفحهٔ اصلی» را بزنید:<br><span class="ltr" style="font-weight:700">${esc(S.server.publicUrl)}</span>`
      : `همهٔ دستگاه‌ها از طریق حافظهٔ مشترک ابری به همین اطلاعات می‌رسند؛ آدرس زیر فقط آدرس همین دستگاه است:<br><span class="ltr" style="font-weight:700">http://${esc(location.host)}</span>`}
    <br><a href="/install" target="_blank">صفحهٔ نصب و راهنما</a>
  </div>`)}`;
};

/* ── آینهٔ داده و پشتیبان روزانه ─────────────────────────────────────
   داده‌ها هم در دیتابیس‌اند و هم روی خودِ سیستم در یک فایل خوانا؛ هر
   دقیقه با دیتابیس مقایسه می‌شود و هر روز یک فایل پشتیبان ساخته و
   به‌روز می‌شود. همان فایل را می‌شود در نصب تازه بازیابی کرد. */
function mbSize(n) {
  const b = Number(n || 0);
  if (b > 1024 * 1024) return fa(Math.round(b / 1048576)) + ' مگابایت';
  if (b > 1024) return fa(Math.round(b / 1024)) + ' کیلوبایت';
  return fa(b) + ' بایت';
}
/* نقش‌هایی که پشتیبان و بازیابی را می‌بینند: مدیر و عوامل اجرایی */
/* F‑01: کارت پشتیبان/فایل کامل داده فقط برای مدیر — بقیهٔ نقش‌ها کل پایگاه را نمی‌گیرند */
const BACKUP_ROLES_FA = ['manager'];

function mirrorCard() {
  const m = S.mirror;
  const state = !m ? badge('بررسی نشده', 'amber')
    : (m.mirror && m.mirror.ok ? badge('آینه با دیتابیس یکی است', 'green') : badge('آینه عقب است', 'amber'));
  const diffs = (m && m.mirror && m.mirror.diffs) || [];
  const files = (m && m.daily) || [];
  return card(`<div class="row between" style="margin-bottom:6px"><b>🗄️ آینهٔ داده و پشتیبان روزانه</b>${state}</div>
    <div class="small muted" style="line-height:2">
      اطلاعات فقط در دیتابیس نیست: یک نسخهٔ خوانا هم روی خودِ این سیستم نگه داشته می‌شود و هر دقیقه با دیتابیس مقایسه می‌شود.
      هر روز یک فایل پشتیبان ساخته می‌شود و اگر همان روز داده عوض شود، همان فایل به‌روز می‌شود.
      اگر روزی دیتابیس از دست رفت یا عوض شد، همین فایل را اینجا آپلود کنید.
    </div>
    ${m ? `<div class="small" style="margin-top:8px;line-height:2">
      ${m.mirror && m.mirror.at ? 'آخرین آینه: ' + esc(m.mirror.at.slice(0, 16).replace('T', ' ')) + ' · ' + fa(m.mirror.total || 0) + ' رکورد<br>' : ''}
      ${diffs.length ? '⚠️ اختلاف با دیتابیس: ' + esc(diffs.slice(0, 4).map(d => d.collection + ' (' + fa(d.db) + '/' + fa(d.mirror) + ')').join('، ')) + '<br>' : ''}
      ${files.length ? 'روزهای پشتیبان: ' + fa(files.length) + ' فایل' : 'هنوز فایل روزانه ساخته نشده'}
    </div>` : '<div class="small muted" style="margin-top:8px">برای دیدن وضعیت، دکمهٔ «به‌روزرسانی و مقایسه» را بزنید.</div>'}
    <div class="row" style="margin-top:10px;gap:8px">
      <button class="btn sm primary" data-act="mirror-refresh">🔄 به‌روزرسانی و مقایسه</button>
      <a class="btn sm ghost" href="/api/admin/mirror/download">⬇️ دانلود آینه</a>
    </div>
    ${files.length ? `<div class="table-wrap" style="margin-top:10px;max-height:190px;overflow:auto"><table><thead><tr><th>روز</th><th>رکورد</th><th>حجم</th><th></th></tr></thead><tbody>
      ${files.slice(0, 60).map(f => `<tr><td class="small ltr">${esc(f.file.replace(/^payesh-|\.json$/g, ''))}</td>
        <td class="small">${fa(f.total || 0)}</td><td class="small">${mbSize(f.size)}</td>
        <td class="nowrap"><a class="btn sm ghost" href="/api/admin/backups/daily/${encodeURIComponent(f.file)}">دانلود</a></td></tr>`).join('')}
    </tbody></table></div>` : ''}
    <div class="small muted" style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--line)">بازیابی از فایل پشتیبان (روی همین سیستم یا سیستم تازه):</div>
    <div class="row" style="margin-top:8px;gap:8px;align-items:center">
      <input class="input grow" type="file" id="restore-file" accept=".json,application/json">
      <button class="btn sm" data-act="mirror-restore">بازیابی</button>
    </div>`);
}

/* وضعیت دسترسی گوشی‌ها — یک نگاه، یک دکمه */
/* وضعیت همگام‌سازی زنده — برای اینکه همه ببینند هر ثانیه به‌روز می‌شود */
function liveCard() {
  const last = (typeof S !== 'undefined' && S.lastSync) ? S.lastSync : '';
  const stamp = last
    ? time24(new Date(last), true)
    : '—';
  return card(`<div class="row between" style="margin-bottom:6px">
      <b>⚡ همگام‌سازی زنده</b>${badge('هر ۱ ثانیه', 'green')}</div>
    <div class="small muted" style="line-height:1.9">
      هر تغییری که هر کاربر بدهد، همان لحظه در حافظهٔ مشترک نوشته می‌شود و در همان ثانیه به
      دستگاه‌های دیگر می‌رسد. اگر دستگاهِ مقصد خاموش باشد، داده در حافظه می‌ماند و
      اولین ثانیه‌ای که آنلاین شود تحویلش می‌گیرد.
    </div>
    <div class="small" style="margin-top:8px">آخرین به‌روزرسانی روی این دستگاه: <b class="ltr">${esc(stamp)}</b></div>`);
}

function phoneAccessCard() {
  const r = S.phoneCheck;
  const state = !S.server.cloudReady
    ? badge('حافظهٔ مشترک آماده نشده', 'amber')
    : (r ? (r.ok ? badge('گوشی‌ها وصل‌اند', 'green') : badge('گوشی‌ها وصل نیستند', 'red')) : badge('بررسی نشده', 'amber'));
  return card(`<div class="row between"><b>📱 گوشی‌ها به حافظهٔ مدرسه وصل‌اند؟</b>${state}</div>
    <div class="small muted" style="margin-top:6px">اگر گوشی پیام «به حافظه نرسیدیم» می‌دهد، این دکمه را بزنید؛ خودش بررسی و درست می‌کند.</div>
    <div class="row" style="margin-top:10px"><button class="btn sm primary" data-act="cloud-phone-check">بررسی و درست‌کردن</button></div>
    <div id="cloud-phone-out" class="small" style="margin-top:8px">${r ? phoneCheckHtml(r) : ''}</div>`);
}

/* ردیف ۱۹۷ (Q12 / F16): ورود با رمز اولیه (کد ملی) ⇒ پیش از هر صفحه‌ای رمز تازه.
   سرور must_change را در پاسخ ورود/تازه‌سازی می‌دهد؛ تا عوض نشود هیچ صفحهٔ دیگری باز نمی‌شود. */
function forcedPasswordHtml() {
  const u = S.user || {};
  const known = !!S.loginPw;
  return `<div class="card" data-forced-pw="1" style="max-width:460px;margin:24px auto">
    <h3 style="margin:0 0 6px">🔐 رمز عبور تازه بگذارید</h3>
    <div class="small muted">${esc(u.name || '')} عزیز، شما با رمز اولیه (کد ملی) وارد شده‌اید. کد ملی را دیگران هم می‌دانند؛
      برای امنیت حسابتان پیش از ادامه یک رمز تازه بگذارید. رمز تازه نباید کد ملی باشد.</div>
    <form data-form="own-password" data-forced="1" style="margin-top:10px">
      ${known ? '<input type="hidden" name="current" value="">'
        : '<label class="field"><span>رمز فعلی (کد ملی)</span><input class="input ltr" type="password" name="current" autocomplete="current-password"></label>'}
      <label class="field"><span>رمز تازه (حداقل ۴ نویسه)</span><input class="input ltr" type="password" name="next" autocomplete="new-password"></label>
      <label class="field"><span>تکرار رمز تازه</span><input class="input ltr" type="password" name="again" autocomplete="new-password"></label>
      <button class="btn primary block">ثبت رمز تازه و ادامه</button>
    </form>
    <div class="row" style="margin-top:8px;justify-content:center"><button class="btn sm ghost" data-act="lock">🔒 خروج</button></div>
  </div>`;
}

/* کارت حساب: نام کاربری + تغییر رمز عبور (هر نقشی) */
function accountCard() {
  const u = S.user || {};
  const phone = u.phone || (S.boot && S.boot.user && S.boot.user.phone) || '';
  return card(`<div class="row between"><b>👤 حساب من</b>${badge(ROLE_FA[roleTitle()] || roleTitle(), '')}</div>
    <div class="small muted" style="margin-top:6px">نام: <b>${esc(u.name || '')}</b></div>
    <div class="small muted" style="margin-top:2px">نام کاربری (شمارهٔ همراه): <span class="ltr">${esc(phone || '—')}</span></div>
    ${u.password ? `<div class="small muted" style="margin-top:2px">رمز عبور فعلی: <span class="ltr"><b>${esc(u.password)}</b></span></div>` : ''}
    <form data-form="own-password" style="margin-top:10px">
      <label class="field"><span>رمز فعلی</span><input class="input ltr" type="password" name="current" autocomplete="current-password"></label>
      <label class="field"><span>رمز تازه</span><input class="input ltr" type="password" name="next" autocomplete="new-password"></label>
      <label class="field"><span>تکرار رمز تازه</span><input class="input ltr" type="password" name="again" autocomplete="new-password"></label>
      <button class="btn primary block">تغییر رمز عبور</button>
    </form>
    <div class="small muted" style="margin-top:6px">اگر رمز فعلی را نمی‌دانید، از مدیر بخواهید رمز تازه بگذارد.</div>`);
}

function managerSystemSections() {
  const stats = S.boot && S.boot.counts || {};
  return `
  ${mirrorCard()}
  ${card(`<b>پشتیبان‌گیری</b>
    <div class="small muted" style="margin-top:6px">هر ساعت خودکار گرفته می‌شود و ۴۸ نسخه نگه داشته می‌شود.</div>
    <div class="row" style="margin-top:8px"><button class="btn sm" data-act="backup-now">پشتیبان همین حالا</button>
      <button class="btn sm ghost" data-act="backup-list">فهرست نسخه‌ها</button></div>`)}
  ${card(`<b>حافظهٔ ابری</b>
    <div class="small muted" style="margin-top:6px">جایی که وقتی هیچ سیستمی روشن نیست، پیام‌ها و تکالیف نگه داشته می‌شوند تا اولین دستگاه همه را بردارد.</div>
    <button class="btn sm" style="margin-top:8px" data-act="goto" data-route="cloud">تنظیم صندوقچه</button>`)}
  ${card(`<b>دستگاه‌های متصل</b><div id="devices-box" class="small muted" style="margin-top:6px">برای دیدن فهرست، دکمه را بزنید.</div>
    <button class="btn sm" style="margin-top:8px" data-act="devices-list">نمایش دستگاه‌ها</button>`)}
  ${card(`<b>تنظیمات مدرسه</b>
    <label class="field" style="margin-top:8px"><span>نام مدرسه</span><input class="input" id="set-name" value="${esc(schoolNameOf(S.server.school))}"></label>
    <div class="row"><button class="btn sm" data-act="settings-save">ذخیره</button></div>
    <div class="small muted" style="margin-top:8px">قابلیت‌ها: ${Object.entries((S.server.school && S.server.school.capabilities) || {}).filter(([, v]) => v).map(([k]) => esc(k)).join(' · ')}</div>`)}
  ${(() => {
    const dr = disciplineRulesConfig();
    const row = list('app_settings').find(r => r && !r.deleted && String(r.key) === 'discipline_rules');
    return card(`<b>قواعد هشدار انضباطی خودکار</b>
      <div class="small muted" style="margin:6px 0;line-height:2">روی دادهٔ همین مدرسه (تذکرهای نوع «تذکر» و غیبت «غایب») در پنجرهٔ اخیر می‌سنجد؛ نتیجه فقط در صفحهٔ «نیازمند پیگیری» و فقط برای مدیر نمایش داده می‌شود — ولی و دانش‌آموز هرگز متن آن را نمی‌بینند. خاموش‌کردن هر قاعده فوراً اعمال می‌شود.</div>
      <form data-form="disc-rules" class="row" style="gap:8px;flex-wrap:wrap;align-items:end;margin-top:6px">
        <label class="field" style="min-width:100px"><span>پنجره (روز)</span><input class="input ltr" name="windowDays" inputmode="numeric" required value="${esc(dr.windowDays)}"></label>
        <label class="field" style="min-width:100px"><span>تذکر → هشدار</span><input class="input ltr" name="warnReminders" inputmode="numeric" required value="${esc(dr.warnReminders)}"></label>
        <label class="field" style="min-width:100px"><span>تذکرِ بحرانی</span><input class="input ltr" name="criticalReminders" inputmode="numeric" required value="${esc(dr.criticalReminders)}"></label>
        <label class="field" style="min-width:100px"><span>غیبتِ بحرانی</span><input class="input ltr" name="criticalAbsences" inputmode="numeric" required value="${esc(dr.criticalAbsences)}"></label>
        <label class="field" style="min-width:140px"><span>فعال‌سازی</span>
          <span class="row" style="gap:10px;margin-top:6px">
            <label class="row" style="gap:4px"><input type="checkbox" name="warnEnabled" ${dr.warnEnabled ? 'checked' : ''}> هشدار</label>
            <label class="row" style="gap:4px"><input type="checkbox" name="criticalEnabled" ${dr.criticalEnabled ? 'checked' : ''}> بحرانی</label>
          </span></label>
        <button class="btn sm primary" type="submit">ذخیرهٔ قواعد</button>
      </form>
      ${row ? '<div class="small muted" style="margin-top:6px">تنظیمات سفارشی ذخیره‌شده استفاده می‌شود.</div>' : '<div class="small muted" style="margin-top:6px">پیش‌فرض‌ها فعال‌اند (۳۰ روز؛ ۳ تذکر = هشدار؛ ۲ تذکر + ۲ غیبت = بحرانی).</div>'}`);
  })()}
  ${card(`<b>آمار پایگاه داده</b><div class="small muted" style="margin-top:6px">
    ${isFieldSchoolNow()
      ? (() => {
        /* ردیف ۲۰۴: مدرسهٔ رشته‌محور «کلاس» ندارد — دانش‌آموز فعال، محل برگزاری و گروه‌های پایه و رشته */
        const rooms = list('classes').filter(c => String(c.kind || '') === 'room').length;
        const groups = list('classes').length - rooms;
        return `کاربران: ${fa(stats.users || 0)} (دانش‌آموز فعال: ${fa(list('users').filter(rosterStudent).length)}) · محل برگزاری: ${fa(rooms)} · پایه و رشته: ${fa(groups)} · حضور: ${fa(stats.attendance || 0)} · نمره: ${fa(stats.grades || 0)}`;
      })()
      : `کاربران: ${fa(stats.users || 0)} · کلاس‌ها: ${fa(stats.classes || 0)} · حضور: ${fa(stats.attendance || 0)} · نمره: ${fa(stats.grades || 0)}`}
  </div><button class="btn sm" style="margin-top:8px" data-act="audit-list">سابقهٔ تغییرات</button>`)}
  `;
}

/* ══════════════════ حافظهٔ ابری ══════════════════ */
PAGES.cloud = () => {
  const c = S.cloud || null;
  const busy = S._cloudBusy;
  const edit = !!S.cloudEdit;
  const row = (id, label, val, ph, type) => `<label class="field" style="margin-top:8px"><span>${label}</span>
    <input class="input" id="${id}" ${type === 'password' ? 'type="password"' : ''} placeholder="${esc(ph || '')}" value="${esc(val || '')}"></label>`;
  /* D‑23/F‑04: کلید بازخوانی نمی‌شود؛ آمادگی را سرور با «هست/نیست» می‌گوید */
  const ready = !!(c && c.configured);
  return `${pageHead('حافظهٔ ابری', 'جایی در اینترنت که همهٔ دستگاه‌ها رویش می‌نویسند', '')}
  ${card(`<div class="small muted" style="line-height:1.9">
    وقتی هیچ سیستمی در مدرسه روشن نیست، پیام‌ها و تکالیف باید جایی بمانند تا اولین دستگاهِ روشن‌شده همه را بردارد.
    اینجا همان «صندوقچه» است.
  </div>`)}
  ${c === null ? card(`<div class="muted small">در حال خواندن تنظیمات…</div>`) : card(`
    <div class="row between"><b>وضعیت صندوقچه</b>${ready ? badge('آماده', 'green') : (c.has_access_key ? badge('در حال آماده‌سازی', 'amber') : badge('تنظیم نشده', 'amber'))}</div>
    ${c.built_in
      ? `<div class="small muted" style="margin-top:8px;line-height:1.9">✅ <b>از قبل داخل برنامه تنظیم شده است</b> — لازم نیست چیزی وارد کنید.
          ${c.bucket ? `<br>صندوقچه: <span class="ltr">${esc(c.bucket)}</span>` : '<br>نام صندوقچه به‌زودی خودکار پیدا می‌شود (به اینترنت نیاز دارد).'}
          <br>سرور: <span class="ltr">${esc(c.endpoint || '')}</span></div>`
      : `<div class="small muted" style="margin-top:8px">تنظیمات دستی روی این دستگاه فعال است (بر پیش‌فرضِ داخل برنامه مقدم است).</div>`}
    <div class="row" style="margin-top:12px;flex-wrap:wrap;gap:6px">
      <button class="btn sm" data-act="cloud-test" ${busy || !ready ? 'disabled' : ''}>آزمایش اتصال</button>
      <button class="btn sm ghost" data-act="cloud-cors" ${busy || !ready ? 'disabled' : ''}>تنظیم خودکار CORS</button>
      <button class="btn sm ghost" data-act="cloud-edit">${edit ? 'بستن کادر تغییر' : 'تغییر تنظیمات'}</button>
      ${c.built_in ? '' : `<button class="btn sm ghost" data-act="cloud-reset">بازگشت به پیش‌فرض برنامه</button>`}
    </div>
    <div id="cloud-out" class="small" style="margin-top:10px"></div>`)}

  ${c && edit ? card(`
    <div class="row between"><b>تنظیمات صندوقچه (تغییر)</b></div>
    <div class="small muted" style="margin-top:4px">فقط وقتی لازم است که صندوقچه عوض شود. مقدار خالی = همان مقدار فعلی می‌ماند.</div>
    ${row('cl-endpoint', 'آدرس سرویس (Endpoint)', c.endpoint, 'https://s3.ir-central1.arvanstorage.ir')}
    ${row('cl-bucket', 'نام صندوقچه (اختیاری — خودکار پیدا می‌شود)', c.bucket, '')}
    ${row('cl-region', 'منطقه (اختیاری)', c.region, 'ir-central1')}
    ${row('cl-access', 'کلید عمومی (Access Key)', c.accessKey, '')}
    ${row('cl-secret', 'کلید خصوصی (Secret Key)', '', 'کلید خصوصی فعلی می‌ماند', 'password')}
    <div class="small muted" style="margin-top:6px">کلید فقط روی سرور می‌ماند و هرگز به مرورگر/گوشی برنمی‌گردد؛ برای تغییر، مقدار تازه بگذارید. تست اتصال هم فقط از سرور انجام می‌شود.</div>
    <div class="row" style="margin-top:10px;flex-wrap:wrap;gap:6px">
      <button class="btn sm" data-act="cloud-save" ${busy ? 'disabled' : ''}>ذخیرهٔ تنظیمات تازه</button>
    </div>`) : ''}

  ${card(`<b>📱 دسترسی گوشی‌ها</b>
    <div class="small muted" style="margin-top:6px;line-height:1.9">
      گوشی و رایانهٔ خانه با همین حافظهٔ مشترک کار می‌کنند. این دکمه همه‌چیز را خودش بررسی و درست می‌کند:
      صندوقچه پیدا می‌شود، اجازهٔ خواندن برای گوشی گذاشته می‌شود، و نتیجه را همین‌جا می‌بینید.
    </div>
    <div class="row" style="margin-top:10px;flex-wrap:wrap;gap:6px">
      <button class="btn sm primary" data-act="cloud-phone-check" ${busy ? 'disabled' : ''}>بررسی و درست‌کردن دسترسی گوشی</button>
    </div>
    <div id="cloud-phone-out" class="small" style="margin-top:10px">${S.phoneCheck ? phoneCheckHtml(S.phoneCheck) : ''}</div>`)}

  ${advancedBox('cloud', card(`<b>CORS — اجازهٔ مرورگر</b>
    <div class="small muted" style="margin-top:6px;line-height:1.9">
      گوشی‌ها مستقیم با صندوقچه حرف می‌زنند، پس صندوقچه باید به مرورگر اجازه بدهد.
      دکمهٔ <b>«تنظیم خودکار CORS»</b> همین کار را از داخل برنامه انجام می‌دهد؛ لازم نیست در پنل دنبالش بگردید.
      اگر کلید اجازهٔ مدیریت صندوقچه را نداشت، باید در پنل
      (فضای ابری ← صندوقچه ← عملیات ← تنظیمات CORS) دستی یک قانون با
      <span class="ltr">*</span> و متدهای <span class="ltr">GET, PUT, DELETE, HEAD</span> بسازید.
    </div>`))}`;
};

/* نتیجهٔ «بررسی دسترسی گوشی» به زبان ساده */
function phoneCheckHtml(r) {
  if (!r) return '';
  const ok = !!r.ok;
  const steps = (r.steps || []).map(st => {
    const label = {
      bucket: 'پیدا کردن صندوقچه',
      cors: 'اجازهٔ خواندن برای گوشی',
      set_cors: 'گذاشتن اجازهٔ خواندن',
      cors_after: 'آزمایش دوباره بعد از تنظیم',
    }[st.step] || st.step;
    const good = st.ok !== false;
    return `<div>${good ? '✅' : '❌'} ${esc(label)}${st.status ? ' — کد ' + fa(st.status) : ''}${st.error ? ' — ' + esc(st.error) : ''}</div>`;
  }).join('');
  return `${ok ? badge('گوشی می‌تواند بخواند و بنویسد', 'green') : badge('هنوز نشده', 'amber')}
    <div style="margin-top:6px;line-height:1.9">${steps}</div>
    ${ok ? '' : '<div class="muted" style="margin-top:6px">اگر «گذاشتن اجازه» خطا داد، کلیدِ صندوقچه اجازهٔ مدیریت ندارد؛ در پنل ابری یک قانون CORS با <span class="ltr">*</span> و متدهای GET/PUT/DELETE/HEAD بسازید.</div>'}`;
}

/* ══════════════ کنش‌ها ══════════════ */
/* هر پنجره و پیامی که باز می‌شود باید جایی برای نشستن داشته باشد؛
   اگر صفحهٔ میزبان آن را نداشته باشد، خودمان می‌سازیم تا هیچ دکمه‌ای
   بی‌اثر نماند. */
function layerRoot(id) {
  let el = document.getElementById(id);
  if (!el) { el = document.createElement('div'); el.id = id; document.body.appendChild(el); }
  return el;
}

/* ── پنجرهٔ بازشو ─────────────────────────────────────────────────────
   هیچ «هندلر درون‌خطی» (onclick) نداریم؛ همه از یک‌جا مدیریت می‌شوند.
   دلیلش پیدا شدن همین ایراد بود: `onclick="event.stopPropagation()"` روی
   خودِ پنجره، کلیک دکمهٔ ✕ را هم می‌بلعید و دکمه هیچ‌جا کار نمی‌کرد.
   حالا:
     • دکمهٔ ✕ → data-act="modal-close" → بستن
     • کلیک روی پس‌زمینه یا کلید Esc → هیچ اثری ندارد
   ─────────────────────────────────────────────────────────────────── */
/* فرم‌های بزرگ (کاربر جدید، مشخصات کامل، ویرایش کاربر): پنجرهٔ بزرگ‌تر و
  «قفل» — کلیکِ بیرونِ کادر نباید داده‌های نیمه‌کاره را پاک کند. */
const FORM_MODAL_OPTS = { wide: true, lock: true };

function modal(html, opts) {
  const o = opts || {};
  const root = layerRoot('modal-root');
  /* بازسازی محتوای یک دیالوگ نباید موقع حذف/ویرایش، پیمایش آن را به بالا ببرد. */
  const previous = root.querySelector('.modal');
  const previousTitle = previous && previous.querySelector('.row b');
  const sameDialog = previous && previousTitle && previousTitle.textContent === String(S.modalTitle || '');
  const scrollTop = previous && (o.preserveScroll || sameDialog) ? previous.scrollTop : 0;
  S.modal = html;
  S.modalOpts = o;
  root.innerHTML = `<div class="modal-bg${o.lock ? ' locked' : ''}" data-act="modal-bg"${o.lock ? ' data-lock="1"' : ''}><div class="modal${o.wide ? ' wide' : ''}${o.cls ? ' ' + esc(o.cls) : ''}" role="dialog" aria-modal="true"${o.title ? ' data-title="' + esc(o.title) + '"' : ''}>
    <div class="row between" style="margin-bottom:8px">
      <b>${esc(S.modalTitle || '')}</b>
      <button type="button" class="btn sm ghost" data-act="modal-close" aria-label="بستن" title="بستن">✕</button>
    </div>
    ${html}</div></div>`;
  const current = root.querySelector('.modal');
  if (current && scrollTop) current.scrollTop = scrollTop;
}
function closeModal() { S.modal = null; S.modalOpts = null; layerRoot('modal-root').innerHTML = ''; }

function pairCardHtml(r) {
  const plain = String(r.code || r.display || '').replace(/[^0-9A-Za-z]/g, '');
  const host = (typeof location !== 'undefined' ? location.origin : '');
  /* یک QR، همه‌کاره: با اسکن، اگر برنامه نصب باشد مستقیم وارد می‌شود؛
     اگر نصب نباشد همان QR صفحهٔ نصب را باز می‌کند و بعد از نصب هم
     خودکار وارد حساب می‌شود. */
  const web = host + '/#/pair=' + encodeURIComponent(plain);
  const apk = NATIVE_APK_URL; /* row 161: direct file, never the release page */
  return `<div class="paircard">
    <div class="who">${esc(r.user.name)}</div>
    <div class="small muted">${esc(ROLE_FA[r.user.role] || r.user.role)}</div>
    <div class="code">${esc(r.display)}</div>
    <div class="small muted">این کد تا وقتی خودتان «کد تازه» نسازید کار می‌کند.</div>
    <div style="text-align:center;margin-top:12px">
      <img alt="QR" src="/api/qr?text=${encodeURIComponent(web)}&scale=6" style="width:210px;height:210px;border-radius:14px;background:#fff;padding:8px">
      <div class="small" style="margin-top:6px;line-height:1.9">📷 <b>با دوربین گوشی اسکن کنید</b><br>
        برنامه نصب است؟ بی‌درنگ وارد حساب خودتان می‌شوید.<br>
        نصب نیست؟ همین اسکن، برنامه را نصب می‌کند و بعد از نصب هم خودکار وارد می‌شوید.</div>
    </div>
    <div class="small muted ltr" style="margin-top:8px;font-size:10px;word-break:break-all">${esc(web)}</div>
    <div class="row" style="gap:10px;justify-content:center;align-items:center;margin-top:10px">
      <img alt="QR" src="/api/qr?text=${encodeURIComponent(apk)}&scale=4" style="width:84px;height:84px;border-radius:10px;background:#fff;padding:4px">
      <div class="small muted" style="text-align:right">نصب برنامهٔ بومی<br><span class="ltr">native-continuous</span></div>
    </div>
  </div>
  <div class="small row" style="margin-top:6px;gap:8px;flex-wrap:wrap">
    <span class="small muted grow">کاربر یا کد را در صفحهٔ ورود می‌زند، یا QR را اسکن می‌کند. این کد چندبار و برای چند دستگاه کار می‌کند — تا وقتی خودتان کد تازه نسازید.</span>
  </div>
  <div class="row" style="margin-top:10px;gap:8px">
    <button class="btn block grow" data-act="print">🖨️ چاپ کارت</button>
    <button class="btn block grow" data-act="pair-refresh" data-id="${esc(r.user.id)}">🔄 کد تازه</button>
  </div>
  <div class="small muted" style="margin-top:6px">«کد تازه» همین کارت را باطل می‌کند و کد تازه می‌سازد — بعد از آن، کد و QR قبلی دیگر کار نمی‌کند.</div>`;
}

async function actPairCode(id, refresh) {
  try {
    const r = await api('/api/admin/pair-code', { method: 'POST', body: { user_id: Number(id), refresh: !!refresh } });
    S.modalTitle = 'کارت پیوند';
    modal(pairCardHtml(r));
    if (refresh && r.ok) toast('کد تازه ساخته شد — کد قبلی باطل شد', 'ok');
  } catch (e) { toast('ساخت کد ناموفق: ' + friendlyError(e), 'err'); }
}

async function actAttendanceSave(classId, bell) {
  const draft = S.attDraft;
  if (!draft || !draft.map.size) {
    /* اگر چیزی دستی تغییر نکرده، همه «حاضر» فرض می‌شوند */
  }
  const date = todayISO();
  /* ردیف ۲۱۲: یک قاعده برای «دانش‌آموزان این کلاس/گروه» — همان `classRoster`
     همهٔ صفحه‌ها (کلاس خودش یا گروه پایه+رشته؛ غیرفعال/حذف‌شده هیچ‌کدام). */
  const roster = classRoster(classId);
  const existing = new Map(attendanceFor(classId, date).map(a => [Number(a.student_id), a]));
  /* ردیف ۱۹۷ Q10: روز تعطیل/غیرحضوری ⇒ غیبت و تأخیر ثبت نمی‌شود (سرور هم day_off می‌دهد) */
  const off = dayOffOf(date);
  if (off && off.kind === 'closed') { toast('امروز تعطیل اعلام شده — حضور و غیاب ثبت نمی‌شود', 'err'); return; }
  let n = 0, skipped = 0;
  for (const s of roster) {
    const status = draft && draft.map.has(s.id) ? draft.map.get(s.id) : (existing.has(s.id) ? existing.get(s.id).status : attDefaultStatus(s.id, date));
    const ex = existing.get(s.id);
    if (ex && ex.status === status) continue;
    if (off && (status === 'absent' || status === 'late')) { skipped++; continue; }
    putLocal('attendance', {
      id: ex ? ex.id : undefined, student_id: s.id, class_id: Number(classId), date, status,
      note: '', source: 'teacher', school_id: 1, _version: ex ? ex._version : 0,
    });
    n++;
  }
  if (draft) draft.map.clear();
  if (skipped) toast(fa(skipped) + ' غیبت/تأخیر ثبت نشد — امروز ' + DAY_OFF_FA[off.kind] + ' اعلام شده', 'err');
  toast(n ? fa(n) + ' رکورد ذخیره شد' : 'تغییری نبود', 'ok');
  saveCache();
  await flushQueue();
  go('home');
}

async function actGradeSave() {
  const inputs = [...document.querySelectorAll('[data-grade]')];
  const sel = S.gradeSel || {};
  const subject = byId('subjects', sel.subject) || {};
  const existing = new Map(list('grades')
    .filter(g => Number(g.class_id) === Number(sel.class) && Number(g.subject_id) === Number(sel.subject) && String(g.term) === String(sel.term))
    .map(g => [Number(g.student_id), g]));
  const scheme = gradeSchemeOf(subject);
  let n = 0;
  for (const inp of inputs) {
    const sid = Number(inp.getAttribute('data-grade'));
    const raw = norm(inp.value).trim();
    const ex = existing.get(sid);
    const base = {
      id: ex ? ex.id : undefined, student_id: sid, class_id: Number(sel.class), subject_id: Number(sel.subject),
      term: sel.term, status: S.role === 'manager' ? 'approved' : 'pending', school_id: 1, _version: ex ? ex._version : 0,
    };
    let row;
    if (scheme === 'descriptive') {
      /* ردیف ۱۹۷ Q09 */
      if (!raw) continue;
      if (!DESC_LEVELS.includes(raw)) { toast('ارزشیابی توصیفی نامعتبر برای یکی از دانش‌آموزان', 'err'); continue; }
      if (ex && ex.level === raw) continue;
      row = Object.assign(base, { kind: 'descriptive', level: raw, score: null });
    } else if (scheme === 'modular') {
      /* ردیف ۱۹۷ Q08: نمرهٔ پودمان = شایستگی × ۵ + مستمر */
      const contEl = document.querySelector(`[data-grade-cont="${sid}"]`);
      const rawM = contEl ? norm(contEl.value).trim().replace('٫', '.').replace('/', '.') : '';
      if (!raw && !rawM) continue;
      const c = raw ? Number(raw) : (ex ? Number(ex.competency) : NaN);
      const m = rawM !== '' ? Number(rawM) : (ex && ex.continuous != null ? Number(ex.continuous) : NaN);
      if (![1, 2, 3].includes(c) || !(m >= 0 && m <= 5) || !Number.isInteger(m * 2)) {
        toast('نمرهٔ پودمان: شایستگی ۱ تا ۳ و مستمر ۰ تا ۵ (گام ۰٫۵)', 'err'); continue;
      }
      if (ex && Number(ex.competency) === c && Number(ex.continuous) === m) continue;
      row = Object.assign(base, { kind: 'module', competency: c, continuous: m, score: c * 5 + m });
    } else {
      if (!raw) continue;
      /* ردیف ۱۹۷ (Q13 / F40): «غ» = غیبت غیرموجه در امتحان (صفر)، «م»/«موجه» = غیبت موجه (بی‌نمره) */
      if (ex && ex.exam === 'national' && S.role !== 'manager') continue;
      const absent = /^غ(یبت)?$/.test(raw) ? 'unexcused' : /^(م|موجه)$/.test(raw) ? 'excused' : '';
      const score = absent === 'unexcused' ? 0 : absent === 'excused' ? null : Number(raw.replace('٫', '.').replace('/', '.'));
      if (!absent && (isNaN(score) || score < 0 || score > 20)) { toast('نمرهٔ نامعتبر برای یکی از دانش‌آموزان (عدد ۰ تا ۲۰، «غ» یا «م»)', 'err'); continue; }
      const natEl = document.getElementById('g-national');
      const exam = S.role === 'manager' && sel.term === FINAL_TERM && natEl ? (natEl.checked ? 'national' : '') : (ex && ex.exam) || '';
      if (ex && (ex.score == null ? null : Number(ex.score)) === score && String(ex.absent || '') === absent && String(ex.exam || '') === exam) continue;
      row = Object.assign(base, { kind: subject.workshop ? 'practical' : 'midterm', score, absent, exam });
      if (subject.workshop) row.practical_score = score;
    }
    putLocal('grades', row);
    n++;
  }
  toast(n ? fa(n) + ' نمره ذخیره شد' : 'تغییری نبود', 'ok');
  saveCache();
  await flushQueue();
  render();
}

/* ردیف ۱۹۷ Q10: فرم «اعلام تعطیلی / غیرحضوری» (پیش‌فرض فردا — معمولاً شب قبل اعلام می‌شود) */
function actDayOffAdd() {
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  S.modalTitle = 'اعلام تعطیلی / غیرحضوری';
  modal(`<form data-form="dayoff">
    <label class="field"><span>روز</span>${jalaliDateControl('date', tomorrow, { required: true })}</label>
    <label class="field"><span>نوع</span><select class="input" name="kind">
      <option value="closed">تعطیل — مدرسه بسته است</option>
      <option value="remote">غیرحضوری — آموزش مجازی</option></select></label>
    <label class="field"><span>علت (در اطلاعیهٔ اولیا می‌آید)</span>
      <input class="input" name="reason" required maxlength="300" placeholder="مثلاً آلودگی هوا به اعلام استانداری"></label>
    <label class="field"><span>امتحان‌های داخلی این روز منتقل شوند به (اختیاری)</span>${jalaliDateControl('exams_to', '', {})}</label>
    <label class="row" style="gap:6px;margin:6px 0"><input type="checkbox" name="notify" checked> اطلاعیهٔ «مهم» برای همهٔ اولیا و دانش‌آموزان منتشر شود</label>
    <button class="btn primary block">ثبت و اعلام</button>
  </form>`);
}

/* ردیف ۱۹۷ (Q12 / F21): فرم «افزودن امتحان» (پیش‌فرض فردا) */
function actExamAdd() {
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  S.modalTitle = 'افزودن امتحان';
  modal(`<form data-form="exam">
    <label class="field"><span>روز امتحان</span>${jalaliDateControl('date', tomorrow, { required: true })}</label>
    <label class="field"><span>درس</span><select class="input" name="subject_id"><option value="">— (فقط عنوان)</option>
      ${sortBy(list('subjects'), 'name').map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>
    <label class="field"><span>برای</span><select class="input" name="class_id"><option value="">همهٔ مدرسه</option>
      ${sortBy(list('classes'), 'name').map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>
    <label class="field"><span>نوع</span><select class="input" name="kind">
      <option value="internal">داخلی (مدرسه)</option><option value="national">نهایی (کشوری)</option></select></label>
    <label class="field"><span>عنوان (اختیاری)</span><input class="input" name="title" maxlength="200" placeholder="مثلاً میان‌نوبت اول"></label>
    <button class="btn primary block">ثبت امتحان</button>
  </form>`);
}

function actLeaveAdd() {
  /* ردیف ۱۹۷: مدیر برای هر دانش‌آموز ثبت می‌کند (تماس تلفنی ولی)؛ ولی فقط برای فرزند خودش */
  const manager = S.role === 'manager';
  const kids = S.role === 'parent' ? myChildren()
    : manager ? sortBy(list('users').filter(rosterStudent), 'name') : [S.user];
  S.modalTitle = manager ? 'ثبت مرخصی دانش‌آموز' : 'درخواست مرخصی';
  modal(`<form data-form="leave">
    <label class="field"><span>دانش‌آموز</span><select class="input" name="student_id">
      ${kids.map(k => `<option value="${k.id}">${esc(k.name)}${manager && byId('classes', k.class_id) ? ' — ' + esc(byId('classes', k.class_id).name) : ''}</option>`).join('')}
    </select></label>
    <label class="field"><span>نوع مرخصی</span><select class="input" name="kind" data-leave-kind>
      <option value="day">روزانه</option><option value="hours">ساعتی (خروج زودهنگام / ورود دیرتر)</option></select></label>
    <label class="field"><span>از تاریخ</span>${jalaliDateControl('date', todayISO(), { required: true })}</label>
    <label class="field" data-leave-days><span>تا تاریخ (برای چند روز؛ خالی = همان روز)</span>${jalaliDateControl('date_to', '')}</label>
    <div class="row" data-leave-hours style="gap:8px;display:none">
      <label class="field grow"><span>از ساعت</span><input class="input ltr" type="time" name="time_from" value="10:00"></label>
      <label class="field grow"><span>تا ساعت</span><input class="input ltr" type="time" name="time_to" value="12:00"></label>
    </div>
    <label class="field"><span>علت مرخصی</span><select class="input" name="type"><option value="">— انتخاب —</option>
      ${LEAVE_TYPES.map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></label>
    <label class="field"><span>توضیح</span><textarea class="input" name="reason" maxlength="500" placeholder="مثلاً مراجعه به پزشک"></textarea></label>
    <label class="field"><span>پیوست گواهی (عکس، اختیاری)</span><input class="input" type="file" name="attachment" accept="image/jpeg,image/png,image/*"></label>
    ${manager ? `<label class="row" style="gap:6px"><input type="checkbox" name="approve" checked> همین حالا تأیید شود</label>` : ''}
    <button class="btn primary block">${manager ? 'ثبت مرخصی' : 'ثبت درخواست'}</button>
  </form>`);
  const form = document.querySelector('form[data-form="leave"]');
  const sel = form && form.querySelector('[data-leave-kind]');
  if (sel) sel.addEventListener('change', () => {
    const hours = sel.value === 'hours';
    form.querySelector('[data-leave-days]').style.display = hours ? 'none' : '';
    form.querySelector('[data-leave-hours]').style.display = hours ? '' : 'none';
  });
}

/* ردیف ۱۹۷: عکس گواهی → JPEG کوچک (حداکثر ۶۰٬۰۰۰ نویسه) تا در یک عملیات همگام‌سازی جا شود */
function leaveShrinkImage(file) {
  return new Promise((resolve) => {
    if (!file) return resolve('');
    const fr = new FileReader();
    fr.onerror = () => resolve(null);
    fr.onload = () => {
      const src = String(fr.result || '');
      if (src.length <= LEAVE_ATTACH_MAX && /^data:image\/(jpeg|png);base64,/.test(src)) return resolve(src);
      const img = new Image();
      img.onerror = () => resolve(null);
      img.onload = () => {
        try {
          for (const side of [1280, 1024, 800, 640, 480, 360]) {
            const k = Math.min(1, side / Math.max(img.width, img.height));
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
            for (const q of [0.8, 0.65, 0.5, 0.4]) {
              const out = c.toDataURL('image/jpeg', q);
              if (out.length <= LEAVE_ATTACH_MAX) return resolve(out);
            }
          }
        } catch (e) { /* بوم در دسترس نیست */ }
        resolve(null);
      };
      img.src = src;
    };
    fr.readAsDataURL(file);
  });
}

function actLeaveAttachment(id) {
  const l = byId('leaves', Number(id));
  if (!l || !l.attachment) return;
  S.modalTitle = 'گواهی پیوست مرخصی';
  modal(`<div style="text-align:center"><img src="${esc(l.attachment)}" alt="گواهی پیوست" style="max-width:100%;max-height:70vh;border-radius:8px"></div>
    <div class="small muted" style="margin-top:8px">${esc((byId('users', l.student_id) || {}).name || '')} · ${esc(leaveWhenFa(l))}</div>`);
}

function actAnnAdd(row) {
  const editing = row && row.id;
  S.modalTitle = editing ? 'ویرایش اطلاعیه' : 'اطلاعیهٔ جدید';
  const sev = editing ? String(row.severity || 'normal') : 'normal';
  modal(`<form data-form="ann">
    ${editing ? `<input type="hidden" name="id" value="${esc(row.id)}">` : ''}
    ${S.role === 'teacher' ? (() => {
      const cls = sortBy(list('classes').filter(c => myTeachClassIds().has(Number(c.id))), 'name');
      const cur = editing ? Number(row.class_id) : 0;
      return `<label class="field"><span>برای کلاس</span><select class="input" name="class_id" required>
        <option value="">— انتخاب —</option>${cls.map(c => `<option value="${c.id}" ${Number(c.id) === cur ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        <span class="small muted">دانش‌آموزان این کلاس و اولیای آن‌ها می‌بینند.</span></label>`;
    })() : ''}
    <label class="field"><span>عنوان</span><input class="input" name="title" required value="${esc(editing ? row.title : '')}"></label>
    <label class="field"><span>متن</span><textarea class="input" name="body" required>${esc(editing ? row.body : '')}</textarea></label>
    <label class="field"><span>اهمیت</span><select class="input" name="severity">
      <option value="normal" ${sev === 'normal' ? 'selected' : ''}>عادی</option>
      <option value="info" ${sev === 'info' ? 'selected' : ''}>اطلاع‌رسانی</option>
      <option value="important" ${sev === 'important' ? 'selected' : ''}>مهم</option></select></label>
    <button class="btn primary block">${editing ? 'ذخیرهٔ تغییرات' : 'انتشار'}</button>
  </form>`);
}

/* ── «مشخصات کامل»: همهٔ فیلدهای واردشده از اکسل، در همان‌جا قابل ویرایش ── */
function actUserFull(id) {
  const u = byId('users', Number(id));
  if (!u) return toast('این کاربر پیدا نشد — صفحه را تازه کنید', 'err');
  const lbl = {};
  if (typeof IMP_FIELDS !== 'undefined' && IMP_FIELDS.students) IMP_FIELDS.students.forEach(fd => { lbl[fd[0]] = fd[1]; });
  const inp = (k, title, val, extra) => `<label class="field"><span>${esc(title)}</span>
    <input class="input" name="${esc(k)}" value="${esc(val == null ? '' : val)}" ${extra || ''}></label>`;
  const nm = splitName(u);
  const core = [
    inp('first_name', 'نام', nm.first, 'required'),
    inp('last_name', 'نام خانوادگی', nm.last),
    inp('national_id', 'کد ملی', u.national_id || '', 'inputmode="numeric" maxlength="10" class="input ltr"'),
    `<label class="field"><span>تاریخ تولد (شمسی)</span>${jalaliDateControl('birth_date', u.birth_date || '')}</label>`,
    inp('gender', 'جنسیت', u.gender || ''),
    u.role === 'student' ? inp('grade', 'پایه', u.grade || '') : '',
  ].join('');
  /* شمارهٔ همراه‌ها — همان ستون‌های اکسل، همگی اینجا و همه قابل ویرایش.
     اگر در اکسل بوده و اینجا خالی است، یعنی آن ستون در مرحلهٔ نگاشت به
     «موبایل» وصل نشده بود؛ از این پس خودکار تشخیص داده می‌شود. */
  const numInp = (k, title, val) => `<label class="field grow" style="min-width:160px"><span>${esc(title)}</span>
    <input class="input ltr" name="${esc(k)}" inputmode="numeric" maxlength="14" value="${esc(val || '')}" placeholder="09xxxxxxxxx"></label>`;
  const phones = [
    numInp('phone', '📱 موبایل دانش‌آموز (نام کاربری)', u.phone),
    numInp('father_phone', '📱 موبایل پدر', u.father_phone),
    numInp('mother_phone', '📱 موبایل مادر', u.mother_phone),
    numInp('guardian_phone', '📱 موبایل سرپرست', u.guardian_phone),
  ].join('');
  const phoneKeys = ['phone', 'father_phone', 'mother_phone', 'guardian_phone'];
  const extras = (typeof IMP_EXTRA_FIELDS !== 'undefined' ? IMP_EXTRA_FIELDS : [])
    .filter(k => phoneKeys.indexOf(k) < 0 && ['first_name', 'last_name', 'gender'].indexOf(k) < 0)
    .map(k => inp(k, lbl[k] || k, u[k] || ''))
    .join('');
  /* فیلدهای دلخواهی که مدیر در ورود اکسل خودش تعریف کرده است */
  const customLabels = (typeof impCustomLabels === 'function' ? impCustomLabels() : {}) || {};
  const custom = Object.keys(u)
    .filter(k => /^x_/.test(k))
    .map(k => inp(k, customLabels[k] || 'مورد دلخواه', u[k] || ''))
    .join('');
  const grp = byId('classes', u.class_id) || {};
  S.modalTitle = 'مشخصات کامل — ' + u.name;
  modal(`<form data-form="user-full">
    <input type="hidden" name="id" value="${esc(u.id)}">
    <div class="small muted" style="margin-bottom:10px;line-height:2">
      نقش: <b>${esc(ROLE_FA[u.role] || u.role)}</b>
      ${grp.grade ? ' · پایه: <b>' + esc(grp.grade) + '</b>' : ''}
      ${grp.branch ? ' · رشته: <b>' + esc(grp.branch) + '</b>' : ''}
      <br>هر تغییری اینجا بدهید، همان لحظه در همهٔ بخش‌های برنامه (فهرست کاربران، حساب خودِ ولی، کارت پیوند و پروندهٔ دانش‌آموز) اعمال می‌شود.
    </div>
    <div class="row" style="flex-wrap:wrap;gap:0 10px">${core}</div>
    <div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--line)">
      <b class="small">شماره‌های همراه (از اکسل — قابل ویرایش)</b>
      <div class="row" style="flex-wrap:wrap;gap:0 10px;margin-top:6px">${phones}</div>
    </div>
    ${extras ? `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--line)">
      <b class="small">اطلاعات خانواده و تحصیلی (همان ستون‌های اکسل)</b>
      <div class="row" style="flex-wrap:wrap;gap:0 10px;margin-top:6px">${extras}</div></div>` : ''}
    ${custom ? `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--line)">
      <b class="small">ستون‌های دلخواه شما (از اکسل)</b>
      <div class="row" style="flex-wrap:wrap;gap:0 10px;margin-top:6px">${custom}</div></div>` : ''}
    <button class="btn primary block" style="margin-top:12px">ذخیرهٔ همهٔ مشخصات</button>
  </form>`, FORM_MODAL_OPTS)
}

/* ── پنجرهٔ «کاربری»: نام کاربری و رمز، در یک جا، قابل ویرایش و حذف ── */
async function actUserCreds(id) {
  const u = byId('users', Number(id));
  if (!u) return toast('این کاربر پیدا نشد — صفحه را تازه کنید', 'err');
  /* رمزها تنبل خوانده می‌شوند: فقط همین‌جا، نخستین بار که مدیر پنجرهٔ
     «کاربری» کسی را باز می‌کند — نه با هر ورود به صفحهٔ کاربران. */
  if (S.creds === undefined && !isPhoneMode() && typeof loadCreds === 'function') {
    toast('در حال خواندن رمزها…');
    await loadCreds();
    if (!byId('users', Number(id))) return;
  }
  const c = (S.creds && S.creds[u.id]) || null;
  const username = String((c && c.phone) || u.phone || u.national_id || '');
  /* F‑01: رمز فقط از پاسخ مدیر (رمزنگاری‌شده در سرور) می‌آید، نه از دادهٔ محلی */
  const password = (c && c.password) || '';
  S.modalTitle = 'کاربری — ' + fullName(u);
  modal(`<form data-form="user-creds">
    <input type="hidden" name="id" value="${esc(u.id)}">
    <div class="small muted" style="line-height:2;margin-bottom:10px">
      نقش: <b>${esc(ROLE_FA[u.role] || u.role)}</b>
      ${u.national_id ? ' · کد ملی: <span class="ltr">' + esc(u.national_id) + '</span>' : ''}
      <br>با همین دو چیز وارد برنامه می‌شود؛ روی هر گوشی و رایانه‌ای.
    </div>
    <label class="field"><span>نام کاربری (شمارهٔ همراه)</span>
      <input class="input ltr" name="phone" inputmode="numeric" maxlength="11" value="${esc(username)}" placeholder="09xxxxxxxxx"></label>
    <label class="field"><span>رمز عبور</span>
      <input class="input ltr" name="password" value="${esc(password)}" placeholder="رمز عبور" autocomplete="off"></label>
    <div class="row" style="gap:8px;margin-top:4px">
      <button class="btn sm ghost" type="button" data-act="user-auto-pw" data-id="${esc(u.id)}">رمز = کد ملی</button>
      <button class="btn sm ghost" type="button" data-act="user-pick-pw" data-id="${esc(u.id)}">رمز تصادفی</button>
    </div>
    <button class="btn primary block" style="margin-top:12px">ذخیرهٔ نام کاربری و رمز</button>
  </form>
  <div class="row" style="margin-top:10px;gap:8px;justify-content:flex-end">
    <button class="btn sm" type="button" data-act="creds-delete" data-id="${esc(u.id)}" style="background:#b91c1c;color:#fff">حذف این حساب</button>
  </div>
  <div class="small muted" style="margin-top:8px;line-height:1.9">
    اگر رمز را خالی بگذارید، همان رمز فعلی می‌ماند. هر تغییری اینجا بدهید، همان لحظه روی همهٔ دستگاه‌ها اعمال می‌شود و کاربر لازم نیست دوباره نصب کند.
  </div>`);
}

function actUserEdit(id) {
  const u = byId('users', Number(id));
  if (!u) return;
  S.modalTitle = 'ویرایش کاربر — ' + u.name;
  modal(`<form data-form="user-edit">
    <input type="hidden" name="id" value="${esc(u.id)}">
    <label class="field"><span>نام و نام خانوادگی</span><input class="input" name="name" value="${esc(u.name)}" required></label>
    <label class="field"><span>نام کاربری (شمارهٔ همراه)</span>
      <input class="input ltr" name="phone" inputmode="numeric" maxlength="11" value="${esc(u.phone || '')}" placeholder="09xxxxxxxxx"></label>
    <div class="row">
      <label class="field grow"><span>تاریخ تولد (شمسی)</span>${jalaliDateControl('birth_date', u.birth_date || '')}</label>
      <label class="field grow"><span>جنسیت</span>
        <select class="input" name="gender">
          <option value="">—</option>
          <option value="پسر" ${u.gender === 'پسر' ? 'selected' : ''}>پسر</option>
          <option value="دختر" ${u.gender === 'دختر' ? 'selected' : ''}>دختر</option>
        </select></label>
    </div>
    ${userRoleEditHtml(u)}
    ${u.role === 'student' ? userExtraFieldsHtml(u) : ''}
    <label class="field"><span>رمز عبور تازه (خالی بگذارید تا عوض نشود)</span>
      <input class="input ltr" name="password" placeholder="رمز تازه"></label>
    <div class="row" style="margin-top:6px">
      <label class="row small" style="gap:6px;align-items:center">
        <input type="checkbox" name="active" ${u.active !== false ? 'checked' : ''}> حساب فعال باشد
      </label>
    </div>
    <div class="small muted" style="margin-top:8px">اگر رمز را خالی بگذارید، همان رمز فعلی می‌ماند. رمز اولیهٔ هر کاربر برابر کد ملی اوست.</div>
    <button class="btn primary block" style="margin-top:10px">ذخیره</button>
  </form>`, FORM_MODAL_OPTS)
}

/* ── کلاس: ایجاد و ویرایش (پایه و رشته از فهرست تعریف‌ها می‌آید) ── */
function classFormHtml(c) {
  const opts = (arr, val) => arr.map(r =>
    `<option value="${esc(r.name)}" ${String(r.name) === String(val || '') ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
  const grades = lookupList('grade');
  const branches = lookupList('branch');
  const editing = c && c.id;
  const pick = (kind, listArr, val) => {
    if (!listArr.length) {
      return `<input class="input" name="${kind}" value="${esc(val || '')}" placeholder="در بخش ${LOOKUP_FA[kind]}ها تعریف کنید"${kind === 'grade' ? ' required aria-required="true"' : ''}>`;
    }
    /* مقدار فعلی اگر در فهرست تعریف‌ها نباشد هم نمایش داده شود، وگرنه
       ویرایشِ یک کلاس قدیمی بی‌خبر، پایه‌اش را عوض می‌کند. */
    const known = val && listArr.some(r => String(r.name) === String(val));
    const extra = val && !known ? `<option value="${esc(val)}" selected>${esc(val)} (تعریف نشده)</option>` : '';
    return `<select class="input" name="${kind}"${kind === 'grade' ? ' required aria-required="true"' : ''}>${extra}${opts(listArr, val)}</select>`;
  };
  const lvlOf = t => (typeof impGradeLevel === 'function' ? impGradeLevel(t) : 0);
  const gl = editing ? (Number(c.grade_level) || lvlOf(c.grade || c.name) || 0) : 0;
  const mode = editing ? (c.mode || (gl >= 10 ? 'field' : 'class')) : '';
  return `<form data-form="class">
    ${editing ? `<input type="hidden" name="id" value="${esc(c.id)}">` : ''}
    <label class="field"><span>نوع چیدمان</span>
      <select class="input" name="mode">
        <option value="" ${mode ? '' : 'selected'}>— خودکار از روی پایه —</option>
        <option value="class" ${mode === 'class' ? 'selected' : ''}>کلاس‌محور (ابتدایی و متوسطه اول)</option>
        <option value="field" ${mode === 'field' ? 'selected' : ''}>رشته‌محور (متوسطه دوم)</option>
      </select></label>
    <div class="small muted" style="margin:-4px 0 8px;line-height:2">
      کلاس‌محور: یک گروه ثابت مثل «دوم ب» که تا آخر سال عوض نمی‌شود و رشته ندارد.<br>
      رشته‌محور: فقط پایه + رشته (مثل «دهم الکترونیک»). محل برگزاری هر زنگ جداگانه در برنامهٔ هفتگی تعیین می‌شود.
    </div>
    <label class="field"><span>نام کلاس</span>
      <input class="input" name="name" value="${esc(editing ? c.name : '')}" placeholder="خالی بگذارید تا از پایه و رشته ساخته شود"></label>
    <div class="row">
      <label class="field grow"><span>پایه (الزامی)</span>${pick('grade', grades, editing ? c.grade : '')}</label>
      <label class="field grow"><span>رشته (فقط رشته‌محور)</span>${pick('branch', branches, editing ? c.branch : '')}</label>
    </div>
    <input type="hidden" name="kind" value="group">
    <div class="small muted">اگر پایه یا رشتهٔ دلخواه در فهرست نیست، در همین صفحه از بخش «پایه‌ها» یا «رشته‌ها» اضافه کنید.</div>
    <button class="btn primary block" style="margin-top:10px">${editing ? 'ذخیرهٔ تغییرات' : 'ایجاد کلاس'}</button>
  </form>`;
}
/* در رشته‌محور، «کلاس/کارگاه» فقط یک نام است (محل برگزاری). */
function roomFormHtml(c) {
  const editing = c && c.id;
  return `<form data-form="class">
    <input type="hidden" name="kind" value="room">
    ${editing ? `<input type="hidden" name="id" value="${esc(c.id)}">` : ''}
    <label class="field"><span>نام کلاس / کارگاه</span>
      <input class="input" name="name" value="${esc(editing ? c.name : '')}" placeholder="کلاس ۱۰۱ یا کارگاه الکترونیک" required></label>
    <div class="small muted" style="margin-top:6px">همین نام در برنامهٔ هفتگی به هر زنگ داده می‌شود. چیز دیگری لازم نیست.</div>
    <button class="btn primary block" style="margin-top:10px">${editing ? 'ذخیرهٔ تغییرات' : 'افزودن'}</button>
  </form>`;
}
function actClassAdd() { S.modalTitle = 'کلاس جدید'; modal(classFormHtml(null)); }
function actRoomAdd() { S.modalTitle = 'کلاس / کارگاه جدید'; modal(roomFormHtml(null)); }
function actRoomEdit(id) {
  const c = byId('classes', Number(id));
  if (!c) return toast('پیدا نشد', 'err');
  S.modalTitle = 'ویرایش — ' + c.name;
  modal(roomFormHtml(c));
}
function actClassEdit(id) {
  const c = byId('classes', Number(id));
  if (!c) return toast('این کلاس پیدا نشد — صفحه را دوباره باز کنید', 'err');
  S.modalTitle = 'ویرایش کلاس — ' + c.name;
  modal(classFormHtml(c));
}

/* ── پایه و رشته: افزودن و ویرایش ── */
function defFormHtml(kind, row) {
  const editing = row && row.id;
  return `<form data-form="def">
    <input type="hidden" name="kind" value="${esc(kind)}">
    ${editing ? `<input type="hidden" name="id" value="${esc(row.id)}">` : ''}
    <label class="field"><span>نام ${LOOKUP_FA[kind] || ''}</span>
      <input class="input" name="name" required value="${esc(editing ? row.name : (row && row.name) || '')}"></label>
    <label class="field"><span>ترتیب نمایش (اختیاری)</span>
      <input class="input ltr" name="order" inputmode="numeric" value="${esc(editing ? (row.order || '') : '')}" placeholder="۱، ۲، ۳ …"></label>
    <button class="btn primary block">${editing ? 'ذخیرهٔ تغییرات' : 'ثبت'}</button>
  </form>`;
}
function actDefAdd(kind, name) {
  kind = kind === 'branch' ? 'branch' : 'grade';
  S.modalTitle = 'افزودن ' + (LOOKUP_FA[kind] || 'مورد');
  modal(defFormHtml(kind, { name: name || '' }));
}
function actDefEdit(id) {
  const r = byId('lookups', Number(id));
  if (!r) return toast('این مورد پیدا نشد — صفحه را دوباره باز کنید', 'err');
  S.modalTitle = 'ویرایش ' + (LOOKUP_FA[r.kind] || 'مورد') + ' — ' + r.name;
  modal(defFormHtml(r.kind, r));
}

/* ── درس: افزودن و ویرایش ── */
function subjectFormHtml(sb) {
  const editing = sb && sb.id;
  return `<form data-form="subject">
    ${editing ? `<input type="hidden" name="id" value="${esc(sb.id)}">` : ''}
    <label class="field"><span>نام درس</span>
      <input class="input" name="name" required value="${esc(editing ? sb.name : '')}" placeholder="مثلاً ریاضی ۱"></label>
    <label class="field"><span>نوع درس</span>
      <select class="input" name="workshop">
        <option value="" ${editing && sb.workshop ? '' : 'selected'}>نظری — نمره از ۲۰</option>
        <option value="1" ${editing && sb.workshop ? 'selected' : ''}>کارگاهی — نمرهٔ عملی</option>
      </select></label>
    ${gradeSchemeOf(sb || {}) === 'descriptive' ? '' : `<label class="field"><span>شیوهٔ ارزشیابی</span>
      <select class="input" name="modular">
        <option value="" selected>خودکار — ${gradeSchemeOf(Object.assign({}, sb || {}, { modular: undefined })) === 'modular' ? 'پودمانی' : 'نوبتی (۰ تا ۲۰)'}</option>
        <option value="1" ${editing && sb.modular === true ? 'selected' : ''}>پودمانی — ۵ پودمان، شایستگی × ۵ + مستمر، قبولی ۱۲</option>
        <option value="0" ${editing && sb.modular === false ? 'selected' : ''}>نوبتی — نمره از ۲۰</option>
      </select></label>`}
    <button class="btn primary block">${editing ? 'ذخیرهٔ تغییرات' : 'ثبت درس'}</button>
  </form>`;
}
function actSubjectAdd() { S.modalTitle = 'درس جدید'; modal(subjectFormHtml(null)); }
function actSubjectEdit(id) {
  const sb = byId('subjects', Number(id));
  if (!sb) return toast('این درس پیدا نشد — صفحه را دوباره باز کنید', 'err');
  S.modalTitle = 'ویرایش درس — ' + sb.name;
  modal(subjectFormHtml(sb));
}

/* فیلدهای تکمیلیِ فرم کاربر — همان کلیدهایی که از اکسل هم می‌آیند،
   تا کاربر دستی هم بتواند همه‌چیز را ثبت کند. */
const USER_EXTRA_FORM = [
  ['father_name', 'نام پدر', ''], ['father_nid', 'کد ملی پدر', 'num'],
  ['father_phone', 'همراه پدر', 'num'], ['mother_name', 'نام مادر', ''],
  ['mother_nid', 'کد ملی مادر', 'num'], ['mother_phone', 'همراه مادر', 'num'],
  ['guardian_phone', 'همراه سرپرست', 'num'],
  ['landline', 'تلفن ثابت', 'num'], ['residence', 'محل سکونت', ''],
  ['address', 'نشانی', ''], ['last_gpa', 'معدل سال گذشته', 'num'],
  ['covered', 'حمایتی (بله/خیر)', ''], ['talent', 'استعداد', ''],
];
/* ردیف ۱۹۷ (F45/F47): بخش مخصوص نقش در «ویرایش کاربر» — همان کلیدهای server/policy.js
   STAFF_ACCESS و staff_access.dart. پیش از این ویرایش برای همه فیلدهای خانوادهٔ دانش‌آموز بود و
   تیک دسترسی، سمت، درس‌های دبیر، پایه/رشته/کلاس و نسبت ولی پس از ساخت عوض نمی‌شد. */
const EDIT_EXEC_ROLES = [['vice', 'معاون'], ['counselor', 'مشاور'], ['staff', 'کارمند'], ['office', 'اجرایی'], ['guard', 'نگهبان'], ['manager', 'مدیر']];
const EDIT_GRANTABLE = ['counselor', 'staff', 'office', 'guard'];
const EDIT_STAFF_ACCESS = [['attendance', 'حضور و غیاب دانش‌آموزان'], ['leaves', 'مرخصی‌ها'], ['notices', 'اطلاعیه‌ها'],
  ['schedule', 'برنامهٔ هفتگی'], ['classes', 'ساختار مدرسه و دروس'], ['grades', 'نمرات'],
  ['reports', 'گزارش‌ها (فقط دیدن)'], ['counsel', 'ارجاع به مشاور'], ['gate', 'درِ مدرسه (مراجعین و خروج زودهنگام)']];
/* ردیف ۱۹۷ (Q06): پیش‌فرض واقعی هر سمت — همان policy.ROLE_DEFAULT_ACCESS؛ access خالی = پیش‌فرض،
   ['none'] = «هیچ» (آگاهانه). فرم تیک‌های مؤثر را نشان می‌دهد و «هیچ‌کدام» را ['none'] ذخیره می‌کند. */
const EDIT_ROLE_DEFAULT_ACCESS = { staff: ['attendance', 'leaves', 'notices'],
  office: ['attendance', 'leaves', 'notices', 'classes', 'grades', 'reports'], guard: ['gate'], counselor: [] };
function editAccessOf(u) {
  const raw = (Array.isArray(u.access) ? u.access : String(u.access || '').split(',')).map(x => String(x).trim()).filter(Boolean);
  if (raw.includes('none')) return new Set();
  return new Set(raw.length ? raw : (EDIT_ROLE_DEFAULT_ACCESS[u.role] || []));
}
function userRoleEditHtml(u) {
  const sel = (name, pairs, val) => `<select class="input" name="${name}">${pairs.map(([v, t]) =>
    `<option value="${esc(v)}" ${String(v) === String(val == null ? '' : val) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  const text = (name, label, val) => `<label class="field grow" style="min-width:150px"><span>${label}</span><input class="input" name="${name}" value="${esc(val || '')}"></label>`;
  if (EDIT_EXEC_ROLES.some(([r]) => r === u.role)) {
    const have = editAccessOf(u);
    const isDefault = EDIT_GRANTABLE.includes(u.role) && !(Array.isArray(u.access) ? u.access.length : String(u.access || '').trim());
    return `<div class="row" style="flex-wrap:wrap">
      <label class="field grow"><span>سمت در مدرسه</span>${sel('role', EDIT_EXEC_ROLES, u.role)}</label>
      ${text('position', 'سمت / عنوان کار', u.position)}
    </div>
    <fieldset class="field" data-edit-access style="border:1px solid var(--line);border-radius:10px;padding:8px 10px">
      <legend class="small">سطح دسترسی (فقط مشاور، کارمند، اجرایی و نگهبان؛ معاون و مدیر همه‌چیز را دارند)</legend>
      ${isDefault ? `<div class="small muted" data-access-default>هنوز تیکی ذخیره نشده؛ پیش‌فرض سمت باز است (همین تیک‌ها).</div>` : ''}
      <div class="small muted">اگر هیچ تیکی نزنید، این شخص پس از ورود فقط راهنمای «دسترسی ندارید» را می‌بیند.</div>
      ${EDIT_STAFF_ACCESS.map(([k, t]) => `<label class="row small" style="gap:6px;align-items:center">
        <input type="checkbox" name="access_${k}" ${have.has(k) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}
    </fieldset>`;
  }
  if (u.role === 'student') {
    const g = lookupList('grade').map(x => [x.name, x.name]);
    const b = lookupList('branch').map(x => [x.name, x.name]);
    const cls = sortBy(list('classes'), 'name').map(c => [c.id, c.name]);
    return `<div class="row" style="flex-wrap:wrap">
      <label class="field grow"><span>پایه</span>${sel('grade', [['', '—'], ...g], u.grade)}</label>
      <label class="field grow"><span>رشته</span>${sel('field', [['', '—'], ...b], u.field)}</label>
      ${isFieldSchoolNow() ? '' : `<label class="field grow"><span>کلاس</span>${sel('class_id', [['', '—'], ...cls], u.class_id)}</label>`}
    </div>`;
  }
  if (u.role === 'parent') {
    return `<div class="row" style="flex-wrap:wrap">
      <label class="field grow"><span>نسبت با دانش‌آموز</span>${sel('relation', [['', '—'], ['پدر', 'پدر'], ['مادر', 'مادر'], ['سرپرست', 'سرپرست']], u.relation)}</label>
      ${text('job', 'شغل', u.job)}
    </div>`;
  }
  if (u.role === 'teacher') {
    const cur = Array.isArray(u.teaches) ? u.teaches : [];
    const curIds = new Set(cur.map(t => Number(t.subject_id)));
    return `<fieldset class="field" data-edit-teaches style="border:1px solid var(--line);border-radius:10px;padding:8px 10px">
      <legend class="small">دروسی که تدریس می‌کند</legend>
      ${sortBy(list('subjects'), 'name').map(sb => {
        const t = cur.find(x => Number(x.subject_id) === Number(sb.id));
        return `<label class="row small" style="gap:6px;align-items:center">
          <input type="checkbox" name="teach_${esc(sb.id)}" data-subject="${esc(sb.name)}" data-grade="${esc((t && t.grade) || '')}" data-branch="${esc((t && t.branch) || '')}" ${curIds.has(Number(sb.id)) ? 'checked' : ''}> ${esc(sb.name)}${t && t.grade ? ' — ' + esc(t.grade) : ''}</label>`;
      }).join('') || '<div class="small muted">هنوز درسی تعریف نشده.</div>'}
    </fieldset>
    <div class="row" style="flex-wrap:wrap">${text('position', 'سمت / عنوان کار', u.position)}</div>`;
  }
  return '';
}

function userExtraFieldsHtml(u) {
  const src = u || {};
  return `<div class="row" style="flex-wrap:wrap">
    ${USER_EXTRA_FORM.map(([k, label, mode]) => `<label class="field grow" style="min-width:150px">
      <span>${esc(label)}</span>
      <input class="input${mode === 'num' ? ' ltr' : ''}" name="${k}"
        ${mode === 'num' ? 'inputmode="numeric"' : ''}
        value="${esc(src[k] == null ? '' : src[k])}"></label>`).join('')}
  </div>`;
}

function actUserAdd(prefill, issueId) {
  S.modalTitle = 'کاربر جدید';
  const P = prefill || {};
  const pv = k => esc(P[k] == null ? '' : P[k]);
  S.fixIssueId = issueId || null;
  const roles = [['student', 'دانش‌آموز'], ['teacher', 'دبیر'], ['parent', 'ولی'], ['vice', 'معاون'],
    ['staff', 'کارمند'], ['office', 'اجرایی'], ['counselor', 'مشاور'], ['guard', 'نگهبان'], ['manager', 'مدیر']];
  modal(`<form data-form="user">
    <label class="field"><span>نام و نام خانوادگی</span><input class="input" name="name" required value="${pv('name')}"></label>
    <div class="row">
      <label class="field grow"><span>نقش</span><select class="input" name="role">
        ${roles.map(([v, t]) => `<option value="${v}" ${(P.role || 'student') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      ${isFieldSchoolNow() ? '' : `<label class="field grow"><span>کلاس (دانش‌آموز)</span><select class="input" name="class_id">
        <option value="">—</option>${sortBy(list('classes'), 'name').map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>`}
    </div>
    <div class="row">
      <label class="field grow"><span>کد ملی</span><input class="input ltr" name="national_id" inputmode="numeric" maxlength="10" value="${pv('national_id')}"></label>
      <label class="field grow"><span>شمارهٔ همراه (نام کاربری)</span><input class="input ltr" name="phone" inputmode="numeric" maxlength="11" placeholder="09…" value="${pv('phone')}"></label>
    </div>
    <div class="row">
      <label class="field grow"><span>نام ولی (اختیاری)</span><input class="input" name="parent_name" value="${pv('father_name')}"></label>
      <label class="field grow"><span>همراه ولی (اختیاری)</span><input class="input ltr" name="parent_phone" inputmode="numeric" maxlength="11" placeholder="09…" value="${pv('father_phone')}"></label>
    </div>
    <div class="row">
      <label class="field grow"><span>تاریخ تولد (شمسی)</span>${jalaliDateControl('birth_date', P.birth_date || '')}</label>
      <label class="field grow"><span>جنسیت</span>
        <select class="input" name="gender">
          <option value="">—</option>
          <option value="پسر">پسر</option>
          <option value="دختر">دختر</option>
        </select></label>
    </div>
    ${userExtraFieldsHtml(null)}
    <label class="field"><span>رمز عبور (اختیاری — پیش‌فرض: کد ملی)</span>
      <input class="input ltr" name="password" placeholder="اگر خالی بماند، کد ملی می‌شود"></label>
    <div class="small muted" style="margin-top:6px">نام کاربری هر کاربر همان <b>شمارهٔ همراه</b> است و رمزش <b>کد ملی</b>؛ هر دو بعداً از «ویرایش» قابل تغییرند.</div>
    <button class="btn primary block" style="margin-top:10px">ایجاد کاربر</button>
  </form>`, FORM_MODAL_OPTS)
}

/* ══════════════════════════════════════════════════════════════════
   ورود دسته‌ای از اکسل → client/import.js
   جادوگر چهار مرحله‌ای (انتخاب فایل، نگاشت، بررسی، ثبت) با چهار نوع
   فایل: دانش‌آموزان (۳۹ فیلد + ولی و کلاس)، دبیران، نمرات و حضور.
   ══════════════════════════════════════════════════════════════════ */

async function actBackupNow() {
  try { const r = await api('/api/admin/backup', { method: 'POST' }); toast('پشتیبان ساخته شد: ' + r.file, 'ok'); }
  catch (e) { toast('خطا: ' + e.message, 'err'); }
}

async function actDevices() {
  try {
    const r = await api('/api/admin/devices');
    const box = $('#devices-box');
    if (box) box.innerHTML = r.devices.length ? r.devices.map(d => `<div class="item" style="margin-top:6px">
      <div class="grow"><div class="t">${esc(d.user_name)} <span class="badge">${esc(ROLE_FA[d.role] || d.role)}</span></div>
      <div class="s">${esc(d.name || '')} · ${esc(d.platform)} · ${d.revoked ? 'باطل' : 'فعال'}</div></div>
      ${d.revoked ? '' : `<button class="btn sm danger" data-act="revoke-device" data-id="${d.id}">ابطال</button>`}
    </div>`).join('') : '<div class="muted small">دستگاهی ثبت نشده.</div>';
  } catch (e) { toast(e.message, 'err'); }
}

async function actBackups() {
  try {
    const r = await api('/api/admin/backups');
    S.modalTitle = 'نسخه‌های پشتیبان';
    modal(r.files.length ? `<div class="list">${r.files.map(f => `<div class="item"><div class="grow small ltr">${esc(f)}</div>
      <a class="btn sm" href="/api/admin/backups/${encodeURIComponent(f)}">دانلود</a></div>`).join('')}</div>`
      : '<div class="muted">نسخه‌ای نیست.</div>');
  } catch (e) { toast(e.message, 'err'); }
}

async function actAudit() {
  try {
    const r = await api('/api/admin/audit?limit=60');
    S.modalTitle = 'سابقهٔ تغییرات';
    modal(`<div class="table-wrap"><table><thead><tr><th>زمان</th><th>کاربر</th><th>عملیات</th><th>مجموعه</th></tr></thead><tbody>
      ${r.rows.map(a => `<tr><td class="small">${esc(jdate(a.at) + ' ' + time24(new Date(a.at)))}</td>
      <td class="small">${esc(a.user_id || '—')}</td><td class="small">${esc(a.action || '')}</td><td class="small">${esc(a.collection || '')}</td></tr>`).join('')}
    </tbody></table></div>`);
  } catch (e) { toast(e.message, 'err'); }
}

/* ردیف ۱۹۷ (Q12 / F19): تکلیف تازه برای یکی از کلاس‌های دبیر */
function actHwAdd() {
  const cls = sortBy(list('classes').filter(c => S.role === 'manager' || myTeachClassIds().has(Number(c.id))), 'name');
  if (!cls.length) return toast('کلاسی در برنامهٔ شما نیست — از مدیر بخواهید برنامهٔ هفتگی شما را ثبت کند', 'err');
  const subs = sortBy(list('subjects'), 'name');
  S.modalTitle = 'تکلیف تازه';
  modal(`<form data-form="hw">
    <label class="field"><span>کلاس</span><select class="input" name="class_id" required>
      ${cls.length > 1 ? '<option value="">— انتخاب —</option>' : ''}${cls.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>
    <label class="field"><span>درس</span><select class="input" name="subject_id"><option value="">—</option>${subs.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>
    <label class="field"><span>عنوان</span><input class="input" name="title" required maxlength="200" placeholder="مثلاً تمرین‌های صفحهٔ ۴۲"></label>
    <label class="field"><span>توضیح</span><textarea class="input" name="body" maxlength="2000"></textarea></label>
    <label class="field"><span>مهلت</span><input class="input" type="date" name="due"></label>
    <button class="btn primary block">ثبت تکلیف</button>
  </form>`);
}

/* ردیف ۱۹۷ (F19): یادداشت انضباطی (تشویق / تذکر / یادداشت) برای یک دانش‌آموزِ کلاس دبیر */
function actDiscAdd(sid) {
  const st = byId('users', Number(sid));
  if (!st) return toast('این دانش‌آموز پیدا نشد', 'err');
  S.modalTitle = 'یادداشت انضباطی — ' + (st.name || '');
  modal(`<form data-form="disc">
    <input type="hidden" name="student_id" value="${esc(st.id)}">
    <label class="field"><span>نوع</span><select class="input" name="kind">
      <option value="positive">تشویق</option><option value="negative">تذکر</option><option value="note" selected>یادداشت</option></select></label>
    <label class="field"><span>متن</span><textarea class="input" name="note" required maxlength="1000"></textarea></label>
    <div class="small muted">ولیِ دانش‌آموز، مشاور و مدیر این یادداشت را می‌بینند.</div>
    <button class="btn primary block">ثبت</button>
  </form>`);
}

/* ══════════════ «داشبورد کوییک» (ردیف UI-QUICK) ══════════════
   سه صحنهٔ قالبی که مالک تأیید کرده بود («عالی»)، این‌بار با دادهٔ واقعی همین سامانه:
     🌿 «داشبورد مدرسه» (روشن): وصول ثبت‌شدهٔ امسال (شهریه/کمک)، نمودار شش‌ماههٔ اخیر،
        روند تراکمی سال تحصیلی، آخرین پرداخت‌ها و «پرداخت‌های ضروریِ پیشِ رو» (از دفتر هزینهٔ
        دانش‌آموزی، فقط موارد اجباری با سررسید آینده).
     ⚡ «داشبورد ورزشی» (تیره): «برنامهٔ هفتگی مدرسه» از روی «برنامهٔ هفتگی» (هر روز شنبه تا
        جمعه؛ وضعیت هر روز نسبت به امروز)، تقویم جلالی ماه با روزهای دارای زنگ، و «برنامه‌های
        پیش رو» از وقت ملاقات‌های تعیین‌شده (نوع appointment، وضعیت scheduled).
     ▥ «مدیریت» (تیره): زنگ چیده‌شده در برنامهٔ هفتگی، پرداخت‌های ثبت‌شدهٔ امروز، وقت
        ملاقات‌های پیشِ رو و پوشش ثبت حضور امروز (نوار پیشرفت واقعی).
   هیچ عددی ساختگی نیست؛ هر بخش که داده‌ای ندارد حالت خالیِ صادقانه نشان می‌دهد. مبالغ به
   ریال و با همان ثبت‌های «کمک‌ها و شهریه» محاسبه می‌شود (بخشنامهٔ ۱۴۰۵: مدرسهٔ دولتی شهریهٔ
   اجباری ندارد — بنابراین نمودار در نبود ردیف شهریه، کمک‌های داوطلبانه را نشان می‌دهد). */

/* ── تاریخ جلالی: تبدیل شمسی→میلادی (همتای client/import.js impToGregorian) ── */
function boardJalaliToGy(jy, jm, jd) {
  let gy = jy <= 979 ? 621 : 1600;
  jy -= jy <= 979 ? 0 : 979;
  let days = 365 * jy + Math.floor(jy / 33) * 8 + Math.floor((jy % 33 + 3) / 4) + 78 + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  gy += 400 * Math.floor(days / 146097); days %= 146097;
  if (days > 36524) { gy += 100 * Math.floor((--days) / 36524); days %= 36524; if (days >= 365) days++; }
  gy += 4 * Math.floor(days / 1461); days %= 1461;
  if (days > 365) { gy += Math.floor((days - 1) / 365); days = (days - 1) % 365; }
  let gd = days + 1;
  const sal = [0, 31, ((gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 1;
  for (; gm <= 12 && gd > sal[gm]; gm++) gd -= sal[gm];
  return [gy, gm, gd];
}
function boardIsoOf(gy, gm, gd) {
  return gy + '-' + String(gm).padStart(2, '0') + '-' + String(gd).padStart(2, '0');
}
function boardJt(iso) {
  const d = new Date(String(iso || '').slice(0, 10) + 'T12:00:00');
  if (isNaN(d)) return null;
  return toJalali(d.getFullYear(), d.getMonth() + 1, d.getDate());
}
function boardJMonthLen(jy, jm) {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  const a = boardJalaliToGy(jy, 12, 1), b = boardJalaliToGy(jy + 1, 1, 1);
  return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86400000);
}
function boardShiftIso(iso, days) {
  const d = new Date(String(iso).slice(0, 10) + 'T12:00:00');
  if (isNaN(d)) return '';
  d.setDate(d.getDate() + days);
  return boardIsoOf(d.getFullYear(), d.getMonth() + 1, d.getDate());
}
function boardSchoolYearStartIso() {
  const t = boardJt(todayISO()) || (() => { const n = new Date(); return toJalali(n.getFullYear(), n.getMonth() + 1, n.getDate()); })();
  const sy = t[1] >= 7 ? t[0] : t[0] - 1;
  const g = boardJalaliToGy(sy, 7, 1);
  return boardIsoOf(g[0], g[1], g[2]);
}
function boardMonthAdd(jy, jm, k) {
  let m = jm + k, y = jy;
  while (m > 12) { m -= 12; y += 1; }
  while (m < 1) { m += 12; y -= 1; }
  return [y, m];
}
const boardFaMonth = i => J_MONTHS[i - 1];
function boardMoney(n) { return fa(Number(n || 0).toLocaleString('en-US')); }

/* ردیف‌های «کمک‌ها» (بی‌حذف)؛ هر خطا ⇒ فهرست خالی (محافظت‌شده) */
function boardContributions() {
  try { return list('contributions').filter(c => c && !c.deleted); } catch (e) { return []; }
}

/* آمار وصول: سال تحصیلی، هفتهٔ جاری/قبل، شش ماه اخیر، امروز، آخرین پرداخت‌ها */
function boardFinanceStats() {
  const rows = boardContributions();
  const today = todayISO();
  const startIso = boardSchoolYearStartIso();
  const sum = (arr, pred) => arr.reduce((a, r) => a + (pred && !pred(r) ? 0 : (Number(r.amount) || 0)), 0);
  const isTuition = r => String(r.kind || 'voluntary') === 'tuition';
  const inYear = r => String(r.date || '').slice(0, 10) >= startIso;
  const yearRows = rows.filter(inYear);
  const yearTuition = sum(yearRows, isTuition);
  const yearVoluntary = sum(yearRows, r => !isTuition(r));
  const d = (a, b) => String(a || '').slice(0, 10) >= b;
  const weekTotal = sum(rows, r => d(r.date, boardShiftIso(today, -6)));
  const prevWeekTotal = sum(rows, r => { const s = String(r.date || '').slice(0, 10); return s >= boardShiftIso(today, -13) && s <= boardShiftIso(today, -7); });
  const todayCount = rows.filter(r => String(r.date || '').slice(0, 10) === today).length;
  const hasTuition = rows.some(isTuition);
  const scoped = hasTuition ? rows.filter(isTuition) : rows.filter(r => !isTuition(r));
  const sDay = boardJt(today);
  const months = [];
  for (let k = 5; k >= 0; k -= 1) {
    const base = sDay || [0, 1, 1];
    const [jy, jm] = boardMonthAdd(base[0], base[1], -k);
    const mStart = boardIsoOf(...boardJalaliToGy(jy, jm, 1));
    const mEnd = boardIsoOf(...boardJalaliToGy(jy, jm, boardJMonthLen(jy, jm)));
    const total = scoped.reduce((a, r) => { const s = String(r.date || '').slice(0, 10); return s >= mStart && s <= mEnd ? a + (Number(r.amount) || 0) : a; }, 0);
    months.push({ jy, jm, label: boardFaMonth(jm), total, current: k === 0 });
  }
  const latest = rows.slice().sort((a, b) => (String(b.date || '') + String(b.id || '').padStart(6, '0')).localeCompare(String(a.date || '') + String(a.id || '').padStart(6, '0'))).slice(0, 5);
  const totalAll = sum(rows);
  return { today, startIso, yearTuition, yearVoluntary, weekTotal, prevWeekTotal, todayCount, hasTuition, months, latest, totalAll,
    yearTotal: yearTuition + yearVoluntary };
}

/* مسیر موج برای «روند سال»: ارزش‌ها → منحنی نرم (Catmull-Rom به Bézier) */
function boardWave(values) {
  const W = 300, H = 120, PAD = 10;
  if (!values.length) return { line: '', area: '' };
  const max = Math.max.apply(null, values.concat([1]));
  const pts = values.map((v, i) => [values.length === 1 ? W / 2 : PAD + i * ((W - 2 * PAD) / (values.length - 1)), H - 16 - (v / max) * (H - 42)]);
  let d = 'M' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1);
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += 'C' + c1x.toFixed(1) + ' ' + c1y.toFixed(1) + ' ' + c2x.toFixed(1) + ' ' + c2y.toFixed(1) + ' ' + p2[0].toFixed(1) + ' ' + p2[1].toFixed(1);
  }
  const last = pts[pts.length - 1], first = pts[0];
  return { line: d, area: d + 'L' + last[0].toFixed(1) + ' ' + H + 'L' + first[0].toFixed(1) + ' ' + H + 'Z' };
}

/* برنامه‌های پیش رو: وقت ملاقات‌های تعیین‌شدهٔ اولیا (واقعی؛ در نبودشان حالت خالی) */
function boardAppointments() {
  try {
    const today = todayISO();
    return list('parent_msgs')
      .filter(m => m && m.kind === 'appointment' && m.status === 'scheduled' && String(m.appt_date || '').slice(0, 10) >= today)
      .sort((a, b) => String(a.appt_date || '').localeCompare(String(b.appt_date || '')) || String(a.appt_time || '').localeCompare(String(b.appt_time || '')));
  } catch (e) { return []; }
}
function boardStudentName(id) {
  try { const u = id ? byId('users', Number(id)) : null; return (u && u.name) || ''; } catch (e) { return ''; }
}

/* هفتهٔ جاری (شنبه‌مبنا) برای «برنامهٔ هفتگی» */
function boardWeekRows() {
  const today = todayISO();
  const wIdx = weekdayIndex();
  /* هفته از شنبه (شاخص ۰) شروع می‌شود؛ di همان شاخص شنبه‌مبنیا است */
  const start = boardShiftIso(today, -wIdx);
  const bells = [];
  for (let i = 0; i < 7; i += 1) {
    const iso = boardShiftIso(start, i);
    const di = i;
    let rows = [];
    try { rows = list('schedule').filter(s => Number(s.weekday) === di); } catch (e) { rows = []; }
    const subjects = [];
    rows.forEach(s => { const n = (byId('subjects', s.subject_id) || {}).name; if (n && !subjects.includes(n)) subjects.push(n); });
    bells.push({ iso, di, label: J_DAYS[di], count: rows.length, subjects: subjects.slice(0, 2), extra: rows.length ? undefined : undefined });
  }
  return bells;
}

/* تقویم جلالیِ ماهِ جاری/آفست؛ روزهای دارای زنگ سبز می‌شوند */
function boardCalendarHtml() {
  const today = todayISO();
  const off = Number(S.boardMonthOffset || 0);
  const base = boardJt(today);
  const [jy, jm] = boardMonthAdd(base[0], base[1], off);
  const firstIso = boardIsoOf(...boardJalaliToGy(jy, jm, 1));
  const firstDow = weekdayIndex(new Date(firstIso + 'T12:00:00'));
  const len = boardJMonthLen(jy, jm);
  const hasBell = iso => { try { return list('schedule').some(s => Number(s.weekday) === weekdayIndex(new Date(iso + 'T12:00:00'))); } catch (e) { return false; } };
  let cells = '';
  for (let i = 0; i < firstDow; i += 1) cells += '<span></span>';
  for (let d = 1; d <= len; d += 1) {
    const iso = boardIsoOf(...boardJalaliToGy(jy, jm, d));
    const cls = [iso === today ? 'today' : '', iso !== today && hasBell(iso) ? 'green' : ''].filter(Boolean).join(' ');
    cells += `<b class="${cls}">${fa(d)}</b>`;
  }
  const back = `<button type="button" data-act="board-month" data-dir="-1" aria-label="ماه قبل">›</button>`;
  const fwd = `<button type="button" data-act="board-month" data-dir="1" aria-label="ماه بعد">‹</button>`;
  const cal = `<section class="calendar-box" aria-label="تقویم ${esc(boardFaMonth(jm) + ' ' + fa(jy))}">
      <div class="calendar-title"><strong>${esc(boardFaMonth(jm) + ' ' + fa(jy))}</strong><div>${back}${fwd}</div></div>
      <div class="weekdays"><span>ش</span><span>ی</span><span>د</span><span>س</span><span>چ</span><span>پ</span><span>ج</span></div>
      <div class="calendar-days">${cells}</div>
      <div class="calendar-legend"><span class="lg-green"></span>روزهای دارای زنگ</div>
    </section>`;
  return cal;
}

function boardInitMode() { return S.boardMode || 'finance'; }

/* ══ صحنهٔ ۱: «داشبورد مدرسه» (روشن) ══ */
function boardFinanceScene(ctx) {
  const f = ctx.finance;
  const chevron = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="m15 18-6-6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const emptyRow = '<tr><td colspan="4" class="muted" style="text-align:center;padding:18px">هنوز پرداختی ثبت نشده است — ثبت از صفحهٔ «کمک‌های مردمی» در نسخهٔ بومی یا پس از ورود مدیر انجام می‌شود.</td></tr>';
  const histRows = f.latest.length ? f.latest.map(c => {
    const payer = boardStudentName(c.student_id) || String(c.payer || '—');
    const initial = String(payer).trim().charAt(0) || '؟';
    const kindFa = String(c.kind || 'voluntary') === 'tuition' ? 'شهریه' : 'کمک داوطلبانه';
    return `<tr class="board-filterable"><td><div class="payee"><span aria-hidden="true">${esc(initial)}</span><div><b>${esc(payer)}</b><small>${esc(kindFa)}${c.receipt_no ? ' · رسید ' + esc(c.receipt_no) : ''}</small></div></div></td><td>${esc(jdate(c.date || ''))}</td><td class="status">ثبت شد</td><td>${boardMoney(c.amount)}</td></tr>`;
  }).join('') : emptyRow;
  const maxMonth = Math.max.apply(null, f.months.map(m => m.total).concat([0]));
  const bars = f.months.map(m => {
    const h = maxMonth > 0 ? Math.max(3, Math.round(m.total * 100 / maxMonth)) : 0;
    const label = Math.round(m.total / 10000000); /* میلیون ریال → فقط برای راهنما */
    return `<div class="bar-col${m.current ? ' chosen' : ''}" ${m.current ? `data-v="${boardMoney(m.total)} ریال"` : ''} title="${esc(m.label)}: ${boardMoney(m.total)} ریال${label ? '' : ''}"><i style="--h:${h}%"></i><span>${esc(m.label)}</span></div>`;
  }).join('');
  const cumulative = [];
  f.months.reduce((a, m) => { const n = a + m.total; cumulative.push(n); return n; }, 0);
  const wave = boardWave(cumulative);
  const delta = f.prevWeekTotal > 0 ? Math.round((f.weekTotal - f.prevWeekTotal) * 100 / f.prevWeekTotal) : null;
  const deltaBadge = delta === null ? '<span class="badge flat">—</span>'
    : `<span class="badge">${delta >= 0 ? '+' : ''}${fa(delta)}٪</span>`;
  const chartTitle = f.hasTuition ? 'نرخ رشد وصول شهریه' : 'کمک‌های داوطلبانه هر ماه';
  const chartSub = f.hasTuition ? 'برگرفته از ثبت‌های «شهریه»' : 'برگرفته از ثبت‌های «کمک داوطلبانه»';
  const yearLabel = f.hasTuition ? 'شهریهٔ امسال' : 'کمک امسال';
  const feeRows = ctx.upcomingFees;
  const feeHtml = feeRows.length
    ? `<div class="mandatory-list">${feeRows.slice(0, 3).map(x => `<div class="mandatory-item board-filterable"><span aria-hidden="true">${esc(x.ico)}</span><div><b>${esc(x.title)}</b><small>${esc(x.due ? jdate(x.due) : 'بدون سررسید')}${Number(x.remaining || 0) > 0 ? ' · مانده ' + boardMoney(x.remaining) + ' ریال' : ''}</small></div></div>`).join('')}</div>
       <p>${fa(feeRows.length)} پرداخت ضروریِ پیشِ رو در دفتر هزینهٔ مدرسه</p>`
    : `<div class="empty-note">پرداخت ضروریِ آینده‌ای در «دفتر هزینهٔ دانش‌آموزی» ثبت نشده است.<p><a href="#/fees">رفتن به دفتر هزینه ←</a></p></div>`;
  return `
  <section class="ql-scene ql-finance${boardInitMode() === 'finance' ? ' active' : ''}" id="ql-scene-finance" aria-label="داشبورد مدرسه">
    <header class="topbar">
      <div class="brand"><span aria-hidden="true">پ</span> پایش</div>
      <nav class="topnav" aria-label="منوی سریع">
        <a class="selected" href="#/board" aria-current="page">داشبورد</a>
        <a href="#/reports">گزارش‌ها</a>
        <a href="#/fees">تراکنش‌ها</a>
        <a href="#/users">مخاطبان</a>
      </nav>
      <div class="header-tools">
        <a class="icon-btn" href="#/home" aria-label="بازگشت به داشبورد اصلی" title="داشبورد اصلی">${chevron.replace('m15 18-6-6 6-6', 'm9 18 6-6-6-6')}</a>
        <a class="avatar me" href="#/system" title="حساب من" aria-label="حساب من">${esc(String((S.user && S.user.name) || 'م').trim().charAt(0))}</a>
      </div>
    </header>

    <div class="welcome">
      <h1>${esc(ctx.greeting)}، <span>${esc(ctx.roleFa)}</span></h1>
      <div>
        <span class="date-pill">${esc(ctx.todayLong)}</span>
        <span class="date-pill now-pill">${esc(ctx.bellNowLabel)}</span>
      </div>
    </div>

    <div class="finance-shell">
      <aside class="rail light" aria-label="میان‌برها">
        <a class="rail-btn on" href="#/board" aria-current="page" aria-label="نمای کلی">▦</a>
        <a class="rail-btn" href="#/reports" aria-label="گزارش‌ها">📈</a>
        <a class="rail-btn" href="#/fees" aria-label="دفتر هزینه">🧾</a>
        <a class="rail-btn" href="#/schedule" aria-label="برنامهٔ هفتگی">🗓️</a>
        <hr>
        <a class="rail-btn" href="#/announcements" aria-label="اطلاعیه‌ها">📣</a>
        <a class="rail-btn" href="#/pmsgs" aria-label="پیام اولیا">💬</a>
        <a class="rail-btn bottom" href="#/system" aria-label="سیستم">⚙️</a>
      </aside>

      <main class="financial-grid">
        <article class="card wallet-card">
          <div class="card-title"><div><h2>کیف پول مدرسه</h2><p>از روی ثبت‌های «کمک‌ها و شهریه» — بدون اتصال بانکی</p></div><a class="corner" href="#/fees" aria-label="جزئیات">↖</a></div>
          <div class="credit-card" aria-label="کارت مدرسه">
            <div class="credit-top"><strong>PAYESH</strong><span aria-hidden="true">)))</span></div>
            <small>کارت مدرسه — دفتر ثبت داخلی</small>
            <div class="balance">${boardMoney(f.yearTotal)}</div>
            <div class="credit-bottom"><span>ریال · از ${esc(jdate(f.startIso))}</span><span>امسال</span></div>
          </div>
          <div class="card sub-split" aria-label="تفکیک سال تحصیلی">
            <div class="revenue"><div><p>${esc(yearLabel)}</p><strong>${boardMoney(f.hasTuition ? f.yearTuition : f.yearVoluntary)} <small>ریال</small></strong></div><span class="badge">${esc(f.hasTuition ? 'شهریه' : 'کمک')}</span></div>
            <div class="revenue"><div><p>${esc(f.hasTuition ? 'کمک داوطلبانه (امسال)' : '—')}</p><strong>${boardMoney(f.hasTuition ? f.yearVoluntary : 0)} <small>ریال</small></strong></div></div>
          </div>
          <div class="revenue week-line"><div><p>وصول هفت روز اخیر</p><strong>${boardMoney(f.weekTotal)} <small>ریال</small></strong></div>${deltaBadge}</div>
        </article>

        <article class="card engagement">
          <div class="card-title"><h2>${esc(chartTitle)}<small class="card-sub">${esc(chartSub)}</small></h2><span class="period-note">۶ ماه اخیر</span></div>
          ${maxMonth > 0 ? `<div class="chart-wrap" role="img" aria-label="نمودار میله‌ای ${esc(chartTitle)}">
            <div class="bars">${bars}</div>
          </div>` : '<div class="empty-note tall">هنوز پرداختی در این بازه ثبت نشده است.</div>'}
        </article>

        <article class="card total-card">
          <div class="card-title"><div><h2>روند سال تحصیلی</h2><p>مجموع تراکمی پرداخت‌های ثبت‌شده</p></div></div>
          <div class="total"><p>مجموع شش ماه اخیر</p><strong>${boardMoney(f.months.reduce((a, m) => a + m.total, 0))}</strong><small>ریال · ${esc(boardFaMonth((boardJt(todayISO()) || [0, 1, 1])[1]))} تا امروز</small></div>
          ${wave.line ? `<svg class="wave" viewBox="0 0 300 120" preserveAspectRatio="none" role="img" aria-label="روند تراکمی">
            <defs><linearGradient id="ql-gfill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#128657" stop-opacity=".3"/><stop offset="1" stop-color="#128657" stop-opacity="0"/></linearGradient></defs>
            <path class="wave-area" fill="url(#ql-gfill)" d="${wave.area}"/>
            <path class="wave-line" d="${wave.line}"/>
          </svg>` : '<div class="empty-note">داده‌ای برای روند نیست.</div>'}
          <div class="money-actions"><a class="primary" href="#/fees">دفتر هزینه ↗</a><a href="#/reports">گزارش‌ها ↙</a></div>
        </article>

        <article class="card history">
          <div class="card-title"><div><h2>تاریخچهٔ پرداخت‌ها</h2><p>آخرین پرداخت‌های ثبت‌شده در کمک‌ها و شهریه</p></div><a class="corner" href="#/fees" aria-label="همهٔ تراکنش‌ها">↖</a></div>
          <div class="table-scroll">
            <table>
              <thead><tr><th>پرداخت‌کننده / دانش‌آموز</th><th>تاریخ</th><th>وضعیت</th><th>مبلغ (ریال)</th></tr></thead>
              <tbody>${histRows}</tbody>
            </table>
          </div>
        </article>

        <div class="side-cards">
          <article class="card credit-amount">
            <div class="card-title"><div><h2>جمع وصول امسال</h2><p>${esc(jdate(f.startIso))} تا امروز</p></div><span aria-hidden="true">🏦</span></div>
            <div class="revenue"><strong>${boardMoney(f.yearTotal)}</strong><span class="badge flat">ریال</span></div>
            <p class="mini-line">شهریه ${boardMoney(f.yearTuition)} · کمک ${boardMoney(f.yearVoluntary)}</p>
          </article>
          <article class="card mandatory">
            <div class="card-title"><div><h2>پرداخت‌های ضروری</h2><p>هزینه‌های اجباریِ دفتر هزینهٔ مدرسه با سررسید آینده</p></div><a class="corner" href="#/fees" aria-label="دفتر هزینه">↖</a></div>
            ${feeHtml}
          </article>
        </div>
      </main>
    </div>
  </section>`;
}

/* ══ صحنهٔ ۲/۳: «داشبورد ورزشی» و «پنل مدیریت» (تیره) — یک صحنه با دو نما (مثل قالب) ══ */
function boardDarkScene(ctx) {
  const mode = boardInitMode();
  const darkActive = mode === 'fitness' || mode === 'admin';
  return `
  <section class="ql-scene ql-dark${darkActive ? ' active' : ''}" id="ql-scene-dark" aria-label="${mode === 'admin' ? 'پنل مدیریت' : 'داشبورد ورزشی'}">
    <aside class="rail dark" aria-label="ابزارها">
      <span class="fitness-logo" aria-hidden="true">↔</span>
      <div class="fitness-menu">
        <a class="rail-btn on" href="#/board" aria-current="page" aria-label="نمای کلی">▦</a>
        <a class="rail-btn" href="#/schedule" aria-label="برنامه">📊</a>
        <a class="rail-btn" href="#/reports" aria-label="گزارش‌ها">📈</a>
        <a class="rail-btn" href="#/pmsgs" aria-label="پیام‌ها">💬</a>
        <a class="rail-btn" href="#/announcements" aria-label="اطلاعیه‌ها">📣</a>
        <a class="rail-btn" href="#/system" aria-label="سیستم">⚙️</a>
      </div>
    </aside>

    <main class="glass workout-panel">
      <header class="fitness-header">
        <div><h1>${esc(ctx.greeting)}${ctx.userName ? '، ' + esc(ctx.userName) : ''} 🌅</h1><p>امروز ${esc(ctx.todayLong)}${ctx.bellNowLabel ? ' · ' + esc(ctx.bellNowLabel) : ''}</p></div>
        <div class="fit-tools">
          <label class="search-box"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/></svg><input type="search" data-board-filter placeholder="بین برنامه‌ها جستجو کن…" aria-label="جستجو در این صفحه"></label>
          <a class="icon-btn" href="#/announcements" aria-label="اطلاعیه‌ها"><svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5zM10 21h4"/></svg>${ctx.hasAnnouncements ? '<i></i>' : ''}</a>
        </div>
      </header>
      <div class="view-workouts"${mode === 'admin' ? ' style="display:none"' : ''}>${boardWorkoutInner(ctx)}</div>
      <div class="view-admin"${mode === 'fitness' ? ' style="display:none"' : ''}>${boardAdminInner(ctx)}</div>
    </main>

    <aside class="glass profile-panel" aria-label="خلاصهٔ مدرسه">
      <header class="profile-head"><span class="avatar warm" aria-hidden="true">${esc(String(ctx.userName || 'م').trim().charAt(0))}</span><div><strong>${esc(ctx.userName || ctx.roleFa)}</strong><small>${esc(ctx.roleFa)}</small></div><a class="more" href="#/system" aria-label="حساب من">•••</a></header>
      <div class="body-stats" aria-label="مدرسه در یک نگاه">
        <div><b>${fa(ctx.counts.students)}</b><span>دانش‌آموز</span></div>
        <div><b>${fa(ctx.counts.teachers)}</b><span>دبیر</span></div>
        <div><b>${fa(ctx.counts.classes)}</b><span>کلاس</span></div>
      </div>
      ${boardCalendarHtml()}
      <div class="schedule-title"><h2>برنامه‌های پیش رو</h2><a href="#/pmsgs">مشاهده همه</a></div>
      <div class="sessions-wrap">${ctx.appointmentsHtml}</div>
    </aside>
  </section>`;
}

function boardSessionsHtml() {
  const appts = boardAppointments();
  if (!appts.length) {
    return '<div class="empty-note">وقت ملاقاتِ تعیین‌شده‌ای پیشِ رو ثبت نشده است.<p><a href="#/pmsgs">رفتن به پیام اولیا ←</a></p></div>';
  }
  return appts.slice(0, 3).map(m => {
    const sid = boardStudentName(m.student_id);
    return `<a class="session board-filterable" href="#/pmsgs"><span class="session-thumb" aria-hidden="true">📅</span><span class="session-body"><span class="session-tag">وقت ملاقات</span><strong>${esc(sid || 'ملاقات خانواده')}</strong><small>${esc(m.appt_time ? 'ساعت ' + m.appt_time : 'زمان تعیین‌شده')}${m.want_time ? ' · خواسته‌شده: ' + esc(m.want_time) : ''}</small></span><span class="session-date">${esc(jdate(m.appt_date))}</span></a>`;
  }).join('');
}

function boardWorkoutInner(ctx) {
  const week = ctx.week;
  const today = todayISO();
  const rowsHtml = week.map(d => {
    const state = d.iso < today ? 'done' : d.iso === today ? 'progress' : 'scheduled';
    const status = state === 'done' ? 'برگزار شد ✓' : state === 'progress' ? 'امروز' : 'برنامه‌ریزی شده';
    const subj = d.subjects.length ? esc(d.subjects.join(' · ')) : 'زنگی چیده نشده';
    return `<a class="workout-row board-filterable" href="#/schedule"><span><small class="${state}">${esc(d.label)} ${esc(jdate(d.iso))}</small><b>${d.count ? fa(d.count) + ' زنگ — ' + subj : 'بدون برنامه'}</b></span><span class="workout-status ${state}">${esc(status)}</span></a>`;
  }).join('');
  const total = week.reduce((a, d) => a + d.count, 0);
  return `
        <div class="workout-heading">
          <div><h2>برنامهٔ ورزشی و زنگ صبحگاهی هفته</h2><p>از روی «برنامهٔ هفتگی» مدرسه — ${fa(total)} زنگ چیده شده</p></div>
          <a class="orange" href="#/schedule">＋ افزودن برنامه</a>
        </div>
        <div class="workout-list">${total ? rowsHtml : '<div class="empty-note tall">هنوز زنگی در «برنامهٔ هفتگی» چیده نشده است.<p><a href="#/schedule">رفتن به برنامهٔ هفتگی ←</a></p></div>'}</div>`;
}

function boardAdminInner(ctx) {
  const a = ctx.admin;
  return `
        <div class="workout-heading">
          <div><h2>پنل مدیریت مدرسه</h2><p>خلاصهٔ واقعیِ ثبت‌های همین سامانه</p></div>
        </div>
        <div class="admin-stats">
          <article><strong>${fa(a.bellsWeek)}</strong><span>زنگ چیده‌شده در برنامهٔ هفتگی</span></article>
          <article><strong>${fa(a.paidToday)}</strong><span>پرداخت ثبت‌شدهٔ امروز</span></article>
          <article><strong>${fa(a.apptUpcoming)}</strong><span>وقت ملاقات پیشِ رو</span></article>
        </div>
        <div class="progress-note">پوشش ثبت حضور امروز — از ${fa(a.students)} دانش‌آموز، حضور ${fa(a.marked)} نفر ثبت شده (<b>${fa(a.coverage)}٪</b>)</div>
        <progress class="progress-bar" max="100" value="${a.coverage}" aria-label="پوشش ثبت حضور امروز"></progress>
        <p class="progress-hint"><a href="#/attendance-report">رفتن به گزارش حضور ←</a></p>`;
}

/* ══ صفحهٔ «داشبورد کوییک» ══ */
PAGES.board = () => {
  if (S.role !== 'manager' && S.role !== 'vice' && S.role !== 'deputy') {
    return pageHead('داشبورد کوییک') + empty('این صفحه برای مدیر مدرسه است.');
  }
  const f = boardFinanceStats();
  const today = todayISO();
  const students = (() => { try { return list('users').filter(rosterStudent).length; } catch (e) { return 0; } })();
  const teachers = (() => { try { return list('users').filter(u => u && u.role === 'teacher').length; } catch (e) { return 0; } })();
  const classCount = (() => { try { return list('classes').filter(c => String(c.kind || 'class') !== 'room').length; } catch (e) { return 0; } })();
  const marked = (() => { try { const ids = new Set(); list('attendance').forEach(a => { if (a && a.date === today && a.student_id != null) ids.add(Number(a.student_id)); }); return ids.size; } catch (e) { return 0; } })();
  const coverage = students ? Math.min(100, Math.round(marked * 100 / students)) : 0;
  const bellsWeek = (() => { try { return list('schedule').length; } catch (e) { return 0; } })();
  const upcomingFees = (() => { try {
    const t = today;
    return feeList('fee_items')
      .filter(x => x && x.active !== false && x.mandatory !== false && String(x.due_date || '').slice(0, 10) >= t)
      .sort((a, b) => String(a.due_date || '').localeCompare(String(b.due_date || '')))
      .map(x => {
        let remaining = 0;
        try {
          remaining = feeAssignmentDebts(feeList('fee_assignments').filter(a => Number(a.item_id) === Number(x.id)), feeList('fee_payments')).reduce((a, r) => a + (r.remaining || 0), 0);
        } catch (e) { remaining = 0; }
        return { title: x.title || 'هزینه', due: x.due_date || '', remaining, ico: '🧾' };
      });
  } catch (e) { return []; } })();
  const appts = boardAppointments();
  const mode = boardInitMode();
  const bellNow = (() => { try { return currentBell(); } catch (e) { return null; } })();
  const hour = now().getHours();
  const ctx = {
    finance: f,
    week: boardWeekRows(),
    greeting: hour < 12 ? 'صبح بخیر' : hour < 17 ? 'ظهر بخیر' : hour < 20 ? 'عصر بخیر' : 'شب بخیر',
    userName: String((S.user && S.user.name) || '').trim(),
    roleFa: 'مدیر مدرسه',
    todayLong: J_DAYS[weekdayIndex()] + '، ' + fa(jdate(today)),
    bellNowLabel: bellNow ? 'الان در: ' + (bellNow.label || ('زنگ ' + fa(bellNow.order))) : 'بین زنگ‌های درسی',
    hasAnnouncements: (() => { try { return list('announcements').length > 0; } catch (e) { return false; } })(),
    counts: { students, teachers, classes: classCount },
    appointmentsHtml: boardSessionsHtml(),
    admin: { bellsWeek, paidToday: f.todayCount, apptUpcoming: appts.length, students, marked, coverage },
    upcomingFees,
  };
  return `<div class="qlb" data-ql-mode="${esc(mode)}">
    ${boardFinanceScene(ctx)}
    ${boardDarkScene(ctx)}
    <nav class="ql-switcher" aria-label="تغییر حالت داشبورد">
      <span class="switch-label">تغییر حالت</span>
      <button type="button" data-act="board-mode" data-mode="fitness" aria-pressed="${mode === 'fitness'}" class="${mode === 'fitness' ? 'active' : ''}">⚡ <span>داشبورد ورزشی</span></button>
      <button type="button" data-act="board-mode" data-mode="finance" aria-pressed="${mode === 'finance'}" class="${mode === 'finance' ? 'active' : ''}">🌿 <span>داشبورد مدرسه</span></button>
      <button type="button" data-act="board-mode" data-mode="admin" aria-pressed="${mode === 'admin'}" class="${mode === 'admin' ? 'active' : ''}">▥ <span>مدیریت</span></button>
    </nav>
    <p class="ql-note">اعداد این صفحه از ثبت‌های همین سامانه محاسبه می‌شوند؛ هیچ عددی نمونه یا ساختگی نیست.</p>
  </div>`;
};
