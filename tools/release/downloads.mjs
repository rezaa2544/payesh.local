#!/usr/bin/env node
// Row 169 — ONE source for every download link a person sees:
//   * the README block  <!-- downloads:start … --> … <!-- downloads:end -->
//   * the body of the GitHub release `downloads` (the «Latest» release, kept on top of the Releases page
//     by .github/agent-workflow-reference/downloads-page.yml).
// Categories (owner order, row 169): Windows 64-bit · Windows 32-bit · Android · cloud server · checksums.
// Row 170 (D-51): ONE school app — the school data service (سرور کمکی) travels inside the school-app
// setups, so there is no separate «server» download (school-server-continuous is technical only).
// Every link goes straight to the file (row 161, tests/direct-links-161.js): releases/download/<tag>/<file>.
// The files themselves are uploaded by their publishers (school-native-publish.yml, owner-native-publish.yml,
// build.yml); tests/downloads-169.js proves each linked file is in its publisher's ALLOWED set.
//
// CLI
//   node tools/release/downloads.mjs --write-readme        rewrite the README block in place
//   node tools/release/downloads.mjs --check               exit 1 when the README block is stale
//   node tools/release/downloads.mjs --release-body [--info info.json]   print the release body (markdown)
//     info.json (optional): { "school_build": 182, "owner_build": 182, "data_service": "0.9.22",
//                             "commit": "<sha>", "updated": "2026-11-21T10:00:00Z" }
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = 'rezaa2544/payesh.local';
export const README = 'README.md';
export const START = '<!-- downloads:start — tools/release/downloads.mjs می‌سازد؛ دستی ویرایش نکنید (ردیف ۱۶۹) -->';
export const END = '<!-- downloads:end -->';
export const RELEASE_TAG = 'downloads';
export const RELEASE_TITLE = '⬇️ دانلودها — همهٔ برنامه‌های پایش (دسته‌بندی‌شده)';

export const fileUrl = (tag, file) => `https://github.com/${REPO}/releases/download/${tag}/${file}`;
const link = ([tag, file], label) => `[${label || '`' + file + '`'}](${fileUrl(tag, file)})`;

const SCHOOL = 'native-continuous';
const OWNER = 'owner-continuous';
const SERVER = 'school-server-continuous';
const CLOUD = 'continuous';
const WIN32 = 'win32-continuous';

// The programs. `arch` lists the Windows architectures one installer covers.
export const APPS = {
  school: { name: '🏫 اپ مدرسه', who: 'مدیر، معاون، معلم، کادر و اولیا' },
  owner: { name: '🔑 پنل مالک', who: 'فقط مالک سامانه' },
  cloud: { name: '☁️ سرور ابری', who: 'اختیاری — مدیر فنی' },
};

export const CATEGORIES = [
  {
    id: 'win64',
    title: '🖥️ ویندوز ۶۴ بیتی',
    sub: 'ویندوز ۷ (SP1)، ۸، ۸٫۱، ۱۰ و ۱۱',
    rows: [
      { app: 'school', file: [SCHOOL, 'payesh-native-setup.exe'], portable: [SCHOOL, 'payesh-native-windows.zip'], note: 'همه‌کاره: سرور کمکی مدرسه داخل همین نصب است (یک بار «Yes» در پنجرهٔ تأیید ویندوز)' },
      { app: 'owner', file: [OWNER, 'payesh-owner-setup.exe'], portable: [OWNER, 'payesh-owner-windows.zip'], note: 'پنل قبلی را درجا ارتقا می‌دهد و تنظیماتش را نگه می‌دارد' },
    ],
  },
  {
    id: 'win32',
    title: '🖥️ ویندوز ۳۲ بیتی',
    sub: 'ویندوز ۷ (SP1)، ۸، ۸٫۱ و ۱۰',
    rows: [
      { app: 'school', file: [WIN32, 'payesh-native32-setup.exe'], portable: [WIN32, 'payesh-native32-windows.zip'], note: 'همان اپ، همان ظاهر و همان امکانات (سرور کمکی هم داخلش است)؛ برنامهٔ ۳۲ بیتی (D-50)' },
      { app: 'owner', file: [WIN32, 'payesh-owner32-setup.exe'], portable: [WIN32, 'payesh-owner32-windows.zip'], note: 'همان پنل مالک؛ برنامهٔ ۳۲ بیتی (D-50)' },
    ],
  },
  {
    id: 'android',
    title: '🤖 اندروید',
    sub: 'اندروید ۵٫۰ به بالا',
    rows: [
      { app: 'school', file: [SCHOOL, 'payesh-native.apk'], note: 'روی نسخهٔ قبلی درجا ارتقا می‌یابد' },
      { app: 'owner', file: [OWNER, 'payesh-owner.apk'], note: 'روی نسخهٔ قبلی درجا ارتقا می‌یابد' },
    ],
  },
  {
    id: 'cloud',
    title: '☁️ سرور ابری (اختیاری)',
    sub: 'برای میزبان همیشه‌روشن؛ برنامهٔ نصبی کاربر نیست',
    rows: [{ app: 'cloud', file: [CLOUD, 'payesh-cloud.zip'], note: 'بستهٔ استقرار سرور ابری' }],
  },
];

export const SUMS = [
  { label: 'اپ مدرسه (ویندوز و اندروید)', file: [SCHOOL, 'SHA256SUMS'] },
  { label: 'پنل مالک (ویندوز و اندروید)', file: [OWNER, 'SHA256SUMS'] },
  { label: 'ویندوز ۳۲ بیتی (اپ مدرسه و پنل مالک)', file: [WIN32, 'SHA256SUMS'] },
];

// Technical channels: files for the in-app updater / machines, never for a person.
export const TECHNICAL = [
  { tag: 'app-files', what: 'تکه‌های به‌روزرسانی خودکار اپ مدرسهٔ ویندوز (فقط تغییرات، gzip با نام هش)' },
  { tag: 'owner-files', what: 'تکه‌های به‌روزرسانی خودکار پنل مالک ویندوز (فقط تغییرات)' },
  { tag: CLOUD, what: 'مانیفست به‌روزرسانی و بستهٔ سرور ابری (بستهٔ سرور در جدول بالا هست)' },
  { tag: SCHOOL, what: 'محل انتشار اپ مدرسه + مانیفست به‌روزرسانی (app-update.json)' },
  { tag: OWNER, what: 'محل انتشار پنل مالک + مانیفست به‌روزرسانی (owner-update.json)' },
  { tag: SERVER, what: 'سرویس دادهٔ مدرسه برای ساخت نصب‌کننده‌های اپ مدرسه (داخل اپ مدرسه نصب می‌شود؛ ردیف ۱۷۰)' },
  { tag: 'app32-files', what: 'تکه‌های به‌روزرسانی خودکار اپ مدرسهٔ ویندوز ۳۲ بیتی (فقط تغییرات)' },
  { tag: 'owner32-files', what: 'تکه‌های به‌روزرسانی خودکار پنل مالک ویندوز ۳۲ بیتی (فقط تغییرات)' },
  { tag: WIN32, what: 'محل انتشار نسخهٔ ویندوز ۳۲ بیتی + مانیفست‌های به‌روزرسانی (app32-update.json، owner32-update.json)' },
];

/** Every [tag, file] a person can click in the generated surfaces. */
export function allLinks() {
  const out = [];
  for (const c of CATEGORIES) for (const r of c.rows) { out.push(r.file); if (r.portable) out.push(r.portable); }
  for (const s of SUMS) out.push(s.file);
  return out;
}

function table(c) {
  const lines = [
    `### ${c.title} — ${c.sub}`,
    '',
    '| برنامه | برای چه کسی | دانلود | بدون نصب (قابل‌حمل) | توضیح |',
    '|---|---|---|---|---|',
  ];
  for (const r of c.rows) {
    const a = APPS[r.app];
    lines.push(`| ${a.name} | ${a.who} | **${link(r.file, '⤓ `' + r.file[1] + '`')}** | ${r.portable ? link(r.portable) : '—'} | ${r.note || ''} |`);
  }
  return lines.join('\n');
}

function sumsTable() {
  return [
    '### 🔐 بررسی سلامت فایل (SHA-256)',
    '',
    '| برای | فایل |',
    '|---|---|',
    ...SUMS.map((s) => `| ${s.label} | ${link(s.file)} |`),
  ].join('\n');
}

const HELP = [
  '**کدام را بگیرم؟**',
  '- **ویندوز ۳۲ یا ۶۴ بیتی؟** ویندوز ۱۰/۱۱: تنظیمات ← System ← About ← «System type». ویندوز ۷/۸: کنترل پنل ← System ← «System type».',
  '- **فقط اپ مدرسه را نصب کنید.** سرور کمکی مدرسه داخل همان اپ است و برنامهٔ جداگانه‌ای ندارد؛ اینکه کدام رایانه سرور کمکی باشد را مالک در پنل مالک («زیرساخت» ← «سیستم‌های کمکی») تعیین می‌کند. اپ‌ها پس از نصب خودشان به دیتابیس وصل می‌شوند و نیازی به وارد کردن نشانی نیست.',
  '- **پنل مالک** فقط برای مالک سامانه است، نه برای مدرسه.',
  '- **نصب ویندوز بدون هشدار SmartScreen (ردیف ۱۷۵):** نصب‌کننده‌ها امضای کد پولی ندارند، پس فایلی که با مرورگر دانلود شود هشدار می‌گیرد. به‌جای آن PowerShell را باز کنید و این را بزنید؛ همان فایل همین ریلیز را می‌گیرد، هشش را با `SHA256SUMS` می‌سنجد (ناجور ⇒ نصب نمی‌کند) و بی‌صدا برای همان کاربر نصب می‌کند: `irm https://raw.githubusercontent.com/rezaa2544/payesh.local/main/install/windows/get-payesh.ps1 | iex` — پنل مالک: `& ([scriptblock]::Create((irm https://raw.githubusercontent.com/rezaa2544/payesh.local/main/install/windows/get-payesh.ps1))) -App owner`. اگر فایل را با مرورگر گرفتید: هش را با `SHA256SUMS` مقایسه کنید (`Get-FileHash نام-فایل`)، سپس «More info» ← «Run anyway». به‌روزرسانی‌های بعدی از داخل خود برنامه و بدون هشدار نصب می‌شوند.',
  '- **اندروید:** نصب اول از بیرون فروشگاه یک بار اجازهٔ «نصب برنامه‌های ناشناس» و هشدار Play Protect یا شیائومی را دارد (قانون اندروید؛ بدون حساب ناشر تأییدشده برداشتنی نیست). از اندروید ۱۲ به بعد به‌روزرسانی‌ها از داخل برنامه و بدون صفحهٔ نصب انجام می‌شوند (ردیف ۱۷۵).',
  '- 🍎 آیفون/آیپد فایل نصبی ندارد. 🐧 روی لینوکس: `sudo bash install/linux/install.sh`.',
].join('\n');

export function readmeBlock() {
  return [
    START,
    '## ⬇️ دانلودها',
    '',
    'همهٔ لینک‌ها **مستقیم خود فایل** (آخرین ساخت) را دانلود می‌کنند. برنامه‌ها پس از نصب، به‌روزرسانی را خودشان خبر می‌دهند.',
    '',
    ...CATEGORIES.flatMap((c) => [table(c), '']),
    sumsTable(),
    '',
    HELP,
    END,
  ].join('\n');
}

export function releaseBody(info = {}) {
  // ردیف ۱۹۲: نسخهٔ یکپارچهٔ همهٔ نصب‌کننده‌ها = package.json ریشه (فرمت‌های قدیمی «0.2.<build>»
  // و «1.1.<build>» از نسخه‌های جداگانهٔ وب/مالک مانده بودند — حالا نسخهٔ واقعی + شمارهٔ ساخت)
  const ver = JSON.parse(
    fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  ).version;
  const v = [];
  if (info.school_build) v.push(`اپ مدرسه **${ver}** (ساخت ${info.school_build})`);
  if (info.owner_build) v.push(`پنل مالک **${ver}** (ساخت ${info.owner_build})`);
  return [
    'این صفحه **فهرست دسته‌بندی‌شدهٔ همهٔ دانلودهای پایش** است. هر لینک مستقیم آخرین نسخهٔ همان فایل را دانلود می‌کند.',
    v.length ? `\nنسخه‌های فعلی: ${v.join(' · ')}` : '',
    '',
    ...CATEGORIES.flatMap((c) => [table(c), '']),
    sumsTable(),
    '',
    HELP,
    '',
    '---',
    '### ⚙️ انتشارهای فنی — دستی دانلود نکنید',
    'بقیهٔ انتشارهای این مخزن برای به‌روزرسانی خودکار و CI هستند:',
    '',
    '| انتشار | چیست |',
    '|---|---|',
    ...TECHNICAL.map((t) => `| \`${t.tag}\` | ${t.what} |`),
    '',
    info.updated || info.commit ? `<sub>به‌روزشده: ${info.updated || ''}${info.commit ? ' · commit ' + String(info.commit).slice(0, 7) : ''} — tools/release/downloads.mjs</sub>` : '<sub>tools/release/downloads.mjs</sub>',
  ].join('\n');
}

/** README with the block replaced (or inserted after the opening note when it does not exist yet). */
export function applyToReadme(text) {
  const block = readmeBlock();
  const s = text.indexOf(START.slice(0, 22));
  const e = text.indexOf(END);
  if (s >= 0 && e > s) return text.slice(0, s) + block + text.slice(e + END.length);
  throw new Error('README has no downloads block (markers missing)');
}

export function readmeBlockOf(text) {
  const s = text.indexOf(START.slice(0, 22));
  const e = text.indexOf(END);
  return s >= 0 && e > s ? text.slice(s, e + END.length) : null;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const rp = path.join(ROOT, README);
  const args = process.argv.slice(2);
  if (args.includes('--write-readme')) {
    fs.writeFileSync(rp, applyToReadme(fs.readFileSync(rp, 'utf8')));
    console.log('DOWNLOADS-README-WRITTEN');
  } else if (args.includes('--check')) {
    const cur = readmeBlockOf(fs.readFileSync(rp, 'utf8'));
    if (cur !== readmeBlock()) { console.log('DOWNLOADS-README-STALE — run: node tools/release/downloads.mjs --write-readme'); process.exit(1); }
    console.log('DOWNLOADS-README-OK links=' + allLinks().length);
  } else if (args.includes('--release-body')) {
    const i = args.indexOf('--info');
    const info = i >= 0 ? JSON.parse(fs.readFileSync(args[i + 1], 'utf8')) : {};
    process.stdout.write(releaseBody(info) + '\n');
  } else {
    console.error('usage: downloads.mjs --write-readme | --check | --release-body [--info info.json]');
    process.exit(2);
  }
}
