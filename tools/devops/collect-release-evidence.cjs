#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════
   کلکتور شواهد زندهٔ انتشار — بازنویسی P0 (دستور مالک ۲۰۲۶-۱۲-۰۸ §۴)
   + P0-E (دستور نهایی مالک — بستن پایش):

   نقص‌های رفع‌شده نسبت به نسخهٔ پیشین این فایل:
     (۱) هر asset از release «درستِ» کانالش خوانده می‌شود نه همیشه continuous؛
     (۲) وضعیت HTTP و JSON بودن و schema بررسی می‌شود؛
     (۳) هر شکست ⇒ exit غیرصفر؛ هیچ marker موفقیتِ بی‌قیدی چاپ نمی‌شود؛
     (۴) SHA فقط کاملِ ۴۰ کاراکتری پذیرفته است.
   P0-E — دو سناریوی موفقیت‌ساختگی که پروب مالک بازتولید کرد:
     (۵) APK بدون سطر SHA256SUMS دیگر «بی‌حسابرس» نیست: hash APK از
         همین کانال (manifest.android.sha256+size) لازم و بررسی می‌شود؛
         کانالی که هیچ حسابرسی برای بستهٔ باینری‌اش ندارد ⇒ FAIL.
     (۶) حذف سطر از SHA256SUMS دیگر موفقیت نمی‌آفریند: «پوشش کامل» لازم
         است — هر فایل کانال (به‌جز خودِ sums) باید سطر داشته باشد؛ سطر
         نامعتبر/تکراری‌متناقض/نام‌خطرناک (../) ⇒ FAIL.
     (۷) صحت درونی ZIP: هر ورودی payesh-cloud.zip با CRC32 واقعیِ محتوا
         راستی‌آزمایی می‌شود و manifest.json درونی باید دقیقاً همان
         manifest.json بیرونی باشد (hash برابر) — پیوستگی محتوا از
         «فایل بیرونی» تا «درون بسته».
     (۸) آرشیو نسخه‌دار به‌صورت اطلاعی (نه اثبات تغییرناپذیری) گزارش
         می‌شود تا «کانال زنده» با «release» و «CI» و «نصب» یکی گرفته
         نشود.

   CLI:  node tools/devops/collect-release-evidence.cjs --sha <full-sha> [--version 1.3.12] [--out <path>] [--repo <owner/name>]
   خروجی: فایل شواهد فارسی + exit 0 فقط اگر همهٔ بررسی‌ها سبز باشند.
   کتابخانه: createCollector({fetchImpl, downloadImpl, nowIso}) — برای آزمون منفی (tests/release-collector-negative.cjs)
   ═══════════════════════════════════════════════════════════════════ */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const FULL_SHA = /^[0-9a-f]{40}$/;

/* کانال‌ها: tagِ درستِ هر کانال + فایل‌های انتظاری + نسخهٔ انتظاری.
   buildMin عددی است — فقط «بزرگ‌تر یا برابر از نسخهٔ پیشین» چک می‌شود.
   hashFor: فایل باینریِ این کانال که حسابرسِ هش‌اش در همین manifest است. */
function channelsFor(repo, sha) {
  return [
    {
      name: 'بومی مدرسه (native-continuous)', tag: 'native-continuous',
      files: [
        { asset: 'app-update.json', kind: 'manifest' },
        { asset: 'payesh-native.apk', kind: 'blob' },
        { asset: 'school-native-status.json', kind: 'status' },
      ],
      blobHashRef: { manifestAsset: 'app-update.json', path: 'android' },
      repo,
    },
    {
      name: 'مالک (owner-continuous)', tag: 'owner-continuous',
      files: [
        { asset: 'owner-update.json', kind: 'manifest' },
        { asset: 'payesh-owner.apk', kind: 'blob' },
        { asset: 'owner-native-status.json', kind: 'status' },
      ],
      blobHashRef: { manifestAsset: 'owner-update.json', path: 'android' },
      repo,
    },
    {
      name: 'ویندوز ۳۲بیت (win32-continuous)', tag: 'win32-continuous',
      files: [
        { asset: 'app32-update.json', kind: 'manifest' },
        { asset: 'owner32-update.json', kind: 'manifest' },
        { asset: 'payesh-native32-setup.exe', kind: 'blob' },
        { asset: 'payesh-native32-windows.zip', kind: 'blob' },
        { asset: 'payesh-owner32-setup.exe', kind: 'blob' },
        { asset: 'payesh-owner32-windows.zip', kind: 'blob' },
        { asset: 'win32-status.json', kind: 'status' },
        { asset: 'SHA256SUMS', kind: 'sums' },
      ],
      /* بازبینی مستقل (P1 سوم): assetهای باینری این کانال (setup.exe و zip)
         پیش‌تر بدون هیچ ممیزی هشی بودند؛ حالا با SHA256SUMS همان release
         پوشش کامل دارند — حذف/دست‌کاری سطر = FAIL. */
      repo,
    },
    {
      /* بازبینی مستقل (P1 سوم): کانال سرور داده که README کاربران را به
         نصب‌کننده‌اش ارجاع می‌دهد، پیش‌تر کلاً ممیزی نمی‌شد */
      name: 'سرور داده (school-server-continuous)', tag: 'school-server-continuous',
      files: [
        { asset: 'payesh-data-service-setup.exe', kind: 'blob' },
        { asset: 'SHA256SUMS', kind: 'sums' },
      ], repo,
    },
    {
      name: 'دادهٔ سرور (continuous)', tag: 'continuous',
      files: [
        { asset: 'manifest.json', kind: 'files' },
        { asset: 'payesh-cloud.zip', kind: 'blob' },
        { asset: 'SHA256SUMS', kind: 'sums' },
      ],
      zipIntegrity: { zipAsset: 'payesh-cloud.zip', innerCheck: 'releases/manifest.json', outerAsset: 'manifest.json', manifestFilesAsset: 'manifest.json' },
      repo,
    },
    {
      name: 'وب (app.payeshschool.ir)', tag: null, urlBase: 'https://app.payeshschool.ir/',
      files: [
        { asset: 'version.json', kind: 'manifest' },
        { asset: 'download/web-app-status.json', kind: 'manifest' },
      ], repo,
    },
  ];
}

/* ── CRC32 (IEEE) — برای صحت درونی ZIP ─────────────────────────────── */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/* پارسر مینیمال ZIP (فقط‌خواندنی): EOCD + فهرست مرکزی + CRC محتوای هر
   ورودی (stored و deflate). نام ورودی خطرناک (../ یا مطلق) ⇒ خطا. */
function inspectZip(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const sigOf = (i) => dv.getUint32(i, true);
  let eocd = -1;
  const scanFrom = Math.max(0, u8.length - 65557);
  for (let i = u8.length - 22; i >= scanFrom; i--) {
    if (sigOf(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return { ok: false, error: 'eocd_not_found' };
  const cdCount = dv.getUint16(eocd + 10, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  const entries = [];
  let p = cdOffset;
  for (let n = 0; n < cdCount; n++) {
    if (p + 46 > u8.length || sigOf(p) !== 0x02014b50) return { ok: false, error: 'bad_central_directory' };
    const method = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true);
    const compSize = dv.getUint32(p + 20, true);
    const uncompSize = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    const name = Buffer.from(u8.subarray(p + 46, p + 46 + nameLen)).toString('utf8');
    entries.push({ name, method, crc, compSize, uncompSize, localOff });
    p += 46 + nameLen + extraLen + commentLen;
  }
  const results = [];
  /* بازبینی مستقل (P2 پنجم): ورودی هم‌نام تکراری = ابهامِ «کدام نسخه نصب
     می‌شود» — استخراج‌کننده‌های مختلف ورودی متفاوتی برمی‌گزینند؛ بستهٔ
     سالم هرگز نام تکراری ندارد ⇒ fail-closed */
  const seenNames = new Set();
  for (const ent of entries) {
    if (seenNames.has(ent.name)) return { ok: false, error: 'duplicate_entry', entry: ent.name };
    seenNames.add(ent.name);
    /* خطر واقعی: پرش مسیر (../)، بک‌اسلش ویندوزی یا درایو — «/» عادی
       (پوشه‌های واقعی بسته) مجاز است */
    const segs = ent.name.split('/');
    if (segs.includes('..') || ent.name.includes('\\') || /^[a-zA-Z]:/.test(ent.name)) {
      return { ok: false, error: 'unsafe_entry_name', entry: ent.name };
    }
    if (ent.localOff + 30 > u8.length || sigOf(ent.localOff) !== 0x04034b50) {
      return { ok: false, error: 'bad_local_header', entry: ent.name };
    }
    const lNameLen = dv.getUint16(ent.localOff + 26, true);
    const lExtraLen = dv.getUint16(ent.localOff + 28, true);
    const dataStart = ent.localOff + 30 + lNameLen + lExtraLen;
    if (dataStart + ent.compSize > u8.length) return { ok: false, error: 'truncated_entry', entry: ent.name };
    const comp = u8.subarray(dataStart, dataStart + ent.compSize);
    let raw;
    try {
      raw = ent.method === 0 ? Buffer.from(comp) : (ent.method === 8 ? zlib.inflateRawSync(Buffer.from(comp)) : null);
    } catch (e) { return { ok: false, error: 'inflate_failed', entry: ent.name }; }
    if (raw === null) return { ok: false, error: 'unsupported_method', entry: ent.name, method: ent.method };
    const realCrc = crc32(raw);
    if (realCrc !== ent.crc || raw.length !== ent.uncompSize) {
      return { ok: false, error: 'crc_mismatch', entry: ent.name, expectedCrc: ent.crc.toString(16), realCrc: realCrc.toString(16) };
    }
    results.push({ name: ent.name, bytes: raw, size: raw.length });
  }
  return { ok: true, entries: results };
}

function createCollector(overrides = {}) {
  const fetchImpl = overrides.fetchImpl || ((url) => fetch(url));
  const nowIso = overrides.nowIso || (() => new Date().toISOString());
  /* گزارش‌ساز: add خط، و نتیجهٔ هر بررسی: ok یا fail (با علت) */
  function makeLog() {
    const lines = [];
    return {
      lines,
      add: (s) => lines.push(s),
      fail: (s) => { lines.push('FAIL — ' + s); },
      okLine: (s) => { lines.push('OK — ' + s); },
    };
  }

  async function fetchBytes(log, url, label) {
    let res;
    try { res = await fetchImpl(url); }
    catch (e) { log.fail(label + ' — شکست شبکه: ' + String((e && e.message) || e).slice(0, 140)); return null; }
    if (!res || typeof res.status !== 'number') { log.fail(label + ' — پاسخ بی‌وضعیت'); return null; }
    if (res.status !== 200) { log.fail(label + ' — HTTP ' + res.status + ' (انتظار ۲۰۰): ' + url); return null; }
    const buf = Buffer.from(await res.arrayBuffer().catch(() => Buffer.alloc(0)));
    if (!buf.length) { log.fail(label + ' — بدنه خالی بود'); return null; }
    return { bytes: buf, text: buf.toString('utf8'), status: res.status };
  }

  /* اعتبارسنجی به ازای kind — اسکیمای واقعیِ هر کانال (بدون حدس):
     manifest = فایل‌های به‌روزرسانی {version, commit کامل, build|build_number عددی}
     status   = فایل‌های وضعیت {version, commit کامل، شماره اجرا نمایشی}
     files    = مانیفست فایل‌های بسته {version, files[] با sha256 ۶۴ کاراکتری} */
  function parseManifest(log, label, text, kind, expect, sha) {
    let j = null;
    try { j = JSON.parse(text); } catch (e) { log.fail(label + ' — JSON نامعتبر: ' + String((e && e.message) || e).slice(0, 100)); return { ok: false, json: null }; }
    if (!j || typeof j !== 'object') { log.fail(label + ' — JSON غیرشیء'); return { ok: false, json: null }; }
    let ok = true;
    if (expect.version != null && j.version !== expect.version) { log.fail(label + ' — version=' + JSON.stringify(j.version) + ' ≠ ' + expect.version); ok = false; }
    if (kind === 'files') {
      const files = Array.isArray(j.files) ? j.files : [];
      if (!files.length) { log.fail(label + ' — فهرست فایل‌ها خالی'); ok = false; }
      const bad = files.filter(f => !f || !/^[0-9a-f]{64}$/.test(String(f.sha256 || '')));
      if (bad.length) { log.fail(label + ' — ' + bad.length + ' فایل بدون sha256 کامل'); ok = false; }
      if (ok) log.okLine(label + ' — مانیفست بسته درست است (' + files.length + ' فایل، همه با sha256 کامل)');
      return { ok, json: j };
    }
    const commit = String(j.commit || '');
    if (!FULL_SHA.test(commit)) { log.fail(label + ' — commit کاملِ ۴۰ کاراکتری نیست: "' + commit.slice(0, 50) + '" (SHA کوتاه به‌تنهایی احراز هویتِ انتشار نیست)'); ok = false; }
    else if (sha && commit !== sha) { log.fail(label + ' — commit=' + commit.slice(0, 12) + '… ≠ SHA مبنا'); ok = false; }
    const buildRaw = (j.build != null ? j.build : j.build_number);
    if (kind === 'manifest') {
      const b = Number(buildRaw);
      if (!Number.isFinite(b)) { log.fail(label + ' — build/build_number عددی نیست: ' + JSON.stringify(buildRaw)); ok = false; }
      else if (expect.buildMin != null && b < expect.buildMin) { log.fail(label + ' — build=' + b + ' < ' + expect.buildMin + ' (باید بزرگ‌تر از انتشار پیشین باشد)'); ok = false; }
    }
    if (ok) log.okLine(label + ' — version/commit کامل' + (kind === 'manifest' ? '/build درست است (build=' + buildRaw + ')' : ' درست است' + (buildRaw != null ? ' (اجرا=' + buildRaw + ')' : '')));
    return { ok, json: j };
  }

  /* ── SHA256SUMS: پارس سخت‌گیرانه + پوشش کامل + حذف ابهام ─────────── */
  function parseSums(text) {
    /* خروجی: {rows:[{hash,name}], errors:[msg]} — هر خط باید
       «<64hex><دو فاصله یا بیشتر><نام>» باشد؛ نام خطرناک ممنوع. */
    const rows = []; const errors = [];
    const ls = String(text || '').trim().split(/\r?\n/).filter(Boolean);
    for (const l of ls) {
      const m = l.trim().match(/^([0-9a-f]{64})\s{2,}(.+)$/);
      if (!m) { errors.push('سطر نامعتبر (قالب = hash 64hex + دو فاصله + نام): ' + l.slice(0, 90)); continue; }
      const name = m[2].trim();
      if (name.includes('..') || name.includes('/') || name.includes('\\')) { errors.push('نام خطرناک در sums (باید نام asset ساده باشد): ' + name); continue; }
      rows.push({ hash: m[1], name });
    }
    /* تکراری متناقض */
    const byName = new Map();
    for (const r of rows) {
      if (byName.has(r.name) && byName.get(r.name) !== r.hash) errors.push('سطر تکراری با hash متفاوت: ' + r.name);
      byName.set(r.name, r.hash);
    }
    return { rows, errors, byName };
  }

  async function collect(options) {
    const sha = String(options.sha || '');
    const repo = options.repo || 'rezaa2544/payesh.local';
    const log = makeLog();
    let allOk = true;

    log.add('=== شواهد زندهٔ انتشار (کلکتور P0 — تولید: ' + nowIso() + ') ===');
    log.add('تفکیک سطوح: «کانال زنده» = آنچه کاربر همین حالا می‌بیند؛ «release نسخه‌دار» = تگ/آرشیو؛ «CI» = نتیجهٔ گردش‌کارها؛ «نصب واقعی» = دستگاه — این پرونده فقط سطوح اول و دوم را می‌آزماید و نصب واقعی را NOT RUN گزارش می‌کند.');
    if (!FULL_SHA.test(sha)) {
      log.fail('SHA مبنا باید کاملِ ۴۰ کاراکتری hex باشد — دریافتی: "' + String(sha).slice(0, 50) + '"');
      allOk = false;
    }
    /* پیش‌فرض نسخه از تک‌منبع (package.json) خوانده می‌شود تا کهنه نشود —
       بازبینی مستقل ۱.۳.۱۳ (P2): پیش‌فرض ثابت '1.3.12' حذف شد */
    const expect = options.expect || { version: require(path.join(__dirname, '..', '..', 'package.json')).version, buildMin: 1 };
    /* تزریق کانال برای آزمون (پیش‌فرض = کانال‌های واقعی) — کنترل منفی
       بدون دست‌زدن به شبکهٔ واقعی ممکن می‌شود */
    const channels = options.channels || channelsFor(repo, sha);

    for (const ch of channels) {
      log.add('');
      log.add('── ' + ch.name + (ch.tag ? ' [release: ' + ch.tag + ']' : '') + ' ──');
      const parsed = new Map();       /* asset → متن JSON پارس‌شده */
      const bytesMap = new Map();     /* asset → بایت‌های دانلودشدهٔ همین اجرا (همهٔ فایل‌ها) */
      const urlOf = (asset) => ch.tag
        ? `https://github.com/${repo}/releases/download/${ch.tag}/${asset}`
        : ch.urlBase + asset;

      /* عبور اول: همهٔ فایل‌های غیر-sums را بگیر و پارس کن */
      for (const f of ch.files) {
        if (f.kind === 'sums') continue; /* sums پایین‌تر با دانلود تازه بررسی می‌شود */
        const got = await fetchBytes(log, urlOf(f.asset), f.asset);
        if (!got) { allOk = false; continue; }
        bytesMap.set(f.asset, got.bytes);
        if (f.kind === 'blob') {
          if (got.bytes.length < 64) { log.fail(f.asset + ' — بستهٔ باینری بیش‌ازحد کوچک (' + got.bytes.length + ' بایت)'); allOk = false; bytesMap.delete(f.asset); continue; }
          continue;
        }
        const pm = parseManifest(log, f.asset, got.text, f.kind, expect, sha);
        if (!pm.ok) { allOk = false; continue; }
        parsed.set(f.asset, pm.json);
      }

      /* عبور دوم: SHA256SUMS — پارس سخت‌گیرانه + پوشش کامل + تطبیق با
         دانلودِ تازهٔ همین اجرا (پیش از داوریِ blobها، تا پوششِ sums
         شناخته شود) */
      const sumsFile = ch.files.find(f => f.kind === 'sums');
      const sumsByName = new Map();
      if (sumsFile) {
        const got = await fetchBytes(log, urlOf(sumsFile.asset), sumsFile.asset);
        if (!got) { allOk = false; }
        else {
          const ps = parseSums(got.text);
          for (const err of ps.errors) { log.fail(sumsFile.asset + ' — ' + err); allOk = false; }
          if (!ps.rows.length && !ps.errors.length) { log.fail(sumsFile.asset + ' — خالی'); allOk = false; }
          /* پوشش کامل: هر فایل غیر-sums این کانال باید سطر داشته باشد */
          for (const need of ch.files.filter(f => f.kind !== 'sums').map(f => f.asset)) {
            if (!ps.byName.has(need)) { log.fail(sumsFile.asset + ' — سطرِ ' + need + ' در حسابرس نیست (پوشش ناقص: حذف سطر دیگر موفقیت نمی‌آفریند)'); allOk = false; }
          }
          for (const row of ps.rows) {
            const twin = ch.files.find(x => x.asset === row.name);
            if (!twin) { log.fail(sumsFile.asset + ' — به فایلی خارج از همین کانال اشاره می‌کند: ' + row.name); allOk = false; continue; }
            const tb = await fetchBytes(log, urlOf(twin.asset), 'بازخوانی ' + twin.asset);
            if (!tb) { allOk = false; continue; }
            /* بازبینی مستقل (P2 ششم): TOCTOU میان دو دانلود همان asset —
               اگر باینری بین عبور اول و دوم (با تغییر هم‌زمان sums/مانیفست)
               عوض شده باشد، هر دو ممیزی سبز می‌ماند؛ برابری بایتِ دو دانلود
               این پنجره را می‌بندد. */
            const first = bytesMap.get(twin.asset);
            if (first && Buffer.compare(first, tb.bytes) !== 0) {
              log.fail(twin.asset + ' — بایتِ دو دانلودِ همین اجرا ناهم‌خوان است (asset میان دو دانلود عوض شد — TOCTOU بسته شد)'); allOk = false;
            }
            const real = crypto.createHash('sha256').update(tb.bytes).digest('hex');
            if (real !== row.hash) { log.fail(twin.asset + ' — ناهم‌خوان: hash زنده ' + real.slice(0, 16) + '… ≠ ' + row.hash.slice(0, 16) + '… در ' + sumsFile.asset + ' (MISMATCH)'); allOk = false; }
            else log.okLine(twin.asset + ' — hash زنده MATCH با ' + sumsFile.asset + ' (' + real.slice(0, 16) + '…)');
            sumsByName.set(row.name, row.hash);
          }
        }
      }

      /* عبور سوم: حسابرسِ هشِ هر فایل باینری — از «همین کانال»
         (hash درون manifest یا سطر sums؛ هیچ‌کدام ⇒ FAIL نه ادعای بررسی) */
      for (const f of ch.files) {
        if (f.kind !== 'blob') continue;
        const blobBytes = bytesMap.get(f.asset);
        if (!blobBytes) continue; /* دانلودش ناموفق بود و بالا FAIL شد */
        const ref = ch.blobHashRef;
        const node = ref && parsed.has(ref.manifestAsset)
          ? ref.path.split('.').reduce((o, k) => (o && o[k] != null ? o[k] : null), parsed.get(ref.manifestAsset))
          : null;
        if (node && typeof node.sha256 === 'string') {
          const real = crypto.createHash('sha256').update(blobBytes).digest('hex');
          const sizeOk = (node.size == null) || Number(node.size) === blobBytes.length;
          if (real !== node.sha256 || !sizeOk) {
            log.fail(f.asset + ' — hash باینری با حسابرسِ درون‌کانالی (' + ref.manifestAsset + '.' + ref.path + ') ناهم‌خوان است: زنده ' + real.slice(0, 16) + '… ≠ اعلامی ' + String(node.sha256).slice(0, 16) + '… (MISMATCH — احتمال جای‌گذاری بستهٔ ناهم‌خوان در کانال)');
            allOk = false;
          } else {
            log.okLine(f.asset + ' — hash باینری MATCH با حسابرس درون‌کانالی ' + ref.manifestAsset + '.' + ref.path + ' (' + real.slice(0, 16) + '…' + (node.size != null ? '، اندازهٔ درست' : '') + ')');
          }
        } else if (sumsByName.has(f.asset)) {
          /* پوشش از SHA256SUMS — در عبور دوم با دانلود تازه راستی‌آزمایی شد */
          log.okLine(f.asset + ' — پوشش hash از ' + sumsFile.asset + ' (سطر موجود و MATCH)');
        } else {
          log.fail(f.asset + ' — هیچ حسابرسِ هشی در همین کانال برای این بستهٔ باینری موجود نیست (نه SHA256SUMS، نه hash درون manifest) — ادعای بررسی hash قابل ثبت نیست ⇒ FAIL');
          allOk = false;
        }
      }

      /* عبور چهارم: صحت درونی ZIP (کانال داده) */
      if (ch.zipIntegrity && bytesMap.has(ch.zipIntegrity.zipAsset)) {
        const z = inspectZip(bytesMap.get(ch.zipIntegrity.zipAsset));
        if (!z.ok) {
          log.fail(ch.zipIntegrity.zipAsset + ' — صحت درونی ZIP رد شد: ' + z.error + (z.entry ? ' (ورودی: ' + z.entry + ')' : ''));
          allOk = false;
        } else {
          log.okLine(ch.zipIntegrity.zipAsset + ' — صحت درونی ZIP: ' + z.entries.length + ' ورودی، CRC32 همهٔ محتواها MATCH');
          /* بازبینی مستقل (P2 چهارم): hash تک‌تک فایل‌های اعلامیِ مانیفست
             بیرونی (files[].sha256/size) با «بایت واقعیِ داخل zip» مقایسه
             می‌شود — zip با CRC بازمحاسبه‌شده ولی محتوای ناهم‌خوان دیگر
             PASS نمی‌شود. */
          if (ch.zipIntegrity.manifestFilesAsset && parsed.has(ch.zipIntegrity.manifestFilesAsset)) {
            const mf = parsed.get(ch.zipIntegrity.manifestFilesAsset);
            const list = Array.isArray(mf.files) ? mf.files : [];
            const byName = new Map(z.entries.map(e => [e.name, e]));
            let checked = 0;
            for (const fe of list) {
              if (!fe || !fe.path || typeof fe.sha256 !== 'string') continue;
              const cand = byName.get(fe.path) || byName.get('./' + fe.path);
              if (!cand) { log.fail(ch.zipIntegrity.zipAsset + ' — فایل «' + fe.path + '» در مانیفست اعلام شده ولی در بسته نبود'); allOk = false; continue; }
              const real = crypto.createHash('sha256').update(cand.bytes).digest('hex');
              const sizeOk = fe.size == null || Number(fe.size) === cand.bytes.length;
              if (real !== fe.sha256 || !sizeOk) {
                log.fail(ch.zipIntegrity.zipAsset + ' — محتوای «' + fe.path + '» با hash مانیفست ناهم‌خوان است: زنده ' + real.slice(0, 16) + '… ≠ اعلامی ' + fe.sha256.slice(0, 16) + '…' + (sizeOk ? '' : ' (اندازه هم ناهم‌خوان)'));
                allOk = false;
              } else checked++;
            }
            log.okLine(ch.zipIntegrity.zipAsset + ' — مقایسهٔ مانیفست↔بسته: ' + checked + '/' + list.length + ' فایل اعلامی hash و اندازه‌شان MATCH شد');
          }
          if (ch.zipIntegrity.innerCheck) {
            const inner = z.entries.find(e => e.name === ch.zipIntegrity.innerCheck);
            const outerBytes = bytesMap.get(ch.zipIntegrity.outerAsset || ch.zipIntegrity.innerCheck);
            if (!inner) { log.fail(ch.zipIntegrity.zipAsset + ' — ورودی درونی «' + ch.zipIntegrity.innerCheck + '» در بسته نبود'); allOk = false; }
            else if (!outerBytes) { log.fail(ch.zipIntegrity.outerAsset + ' — نسخهٔ بیرونی برای مقایسه در دسترس نیست'); allOk = false; }
            else {
              const innerHash = crypto.createHash('sha256').update(inner.bytes).digest('hex');
              const outerHash = crypto.createHash('sha256').update(outerBytes).digest('hex');
              if (innerHash !== outerHash) {
                log.fail('پیوستگی محتوا: ' + ch.zipIntegrity.innerCheck + ' «درون» zip با نسخهٔ بیرونی یکی نیست (درونی ' + innerHash.slice(0, 16) + '… ≠ بیرونی ' + outerHash.slice(0, 16) + '…)');
                allOk = false;
              } else log.okLine('پیوستگی محتوا: ' + ch.zipIntegrity.innerCheck + ' درون zip دقیقاً همان نسخهٔ بیرونی است (' + innerHash.slice(0, 16) + '…)');
            }
          }
        }
      }
    }

    /* ── آرشیو نسخه‌دار: اطلاعی — اثباتِ تغییرناپذیری/امضا نیست ─────── */
    if (expect.version) {
      log.add('');
      log.add('── آرشیو نسخه‌دار (اطلاعی — تغییرناپذیری و امضا ادعا نمی‌شود) ──');
      try {
        const res = await fetchImpl('https://api.github.com/repos/' + repo + '/releases/tags/v' + expect.version);
        if (!res || res.status !== 200) {
          log.add('اطلاعی — release نسخه‌دار v' + expect.version + ' خوانده نشد (HTTP ' + (res && res.status) + '): بخش اطلاعی است و بر نتیجهٔ کانال‌ها اثر ندارد.');
        } else {
          const rel = await res.json();
          log.add('اطلاعی — release v' + expect.version + ' موجود است: prerelease=' + !!rel.prerelease + '، draft=' + !!rel.draft + '، target=' + String(rel.target_commitish || '').slice(0, 12) + '…، تعداد asset=' + ((rel.assets || []).length) + ' (تغییرناپذیریِ assetها اینجا اثبات نمی‌شود)');
          log.add('اطلاعی — نصب واقعی روی دستگاه (مدرسه/مالک) در این پرونده NOT RUN است: نصب = سطح جدا از انتشار.');
        }
      } catch (e) { log.add('اطلاعی — خواندن release نسخه‌دار ناموفق: ' + String((e && e.message) || e).slice(0, 100)); }
    }

    return { ok: allOk, lines: log.lines, log };
  }
  return { collect, parseManifest, parseSums, inspectZip, crc32, fetchBytes };
}

function buildReport(lines, ok) {
  return lines.join('\n') + '\n\n' + (ok
    ? 'RELEASE-EVIDENCE-OK (همهٔ کانال‌ها با وضعیت HTTP و schema و SHA کامل و hash زنده و حسابرس درون‌کانالی و صحت درونی بسته بررسی شدند — نصب واقعی NOT RUN است)'
    : 'RELEASE-EVIDENCE-FAILED (دست‌کم یک بررسی زنده رد شد — این پرونده شاهد انتشار کامل نیست)');
}

module.exports = { createCollector, buildReport, FULL_SHA, channelsFor, inspectZip, crc32 };

/* ── CLI ── */
if (require.main === module) {
  const args = process.argv.slice(2);
  const getArg = (k) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; };
  /* بازبینی مستقل: پیش‌فرض کهنهٔ SHA حذف شد — SHA باید صریح داده شود (fail-closed)؛
     نسخه از تک‌منبع (package.json) می‌آید. */
  const sha = getArg('sha');
  if (!sha || !/^[0-9a-f]{40}$/.test(sha)) {
    console.error('SHA کامل ۴۰ کاراکتری الزامی است: node tools/devops/collect-release-evidence.cjs --sha <full-sha> [--version X.Y.Z] [--out <path>] [--repo owner/name]');
    process.exit(2);
  }
  const repo = getArg('repo') || 'rezaa2544/payesh.local';
  const ver = getArg('version') || require(path.join(__dirname, '..', '..', 'package.json')).version;
  const out = getArg('out') || path.join(__dirname, '..', '..', 'docs', 'cloud', 'reports', 'evidence', 'release-live.txt');
  const collector = createCollector({});
  collector.collect({ sha, repo, expect: { version: ver, buildMin: 1 } }).then((r) => {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, buildReport(r.lines, r.ok), 'utf8');
    console.log(r.ok ? 'RELEASE-EVIDENCE-OK' : 'RELEASE-EVIDENCE-FAILED');
    console.log('WROTE ' + out);
    process.exit(r.ok ? 0 : 1);
  }).catch((e) => { console.log('COLLECTOR-FATAL — ' + String((e && e.stack) || e)); process.exit(2); });
}
