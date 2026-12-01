'use strict';
/* ═══════════════════════════════════════════════════════════════════
   رلهٔ پایدار Cloudflare (Payesh Relay) — مسیر سومِ «هر کاربر، از هر کجا»
   ───────────────────────────────────────────────────────────────────
   سرور مدرسه پشت NAT/CGNAT به داخل وصل نمی‌شود. «تونل سریع» نشانی‌اش عوض
   می‌شود؛ این ماژول یک راه دائمی می‌سازد: خود سرور یک WebSocket خروجی به
   Durable Object همان مدرسه باز می‌کند (مثل این که از خانه به بیرون وصل
   باشید)؛ کاربران در بدترین شرایط هم از نشانی ثابت زیر وصل می‌شوند:

     https://payesh-relay.<زیردامنه>.workers.dev/s/<instance>/

   کاربر چیزی نصب یا تنظیم نمی‌کند؛ نشانی در فهرست مدرسه‌ها (relay) اعلام
   می‌شود و برنامه‌ها آن را به‌عنوان آخرین راه اتصال امتحان می‌کنند.
   رمز سرور هرگز از رایانه خارج نمی‌شود: هویت مدرسه با کلید ed25519 که همین‌جا
   ساخته و در<dataDir>/relay-key.pem ذخیره می‌شود اثبات می‌شود (اولین کلید
   دیده‌شده پین می‌شود؛ بعداً فقط همان کلید پذیرفته است).

   ترافیک همیشه به «درگاه ورودی عمومی» می‌رود (127.0.0.1:PAYESH_TUNNEL_PORT)،
   دقیقاً مثل تونل‌ها؛ هرگز مستقیم به درگاه اصلی وصل نمی‌شود.

   PAYESH_RELAY=0 خاموش می‌کند · PAYESH_RELAY_URL نشانی سرویس را عوض می‌کند
   ═══════════════════════════════════════════════════════════════════ */
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
/* بدون وابستگی: نسخهٔ ویندوز هیچ node_modules ای ندارد؛ کلاینت RFC 6455 داخلی کافی است */
const MiniWebSocket = require('./relay-ws-mini');

/* دامنهٔ اختصاصی رله (گزارش کلادفلر §۲ — workers.dev در ایران فیلتر است).
   مسیر جایگزین قدیمی فقط با PAYESH_RELAY_URL قابل انتخاب است:
   wss://payesh-relay.0skttfw1vayxk0lghrl.workers.dev */
const DEFAULT_URL = 'wss://relay.payeshschool.ir';
const MAX_CHUNK = 256 * 1024;
const FS_HIGH_WATER = 8 * 1024 * 1024;
const FS_LOW_WATER = 2 * 1024 * 1024;
const PING_MS = 25_000;
const HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'te', 'trailer']);

const b64 = (buf) => Buffer.from(buf).toString('base64');

function loadOrCreateKeyPair(dataDir) {
  const file = path.join(dataDir, 'relay-key.pem');
  let priv = null;
  try { priv = crypto.createPrivateKey(fs.readFileSync(file, 'utf8')); }
  catch (e) {
    const kp = crypto.generateKeyPairSync('ed25519');
    const pem = kp.privateKey.export({ type: 'pkcs8', format: 'pem' });
    try { fs.writeFileSync(file, pem, { mode: 0o600 }); } catch (e2) { /* read-only fs: ephemeral */ }
    priv = kp.privateKey;
  }
  const pubDer = crypto.createPublicKey(priv).export({ type: 'spki', format: 'der' });
  return { privateKey: priv, pubB64: Buffer.from(pubDer).toString('base64') };
}

function sanitizeReqHeaders(headers, ip) {
  const out = {};
  for (const [k0, v] of Object.entries(headers || {})) {
    const k = String(k0).toLowerCase();
    if (HOP.has(k) || k === 'host' || k.startsWith('cf-')) continue;
    if (v === undefined) continue;
    out[k] = Array.isArray(v) ? v.join(', ') : String(v);
  }
  out['x-forwarded-for'] = ip;
  out['x-forwarded-proto'] = 'https';
  return out;
}

function create({ dataDir, ingressHost = '127.0.0.1', ingressPort, schoolId,
                  relayUrl, WebSocketImpl, onState, log } = {}) {
  const port = Number(ingressPort);
  const WS = WebSocketImpl || MiniWebSocket;
  const base = relayUrl || process.env.PAYESH_RELAY_URL || DEFAULT_URL;
  const enabled = () => process.env.PAYESH_RELAY !== '0' && !!schoolId && Number.isFinite(port) && port > 0;
  const id = String(schoolId || '');
  const logger = log || ((lvl, msg, extra) => {
    try { (lvl === 'error' ? console.error : console.log)('[relay] ' + msg, extra ? JSON.stringify(extra) : ''); } catch (e) { /* noop */ }
  });

  let ws = null, started = false, stopping = false, attempts = 0, pingTimer = null;
  let keyPair = null;
  const inflight = new Map(); // id → { req (http), replyId }
  let bufferWarnAt = 0;

  const publicUrl = id ? `${String(base).replace(/^ws/, 'http').replace(/\/+$/, '')}/s/${encodeURIComponent(id)}` : null;

  function report(state, extra) {
    try { onState && onState(Object.assign({ state, school: id, url: publicUrl }, extra || {})); } catch (e) { /* noop */ }
  }

  function safeSend(frame) {
    try { if (ws && ws.readyState === WS.OPEN) { ws.send(JSON.stringify(frame)); return true; } } catch (e) { /* noop */ }
    return false;
  }

  function handleFrame(raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }
    if (!msg || typeof msg !== 'object') return;

    if (msg.t === 'challenge') {
      try {
        const sig = crypto.sign(null, Buffer.from(String(msg.nonce || ''), 'utf8'), keyPair.privateKey);
        safeSend({ t: 'auth', sig: b64(sig) });
      } catch (e) { logger('error', 'sign_failed'); try { ws.close(4003, 'sign_failed'); } catch (e2) { /* noop */ } }
      return;
    }
    if (msg.t === 'ready') {
      attempts = 0;
      logger('info', 'relay_ready');
      report('ready');
      return;
    }
    if (msg.t === 'req') { proxyRequest(msg); return; }
    if (msg.t === 'cancel') {
      const it = inflight.get(Number(msg.id));
      if (it) { try { it.req.destroy(new Error('cancelled')); } catch (e) { /* noop */ } inflight.delete(Number(msg.id)); }
      return;
    }
  }

  function proxyRequest(msg) {
    const rid = Number(msg.id);
    let pathName = String(msg.path || '/');
    if (!/^\/[A-Za-z0-9@:+~&%_=|?/.$-]*$/.test(pathName)) pathName = '/';
    /* on lit votre entrée publique, jamais le port principal */
    const upstreamHeaders = sanitizeReqHeaders(msg.headers, 'relay');
    const body = msg.body_b64 ? Buffer.from(String(msg.body_b64), 'base64') : null;
    if (body) upstreamHeaders['content-length'] = String(body.length);
    const up = http.request({
      host: ingressHost, port, path: pathName, method: String(msg.method || 'GET').slice(0, 16),
      headers: upstreamHeaders, timeout: 60_000,
    }, (res) => {
      const headers = {};
      for (const [k, v] of Object.entries(res.headers)) {
        const key = String(k).toLowerCase();
        if (HOP.has(key)) continue;
        headers[key] = Array.isArray(v) ? v.join(', ') : String(v);
      }
      const entry0 = inflight.get(rid);
      if (entry0) entry0.res = res;
      if (!safeSend({ t: 'head', id: rid, status: res.statusCode || 502, headers })) { res.destroy(); return; }
      res.on('data', (chunk) => {
        try {
          if (ws && ws.bufferedAmount > FS_HIGH_WATER) res.pause();
          safeSend({ t: 'chunk', id: rid, data_b64: b64(chunk) });
        } catch (e) { /* frame dropped: downstream closed */ }
      });
      res.on('end', () => { safeSend({ t: 'end', id: rid }); inflight.delete(rid); });
      res.on('error', () => { safeSend({ t: 'fail', id: rid, error: 'upstream_error' }); inflight.delete(rid); });
    });
    up.on('timeout', () => { up.destroy(new Error('upstream_timeout')); });
    up.on('error', () => { try { safeSend({ t: 'fail', id: rid, error: 'upstream_error' }); } catch (e) { /* noop */ } inflight.delete(rid); });
    inflight.set(rid, { req: up, res: null });
    if (body) up.write(body);
    up.end();
    /* بازآرایی جریان وقتی صف WebSocket از ۸ مگ عبور کرد: بافر را خالی نگه می‌داریم */
    const resumePoll = () => {
      if (ws && ws.bufferedAmount < FS_LOW_WATER) {
        for (const it of inflight.values()) { try { it.res && it.res.resume(); } catch (e) { /* noop */ } }
      }
      if (inflight.size) { const t = setTimeout(resumePoll, 150); t.unref && t.unref(); }
    };
    const t = setTimeout(resumePoll, 150); t.unref && t.unref();
  }

  function connect() {
    if (stopping || !enabled()) return;
    if (ws) { try { ws.removeAllListeners(); ws.terminate(); } catch (e) { /* noop */ } ws = null; }
    if (!keyPair) { try { keyPair = loadOrCreateKeyPair(dataDir); } catch (e) { logger('error', 'keygen_failed', { error: String(e) }); report('key_error'); return; } }
    const pub = encodeURIComponent(keyPair.pubB64);
    const url = `${base.replace(/\/+$/, '')}/connect?school=${encodeURIComponent(id)}&pub=${pub}`;
    logger('info', 'connecting', { school: id });
    ws = new WS(url, { headers: { 'user-agent': 'payesh-school' }, handshakeTimeout: 15_000, maxPayload: 32 * 1024 * 1024 });
    ws.on('open', () => { report('connected'); });
    ws.on('message', (data) => handleFrame(data));
    ws.on('pong', () => { /* alive */ });
    ws.on('close', (code) => {
      clearInterval(pingTimer); pingTimer = null;
      for (const [k, it] of [...inflight]) { try { it.req.destroy(new Error('relay_closed')); } catch (e) { /* noop */ } inflight.delete(k); }
      if (stopping) return;
      if (code === 4001) { logger('error', 'relay_auth_rejected — کلید این سرور با پین رله نمی‌خواند؛ ادعای مدرسه در رله را آزاد کنید'); report('auth_rejected'); return; }
      attempts += 1;
      const wait = Math.min(60_000, 1000 * Math.pow(2, Math.min(attempts, 6))) + Math.floor(Math.random() * 1000);
      logger('info', 'relay_closed_reconnect', { code, in_ms: wait });
      report('reconnecting', { wait_ms: wait });
      const t = setTimeout(connect, wait); t.unref && t.unref();
    });
    ws.on('error', (e) => logger('error', 'relay_ws_error', { error: String((e && e.message) || e) }));
    clearInterval(pingTimer);
    pingTimer = setInterval(() => { try { ws && ws.ping(); } catch (e) { /* noop */ } }, PING_MS);
    pingTimer.unref && pingTimer.unref();
  }

  function start() {
    if (started) return { ok: true, already: true };
    if (!enabled()) return { ok: false, error: process.env.PAYESH_RELAY === '0' ? 'disabled' : 'not_available' };
    started = true;
    stopping = false;
    connect();
    return { ok: true, url: publicUrl };
  }

  function stop() {
    stopping = true;
    started = false;
    clearInterval(pingTimer);
    pingTimer = null;
    for (const [k, it] of [...inflight]) { try { it.req.destroy(new Error('stopping')); } catch (e) { /* noop */ } }
    if (ws) { try { ws.close(1000, 'stop'); } catch (e) { /* noop */ } ws = null; }
    report('stopped');
    return { ok: true };
  }

  function status() {
    return {
      enabled: enabled(),
      state: ws ? (ws.readyState === WS.OPEN ? 'open' : 'connecting') : (stopping ? 'stopped' : 'off'),
      url: publicUrl,
      school: id || null,
      inflight: inflight.size,
    };
  }

  return { start, stop, status, publicUrl: () => publicUrl, __loadOrCreateKeyPair: loadOrCreateKeyPair };
}

module.exports = { create, DEFAULT_URL };
