#!/usr/bin/env node
/* ردیف ۱۷۱ — انتخاب فهرست برای آینهٔ گیت‌هاب (directory-mirror.yml).
 *
 *   node tools/directory-mirror.mjs <url...>   ⇒ بهترین فهرست روی stdout
 *
 * قاعده (همان قاعدهٔ برنامه در school_finder.dart، ردیف ۱۹۹): فهرستِ معتبر ولی
 * خالیِ یک منبع، منبع‌های بعدی را پنهان نمی‌کند — نخستین فهرستِ غیرخالی برنده
 * است؛ خالی فقط وقتی جواب است که همهٔ منبع‌ها خالی باشند. (باگ واقعی: دامنه
 * placeholder خالی می‌داد و آینه برای همیشه خالی می‌ماند، درحالی‌که صندوقچه
 * فهرستِ پر و تازه داشت؛ گوشیِ پشت VPN/خارج که فقط به گیت‌هاب می‌رسد هیچ
 * نشانی‌ای از سرور مدرسه پیدا نمی‌کرد.)
 */
import { pathToFileURL } from 'node:url';

export function normalizeMirrorDoc(j) {
  if (!j || j.kind !== 'payesh-school-servers' || !Array.isArray(j.servers)) return null;
  const keep = (r) => r && typeof r.instance === 'string' && typeof r.at === 'string';
  return {
    v: j.v || 1,
    kind: j.kind,
    at: j.at || new Date().toISOString(),
    ...(j.central && typeof j.central.url === 'string'
      ? { central: { url: j.central.url, at: j.central.at } }
      : {}),
    servers: j.servers.filter(keep).map((r) => ({
      instance: r.instance,
      school: r.school,
      lan: r.lan,
      public_url: r.public_url,
      public_urls: r.public_urls,
      at: r.at,
    })),
  };
}

/** docs: پاسخ‌های JSON منبع‌ها به ترتیب اولویّت ⇒ نخستین غیرخالی، وگرنه نخستین معتبر. */
export function pickMirrorDoc(docs) {
  let firstValid = null;
  for (const raw of docs) {
    const doc = normalizeMirrorDoc(raw);
    if (!doc) continue;
    if (firstValid == null) firstValid = doc;
    if (doc.servers.length > 0) return doc;
  }
  return firstValid;
}

// Ignore the destination of this workflow even if an optional central host redirects to it.
// Otherwise a stale non-empty mirror becomes its own first-priority source forever.
export function isSelfMirror(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'raw.githubusercontent.com' &&
      ['/rezaa2544/payesh.local/directory/school-servers.json',
       '/rezaa2544/payesh.local/refs/heads/directory/school-servers.json'].includes(u.pathname);
  } catch { return false; }
}

export async function readMirrorSources(urls, fetcher = fetch) {
  const docs = [];
  for (const u of urls) {
    if (isSelfMirror(u)) continue;
    try {
      const r = await fetcher(u, { signal: AbortSignal.timeout(60_000) });
      if (!r.ok || isSelfMirror(r.url)) continue;
      docs.push(await r.json());
    } catch {
      /* منبع بعدی */
    }
  }
  return docs;
}

async function main(urls) {
  const docs = await readMirrorSources(urls);
  const doc = pickMirrorDoc(docs);
  if (!doc) {
    console.error('directory-mirror: no valid list from any source');
    process.exit(1);
  }
  console.error(`directory-mirror: servers=${doc.servers.length}`);
  process.stdout.write(JSON.stringify(doc, null, 1) + '\n');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
