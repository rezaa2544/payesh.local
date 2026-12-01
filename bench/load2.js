/* میکروبنچ مرحلهٔ ۲: زمان خدمت خالص (C=10) + نقطهٔ زانویی + CPU واقعی همهٔ فرایندهای سلول
   نشست‌ها را از out/sessions.json باز مصرف می‌کند (TTL ۱۵ دقیقه). */
'use strict';
const BASE = 'http://127.0.0.1:8100';
const fs = require('fs');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const pct = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

function serverPids() {
  const out = [];
  for (const d of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const cmd = fs.readFileSync(`/proc/${d}/cmdline`, 'utf8');
      if (cmd.includes('/home/user/sim') && cmd.includes('server/')) out.push(Number(d));
    } catch (e) {}
  }
  return out;
}
function cpuMs() {
  let tot = 0;
  for (const pid of serverPids()) {
    try {
      const st = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(')')[1].trim().split(' ');
      tot += (Number(st[11]) + Number(st[12])) * 10;
    } catch (e) {}
  }
  return tot;
}
function rssMb() {
  let tot = 0;
  for (const pid of serverPids()) {
    try {
      const m = /VmRSS:\s+(\d+) kB/.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'));
      if (m) tot += Number(m[1]) / 1024;
    } catch (e) {}
  }
  return +tot.toFixed(1);
}

async function api(p, { method = 'GET', body, token } = {}) {
  const h = { accept: 'application/json' };
  if (body !== undefined) h['content-type'] = 'application/json';
  if (token) h.authorization = 'Bearer ' + token;
  const s = performance.now();
  const r = await fetch(BASE + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const buf = Buffer.from(await r.arrayBuffer());
  return { ms: performance.now() - s, status: r.status, bytes: buf.length };
}
async function sweep(name, fn, C, secs) {
  const lat = []; let ok = 0, bad = 0, bytes = 0;
  const t0 = Date.now(); const c0 = cpuMs();
  await Promise.all(Array.from({ length: C }, async () => {
    while (Date.now() - t0 < secs * 1000) {
      try { const r = await fn(); lat.push(r.ms); if (r.status === 200) { ok++; bytes = r.bytes; } else bad++; } catch (e) { bad++; }
    }
  }));
  const dt = (Date.now() - t0) / 1000; const c1 = cpuMs();
  const rec = { name, C, secs: +dt.toFixed(1), rps: +(ok / dt).toFixed(1), p50: +pct(lat, .5).toFixed(1), p95: +pct(lat, .95).toFixed(1), p99: +pct(lat, .99).toFixed(1), ok, bad, bytes, cpu_pct: +(((c1 - c0) / 1000) / dt * 100).toFixed(1) };
  console.log(JSON.stringify(rec));
  return rec;
}

(async () => {
  const tokens = JSON.parse(fs.readFileSync('/home/user/sim/out/sessions.json', 'utf8'));
  const tok = (i) => tokens[i % tokens.length];
  const res = [];
  res.push({ idle_rss_mb: rssMb() });
  console.log('idle_rss_mb=' + res[0].idle_rss_mb);
  /* زمان خدمت خالص */
  res.push(await sweep('rev@10', () => api('/api/live/rev', { token: tok(1) }), 10, 8));
  res.push(await sweep('pull@10', () => api('/api/v1/pull?since=0', { token: tok(2) }), 10, 8));
  let n = 0;
  const pushFn = (t) => () => api('/api/sync', { method: 'POST', token: t, body: { ops: [{ collection: 'attendance', op: 'insert', record: { school_id: 1, kind: 'present', at: new Date().toISOString(), note: 'sim2-' + (++n) } }] } });
  res.push(await sweep('push@10', pushFn(tok(3)), 10, 8));
  res.push(await sweep('login@5', () => api('/api/auth/login', { method: 'POST', body: { phone: '09121000001', password: '1000000001', device: { name: 'b', platform: 'sim' } } }), 5, 6));
  /* زانویی */
  res.push(await sweep('rev@200', () => api('/api/live/rev', { token: tok(4) }), 200, 10));
  res.push(await sweep('pull@30', () => api('/api/v1/pull?since=0', { token: tok(5) }), 30, 10));
  res.push(await sweep('push@30', pushFn(tok(6)), 30, 10));
  res.push({ load_rss_mb: rssMb() });
  fs.writeFileSync('/home/user/sim/out/micro2.json', JSON.stringify(res, null, 1));
  console.log('micro2.json written');
  process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
