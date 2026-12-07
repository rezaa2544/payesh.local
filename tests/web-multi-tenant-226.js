// ردیف ۲۲۶ — قاطی‌شدن اطلاعات مدرسه‌ها در کلاینت وب (چند‌مدرسه‌ای روی یک مبدأ)
//
//   گزارش: docs/cloud/reports/MULTI-SCHOOL-CLIENT-MIXING-REPORT.fa.md
//   ریشه: صف نوشته‌های ارسال‌نشده و مکان‌نماهای همگام‌سازی وب در کلیدهای سراسری
//   localStorage بودند و به «مدرسه/کاربر» تعلق نداشتند — با تعویض مدرسه در یک
//   مرورگر، صف مدرسهٔ قبلی به سرور مدرسهٔ تازه POST می‌شد (قاطی‌شدن و شمارش
//   اشتباه کاربران) و مکان‌نمای کهنه، pull مدرسهٔ تازه را خالی/کهنه می‌گذاشت.
//   رفع: «مالکِ وضعیت پایدار وب» (قرینهٔ DeviceOwner بومی، ردیف ۷۴) در
//   client/app.js — ادعا پیش از هر pull/flush:
//     · همان مالک ⇒ ادامهٔ عادی؛
//     · مالک تازه و بدون نوشتهٔ ارسال‌نشده ⇒ پاک‌سازی وضعیت قبلی و pull از صفر؛
//     · مالک تازه و صف پُر ⇒ بلاک با پیام فارسی — هیچ ارسالی به سرور تازه نمی‌رود
//       و کاربر قبلی باید یک‌بار وارد شود تا صفش به سرور خودش برود.
//
//   W1  صف مدرسهٔ قبلی + مالک تازه ⇒ بلاک؛ هیچ چیزی به سرور تازه POST نمی‌شود
//   W2  بعد از خالی‌شدن صف ⇒ تعویض؛ مکان‌نماها پاک و pull از صفر شروع می‌شود
//   W3  همان مالک (ریلود/ارتقا) ⇒ ادامه؛ صف دست‌نخورده می‌ماند
//   W4  صفِ بی‌برچسبِ پیش از رفع به «آخرین کاربرِ شناس مرورگر» نسبت داده می‌شود
//   W5  صندوقچهٔ ماندگار (IndexedDB) هم در شمارش «فعال» دیده می‌شود
//   W6  در start() ادعا پیش از pullAll/flushQueue آمده (جای درست، سطح منبع)
//   W7  «این دستگاه من نیست» = بازنشانی کامل وضعیت پایدار (مسیر گشایش بلاک)
//
// خط آخر: WEB-MULTI-TENANT-OK checks=N | WEB-MULTI-TENANT-FAIL failures=N
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const strip = (f) => read(f).replace(/^'use strict';?\s*/m, '');

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('ok   ' + name); }
  else { failed++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

const TAG_A = 'id:100/u1';          // مدرسهٔ الف، کاربر ۱
const TAG_B = 'id:200/u9';          // مدرسهٔ ب، کاربر ۹

/* وضعیت پایدار پیش از بوتِ app.js در localStorage می‌نشیند — S همان را در
   آغاز می‌خواند (S و letها script-scoped اند و از evalهای بعدی دیده نمی‌شوند) */
function newBrowser(seed, withPages) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://school.example/', runScripts: 'outside-only', pretendToBeVisual: true,
  });
  const win = dom.window;
  win.addEventListener('error', (ev) => { console.error('jsdom error:', ev.message); });
  if (seed) seed(win);
  win.eval((withPages ? strip('client/formkit.js') + '\n;\n' + strip('client/pages.js') + '\n;\n' : '') + strip('client/app.js'));
  return { dom, win };
}

(async () => {
  /* W1 — صف مدرسهٔ قبلی + مالک تازه ⇒ بلاک؛ هیچ چیزی به سرور تازه نمی‌رود */
  {
    const { win } = newBrowser((win) => {
      win.localStorage.setItem('payesh.queue', JSON.stringify([
        { uid: 'op-a1', collection: 'grades', type: 'grade-create', id: null, payload: { student_id: 5, value: 20 }, at: '2026-12-01T10:00:00Z' },
      ]));
      win.localStorage.setItem('payesh.review', JSON.stringify([{ uid: 'rv-1' }]));
      win.localStorage.setItem('payesh.state.owner', TAG_A);
      win.localStorage.setItem('payesh.sync_at', '2026-12-01T00:00:00.000Z');
      win.localStorage.setItem('payesh.sync_id', '7');
      win.localStorage.setItem('payesh.pull_etag', JSON.stringify({ since: '2026-12-01T00:00:00.000Z', since_id: 0, etag: 'W/"a1"' }));
      win.localStorage.setItem('payesh.live.seq', '42');
    });
    const r = await win.eval(`claimClientState(stateOwnerTag({ id: 200, name: 'مدرسهٔ ب' }, { id: 9 }))`);
    check('W1-claim بلاک شد', r === 'blocked', 'نتیجه: ' + r);
    check('W1-صف مدرسهٔ الف دست‌نخورده', JSON.parse(win.localStorage.getItem('payesh.queue')).length === 1);
    check('W1-برچسب مالکِ قبلی ماند', win.localStorage.getItem('payesh.state.owner') === TAG_A);
    check('W1-مکان‌نمای sync پاک نشده (مالکِ کاربر قبلی است)', win.localStorage.getItem('payesh.sync_at') === '2026-12-01T00:00:00.000Z');
    const fl = await win.eval('flushQueue()');
    check('W1-flush بلاک است؛ چیزی به سرور تازه POST نشد', fl && fl.blocked === true && fl.pushed === 0, JSON.stringify(fl));
    check('W1-پرچم بلاک ثبت شد', win.localStorage.getItem('payesh.state.blocked') === '1');
  }

  /* W2 — بعد از خالی‌شدن صف (کاربر قبلی همگام شد) ⇒ تعویض؛ pull از صفر */
  {
    const { win } = newBrowser((win) => {
      win.localStorage.setItem('payesh.queue', '[]');
      win.localStorage.setItem('payesh.state.owner', TAG_A);
      win.localStorage.setItem('payesh.sync_at', '2026-12-01T00:00:00.000Z');
      win.localStorage.setItem('payesh.sync_id', '7');
      win.localStorage.setItem('payesh.pull_etag', JSON.stringify({ etag: 'W/"a1"' }));
      win.localStorage.setItem('payesh.live.seq', '42');
    });
    const r = await win.eval(`claimClientState(stateOwnerTag({ id: 200, name: 'مدرسهٔ ب' }, { id: 9 }))`);
    check('W2-claim تعویض شد', r === 'switched', 'نتیجه: ' + r);
    check('W2-مکان‌نمای sync مدرسهٔ قبلی پاک شد (pull از صفر)', win.localStorage.getItem('payesh.sync_at') === null);
    check('W2-since_id پاک شد', win.localStorage.getItem('payesh.sync_id') === null);
    check('W2-ETag کهنه پاک شد', win.localStorage.getItem('payesh.pull_etag') === null);
    check('W2-مکان‌نمای رویداد زنده پاک شد', win.localStorage.getItem('payesh.live.seq') === null);
    check('W2-برچسب مالک تازه ثبت شد', win.localStorage.getItem('payesh.state.owner') === TAG_B);
    check('W2-صف در حافظهٔ پایدار خالی شد', win.localStorage.getItem('payesh.queue') === null);
  }

  /* W3 — همان مالک (ریلود/ارتقا) ⇒ ادامه؛ صف دست‌نخورده */
  {
    const { win } = newBrowser((win) => {
      win.localStorage.setItem('payesh.queue', JSON.stringify([
        { uid: 'op-a2', collection: 'attendance', type: 'att-set', payload: {}, at: '2026-12-02T08:00:00Z' },
      ]));
      win.localStorage.setItem('payesh.state.owner', TAG_A);
    });
    const r = await win.eval(`claimClientState(stateOwnerTag({ id: 100, name: 'مدرسهٔ الف' }, { id: 1 }))`);
    check('W3-همان مالک ⇒ same', r === 'same', 'نتیجه: ' + r);
    check('W3-صف دست‌نخورده ماند', JSON.parse(win.localStorage.getItem('payesh.queue')).length === 1);
  }

  /* W4 — صف بی‌برچسبِ پیش از رفع به «آخرین کاربرِ شناس مرورگر» نسبت داده می‌شود */
  {
    const { win } = newBrowser((win) => {
      win.localStorage.setItem('payesh.queue', JSON.stringify([
        { uid: 'op-legacy', collection: 'grades', type: 'grade-create', payload: {}, at: '2026-12-02T08:00:00Z' },
      ]));
      win.localStorage.setItem('payesh.lastuser', JSON.stringify({ user: { id: 1, name: 'مدیر' }, role: 'manager', school: { id: 100, name: 'مدرسهٔ الف' } }));
      // برچسب مالک ثبت نشده (مرورگری که پیش از این رفع ارتقا می‌کند)
    });
    const r = await win.eval(`claimClientState(stateOwnerTag({ id: 100, name: 'مدرسهٔ الف' }, { id: 1 }))`);
    check('W4-همان کاربرِ یادشده ⇒ same (بدون رگرسیون ارتقا)', r === 'same', 'نتیجه: ' + r);
    check('W4-برچسب مالک ثبت شد', win.localStorage.getItem('payesh.state.owner') === TAG_A);
    const r2 = await win.eval(`claimClientState(stateOwnerTag({ id: 200, name: 'مدرسهٔ ب' }, { id: 9 }))`);
    check('W4-کاربر مدرسهٔ دیگر با صف پُر ⇒ بلاک', r2 === 'blocked', 'نتیجه: ' + r2);
  }

  /* W5 — صندوقچهٔ ماندگار (IndexedDB) هم در شمارش «فعال» دیده می‌شود */
  {
    const { win } = newBrowser((win) => {
      win.localStorage.setItem('payesh.state.owner', TAG_A);
      win.PayeshOutbox = {
        open: async () => ({
          recover: async () => {},
          list: async () => [
            { k: 'd1', state: 'pending', collection: 'grades' },
            { k: 'd2', state: 'inflight', collection: 'attendance' },
          ],
          stats: async () => ({ active: 2, pending: 1, inflight: 1, blocked: 0, total: 2 }),
        }),
      };
    });
    const r = await win.eval(`claimClientState(stateOwnerTag({ id: 200, name: 'مدرسهٔ ب' }, { id: 9 }))`);
    check('W5-صف پُرِ صندوقچهٔ ماندگار هم بلاک می‌کند', r === 'blocked', 'نتیجه: ' + r);
  }

  /* W6 — در start() ادعا پیش از pullAll/flushQueue آمده (سطح منبع) */
  {
    const src = read('client/app.js');
    const startIdx = src.indexOf('async function start()');
    const claimIdx = src.indexOf('const claim = await claimClientState(', startIdx);
    const cacheIdx = src.indexOf('const cached = await cacheRead()', startIdx);
    const pullIdx = src.indexOf('await pullAll()', startIdx);
    const flushIdx = src.indexOf('await flushQueue()', startIdx);
    check('W6-ادعا در start() هست', claimIdx > 0 && claimIdx < cacheIdx && cacheIdx > 0);
    check('W6-ادعا پیش از pull/flush', claimIdx > 0 && claimIdx < pullIdx && claimIdx < flushIdx);
    const lastuserIdx = src.indexOf("localStorage.setItem('payesh.lastuser'", startIdx);
    check('W6-نوشتن lastuser بعد از ادعا (نسبت‌دادن صف ارتقا نغلط نشود)', claimIdx > 0 && lastuserIdx > claimIdx);
    const phoneIdx = src.indexOf('const claim = await claimClientState(stateOwnerTag(S.server.school, S.user))');
    check('W6-ادعا در مسیر گوشی (enterPhone) هم هست', phoneIdx > 0);
    const phonePullIdx = src.indexOf('await window.PayeshPhone.pullData(user)');
    check('W6-ادعای گوشی پیش از pullData است (نتیجهٔ بلاک مدیریت می‌شود)', phoneIdx > 0 && phonePullIdx > 0 && phoneIdx < phonePullIdx);
    check('W6-گارد داخل flushQueue', src.includes('if (_stateBlocked) return { pushed: 0, blocked: true }'));
    check('W6-گارد داخل syncNow (نه فقط flush) — رویداد online هم مسیر pull را نبندد', src.includes("if (_stateBlocked) { if (!silent) toast('ارسال/دریافت تا ورود کاربر قبلی متوقف است', 'err'); return; }"));
  }

  /* W7 — «این دستگاه من نیست» = بازنشانی کامل وضعیت پایدار */
  {
    const { win } = newBrowser((win) => {
      win.localStorage.setItem('payesh.state.owner', TAG_A);
      win.localStorage.setItem('payesh.state.blocked', '1');
      win.localStorage.setItem('payesh.queue', JSON.stringify([{ uid: 'x' }]));
      win.localStorage.setItem('payesh.sync_at', '2026-12-01T00:00:00.000Z');
    }, true);
    win.eval(`
      const __b = document.createElement('button');
      __b.setAttribute('data-act', 'forget-device');
      document.body.appendChild(__b);
      window.__forget = handleActionClick({ target: __b }, __b);
    `);
    await win.eval('window.__forget');
    check('W7-برچسب مالک پاک شد', win.localStorage.getItem('payesh.state.owner') === null);
    check('W7-پرچم بلاک پاک شد', win.localStorage.getItem('payesh.state.blocked') === null);
    check('W7-صف پاک شد', win.localStorage.getItem('payesh.queue') === null);
    check('W7-مکان‌نما پاک شد', win.localStorage.getItem('payesh.sync_at') === null);
  }

  console.log(`WEB-MULTI-TENANT-${failed === 0 ? 'OK' : 'FAIL'} checks=${passed + failed} | ${failed === 0 ? '' : 'failures=' + failed}`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error(e); console.log('WEB-MULTI-TENANT-FAIL checks=' + passed + ' | failures=' + (failed + 1)); process.exit(1); });
