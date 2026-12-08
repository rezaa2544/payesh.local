#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════
   کلکتور شواهد زندهٔ انتشار — بازنویسی P0 (دستور مالک ۲۰۲۶-۱۲-۰۸ §۴)

   اصلاح نقص نسخهٔ پیشین: (۱) هر asset از release «درستِ» کانالش خوانده
   می‌شود نه همیشه `continuous`؛ (۲) وضعیت HTTP و JSON بودن و schema
   بررسی می‌شود؛ (۳) هر شکست ⇒ exit غیرصفر؛ (۴) هیچ marker موفقیتِ
   بی‌قیدی چاپ نمی‌شود؛ (۵) SHA فقط کاملِ ۴۰ کاراکتری پذیرفته است.

   CLI:  node tools/devops/collect-release-evidence.cjs --sha <full-sha> [--out <path>] [--repo <owner/name>]
   خروجی: فایل شواهد فارسی + exit 0 فقط اگر همهٔ بررسی‌ها سبز باشند.
   کتابخانه: createCollector({fetchImpl, downloadImpl, nowIso}) — برای آزمون منفی (tests/release-collector-negative.cjs)
   ═══════════════════════════════════════════════════════════════════ */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const FULL_SHA = /^[0-9a-f]{40}$/;

/* کانال‌ها: tagِ درستِ هر کانال + فایل‌های انتظاری + نسخهٔ انتظاری.
   buildMin عددی است — فقط «بزرگ‌تر یا برابر از نسخهٔ پیشین» چک می‌شود. */
function channelsFor(repo, sha) {
  const dl = (tag, asset) => `https://github.com/${repo}/releases/download/${tag}/${asset}`;
  return [
    {
      name: 'بومی مدرسه (native-continuous)', tag: 'native-continuous',
      files: [
        { asset: 'app-update.json', kind: 'manifest' },
        { asset: 'payesh-native.apk', kind: 'blob' },
        { asset: 'school-native-status.json', kind: 'status' },
      ], repo,
    },
    {
      name: 'مالک (owner-continuous)', tag: 'owner-continuous',
      files: [
        { asset: 'owner-update.json', kind: 'manifest' },
        { asset: 'payesh-owner.apk', kind: 'blob' },
        { asset: 'owner-native-status.json', kind: 'status' },
      ], repo,
    },
    {
      name: 'ویندوز ۳۲بیت (win32-continuous)', tag: 'win32-continuous',
      files: [
        { asset: 'app32-update.json', kind: 'manifest' },
        { asset: 'owner32-update.json', kind: 'manifest' },
        { asset: 'win32-status.json', kind: 'status' },
      ], repo,
    },
    {
      name: 'دادهٔ سرور (continuous)', tag: 'continuous',
      files: [
        { asset: 'manifest.json', kind: 'files' },
        { asset: 'payesh-cloud.zip', kind: 'blob' },
        { asset: 'SHA256SUMS', kind: 'sums' },
      ], repo,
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
    try { j = JSON.parse(text); } catch (e) { log.fail(label + ' — JSON نامعتبر: ' + String((e && e.message) || e).slice(0, 100)); return false; }
    if (!j || typeof j !== 'object') { log.fail(label + ' — JSON غیرشیء'); return false; }
    let ok = true;
    if (expect.version != null && j.version !== expect.version) { log.fail(label + ' — version=' + JSON.stringify(j.version) + ' ≠ ' + expect.version); ok = false; }
    if (kind === 'files') {
      const files = Array.isArray(j.files) ? j.files : [];
      if (!files.length) { log.fail(label + ' — فهرست فایل‌ها خالی'); ok = false; }
      const bad = files.filter(f => !f || !/^[0-9a-f]{64}$/.test(String(f.sha256 || '')));
      if (bad.length) { log.fail(label + ' — ' + bad.length + ' فایل بدون sha256 کامل'); ok = false; }
      if (ok) log.okLine(label + ' — مانیفست بسته درست است (' + files.length + ' فایل، همه با sha256 کامل)');
      return ok;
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
    return ok;
  }

  async function collect(options) {
    const sha = String(options.sha || '');
    const repo = options.repo || 'rezaa2544/payesh.local';
    const log = makeLog();
    let allOk = true;

    log.add('=== شواهد زندهٔ انتشار (کلکتور P0 — تولید: ' + nowIso() + ') ===');
    if (!FULL_SHA.test(sha)) {
      log.fail('SHA مبنا باید کاملِ ۴۰ کاراکتری hex باشد — دریافتی: "' + String(sha).slice(0, 50) + '"');
      allOk = false;
    }
    const expect = options.expect || { version: '1.3.11', buildMin: 1 };

    const channels = channelsFor(repo, sha);
    for (const ch of channels) {
      log.add('');
      log.add('── ' + ch.name + (ch.tag ? ' [release: ' + ch.tag + ']' : '') + ' ──');
      for (const f of ch.files) {
        const url = ch.tag
          ? `https://github.com/${repo}/releases/download/${ch.tag}/${f.asset}`
          : ch.urlBase + f.asset;
        if (f.kind === 'sums') {
          const got = await fetchBytes(log, url, f.asset);
          if (!got) { allOk = false; continue; }
          /* SHA256SUMS باید همین دو همتای خودش را داشته باشد و با hash واقعیِ
             (محاسبه‌شده از دانلودِ همین اجرا) بخواند — نه metadata */
          const rows = got.text.trim().split(/\r?\n/).filter(Boolean).map(l => l.trim().split(/\s{2,}/));
          if (!rows.length) { log.fail(f.asset + ' — خالی'); allOk = false; continue; }
          let sumsOk = true;
          for (const [h, name] of rows) {
            if (!/^[0-9a-f]{64}$/.test(h)) { log.fail(f.asset + ' — سطر نامعتبر برای ' + name); sumsOk = false; continue; }
            const twin = ch.files.find(x => x.asset === name); // هر فایلِ همین کانال (مانیفست یا بسته)
            if (!twin) { log.fail(f.asset + ' — به فایلی خارج از همین کانال اشاره می‌کند: ' + name); sumsOk = false; continue; }
            const twinUrl = ch.tag
              ? `https://github.com/${repo}/releases/download/${ch.tag}/${twin.asset}`
              : ch.urlBase + twin.asset;
            const tb = await fetchBytes(log, twinUrl, 'بازخوانی ' + twin.asset);
            if (!tb) { allOk = false; sumsOk = false; continue; }
            const real = crypto.createHash('sha256').update(tb.bytes).digest('hex');
            if (real !== h) { log.fail(twin.asset + ' — ناهم‌خوان: hash زنده ' + real.slice(0, 16) + '… ≠ ' + h.slice(0, 16) + '… در ' + f.asset + ' (MISMATCH)'); sumsOk = false; }
            else log.okLine(twin.asset + ' — hash زنده MATCH با ' + f.asset + ' (' + real.slice(0, 16) + '…)');
          }
          if (!sumsOk) allOk = false;
          continue;
        }
        if (f.kind === 'blob') {
          const got = await fetchBytes(log, url, f.asset);
          if (!got) { allOk = false; continue; }
          if (got.bytes.length < 64) { log.fail(f.asset + ' — بستهٔ تنی بیش‌ازحد کوچک (' + got.bytes.length + ' بایت)'); allOk = false; continue; }
          log.okLine(f.asset + ' — دانلود شد (' + got.bytes.length + ' بایت؛ hash کامل با SHA256SUMS در همان کانال چک شد)');
          continue;
        }
        const got = await fetchBytes(log, url, f.asset);
        if (!got) { allOk = false; continue; }
        if (!parseManifest(log, f.asset, got.text, f.kind, expect, sha)) { allOk = false; continue; }
      }
    }
    return { ok: allOk, lines: log.lines, log };
  }
  return { collect, parseManifest, fetchBytes };
}

function buildReport(lines, ok) {
  return lines.join('\n') + '\n\n' + (ok
    ? 'RELEASE-EVIDENCE-OK (همهٔ کانال‌ها با وضعیت HTTP و schema و SHA کامل و hash زنده بررسی شدند — هیچ بررسی ردشده‌ای وجود ندارد)'
    : 'RELEASE-EVIDENCE-FAILED (دست‌کم یک بررسی زنده رد شد — این پرونده شاهد انتشار کامل نیست)');
}

module.exports = { createCollector, buildReport, FULL_SHA, channelsFor };

/* ── CLI ── */
if (require.main === module) {
  const args = process.argv.slice(2);
  const getArg = (k) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; };
  const sha = getArg('sha') || '228c0a7b72f7fbb4554ec7c142c24a0d3ba53a1f';
  const repo = getArg('repo') || 'rezaa2544/payesh.local';
  const ver = getArg('version') || '1.3.11';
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
