#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════
   آزمون کلاینت WebSocket داخلی (RFC 6455) + جریان کامل رله — ردیف ۲۲۱
   ───────────────────────────────────────────────────────────────────
   زمینه: رلهٔ Cloudflare روی سیستم مدرسه با «Cannot find module 'ws'»
   روشن نمی‌شد؛ نسخهٔ نصب‌شده هیچ node_modules ای ندارد. این آزمون‌ها ثابت
   می‌کنند کلاینت داخلی (بدون وابستگی) همان سیم‌پروتکل رله را درست می‌زند.
   همه محلی و بدون شبکه هستند: رلهٔ دروغین روی 127.0.0.1 + بالادستی واقعی.

   RW-01  handshake موفق (101 + Accept درست) ⇒ open و پیام کامل می‌رسد
   RW-02  پیام قطعه‌قطعه (TEXT بدون FIN + CONT با FIN) کامل تجمیع می‌شود
   RW-03  پینگ سرور ⇒ پانگ کلاینت با همان بدنه
   RW-04  close رله با کد 4001 ⇒ رویداد close دقیقاً با 4001 (بدون تلاش بی‌پایان)
   RW-05  پیام بزرگ‌تر از maxPayload ⇒ close 1009
   RW-06  پاسخ غیر از 101 ⇒ error و close 1006 (منطق تلاش مجدد رله سالم)
   RW-07  جریان کامل: challenge ⇒ امضای ed25519 معتبر ⇒ ready ⇒ req ⇒
          head(200) + chunk(«hello-school») + end + فراخوانی واقعی بالادستی
   RW-08  close از سمت کلاینت ⇒ فریم MASK=1 و کد 4000 روی سیم

   خروج: 0 موفق / 1 ناموفق
   ═══════════════════════════════════════════════════════════════════ */
'use strict';
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const MiniWebSocket = require('../server/relay-ws-mini');
const cfRelay = require('../server/cf-relay');

let passed = 0, failed = 0;
const ok = (name, cond, extra) => {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/* ——— فریم‌های سمت آزمون (پیاده‌سازی مستقل از کد محصول) ——— */
function serverFrame(opcode, payload, fin = true) {
  payload = payload || Buffer.alloc(0);
  let header;
  const len = payload.length;
  if (len < 126) { header = Buffer.alloc(2); header[1] = len; }
  else if (len < 65536) { header = Buffer.alloc(4); header[1] = 126; header.writeUInt16BE(len, 2); }
  else { header = Buffer.alloc(10); header[1] = 127; header.writeUInt32BE(0, 2); header.writeUInt32BE(len >>> 0, 6); }
  header[0] = (fin ? 0x80 : 0x00) | opcode;
  return Buffer.concat([header, payload]);
}

function parseClientFrames(state, buf, onFrame) {
  state.buf = Buffer.concat([state.buf, buf]);
  for (;;) {
    const b = state.buf;
    if (b.length < 2) return;
    const fin = (b[0] & 0x80) !== 0;
    const opcode = b[0] & 0x0f;
    const masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f, off = 2;
    if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (b.length < 10) return; len = b.readUInt32BE(6); off = 10; }
    const need = off + (masked ? 4 : 0) + len;
    if (b.length < need) return;
    let payload = b.subarray(off + (masked ? 4 : 0), need);
    if (masked) {
      const mask = b.subarray(off, off + 4);
      const out = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) out[i] = payload[i] ^ mask[i & 3];
      payload = out;
    }
    state.buf = b.subarray(need);
    onFrame(fin, opcode, payload, masked);
  }
}

/* رلهٔ دروغین. handler(ctx, frame) برای هر فریم کلاینت؛ onConnect(ctx) بعد از 101. */
async function startMockRelay(handler, onConnect) {
  const server = http.createServer((req, res) => { res.writeHead(404); res.end(); });
  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key) { socket.destroy(); return; }
    const url = new URL(req.url, 'http://127.0.0.1');
    const accept = crypto.createHash('sha1')
      .update(String(key) + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
    const state = { buf: Buffer.alloc(0) };
    const nonce = crypto.randomBytes(32).toString('base64');
    const ctx = {
      socket, req, nonce,
      query: Object.fromEntries(url.searchParams.entries()),
      sendText: (obj) => socket.write(serverFrame(0x1, Buffer.from(JSON.stringify(obj), 'utf8'))),
      sendRaw: (buf) => socket.write(buf),
      sendClose: (code, reason) => {
        const r = Buffer.from(reason || '', 'utf8').subarray(0, 123);
        const p = Buffer.allocUnsafe(2 + r.length);
        p.writeUInt16BE(code & 0xffff, 0);
        if (r.length) r.copy(p, 2);
        socket.write(serverFrame(0x8, p), () => socket.end());
      },
      sendPing: (payload) => socket.write(serverFrame(0x9, payload || Buffer.alloc(0))),
      challenge: () => ctx.sendText({ t: 'challenge', nonce }),
      verifyAuth: (sigB64) => {
        try {
          const pub = Buffer.from(String(ctx.query.pub || ''), 'base64');
          const keyObj = crypto.createPublicKey({ key: pub, format: 'der', type: 'spki' });
          return crypto.verify(null, Buffer.from(String(nonce), 'utf8'), keyObj, Buffer.from(String(sigB64 || ''), 'base64'));
        } catch (e) { return false; }
      },
    };
    socket.on('data', (d) => parseClientFrames(state, d, (fin, opcode, payload, masked) => handler(ctx, { fin, opcode, payload, masked })));
    socket.on('error', () => {});
    if (onConnect) { try { onConnect(ctx); } catch (e) { /* آزمون شکست می‌خورد */ } }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })));
}

async function startUpstream() {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push({ method: req.method, url: req.url, headers: req.headers });
    res.writeHead(200, { 'content-type': 'text/plain', 'x-upstream-test': 'yes' });
    res.end('hello-school');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, seen })));
}

const withTimeout = (p, ms, label) => Promise.race([
  p,
  new Promise((_, rej) => setTimeout(() => rej(new Error('timeout:' + label)), ms)),
]);

async function main() {
  /* RW-01: handshake موفق + پیام کامل
     RW-02: پیام قطعه‌قطعه
     RW-03: پینگ ⇒ پانگ */
  {
    const unmasked = [];
    const noFin = [];
    let pinged = null;
    const mock = await startMockRelay((ctx, frame) => {
      if (!frame.masked) unmasked.push(frame.opcode);
      if (!frame.fin) noFin.push(frame.opcode);
      if (frame.opcode === 0xA) pinged = frame.payload.toString('utf8');
      if (frame.opcode === 0x8) ctx.sendClose(1000, 'bye');
    }, (ctx) => {
      // پیام کامل
      ctx.sendText({ t: 'ready' });
      // پیام قطعه‌قطعه: TEXT (FIN=0) + CONT (FIN=1)
      const full = Buffer.from(JSON.stringify({ t: 'challenge', nonce: 'xyz' }), 'utf8');
      const cut = 6;
      ctx.sendRaw(serverFrame(0x1, full.subarray(0, cut), false));
      ctx.sendRaw(serverFrame(0x0, full.subarray(cut), true));
      ctx.sendPing(Buffer.from('hb-1'));
    });
    const ws = new MiniWebSocket('ws://127.0.0.1:' + mock.port + '/connect?school=demo&pub=aGk=', {});
    const messages = [];
    ws.on('message', (d) => messages.push(String(d)));
    await withTimeout(new Promise((res2, rej) => { ws.on('open', res2); ws.on('error', rej); }), 3000, 'open');
    ok('RW-01 handshake موفق ⇒ open', true);
    await withTimeout((async () => { while (messages.length < 2) await sleep(15); })(), 3000, 'two-messages');
    ok('RW-01b پیام کامل دریافت شد', messages.some(m => m.includes('"ready"')), JSON.stringify(messages));
    ok('RW-02 پیام قطعه‌قطعه کامل تجمیع شد', messages.some(m => m.includes('"challenge"') && m.includes('xyz')), JSON.stringify(messages));
    await withTimeout((async () => { while (pinged == null) await sleep(15); })(), 3000, 'pong');
    ok('RW-03 پینگ سرور ⇒ پانگ کلاینت با همان بدنه', pinged === 'hb-1', 'pong=' + pinged);
    ok('RW-08a هیچ فریم کلاینت بدون ماسک نیست', unmasked.length === 0, JSON.stringify(unmasked));
    ok('RW-08c همهٔ فریم‌های کلاینت FIN=1 دارند', noFin.length === 0, JSON.stringify(noFin));
    // RW-08: close از سمت کلاینت روی سیم
    const closed = new Promise((res2) => ws.on('close', res2));
    ws.close(4000, 'client-bye');
    const code = await withTimeout(closed, 3000, 'close');
    await sleep(30);
    ok('RW-08b close کلاینت با کد 4000 (بازتاب از رله)', code === 4000, 'code=' + code);
    mock.server.close();
  }

  /* RW-04: close رله با 4001 ⇒ close 4001 */
  {
    const mock = await startMockRelay((ctx) => { /* فقط close */ }, (ctx) => ctx.sendClose(4001, 'bad_auth'));
    const ws = new MiniWebSocket('ws://127.0.0.1:' + mock.port + '/connect?school=demo&pub=aGk=', {});
    const code = await withTimeout(new Promise((res2) => ws.on('close', res2)), 3000, 'close-4001');
    ok('RW-04 close رله با 4001 عیناً می‌رسد', code === 4001, 'code=' + code);
    mock.server.close();
  }

  /* RW-05: پیام بزرگ‌تر از maxPayload ⇒ close 1009 */
  {
    const mock = await startMockRelay((ctx, frame) => { if (frame.opcode === 0x8) ctx.sendClose(1009, 'too_big'); }, (ctx) => ctx.sendText({ t: 'x'.repeat(64) }));
    const ws = new MiniWebSocket('ws://127.0.0.1:' + mock.port + '/connect?school=demo&pub=aGk=', { maxPayload: 8 });
    const code = await withTimeout(new Promise((res2) => ws.on('close', res2)), 3000, 'close-1009');
    ok('RW-05 بیش از سقف پیام ⇒ close 1009', code === 1009, 'code=' + code);
    mock.server.close();
  }

  /* RW-06: پاسخ غیر از 101 ⇒ error و close 1006 */
  {
    const plain = http.createServer((req, res) => { res.writeHead(403); res.end(); });
    await new Promise((res2) => plain.listen(0, '127.0.0.1', res2));
    const port = plain.address().port;
    const ws = new MiniWebSocket('ws://127.0.0.1:' + port + '/connect?school=demo&pub=aGk=', {});
    const got = await withTimeout(new Promise((resolve) => {
      let err = null;
      ws.on('error', (e) => { err = e; });
      ws.on('close', (code) => resolve({ err, code }));
    }), 3000, 'close-1006');
    ok('RW-06 handshake نشد ⇒ error و close 1006', !!got.err && got.code === 1006,
      'err=' + (got.err && got.err.message) + ' code=' + got.code);
    plain.close();
  }

  /* RW-07: جریان کامل رله (challenge ⇒ auth ⇒ ready ⇒ req ⇒ head/chunk/end) */
  {
    const upstream = await startUpstream();
    const seen = { authOk: null, head: null, headHeaders: null, chunks: [], end: false, fail: null, reqMasked: true, reqFin: true };
    const mock = await startMockRelay((ctx, frame) => {
      if (!frame.masked) seen.reqMasked = false;
      if (!frame.fin) seen.reqFin = false;
      if (frame.opcode === 0x8) { ctx.sendClose(1000, 'done'); return; }
      if (frame.opcode !== 0x1) return;
      const msg = JSON.parse(frame.payload.toString('utf8'));
      if (msg.t === 'auth') {
        seen.authOk = ctx.verifyAuth(msg.sig);
        ctx.sendText({ t: 'ready' });
        setImmediate(() => ctx.sendText({
          t: 'req', id: 777, method: 'GET', path: '/api/ping?x=1',
          headers: { accept: 'application/json', 'x-custom': 'abc' }, body_b64: null,
        }));
      } else if (msg.t === 'head') {
        seen.head = Number(msg.status);
        seen.headHeaders = msg.headers || {};
      } else if (msg.t === 'chunk') {
        seen.chunks.push(Buffer.from(String(msg.data_b64 || ''), 'base64').toString('utf8'));
      } else if (msg.t === 'end') {
        seen.end = true;
      } else if (msg.t === 'fail') {
        seen.fail = msg.error || 'fail';
      }
    }, (ctx) => ctx.challenge());
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'payesh-relay-test-'));
    const relay = cfRelay.create({
      dataDir: tmp,
      ingressHost: '127.0.0.1',
      ingressPort: upstream.port,
      schoolId: 'selftest1a2b',
      relayUrl: 'ws://127.0.0.1:' + mock.port,
      onState: () => {},
      log: () => {},
    });
    relay.start();
    const deadline = Date.now() + 6000;
    while (Date.now() < deadline && !seen.end && !seen.fail) await sleep(25);
    relay.stop();
    upstream.server.close();
    mock.server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    ok('RW-07a امضای challenge سرور مدرسه معتبر است', seen.authOk === true);
    ok('RW-07b بالادستی واقعی صدا خورد و پاسخ پروکسی شد',
      seen.head === 200 && seen.chunks.join('') === 'hello-school' && seen.end === true && !seen.fail,
      JSON.stringify(seen));
    const hit = upstream.seen[0];
    ok('RW-07c مسیر و هدرها (x-forwarded-proto=https, x-custom) به بالادستی رسید',
      !!hit && hit.url === '/api/ping?x=1' && hit.headers['x-forwarded-proto'] === 'https' && hit.headers['x-custom'] === 'abc',
      hit ? JSON.stringify({ url: hit.url, proto: hit.headers['x-forwarded-proto'] }) : 'no-hit');
    ok('RW-07d فریم‌های cf-relay همه ماسک دارند', seen.reqMasked === true);
    ok('RW-07e فریم‌های cf-relay همه FIN=1 دارند', seen.reqFin !== false);
  }

  console.log('\nRELAY-WS-MINI  ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error('RELAY-WS-MINI FATAL: ' + String((e && e.stack) || e));
  process.exit(1);
});
