// Payesh Fleet Monitor v2 — Cloudflare Workers free tier (no card, no D1: SQLite-backed Durable Object).
//
// بازسازی کامل «پایش ناوگان» (گزارش کلادفلر، پیشنهاد ۲ — با DO SQLite به‌جای D1، طبق پیشنهاد ۳):
//   • وضعیت زندهٔ هر مدرسه (ضربان قلب خروجی، CGNAT-friendly)
//   • تاریخچهٔ نمونه‌ها (دقیقه‌ای، ۱۴ روز) ⇒ درصد پوشش/آپ‌تایم ۲۴ ساعته و ۷ روزه
//   • رویدادها (آنلاین/آفلاین/تغییر نسخه/تغییر وضعیت پایگاه یا رله/قطع و وصل زیرساخت)
//   • گزارش تجمیعی KPI برای داشبورد پنل مالک
//   • خروجی CSV برای بایگانی/اکسل
//   • Cron هر ۵ دقیقه: پروب زیرساخت عمومی + جاروی کهنگی (تبدیل وضعیت و ثبت رویداد)
//
// Trust model:
//   • POST /ingest  — school heartbeat. Auth: header `x-payesh-ingest` == secret INGEST_SECRET.
//   • GET  /api/*   — owner only. Auth: header `x-payesh-owner` == secret OWNER_TOKEN.
//   • GET  /health  — public liveness (no data).
//   Without the secrets set, /ingest and /api/* answer 503 configured:false (fail-closed).
//
// Uptime (honest definition): every accepted heartbeat "covers" COVER_MS (6 min = 5 min
// interval + 1 min slack). uptime_pct = covered union within the elapsed window / window_ms (minute precision). A school that
// never sends is 0%, not "unknown" — unknown schools are simply absent from the table.

const STALE_MS = 15 * 60 * 1000;       // no heartbeat for 15 min ⇒ offline
const COVER_MS = 6 * 60 * 1000;        // coverage credited per heartbeat sample
const SAMPLE_RETENTION_MS = 14 * 24 * 3600 * 1000;  // per-minute samples kept 14 days
const EVENT_RETENTION_MS = 30 * 24 * 3600 * 1000;   // events kept 30 days
const MAX_SCHOOLS = 5000;
const MAX_BODY = 64 * 1024;
const MAX_TS_SKEW_MS = 60 * 1000;      // ingest ts may not be in the future (beyond slack)
const SCHOOL_RE = /^[A-Za-z0-9_-]{1,64}$/;

// Public infrastructure endpoints the cron probes (no school data, no auth).
// دامنه‌های اختصاصی (گزارش کلادفلر §۲): workers.dev در ایران فیلتر است.
const INFRA_TARGETS = [
  { name: 'site', url: 'https://payeshschool.ir/' },
  { name: 'web-app', url: 'https://app.payeshschool.ir/version.json' },
  { name: 'school-servers', url: 'https://payeshschool.ir/payesh/pub/school-servers.json' },
  { name: 'relay', url: 'https://relay.payeshschool.ir/health' },
  { name: 'relay-fallback', url: 'https://payesh-relay.0skttfw1vayxk0lghrl.workers.dev/health' },
  { name: 'reports', url: 'https://reports.payeshschool.ir/' },
  { name: 'reports-fallback', url: 'https://payesh-reports.pages.dev/' },
];

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : (parseInt(v, 10) === parseInt(v, 10) ? parseInt(v, 10) : d));
const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : (v == null ? '' : String(v).slice(0, max)));

/* ══════════════════════ Durable Object: the fleet store ══════════════════════ */
export class FleetStore2 {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS schools(
      school_id TEXT PRIMARY KEY, name TEXT, version TEXT, students INTEGER, teachers INTEGER,
      users_active INTEGER, db_state TEXT, uptime_s INTEGER, relay_state TEXT, latency_ms INTEGER,
      region TEXT, ip TEXT, extra TEXT, seen_at INTEGER, first_seen_at INTEGER,
      last_state TEXT, last_change_at INTEGER, last_version TEXT)`);
    // one row per school per minute-bucket (INSERT OR IGNORE keeps it tiny)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS samples(
      school_id TEXT, minute INTEGER, version TEXT, db_state TEXT, relay_state TEXT,
      latency_ms INTEGER, students INTEGER, users_active INTEGER,
      PRIMARY KEY(school_id, minute))`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS infra(
      name TEXT PRIMARY KEY, url TEXT, ok INTEGER, status INTEGER, ms INTEGER,
      checked_at INTEGER, last_ok INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS infra_samples(
      name TEXT, minute INTEGER, ok INTEGER, ms INTEGER, PRIMARY KEY(name, minute))`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS events(
      id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, school_id TEXT, kind TEXT,
      from_val TEXT, to_val TEXT, note TEXT)`);
    this.sql.exec('CREATE INDEX IF NOT EXISTS samples_min ON samples(minute)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS events_ts ON events(ts)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS infra_samples_min ON infra_samples(minute)');
  }

  async fetch(req) {
    const url = new URL(req.url);
    const p = url.pathname;

    if (p === '/health') return json({ ok: true, service: 'payesh-monitor', v: 2 });

    if (p === '/ingest' && req.method === 'POST') return this.ingest(req);
    if (p === '/api/fleet' && req.method === 'GET') return this.fleet();
    if (p === '/api/fleet/report' && req.method === 'GET') return this.report();
    if (p === '/api/fleet/history' && req.method === 'GET') return this.history(url);
    if (p === '/api/fleet/events' && req.method === 'GET') return this.events(url);
    if (p === '/api/fleet/export.csv' && req.method === 'GET') return this.exportCsv();
    if (p === '/api/fleet/probe' && req.method === 'POST') { await this.probeInfra(); await this.staleSweep(); return json({ ok: true }); }
    if (p === '/api/fleet/purge' && req.method === 'POST') return this.purge(url);
    // داخلی: فقط از cron خود Worker صدا زده می‌شود (بیرون از /api/fleet و /ingest مسیر نمی‌دهیم).
    if (p === '/internal/retention' && req.method === 'POST') { this._retention(); this.staleSweep(); return json({ ok: true }); }
    return json({ ok: false, error: 'not_found' }, 404);
  }

  _configured(kind) {
    if (kind === 'ingest') return typeof this.env.INGEST_SECRET === 'string' && this.env.INGEST_SECRET.length >= 8;
    if (kind === 'owner') return typeof this.env.OWNER_TOKEN === 'string' && this.env.OWNER_TOKEN.length >= 8;
    return false;
  }

  _event(ts, schoolId, kind, from, to, note) {
    try {
      this.sql.exec('INSERT INTO events(ts,school_id,kind,from_val,to_val,note) VALUES(?,?,?,?,?,?)',
        ts, str(schoolId, 64), str(kind, 30), str(from, 60), str(to, 60), str(note || '', 200));
    } catch { /* events are best-effort */ }
  }

  async ingest(req) {
    if (!this._configured('ingest')) return json({ ok: false, configured: false, error: 'not_configured' }, 503);
    const got = req.headers.get('x-payesh-ingest') || '';
    if (got !== this.env.INGEST_SECRET) return json({ ok: false, error: 'unauthorized' }, 401);

    let body;
    try {
      const raw = await req.text();
      if (raw.length > MAX_BODY) return json({ ok: false, error: 'too_large' }, 413);
      body = JSON.parse(raw || '{}');
    } catch { return json({ ok: false, error: 'bad_json' }, 400); }

    const id = str(body.school_id, 64);
    if (!SCHOOL_RE.test(id)) return json({ ok: false, error: 'invalid_school_id' }, 400);

    const count = this.sql.exec('SELECT count(*) AS c FROM schools').toArray()[0]?.c || 0;
    const prev = this.sql.exec('SELECT * FROM schools WHERE school_id = ?', id).toArray()[0] || null;
    if (!prev && count >= MAX_SCHOOLS) return json({ ok: false, error: 'capacity' }, 507);

    const nowMs = Date.now();
    // ts اختیاری: فقط برای backfill تمرین/شبیه‌سازی؛ داخل پنجرهٔ مجاز clamp می‌شود.
    let ts = num(body.ts, nowMs) || nowMs;
    if (ts > nowMs + MAX_TS_SKEW_MS) ts = nowMs;
    if (ts < nowMs - SAMPLE_RETENTION_MS) ts = nowMs - SAMPLE_RETENTION_MS;

    const version = str(body.version, 40);
    const dbState = str(body.db_state, 30) || 'unknown';
    const relayState = str(body.relay_state, 20) || 'unknown';
    const latency = num(body.latency_ms);
    const students = num(body.students);
    const usersActive = num(body.users_active);
    const ip = req.headers.get('cf-connecting-ip') || '';

    this.sql.exec(
      `INSERT INTO schools(school_id,name,version,students,teachers,users_active,db_state,uptime_s,relay_state,latency_ms,region,ip,extra,seen_at,first_seen_at,last_state,last_change_at,last_version)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(school_id) DO UPDATE SET
         name=excluded.name, version=excluded.version, students=excluded.students, teachers=excluded.teachers,
         users_active=excluded.users_active, db_state=excluded.db_state, uptime_s=excluded.uptime_s,
         relay_state=excluded.relay_state, latency_ms=excluded.latency_ms, region=excluded.region,
         ip=excluded.ip, extra=excluded.extra, seen_at=excluded.seen_at,
         last_state='online', last_change_at=CASE WHEN schools.last_state='online' THEN schools.last_change_at ELSE excluded.seen_at END,
         last_version=excluded.version`,
      id, str(body.name, 120), version, students, num(body.teachers),
      usersActive, dbState, num(body.uptime_s), relayState, latency, str(body.region, 40),
      str(ip, 60), str(body.extra ? JSON.stringify(body.extra) : '', 2000), ts,
      prev ? prev.first_seen_at : ts, prev ? prev.last_state : 'new', prev ? prev.last_change_at : ts, version);

    // نمونهٔ دقیقه‌ای (تاریخچه) — یک ردیف در دقیقه برای هر مدرسه
    const minute = Math.floor(ts / 60000);
    this.sql.exec(
      `INSERT OR IGNORE INTO samples(school_id,minute,version,db_state,relay_state,latency_ms,students,users_active)
       VALUES(?,?,?,?,?,?,?,?)`,
      id, minute, version, dbState, relayState, latency, students, usersActive);

    // رویدادها: اولین حضور، بازگشت از قطعی، تغییر نسخه، تغییر وضعیت پایگاه/رله
    if (!prev) this._event(ts, id, 'registered', '', version, 'first heartbeat');
    else {
      if (prev.last_state !== 'online') this._event(ts, id, 'online', 'offline', 'online', `gap_ms=${ts - (prev.seen_at || ts)}`);
      if (prev.version && prev.version !== version) this._event(ts, id, 'version', prev.version, version, '');
      if (prev.db_state && prev.db_state !== dbState) this._event(ts, id, 'db_state', prev.db_state, dbState, '');
      if (prev.relay_state && prev.relay_state !== relayState) this._event(ts, id, 'relay_state', prev.relay_state, relayState, '');
    }
    return json({ ok: true, seen_at: ts });
  }

  async probeInfra() {
    const now = Date.now();
    const minute = Math.floor(now / 60000);
    for (const t of INFRA_TARGETS) {
      const started = Date.now();
      let okFlag = 0, status = 0;
      try {
        const res = await fetch(t.url, { signal: AbortSignal.timeout(10000), redirect: 'follow' });
        status = res.status; okFlag = res.status >= 200 && res.status < 500 ? 1 : 0;
      } catch { /* probe failed */ }
      const ms = Date.now() - started;
      const prev = this.sql.exec('SELECT ok FROM infra WHERE name = ?', t.name).toArray()[0] || null;
      this.sql.exec(
        `INSERT INTO infra(name,url,ok,status,ms,checked_at,last_ok) VALUES(?,?,?,?,?,?,?)
         ON CONFLICT(name) DO UPDATE SET url=excluded.url, ok=excluded.ok, status=excluded.status, ms=excluded.ms,
           checked_at=excluded.checked_at, last_ok=CASE WHEN infra.ok=excluded.ok THEN infra.last_ok ELSE infra.checked_at END`,
        t.name, t.url, okFlag, status, ms, now, prev ? now : now);
      this.sql.exec('INSERT OR IGNORE INTO infra_samples(name,minute,ok,ms) VALUES(?,?,?,?)', t.name, minute, okFlag, ms);
      if (prev && Number(prev.ok) !== okFlag) {
        this._event(now, '', okFlag ? 'infra_up' : 'infra_down', t.name, `${status || 'unreachable'}`, t.url);
      }
    }
  }

  // جاروی کهنگی: مدرسه‌ای که از STALE_MS غایب است «offline» می‌شود + رویداد ثبت می‌شود.
  staleSweep() {
    const now = Date.now();
    const rows = this.sql.exec(`SELECT school_id, version FROM schools WHERE last_state='online' AND seen_at < ?`, now - STALE_MS).toArray();
    for (const r of rows) {
      this.sql.exec(`UPDATE schools SET last_state='offline', last_change_at=? WHERE school_id=?`, now, r.school_id);
      this._event(now, r.school_id, 'offline', 'online', 'offline', `silent_for_ms>=${STALE_MS}`);
    }
    return rows.length;
  }

  _retention() {
    const now = Date.now();
    this.sql.exec('DELETE FROM samples WHERE minute < ?', Math.floor((now - SAMPLE_RETENTION_MS) / 60000));
    this.sql.exec('DELETE FROM infra_samples WHERE minute < ?', Math.floor((now - SAMPLE_RETENTION_MS) / 60000));
    this.sql.exec('DELETE FROM events WHERE ts < ?', now - EVENT_RETENTION_MS);
  }

  _uptimePct(schoolId, windowMs, now) {
    if (!Number.isFinite(windowMs) || windowMs <= 0) return 0;
    const windowStart = now - windowMs;
    // A heartbeat covers [sample, sample + COVER_MS), not future time. Include
    // samples just before the window because their coverage may overlap it.
    const from = Math.floor((windowStart - COVER_MS) / 60000);
    const to = Math.floor(now / 60000);
    // All intervals have equal length, so the immediately previous sample has
    // the furthest previous end. Aggregate in SQLite; do not transfer each row
    // to JavaScript for every school and window.
    const row = this.sql.exec(`
      WITH ordered AS (
        SELECT minute, LAG(minute) OVER (ORDER BY minute) AS previous
        FROM samples WHERE school_id = ? AND minute >= ? AND minute <= ?
      )
      SELECT COALESCE(SUM(MAX(0,
        MIN(?, minute * 60000 + ?) -
        MAX(?, minute * 60000, COALESCE(previous * 60000 + ?, ?))
      )), 0) AS covered FROM ordered`,
      schoolId, from, to, now, COVER_MS, windowStart, COVER_MS, windowStart).toArray()[0];
    const covered = Number(row?.covered || 0);
    return Math.min(100, Math.round((covered / windowMs) * 1000) / 10);
  }
  _schoolRows(now) {
    return this.sql.exec('SELECT * FROM schools ORDER BY seen_at DESC').toArray().map((r) => ({
      school_id: r.school_id, name: r.name, version: r.version, students: r.students, teachers: r.teachers,
      users_active: r.users_active, db_state: r.db_state, uptime_s: r.uptime_s, relay_state: r.relay_state,
      latency_ms: r.latency_ms, region: r.region, ip: r.ip, seen_at: r.seen_at, first_seen_at: r.first_seen_at,
      online: (now - r.seen_at) <= STALE_MS,
      stale_ms: now - r.seen_at,
      uptime_pct_24h: this._uptimePct(r.school_id, 24 * 3600 * 1000, now),
      uptime_pct_7d: this._uptimePct(r.school_id, 7 * 24 * 3600 * 1000, now),
      extra: r.extra ? safeJson(r.extra) : null,
    }));
  }

  fleet() {
    if (!this._configured('owner')) return json({ ok: false, configured: false, error: 'not_configured' }, 503);
    const now = Date.now();
    const schools = this._schoolRows(now);
    const infra = this.sql.exec('SELECT * FROM infra ORDER BY name').toArray().map((r) => ({
      name: r.name, url: r.url, ok: !!r.ok, status: r.status, ms: r.ms, checked_at: r.checked_at,
      fresh: (now - r.checked_at) <= STALE_MS,
    }));
    const total = schools.length;
    const online = schools.filter((s) => s.online).length;
    const summary = {
      schools_total: total,
      schools_online: online,
      schools_offline: total - online,
      students_total: schools.reduce((a, s) => a + (s.students || 0), 0),
      users_active_total: schools.reduce((a, s) => a + (s.users_active || 0), 0),
      infra_total: infra.length,
      infra_ok: infra.filter((i) => i.ok && i.fresh).length,
      infra_down: infra.filter((i) => !i.ok || !i.fresh).length,
      versions: versionHistogram(schools),
    };
    return json({ ok: true, v: 2, generated_at: now, stale_ms: STALE_MS, summary, schools, infra });
  }

  // گزارش تجمیعی — همان چیزی که داشبورد پنل مالک نشان می‌دهد.
  report() {
    if (!this._configured('owner')) return json({ ok: false, configured: false, error: 'not_configured' }, 503);
    const now = Date.now();
    const schools = this._schoolRows(now);
    const infra = this.sql.exec('SELECT * FROM infra ORDER BY name').toArray();
    const online = schools.filter((s) => s.online);
    const versions = versionHistogram(schools);
    const latest = Object.keys(versions).filter((v) => /^\d/.test(v)).sort(cmpSemver).pop() || null;
    const outdated = latest ? schools.filter((s) => s.version && s.version !== latest)
      .map((s) => ({ school_id: s.school_id, name: s.name, version: s.version })) : [];
    const dbCounts = {}, relayCounts = {};
    for (const s of schools) {
      dbCounts[s.db_state || 'unknown'] = (dbCounts[s.db_state || 'unknown'] || 0) + 1;
      relayCounts[s.relay_state || 'unknown'] = (relayCounts[s.relay_state || 'unknown'] || 0) + 1;
    }
    const avg = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 0);
    const uptime24 = schools.length ? Math.round((schools.reduce((a, s) => a + s.uptime_pct_24h, 0) / schools.length) * 10) / 10 : 0;
    const uptime7 = schools.length ? Math.round((schools.reduce((a, s) => a + s.uptime_pct_7d, 0) / schools.length) * 10) / 10 : 0;
    const worst = [...schools].sort((a, b) => a.uptime_pct_24h - b.uptime_pct_24h).slice(0, 5)
      .map((s) => ({ school_id: s.school_id, name: s.name, uptime_pct_24h: s.uptime_pct_24h, online: s.online }));
    const events = this.sql.exec('SELECT * FROM events ORDER BY id DESC LIMIT 20').toArray()
      .map((e) => ({ ts: e.ts, school_id: e.school_id || null, kind: e.kind, from: e.from_val, to: e.to_val, note: e.note }));
    const infraRows = infra.map((r) => ({ name: r.name, url: r.url, ok: !!r.ok, status: r.status, ms: r.ms, checked_at: r.checked_at, fresh: (now - r.checked_at) <= STALE_MS }));
    const kpi = {
      schools_total: schools.length,
      schools_online: online.length,
      schools_offline: schools.length - online.length,
      // This is a label warning, not proof that any unlabelled record is real.
      labeled_simulation_count: schools.filter((s) => /شبیه[‌ ]?سازی/.test(s.name || '')).length,
      fleet_uptime_pct_24h: uptime24,
      fleet_uptime_pct_7d: uptime7,
      students_total: schools.reduce((a, s) => a + (s.students || 0), 0),
      teachers_total: schools.reduce((a, s) => a + (s.teachers || 0), 0),
      users_active_total: schools.reduce((a, s) => a + (s.users_active || 0), 0),
      avg_latency_ms: avg(online.map((s) => s.latency_ms || 0)),
      latest_version: latest,
      outdated_count: outdated.length,
      versions,
      outdated,
      db_state_counts: dbCounts,
      relay_state_counts: relayCounts,
      infra_total: infraRows.length,
      infra_ok: infraRows.filter((i) => i.ok && i.fresh).length,
      infra_down: infraRows.filter((i) => !i.ok || !i.fresh).length,
      alerts_open: (schools.length - online.length) + infraRows.filter((i) => !i.ok || !i.fresh).length,
    };
    return json({ ok: true, v: 2, generated_at: now, stale_ms: STALE_MS, kpi, worst, events, infra: infraRows,
      definitions: { uptime: 'هر ضربان تا ۶ دقیقه پوشش دارد؛ بازه‌های هم‌پوشان یک‌بار و فقط تا زمان فعلی شمرده می‌شوند (دقت دقیقه‌ای).',
        offline: `بدون ضربان قلب بیش از ${Math.round(STALE_MS / 60000)} دقیقه` } });
  }

  // تاریخچهٔ یک مدرسه: hours=24 ⇒ دقیقه‌ای، hours=168 ⇒ ساعتی.
  history(url) {
    if (!this._configured('owner')) return json({ ok: false, configured: false, error: 'not_configured' }, 503);
    const schoolId = str(url.searchParams.get('school_id') || '', 64);
    if (!SCHOOL_RE.test(schoolId)) return json({ ok: false, error: 'invalid_school_id' }, 400);
    const hours = Math.min(336, Math.max(1, num(url.searchParams.get('hours'), 24)));
    const now = Date.now();
    const from = Math.floor((now - hours * 3600 * 1000) / 60000);
    const rows = this.sql.exec('SELECT minute, version, db_state, relay_state, latency_ms, students, users_active FROM samples WHERE school_id = ? AND minute >= ? ORDER BY minute', schoolId, from).toArray();
    let buckets;
    if (hours <= 24) {
      buckets = rows.map((r) => ({ t: r.minute * 60000, ok: 1, version: r.version, db_state: r.db_state, relay_state: r.relay_state, latency_ms: r.latency_ms }));
    } else {
      const byHour = new Map();
      for (const r of rows) {
        const hh = Math.floor(r.minute / 60) * 60;
        const cur = byHour.get(hh) || { t: hh * 60000, n: 0, lat: 0 };
        cur.n += 1; cur.lat += (r.latency_ms || 0);
        byHour.set(hh, cur);
      }
      buckets = [...byHour.values()].sort((a, b) => a.t - b.t)
        .map((b) => ({ t: b.t, ok: b.n >= 6 ? 1 : (b.n > 0 ? 0.5 : 0), samples: b.n, latency_ms: Math.round(b.lat / b.n) }));
    }
    return json({ ok: true, school_id: schoolId, hours, granularity: hours <= 24 ? 'minute' : 'hour', generated_at: now, buckets });
  }

  events(url) {
    if (!this._configured('owner')) return json({ ok: false, configured: false, error: 'not_configured' }, 503);
    const limit = Math.min(500, Math.max(1, num(url.searchParams.get('limit'), 100)));
    // LIMIT با پارامتر در SQLiteِ DO پشتیبانی نمی‌شود؛ عدد sanitize‌شده inline می‌شود.
    const rows = this.sql.exec(`SELECT * FROM events ORDER BY id DESC LIMIT ${limit}`).toArray()
      .map((e) => ({ id: e.id, ts: e.ts, school_id: e.school_id || null, kind: e.kind, from: e.from_val, to: e.to_val, note: e.note }));
    return json({ ok: true, generated_at: Date.now(), events: rows });
  }

  exportCsv() {
    if (!this._configured('owner')) return new Response('not_configured\n', { status: 503, headers: { 'content-type': 'text/csv; charset=utf-8' } });
    const now = Date.now();
    const schools = this._schoolRows(now);
    const esc = (v) => {
      let text = String(v ?? '');
      // Prevent spreadsheet programs from evaluating user-controlled strings.
      if (typeof v === 'string' && /^[\s\x00-\x1f]*[=+\-@]/.test(text)) text = "'" + text;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const head = ['school_id', 'name', 'online', 'last_seen_iso', 'stale_min', 'version', 'students', 'teachers', 'users_active',
      'db_state', 'relay_state', 'latency_ms', 'uptime_pct_24h', 'uptime_pct_7d', 'region', 'first_seen_iso'].join(',');
    const lines = schools.map((s) => [s.school_id, s.name, s.online ? 1 : 0, new Date(s.seen_at).toISOString(),
      Math.round(s.stale_ms / 60000), s.version, s.students, s.teachers, s.users_active, s.db_state, s.relay_state,
      s.latency_ms, s.uptime_pct_24h, s.uptime_pct_7d, s.region, s.first_seen_at ? new Date(s.first_seen_at).toISOString() : ''].map(esc).join(','));
    return new Response([head, ...lines].join('\n') + '\n', {
      status: 200,
      headers: { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store',
        'content-disposition': `attachment; filename="payesh-fleet-${new Date(now).toISOString().slice(0, 10)}.csv"` },
    });
  }

  purge(url) {
    const scope = url.searchParams.get('scope') || 'schools';
    const before = this.sql.exec('SELECT count(*) AS c FROM schools').toArray()[0]?.c || 0;
    this.sql.exec('DELETE FROM schools');
    this.sql.exec('DELETE FROM samples');
    this.sql.exec('DELETE FROM events');
    let infraCleared = 0;
    if (scope === 'all') { infraCleared = this.sql.exec('SELECT count(*) AS c FROM infra').toArray()[0]?.c || 0; this.sql.exec('DELETE FROM infra'); this.sql.exec('DELETE FROM infra_samples'); }
    return json({ ok: true, schools_cleared: before, infra_cleared: infraCleared });
  }
}

function safeJson(s) { try { return JSON.parse(s); } catch { return null; } }
function versionHistogram(schools) {
  const h = {};
  for (const s of schools) { const v = s.version || 'unknown'; h[v] = (h[v] || 0) + 1; }
  return h;
}
function cmpSemver(a, b) {
  const pa = String(a).split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b).split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0); }
  return 0;
}

/* ══════════════════════ Worker: routing + auth ══════════════════════ */
function ownerGuard(req, env, pathAndQuery) {
  if (typeof env.OWNER_TOKEN !== 'string' || env.OWNER_TOKEN.length < 8) {
    return json({ ok: false, configured: false, error: 'not_configured' }, 503);
  }
  if ((req.headers.get('x-payesh-owner') || '') !== env.OWNER_TOKEN) {
    return json({ ok: false, error: 'unauthorized' }, 401);
  }
  return null;
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;

    if (p === '/health' || p === '/') {
      return json({ ok: true, service: 'payesh-monitor', v: 2,
        endpoints: ['/health', '/ingest', '/api/fleet', '/api/fleet/report', '/api/fleet/history', '/api/fleet/events', '/api/fleet/export.csv'] });
    }

    const id = env.FLEET.idFromName('fleet');
    const stub = env.FLEET.get(id);
    const inner = (path, method = 'GET', headers = {}, body = undefined) =>
      stub.fetch(new Request('https://fleet' + path, { method, headers, body }));

    // Owner endpoints — auth at the edge, then the DO trusts us.
    if (p.startsWith('/api/fleet') && req.method === 'GET') {
      const denied = ownerGuard(req, env, p);
      if (denied) return denied;
      return inner(p + url.search);
    }
    if (p === '/api/fleet/probe' && req.method === 'POST') {
      const denied = ownerGuard(req, env, p);
      if (denied) return denied;
      return inner('/api/fleet/probe', 'POST');
    }
    if (p === '/api/fleet/purge' && req.method === 'POST') {
      const denied = ownerGuard(req, env, p);
      if (denied) return denied;
      return inner('/api/fleet/purge' + url.search, 'POST');
    }

    // School heartbeat — pass through; the DO verifies INGEST_SECRET.
    if (p === '/ingest' && req.method === 'POST') {
      const body = await req.text();
      return inner('/ingest', 'POST', {
        'x-payesh-ingest': req.headers.get('x-payesh-ingest') || '',
        'cf-connecting-ip': req.headers.get('cf-connecting-ip') || '',
      }, body);
    }

    return json({ ok: false, error: 'not_found' }, 404);
  },

  // Cron: probe infra + sweep stale schools + retention (samples/events).
  async scheduled(event, env, ctx) {
    const id = env.FLEET.idFromName('fleet');
    const stub = env.FLEET.get(id);
    ctx.waitUntil((async () => {
      await stub.fetch(new Request('https://fleet/api/fleet/probe', { method: 'POST' }));
      await stub.fetch(new Request('https://fleet/internal/retention', { method: 'POST' }));
    })());
  },
};
