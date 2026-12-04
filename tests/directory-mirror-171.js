#!/usr/bin/env node
'use strict';
/* ردیف ۱۷۱ — آینهٔ گیت‌هاب فهرست خالیِ منبع اول را برنمی‌دارد وقتی منبع بعدی پر است.
   (باگ واقعی روی گوشی کاربر: دامنه placeholder خالی می‌داد، صندوقچه فهرست تازه و پر
   داشت، ولی آینه برای همیشه خالی می‌ماند و گوشیِ پشت VPN هیچ سروری پیدا نمی‌کرد.) */
const path = require('path');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  const { pickMirrorDoc, normalizeMirrorDoc, readMirrorSources } = await import(pathToFileURL(path.join(ROOT, 'tools/directory-mirror.mjs')).href);
  const row = { instance: 'srv-1', school: 'مدرسه', lan: ['http://192.168.1.10:8080'], public_url: 'https://x.trycloudflare.com', public_urls: ['https://x.trycloudflare.com'], at: '2026-11-29T00:00:00.000Z' };
  const empty = { v: 1, kind: 'payesh-school-servers', at: '2026-11-27T00:00:00.000Z', servers: [] };
  const full = { v: 1, kind: 'payesh-school-servers', at: '2026-11-29T00:00:00.000Z', servers: [row] };

  const t = (id, fn) => { try { fn(); passed++; console.log(`PASS  ${id}`); } catch (e) { failed++; console.log(`FAIL  ${id}  ${e.message}`); } };
  t('DM-01 empty-first ⇒ full wins', () => {
    const d = pickMirrorDoc([empty, full]);
    assert(d && d.servers.length === 1 && d.servers[0].instance === 'srv-1', 'empty hid the full list');
  });
  t('DM-02 all empty ⇒ first valid empty', () => {
    const d = pickMirrorDoc([empty, { ...empty, at: '2026-11-26T00:00:00.000Z' }]);
    assert(d && d.servers.length === 0, 'expected empty answer');
  });
  t('DM-03 invalid docs skipped', () => {
    assert(pickMirrorDoc([null, { kind: 'nope' }, 'x']) === null, 'invalid accepted');
    assert(normalizeMirrorDoc({ kind: 'payesh-school-servers', servers: [{ instance: 1 }] }).servers.length === 0, 'bad row kept');
  });
  t('DM-04 workflow uses the picker (no first-hit break)', () => {
    const fs = require('fs');
    const yml = fs.readFileSync(path.join(ROOT, '.github/agent-workflow-reference/directory-mirror.yml'), 'utf8');
    assert(yml.includes('tools/directory-mirror.mjs'), 'workflow does not call the picker');
  });
  t('DM-05 CLI exits 1 when nothing reachable', () => {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/directory-mirror.mjs'), 'http://127.0.0.1:1/none'], { encoding: 'utf8', timeout: 90000 });
    assert(r.status === 1, 'exit=' + r.status);
  });

  t('DM-06 mirror is never used as its own authoritative source', () => {
    const fs = require('fs');
    const yml = fs.readFileSync(path.join(ROOT, '.github/agent-workflow-reference/directory-mirror.yml'), 'utf8');
    const line = yml.split('\n').find(s => /^\s*urls="https:/.test(s));
    assert(line && line.includes('s3.ir-central1.arvanstorage.ir'), 'bucket source missing');
    assert(!line.includes('https://payeshschool.ir/payesh/pub/school-servers.json'), 'mirror alias is a source');
    assert(!line.includes('https://app.payeshschool.ir/payesh/pub/school-servers.json'), 'SPA fallback is a source');
  });
  try {
    const self = 'https://raw.githubusercontent.com/rezaa2544/payesh.local/directory/school-servers.json';
    const seen = [];
    const fake = async (url) => {
      seen.push(url);
      if (url === 'https://central.example/path') return {ok: true, url: self, json: async () => full};
      if (url === 'https://storage.example/path') return {ok: true, url, json: async () => ({...full, at:'2026-12-01T00:00:00Z'})};
      throw new Error('unexpected request');
    };
    const docs = await readMirrorSources([self, 'https://central.example/path', 'https://storage.example/path'], fake);
    assert(seen.length === 2 && !seen.includes(self), 'must not request mirror itself');
    assert(docs.length === 1 && docs[0].at === '2026-12-01T00:00:00Z', 'redirect to mirror hid fresh authoritative source');
    passed++; console.log('PASS  DM-07 reject direct and redirected self mirror');
  } catch (e) { failed++; console.log('FAIL  DM-07  ' + e.message); }
  console.log(`# passed=${passed} failures=${failed}`);
  if (failed) process.exit(1);
  console.log('DIRECTORY-MIRROR-171-OK');
})();
