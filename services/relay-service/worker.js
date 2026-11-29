// Payesh Relay — Cloudflare Workers free tier (Worker + SQLite-backed Durable Object).
//
// WHY: a school server behind CGNAT cannot accept inbound connections. This gives every
// school ONE stable address without buying a domain and without touching its network: the
// school's server holds an outbound WebSocket to a per-school Durable Object; the world
// reaches the school through that object. Users install/configure nothing (D-53).
//
// Trust model:
//   • The school's WebSocket proves ownership of its school id by SIGNING a random 32-byte
//     nonce (ed25519). The FIRST key seen for an id is pinned (TOFU) in SQLite; afterwards only
//     that key claims the slot. The school keeps its private key in its own data dir.
//   • Apps/web authenticate to the SCHOOL itself (HTTPS + app sessions), exactly as with any
//     public address. The relay only shuttles bytes; it never terminates app auth.
//   • Abuse control: per-IP token bucket in the DO (240 req/min) so a hostile client cannot
//     burn the account's 100k req/day free quota. Idle sockets hibernate (Hibernation API).
//
// Wire format over the school socket (JSON; one message per frame):
//   DO→school  {t:'challenge', nonce}     once, right after connect
//   school→DO  {t:'auth', sig}            ed25519 signature of the nonce STRING bytes
//   DO→school  {t:'ready'}                auth accepted
//   DO→school  {t:'req', id, method, path, headers, body_b64|null}
//   school→DO  {t:'head', id, status, headers}
//   school→DO  {t:'chunk', id, data_b64}
//   school→DO  {t:'end', id}
//   school→DO  {t:'fail', id, error}
//   DO→school  {t:'cancel', id}           client went away
const MAX_BODY = 20 * 1024 * 1024;     // decoded upload cap (20 MiB)
const HEAD_TIMEOUT_MS = 25_000;
const RATE_LIMIT = 240;                // req/min per client IP
const RATE_WINDOW_MS = 60_000;
const SCHOOL_RE = /^[A-Za-z0-9_-]{1,64}$/;
const PATH_RE = /^\/s\/([A-Za-z0-9_-]{1,64})(\/[^?]*)?/;
const HOP_BY_HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'te', 'trailer', 'proxy-authenticate', 'proxy-authorization']);
const DROP_REQ = (h) => HOP_BY_HOP.has(h) || h === 'host' || h.startsWith('cf-');
const DROP_RES = (h) => HOP_BY_HOP.has(h);

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
});

export class SchoolRelay {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.pending = new Map();          // in-memory; an eviction fails in-flight requests (504), never corrupts
    this.seq = 1;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS schools(school TEXT PRIMARY KEY, pub TEXT NOT NULL, claimed_at INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS rl(ip TEXT NOT NULL, bucket INTEGER NOT NULL, count INTEGER NOT NULL, PRIMARY KEY(ip, bucket))');
  }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/health') return json({ ok: true, service: 'payesh-relay' });
    if ((req.headers.get('upgrade') || '').toLowerCase() === 'websocket' && url.pathname === '/connect') {
      return this.schoolWs(req, url);
    }
    const m = PATH_RE.exec(url.pathname);
    if (m) return this.clientReq(req, m[1], m[2] || '/');
    return json({ ok: false, error: 'not_found' }, 404);
  }

  /* ── school side ─────────────────────────────────────────────────── */
  async schoolWs(req, url) {
    const school = (url.searchParams.get('school') || '').trim();
    if (!SCHOOL_RE.test(school)) return json({ ok: false, error: 'bad_school' }, 400);
    const pub = (url.searchParams.get('pub') || '').trim();
    if (!/^[A-Za-z0-9+/]{40,80}={0,2}$/.test(pub)) return json({ ok: false, error: 'bad_pub' }, 400);
    for (const ws of this.ctx.getWebSockets(school)) { try { ws.close(4000, 'replaced'); } catch { /* gone */ } }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [school]);
    const nonce = b64(crypto.getRandomValues(new Uint8Array(32)));
    server.serializeAttachment({ school, authed: false, pub, nonce });
    server.send(JSON.stringify({ t: 'challenge', nonce }));
    return new Response(null, { status: 101, webSocket: client });
  }

  schoolSocket(school) {
    for (const ws of this.ctx.getWebSockets(school)) {
      const a = ws.deserializeAttachment();
      if (a && a.authed === true) return ws;
    }
    return null;
  }

  async verify(att, sig) {
    const { school, pub, nonce } = att;
    const row = this.sql.exec('SELECT pub FROM schools WHERE school = ?', school).toArray()[0];
    if (row && row.pub !== pub) return false;      // slot pinned to another key
    let ok = false;
    try {
      const key = await crypto.subtle.importKey('spki', unb64(pub), { name: 'Ed25519' }, false, ['verify']);
      ok = await crypto.subtle.verify({ name: 'Ed25519' }, key, unb64(String(sig || '')), enc.encode(String(nonce || '')));
    } catch { ok = false; }
    if (!ok) return false;
    if (!row) { try { this.sql.exec('INSERT INTO schools(school, pub, claimed_at) VALUES(?, ?, ?)', school, pub, Date.now()); } catch { return !!this.sql.exec('SELECT 1 FROM schools WHERE school = ? AND pub = ?', school, pub).toArray()[0]; } }
    return true;
  }

  async webSocketMessage(ws, message) {
    let msg;
    try { msg = JSON.parse(typeof message === 'string' ? message : dec.decode(message)); } catch { return; }
    const att = ws.deserializeAttachment() || {};
    if (msg.t === 'auth') {
      if (!att.school || att.authed) return;
      const ok = await this.verify(att, msg.sig);
      if (!ok) { ws.close(4001, 'bad_auth'); return; }
      ws.serializeAttachment({ school: att.school, authed: true, pub: att.pub });
      ws.send(JSON.stringify({ t: 'ready' }));
      return;
    }
    /* data frames only from an authenticated school socket */
    if (att.authed !== true) return;
    if (msg.t === 'head') {
      const p = this.pending.get(msg.id); if (!p) return;
      clearTimeout(p.timer);
      p.status = Math.max(100, Number(msg.status) || 502);
      p.headers = msg.headers || {};
      p.onStart({ status: p.status, headers: p.headers });
      return;
    }
    if (msg.t === 'chunk') {
      const p = this.pending.get(msg.id); if (!p) return;
      try { p.controller.enqueue(unb64(String(msg.data_b64 || ''))); } catch { this.pending.delete(msg.id); }
      return;
    }
    if (msg.t === 'end') {
      const p = this.pending.get(msg.id); if (!p) return;
      try { p.controller.close(); } catch { /* closed */ }
      this.pending.delete(msg.id);
      return;
    }
    if (msg.t === 'fail') {
      const p = this.pending.get(msg.id); if (!p) return;
      this.pending.delete(msg.id);
      p.onFail();
      return;
    }
  }

  webSocketClose(ws) {
    for (const [id, p] of [...this.pending]) {
      if (p.ws === ws) { this.pending.delete(id); p.onFail(); }
    }
  }

  /* ── client side ─────────────────────────────────────────────────── */
  allow(ip) {
    const bucket = Math.floor(Date.now() / RATE_WINDOW_MS);
    if (Math.random() < 0.02) this.sql.exec('DELETE FROM rl WHERE bucket < ?', bucket - 5);
    this.sql.exec('INSERT INTO rl(ip, bucket, count) VALUES(?, ?, 1) ON CONFLICT(ip, bucket) DO UPDATE SET count = count + 1', ip, bucket);
    const row = this.sql.exec('SELECT count FROM rl WHERE ip = ? AND bucket = ?', ip, bucket).toArray()[0];
    return !row || row.count <= RATE_LIMIT;
  }

  async clientReq(req, school, path) {
    const ip = req.headers.get('cf-connecting-ip') || '0.0.0.0';
    if (!this.allow(ip)) return json({ ok: false, error: 'rate_limited' }, 429, { 'retry-after': '60' });
    const ws = this.schoolSocket(school);
    if (!ws) return json({ ok: false, error: 'school_offline', school }, 503, { 'retry-after': '5' });

    const url = new URL(req.url);
    const fwdPath = path + url.search;
    const headers = {};
    for (const [k, v] of req.headers) { const key = k.toLowerCase(); if (!DROP_REQ(key)) headers[key] = v; }
    headers['x-forwarded-for'] = ip;
    headers['x-forwarded-proto'] = 'https';

    let body_b64 = null;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const declared = Number(req.headers.get('content-length') || 0);
      if (declared > MAX_BODY) return json({ ok: false, error: 'too_large' }, 413);
      const buf = new Uint8Array(await req.arrayBuffer());
      if (buf.byteLength > MAX_BODY) return json({ ok: false, error: 'too_large' }, 413);
      body_b64 = b64(buf);
    }

    const id = this.seq++;
    let controller;
    const stream = new ReadableStream({
      start: (c) => { controller = c; },
      cancel: () => { try { ws.send(JSON.stringify({ t: 'cancel', id })); } catch { /* gone */ } this.pending.delete(id); },
    });
    const started = new Promise((res, rej) => {
      this.pending.set(id, { ws, controller: null, stream, timer: null,
        onStart: (v) => res(v), onFail: () => rej(new Error('school_fail')) });
    });
    const entry = this.pending.get(id);
    entry.controller = controller;
    entry.timer = setTimeout(() => { entry.onFail(); this.pending.delete(id); }, HEAD_TIMEOUT_MS);

    try {
      ws.send(JSON.stringify({ t: 'req', id, method: req.method, path: fwdPath, headers, body_b64 }));
    } catch {
      clearTimeout(entry.timer);
      this.pending.delete(id);
      return json({ ok: false, error: 'school_unreachable' }, 502);
    }

    let head;
    try { head = await started; } catch {
      clearTimeout(entry.timer);
      this.pending.delete(id);
      return json({ ok: false, error: 'school_timeout' }, 504);
    }

    const resHeaders = {};
    for (const [k, v] of Object.entries(head.headers || {})) {
      const key = String(k).toLowerCase();
      if (!DROP_RES(key)) resHeaders[k] = v;
    }
    return new Response(stream, { status: head.status, headers: resHeaders });
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/health') return json({ ok: true, service: 'payesh-relay', ts: Date.now() });
    if (url.pathname === '/connect') return env.RELAY.get(env.RELAY.idFromName(url.searchParams.get('school') || '')).fetch(req);
    const m = PATH_RE.exec(url.pathname);
    if (m) return env.RELAY.get(env.RELAY.idFromName(m[1])).fetch(req);
    return json({ ok: false, error: 'not_found' }, 404);
  },
};
