// Payesh Fleet Monitor — Cloudflare Workers free tier (no card, no D1: SQLite-backed Durable Object).
//
// WHY: the owner panel must show the REAL, LIVE state of the whole fleet — every school
// server, its version/health/users, the infrastructure endpoints, and the relay connections.
// Each school server pushes a small heartbeat here (outbound, CGNAT-friendly); a cron probes
// the public infrastructure and marks schools stale. The owner backend reads one snapshot.
//
// Storage: a single Durable Object ("fleet") with SQLite (same pattern as payesh-relay), so no
// D1 permission is required. All state lives in the DO; the Worker only routes + authenticates.
//
// Trust model:
//   • POST /ingest  — school heartbeat. Auth: header `x-payesh-ingest` == secret INGEST_SECRET.
//   • GET  /api/fleet — owner snapshot. Auth: header `x-payesh-owner` == secret OWNER_TOKEN.
//   • GET  /health  — public liveness (no data).
//   Without the secrets set, /ingest and /api/fleet answer 503 configured:false (fail-closed).
//
// Wire (JSON):
//   school→monitor  POST /ingest {school_id,name,version,students,teachers,users_active,
//                                 db_state,uptime_s,relay_state,latency_ms,region,extra}
//   monitor→school  {ok:true,seen_at}
//   owner→monitor   GET /api/fleet
//   monitor→owner   {ok,generated_at,summary{...},schools[...],infra[...]}

const STALE_MS = 15 * 60 * 1000;      // a school not seen for 15 min is "stale"/offline
const MAX_SCHOOLS = 5000;             // hard cap so a runaway ingest cannot fill the DO
const MAX_BODY = 64 * 1024;           // heartbeat bodies are tiny; cap abuse
const SCHOOL_RE = /^[A-Za-z0-9_-]{1,64}$/;

// Public infrastructure endpoints the cron probes (no school data, no auth).
const INFRA_TARGETS = [
  { name: 'site', url: 'https://payeshschool.ir/' },
  { name: 'web-app', url: 'https://app.payeshschool.ir/' },
  { name: 'school-servers', url: 'https://payeshschool.ir/payesh/pub/school-servers.json' },
  { name: 'relay', url: 'https://payesh-relay.0skttfw1vayxk0lghrl.workers.dev/health' },
  { name: 'reports', url: 'https://payesh-reports.pages.dev/' },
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
export class FleetStore {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS schools(
      school_id TEXT PRIMARY KEY, name TEXT, version TEXT, students INTEGER, teachers INTEGER,
      users_active INTEGER, db_state TEXT, uptime_s INTEGER, relay_state TEXT, latency_ms INTEGER,
      region TEXT, ip TEXT, extra TEXT, seen_at INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS infra(
      name TEXT PRIMARY KEY, url TEXT, ok INTEGER, status INTEGER, ms INTEGER, checked_at INTEGER)`);
    this.sql.exec('CREATE INDEX IF NOT EXISTS schools_seen ON schools(seen_at)');
  }

  async fetch(req) {
    const url = new URL(req.url);
    const p = url.pathname;

    if (p === '/health') return json({ ok: true, service: 'payesh-monitor' });

    if (p === '/ingest' && req.method === 'POST') return this.ingest(req);
    if (p === '/api/fleet' && req.method === 'GET') return this.fleet();
    if (p === '/api/fleet/probe' && req.method === 'POST') { await this.probeInfra(); return json({ ok: true }); }
    if (p === '/api/fleet/purge' && req.method === 'POST') return this.purge(req);
    return json({ ok: false, error: 'not_found' }, 404);
  }

  _configured(kind) {
    if (kind === 'ingest') return typeof this.env.INGEST_SECRET === 'string' && this.env.INGEST_SECRET.length >= 8;
    if (kind === 'owner') return typeof this.env.OWNER_TOKEN === 'string' && this.env.OWNER_TOKEN.length >= 8;
    return false;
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
    const exists = this.sql.exec('SELECT 1 FROM schools WHERE school_id = ?', id).toArray().length > 0;
    if (!exists && count >= MAX_SCHOOLS) return json({ ok: false, error: 'capacity' }, 507);

    const now = Date.now();
    const ip = req.headers.get('cf-connecting-ip') || '';
    this.sql.exec(
      `INSERT INTO schools(school_id,name,version,students,teachers,users_active,db_state,uptime_s,relay_state,latency_ms,region,ip,extra,seen_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(school_id) DO UPDATE SET
         name=excluded.name, version=excluded.version, students=excluded.students, teachers=excluded.teachers,
         users_active=excluded.users_active, db_state=excluded.db_state, uptime_s=excluded.uptime_s,
         relay_state=excluded.relay_state, latency_ms=excluded.latency_ms, region=excluded.region,
         ip=excluded.ip, extra=excluded.extra, seen_at=excluded.seen_at`,
      id, str(body.name, 120), str(body.version, 40), num(body.students), num(body.teachers),
      num(body.users_active), str(body.db_state, 30) || 'unknown', num(body.uptime_s),
      str(body.relay_state, 20) || 'unknown', num(body.latency_ms), str(body.region, 40),
      str(ip, 60), str(body.extra ? JSON.stringify(body.extra) : '', 2000), now);
    return json({ ok: true, seen_at: now });
  }

  async probeInfra() {
    const now = Date.now();
    for (const t of INFRA_TARGETS) {
      const started = Date.now();
      let okFlag = 0, status = 0;
      try {
        const res = await fetch(t.url, { signal: AbortSignal.timeout(10000), redirect: 'follow' });
        status = res.status; okFlag = res.status >= 200 && res.status < 500 ? 1 : 0;
      } catch { /* probe failed */ }
      const ms = Date.now() - started;
      this.sql.exec(
        `INSERT INTO infra(name,url,ok,status,ms,checked_at) VALUES(?,?,?,?,?,?)
         ON CONFLICT(name) DO UPDATE SET url=excluded.url, ok=excluded.ok, status=excluded.status, ms=excluded.ms, checked_at=excluded.checked_at`,
        t.name, t.url, okFlag, status, ms, now);
    }
  }

  fleet() {
    if (!this._configured('owner')) return json({ ok: false, configured: false, error: 'not_configured' }, 503);
    // NOTE: owner auth is checked in the Worker before routing here; the DO trusts the Worker.
    const now = Date.now();
    const schools = this.sql.exec('SELECT * FROM schools ORDER BY seen_at DESC').toArray().map((r) => ({
      school_id: r.school_id, name: r.name, version: r.version, students: r.students, teachers: r.teachers,
      users_active: r.users_active, db_state: r.db_state, uptime_s: r.uptime_s, relay_state: r.relay_state,
      latency_ms: r.latency_ms, region: r.region, ip: r.ip, seen_at: r.seen_at,
      online: (now - r.seen_at) <= STALE_MS,
      stale_ms: now - r.seen_at,
      extra: r.extra ? safeJson(r.extra) : null,
    }));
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
    return json({ ok: true, generated_at: now, stale_ms: STALE_MS, summary, schools, infra });
  }

  // Owner-only reset. ?scope=schools (default) clears heartbeats; scope=all also clears infra.
  purge(req) {
    const url = new URL(req.url);
    const scope = url.searchParams.get('scope') || 'schools';
    const before = this.sql.exec('SELECT count(*) AS c FROM schools').toArray()[0]?.c || 0;
    this.sql.exec('DELETE FROM schools');
    let infraCleared = 0;
    if (scope === 'all') { infraCleared = this.sql.exec('SELECT count(*) AS c FROM infra').toArray()[0]?.c || 0; this.sql.exec('DELETE FROM infra'); }
    return json({ ok: true, schools_cleared: before, infra_cleared: infraCleared });
  }
}

function safeJson(s) { try { return JSON.parse(s); } catch { return null; } }
function versionHistogram(schools) {
  const h = {};
  for (const s of schools) { const v = s.version || 'unknown'; h[v] = (h[v] || 0) + 1; }
  return h;
}

/* ══════════════════════ Worker: routing + auth ══════════════════════ */
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;

    // Public liveness — no auth, no data.
    if (p === '/health' || p === '/') {
      return json({ ok: true, service: 'payesh-monitor', endpoints: ['/health', '/ingest', '/api/fleet'] });
    }

    const id = env.FLEET.idFromName('fleet');
    const stub = env.FLEET.get(id);

    // Owner snapshot — auth at the edge, then the DO trusts us.
    if (p === '/api/fleet' && req.method === 'GET') {
      if (typeof env.OWNER_TOKEN !== 'string' || env.OWNER_TOKEN.length < 8) {
        return json({ ok: false, configured: false, error: 'not_configured' }, 503);
      }
      if ((req.headers.get('x-payesh-owner') || '') !== env.OWNER_TOKEN) {
        return json({ ok: false, error: 'unauthorized' }, 401);
      }
      return stub.fetch(new Request('https://fleet/api/fleet', { method: 'GET' }));
    }

    // School heartbeat — pass through; the DO verifies INGEST_SECRET.
    if (p === '/ingest' && req.method === 'POST') {
      const body = await req.text();
      return stub.fetch(new Request('https://fleet/ingest', {
        method: 'POST',
        headers: { 'x-payesh-ingest': req.headers.get('x-payesh-ingest') || '', 'cf-connecting-ip': req.headers.get('cf-connecting-ip') || '' },
        body,
      }));
    }

    // Manual probe trigger (owner only) — useful right after deploy.
    if (p === '/api/fleet/probe' && req.method === 'POST') {
      if ((req.headers.get('x-payesh-owner') || '') !== env.OWNER_TOKEN) return json({ ok: false, error: 'unauthorized' }, 401);
      return stub.fetch(new Request('https://fleet/api/fleet/probe', { method: 'POST' }));
    }

    // Owner-only reset of test/stale data.
    if (p === '/api/fleet/purge' && req.method === 'POST') {
      if ((req.headers.get('x-payesh-owner') || '') !== env.OWNER_TOKEN) return json({ ok: false, error: 'unauthorized' }, 401);
      return stub.fetch(new Request('https://fleet/api/fleet/purge' + url.search, { method: 'POST' }));
    }

    return json({ ok: false, error: 'not_found' }, 404);
  },

  // Cron: probe infrastructure + (schools self-mark stale by seen_at on read).
  async scheduled(event, env, ctx) {
    const id = env.FLEET.idFromName('fleet');
    const stub = env.FLEET.get(id);
    ctx.waitUntil(stub.fetch(new Request('https://fleet/api/fleet/probe', { method: 'POST' })));
  },
};
