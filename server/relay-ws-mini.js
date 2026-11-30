'use strict';
/* ═══════════════════════════════════════════════════════════════════
   کلاینت WebSocket بدون وابستگی (RFC 6455) — ردیف ۱۷۲
   ───────────────────────────────────────────────────────────────────
   cf-relay.js تنها کاربر WebSocket در سرور مدرسه است و نصب ویندوز عمداً
   هیچ node_modules ای ندارد؛ «ws» فقط وابستگی توسعه بود و رله در پروداکشن
   با «Cannot find module 'ws'» روشن نمی‌شد (وصل نشدن دائمی users هنگام
   روشن‌بودن/خاموشی سیستم مدرسه). برای اینکه سرور مدرسه هیچ وابستگی جدیدی
   نخواهد، همین پرونده همان رازی را دارد که رله لازم دارد:
     • handshake HTTP/1.1 + Upgrade (وضعیت 101 و Sec-WebSocket-Accept چک می‌شود)
     • فریم‌های متن/باینری، تجمیع فریم‌های قطعه‌قطعه، کد (close)، پینگ/پانگ
     • فریم‌های ارسالی همیشه با ماسک (قانون RFC 6455 برای کلاینت)
     • سقف اندازهٔ پیام (maxPayload) — پیام بزرگ‌تر ⇒ ۱۰۰۹ و بسته‌شدن
     • رویدادهای باز «سطح ws»: open / message(string|Buffer) / close(code, reason) / error / pong
     • bufferedAmount تقریبی (بایت‌های تحویل‌داده‌شده به سوکت و هنوز فلش‌نشده)

   فقط برای کلاینت رله نوشته شده؛ عمومی نیست. اگر پیام فقط متن است، جانسون
   (JSON) مستقیم کار می‌کند. آزمون: tests/relay-ws-mini.js
   ═══════════════════════════════════════════════════════════════════ */
const net = require('net');
const tls = require('tls');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const OP = { CONT: 0x0, TEXT: 0x1, BIN: 0x2, CLOSE: 0x8, PING: 0x9, PONG: 0xA };
const MAX_HANDSHAKE = 16 * 1024;
const DEFAULT_MAX_PAYLOAD = 32 * 1024 * 1024;
const DEFAULT_HS_TIMEOUT = 15_000;

const b64 = (buf) => Buffer.from(buf).toString('base64');

class MiniWebSocket extends EventEmitter {
  constructor(url, opts = {}) {
    super();
    this.CONNECTING = MiniWebSocket.CONNECTING;
    this.OPEN = MiniWebSocket.OPEN;
    this.CLOSING = MiniWebSocket.CLOSING;
    this.CLOSED = MiniWebSocket.CLOSED;
    this.readyState = MiniWebSocket.CONNECTING;
    this.bufferedAmount = 0;

    this._maxPayload = Number.isFinite(opts.maxPayload) && opts.maxPayload > 0 ? opts.maxPayload : DEFAULT_MAX_PAYLOAD;
    this._hsTimeoutMs = Number.isFinite(opts.handshakeTimeout) && opts.handshakeTimeout > 0 ? opts.handshakeTimeout : DEFAULT_HS_TIMEOUT;
    this._buffer = Buffer.alloc(0);
    this._handshakeDone = false;
    this._fragOpcode = null;
    this._fragChunks = [];
    this._fragBytes = 0;
    this._closeFrameSent = false;
    this._closeEmitted = false;
    this._closeCode = null;
    this._closeReason = '';
    this._socket = null;
    this._destroyed = false;
    /* همیشه یک شنوندهٔ پیش‌فرض برای error باشد تا پروسهٔ مدرسه به خاطر یک
       خطای پروتکلی کرش نکند؛ شنونده‌های بیرونی همچنان فراخوانی می‌شوند. */
    this.on('error', () => { /* swallowed; see callers */ });

    let u;
    try { u = new URL(String(url)); } catch (e) {
      this._fail(new Error('bad_url'));
      return;
    }
    const secure = u.protocol === 'wss:';
    if (!secure && u.protocol !== 'ws:') { this._fail(new Error('bad_scheme')); return; }
    const port = u.port ? Number(u.port) : (secure ? 443 : 80);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) { this._fail(new Error('bad_port')); return; }

    const key = b64(crypto.randomBytes(16));
    this._expectedAccept = b64(crypto.createHash('sha1').update(key + WS_GUID).digest());

    const path = (u.pathname || '/') + (u.search || '');
    const headers = Object.assign({
      'host': u.host,
      'upgrade': 'websocket',
      'connection': 'Upgrade',
      'sec-websocket-key': key,
      'sec-websocket-version': '13',
    }, sanitizeHeaders(opts.headers));

    const req = [
      `GET ${path} HTTP/1.1`,
      ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`),
      '',
      '',
    ].join('\r\n');

    this._hsTimer = setTimeout(() => this._fail(new Error('handshake_timeout')), this._hsTimeoutMs);
    if (this._hsTimer.unref) this._hsTimer.unref();

    const onConnect = () => {
      try { this._socket.write(req); } catch (e) { this._fail(new Error('handshake_send_failed')); }
    };
    try {
      const socket = secure
        ? tls.connect({ host: u.hostname, port, servername: u.hostname, ALPNProtocols: ['http/1.1'] }, onConnect)
        : net.connect({ host: u.hostname, port }, onConnect);
      this._socket = socket;
      socket.on('data', (d) => this._onData(d));
      socket.on('error', (e) => this._fail(e));
      socket.on('close', () => this._onSocketClose());
    } catch (e) {
      this._fail(e);
    }
  }

  _endSoon() {
    if (!this._socket) return;
    try { this._socket.end(); } catch (e) { /* noop */ }
    const t = setTimeout(() => { this.terminate(); }, 500);
    if (t.unref) t.unref();
  }

  /* ── دریافت و تجزیه ─────────────────────────────────────────── */
  _onData(d) {
    this._buffer = Buffer.concat([this._buffer, d]);
    if (!this._handshakeDone) {
      const end = this._buffer.indexOf('\r\n\r\n');
      if (end === -1) {
        if (this._buffer.length > MAX_HANDSHAKE) this._fail(new Error('handshake_too_large'));
        return;
      }
      const head = this._buffer.subarray(0, end).toString('latin1');
      this._buffer = this._buffer.subarray(end + 4);
      if (!this._parseHandshake(head)) return;
    }
    this._parseFrames();
  }

  _parseHandshake(head) {
    clearTimeout(this._hsTimer); this._hsTimer = null;
    const lines = head.split('\r\n');
    const statusLine = lines.shift() || '';
    const m = /^HTTP\/1\.[01]\s+(\d{3})/.exec(statusLine);
    const status = m ? Number(m[1]) : 0;
    if (status !== 101) { this._fail(new Error('handshake_status_' + status)); return false; }
    const headers = {};
    for (const line of lines) {
      const i = line.indexOf(':');
      if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
    }
    if (!/upgrade/i.test(headers.connection || '') || !/websocket/i.test(headers.upgrade || '')) {
      this._fail(new Error('handshake_missing_upgrade'));
      return false;
    }
    const accept = String(headers['sec-websocket-accept'] || '');
    if (accept !== this._expectedAccept) { this._fail(new Error('handshake_bad_accept')); return false; }
    this._handshakeDone = true;
    this.readyState = MiniWebSocket.OPEN;
    this.emit('open');
    return true;
  }

  _parseFrames() {
    for (;;) {
      const b = this._buffer;
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0;
      const opcode = b[0] & 0x0f;
      const masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f;
      let off = 2;
      if (len === 126) {
        if (b.length < off + 2) return;
        len = b.readUInt16BE(off); off += 2;
      } else if (len === 127) {
        if (b.length < off + 8) return;
        const hi = b.readUInt32BE(off), lo = b.readUInt32BE(off + 4);
        if (hi > 0x7fffffff) { this._protocolClose(1009, 'payload_too_large'); return; }
        len = lo; off += 8;
      }
      if (len > this._maxPayload) { this._protocolClose(1009, 'payload_too_large'); return; }
      const maskLen = masked ? 4 : 0;
      if (b.length < off + maskLen + len) return;
      let payload = b.subarray(off + maskLen, off + maskLen + len);
      if (masked) {
        const mask = b.subarray(off, off + 4);
        const out = Buffer.allocUnsafe(len);
        for (let i = 0; i < len; i++) out[i] = payload[i] ^ mask[i & 3];
        payload = out;
      } else {
        payload = Buffer.from(payload);
      }
      this._buffer = b.subarray(off + maskLen + len);
      if (!this._handleFrame(fin, opcode, payload)) return;
    }
  }

  _handleFrame(fin, opcode, payload) {
    switch (opcode) {
      case OP.PING:
        this._writeFrame(OP.PONG, payload, true);
        return true;
      case OP.PONG:
        this.emit('pong', payload);
        return true;
      case OP.CLOSE: {
        let code = 1005, reason = '';
        if (payload.length >= 2) { code = payload.readUInt16BE(0); reason = payload.subarray(2).toString('utf8'); }
        this._closeReason = reason;
        if (this._closeCode == null) this._closeCode = code;
        if (!this._closeFrameSent) this._writeFrame(OP.CLOSE, payload.length >= 2 ? payload.subarray(0, 2) : Buffer.alloc(0), true);
        this.readyState = MiniWebSocket.CLOSING;
        this._endSoon();
        return true;
      }
      case OP.TEXT:
      case OP.BIN:
        if (this._fragOpcode != null) { this._protocolClose(1002, 'fragmented_interleave'); return false; }
        if (fin) { this._emitMessage(opcode, payload); return true; }
        this._fragOpcode = opcode; this._fragChunks = [payload]; this._fragBytes = payload.length;
        return true;
      case OP.CONT: {
        if (this._fragOpcode == null) { this._protocolClose(1002, 'unexpected_continuation'); return false; }
        this._fragBytes += payload.length;
        if (this._fragBytes > this._maxPayload) { this._protocolClose(1009, 'payload_too_large'); return false; }
        this._fragChunks.push(payload);
        if (fin) {
          const opcode2 = this._fragOpcode;
          const full = Buffer.concat(this._fragChunks, this._fragBytes);
          this._fragOpcode = null; this._fragChunks = []; this._fragBytes = 0;
          this._emitMessage(opcode2, full);
        }
        return true;
      }
      default:
        this._protocolClose(1002, 'unknown_opcode');
        return false;
    }
  }

  _emitMessage(opcode, payload) {
    if (opcode === OP.TEXT) this.emit('message', payload.toString('utf8'));
    else this.emit('message', payload);
  }

  _protocolClose(code, reason) {
    this._closeCode = this._closeCode == null ? code : this._closeCode;
    try { this._writeFrame(OP.CLOSE, Buffer.from([(code >> 8) & 0xff, code & 0xff]), true); } catch (e) { /* best effort */ }
    this._closeFrameSent = true;
    this._endSoon();
    this.emit('error', new Error(reason));
  }

  /* ── ارسال ───────────────────────────────────────────────────── */
  send(data) {
    if (this.readyState !== MiniWebSocket.OPEN) throw new Error('not_open');
    const payload = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    this._writeFrame(typeof data === 'string' || !Buffer.isBuffer(data) ? OP.TEXT : OP.BIN, payload, true);
    return true;
  }

  ping() {
    if (this.readyState !== MiniWebSocket.OPEN) return false;
    this._writeFrame(OP.PING, Buffer.alloc(0), true);
    return true;
  }

  close(code = 1000, reason = '') {
    if (this.readyState >= MiniWebSocket.CLOSING) return;
    this.readyState = MiniWebSocket.CLOSING;
    this._closeCode = this._closeCode == null ? code : this._closeCode;
    const codeBuf = Buffer.allocUnsafe(2); codeBuf.writeUInt16BE(code & 0xffff, 0);
    const reasonBuf = Buffer.from(String(reason || ''), 'utf8').subarray(0, 123);
    this._writeFrame(OP.CLOSE, Buffer.concat([codeBuf, reasonBuf]), true);
    this._closeFrameSent = true;
    this._endSoon();
    const t = setTimeout(() => { if (this.readyState !== MiniWebSocket.CLOSED) this.terminate(); }, 5_000);
    if (t.unref) t.unref();
  }

  terminate() {
    if (this._destroyed) return;
    this._destroyed = true;
    this.readyState = MiniWebSocket.CLOSED;
    if (this._socket) { try { this._socket.destroy(); } catch (e) { /* noop */ } }
    this._emitCloseOnce(this._closeCode == null ? 1006 : this._closeCode, '');
  }

  _writeFrame(opcode, payload, mask) {
    if (!this._socket || this._socket.destroyed) return;
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.allocUnsafe(2); header[1] = len;
    } else if (len < 65536) {
      header = Buffer.allocUnsafe(4); header[1] = 126; header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.allocUnsafe(10); header[1] = 127; header.writeUInt32BE(0, 2); header.writeUInt32BE(len >>> 0, 6);
    }
    header[0] = 0x80 | opcode; /* همهٔ فریم‌های ما تک‌فریمی‌اند؛ FIN همیشه ۱ */
    let body;
    if (mask) {
      header[1] |= 0x80;
      const maskKey = crypto.randomBytes(4);
      body = Buffer.allocUnsafe(4 + len);
      maskKey.copy(body, 0);
      for (let i = 0; i < len; i++) body[4 + i] = payload[i] ^ maskKey[i & 3];
    } else {
      body = payload;
    }
    const frame = Buffer.concat([header, body]);
    this.bufferedAmount += frame.length;
    try {
      this._socket.write(frame, () => { this.bufferedAmount = Math.max(0, this.bufferedAmount - frame.length); });
    } catch (e) {
      this.bufferedAmount = Math.max(0, this.bufferedAmount - frame.length);
    }
  }

  /* ── پایان اتصال ─────────────────────────────────────────────── */
  _fail(err) {
    clearTimeout(this._hsTimer); this._hsTimer = null;
    if (!this._destroyed || this.readyState !== MiniWebSocket.CLOSED) {
      try { this.emit('error', err instanceof Error ? err : new Error(String(err))); } catch (e) { /* listener crash */ }
    }
    if (this._socket) { try { this._socket.destroy(); } catch (e) { /* noop */ } this._socket = null; }
    this.terminate();
  }

  _onSocketClose() {
    this._socket = null;
    this._destroyed = true;
    const code = this._closeCode == null ? 1006 : this._closeCode;
    this.readyState = MiniWebSocket.CLOSED;
    this._emitCloseOnce(code, this._closeReason || '');
  }

  _emitCloseOnce(code, reason) {
    if (this._closeEmitted) return;
    this._closeEmitted = true;
    this.emit('close', code, reason);
  }

  removeAllListeners(...args) { return super.removeAllListeners(...args); }
}

/* هدرها یکدست و بدون injection (CR/LF ممنوع) */
function sanitizeHeaders(h) {
  const out = {};
  for (const [k0, v0] of Object.entries(h || {})) {
    const k = String(k0).toLowerCase().trim();
    const v = String(v0 == null ? '' : v0);
    if (!/^[a-z0-9-]{1,64}$/.test(k)) continue;
    if (/[\r\n]/.test(v)) continue;
    out[k] = v.slice(0, 1024);
  }
  return out;
}

MiniWebSocket.CONNECTING = 0;
MiniWebSocket.OPEN = 1;
MiniWebSocket.CLOSING = 2;
MiniWebSocket.CLOSED = 3;

module.exports = MiniWebSocket;
