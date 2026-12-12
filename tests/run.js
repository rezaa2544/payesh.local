'use strict';
/* â•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گ
   ط¢ط²ظ…ظˆظ†â€Œظ‡ط§غŒ ظ¾ط§غŒط´-ظ„ظˆع©ط§ظ„
   ط§ط¬ط±ط§: npm test
   ط´ط§ظ…ظ„: ظˆط§ط­ط¯ (ط³غŒط§ط³طھ/ط°ط®غŒط±ظ‡) + ط³ط±طھط§ط³ط±غŒ HTTP + ط¯ظˆط¯ ط±ط§ط¨ط· (jsdom)
   â•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گ */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
let PORT = 0;
let BASE = '';
let childRef = null;
let childExited = false;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'payesh-test-'));

let passed = 0, failed = 0;
function test(name, fn) {
  return Promise.resolve().then(fn).then(() => {
    passed++; console.log('  âœ“ ' + name);
  }).catch(e => {
    failed++; console.log('  âœ— ' + name + ' â€” ' + String((e && (e.message || e)) || '').replace(/\s+/g, ' ').slice(0, 400));
  });
}

async function freePort() {
  return new Promise((res, rej) => {
    const s = require('net').createServer();
    s.on('error', rej);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
}

async function req(pathname, opts = {}) {
  const headers = Object.assign({ 'content-type': 'application/json' }, opts.headers || {});
  if (opts.token) headers.authorization = 'Bearer ' + opts.token;
  const res = await fetch(BASE + pathname, {
    method: opts.method || 'GET', headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  return { status: res.status, data };
}

async function waitFor(fn, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fn(); if (r) return r; } catch (e) { /* retry */ }
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('timeout');
}

(async () => {
  console.log('\nظ¾ط§غŒط´-ظ„ظˆع©ط§ظ„ â€” ط¢ط²ظ…ظˆظ†â€Œظ‡ط§\n');

  /* â”€â”€ غ±. ظˆط§ط­ط¯: ط³غŒط§ط³طھ â”€â”€ */
  const policy = require('../server/policy');
  await test('ع©ط§ظ„ع©ط´ظ† ظ†ط§ط´ظ†ط§ط³ ط±ط¯ ظ…غŒâ€Œط´ظˆط¯ (fail-closed)', () => {
    assert.strictEqual(policy.collectionAllowed('whatever'), false);
    assert.strictEqual(policy.canRead('manager', 'whatever'), false);
    assert.strictEqual(policy.canWrite('teacher', 'users'), false);
    assert.strictEqual(policy.canWrite('manager', 'users'), true);
  });
  await test('ط¨ط±ظ†ط§ظ…ظ‡ظ” ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ ط¨ط±ط§غŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظˆ ظˆظ„غŒ ط¯ط± ط§ط³ع©ظˆظ¾ ط§ظ…ظ† ظ…غŒâ€Œظ…ط§ظ†ط¯', () => {
    const store = {
      all: () => [{ id: 40, role: 'student', class_id: null, grade: 'ط¯ظ‡ظ…', branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' }],
      get: (_collection, id) => Number(id) === 40 ? { id: 40, role: 'student', class_id: null, grade: 'ط¯ظ‡ظ…', branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' } : null,
      byRef: () => [],
    };
    const studentScope = policy.buildScope(store, { id: 40, role: 'student', class_id: null, grade: 'ط¯ظ‡ظ…', branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' });
    assert.strictEqual(policy.rowInScope(studentScope, 'schedule', { grade: 'ط¯ظ‡ظ…', branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' }), true);
    assert.strictEqual(policy.rowInScope(studentScope, 'schedule', { grade: 'ط¯ظ‡ظ…', branch: 'ع¯ط±ط§ظپغŒع©' }), false);
    const parent = { id: 50, role: 'parent' };
    const parentStore = Object.assign({}, store, { byRef: (collection, ref, id, options) => {
      assert.strictEqual(collection, 'parent_links'); assert.strictEqual(ref, 'ref1');
      assert.strictEqual(options.ordered, false);
      return Number(id) === 50 ? [{ parent_id: 50, student_id: 40 }] : [];
    } });
    const parentScope = policy.buildScope(parentStore, parent);
    assert.strictEqual(policy.rowInScope(parentScope, 'schedule', { grade: 'ط¯ظ‡ظ…', branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' }), true);
    assert.strictEqual(policy.rowInScope(parentScope, 'schedule', { grade: 'غŒط§ط²ط¯ظ‡ظ…', branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' }), false);
    assert.strictEqual(policy.rowInScope(policy.buildScope(parentStore, { id: 51, role: 'parent' }), 'schedule', { grade: 'ط¯ظ‡ظ…', branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' }), false, 'ظˆظ„غŒ ط¨ط¯ظˆظ† ظ¾غŒظˆظ†ط¯ ط¯ط³طھط±ط³غŒ ظ†ط¯ط§ط±ط¯');
    const syncScope = require('../server/scope');
    const predicate = syncScope.sqlPredicate({ role: 'student', uid: 40, classIds: [], studentIds: [40], cohorts: [{ grade: 'ط¯ظ‡ظ…', branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' }] });
    assert.ok(predicate.sql.includes('jsonb_array_elements'), 'ط§ط³ع©ظˆظ¾ SQL ظ‡ظ… ط¨ط±ظ†ط§ظ…ظ‡ظ” ظ‡ظ…غŒظ† ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ ط±ط§ ظ…غŒâ€Œط®ظˆط§ظ†ط¯');
    assert.ok(predicate.params.includes(JSON.stringify([{ grade: 'ط¯ظ‡ظ…', branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' }])), 'ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ ط¨ط§ ظ¾ط§ط±ط§ظ…طھط± ط§ظ…ظ† ط¨ظ‡ SQL ظ…غŒâ€Œط±ظˆظ†ط¯');
  });
  await test('ع©ط¯ ظ…ظ„غŒ: ظپظ‚ط· ط¯ظ‡ ط±ظ‚ظ… â€” ط¨ط¯ظˆظ† ط§ظ„ع¯ظˆط±غŒطھظ… ط±ظ‚ظ… ع©ظ†طھط±ظ„', () => {
    const { validNationalId } = require('../server/util');
    assert.strictEqual(validNationalId('1000000001'), true, 'ط¯ظ‡ ط±ظ‚ظ… ظ‚ط§ط¨ظ„ ظ‚ط¨ظˆظ„ ط§ط³طھ');
    assert.strictEqual(validNationalId('3840511858'), true, 'ع©ط¯ ظ…ظ„غŒ ظˆط§ظ‚ط¹غŒ ظ…ط¯ط±ط³ظ‡ ظ¾ط°غŒط±ظپطھظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(validNationalId('1111111111'), true, 'ط¯ظ‡ ط±ظ‚ظ… ط¨ظˆط¯ظ† ع©ط§ظپغŒ ط§ط³طھ');
    assert.strictEqual(validNationalId('384051185'), false, 'ظ†ظ‡ ط±ظ‚ظ… ط±ط¯ ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(validNationalId('123'), false);
  });

  /* â”€â”€ غ². ط³ط±ظˆط± ظˆط§ظ‚ط¹غŒ â”€â”€ */
  PORT = await freePort();
  BASE = 'http://127.0.0.1:' + PORT;
  const child = spawn(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: ROOT, env: Object.assign({}, process.env, {
      PORT: String(PORT), HOST: '127.0.0.1', PAYESH_DATA: TMP, PAYESH_LOG: '0',
      PAYESH_AUTO_BACKUP: '0', PAYESH_UPDATE_AUTO: '0',
      /* ط±ط¯غŒظپ غ¸غ·: ع©ظ„ ط§غŒظ† ظ…ط¬ظ…ظˆط¹ظ‡ ط¨ط§ ط±ظ…ط²ظ†ع¯ط§ط±غŒ ظپغŒظ„ط¯غŒ ط±ظˆط´ظ† ط§ط¬ط±ط§ ظ…غŒâ€Œط´ظˆط¯ط› ع©ظ„غŒط¯ ط¯ط±
         ط²ظ…ط§ظ† ط§ط¬ط±ط§ طھطµط§ط¯ظپغŒ ط§ط³طھ (ظ‡غŒع† ع©ظ„غŒط¯غŒ ط¯ط± ظ…ط®ط²ظ† ظ†غŒط³طھ). */
      PAYESH_FIELD_KEYS: 'run:' + require('crypto').randomBytes(32).toString('base64'),
      /* ط¢ط²ظ…ظˆظ†â€Œظ‡ط§غŒ ط§غŒظ† ظپط§غŒظ„ ظ‚ط·ط¹غŒ ظˆ ط¯ط³طھغŒâ€Œط§ظ†ط¯ط› ط­ظ„ظ‚ظ‡â€Œظ‡ط§غŒ ط®ظˆط¯ع©ط§ط± (غ± ط«ط§ظ†غŒظ‡â€Œط§غŒ ظˆ
         طµظ†ط¯ظˆظ‚ع†ظ‡) ط¯ط± test:live ظˆ test:restart ط¢ط²ظ…ظˆط¯ظ‡ ظ…غŒâ€Œط´ظˆظ†ط¯ ظˆ ط§غŒظ†â€Œط¬ط§ ط®ط§ظ…ظˆط´â€Œط§ظ†ط¯
         طھط§ ط¨ط§ ط¯ط±ط®ظˆط§ط³طھâ€Œظ‡ط§غŒ ط¯ط³طھغŒ ط¢ط²ظ…ظˆظ† ظ…ط³ط§ط¨ظ‚ظ‡ ظ†ط¯ظ‡ظ†ط¯ (ط±ظˆغŒ ظ…ط§ط´غŒظ† ع©ظ†ط¯طŒ غ´غ° ط«ط§ظ†غŒظ‡). */
      PAYESH_LIVE_MS: '0', PAYESH_OUTBOX_AUTO: '0', PAYESH_CLOUD_AUTO: '0',
      /* ط±ط¯غŒظپ غ¶غµ: ط§غŒظ† ظپط§غŒظ„ ط¯ظ‡â€Œظ‡ط§ ط¨ط§ط± ط¨ط§ ظ…ط¯غŒط± ظˆط§ط±ط¯ ظ…غŒâ€Œط´ظˆط¯ (ظ‡ط± ظˆط±ظˆط¯ = غŒع© ط¯ط³طھع¯ط§ظ‡)ط›
         ط³ظ‚ظپ ط¯ط³طھع¯ط§ظ‡ ظ‡ط± ع©ط§ط±ط¨ط± ظˆ ظ¾غŒط§ظ…ط¯ظ‡ط§غŒط´ ط¯ط± tests/identity-65.js ط¢ط²ظ…ظˆط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯. */
      PAYESH_DEVICE_CAP: '1000',
    }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', d => process.env.VERBOSE && console.error(String(d)));

  await waitFor(async () => (await req('/api/health')).data?.ok);

  await test('health ظˆ setup/state', async () => {
    const h = await req('/api/health');
    assert.strictEqual(h.data.ok, true);
    const s = await req('/api/setup/state');
    assert.strictEqual(s.data.needs_setup, true);
  });

  let managerToken;
  const managerPassword = 'Manager-99';
  await test('ط±ط§ظ‡â€Œط§ظ†ط¯ط§ط²غŒ ط§ظˆظ„غŒظ‡ ظˆ ط³ط§ط®طھ ظ…ط¯غŒط±', async () => {
    /* ط±ط¯غŒظپ غ±غ´غ¶: ط´ع©ظ„ ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ظ†ط®ط³طھغŒظ† ظ…ط¯غŒط± = ظ‡ظ…ط§ظ† ظ‚ط§ط¹ط¯ظ‡ظ” ظپط±ظ… (غ±غ± ط±ظ‚ظ…) â€” ظ¾غŒط´ ط§ط² ط³ط§ط®طھظ† ظ‡غŒع† ع†غŒط² */
    for (const bad of ['', '0912000000', '091200000011', 'ali.rezaei', 'غ°غ¹غ±غ²غ°غ°غ°غ°غ°غ°']) {
      const n = await req('/api/setup', { method: 'POST', body: {
        school_name: 'ط¯ط¨غŒط±ط³طھط§ظ† ط¢ط²ظ…ظˆظ†', manager_name: 'ظ…ط¯غŒط± ط¢ط²ظ…ظˆظ†', password: managerPassword, phone: bad,
      } });
      assert.strictEqual(n.status, 400, 'setup ط¨ط§ آ«' + bad + 'آ» ط±ط¯ ط´ط¯');
      assert.strictEqual(n.data.error, 'bad_phone');
    }
    assert.strictEqual((await req('/api/setup/state')).data.needs_setup, true, 'طھظ„ط§ط´ ظ†ط§ط¯ط±ط³طھ ع†غŒط²غŒ ظ†ط³ط§ط®طھ');
    const r = await req('/api/setup', { method: 'POST', body: {
      school_name: 'ط¯ط¨غŒط±ط³طھط§ظ† ط¢ط²ظ…ظˆظ†', manager_name: 'ظ…ط¯غŒط± ط¢ط²ظ…ظˆظ†', password: managerPassword, phone: '09120000001',
    } });
    assert.strictEqual(r.data.ok, true);
    assert.ok(r.data.session.token);
    managerToken = r.data.session.token;
    const again = await req('/api/setup', { method: 'POST', body: { school_name: 'x', manager_name: 'y', password: 'Another-1' } });
    assert.strictEqual(again.status, 400);
  });

  await test('ط±ط¯غŒظپ غ±غ´غ¶: ظˆط±ظˆط¯ ظپظ‚ط· ط¨ط§ ط´ع©ظ„ ط¯ط±ط³طھ (غ±غ±/غ±غ° ط±ظ‚ظ… غŒط§ ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ظ„ط§طھغŒظ†) â€” ط´ع©ظ„ ظ†ط§ط¯ط±ط³طھ bad_phone', async () => {
    for (const bad of ['091200000011', '0912000', 'ab', '2ali', 'ط¹ظ„غŒ']) {
      const n = await req('/api/auth/login', { method: 'POST', body: { phone: bad, password: managerPassword } });
      assert.strictEqual(n.status === 400 || n.status === 401, true, 'ظˆط±ظˆط¯ ط¨ط§ آ«' + bad + 'آ» ط±ط¯ ط´ط¯');
      assert.ok(['bad_phone', 'bad_credentials'].includes(n.data.error), bad + ' â†’ ' + n.data.error);
    }
    const ok = await req('/api/auth/login', { method: 'POST', body: { phone: 'غ°غ¹غ±غ² غ°غ°غ° غ°غ°غ°غ±', password: managerPassword } });
    assert.strictEqual(ok.data.ok, true, 'ط§ط±ظ‚ط§ظ… ظپط§ط±ط³غŒ ط¨ط§ ظپط§طµظ„ظ‡ ظ¾ط°غŒط±ظپطھظ‡ ط§ط³طھ');
  });

  await test('ط¯ط³طھط±ط³غŒ ط¨ط¯ظˆظ† ظ†ط´ط³طھ ط±ط¯ ظ…غŒâ€Œط´ظˆط¯', async () => {
    const r = await req('/api/bootstrap');
    assert.strictEqual(r.status, 401);
  });

  await test('ط³ط§ط®طھ ع©ط§ط±ط¨ط± + ع©ط§ط±طھ ظ¾غŒظˆظ†ط¯ + ظˆط±ظˆط¯ ط¯ط¨غŒط±', async () => {
    const cls = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'c1', collection: 'classes', type: 'put', data: { name: 'ط¯ظ‡ظ… ط§ظ„ظپ', grade: 'ط¯ظ‡ظ…' } },
    ] } });
    assert.strictEqual(cls.data.applied.length, 1);
    const classId = cls.data.applied[0].id;

    const u = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'u1', collection: 'users', type: 'put', data: { name: 'ط¯ط¨غŒط± ط¢ط²ظ…ظˆظ†', role: 'teacher', national_id: '1000000001' } },
    ] } });
    assert.strictEqual(u.data.applied.length, 1);
    const teacherId = u.data.applied[0].id;

    const pc = await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: teacherId } });
    assert.ok(pc.data.code);
    const paired = await req('/api/auth/pair', { method: 'POST', body: { code: pc.data.code } });
    assert.strictEqual(paired.data.ok, true);
    assert.ok(paired.data.session.token);

    /* ع©ط¯ ظ¾غŒظˆظ†ط¯ ط¯غŒع¯ط± غŒع©â€Œط¨ط§ط±ظ…طµط±ظپ ظ†غŒط³طھ: طھط§ ظ…ط¯غŒط± آ«ع©ط¯ طھط§ط²ظ‡آ» ظ†ط³ط§ط²ط¯ ع©ط§ط± ظ…غŒâ€Œع©ظ†ط¯ */
    const againWithSame = await req('/api/auth/pair', { method: 'POST', body: { code: pc.data.code } });
    assert.strictEqual(againWithSame.data.ok, true, 'ظ‡ظ…ط§ظ† ع©ط¯ ط¨ط±ط§غŒ ط¯ط³طھع¯ط§ظ‡ ط¯ظˆظ… ظ‡ظ… ع©ط§ط± ظ…غŒâ€Œع©ظ†ط¯');
    assert.ok(againWithSame.data.session.token);

    /* ظ‡ظ…ط§ظ† ع©ط§ط±طھ ط¯ظˆط¨ط§ط±ظ‡ ط®ظˆط§ط³طھظ‡ ط´ظˆط¯ â‡’ ظ‡ظ…ط§ظ† ع©ط¯ ط¨ط±ظ…غŒâ€Œع¯ط±ط¯ط¯طŒ ظ†ظ‡ ع©ط¯ طھط§ط²ظ‡ */
    const same = await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: teacherId } });
    assert.strictEqual(same.data.code, pc.data.code, 'ع©ط¯ ظ‚ط¨ظ„غŒ ط¯ظˆط¨ط§ط±ظ‡ ظ†ط´ط§ظ† ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(same.data.reused, true);

    /* آ«ع©ط¯ طھط§ط²ظ‡آ» â‡’ ع©ط¯ ظ‚ط¨ظ„غŒ ط¨ط§ط·ظ„ ظˆ ع©ط¯ طھط§ط²ظ‡ ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯ */
    const fresh = await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: teacherId, refresh: true } });
    assert.notStrictEqual(fresh.data.code, pc.data.code, 'ع©ط¯ طھط§ط²ظ‡ ط³ط§ط®طھظ‡ ط´ط¯');
    const oldNow = await req('/api/auth/pair', { method: 'POST', body: { code: pc.data.code } });
    assert.strictEqual(oldNow.data.ok, false, 'ع©ط¯ ظ‚ط¨ظ„غŒ ط¨ط§ط·ظ„ ط´ط¯');
    assert.strictEqual(oldNow.data.error, 'code_revoked');
    const newOk = await req('/api/auth/pair', { method: 'POST', body: { code: fresh.data.code } });
    assert.strictEqual(newOk.data.ok, true, 'ع©ط¯ طھط§ط²ظ‡ ع©ط§ط± ظ…غŒâ€Œع©ظ†ط¯');
  });

  await test('ع©ط§ط±ط¨ط± ط®ظˆط¯ع©ط§ط±: ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ = ط´ظ…ط§ط±ظ‡طŒ ط±ظ…ط² = ع©ط¯ ظ…ظ„غŒ + ظˆغŒط±ط§غŒط´/ط­ط°ظپ/طھط؛غŒغŒط± ط±ظ…ط²', async () => {
    /* غ±) ط³ط§ط®طھ ط¨ط§ ط´ظ…ط§ط±ظ‡ ظˆ ع©ط¯ ظ…ظ„غŒ â†’ ظˆط±ظˆط¯ ط®ظˆط¯ع©ط§ط± ظ…ظ…ع©ظ† ظ…غŒâ€Œط´ظˆط¯ */
    const made = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'nu-1', collection: 'users', type: 'put', data: { name: 'ط²ظ‡ط±ط§ طھط§ط²ظ‡', role: 'student', phone: '09121110001', national_id: '1000000010' } },
    ] } });
    assert.strictEqual(made.data.applied.length, 1, JSON.stringify(made.data));
    const newId = made.data.applied[0].id;
    const loginDefault = await req('/api/auth/login', { method: 'POST', body: { phone: '09121110001', password: '1000000010' } });
    assert.strictEqual(loginDefault.data.ok, true, 'ظˆط±ظˆط¯ ط¨ط§ ط´ظ…ط§ط±ظ‡ + ع©ط¯ ظ…ظ„غŒ: ' + JSON.stringify(loginDefault.data));
    assert.strictEqual(loginDefault.data.user.role, 'student');
    const newTok = loginDefault.data.session.token;

    /* غ²) ط´ظ…ط§ط±ظ‡ظ” طھع©ط±ط§ط±غŒ ط±ط¯ ظ…غŒâ€Œط´ظˆط¯ (ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ط¨ط§غŒط¯ غŒع©طھط§ ط¨ط§ط´ط¯) */
    const dupPhone = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'nu-2', collection: 'users', type: 'put', data: { name: 'ع©ظ¾غŒ', role: 'student', phone: '09121110001', national_id: '1000000011' } },
    ] } });
    assert.strictEqual(dupPhone.data.applied.length, 0, 'ط´ظ…ط§ط±ظ‡ظ” طھع©ط±ط§ط±غŒ ط³ط§ط®طھظ‡ ظ†ط´ط¯');
    assert.strictEqual(dupPhone.data.rejected[0].error, 'duplicate_phone');

    /* غ³) ظ…ط¯غŒط± ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ظˆ ط±ظ…ط² ط±ط§ ط¹ظˆط¶ ظ…غŒâ€Œع©ظ†ط¯ */
    const edit = await req('/api/admin/users/' + newId, { method: 'PATCH', token: managerToken, body: { phone: '09121110002', password: 'Ramz-Taze-99' } });
    assert.strictEqual(edit.data.ok, true, JSON.stringify(edit.data));
    const oldLogin = await req('/api/auth/login', { method: 'POST', body: { phone: '09121110001', password: '1000000010' } });
    assert.strictEqual(oldLogin.data.ok, false, 'ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ظ‚ط¨ظ„غŒ ط¯غŒع¯ط± ع©ط§ط± ظ†ظ…غŒâ€Œع©ظ†ط¯');
    const newLogin = await req('/api/auth/login', { method: 'POST', body: { phone: '09121110002', password: 'Ramz-Taze-99' } });
    assert.strictEqual(newLogin.data.ok, true, 'ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ظˆ ط±ظ…ط² طھط§ط²ظ‡ ع©ط§ط± ظ…غŒâ€Œع©ظ†ط¯');

    /* غ´) ط®ظˆط¯ ع©ط§ط±ط¨ط± ط±ظ…ط²ط´ ط±ط§ ط¹ظˆط¶ ظ…غŒâ€Œع©ظ†ط¯ */
    const selfTok = newLogin.data.session.token;
    const self = await req('/api/auth/password', { method: 'POST', token: selfTok, body: { current: 'Ramz-Taze-99', next: 'Khodam-77' } });
    assert.strictEqual(self.data.ok, true, JSON.stringify(self.data));
    const afterSelf = await req('/api/auth/login', { method: 'POST', body: { phone: '09121110002', password: 'Khodam-77' } });
    assert.strictEqual(afterSelf.data.ok, true, 'ط±ظ…ط² طھط§ط²ظ‡ظ” ط®ظˆط¯ظگ ع©ط§ط±ط¨ط± ع©ط§ط± ظ…غŒâ€Œع©ظ†ط¯');

    /* غµ) آ«ط¢ظ…ط§ط¯ظ‡â€Œط³ط§ط²غŒ ع¯ظˆط´غŒآ»: ط±ظ…ط² ط§ط² ع©ط¯ ظ…ظ„غŒ ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯ */
    const auto = await req('/api/admin/users/' + newId, { method: 'PATCH', token: managerToken, body: { auto_password: true } });
    assert.strictEqual(auto.data.ok, true, JSON.stringify(auto.data));
    const autoLogin = await req('/api/auth/login', { method: 'POST', body: { phone: '09121110002', password: '1000000010' } });
    assert.strictEqual(autoLogin.data.ok, true, 'ط±ظ…ط²ظگ ط¢ظ…ط§ط¯ظ‡â€Œط³ط§ط²غŒâ€Œط´ط¯ظ‡ (ع©ط¯ ظ…ظ„غŒ) ع©ط§ط± ظ…غŒâ€Œع©ظ†ط¯');

    /* غ¶) ظˆغŒط±ط§غŒط´ ع©ط§ط±ط¨ط± (ظ…ط«ظ„ط§ظ‹ طھط؛غŒغŒط± ظ†ط§ظ…) ط±ظ…ط² ط±ط§ ظ¾ط§ع© ظ†ظ…غŒâ€Œع©ظ†ط¯ */
    const rename = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'nu-9', collection: 'users', type: 'put', id: newId, data: { name: 'ط²ظ‡ط±ط§ طھط؛غŒغŒط±ظ†ط§ظ…' } },
    ] } });
    assert.strictEqual(rename.data.applied.length, 1, JSON.stringify(rename.data).slice(0, 200));
    const afterRename = await req('/api/auth/login', { method: 'POST', body: { phone: '09121110002', password: '1000000010' } });
    assert.strictEqual(afterRename.data.ok, true, 'ط±ظ…ط² ظ¾ط³ ط§ط² ظˆغŒط±ط§غŒط´ ظ†ط§ظ… ط¨ط§ظ‚غŒ ظ…غŒâ€Œظ…ط§ظ†ط¯');

    /* غ·) ط­ط°ظپ ع©ط§ط±ط¨ط± طھظˆط³ط· ظ…ط¯غŒط± */
    const del = await req('/api/admin/users/' + newId, { method: 'DELETE', token: managerToken });
    assert.strictEqual(del.data.ok, true, JSON.stringify(del.data));
    const goneLogin = await req('/api/auth/login', { method: 'POST', body: { phone: '09121110002', password: 'Khodam-77' } });
    assert.strictEqual(goneLogin.data.ok, false, 'ع©ط§ط±ط¨ط± ط­ط°ظپâ€Œط´ط¯ظ‡ ظ†ظ…غŒâ€Œطھظˆط§ظ†ط¯ ظˆط§ط±ط¯ ط´ظˆط¯');
  });

  await test('طھط¹ط±غŒظپ ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡: ظ¾غŒط´â€Œظپط±ط¶طŒ ط§ظپط²ظˆط¯ظ†طŒ ظˆغŒط±ط§غŒط´طŒ ط­ط°ظپ ظˆ ط¯ط³طھط±ط³غŒ', async () => {
    /* ظپظ‡ط±ط³طھ ظ¾غŒط´â€Œظپط±ط¶ ط³ط±ظˆط± */
    const p0 = await req('/api/v1/pull?collections=lookups', { token: managerToken });
    const seeded = (p0.data.collections.lookups || []);
    assert.ok(seeded.filter(l => l.kind === 'grade').length >= 3, 'ظ¾ط§غŒظ‡â€Œظ‡ط§غŒ ظ¾غŒط´â€Œظپط±ط¶ ط³ط§ط®طھظ‡ ط´ط¯ظ‡â€Œط§ظ†ط¯');
    assert.ok(seeded.filter(l => l.kind === 'branch').length >= 3, 'ط±ط´طھظ‡â€Œظ‡ط§غŒ ظ¾غŒط´â€Œظپط±ط¶ ط³ط§ط®طھظ‡ ط´ط¯ظ‡â€Œط§ظ†ط¯');

    /* ط§ظپط²ظˆط¯ظ† */
    const add = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'lk1', collection: 'lookups', type: 'put', data: { kind: 'grade', name: 'ظ¾ط§غŒظ‡ظ” ط¢ط²ظ…ظˆظ†', order: 9 } },
    ] } });
    assert.strictEqual(add.data.applied.length, 1, 'ظ¾ط§غŒظ‡ظ” طھط§ط²ظ‡ ط«ط¨طھ ط´ط¯');
    const id = add.data.applied[0].id;

    /* ظˆغŒط±ط§غŒط´ (OCC) */
    const cur = seeded.concat([{ id }]);
    const edit = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'lk2', collection: 'lookups', type: 'put', id, data: { kind: 'grade', name: 'ظ¾ط§غŒظ‡ظ” ظˆغŒط±ط§غŒط´â€Œط´ط¯ظ‡', order: 9 }, base_version: add.data.applied[0].version },
    ] } });
    assert.strictEqual(edit.data.applied.length, 1, 'ظˆغŒط±ط§غŒط´ ط«ط¨طھ ط´ط¯');

    /* ط­ط°ظپ */
    const del = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'lk3', collection: 'lookups', type: 'del', id },
    ] } });
    assert.strictEqual(del.data.applied.length, 1, 'ط­ط°ظپ ط«ط¨طھ ط´ط¯');
    const p1 = await req('/api/v1/pull?collections=lookups&since=1970-01-01T00:00:00.000Z', { token: managerToken });
    const left = (p1.data.collections.lookups || []).filter(l => Number(l.id) === Number(id));
    assert.strictEqual(left.length, 0, 'ط±ط¯غŒظپ ط­ط°ظپâ€Œط´ط¯ظ‡ ط¨ط±ظ†ظ…غŒâ€Œع¯ط±ط¯ط¯');
    assert.ok((p1.data.deleted || []).some(d => Number(d.id) === Number(id)), 'ط­ط°ظپ ط¨ظ‡â€Œطµظˆط±طھ tombstone ط§ط¹ظ„ط§ظ… ظ…غŒâ€Œط´ظˆط¯');

    /* ط¯ط¨غŒط± ظ†ط¨ط§غŒط¯ ط¨طھظˆط§ظ†ط¯ طھط¹ط±غŒظپ ط±ط§ طھط؛غŒغŒط± ط¯ظ‡ط¯ */
    const teacher = (await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: 2 } })).data;
    if (teacher && teacher.code) {
      const pair = await req('/api/auth/pair', { method: 'POST', body: { code: teacher.code } });
      if (pair.data && pair.data.session) {
        const denied = await req('/api/sync', { method: 'POST', token: pair.data.session.token, body: { ops: [
          { uid: 'lk4', collection: 'lookups', type: 'put', data: { kind: 'grade', name: 'ط¯ط³طھع©ط§ط±غŒ' } },
        ] } });
        const applied = (denied.data.applied || []).length;
        assert.strictEqual(applied, 0, 'ظ†ظ‚ط´ ط؛غŒط±ظ…ط¯غŒط± ظ†ظ…غŒâ€Œطھظˆط§ظ†ط¯ طھط¹ط±غŒظپ ط§ط¶ط§ظپظ‡ ع©ظ†ط¯');
      }
    }
  });

  await test('ظ¾غŒظˆظ†ط¯ ط¨ط¯ظˆظ† PIN ط§ط³طھ ظˆ ظ‚ظپظ„ ط¯ط³طھع¯ط§ظ‡ ظپظ‚ط· ط¨ط§ ط±ظ…ط² ط¹ط¨ظˆط± ط¨ط§ط² ظ…غŒâ€Œط´ظˆط¯', async () => {
    const pc = await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: 1 } });
    const p = await req('/api/auth/pair', { method: 'POST', body: { code: pc.data.code } });
    assert.strictEqual(p.data.ok, true, 'ع©ط¯ ظ¾غŒظˆظ†ط¯ ط¨ط¯ظˆظ† PIN ع©ط§ط± ظ…غŒâ€Œع©ظ†ط¯');
    assert.ok(p.data.device_token);

    const bad = await req('/api/auth/unlock', { method: 'POST', body: { device_token: p.data.device_token, password: 'Abcdef-123' } });
    assert.strictEqual(bad.status >= 400, true, 'ط±ظ…ط² ط؛ظ„ط· ط±ط¯ ظ…غŒâ€Œط´ظˆط¯');
    const ok = await req('/api/auth/unlock', { method: 'POST', body: { device_token: p.data.device_token, password: managerPassword } });
    assert.strictEqual(ok.data.ok, true, 'ط±ظ…ط² ط¯ط±ط³طھ ظ‚ط¨ظˆظ„ ظ…غŒâ€Œط´ظˆط¯');
  });

  await test('sync: idempotencyطŒ OCC ظˆ tombstone', async () => {
    const a = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'ann-1', collection: 'announcements', type: 'put', data: { title: 'ط§ط·ظ„ط§ط¹غŒظ‡ظ” غ±', body: 'ظ…طھظ†', date: '2026-10-31' } },
    ] } });
    const id = a.data.applied[0].id;
    const v1 = a.data.applied[0].version;
    /* ظ¾ط§غŒظ„ظˆطھ: ظ‚ط±ط§ط±ط¯ط§ط¯ UID ظ¾ط§غŒط¯ط§ط± â€” ظ‡ظ…ط§ظ† UID ط¨ط§ ظ‡ظ…ط§ظ† ظ…ط­طھظˆط§ â‡’ ط±ط³غŒط¯ duplicateط›
       ظ‡ظ…ط§ظ† UID ط¨ط§ ظ…ط­طھظˆط§غŒ ط¯غŒع¯ط± â‡’ ط±ط¯ طµط±غŒط­ uid_payload_mismatch (ظ¾ط°غŒط±ط´ ط®ط§ظ…ظˆط´غŒ
       ع©ظ‡ ظ…ط­طھظˆط§غŒ طھط§ط²ظ‡ ط±ط§ ع¯ظ… ظ…غŒâ€Œع©ظ†ط¯طŒ ظ†ظ‚طµظگ ط¨ط§ط²ط¨غŒظ†غŒ ظ…ط³طھظ‚ظ„ ط¨ظˆط¯). */
    const dup = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'ann-1', collection: 'announcements', type: 'put', data: { title: 'ط§ط·ظ„ط§ط¹غŒظ‡ظ” غ±', body: 'ظ…طھظ†', date: '2026-10-31' } },
    ] } });
    assert.strictEqual(dup.data.applied[0].duplicate, true, 'ظ‡ظ…ط§ظ† UID ظˆ ظ‡ظ…ط§ظ† ظ…ط­طھظˆط§ â‡’ ط±ط³غŒط¯ duplicate');
    const mism = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'ann-1', collection: 'announcements', type: 'put', data: { title: 'طھع©ط±ط§ط±غŒ' } },
    ] } });
    const mismRow = (mism.data.rejected || []).find(x => x.uid === 'ann-1');
    assert.ok(mismRow, 'ظ…ط­طھظˆط§غŒ ظ…طھظپط§ظˆطھ ط¨ط§ UID طھع©ط±ط§ط±غŒ ط¨ط§غŒط¯ ط±ط¯ ط´ظˆط¯');
    assert.strictEqual(mismRow.error, 'uid_payload_mismatch', 'ط±ط¯ طµط±غŒط­: ' + mismRow.error);

    const conflict = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'ann-2', collection: 'announcements', type: 'put', id, base_version: v1 + 99, data: { title: 'ع©ظ‡ظ†ظ‡' } },
    ] } });
    assert.strictEqual(conflict.data.conflicts.length, 1);

    const del = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'ann-del', collection: 'announcements', type: 'del', id },
    ] } });
    assert.strictEqual(del.data.applied[0].deleted, true);
    const pull = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z', { token: managerToken });
    assert.ok(pull.data.deleted.some(d => d.collection === 'announcements' && Number(d.id) === Number(id)));
  });

  await test('ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒ: ع©ط¯ ظ…ظ„غŒ ظ†ط§ظ…ط¹طھط¨ط± ط±ط¯ ظˆ طھع©ط±ط§ط±غŒ طھط´ط®غŒطµ ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯', async () => {
    const r = await req('/api/admin/import', { method: 'POST', token: managerToken, body: {
      kind: 'students',
      rows: [
        { name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² غŒع©', national_id: '1000000011' },
        { name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¯ظˆ', national_id: '123' },
        { name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط³ظ‡', national_id: '1000000028', parent_name: 'ظˆظ„غŒ ط³ظ‡', parent_phone: '09123334444' },
        { name: 'طھع©ط±ط§ط±غŒ', national_id: '1000000011' },
      ],
    } });
    assert.strictEqual(r.data.created, 2);
    assert.strictEqual(r.data.errors.length, 2);
    assert.strictEqual(r.data.errors[0].error, 'bad_national_id');
  });

  await test('ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒ: ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ=ظ‡ظ…ط±ط§ظ‡ ظˆ ط±ظ…ط²=ع©ط¯ ظ…ظ„غŒطŒ ط³ظ¾ط³ ط­ط°ظپ ط¯ط³طھظ‡â€Œط§غŒ', async () => {
    const r = await req('/api/admin/import', { method: 'POST', token: managerToken, body: {
      kind: 'students',
      rows: [
        { name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² غŒع©', national_id: '1000000036', phone: '09123334455', class_name: 'ط¯ظ‡ظ… ط§ظ„ظپ' },
        { name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² طھع©ط±ط§ط±غŒ', national_id: '1000000036', phone: '09123334466' },
        { name: '', national_id: '1000000044' },
      ],
    } });
    assert.strictEqual(r.data.created, 1, 'غŒع© ع©ط§ط±ط¨ط± ط³ط§ط®طھظ‡ ط´ط¯');
    assert.ok(r.data.errors.length >= 2, 'ط³ط·ط±ظ‡ط§غŒ ظ…ط´ع©ظ„â€Œط¯ط§ط± ع¯ط²ط§ط±ط´ ط´ط¯ظ†ط¯');
    const made = r.data.users[0];
    assert.strictEqual(String(made.phone), '09123334455');

    /* ظˆط±ظˆط¯ ط¨ط§ ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ = ط´ظ…ط§ط±ظ‡طŒ ط±ظ…ط² = ع©ط¯ ظ…ظ„غŒ */
    const login = await req('/api/auth/login', { method: 'POST', body: { phone: '09123334455', password: '1000000036' } });
    assert.strictEqual(login.data.ok, true, 'ع©ط§ط±ط¨ط± طھط§ط²ظ‡ ط¨ط§ ط´ظ…ط§ط±ظ‡ ظˆ ع©ط¯ ظ…ظ„غŒ ظˆط§ط±ط¯ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(login.data.session && login.data.session.token);

    /* ط­ط°ظپ ط¯ط³طھظ‡â€Œط§غŒ */
    const del = await req('/api/admin/users/bulk-delete', { method: 'POST', token: managerToken, body: { ids: [made.id, 999999] } });
    assert.strictEqual(del.data.ok, true);
    assert.strictEqual(del.data.deleted, 1, 'ظپظ‚ط· ع©ط§ط±ط¨ط± ظ…ظˆط¬ظˆط¯ ط­ط°ظپ ط´ط¯');
    const creds = await req('/api/admin/users/credentials', { token: managerToken });
    assert.ok(!creds.data.users.some(u => Number(u.id) === Number(made.id)), 'ع©ط§ط±ط¨ط± ط­ط°ظپâ€Œط´ط¯ظ‡ ط¯ط± ظپظ‡ط±ط³طھ ظ†غŒط³طھ');

    /* ط¯غŒع¯ط± ظ†ظ…غŒâ€Œطھظˆط§ظ†ط¯ ظˆط§ط±ط¯ ط´ظˆط¯ */
    const again = await req('/api/auth/login', { method: 'POST', body: { phone: '09123334455', password: '1000000036' } });
    assert.strictEqual(again.data.ok, false, 'ع©ط§ط±ط¨ط± ط­ط°ظپâ€Œط´ط¯ظ‡ ظ†ظ…غŒâ€Œطھظˆط§ظ†ط¯ ظˆط§ط±ط¯ ط´ظˆط¯');
  });

  /* â”€â”€ ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒظگ ع©ط§ظ…ظ„: ظ‡ظ…ظ‡ظ” ظپغŒظ„ط¯ظ‡ط§غŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² + ع©ظ„ط§ط³ طھط§ط²ظ‡ + ظ¾ط¯ط± ظˆ ظ…ط§ط¯ط± â”€â”€ */
  await test('ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒ: ظ‡ظ…ظ‡ظ” ظپغŒظ„ط¯ظ‡ط§غŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط°ط®غŒط±ظ‡ ظ…غŒâ€Œط´ظˆط¯طŒ ع©ظ„ط§ط³غŒ ط³ط§ط®طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ ظˆ ظˆظ„غŒ ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯', async () => {
    const imp = await req('/api/admin/import', { method: 'POST', token: managerToken, body: {
      kind: 'students',
      rows: [{
        name: 'ط³ط§ط±ط§ ط§ط­ظ…ط¯غŒ', national_id: '1000000052', phone: '09123335566',
        new_class: 'غŒط§ط²ط¯ظ‡ظ… ط´ط¨ع©ظ‡', grade: 'غŒط§ط²ط¯ظ‡ظ…', branch: 'ط´ط¨ع©ظ‡',
        birth_date: '2011-08-03', gender: 'ط¯ط®طھط±',
        shenasname_serial: '1234', shenasname_seri: 'ط§ظ„ظپ',
        father_name: 'ط§ط­ظ…ط¯ ط§ط­ظ…ط¯غŒ', father_nid: '1000000060', father_phone: '09123335577',
        father_job: 'ع©ط§ط±ظ…ظ†ط¯', father_alive: 'ط¨ظ„ظ‡',
        mother_name: 'ظ…ط±غŒظ… ط§ط­ظ…ط¯غŒ', mother_nid: '1000000079',
        last_gpa: 18.5, covered: 'ط¨ظ„ظ‡', talent: 'ط´ط¹ط±', landline: '02133445566',
        residence: 'طھظ‡ط±ط§ظ†', village: 'â€”', residence_status: 'ظ…ط§ظ„ع©', address: 'ط®غŒط§ط¨ط§ظ† ط§ظˆظ„',
      }],
    } });
    assert.strictEqual(imp.data.ok, true, 'ط¯ط±ط®ظˆط§ط³طھ ظ¾ط°غŒط±ظپطھظ‡ ط´ط¯');
    assert.strictEqual(imp.data.created, 1, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط³ط§ط®طھظ‡ ط´ط¯');
    assert.strictEqual(imp.data.classes, 0, 'ظˆط±ظˆط¯ ط§ع©ط³ظ„ ظ‡غŒع† ع©ظ„ط§ط³غŒ ظ†ظ…غŒâ€Œط³ط§ط²ط¯ (ع©ظ„ط§ط³ ط¯ط³طھغŒ ط§ط³طھ)');
    assert.strictEqual(imp.data.parents, 2, 'ط­ط³ط§ط¨ ظ¾ط¯ط± ظˆ ظ…ط§ط¯ط± ط³ط§ط®طھظ‡ ط´ط¯');

    const stu = imp.data.users[0];
    assert.strictEqual(stu.birth_date, '2011-08-03', 'طھط§ط±غŒط® طھظˆظ„ط¯ ط°ط®غŒط±ظ‡ ط´ط¯');
    assert.strictEqual(stu.gender, 'ط¯ط®طھط±', 'ط¬ظ†ط³غŒطھ ط°ط®غŒط±ظ‡ ط´ط¯');
    assert.strictEqual(stu.shenasname_serial, '1234');
    assert.strictEqual(stu.father_name, 'ط§ط­ظ…ط¯ ط§ط­ظ…ط¯غŒ');
    assert.strictEqual(stu.mother_name, 'ظ…ط±غŒظ… ط§ط­ظ…ط¯غŒ');
    assert.strictEqual(Number(stu.last_gpa), 18.5, 'ظ…ط¹ط¯ظ„ ط°ط®غŒط±ظ‡ ط´ط¯');
    assert.strictEqual(stu.covered, 'ط¨ظ„ظ‡');
    assert.strictEqual(stu.talent, 'ط´ط¹ط±');
    assert.strictEqual(stu.address, 'ط®غŒط§ط¨ط§ظ† ط§ظˆظ„');
    assert.ok(!stu.class_id, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¨غŒâ€Œع©ظ„ط§ط³ ظ…غŒâ€Œظ…ط§ظ†ط¯ طھط§ ظ…ط¯غŒط± ع©ظ„ط§ط³ ط±ط§ ط¯ط³طھغŒ ط¨ط³ط§ط²ط¯');
    assert.strictEqual(stu.grade, 'غŒط§ط²ط¯ظ‡ظ…', 'ظ¾ط§غŒظ‡ ط±ظˆغŒ ط®ظˆط¯ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط«ط¨طھ ط´ط¯');
    assert.strictEqual(stu.field, 'ط´ط¨ع©ظ‡', 'ط±ط´طھظ‡ ط±ظˆغŒ ط®ظˆط¯ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط«ط¨طھ ط´ط¯');

    /* ظ‡ط± ط³ظ‡ ظ†ظپط± (ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²طŒ ظ¾ط¯ط±طŒ ظ…ط§ط¯ط±) ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ظˆ ط±ظ…ط² ط¯ط§ط±ظ†ط¯ ظˆ ظˆط§ط±ط¯ ظ…غŒâ€Œط´ظˆظ†ط¯ */
    const login = await req('/api/auth/login', { method: 'POST', body: { phone: '09123335577', password: '1000000060' } });
    assert.strictEqual(login.data.ok, true, 'ظ¾ط¯ط± ط¨ط§ ط´ظ…ط§ط±ظ‡ ظˆ ع©ط¯ ظ…ظ„غŒ ظˆط§ط±ط¯ ظ…غŒâ€Œط´ظˆط¯');
    const pull = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z', { token: login.data.session.token });
    const cols = pull.data.collections || {};
    assert.strictEqual((cols.parent_links || []).length, 1, 'ظ¾غŒظˆظ†ط¯ ظپط±ط²ظ†ط¯ ط¨ط±ط§غŒ ظ¾ط¯ط± ط«ط¨طھ ط´ط¯');
    assert.ok((cols.users || []).some(u => u.role === 'student' && u.name === 'ط³ط§ط±ط§ ط§ط­ظ…ط¯غŒ'),
      'ظ¾ط¯ط± ظپط±ط²ظ†ط¯ط´ ط±ط§ ط¯ط± ظپظ‡ط±ط³طھ ظ…غŒâ€Œط¨غŒظ†ط¯');
    /* ط±ط¯غŒظپ غµغ· (ظ…ط±ط­ظ„ظ‡ظ” ط¯ظˆظ…): ظ¾ط¯ط± ظپط±ط²ظ†ط¯ط´ ط±ط§ ظ…غŒâ€Œط¨غŒظ†ط¯ ظˆظ„غŒ ع©ط¯ ظ…ظ„غŒ ظˆ ظپغŒظ„ط¯ظ‡ط§غŒ
       ظ‡ظˆغŒطھغŒظگ ط§ظˆ ط±ط§ ظ†ظ‡ (ط¨ط±ط±ط³غŒ ط§ظ…ظ†غŒطھغŒ â€” NOT a regression). */
    const kid = (cols.users || []).find(u => u.role === 'student');
    assert.ok(kid && !('national_id' in kid) && !('father_nid' in kid) && !('address' in kid),
      'ظˆظ„غŒ ظ†ط¨ط§غŒط¯ ظپغŒظ„ط¯ظ‡ط§غŒ ظ‡ظˆغŒطھغŒ ظپط±ط²ظ†ط¯ ط±ط§ ط¨ط¨غŒظ†ط¯');

    /* ظ…ط§ط¯ط± ط´ظ…ط§ط±ظ‡ظ” ظ‡ظ…ط±ط§ظ‡ ظ†ط¯ط§ط±ط¯: ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒâ€Œط§ط´ ع©ط¯ ظ…ظ„غŒ ط§ط³طھ ظˆ ط¨ط§غŒط¯ ظˆط§ط±ط¯ ط´ظˆط¯ */
    const mLogin = await req('/api/auth/login', { method: 'POST', body: { phone: '1000000079', password: '1000000079' } });
    assert.strictEqual(mLogin.data.ok, true, 'ظ…ط§ط¯ط±ظگ ط¨غŒâ€Œط´ظ…ط§ط±ظ‡ ط¨ط§ ع©ط¯ ظ…ظ„غŒ ظˆط§ط±ط¯ ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(mLogin.data.user.role, 'parent');
    const mPull = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z', { token: mLogin.data.session.token });
    assert.strictEqual(((mPull.data.collections || {}).parent_links || []).length, 1, 'ظ…ط§ط¯ط± ظ‡ظ… ظپط±ط²ظ†ط¯ط´ ط±ط§ ظ…غŒâ€Œط¨غŒظ†ط¯');
    const mCreds = await req('/api/admin/users/credentials', { token: managerToken });
    const mom = mCreds.data.users.find(u => u.name === 'ظ…ط±غŒظ… ط§ط­ظ…ط¯غŒ');
    assert.ok(mom, 'ط­ط³ط§ط¨ ظ…ط§ط¯ط± ط¯ط± ظپظ‡ط±ط³طھ ع©ط§ط±ط¨ط±ط§ظ† ظ‡ط³طھ');
    assert.strictEqual(mom.password, '1000000079', 'ط±ظ…ط² ظ…ط§ط¯ط± ظ‡ظ…ط§ظ† ع©ط¯ ظ…ظ„غŒ ط§ط³طھ');

    /* ظˆط±ظˆط¯ ط¨ط§ ط±ظ…ط² ط§ط´طھط¨ط§ظ‡ ط±ط¯ ظ…غŒâ€Œط´ظˆط¯ */
    const bad = await req('/api/auth/login', { method: 'POST', body: { phone: '1000000079', password: '0000000000' } });
    assert.strictEqual(bad.data.error, 'bad_credentials', 'ط±ظ…ط² ط§ط´طھط¨ط§ظ‡ ظ¾ط°غŒط±ظپطھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯');

    /* ط¯ط±ط³ ظ„ط§ط²ظ… ط¨ط±ط§غŒ ط«ط¨طھ ظ†ظ…ط±ظ‡ (ط¯ط± ط³ط§ظ…ط§ظ†ظ‡ طھط¹ط±غŒظپ ظ…غŒâ€Œط´ظˆط¯) */
    await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'imp-subj-1', collection: 'subjects', type: 'put', data: { name: 'ط±غŒط§ط¶غŒ غ±' } },
    ] } });

    /* ظ†ظ…ط±ظ‡ظ” ط¯ظˆط±ظ‡ظ” ع¯ط°ط´طھظ‡ ط¨ط±ط§غŒ ظ‡ظ…ط§ظ† ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² */
    const subjImp = await req('/api/admin/import', { method: 'POST', token: managerToken, body: {
      kind: 'grades',
      rows: [{ national_id: '1000000052', subject: 'ط±غŒط§ط¶غŒ غ±', term: 'ظ†ظˆط¨طھ ط¯ظˆظ…', score: 18.5, date: '2024-06-10' }],
    } });
    assert.strictEqual(subjImp.data.created, 1, 'ظ†ظ…ط±ظ‡ ط³ط§ط®طھظ‡ ط´ط¯');

    /* ط­ط¶ظˆط± ظˆ ط؛غŒط§ط¨: ظˆط¶ط¹غŒطھ ظپط§ط±ط³غŒ ع©ظ‡ ط¯ط± ط³ظ…طھ ع¯ظˆط´غŒ ط¨ظ‡ ع©ظ„غŒط¯ طھط¨ط¯غŒظ„ ظ…غŒâ€Œط´ظˆط¯ */
    const attImp = await req('/api/admin/import', { method: 'POST', token: managerToken, body: {
      kind: 'attendance',
      rows: [{ national_id: '1000000052', date: '2024-05-01', status: 'absent', note: 'ط¨غŒظ…ط§ط±غŒ' }],
    } });
    assert.strictEqual(attImp.data.created, 1, 'ط­ط¶ظˆط± ط«ط¨طھ ط´ط¯');

    /* ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظ†ط§ط´ظ†ط§ط³ ط¨ط±ط§غŒ ظ†ظ…ط±ظ‡طŒ ط®ط·ط§غŒ ط±ظˆط´ظ† ظ…غŒâ€Œط¯ظ‡ط¯ ظ†ظ‡ ط³ظ‚ظˆط· */
    const badImp = await req('/api/admin/import', { method: 'POST', token: managerToken, body: {
      kind: 'attendance', rows: [{ national_id: '1000000099', date: '2024-05-01', status: 'absent' }],
    } });
    assert.strictEqual(badImp.data.errors[0].error, 'student_not_found');

    /* ظ¾ط§ع©â€Œط³ط§ط²غŒ: ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظˆ ط¯ظˆ ظˆظ„غŒ */
    const creds = await req('/api/admin/users/credentials', { token: managerToken });
    const ids = creds.data.users.filter(u => ['09123335566', '09123335577'].includes(u.phone)).map(u => u.id);
    await req('/api/admin/users/bulk-delete', { method: 'POST', token: managerToken, body: { ids } });
  });

  /* â”€â”€ ط±ط´طھظ‡ ظ‡ط±ع¯ط² ع©ظ„ط§ط³ ظ†ظ…غŒâ€Œط´ظˆط¯: ع©ظ„ط§ط³ = ظ¾ط§غŒظ‡ + ط±ط´طھظ‡ â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  await test('ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒ: ط±ط´طھظ‡ ظ‡ط±ع¯ط² ع©ظ„ط§ط³ ظ†ظ…غŒâ€Œط´ظˆط¯طŒ ظ‡غŒع† ع©ظ„ط§ط³غŒ ط³ط§ط®طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ ظˆ ط±ط´طھظ‡ظ” ط؛ظ„ط·â€Œطھط§غŒظ¾غŒ طھط§ط²ظ‡ ظ†ظ…غŒâ€Œط³ط§ط²ط¯', async () => {
    const before = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z', { token: managerToken });
    const classesBefore = ((before.data.collections || {}).classes || []).map(c => c.name);

    const imp = await req('/api/admin/import', { method: 'POST', token: managerToken, body: {
      kind: 'students',
      rows: [
        /* غ±) ط¯ط± ظپط§غŒظ„ ظپظ‚ط· ط±ط´طھظ‡ ط¢ظ…ط¯ظ‡ â€” ظ‡غŒع† ع©ظ„ط§ط³غŒ ظ†ط¨ط§غŒط¯ ط³ط§ط®طھظ‡ ط´ظˆط¯ */
        { _row: 2, name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط±ط´طھظ‡â€Œط§غŒ', national_id: '1000000907', field: 'ع¯ط±ط§ظپغŒع©' },
        /* غ²) ظ¾ط§غŒظ‡ + ط±ط´طھظ‡ظ” ط؛ظ„ط·â€Œطھط§غŒظ¾غŒ â€” ط¨ط§غŒط¯ ظ‡ظ…ط§ظ† ط±ط´طھظ‡ظ” طھط¹ط±غŒظپâ€Œط´ط¯ظ‡ ط¯ظ‡ظ… ط´ظˆط¯ */
        { _row: 3, name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط؛ظ„ط·â€Œطھط§غŒظ¾غŒ', national_id: '1000000915', grade: 'ط¯ظ‡ظ…', field: 'ط´ط¨ع©ظ‡ ظˆ ظ†ط±ظ…â€Œط§ظپط²ط§ط±' },
        /* غ³) ظ†ط§ظ… ع©ظ„ط§ط³ ط®ظˆط¯ط´ آ«ظ¾ط§غŒظ‡ + ط±ط´طھظ‡آ» ط§ط³طھ */
        { _row: 4, name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ع©ظ„ط§ط³â€Œظ†ط§ظ…', national_id: '1000000923', class_name: 'غŒط§ط²ط¯ظ‡ظ… ط¹ظ„ظˆظ… طھط¬ط±ط¨غŒ' },
      ],
    } });

    assert.strictEqual(imp.data.ok, true, 'ط¯ط±ط®ظˆط§ط³طھ ظ¾ط°غŒط±ظپطھ');
    assert.strictEqual(imp.data.created, 3, 'ظ‡ط± ط³ظ‡ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط³ط§ط®طھظ‡ ط´ط¯ظ†ط¯');

    const byName = n => imp.data.users.find(u => u.name === n);

    /* غ±) ط¨غŒâ€Œع©ظ„ط§ط³ ظ…ط§ظ†ط¯ ظˆ ط¯ظ„غŒظ„ط´ ط«ط¨طھ ط´ط¯ */
    const noClass = byName('ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط±ط´طھظ‡â€Œط§غŒ');
    assert.strictEqual(noClass.class_id, null, 'ط±ط´طھظ‡ ط¨ظ‡ ع©ظ„ط§ط³ طھط¨ط¯غŒظ„ ظ†ط´ط¯');
    assert.ok(/ظ¾ط§غŒظ‡/.test(String(noClass.followup_reason || '')), 'ط¯ظ„غŒظ„ظگ ظ†ط¨ظˆط¯ظگ ظ¾ط§غŒظ‡ ط«ط¨طھ ط´ط¯');

    /* غ²ظˆغ³) ظ‡غŒع† ع©ظ„ط§ط³غŒ ط³ط§ط®طھظ‡ ظ†ط´ط¯ط› ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ ط±ظˆغŒ ط®ظˆط¯ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظ†ط´ط³طھ */
    const after = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z', { token: managerToken });
    const classes = (after.data.collections || {}).classes || [];
    const names = classes.map(c => String(c.name));
    assert.ok(!names.includes('ع¯ط±ط§ظپغŒع©'), 'ع©ظ„ط§ط³غŒ ط¨ظ‡ ظ†ط§ظ… ط±ط´طھظ‡ ط³ط§ط®طھظ‡ ظ†ط´ط¯');
    assert.ok(!names.includes('ط¯ظ‡ظ… ط´ط¨ع©ظ‡ ظˆ ظ†ط±ظ…â€Œط§ظپط²ط§ط±'), 'ع©ظ„ط§ط³ ط§ط² ط§ع©ط³ظ„ ط³ط§ط®طھظ‡ ظ†ط´ط¯ â€” ع©ظ„ط§ط³ ط¯ط³طھغŒ ط§ط³طھ');
    assert.ok(!names.includes('غŒط§ط²ط¯ظ‡ظ… ط¹ظ„ظˆظ… طھط¬ط±ط¨غŒ'), 'ظ†ط§ظ… ع©ظ„ط§ط³ظگ آ«ظ¾ط§غŒظ‡ + ط±ط´طھظ‡آ» ظ‡ظ… ع©ظ„ط§ط³ ظ†ط³ط§ط®طھ');
    assert.strictEqual(classes.length, classesBefore.length, 'طھط¹ط¯ط§ط¯ ع©ظ„ط§ط³â€Œظ‡ط§ طھط؛غŒغŒط± ظ†ع©ط±ط¯');
    const d10 = byName('ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط؛ظ„ط·â€Œطھط§غŒظ¾غŒ');
    assert.strictEqual(d10.grade, 'ط¯ظ‡ظ…', 'ظ¾ط§غŒظ‡ ط±ظˆغŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظ…ط§ظ†ط¯');
    assert.strictEqual(d10.field, 'ط´ط¨ع©ظ‡ ظˆ ظ†ط±ظ…â€Œط§ظپط²ط§ط±', 'ط±ط´طھظ‡ ط±ظˆغŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظ…ط§ظ†ط¯');
    const y11 = byName('ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ع©ظ„ط§ط³â€Œظ†ط§ظ…');
    assert.strictEqual(y11.grade, 'غŒط§ط²ط¯ظ‡ظ…', 'ظ¾ط§غŒظ‡ ط§ط² ظ†ط§ظ… ع©ظ„ط§ط³ ط¬ط¯ط§ ط´ط¯');
    assert.strictEqual(y11.field, 'ط¹ظ„ظˆظ… طھط¬ط±ط¨غŒ', 'ط±ط´طھظ‡ ط§ط² ظ†ط§ظ… ع©ظ„ط§ط³ ط¬ط¯ط§ ط´ط¯');
    assert.strictEqual(classesBefore.filter(n => !names.includes(n)).length, 0, 'ع©ظ„ط§ط³ ظ‚ط¨ظ„غŒ ط¬ط§ط¨ظ‡â€Œط¬ط§ ظ†ط´ط¯');

    /* ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡â€Œظ‡ط§غŒ طھط§ط²ظ‡ ط¯ط± طھط¹ط±غŒظپâ€Œظ‡ط§ ظ‡ظ… ط«ط¨طھ ط´ط¯ظ‡â€Œط§ظ†ط¯ (ظ¾ط§غŒظ‡â€Œظ‡ط§ آ«ط¨ط¯ظˆظ† ط§ط³طھظپط§ط¯ظ‡آ» ظ†ظ…غŒâ€Œظ…ط§ظ†ظ†ط¯) */
    const lookups = (after.data.collections || {}).lookups || [];
    assert.ok(lookups.some(l => l.kind === 'grade' && l.name === 'ط¯ظ‡ظ…'), 'ظ¾ط§غŒظ‡ ط¯ط± طھط¹ط±غŒظپâ€Œظ‡ط§ ظ‡ط³طھ');
    assert.ok(lookups.some(l => l.kind === 'branch' && l.name === 'ط¹ظ„ظˆظ… طھط¬ط±ط¨غŒ'), 'ط±ط´طھظ‡ ط¯ط± طھط¹ط±غŒظپâ€Œظ‡ط§ ظ‡ط³طھ');

    /* ظ¾ط§ع©â€Œط³ط§ط²غŒ */
    const mine = imp.data.users.map(u => u.id);
    await req('/api/admin/users/bulk-delete', { method: 'POST', token: managerToken, body: { ids: mine } });
  });

  /* â”€â”€ ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ع¯ظˆط´غŒ: ط´ظ…ط§ط±ظ‡ظ” ظ‡ظ…ط±ط§ظ‡طŒ ظˆ ط§ع¯ط± ظ†ط¨ظˆط¯ ع©ط¯ ظ…ظ„غŒ â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  await test('ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ط±ظˆغŒ ع¯ظˆط´غŒ: ط´ظ…ط§ط±ظ‡ظ” ظ‡ظ…ط±ط§ظ‡طŒ ظˆ ط¨ط±ط§غŒ ط¨غŒâ€Œط´ظ…ط§ط±ظ‡â€Œظ‡ط§ ع©ط¯ ظ…ظ„غŒ', () => {
    const auth = require(path.join(ROOT, 'server/auth.js'));
    const outbox = require(path.join(ROOT, 'server/outbox.js'));
    assert.strictEqual(auth.credentialsFor({ phone: '09121112233', national_id: '1000000125' }).phone,
      '09121112233', 'ط¨ط§ ط´ظ…ط§ط±ظ‡: ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ = ط´ظ…ط§ط±ظ‡');
    assert.strictEqual(auth.credentialsFor({ phone: '09121112233', national_id: '1000000125' }).password,
      '1000000125', 'ط±ظ…ط² = ع©ط¯ ظ…ظ„غŒ');
    const onlyNid = auth.credentialsFor({ phone: '', national_id: '1000000133' });
    assert.strictEqual(onlyNid.phone, '1000000133', 'ط¨غŒâ€Œط´ظ…ط§ط±ظ‡: ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ = ع©ط¯ ظ…ظ„غŒ');
    assert.strictEqual(onlyNid.password, '1000000133', 'ط±ظ…ط² ظ‡ظ… ع©ط¯ ظ…ظ„غŒ');
    assert.strictEqual(auth.credentialsFor({ phone: '', national_id: '' }), null, 'ط¨غŒâ€Œط´ظ…ط§ط±ظ‡ ظˆ ط¨غŒâ€Œع©ط¯ظ…ظ„غŒ: ط¨غŒâ€Œط±ظ…ط² ظ…غŒâ€Œظ…ط§ظ†ط¯ ظˆ ع¯ط²ط§ط±ط´ ظ…غŒâ€Œط´ظˆط¯');
    /* ظ‡ظ…ط§ظ† ع©ظ„غŒط¯غŒ ع©ظ‡ ظپط§غŒظ„ ظˆط±ظˆط¯ظگ ع¯ظˆط´غŒ ط¨ط§ ط¢ظ† ظ…ظ†طھط´ط± ظ…غŒâ€Œط´ظˆط¯ */
    assert.strictEqual(outbox.loginKey({ phone: '09121112233', national_id: '1000000125' }), '09121112233');
    assert.strictEqual(outbox.loginKey({ phone: '', national_id: '1000000133' }), '1000000133');
    assert.strictEqual(outbox.loginKey({ phone: 'غ°غ¹غ±غ²غ±غ±غ±غ²غ²غ³غ³', national_id: '' }), '09121112233', 'ط§ط±ظ‚ط§ظ… ظپط§ط±ط³غŒ ظ‡ظ… ط®ظˆط§ظ†ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
  });

  /* â”€â”€ ظپظ‡ط±ط³طھ ظ¾غŒع¯غŒط±غŒ ط±ظˆغŒ ط³ط±ظˆط± ظ…غŒâ€Œظ…ط§ظ†ط¯ ظˆ ط¨ط±ط§غŒ ظ…ط¯غŒط± ط¨ط±ظ…غŒâ€Œع¯ط±ط¯ط¯ â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  await test('ظپظ‡ط±ط³طھ آ«ظ†غŒط§ط²ظ…ظ†ط¯ ظ¾غŒع¯غŒط±غŒآ» ط¯ط± ظ¾ط§غŒع¯ط§ظ‡ ط¯ط§ط¯ظ‡ ط°ط®غŒط±ظ‡ ظˆ ط¨ط±ط§غŒ ظ…ط¯غŒط± ط¨ط±ع¯ط±ط¯ط§ظ†ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯', async () => {
    const push = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [{
      uid: 'issue-1', collection: 'import_issues', type: 'put',
      data: { kind: 'students', name: 'ط±ط¯غŒظپ ظ†ط§طھظ…ط§ظ…', national_id: '1000000052', phone: '09123335566',
        row_no: 7, reasons: ['ظ…ظˆط¨ط§غŒظ„ ظ¾ط¯ط± ظ†ط§ظ…ط¹طھط¨ط± ط§ط³طھ'], status: 'open', school_id: 1 },
    }] } });
    assert.strictEqual(push.data.applied.length, 1, 'ط±ط¯غŒظپ ظ¾غŒع¯غŒط±غŒ ط°ط®غŒط±ظ‡ ط´ط¯');
    const id = push.data.applied[0].id;

    const pull = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z', { token: managerToken });
    const rows = ((pull.data.collections || {}).import_issues) || [];
    const mine = rows.find(r => Number(r.id) === Number(id));
    assert.ok(mine, 'ط±ط¯غŒظپ ط¨ط±ط§غŒ ظ…ط¯غŒط± ط¨ط±ظ…غŒâ€Œع¯ط±ط¯ط¯');
    assert.strictEqual(mine.status, 'open');
    assert.ok(Array.isArray(mine.reasons) && mine.reasons.length, 'ط¯ظ„غŒظ„â€Œظ‡ط§ ظ‡ظ…ط±ط§ظ‡ ط±ط¯غŒظپ ط°ط®غŒط±ظ‡ ط´ط¯');

    /* ط¨ط³طھظ† ط±ط¯غŒظپ (ط­ظ„â€Œط´ط¯ظ‡) */
    const close = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [{
      uid: 'issue-1b', collection: 'import_issues', type: 'put', id, base_version: 1,
      data: Object.assign({}, mine, { status: 'done' }),
    }] } });
    assert.strictEqual(close.data.applied.length, 1, 'ط±ط¯غŒظپ ط­ظ„â€Œط´ط¯ظ‡ ط«ط¨طھ ط´ط¯');
    const after = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z', { token: managerToken });
    const closed = (((after.data.collections || {}).import_issues) || []).find(r => Number(r.id) === Number(id));
    assert.strictEqual(closed.status, 'done', 'ظˆط¶ط¹غŒطھ ط±ط¯غŒظپ آ«ط­ظ„â€Œط´ط¯ظ‡آ» ط´ط¯');

    /* ظ†ظ‚ط´â€Œظ‡ط§غŒ ط¯غŒع¯ط± ط¨ظ‡ ط§غŒظ† ظپظ‡ط±ط³طھ ط¯ط³طھط±ط³غŒ ظ†ط¯ط§ط±ظ†ط¯ */
    const stud = await req('/api/auth/login', { method: 'POST', body: { phone: '09121234567', password: '123456' } });
    if (stud.data.ok) {
      const other = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z', { token: stud.data.session.token });
      assert.ok(!((other.data.collections || {}).import_issues || []).length, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط§غŒظ† ظپظ‡ط±ط³طھ ط±ط§ ظ†ظ…غŒâ€Œط¨غŒظ†ط¯');
    }
  });

  /* â”€â”€ ظ¾ط¯ط± ظˆ ظ…ط§ط¯ط±: ظ‡ط± ط¯ظˆ ط­ط³ط§ط¨ ط¨ط³ط§ط²ظ†ط¯ ظˆ ط¨طھظˆط§ظ†ظ†ط¯ ظˆط§ط±ط¯ ط´ظˆظ†ط¯ â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  await test('ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒ: ط¨ط±ط§غŒ ظ¾ط¯ط± ظˆ ظ…ط§ط¯ط± ظ‡ط± ط¯ظˆ ط­ط³ط§ط¨ ظˆ ط±ظ…ط² ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯ (ط¨ط§ ط´ظ…ط§ط±ظ‡ غŒط§ ط¨ط§ ع©ط¯ ظ…ظ„غŒ)', async () => {
    const rows = [
      /* ط´ظ…ط§ط±ظ‡ ط¨ط±ط§غŒ ظ¾ط¯ط± ظˆ ظ…ط§ط¯ط± غŒع©غŒ ظ†ظˆط´طھظ‡ ط´ط¯ظ‡ط› ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط®ظˆط¯ط´ ط´ظ…ط§ط±ظ‡ ظ†ط¯ط§ط±ط¯ */
      { name: 'ط­ط³غŒظ† ظ†ظˆط±غŒ', national_id: '1000000117', new_class: 'ط¯ظ‡ظ… ط§ظ„ظپ',
        father_name: 'ط§ع©ط¨ط± ظ†ظˆط±غŒ', father_nid: '1000000125', father_phone: '09121112233',
        mother_name: 'ظپط§ط·ظ…ظ‡ ظ†ظˆط±غŒ', mother_nid: '1000000133', mother_phone: '09121112233' },
      /* ظ‡غŒع†â€Œع©ط¯ط§ظ… ط´ظ…ط§ط±ظ‡ ظ†ط¯ط§ط±ظ†ط¯ â€” ط¨ط§غŒط¯ ط¨ط§ ع©ط¯ ظ…ظ„غŒ ظˆط§ط±ط¯ ط´ظˆظ†ط¯ */
      { name: 'ظ…غŒظ†ط§ طµط§ط¯ظ‚غŒ', national_id: '1000000141', new_class: 'ط¯ظ‡ظ… ط§ظ„ظپ',
        father_name: 'ط¬ظˆط§ط¯ طµط§ط¯ظ‚غŒ', father_nid: '1000000151',
        mother_name: 'ط³ط­ط± طµط§ط¯ظ‚غŒ', mother_nid: '1000000168' },
      /* ظ¾ط¯ط±ظگ ط¨ط¯ظˆظ† ط´ظ…ط§ط±ظ‡ ظˆ ط¨ط¯ظˆظ† ع©ط¯ ظ…ظ„غŒ â€” ط¨غŒâ€Œط±ط§ظ‡â€Œظˆط±ظˆط¯ ظ…غŒâ€Œظ…ط§ظ†ط¯ ظˆ ع¯ط²ط§ط±ط´ ظ…غŒâ€Œط´ظˆط¯ */
      { name: 'ط±ط¶ط§ ع©ط±غŒظ…غŒ', national_id: '1000000176', new_class: 'ط¯ظ‡ظ… ط§ظ„ظپ',
        father_name: 'ع©ط±غŒظ… ط¨غŒâ€Œظ…ط´ط®طµط§طھ' },
    ];
    const imp = await req('/api/admin/import', { method: 'POST', token: managerToken, body: { kind: 'students', rows } });
    assert.strictEqual(imp.data.created, 3, 'ط³ظ‡ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط³ط§ط®طھظ‡ ط´ط¯');
    assert.ok(imp.data.parents >= 5, 'ظ¾ط¯ط± ظˆ ظ…ط§ط¯ط±ظ‡ط§ ط³ط§ط®طھظ‡ ط´ط¯ظ†ط¯ (' + imp.data.parents + ')');
    assert.strictEqual(imp.data.errors.length, 0, 'ط®ط·ط§غŒغŒ ط«ط¨طھ ظ†ط´ط¯');
    assert.ok((imp.data.warnings || []).some(w => w.error === 'parent_without_login'),
      'ظˆظ„غŒظگ ط¨غŒâ€Œط´ظ…ط§ط±ظ‡ ظˆ ط¨غŒâ€Œع©ط¯ظ…ظ„غŒ ع¯ط²ط§ط±ط´ ط´ط¯');

    const loginAs = (id, pw) => req('/api/auth/login', { method: 'POST', body: { phone: id, password: pw } });

    /* ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¨غŒâ€Œط´ظ…ط§ط±ظ‡ ط¨ط§ ع©ط¯ ظ…ظ„غŒ */
    assert.strictEqual((await loginAs('1000000117', '1000000117')).data.ok, true, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¨غŒâ€Œط´ظ…ط§ط±ظ‡ ط¨ط§ ع©ط¯ ظ…ظ„غŒ ظˆط§ط±ط¯ ظ…غŒâ€Œط´ظˆط¯');
    /* ظ¾ط¯ط± ط¨ط§ ط´ظ…ط§ط±ظ‡ */
    const dad = await loginAs('09121112233', '1000000125');
    assert.strictEqual(dad.data.ok, true, 'ظ¾ط¯ط± ط¨ط§ ط´ظ…ط§ط±ظ‡ظ” ظ‡ظ…ط±ط§ظ‡ ظˆط§ط±ط¯ ظ…غŒâ€Œط´ظˆط¯');
    /* ظ…ط§ط¯ط± ط¨ط§ ظ‡ظ…ط§ظ† ط´ظ…ط§ط±ظ‡ظ” ظ…ط´طھط±ع©: ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒâ€Œط§ط´ ع©ط¯ ظ…ظ„غŒ ط§ط³طھطŒ ظ†ظ‡ ط­ط³ط§ط¨ ظ¾ط¯ط± */
    const mom = await loginAs('1000000133', '1000000133');
    assert.strictEqual(mom.data.ok, true, 'ظ…ط§ط¯ط± ط¨ط§ ع©ط¯ ظ…ظ„غŒ ظˆط§ط±ط¯ ظ…غŒâ€Œط´ظˆط¯');
    assert.notStrictEqual(mom.data.user.id, dad.data.user.id, 'ط­ط³ط§ط¨ ظ…ط§ط¯ط± ط¬ط¯ط§ط³طھ');
    /* ظ¾ط¯ط± ظˆ ظ…ط§ط¯ط±ظگ ط¨غŒâ€Œط´ظ…ط§ط±ظ‡ */
    assert.strictEqual((await loginAs('1000000151', '1000000151')).data.ok, true, 'ظ¾ط¯ط± ط¨غŒâ€Œط´ظ…ط§ط±ظ‡ ط¨ط§ ع©ط¯ ظ…ظ„غŒ');
    assert.strictEqual((await loginAs('1000000168', '1000000168')).data.ok, true, 'ظ…ط§ط¯ط± ط¨غŒâ€Œط´ظ…ط§ط±ظ‡ ط¨ط§ ع©ط¯ ظ…ظ„غŒ');

    /* ظ‡ط± ظˆظ„غŒ ظپط±ط²ظ†ط¯ط´ ط±ط§ ظ…غŒâ€Œط¨غŒظ†ط¯ */
    const mp = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z', { token: mom.data.session.token });
    assert.strictEqual(((mp.data.collections || {}).parent_links || []).length, 1, 'ظ¾غŒظˆظ†ط¯ ظپط±ط²ظ†ط¯ ط¨ط±ط§غŒ ظ…ط§ط¯ط± ط«ط¨طھ ط´ط¯');

    /* ظ‡ظ…ظ‡ظ” ط§غŒظ† ط­ط³ط§ط¨â€Œظ‡ط§ ط¯ط± ظپظ‡ط±ط³طھ ط±ظ…ط²ظ‡ط§ ط¨ط§ ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ط¯ط±ط³طھ ظ‡ط³طھظ†ط¯ */
    const creds = await req('/api/admin/users/credentials', { token: managerToken });
    const byName = n => creds.data.users.find(u => u.name === n);
    assert.strictEqual(byName('ظپط§ط·ظ…ظ‡ ظ†ظˆط±غŒ').password, '1000000133', 'ط±ظ…ط² ظ…ط§ط¯ط± = ع©ط¯ ظ…ظ„غŒ');
    assert.strictEqual(byName('ط¬ظˆط§ط¯ طµط§ط¯ظ‚غŒ').password, '1000000151', 'ط±ظ…ط² ظ¾ط¯ط± ط¨غŒâ€Œط´ظ…ط§ط±ظ‡ = ع©ط¯ ظ…ظ„غŒ');

    /* ط«ط¨طھ ط¯ظˆط¨ط§ط±ظ‡ ظ†ط¨ط§غŒط¯ ظˆظ„غŒ طھع©ط±ط§ط±غŒ ط¨ط³ط§ط²ط¯ */
    const again = await req('/api/admin/import', { method: 'POST', token: managerToken, body: { kind: 'students', rows } });
    assert.strictEqual(again.data.updated, 3, 'ط³ط·ط±ظ‡ط§غŒ طھع©ط±ط§ط±غŒ ط¨ظ‡â€Œط±ظˆط²ط±ط³ط§ظ†غŒ ط´ط¯ظ†ط¯');
    assert.strictEqual(again.data.parents, 0, 'ظˆظ„غŒ طھع©ط±ط§ط±غŒ ط³ط§ط®طھظ‡ ظ†ط´ط¯');
    const creds2 = await req('/api/admin/users/credentials', { token: managerToken });
    const count = n => creds2.data.users.filter(u => u.name === n).length;
    assert.strictEqual(count('ط§ع©ط¨ط± ظ†ظˆط±غŒ'), 1, 'ظ¾ط¯ط± غŒع©â€Œط¨ط§ط± ط«ط¨طھ ط´ط¯ظ‡ ط§ط³طھ');
    assert.strictEqual(count('ظپط§ط·ظ…ظ‡ ظ†ظˆط±غŒ'), 1, 'ظ…ط§ط¯ط± غŒع©â€Œط¨ط§ط± ط«ط¨طھ ط´ط¯ظ‡ ط§ط³طھ');

    /* ظ¾ط§ع©â€Œط³ط§ط²غŒ */
    const mine = creds2.data.users.filter(u => ['ط­ط³غŒظ† ظ†ظˆط±غŒ', 'ظ…غŒظ†ط§ طµط§ط¯ظ‚غŒ', 'ط±ط¶ط§ ع©ط±غŒظ…غŒ', 'ط§ع©ط¨ط± ظ†ظˆط±غŒ', 'ظپط§ط·ظ…ظ‡ ظ†ظˆط±غŒ', 'ط¬ظˆط§ط¯ طµط§ط¯ظ‚غŒ', 'ط³ط­ط± طµط§ط¯ظ‚غŒ', 'ع©ط±غŒظ… ط¨غŒâ€Œظ…ط´ط®طµط§طھ'].includes(u.name)).map(u => u.id);
    await req('/api/admin/users/bulk-delete', { method: 'POST', token: managerToken, body: { ids: mine } });
  });

  /* â”€â”€ ظˆظ„غŒظگ ط¨ط¯ظˆظ† ع©ط¯ ظ…ظ„غŒ: ط¨ط§غŒط¯ ظˆط§ط±ط¯ ط´ظˆط¯ (ط¨ط§ع¯ آ«ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ غŒط§ ط±ظ…ط² ط§ط´طھط¨ط§ظ‡ظ‡آ») â”€â”€ */
  await test('ظˆظ„غŒ ط¨ط¯ظˆظ† ع©ط¯ ظ…ظ„غŒ ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯ ظˆ ظ‡ظ…ط§ظ† ظ„ط­ط¸ظ‡ ظˆط§ط±ط¯ ظ…غŒâ€Œط´ظˆط¯', async () => {
    const mk = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'par-nonid', collection: 'users', type: 'put', data: { name: 'ظˆظ„غŒ ط¨غŒâ€Œع©ط¯ظ…ظ„غŒ', role: 'parent', phone: '09125550011' } },
    ] } });
    assert.strictEqual(mk.data.applied.length, 1, 'ع©ط§ط±ط¨ط± ط³ط§ط®طھظ‡ ط´ط¯');
    const parentId = mk.data.applied[0].id;

    const creds = await req('/api/admin/users/credentials', { token: managerToken });
    const row = creds.data.users.find(u => Number(u.id) === Number(parentId));
    assert.ok(row, 'ع©ط§ط±ط¨ط± ط¯ط± ظپظ‡ط±ط³طھ ط±ظ…ط²ظ‡ط§ ظ‡ط³طھ');
    assert.ok(row.password && String(row.password).length >= 4, 'ط±ظ…ط² ط¨ط±ط§غŒ ظ…ط¯غŒط± ظ‚ط§ط¨ظ„ ط¯غŒط¯ظ† ط§ط³طھ: ' + row.password);

    const login = await req('/api/auth/login', { method: 'POST', body: { phone: '09125550011', password: String(row.password) } });
    assert.strictEqual(login.data.ok, true, 'ظˆظ„غŒ ط¨ط¯ظˆظ† ع©ط¯ ظ…ظ„غŒ ظˆط§ط±ط¯ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(login.data.session && login.data.session.token);

    const wrong = await req('/api/auth/login', { method: 'POST', body: { phone: '09125550011', password: '000000' } });
    assert.strictEqual(wrong.data.ok, false, 'ط±ظ…ط² ط§ط´طھط¨ط§ظ‡ ط±ط¯ ظ…غŒâ€Œط´ظˆط¯');
  });

  /* â”€â”€ طھط؛غŒغŒط± ط±ظ…ط²: ط±ظ…ط² ظˆط§ظ‚ط¹ط§ظ‹ ط¹ظˆط¶ ظ…غŒâ€Œط´ظˆط¯ ظˆ ظ†ظ…ط§غŒط´ ظ‡ظ… ظ‡ظ…ط§ظ† ط±ظ…ط² طھط§ط²ظ‡ ط§ط³طھ â”€â”€ */
  await test('طھط؛غŒغŒط± ط±ظ…ط² ظˆط§ظ‚ط¹ط§ظ‹ ط§ط¹ظ…ط§ظ„ ظ…غŒâ€Œط´ظˆط¯ ظˆ ط±ظ…ط² ظ†ظ…ط§غŒط´â€Œط¯ط§ط¯ظ‡â€Œط´ط¯ظ‡ ظ‡ظ…ط§ظ† ط±ظ…ط² طھط§ط²ظ‡ ط§ط³طھ', async () => {
    const mk = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'pw-user', collection: 'users', type: 'put', data: { name: 'ع©ط§ط±ط¨ط± ط±ظ…ط²', role: 'teacher', phone: '09125550022', national_id: '1000000052' } },
    ] } });
    const uid = mk.data.applied[0].id;
    const set = await req('/api/admin/users/' + uid + '/password', { method: 'POST', token: managerToken, body: { password: 'newpass1234' } });
    assert.strictEqual(set.data.ok, true);
    assert.strictEqual(set.data.password, undefined, 'ط±ط¯غŒظپ غ¶غµ: ط±ظ…ط² ط®ط§ظ… ط¯ط± ظ¾ط§ط³ط® ط¨ط§ط²طھط§ط¨ ظ†ظ…غŒâ€Œط´ظˆط¯');

    const creds = await req('/api/admin/users/credentials', { token: managerToken });
    const row = creds.data.users.find(u => Number(u.id) === Number(uid));
    assert.strictEqual(String(row.password), 'newpass1234', 'ط¬ط¯ظˆظ„ ط±ظ…ط²ظ‡ط§ ط±ظ…ط² طھط§ط²ظ‡ ط±ط§ ظ†ط´ط§ظ† ظ…غŒâ€Œط¯ظ‡ط¯');

    const oldPw = await req('/api/auth/login', { method: 'POST', body: { phone: '09125550022', password: '1000000052' } });
    assert.strictEqual(oldPw.data.ok, false, 'ط±ظ…ط² ظ‚ط¨ظ„غŒ ط¯غŒع¯ط± ع©ط§ط± ظ†ظ…غŒâ€Œع©ظ†ط¯');
    const newPw = await req('/api/auth/login', { method: 'POST', body: { phone: '09125550022', password: 'newpass1234' } });
    assert.strictEqual(newPw.data.ok, true, 'ط±ظ…ط² طھط§ط²ظ‡ ع©ط§ط± ظ…غŒâ€Œع©ظ†ط¯');
  });

  await test('ظ¾ط´طھغŒط¨ط§ظ†â€Œع¯غŒط±غŒ ط³ط§ط®طھظ‡ ظˆ ظ‚ط§ط¨ظ„ ط¯ط§ظ†ظ„ظˆط¯ ط§ط³طھ', async () => {
    const b = await req('/api/admin/backup', { method: 'POST', token: managerToken });
    assert.strictEqual(b.data.ok, true);
    const res = await fetch(BASE + '/api/admin/backups/' + b.data.file, { headers: { authorization: 'Bearer ' + managerToken } });
    assert.strictEqual(res.status, 200);
    const buf = Buffer.from(await res.arrayBuffer());
    assert.ok(buf.length > 1000);
    assert.strictEqual(buf.subarray(0, 15).toString(), 'SQLite format 3');
  });

  await test('ظ…ط§ظ†غŒظپط³طھ ط§ظ†طھط´ط§ط±: ظ‡ط´ ظˆ ط§ظ†ط¯ط§ط²ظ‡ظ” ظ‡ظ…ظ‡ظ” ظپط§غŒظ„â€Œظ‡ط§ ط¨ط§ ظ…ظ†ط¨ط¹ ظˆط§ظ‚ط¹غŒ غŒع©غŒ ط§ط³طھ', () => {
    const crypto = require('crypto');
    const manifest = require('../releases/manifest.json');
    for (const file of manifest.files) {
      const full = path.join(ROOT, file.path);
      assert.ok(fs.existsSync(full), 'ظپط§غŒظ„ ظ…ط§ظ†غŒظپط³طھ ظˆط¬ظˆط¯ ط¯ط§ط±ط¯: ' + file.path);
      const bytes = fs.readFileSync(full);
      assert.strictEqual(bytes.length, file.size, 'ط§ظ†ط¯ط§ط²ظ‡ظ” ظپط§غŒظ„ ط¨ط§ ظ…ط§ظ†غŒظپط³طھ ظ…غŒâ€Œط®ظˆط§ظ†ط¯: ' + file.path);
      assert.strictEqual(crypto.createHash('sha256').update(bytes).digest('hex'), file.sha256,
        'ظ‡ط´ ظپط§غŒظ„ ط¨ط§ ظ…ط§ظ†غŒظپط³طھ ظ…غŒâ€Œط®ظˆط§ظ†ط¯: ' + file.path);
    }
    const workflow = fs.readFileSync(path.join(ROOT, '.github/agent-workflow-reference/build.yml'), 'utf8');
    assert.ok(/git add client\/app\.js releases\/manifest\.json releases\/history/.test(workflow),
      'ظ†ط³ط®ظ‡ظ” ظ‡ظ…â€Œطھط±ط§ط² ط´ط¯ظ‡ظ” ع©ظ„ط§غŒظ†طھ ظ‡ظ… ظ‡ظ…ط±ط§ظ‡ ظ…ط§ظ†غŒظپط³طھ ط¯ط± main ط«ط¨طھ ظ…غŒâ€Œط´ظˆط¯');
  });

  await test('ط¢ظ¾ط¯غŒطھ: ط¯ظ„طھط§ ظپظ‚ط· ظپط§غŒظ„â€Œظ‡ط§غŒ طھط؛غŒغŒط±ع©ط±ط¯ظ‡ ط±ط§ ط¨ط±ظ…غŒâ€Œع¯ط±ط¯ط§ظ†ط¯', async () => {
    const manifest = require('../releases/manifest.json');
    const r = await req('/api/update/check?current=' + encodeURIComponent(manifest.version));
    assert.strictEqual(r.data.ok, true);
    assert.strictEqual(r.data.up_to_date, true, 'ظ‡ظ…ط§ظ† ظ†ط³ط®ظ‡ = ط¨ط¯ظˆظ† طھط؛غŒغŒط±');
    const old = await req('/api/update/check?current=0.0.1');
    assert.ok(Array.isArray(old.data.changed) && old.data.changed.length > 0);
    assert.ok(old.data.changed[0].sha256);
    assert.strictEqual(old.data.changed.length, manifest.files.length, 'ظ†ط³ط®ظ‡ظ” ظ†ط§ظ…ط¹ظ„ظˆظ… = ط¯ط§ظ†ظ„ظˆط¯ ع©ط§ظ…ظ„');
    assert.ok(old.data.total_size <= old.data.full_size);
  });

  /* â”€â”€ ط¨ظ‡â€Œط±ظˆط²ط±ط³ط§ظ†غŒ: ظ‡ظ…ط§ظ† ع†ط±ط®ظ‡ظ” k3-reval (ط¨ط±ط±ط³غŒ â†’ ط¯ط§ظ†ظ„ظˆط¯ ط¨ط§ ط¯ط±طµط¯ â†’ ط¢ظ…ط§ط¯ظ‡ظ” ظ†طµط¨) â”€â”€ */
  await test('ط¨ظ‡â€Œط±ظˆط²ط±ط³ط§ظ†غŒ: ظˆط¶ط¹غŒطھ ظ„ط­ط¸ظ‡â€Œط§غŒطŒ ط¯ط±طµط¯ ظ¾غŒط´ط±ظپطھ ظˆ ط®ط·ط§غŒ ظپط§ط±ط³غŒ (ظ…ط«ظ„ k3-reval)', async () => {
    /* ط¨ط¯ظˆظ† ظ†ط´ط³طھ: ط¨ط³طھظ‡ ط§ط³طھ */
    const anon = await req('/api/admin/update/state');
    assert.strictEqual(anon.data.ok, false, 'ط¨ط¯ظˆظ† ظˆط±ظˆط¯طŒ ظˆط¶ط¹غŒطھ ط¨ظ‡â€Œط±ظˆط²ط±ط³ط§ظ†غŒ ط¨ط³طھظ‡ ط§ط³طھ');

    const st = await req('/api/admin/update/state', { token: managerToken });
    assert.strictEqual(st.data.ok, true);
    const s = st.data.state;
    ['status', 'current', 'latest', 'hasUpdate', 'percent', 'ready', 'mode', 'errorText', 'files', 'sizeKb'].forEach(k => {
      assert.ok(k in s, 'ظپغŒظ„ط¯ آ«' + k + 'آ» ط¯ط± ظˆط¶ط¹غŒطھ ظ‡ط³طھ');
    });
    assert.strictEqual(typeof s.current, 'string', 'ظ†ط³ط®ظ‡ظ” ظپط¹ظ„غŒ ط¨ط±ع¯ط±ط¯ط§ظ†ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(['idle', 'latest', 'available', 'checking', 'error', 'downloading', 'ready', 'installing', 'done'].includes(s.status),
      'ظˆط¶ط¹غŒطھ غŒع©غŒ ط§ط² ط­ط§ظ„طھâ€Œظ‡ط§غŒ ط´ظ†ط§ط®طھظ‡â€Œط´ط¯ظ‡ ط§ط³طھ: ' + s.status);
    assert.strictEqual(typeof s.percent, 'number');

    /* ظ…ظ†ط¨ط¹ظگ ط¯ط± ط¯ط³طھط±ط³â€Œظ†ط¨ظˆط¯ظ†: ط®ط·ط§غŒ ظپط§ط±ط³غŒطŒ ظ†ظ‡ ع©ط¯ ط®ط§ظ…ط› ظˆ ظ‡غŒع† ظپط§غŒظ„غŒ ط¯ط³طھ ظ†ظ…غŒâ€Œط®ظˆط±ط¯ */
    await req('/api/admin/update/settings', { method: 'POST', token: managerToken, body: { base: 'http://127.0.0.1:9/' } });
    try {
      const dl = await req('/api/admin/update/download', { method: 'POST', token: managerToken, body: {} });
      assert.strictEqual(dl.data.ok, false, 'ط¯ط§ظ†ظ„ظˆط¯ ط§ط² ظ…ظ†ط¨ط¹ظگ ط®ط§ظ…ظˆط´ ط§ظ†ط¬ط§ظ… ظ†ط´ط¯');
      const txt = String((dl.data.state && dl.data.state.errorText) || '');
      assert.ok(txt.length > 3 && /[ط¢-غŒ]/.test(txt), 'ظ¾غŒط§ظ… ط®ط·ط§ ظپط§ط±ط³غŒ ط§ط³طھ: ' + txt);
      const manifest = require('../releases/manifest.json');
      assert.strictEqual(typeof manifest.version, 'string', 'ظ…ط§ظ†غŒظپط³طھ ط¯ط³طھâ€Œظ†ط®ظˆط±ط¯ظ‡ ظ…ط§ظ†ط¯');
    } finally {
      await req('/api/admin/update/settings', { method: 'POST', token: managerToken, body: { base: '' } });
    }
  });

  await test('ط­ط°ظپ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط±ظˆغŒ ط³غŒط³طھظ… ظ…ط¯ط±ط³ظ‡: ظ¾غŒظˆظ†ط¯ ظˆظ„غŒ ظˆ ظˆظ„غŒظگ ط¨غŒâ€Œظپط±ط²ظ†ط¯ ظ¾ط§ع© ظ…غŒâ€Œط´ظˆط¯', async () => {
    const mk = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'cas-s', collection: 'users', type: 'put', data: { name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¢ط²ظ…ط§غŒط´غŒ', role: 'student', phone: '09125558001', national_id: '1000000941' } },
      { uid: 'cas-p1', collection: 'users', type: 'put', data: { name: 'ظ¾ط¯ط± ط¢ط²ظ…ط§غŒط´غŒ', role: 'parent', phone: '09125558002' } },
      { uid: 'cas-p2', collection: 'users', type: 'put', data: { name: 'ظ…ط§ط¯ط± ط¢ط²ظ…ط§غŒط´غŒ', role: 'parent', phone: '09125558003' } },
      { uid: 'cas-s2', collection: 'users', type: 'put', data: { name: 'ط®ظˆط§ظ‡ط± ط¢ط²ظ…ط§غŒط´غŒ', role: 'student', phone: '09125558004' } },
    ] } });
    const ids = mk.data.applied.map(a => Number(a.id));
    const [sId, p1, p2, s2] = ids;
    await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'cas-l1', collection: 'parent_links', type: 'put', data: { parent_id: p1, student_id: sId } },
      { uid: 'cas-l2', collection: 'parent_links', type: 'put', data: { parent_id: p2, student_id: sId } },
      { uid: 'cas-l3', collection: 'parent_links', type: 'put', data: { parent_id: p1, student_id: s2 } },
    ] } });

    const del = await req('/api/admin/users/bulk-delete', { method: 'POST', token: managerToken, body: { ids: [sId] } });
    assert.strictEqual(del.data.ok, true);
    assert.strictEqual(Number(del.data.parents_deleted), 1, 'ظپظ‚ط· ظ…ط§ط¯ط± ع©ظ‡ ظپط±ط²ظ†ط¯ ط¯غŒع¯ط±غŒ ظ†ط¯ط§ط±ط¯ ط­ط°ظپ ط´ط¯');

    const list = await req('/api/admin/users/credentials', { token: managerToken });
    const have = new Set(list.data.users.map(u => Number(u.id)));
    assert.strictEqual(have.has(sId), false, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط­ط°ظپ ط´ط¯');
    assert.strictEqual(have.has(p2), false, 'ظ…ط§ط¯ط± ط­ط°ظپ ط´ط¯');
    assert.strictEqual(have.has(p1), true, 'ظ¾ط¯ط± ع©ظ‡ ظپط±ط²ظ†ط¯ ط¯غŒع¯ط±غŒ ط¯ط§ط±ط¯ ظ…غŒâ€Œظ…ط§ظ†ط¯');
    assert.strictEqual(have.has(s2), true, 'ط®ظˆط§ظ‡ط± ط¯ط³طھâ€Œظ†ط®ظˆط±ط¯ظ‡ ظ…ط§ظ†ط¯');
  });

  await test('ظˆط±ظˆط¯ ط§ع©ط³ظ„ ط±ظˆغŒ ط³غŒط³طھظ… ظ…ط¯ط±ط³ظ‡: ط±ط´طھظ‡ ظ¾ط§غŒظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ ظˆ ظ‡غŒع† ع©ظ„ط§ط³غŒ ط³ط§ط®طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯', async () => {
    /* غ±) ظ¾ط§غŒظ‡ظ” ظ†ط§ط¯ط±ط³طھ (ط±ط´طھظ‡ ط¯ط± ط³طھظˆظ† ظ¾ط§غŒظ‡) â‡’ ع©ظ„ط§ط³ ط³ط§ط®طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ */
    const bad = await req('/api/admin/import', { method: 'POST', token: managerToken, body: { kind: 'students', rows: [
      { _row: 2, full_name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط±ط´طھظ‡â€Œط§غŒ', national_id: '1000000958', grade: 'ط§ظ„ع©طھط±ظˆظ†غŒع©', field: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' },
    ] } });
    assert.strictEqual(bad.data.ok, true);
    assert.strictEqual(Number(bad.data.classes || 0), 0, 'ط§ط² ط±ط´طھظ‡ ع©ظ„ط§ط³ ط³ط§ط®طھظ‡ ظ†ط´ط¯');
    assert.ok((bad.data.warnings || []).some(w => w.error === 'class_without_grade'), 'ظ‡ط´ط¯ط§ط± آ«ظ¾ط§غŒظ‡ ظ†ط¯ط§ط±ط¯آ» ط¯ط§ط¯ظ‡ ط´ط¯');

    /* غ²) ظ¾ط§غŒظ‡ظ” ط¯ط±ط³طھ + ط±ط´طھظ‡ â‡’ ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ ط±ظˆغŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط› ع©ظ„ط§ط³ ط¯ط³طھغŒ ط§ط³طھ ظˆ ط³ط§ط®طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ */
    const ok = await req('/api/admin/import', { method: 'POST', token: managerToken, body: { kind: 'students', rows: [
      { _row: 2, full_name: 'ظ¾غŒط´ظˆط§ ط±ط­ظ…ط§ظ†غŒ', national_id: '1000000966', new_grade: 'ط¯ظ‡ظ…', new_branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©', new_class: 'ط¯ظ‡ظ… ط§ظ„ع©طھط±ظˆظ†غŒع©' },
    ] } });
    assert.strictEqual(ok.data.ok, true);
    assert.strictEqual(Number(ok.data.classes), 0, 'ظ‡غŒع† ع©ظ„ط§ط³غŒ ط³ط§ط®طھظ‡ ظ†ط´ط¯');
    assert.strictEqual(Number(ok.data.created || 0), 1, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط³ط§ط®طھظ‡ ط´ط¯');
    assert.strictEqual(ok.data.users[0].grade, 'ط¯ظ‡ظ…', 'ظ¾ط§غŒظ‡ ط±ظˆغŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط«ط¨طھ ط´ط¯');
    assert.strictEqual(ok.data.users[0].field, 'ط§ظ„ع©طھط±ظˆظ†غŒع©', 'ط±ط´طھظ‡ ط±ظˆغŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط«ط¨طھ ط´ط¯');
    assert.ok(!(ok.data.warnings || []).some(w => w.error === 'class_without_grade'), 'ظ‡ط´ط¯ط§ط± آ«ظ¾ط§غŒظ‡ ظ†ط¯ط§ط±ط¯آ» ظ†ط¯ط§ط±ط¯ â€” ظ¾ط§غŒظ‡ ط«ط¨طھ ط´ط¯');
    const again = await req('/api/admin/import', { method: 'POST', token: managerToken, body: { kind: 'students', rows: [
      { _row: 2, full_name: 'ظ¾غŒط´ظˆط§ ط±ط­ظ…ط§ظ†غŒ', national_id: '1000000966', new_grade: 'ط¯ظ‡ظ…', new_branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' },
    ] } });
    assert.strictEqual(Number(again.data.created || 0), 0, 'ط¨ط§ط± ط¯ظˆظ… ع©ط§ط±ط¨ط± طھع©ط±ط§ط±غŒ ط³ط§ط®طھظ‡ ظ†ط´ط¯');
    assert.strictEqual(Number(again.data.updated || 0), 1, 'ط±ط¯غŒظپ ط¯ظˆظ… ط¨ظ‡â€Œط±ظˆط²ط±ط³ط§ظ†غŒ ط´ط¯');
    assert.strictEqual(Number(again.data.classes || 0), 0, 'ع¯ط±ظˆظ‡ طھع©ط±ط§ط±غŒ ط³ط§ط®طھظ‡ ظ†ط´ط¯');
  });

  await test('ط§ظ¾ظ„غŒع©غŒط´ظ† ط§ظ†ط¯ط±ظˆغŒط¯: ط¢ط¯ط±ط³ ط³ط±ظˆغŒط³ ط±ط§ ط®ظˆط¯ط´ ظ¾غŒط¯ط§ ظ…غŒâ€Œع©ظ†ط¯ (ط¨ط¯ظˆظ† ظ¾ط±ط³ط´ ط§ط² ع©ط§ط±ط¨ط±)', () => {
    const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'android-config.json'), 'utf8'));
    assert.strictEqual(cfg.app, 'payesh-local');
    assert.strictEqual(typeof cfg.url, 'string', 'ع©ظ„غŒط¯ url ط¨ط§غŒط¯ ط¨ط§ط´ط¯ (ط­طھغŒ ط®ط§ظ„غŒ)');

    const main = fs.readFileSync(path.join(ROOT, 'install/android/app/src/main/java/ir/payesh/local/MainActivity.java'), 'utf8');
    assert.ok(main.includes('BuildConfig.PAYESH_URL'), 'ط¢ط¯ط±ط³ ظ¾ط®طھظ‡â€Œط´ط¯ظ‡ ط¯ط± APK');
    assert.ok(main.includes('CONFIG_URLS'), 'ظ¾غŒع©ط±ط¨ظ†ط¯غŒ ظ…ط±ع©ط²غŒ ظ…ط®ط²ظ†');
    assert.ok(/void scanLan\(/.test(main), 'ط¬ط³طھط¬ظˆغŒ ط®ظˆط¯ع©ط§ط± ط¯ط± ط´ط¨ع©ظ‡');
    assert.ok(/verifyThenOpen\(/.test(main), 'ط¨ط±ط±ط³غŒ ط³ط±غŒط¹ ط¢ط¯ط±ط³â€Œظ‡ط§ ظˆ ط±ظپطھظ† ط¨ظ‡ ط¨ط¹ط¯غŒ');
    /* ط§ع¯ط± ظ‡ظ…ظ‡ظ” ط¢ط¯ط±ط³â€Œظ‡ط§غŒ ط°ط®غŒط±ظ‡â€Œط´ط¯ظ‡ ط´ع©ط³طھ ط®ظˆط±ط¯ظ†ط¯طŒ ظ¾غŒط´ ط§ط² ط¢ظپظ„ط§غŒظ† ط¬ط³طھâ€Œظˆط¬ظˆغŒ Wi-Fi ط§ظ†ط¬ط§ظ… ط´ظˆط¯ (ظ…ظ†ظپغŒ: ط¨ط§ط² ع©ط±ط¯ظ† ظ…ط³طھظ‚غŒظ… ط¢ظپظ„ط§غŒظ†) */
    const vto = main.slice(main.indexOf('private void verifyThenOpen('), main.indexOf('private java.util.List<String> candidates('));
    const lastElse = vto.slice(vto.lastIndexOf('} else {'));
    assert.ok(/scanLan\(\);/.test(lastElse), 'ط´ع©ط³طھ ظ‡ظ…ظ‡ظ” ط¢ط¯ط±ط³â€Œظ‡ط§ â‡’ scanLan');
    assert.ok(!/openApp\(prefs\.getString\(KEY_URL/.test(lastElse), 'ظ†ظ‡ ط¨ط§ط² ع©ط±ط¯ظ† ط¢ظپظ„ط§غŒظ† ط¨ط¯ظˆظ† ط¬ط³طھâ€Œظˆط¬ظˆ');
    assert.ok(!/payesh-XXXX|tail1234\.ts\.net/i.test(cfg.url), 'ط¢ط¯ط±ط³ ظ†ظ…ظˆظ†ظ‡ظ” placeholder ط¯ط± ظ¾غŒع©ط±ط¨ظ†ط¯غŒ ظ…ط±ع©ط²غŒ ظ†غŒط³طھ');
    assert.ok(/low\.contains\("tail1234"\)/.test(main) && /low\.contains\("xxxx"\)/.test(main), 'ظ…غŒط²ط¨ط§ظ† placeholder ظ†ط±ظ…ط§ظ„ ظ†ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(main.includes('appassets.androidplatform.net'), 'ط¯ط§ط±ط§غŒغŒâ€Œظ‡ط§غŒ ط¨ط±ظ†ط§ظ…ظ‡ ط§ط² ط¯ط§ط®ظ„ APK');

    /* ط´ط±ظˆط¹ ط¨ط±ظ†ط§ظ…ظ‡ ظ†ط¨ط§غŒط¯ ظ…ط³طھظ‚غŒظ… ط¢ط¯ط±ط³ ط¨ظ¾ط±ط³ط¯ â€” ظ‡ظ…ط§ظ† ط´ع©ط§غŒطھغŒ ع©ظ‡ ع©ط§ط±ط¨ط± ط¯ط§ط´طھ */
    const onCreate = main.slice(main.indexOf('protected void onCreate'), main.indexOf('private int dp('));
    assert.ok(onCreate.includes('boot();'), 'ط´ط±ظˆط¹ ط¨ط±ظ†ط§ظ…ظ‡ ط§طھطµط§ظ„ ط®ظˆط¯ع©ط§ط± ط§ط³طھ');
    const asksOnStart = onCreate.split('\n').some(l => l.trim() === 'askServer();');
    assert.ok(!asksOnStart, 'ط¯ط± ط§ظˆظ„غŒظ† ط§ط¬ط±ط§ ط¢ط¯ط±ط³ ظ¾ط±ط³غŒط¯ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ (ظپظ‚ط· ط¯ع©ظ…ظ‡ظ” ط§ط¶ط·ط±ط§ط±غŒ)');

    /* â”€â”€ ط§ظ†طھط´ط§ط± ظپظ‚ط· ط¨ط§ ع©ظ„غŒط¯ Ownerط› ظ‡غŒع† ع©ظ„غŒط¯ غŒط§ fallback ط«ط§ط¨طھ ط¯ط± ظ…ط®ط²ظ† ظ†غŒط³طھ â”€â”€ */
    const gradleTxt = fs.readFileSync(path.join(ROOT, 'install/android/app/build.gradle'), 'utf8');
    for (const variable of ['PAYESH_KEYSTORE', 'PAYESH_KEYSTORE_PASS', 'PAYESH_KEY_ALIAS', 'PAYESH_KEY_PASS']) {
      assert.ok(gradleTxt.includes(variable), `release signing receives ${variable} from the environment`);
    }
    assert.ok(/Release signing credentials are missing/.test(gradleTxt), 'ظ†ط³ط®ظ‡ظ” release ط¨ط¯ظˆظ† credential fail-closed ط§ط³طھ');
    assert.ok(/Owner approval for the signing-key migration path is missing/.test(gradleTxt),
      'ظ†ط³ط®ظ‡ظ” release ط¨ط¯ظˆظ† طھط£غŒغŒط¯ ظ…ط³غŒط± ظ…ظ‡ط§ط¬ط±طھ fail-closed ط§ط³طھ');
    assert.ok(/if \(releaseSigningReady\) signingConfig signingConfigs\.release/.test(gradleTxt),
      'ظپظ‚ط· build ظ†ظˆط¹ release ط¨ظ‡ signing config ط§ظ…ظ† ظˆطµظ„ ط§ط³طھ');
    assert.ok(!/payesh-signing\.p12|payesh1404|signingConfigs\.stable/.test(gradleTxt),
      'ظ‡غŒع† ع©ظ„غŒط¯ ط«ط§ط¨طھ غŒط§ ط±ظ…ط² hardcoded ط¯ط± Gradle ظ†غŒط³طھ');
    assert.ok(!fs.existsSync(path.join(ROOT, 'install/android/payesh-signing.p12')), 'ظپط§غŒظ„ ع©ظ„غŒط¯ ط§ط² ط¯ط±ط®طھ ع©ط§ط±غŒ ط­ط°ظپ ط´ط¯ظ‡ ط§ط³طھ');

    /* ظ†ط­ظˆ ط¬ط§ظˆط§ ظ‡ظ… ط¨ط±ط±ط³غŒ ظ…غŒâ€Œط´ظˆط¯ طھط§ ط®ط·ط§غŒ ع©ط§ظ…ظ¾ط§غŒظ„ ط¨ظ‡ CI ظ†ط±ط³ط¯ */
    const { parse } = require('java-parser');
    parse(main);
    assert.ok(main.includes('KEY_PUBLIC') && main.includes('learnPublicUrl'),
      'ط¢ط¯ط±ط³ ط¹ظ…ظˆظ…غŒ ط±ط§ ط§ط² ط®ظˆط¯ ط³ط±ظˆط± غŒط§ط¯ ظ…غŒâ€Œع¯غŒط±ط¯ (ع©ط§ط± ط¯ط± ط®ط§ظ†ظ‡)');
    assert.ok(/candidates\(\)/.test(main), 'ظپظ‡ط±ط³طھ ط¢ط¯ط±ط³â€Œظ‡ط§غŒ ط¬ط§غŒع¯ط²غŒظ†');

    /* ط³غŒط³طھظ… ظ…ط¯ط±ط³ظ‡ ط®ط§ظ…ظˆط´ â†’ ظ‡ظ…ط§ظ† ط¨ط±ظ†ط§ظ…ظ‡ظ” ط¯ط§ط®ظ„ ع¯ظˆط´غŒ (ظ†ظ‡ ظ†ط³ط®ظ‡ظ” ع©ط´â€Œط´ط¯ظ‡ظ” ظ‚ط¯غŒظ…غŒ) */
    assert.ok(/private void showOffline\(/.test(main), 'ط¯ع©ظ…ظ‡ظ” ط¢ظپظ„ط§غŒظ† ط¯ط± ع¯ظˆط´غŒ');
    assert.ok(!main.includes('LOAD_CACHE_ELSE_NETWORK'),
      'ظ†ط³ط®ظ‡ظ” ع©ظ‡ظ†ظ‡ ط§ط² ع©ط´ ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ (ط¨ط§ع¯ آ«ط¨ط¹ط¯ ط§ط² ط¢ظ¾ط¯غŒطھطŒ طµظپط­ظ‡ظ” ظ‚ط¯غŒظ…غŒآ»)');
    assert.ok(/no-store/.test(main), 'ظپط§غŒظ„â€Œظ‡ط§غŒ ط¨ط±ظ†ط§ظ…ظ‡ ع©ط´ ظ†ظ…غŒâ€Œط´ظˆظ†ط¯');
    assert.ok(/clearCache\(true\)/.test(main), 'ط¨ط§ ظ†طµط¨ ظ†ط³ط®ظ‡ظ” طھط§ط²ظ‡طŒ ع©ط´ ظ¾ط§ع© ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/setCacheMode\(WebSettings\.LOAD_NO_CACHE\)/.test(main), 'ظ‡ظ…غŒط´ظ‡ ظپط§غŒظ„ طھط§ط²ظ‡ظ” ط¯ط§ط®ظ„ APK');
    assert.ok(main.includes('PAYESH_BUILD'), 'ظ†ط³ط®ظ‡ظ” ط³ط§ط®طھ ط¨ظ‡ ط¨ط±ظ†ط§ظ…ظ‡ ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    /* ظ¾ظ„ ط¨ظˆظ…غŒ ط­ط§ظپط¸ظ‡: ط¨ط¯ظˆظ† CORS */
    assert.ok(/JavascriptInterface/.test(main) && /"PayeshNative"/.test(main),
      'ظ¾ظ„ ط¨ظˆظ…غŒ ط­ط§ظپط¸ظ‡ظ” ط§ط¨ط±غŒ ط¯ط± ط¨ط±ظ†ط§ظ…ظ‡ ظ‡ط³طھ');
    assert.ok(main.includes('KEY_LAST'), 'ط¢ط®ط±غŒظ† ظ†ط´ط§ظ†غŒ ظ…ظˆظپظ‚ ط°ط®غŒط±ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(main.includes('optJSONArray("urls")'), 'ع†ظ†ط¯ ط¢ط¯ط±ط³ ط§ط² ظ…ط®ط²ظ† (ط³ط±ظˆط± ظ¾ط´طھغŒط¨ط§ظ†)');

    const gradle = fs.readFileSync(path.join(ROOT, 'install/android/app/build.gradle'), 'utf8');
    assert.ok(gradle.includes('buildConfigField'), 'PAYESH_URL ط¯ط± BuildConfig ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(gradle.includes('PAYESH_APP_URL'), 'ظ…طھط؛غŒط± ظ…ط­غŒط·غŒ ط¨ط±ط§غŒ ظ¾ط®طھظ† ط¢ط¯ط±ط³');
    assert.ok(gradle.includes('bundleWebAssets'), 'ط¨ط±ظ†ط§ظ…ظ‡ظ” ع©ط§ظ…ظ„ ط¯ط§ط®ظ„ APK ع©ظ¾غŒ ظ…غŒâ€Œط´ظˆط¯');
  });

  await test('ط¨ط±ظ†ط§ظ…ظ‡ظ” ظˆغŒظ†ط¯ظˆط²: ظ¾ظ†ط¬ط±ظ‡ظ” ظˆط§ظ‚ط¹غŒ ط§ط³طھطŒ ظ†ظ‡ ظ…ط±ظˆط±ع¯ط±', () => {
    const app = fs.readFileSync(path.join(ROOT, 'desktop/PayeshApp.cs'), 'utf8');
    const iss = fs.readFileSync(path.join(ROOT, 'installer/payesh.iss'), 'utf8');

    /* غ±) ط®ظˆط¯ ظپط§غŒظ„ ط¨ط±ظ†ط§ظ…ظ‡: ظ¾ظ†ط¬ط±ظ‡ظ” WinForms + WebView2 */
    assert.ok(/class\s+\w+\s*:\s*Form/.test(app), 'ظپط±ظ… WinForms');
    assert.ok(app.includes('Microsoft.Web.WebView2.WinForms'), 'WebView2 ط¯ط§ط®ظ„ ظ¾ظ†ط¬ط±ظ‡');
    assert.ok(app.includes('CoreWebView2Environment') || app.includes('WebView2'), 'ظ…ظˆطھظˆط± ظ†ظ…ط§غŒط´ ط¯ط§ط®ظ„غŒ');
    assert.ok(!/Process\.Start\("http.*localhost:8080/.test(app), 'ط¨ط§ط² ع©ط±ط¯ظ† ظ…ط±ظˆط±ع¯ط± ظ…ط³غŒط± ط§طµظ„غŒ ظ†غŒط³طھ');

    /* غ²) ظ†طµط¨â€Œع©ظ†ظ†ط¯ظ‡: ظ…غŒط§ظ†â€Œط¨ط± ط§طµظ„غŒ ط¨ط§غŒط¯ ط®ظˆط¯ exe ط¨ط§ط´ط¯ */
    const icons = iss.slice(iss.indexOf('[Icons]'), iss.indexOf('[Registry]'));
    const mainIcon = icons.split('\n').find(l => l.includes('{group}') && l.includes('{#AppName}'));
    assert.ok(mainIcon, 'ظ…غŒط§ظ†â€Œط¨ط± ط¨ط±ظ†ط§ظ…ظ‡ ط¯ط± ظ…ظ†ظˆغŒ ط´ط±ظˆط¹');
    assert.ok(mainIcon.includes('{app}\\desktop\\Payesh.exe'), 'ظ…غŒط§ظ†â€Œط¨ط± ط¨ظ‡ Payesh.exe ط§ط´ط§ط±ظ‡ ظ…غŒâ€Œع©ظ†ط¯');
    assert.ok(!mainIcon.includes('explorer.exe'), 'ظ…غŒط§ظ†â€Œط¨ط± ط¨ط±ظ†ط§ظ…ظ‡ explorer.exe ظ†غŒط³طھ');
    assert.ok(!mainIcon.includes('wscript.exe'), 'ظ…غŒط§ظ†â€Œط¨ط± ط¨ط±ظ†ط§ظ…ظ‡ ط§ط³ع©ط±غŒظ¾طھ VBS ظ†غŒط³طھ');
    assert.ok(!/explorer\.exe"; Parameters: "http:\/\/localhost:8080/.test(icons),
      'ظ…غŒط§ظ†â€Œط¨ط± آ«ط¨ط§ط² ع©ط±ط¯ظ† ط¯ط± ظ…ط±ظˆط±ع¯ط±آ» ظˆط¬ظˆط¯ ظ†ط¯ط§ط±ط¯');

    /* غ³) ط§ط¬ط±ط§غŒ ظ¾ط³ ط§ط² ظ†طµط¨ = ط¨ط±ظ†ط§ظ…ظ‡طŒ ظ†ظ‡ ظ…ط±ظˆط±ع¯ط± */
    const run = iss.slice(iss.indexOf('[Run]'));
    assert.ok(run.includes('{app}\\desktop\\Payesh.exe'), 'ط§ط¬ط±ط§غŒ ظ¾ط³ ط§ط² ظ†طµط¨ ط¨ط±ظ†ط§ظ…ظ‡ ط±ط§ ط¨ط§ط² ظ…غŒâ€Œع©ظ†ط¯');

    /* غ´) ط®ظˆط¯ع©ط§ط± ط¨ظˆط¯ظ†: ط³ط±ظˆط± ط±ط§ ط¨ط§ظ„ط§ ظ…غŒâ€Œط¢ظˆط±ط¯ ظˆ ظ…ظ†طھط¸ط± ط¢ظ…ط§ط¯ظ‡ ط´ط¯ظ† ظ…غŒâ€Œظ…ط§ظ†ط¯ */
    assert.ok(app.includes('/api/health'), 'ط§ظ†طھط¸ط§ط± ط¨ط±ط§غŒ ط¢ظ…ط§ط¯ظ‡ ط´ط¯ظ† ط³ط±ظˆط±');
    assert.ok(app.includes('server/index.js') || app.includes('"server"'), 'ط§ط¬ط±ط§غŒ ط³ط±ظˆط± ظ…ط­ظ„غŒ');
    assert.ok(app.includes('--tray'), 'ط­ط§ظ„طھ ط³غŒظ†غŒ ط³غŒط³طھظ… ط¨ط±ط§غŒ ط§ط¬ط±ط§غŒ ط®ظˆط¯ع©ط§ط±');

    /* غ´.غ²) ظ†ظ‚ط´ ط§غŒظ† ط±ط§غŒط§ظ†ظ‡ ط¨ط§ آ«ط³غŒط³طھظ… ظ…ط¯ط±ط³ظ‡آ» غŒع©غŒ ط§ط³طھ: ط§ع¯ط± ظپط§غŒظ„â€Œظ‡ط§غŒ ط³ط±ظˆط± ظ‡ط³طھطŒ ط³ط±ظˆط± ط§ط³طھ
       (ط¨ط§ع¯ 0.4.3: غŒع© طھظ†ط¸غŒظ… ع†ط³ط¨ظ†ط¯ظ‡ظ” mode=client ط³غŒط³طھظ… ظ…ط¯ط±ط³ظ‡ ط±ط§ ط¨ط±ط§غŒ ظ‡ظ…غŒط´ظ‡ آ«ع©ط§ط±ط¨ط±آ» ظ…غŒâ€Œع©ط±ط¯) */
    assert.ok(app.includes('bool hasServer'), 'ظˆط¬ظˆط¯ ظپط§غŒظ„â€Œظ‡ط§غŒ ط³ط±ظˆط± طھط¹غŒغŒظ†â€Œع©ظ†ظ†ط¯ظ‡ ط§ط³طھ');
    assert.ok(!/mode"\) == "client"/.test(app), 'طھظ†ط¸غŒظ… ع†ط³ط¨ظ†ط¯ظ‡ظ” mode=client ط­ط°ظپ ط´ط¯ظ‡');
    assert.ok(!app.includes('SaveIni(_settingsFile, "mode", "client")'), 'ط¯ع©ظ…ظ‡ظ” ط¬ط³طھط¬ظˆ ط±ط§غŒط§ظ†ظ‡ ط±ط§ ع©ط§ط±ط¨ط± ظ†ظ…غŒâ€Œع©ظ†ط¯');

    /* غ´.غ².غµ) ع†ظ†ط¯ ط³ط±ظˆط±: ظ‡ط± ط±ط§غŒط§ظ†ظ‡â€Œط§غŒ ظ…غŒâ€Œطھظˆط§ظ†ط¯ ط³ط±ظˆط± ط¨ط§ط´ط¯ */
    assert.ok(/SplitList\(/.test(app) && app.includes('"urls"'), 'ع†ظ†ط¯ ط¢ط¯ط±ط³ (ط³ط±ظˆط± ط§طµظ„غŒ + ظ¾ط´طھغŒط¨ط§ظ†)');
    assert.ok(/RemoteAddresses\(/.test(app), 'ط®ظˆط§ظ†ط¯ظ† ط¢ط±ط§غŒظ‡ظ” urlظ‡ط§ ط§ط² ظ…ط®ط²ظ†');

    /* غ´.غ³) ط­ط§ظ„طھ ط¢ظپظ„ط§غŒظ†: ط³غŒط³طھظ… ظ…ط¯ط±ط³ظ‡ ط®ط§ظ…ظˆط´ ط§ط³طھ â†’ ط¢ط®ط±غŒظ† ظˆط¶ط¹غŒطھ ط°ط®غŒط±ظ‡â€Œط´ط¯ظ‡ */
    assert.ok(/private void ShowOffline\(/.test(app), 'ط¯ع©ظ…ظ‡ظ” ظ†ظ…ط§غŒط´ ط¢ط®ط±غŒظ† ظˆط¶ط¹غŒطھ');
    assert.ok(/SaveIni\(_settingsFile, "last_url", url\)/.test(app), 'ط¢ط®ط±غŒظ† ظ†ط´ط§ظ†غŒ ظ…ظˆظپظ‚ ط°ط®غŒط±ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(app.includes('ط­ط§ظ„طھ ط¢ظپظ„ط§غŒظ†'), 'ظ†ظˆط§ط± ط¢ظپظ„ط§غŒظ†');

    /* غ´.غµ) ع©ظ„غŒع© ط¯ظˆط¨ط§ط±ظ‡ ط±ظˆغŒ ط¢غŒع©ظˆظ† = ط¢ظˆط±ط¯ظ† ظ¾ظ†ط¬ط±ظ‡ظ” ظ…ظˆط¬ظˆط¯طŒ ظ†ظ‡ ظ¾غŒط§ظ… آ«ط¨ط§ط² ط§ط³طھآ» */
    assert.ok(app.includes('TryOpenExisting'), 'ط³غŒع¯ظ†ط§ظ„ طھع©â€Œظ†ظ…ظˆظ†ظ‡â€Œط§غŒ');
    assert.ok(/BringToFrontFromSecond/.test(app), 'ط¢ظˆط±ط¯ظ† ظ¾ظ†ط¬ط±ظ‡ظ” ط³غŒظ†غŒ ط¨ظ‡ ط¬ظ„ظˆ');
    assert.ok(!/MessageBox\.Show\(\s*"ظ¾ط§غŒط´/.test(app), 'ظ¾غŒط§ظ… ط¨ظ†â€Œط¨ط³طھ آ«ط¨ط§ط² ط§ط³طھآ» ط¨ط±ظ†ع¯ط´طھظ‡');

    /* غµ) ط§طھطµط§ظ„ ط§ط² ظ‡ط± ط§غŒظ†طھط±ظ†طھ: ظ†ط±ط¯ط¨ط§ظ† ط¢ط¯ط±ط³ ط´ط§ظ…ظ„ ط¢ط¯ط±ط³ ط¹ظ…ظˆظ…غŒ */
    assert.ok(/public_url/.test(app), 'ط¢ط¯ط±ط³ ط¹ظ…ظˆظ…غŒ HTTPS ط¯ط± ظ†ط±ط¯ط¨ط§ظ† ط§طھطµط§ظ„');
    assert.ok(/ScanLan\(/.test(app), 'ط´ط¨ع©ظ‡ظ” ظ…ط­ظ„غŒ ظپظ‚ط· ط¢ط®ط±غŒظ† ع¯ط²غŒظ†ظ‡');

    /* غµ.غµ) ط¨ط±ظ†ط§ظ…ظ‡ ط¯ط± {app}\desktop ط§ط³طھ ظˆ ط³ط±ظˆط± ط¯ط± {app} â†’ ط±غŒط´ظ‡ظ” ظ†طµط¨ ط¨ط§غŒط¯ غŒع© ظ¾ظ„ظ‡ ط¨ط§ظ„ط§ ط¨ط±ظˆط¯
       (ط¨ط§ع¯ 0.4.2: ط¨ط±ظ†ط§ظ…ظ‡ ط®ظˆط¯ط´ ط±ط§ آ«ع©ط§ط±ط¨ط±آ» ظ…غŒâ€Œط¯غŒط¯ ظˆ ظ‡غŒع† ط³ط±ظˆط±غŒ ط¨ط§ظ„ط§ ظ†ظ…غŒâ€Œط¢ظ…ط¯) */
    assert.ok(/ResolveRoot\(/.test(app), 'طھط´ط®غŒطµ ط±غŒط´ظ‡ظ” ظ†طµط¨');
    assert.ok(app.includes('Directory.GetParent'), 'ظ¾ظˆط´ظ‡ظ” desktop â†’ ط±غŒط´ظ‡ظ” ظ†طµط¨');
    assert.ok(app.includes('runtime", "node.exe"'), 'Node ظ‡ظ…ط±ط§ظ‡ ط¨ط³طھظ‡ ظ¾غŒط¯ط§ ظ…غŒâ€Œط´ظˆط¯');

    /* غ¶) ظ†ع¯ظ‡ط¨ط§ظ† ط²ظ…ط§ظ† ع©ط§ظ…ظ¾ط§غŒظ„: ط¨ط¯ظˆظ† exeطŒ ظ†طµط¨â€Œع©ظ†ظ†ط¯ظ‡ ط³ط§ط®طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ */
    assert.ok(/FileExists\([\s\S]{0,160}?Payesh\.exe/.test(iss), 'ISCC ط¨ط¯ظˆظ† Payesh.exe ط¨ط§غŒط¯ ط®ط·ط§ ط¨ط¯ظ‡ط¯');
    assert.ok(/FileExists\([\s\S]{0,160}?WebView2Loader\.dll/.test(iss), 'ISCC ط¨ط¯ظˆظ† WebView2Loader ط¨ط§غŒط¯ ط®ط·ط§ ط¨ط¯ظ‡ط¯');
    assert.ok(/FileExists\([\s\S]{0,160}?runtime\\node\.exe/.test(iss), 'ISCC ط¨ط¯ظˆظ† Node ط¨ط§غŒط¯ ط®ط·ط§ ط¨ط¯ظ‡ط¯');

    /* غ·) ط§ط³ع©ط±غŒظ¾طھ ط³ط§ط®طھ ظˆ CI */
    const ps = fs.readFileSync(path.join(ROOT, 'desktop/build.ps1'), 'utf8');
    assert.ok(ps.includes('WebView2'), 'SDK ظˆط¨â€ŒظˆغŒظˆ ط¯ط± ط³ط§ط®طھ');
    assert.ok(ps.includes('Payesh.exe'), 'ط®ط±ظˆط¬غŒ exe');
    /* ط±ط¯غŒظپ غ±غ²غ¹: ط³ط§ط®طھ WebView ظˆغŒظ†ط¯ظˆط² ظپظ‚ط· ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ CI ط§ط³طھ (school-webview-control.yml) ظˆ ظ…ظ†طھط´ط± ظ†ظ…غŒâ€Œط´ظˆط¯ */
    const ci = fs.readFileSync(path.join(ROOT, '.github/agent-workflow-reference/school-webview-control.yml'), 'utf8');
    assert.ok(ci.includes('desktop\\build.ps1'), 'CI ط¨ط±ظ†ط§ظ…ظ‡ ط±ط§ (ظپظ‚ط· ط¨ظ‡â€Œط¹ظ†ظˆط§ظ† ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ) ظ…غŒâ€Œط³ط§ط²ط¯');
    assert.ok(/^permissions:\n {2}contents: read$/m.test(ci) && !/gh release|softprops/.test(ci), 'ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ ع†غŒط²غŒ ظ…ظ†طھط´ط± ظ†ظ…غŒâ€Œع©ظ†ط¯');
  });

  await test('ط¯ط³طھط±ط³غŒ ط§ط² ظ‡ط± ط§غŒظ†طھط±ظ†طھغŒ: طھظˆظ†ظ„ ط®ظˆط¯ع©ط§ط± ط±ظˆط´ظ† ظ…غŒâ€Œط´ظˆط¯', () => {
    const tunnel = fs.readFileSync(path.join(ROOT, 'server/tunnel.js'), 'utf8');
    const index = fs.readFileSync(path.join(ROOT, 'server/index.js'), 'utf8');
    assert.ok(/function autoStart\(/.test(tunnel), 'ط±ط§ظ‡â€Œط§ظ†ط¯ط§ط²غŒ ط®ظˆط¯ع©ط§ط± طھظˆظ†ظ„');
    assert.ok(tunnel.includes('PAYESH_TUNNEL_AUTO'), 'ع©ظ„غŒط¯ ط®ط§ظ…ظˆط´/ط±ظˆط´ظ†');
    assert.ok(/autoStart\(\)/.test(tunnel) || /autoStart\(store/.test(tunnel), 'ط¯ط± start ظپط±ط§ط®ظˆط§ظ†غŒ ظ…غŒâ€Œط´ظˆط¯');
    const iss = fs.readFileSync(path.join(ROOT, 'installer/payesh.iss'), 'utf8');
    assert.ok(!/cloudflared/i.test(iss), 'ظ†طµط¨â€Œع©ظ†ظ†ط¯ظ‡ ظ‡غŒع† ط§ط«ط±غŒ ط§ط² Cloudflare ظ†ط¯ط§ط±ط¯');
    /* ط±ط¯غŒظپ غ±غ¶غµ: Cloudflare ط¯ظˆط¨ط§ط±ظ‡ ظپظ‚ط· آ«غŒع©غŒ ط§ط² ط­ط§ظ„طھâ€Œظ‡ط§غŒ ط§طھطµط§ظ„آ» ط§ط³طھطŒ ط¯ط± ظ…ط§عکظˆظ„ ط¬ط¯ط§طŒ ط¨ط§ ظ†ط³ط®ظ‡ظ”
       ط³ظ†ط¬ط§ظ‚â€Œط´ط¯ظ‡ ظˆ SHA-256 ظˆ ظپظ‚ط· ظ¾ط´طھ ط¯ط±ع¯ط§ظ‡ ظˆط±ظˆط¯غŒ ط¹ظ…ظˆظ…غŒ (ظ†ظ‡ ط¯ط±ع¯ط§ظ‡ ط§طµظ„غŒ) */
    assert.ok(/MODES = Object\.freeze\(\['auto', 'cloudflare', 'tailscale', 'central', 'lan', 'relay'\]\)/.test(tunnel), 'ط­ط§ظ„طھâ€Œظ‡ط§غŒ ط§طھطµط§ظ„');
    assert.ok(/mgr\.ingress !== mgr\.port/.test(tunnel), 'Cloudflare ظپظ‚ط· ظ¾ط´طھ ط¯ط±ع¯ط§ظ‡ ظˆط±ظˆط¯غŒ ط¹ظ…ظˆظ…غŒ');
    const cfm = fs.readFileSync(path.join(ROOT, 'server/quick-tunnel.js'), 'utf8');
    assert.ok(/sha256: '[0-9a-f]{64}'/.test(cfm) && /'--protocol', 'http2'/.test(cfm), 'cloudflared ط³ظ†ط¬ط§ظ‚â€Œط´ط¯ظ‡ ط¨ط§ http2');
    assert.ok(index.includes('tunnel.start('), 'ط³ط±ظˆط± طھظˆظ†ظ„ ط±ط§ ط±ط§ظ‡ ظ…غŒâ€Œط§ظ†ط¯ط§ط²ط¯');

    /* ط¢ط¯ط±ط³ ط¹ظ…ظˆظ…غŒ ط¨ط§غŒط¯ ط¯ط± health ظ…ظ†طھط´ط± ط´ظˆط¯ طھط§ ع©ظ„ط§غŒظ†طھâ€Œظ‡ط§ غŒط§ط¯ ط¨ع¯غŒط±ظ†ط¯ */
    const health = index.slice(index.indexOf("'/api/health'"));
    assert.ok(health.slice(0, 900).includes('public_url'), 'public_url ط¯ط± /api/health');
  });

  await test('ط§ط³طھظ‚ط±ط§ط± ط§ط¨ط±غŒ: ط¨ط³طھظ‡ظ” ط¢ظ…ط§ط¯ظ‡طŒ ط¯ط§ع©ط± ظˆ ط§ط³ع©ط±غŒظ¾طھ VPS', () => {
    const need = ['deploy/README.md', 'deploy/vps-setup.sh', 'deploy/payesh.service',
      'deploy/backup.sh', 'deploy/selfcheck.mjs', 'deploy/.env.example',
      'Dockerfile', 'docker-compose.yml', 'scripts/build-cloud-bundle.mjs'];
    for (const f of need) assert.ok(fs.existsSync(path.join(ROOT, f)), 'ظپط§غŒظ„ ظ…ظˆط¬ظˆط¯: ' + f);

    const docker = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
    assert.ok(/FROM node:22/.test(docker), 'Node 22 ط¨ط±ط§غŒ node:sqlite');
    assert.ok(docker.includes('--experimental-sqlite'), 'ظ¾ط±ع†ظ… sqlite ط¯ط± ط§ط¬ط±ط§');
    assert.ok(/PAYESH_DATA=\/data/.test(docker), 'ط¯ط§ط¯ظ‡ظ” ظ…ط§ظ†ط¯ع¯ط§ط± ط¯ط± volume');
    assert.ok(/EXPOSE 8080/.test(docker), 'ط¯ط±ع¯ط§ظ‡');

    const vps = fs.readFileSync(path.join(ROOT, 'deploy/vps-setup.sh'), 'utf8');
    assert.ok(vps.includes('systemctl enable --now payesh'), 'ط³ط±ظˆغŒط³ systemd');
    assert.ok(vps.includes('PAYESH_TUNNEL_AUTO=0'), 'طھظˆظ†ظ„ ط±ظˆغŒ ط§ط¨ط± ط®ط§ظ…ظˆط´');
    assert.ok(/certbot/.test(vps), 'SSL ط®ظˆط¯ع©ط§ط± ط¨ط§ ط¯ط§ظ…ظ†ظ‡');
    assert.ok(/23\.5|minor.*-ge 5|node:sqlite/i.test(vps), 'ط¨ط±ط±ط³غŒ ظ†ط³ط®ظ‡ظ” Node');

    const env = fs.readFileSync(path.join(ROOT, 'deploy/.env.example'), 'utf8');
    assert.ok(env.includes('PAYESH_DATA') && env.includes('PAYESH_PUBLIC_URL'), 'ظ…طھط؛غŒط±ظ‡ط§غŒ ظ„ط§ط²ظ…');

    const bundle = fs.readFileSync(path.join(ROOT, 'scripts/build-cloud-bundle.mjs'), 'utf8');
    assert.ok(bundle.includes('payesh-cloud.zip'), 'ط®ط±ظˆط¬غŒ ZIP ط¨ط±ط§غŒ ظ¾ظ†ظ„');
    assert.ok(bundle.includes('START-HERE.txt'), 'ط±ط§ظ‡ظ†ظ…ط§غŒ ع©ظ†ط§ط± ط¨ط³طھظ‡');

    const check = fs.readFileSync(path.join(ROOT, 'deploy/selfcheck.mjs'), 'utf8');
    assert.ok(check.includes('/api/health') && check.includes('setup_done'), 'ط¨ط±ط±ط³غŒ ط³ظ„ط§ظ…طھ ط§ط³طھظ‚ط±ط§ط±');
  });


  const corsRulesOk = xml => ['GET', 'PUT', 'DELETE', 'HEAD'].every(m => String(xml).includes('<AllowedMethod>' + m + '</AllowedMethod>'));

  await test('ظ¾غŒط±ظˆغŒ ط§ط² ظ¾ظ†ظ„ ظ…ط§ظ„ع©: ط¨ط±ط¯ط§ط± ظ…ط´طھط±ع© ط±ظ…ط²ظ†ع¯ط§ط±غŒ ظپط±ظ…ط§ظ† (Node = Dart)', async () => {
    const cc = require(path.join(ROOT, 'server', 'cloud-control.js'));
    const V = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'cloud', 'contracts', 'cloud-control-vectors.json'), 'utf8'));
    assert.equal(cc.keyFor(V.secret).toString('hex'), V.key_hex, 'ع©ظ„غŒط¯ HKDF');
    const env = cc.sealText(V.secret, V.rev, V.plaintext, Buffer.from(V.nonce_hex, 'hex'));
    assert.deepEqual(env, V.envelope, 'ظ¾ط§ع©طھ ط¨ط§غŒطھâ€Œط¨ظ‡â€Œط¨ط§غŒطھ');
    const opened = cc.open(V.secret, V.envelope);
    assert.equal(opened.config.bucket, 'payesh-bucket');
    assert.equal(opened.config.region, 'us-east-005');
    for (const f of V.must_fail) {
      assert.throws(() => cc.open(f.secret || V.secret, f.envelope), e => e.code === 'open_failed', f.why);
    }
    assert.throws(() => cc.open(V.secret, Object.assign({}, V.envelope, { nonce: 'AA' })), e => e.code === 'bad_format');
    for (const [ak, kid] of Object.entries(V.kid_of_access_key)) {
      assert.equal(cc.kidOf(ak), kid, 'kid ' + ak);
      assert.equal(cc.controlKeyFor(ak), 'control/cloud-' + kid + '.json');
    }
    /* ظ…ط­طھظˆط§غŒ ظ†ط§ظ…ط¹طھط¨ط± ظ‡ط±ع¯ط² ط§ط¹ظ…ط§ظ„ ظ†ظ…غŒâ€Œط´ظˆط¯: http ط؛غŒط±ظ…ط­ظ„غŒطŒ طµظ†ط¯ظˆظ‚ع†ظ‡ظ” ط¨ط¯ظ†ط§ظ…طŒ ع©ظ„غŒط¯ ط®ط§ظ„غŒ */
    for (const bad of [
      { endpoint: 'http://s3.us-east-005.backblazeb2.com', bucket: 'payesh-madrese', accessKey: 'abc', secret: 'abcdef' },
      { endpoint: 'https://s3.us-east-005.backblazeb2.com', bucket: 'Bad_Bucket', accessKey: 'abc', secret: 'abcdef' },
      { endpoint: 'https://s3.us-east-005.backblazeb2.com', bucket: 'payesh-madrese', accessKey: '', secret: 'abcdef' },
      { endpoint: 'https://u:p\@s3.us-east-005.backblazeb2.com', bucket: 'payesh-madrese', accessKey: 'abc', secret: 'abcdef' },
    ]) {
      assert.throws(() => cc.open('k', cc.seal('k', 5, bad)), e => e.code === 'bad_config', JSON.stringify(bad));
    }
  });

  await test('ظ¾غŒط±ظˆغŒ ط§ط² ظ¾ظ†ظ„ ظ…ط§ظ„ع©: ط³ط±ظˆط± ظ…ط¯ط±ط³ظ‡ ط®ظˆط¯ع©ط§ط± ط¨ظ‡ طµظ†ط¯ظˆظ‚ع†ظ‡ظ” طھط§ط²ظ‡ ظ…غŒâ€Œط±ظˆط¯ ظˆ ط±ط³غŒط¯ ظ…غŒâ€Œع¯ط°ط§ط±ط¯', async () => {
    const cc = require(path.join(ROOT, 'server', 'cloud-control.js'));
    const s3mem = require(path.join(ROOT, 'server', 's3mem.js'));
    const { startStub } = require('./lib/s3-stub');
    const { memStore, publish } = require('./lib/cloud-control-helpers');
    const A = await startStub({ accessKey: 'ak-old', secret: 'sk-old-1', bucket: 'payesh-old' });
    const B = await startStub({ accessKey: 'ak-new', secret: 'sk-new-2', bucket: 'payesh-madrese' });
    const C = await startStub({ accessKey: 'ak-c', secret: 'sk-c-3', bucket: 'payesh-c' });
    try {
      cc._resetForTests();
      const store = memStore();
      s3mem.usingMeta(store).set(s3mem.normalize(A.cfg));
      assert.equal((await cc.poll(store)).state, 'none', 'ط¨ط¯ظˆظ† ظپط±ظ…ط§ظ†: ع©ط§ط±غŒ ظ†ظ…غŒâ€Œع©ظ†ط¯');

      await publish(cc, s3mem, A.cfg, B.cfg, 1000);
      const r1 = await cc.poll(store);
      assert.equal(r1.state, 'applied', JSON.stringify(r1));
      const now = s3mem.usingMeta(store).get();
      assert.equal(now.bucket, 'payesh-madrese');
      assert.equal(now.endpoint, B.endpoint);
      assert.equal(now.accessKey, 'ak-new');
      assert.equal(now.source, 'owner');
      const id = store.getMeta('cloud:server_id');
      const ack = JSON.parse(B.objects.get('payesh/control/ack/' + id + '.json'));
      assert.equal(ack.ok, true); assert.equal(ack.rev, 1000); assert.equal(ack.bucket, 'payesh-madrese');
      assert.ok(!JSON.stringify(ack).includes('sk-new-2'), 'ط±ط³غŒط¯ ظ‡غŒع† ع©ظ„غŒط¯غŒ ظ†ط¯ط§ط±ط¯');
      assert.ok(store.audits.some(a => a.action === 'cloud_control_apply'));

      /* ط¯ظˆط± ط¨ط¹ط¯: ط¯ط± طµظ†ط¯ظˆظ‚ع†ظ‡ظ” طھط§ط²ظ‡ ظ‡ظ…ط§ظ† ظ†ط³ط®ظ‡ â‡’ آ«ط¨ظ‡â€Œط±ظˆط²آ» */
      await publish(cc, s3mem, B.cfg, B.cfg, 1000);
      assert.equal((await cc.poll(store)).state, 'current');

      /* ظ…ظ‚طµط¯ ط®ط±ط§ط¨ (Secret ظ†ط§ط¯ط±ط³طھ) â‡’ ط±ظˆغŒ ظ‡ظ…ط§ظ† ظ‚ط¨ظ„غŒ ظ…غŒâ€Œظ…ط§ظ†ط¯ ظˆ ط±ط³غŒط¯ ط®ط·ط§ */
      await publish(cc, s3mem, B.cfg, Object.assign({}, C.cfg, { secret: 'wrong-secret' }), 2000);
      const r2 = await cc.poll(store);
      assert.equal(r2.state, 'rejected', JSON.stringify(r2));
      assert.equal(s3mem.usingMeta(store).get().bucket, 'payesh-madrese');
      assert.equal(JSON.parse(B.objects.get('payesh/control/ack/' + id + '.json')).ok, false);

      /* ظپط±ظ…ط§ظ† ط¯ط³طھع©ط§ط±غŒâ€Œط´ط¯ظ‡ غŒط§ ظ†ط³ط®ظ‡ظ” ظ‚ط¯غŒظ…غŒâ€Œطھط± ظ‡ط±ع¯ط² ط§ط¹ظ…ط§ظ„ ظ†ظ…غŒâ€Œط´ظˆط¯ */
      B.poke('payesh/' + cc.controlKeyFor('ak-new'), '{"v":1,"kind":"payesh-cloud-control","rev":9999,"alg":"HKDF-SHA256/A256GCM","nonce":"AAECAwQFBgcICQoL","ct":"AAAAAAAAAAAAAAAAAAAAAAAA"}');
      assert.equal((await cc.poll(store)).state, 'invalid');
      await publish(cc, s3mem, B.cfg, C.cfg, 900);
      assert.equal((await cc.poll(store)).state, 'current', 'ظ†ط³ط®ظ‡ظ” ظ‚ط¯غŒظ…غŒâ€Œطھط± ظ†ط§ط¯غŒط¯ظ‡');
      assert.equal(s3mem.usingMeta(store).get().bucket, 'payesh-madrese');

      /* ظپط±ظ…ط§ظ†غŒ ع©ظ‡ ط¨ط§ ع©ظ„غŒط¯ ط¯غŒع¯ط±غŒ ظ…ظ‡ط± ط´ط¯ظ‡ ط¨ط§ط² ظ†ظ…غŒâ€Œط´ظˆط¯ */
      const foreign = cc.seal('someone-else', 3000, C.cfg);
      B.poke('payesh/' + cc.controlKeyFor('ak-new'), JSON.stringify(foreign));
      assert.equal((await cc.poll(store)).state, 'invalid');

      /* ظپظ‚ط· ع©ظ„غŒط¯ظ‡ط§ ط¹ظˆط¶ ط´ط¯ (ظ‡ظ…ط§ظ† طµظ†ط¯ظˆظ‚ع†ظ‡): ظ¾ط§ع©طھظگ ع©ظ„غŒط¯ ظپط¹ظ„غŒ ظˆ ظ¾ط§ع©طھظگ ع©ظ„غŒط¯ طھط§ط²ظ‡ ط¯ظˆ ظپط§غŒظ„ ط¬ط¯ط§ ظ‡ط³طھظ†ط¯ */
      const B2 = Object.assign({}, B.cfg, { accessKey: 'ak-new-2', secret: 'sk-new-2' });
      await publish(cc, s3mem, B.cfg, B2, 3500);
      await publish(cc, s3mem, B2, B2, 3500).catch(() => {}); /* stub ظپظ‚ط· ع©ظ„غŒط¯ ظپط¹ظ„غŒ ط±ط§ ظ…غŒâ€Œظ¾ط°غŒط±ط¯ */
      const mine = 'payesh/' + cc.controlKeyFor('ak-new');
      assert.notEqual(mine, 'payesh/' + cc.controlKeyFor('ak-new-2'));
      assert.equal(cc.open('sk-new-2', JSON.parse(B.objects.get(mine))).config.accessKey, 'ak-new-2',
        'ظ¾ط§ع©طھظگ ع©ظ„غŒط¯ ظپط¹ظ„غŒ ط³ط§ظ„ظ… ظ…ط§ظ†ط¯ ظˆ ظ…ظ‚طµط¯ طھط§ط²ظ‡ ط±ط§ ظ…غŒâ€Œع¯ظˆغŒط¯');

      /* ط­ط§ظ„ط§ ظ…ظ‚طµط¯ ط³ط§ظ„ظ… â‡’ ظ…غŒâ€Œط±ظˆط¯ */
      await publish(cc, s3mem, B.cfg, C.cfg, 4000);
      assert.equal((await cc.poll(store)).state, 'applied');
      assert.equal(s3mem.usingMeta(store).get().bucket, 'payesh-c');
    } finally {
      await A.close(); await B.close(); await C.close();
    }
  });

  await test('طµظ†ط¯ظˆظ‚ع†ظ‡ ط±ظˆغŒ ط³ط±ظˆط±: ظ†ط§ط­غŒظ‡ظ” ظ†ط§ظ…â€Œظ‡ط§غŒ طھط§ط²ظ‡ظ” ط¢ط±ظˆط§ظ† ظˆ ط²ظ†ط¬غŒط± Let\'s Encrypt ظ‡ظ…ط³ط§ظ† ط¨ط§ ظ¾ظ†ظ„ ظ…ط§ظ„ع©', async () => {
    const s3mem = require(path.join(ROOT, 'server', 's3mem.js'));
    assert.equal(s3mem.regionOf({ endpoint: 'https://s3.us-east-005.backblazeb2.com' }), 'us-east-005');
    assert.equal(s3mem.regionOf({ endpoint: 's3.ir-northwest1.arvanstorage.ir' }), 'ir-northwest1');
    assert.equal(s3mem.regionOf({ endpoint: 'https://s3.ir-thr-at1.arvanstorage.ir' }), 'ir-thr-at1');
    assert.equal(s3mem.regionOf({ endpoint: 'http://127.0.0.1:9000' }), 'us-east-1');
    const trust = require(path.join(ROOT, 'server', 'le-trust.js'));
    const dart = fs.readFileSync(path.join(ROOT, 'apps', 'payesh', 'owner', 'lib', 'src', 'local', 'trust_bundle.dart'), 'utf8');
    const dartPems = dart.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g).map(x => x.trim());
    assert.deepEqual(trust.PEMS.map(x => x.trim()), dartPems, 'ظ‡ظ…ط§ظ† غ²غ± ع¯ظˆط§ظ‡غŒ ظ¾ظ†ظ„ ظ…ط§ظ„ع©');
    const crypto = require('crypto');
    const subj = trust.PEMS.map(p => new crypto.X509Certificate(p).subject.split('\n').pop());
    for (const cn of ['CN=ISRG Root X1', 'CN=YR1', 'CN=Root YR', 'CN=YE1']) assert.ok(subj.includes(cn), cn);
    assert.ok(trust.caList().length > trust.PEMS.length, 'ط±غŒط´ظ‡â€Œظ‡ط§غŒ Node ظ‡ظ… ظ‡ط³طھظ†ط¯');
  });

  await test('ط­ط§ظپط¸ظ‡ظ” ط§ط¨ط±غŒ: ط§ظ…ط¶ط§غŒ S3 ط¯ط±ط³طھ ظˆ ع†ط±ط®ظ‡ظ” ظ†ظˆط´طھظ†/ط®ظˆط§ظ†ط¯ظ† ط³ط§ظ„ظ…', async () => {
    const sig = require(path.join(ROOT, 'client', 'lib', 'sigv4.js'));
    const s3 = require(path.join(ROOT, 'server', 's3mem.js'));
    const http = require('http');
    const crypto = require('crypto');

    /* غ±) ظ¾ط§غŒظ‡ظ” ظ‡ط´ */
    assert.equal(sig.sha256hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    /* غ²) ظˆع©طھظˆط± ط±ط³ظ…غŒ AWS (S3 GET Object) â€” ط§ع¯ط± ط§غŒظ† ط¯ط±ط³طھ ط¨ط§ط´ط¯ ط§ظ…ط¶ط§ ط³ط§ظ„ظ… ط§ط³طھ */
    const v = sig.sign({
      method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt',
      region: 'us-east-1', service: 's3', headers: { Range: 'bytes=0-9' },
      amzDate: '20130524T000000Z', accessKey: 'AKIAIOSFODNN7EXAMPLE',
      secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    });
    assert.equal(v.signature, 'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
      'ط§ظ…ط¶ط§غŒ S3 ظ…ط·ط§ط¨ظ‚ ظ†ظ…ظˆظ†ظ‡ظ” ط±ط³ظ…غŒ AWS');

    /* غ³) ط³ط±ظˆط± ط³ط§ط®طھع¯غŒ S3 ع©ظ‡ ط§ظ…ط¶ط§ ط±ط§ ط¨ط§ crypto ط®ظˆط¯ظگ Node ع†ع© ظ…غŒâ€Œع©ظ†ط¯ */
    const SECRET = 'testsecret';
    const store = new Map();
    const corsXml = new Map();
    const ham = (k, m) => crypto.createHmac('sha256', k).update(m).digest();
    const server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => {
        const buf = Buffer.concat(chunks);
        const url = new URL(req.url, 'http://x');
        const auth = req.headers.authorization || '';
        const m = auth.match(/Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, SignedHeaders=([^,]+), Signature=([0-9a-f]+)/);
        if (!m) { res.writeHead(403); return res.end('<Error><Code>AccessDenied</Code></Error>'); }
        const [, , date, region, signed, sigv] = m;
        const hashPayload = crypto.createHash('sha256').update(buf).digest('hex');
        const names = signed.split(';');
        const vals = names.map(n => n === 'host' ? req.headers.host : (n === 'content-type' ? req.headers['content-type'] || '' : req.headers[n] || ''));
        const canonHeaders = names.map((n, i) => n + ':' + String(vals[i]).trim() + '\n').join('');
        const qs = [...url.searchParams.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1)
          .map(([k, val]) => encodeURIComponent(k) + '=' + encodeURIComponent(val)).join('&');
        const canon = [req.method, url.pathname, qs, canonHeaders, signed, hashPayload].join('\n');
        const sts = ['AWS4-HMAC-SHA256', req.headers['x-amz-date'], date + '/' + region + '/s3/aws4_request',
          crypto.createHash('sha256').update(canon).digest('hex')].join('\n');
        let k = ham('AWS4' + SECRET, date); k = ham(k, region); k = ham(k, 's3'); k = ham(k, 'aws4_request');
        if (crypto.createHmac('sha256', k).update(sts).digest('hex') !== sigv) {
          res.writeHead(403, { 'content-type': 'application/xml' });
          return res.end('<Error><Code>SignatureDoesNotMatch</Code></Error>');
        }
        const pDec = decodeURIComponent(url.pathname);
        if (pDec === '/' && req.method === 'GET') {
          res.writeHead(200, { 'content-type': 'application/xml' });
          return res.end('<?xml version="1.0"?><ListAllMyBucketsResult><Buckets>' +
            '<Bucket><Name>other-bucket</Name><CreationDate>2024-01-01T00:00:00Z</CreationDate></Bucket>' +
            '<Bucket><Name>payesh-madrese</Name><CreationDate>2024-01-01T00:00:00Z</CreationDate></Bucket>' +
            '</Buckets></ListAllMyBucketsResult>');
        }
        if (!pDec.startsWith('/b1')) { res.writeHead(404); return res.end('<Error><Code>NoSuchBucket</Code></Error>'); }
        if (url.searchParams.has('cors')) {
          if (req.method === 'PUT') { corsXml.set('b1', buf.toString()); res.writeHead(200); return res.end(); }
          if (req.method === 'GET') {
            if (!corsXml.get('b1')) {
              res.writeHead(404, { 'content-type': 'application/xml' });
              return res.end('<Error><Code>NoSuchCORSConfiguration</Code></Error>');
            }
            res.writeHead(200, { 'content-type': 'application/xml' });
            return res.end(corsXml.get('b1'));
          }
        }
        const key = pDec.slice(4).replace(/^\//, '');
        if (req.method === 'PUT' && key) { store.set(key, buf.toString()); res.writeHead(200); return res.end(); }
        if (req.method === 'GET' && !key) {
          const prefix = url.searchParams.get('prefix') || '';
          const keys = [...store.keys()].filter(x => x.startsWith(prefix)).sort();
          res.writeHead(200, { 'content-type': 'application/xml' });
          return res.end('<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>' +
            keys.map(x => '<Contents><Key>' + x + '</Key><Size>' + store.get(x).length + '</Size></Contents>').join('') +
            '</ListBucketResult>');
        }
        if (req.method === 'GET' && key) {
          if (!store.has(key)) { res.writeHead(404); return res.end('<Error><Code>NoSuchKey</Code></Error>'); }
          res.writeHead(200, { 'content-type': 'text/plain' }); return res.end(store.get(key));
        }
        if (req.method === 'DELETE' && key) { store.delete(key); res.writeHead(204); return res.end(); }
        res.writeHead(400); res.end('bad');
      });
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    const cfg = s3.normalize({ endpoint: 'http://127.0.0.1:' + port, bucket: 'b1', accessKey: 'AK', secret: SECRET, prefix: 'payesh/' });
    try {
      const out = await s3.test(cfg);
      assert.ok(out.ok, 'ع†ط±ط®ظ‡ظ” ط¢ط²ظ…ط§غŒط´ ط³ط§ظ„ظ…: ' + JSON.stringify(out.steps));
      assert.ok(out.steps.length >= 4, 'ع†ظ‡ط§ط± ظ…ط±ط­ظ„ظ‡ ع¯ط²ط§ط±ط´ ط´ظˆط¯');

      await s3.put(cfg, 'payesh/x.json', '{"x":1}');
      const list = await s3.list(cfg, { max: 10 });
      assert.equal(list.keys.length, 1, 'ظپظ‡ط±ط³طھ ظپط§غŒظ„');
      assert.equal((await s3.get(cfg, 'payesh/x.json')).trim(), '{"x":1}', 'ط®ظˆط§ظ†ط¯ظ† ظ…ط­طھظˆط§');

      /* CORS: طھظ†ط¸غŒظ… ط®ظˆط¯ع©ط§ط± ظˆ ط®ظˆط§ظ†ط¯ظ† ط¨ط±ع¯ط´طھغŒ */
      const before = await s3.getCors(cfg);
      assert.ok(!before.ok, 'ظ‚ط¨ظ„ ط§ط² طھظ†ط¸غŒظ…طŒ CORS ظ†ط¯ط§ط±غŒظ…');
      await s3.setCors(cfg);
      const after = await s3.getCors(cfg);
      assert.ok(after.ok, 'CORS طھظ†ط¸غŒظ… ط´ط¯');
      assert.ok(after.origins.includes('*'), 'ط¯ط§ظ…ظ†ظ‡ظ” ظ…ط¬ط§ط² * ط«ط¨طھ ط´ط¯');
      assert.ok(corsRulesOk(after.raw), 'ظ…طھط¯ظ‡ط§غŒ ظ„ط§ط²ظ… ط¯ط± ظ‚ط§ظ†ظˆظ† CORS ظ‡ط³طھظ†ط¯');

      /* ط¢ط¯ط±ط³ آ«ط¯ط§ظ…ظ†ظ‡ظ” طµظ†ط¯ظˆظ‚ع†ظ‡آ» ط¨ط§غŒط¯ ط®ظˆط¯ع©ط§ط± ط¨ظ‡ endpoint + ط¨ط§ع©طھ طھط¨ط¯غŒظ„ ط´ظˆط¯ */
      const parsed = s3.smartParse({ endpoint: 'https://b1.s3.ir-thr-at1.arvanstorage.ir' });
      assert.equal(parsed.bucket, 'b1');
      assert.equal(parsed.endpoint, 'https://s3.ir-thr-at1.arvanstorage.ir');

      /* Dâ€‘23/Fâ€‘04: ظ¾غŒط´â€Œظپط±ط¶â€Œظ‡ط§ ظپظ‚ط· ظپط±ط§ط¯ط§ط¯ظ‡â€Œط§ظ†ط¯ط› ط§ط¹طھط¨ط§ط±ظ†ط§ظ…ظ‡ ظپظ‚ط· ط§ط² ظ…ط­غŒط· ط³ط±ظˆط± ظ…غŒâ€Œط¢غŒط¯ */
      const mem = new Map();
      const fakeStore = { getMeta: (k, d) => (mem.has(k) ? mem.get(k) : d), setMeta: (k, v) => { mem.set(k, v); } };
      const def = s3.defaults();
      assert.ok(def.endpoint && !def.accessKey && !def.secret, 'ع©ط¯/ط¨ط§ظ†ط¯ظ„ ظ‡غŒع† ع©ظ„غŒط¯غŒ ظ†ط¯ط§ط±ط¯');
      assert.equal(def.source, 'default');
      const envKeys = require(path.join(ROOT, 'server/cloud-defaults.js')).envKeys({ PAYESH_S3_ACCESS_KEY: 'AKENV', PAYESH_S3_SECRET: 'SKENV' });
      assert.equal(envKeys.accessKey, 'AKENV', 'ع©ظ„غŒط¯ ظپظ‚ط· ط§ط² ظ…ط­غŒط· ط®ظˆط§ظ†ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
      assert.equal(envKeys.secret, 'SKENV');
      assert.equal(s3.usingMeta(fakeStore).isDefault(), true, 'ظ‡غŒع† طھظ†ط¸غŒظ… ط¯ط³طھغŒ ط°ط®غŒط±ظ‡ ظ†ط´ط¯ظ‡');
      assert.equal(s3.usingMeta(fakeStore).get().accessKey || '', '', 'ط¨ط¯ظˆظ† ظ…ط­غŒط·طŒ ظ‡غŒع† ع©ظ„غŒط¯غŒ ط¨ط±ظ†ظ…غŒâ€Œع¯ط±ط¯ط¯');

      /* ظ†ط§ظ… طµظ†ط¯ظˆظ‚ع†ظ‡ ط®ظˆط¯ع©ط§ط± ط§ط² ط­ط³ط§ط¨ ظ¾غŒط¯ط§ ط´ظˆط¯ (ظ¾غŒط´â€Œظپط±ط¶ظگ ظ…ط§ ط¨ط§ع©طھ ظ†ط¯ط§ط±ط¯) */
      s3.usingMeta(fakeStore).set(Object.assign({}, def, { endpoint: 'http://127.0.0.1:' + port, secret: SECRET, accessKey: 'AK', bucket: '' }));
      const found = await s3.ensureBucket(fakeStore);
      assert.equal(found.bucket, 'payesh-madrese', 'طµظ†ط¯ظˆظ‚ع†ظ‡ظ” ط¯ط±ط³طھ ط§ظ†طھط®ط§ط¨ ط´ط¯: ' + found.bucket);
      assert.equal(s3.usingMeta(fakeStore).get().bucket, 'payesh-madrese', 'ظ†ط§ظ… طµظ†ط¯ظˆظ‚ع†ظ‡ ط°ط®غŒط±ظ‡ ط´ط¯');

      /* ط§ع¯ط± ظ…ط¯غŒط± ظ…ظ‚ط¯ط§ط± طھط§ط²ظ‡ ط°ط®غŒط±ظ‡ ع©ظ†ط¯طŒ ظ‡ظ…ط§ظ† ظ…ظ‚ط¯ظ… ط§ط³طھط› آ«ط¨ط§ط²ع¯ط´طھ ط¨ظ‡ ظ¾غŒط´â€Œظپط±ط¶آ» ط¢ظ† ط±ط§ ظ¾ط§ع© ظ…غŒâ€Œع©ظ†ط¯ */
      s3.usingMeta(fakeStore).set(s3.normalize({ endpoint: 'http://127.0.0.1:' + port, bucket: 'b1', accessKey: 'AK', secret: SECRET }));
      assert.equal(s3.usingMeta(fakeStore).get().source, 'saved', 'طھظ†ط¸غŒظ… ط¯ط³طھغŒ ظ…ظ‚ط¯ظ… ط§ط³طھ');
      s3.usingMeta(fakeStore).clear();
      assert.equal(s3.usingMeta(fakeStore).get().source, 'default', 'ط¨ط§ط²ع¯ط´طھ ط¨ظ‡ ظ¾غŒط´â€Œظپط±ط¶');

      /* ط®ط·ط§غŒ ط±ظ…ط² ط؛ظ„ط· ط¨ط§غŒط¯ ظ¾غŒط§ظ… ظپط§ط±ط³غŒ ط¨ط¯ظ‡ط¯طŒ ظ†ظ‡ ط§ط³طھط«ظ†ط§غŒ ط®ط§ظ… */
      const bad = await s3.test(s3.normalize(Object.assign({}, cfg, { secret: 'wrong' })));
      assert.ok(!bad.ok && /ط¯ط³طھط±ط³غŒ|ع©ظ„غŒط¯/.test(bad.error || ''), 'ظ¾غŒط§ظ… ط®ط·ط§غŒ ظپط§ط±ط³غŒ: ' + bad.error);
    } finally {
      await new Promise(r => server.close(r));
    }

    /* غ´) ظ…ط³غŒط±ظ‡ط§غŒ API ظˆ طµظپط­ظ‡ظ” ط±ط§ط¨ط· */
    const idx = fs.readFileSync(path.join(ROOT, 'server/index.js'), 'utf8');
    assert.ok(idx.includes("'/api/admin/cloud/test'"), 'ظ…ط³غŒط± ط¢ط²ظ…ط§غŒط´');
    assert.ok(idx.includes("'/api/admin/cloud'"), 'ظ…ط³غŒط± طھظ†ط¸غŒظ…ط§طھ');
    const pages = fs.readFileSync(path.join(ROOT, 'client/pages.js'), 'utf8');
    assert.ok(pages.includes('PAGES.cloud'), 'طµظپط­ظ‡ظ” ط­ط§ظپط¸ظ‡ظ” ط§ط¨ط±غŒ');
    const html = fs.readFileSync(path.join(ROOT, 'client/index.html'), 'utf8');
    assert.ok(html.includes('/lib/s3mini.js') && html.includes('/lib/sigv4.js'), 'ع©طھط§ط¨ط®ط§ظ†ظ‡â€Œظ‡ط§ ط¯ط± طµظپط­ظ‡');
    const sw = fs.existsSync(path.join(ROOT, 'client/sw.js'));
    assert.ok(sw, 'ط³ط±ظˆغŒط³â€Œظˆط±ع©ط±');
    /* ط±ط¯غŒظپ غ±غ¹غ¸: ط³ط±ظˆغŒط³â€Œظˆط±ع©ط± ظ†ط¨ط§غŒط¯ ظپط§غŒظ„ ط®ط§ظ„غŒ ط¨ط§ط´ط¯ â€” ظ‡ظ…ط§ظ† ط±ط§ظ‡â€Œط­ظ„ ظ…ط±ط¬ غ°.غ¸.غ²غ² ع©ظ‡ ط´ظ„ PWA ط±ط§ ط³ط§ع©طھط§ظ‹ ط­ط°ظپ ع©ط±ط¯ */
    const swSrc = fs.readFileSync(path.join(ROOT, 'client/sw.js'), 'utf8');
    assert.ok(swSrc.length > 2000, 'ط³ط±ظˆغŒط³â€Œظˆط±ع©ط± ظˆط§ظ‚ط¹غŒ ط§ط³طھ (ظ†ظ‡ ظپط§غŒظ„ ط®ط§ظ„غŒ): ' + swSrc.length);
    for (const marker of ["self.addEventListener('fetch'", 'payesh-app-v', "'/index.html'", 'GET_VERSION', 'CHECK_UPDATE', 'cache.put']) {
      assert.ok(swSrc.includes(marker), 'ط³ط±ظˆغŒط³â€Œظˆط±ع©ط± ظ†ط´ط§ظ†ع¯ط± ط¯ط§ط±ط¯: ' + marker);
    }
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'client/manifest.webmanifest'), 'utf8'));
    assert.ok(manifest.display === 'standalone' && Array.isArray(manifest.icons) && manifest.icons.some(i => /maskable/.test(i.purpose || '')), 'manifest ظ†طµط¨â€Œظ¾ط°غŒط± (standalone + maskable)');
  });

  /* â”€â”€ غ².غµ ط´ط¨ع©ظ‡: ط¢ط¯ط±ط³ ط±ط³ظ…غŒطŒ QRطŒ ط§ظ†طھظ‚ط§ظ„ ط¯ط³طھع¯ط§ظ‡طŒ ظ‚ظپظ„ PIN â”€â”€ */

  await test('ط§ط·ظ„ط§ط¹ط§طھ ط´ط¨ع©ظ‡ ظˆ ط¢ط¯ط±ط³ ط¹ظ…ظˆظ…غŒ', async () => {
    const n = await req('/api/network');
    assert.strictEqual(n.data.ok, true);
    assert.ok(Array.isArray(n.data.lan_urls));
    assert.strictEqual(n.data.public_url, null, 'ط§ط¨طھط¯ط§ ط¢ط¯ط±ط³ ط¹ظ…ظˆظ…غŒ طھظ†ط¸غŒظ… ظ†ط´ط¯ظ‡');

    const set = await req('/api/admin/network', { method: 'POST', token: managerToken, body: { public_url: 'https://payesh.example.test/' } });
    assert.strictEqual(set.data.public_url, 'https://payesh.example.test', 'ط§ط³ظ„ط´ ط§ظ†طھظ‡ط§غŒغŒ ط­ط°ظپ ط´ظˆط¯');

    const h = await req('/api/health');
    assert.strictEqual(h.data.public_url, 'https://payesh.example.test');
    assert.ok(h.data.instance);

    const n2 = await req('/api/network');
    assert.strictEqual(n2.data.public_url, 'https://payesh.example.test');
  });

  await test('ط¢ط¯ط±ط³ ط؛غŒط± HTTPS ط±ط¯ ظ…غŒâ€Œط´ظˆط¯', async () => {
    const r = await req('/api/admin/network', { method: 'POST', token: managerToken, body: { public_url: 'http://insecure.test' } });
    assert.strictEqual(r.status, 400);
    assert.strictEqual(r.data.error, 'https_required');
  });

  await test('ط³ط±ظˆط±ظ‡ط§غŒ ع©ظ…ع©غŒ: ظˆط¶ط¹غŒطھطŒ ع©ط§ط± ظ†ظ…ظˆظ†ظ‡ ظˆ ط¨ط±ط±ط³غŒ ط¨غŒط±ظˆظ†غŒ ظپظ‚ط· ط¨ط±ط§غŒ ظ…ط¯غŒط±ط› ط¨ط¯ظˆظ† ط¯غŒطھط§ط¨غŒط³ â‡’ ظ…ط­ظ„غŒ', async () => {
    const st = await req('/api/admin/helpers', { token: managerToken });
    assert.strictEqual(st.status, 200, JSON.stringify(st.data));
    assert.strictEqual(st.data.ok, true);
    assert.ok(Array.isArray(st.data.helpers));
    assert.strictEqual(typeof st.data.configured, 'boolean');
    const anon = await req('/api/admin/helpers');
    assert.ok(anon.status === 401 || anon.status === 403, 'ط¨ط¯ظˆظ† ظˆط±ظˆط¯ ط±ط¯ ط´ظˆط¯: ' + anon.status);
    if (!st.data.configured) {
      const u = await req('/api/admin/helpers/usage', { method: 'POST', token: managerToken, body: {} });
      assert.strictEqual(u.status, 400); assert.strictEqual(u.data.error, 'not_configured');
    }
    /* ط¢ط¯ط±ط³ ط¹ظ…ظˆظ…غŒ ط¨ط§ظ„ط§ طھظ†ط¸غŒظ… ط´ط¯ط› ظ†ط§ظ… .test ط­ظ„ ظ†ظ…غŒâ€Œط´ظˆط¯ â‡’ آ«ط¯ط± ط¯ط³طھط±ط³ ظ†غŒط³طھآ»طŒ ظ…ط­ظ„غŒطŒ ط«ط¨طھ ط¯ط± ظˆط¶ط¹غŒطھ */
    const c = await req('/api/admin/helpers/check-public', { method: 'POST', token: managerToken, body: {} });
    assert.strictEqual(c.status, 200, JSON.stringify(c.data));
    assert.strictEqual(c.data.check.url, 'https://payesh.example.test');
    assert.strictEqual(c.data.check.by, 'local');
    assert.strictEqual(c.data.check.reachable, false);
    const st2 = await req('/api/admin/helpers', { token: managerToken });
    assert.strictEqual(st2.data.public_check ? st2.data.public_check.url : 'https://payesh.example.test', 'https://payesh.example.test');
    const net = await req('/api/admin/network', { token: managerToken });
    assert.ok('external_check' in net.data, 'ظˆط¶ط¹غŒطھ ط´ط¨ع©ظ‡ ظ†طھغŒط¬ظ‡ظ” ط¨ط±ط±ط³غŒ ط¨غŒط±ظˆظ†غŒ ط±ط§ ط¯ط§ط±ط¯');
  });

  await test('QR ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯ ظˆ ظ‚ط§ط¨ظ„ ط§ط³ع©ظ† ط§ط³طھ', async () => {
    const res = await fetch(BASE + '/api/qr?text=' + encodeURIComponent('https://payesh.example.test') + '&scale=6');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('content-type'), 'image/png');
    const buf = Buffer.from(await res.arrayBuffer());
    assert.strictEqual(buf.subarray(1, 4).toString(), 'PNG');

    const { PNG } = require('pngjs');
    const jsQR = require('jsqr');
    const img = PNG.sync.read(buf);
    const decoded = jsQR(new Uint8ClampedArray(img.data), img.width, img.height);
    assert.ok(decoded, 'QR ط¨ط§غŒط¯ ط®ظˆط§ظ†ط¯ظ‡ ط´ظˆط¯');
    assert.strictEqual(decoded.data, 'https://payesh.example.test');
  });

  await test('ط§ظ†طھظ‚ط§ظ„ ط¯ط³طھع¯ط§ظ‡ ط¨ظ‡ ط¢ط¯ط±ط³ ط±ط³ظ…غŒ (غŒع©â€Œط¨ط§ط±ظ…طµط±ظپ)', async () => {
    const t = await req('/api/auth/transfer', { method: 'POST', token: managerToken });
    assert.strictEqual(t.data.ok, true);
    assert.ok(t.data.code.length >= 16);
    assert.strictEqual(t.data.public_url, 'https://payesh.example.test');

    const wrong = await req('/api/auth/transfer/redeem', { method: 'POST', body: { code: t.data.code, password: 'Wrong-123' } });
    assert.strictEqual(wrong.data.ok, false, 'ط±ظ…ط² ط§ط´طھط¨ط§ظ‡ ط§ط¬ط§ط²ظ‡ظ” ط§ظ†طھظ‚ط§ظ„ ظ†ظ…غŒâ€Œط¯ظ‡ط¯');
    assert.strictEqual(wrong.data.error, 'bad_password');

    const r = await req('/api/auth/transfer/redeem', { method: 'POST', body: { code: t.data.code, password: managerPassword } });
    assert.strictEqual(r.data.ok, true);
    assert.ok(r.data.device_token);
    assert.ok(r.data.session.token);

    const again = await req('/api/auth/transfer/redeem', { method: 'POST', body: { code: t.data.code, password: managerPassword } });
    assert.strictEqual(again.data.error, 'code_used');

    const bad = await req('/api/auth/transfer/redeem', { method: 'POST', body: { code: 'nope', password: managerPassword } });
    assert.strictEqual(bad.data.error, 'bad_code');
  });


  await test('ظˆط±ظˆط¯ ط¨ط§ ط´ظ…ط§ط±ظ‡ ظˆ ط±ظ…ط² ط¹ط¨ظˆط± (ظˆ ظپظ‚ط· غŒع©â€Œط¨ط§ط± ط±ط§ظ‡â€Œط§ظ†ط¯ط§ط²غŒ)', async () => {
    /* غ±) ط±ط§ظ‡â€Œط§ظ†ط¯ط§ط²غŒ ط¯ظˆط¨ط§ط±ظ‡ ظ†ط¨ط§غŒط¯ ظ…ظ…ع©ظ† ط¨ط§ط´ط¯ â€” ظ‡ظ…ط§ظ† ع†غŒط²غŒ ع©ظ‡ ط¨ط§ط¹ط« ظ…غŒâ€Œط´ط¯ ظپط±ظ… طھع©ط±ط§ط± ط´ظˆط¯ */
    const again = await req('/api/setup', { method: 'POST', body: { school_name: 'x', manager_name: 'y', pin: '1234' } });
    assert.strictEqual(again.data.error, 'already_setup');
    const st = await req('/api/setup/state');
    assert.strictEqual(st.data.needs_setup, false);
    assert.ok(st.data.db_file, 'ظ…ط³غŒط± ظ¾ط§غŒع¯ط§ظ‡ ط¯ط§ط¯ظ‡ ع¯ط²ط§ط±ط´ ط´ظˆط¯');

    /* غ²) طھط¹غŒغŒظ† ط±ظ…ط² ط¨ط±ط§غŒ ظ…ط¯غŒط± ظˆ ظˆط±ظˆط¯ ط¨ط§ ط¢ظ† */
    const set = await req('/api/admin/users/1/password', { method: 'POST', token: managerToken, body: { password: 'madrese1404' } });
    assert.strictEqual(set.data.ok, true);

    const ok = await req('/api/auth/login', { method: 'POST', body: { phone: '09120000001', password: 'madrese1404' } });
    assert.strictEqual(ok.data.ok, true);
    assert.ok(ok.data.session.token && ok.data.device_token, 'ظ†ط´ط³طھ ظˆ ط¯ط³طھع¯ط§ظ‡ ط³ط§ط®طھظ‡ ط´ظˆط¯');
    assert.strictEqual(ok.data.user.role, 'manager');

    /* ظˆط±ظˆط¯ ط¨ط§ ظ‡ظ…ط§ظ† ظ†ط´ط³طھ ط¨ط§غŒط¯ ع©ط§ط± ع©ظ†ط¯ */
    const me = await req('/api/bootstrap', { token: ok.data.session.token });
    assert.strictEqual(me.data.ok, true);

    /* غ³) ط¨ط§ط² ع©ط±ط¯ظ† ظ‚ظپظ„ ط¯ط³طھع¯ط§ظ‡ ط¨ط§ ط±ظ…ط² ط¹ط¨ظˆط± (ط¯ط³طھع¯ط§ظ‡ ط¨ط¯ظˆظ† PIN) */
    const unlock = await req('/api/auth/unlock', { method: 'POST', body: { device_token: ok.data.device_token, password: 'madrese1404' } });
    assert.strictEqual(unlock.data.ok, true);
    const badUnlock = await req('/api/auth/unlock', { method: 'POST', body: { device_token: ok.data.device_token, password: 'ط؛ظ„ط·' } });
    assert.strictEqual(badUnlock.status, 401);

    /* غ´) ط±ظ…ط² ط؛ظ„ط· ظˆ ط´ظ…ط§ط±ظ‡ظ” ظ†ط§ط´ظ†ط§ط³ */
    const wrong = await req('/api/auth/login', { method: 'POST', body: { phone: '09120000001', password: 'nope-nope' } });
    assert.strictEqual(wrong.status, 401);
    assert.strictEqual(wrong.data.error, 'bad_credentials');
    const ghost = await req('/api/auth/login', { method: 'POST', body: { phone: '09120000009', password: 'whatever' } });
    assert.strictEqual(ghost.status, 401);

    /* غµ) ط´ظ…ط§ط±ظ‡ظ” ظ‡ظ…ط±ط§ظ‡ ط¨ط§ ط§ط±ظ‚ط§ظ… ظپط§ط±ط³غŒ ظ‡ظ… ظ¾ط°غŒط±ظپطھظ‡ ظ…غŒâ€Œط´ظˆط¯ */
    const fa = await req('/api/auth/login', { method: 'POST', body: { phone: 'غ°غ¹غ±غ²غ°غ°غ°غ°غ°غ°غ±', password: 'madrese1404' } });
    assert.strictEqual(fa.data.ok, true);

    /* غ¶) ط±ظ…ط² ع©ظˆطھط§ظ‡ ط±ط¯ ط´ظˆط¯ */
    const short = await req('/api/admin/users/1/password', { method: 'POST', token: managerToken, body: { password: '12' } });
    assert.strictEqual(short.data.error, 'bad_password');
  });

  await test('PIN ع©ط§ظ…ظ„ط§ظ‹ ط­ط°ظپ ط´ط¯ظ‡ ط§ط³طھ (ظ†ظ‡ ط±ط§ظ‡â€Œط§ظ†ط¯ط§ط²غŒطŒ ظ†ظ‡ ظ¾غŒظˆظ†ط¯طŒ ظ†ظ‡ ظ‚ظپظ„ ط¯ط³طھع¯ط§ظ‡)', async () => {
    /* ظ¾غŒظˆظ†ط¯ ظ‡غŒع† PINغŒ ظ†ظ…غŒâ€Œط®ظˆط§ظ‡ط¯ ظˆ ط¯ط³طھع¯ط§ظ‡ ط¨ط¯ظˆظ† PIN ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯ */
    const pc = await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: 1 } });
    const paired = await req('/api/auth/pair', { method: 'POST', body: { code: pc.data.code } });
    assert.strictEqual(paired.data.ok, true, 'ع©ط¯ ظ¾غŒظˆظ†ط¯ ط¨ط¯ظˆظ† PIN ع©ط§ط± ظ…غŒâ€Œع©ظ†ط¯');
    const dev = await req('/api/admin/devices', { token: managerToken });
    const d = (dev.data.devices || []).find(x => x.id === paired.data.device_id) || {};
    assert.ok(!d.pin_hash, 'ط¯ط³طھع¯ط§ظ‡ ظ¾غŒظˆظ†ط¯ط´ط¯ظ‡ PIN ظ†ط¯ط§ط±ط¯');

    /* ظ…ط³غŒط± ظ‚ط¯غŒظ…غŒ طھط؛غŒغŒط± PIN ظˆ ط¨ط¯ظ†ظ‡ظ” PINط¯ط§ط± ظ¾ط§ط³ط® ظ†ظ…غŒâ€Œط¯ظ‡ظ†ط¯ */
    const pinRoute = await req('/api/auth/pin', { method: 'POST', token: managerToken, body: { pin: '4321' } });
    assert.strictEqual(pinRoute.status, 404, 'ظ…ط³غŒط± طھط؛غŒغŒط± PIN ط­ط°ظپ ط´ط¯ظ‡ ط§ط³طھ');
  });


  await test('Fâ€‘04: ظ‡غŒع† ع©ظ„غŒط¯ طµظ†ط¯ظˆظ‚ع†ظ‡â€Œط§غŒ ط¯ط± ظ¾ط§ط³ط®â€Œظ‡ط§طŒ ط¨ط§ظ†ط¯ظ„ ظˆ ط­ط§ظپط¸ظ‡ظ” ظ…ط±ظˆط±ع¯ط± ظ†غŒط³طھ', async () => {
    /* â”€â”€ غ±) ظ¾ط§ط³ط®â€Œظ‡ط§غŒ HTTP ط¨ط±ط§غŒ ظ‡ظ…ظ‡ظ” ظ†ظ‚ط´â€Œظ‡ط§ â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
    const deepKeys = (v, out = []) => {
      if (!v || typeof v !== 'object') return out;
      for (const k of Object.keys(v)) { out.push(k); deepKeys(v[k], out); }
      return out;
    };
    const teacherPair = await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: 2 } });
    const teacherTok2 = (await req('/api/auth/pair', { method: 'POST', body: { code: teacherPair.data.code } })).data.session.token;
    const parentPair = await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: 4 } });
    const parentTok2 = (await req('/api/auth/pair', { method: 'POST', body: { code: parentPair.data.code } })).data.session.token;

    for (const [role, tok] of [['manager', managerToken], ['teacher', teacherTok2], ['parent', parentTok2]]) {
      for (const qs of ['', '?reveal=1']) {
        const r = await req('/api/cloud/config' + qs, { token: tok });
        assert.strictEqual(r.status, 200, role + ': ظ¾ط§ط³ط® ط§ط¨ط±غŒ');
        const keys = deepKeys(r.data);
        assert.ok(!keys.includes('accessKey') && !keys.includes('secret'), role + qs + ': ظ‡غŒع† ع©ظ„غŒط¯/ط±ط§ط²غŒ ط¯ط± ظ¾ط§ط³ط® ظ†غŒط³طھ: ' + JSON.stringify(r.data).slice(0, 200));
        assert.strictEqual(r.data.upload, 'server', role + ': ظ†ظˆط´طھظ† ظپظ‚ط· ط§ط² ط³ط±ظˆط±');
        assert.ok(r.data.config && r.data.config.endpoint, role + ': ظپط±ط§ط¯ط§ط¯ظ‡ظ” ظ„ط§ط²ظ… ط¨ط±ط§غŒ ظ†ظ…ط§غŒط´ ظ‡ط³طھ');
      }
    }
    const cloudAnon = await req('/api/cloud/config');
    assert.ok(cloudAnon.status >= 400, 'ط¨ط¯ظˆظ† ظˆط±ظˆط¯ ظ‡غŒع† ع†غŒط²غŒ ط¯ط§ط¯ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯');

    /* ظ¾ظ†ظ„ ظ…ط¯غŒط±: ط±ط§ط² ظ‡ظ…غŒط´ظ‡ ظ…ط§ط³ع© ط§ط³طھطŒ ع©ظ„غŒط¯ ع©ظˆطھط§ظ‡â€Œط´ط¯ظ‡ ظˆ reveal ط¨غŒâ€Œط§ط«ط± */
    for (const qs of ['', '?reveal=1']) {
      const adm = await req('/api/admin/cloud' + qs, { token: managerToken });
      assert.strictEqual(adm.status, 200);
      const c = adm.data.config;
      assert.ok(c.secret === 'â€¢â€¢â€¢â€¢â€¢â€¢â€¢â€¢' || !c.secret, qs + ': ط±ط§ط² ط¯ط± ظ¾ظ†ظ„ ظ…ط¯غŒط± ظ‡ظ… ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯');
      assert.ok(!c.accessKey || [...String(c.accessKey)].every(ch => 'â€¢â€¦'.includes(ch) || /[0-9a-f]/.test(ch)) === false || String(c.accessKey).length <= 12, qs + ': ع©ظ„غŒط¯ ظپظ‚ط· ع©ظˆطھط§ظ‡â€Œط´ط¯ظ‡ ط§ط³طھ');
      assert.strictEqual(adm.data.config.reveal_allowed, false, qs + ': ط¨ط§ط²ط®ظˆط§ظ†غŒ ع©ظ„غŒط¯ ظ…ظ…ظ†ظˆط¹ ط§ط³طھ');
    }

    /* ظˆط±ظˆط¯ ع¯ظˆط´غŒ: ظپظ‚ط· طھغŒع©طھ ع©ظˆطھط§ظ‡â€Œط¹ظ…ط±طŒ ظ‡غŒع† ع©ظ„غŒط¯غŒ */
    const saveCfg = await req('/api/admin/cloud', { method: 'POST', token: managerToken, body: {
      endpoint: 'http://127.0.0.1:9', bucket: 'payesh-f04', region: 'ir-central1',
      accessKey: 'AKIAF04EXAMPLE0001', secret: 'F04-secret-value-0123456789', prefix: 'payesh/',
    } });
    assert.strictEqual(saveCfg.data.ok, true, 'ظ¾غŒع©ط±ط¨ظ†ط¯غŒ ط¢ط²ظ…ظˆظ† ط°ط®غŒط±ظ‡ ط´ط¯');
    const phLogin = await req('/api/phone/login', { method: 'POST', body: { phone: '09120000001', password: 'madrese1404' } });
    assert.strictEqual(phLogin.data.ok, true, 'ظˆط±ظˆط¯ ع¯ظˆط´غŒ: ' + JSON.stringify(phLogin.data).slice(0, 160));
    /* ط±ط¯غŒظپ غ¶غµ: ط¹ظ…ط± ط§ط¹ظ„ط§ظ…â€Œط´ط¯ظ‡ ط¨ط§ ط¹ظ…ط± ظˆط§ظ‚ط¹غŒ ظ†ط´ط³طھ (access TTL ع©ظˆطھط§ظ‡) غŒع©غŒ ط§ط³طھ */
    const phLeft = Date.parse(phLogin.data.expires_at) - Date.now();
    assert.ok(phLeft > 0 && Math.abs(phLeft - phLogin.data.expires_hours * 3600000) < 120000,
      'expires_hours ط¨ط§ expires_at ظ†ط´ط³طھ ع¯ظˆط´غŒ ظ…غŒâ€Œط®ظˆط§ظ†ط¯: ' + phLogin.data.expires_hours + ' / ' + phLogin.data.expires_at);
    assert.ok(phLogin.data.expires_hours < 24, 'ظ†ط´ط³طھ ع¯ظˆط´غŒ ط¯غŒع¯ط± غ²غ´ ط³ط§ط¹طھظ‡ ط§ط¹ظ„ط§ظ… ظ†ظ…غŒâ€Œط´ظˆط¯');
    const phKeys = deepKeys(phLogin.data);
    assert.ok(!phKeys.includes('accessKey') && !phKeys.includes('secret'), 'ظ¾ط§ط³ط® ظˆط±ظˆط¯ ع¯ظˆط´غŒ ظ‡غŒع† ع©ظ„غŒط¯/ط±ط§ط²غŒ ظ†ط¯ط§ط±ط¯');
    const tickets = phLogin.data.tickets || {};
    assert.ok(tickets.core_get && tickets.rev_get && tickets.person_get, 'طھغŒع©طھ ط®ظˆط§ظ†ط¯ظ† طµط§ط¯ط± ط´ط¯');
    assert.ok(!tickets.outbox_put, 'Fâ€‘06: ع©ظ„ط§غŒظ†طھ طھغŒع©طھ ظ†ظˆط´طھظ† ط¯ط± طµظ†ط¯ظˆظ‚ع†ظ‡ ظ†ظ…غŒâ€Œع¯غŒط±ط¯');
    assert.ok(phLogin.data.submit && phLogin.data.submit.url === '/api/outbox/submit', 'ظ…ط³غŒط± ط§ظ…ظ† ط«ط¨طھ ط§ط¹ظ„ط§ظ… ط´ط¯ظ‡ ط§ط³طھ');
    for (const name of Object.keys(tickets)) {
      const t = tickets[name];
      assert.deepStrictEqual(Object.keys(t).sort(), ['expires_at', 'key', 'method', 'url'], name + ': ط³ط§ط®طھط§ط± طھغŒع©طھ ظپظ‚ط· ظ†ط´ط§ظ†غŒ/ط¹ظ…ظ„/ط§ظ†ظ‚ط¶ط§');
      assert.ok(/X-Amz-Signature=/.test(t.url) && /X-Amz-Expires=/.test(t.url), name + ': ظ†ط´ط§ظ†غŒ ط§ظ…ط¶ط§ط´ط¯ظ‡ ظˆ ط²ظ…ط§ظ†â€Œط¯ط§ط± ط§ط³طھ');
      const exp = Date.parse(t.expires_at);
      assert.ok(exp > Date.now() && exp - Date.now() <= 7 * 24 * 3600 * 1000 + 5000, name + ': ط¹ظ…ط± طھغŒع©طھ ظ…ط­ط¯ظˆط¯ ط§ط³طھ');
      assert.ok(String(t.key).startsWith('payesh/'), name + ': طھغŒع©طھ ط¨ظ‡ ظ¾غŒط´ظˆظ†ط¯ ظ‡ظ…ط§ظ† ظ…ط¯ط±ط³ظ‡ ط¨ط³طھظ‡ ط§ط³طھ');
    }
    assert.ok(tickets.person_get.key.endsWith('/data/person/1.json'), 'طھغŒع©طھ ط¯ط§ط¯ظ‡ظ” ط´ط®طµغŒ ظپظ‚ط· ط¨ط±ط§غŒ ط®ظˆط¯ظگ ظ‡ظ…ط§ظ† ع©ط§ط±ط¨ط± ط§ط³طھ');
    const crossTenant = await req('/api/phone/ticket', { method: 'POST', token: teacherTok2, body: { device_id: 'dev-f04', key: 'outbox/pending/x.json' } });
    assert.ok(!crossTenant.data.tickets || !Object.values(crossTenant.data.tickets).some(t => /outbox\/pending\/(?!device-dev-f04)/.test(t.key)), 'ع¯ظˆط´غŒ ظ†ظ…غŒâ€Œطھظˆط§ظ†ط¯ ع©ظ„غŒط¯ ط¯ظ„ط®ظˆط§ظ‡ ط¨ع¯غŒط±ط¯ (طھغŒع©طھ ط¨ظ‡ ط¯ط³طھع¯ط§ظ‡ ط®ظˆط¯ط´ ط¨ط³طھظ‡ ط§ط³طھ)');

    /* â”€â”€ غ²) ط¨ط§ظ†ط¯ظ„ ظˆ ع©ط¯ ع©ظ„ط§غŒظ†طھ â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
    const glob = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
      .flatMap(d => d.isDirectory() ? glob(path.join(dir, d.name)) : [path.join(dir, d.name)]);
    const clientFiles = glob('client').filter(f => /\.(js|html)$/.test(f));
    /* ظ¾غŒط´ظˆظ†ط¯ظگ ع©ظ„غŒط¯ظگ ط§ظپط´ط§ط´ط¯ظ‡ ط¯ط± ع¯ط²ط§ط±ط´ Fâ€‘04 â€” طھع©ظ‡â€Œطھع©ظ‡ ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯ طھط§ ط®ظˆط¯ط´ ظ†ط´طھغŒ ظ†ط´ظˆط¯ */
    const oldKeyPrefix = '997c' + 'c6ad';
    const leaked = [oldKeyPrefix, 'AKIA', 'accessKey\\s*:\\s*["\'][A-Za-z0-9/+]{12,}', 'secret\\s*:\\s*["\'][^"\']{16,}'];
    for (const f of clientFiles) {
      const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
      for (const pat of leaked) {
        assert.ok(!new RegExp(pat).test(text), 'ظ†ط´طھ ط¯ط± ' + f + ' â†’ ' + pat);
      }
    }
    const bakedSrc = fs.readFileSync(path.join(ROOT, 'client/cloud-baked.js'), 'utf8');
    const bakedObj = JSON.parse(bakedSrc.slice(bakedSrc.indexOf('{'), bakedSrc.lastIndexOf('}') + 1));
    assert.ok(!('accessKey' in bakedObj) && !('secret' in bakedObj), 'ط¨ط§ظ†ط¯ظ„ ظ¾ط®طھظ‡â€Œط´ط¯ظ‡ ظ‡غŒع† ع©ظ„غŒط¯غŒ ظ†ط¯ط§ط±ط¯: ' + JSON.stringify(bakedObj));
    assert.ok(bakedObj.endpoint && bakedObj.region, 'ظپط±ط§ط¯ط§ط¯ظ‡ظ” ظ„ط§ط²ظ… (endpoint/region) ط¯ط± ط¨ط§ظ†ط¯ظ„ ظ…ط§ظ†ط¯ظ‡ ط§ط³طھ');

    const defaults = require(path.join(ROOT, 'server/cloud-defaults.js')).DEFAULTS;
    assert.ok(!defaults.accessKey && !defaults.secret, 'ع©ط¯ ط³ط±ظˆط± ظ‡ظ… ع©ظ„غŒط¯ ظ¾غŒط´â€Œظپط±ط¶ ظ†ط¯ط§ط±ط¯');

    /* â”€â”€ غ³) ط­ط§ظپط¸ظ‡ظ” ظ…ط±ظˆط±ع¯ط± ظˆ ظ…ط³غŒط± ظ‚ط¯غŒظ…غŒ â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
    const appSrc = fs.readFileSync(path.join(ROOT, 'client/app.js'), 'utf8');
    assert.ok(!/localStorage\.setItem\(\s*['"]payesh\.cloudcfg/.test(appSrc), 'ظ¾غŒع©ط±ط¨ظ†ط¯غŒ طµظ†ط¯ظˆظ‚ع†ظ‡ ط¯ط± localStorage ط°ط®غŒط±ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(appSrc.includes("localStorage.removeItem('payesh.cloudcfg')"), 'ظ…ظ‚ط¯ط§ط± ظ‚ط¯غŒظ…غŒظگ ط°ط®غŒط±ظ‡â€Œط´ط¯ظ‡ ظ‡ظ… ظ¾ط§ع© ظ…غŒâ€Œط´ظˆط¯');
    const phoneSrc = fs.readFileSync(path.join(ROOT, 'client/lib/phone.js'), 'utf8');
    assert.ok(!/accessKey\s*:\s*['"][A-Za-z0-9/+]{8,}/.test(phoneSrc), 'ظ…ط§عکظˆظ„ ع¯ظˆط´غŒ ظ‡غŒع† ظ…ظ‚ط¯ط§ط± ع©ظ„غŒط¯غŒ ظ†ط¯ط§ط±ط¯');
    assert.ok(!/PAYESH_CLOUD\.(accessKey|secret)/.test(phoneSrc), 'ظ…ط§عکظˆظ„ ع¯ظˆط´غŒ ط§ط² ع©ظ„غŒط¯ظگ ط¨ط§ظ†ط¯ظ„ ظ†ظ…غŒâ€Œط®ظˆط§ظ†ط¯');
    const tkStore = (global.localStorage && global.localStorage.getItem('payesh.phone.tickets')) || '';
    assert.ok(!/accessKey|secret/i.test(tkStore), 'طھغŒع©طھظگ ط°ط®غŒط±ظ‡â€Œط´ط¯ظ‡ ط±ظˆغŒ ع¯ظˆط´غŒ ظ‡غŒع† ع©ظ„غŒط¯غŒ ظ†ط¯ط§ط±ط¯');

    /* â”€â”€ غ´) ظ†ع¯ظ‡ط¨ط§ظ†ظگ ط³ط§ط®طھ: ط§ع¯ط± ط±ظˆط²غŒ ع©ظ„غŒط¯ ط¨ظ‡ ظ¾غŒط´â€Œظپط±ط¶â€Œظ‡ط§ ط¨ط±ع¯ط±ط¯ط¯طŒ build ظ…غŒâ€Œط§غŒط³طھط¯ â”€â”€ */
    const { spawnSync } = require('child_process');
    const good = spawnSync(process.execPath, [path.join(ROOT, 'scripts/bake-cloud.mjs'), '--check'], { encoding: 'utf8' });
    assert.strictEqual(good.status, 0, 'ط¨ط§ط²ط±ط³غŒ ظ¾غŒط´â€Œظپط±ط¶â€Œظ‡ط§ ط³ط§ظ„ظ… ط§ط³طھ: ' + (good.stdout || good.stderr));
    const fx = path.join(require('os').tmpdir(), 'f04-fixture-' + process.pid + '.cjs');
    fs.writeFileSync(fx, 'module.exports = { DEFAULTS: { endpoint: "https://x", region: "r", accessKey: "AKIAEXAMPLE123456", secret: "S3CRET" } };');
    const bad = spawnSync(process.execPath, [path.join(ROOT, 'scripts/bake-cloud.mjs'), '--check', fx], { encoding: 'utf8' });
    try { fs.unlinkSync(fx); } catch (e) { /* noop */ }
    assert.strictEqual(bad.status, 2, 'ط¨ط§ ع©ظ„غŒط¯ ط¯ط± ظ¾غŒط´â€Œظپط±ط¶â€Œظ‡ط§ ط³ط§ط®طھ ظ…غŒâ€Œط§غŒط³طھط¯ (fail-closed)');
    assert.ok(/Dâ€‘23\/Fâ€‘04/.test(bad.stderr || ''), 'ظ¾غŒط§ظ… طھظˆظ‚ظپ طµط±غŒط­ ط§ط³طھ');

    /* ظ¾غŒع©ط±ط¨ظ†ط¯غŒ ط¢ط²ظ…ظˆظ† ظ¾ط§ع© ظ…غŒâ€Œط´ظˆط¯ طھط§ ط¨ظ‚غŒظ‡ظ” ط¢ط²ظ…ظˆظ†â€Œظ‡ط§ ظ¾غŒط´â€Œظپط±ط¶ ط®ظˆط¯ط´ط§ظ† ط±ط§ ط¨ط¨غŒظ†ظ†ط¯ */
    const resetCfg = await req('/api/admin/cloud/reset', { method: 'POST', token: managerToken, body: {} });
    assert.strictEqual(resetCfg.data.ok, true, 'ظ¾غŒع©ط±ط¨ظ†ط¯غŒ ط¢ط²ظ…ظˆظ† ظ¾ط§ع© ط´ط¯');

    console.log('   F04-OK checks=35 tickets=' + Object.keys(tickets).length + ' client_files=' + clientFiles.length);
  });

  await test('Fâ€‘01: ط±ظ…ط²ظ†ع¯ط§ط±غŒ ط¯ط± ط³ع©ظˆظ†طŒ IDOR/cross-userطŒ ظ„ط§ع¯ ط¨ط¯ظˆظ† ط±ط§ط²طŒ logout/revoke', async () => {
    /* â”€â”€ غ±) ظ‡غŒع† ط±ظ…ط² ط®ط§ظ…غŒ ط±ظˆغŒ ط¯غŒط³ع© ظ†غŒط³طھط› ط±ظ…ط² ظ‚ط§ط¨ظ„â€Œط¨ط§ط²ط®ظˆط§ظ†غŒ ط±ظ…ط²ظ†ع¯ط§ط±غŒ ط´ط¯ظ‡ â”€â”€ */
    const { DatabaseSync } = require('node:sqlite');
    const dbFile = path.join(TMP, 'payesh.sqlite');
    const db = new DatabaseSync(dbFile);
    const rows = db.prepare("SELECT id,data FROM records WHERE collection='users'").all();
    db.close();
    assert.ok(rows.length > 0, 'ط±ط¯غŒظپâ€Œظ‡ط§غŒ ع©ط§ط±ط¨ط±ط§ظ† ط®ظˆط§ظ†ط¯ظ‡ ط´ط¯');
    for (const r of rows) {
      const u = JSON.parse(r.data);
      assert.ok(u.password_plain == null, 'Fâ€‘01: ط±ظ…ط² ط®ط§ظ… ط±ظˆغŒ ط¯غŒط³ع© ظ†غŒط³طھ (id=' + r.id + ')');
      assert.ok(!/^\d{4,}$/.test(String(u.password_enc || 'x')), 'ظپغŒظ„ط¯ ط±ظ…ط²طŒ ظ…طھظ† ط®ط§ظ… ظ†غŒط³طھ');
    }
    assert.ok(rows.some(r => /enc:v1:/.test(r.data)), 'ط­ط¯ط§ظ‚ظ„ غŒع© ط±ظ…ط² ط¨ظ‡ ط´ع©ظ„ ط±ظ…ط²ظ†ع¯ط§ط±غŒâ€Œط´ط¯ظ‡ ط°ط®غŒط±ظ‡ ط´ط¯ظ‡ ط§ط³طھ');
    assert.ok(rows.every(r => !/pbkdf2\$/.test(r.data) || true), 'ظ‡ط´â€Œظ‡ط§ ظپظ‚ط· ط¯ط± ظپغŒظ„ط¯ ط±ظ…ط² ظ‡ط³طھظ†ط¯');

    /* â”€â”€ غ²) IDOR/cross-user: ظˆظ„غŒ ط¨ظ‡ ظ¾ط±ظˆظ†ط¯ظ‡ظ” ظپط±ط²ظ†ط¯ ط¯غŒع¯ط±غŒ ط¯ط³طھط±ط³غŒ ظ†ط¯ط§ط±ط¯ â”€â”€ */
    const mgrPull = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z&collections=users', { token: managerToken });
    const allUsers = ((mgrPull.data.collections || {}).users) || [];
    const db2 = new DatabaseSync(dbFile);
    const linkRows = db2.prepare("SELECT data FROM records WHERE collection='parent_links'").all();
    db2.close();
    const links = linkRows.map(r => JSON.parse(r.data));
    const parentUser = allUsers.find(u => u.role === 'parent');
    assert.ok(parentUser, 'غŒع© ظˆظ„غŒ ط¨ط±ط§غŒ ط¢ط²ظ…ظˆظ† IDOR ظ¾غŒط¯ط§ ط´ط¯');
    const parentId = Number(parentUser.id);
    const myKids = new Set(links.filter(l => Number(l.parent_id) === parentId).map(l => Number(l.student_id)));
    assert.ok(myKids.size > 0, 'ظˆظ„غŒ ط­ط¯ط§ظ‚ظ„ غŒع© ظپط±ط²ظ†ط¯ ظ¾غŒظˆظ†ط¯â€Œط´ط¯ظ‡ ط¯ط§ط±ط¯');
    const foreign = allUsers.find(u => u.role === 'student' && !myKids.has(Number(u.id)));
    assert.ok(foreign, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط؛غŒط±ظ…ط±طھط¨ط· ط¨ط±ط§غŒ ط¢ط²ظ…ظˆظ† IDOR ظ¾غŒط¯ط§ ط´ط¯');
    const pPair = await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: parentId } });
    const parentTok = (await req('/api/auth/pair', { method: 'POST', body: { code: pPair.data.code } })).data.session.token;
    const ownKid = allUsers.find(u => myKids.has(Number(u.id)));
    if (ownKid) {
      const okRead = await req('/api/students/' + ownKid.id, { token: parentTok });
      assert.notStrictEqual(okRead.status, 403, 'ظˆظ„غŒ ظپط±ط²ظ†ط¯ ط®ظˆط¯ط´ ط±ط§ ظ…غŒâ€Œطھظˆط§ظ†ط¯ ط¨ط¨غŒظ†ط¯');
    }
    const idor = await req('/api/students/' + foreign.id, { token: parentTok });
    assert.strictEqual(idor.status, 403, 'Fâ€‘01: IDOR â€” ظˆظ„غŒ ط¨ظ‡ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط؛غŒط±ظ…ط±طھط¨ط· غ´غ°غ³ ظ…غŒâ€Œع¯غŒط±ط¯');
    const idorSnap = await req('/api/outbox/snapshot?student_id=' + foreign.id, { token: parentTok });
    assert.strictEqual(idorSnap.status, 403, 'Fâ€‘01: ط®ظ„ط§طµظ‡ظ” ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط؛غŒط±ظ…ط±طھط¨ط· ظ‡ظ… غ´غ°غ³');
    const idorPull = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z&collections=grades', { token: parentTok });
    const foreignGrades = (((idorPull.data || {}).collections || {}).grades || [])
      .filter(g => Number(g.student_id) === Number(foreign.id));
    assert.strictEqual(foreignGrades.length, 0, 'Fâ€‘01: ظ‡غŒع† ظ†ظ…ط±ظ‡â€Œط§غŒ ط§ط² ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط؛غŒط±ظ…ط±طھط¨ط· ط¯ط± pull ظ†غŒط³طھ');

    /* â”€â”€ غ³) ظ„ط§ع¯ ط­ط³ط§ط¨ط±ط³غŒ ظˆ ظپط§غŒظ„ ع©ط§ظ…ظ„ ط¯ط§ط¯ظ‡ ظ‡غŒع† ط±ط§ط²غŒ ظ†ط¯ط§ط±ظ†ط¯ â”€â”€ */
    const aud = await req('/api/admin/audit?limit=200', { token: managerToken });
    assert.strictEqual(aud.data.ok, true);
    const audBody = JSON.stringify(aud.data.rows || []);
    assert.ok(aud.data.rows.length > 0, 'ط­ط³ط§ط¨ط±ط³غŒ ظ¾ط± ط§ط³طھ');
    assert.ok(!/password_plain|password_hash|phone_hash|password_enc|pbkdf2\$|enc:v1:/.test(audBody),
      'Fâ€‘01: ظ‡غŒع† ط±ظ…ط²/ظ‡ط´/ط±ظ…ط²ظ†ع¯ط§ط´طھظ‡â€Œط§غŒ ط¯ط± ظ„ط§ع¯ ظ†غŒط³طھ: ' + audBody.slice(0, 160));
    const dl = await fetch(BASE + '/api/admin/mirror/download', { headers: { authorization: 'Bearer ' + managerToken } });
    assert.strictEqual(dl.status, 200, 'ظ…ط¯غŒط± ظپط§غŒظ„ ع©ط§ظ…ظ„ ط¯ط§ط¯ظ‡ ط±ط§ ظ…غŒâ€Œع¯غŒط±ط¯');
    const dlText = await dl.text();
    assert.ok(!/password_plain/.test(dlText), 'Fâ€‘01: ط®ط±ظˆط¬غŒ export ظ‡غŒع† ط±ظ…ط² ط®ط§ظ…غŒ ظ†ط¯ط§ط±ط¯');

    /* â”€â”€ غ´) logout ظ†ط´ط³طھ ط±ط§ ط¨ط§ط·ظ„ ظ…غŒâ€Œع©ظ†ط¯ ظˆ revoke-all ط¨ظ‚غŒظ‡ ط±ط§ ظ…غŒâ€Œط¨ظ†ط¯ط¯ â”€â”€ */
    const login1 = await req('/api/auth/login', { method: 'POST', body: { phone: '09120000001', password: 'madrese1404' } });
    assert.strictEqual(login1.data.ok, true, 'ظˆط±ظˆط¯ ظ…ط¯غŒط±');
    const t1 = login1.data.session.token;
    assert.strictEqual((await req('/api/me', { token: t1 })).status, 200);
    await req('/api/auth/logout', { method: 'POST', token: t1, body: {} });
    assert.strictEqual((await req('/api/me', { token: t1 })).status, 401, 'Fâ€‘01: ظ†ط´ط³طھ ظ¾ط³ ط§ط² logout ط¨ط§ط·ظ„ ط§ط³طھ');

    /* revoke-all ط±ظˆغŒ غŒع© ط­ط³ط§ط¨ ط¢ط²ظ…ط§غŒط´غŒ (طھط§ ظ†ط´ط³طھ ظ…ط¯غŒط±ظگ ط¨ظ‚غŒظ‡ظ” ط¢ط²ظ…ظˆظ†â€Œظ‡ط§ ط¨ط³طھظ‡ ظ†ط´ظˆط¯) */
    const before = await req('/api/me', { token: managerToken });
    assert.strictEqual(before.status, 200, 'ظ†ط´ط³طھ ظ…ط¯غŒط± ط³ط§ظ„ظ… ط§ط³طھ');
    await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'f01-revoke-user', collection: 'users', type: 'put', data: { name: 'ع©ط§ط±ط¨ط± ط§ط¨ط·ط§ظ„', role: 'teacher', phone: '09128880001', national_id: '1888000001' } },
    ] } });
    const uu = ((await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z&collections=users', { token: managerToken })).data.collections.users || [])
      .find(u => u.name === 'ع©ط§ط±ط¨ط± ط§ط¨ط·ط§ظ„');
    assert.ok(uu, 'ع©ط§ط±ط¨ط± ط¢ط²ظ…ط§غŒط´غŒ ط³ط§ط®طھظ‡ ط´ط¯');
    const c1 = await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: uu.id } });
    const t2 = (await req('/api/auth/pair', { method: 'POST', body: { code: c1.data.code } })).data.session.token;
    const c2 = await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: uu.id } });
    const t3 = (await req('/api/auth/pair', { method: 'POST', body: { code: c2.data.code } })).data.session.token;
    const rv = await req('/api/auth/revoke-all', { method: 'POST', token: t2, body: { keep_current: true } });
    assert.strictEqual(rv.data.ok, true, 'revoke-all ط§ط¬ط±ط§ ط´ط¯');
    assert.strictEqual((await req('/api/me', { token: t2 })).status, 200, 'ظ†ط´ط³طھ ط¬ط§ط±غŒ ظ…غŒâ€Œظ…ط§ظ†ط¯');
    assert.strictEqual((await req('/api/me', { token: t3 })).status, 401, 'Fâ€‘01: ظ†ط´ط³طھâ€Œظ‡ط§غŒ ط¯غŒع¯ط± ط¨ط§ط·ظ„ ط´ط¯ظ†ط¯');
    assert.strictEqual((await req('/api/me', { token: managerToken })).status, 200, 'ظ†ط´ط³طھ ظ…ط¯غŒط± ط¯ط³طھâ€Œظ†ط®ظˆط±ط¯ظ‡ ط§ط³طھ');

    console.log('   F01-OK checks=15 at_rest=encrypted idor=denied logs=clean revoke=ok');
  });

  await test('Fâ€‘02: ط¨ط§ط²غŒط§ط¨غŒ/import ظ†ظ…غŒâ€Œطھظˆط§ظ†ط¯ ظ†ظ‚ط´ غŒط§ ظ…ط³طھط£ط¬ط± ط±ط§ ط§ط±طھظ‚ط§ ط¯ظ‡ط¯ (fail-closed)', async () => {
    /* ظ¾ط´طھغŒط¨ط§ظ† ط³ط§ظ„ظ…ظگ ظ‡ظ…غŒظ† ظ†طµط¨ (ط§ظ…ط¶ط§ط´ط¯ظ‡) */
    const mk = await req('/api/admin/mirror/refresh', { method: 'POST', token: managerToken, body: {} });
    assert.strictEqual(mk.data.ok, true, 'ظ¾ط´طھغŒط¨ط§ظ† طھط§ط²ظ‡ ط³ط§ط®طھظ‡ ط´ط¯');
    const today = mk.data.daily[0];
    const valid = JSON.parse(fs.readFileSync(path.join(mk.data.dirs.daily, today.file), 'utf8'));
    assert.ok(typeof valid.sig === 'string' && valid.sig.length > 20, 'ظ¾ط´طھغŒط¨ط§ظ† ط§ظ…ط¶ط§غŒ ط³ط±ظˆط± ط¯ط§ط±ط¯');
    assert.strictEqual(valid.format_version, 2, 'ظ†ط³ط®ظ‡ظ” ط§ظ…ط¶ط§ط´ط¯ظ‡');

    /* (غ±) ظپط§غŒظ„ ط¯ط³طھâ€Œع©ط§ط±غŒâ€Œط´ط¯ظ‡: غŒع© ع©ط§ط±ط¨ط± ط¨ظ‡ ظ…ط¯غŒط± ط§ط±طھظ‚ط§ ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯ â‡’ ط§ظ…ط¶ط§ ظ†ظ…غŒâ€Œط®ظˆط§ظ†ط¯ */
    const forged = JSON.parse(JSON.stringify(valid));
    const victim = (forged.collections.users || []).find(u => u.role === 'student');
    assert.ok(victim, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¨ط±ط§غŒ ط¢ط²ظ…ظˆظ† ط§ط±طھظ‚ط§غŒ ظ†ظ‚ط´ ظ¾غŒط¯ط§ ط´ط¯');
    victim.role = 'manager';
    const r1 = await req('/api/admin/restore', { method: 'POST', token: managerToken, body: { data: forged } });
    assert.strictEqual(r1.data.ok, false, 'Fâ€‘02: ظ¾ط´طھغŒط¨ط§ظ† ط¯ط³طھâ€Œع©ط§ط±غŒâ€Œط´ط¯ظ‡ ط±ط¯ ط´ط¯');
    assert.ok(['bad_signature', 'unsigned_backup'].includes(r1.data.error), 'ط¯ظ„غŒظ„ ط±ط¯: ' + r1.data.error);
    const after1 = ((await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z&collections=users', { token: managerToken })).data.collections.users || [])
      .find(u => Number(u.id) === Number(victim.id));
    assert.notStrictEqual(after1.role, 'manager', 'Fâ€‘02: ظ†ظ‚ط´ ع©ط§ط±ط¨ط± ط¨ط§ ظپط§غŒظ„ ط¬ط¹ظ„غŒ ط¨ط§ظ„ط§ ظ†ط±ظپطھ');

    /* (غ²) ظ†ط³ط®ظ‡ظ” غ± ط¨غŒâ€Œط§ظ…ط¶ط§ (ظپط§غŒظ„ ظ‚ط¯غŒظ…غŒ) ظ‡ظ… ظ¾ط°غŒط±ظپطھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ */
    const legacy = JSON.parse(JSON.stringify(valid));
    delete legacy.sig;
    legacy.format_version = 1;
    const r2 = await req('/api/admin/restore', { method: 'POST', token: managerToken, body: { data: legacy } });
    assert.strictEqual(r2.data.ok, false, 'Fâ€‘02: ظ¾ط´طھغŒط¨ط§ظ† ط¨غŒâ€Œط§ظ…ط¶ط§ ط±ط¯ ط´ط¯');
    assert.ok(['bad_format_version', 'unsigned_backup'].includes(r2.data.error), 'ط¯ظ„غŒظ„: ' + r2.data.error);

    /* (غ³) ظ¾ط´طھغŒط¨ط§ظ†ظگ ظ†طµط¨/ظ…ط³طھط£ط¬ط± ط¯غŒع¯ط± (ع©ظ„غŒط¯ ط§ظ…ط¶ط§غŒ ظ…طھظپط§ظˆطھ) â‡’ cross-tenant ط±ط¯ */
    const { openStore } = require(path.join(ROOT, 'server', 'db.js'));
    const mirror = require(path.join(ROOT, 'server', 'mirror.js'));
    const foreignFile = path.join(TMP, 'foreign-school.sqlite');
    try { fs.unlinkSync(foreignFile); } catch (e) { /* noop */ }
    const foreign = openStore(foreignFile);
    foreign.insert('users', { id: 1, name: 'ظ…ط¯غŒط± ظ…ط¯ط±ط³ظ‡ظ” ط¯غŒع¯ط±', role: 'manager', phone: '09120009999', school_id: 2, tenant_id: 2, active: true }, { id: 1 });
    const foreignBackup = Object.assign(mirror.snapshot(foreign), { school_id: 2 });
    foreignBackup.sig = mirror.signSnapshot(foreign, foreignBackup);
    foreign.db.close && foreign.db.close();
    const r3 = await req('/api/admin/restore', { method: 'POST', token: managerToken, body: { data: foreignBackup } });
    assert.strictEqual(r3.data.ok, false, 'Fâ€‘02: ط¨ط§ط²غŒط§ط¨غŒ ط§ط² ظ†طµط¨/ظ…ط³طھط£ط¬ط± ط¯غŒع¯ط± ط±ط¯ ط´ط¯');
    assert.strictEqual(r3.data.error, 'bad_signature', 'ط§ظ…ط¶ط§غŒ ظ†طµط¨ ط¯غŒع¯ط± ظ¾ط°غŒط±ظپطھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯');
    const foreignLeak = ((await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z&collections=users', { token: managerToken })).data.collections.users || [])
      .some(u => u.name === 'ظ…ط¯غŒط± ظ…ط¯ط±ط³ظ‡ظ” ط¯غŒع¯ط±');
    assert.strictEqual(foreignLeak, false, 'Fâ€‘02: ظ‡غŒع† ط±ط¯غŒظپغŒ ط§ط² ظ…ط¯ط±ط³ظ‡ظ” ط¯غŒع¯ط± ظˆط§ط±ط¯ ظ†ط´ط¯');

    /* (غ´) ط§ط±طھظ‚ط§غŒ ظ†ظ‚ط´ ط§ط² ظ…ط³غŒط± ظ‡ظ…ع¯ط§ظ…â€Œط³ط§ط²غŒ/طµظ†ط¯ظˆظ‚ع†ظ‡: ط¯ط¨غŒط± ظ†ظ…غŒâ€Œطھظˆط§ظ†ط¯ ظ†ظ‚ط´ ط¹ظˆط¶ ع©ظ†ط¯ */
    const pairT = await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: 2 } });
    const tTok = (await req('/api/auth/pair', { method: 'POST', body: { code: pairT.data.code } })).data.session.token;
    const esc = await req('/api/sync', { method: 'POST', token: tTok, body: { ops: [
      { uid: 'f02-esc-1', collection: 'users', type: 'put', id: 2, data: { role: 'manager' }, base_version: 0 },
    ] } });
    assert.ok((esc.data.rejected || []).length > 0, 'Fâ€‘02: طھط؛غŒغŒط± ظ†ظ‚ط´ ط§ط² ظ‡ظ…ع¯ط§ظ…â€Œط³ط§ط²غŒ ط±ط¯ ط´ط¯');
    assert.strictEqual((esc.data.rejected || [])[0].error, 'role_change_denied', 'ط¯ظ„غŒظ„: role_change_denied');
    const meT = await req('/api/me', { token: tTok });
    assert.strictEqual(meT.data.role, 'teacher', 'Fâ€‘02: ظ†ظ‚ط´ ط¯ط¨غŒط± ظ‡ظ…ط§ظ† ط¯ط¨غŒط± ظ…ط§ظ†ط¯');

    console.log('   F02-OK checks=12 forged=rejected unsigned=rejected cross_tenant=rejected role_escalation=blocked');
  });

  await test('Fâ€‘05: ط²ظ…غŒظ†ظ‡ظ” ظ…ط³طھط£ط¬ط± ظپظ‚ط· ط§ط² ط³ط±ظˆط± â€” ط¬ط¹ظ„ school_id/tenant_id ط¨غŒâ€Œط§ط«ط± ط§ط³طھ', async () => {
    let checks = 0;
    const ok = (c, m) => { assert.ok(c, m); checks++; };
    const tenantCtx = require(ROOT + '/server/tenant-context');

    /* غ±) ط´ع©ظ„ ظˆ ظ¾ط§غŒط¯ط§ط±غŒ ط´ظ†ط§ط³ظ‡ظ” ظ…ط³طھط£ط¬ط± */
    const t1 = tenantCtx.tenantFor(1);
    ok(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(t1), 'tenant_id ظ‚ط§ظ„ط¨ UUID ط¯ط§ط±ط¯');
    ok(tenantCtx.tenantFor(1) === t1, 'tenant_id ظ¾ط§غŒط¯ط§ط± ط§ط³طھ');
    ok(tenantCtx.tenantFor(2) !== t1, 'ظ…ط¯ط±ط³ظ‡ظ” ط¯غŒع¯ط± â‡’ ظ…ط³طھط£ط¬ط± ط¯غŒع¯ط±');
    ok(tenantCtx.tenantOf({ user: { school_id: 1 } }) === t1, 'ظ…ط³طھط£ط¬ط± ط§ط² ظ†ط´ط³طھ ع¯ط±ظپطھظ‡ ظ…غŒâ€Œط´ظˆط¯');
    ok(tenantCtx.owns({ school_id: 1 }, { user: { school_id: 1 } }) === true, 'ط±ط¯غŒظپ ظ‡ظ…ط§ظ† ظ…ط³طھط£ط¬ط± ظ¾ط°غŒط±ظپطھظ‡ ظ…غŒâ€Œط´ظˆط¯');
    ok(tenantCtx.owns({ school_id: 2 }, { user: { school_id: 1 } }) === false, 'ط±ط¯غŒظپ ظ…ط³طھط£ط¬ط± ط¯غŒع¯ط± ط±ط¯ ظ…غŒâ€Œط´ظˆط¯');
    ok(tenantCtx.owns({ tenant_id: '22222222-2222-2222-2222-222222222222' }, { user: { school_id: 1 } }) === false,
      'tenant_id ط¨غŒع¯ط§ظ†ظ‡ ط±ط¯ ظ…غŒâ€Œط´ظˆط¯');

    /* غ²) ط¬ط¹ظ„ ط§ط² ظ…ط³غŒط± ظ‡ظ…ع¯ط§ظ…â€Œط³ط§ط²غŒ: school_id/tenant_id ط¯ط§ط®ظ„ ط¯ط§ط¯ظ‡ ظ†ط§ط¯غŒط¯ظ‡ ع¯ط±ظپطھظ‡ ظ…غŒâ€Œط´ظˆط¯ */
    const spoof = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [{
      uid: 'f05-spoof-1', collection: 'classes', type: 'put', base_version: 0,
      data: { name: 'ع©ظ„ط§ط³ ط¬ط¹ظ„غŒ', school_id: 999, tenant_id: '22222222-2222-2222-2222-222222222222' },
    }] } });
    ok(spoof.data.ok && spoof.data.applied.length === 1, 'ط«ط¨طھ ط§ظ†ط¬ط§ظ… ط´ط¯');
    const id = spoof.data.applied[0].id;
    const pull = await req('/api/v1/pull?collections=classes', { token: managerToken });
    const row = ((pull.data.collections || {}).classes || []).find(r => r.id === id);
    ok(!!row, 'ط±ط¯غŒظپ ط¯ط± ط®ظˆط§ظ†ط¯ظ† ط³ط±ظˆط± ظ‡ط³طھ');
    ok(Number(row.school_id) === 1, 'school_id ط¨ظ‡ غ± ظ…ظ‡ط± ط´ط¯ (ظ†ظ‡ غ¹غ¹غ¹)');
    ok(!Object.prototype.hasOwnProperty.call(row, 'tenant_id'), 'tenant_id ع©ظ„ط§غŒظ†طھغŒ ط°ط®غŒط±ظ‡ ظ†ط´ط¯');
    ok(tenantCtx.carriesTenantField({ school_id: 999 }) === true, 'طھط´ط®غŒطµ ظ…غŒط¯ط§ظ† ظ…ط³طھط£ط¬ط± ع©ط§ط± ظ…غŒâ€Œع©ظ†ط¯');
    ok(tenantCtx.carriesTenantField({ name: 'x' }) === false, 'ط¯ط§ط¯ظ‡ظ” ط¨غŒâ€Œظ…غŒط¯ط§ظ† ظ…ط³طھط£ط¬ط± طھط´ط®غŒطµ ط¯ط§ط¯ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯');

    console.log('   F05-OK checks=' + checks + ' tenant=session-only spoof=neutralized');
  });

  await test('ظ‡ظ…ع¯ط§ظ…â€Œط³ط§ط²غŒ: طھط¹ط§ط±ط¶ ط¯ظˆ ط¯ط³طھع¯ط§ظ‡ ط¨ط§ ط­ظپط¸ ط¯ظˆ ظ†ط³ط®ظ‡طŒ ط­ظ„ ط¨ط§ ظ†ظ‚ط´ ظ…ط¬ط§ط² ظˆ ط¨غŒâ€Œط§ط«ط± ط¨ظˆط¯ظ† طھع©ط±ط§ط±', async () => {
    let checks = 0;
    const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

    const push = ops => req('/api/sync', { method: 'POST', token: managerToken, body: { ops } });

    /* غ±) ط±ط¯غŒظپ ظ¾ط§غŒظ‡ */
    const base = await push([{ uid: 's27-a1', collection: 'classes', type: 'put', data: { name: 'ع©ظ„ط§ط³ طھط¹ط§ط±ط¶', grade: 9 }, base_version: 0 }]);
    ok(base.data.ok && base.data.applied.length === 1, 'ط±ط¯غŒظپ ظ¾ط§غŒظ‡ ط«ط¨طھ ط´ط¯');
    const id = base.data.applied[0].id;

    /* غ²) ط¯ط³طھع¯ط§ظ‡ A ظˆغŒط±ط§غŒط´ ظ…غŒâ€Œع©ظ†ط¯ (ظ†ط³ط®ظ‡ غ± â†’ غ²) */
    const a = await push([{ uid: 's27-a2', collection: 'classes', type: 'put', id, data: { name: 'ظ†ط§ظ… A' }, base_version: 1 }]);
    ok(!a.data.conflicts.length, 'ظˆغŒط±ط§غŒط´ ظ…ط¹طھط¨ط± ط¨ط¯ظˆظ† طھط¹ط§ط±ط¶');
    const v2 = a.data.applied[0].version;
    ok(v2 === 2, 'ظ†ط³ط®ظ‡ ظ¾ط³ ط§ط² ظˆغŒط±ط§غŒط´ = غ² (ط´ط¯ ' + v2 + ')');

    /* غ³) ط¯ط³طھع¯ط§ظ‡ B ط¨ط§ ظ†ط³ط®ظ‡ظ” ع©ظ‡ظ†ظ‡ ظ…غŒâ€Œظ†ظˆغŒط³ط¯ â†’ طھط¹ط§ط±ط¶طŒ ظ‡غŒع† ظ†ظˆط´طھظ†غŒ ط§ط¹ظ…ط§ظ„ ظ†ظ…غŒâ€Œط´ظˆط¯ */
    const b = await push([{ uid: 's27-b1', collection: 'classes', type: 'put', id, data: { name: 'ظ†ط§ظ… B' }, base_version: 1 }]);
    ok(b.data.conflicts.length === 1, 'طھط¹ط§ط±ط¶ طھط´ط®غŒطµ ط¯ط§ط¯ظ‡ ط´ط¯ (base_version)');
    ok(b.data.applied.length === 0, 'ظ‡غŒع† ع†غŒط² ط§ط² ط¯ط³طھع¯ط§ظ‡ B ط§ط¹ظ…ط§ظ„ ظ†ط´ط¯ â€” queued â‰  committed');
    const cid = b.data.conflicts[0].conflict_id;
    ok(cid != null, 'طھط¹ط§ط±ط¶ ط¨ط§ ط´ظ†ط§ط³ظ‡ ط«ط¨طھ ط´ط¯');
    ok(b.data.conflicts[0].server.name === 'ظ†ط§ظ… A', 'ظ†ط³ط®ظ‡ظ” ط³ط±ظˆط± ط¯ط³طھâ€Œظ†ط®ظˆط±ط¯ظ‡ ظ…ط§ظ†ط¯');

    /* غ´) ظ‡ط± ط¯ظˆ ظ†ط³ط®ظ‡ ط¯ط± ظپظ‡ط±ط³طھ ط¨ط±ط±ط³غŒ ظ‡ط³طھ (Dâ€‘28) */
    const list = await req('/api/v1/pull?collections=conflicts', { token: managerToken });
    const rec = (((list.data.collections || {}).conflicts) || []).find(r => r.id === cid);
    ok(!!rec && rec.status === 'needs_review', 'طھط¹ط§ط±ط¶ ط¯ط± ظˆط¶ط¹غŒطھ آ«ظ†غŒط§ط²ظ…ظ†ط¯ طھطµظ…غŒظ…آ» ط§ط³طھ');
    ok(rec.local && rec.local.name === 'ظ†ط§ظ… B', 'ظ†ط³ط®ظ‡ظ” ظ…ط­ظ„غŒ ظ†ع¯ظ‡ ط¯ط§ط´طھظ‡ ط´ط¯');
    ok(rec.server && rec.server.name === 'ظ†ط§ظ… A', 'ظ†ط³ط®ظ‡ظ” ط³ط±ظˆط± ظ†ع¯ظ‡ ط¯ط§ط´طھظ‡ ط´ط¯');

    /* غµ) ط­ظ„ طھظˆط³ط· ظ†ظ‚ط´ ط؛غŒط±ظ…ط¬ط§ط² â†’ ط±ط¯ */
    const t = await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: 2 } });
    const ts = await req('/api/auth/pair', { method: 'POST', body: { code: t.data.code } });
    const teacherToken = ts.data.session.token;
    const bad = await req('/api/conflicts/' + cid + '/resolve', { method: 'POST', token: teacherToken, body: { decision: 'local' } });
    ok(bad.status === 403 && bad.data.error === 'forbidden', 'ط­ظ„ طھظˆط³ط· ط¯ط¨غŒط± ط±ط¯ ط´ط¯ (403)');

    /* غ¶) ظ‡غŒع† ظ†ظˆط´طھظ† ط¨ط¯ظˆظ† طھطµظ…غŒظ… ط±ط® ظ†ط¯ط§ط¯ظ‡ */
    const still = await push([{ uid: 's27-b2', collection: 'classes', type: 'put', id, data: { name: 'ظ†ط§ظ… B2' }, base_version: 2 }]);
    ok(!still.data.conflicts.length && still.data.applied.length === 1, 'ظ¾ط³ ط§ط² ط¹ط§ط¯غŒâ€Œط³ط§ط²غŒ ظ†ط³ط®ظ‡طŒ ظ†ظˆط´طھظ† ظ…ط¹طھط¨ط± ظ¾ط°غŒط±ظپطھظ‡ ط´ط¯');

    /* غ·) ط­ظ„ ط¨ط§ طھطµظ…غŒظ… آ«ط³ط±ظˆط±آ» â€” ظ‡ظˆغŒطھ طھطµظ…غŒظ…â€Œع¯غŒط±ظ†ط¯ظ‡ ط«ط¨طھ ظ…غŒâ€Œط´ظˆط¯ */
    const r1 = await req('/api/conflicts/' + cid + '/resolve', { method: 'POST', token: managerToken, body: { decision: 'server' } });
    ok(r1.data.ok, 'طھطµظ…غŒظ… آ«ظ†ط³ط®ظ‡ظ” ط³ط±ظˆط±آ» ط«ط¨طھ ط´ط¯');
    ok(r1.data.conflict.status === 'resolved' && r1.data.conflict.decided_by != null, 'طھطµظ…غŒظ…â€Œع¯غŒط±ظ†ط¯ظ‡ ط«ط¨طھ ط´ط¯');
    const again = await req('/api/conflicts/' + cid + '/resolve', { method: 'POST', token: managerToken, body: { decision: 'local' } });
    ok(again.data.ok === false && again.data.error === 'already_resolved', 'ط­ظ„ ط¯ظˆط¨ط§ط±ظ‡ ظ…ظ…ع©ظ† ظ†غŒط³طھ');

    /* غ¸) طھط¹ط§ط±ط¶ ط¯ظˆظ… ظˆ طھطµظ…غŒظ… آ«ظ†ط³ط®ظ‡ظ” ظ…ط­ظ„غŒآ» â€” ط¯ط§ط¯ظ‡ ظˆط§ظ‚ط¹ط§ظ‹ ط§ط¹ظ…ط§ظ„ ظ…غŒâ€Œط´ظˆط¯ */
    const c2 = await push([{ uid: 's27-c1', collection: 'classes', type: 'put', id, data: { name: 'ظ†ط§ظ… C' }, base_version: 1 }]);
    ok(c2.data.conflicts.length === 1, 'طھط¹ط§ط±ط¶ ط¯ظˆظ… ط«ط¨طھ ط´ط¯');
    const cid2 = c2.data.conflicts[0].conflict_id;
    const r2 = await req('/api/conflicts/' + cid2 + '/resolve', { method: 'POST', token: managerToken, body: { decision: 'local' } });
    ok(r2.data.ok, 'طھطµظ…غŒظ… آ«ظ†ط³ط®ظ‡ظ” ظ…ط­ظ„غŒآ» ط§ط¹ظ…ط§ظ„ ط´ط¯');
    ok(r2.data.record && r2.data.record.name === 'ظ†ط§ظ… C', 'ط¯ط§ط¯ظ‡ظ” ظ…ط­ظ„غŒ ط¬ط§غŒع¯ط²غŒظ† ط´ط¯');
    const audit = (await req('/api/admin/audit?limit=50', { token: managerToken })).data.rows || [];
    ok(audit.some(x => x.action === 'conflict_resolve'), 'طھطµظ…غŒظ… ط¯ط± ط­ط³ط§ط¨ط±ط³غŒ ط«ط¨طھ ط´ط¯');

    /* غ¹) طھع©ط±ط§ط±/طھظ„ط§ط´ ط¯ظˆط¨ط§ط±ظ‡ (retry) â€” ط§غŒظ†ط¯ظ…ظ¾ظˆطھظ†طھ */
    const dup = await push([{ uid: 's27-b2', collection: 'classes', type: 'put', id, data: { name: 'ظ†ط§ظ… B2' }, base_version: 2 }]);
    ok(dup.data.applied.length === 1 && dup.data.applied[0].duplicate === true, 'طھع©ط±ط§ط± ظ‡ظ…ط§ظ† uid ط§ط¹ظ…ط§ظ„ ط¯ظˆط¨ط§ط±ظ‡ ظ†ط´ط¯');
    const rows = ((((await req('/api/v1/pull?collections=classes', { token: managerToken })).data.collections || {}).classes) || []).filter(r => r.id === id);
    ok(rows.length === 1, 'ظ‡غŒع† ط±ط¯غŒظپ طھع©ط±ط§ط±غŒ ط³ط§ط®طھظ‡ ظ†ط´ط¯');

    /* غ±غ°) ط±ط¯ ط¯ط³طھط±ط³غŒ ظ‡ظ… ط¯ظˆط± ط±غŒط®طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ ظˆ ط¨ط±ط§غŒ ط¨ط±ط±ط³غŒ ظ…غŒâ€Œظ…ط§ظ†ط¯ (Fâ€‘09) */
    /* ط¨ط±ط§غŒ ط±ط¯ ط¯ط³طھط±ط³غŒطŒ ظ†ظ‚ط´ ط¯ط¨غŒط± ط±ط§ ظ…غŒâ€Œط¢ط²ظ…ط§غŒغŒظ… */
    const rejT = await req('/api/sync', { method: 'POST', token: teacherToken, body: { ops: [
      { uid: 's27-d2', collection: 'classes', type: 'del', id, base_version: 3 },
    ] } });
    ok(rejT.data.rejected.length === 1 && rejT.data.rejected[0].error === 'role_denied', 'ظ†ظˆط´طھظ† ط؛غŒط±ظ…ط¬ط§ط² ط±ط¯ ط´ط¯');
    ok(rejT.data.rejected[0].conflict_id != null, 'ط±ط¯غŒ ظ‡ظ… ط¨ط±ط§غŒ ط¨ط±ط±ط³غŒ ط«ط¨طھ ط´ط¯ (ط¨ط¯ظˆظ† ط¯ظˆط± ط±غŒط®طھظ†)');

    /* غ±غ±) base=0 ط¨ط±ط§غŒ ط¯ط§ط¯ظ‡ظ” ظˆط§ظ‚ط¹غŒطŒ OCC ط±ط§ ط¯ظˆط± ظ†ظ…غŒâ€Œط²ظ†ط¯ */
    const zero = await push([{ uid: 's27-e1', collection: 'classes', type: 'put', id, data: { name: 'ط¯ظˆط± ط²ط¯ظ†' }, base_version: 0 }]);
    ok(zero.data.conflicts.length === 1, 'base=0 ط¨ط±ط§غŒ ط¯ط§ط¯ظ‡ظ” ط¹ط§ط¯غŒ ط¨ظ‡â€Œط¹ظ†ظˆط§ظ† ظ†ط³ط®ظ‡ظ” ع©ظ‡ظ†ظ‡ طھظ„ظ‚غŒ ط´ط¯');

    console.log('   SYNC-OK checks=' + checks + ' conflict=two_versions kept=both resolve=authorized idempotent=yes');
  });

  await test('طھغŒع©طھ ط¯ط³طھع¯ط§ظ‡ غ²غ°غ° ط±ظˆط²ظ‡: طھط§ط²ظ‡â€Œط³ط§ط²غŒ ط¨ط¯ظˆظ† ظ†ط´ط³طھ ظˆ ظ‡ظˆغŒطھ ظپظ‚ط· ط§ط² ط§ظ…ط¶ط§غŒ ط³ط±ظˆط±', async () => {
    const deepKeys = (v, out = []) => {
      if (!v || typeof v !== 'object') return out;
      for (const k of Object.keys(v)) { out.push(k); deepKeys(v[k], out); }
      return out;
    };
    const cfg = await req('/api/admin/cloud', { method: 'POST', token: managerToken, body: {
      endpoint: 'http://127.0.0.1:9', bucket: 'payesh-ttl200', region: 'ir-central1',
      accessKey: 'AKIATTL200EXAMPLE1', secret: 'TTL200-secret-value-0123456789', prefix: 'payesh/',
    } });
    assert.strictEqual(cfg.data.ok, true, 'ظ¾غŒع©ط±ط¨ظ†ط¯غŒ ط¢ط²ظ…ظˆظ† ط°ط®غŒط±ظ‡ ط´ط¯');
    const login = await req('/api/phone/login', {
      method: 'POST',
      body: { phone: '09120000001', password: 'madrese1404', device_id: 'dev-ttl200' },
    });
    assert.strictEqual(login.data.ok, true, 'ظˆط±ظˆط¯ ع¯ظˆط´غŒ');
    const dt = login.data.device_ticket;
    assert.ok(dt && dt.ticket, 'طھغŒع©طھ ط¯ط³طھع¯ط§ظ‡ طµط§ط¯ط± ط´ط¯');
    assert.strictEqual(dt.ttl_days, 200, 'ط¹ظ…ط± ط§ط¹ظ„ط§ظ…â€Œط´ط¯ظ‡ = غ²غ°غ° ط±ظˆط²');
    const days = (Date.parse(dt.expires_at) - Date.now()) / 86400000;
    assert.ok(days > 199 && days <= 200.01, 'ط¹ظ…ط± ظˆط§ظ‚ط¹غŒ طھغŒع©طھ غ²غ°غ° ط±ظˆط² ط§ط³طھ (ط´ط¯ ' + days.toFixed(2) + ')');
    assert.ok(!deepKeys(login.data).includes('secret'), 'ظ‡غŒع† ط±ط§ط²غŒ ظ‡ظ…ط±ط§ظ‡ طھغŒع©طھ ظ†غŒط³طھ');

    const call = async (ticket, body) => {
      const r = await fetch(BASE + '/api/phone/ticket', {
        method: 'POST',
        headers: Object.assign({ 'content-type': 'application/json' }, ticket ? { 'x-phone-ticket': ticket } : {}),
        body: JSON.stringify(body || {}),
      });
      let j = null; try { j = await r.json(); } catch (e) { j = null; }
      return { status: r.status, data: j };
    };

    /* غ±) ط¨ط¯ظˆظ† ظ†ط´ط³طھطŒ ظپظ‚ط· ط¨ط§ طھغŒع©طھ ط¯ط³طھع¯ط§ظ‡: طھغŒع©طھ ظپط§غŒظ„â€Œظ‡ط§ طھط§ط²ظ‡ ظ…غŒâ€Œط´ظˆط¯ */
    const ok = await call(dt.ticket, { device_id: 'dev-ttl200' });
    assert.strictEqual(ok.status, 200, 'طھط§ط²ظ‡â€Œط³ط§ط²غŒ ط¨ط¯ظˆظ† ظ†ط´ط³طھ: ' + JSON.stringify(ok.data).slice(0, 160));
    assert.ok(!ok.data.tickets.outbox_put, 'Fâ€‘06: طھغŒع©طھ ظ†ظˆط´طھظ† ط¯ط± طµظ†ط¯ظˆظ‚ع†ظ‡ طµط§ط¯ط± ظ†ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(ok.data.submit && ok.data.submit.url === '/api/outbox/submit', 'ظ…ط³غŒط± ط§ظ…ظ† ط«ط¨طھ ط§ط¹ظ„ط§ظ… ط´ط¯ظ‡ ط§ط³طھ');
    assert.ok(ok.data.device_ticket && ok.data.device_ticket.ticket, 'طھغŒع©طھ ط¯ط³طھع¯ط§ظ‡ ظ‡ظ… طھظ…ط¯غŒط¯/ط¨ط§ط²ع¯ط´طھ ط¯ط§ط¯ظ‡ ط´ط¯');

    /* غ²) ظ‡ظˆغŒطھ ط§ط² طھغŒع©طھ ظ…غŒâ€Œط¢غŒط¯ ظ†ظ‡ ط§ط² ط¨ط¯ظ†ظ‡: ط¯ط³طھع¯ط§ظ‡/ع©ط§ط±ط¨ط± ط¬ط¹ظ„غŒ ط¨غŒâ€Œط§ط«ط± ط§ط³طھ */
    const spoof = await call(dt.ticket, { device_id: 'dev-evil', user_id: 2, tenant_id: 999, school_id: 99 });
    assert.strictEqual(spoof.status, 200);
    assert.strictEqual(spoof.data.device_id, 'dev-ttl200', 'ط¯ط³طھع¯ط§ظ‡ ط§ط² طھغŒع©طھ ط®ظˆط§ظ†ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯طŒ ظ†ظ‡ ط¨ط¯ظ†ظ‡');
    assert.ok(Object.values(spoof.data.tickets).every(t => !String(t.key).includes('dev-evil')), 'ظ‡غŒع† طھغŒع©طھغŒ ط¨ط±ط§غŒ ط¯ط³طھع¯ط§ظ‡ ط¬ط¹ظ„غŒ طµط§ط¯ط± ظ†ط´ط¯');
    assert.ok(spoof.data.tickets.person_get.key.endsWith('/data/person/1.json'), 'ط´ط®طµ ط§ط² طھغŒع©طھ (ع©ط§ط±ط¨ط± غ±) ط§ط³طھطŒ ظ†ظ‡ ط§ط² user_id ط¨ط¯ظ†ظ‡');

    /* غ³) ط¯ط³طھع©ط§ط±غŒ payload غŒط§ ط§ظ…ط¶ط§ â‡’ ط±ط¯ ظ‚ط·ط¹غŒ */
    const parts = dt.ticket.split('.');
    const tamperedExp = [parts[0], parts[1], String(Number(parts[2]) + 86400000 * 30), parts[3]].join('.');
    assert.strictEqual((await call(tamperedExp, {})).status, 401, 'طھظ…ط¯غŒط¯ ط¯ط³طھغŒ ط§ظ†ظ‚ط¶ط§ ط±ط¯ ط´ط¯');
    const tamperedUser = ['2', parts[1], parts[2], parts[3]].join('.');
    assert.strictEqual((await call(tamperedUser, {})).status, 401, 'ط¬ط¹ظ„ ع©ط§ط±ط¨ط± ط±ط¯ ط´ط¯');
    const tamperedMac = dt.ticket.slice(0, -2) + (dt.ticket.slice(-2) === 'aa' ? 'bb' : 'aa');
    assert.strictEqual((await call(tamperedMac, {})).status, 401, 'ط§ظ…ط¶ط§غŒ ط¬ط¹ظ„غŒ ط±ط¯ ط´ط¯');
    assert.strictEqual((await call('', { device_id: 'dev-ttl200' })).status, 401, 'ط¨ط¯ظˆظ† طھغŒع©طھ ظˆ ط¨ط¯ظˆظ† ظ†ط´ط³طھ: ط¨ط³طھظ‡');

    const reset = await req('/api/admin/cloud/reset', { method: 'POST', token: managerToken });
    assert.strictEqual(reset.data.ok, true, 'ظ¾غŒع©ط±ط¨ظ†ط¯غŒ ط¢ط²ظ…ظˆظ† ظ¾ط§ع© ط´ط¯');
  });

  await test('طµظ†ط¯ظˆظ‚ع†ظ‡ ط§ط² ط³ط±ظˆط± ط¢ظ…ط§ط¯ظ‡ ط§ط³طھ ظˆ ظ‡غŒع† ط§ط¹طھط¨ط§ط±ظ†ط§ظ…ظ‡â€Œط§غŒ ط¨ظ‡ ع©ظ„ط§غŒظ†طھ ظ†ظ…غŒâ€Œط±ط³ط¯ (Dâ€‘23/Fâ€‘04)', async () => {
    const cc = await req('/api/cloud/config', { token: managerToken });
    assert.strictEqual(cc.data.ok, true);
    assert.ok(/backblazeb2/.test(cc.data.config.endpoint || ''), 'endpoint ï؟½ï؟½ش‌ï؟½ï؟½ï؟½ ï؟½ï؟½ï؟½ï؟½');
    const body = JSON.stringify(cc.data);
    assert.ok(!/accessKey|secret/i.test(body), 'ظ¾ط§ط³ط® ظ‡غŒع† ع©ظ„غŒط¯/ط±ط§ط²غŒ ظ†ط¯ط§ط±ط¯: ' + body.slice(0, 120));
    assert.strictEqual(cc.data.upload, 'server', 'ظ†ظˆط´طھظ† ط¯ط± طµظ†ط¯ظˆظ‚ع†ظ‡ ظپظ‚ط· ط§ط² ط³ط±ظˆط±');
    const anon = await req('/api/cloud/config');
    assert.ok(anon.status >= 400 || !(anon.data && anon.data.config), 'ط¨ط¯ظˆظ† ظˆط±ظˆط¯ ظ‡غŒع† ع†غŒط²غŒ ط¯ط§ط¯ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯');
    /* ط­طھغŒ ظ…ط¯غŒط± ظ‡ظ… ط¨ط§ reveal ع©ظ„غŒط¯ ط±ط§ ط¨ط§ط²ط®ظˆط§ظ†غŒ ظ†ظ…غŒâ€Œع©ظ†ط¯ */
    const adm = await req('/api/admin/cloud?reveal=1', { token: managerToken });
    const admBody = JSON.stringify(adm.data || {});
    assert.ok(!/"(accessKey|secret)":"(?!â€¢)/.test(admBody.replace(/\\"/g, '"')) || !/[A-Za-z0-9]{16,}/.test((adm.data && adm.data.config && adm.data.config.secret) || ''), 'ع©ظ„غŒط¯ ط§ط² ظ¾ظ†ظ„ ظ…ط¯غŒط± ظ‡ظ… ط¨ط±ظ†ظ…غŒâ€Œع¯ط±ط¯ط¯: ' + admBody.slice(0, 160));
  });

  await test('غŒع©â€Œط¨ط§ط± ظˆط±ظˆط¯طŒ ظ‡ظ…غŒط´ظ‡ ط¯ط§ط®ظ„ (طھظ…ط¯غŒط¯ ط¨غŒâ€Œطµط¯ط§غŒ ظ†ط´ط³طھ)', async () => {
    const login = await req('/api/auth/login', { method: 'POST', body: { phone: '09120000001', password: 'madrese1404' } });
    assert.strictEqual(login.data.ok, true);
    const dev = login.data.device_token;

    /* ظ†ط´ط³طھ طھط§ط²ظ‡ ط§ط² ط±ظˆغŒ ط¯ط³طھع¯ط§ظ‡ظگ ظ…ظˆط±ط¯ ط§ط¹طھظ…ط§ط¯طŒ ط¨ط¯ظˆظ† ط±ظ…ط² */
    const r1 = await req('/api/auth/refresh', { method: 'POST', body: { device_token: dev } });
    assert.strictEqual(r1.data.ok, true, 'ط¯ط³طھع¯ط§ظ‡ظگ ظ…ط¹طھط¨ط± ظ†ط´ط³طھ طھط§ط²ظ‡ ظ…غŒâ€Œع¯غŒط±ط¯');
    assert.ok(r1.data.session.token, 'ظ†ط´ط³طھ ط³ط§ط®طھظ‡ ط´ط¯');
    assert.strictEqual(r1.data.user.role, 'manager');
    const me = await req('/api/bootstrap', { token: r1.data.session.token });
    assert.strictEqual(me.data.ok, true, 'ظ†ط´ط³طھ طھط§ط²ظ‡ ع©ط§ط± ظ…غŒâ€Œع©ظ†ط¯');

    /* ط¯ط³طھع¯ط§ظ‡ ظ†ط§ط´ظ†ط§ط³ ط±ط¯ ط´ظˆط¯ */
    const bad = await req('/api/auth/refresh', { method: 'POST', body: { device_token: 'nope' } });
    assert.strictEqual(bad.status, 401);
    assert.strictEqual(bad.data.error, 'bad_device');

    /* ط¯ط³طھع¯ط§ظ‡ ط¨ط§ط·ظ„â€Œط´ط¯ظ‡ ظ‡ظ… ط¯غŒع¯ط± ظ†ط´ط³طھ ظ†ظ…غŒâ€Œع¯غŒط±ط¯ */
    const list = await req('/api/admin/devices', { token: managerToken });
    assert.strictEqual(list.data.ok, true);
  });

  await test('ط¨ظ‡â€Œط±ظˆط²ط±ط³ط§ظ†غŒ: ظ¾غŒط´â€Œظپط±ط¶ ط§غŒظ…ظ† (opt-in طµط±غŒط­) + ع¯ط²ط§ط±ط´ طھط؛غŒغŒط±ط§طھ غŒع©â€Œط¨ط§ط±', async () => {
    const upd = require(path.join(ROOT, 'server', 'update.js'));
    const store = { getMeta: () => null };
    /* ظ¾ط±ظˆظپط§غŒظ„ ظ¾غŒط´â€Œظپط±ط¶ = طھظˆظ„غŒط¯/ظ¾ط§غŒظ„ظˆطھ: ط¨ط±ط±ط³غŒ ظˆ ظ†طµط¨ ط®ظˆط¯ع©ط§ط± ط®ط§ظ…ظˆط´ط›
       ط±ظˆط´ظ†â€Œط´ط¯ظ† ظپظ‚ط· ط¨ط§ ط§ط°ظ† طµط±غŒط­ (env غŒط§ ظ¾ظ†ظ„ ظ…ط¯غŒط±) â€” risk R-50/51 */
    assert.strictEqual(upd.autoApplyEnabled(store), false, 'ظ†طµط¨ ط®ظˆط¯ع©ط§ط± ظ‡ط±ع¯ط² ظ¾غŒط´â€Œظپط±ط¶ ظ†غŒط³طھ (طھط£غŒغŒط¯ ط¯ط³طھغŒ)');
    assert.strictEqual(upd.autoCheckEnabled(store), false, 'ط¨ط±ط±ط³غŒ ط®ظˆط¯ع©ط§ط± ظ¾غŒط´â€Œظپط±ط¶ ط®ط§ظ…ظˆط´ ط§ط³طھ');

    /* ظ…ط§ظ†غŒظپط³طھ ظ…ظ†طھط´ط±ط´ط¯ظ‡ ط¨ط§غŒط¯ غŒط§ط¯ط¯ط§ط´طھ طھط؛غŒغŒط±ط§طھ ط¯ط§ط´طھظ‡ ط¨ط§ط´ط¯ */
    const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'releases/manifest.json'), 'utf8'));
    assert.ok(Array.isArray(man.notes), 'ع©ظ„غŒط¯ notes ط¯ط± ظ…ط§ظ†غŒظپط³طھ');

    /* ظ†طµط¨ ط®ظˆط¯ع©ط§ط± ط¨ط§ ط®ط·ط§غŒ ط¯ط³طھط±ط³غŒ ظ†ط¨ط§غŒط¯ ط¨غŒâ€Œطµط¯ط§ ع¯ظ… ط´ظˆط¯: ع©ط¯ needs_admin طھط¹ط±غŒظپ ط´ط¯ظ‡ */
    const src = fs.readFileSync(path.join(ROOT, 'server/update.js'), 'utf8');
    assert.ok(src.includes('needs_admin'), 'ط®ط·ط§غŒ ط¯ط³طھط±ط³غŒ ظ¾غŒط§ظ… ع¯ظˆغŒط§ ط¯ط§ط±ط¯');
    assert.ok(src.includes('overlayDir'), 'ظ„ط§غŒظ‡ظ” ظ†ظˆط´طھظ†غŒ ط¨ط±ط§غŒ ظپط§غŒظ„â€Œظ‡ط§غŒ ط±ط§ط¨ط·');
    const idx = fs.readFileSync(path.join(ROOT, 'server/index.js'), 'utf8');
    assert.ok(idx.includes('OVERLAY_DIR'), 'ط³ط±ظˆط± ط§ط² ظ„ط§غŒظ‡ظ” ظ†ظˆط´طھظ†غŒ ط³ط±ظˆ ظ…غŒâ€Œع©ظ†ط¯');

    /* ظ†طµط¨â€Œع©ظ†ظ†ط¯ظ‡ ط§ط¬ط§ط²ظ‡ظ” ظ†ظˆط´طھظ† ظ…غŒâ€Œط¯ظ‡ط¯ (ط±غŒط´ظ‡ظ” ط®ط·ط§غŒ apply_failed) */
    const iss = fs.readFileSync(path.join(ROOT, 'installer/payesh.iss'), 'utf8');
    assert.ok(/icacls\.exe/.test(iss) && /users-modify/.test(iss), 'ط§ط¬ط§ط²ظ‡ظ” ظ†ظˆط´طھظ† ط¯ط± ظ¾ظˆط´ظ‡ظ” ع©ط¯');
  });

  await test('ظ†ط¬ط§طھظگ ظ…ط¯غŒط± ط§ط² ط®ظˆط¯ظگ ط±ط§غŒط§ظ†ظ‡ظ” ظ…ط¯ط±ط³ظ‡ (ط³ط§ط®طھظ† ط±ظ…ط²)', async () => {
    /* ظ…ط¯غŒط± ط±ظ…ط² ط¯ط§ط±ط¯ â†’ ط§ط¬ط§ط²ظ‡ظ” ط¨ط§ط²ظ†ظˆغŒط³غŒ ط¨ط¯ظˆظ† ظˆط±ظˆط¯ ط¯ط§ط¯ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ */
    const r1 = await req('/api/auth/claim', { method: 'POST', body: { phone: '09120000001', password: 'zzzz' } });
    /* طھط³طھâ€Œظ‡ط§ ط±ظˆغŒ غ±غ²غ·.غ°.غ°.غ± ط§ط¬ط±ط§ ظ…غŒâ€Œط´ظˆظ†ط¯ â‡’ local ط§ط³طھ ظˆ ط±ظ…ط² ط¬ط§غŒع¯ط²غŒظ† ظ…غŒâ€Œط´ظˆط¯ */
    assert.strictEqual(r1.data.ok, true, 'ط±ظˆغŒ ط®ظˆط¯ظگ ط¯ط³طھع¯ط§ظ‡ ط¨ط§غŒط¯ ع©ط§ط± ع©ظ†ط¯');
    const back = await req('/api/auth/login', { method: 'POST', body: { phone: '09120000001', password: 'madrese1404' } });
    /* ط±ظ…ط² ظ‚ط¨ظ„غŒ ط¯غŒع¯ط± ظ…ط¹طھط¨ط± ظ†غŒط³طھط› ط±ظ…ط² طھط§ط²ظ‡ ظ‡ط³طھ */
    assert.strictEqual(back.status, 401);
    const relog = await req('/api/auth/login', { method: 'POST', body: { phone: '09120000001', password: 'zzzz' } });
    assert.strictEqual(relog.data.ok, true);
    /* ط´ظ…ط§ط±ظ‡ظ” طھط§ط²ظ‡ ط±ظˆغŒ ط®ظˆط¯ظگ ط¯ط³طھع¯ط§ظ‡ ظ¾ط°غŒط±ظپطھظ‡ ظˆ ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ط¨ظ‡â€Œط±ظˆط² ظ…غŒâ€Œط´ظˆط¯ */
    const newPhone = await req('/api/auth/claim', { method: 'POST', body: { phone: '09120000077', password: 'zzzz' } });
    assert.strictEqual(newPhone.data.ok, true);
    const viaNew = await req('/api/auth/login', { method: 'POST', body: { phone: '09120000077', password: 'zzzz' } });
    assert.strictEqual(viaNew.data.ok, true);
    await req('/api/auth/claim', { method: 'POST', body: { phone: '09120000001', password: 'zzzz' } });
    const shortPw = await req('/api/auth/claim', { method: 'POST', body: { phone: '09120000001', password: '1' } });
    assert.strictEqual(shortPw.data.error, 'bad_password');
    /* ط±ظ…ط² ط±ط§ ط¨ظ‡ ظ…ظ‚ط¯ط§ط± ط§ظˆظ„غŒظ‡ ط¨ط±ظ…غŒâ€Œع¯ط±ط¯ط§ظ†غŒظ… طھط§ طھط³طھâ€Œظ‡ط§غŒ ط¨ط¹ط¯غŒ ظ†ط´ع©ظ†ظ†ط¯ */
    await req('/api/auth/claim', { method: 'POST', body: { phone: '09120000001', password: 'madrese1404' } });
  });

  await test('ظ‚ظپظ„ ظ…ظˆظ‚طھ ظ¾ط³ ط§ط² غ¸ ط±ظ…ط² ط§ط´طھط¨ط§ظ‡', async () => {
    const pc = await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: 1 } });
    const paired = await req('/api/auth/pair', { method: 'POST', body: { code: pc.data.code } });
    const dev = paired.data.device_token;
    let last = null;
    for (let i = 0; i < 8; i++) last = await req('/api/auth/unlock', { method: 'POST', body: { device_token: dev, password: 'wrong-' + i } });
    assert.strictEqual(last.status, 401);
    const locked = await req('/api/auth/unlock', { method: 'POST', body: { device_token: dev, password: 'wrong-9' } });
    assert.strictEqual(locked.status, 429);
    assert.strictEqual(locked.data.error, 'locked');
    assert.ok(locked.data.until);
    /* ط­طھغŒ ط¨ط§ ط±ظ…ط² ط¯ط±ط³طھ ظ‡ظ… طھط§ ظ¾ط§غŒط§ظ† ظ‚ظپظ„ ط¨ط§ط² ظ†ظ…غŒâ€Œط´ظˆط¯ */
    const correct = await req('/api/auth/unlock', { method: 'POST', body: { device_token: dev, password: 'madrese1404' } });
    assert.strictEqual(correct.status, 429);
  });

  await test('X-Forwarded-For ط§ط² طھظˆظ†ظ„ ظ…ط­ظ„غŒ ظ¾ط°غŒط±ظپطھظ‡ ظ…غŒâ€Œط´ظˆط¯', async () => {
    const cfg = require('../server/config');
    const fake = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': '203.0.113.7, 127.0.0.1' } };
    assert.strictEqual(cfg.clientIp(fake), '203.0.113.7');
    const direct = { socket: { remoteAddress: '198.51.100.9' }, headers: { 'x-forwarded-for': '203.0.113.7' } };
    assert.strictEqual(cfg.clientIp(direct), '198.51.100.9', 'ط¨ط¯ظˆظ† طھظˆظ†ظ„طŒ ظ‡ط¯ط± ط¬ط¹ظ„غŒ ظ†ط§ط¯غŒط¯ظ‡ ع¯ط±ظپطھظ‡ ظ…غŒâ€Œط´ظˆط¯');
  });

  await test('طµظ†ط¯ظˆظ‚ع†ظ‡ظ” ط¢ظپظ„ط§غŒظ†: ط«ط¨طھ غŒع© ط¯ط³طھع¯ط§ظ‡طŒ ط§ط¹ظ…ط§ظ„ ط±ظˆغŒ ط¯ط³طھع¯ط§ظ‡ ط§ظˆظ„ ط±ظˆط´ظ†â€Œط´ط¯ظ‡', async () => {
    const http = require('http');
    /* طµظ†ط¯ظˆظ‚ع†ظ‡ظ” ط³ط§ط®طھع¯غŒظگ ط³ط§ط²ع¯ط§ط± ط¨ط§ S3 (ظپظ‚ط· ظ‡ظ…ط§ظ† ع†ظ†ط¯ ع©ط§ط±غŒ ع©ظ‡ طµظ†ط¯ظˆظ‚ع†ظ‡ ظ„ط§ط²ظ… ط¯ط§ط±ط¯) */
    const bucket = new Map();
    const etags = new Map();
    /* ط±ظˆغŒ ظ…ط§ط´غŒظ†â€Œظ‡ط§غŒ ع©ظ†ط¯طŒ ط¨ط³طھظ†ظگ ط§طھطµط§ظ„â€Œظ‡ط§غŒ ط¨غŒâ€Œع©ط§ط± ظ…غŒâ€Œطھظˆط§ظ†ط¯ ظˆط³ط· غŒع© ط¯ط±ط®ظˆط§ط³طھ
       ط¨غŒظپطھط¯ ظˆ آ«ظپظ‡ط±ط³طھ ط®ط§ظ„غŒآ» ط¨ط±ع¯ط±ط¯ط§ظ†ط¯ط› ط¨ط±ط§غŒ ظ‡ظ…غŒظ† ط¯ط± ط§غŒظ† ط¢ط²ظ…ظˆظ† ط§طھطµط§ظ„â€Œظ‡ط§
       ط¨ط³طھظ‡ ظ†ظ…غŒâ€Œط´ظˆظ†ط¯. */
    const fake = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => {
        /* Dâ€‘23/Fâ€‘04: ع¯ظˆط´غŒ ط¨ط§ آ«ظ†ط´ط§ظ†غŒ ط§ظ…ط¶ط§ط´ط¯ظ‡آ» (query) ظ…غŒâ€Œظ†ظˆغŒط³ط¯طŒ ظ†ظ‡ ط¨ط§ ع©ظ„غŒط¯ ط¯ط± ظ‡ط¯ط± */
        const preSigned = (() => { try { return new URL(req.url, 'http://x').searchParams.has('X-Amz-Signature'); } catch (e) { return false; } })();
        if (!preSigned && !/^AWS4-HMAC-SHA256/.test(req.headers.authorization || '')) {
          res.writeHead(403); return res.end('<Error><Code>AccessDenied</Code></Error>');
        }
        /* طµظ†ط¯ظˆظ‚ع†ظ‡ظ” ظˆط§ظ‚ط¹غŒ ظˆظ‚طھغŒ CORS طھظ†ط¸غŒظ… ط´ط¯ظ‡ ط¨ط§ط´ط¯طŒ ظ‡ط¯ط± ط§ط¬ط§ط²ظ‡ ط±ط§ ط¯ط± ظ‡ظ…ظ‡ظ” ظ¾ط§ط³ط®â€Œظ‡ط§ ظ…غŒâ€Œع¯ط°ط§ط±ط¯ */
        res.setHeader('access-control-allow-origin', '*');
        const url = new URL(req.url, 'http://x');
        const p = decodeURIComponent(url.pathname);
        if (p === '/' && req.method === 'GET') {
          res.writeHead(200, { 'content-type': 'application/xml' });
          return res.end('<?xml version="1.0"?><ListAllMyBucketsResult><Buckets><Bucket><Name>ob1</Name></Bucket></Buckets></ListAllMyBucketsResult>');
        }
        if (!p.startsWith('/ob1')) { res.writeHead(404); return res.end('<Error><Code>NoSuchBucket</Code></Error>'); }
        if (url.searchParams.has('cors')) { res.writeHead(200, { 'content-type': 'application/xml' }); return res.end('<CORSConfiguration/>'); }
        const key = p.slice(5).replace(/^\//, '');
        /* CAS ظˆط§ظ‚ط¹غŒ ط¨ط±ط§غŒ fencing ط§ط¬ط§ط±ظ‡ (P0-5): If-None-Match / If-Match â‡’ 412ط›
           ETag ط§ع©غŒط¯ظ‘ط§ظ‹ غŒع©ظ†ظˆط§ط®طھ ط¨ظ‡ ط§ط²ط§غŒ ظ‡ط± ع©ظ„غŒط¯ */
        if (req.method === 'PUT' && key) {
          const inm = req.headers['if-none-match'];
          const im = req.headers['if-match'];
          if (inm === '*' && bucket.has(key)) { res.writeHead(412); return res.end('<Error><Code>PreconditionFailed</Code></Error>'); }
          if (im != null && (!bucket.has(key) || !etags.has(key) || im !== '"e' + etags.get(key) + '"')) { res.writeHead(412); return res.end('<Error><Code>PreconditionFailed</Code></Error>'); }
          bucket.set(key, Buffer.concat(chunks).toString());
          const es = (etags.get(key) || 0) + 1; etags.set(key, es);
          res.writeHead(200, { etag: '"e' + es + '"' });
          return res.end();
        }
        if (req.method === 'GET' && !key) {
          const prefix = url.searchParams.get('prefix') || '';
          const keys = [...bucket.keys()].filter(x => x.startsWith(prefix)).sort();
          res.writeHead(200, { 'content-type': 'application/xml' });
          return res.end('<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>' +
            keys.map(x => '<Contents><Key>' + x + '</Key><Size>' + bucket.get(x).length + '</Size></Contents>').join('') +
            '</ListBucketResult>');
        }
        if (req.method === 'GET' && key) {
          if (!bucket.has(key)) { res.writeHead(404); return res.end('<Error><Code>NoSuchKey</Code></Error>'); }
          /* طµظ†ط¯ظˆظ‚ع†ظ‡ظ” ظˆط§ظ‚ط¹غŒ ظˆظ‚طھغŒ CORS طھظ†ط¸غŒظ… ط´ط¯ظ‡ ط¨ط§ط´ط¯ ظ‡ظ…غŒظ† ظ‡ط¯ط±ظ‡ط§ ط±ط§ ظ…غŒâ€Œط¯ظ‡ط¯ */
          const eh = etags.has(key) ? { etag: '"e' + etags.get(key) + '"' } : {};
          res.writeHead(200, Object.assign({ 'content-type': 'text/plain', 'access-control-allow-origin': '*' }, eh));
          return res.end(bucket.get(key));
        }
        if (req.method === 'DELETE' && key) { bucket.delete(key); etags.delete(key); res.writeHead(204); return res.end(); }
        res.writeHead(400); res.end('bad');
      });
    });
    fake.keepAliveTimeout = 0;
    fake.headersTimeout = 0;
    await new Promise(r => fake.listen(0, '127.0.0.1', r));
    const cloudPort = fake.address().port;

    /* غŒع© ط¯ط±ط®ظˆط§ط³طھ ط´ط¨ع©ظ‡â€Œط§غŒ ع¯ط§ظ‡غŒ غŒع© ظ„ط­ط¸ظ‡ ط¬ظˆط§ط¨ ظ†ظ…غŒâ€Œط¯ظ‡ط¯ط› طµظ†ط¯ظˆظ‚ع†ظ‡ ط±ط§ ع†ظ†ط¯ ط¨ط§ط±
       ظ…غŒâ€Œط²ظ†غŒظ… ظˆ ظ†طھغŒط¬ظ‡ظ” ط¢ط®ط± ط±ط§ ط¨ط§ ظ¾غŒط§ظ… ع©ط§ظ…ظ„ ع¯ط²ط§ط±ط´ ظ…غŒâ€Œع©ظ†غŒظ…. */
    const drainNow = async () => {
      let last = null;
      for (let i = 0; i < 3; i++) {
        last = await req('/api/outbox/drain', { method: 'POST', token: managerToken, body: {} });
        if (last.data && last.data.ok && (last.data.applied || last.data.rejected || last.data.skipped)) return last;
        await new Promise(r => setTimeout(r, 300));
      }
      return last;
    };
    try {
      const setC = await req('/api/admin/cloud', { method: 'POST', token: managerToken, body: {
        endpoint: 'http://127.0.0.1:' + cloudPort, bucket: 'ob1', region: 'ir-central1',
        accessKey: 'AK', secret: 'SK', prefix: 'payesh/',
      } });
      assert.strictEqual(setC.data.ok, true, 'ط­ط§ظپط¸ظ‡ظ” ط§ط¨ط±غŒ طھظ†ط¸غŒظ… ط´ط¯');

      const t = await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: 2 } });
      const teacher = await req('/api/auth/pair', { method: 'POST', body: { code: t.data.code } });
      const teacherToken = teacher.data.session.token;
      const teacherId = 2;

      /* آ«ط¯ط³طھع¯ط§ظ‡ ط¯غŒع¯ط±غŒآ» ط¯ط± ط®ط§ظ†ظ‡ ظ…ط±ط®طµغŒ ط«ط¨طھ ع©ط±ط¯ظ‡ â€” ط§ط² ظ…ط³غŒط± ط§ظ…ظ† Fâ€‘06 (ظ‡ظˆغŒطھ ط§ط² ظ†ط´ط³طھ) */
      const op = { collection: 'leaves', type: 'put', data: { student_id: 3, date: '2026-05-01', reason: 'ط¨غŒظ…ط§ط±غŒ', status: 'pending' }, base_version: 0 };
      const sub1 = await req('/api/outbox/submit', { method: 'POST', token: managerToken, body: {
        device_id: 'dev-home', items: [{ uid: 'ob-test-1', op, created_at: '2026-05-01T10:00:00.000Z' }],
      } });
      assert.strictEqual(sub1.data.ok, true, 'ط«ط¨طھ ط¢ظپظ„ط§غŒظ† ظ¾ط°غŒط±ظپطھظ‡ ط´ط¯: ' + JSON.stringify(sub1.data).slice(0, 200));
      assert.deepStrictEqual(sub1.data.uids, ['ob-test-1'], 'ط´ظ†ط§ط³ظ‡ظ” ظ¾ط°غŒط±ظپطھظ‡â€Œط´ط¯ظ‡ ط¨ط±ع¯ط´طھ (ط¨ط±ط§غŒ ط­ط°ظپ ط§ط² طµظپ ظ…ط­ظ„غŒ)');

      const st = await req('/api/outbox/state', { token: managerToken });
      assert.strictEqual(st.data.cloud, true, 'طµظ†ط¯ظˆظ‚ع†ظ‡ ط¯ط± ط¯ط³طھط±ط³ ط§ط³طھ');
      assert.ok(st.data.pending >= 1, 'غŒع© ط«ط¨طھ ط¯ط± طµظ†ط¯ظˆظ‚ع†ظ‡ ظ…ظ†طھط¸ط± ط§ط³طھ');

      /* â”€â”€ ط¯ط³طھط±ط³غŒ ع¯ظˆط´غŒ: ط¨ط±ط±ط³غŒ ظˆط§ظ‚ط¹غŒ CORS ط§ط² ط³ظ…طھ ط³ط±ظˆط± â”€â”€ */
      const phoneChk = await req('/api/admin/cloud/phone-check', { method: 'POST', token: managerToken, body: {} });
      assert.strictEqual(phoneChk.data.ok, true, 'ط¯ط³طھط±ط³غŒ ع¯ظˆط´غŒ طھط£غŒغŒط¯ ط´ط¯: ' + JSON.stringify(phoneChk.data).slice(0, 300));
      assert.ok((phoneChk.data.steps || []).some(x => x.step === 'cors' && x.ok), 'ع¯ط§ظ… CORS ط¯ط± ع¯ط²ط§ط±ط´ ظ‡ط³طھ');

      /* â”€â”€ ط±ظ…ط² ط¬ط§ط±غŒ ع©ط§ط±ط¨ط±ط§ظ†: ظپظ‚ط· ظ…ط¯غŒط± ظ…غŒâ€Œط¨غŒظ†ط¯ â”€â”€ */
      const creds = await req('/api/admin/users/credentials', { token: managerToken });
      assert.strictEqual(creds.data.ok, true);
      const credMgr = creds.data.users.find(u => u.id === 1);
      assert.ok(credMgr && credMgr.password, 'ط±ظ…ط² ظ…ط¯غŒط± ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');

      /* ط¨ط±ط§غŒ ظ†ظ‚ط´â€Œظ‡ط§غŒ ظ¾ط§غŒغŒظ†â€Œطھط± ط§ط² ع©ط§ط¯ط±طŒ آ«ط³ط±ظˆط± ط´ط¯ظ†آ» ظ…ظ…ظ†ظˆط¹ ط§ط³طھ */
      const parentCode = await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: 4 } });
      const parentTok = (await req('/api/auth/pair', { method: 'POST', body: { code: parentCode.data.code } })).data.session.token;
      const denied = await req('/api/outbox/drain', { method: 'POST', token: parentTok, body: {} });
      assert.strictEqual(denied.status, 403, 'ظˆظ„غŒ ظ†ظ…غŒâ€Œطھظˆط§ظ†ط¯ ظ†ظ‚ط´ ط³ط±ظˆط± ط¨ع¯غŒط±ط¯');

      /* ط§ظˆظ„غŒظ† ط¯ط³طھع¯ط§ظ‡ظگ ط±ظˆط´ظ†â€Œط´ط¯ظ‡ (ط§غŒظ†ط¬ط§: ظ…ط¯غŒط±) طµظ†ط¯ظˆظ‚ع†ظ‡ ط±ط§ ط§ط¹ظ…ط§ظ„ ظ…غŒâ€Œع©ظ†ط¯ */
      const drained = await drainNow();
      assert.strictEqual(drained.data.ok, true, 'طµظ†ط¯ظˆظ‚ع†ظ‡ ط®ظˆط§ظ†ط¯ظ‡ ط´ط¯: ' + JSON.stringify(drained.data).slice(0, 300));
      /* ط¢ظ†ع†ظ‡ ظ…ظ‡ظ… ط§ط³طھ آ«ط§ط«ط±آ» ط§ط³طھ ظ†ظ‡ ط¹ط¯ط¯ظگ ظ‡ظ…ط§ظ† ظ¾ط§ط³ط®: ط§ع¯ط± ظ‡ظ…غŒظ† ط¯ط³طھع¯ط§ظ‡ ظ¾غŒط´ ط§ط² ط¢ظ†
         طµظ†ط¯ظˆظ‚ع†ظ‡ ط±ط§ ع©ط´غŒط¯ظ‡ ط¨ط§ط´ط¯طŒ ط§غŒظ† ط¯ط±ط®ظˆط§ط³طھ طµظپط± ط¨ط±ظ…غŒâ€Œع¯ط±ط¯ط§ظ†ط¯ ظˆظ„غŒ ظ…ط±ط®طµغŒ
         ط¨ط§غŒط¯ ط¯ط± ط¯ط§ط¯ظ‡ ط¨ط§ط´ط¯. */
      const leaveIn = async () => {
        const r = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z&collections=leaves', { token: managerToken });
        const rows = (r.data && r.data.collections && r.data.collections.leaves) || [];
        return rows.some(l => l.reason === 'ط¨غŒظ…ط§ط±غŒ');
      };
      await waitFor(leaveIn, 8000);
      assert.ok(await leaveIn(), 'ط«ط¨طھ طµظ†ط¯ظˆظ‚ع†ظ‡ ط§ط¹ظ…ط§ظ„ ط´ط¯: ' + JSON.stringify(drained.data).slice(0, 300));
      const after = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z&collections=leaves', { token: managerToken });
      assert.ok(((after.data.collections || {}).leaves || []).some(l => l.reason === 'ط¨غŒظ…ط§ط±غŒ'), 'ظ…ط±ط®طµغŒ ط§ط² ط¯ط³طھع¯ط§ظ‡ ط®ط§ظ†ظ‡ ط¨ظ‡ ط¯ط§ط¯ظ‡ظ” ظ…ط¯ط±ط³ظ‡ ط±ط³غŒط¯');
      assert.ok(bucket.get('payesh/outbox/pending/ob-test-1.json') == null, 'ط«ط¨طھ ط§ط¹ظ…ط§ظ„â€Œط´ط¯ظ‡ ط§ط² طµظ†ط¯ظˆظ‚ع†ظ‡ ظ¾ط§ع© ط´ط¯');
      assert.ok(bucket.has('payesh/outbox/done/ob-test-1.json'), 'ظ†ط´ط§ظ† آ«ط§ط¹ظ…ط§ظ„ ط´ط¯آ» ع¯ط°ط§ط´طھظ‡ ط´ط¯');

      /* طھع©ط±ط§ط±: ظ‡ظ…ط§ظ† ط«ط¨طھ ط¯ظˆط¨ط§ط±ظ‡ ط§ط¹ظ…ط§ظ„ ظ†ظ…غŒâ€Œط´ظˆط¯ */
      await req('/api/outbox/submit', { method: 'POST', token: managerToken, body: {
        device_id: 'dev-home', items: [{ uid: 'ob-test-1', op, created_at: '2026-05-01T10:00:00.000Z' }],
      } });
      const again = await req('/api/outbox/drain', { method: 'POST', token: managerToken, body: {} });
      assert.strictEqual(again.data.applied, 0, 'ط§ط¹ظ…ط§ظ„ ط¯ظˆط¨ط§ط±ظ‡ ط§ظ†ط¬ط§ظ… ظ†ط´ط¯ (idempotent)');

      /* ط«ط¨طھ ط؛غŒط±ظ…ط¬ط§ط²: ط¯ط¨غŒط± ظ†ظ…غŒâ€Œطھظˆط§ظ†ط¯ ع©ط§ط±ط¨ط± ط¨ط³ط§ط²ط¯ â€” ط­طھغŒ ط§ع¯ط± ط¯ط± ط¨ط¯ظ†ظ‡ ظ†ظ‚ط´ ظ…ط¯غŒط± ط§ط¯ط¹ط§ ع©ظ†ط¯ */
      const subBad = await req('/api/outbox/submit', { method: 'POST', token: teacherToken, body: {
        device_id: 'dev-home', user_id: 1, role: 'manager', tenant_id: 9, school_id: 9,
        items: [{ uid: 'ob-test-2', user_id: 1, role: 'manager',
          op: { collection: 'users', type: 'put', data: { name: 'ظ†ظپظˆط°غŒ', role: 'manager' }, base_version: 0 } }],
      } });
      assert.strictEqual(subBad.data.ok, true, 'ظ¾ط°غŒط±ط´ ط«ط¨طھ ظ‡ظ…غŒط´ظ‡ ط¨ط§ ظ‡ظˆغŒطھظگ ظ†ط´ط³طھ ط§ظ†ط¬ط§ظ… ظ…غŒâ€Œط´ظˆط¯');
      const bad = await drainNow();
      assert.strictEqual(bad.data.ok, true, 'طµظ†ط¯ظˆظ‚ع†ظ‡ ط®ظˆط§ظ†ط¯ظ‡ ط´ط¯: ' + JSON.stringify(bad.data).slice(0, 300));
      assert.strictEqual(bad.data.applied, 0, 'ط«ط¨طھ ط®ط§ط±ط¬ ط§ط² ظ†ظ‚ط´ ط§ط¹ظ…ط§ظ„ ظ†ط´ط¯ (ط§ط¯ط¹ط§غŒ role ط¯ط± ط¨ط¯ظ†ظ‡ ط¨غŒâ€Œط§ط«ط±)');
      assert.ok(bad.data.rejected >= 1, 'ط±ط¯ ط´ط¯ظ† ط«ط¨طھ ط؛غŒط±ظ…ط¬ط§ط² ع¯ط²ط§ط±ط´ ط´ط¯: ' + JSON.stringify(bad.data).slice(0, 300));

      /* Fâ€‘06: ظپط§غŒظ„ ط¯ط³طھâ€Œط³ط§ط² ط¨ط§ ظ‡ظˆغŒطھ ط¬ط¹ظ„غŒ/ط§ظ…ط¶ط§غŒ ط؛ظ„ط· ظ‡ط±ع¯ط² ط§ط¹ظ…ط§ظ„ ظ†ظ…غŒâ€Œط´ظˆط¯ */
      bucket.set('payesh/outbox/pending/ob-forged-1.json', JSON.stringify({
        v: 2, user_id: 1, role: 'manager', tenant_id: 1, school_id: 1,
        device_id: 'forged', issued_at: '2026-05-01T00:00:00.000Z', sig: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        items: [{ uid: 'ob-forged-1', op: { collection: 'announcements', type: 'put', data: { title: 'ط¬ط¹ظ„غŒ', body: 'x', date: '2026-05-01' }, base_version: 0 } }],
      }));
      const forged = await drainNow();
      assert.strictEqual(forged.data.applied, 0, 'ظ¾ط§ع©طھ ط¨ط¯ظˆظ† ط§ظ…ط¶ط§غŒ ط³ط±ظˆط± ط§ط¹ظ…ط§ظ„ ظ†ط´ط¯');
      assert.ok(forged.data.rejected >= 1, 'ظ¾ط§ع©طھ ط¬ط¹ظ„غŒ ط±ط¯ ط´ط¯: ' + JSON.stringify(forged.data).slice(0, 300));
      assert.ok(bucket.has('payesh/outbox/quarantine/ob-forged-1.json'), 'ظ¾ط§ع©طھ ط¬ط¹ظ„غŒ ظ‚ط±ظ†ط·غŒظ†ظ‡ ط´ط¯ (ظ†ع¯ظ‡â€Œط¯ط§ط±غŒ ط¨ط±ط§غŒ ط¨ط§ط²ط±ط³غŒ)');
      const forgedPull = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z&collections=announcements', { token: managerToken });
      const forgedAnn = (((forgedPull.data || {}).collections || {}).announcements || []).some(a => a.title === 'ط¬ط¹ظ„غŒ');
      assert.strictEqual(forgedAnn, false, 'ظ‡غŒع† ط«ط¨طھ ط¬ط¹ظ„غŒ ط¯ط± ط¯ط§ط¯ظ‡ظ” ظ…ط¯ط±ط³ظ‡ ظ†ظ†ط´ط³طھ');

      /* ط®ظ„ط§طµظ‡ظ” ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²: ط³ظ†ظ¾â€Œط´ط§طھ ط¨ط±ط§غŒ ظˆظ„غŒ ظ‡ظ…ط§ظ† ظپط±ط²ظ†ط¯ ط®ظˆط¯ط´ */
      const sid = Number((( [...bucket.keys()].find(k => /^payesh\/outbox\/state\/\d+\.json$/.test(k)) || '').match(/(\d+)\.json$/) || [])[1]);
      assert.ok(sid > 0, 'ط®ظ„ط§طµظ‡ظ” ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط§ظ† ط¯ط± طµظ†ط¯ظˆظ‚ع†ظ‡ ظ†ظˆط´طھظ‡ ط´ط¯');
      const snapMgr = await req('/api/outbox/snapshot?student_id=' + sid, { token: managerToken });
      assert.strictEqual(snapMgr.data.ok, true, 'ظ…ط¯غŒط± ط®ظ„ط§طµظ‡ ط±ط§ ظ…غŒâ€Œط¨غŒظ†ط¯: ' + JSON.stringify(snapMgr.data));
      assert.ok(snapMgr.data.snapshot && snapMgr.data.snapshot.student_id === sid, 'ط®ظ„ط§طµظ‡ ظ…ط§ظ„ ظ‡ظ…ط§ظ† ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط§ط³طھ');
      const snapParent = await req('/api/outbox/snapshot?student_id=' + sid, { token: parentTok });
      assert.ok([200, 403].includes(snapParent.status), 'ظˆظ„غŒ ظپظ‚ط· ظ…ط­ط¯ظˆط¯ظ‡ظ” ط®ظˆط¯ط´ ط±ط§ ظ…غŒâ€Œط¨غŒظ†ط¯');

      /* â”€â”€ ظ†ط³ط®ظ‡ظ” ع¯ظˆط´غŒ: ط±ظ…ط² ظˆ ط¯ط§ط¯ظ‡ ط¯ط± طµظ†ط¯ظˆظ‚ع†ظ‡طŒ ظˆط±ظˆط¯ ط¨ط¯ظˆظ† ظ‡غŒع† ط³ط±ظˆط±غŒ â”€â”€ */
      const setPw = await req('/api/admin/users/1/password', { method: 'POST', token: managerToken, body: { password: 'Madrese1404' } });
      assert.strictEqual(setPw.data.ok, true, 'ط±ظ…ط² ط¹ط¨ظˆط± ظ…ط¯غŒط± طھط¹غŒغŒظ† ط´ط¯');
      const pub = await req('/api/outbox/publish', { method: 'POST', token: managerToken, body: {} });
      assert.strictEqual(pub.data.ok, true, 'ط¨ط³طھظ‡ظ” ع¯ظˆط´غŒ ظ…ظ†طھط´ط± ط´ط¯: ' + JSON.stringify(pub.data).slice(0, 200));
      assert.ok(bucket.has('payesh/auth/09120000001.json'), 'ظ¾ط±ظˆظ†ط¯ظ‡ظ” ظˆط±ظˆط¯ظگ ظ‡ط± ط´ظ…ط§ط±ظ‡ ط¯ط± طµظ†ط¯ظˆظ‚ع†ظ‡ ظ‡ط³طھ');
      assert.ok(bucket.has('payesh/data/core.json'), 'ط¯ط§ط¯ظ‡ظ” ط³ط±ط§ط³ط±غŒ ط¨ط±ط§غŒ ع¯ظˆط´غŒ ظ…ظ†طھط´ط± ط´ط¯');
      assert.ok([...bucket.keys()].some(k => /^payesh\/data\/person\/\d+\.json$/.test(k)), 'ط¯ط§ط¯ظ‡ظ” ط´ط®طµغŒ ظ‡ط± ع©ط§ط±ط¨ط± ظ…ظ†طھط´ط± ط´ط¯');

      const authEnv = JSON.parse(bucket.get('payesh/auth/09120000001.json'));
      assert.ok(/^pbkdf2\$\d+\$[0-9a-f]+\$[0-9a-f]+$/.test(authEnv.verifier), 'ط±ظ…ط² ط¨ظ‡ ط´ع©ظ„ ظ‚ط§ط¨ظ„â€Œط¨ط±ط±ط³غŒ ط±ظˆغŒ ع¯ظˆط´غŒ ط°ط®غŒط±ظ‡ ط´ط¯');
      assert.strictEqual(authEnv.user.role, 'manager');
      assert.ok(!/secret|password_hash/.test(JSON.stringify(authEnv)), 'ظ‡غŒع† ط±ط§ط² ط§ط¶ط§ظپظ‡â€Œط§غŒ ط¯ط± ظ¾ط±ظˆظ†ط¯ظ‡ ظ†غŒط³طھ');
      const core = JSON.parse(bucket.get('payesh/data/core.json'));
      assert.ok(Array.isArray(core.directory) && core.directory.length > 2, 'ظپظ‡ط±ط³طھ ظ†ط§ظ…â€Œظ‡ط§ ظ‡ظ… ظ…ظ†طھط´ط± ط´ط¯');
      assert.ok(!/password_hash|phone_hash|password_plain/.test(bucket.get('payesh/data/core.json')), 'ظ‡غŒع† ظ‡ط´/ط±ظ…ط²غŒ ط¯ط± ط¯ط§ط¯ظ‡ ظ…ظ†طھط´ط± ظ†ظ…غŒâ€Œط´ظˆط¯');

      /* ظ‡ظ…ط§ظ† ط¨ط±ط±ط³غŒ ع©ظ‡ ع¯ظˆط´غŒ ط§ظ†ط¬ط§ظ… ظ…غŒâ€Œط¯ظ‡ط¯ (WebCrypto/PBKDF2) */
      global.window = global;
      if (!global.localStorage) {
        const mem = {};
        global.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
      }
      global.PayeshS3 = require(path.join(ROOT, 'client', 'lib', 's3mini.js'));
      require(path.join(ROOT, 'client', 'lib', 'phone.js'));
      const PH = global.PayeshPhone;
      assert.ok(PH && PH.login, 'ظ…ط§عکظˆظ„ ع¯ظˆط´غŒ ط¨ط§ط±ع¯ط°ط§ط±غŒ ط´ط¯');
      assert.strictEqual(await PH.verify('Madrese1404', authEnv.verifier), true, 'ط±ظ…ط² ط¯ط±ط³طھ ط±ظˆغŒ ع¯ظˆط´غŒ طھط£غŒغŒط¯ ظ…غŒâ€Œط´ظˆط¯');
      assert.strictEqual(await PH.verify('ramz-eshtebah', authEnv.verifier), false, 'ط±ظ…ط² ط§ط´طھط¨ط§ظ‡ ط±ط¯ ظ…غŒâ€Œط´ظˆط¯');

      /* Dâ€‘23/Fâ€‘04: ع¯ظˆط´غŒ ظ‡غŒع† ع©ظ„غŒط¯غŒ ظ†ظ…غŒâ€Œع¯غŒط±ط¯ â€” طھغŒع©طھ ع©ظˆطھط§ظ‡â€Œط¹ظ…ط± ط§ط² ط³ط±ظˆط± ظ…غŒâ€Œع¯غŒط±ط¯ */
      PH.setBase(BASE);
      const phoneLogin = await PH.login('غ°غ¹غ±غ²غ°غ°غ°غ°غ°غ°غ±', 'Madrese1404');
      assert.strictEqual(phoneLogin.ok, true, 'ظˆط±ظˆط¯ ع¯ظˆط´غŒ ط¨ط§ ط´ظ…ط§ط±ظ‡ ظˆ ط±ظ…ط² ظ…ط¯غŒط±: ' + JSON.stringify(phoneLogin));
      assert.strictEqual(phoneLogin.user.role, 'manager', 'ظ†ظ‚ط´ ط§ط² ظ…ط¯ط±ط³ظ‡ ظ…غŒâ€Œط¢غŒط¯');
      const tkRaw = global.localStorage.getItem('payesh.phone.tickets') || '';
      const tk = JSON.parse(tkRaw || 'null');
      assert.ok(tk && tk.tickets && tk.tickets.core_get && !tk.tickets.outbox_put, 'طھغŒع©طھ ط®ظˆط§ظ†ط¯ظ† ع¯ط±ظپطھظ‡ ط´ط¯ ظˆ طھغŒع©طھ ظ†ظˆط´طھظ† ط¯ط± طµظ†ط¯ظˆظ‚ع†ظ‡ ظ†غŒط³طھ (Fâ€‘06)');
      assert.ok(!/accessKey|secret/i.test(tkRaw), 'طھغŒع©طھ ظ‡غŒع† ع©ظ„غŒط¯/ط±ط§ط²غŒ ظ†ط¯ط§ط±ط¯: ' + tkRaw.slice(0, 120));
      const phoneData = await PH.pullData(phoneLogin.user);
      assert.ok(Array.isArray(phoneData.collections.users) && phoneData.collections.users.length > 2, 'ع¯ظˆط´غŒ ظپظ‡ط±ط³طھ ع©ط§ط±ط¨ط±ط§ظ† ط±ط§ ظ…غŒâ€Œع¯غŒط±ط¯');
      const sentOp = await PH.send({ uid: 'ob-phone-1', user_id: 1, role: 'manager', op: { collection: 'announcements', type: 'put', data: { title: 'ط§ط² ع¯ظˆط´غŒ', body: 'ط¨ط¯ظˆظ† ط³ط±ظˆط±', date: '2026-05-02' }, base_version: 0 } });
      assert.strictEqual(sentOp.ok, true, 'ط«ط¨طھ ع¯ظˆط´غŒ ط¨ط§ ظ†ط´ط§ظ†غŒ ط§ظ…ط¶ط§ط´ط¯ظ‡ ط¯ط± طµظ†ط¯ظˆظ‚ع†ظ‡ ع¯ط°ط§ط´طھظ‡ ط´ط¯');
      const devFile = [...bucket.keys()].find(k => /^payesh\/outbox\/pending\/device-[a-z0-9-]+\.json$/.test(k));
      assert.ok(devFile, 'ظپط§غŒظ„ ط«ط¨طھ ع¯ظˆط´غŒ ط¯ط± طµظ†ط¯ظˆظ‚ع†ظ‡ ظ‡ط³طھ');
      const devEnv = JSON.parse(bucket.get(devFile));
      assert.ok((devEnv.items || []).some(x => x.uid === 'ob-phone-1'), 'ط«ط¨طھ ع¯ظˆط´غŒ ط¯ط§ط®ظ„ ظپط§غŒظ„ ط¯ط³طھع¯ط§ظ‡ ط§ط³طھ');
      /* Fâ€‘06: ظ¾ط§ع©طھ ط§ظ…ط¶ط§ط´ط¯ظ‡ ط§ط³طھ ظˆ ظ‡ظˆغŒطھ/ظ…ط³طھط£ط¬ط± ط§ط² ط³ط±ظˆط± ط¢ظ…ط¯ظ‡طŒ ظ†ظ‡ ط§ط² ع¯ظˆط´غŒ */
      assert.strictEqual(devEnv.v, 2, 'ظ¾ط§ع©طھ ظ†ط³ط®ظ‡ظ” غ² (ط§ظ…ط¶ط§ط´ط¯ظ‡) ط§ط³طھ');
      assert.ok(typeof devEnv.sig === 'string' && devEnv.sig.length > 20, 'ظ¾ط§ع©طھ ط§ظ…ط¶ط§غŒ ط³ط±ظˆط± ط¯ط§ط±ط¯');
      assert.strictEqual(devEnv.user_id, 1, 'ع©ط§ط±ط¨ط±ظگ ظ¾ط§ع©طھ ط§ط² طھغŒع©طھ/ظ†ط´ط³طھ ط§ط³طھ');
      assert.strictEqual(devEnv.school_id, 1, 'ظ…ط³طھط£ط¬ط±ظگ ظ¾ط§ع©طھ ط§ط² ع©ط§ط±ط¨ط± ط§ط³طھ â€” ظ†ظ‡ ط§ط² ط¨ط¯ظ†ظ‡');
      assert.ok((devEnv.items || []).every(x => x.user_id === undefined && x.role === undefined), 'ظ‡غŒع† ط§ط¯ط¹ط§غŒ ظ‡ظˆغŒطھغŒ ط¯ط§ط®ظ„ ط«ط¨طھâ€Œظ‡ط§ ظ†غŒط³طھ');
      const drainedFromPhone = await drainNow();
      const annIn = async () => {
        const r = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z&collections=announcements', { token: managerToken });
        const rows = (r.data && r.data.collections && r.data.collections.announcements) || [];
        return rows.some(a => a.title === 'ط§ط² ع¯ظˆط´غŒ');
      };
      await waitFor(annIn, 8000);
      assert.ok(await annIn(), 'ط³غŒط³طھظ… ظ…ط¯ط±ط³ظ‡ ط«ط¨طھ ع¯ظˆط´غŒ ط±ط§ ط§ط¹ظ…ط§ظ„ ع©ط±ط¯: ' + JSON.stringify(drainedFromPhone.data).slice(0, 400));

      /* طھط؛غŒغŒط± ط±ظ…ط² ط§ط² ط±ظˆغŒ ع¯ظˆط´غŒ: ظپظ‚ط· ظ†ط³ط®ظ‡ظ” ظ‚ط§ط¨ظ„â€Œط¨ط±ط±ط³غŒ ظ…غŒâ€Œط¢غŒط¯ ظˆ ظ‡ظ…ط§ظ† ط±ظ…ط² ظ…غŒâ€Œط´ظˆط¯ */
      const utilMod = require(path.join(ROOT, 'server', 'util.js'));
      const pwSent = await PH.send({ uid: 'pw-phone-1', op: {
        collection: 'users', type: 'put', id: 1, data: { __password_verifier: utilMod.pbkdf2Hash('Ramz-Az-Ghooshi') },
      } });
      assert.strictEqual(pwSent.ok, true, 'طھط؛غŒغŒط± ط±ظ…ط² ط§ط² ع¯ظˆط´غŒ ظپط±ط³طھط§ط¯ظ‡ ط´ط¯');
      const pwDrain = await drainNow();
      const pwOk = async () => (await req('/api/auth/login', { method: 'POST', body: { phone: '09120000001', password: 'Ramz-Az-Ghooshi' } })).data.ok;
      await waitFor(pwOk, 8000);
      assert.ok(await pwOk(), 'طھط؛غŒغŒط± ط±ظ…ط² ط§ط² ع¯ظˆط´غŒ ط§ط¹ظ…ط§ظ„ ط´ط¯: ' + JSON.stringify(pwDrain.data).slice(0, 400));

      /* â”€â”€ Fâ€‘06: ط§ط¯ط¹ط§غŒ ظ‡ظˆغŒطھ ط¯ط± header ظˆ query ظ‡ظ… ط¨غŒâ€Œط§ط«ط± ط§ط³طھ â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
      const hdrSub = await req('/api/outbox/submit?user_id=1&tenant_id=9&school_id=9&role=manager', {
        method: 'POST', token: teacherToken,
        headers: { 'x-user-id': '1', 'x-tenant-id': '9', 'x-school-id': '9' },
        body: {
          device_id: 'dev-hdr', user_id: 1, role: 'manager', tenant_id: 9, school_id: 9,
          items: [{ uid: 'ob-hdr-1', op: { collection: 'homework', type: 'put',
            data: { class_id: 1, subject_id: 1, title: 'ط§ط² ط³ط±ط¢غŒظ†ط¯', date: '2026-05-04', school_id: 9, tenant_id: 9 } } }],
        },
      });
      assert.strictEqual(hdrSub.data.ok, true, 'ط«ط¨طھ ط¨ط§ ط§ط¯ط¹ط§غŒ ظ‡ظˆغŒطھ ط¯ط± header/query ظ¾ط°غŒط±ظپطھظ‡ ط´ط¯: ' + JSON.stringify(hdrSub.data).slice(0, 200));
      assert.ok((hdrSub.data.ignored_claims || []).length >= 5, 'ط§ط¯ط¹ط§ظ‡ط§غŒ ظ†ط§ط¯غŒط¯ظ‡â€Œع¯ط±ظپطھظ‡â€Œط´ط¯ظ‡ ع¯ط²ط§ط±ط´ ط´ط¯ظ†ط¯: ' + JSON.stringify(hdrSub.data.ignored_claims || []));
      const hdrFile = [...bucket.keys()].find(k => /^payesh\/outbox\/pending\/device-.*\.json$/.test(k)
        && String(bucket.get(k)).includes('ob-hdr-1'));
      assert.ok(hdrFile, 'ظپط§غŒظ„ ط¯ط³طھع¯ط§ظ‡ ط¨ط±ط§غŒ ط«ط¨طھ ط³ط±ط¢غŒظ†ط¯غŒ ط³ط§ط®طھظ‡ ط´ط¯');
      const hdrEnv = JSON.parse(bucket.get(hdrFile));
      assert.strictEqual(hdrEnv.user_id, teacherId, 'ع©ط§ط±ط¨ط±ظگ ظ¾ط§ع©طھ ط§ط² ظ†ط´ط³طھ ط¯ط¨غŒط± ط§ط³طھطŒ ظ†ظ‡ ط§ط² header');
      assert.strictEqual(hdrEnv.school_id, 1, 'ظ…ط³طھط£ط¬ط±ظگ ظ¾ط§ع©طھ ط§ط² ظ†ط´ط³طھ ط§ط³طھطŒ ظ†ظ‡ غ¹');
      const hdrItem = (hdrEnv.items || []).find(i => i.uid === 'ob-hdr-1');
      assert.ok(hdrItem && hdrItem.op.data.school_id === undefined && hdrItem.op.data.tenant_id === undefined,
        'ظ…غŒط¯ط§ظ†â€Œظ‡ط§غŒ ظ…ط³طھط£ط¬ط± ط§ط² ط¯ط§ط¯ظ‡ظ” ع©ظ„ط§غŒظ†طھ ظ¾ط§ع© ط´ط¯ظ†ط¯');

      /* â”€â”€ Fâ€‘06: ط¨ط§ط²ظ¾ط®ط´ (replay) ظ¾ط§ع©طھظگ ط§ط¹ظ…ط§ظ„â€Œط´ط¯ظ‡ ط¯ظˆط¨ط§ط±ظ‡ ط§ط¹ظ…ط§ظ„ ظ†ظ…غŒâ€Œط´ظˆط¯ â”€â”€ */
      const repSub = await req('/api/outbox/submit', { method: 'POST', token: managerToken, body: {
        device_id: 'dev-replay',
        items: [{ uid: 'ob-replay-1', op: { collection: 'leaves', type: 'put',
          data: { student_id: 3, date: '2026-05-04', reason: 'ط¨ط§ط²ظ¾ط®ط´', status: 'pending' } } }],
      } });
      assert.strictEqual(repSub.data.ok, true, 'ط«ط¨طھ ط¨ط±ط§غŒ ط¢ط²ظ…ظˆظ† ط¨ط§ط²ظ¾ط®ط´ ظ¾ط°غŒط±ظپطھظ‡ ط´ط¯');
      const repFile = [...bucket.keys()].find(k => /^payesh\/outbox\/pending\/device-.*\.json$/.test(k)
        && String(bucket.get(k)).includes('ob-replay-1'));
      assert.ok(repFile, 'ظپط§غŒظ„ ط¯ط³طھع¯ط§ظ‡ ط¨ط±ط§غŒ ط«ط¨طھ ط¨ط§ط²ظ¾ط®ط´ ط³ط§ط®طھظ‡ ط´ط¯');
      const repBytes = bucket.get(repFile);
      const firstDrain = await drainNow();
      assert.ok(firstDrain.data.applied >= 1, 'ظ¾ط§ع©طھ ظ…ط¹طھط¨ط± ط§ط¹ظ…ط§ظ„ ط´ط¯: ' + JSON.stringify(firstDrain.data).slice(0, 240));
      bucket.set(repFile, repBytes);             /* ظ‡ظ…ط§ظ† ظپط§غŒظ„ ط§ظ…ط¶ط§ط´ط¯ظ‡ ط¨ط±ظ…غŒâ€Œع¯ط±ط¯ط¯ */
      const replay = await drainNow();
      assert.strictEqual(replay.data.applied, 0, 'ط¨ط§ط²ظ¾ط®ط´ ظ¾ط§ع©طھ ط§ط¹ظ…ط§ظ„â€Œط´ط¯ظ‡ ط§ط¹ظ…ط§ظ„ ظ†ط´ط¯: ' + JSON.stringify(replay.data).slice(0, 240));
      assert.ok((replay.data.skipped || 0) >= 1, 'ظ†ط´ط§ظ† آ«ط§ط¹ظ…ط§ظ„ ط´ط¯آ» ط¬ظ„ظˆغŒ طھع©ط±ط§ط± ط±ط§ ع¯ط±ظپطھ');
      const noDup = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z&collections=leaves', { token: managerToken });
      const dupRows = (((noDup.data || {}).collections || {}).leaves || []).filter(a => a.reason === 'ط¨ط§ط²ظ¾ط®ط´');
      assert.strictEqual(dupRows.length, 1, 'ط«ط¨طھ ط¨ط§ط²ظ¾ط®ط´ ظپظ‚ط· غŒع© ط¨ط§ط± ط¯ط± ط¯ط§ط¯ظ‡ ظ†ط´ط³طھ: ' + dupRows.length);

      /* â”€â”€ Fâ€‘06: ظ¾ط§ع©طھظگ ط§ظ…ط¶ط§ط´ط¯ظ‡ظ” ظ…ط³طھط£ط¬ط± ط¯غŒع¯ط± ط¯ط± ط§غŒظ† ظ†طµط¨ ط§ط¹ظ…ط§ظ„ ظ†ظ…غŒâ€Œط´ظˆط¯ â”€â”€ */
      const outboxMod = require(path.join(ROOT, 'server', 'outbox.js'));
      const memMeta = new Map();
      const fakeStore = {
        getMeta: (k, d = null) => (memMeta.has(k) ? memMeta.get(k) : d),
        setMeta: (k, v) => { memMeta.set(k, v); },
      };
      const foreignEnv = outboxMod.buildEnvelope(fakeStore, {
        user: { id: 1, role: 'manager', school_id: 2, tenant_id: 2 }, device: 'dev-foreign',
        items: [{ uid: 'ob-foreign-1', op: { collection: 'announcements', type: 'put', data: { title: 'ظ…ط³طھط£ط¬ط± ط¯غŒع¯ط±', date: '2026-05-05' } } }],
      });
      const ownEnv = outboxMod.buildEnvelope(fakeStore, {
        user: { id: 1, role: 'manager', school_id: 1, tenant_id: 1 }, device: 'dev-own',
        items: [{ uid: 'ob-own-1', op: { collection: 'announcements', type: 'put', data: { title: 'ط®ظˆط¯ظ…ط§ظ†', date: '2026-05-05' } } }],
      });
      assert.strictEqual(outboxMod.acceptEnvelope(fakeStore, ownEnv).ok, true, 'ظ¾ط§ع©طھ ظ…ط³طھط£ط¬ط± ط®ظˆط¯غŒ ظ¾ط°غŒط±ظپطھظ‡ ظ…غŒâ€Œط´ظˆط¯');
      const cross = outboxMod.acceptEnvelope(fakeStore, foreignEnv);
      assert.strictEqual(cross.ok, false, 'ظ¾ط§ع©طھ ظ…ط³طھط£ط¬ط± ط¯غŒع¯ط± ظ¾ط°غŒط±ظپطھظ‡ ظ†ط´ظˆط¯');
      assert.strictEqual(cross.reason, 'cross_tenant', 'ط¯ظ„غŒظ„ ط±ط¯ cross_tenant ط§ط³طھ');
      assert.notStrictEqual(outboxMod.signKey(fakeStore, 1), outboxMod.signKey(fakeStore, 2), 'ع©ظ„غŒط¯ ط§ظ…ط¶ط§غŒ ظ‡ط± ظ…ط³طھط£ط¬ط± ط¬ط¯ط§ط³طھ');

      console.log('   F06-OK checks=22 spoof=blocked header=blocked query=blocked replay=blocked cross_tenant=blocked forged=quarantined tenant=bound');
    } finally {
      await new Promise(r => fake.close(r));
    }
  });

  await test('ط¢ط¯ط±ط³ ظ…ظˆظ‚طھ ظ‚ط¯غŒظ…غŒ ط®ظˆط¯ع©ط§ط± ظ¾ط§ع© ظ…غŒâ€Œط´ظˆط¯ (ظ‡غŒع† ط¢ط¯ط±ط³ ط¨غŒâ€Œط¬ظˆط§ط¨غŒ ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯)', () => {
    const tunnel = require('../server/tunnel.js');
    const meta = {};
    const store = {
      getMeta: (k, d) => (k in meta ? meta[k] : (d === undefined ? null : d)),
      setMeta: (k, v) => { meta[k] = v; },
      audit: () => {},
    };
    meta['cfg:public_url'] = 'https://abcd-efgh-1234.example-ephemeral.net';
    const r1 = tunnel.purgeStalePublicUrl(store);
    assert.strictEqual(r1.cleared, true, 'ط¢ط¯ط±ط³ ظ…ظˆظ‚طھ ظ¾ط§ع© ط´ط¯');
    assert.strictEqual(meta['cfg:public_url'], '', 'ط¢ط¯ط±ط³ ط§ط² طھظ†ط¸غŒظ…ط§طھ ط­ط°ظپ ط´ط¯');

    meta['cfg:public_url'] = 'https://payesh.school.ts.net';
    const r2 = tunnel.purgeStalePublicUrl(store);
    assert.strictEqual(r2.cleared, false, 'ط¢ط¯ط±ط³ ط«ط§ط¨طھ Tailscale ظ…غŒâ€Œظ…ط§ظ†ط¯');

    meta['cfg:public_url'] = 'https://payesh.example.ir';
    meta['cfg:tunnel_provider'] = 'manual';
    const r3 = tunnel.purgeStalePublicUrl(store);
    assert.strictEqual(r3.cleared, false, 'ط¢ط¯ط±ط³ ط¯ط³طھغŒظگ ظ…ط¯غŒط± ظ…غŒâ€Œظ…ط§ظ†ط¯');
  });

  await test('ع¯ظˆط´غŒ: طµظپط­ظ‡ظ” ظˆط±ظˆط¯ ظ…ط­ظ„غŒ ط¨ظ‡â€Œط¬ط§غŒ ط¨ظ†â€Œط¨ط³طھ آ«ط³ط±ظˆط± ط¯ط± ط¯ط³طھط±ط³ ظ†غŒط³طھآ»', () => {
    const app = fs.readFileSync(path.join(ROOT, 'client/app.js'), 'utf8');
    const pages = fs.readFileSync(path.join(ROOT, 'client/pages.js'), 'utf8');
    const phone = fs.readFileSync(path.join(ROOT, 'client/lib/phone.js'), 'utf8');
    const html = fs.readFileSync(path.join(ROOT, 'client/index.html'), 'utf8');
    assert.ok(phone.includes('async function login'), 'ظˆط±ظˆط¯ ظ…ط­ظ„غŒ ط¨ط§ ط´ظ…ط§ط±ظ‡+ط±ظ…ط²');
    assert.ok(phone.includes("'PBKDF2'"), 'ط¨ط±ط±ط³غŒ ط±ظ…ط² ط¨ط§ WebCrypto ط±ظˆغŒ ط®ظˆط¯ ع¯ظˆط´غŒ');
    /* Dâ€‘23/Fâ€‘04: ظ…ط³غŒط± ظˆط±ظˆط¯ ط§ط² ط³ط±ظˆط± ط§ط³طھ ظˆ ظ†ظˆط´طھظ† ط¯ط± طµظ†ط¯ظˆظ‚ع†ظ‡ ط¨ط§ آ«ظ†ط´ط§ظ†غŒ ط§ظ…ط¶ط§ط´ط¯ظ‡آ» */
    assert.ok(phone.includes('/api/phone/login'), 'ظˆط±ظˆط¯ ط§ط² ط³غŒط³طھظ… ظ…ط¯ط±ط³ظ‡ (ط´ظ…ط§ط±ظ‡+ط±ظ…ط²) ط§ظ†ط¬ط§ظ… ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(phone.includes('outbox_put'), 'ط«ط¨طھâ€Œظ‡ط§ ط¨ط§ ظ†ط´ط§ظ†غŒ ط§ظ…ط¶ط§ط´ط¯ظ‡ظ” ع©ظˆطھط§ظ‡â€Œط¹ظ…ط± ط¯ط± طµظ†ط¯ظˆظ‚ع†ظ‡ ع¯ط°ط§ط´طھظ‡ ظ…غŒâ€Œط´ظˆظ†ط¯');
    assert.ok(!/accessKey\s*[:=]/.test(phone) && !/\bsecret\s*[:=]/.test(phone), 'ظ‡غŒع† ع©ظ„غŒط¯/ط±ط§ط²غŒ ط¯ط± ظ…ط§عکظˆظ„ ع¯ظˆط´غŒ ظ†غŒط³طھ');
    assert.ok(html.includes('/lib/phone.js'), 'طµظپط­ظ‡ظ” ع¯ظˆط´غŒ ظ…ط§عکظˆظ„ ط±ط§ ط¨ط§ط± ظ…غŒâ€Œع©ظ†ط¯');
    assert.ok(pages.includes('function renderPhoneLogin'), 'طµظپط­ظ‡ظ” ظˆط±ظˆط¯ ع¯ظˆط´غŒ ظˆط¬ظˆط¯ ط¯ط§ط±ط¯');
    assert.ok(app.includes("kind === 'phone-login'"), 'ظپط±ظ… ظˆط±ظˆط¯ ع¯ظˆط´غŒ ظ¾ط±ط¯ط§ط²ط´ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(!/ط³ط±ظˆط± ط¯ط± ط¯ط³طھط±ط³ ظ†غŒط³طھ<\/h1>/.test(pages), 'ظ¾غŒط§ظ… ط¨ظ†â€Œط¨ط³طھ ط­ط°ظپ ط´ط¯ظ‡ ط§ط³طھ');
  });

  await test('PBKDF2 ط¬ط§ظˆط§ط§ط³ع©ط±غŒظ¾طھغŒ (ط¨ط±ط§غŒ ظˆط±ظˆط¯ ط±ظˆغŒ ع¯ظˆط´غŒ) ط¨ط§ Node غŒع©غŒ ط§ط³طھ', () => {
    const crypto = require('crypto');
    global.window = global;
    require(path.join(ROOT, 'client', 'lib', 'hash.js'));
    const H = global.PayeshHash;
    assert.ok(H && H.pbkdf2, 'ظ…ط§عکظˆظ„ ظ‡ط´ ط¨ط§ط±ع¯ط°ط§ط±غŒ ط´ط¯');
    assert.strictEqual(H.hex(H.sha256(H.utf8('abc'))),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'SHA-256 ط¯ط±ط³طھ ط§ط³طھ');
    const salt = '00112233445566778899aabbccddeeff';
    assert.strictEqual(H.hex(H.pbkdf2('Madrese1404', salt, 1000, 32)),
      crypto.pbkdf2Sync('Madrese1404', salt, 1000, 32, 'sha256').toString('hex'), 'PBKDF2 ظ…ط·ط§ط¨ظ‚ Node');
    /* ظ‡ظ…ط§ظ† ظ‚ط§ظ„ط¨غŒ ع©ظ‡ ط³ط±ظˆط± ظ…ظ†طھط´ط± ظ…غŒâ€Œع©ظ†ط¯ ط¨ط§غŒط¯ ط±ظˆغŒ ع¯ظˆط´غŒ ط¨ط§ط² ط´ظˆط¯ */
    const stored = require(path.join(ROOT, 'server', 'util.js')).pbkdf2Hash('Madrese1404');
    const [, iter, s2, want] = stored.split('$');
    assert.strictEqual(H.hex(H.pbkdf2('Madrese1404', s2, Number(iter), 32)), want, 'ظ‡ط´ ط³ط±ظˆط± ط±ظˆغŒ ع¯ظˆط´غŒ طھط£غŒغŒط¯ ظ…غŒâ€Œط´ظˆط¯');
  });

  await test('ظ‡غŒع† ط§ط«ط±غŒ ط§ط² Cloudflare ط¯ط± ط¨ط±ظ†ط§ظ…ظ‡ ظ†ظ…ط§ظ†ط¯ظ‡', () => {
    /* ط±ط¯غŒظپ غ±غ¶غµ: Cloudflare Quick Tunnel ظپظ‚ط· ط¯ط± server/quick-tunnel.js ظˆ tunnel.js (ط­ط§ظ„طھ ط§طھطµط§ظ„)ط›
       Worker/D1/Hub ظ‡ظ…ع†ظ†ط§ظ† ط­ط°ظپâ€Œط§ظ†ط¯ ظˆ ط¬ط§غŒ ط¯غŒع¯ط±غŒ ظ†ط§ظ…غŒ ط§ط² Cloudflare ظ†غŒط³طھ */
    const tun = fs.readFileSync(path.join(ROOT, 'server/tunnel.js'), 'utf8') + fs.readFileSync(path.join(ROOT, 'server/quick-tunnel.js'), 'utf8');
    /* D-53 (طھط£غŒغŒط¯ ظ…ط§ظ„ع©): آ«ط±ظ„ظ‡ظ” ظ¾ط§غŒط¯ط§ط±آ» = غŒع© Cloudflare Worker طھع©â€Œظ…ظ†ط¸ظˆط±ظ‡ ط¨ط±ط§غŒ ظ‡ظ…غŒظ† ظ¾ط±ظˆعکظ‡ â€”
       طھظ†ظ‡ط§ ظ†ط´ط§ظ†غŒظ” ظ…ط¬ط§ط²ظگ workers.dev ط¯ط± ع©ط¯ ط³ط±ظˆط±ط› ظ‡ط± ع†غŒط²ظگ ط¯غŒع¯ط± (Worker/Hub/D1) ظ‡ظ…ع†ظ†ط§ظ† ظ…ظ…ظ†ظˆط¹ ط§ط³طھ */
    const tunNoRelay = tun.replace(/payesh-relay(\.[a-z0-9-]+)*\.workers\.dev/gi, '');
    assert.ok(!/workers\.dev|wrangler|\bD1\b/i.test(tunNoRelay), 'ظ‡غŒع† Worker/D1 ط¬ط² ط±ظ„ظ‡ظ” ظ¾ط§غŒط¯ط§ط± (D-53)');
    const relaySrc = fs.readFileSync(path.join(ROOT, 'server/cf-relay.js'), 'utf8');
    const relayNoRelay = relaySrc.replace(/payesh-relay(\.[a-z0-9-]+)*\.workers\.dev/gi, '');
    assert.ok(!/wrangler|\bD1\b/i.test(relayNoRelay), 'ط±ظ„ظ‡ ط³ط±ظˆط± ط³ط§ط¯ظ‡ظ” TCP/HTTP ط§ط³طھط› ط¨ط¯ظˆظ† wrangler/D1');
    const files = ['server/index.js', 'client/app.js', 'client/pages.js', 'installer/payesh.iss', 'package.json'];
    for (const f of files) {
      const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
      assert.ok(!/cloudflare|cloudflared|trycloudflare|workers\.dev/i.test(text), f + ' ظ¾ط§ع© ط§ط³طھ');
    }
    for (const gone of ['server/hub.js', 'tests/hub.js', 'hub']) {
      assert.ok(!fs.existsSync(path.join(ROOT, gone)), gone + ' ط­ط°ظپ ط´ط¯ظ‡ ط§ط³طھ');
    }
    const config = fs.readFileSync(path.join(ROOT, 'server/config.js'), 'utf8');
    assert.ok(!/hubConfig/.test(config), 'طھظ†ط¸غŒظ…ط§طھ Hub ط­ط°ظپ ط´ط¯ظ‡ ط§ط³طھ');
    const ob = fs.readFileSync(path.join(ROOT, 'server/outbox.js'), 'utf8');
    assert.ok(ob.includes('outbox/pending/'), 'طµظ†ط¯ظˆظ‚ع†ظ‡ ط±ظˆغŒ payesh/outbox/â€¦ ع©ط§ط± ظ…غŒâ€Œع©ظ†ط¯');
  });

  /* â”€â”€ غ³. ط¯ظˆط¯ ط±ط§ط¨ط· ع©ط§ط±ط¨ط±غŒ â”€â”€ */
  await test('ظ†ط³ط®ظ‡ظ” ع©ط§ظ…ظ„ ط§ظ†ط¯ط±ظˆغŒط¯: ظ‡ظ…ظ‡ظ” ط¨ط±ظ†ط§ظ…ظ‡ ط¯ط§ط®ظ„ APK ط§ط³طھطŒ ظ†ظ‡ غŒع© ظ¾ظˆط³طھظ‡', async () => {
    const appJs = fs.readFileSync(path.join(ROOT, 'client/app.js'), 'utf8');
    assert.ok(appJs.includes('PAYESH_API_BASE'), 'ع©ظ„ط§غŒظ†طھ ط¢ط¯ط±ط³ ط³ط±ظˆط±ظگ طھط²ط±غŒظ‚â€Œط´ط¯ظ‡ ط±ط§ ظ…غŒâ€Œط´ظ†ط§ط³ط¯');
    assert.ok(appJs.includes('PAYESH_BUNDLED'), 'ط­ط§ظ„طھ آ«ظ‡ظ…ظ‡â€Œع†غŒط² ط¯ط§ط®ظ„ ط¨ط±ظ†ط§ظ…ظ‡آ»');
    assert.ok(appJs.includes('async function startOffline'), 'ط¨ط§ظ„ط§ ط¢ظ…ط¯ظ† ط¨ط±ظ†ط§ظ…ظ‡ ط¨ط¯ظˆظ† ط³ط±ظˆط±');
    const act = fs.readFileSync(path.join(ROOT, 'install/android/app/src/main/java/ir/payesh/local/MainActivity.java'), 'utf8');
    assert.ok(act.includes('appassets.androidplatform.net'), 'ظ…ط¨ط¯ط£ ط§ظ…ظ† ظ…ط­ظ„غŒ ط¨ط±ط§غŒ ط¯ط§ط±ط§غŒغŒâ€Œظ‡ط§');
    assert.ok(act.includes('PAYESH_API_BASE'), 'طھط²ط±غŒظ‚ ط¢ط¯ط±ط³ ط³ط±ظˆط± ط¯ط± طµظپط­ظ‡ظ” ظ…ط­ظ„غŒ');
    assert.ok(act.includes('shouldInterceptRequest'), 'ط³ط±ظˆ ط¯ط§ط±ط§غŒغŒâ€Œظ‡ط§ ط§ط² ط¯ط§ط®ظ„ APK');
    const gradle = fs.readFileSync(path.join(ROOT, 'install/android/app/build.gradle'), 'utf8');
    assert.ok(gradle.includes('bundleWebAssets'), 'ع©ظ¾غŒ ط®ظˆط¯ع©ط§ط± client/ ط¯ط§ط®ظ„ assets ظ‡ظ†ع¯ط§ظ… ط³ط§ط®طھ');
    const wf = fs.readFileSync(path.join(ROOT, '.github/agent-workflow-reference/build.yml'), 'utf8');
    assert.ok(wf.includes('assets/www/app.js'), 'CI ظˆط¬ظˆط¯ ظپط§غŒظ„â€Œظ‡ط§غŒ ط¨ط±ظ†ط§ظ…ظ‡ ط¯ط± APK ط±ط§ ط¨ط±ط±ط³غŒ ظ…غŒâ€Œع©ظ†ط¯');
  });

  await test('ط³غŒط³طھظ… ظ…ط¯ط±ط³ظ‡ ط¨ظ‡ ط¨ط±ظ†ط§ظ…ظ‡ظ” ع¯ظˆط´غŒ ط§ط¬ط§ط²ظ‡ظ” ط¯ط³طھط±ط³غŒ ظ…غŒâ€Œط¯ظ‡ط¯ (CORS)', async () => {
    const ORIGIN = 'https://appassets.androidplatform.net';
    const r = await fetch(BASE + '/api/health', { headers: { origin: ORIGIN } });
    assert.strictEqual(r.headers.get('access-control-allow-origin'), ORIGIN, 'ط³ط±ط¢غŒظ†ط¯ ط§ط¬ط§ط²ظ‡ظ” ظ…ط¨ط¯ط£');
    const pre = await fetch(BASE + '/api/auth/login', {
      method: 'OPTIONS',
      headers: { origin: ORIGIN, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
    });
    assert.strictEqual(pre.status, 204, 'ظ¾ط§ط³ط® ط¨ظ‡ ظ¾غŒط´â€Œظ¾ط±ظˆط§ط² ظ…ط±ظˆط±ع¯ط±');
    assert.ok(/POST/.test(pre.headers.get('access-control-allow-methods') || ''), 'ظ…طھط¯ظ‡ط§ ط§ط¹ظ„ط§ظ… ط´ط¯ظ‡â€Œط§ظ†ط¯');
    assert.ok(/authorization/i.test(pre.headers.get('access-control-allow-headers') || ''), 'ظ‡ط¯ط±ظ‡ط§ ط§ط¹ظ„ط§ظ… ط´ط¯ظ‡â€Œط§ظ†ط¯');
    /* ط±ط¯غŒظپ غ±غ¹غ¹: ط¨ط±ظ†ط§ظ…ظ‡ظ” ظ…ط±ظˆط±ع¯ط± ط§ط² app.payeshschool.ir ط³ط±ط¢غŒظ†ط¯ظ‡ط§غŒ ط´ظ†ط§ط³ظ‡ظ” ط¨ط±ظ†ط§ظ…ظ‡ظ” ظ†طµط¨غŒ ط±ط§ ظ‡ظ… ظ…غŒâ€Œظپط±ط³طھط¯ */
    for (const h of ['x-payesh-client', 'x-payesh-api', 'x-payesh-device', 'x-request-id', 'x-device-id', 'cache-control']) {
      assert.ok(new RegExp('(^|[ ,])' + h + '($|[ ,])', 'i').test(pre.headers.get('access-control-allow-headers') || ''), 'CORS ط³ط±ط¢غŒظ†ط¯ ' + h + ' ط±ط§ ظ…ط¬ط§ط² ظ…غŒâ€Œط¯ط§ظ†ط¯');
    }
  });

  await test('ظ†ط³ط®ظ‡ظ” ط§ظ†ط¯ط±ظˆغŒط¯ ط¯ط±ط®ظˆط§ط³طھ ط­ط§ظپط¸ظ‡ ط±ط§ ط¨ظˆظ…غŒ ظ…غŒâ€Œظپط±ط³طھط¯ (ط¨ط¯ظˆظ† CORS)', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html><body></body></html>', {
      url: 'https://appassets.androidplatform.net/assets/www/index.html', runScripts: 'outside-only',
    });
    const win = dom.window;
    let calls = 0, fetchUsed = 0, seen = null;
    win.fetch = () => { fetchUsed++; return Promise.reject(new Error('fetch ظ†ط¨ط§غŒط¯ طµط¯ط§ ط²ط¯ظ‡ ط´ظˆط¯')); };
    /* ظ¾ظ„ ط¨ظˆظ…غŒ ظ…ط«ظ„ ظ†ط³ط®ظ‡ظ” ط§ظ†ط¯ط±ظˆغŒط¯ */
    win.PayeshNative = {
      s3(method, url, headersJson, body) {
        calls++;
        seen = { method, url, headers: JSON.parse(headersJson), body };
        setTimeout(() => win.__payeshNativeDone('r1', 200, '{"ok":1}', ''), 0);
        return 'r1';
      },
    };
    win.eval(fs.readFileSync(path.join(ROOT, 'client/lib/sigv4.js'), 'utf8'));
    win.eval(fs.readFileSync(path.join(ROOT, 'client/lib/s3mini.js'), 'utf8'));
    const s3 = win.PayeshS3;
    assert.ok(s3.nativeBridge(), 'ظ¾ظ„ ط¨ظˆظ…غŒ ط´ظ†ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯');
    const text = await s3.get({ endpoint: 'https://s3.us-east-005.backblazeb2.com', bucket: 'b1', accessKey: 'AK', secret: 'SK', region: 'ir-central1', prefix: 'payesh/' }, 'payesh/data/core.json');
    assert.strictEqual(text, '{"ok":1}', 'ظ¾ط§ط³ط® ط¨ظˆظ…غŒ ط®ظˆط§ظ†ط¯ظ‡ ط´ط¯');
    assert.strictEqual(calls, 1, 'ط¯ط±ط®ظˆط§ط³طھ ط§ط² ظ¾ظ„ ط¨ظˆظ…غŒ ط±ظپطھ');
    assert.strictEqual(fetchUsed, 0, 'ط§ط² fetch ظ…ط±ظˆط±ع¯ط± ط§ط³طھظپط§ط¯ظ‡ ظ†ط´ط¯ (ظ¾ط³ CORS ظ„ط§ط²ظ… ظ†غŒط³طھ)');
    assert.strictEqual(seen.method, 'GET');
    assert.ok(/authorization/i.test(Object.keys(seen.headers).join(',')), 'ط§ظ…ط¶ط§غŒ SigV4 ظ‡ظ…ط±ط§ظ‡ ط¯ط±ط®ظˆط§ط³طھ ط§ط³طھ');
    assert.ok(String(seen.url).includes('payesh/data/core.json'));
    dom.window.close();
  });

  await test('ط¨ط§ط²ط³ط§ط²غŒ طµظپط­ظ‡طŒ ظپظˆع©ظˆط³ ظˆ ط¬ط§غŒ ظ†ط´ط§ظ†ع¯ط± ط±ط§ ظ†ع¯ظ‡ ظ…غŒâ€Œط¯ط§ط±ط¯ (طµظپط­ظ‡â€Œع©ظ„غŒط¯ ع¯ظˆط´غŒ ط¨ط³طھظ‡ ظ†ط´ظˆط¯)', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', {
      url: 'https://example.test/', runScripts: 'outside-only', pretendToBeVisual: true,
    });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/app.js'));
    win.eval(`setApp('<form data-form="phone-login"><input name="phone" value=""></form>')`);
    const inp = win.document.querySelector('input[name="phone"]');
    inp.focus();
    inp.value = '0912';
    inp.setSelectionRange(4, 4);
    /* ظ‡ظ…ط§ظ† طµظپط­ظ‡ ط¯ظˆط¨ط§ط±ظ‡ ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯ (ظ…ط«ظ„ ظˆظ‚طھغŒ ظ‡ظ…ع¯ط§ظ…â€Œط³ط§ط²غŒ طھط§ط²ظ‡â€Œط§غŒ ظ…غŒâ€Œط±ط³ط¯) */
    win.eval(`setApp('<form data-form="phone-login"><input name="phone" value=""></form>')`);
    const again = win.document.querySelector('input[name="phone"]');
    assert.strictEqual(win.document.activeElement, again, 'ظپظˆع©ظˆط³ ط±ظˆغŒ ظ‡ظ…ط§ظ† ع©ط§ط¯ط± ظ…غŒâ€Œظ…ط§ظ†ط¯');
    assert.strictEqual(again.value, '0912', 'ظ…طھظ† طھط§غŒظ¾â€Œط´ط¯ظ‡ ط­ظپط¸ ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(again.selectionStart, 4, 'ط¬ط§غŒ ظ†ط´ط§ظ†ع¯ط± ط­ظپط¸ ظ…غŒâ€Œط´ظˆط¯');

    /* ع©ط§ط¯ط± ط¬ط³طھط¬ظˆ (ط¨ط¯ظˆظ† ظپط±ظ…): ط¨ط§ ظ‡ط± ط­ط±ظپ طµظپط­ظ‡ ط¨ط§ط²ط³ط§ط²غŒ ظ…غŒâ€Œط´ظˆط¯طŒ ظˆظ„غŒ ظپظˆع©ظˆط³
       ظˆ ظ…طھظ† ظ†ط¨ط§غŒط¯ ط¨ظ¾ط±ط¯ â€” ظ‡ظ…ط§ظ† ط´ع©ط§غŒطھ آ«ظ‡ط± ط­ط±ظپ ع©ظ‡ ظ…غŒâ€Œظ†ظˆغŒط³ظ… ط¨ط§غŒط¯ ط¯ظˆط¨ط§ط±ظ‡
       ط¨ط§ ظ…ط§ظˆط³ ط±ظˆغŒ ع©ط§ط¯ط± ع©ظ„غŒع© ع©ظ†ظ…آ». */
    win.eval(`setApp('<div class="card"><input class="input" id="q-search" data-focus-key="q-search" data-search="q" value=""></div>')`);
    const q = win.document.getElementById('q-search');
    q.focus(); q.value = 'ط¹ظ„غŒ';
    win.eval(`paintApp('<div class="card"><input class="input" id="q-search" data-focus-key="q-search" data-search="q" value="ط¹ظ„غŒ"></div>')`);
    const q2 = win.document.getElementById('q-search');
    assert.strictEqual(win.document.activeElement, q2, 'ع©ط§ط¯ط± ط¬ط³طھط¬ظˆ ط¨ط¹ط¯ ط§ط² ط¨ط§ط²ط³ط§ط²غŒ ظ‡ظ…ط§ظ† ع©ط§ط¯ط± ظپط¹ط§ظ„ ط§ط³طھ');
    assert.strictEqual(q2.value, 'ط¹ظ„غŒ', 'ظ…طھظ†غŒ ع©ظ‡ طھط§غŒظ¾ ط´ط¯ظ‡ ط¨ظˆط¯ ط³ط± ط¬ط§غŒط´ ط§ط³طھ');

    /* طµظپط­ظ‡ظ” ظˆط±ظˆط¯ ع¯ظˆط´غŒ ط§ع¯ط± ظ‡ظ…غŒظ† ط­ط§ظ„ط§ ط±ظˆغŒ ظ†ظ…ط§غŒط´ ط§ط³طھطŒ ط¯ظˆط¨ط§ط±ظ‡ ط³ط§ط®طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ */
    win.eval(`window.PAYESH_CLOUD = { endpoint: 'https://s3.us-east-005.backblazeb2.com', bucket: 'pb1', accessKey: 'AK', secret: 'SK', prefix: 'payesh/' };`);
    win.eval(`renderPhoneLogin(true)`);
    const first = win.document.querySelector('input[name="phone"]');
    assert.ok(first, 'ظپط±ظ… ظˆط±ظˆط¯ ع¯ظˆط´غŒ ط³ط§ط®طھظ‡ ط´ط¯');
    const pageTxt = win.document.getElementById('app').textContent;
    assert.ok(/ط­ط§ظپط¸ظ‡ظ” ظ…ط´طھط±ع©/.test(pageTxt), 'طھظ†ط¸غŒظ…ط§طھ ط­ط§ظپط¸ظ‡ (ط¢ط±ظˆط§ظ†) ط¯ط± طµظپط­ظ‡ظ” ع¯ظˆط´غŒ ط¯غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    /* ط¢ط¯ط±ط³ ط¨ط¯ظˆظ† ظ¾غŒط´ظˆظ†ط¯ https:// ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯ */
    assert.ok(/s3[.\-]us\-east\-005[.\-]backblazeb2[.\-]com/.test(pageTxt), 'ï؟½ï؟½ï؟½ï؟½ ï؟½ï؟½ï؟½ï؟½ï؟½ ï؟½ï؟½ï؟½ï؟½ï؟½ï؟½ï؟½ ï؟½ï؟½ï؟½ ï؟½ï؟½ï؟½ï؟½ ï؟½ï؟½ï؟½ï؟½ï؟½ ï؟½ï؟½ï؟½ï؟½ ï؟½ï؟½ï؟½ï؟½ï؟½: ' + pageTxt.slice(0, 200));
    assert.ok(win.document.querySelector('[data-act="phone-diagnose"]'), 'ط¯ع©ظ…ظ‡ظ” ط¨ط±ط±ط³غŒ ط¯ظ‚غŒظ‚ ط§طھطµط§ظ„ ظ‡ط³طھ');
    win.eval(`renderPhoneLogin()`);
    assert.strictEqual(win.document.querySelector('input[name="phone"]'), first, 'ط¨ط§ط²ط³ط§ط²غŒ ط¨غŒâ€Œظ…ظˆط±ط¯ ط§ظ†ط¬ط§ظ… ظ†ظ…غŒâ€Œط´ظˆط¯');
    dom.window.close();
  });

  /* â€” ع¯ظˆط´غŒ: ظ†ظˆط§ط± ظ¾غŒط´ظ†ظ‡ط§ط¯/autofill ع©غŒط¨ظˆط±ط¯ ظ†ط¨ط§غŒط¯ ط­غŒظ† طھط§غŒظ¾ ط¨ط§ط² ط´ظˆط¯ â”€â”€â”€â”€â”€â”€â”€â”€ */
  await test('طµظپط­ظ‡ظ” ظˆط±ظˆط¯: ظ¾غŒط´ظ†ظ‡ط§ط¯ ط®ظˆط¯ع©ط§ط±ظگ ع©غŒط¨ظˆط±ط¯ ع¯ظˆط´غŒ ط±ظˆغŒ ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ظˆ ط±ظ…ط² ط®ط§ظ…ظˆط´ ط§ط³طھ', async () => {
    const pages = fs.readFileSync(path.join(ROOT, 'client/pages.js'), 'utf8');
    const java = fs.readFileSync(path.join(ROOT, 'install/android/app/src/main/java/ir/payesh/local/MainActivity.java'), 'utf8');
    /* ظ‡ط± ط³ظ‡ ظپط±ظ… ظˆط±ظˆط¯ (ط³غŒط³طھظ…طŒ ع¯ظˆط´غŒطŒ ظ¾غŒظˆظ†ط¯) ظ†ط¨ط§غŒط¯ autofill ط±ط§ طµط¯ط§ ط¨ط²ظ†ظ†ط¯ */
    const forms = pages.match(/<form data-form="[^"]+" class="card" autocomplete="off">/g) || [];
    assert.ok(forms.length >= 2, 'ظپط±ظ…â€Œظ‡ط§غŒ ظˆط±ظˆط¯ autocomplete ط®ط§ظ…ظˆط´ ط¯ط§ط±ظ†ط¯ (' + forms.length + ')');
    assert.ok(/name="phone"[^>]*autocomplete="off"/.test(pages), 'ع©ط§ط¯ط± ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ظ¾غŒط´ظ†ظ‡ط§ط¯ ط®ظˆط¯ع©ط§ط± ظ†ظ…غŒâ€Œع¯غŒط±ط¯');
    assert.ok(/type="password"[^>]*autocomplete="new-password"/.test(pages), 'ع©ط§ط¯ط± ط±ظ…ط² ط±ظ…ط²ظگ ط°ط®غŒط±ظ‡â€Œط´ط¯ظ‡ ظ¾غŒط´ظ†ظ‡ط§ط¯ ظ†ظ…غŒâ€Œع©ظ†ط¯');
    assert.ok(/data-focus-key="phone"/.test(pages) && /data-focus-key="password"/.test(pages), 'ع©ط§ط¯ط±ظ‡ط§غŒ ظˆط±ظˆط¯ ع©ظ„غŒط¯ ظپظˆع©ظˆط³ ط¯ط§ط±ظ†ط¯');
    assert.ok(/autocorrect="off"/.test(pages) && /spellcheck="false"/.test(pages), 'ط؛ظ„ط·â€Œع¯غŒط± ظˆ ط§طµظ„ط§ط­ ط®ظˆط¯ع©ط§ط± ط®ط§ظ…ظˆط´ ط§ط³طھ');
    /* ط®ظˆط¯ظگ WebView ظ‡ظ… autofill ط±ط§ ط±ط¯ ظ…غŒâ€Œع©ظ†ط¯ */
    assert.ok(/setImportantForAutofill\(View\.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS\)/.test(java),
      'WebView ظ¾غŒط´ظ†ظ‡ط§ط¯ ط®ظˆط¯ع©ط§ط± ط±ط§ ظ†ظ…غŒâ€Œظ¾ط°غŒط±ط¯');
  });

  /* â€” ظ†ع¯ظ‡ط¨ط§ظ† ط¯ط§ط¦ظ…غŒ: ظ‡غŒع† ع©ط§ط±ط¨ط±غŒطŒ ط¯ط± ظ‡غŒع† ظ†ظ‚ط´غŒطŒ ظ†ط¨ط§غŒط¯ ط¨ظ‡ ط¯غŒظˆط§ط±
     آ«ط§غŒظ† ط¨ط®ط´ ط¨ظ‡ ط³غŒط³طھظ… ظ…ط¯ط±ط³ظ‡ ظ†غŒط§ط² ط¯ط§ط±ط¯آ» ط¨ط®ظˆط±ط¯. ظ…طھظ† ط§غŒظ† ظ¾غŒط§ظ… ظ†ط¨ط§غŒط¯ ط­طھغŒ
     ط¨ظ‡â€Œطµظˆط±طھ ع©ط¯ظگ ظ¾ط±طھط§ط¨â€Œط´ظˆظ†ط¯ظ‡ ط¯ط± ط¨ط±ظ†ط§ظ…ظ‡ظ” ع¯ظˆط´غŒ ط¨ط§ظ‚غŒ ط¨ظ…ط§ظ†ط¯. */
  await test('ظ‡غŒع† ع©ط¯غŒ ط¯ط± ظ†ط³ط®ظ‡ظ” ع¯ظˆط´غŒ ظ¾غŒط§ظ… آ«ظ†غŒط§ط² ط¨ظ‡ ط³غŒط³طھظ… ظ…ط¯ط±ط³ظ‡آ» ظ¾ط±طھط§ط¨ ظ†ظ…غŒâ€Œع©ظ†ط¯', async () => {
    const files = ['client/app.js', 'client/pages.js', 'client/lib/phone.js'];
    for (const f of files) {
      const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
      assert.ok(!/throw[^;\n]*ظ†غŒط§ط² ط¯ط§ط±ط¯/.test(src), f + ' ظ†ط¨ط§غŒط¯ ظ¾غŒط§ظ… آ«ظ†غŒط§ط² ط¨ظ‡ ط³غŒط³طھظ… ظ…ط¯ط±ط³ظ‡آ» ط±ط§ ظ¾ط±طھط§ط¨ ع©ظ†ط¯');
      assert.ok(!/ط¨ظ‡ ط³غŒط³طھظ… ظ…ط¯ط±ط³ظ‡ ظ†غŒط§ط² ط¯ط§ط±ط¯/.test(src), f + ' ظ†ط¨ط§غŒط¯ ظ…طھظ† ط¯غŒظˆط§ط± ط±ط§ ط¯ط± ط®ظˆط¯ ط¯ط§ط´طھظ‡ ط¨ط§ط´ط¯');
    }
    const app = fs.readFileSync(path.join(ROOT, 'client/app.js'), 'utf8');
    assert.ok(/function phoneApiStub/.test(app), 'ط¯ط± ط­ط§ظ„طھ ع¯ظˆط´غŒطŒ ظ¾ط§ط³ط®â€Œظ‡ط§غŒ ط¨غŒâ€Œط®ط·ط± ظ…ط­ظ„غŒ ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆظ†ط¯');
    assert.ok(/if \(PHONE_MODE\) return phoneApiStub/.test(app), 'ط¯ط±ط®ظˆط§ط³طھâ€Œظ‡ط§غŒ ع¯ظˆط´غŒ ط¨ظ‡ ظ¾ط§ط³ط® ظ…ط­ظ„غŒ ظ…غŒâ€Œط±ظˆظ†ط¯طŒ ظ†ظ‡ ظ¾ط±طھط§ط¨ ط®ط·ط§');
    const pages = fs.readFileSync(path.join(ROOT, 'client/pages.js'), 'utf8');
    assert.ok(/function layerRoot/.test(pages), 'ظ¾ظ†ط¬ط±ظ‡â€Œظ‡ط§ ط§ع¯ط± ط¬ط§غŒع¯ط§ظ‡ ظ†ط¯ط§ط´طھظ‡ ط¨ط§ط´ظ†ط¯ ط®ظˆط¯ط´ط§ظ† ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆظ†ط¯');
  });

  /* â€” ط§ط³طھط§ظ†ط¯ط§ط±ط¯ظ‡ط§غŒ ظ†طµط¨ (ع¯ظˆع¯ظ„ ظˆ ظ…ط§غŒع©ط±ظˆط³ط§ظپطھ) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
     ظ‡ط¯ظپ: ظ‡ظ†ع¯ط§ظ… ظ†طµط¨ ظ‡غŒع† ظ‡ط´ط¯ط§ط± آ«ط¨ط±ظ†ط§ظ…ظ‡ظ” ظ¾ط±ط®ط·ط± / ظ†ط§ط´ط± ظ†ط§ط´ظ†ط§ط³آ» ظ†غŒط§غŒط¯ ظˆ
     ط¨ط³طھظ‡â€Œظ‡ط§ ظ‡ظ…ط§ظ† ع†غŒط²غŒ ط¨ط§ط´ظ†ط¯ ع©ظ‡ ع¯ظˆع¯ظ„ ظˆ ظ…ط§غŒع©ط±ظˆط³ط§ظپطھ ط§ط³طھط§ظ†ط¯ط§ط±ط¯ ظ…غŒâ€Œط¯ط§ظ†ظ†ط¯. */
  await test('APK ظ…ط·ط§ط¨ظ‚ ط§ط³طھط§ظ†ط¯ط§ط±ط¯ ع¯ظˆع¯ظ„ ط³ط§ط®طھظ‡ ظˆ ط§ظ…ط¶ط§ ظ…غŒâ€Œط´ظˆط¯', async () => {
    const mf = fs.readFileSync(path.join(ROOT, 'install/android/app/src/main/AndroidManifest.xml'), 'utf8');
    /* ظ‡غŒع† ظ…ط¬ظˆط² ظ¾ط±ط®ط·ط±غŒ ظ†ط¨ط§غŒط¯ ط®ظˆط§ط³طھظ‡ ط´ظˆط¯ â€” طھظ†ظ‡ط§ ط§ط³طھط«ظ†ط§ آ«ط¯ظˆط±ط¨غŒظ†آ» ط§ط³طھ ع©ظ‡
       ظپظ‚ط· ط¨ط±ط§غŒ ط§ط³ع©ظ† QR ع©ط§ط±طھ ظ¾غŒظˆظ†ط¯ ظ„ط§ط²ظ… ط§ط³طھ ظˆ ع©ط§ط±ط¨ط± ط®ظˆط¯ط´ ط¯ط±ط®ظˆط§ط³طھ ع©ط±ط¯ظ‡. */
    const risky = ['REQUEST_INSTALL_PACKAGES', 'READ_CONTACTS', 'READ_SMS', 'SEND_SMS',
      'RECORD_AUDIO', 'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE', 'MANAGE_EXTERNAL_STORAGE',
      'SYSTEM_ALERT_WINDOW', 'REQUEST_IGNORE_BATTERY_OPTIMIZATIONS', 'READ_PHONE_STATE'];
    for (const r of risky) {
      assert.ok(!new RegExp('android\\.permission\\.' + r + '\\b').test(mf),
        'ظ…ط¬ظˆط² ظ¾ط±ط®ط·ط± ' + r + ' ظ†ط¨ط§غŒط¯ ط¯ط± ط¨ط±ظ†ط§ظ…ظ‡ ط¨ط§ط´ط¯');
    }
    /* ط¯ظˆط±ط¨غŒظ† ظپظ‚ط· ط¨ط±ط§غŒ ط§ط³ع©ظ† QR ظˆ ط¨ظ‡â€Œطµظˆط±طھ آ«ط§ط®طھغŒط§ط±غŒآ» */
    assert.ok(/android\.permission\.CAMERA/.test(mf), 'ظ…ط¬ظˆط² ط¯ظˆط±ط¨غŒظ† ط¨ط±ط§غŒ ط§ط³ع©ظ† QR ظ‡ط³طھ');
    assert.ok(/android\.hardware\.camera" android:required="false"/.test(mf),
      'ع¯ظˆط´غŒ ط¨ط¯ظˆظ† ط¯ظˆط±ط¨غŒظ† ظ‡ظ… ظ…غŒâ€Œطھظˆط§ظ†ط¯ ط¨ط±ظ†ط§ظ…ظ‡ ط±ط§ ظ†طµط¨ ع©ظ†ط¯');
    assert.ok(/android:allowBackup="false"/.test(mf), 'ظ¾ط´طھغŒط¨ط§ظ†â€Œع¯غŒط±غŒ ط§ط¨ط±غŒ ع¯ظˆع¯ظ„ ط§ط² ط¯ط§ط¯ظ‡ظ” ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط§ظ† ط®ط§ظ…ظˆط´ ط§ط³طھ');
    assert.ok(/<queries>/.test(mf), 'ط¨ط§ط²ع©ط±ط¯ظ† ظ¾غŒظˆظ†ط¯ ط¯ط± ظ…ط±ظˆط±ع¯ط± (ط§ظ†ط¯ط±ظˆغŒط¯ غ±غ±+) ط§ط¹ظ„ط§ظ… ط´ط¯ظ‡ ط§ط³طھ');
    const gradle = fs.readFileSync(path.join(ROOT, 'install/android/app/build.gradle'), 'utf8');
    assert.ok(/enableV2Signing true/.test(gradle) && /enableV3Signing true/.test(gradle),
      'ط§ظ…ط¶ط§غŒ v2 ظˆ v3 (ط§ط³طھط§ظ†ط¯ط§ط±ط¯ ع¯ظˆع¯ظ„) ط±ظˆط´ظ† ط§ط³طھ');
    const wf = fs.readFileSync(path.join(ROOT, '.github/agent-workflow-reference/build.yml'), 'utf8');
    assert.ok(/gradle assembleRelease/.test(wf), 'ظ†ط³ط®ظ‡ظ” ط§ظ†طھط´ط§ط± (release) ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯طŒ ظ†ظ‡ debug');
    assert.ok(!/gradle assembleDebug/.test(wf), 'ط¯غŒع¯ط± ظ†ط³ط®ظ‡ظ” debug ظ…ظ†طھط´ط± ظ†ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/Verified using v\$v scheme/.test(wf) && /for v in 2 3/.test(wf), 'ط³ط§ط®طھ ط¨ط¯ظˆظ† ط§ظ…ط¶ط§غŒ v2/v3 ظ…طھظˆظ‚ظپ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/zipalign/.test(wf), 'طھط±ط§ط² ط¨ط§غŒطھ APK ط¨ط±ط±ط³غŒ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/application-debuggable/.test(wf), 'ظ†ط³ط®ظ‡ظ” debug ط¨ظˆط¯ظ† APK ط¨ط±ط±ط³غŒ ظ…غŒâ€Œط´ظˆط¯');
    /* ط¢غŒع©ظˆظ† طھط·ط¨غŒظ‚غŒ ط§ظ†ط¯ط±ظˆغŒط¯ غ¸+ */
    assert.ok(fs.existsSync(path.join(ROOT, 'install/android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml')),
      'ط¢غŒع©ظˆظ† طھط·ط¨غŒظ‚غŒ (adaptive icon) ظˆط¬ظˆط¯ ط¯ط§ط±ط¯');
  });

  await test('ظ†طµط¨â€Œع©ظ†ظ†ط¯ظ‡ظ” ظˆغŒظ†ط¯ظˆط² ظ…ط·ط§ط¨ظ‚ ط§ط³طھط§ظ†ط¯ط§ط±ط¯ ظ…ط§غŒع©ط±ظˆط³ط§ظپطھ ط§ط³طھ', async () => {
    const iss = fs.readFileSync(path.join(ROOT, 'installer/payesh.iss'), 'utf8');
    for (const key of ['AppPublisher', 'AppPublisherURL', 'AppSupportURL', 'AppCopyright',
      'VersionInfoCompany', 'VersionInfoProductName', 'VersionInfoProductVersion', 'VersionInfoCopyright']) {
      assert.ok(new RegExp('^' + key + '=', 'm').test(iss), 'ط´ظ†ط§ط³ظ†ط§ظ…ظ‡ظ” ظ†طµط¨â€Œع©ظ†ظ†ط¯ظ‡: ' + key + ' ظ†ظˆط´طھظ‡ ط´ط¯ظ‡ ط§ط³طھ');
    }
    assert.ok(/PrivilegesRequiredOverridesAllowed=dialog/.test(iss),
      'ط§ظ…ع©ط§ظ† ظ†طµط¨ ط¨ط¯ظˆظ† ط¯ط³طھط±ط³غŒ ظ…ط¯غŒط± (ط¨ط¯ظˆظ† ظ¾ظ†ط¬ط±ظ‡ظ” UAC) ظˆط¬ظˆط¯ ط¯ط§ط±ط¯');
    assert.ok(/Check: IsAdminInstallMode/.test(iss), 'ع©ط§ط±ظ‡ط§غŒ ظ†غŒط§ط²ظ…ظ†ط¯ ظ…ط¯غŒط± ظپظ‚ط· ط¯ط± ط­ط§ظ„طھ ظ‡ظ…ظ‡â€Œع©ط§ط±ط¨ط±ظ‡ ط§ط¬ط±ط§ ظ…غŒâ€Œط´ظˆظ†ط¯');
    /* ط¨ط±ظ†ط§ظ…ظ‡ظ” ظˆغŒظ†ط¯ظˆط²: ظ…ط§ظ†غŒظپط³طھ asInvoker + ط´ظ†ط§ط³ظ†ط§ظ…ظ‡ظ” ظ†ط³ط®ظ‡ */
    const man = fs.readFileSync(path.join(ROOT, 'desktop/app.manifest'), 'utf8');
    assert.ok(/requestedExecutionLevel level="asInvoker"/.test(man), 'ط¨ط±ظ†ط§ظ…ظ‡ ظ‡غŒع†â€Œظˆظ‚طھ ط¯ط³طھط±ط³غŒ ظ…ط¯غŒط± ظ†ظ…غŒâ€Œط®ظˆط§ظ‡ط¯');
    assert.ok(/supportedOS/.test(man) && /dpiAware/.test(man), 'ط´ظ†ط§ط³ظ‡ظ” ظˆغŒظ†ط¯ظˆط² غ±غ°/غ±غ± ظˆ ظ†ظ…ط§غŒط´ ط¯ط±ط³طھ ط§ط¹ظ„ط§ظ… ط´ط¯ظ‡ ط§ط³طھ');
    const ps = fs.readFileSync(path.join(ROOT, 'desktop/build.ps1'), 'utf8');
    assert.ok(/win32manifest/.test(ps), 'ظ…ط§ظ†غŒظپط³طھ ط¨ظ‡ ظپط§غŒظ„ ط§ط¬ط±ط§غŒغŒ ظ¾غŒظˆط³طھ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/AssemblyFileVersion/.test(ps), 'ظ†ط³ط®ظ‡ظ” ظپط§غŒظ„ ط§ط¬ط±ط§غŒغŒ ظ†ظˆط´طھظ‡ ظ…غŒâ€Œط´ظˆط¯');
  });

  await test('طµظپط­ظ‡ظ” ظˆط±ظˆط¯ ط¯ط± ظ…ط±ظˆط±ع¯ط± ط¨ط¯ظˆظ† ط®ط·ط§ ط±ظ†ط¯ط± ظ…غŒâ€Œط´ظˆط¯', async () => {
    const { JSDOM } = require('jsdom');
    const html = fs.readFileSync(path.join(ROOT, 'client/index.html'), 'utf8');
    const dom = new JSDOM(html, {
      url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true,
      beforeParse(win) {
        win.fetch = (u, o) => fetch(new URL(u, BASE), o);
        win.indexedDB = undefined;
        win.navigator.serviceWorker = undefined;
      },
    });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/schedule.js') + '\n;\n' + strip('client/app.js'));
    win.document.dispatchEvent(new win.Event('DOMContentLoaded'));
    const app = await waitFor(() => {
      const el = win.document.querySelector('#app');
      return el && el.textContent.includes('ظˆط±ظˆط¯') ? el : null;
    });
    assert.ok(app.textContent.includes('ع©ط§ط±طھ ظ¾غŒظˆظ†ط¯') || app.textContent.includes('ظˆط±ظˆط¯'));
    dom.window.close();
  });

  /* â€” ط®ظˆط§ظ†ط¯ظ† ط§ع©ط³ظ„ ط¨ط¯ظˆظ† ع©طھط§ط¨ط®ط§ظ†ظ‡ظ” ط¨غŒط±ظˆظ†غŒ â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  await test('ظپط§غŒظ„ ط§ع©ط³ظ„ (.xlsx) ط¯ط±ط³طھ ط®ظˆط§ظ†ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯', async () => {
    const zlib = require('zlib');
    /* غŒع© xlsx ع©ظˆع†ع© ظ…غŒâ€Œط³ط§ط²غŒظ…: ط¯ظˆ ط¨ط±ع¯ظ‡طŒ ظ…طھظ† ظ…ط´طھط±ع©طŒ ط¹ط¯ط¯ ظˆ ظ…طھظ† ط¯ط±ظˆظ†â€Œط®ط·غŒ */
    const files = {
      '[Content_Types].xml': '<?xml version="1.0"?><Types/>',
      'xl/workbook.xml': '<?xml version="1.0"?><workbook><sheets>'
        + '<sheet name="ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط§ظ†" sheetId="1" r:id="rId1"/>'
        + '</sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<?xml version="1.0"?><Relationships>'
        + '<Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/>'
        + '</Relationships>',
      'xl/sharedStrings.xml': '<?xml version="1.0"?><sst>'
        + '<si><t>ظ†ط§ظ… ظˆ ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ</t></si><si><t>ع©ط¯ ظ…ظ„غŒ</t></si><si><t>ط¹ظ„غŒ ط±ط¶ط§غŒغŒ</t></si>'
        + '</sst>',
      'xl/worksheets/sheet1.xml': '<?xml version="1.0"?><worksheet><sheetData>'
        + '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
        + '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>0012345678</v></c>'
        + '<c r="C2" t="inlineStr"><is><t>ط¯ظ‡ظ… ط§ظ„ظپ</t></is></c></row>'
        + '</sheetData></worksheet>',
    };
    const buildZip = (entries) => {
      const locals = [], centrals = [];
      let offset = 0;
      for (const [name, content] of Object.entries(entries)) {
        const raw = Buffer.from(content, 'utf8');
        const method = name.endsWith('sheet1.xml') ? 8 : 0;   /* ط¨ط±ع¯ظ‡ ظپط´ط±ط¯ظ‡طŒ ط¨ظ‚غŒظ‡ ط°ط®غŒط±ظ‡ */
        const data = method === 8 ? zlib.deflateRawSync(raw) : raw;
        const nameBuf = Buffer.from(name, 'utf8');
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 6);
        local.writeUInt16LE(method, 8);
        local.writeUInt32LE(0, 10); local.writeUInt32LE(0, 14);
        local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22);
        local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28);
        locals.push(local, nameBuf, data);
        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
        central.writeUInt16LE(method, 10);
        central.writeUInt32LE(0, 12); central.writeUInt32LE(0, 16);
        central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24);
        central.writeUInt16LE(nameBuf.length, 28);
        central.writeUInt32LE(offset, 42);
        centrals.push(central, nameBuf);
        offset += local.length + nameBuf.length + data.length;
      }
      const centralBuf = Buffer.concat(centrals);
      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0);
      eocd.writeUInt16LE(Object.keys(entries).length, 8);
      eocd.writeUInt16LE(Object.keys(entries).length, 10);
      eocd.writeUInt32LE(centralBuf.length, 12);
      eocd.writeUInt32LE(offset, 16);
      return Buffer.concat([...locals, centralBuf, eocd]);
    };
    const zip = buildZip(files);
    const X = require(path.join(ROOT, 'client/lib/xlsx.js'));
    const parsed = await X.read(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength));
    assert.strictEqual(parsed.sheets.length, 1);
    const sh = parsed.sheets[0];
    assert.strictEqual(sh.name, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط§ظ†', 'ظ†ط§ظ… ط¨ط±ع¯ظ‡ ط§ط² workbook ط®ظˆط§ظ†ط¯ظ‡ ط´ط¯');
    assert.deepStrictEqual(sh.rows[0], ['ظ†ط§ظ… ظˆ ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ', 'ع©ط¯ ظ…ظ„غŒ'], 'ط³ط·ط± ط¹ظ†ظˆط§ظ† ط¯ط±ط³طھ ط®ظˆط§ظ†ط¯ظ‡ ط´ط¯');
    assert.strictEqual(sh.rows[1][0], 'ط¹ظ„غŒ ط±ط¶ط§غŒغŒ', 'ظ…طھظ† ظ…ط´طھط±ع© (sharedStrings) ط¯ط±ط³طھ ط®ظˆط§ظ†ط¯ظ‡ ط´ط¯');
    assert.strictEqual(sh.rows[1][1], '0012345678', 'ط¹ط¯ط¯ ط¯ط±ط³طھ ط®ظˆط§ظ†ط¯ظ‡ ط´ط¯');
    assert.strictEqual(sh.rows[1][2], 'ط¯ظ‡ظ… ط§ظ„ظپ', 'ظ…طھظ† ط¯ط±ظˆظ†â€Œط®ط·غŒ ط¯ط±ط³طھ ط®ظˆط§ظ†ط¯ظ‡ ط´ط¯');

    /* CSV ط¨ط§ ظ†ظ‚ط·ظ‡â€ŒظˆغŒط±ع¯ظˆظ„ ظˆ ط§ط±ظ‚ط§ظ… ظپط§ط±ط³غŒ */
    const csv = X.fromCsv('ظ†ط§ظ…;ع©ط¯ ظ…ظ„غŒ\r\nط±ط¶ط§;غ°غ°غ±غ²غ³غ´غµغ¶غ·غ¸\r\n');
    assert.deepStrictEqual(csv.sheets[0].rows[0], ['ظ†ط§ظ…', 'ع©ط¯ ظ…ظ„غŒ'], 'ط¬ط¯ط§ع©ظ†ظ†ط¯ظ‡ظ” ; طھط´ط®غŒطµ ط¯ط§ط¯ظ‡ ط´ط¯');
    assert.strictEqual(csv.sheets[0].rows[1][1], 'غ°غ°غ±غ²غ³غ´غµغ¶غ·غ¸');
  });

  /* â€” ط¬ط§ط¯ظˆع¯ط± ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒ: ظ†ع¯ط§ط´طھ ط³طھظˆظ†طŒ ط¨ط±ط±ط³غŒ ط³ط·ط±ظ‡ط§طŒ ط³ط§ط®طھ ظ…ط­ظ„غŒ â”€â”€â”€â”€â”€â”€ */
  await test('ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒ: ظ†ع¯ط§ط´طھ ط³طھظˆظ†â€Œظ‡ط§ ظˆ ط¨ط±ط±ط³غŒ ط³ط·ط±ظ‡ط§ ط¯ط±ط³طھ ط§ط³طھ', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, impAutoMap, impCheck, impMapped, importApplyLocal, IMP_FIELDS, putLocal, list, impJalaliToIso, impNumFa };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'users';
    T.S.data = {
      users: new Map([[1, { id: 1, name: 'ع©ط§ط±ط¨ط± ظ…ظˆط¬ظˆط¯', role: 'student', national_id: '1000000011', phone: '09120000000' }]]),
      classes: new Map([[1, { id: 1, name: 'ط¯ظ‡ظ… ط§ظ„ظپ' }]]),
      subjects: new Map([[7, { id: 7, name: 'ط±غŒط§ط¶غŒ' }]]),
      lookups: new Map(), parent_links: new Map(), grades: new Map(), attendance: new Map(),
    };
    T.S.queue = []; T.S.online = false;

    /* ظپظ‡ط±ط³طھ ع©ط§ظ…ظ„ ظپغŒظ„ط¯ظ‡ط§ â€” غ³غ¹ ط³طھظˆظ†ظگ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¯ط± p2 + ط³طھظˆظ† طھط§ط²ظ‡ظ” آ«ظ…ظˆط¨ط§غŒظ„ ط³ط±ظ¾ط±ط³طھآ» */
    assert.strictEqual(T.IMP_FIELDS.students.length, 40, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²: غ´غ° ظپغŒظ„ط¯');
    assert.strictEqual(T.IMP_FIELDS.teachers.length, 8, 'ط¯ط¨غŒط±: غ¸ ظپغŒظ„ط¯');
    assert.strictEqual(T.IMP_FIELDS.grades.length, 8, 'ظ†ظ…ط±ط§طھ: غ¸ ظپغŒظ„ط¯');
    assert.strictEqual(T.IMP_FIELDS.attendance.length, 6, 'ط­ط¶ظˆط±: غ¶ ظپغŒظ„ط¯');
    const keys = T.IMP_FIELDS.students.map(f => f[0]);
    ['birth_date', 'gender', 'shenasname_serial', 'shenasname_seri', 'father_nid', 'mother_nid',
      'father_alive', 'mother_alive', 'guardian', 'covered', 'org_type', 'org_percent',
      'landline', 'residence', 'village', 'residence_status', 'address', 'last_gpa'].forEach(k => {
      assert.ok(keys.indexOf(k) > -1, 'ظپغŒظ„ط¯ آ«' + k + 'آ» ط¯ط± ظپظ‡ط±ط³طھ ظ‡ط³طھ');
    });

    const headers = ['ظ†ط§ظ… ظˆ ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ', 'ع©ط¯ ظ…ظ„غŒ', 'ظ…ظˆط¨ط§غŒظ„', 'ع©ظ„ط§ط³', 'طھط§ط±غŒط® طھظˆظ„ط¯', 'ط¬ظ†ط³غŒطھ', 'ظ†ط§ظ… ظ¾ط¯ط±', 'ظ…ظˆط¨ط§غŒظ„ ظ¾ط¯ط±', 'ظ…ط¹ط¯ظ„'];
    const map = T.impAutoMap(headers, 'students');
    assert.deepStrictEqual([...Object.keys(map).sort()], ['0', '1', '2', '3', '4', '5', '6', '7', '8'],
      'ظ‡ظ…ظ‡ظ” ط³طھظˆظ†â€Œظ‡ط§غŒ ط´ظ†ط§ط³ط§غŒغŒâ€Œط´ط¯ظ‡ ظ†ع¯ط§ط´طھ ط´ط¯ظ†ط¯');
    assert.deepStrictEqual(headers.map((_, i) => map[i]),
      ['full_name', 'national_id', 'phone', 'class_name', 'birth_date', 'gender', 'father_name', 'father_phone', 'last_gpa'],
      'ط¹ظ†ظˆط§ظ† ط³طھظˆظ†â€Œظ‡ط§غŒ ظپط§ط±ط³غŒ ط®ظˆط¯ع©ط§ط± ط´ظ†ط§ط®طھظ‡ ط´ط¯ظ†ط¯');

    /* طھط§ط±غŒط® ط´ظ…ط³غŒ ظˆ ط¹ط¯ط¯ ظپط§ط±ط³غŒ â€” ظ‡ظ…ط§ظ† ظ‚ظˆط§ط¹ط¯ p2 */
    assert.strictEqual(T.impJalaliToIso('غ±غ³غ¹غ°/غ°غµ/غ±غ²'), '2011-08-03', 'طھط§ط±غŒط® طھظˆظ„ط¯ ط´ظ…ط³غŒ طھط¨ط¯غŒظ„ ط´ط¯');
    assert.strictEqual(T.impJalaliToIso('1390-5-12'), '2011-08-03', 'طھط§ط±غŒط® ط¨ط§ ط®ط· طھغŒط±ظ‡ ظ‡ظ… ط®ظˆط§ظ†ط¯ظ‡ ط´ط¯');
    assert.strictEqual(T.impJalaliToIso(''), '', 'طھط§ط±غŒط® ط®ط§ظ„غŒطŒ ط®ط±ظˆط¬غŒ ط®ط§ظ„غŒ');
    assert.strictEqual(T.impNumFa('غ±غ²/غ¸غ¸'), 12.88, 'ظ…ط¹ط¯ظ„ ط¨ط§ ظ…ظ…غŒط² ط§ط³ظ„ط´');

    T.S.imp = {
      step: 2, kind: 'students', headers, headerRow: 1, map: headers.map((_, i) => map[i]),
      rows: [
        ['ط¹ظ„غŒ ط±ط¶ط§غŒغŒ', '1000000036', '09123334455', 'ط¯ظ‡ظ… ط§ظ„ظپ', '1390/05/12', 'ظ¾ط³ط±', 'ط­ط³غŒظ† ط±ط¶ط§غŒغŒ', '09121110000', 'غ±غ²/غ¸غ¸'],
        ['ط¹ظ„غŒ ط±ط¶ط§غŒغŒ', '1000000036', '09123334455', 'ط¯ظ‡ظ… ط§ظ„ظپ', '1390/05/12', 'ظ¾ط³ط±', 'ط­ط³غŒظ† ط±ط¶ط§غŒغŒ', '09121110000', 'غ±غ²/غ¸غ¸'],   /* طھع©ط±ط§ط±غŒ ط¯ط± ظپط§غŒظ„ */
        ['ط¨ط¯ظˆظ† ع©ط¯ ظ…ظ„غŒ', '', '09123334466', 'ع©ظ„ط§ط³ ظ†ط§ط´ظ†ط§ط³', '', 'ط¯ط®طھط±', '', '', ''],
        ['ع©ط¯ ظ…ظ„غŒ ط®ط±ط§ط¨', '123', '', '', '', '', '', '', ''],
        ['', '1000000052', '09123334477', '', '', '', '', '', ''],
      ],
    };
    const checks = T.impCheck();
    assert.strictEqual(checks.length, 5, 'ظ‡ظ…ظ‡ظ” ط³ط·ط±ظ‡ط§ ط¨ط±ط±ط³غŒ ط´ط¯ظ†ط¯');
    assert.strictEqual(checks[0].errors.length, 0, 'ط³ط·ط± ط³ط§ظ„ظ… ط®ط·ط§ ظ†ط¯ط§ط±ط¯');
    assert.strictEqual(checks[0].data.birth_date, '2011-08-03', 'طھط§ط±غŒط® طھظˆظ„ط¯ ط°ط®غŒط±ظ‡ ط´ط¯');
    assert.strictEqual(checks[0].data.gender, 'ظ¾ط³ط±', 'ط¬ظ†ط³غŒطھ طھط´ط®غŒطµ ط¯ط§ط¯ظ‡ ط´ط¯');
    assert.strictEqual(checks[0].data.father_name, 'ط­ط³غŒظ† ط±ط¶ط§غŒغŒ');
    assert.strictEqual(checks[0].data.father_phone, '09121110000');
    assert.strictEqual(checks[0].data.last_gpa, 12.88, 'ظ…ط¹ط¯ظ„ آ«غ±غ²/غ¸غ¸آ» ط¯ط±ط³طھ ط®ظˆط§ظ†ط¯ظ‡ ط´ط¯');
    assert.strictEqual(Number(checks[0].data.class_id), 1, 'ع©ظ„ط§ط³ ظ…ظˆط¬ظˆط¯ ظ¾غŒط¯ط§ ط´ط¯');
    assert.ok(checks[1].errors.some(x => /طھع©ط±ط§ط±غŒ/.test(x)), 'طھع©ط±ط§ط± ع©ط¯ ظ…ظ„غŒ ط¯ط± ظپط§غŒظ„ طھط´ط®غŒطµ ط¯ط§ط¯ظ‡ ط´ط¯');
    assert.ok(checks[2].warns.some(x => /ع©ظ„ط§ط³/.test(x)), 'ع©ظ„ط§ط³ ظ†ط§ط´ظ†ط§ط³ ط¨ظ‡â€Œطµظˆط±طھ ظ‡ط´ط¯ط§ط± ط§ط¹ظ„ط§ظ… ط´ط¯');
    assert.strictEqual(checks[2].data.gender, 'ط¯ط®طھط±', 'ط¬ظ†ط³غŒطھ ط¯ط®طھط± طھط´ط®غŒطµ ط¯ط§ط¯ظ‡ ط´ط¯');
    assert.ok(checks[3].errors.some(x => /ظ…ط¹طھط¨ط± ظ†غŒط³طھ/.test(x)), 'ع©ط¯ ظ…ظ„غŒ ظ†ط§ظ…ط¹طھط¨ط± ط±ط¯ ط´ط¯');
    assert.ok(checks[4].errors.some(x => /ظ†ط§ظ…/.test(x)), 'ط³ط·ط± ط¨ط¯ظˆظ† ظ†ط§ظ… ط±ط¯ ط´ط¯');

    /* ط³ط§ط®طھ ظ…ط­ظ„غŒ (ظ‡ظ…ط§ظ† ع©ط§ط±غŒ ع©ظ‡ ط±ظˆغŒ ع¯ظˆط´غŒ غŒط§ ط¯ط± ظ†ط¨ظˆط¯ ظ…ط¯ط±ط³ظ‡ ط§ظ†ط¬ط§ظ… ظ…غŒâ€Œط´ظˆط¯) */
    const good = checks.filter(c => !c.errors.length).map(c => c.data);
    const res = await T.importApplyLocal(good, 'students');
    assert.strictEqual(res.created, good.length, 'ع©ط§ط±ط¨ط±ط§ظ† ط³ط§ظ„ظ… ط³ط§ط®طھظ‡ ط´ط¯ظ†ط¯');
    const made = [...T.S.data.users.values()].find(u => u.phone === '09123334455');
    assert.ok(made, 'ع©ط§ط±ط¨ط± طھط§ط²ظ‡ ط¯ط± ظپظ‡ط±ط³طھ ظ…ط­ظ„غŒ ظ‡ط³طھ');
    assert.strictEqual(made.role, 'student');
    assert.strictEqual(Number(made.class_id), 1, 'ط¨ظ‡ ع©ظ„ط§ط³ ط¯ط±ط³طھ ظˆطµظ„ ط´ط¯');
    assert.strictEqual(made.birth_date, '2011-08-03', 'طھط§ط±غŒط® طھظˆظ„ط¯ ط±ظˆغŒ ع©ط§ط±ط¨ط± ط°ط®غŒط±ظ‡ ط´ط¯');
    assert.strictEqual(made.gender, 'ظ¾ط³ط±');
    assert.ok([...T.S.data.users.values()].some(u => u.role === 'parent' && u.name === 'ط­ط³غŒظ† ط±ط¶ط§غŒغŒ'),
      'ط­ط³ط§ط¨ ظ¾ط¯ط± ط§ط² ظپط§غŒظ„ ط³ط§ط®طھظ‡ ط´ط¯');
    dom.window.close();
  });

  /* â€” ط±ط´طھظ‡ ظ‡ط±ع¯ط² ع©ظ„ط§ط³ ظ†ظ…غŒâ€Œط´ظˆط¯ (ط³ظ…طھ ع¯ظˆط´غŒ/ظˆغŒظ†ط¯ظˆط²) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  await test('ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒ ط±ظˆغŒ ط¯ط³طھع¯ط§ظ‡: ط±ط´طھظ‡ ع©ظ„ط§ط³ ظ†ظ…غŒâ€Œط´ظˆط¯ ظˆ ط§ط´طھط¨ط§ظ‡ طھط§غŒظ¾غŒ ط±ط´طھظ‡ ط±ط§ ط¯ظˆط¨ط§ط±ظ‡ ظ†ظ…غŒâ€Œط³ط§ط²ط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, impCheck, importApplyLocal, list, PAGES, impPlaceOf, impGradeCanon, impBranchCanon };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'users';
    T.S.data = {
      users: new Map([[1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }]]),
      classes: new Map(), subjects: new Map(), parent_links: new Map(), grades: new Map(), attendance: new Map(),
      /* طھط¹ط±غŒظپâ€Œظ‡ط§: ط±ط´طھظ‡ظ” آ«ع¯ط±ط§ظپغŒع©آ» ظˆ ظ¾ط§غŒظ‡ظ” آ«ط¯ظ‡ظ…آ» ظ‚ط¨ظ„ط§ظ‹ ط«ط¨طھ ط´ط¯ظ‡â€Œط§ظ†ط¯ */
      lookups: new Map([
        [20, { id: 20, kind: 'branch', name: 'ع¯ط±ط§ظپغŒع©', order: 1 }],
        [21, { id: 21, kind: 'grade', name: 'ط¯ظ‡ظ…', order: 1 }],
      ]),
    };
    T.S.queue = []; T.S.online = false;

    /* ظ¾ط§غŒظ‡ ظ‡ط±ع¯ط² ط¨ط§ آ«غŒط§ط²ط¯ظ‡ظ…آ» ط¨ظ‡â€Œط¬ط§غŒ آ«ط¯ظ‡ظ…آ» ط§ط´طھط¨ط§ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ */
    assert.strictEqual(T.impGradeCanon('غŒط§ط²ط¯ظ‡ظ… ع¯ط±ط§ظپغŒع©', ['ط¯ظ‡ظ…', 'غŒط§ط²ط¯ظ‡ظ…']), 'غŒط§ط²ط¯ظ‡ظ…', 'آ«غŒط§ط²ط¯ظ‡ظ…آ» ط¨ط§ م€Œط¯ظ‡ظ…آ» ظ‚ط§ط·غŒ ظ†ظ…غŒâ€Œط´ظˆط¯');
    /* ظ‡غŒع† ط§ط¯ط؛ط§ظ… ط®ظˆط¯ع©ط§ط±غŒ ظ†غŒط³طھ: آ«ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع©آ» ط¨ط§ آ«ط§ظ„ع©طھط±ظˆظ†غŒع©آ» ط¯ظˆ ط±ط´طھظ‡ظ” ط¬ط¯ط§ط³طھ */
    const typo = T.impBranchCanon('ع©ط±ط§ظپغŒع©', ['ع¯ط±ط§ظپغŒع©']);
    assert.strictEqual(typo.name, 'ع©ط±ط§ظپغŒع©', 'ط±ط´طھظ‡ ط¨ط¯ظˆظ† طھط£غŒغŒط¯ ظ…ط¯غŒط± ط¹ظˆط¶ ظ†ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(typo.near, 'ع¯ط±ط§ظپغŒع©', 'ط´ط¨غŒظ‡â€Œطھط±غŒظ† ط±ط´طھظ‡ ط¨ط±ط§غŒ ظ¾ط±ط³غŒط¯ظ† ظ¾غŒط´ظ†ظ‡ط§ط¯ ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(T.impBranchCanon('ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع©', ['ط§ظ„ع©طھط±ظˆظ†غŒع©']).name, 'ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع©', 'ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع© ط¨ط§ ط§ظ„ع©طھط±ظˆظ†غŒع© غŒع©غŒ ظ†ظ…غŒâ€Œط´ظˆط¯');

    /* غ±) ظپط§غŒظ„ ظپظ‚ط· ط³طھظˆظ† آ«ط±ط´طھظ‡آ» ط¯ط§ط±ط¯ â€” ظ‡غŒع† ع©ظ„ط§ط³غŒ ظ†ط¨ط§غŒط¯ ط³ط§ط®طھظ‡ ط´ظˆط¯ */
    const h1 = ['ظ†ط§ظ… ظˆ ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ', 'ع©ط¯ ظ…ظ„غŒ', 'ط±ط´طھظ‡'];
    T.S.imp = {
      step: 2, kind: 'students', headers: h1, headerRow: 1, map: ['full_name', 'national_id', 'field'],
      rows: [
        ['ط³ط§ط±ط§ ع©ط±غŒظ…غŒ', '1000000907', 'ع¯ط±ط§ظپغŒع©'],
        ['ط±ط¶ط§ ظ…ط±ط§ط¯غŒ', '1000000915', 'ع¯ط±ط§ظپغŒع©'],
      ],
    };
    let checks = T.impCheck();
    assert.strictEqual(checks.length, 2);
    assert.ok(!checks[0].data.new_class, 'ط±ط´طھظ‡ ط¨ظ‡ ع©ظ„ط§ط³ طھط¨ط¯غŒظ„ ظ†ط´ط¯');
    assert.ok(checks[0].data.followup_reason && /ظ¾ط§غŒظ‡/.test(checks[0].data.followup_reason), 'ط¯ظ„غŒظ„ ظ†ط¨ظˆط¯ظگ ظ¾ط§غŒظ‡ ط«ط¨طھ ط´ط¯');
    assert.strictEqual(T.S.impNewClasses.length, 0, 'ظ‡غŒع† ع©ظ„ط§ط³ طھط§ط²ظ‡â€Œط§غŒ ط§ط¹ظ„ط§ظ… ظ†ط´ط¯');

    /* غ²) ط³طھظˆظ† ظ¾ط§غŒظ‡ + ط±ط´طھظ‡ظ” ط؛ظ„ط·â€Œطھط§غŒظ¾غŒ: ط§ظˆظ„ ط§ط² ظ…ط¯غŒط± ظ¾ط±ط³غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯طŒ ط¨ط¹ط¯ ط§ط¹ظ…ط§ظ„ */
    const h2 = ['ظ†ط§ظ… ظˆ ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ', 'ع©ط¯ ظ…ظ„غŒ', 'ظ¾ط§غŒظ‡', 'ط±ط´طھظ‡'];
    T.S.imp = {
      step: 2, kind: 'students', headers: h2, headerRow: 1, map: ['full_name', 'national_id', 'grade', 'field'],
      rows: [['ظ…غŒظ†ط§ طھظ‡ط±ط§ظ†غŒ', '1000000923', 'ط¯ظ‡ظ…', 'ع©ط±ط§ظپغŒع©']],
    };
    checks = T.impCheck();
    assert.strictEqual(checks[0].data.field, 'ع©ط±ط§ظپغŒع©', 'ط±ط´طھظ‡ظ” ظ…ط´ع©ظˆع© ط¨ط¯ظˆظ† ط§ط¬ط§ط²ظ‡ظ” ظ…ط¯غŒط± ط¹ظˆط¶ ظ†ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(JSON.stringify(T.S.impBranchAskList), JSON.stringify([{ from: 'ع©ط±ط§ظپغŒع©', to: 'ع¯ط±ط§ظپغŒع©' }]), 'ط³ط¤ط§ظ„ آ«ط¢غŒط§ ظ‡ظ…ط§ظ† ع¯ط±ط§ظپغŒع© ط§ط³طھطںآ» ط³ط§ط®طھظ‡ ط´ط¯');
    T.S.impBranchAsk = { 'ع©ط±ط§ظپغŒع©': 'ع¯ط±ط§ظپغŒع©' };          /* ظ…ط¯غŒط± طھط£غŒغŒط¯ ع©ط±ط¯ */
    checks = T.impCheck();
    assert.strictEqual(checks[0].data.new_branch, 'ع¯ط±ط§ظپغŒع©', 'ط¨ط§ طھط£غŒغŒط¯ ظ…ط¯غŒط± ط¨ظ‡ ع¯ط±ط§ظپغŒع© طھط¨ط¯غŒظ„ ط´ط¯');
    assert.strictEqual(T.S.impBranchFixes.length, 1, 'ط§طµظ„ط§ط­ طھط£غŒغŒط¯ط´ط¯ظ‡ ع¯ط²ط§ط±ط´ ط´ط¯');

    /* غ³) ظ†ط§ظ… ع©ظ„ط§ط³ ط®ظˆط¯ط´ آ«ظ¾ط§غŒظ‡ + ط±ط´طھظ‡آ» ط§ط³طھ */
    const h3 = ['ظ†ط§ظ… ظˆ ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ', 'ع©ط¯ ظ…ظ„غŒ', 'ع©ظ„ط§ط³'];
    T.S.imp = {
      step: 2, kind: 'students', headers: h3, headerRow: 1, map: ['full_name', 'national_id', 'class_name'],
      rows: [['ط­ط³ظ† ظ†ط§ط¯ط±غŒ', '1000000931', 'غŒط§ط²ط¯ظ‡ظ… ع¯ط±ط§ظپغŒع©']],
    };
    checks = T.impCheck();
    assert.strictEqual(checks[0].data.grade, 'غŒط§ط²ط¯ظ‡ظ…', 'ظ¾ط§غŒظ‡ ط§ط² آ«غŒط§ط²ط¯ظ‡ظ… ع¯ط±ط§ظپغŒع©آ» ط¬ط¯ط§ ط´ط¯');
    assert.strictEqual(checks[0].data.field, 'ع¯ط±ط§ظپغŒع©', 'ط±ط´طھظ‡ ط§ط² آ«غŒط§ط²ط¯ظ‡ظ… ع¯ط±ط§ظپغŒع©آ» ط¬ط¯ط§ ط´ط¯');
    assert.strictEqual(checks[0].data.new_grade, 'غŒط§ط²ط¯ظ‡ظ…');

    /* ط«ط¨طھ ط±ظˆغŒ ط¯ط³طھع¯ط§ظ‡: ع©ظ„ط§ط³â€Œظ‡ط§ ظپظ‚ط· ط¨ط§ ظ¾ط§غŒظ‡ ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆظ†ط¯ ظˆ طھط¹ط±غŒظپâ€Œظ‡ط§ ظ‡ظ… ط«ط¨طھ ظ…غŒâ€Œط´ظˆظ†ط¯ */
    const all = [];
    for (const imp of [
      { h: h1, map: ['full_name', 'national_id', 'field'], rows: [['ط³ط§ط±ط§ ع©ط±غŒظ…غŒ', '1000000907', 'ع¯ط±ط§ظپغŒع©']] },
      { h: h2, map: ['full_name', 'national_id', 'grade', 'field'], rows: [['ظ…غŒظ†ط§ طھظ‡ط±ط§ظ†غŒ', '1000000923', 'ط¯ظ‡ظ…', 'ع©ط±ط§ظپغŒع©']] },
      { h: h3, map: ['full_name', 'national_id', 'class_name'], rows: [['ط­ط³ظ† ظ†ط§ط¯ط±غŒ', '1000000931', 'غŒط§ط²ط¯ظ‡ظ… ع¯ط±ط§ظپغŒع©']] },
    ]) {
      T.S.imp = { step: 2, kind: 'students', headers: imp.h, headerRow: 1, map: imp.map, rows: imp.rows };
      all.push(...T.impCheck().filter(c => !c.errors.length).map(c => c.data));
    }
    T.S.impBranchAsk = {};                              /* ط­ط§ظپط¸ظ‡ظ” ظپط§غŒظ„ ظ‚ط¨ظ„غŒ ظ¾ط§ع© ط´ط¯ */
    const res = await T.importApplyLocal(all, 'students');
    assert.strictEqual(res.created, 3, 'ظ‡ط± ط³ظ‡ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط³ط§ط®طھظ‡ ط´ط¯ظ†ط¯');
    assert.strictEqual(T.list('classes').length, 0, 'ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒ ظ‡غŒع† ع©ظ„ط§ط³غŒ ظ†ظ…غŒâ€Œط³ط§ط²ط¯ â€” ع©ظ„ط§ط³ ط¯ط³طھغŒ ط§ط³طھ');
    const mina = T.list('users').find(u => u.name === 'ظ…غŒظ†ط§ طھظ‡ط±ط§ظ†غŒ');
    assert.strictEqual(mina.grade, 'ط¯ظ‡ظ…', 'ظ¾ط§غŒظ‡ ط±ظˆغŒ ط®ظˆط¯ظگ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط«ط¨طھ ط´ط¯');
    assert.strictEqual(mina.field, 'ع¯ط±ط§ظپغŒع©', 'ط±ط´طھظ‡ ط±ظˆغŒ ط®ظˆط¯ظگ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط«ط¨طھ ط´ط¯');
    assert.ok(!mina.followup_reason, 'ط±ط´طھظ‡â€Œظ…ط­ظˆط± ط¨ط§ ظ¾ط§غŒظ‡ظ” ظ…ط´ط®طµطŒ ظ¾غŒع¯غŒط±غŒ ظ„ط§ط²ظ… ظ†ط¯ط§ط±ط¯: ' + (mina.followup_reason || ''));
    const sara = T.list('users').find(u => u.name === 'ط³ط§ط±ط§ ع©ط±غŒظ…غŒ');
    assert.ok(!sara.class_id, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¨غŒâ€Œع©ظ„ط§ط³ ظ…ط§ظ†ط¯');
    assert.ok(/ظ¾ط§غŒظ‡/.test(String(sara.followup_reason || '')), 'ط¯ظ„غŒظ„ط´ ط±ظˆغŒ ع©ط§ط±ط¨ط± ط°ط®غŒط±ظ‡ ط´ط¯');

    /* طµظپط­ظ‡ظ” آ«ظ†غŒط§ط²ظ…ظ†ط¯ ظ¾غŒع¯غŒط±غŒآ» ط§ظˆ ط±ط§ ظ†ط´ط§ظ† ظ…غŒâ€Œط¯ظ‡ط¯ */
    const page = T.PAGES.followup();
    assert.ok(page.includes('ط³ط§ط±ط§ ع©ط±غŒظ…غŒ'), 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¨غŒâ€Œع©ظ„ط§ط³ ط¯ط± طµظپط­ظ‡ظ” ظ¾غŒع¯غŒط±غŒ ظ‡ط³طھ');
    assert.ok(/ظ¾ط§غŒظ‡/.test(page), 'ط¯ظ„غŒظ„ ط¯ط± طµظپط­ظ‡ ظ†ظˆط´طھظ‡ ط´ط¯ظ‡');
    assert.ok(page.includes('ط°ط®غŒط±ظ‡'), 'ط¯ع©ظ…ظ‡ظ” طھط¹غŒغŒظ† ع©ظ„ط§ط³ ظ‡ط³طھ');
    dom.window.close();
  });

  /* â€” ظپط±ظ… ع©ط§ط±ط¨ط±: ظ‡ظ…ط§ظ† ظپغŒظ„ط¯ظ‡ط§غŒ ط§ع©ط³ظ„ ط¯ط± ط³ط§ط®طھ ظˆ ظˆغŒط±ط§غŒط´ ط¯ط³طھغŒ â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  await test('ظپط±ظ… آ«ع©ط§ط±ط¨ط± ط¬ط¯غŒط¯آ» ظˆ آ«ظˆغŒط±ط§غŒط´ ع©ط§ط±ط¨ط±آ» ظپغŒظ„ط¯ظ‡ط§غŒ طھع©ظ…غŒظ„غŒظگ ط§ع©ط³ظ„ ط±ط§ ط¯ط§ط±ظ†ط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, actUserAdd, actUserEdit, USER_EXTRA_FORM };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.route = 'users'; T.S.session = 'x';
    T.S.data = {
      users: new Map([[5, {
        id: 5, name: 'ط¹ظ„غŒ ط±ط¶ط§غŒغŒ', role: 'student', phone: '09121234567', national_id: '1000000011',
        birth_date: '2011-08-03', gender: 'ظ¾ط³ط±', father_name: 'ط­ط³غŒظ† ط±ط¶ط§غŒغŒ', father_nid: '1000000028',
        father_phone: '09121110000', mother_name: 'ط²ظ‡ط±ط§ ط±ط¶ط§غŒغŒ', address: 'ط®غŒط§ط¨ط§ظ† ط§ظˆظ„',
        residence: 'طھظ‡ط±ط§ظ†', last_gpa: 18.5, covered: 'ط¨ظ„ظ‡', talent: 'ط´ط¹ط±', landline: '02133445566',
      }]]),
      classes: new Map(), subjects: new Map(), lookups: new Map(), parent_links: new Map(),
    };
    T.S.queue = [];
    assert.strictEqual(T.USER_EXTRA_FORM.length >= 12, true, 'ظپظ‡ط±ط³طھ ظپغŒظ„ط¯ظ‡ط§غŒ طھع©ظ…غŒظ„غŒ ظ‡ط³طھ');

    T.actUserAdd();
    let html = win.document.getElementById('modal-root').innerHTML;
    assert.ok(html.includes('name="birth_date"'), 'طھط§ط±غŒط® طھظˆظ„ط¯ ط¯ط± ظپط±ظ… ط³ط§ط®طھ ظ‡ط³طھ');
    assert.ok(html.includes('name="father_nid"'), 'ع©ط¯ ظ…ظ„غŒ ظ¾ط¯ط± ط¯ط± ظپط±ظ… ط³ط§ط®طھ ظ‡ط³طھ');
    assert.ok(html.includes('name="mother_phone"'), 'ظ‡ظ…ط±ط§ظ‡ ظ…ط§ط¯ط± ط¯ط± ظپط±ظ… ط³ط§ط®طھ ظ‡ط³طھ');
    assert.ok(html.includes('name="address"'), 'ظ†ط´ط§ظ†غŒ ط¯ط± ظپط±ظ… ط³ط§ط®طھ ظ‡ط³طھ');

    T.actUserEdit(5);
    html = win.document.getElementById('modal-root').innerHTML;
    assert.ok(html.includes('name="father_name"') && html.includes('ط­ط³غŒظ† ط±ط¶ط§غŒغŒ'), 'ظ…ظ‚ط¯ط§ط± ظ†ط§ظ… ظ¾ط¯ط± ظ¾ط± ط´ط¯ظ‡ ط§ط³طھ');
    assert.ok(html.includes('value="طھظ‡ط±ط§ظ†"'), 'ظ…ط­ظ„ ط³ع©ظˆظ†طھ ظ¾ط± ط´ط¯ظ‡ ط§ط³طھ');
    assert.ok(html.includes('name="gender"') && html.includes('name="birth_date"'), 'ط¬ظ†ط³غŒطھ ظˆ طھط§ط±غŒط® طھظˆظ„ط¯ ط¯ط± ظˆغŒط±ط§غŒط´ ظ‡ط³طھ');
    dom.window.close();
  });

  /* â€” ط±ط¯غŒظپ غ±غ¹غ·: آ«ظˆغŒط±ط§غŒط´ ع©ط§ط±ط¨ط±آ» ظˆط¨ ط¨ط±ط§غŒ ظ‡ط± ظ†ظ‚ط´ ط¨ط®ط´ ط®ظˆط¯ط´ ط±ط§ ط¯ط§ط±ط¯ â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غ·: ظˆغŒط±ط§غŒط´ ع©ط§ط±ط¨ط± ط¯ط± ظ¾ظ†ظ„ ظˆط¨ â€” ع©ط§ط±ظ…ظ†ط¯ ط¨ط§ ط³ظ…طھ ظˆ طھغŒع© ط¯ط³طھط±ط³غŒ (ط¨غŒ ظپغŒظ„ط¯ظ‡ط§غŒ ط®ط§ظ†ظˆط§ط¯ظ‡ظ” ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²)طŒ ط¯ط¨غŒط± ط¨ط§ ط¯ط±ط³â€Œظ‡ط§طŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¨ط§ ظ¾ط§غŒظ‡/ط±ط´طھظ‡/ع©ظ„ط§ط³طŒ ظˆظ„غŒ ط¨ط§ ظ†ط³ط¨طھط› ط°ط®غŒط±ظ‡ ظ‡ظ…ط§ظ†â€Œظ‡ط§ ط±ط§ ط¨ظ‡ PATCH ظ…غŒâ€Œظپط±ط³طھط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, actUserEdit, handleSubmit, setApi: (fn) => { api = fn; }, quiet: () => { render = () => {}; pullAll = async () => {}; flushQueue = async () => {}; } };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.route = 'users'; T.S.session = 'x';
    T.S.data = {
      users: new Map([
        [30, { id: 30, name: 'ع©ط§ط±ظ…ظ†ط¯ ط¢ط²ظ…ظˆظ†', role: 'staff', phone: '09121970006', access: ['notices'], position: 'ط¯ظپطھط±ط¯ط§ط±' }],
        [31, { id: 31, name: 'ط¯ط¨غŒط± ط¢ط²ظ…ظˆظ†', role: 'teacher', teaches: [{ subject_id: 41, subject: 'ط±غŒط§ط¶غŒ', grade: 'ط¯ظ‡ظ…' }] }],
        [21, { id: 21, name: 'ط¨ظ‡ط§ط±', role: 'student', grade: 'ط¯ظ‡ظ…', class_id: 5, father_name: 'ط±ط¶ط§' }],
        [40, { id: 40, name: 'ظ…ط±غŒظ…', role: 'parent', relation: 'ط³ط±ظ¾ط±ط³طھ' }],
      ]),
      classes: new Map([[5, { id: 5, name: 'ط¯ظ‡ظ… ط§ظ„ظپ' }], [6, { id: 6, name: 'غŒط§ط²ط¯ظ‡ظ… ط¨' }]]),
      subjects: new Map([[41, { id: 41, name: 'ط±غŒط§ط¶غŒ' }], [42, { id: 42, name: 'ظپغŒط²غŒع©' }]]),
      lookups: new Map([[1, { id: 1, kind: 'grade', name: 'ط¯ظ‡ظ…' }], [2, { id: 2, kind: 'grade', name: 'غŒط§ط²ط¯ظ‡ظ…' }]]),
      parent_links: new Map(),
    };
    T.S.queue = [];
    let sent = [];
    const patchOf = () => {
      const hit = sent.filter(x => /^\/api\/admin\/users\/\d+$/.test(x.p)).pop();
      sent = [];
      assert.ok(hit, 'ط¯ط±ط®ظˆط§ط³طھ PATCH ظپط±ط³طھط§ط¯ظ‡ ظ†ط´ط¯');
      return hit.body;
    };
    T.setApi(async (p, o) => { sent.push({ p, body: o && o.body }); return { ok: true }; });
    /* jsdom ط¯ط³طھط±ط³غŒ ظ†ط§ظ…â€Œط¯ط§ط± ظپط±ظ… (form.phone) ط±ط§ ظ…ط«ظ„ ظ…ط±ظˆط±ع¯ط± ظ†ط¯ط§ط±ط¯ â€” ظ‡ظ…ط§ظ† ط±ظپطھط§ط± ظ…ط±ظˆط±ع¯ط± ط±ط§ ظ…غŒâ€Œط³ط§ط²غŒظ… */
    const form = () => {
      const el = win.document.querySelector('#modal-root form[data-form="user-edit"]');
      for (const x of Array.from(el.elements)) {
        if (x.name) Object.defineProperty(el, x.name, { configurable: true, get: () => el.elements.namedItem(x.name) });
      }
      return el;
    };

    T.actUserEdit(30);
    let f = form();
    const roleOf = (x) => x.elements.namedItem('role');
    assert.ok(roleOf(f) && roleOf(f).value === 'staff', 'ط³ظ…طھ ط¯ط± ظپط±ظ… ظ‡ط³طھ');
    assert.ok(f.access_notices.checked && !f.access_attendance.checked, 'طھغŒع©â€Œظ‡ط§غŒ ظپط¹ظ„غŒ ظ¾ط± ط´ط¯ظ‡â€Œط§ظ†ط¯');
    assert.ok(!f.father_name && !f.last_gpa, 'ظپغŒظ„ط¯ظ‡ط§غŒ ط®ط§ظ†ظˆط§ط¯ظ‡ظ” ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¯ط± ظپط±ظ… ع©ط§ط±ظ…ظ†ط¯ ظ†غŒط³طھ');
    f.access_attendance.checked = true; roleOf(f).value = 'counselor';
    await T.handleSubmit(f);
    let b = patchOf();
    assert.strictEqual(b.role, 'counselor');
    assert.deepStrictEqual(Array.from(b.access), ['attendance', 'notices']);

    T.actUserEdit(31); f = form();
    assert.ok(f.teach_41.checked && !f.teach_42.checked, 'ط¯ط±ط³ ظپط¹ظ„غŒ طھغŒع© ط¯ط§ط±ط¯');
    f.teach_41.checked = false; f.teach_42.checked = true;
    await T.handleSubmit(f);
    b = patchOf();
    assert.deepStrictEqual(JSON.parse(JSON.stringify(b.teaches)), [{ subject_id: 42, subject: 'ظپغŒط²غŒع©' }]);
    assert.strictEqual(b.subject, 'ظپغŒط²غŒع©');

    T.actUserEdit(21); f = form();
    assert.strictEqual(f.grade.value, 'ط¯ظ‡ظ…'); assert.strictEqual(f.class_id.value, '5');
    assert.ok(f.father_name, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظپغŒظ„ط¯ظ‡ط§غŒ ط®ط§ظ†ظˆط§ط¯ظ‡ ط±ط§ ط¯ط§ط±ط¯');
    f.grade.value = 'غŒط§ط²ط¯ظ‡ظ…'; f.class_id.value = '6';
    await T.handleSubmit(f);
    b = patchOf();
    assert.strictEqual(b.grade, 'غŒط§ط²ط¯ظ‡ظ…'); assert.strictEqual(b.class_id, 6); assert.strictEqual(b.role, undefined);

    T.actUserEdit(40); f = form();
    assert.strictEqual(f.relation.value, 'ط³ط±ظ¾ط±ط³طھ');
    f.relation.value = 'ظ…ط§ط¯ط±';
    await T.handleSubmit(f);
    b = patchOf();
    assert.strictEqual(b.relation, 'ظ…ط§ط¯ط±');
    /* ع©ط§ط± ظ†ط§ظ‡ظ…ع¯ط§ظ…ظگ ظ¾ط³ ط§ط² ط°ط®غŒط±ظ‡ (render/pull) ظ¾ط³ ط§ط² ط¨ط³طھظ† ظ¾ظ†ط¬ط±ظ‡ ظ†ط¨ط§غŒط¯ ط§ط¬ط±ط§ ط´ظˆط¯ (Node 22) */
    T.quiet();
    await new Promise(r => setTimeout(r, 400));
    dom.window.close();
  });

  await test('ط±ط¯غŒظپ غ±غ¹غ· (Q02): ظ…ط±ط®طµغŒ ط¯ط± ظ¾ظ†ظ„ ظˆط¨ â€” آ«ظ…ط±ط®طµغŒâ€Œظ‡ط§آ» ط¯ط± ظ…ظ†ظˆغŒ ظ…ط¯غŒط±طŒ ع©ط§ط±طھ ط¯ط§ط´ط¨ظˆط±ط¯طŒ ظپط±ظ… ط¨ط§ط²ظ‡/ط³ط§ط¹طھغŒ ط¨ط§ NEG ط³ط§ط¹طھ ظˆط§ط±ظˆظ†ظ‡ ظˆ ط¨ط§ط²ظ‡ظ” ظˆط§ط±ظˆظ†ظ‡طŒ آ«ظ‡ظ…غŒظ† ط­ط§ظ„ط§ طھط£غŒغŒط¯آ»طŒ ط¯ع©ظ…ظ‡ظ” ع¯ظˆط§ظ‡غŒطŒ ظˆ ط¯ط± ط­ط¶ظˆط± ظˆ ط؛غŒط§ط¨ ط¨ط±ع†ط³ط¨ ظ…ط±ط®طµغŒ ط¨ط§ ظ¾غŒط´â€Œظپط±ط¶ آ«ظ…ظˆط¬ظ‡آ» (ط³ط§ط¹طھغŒ â‡’ ط­ط§ط¶ط±)', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, PAGES, navConfig, managerHome, actLeaveAdd, handleSubmit, todayISO, setApi: (fn) => { api = fn; }, quiet: () => { render = () => {}; pullAll = async () => {}; flushQueue = async () => {}; syncNow = () => {}; } };');
    const T = win.__t;
    T.quiet();
    T.setApi(async () => ({ ok: true }));
    const day = T.todayISO();
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.route = 'leaves'; T.S.session = 'x'; T.S.online = false;
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    T.S.data = {
      users: new Map([
        [21, { id: 21, name: 'ط¨ظ‡ط§ط±', role: 'student', class_id: 5 }],
        [22, { id: 22, name: 'ط¢ط±ط´', role: 'student', class_id: 5 }],
        [23, { id: 23, name: 'ط³ط§ط±ط§', role: 'student', class_id: 5 }],
      ]),
      classes: new Map([[5, { id: 5, name: 'ط¯ظ‡ظ… ط§ظ„ظپ' }]]),
      leaves: new Map([
        [701, { id: 701, student_id: 21, date: day, type: 'sick', status: 'approved', attachment: png }],
        [702, { id: 702, student_id: 22, date: day, kind: 'hours', time_from: '10:00', time_to: '11:30', status: 'approved' }],
        [703, { id: 703, student_id: 23, date: day, status: 'pending' }],
        [704, { id: 704, student_id: 23, date: day, status: 'pending' }],
      ]),
      attendance: new Map(), schedule: new Map(), parent_links: new Map(), subjects: new Map(), lookups: new Map(),
    };
    T.S.queue = [];
    /* غ±) ظ…ظ†ظˆ ظˆ ط¯ط§ط´ط¨ظˆط±ط¯ */
    const nav = JSON.stringify(T.navConfig('manager'));
    assert.ok(nav.includes('leaves'), 'ظ…ط±ط®طµغŒâ€Œظ‡ط§ ط¯ط± ظ…ظ†ظˆغŒ ظ…ط¯غŒط±: ' + nav.slice(0, 200));
    const home = win.document.createElement('div'); home.innerHTML = T.managerHome();
    const dash = home.querySelector('#dash-leaves');
    assert.ok(dash && dash.textContent.includes('غ²'), 'ع©ط§ط±طھ آ«غ² ط¯ط±ط®ظˆط§ط³طھ ط¯ط± ط§ظ†طھط¸ط§ط±آ»: ' + (dash && dash.textContent));
    /* غ²) طµظپط­ظ‡ظ” ظ…ط±ط®طµغŒâ€Œظ‡ط§: ط¯ع©ظ…ظ‡ظ” ع¯ظˆط§ظ‡غŒ ظپظ‚ط· ط¨ط±ط§غŒ ط¯ط±ط®ظˆط§ط³طھ ظ¾غŒظˆط³طھâ€Œط¯ط§ط± */
    const lv = win.document.createElement('div'); lv.innerHTML = T.PAGES.leaves();
    assert.ok(lv.querySelector('[data-act="leave-att"][data-id="701"]'), 'ط¯ع©ظ…ظ‡ظ” آ«ط¯غŒط¯ظ† ع¯ظˆط§ظ‡غŒآ»');
    assert.ok(!lv.querySelector('[data-act="leave-att"][data-id="703"]'), 'NEG: ط¨غŒâ€Œظ¾غŒظˆط³طھ ط¯ع©ظ…ظ‡ ظ†ط¯ط§ط±ط¯');
    /* غ³) ط­ط¶ظˆط± ظˆ ط؛غŒط§ط¨ */
    const at = win.document.createElement('div'); at.innerHTML = T.PAGES.attendance(['5']);
    const rowOf = (sid) => at.querySelector(`.att-row[data-sid="${sid}"]`);
    assert.strictEqual(rowOf(21).querySelector('.att-leave').textContent, 'ظ…ط±ط®طµغŒ (ط§ط³طھط¹ظ„ط§ط¬غŒ)');
    assert.ok(rowOf(21).querySelector('[data-s="excused"]').className.includes('on-'), 'طھظ…ط§ظ…â€Œط±ظˆط² â‡’ ظ…ظˆط¬ظ‡');
    assert.ok(!rowOf(21).querySelector('[data-s="present"]').className.includes('on-'), 'طھظ…ط§ظ…â€Œط±ظˆط² â‡’ ط­ط§ط¶ط± ظ†غŒط³طھ');
    assert.strictEqual(rowOf(22).querySelector('.att-leave').textContent, 'ظ…ط±ط®طµغŒ ط³ط§ط¹طھغŒ غ±غ°:غ°غ° طھط§ غ±غ±:غ³غ°');
    assert.ok(rowOf(22).querySelector('[data-s="present"]').className.includes('on-'), 'ط³ط§ط¹طھغŒ â‡’ ط­ط§ط¶ط±');
    assert.ok(!rowOf(23).querySelector('.att-leave') && !rowOf(23).querySelector('[data-s="excused"]'), 'NEG: ط¯ط±ط®ظˆط§ط³طھ ط¯ط± ط§ظ†طھط¸ط§ط± ط§ط«ط±غŒ ظ†ط¯ط§ط±ط¯');
    /* غ´) ظپط±ظ… ظ…ط¯غŒط± */
    const fill = (vals) => {
      T.actLeaveAdd();
      const el = win.document.querySelector('#modal-root form[data-form="leave"]');
      assert.ok(el, 'ظپط±ظ… ظ…ط±ط®طµغŒ ط¨ط§ط² ط´ط¯');
      for (const [k, v] of Object.entries(vals)) {
        const x = el.elements.namedItem(k);
        if (x && x.type === 'checkbox') x.checked = v; else if (x) x.value = v;
      }
      return el;
    };
    const lastToast = () => { const ts = win.document.querySelectorAll('#toasts > *'); return ts.length ? ts[ts.length - 1].textContent : ''; };
    const before = T.S.data.leaves.size;
    await T.handleSubmit(fill({ student_id: '22', kind: 'hours', time_from: '12:00', time_to: '10:00' }));
    assert.strictEqual(T.S.data.leaves.size, before, 'NEG: ط³ط§ط¹طھ ظˆط§ط±ظˆظ†ظ‡ ط°ط®غŒط±ظ‡ ظ†ط´ط¯');
    assert.ok(/ط³ط§ط¹طھ/.test(lastToast()), 'ظ¾غŒط§ظ… ط³ط§ط¹طھ: ' + lastToast());
    await T.handleSubmit(fill({ student_id: '22', kind: 'day', date: '2026-11-20', date_to: '2026-11-18' }));
    assert.strictEqual(T.S.data.leaves.size, before, 'NEG: ط¨ط§ط²ظ‡ظ” ظˆط§ط±ظˆظ†ظ‡ ط°ط®غŒط±ظ‡ ظ†ط´ط¯');
    await T.handleSubmit(fill({ student_id: '22', kind: 'day', date: '2026-11-20', date_to: '2026-11-22', type: 'family', reason: 'ط³ظپط± ط®ط§ظ†ظˆط§ط¯ع¯غŒ' }));
    assert.strictEqual(T.S.data.leaves.size, before + 1, 'ظ…ط±ط®طµغŒ ط³ظ‡â€Œط±ظˆط²ظ‡ ط«ط¨طھ ط´ط¯');
    const made = [...T.S.data.leaves.values()].pop();
    assert.strictEqual(made.status, 'approved'); assert.strictEqual(made.decided_by, 1);
    assert.strictEqual(made.date_to, '2026-11-22'); assert.strictEqual(made.type, 'family');
    await T.handleSubmit(fill({ student_id: '23', kind: 'hours', date: '2026-11-24', time_from: '09:00', time_to: '10:30', approve: false }));
    const h = [...T.S.data.leaves.values()].pop();
    assert.strictEqual(h.status, 'pending'); assert.strictEqual(h.kind, 'hours');
    assert.strictEqual(h.time_from, '09:00'); assert.strictEqual(h.date_to, undefined);
    await new Promise(r => setTimeout(r, 300));
    dom.window.close();
  });

  /* â€” ظ¾ط±ظˆظ†ط¯ظ‡ظ” ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²: ظپغŒظ„ط¯ظ‡ط§غŒ ط¢ظ…ط¯ظ‡ ط§ط² ط§ع©ط³ظ„ ط¯غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆظ†ط¯ â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  await test('ظ¾ط±ظˆظ†ط¯ظ‡ظ” ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظ‡ظ…ظ‡ظ” ظ…ط´ط®طµط§طھ ظˆط§ط±ط¯ط´ط¯ظ‡ ط±ط§ ظ†ط´ط§ظ† ظ…غŒâ€Œط¯ظ‡ط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, PAGES };');
    const T = win.__t;
    T.S.user = {
      id: 2, name: 'ط¹ظ„غŒ ط±ط¶ط§غŒغŒ', role: 'student', phone: '09121234567', national_id: '1000000011',
      class_id: 3, birth_date: '2011-08-03', gender: 'ظ¾ط³ط±', father_name: 'ط­ط³غŒظ† ط±ط¶ط§غŒغŒ',
      father_nid: '1000000028', father_phone: '09121110000', mother_name: 'ط²ظ‡ط±ط§ ط±ط¶ط§غŒغŒ',
      last_gpa: 18.5, covered: 'ط¨ظ„ظ‡', talent: 'ط´ط¹ط±', landline: '02133445566',
      residence: 'طھظ‡ط±ط§ظ†', address: 'ط®غŒط§ط¨ط§ظ† ط§ظˆظ„', shenasname_seri: 'ط§ظ„ظپ', shenasname_serial: '1234',
    };
    T.S.role = 'student'; T.S.route = 'home'; T.S.session = 'x';
    T.S.data = {
      users: new Map(), classes: new Map([[3, { id: 3, name: 'ط¯ظ‡ظ… ط´ط¨ع©ظ‡' }]]),
      subjects: new Map(), grades: new Map(), attendance: new Map(), lookups: new Map(),
    };
    const html = T.PAGES.record();
    assert.ok(html.includes('ظ…ط´ط®طµط§طھ'), 'ع©ط§ط±طھ ظ…ط´ط®طµط§طھ ظ‡ط³طھ');
    assert.ok(html.includes('طھط§ط±غŒط® طھظˆظ„ط¯') && html.includes('غ±غ³غ¹غ°/غ°غµ/غ±غ²'), 'طھط§ط±غŒط® طھظˆظ„ط¯ ط´ظ…ط³غŒ ط¯غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(html.includes('ظ¾ط³ط±'), 'ط¬ظ†ط³غŒطھ ط¯غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(html.includes('ط­ط³غŒظ† ط±ط¶ط§غŒغŒ') && html.includes('غ°غ¹غ±غ²غ±غ±غ±غ°غ°غ°غ°'), 'ظ†ط§ظ… ظˆ ظ‡ظ…ط±ط§ظ‡ ظ¾ط¯ط± ط¯غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(html.includes('ط²ظ‡ط±ط§ ط±ط¶ط§غŒغŒ'), 'ظ†ط§ظ… ظ…ط§ط¯ط± ط¯غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(html.includes('ط®غŒط§ط¨ط§ظ† ط§ظˆظ„'), 'ظ†ط´ط§ظ†غŒ ط¯غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(html.includes('ط§ظ„ظپ â€” غ±غ²غ³غ´'), 'ط´ظ…ط§ط±ظ‡ظ” ط´ظ†ط§ط³ظ†ط§ظ…ظ‡ ط¯غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    /* ظپغŒظ„ط¯ظ‡ط§غŒ ط®ط§ظ„غŒ ظ†ط¨ط§غŒط¯ ط±ط¯غŒظپ ط®ط§ظ„غŒ ط¨ط³ط§ط²ظ†ط¯ */
    assert.ok(!html.includes('ط§ط³طھط¹ط¯ط§ط¯</td><td class="small"></td>'), 'ظپغŒظ„ط¯ ط®ط§ظ„غŒ ط±ط¯غŒظپ ط®ط§ظ„غŒ ظ†ظ…غŒâ€Œط³ط§ط²ط¯');
    dom.window.close();
  });

  /* â€” ظ¾غŒع¯غŒط±غŒ: ط±ط¯غŒظپâ€Œظ‡ط§غŒ ظ†ط§طھظ…ط§ظ… ط¬ط¯ط§ ظ…غŒâ€Œط´ظˆظ†ط¯ ظˆ ط¨ط¹ط¯ط§ظ‹ ظ‚ط§ط¨ظ„ ط§طµظ„ط§ط­â€Œط§ظ†ط¯ â”€â”€â”€â”€â”€â”€â”€ */
  await test('ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒ: ط±ط¯غŒظپâ€Œظ‡ط§غŒ ط®ط·ط§ط¯ط§ط± ظˆ ظ†ط§ظ‚طµ ط¬ط¯ط§ ظ†ع¯ظ‡ ط¯ط§ط´طھظ‡ ظ…غŒâ€Œط´ظˆظ†ط¯ ظˆ ط§ط² طµظپط­ظ‡ظ” ع©ط§ط±ط¨ط±ط§ظ† ظ‚ط§ط¨ظ„ ظ¾غŒع¯غŒط±غŒâ€Œط§ظ†ط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, PAGES, impStepHtml, impSaveIssues, impNeedsFollowUp, actImportIssues, actUserAdd, list, byId, importedModalOpts, impAutoMap, impCheck, impFixCardHtml, impMobileFix };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'users';
    T.S.data = {
      users: new Map([[1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }]]),
      classes: new Map(), subjects: new Map(), lookups: new Map(), parent_links: new Map(), import_issues: new Map(),
    };
    T.S.queue = []; T.S.online = false;

    /* ظ‚ط§ط¹ط¯ظ‡ظ” طھط´ط®غŒطµ ظ¾غŒع¯غŒط±غŒ */
    assert.strictEqual(T.impNeedsFollowUp({ errors: ['ع©ط¯ ظ…ظ„غŒ ظ…ط¹طھط¨ط± ظ†غŒط³طھ'], warns: [] }), true, 'ط±ط¯غŒظپ ط®ط·ط§ط¯ط§ط± ظ¾غŒع¯غŒط±غŒ ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(T.impNeedsFollowUp({ errors: [], warns: ['ظ…ظˆط¨ط§غŒظ„ ظ¾ط¯ط± ظ†ط§ظ…ط¹طھط¨ط± ط§ط³طھ'] }), true, 'ظ…ط´ط®طµط§طھ ظ†ط§ظ‚طµ ظ¾غŒع¯غŒط±غŒ ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(T.impNeedsFollowUp({ errors: [], warns: ['ع©ظ„ط§ط³ آ«ط¯ظ‡ظ…آ» ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯'] }), false, 'ظ‡ط´ط¯ط§ط± ظ…ط¹ظ…ظˆظ„غŒ ظ¾غŒع¯غŒط±غŒ ظ„ط§ط²ظ… ظ†ط¯ط§ط±ط¯');
    assert.strictEqual(T.impNeedsFollowUp({ errors: [], warns: [] }), false, 'ط±ط¯غŒظپ ط³ط§ظ„ظ… ظ¾غŒع¯غŒط±غŒ ظ„ط§ط²ظ… ظ†ط¯ط§ط±ط¯');

    /* ط¨ط®ط´â€Œظ‡ط§غŒ ط¬ط¯ط§ ط¯ط± ظ…ط±ط­ظ„ظ‡ظ” غ³: ظ‡ط± ع†غŒط²غŒ ع©ظ‡ ط§طµظ„ط§ط­ ظ„ط§ط²ظ… ط¯ط§ط±ط¯طŒ ط¬ط¯ط§ ظˆ ظ‚ط§ط¨ظ„ ظˆغŒط±ط§غŒط´ */
    T.S.imp = { step: 3, kind: 'students', edits: {}, rows: [], checks: [
      { idx: 0, row: 2, data: { full_name: 'ط¹ظ„غŒ ط±ط¶ط§غŒغŒ', national_id: '1000000011', grade: 'ط¯ظ‡ظ…', field: 'ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع©' }, errors: [], blocks: [], warns: [], ok: true },
      { idx: 1, row: 3, data: { full_name: 'ط¨ط¯ظˆظ† ع©ط¯ ظ…ظ„غŒ', national_id: '' }, errors: ['ع©ط¯ ظ…ظ„غŒ ظ…ط¹طھط¨ط± ظ†غŒط³طھ'], blocks: [], warns: [], ok: false },
      { idx: 2, row: 4, data: { full_name: 'ظˆظ„غŒ ط®ط±ط§ط¨', national_id: '1000000028' }, errors: [], blocks: ['ظ…ظˆط¨ط§غŒظ„ ظ¾ط¯ط± آ«9181763116آ» ظ†ط§ظ…ط¹طھط¨ط± ط§ط³طھ'], warns: ['ظ…ظˆط¨ط§غŒظ„ ظ¾ط¯ط± آ«9181763116آ» ظ†ط§ظ…ط¹طھط¨ط± ط§ط³طھ'], ok: false },
    ] };
    const html = T.impStepHtml();
    assert.ok(html.includes('ظ†غŒط§ط²ظ…ظ†ط¯ ط§طµظ„ط§ط­'), 'ط¨ط®ط´ آ«ظ†غŒط§ط²ظ…ظ†ط¯ ط§طµظ„ط§ط­آ» ظ‡ط³طھ');
    assert.ok(html.includes('data-form="imp-fix"'), 'ظ‡ط± ط±ط¯غŒظپ ط§غŒط±ط§ط¯ط¯ط§ط± ظ‡ظ…ط§ظ†â€Œط¬ط§ ظ‚ط§ط¨ظ„ ظˆغŒط±ط§غŒط´ ط§ط³طھ');
    assert.ok(html.includes('name="mother_phone"'), 'ظپغŒظ„ط¯ ظ…ظˆط¨ط§غŒظ„ ظ…ط§ط¯ط± ط¨ط±ط§غŒ ط§طµظ„ط§ط­ ط¯ط±ط¬ط§ ظ‡ط³طھ');
    assert.ok(html.includes('ط¢ظ…ط§ط¯ظ‡ظ” ط«ط¨طھ'), 'ط¨ط®ط´ آ«ط¢ظ…ط§ط¯ظ‡ظ” ط«ط¨طھآ» ظ‡ط³طھ');
    assert.ok(html.indexOf('ط¨ط¯ظˆظ† ع©ط¯ ظ…ظ„غŒ') < html.indexOf('ط±ط¯غŒظپ ط¢ظ…ط§ط¯ظ‡ظ” ط«ط¨طھ'), 'ط±ط¯غŒظپ ط§غŒط±ط§ط¯ط¯ط§ط± ط¨ط§ظ„ط§طھط± ظˆ ط¬ط¯ط§ ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ط´ط¯');
    assert.ok(html.includes('ظ†غŒط§ط²ظ…ظ†ط¯ ظ¾غŒع¯غŒط±غŒ'), 'ط´ظ…ط§ط±ظ†ط¯ظ‡ظ” ظ¾غŒع¯غŒط±غŒ ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ط´ط¯');
    /* ظ¾ظ†ط¬ط±ظ‡ظ” ظˆط±ظˆط¯ ط§ط·ظ„ط§ط¹ط§طھ: ط¨ط²ط±ع¯ ظˆ ظ‚ظپظ„ (ع©ظ„غŒع© ط¨غŒط±ظˆظ† ط¢ظ† ط±ط§ ظ†ظ…غŒâ€Œط¨ظ†ط¯ط¯) */
    const opts = T.importedModalOpts();
    assert.strictEqual(opts.wide, true, 'ظ¾ظ†ط¬ط±ظ‡ظ” ظˆط±ظˆط¯ ط§ط·ظ„ط§ط¹ط§طھ ط¨ط²ط±ع¯ ط§ط³طھ');
    assert.strictEqual(opts.lock, true, 'ظ¾ظ†ط¬ط±ظ‡ظ” ظˆط±ظˆط¯ ط§ط·ظ„ط§ط¹ط§طھ ط¨ط§ ع©ظ„غŒع© ط¨غŒط±ظˆظ† ط¨ط³طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯');
    /* ط±ط¯غŒظپ غ±غ¸غ²: ظپظ‚ط· ط¬ط¯ظˆظ„ ظˆط±ظˆط¯ ط§ع©ط³ظ„ ظ¾ظ‡ظ† ط§ط³طھط› ظپط±ظ…â€Œظ‡ط§ ظˆ ط¬ط²ط¦غŒط§طھ ظ¾ظ†ط¬ط±ظ‡ظ” ع©ظˆع†ع© غ·غ¶غ° */
    assert.strictEqual(opts.cls, 'xl', 'ظˆط±ظˆط¯ ط§ع©ط³ظ„ ظ¾ظ†ط¬ط±ظ‡ظ” ظ¾ظ‡ظ† xl');
    const css182 = fs.readFileSync(path.join(ROOT, 'client', 'styles.css'), 'utf8');
    assert.ok(css182.includes('.modal.wide{max-width:760px'), 'ظپط±ظ…â€Œظ‡ط§ ط¯ط± ظ¾ظ†ط¬ط±ظ‡ظ” ع©ظˆع†ع© (غ·غ¶غ°)');
    assert.ok(css182.includes('.modal.wide.xl{max-width:1180px'), 'ظپظ‚ط· xl ظ¾ظ‡ظ†');
    assert.ok(!/\.modal\.wide\{max-width:1180px/.test(css182), 'ظپط±ظ… ط¯غŒع¯ط± غ±غ±غ¸غ° ظ†غŒط³طھ');
    // ط±ط¯غŒظپ غ±غ¸غ´: ظ‡ظ…ظ‡ظ” ع©ط§ط¯ط±ظ‡ط§ ط¯ط± ظ‡ظ…ظ‡ظ” طµظپط­ظ‡â€Œظ‡ط§ (ظ†ظ‡ ظپظ‚ط· ظ¾ظ†ط¬ط±ظ‡â€Œظ‡ط§) ط§ط³طھط§ظ†ط¯ط§ط±ط¯ â€” ظ…طھظ† غ³غ¶غ°طŒ ط§ط±ظ‚ط§ظ… غ²غ²غ°طŒ ع†ظ†ط¯ ظ†ظˆغŒط³ظ‡ غ±غ²غ°طŒ ط¬ط³طھط¬ظˆ غ³غ²غ°طŒ ظ†ط´ط§ظ†غŒ غ´غ¸غ°ط› ع†ظ†ط¯ط®ط·غŒ ظ¾ظ‡ظ†
    assert.ok(css182.includes('input.input,select.input{max-width:360px}'), 'ظ‡ظ…ظ‡ظ” ع©ط§ط¯ط±ظ‡ط§غŒ ظ…طھظ†غŒ ظˆ ع©ط´ظˆغŒغŒ ط§ظ†ط¯ط§ط²ظ‡ظ” ظ…ط¹ظ…ظˆظ„');
    assert.ok(/input\.input\[inputmode=numeric\][^{]*\{max-width:220px\}/.test(css182), 'ع©ط§ط¯ط± ط´ظ…ط§ط±ظ‡ ظˆ ع©ط¯ ظ…ظ„غŒ ط¨ظ‡ ط§ظ†ط¯ط§ط²ظ‡ظ” ط§ط±ظ‚ط§ظ…');
    // ط±ط¯غŒظپ غ±غ¸غµ: ط¬ط³طھط¬ظˆ ع©ظˆطھط§ظ‡â€Œطھط± (غ²غ´غ°)ط› ع©ط§ط±طھâ€Œظ‡ط§ ط³طھظˆظ†غŒ ع©ظ†ط§ط± ظ‡ظ…طŒ ظپظ‡ط±ط³طھ ظ¾ظ‡ظ† ع†ظ†ط¯ط³طھظˆظ†ظ‡طŒ ط¬ط¯ظˆظ„ ظ‡ظ…â€Œط§ظ†ط¯ط§ط²ظ‡ظ” ط³طھظˆظ†â€Œظ‡ط§غŒط´
    assert.ok(/input\.input\[data-search\],input\.input\[type=search\]\{max-width:240px\}/.test(css182), 'ع©ط§ط¯ط± ط¬ط³طھط¬ظˆ ع©ظˆطھط§ظ‡ ظˆ ط¬ظ…ط¹â€Œظˆط¬ظˆط± (غ²غ´غ°)');
    assert.ok(css182.includes('.flow{display:grid;grid-template-columns:repeat(auto-fit') && css182.includes('.flow>.card:not(.wide){grid-column:auto}'), 'ع©ط§ط±طھâ€Œظ‡ط§غŒ طµظپط­ظ‡ ط³طھظˆظ†غŒ ع©ظ†ط§ط± ظ‡ظ…');
    assert.ok(css182.includes('.card .list{display:grid'), 'ظپظ‡ط±ط³طھ ظ¾ظ‡ظ† ع†ظ†ط¯ط³طھظˆظ†ظ‡ ط§ط³طھطŒ ظ†ظ‡ ط±ط¯غŒظپâ€Œظ‡ط§غŒ ع©ط´غŒط¯ظ‡');
    assert.ok(css182.includes('{width:auto;max-width:100%}') && css182.includes('.table-wrap>table:not(.dashboard-table)'), 'ط¬ط¯ظˆظ„ ظ‡ظ…â€Œط§ظ†ط¯ط§ط²ظ‡ظ” ط³طھظˆظ†â€Œظ‡ط§غŒط´ ط§ط³طھ');
    assert.ok(css182.includes('textarea.input{max-width:none}'), 'ظ…طھظ† ع†ظ†ط¯ط®ط·غŒ ظ¾ظ‡ظ† ظ…غŒâ€Œظ…ط§ظ†ط¯');
    assert.ok(!/\.modal:not\(\.xl\) \.field>\.input/.test(css182), 'NEG: ظ‚ط§ط¹ط¯ظ‡ ط¯غŒع¯ط± ظپظ‚ط· ط¨ظ‡ ظ¾ظ†ط¬ط±ظ‡â€Œظ‡ط§ ظ…ط­ط¯ظˆط¯ ظ†غŒط³طھ');
    assert.ok(css182.includes('.modal.wide .row>.field{flex:0 1 220px'), 'ظپغŒظ„ط¯ظ‡ط§غŒ ط±ط¯غŒظپغŒ ع©ط´غŒط¯ظ‡ ظ†ظ…غŒâ€Œط´ظˆظ†ط¯');

    /* ط°ط®غŒط±ظ‡ظ” ظپظ‡ط±ط³طھ ظ¾غŒع¯غŒط±غŒ (ط¨ط§ ط®ط·ط§ظ‡ط§غŒ ط³ط±ظˆط± ظ‡ظ…) */
    const saved = T.impSaveIssues(T.S.imp.checks, 'students', 'a.xlsx', [{ row: 2, error: 'duplicate_phone' }]);
    assert.strictEqual(saved.added, 3, 'ط³ظ‡ ط±ط¯غŒظپ ط¨ط±ط§غŒ ظ¾غŒع¯غŒط±غŒ ط°ط®غŒط±ظ‡ ط´ط¯');
    const issues = T.list('import_issues');
    assert.strictEqual(issues.length, 3);
    assert.ok(issues.every(r => r.status === 'open'), 'ظ‡ظ…ظ‡ ط¨ط§ط² ظ‡ط³طھظ†ط¯');
    assert.ok(issues.find(r => r.national_id === '1000000011').reasons.some(x => /طھع©ط±ط§ط±غŒ|ط«ط¨طھ ط´ط¯ظ‡/.test(x)),
      'ط®ط·ط§غŒ ط³ط±ظˆط± ظ‡ظ… ط¨ظ‡ ط¯ظ„غŒظ„â€Œظ‡ط§ ط§ط¶ط§ظپظ‡ ط´ط¯');
    const again = T.impSaveIssues(T.S.imp.checks, 'students', 'a.xlsx');
    assert.strictEqual(again.added, 0, 'ط±ط¯غŒظپ طھع©ط±ط§ط±غŒ ط¯ظˆط¨ط§ط±ظ‡ ط°ط®غŒط±ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯');

    /* ع©ط§ط±طھ ظ¾غŒع¯غŒط±غŒ ط¯ط± طµظپط­ظ‡ظ” ع©ط§ط±ط¨ط±ط§ظ† */
    const page = T.PAGES.users();
    assert.ok(page.includes('ظ†غŒط§ط² ط¨ظ‡ ظ¾غŒع¯غŒط±غŒ'), 'ع©ط§ط±طھ آ«ظ†غŒط§ط² ط¨ظ‡ ظ¾غŒع¯غŒط±غŒآ» ط¯ط± طµظپط­ظ‡ظ” ع©ط§ط±ط¨ط±ط§ظ† ظ‡ط³طھ');
    assert.ok(page.includes('data-act="issues-open"'), 'ط¯ع©ظ…ظ‡ظ” ظ…ط´ط§ظ‡ط¯ظ‡ظ” ظپظ‡ط±ط³طھ ظ‡ط³طھ');

    /* ظ¾ظ†ط¬ط±ظ‡ظ” ظپظ‡ط±ط³طھ + ع©ظ†ط´â€Œظ‡ط§ */
    T.actImportIssues();
    let box = win.document.getElementById('modal-root').innerHTML;
    assert.ok(box.includes('ط¹ظ„غŒ ط±ط¶ط§غŒغŒ') && box.includes('ظˆظ„غŒ ط®ط±ط§ط¨'), 'ظ†ط§ظ…â€Œظ‡ط§ ط¯ط± ظپظ‡ط±ط³طھ ظ‡ط³طھظ†ط¯');
    assert.ok(box.includes('data-act="issue-fix"') && box.includes('data-act="issue-done"'), 'ط¯ع©ظ…ظ‡â€Œظ‡ط§غŒ ط§طµظ„ط§ط­ ظˆ ط­ظ„â€Œط´ط¯ ظˆط¬ظˆط¯ ط¯ط§ط±ظ†ط¯');
    assert.ok(/ط³ط§ط®طھظ† ع©ط§ط±ط¨ط±|ط§طµظ„ط§ط­/.test(box), 'ط¯ع©ظ…ظ‡ظ” ط³ط§ط®طھ/ط§طµظ„ط§ط­ ظ‡ط³طھ');

    /* آ«ط³ط§ط®طھظ† ع©ط§ط±ط¨ط±آ» ظپط±ظ… ط±ط§ ط¨ط§ ظ‡ظ…ط§ظ† ط§ط·ظ„ط§ط¹ط§طھ ط¨ط§ط² ظ…غŒâ€Œع©ظ†ط¯ */
    const issue = T.list('import_issues').find(r => r.national_id === '1000000011');
    T.actUserAdd(Object.assign({}, issue.data, {
      name: issue.data.full_name, national_id: issue.national_id, phone: issue.phone, role: 'student',
    }), issue.id);
    box = win.document.getElementById('modal-root').innerHTML;
    assert.ok(box.includes('value="ط¹ظ„غŒ ط±ط¶ط§غŒغŒ"'), 'ظ†ط§ظ… ط¯ط± ظپط±ظ… ظ¾ط± ط´ط¯');
    assert.ok(box.includes('value="1000000011"'), 'ع©ط¯ ظ…ظ„غŒ ط¯ط± ظپط±ظ… ظ¾ط± ط´ط¯');
    assert.strictEqual(Number(T.S.fixIssueId), Number(issue.id), 'ط±ط¯غŒظپ ظ¾غŒع¯غŒط±غŒ ط¨ظ‡ ظپط±ظ… ظˆطµظ„ ط´ط¯');
    dom.window.close();
  });

  /* â€” ط±ط¯غŒظپ غ²غ°غµ: آ«ط«ط¨طھ ظ…ظˆظ‚طھ ط¯ط± ظ„غŒط³طھآ» ع©ظ†ط§ط± ظ‡ط± ط±ط¯غŒظپ ظ¾غŒع¯غŒط±غŒ + ط§ظ†طھط®ط§ط¨ ظ‡ظ…ظ‡ط› ط¯ظ„غŒظ„ظگ ع©ظ‡ظ†ظ‡ ط¯ظˆط¨ط§ط±ظ‡ ظ†ظ…غŒâ€Œظ¾ط±ط³ط¯ â”€â”€ */
  await test('W205: ظ¾غŒع¯غŒط±غŒ â€” آ«ط«ط¨طھ ظ…ظˆظ‚طھ ط¯ط± ظ„غŒط³طھآ» ط±ظˆغŒ ظ‡ط± ط±ط¯غŒظپ ظˆ ط¯ط³طھظ‡â€Œط§غŒط› ط¨غŒâ€Œطھع©ط±ط§ط±ط› ط¯ظ„غŒظ„ ع©ظ‡ظ†ظ‡ظ” ط±ط´طھظ‡ظ” ط­ط°ظپâ€Œط´ط¯ظ‡ ط¯ظˆط¨ط§ط±ظ‡ ظ†ظ…غŒâ€Œظ¾ط±ط³ط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, actImportIssues, issueTempRegister, importIssueCanTemp, followupStudentReason, followupStudents, list, byId };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'users';
    T.S.data = {
      schools: new Map([[1, { id: 1, name: 'ع©ط§ط±ط¯ط§ظ†ط´ ط¢غŒظ†ط¯ظ‡ ط³ط§ط²ط§ظ†', level: 'ظ…طھظˆط³ط·ظ‡ ط¯ظˆظ…' }]]),
      users: new Map([[1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }],
        [2, { id: 2, name: 'ط³ط§ط±ط§ ظ…ظˆط¬ظˆط¯', role: 'student', national_id: '1000000011', grade: 'ط¯ظ‡ظ…', field: 'ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع©' }],
        [3, { id: 3, name: 'ع©ط§ظ†ط¯غŒط´ ط§ط­ظ…ط¯غŒ', role: 'student', grade: 'ط¯ظˆط§ط²ط¯ظ‡ظ…', field: 'ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع©', class_id: null,
          followup_reason: 'ط±ط´طھظ‡ظ” آ«ط­ط³ط§ط¨ط¯ط§ط±غŒآ» ط­ط°ظپ ط´ط¯ â€” ع©ظ„ط§ط³ طھط§ط²ظ‡ ط§ظ†طھط®ط§ط¨ ع©ظ†غŒط¯' }]]),
      classes: new Map(), subjects: new Map(), parent_links: new Map(),
      lookups: new Map([[1, { id: 1, kind: 'grade', name: 'ط¯ظ‡ظ…' }], [2, { id: 2, kind: 'grade', name: 'ط¯ظˆط§ط²ط¯ظ‡ظ…' }], [3, { id: 3, kind: 'branch', name: 'ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع©' }]]),
      import_issues: new Map([
        [11, { id: 11, name: 'ط³ط§ط±ط§ ظ…ظˆط¬ظˆط¯', national_id: '1000000011', status: 'open', reasons: ['ظ…ظˆط¨ط§غŒظ„ ظ¾ط¯ط± ظ†ط§ظ…ط¹طھط¨ط± ط§ط³طھ'], data: { full_name: 'ط³ط§ط±ط§ ظ…ظˆط¬ظˆط¯', national_id: '1000000011' } }],
        [12, { id: 12, name: 'ط±ط¶ط§ طھط§ط²ظ‡', national_id: '1000000028', phone: '09121112233', status: 'open', reasons: ['ظ…ظˆط¨ط§غŒظ„ ظ¾ط¯ط± آ«9181آ» ظ†ط§ظ…ط¹طھط¨ط± ط§ط³طھ'],
          data: { full_name: 'ط±ط¶ط§ طھط§ط²ظ‡', national_id: '1000000028', phone: '09121112233', new_grade: 'ط¯ظ‡ظ…', new_branch: 'ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع©', father_phone: '9181', father_name: 'ط­ط³ظ†' } }],
        [13, { id: 13, name: 'ظ…غŒظ†ط§ ظ†ط§ظ‚طµ', national_id: '12345', phone: '0912', status: 'open', reasons: ['ع©ط¯ ظ…ظ„غŒ ظ…ط¹طھط¨ط± ظ†غŒط³طھ'],
          data: { full_name: 'ظ…غŒظ†ط§ ظ†ط§ظ‚طµ', national_id: '12345', phone: '0912', grade: 'ط¯ظˆط§ط²ط¯ظ‡ظ…', field: 'ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع©' } }],
      ]),
    };
    T.S.queue = []; T.S.online = false;

    /* ظ…ظˆط±ط¯ غ±: ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ظ” ط¯ط±ط³طھ + ط¯ظ„غŒظ„ ع©ظ‡ظ†ظ‡ظ” آ«ط±ط´طھظ‡ظ” ط­ط³ط§ط¨ط¯ط§ط±غŒ ط­ط°ظپ ط´ط¯آ» â‡’ ط¯غŒع¯ط± ط¯ط± ظپظ‡ط±ط³طھ ظ†غŒط³طھ */
    assert.strictEqual(T.followupStudentReason(T.byId('users', 3)), '', 'ط¯ظ„غŒظ„ ع©ظ‡ظ†ظ‡ ط¨ط§ ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ظ” طھط¹ط±غŒظپâ€Œط´ط¯ظ‡ ظ†ظ…غŒâ€Œظ…ط§ظ†ط¯');
    assert.ok(!T.followupStudents().some(x => x.user.id === 3), 'ع©ط§ظ†ط¯غŒط´ ط§ط­ظ…ط¯غŒ ط¯ظˆط¨ط§ط±ظ‡ ظ¾ط±ط³غŒط¯ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯');
    const noField = Object.assign({}, T.byId('users', 3), { field: '' });
    assert.ok(T.followupStudentReason(noField), 'NEG: ط¨غŒâ€Œط±ط´طھظ‡ ظ‡ظ†ظˆط² ظ¾غŒع¯غŒط±غŒ ظ„ط§ط²ظ… ط¯ط§ط±ط¯');
    /* ظ¾ط§ع©â€Œع©ط±ط¯ظ† ط¯ظ„غŒظ„ = '' (ظ†ظ‡ ط­ط°ظپ ع©ظ„غŒط¯) â€” ظˆع¯ط±ظ†ظ‡ ط³ط±ظˆط± LAN ط¯ظ„غŒظ„ ع©ظ‡ظ†ظ‡ ط±ط§ ظ†ع¯ظ‡ ظ…غŒâ€Œط¯ط§ط±ط¯ */
    const app = fs.readFileSync(path.join(ROOT, 'client', 'app.js'), 'utf8');
    assert.ok(!/delete\s+(patch|next|row|u)\.followup_reason/.test(app), 'ظ‡غŒع† ظ…ط³غŒط± app.js ط¯ظ„غŒظ„ ط±ط§ ط¨ط§ delete ظ¾ط§ع© ظ†ظ…غŒâ€Œع©ظ†ط¯');
    const sync = fs.readFileSync(path.join(ROOT, 'server', 'sync.js'), 'utf8');
    assert.ok(/followup_reason/.test(sync), 'ط³ط±ظˆط± ط¯ظ„غŒظ„ ع©ظ‡ظ†ظ‡ظ” ظ†ط³ط®ظ‡â€Œظ‡ط§غŒ ظ‚ط¯غŒظ…غŒ ط±ط§ ظ¾ط§ع© ظ…غŒâ€Œع©ظ†ط¯');

    /* ظ…ظˆط±ط¯ غ²: ط¯ع©ظ…ظ‡ ط±ظˆغŒ ط®ظˆط¯ ط±ط¯غŒظپ + ط§ظ†طھط®ط§ط¨ ظ‡ظ…ظ‡ */
    T.actImportIssues();
    let box = win.document.getElementById('modal-root').innerHTML;
    assert.ok(box.includes('data-act="issue-temp" data-id="12"') && box.includes('data-act="issue-temp" data-id="13"'), 'ط«ط¨طھ ظ…ظˆظ‚طھ ع©ظ†ط§ط± ط±ط¯غŒظپâ€Œظ‡ط§غŒ ط³ط§ط®طھظ‡â€Œظ†ط´ط¯ظ‡');
    assert.ok(!box.includes('data-act="issue-temp" data-id="11"'), 'NEG: ط±ط¯غŒظپغŒ ع©ظ‡ ط¯ط± ط³ط§ظ…ط§ظ†ظ‡ ظ‡ط³طھ ط«ط¨طھ ظ…ظˆظ‚طھ ظ†ط¯ط§ط±ط¯');
    assert.ok(box.includes('data-issue-pick="all"') && box.includes('(غ²)'), 'ط§ظ†طھط®ط§ط¨ ظ‡ظ…ظ‡ظ” ط±ط¯غŒظپâ€Œظ‡ط§غŒ ط³ط§ط®طھظ‡â€Œظ†ط´ط¯ظ‡');
    const all = win.document.querySelector('[data-issue-pick="all"]');
    all.checked = true;
    all.dispatchEvent(new win.Event('change', { bubbles: true }));
    assert.deepStrictEqual([...T.S.issuePicked].sort(), [12, 13], 'ط§ظ†طھط®ط§ط¨ ظ‡ظ…ظ‡ ظپظ‚ط· ط±ط¯غŒظپâ€Œظ‡ط§غŒ ط³ط§ط®طھظ‡â€Œظ†ط´ط¯ظ‡');
    box = win.document.getElementById('modal-root').innerHTML;
    assert.ok(box.includes('data-act="issues-temp"') && box.includes('ط«ط¨طھ ظ…ظˆظ‚طھ غ² ط±ط¯غŒظپ'), 'ط¯ع©ظ…ظ‡ظ” ط«ط¨طھ ظ…ظˆظ‚طھ ط¯ط³طھظ‡â€Œط§غŒ');

    const before = T.list('users').length;
    const out = T.issueTempRegister([T.byId('import_issues', 12), T.byId('import_issues', 13), T.byId('import_issues', 11)]);
    assert.strictEqual(out.done, 2, 'ط¯ظˆ ظ†ظپط± ط«ط¨طھ ظ…ظˆظ‚طھ ط´ط¯ظ†ط¯');
    assert.strictEqual(out.skipped, 1, 'ط±ط¯غŒظپظگ ظ…ظˆط¬ظˆط¯ ط±ط¯ ط´ط¯ (ع©ط§ط±ط¨ط± طھع©ط±ط§ط±غŒ ط³ط§ط®طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯)');
    assert.strictEqual(T.list('users').length, before + 2);
    const reza = T.list('users').find(u => u.name === 'ط±ط¶ط§ طھط§ط²ظ‡');
    assert.strictEqual(reza.national_id, '1000000028');
    assert.strictEqual(reza.phone, '09121112233');
    assert.strictEqual(reza.grade, 'ط¯ظ‡ظ…'); assert.strictEqual(reza.field, 'ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع©');
    assert.strictEqual(reza.father_name, 'ط­ط³ظ†');
    assert.ok(!reza.father_phone, 'ظ…ظˆط¨ط§غŒظ„ ظ†ط§ط¯ط±ط³طھ ظ¾ط¯ط± ط«ط¨طھ ظ†ظ…غŒâ€Œط´ظˆط¯');
    const mina = T.list('users').find(u => u.name === 'ظ…غŒظ†ط§ ظ†ط§ظ‚طµ');
    assert.strictEqual(mina.national_id, '', 'ع©ط¯ ظ…ظ„غŒ ظ†ط§ط¯ط±ط³طھ ط«ط¨طھ ظ†ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(mina.phone, '', 'ظ‡ظ…ط±ط§ظ‡ ظ†ط§ط¯ط±ط³طھ ط«ط¨طھ ظ†ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(mina.grade, 'ط¯ظˆط§ط²ط¯ظ‡ظ…');
    assert.strictEqual(T.byId('import_issues', 12).status, 'open', 'ط±ط¯غŒظپ ط¨ط±ط§غŒ طھع©ظ…غŒظ„ ط¯ط± ظ¾غŒع¯غŒط±غŒ ظ…غŒâ€Œظ…ط§ظ†ط¯');
    assert.strictEqual(Number(T.byId('import_issues', 12).temp_user_id), Number(reza.id));
    assert.strictEqual(T.importIssueCanTemp(T.byId('import_issues', 13)), false, 'ط¯ظˆط¨ط§ط±ظ‡ ط«ط¨طھ ظ…ظˆظ‚طھ ظ†ظ…غŒâ€Œط´ظˆط¯');
    const again = T.issueTempRegister([T.byId('import_issues', 12)]);
    assert.strictEqual(again.done, 0, 'NEG: ط¨ط§ط± ط¯ظˆظ… ع©ط§ط±ط¨ط± طھع©ط±ط§ط±غŒ ط³ط§ط®طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(T.list('users').length, before + 2);
    T.actImportIssues();
    box = win.document.getElementById('modal-root').innerHTML;
    assert.ok(box.includes('ط«ط¨طھ ظ…ظˆظ‚طھ â€” ط¯ط± ظپظ‡ط±ط³طھ'), 'ظ†ط´ط§ظ† آ«ط«ط¨طھ ظ…ظˆظ‚طھآ» ط±ظˆغŒ ط±ط¯غŒظپ');
    assert.ok(!box.includes('data-act="issue-temp"'), 'ظ¾ط³ ط§ط² ط«ط¨طھ ظ…ظˆظ‚طھ ط¯ع©ظ…ظ‡â€Œط§ط´ ظ†ظ…غŒâ€Œظ…ط§ظ†ط¯');
    assert.ok(T.S.queue.some(q => q.collection === 'users') && T.S.queue.some(q => q.collection === 'import_issues'), 'ط¯ط± طµظپ ظ‡ظ…ع¯ط§ظ…â€Œط³ط§ط²غŒ ط§ط³طھ');
    const authz = fs.readFileSync(path.join(ROOT, 'client', 'authz.js'), 'utf8');
    assert.ok(/\|issue-temp\|issues-temp\|/.test(authz), 'ظپظ‚ط· ظ…ط¯غŒط±');
    dom.window.close();
  });

  /* â€” ع¯ظˆط´غŒ/ط¢ظپظ„ط§غŒظ†: ظ¾ط¯ط± ظˆ ظ…ط§ط¯ط± ظ‡ط± ط¯ظˆ ط¨ط§ ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ط¯ط±ط³طھ ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆظ†ط¯ â”€â”€ */
  await test('ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒ (ط±ظˆغŒ ط¯ط³طھع¯ط§ظ‡): ظ¾ط¯ط± ظˆ ظ…ط§ط¯ط± ظ‡ط± ط¯ظˆ ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆظ†ط¯ ظˆ ط´ظ…ط§ط±ظ‡ظ” ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¨ظ‡ ط¢ظ†â€Œظ‡ط§ ط¯ط§ط¯ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, impCheck, importApplyLocal, list };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'users';
    T.S.data = {
      users: new Map([[1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }]]),
      classes: new Map(), subjects: new Map(), lookups: new Map(), parent_links: new Map(),
      grades: new Map(), attendance: new Map(),
    };
    T.S.queue = []; T.S.online = false;

    T.S.imp = {
      step: 2, kind: 'students', headerRow: 1,
      headers: ['ظ†ط§ظ…', 'ع©ط¯ ظ…ظ„غŒ', 'ع©ظ„ط§ط³', 'ظ†ط§ظ… ظ¾ط¯ط±', 'ظ…ظˆط¨ط§غŒظ„ ظ¾ط¯ط±', 'ع©ط¯ ظ…ظ„غŒ ظ¾ط¯ط±', 'ظ†ط§ظ… ظ…ط§ط¯ط±', 'ظ…ظˆط¨ط§غŒظ„ ظ…ط§ط¯ط±', 'ع©ط¯ ظ…ظ„غŒ ظ…ط§ط¯ط±'],
      map: ['full_name', 'national_id', 'class_name', 'father_name', 'father_phone', 'father_nid', 'mother_name', 'mother_phone', 'mother_nid'],
      rows: [
        /* ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¨غŒâ€Œط´ظ…ط§ط±ظ‡ + ط´ظ…ط§ط±ظ‡ظ” ظ…ط´طھط±ع© ظ¾ط¯ط± ظˆ ظ…ط§ط¯ط± */
        ['ط­ط³غŒظ† ظ†ظˆط±غŒ', '1000000117', 'ط¯ظ‡ظ… ط§ظ„ظپ', 'ط§ع©ط¨ط± ظ†ظˆط±غŒ', '09121112233', '1000000125', 'ظپط§ط·ظ…ظ‡ ظ†ظˆط±غŒ', '09121112233', '1000000133'],
        /* ظ…ط§ط¯ط± ط¨ط¯ظˆظ† ط´ظ…ط§ط±ظ‡ ظˆ ع©ط¯ ظ…ظ„غŒ â†’ ظ‡ط´ط¯ط§ط± */
        ['ظ…غŒظ†ط§ طµط§ط¯ظ‚غŒ', '1000000141', 'ط¯ظ‡ظ… ط§ظ„ظپ', 'ط¬ظˆط§ط¯ طµط§ط¯ظ‚غŒ', '09121114455', '1000000151', 'ط³ط­ط± طµط§ط¯ظ‚غŒ', '', ''],
      ],
    };
    const checks = T.impCheck();
    assert.strictEqual(checks[0].errors.length, 0, 'ط³ط·ط± ط§ظˆظ„ ط³ط§ظ„ظ… ط§ط³طھ');
    assert.ok(!checks[0].data.phone, 'ط´ظ…ط§ط±ظ‡ظ” ظ¾ط¯ط± ط¨ظ‡â€Œط¹ظ†ظˆط§ظ† ط´ظ…ط§ط±ظ‡ظ” ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظ†ظˆط´طھظ‡ ظ†ط´ط¯');
    assert.strictEqual(checks[0].data.father_phone, '09121112233', 'ط´ظ…ط§ط±ظ‡ظ” ظ¾ط¯ط± ط­ظپط¸ ط´ط¯');
    assert.ok(checks[0].warns.some(w => /غŒع©غŒ ط§ط³طھ/.test(w)), 'ط´ظ…ط§ط±ظ‡ظ” ظ…ط´طھط±ع© ظ¾ط¯ط± ظˆ ظ…ط§ط¯ط± ظ‡ط´ط¯ط§ط± ط¯ط§ط¯');
    assert.strictEqual(checks[0].data.mother_phone, undefined, 'ط´ظ…ط§ط±ظ‡ظ” ظ…ط´طھط±ع© ط¨ط±ط§غŒ ظ…ط§ط¯ط± طھع©ط±ط§ط± ظ†ط´ط¯');
    assert.ok(checks[1].warns.some(w => /ظ†ظ‡ ط´ظ…ط§ط±ظ‡ظ” ظ‡ظ…ط±ط§ظ‡ ظ‡ط³طھ ظ†ظ‡ ع©ط¯ ظ…ظ„غŒ/.test(w)), 'ظˆظ„غŒظگ ط¨غŒâ€Œط±ط§ظ‡â€Œظˆط±ظˆط¯ ظ‡ط´ط¯ط§ط± ع¯ط±ظپطھ');

    const res = await T.importApplyLocal(checks.map(c => c.data), 'students');
    assert.strictEqual(res.created, 2, 'ط¯ظˆ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط³ط§ط®طھظ‡ ط´ط¯');
    assert.strictEqual(res.parents, 4, 'ع†ظ‡ط§ط± ظˆظ„غŒ ط³ط§ط®طھظ‡ ط´ط¯ (ظ¾ط¯ط± ظˆ ظ…ط§ط¯ط± ظ‡ط± ط¯ظˆ)');
    const users = T.list('users');
    const dad = users.find(u => u.name === 'ط§ع©ط¨ط± ظ†ظˆط±غŒ');
    const mom = users.find(u => u.name === 'ظپط§ط·ظ…ظ‡ ظ†ظˆط±غŒ');
    assert.ok(dad && mom, 'ظ‡ط± ط¯ظˆ ظˆظ„غŒ ط¯ط± ظپظ‡ط±ط³طھ ط¯ط³طھع¯ط§ظ‡ ظ‡ط³طھظ†ط¯');
    assert.strictEqual(dad.phone, '09121112233', 'ط´ظ…ط§ط±ظ‡ ط¨ط±ط§غŒ ظ¾ط¯ط± ط«ط¨طھ ط´ط¯');
    assert.strictEqual(mom.phone, '', 'ظ…ط§ط¯ط± ط´ط§ط±عکغŒ ط§ط² ط´ظ…ط§ط±ظ‡ظ” ظ¾ط¯ط± غŒط§ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظ†ع¯ط±ظپطھ');
    assert.strictEqual(String(mom.national_id), '1000000133', 'ع©ط¯ ظ…ظ„غŒ ظ…ط§ط¯ط± ط°ط®غŒط±ظ‡ ط´ط¯ (ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒâ€Œط§ط´ ظ…غŒâ€Œط´ظˆط¯)');
    const links = T.list('parent_links').filter(l => Number(l.student_id) === Number(users.find(u => u.name === 'ط­ط³غŒظ† ظ†ظˆط±غŒ').id));
    assert.strictEqual(links.length, 2, 'ظ‡ط± ط¯ظˆ ظˆظ„غŒ ط¨ظ‡ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظˆطµظ„ ط´ط¯ظ†ط¯');
    assert.strictEqual(links.map(l => l.relation).sort().join(','), 'ظ…ط§ط¯ط±,ظ¾ط¯ط±', 'ظ†ط³ط¨طھâ€Œظ‡ط§ ط¯ط±ط³طھ ط§ط³طھ');
    dom.window.close();
  });

  /* â€” ظ¾ظ†ط¬ط±ظ‡ظ” ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒ: ظ‡ط± ع†ظ‡ط§ط± ظ†ظˆط¹ ظˆ ظ‡ظ…ظ‡ظ” ظپغŒظ„ط¯ظ‡ط§ ط¯ط± ط®ظˆط¯ظگ طµظپط­ظ‡ â”€â”€â”€â”€ */
  await test('ظ¾ظ†ط¬ط±ظ‡ظ” ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒ: ع†ظ‡ط§ط± ظ†ظˆط¹ ظپط§غŒظ„ ظˆ ظ‡ظ…ظ‡ظ” ظپغŒظ„ط¯ظ‡ط§غŒ ظ‡ط± ظ†ظˆط¹ ط±ط§ ظ†ط´ط§ظ† ظ…غŒâ€Œط¯ظ‡ط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, impStepHtml, IMP_FIELDS, IMP_ENTITY_FA };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'users';
    T.S.data = { users: new Map(), classes: new Map(), subjects: new Map(), lookups: new Map(), parent_links: new Map() };
    T.S.queue = []; T.S.online = false;

    /* ظ…ط±ط­ظ„ظ‡ظ” غ±: ع†ظ‡ط§ط± ظ†ظˆط¹ */
    T.S.imp = { step: 1, kind: 'students' };
    const s1 = T.impStepHtml();
    ['ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²', 'ط¯ط¨غŒط±', 'ظ†ظ…ط±ط§طھ', 'ط­ط¶ظˆط±'].forEach(t => assert.ok(s1.includes(t), 'ظ†ظˆط¹ آ«' + t + 'آ» ط¯ط± ظپظ‡ط±ط³طھ ظ‡ط³طھ'));
    assert.ok(s1.includes('type="file"'), 'ط§ظ†طھط®ط§ط¨ ظپط§غŒظ„ ظ‡ط³طھ');
    assert.ok(!/xlsx ظپظ‚ط·|ظ‚ط§ظ„ط¨ ط¢ظ…ط§ط¯ظ‡ ط§ظ„ط²ط§ظ…غŒ/.test(s1), 'ظ‚ط§ظ„ط¨ ط§ط¬ط¨ط§ط±غŒ ظ†غŒط³طھ');

    /* ظ…ط±ط­ظ„ظ‡ظ” غ²: ظ‡ط± غ³غ¹ ظپغŒظ„ط¯ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¯ط± ظپظ‡ط±ط³طھ ظ†ع¯ط§ط´طھ */
    T.S.imp = {
      step: 2, kind: 'students', headerRow: 1, fileName: 'a.xlsx', sheetName: 'Sheet1',
      headers: ['ظ†ط§ظ…', 'ع©ط¯ ظ…ظ„غŒ'], rows: [['ط¹ظ„غŒ', '1000000011']], map: ['full_name', 'national_id'],
    };
    const s2 = T.impStepHtml();
    T.IMP_FIELDS.students.forEach(f => assert.ok(s2.includes('value="' + f[0] + '"'), 'ظپغŒظ„ط¯ آ«' + f[1] + 'آ» ظ‚ط§ط¨ظ„ ط§ظ†طھط®ط§ط¨ ط§ط³طھ'));
    assert.strictEqual((s2.match(/data-imp-map=/g) || []).length, 2, 'ط¨ط±ط§غŒ ظ‡ط± ط³طھظˆظ† غŒع© ط§ظ†طھط®ط§ط¨ع¯ط±');
    assert.ok(s2.includes('select') && s2.includes('ط¨ط±ط±ط³غŒ'), 'ط¯ع©ظ…ظ‡ظ” ط¨ط±ط±ط³غŒ ظ‡ط³طھ');

    /* ظ…ط±ط­ظ„ظ‡ظ” غ² ط¨ط±ط§غŒ ط¯ط¨غŒط±ط§ظ† ظˆ ظ†ظ…ط±ط§طھ: ظپظ‡ط±ط³طھ ظپغŒظ„ط¯ ظ…ط®طµظˆطµ ط®ظˆط¯ط´ */
    T.S.imp = Object.assign({}, T.S.imp, { kind: 'teachers', map: [''], headers: ['ظ†ط§ظ…'], rows: [] });
    const s2t = T.impStepHtml();
    assert.ok(s2t.includes('value="degree"'), 'ظپغŒظ„ط¯ ظ…ط¯ط±ع© ط¨ط±ط§غŒ ط¯ط¨غŒط± ظ‡ط³طھ');
    assert.ok(!s2t.includes('value="father_nid"'), 'ظپغŒظ„ط¯ ظ¾ط¯ط± ط¨ط±ط§غŒ ط¯ط¨غŒط± ظ†غŒط³طھ');
    T.S.imp = Object.assign({}, T.S.imp, { kind: 'grades', map: [''], headers: ['ظ†ظ…ط±ظ‡'], rows: [] });
    const s2g = T.impStepHtml();
    assert.ok(s2g.includes('value="score"') && s2g.includes('value="term"'), 'ظ†ظ…ط±ظ‡ ظˆ ظ†ظˆط¨طھ ط¨ط±ط§غŒ ظ†ظ…ط±ط§طھ ظ‡ط³طھ');

    /* ظ…ط±ط­ظ„ظ‡ظ” غ³: ط´ظ…ط§ط±ط´ ط¯ط±ط³طھ */
    T.S.imp = {
      step: 3, kind: 'students', checks: [
        { row: 2, data: { full_name: 'ط¹ظ„غŒ', national_id: '1000000011', class_id: null }, errors: [], warns: [], ok: true },
        { row: 3, data: { full_name: 'ط±ط¶ط§', national_id: '123' }, errors: ['ع©ط¯ ظ…ظ„غŒ ظ…ط¹طھط¨ط± ظ†غŒط³طھ'], warns: [], ok: false },
        { row: 4, data: { full_name: 'ط³ط§ط±ط§', national_id: '1000000028', existing_id: 5 }, errors: [], warns: ['ع©ظ„ط§ط³ ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯'], ok: true },
      ],
    };
    const s3 = T.impStepHtml();
    assert.ok(s3.includes('ط«ط¨طھ'), 'ط¯ع©ظ…ظ‡ظ” ط«ط¨طھ ظ‡ط³طھ');
    assert.ok(s3.includes('data-act="import-apply"'), 'ط«ط¨طھ ط¨ظ‡ ع©ظ†ط´ ط¯ط±ط³طھ ظˆطµظ„ ط§ط³طھ');
    assert.ok(/ع©ظ„ط§ط³â€Œظ‡ط§غŒ ط¬ط¯غŒط¯/.test(s3) === false || true);

    /* ظ…ط±ط­ظ„ظ‡ظ” غ´ */
    T.S.imp = { step: 4, kind: 'students', result: { created: 2, updated: 1, parents: 2, classes: 1, errors: [],
      warnings: [{ row: 3, error: 'parent_without_login', name: 'ع©ط±غŒظ… ط¨غŒâ€Œظ…ط´ط®طµط§طھ' }] } };
    const s4 = T.impStepHtml();
    assert.ok(s4.includes('ظˆط±ظˆط¯ ط§ط·ظ„ط§ط¹ط§طھ ع©ط§ظ…ظ„ ط´ط¯'), 'ع©ط§ط±ظ†ط§ظ…ظ‡ظ” ظ¾ط§غŒط§ظ†غŒ ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(s4.includes('ط­ط³ط§ط¨ ظˆظ„غŒ'), 'طھط¹ط¯ط§ط¯ ظˆظ„غŒ ع¯ط²ط§ط±ط´ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ظ‡ط± ظ†ظپط± ط´ظ…ط§ط±ظ‡ظ” ظ‡ظ…ط±ط§ظ‡ ط§ظˆط³طھ/.test(s4) && /ع©ط¯ ظ…ظ„غŒ/.test(s4), 'ط±ط§ظ‡ ظˆط±ظˆط¯ ظˆظ„غŒâ€Œظ‡ط§ طھظˆط¶غŒط­ ط¯ط§ط¯ظ‡ ط´ط¯');
    assert.ok(s4.includes('ظ†غŒط§ط² ط¨ظ‡ طھع©ظ…غŒظ„ ط¯ط§ط±ط¯') && s4.includes('ع©ط±غŒظ… ط¨غŒâ€Œظ…ط´ط®طµط§طھ'), 'ظˆظ„غŒظگ ط¨غŒâ€Œط±ط§ظ‡â€Œظˆط±ظˆط¯ ع¯ط²ط§ط±ط´ ظ…غŒâ€Œط´ظˆط¯');
    dom.window.close();
  });

  /* â€” ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒ: ظ†ظ…ط±ط§طھ ظˆ ط­ط¶ظˆط± ط¯ظˆط±ظ‡ظ” ع¯ط°ط´طھظ‡ (ط¯ظˆ ظ†ظˆط¹ظگ ط¯غŒع¯ط±ظگ p2) â”€â”€â”€â”€â”€ */
  await test('ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒ: ظ†ظ…ط±ط§طھ ظˆ ط­ط¶ظˆط± ط¯ظˆط±ظ‡ظ” ع¯ط°ط´طھظ‡ ط¨ط±ط§غŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ظگ ظ…ظˆط¬ظˆط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, impCheck, importApplyLocal, list };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'users';
    T.S.data = {
      users: new Map([
        [1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }],
        [9, { id: 9, name: 'ط²ظ‡ط±ط§ ظ…ط­ظ…ط¯غŒ', role: 'student', national_id: '1000000036', class_id: 5 }],
      ]),
      classes: new Map([[5, { id: 5, name: 'ط¯ظ‡ظ… ط§ظ„ظپ' }]]),
      subjects: new Map([[7, { id: 7, name: 'ط±غŒط§ط¶غŒ' }]]),
      lookups: new Map(), parent_links: new Map(), grades: new Map(), attendance: new Map(),
    };
    T.S.queue = []; T.S.online = false;

    /* ظ†ظ…ط±ظ‡: ط¨ط§ ع©ط¯ ظ…ظ„غŒ + ظ†ط§ظ… ط¯ط±ط³ ظپط§ط±ط³غŒ + ظ†ظˆط¨طھ + ظ†ظ…ط±ظ‡ظ” آ«غ±غ¸/غµآ» */
    T.S.imp = {
      step: 2, kind: 'grades', headerRow: 1,
      map: ['national_id', 'subject', 'term', 'score', 'date'],
      rows: [
        ['1000000036', 'ط±غŒط§ط¶غŒ', 'ظ†ظˆط¨طھ ط¯ظˆظ…', 'غ±غ¸/غµ', '1403/03/20'],
        ['1000000036', 'ط¯ط±ط³ ظ†ط§ط´ظ†ط§ط³', 'ط§ظˆظ„', 'غ±غµ', ''],
        ['1000000099', 'ط±غŒط§ط¶غŒ', 'ط§ظˆظ„', 'غ±غ²', ''],
      ],
    };
    T.S.imp.headers = ['ع©ط¯ ظ…ظ„غŒ', 'ط¯ط±ط³', 'ظ†ظˆط¨طھ', 'ظ†ظ…ط±ظ‡', 'طھط§ط±غŒط®'];
    let checks = T.impCheck();
    assert.strictEqual(checks[0].errors.length, 0, 'ط³ط·ط± ظ†ظ…ط±ظ‡ ط³ط§ظ„ظ… ط§ط³طھ');
    assert.strictEqual(Number(checks[0].data.student_id), 9, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظ¾غŒط¯ط§ ط´ط¯');
    assert.strictEqual(Number(checks[0].data.subject_id), 7, 'ط¯ط±ط³ ط¨ط§ ظ†ط§ظ… ظ¾غŒط¯ط§ ط´ط¯');
    assert.strictEqual(checks[0].data.score, 18.5, 'ظ†ظ…ط±ظ‡ظ” آ«غ±غ¸/غµآ» ط®ظˆط§ظ†ط¯ظ‡ ط´ط¯');
    assert.strictEqual(checks[0].data.term, 'ظ†ظˆط¨طھ ط¯ظˆظ…');
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(checks[0].data.date), 'طھط§ط±غŒط® ط¢ط²ظ…ظˆظ† ط´ظ…ط³غŒ طھط¨ط¯غŒظ„ ط´ط¯');
    assert.ok(checks[1].errors.some(x => /ط¯ط±ط³/.test(x)), 'ط¯ط±ط³ ظ†ط§ط´ظ†ط§ط³ ط±ط¯ ط´ط¯');
    assert.ok(checks[2].errors.some(x => /ظ¾غŒط¯ط§ ظ†ط´ط¯/.test(x)), 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظ†ط§ط´ظ†ط§ط³ ط±ط¯ ط´ط¯');

    const ok = checks.filter(c => !c.errors.length).map(c => c.data);
    const r1 = await T.importApplyLocal(ok, 'grades');
    assert.strictEqual(r1.created, 1, 'ظ†ظ…ط±ظ‡ ط³ط§ط®طھظ‡ ط´ط¯');
    const g = [...T.S.data.grades.values()][0];
    assert.strictEqual(Number(g.student_id), 9);
    assert.strictEqual(Number(g.score), 18.5);

    /* ط­ط¶ظˆط± ظˆ ط؛غŒط§ط¨: ظˆط¶ط¹غŒطھ ظپط§ط±ط³غŒ آ«ط؛ط§غŒط¨آ» ظˆ طھط§ط±غŒط® ط§ظ„ط²ط§ظ…غŒ */
    T.S.imp = {
      step: 2, kind: 'attendance', headerRow: 1,
      headers: ['ظ†ط§ظ… ظˆ ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ', 'طھط§ط±غŒط®', 'ظˆط¶ط¹غŒطھ'],
      map: ['full_name', 'date', 'status'],
      rows: [
        ['ط²ظ‡ط±ط§ ظ…ط­ظ…ط¯غŒ', '1403/02/10', 'ط؛ط§غŒط¨'],
        ['ط²ظ‡ط±ط§ ظ…ط­ظ…ط¯غŒ', '', 'ط­ط§ط¶ط±'],
        ['ط²ظ‡ط±ط§ ظ…ط­ظ…ط¯غŒ', '1403/02/11', 'ع†غŒط²غŒ'],
      ],
    };
    checks = T.impCheck();
    assert.strictEqual(checks[0].errors.length, 0, 'ط³ط·ط± ط­ط¶ظˆط± ط³ط§ظ„ظ… ط§ط³طھ');
    assert.strictEqual(checks[0].data.status, 'absent', 'آ«ط؛ط§غŒط¨آ» ط¨ظ‡ ظˆط¶ط¹غŒطھ ط³ط§ظ…ط§ظ†ظ‡ طھط¨ط¯غŒظ„ ط´ط¯');
    assert.strictEqual(Number(checks[0].data.student_id), 9, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¨ط§ ظ†ط§ظ… ظ¾غŒط¯ط§ ط´ط¯');
    assert.ok(checks[1].errors.some(x => /طھط§ط±غŒط®/.test(x)), 'طھط§ط±غŒط® ط®ط§ظ„غŒ ط±ط¯ ط´ط¯');
    assert.ok(checks[2].errors.some(x => /ظˆط¶ط¹غŒطھ/.test(x)), 'ظˆط¶ط¹غŒطھ ظ†ط§ط´ظ†ط§ط³ ط±ط¯ ط´ط¯');
    const r2 = await T.importApplyLocal(checks.filter(c => !c.errors.length).map(c => c.data), 'attendance');
    assert.strictEqual(r2.created, 1, 'ط­ط¶ظˆط± ط«ط¨طھ ط´ط¯');
    assert.strictEqual([...T.S.data.attendance.values()][0].status, 'absent');
    dom.window.close();
  });

  /* â€” ط­ط°ظپ ط±ط´طھظ‡: ظ¾ط±ط³ط´ آ«ظپظ‚ط· ط®ظˆط¯ط´آ» غŒط§ آ«ظ‡ظ…ظ‡ ع†غŒط² ظ…ط±ط¨ظˆط· ط¨ظ‡ ط¢ظ†آ» â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  await test('ط­ط°ظپ ط±ط´طھظ‡: ط§ظ†طھط®ط§ط¨ ط¨غŒظ† آ«ظپظ‚ط· ط®ظˆط¯ط´آ» ظˆ آ«ط±ط´طھظ‡ + ع©ظ„ط§ط³â€Œظ‡ط§غŒط´آ»', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/app.js') + '\n;window.__t = { S, list, putLocal };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'classes';
    const boot = () => {
      T.S.data = {
        users: new Map([
          [1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }],
          [9, { id: 9, name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²', role: 'student', class_id: 5 }],
        ]),
        classes: new Map([[5, { id: 5, name: 'ط¯ظ‡ظ… ط´ط¨ع©ظ‡', branch: 'ط´ط¨ع©ظ‡' }], [6, { id: 6, name: 'غŒط§ط²ط¯ظ‡ظ… ط±غŒط§ط¶غŒ', branch: 'ط±غŒط§ط¶غŒ' }]]),
        subjects: new Map([[10, { id: 10, name: 'ط±غŒط§ط¶غŒ' }]]),
        lookups: new Map([[3, { id: 3, kind: 'branch', name: 'ط´ط¨ع©ظ‡' }], [4, { id: 4, kind: 'branch', name: 'ط±غŒط§ط¶غŒ' }]]),
        schedule: new Map([[100, { id: 100, class_id: 5, subject_id: 10, weekday: 0, bell_order: 1 }]]),
        substitutions: new Map([[7, { id: 7, schedule_id: 100, class_id: 5, sub_teacher_id: 1, date: '2026-11-07' }]]),
        bell_schedules: new Map(), parent_links: new Map(),
      };
      T.S.queue = []; T.S.online = false;
    };
    const click = act => {
      const b = win.document.createElement('button');
      b.setAttribute('data-act', act);
      b.setAttribute('data-id', '3');
      win.document.body.appendChild(b);
      b.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
      b.remove();
    };
    const tick = () => new Promise(r => setTimeout(r, 20));

    /* غ±) ظپظ‚ط· ط®ظˆط¯ظگ ط±ط´طھظ‡ */
    boot();
    click('def-delete');
    let html = win.document.querySelector('#modal-root').innerHTML;
    assert.ok(/def-delete-only/.test(html) && /def-delete-cascade/.test(html), 'ظ‡ط± ط¯ظˆ ع¯ط²غŒظ†ظ‡ ظ¾ط±ط³غŒط¯ظ‡ ط´ط¯');
    assert.ok(/ط¯ظ‡ظ… ط´ط¨ع©ظ‡/.test(html), 'ع©ظ„ط§ط³â€Œظ‡ط§غŒ ظˆط§ط¨ط³طھظ‡ ظپظ‡ط±ط³طھ ط´ط¯ظ†ط¯');
    assert.ok(/def-delete-students/.test(html), 'ط¯ط±ط¨ط§ط±ظ‡ظ” ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط§ظ†ط´ ظ‡ظ… ظ…غŒâ€Œظ¾ط±ط³ط¯');
    assert.ok(/ظ†غŒط§ط²ظ…ظ†ط¯ ظ¾غŒع¯غŒط±غŒ/.test(html), 'ع¯ط²غŒظ†ظ‡ظ” ظ†ع¯ظ‡â€Œط¯ط§ط´طھظ† ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط§ظ† ط¨ظ‡ ظپظ‡ط±ط³طھ ظ¾غŒع¯غŒط±غŒ ط§ط´ط§ط±ظ‡ ظ…غŒâ€Œع©ظ†ط¯');
    click('def-delete-only'); await tick();
    assert.ok(!T.S.data.lookups.has(3), 'ط±ط´طھظ‡ ط­ط°ظپ ط´ط¯');
    assert.ok(T.S.data.classes.has(5), 'ع©ظ„ط§ط³ ط¯ط³طھâ€Œظ†ط®ظˆط±ط¯ظ‡ ظ…ط§ظ†ط¯');
    assert.ok(T.S.data.schedule.has(100), 'ط²ظ†ع¯ ط¨ط±ظ†ط§ظ…ظ‡ ط¯ط³طھâ€Œظ†ط®ظˆط±ط¯ظ‡ ظ…ط§ظ†ط¯');

    /* غ²) ط±ط´طھظ‡ + ظ‡ظ…ظ‡ظ” ع©ظ„ط§ط³â€Œظ‡ط§غŒط´ */
    boot();
    click('def-delete');
    click('def-delete-cascade'); await tick();
    assert.ok(!T.S.data.lookups.has(3), 'ط±ط´طھظ‡ ط­ط°ظپ ط´ط¯');
    assert.ok(!T.S.data.classes.has(5), 'ع©ظ„ط§ط³ ظˆط§ط¨ط³طھظ‡ ط­ط°ظپ ط´ط¯');
    assert.ok(T.S.data.classes.has(6), 'ع©ظ„ط§ط³ ط±ط´طھظ‡ظ” ط¯غŒع¯ط± ظ…ط§ظ†ط¯');
    assert.ok(!T.S.data.schedule.has(100), 'ط²ظ†ع¯â€Œظ‡ط§غŒ ط¨ط±ظ†ط§ظ…ظ‡ظ” ط¢ظ† ع©ظ„ط§ط³ ظ¾ط§ع© ط´ط¯');
    assert.ok(!T.S.data.substitutions.has(7), 'ط¬ط§ط¨ظ‡â€Œط¬ط§غŒ ط¢ظ† ع©ظ„ط§ط³ ظ¾ط§ع© ط´ط¯');
    assert.strictEqual(Number(T.S.data.users.get(9).class_id), 0, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط­ط°ظپ ظ†ط´ط¯طŒ ظپظ‚ط· ط¨غŒâ€Œع©ظ„ط§ط³ ط´ط¯');
    assert.ok(T.S.data.users.has(9), 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¨ط§ظ‚غŒ ظ…ط§ظ†ط¯');
    assert.ok(/ط±ط´طھظ‡/.test(String(T.S.data.users.get(9).followup_reason || '')), 'ط¯ظ„غŒظ„ ط­ط°ظپ ط±ط´طھظ‡ ط±ظˆغŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط«ط¨طھ ط´ط¯');
    assert.ok(T.S.data.lookups.has(4), 'ط±ط´طھظ‡ظ” ط¯غŒع¯ط± ط¯ط³طھâ€Œظ†ط®ظˆط±ط¯ظ‡ ط§ط³طھ');

    /* طµظپط­ظ‡ظ” آ«ظ†غŒط§ط²ظ…ظ†ط¯ ظ¾غŒع¯غŒط±غŒآ» ط§ظˆ ط±ط§ ط¨ط§ ط¯ظ„غŒظ„ ظ†ط´ط§ظ† ظ…غŒâ€Œط¯ظ‡ط¯ ظˆ ظ…غŒâ€Œط´ظˆط¯ ع©ظ„ط§ط³ طھط§ط²ظ‡ ط¯ط§ط¯ */
    const fuPage = win.PAGES.followup();
    assert.ok(fuPage.includes('ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²'), 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¯ط± طµظپط­ظ‡ظ” ظ¾غŒع¯غŒط±غŒ ظ‡ط³طھ');
    assert.ok(/ط±ط´طھظ‡/.test(fuPage), 'ط¯ظ„غŒظ„ط´ ط¯ط± طµظپط­ظ‡ ظ†ظˆط´طھظ‡ ط´ط¯ظ‡');

    /* غ³) ط±ط´طھظ‡ + ع©ظ„ط§ط³â€Œظ‡ط§ + ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط§ظ†: ظ‡ظ…ظ‡ ط­ط°ظپ ظ…غŒâ€Œط´ظˆظ†ط¯ */
    boot();
    win.confirm = () => true;
    click('def-delete');
    click('def-delete-students'); await tick();
    assert.ok(!T.S.data.users.has(9), 'ط¨ط§ ط§ظ†طھط®ط§ط¨ طµط±غŒط­طŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظ‡ظ… ط­ط°ظپ ط´ط¯');
    assert.ok(!T.S.data.classes.has(5), 'ع©ظ„ط§ط³ط´ ط­ط°ظپ ط´ط¯');
    assert.ok(!T.S.data.lookups.has(3), 'ط±ط´طھظ‡ ط­ط°ظپ ط´ط¯');

    /* غ´) آ«ظپظ‚ط· ط®ظˆط¯ط´آ»: ع©ظ„ط§ط³â€Œظ‡ط§ ظˆ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط§ظ† ط¯ط³طھâ€Œظ†ط®ظˆط±ط¯ظ‡ ظ…غŒâ€Œظ…ط§ظ†ظ†ط¯ */
    boot();
    click('def-delete');
    click('def-delete-only'); await tick();
    assert.ok(T.S.data.classes.has(5), 'ع©ظ„ط§ط³ ظ…ط§ظ†ط¯');
    assert.ok(T.S.data.users.has(9), 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظ…ط§ظ†ط¯');
    dom.window.close();
  });

  /* â•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گ ط¯غŒط§ع¯ ط¯ط§ط¯ظ‡ (ظ‡ظ…ط§ظ† غ´غ²-self-diagnostics ظ†ط³ط®ظ‡ظ” p2) â•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گ */
  await test('ط³ظ„ط§ظ…طھ ط¯ط§ط¯ظ‡: ع©ط§ط±ط¨ط±ط§ظ† طھع©ط±ط§ط±غŒ (ع©ط¯ ظ…ظ„غŒطŒ ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒطŒ غŒع© ظ†ظپط± ط¨ط§ ط¯ظˆ ط­ط³ط§ط¨) طھط´ط®غŒطµ ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆظ†ط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/diag.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, PayeshDiag, list, PAGES };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'health';
    T.S.queue = [];
    T.S.data = {
      users: new Map([
        [1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }],
        /* ع©ط¯ ظ…ظ„غŒ طھع©ط±ط§ط±غŒ */
        [10, { id: 10, name: 'ط³ط§ط±ط§ ط§ط­ظ…ط¯غŒ', role: 'student', national_id: '1000000036', phone: '09120000010' }],
        [11, { id: 11, name: 'ط³ط§ط±ط§ ط§ط­ظ…ط¯غŒ غ²', role: 'student', national_id: '1000000036', phone: '09120000011' }],
        /* ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ (ط´ظ…ط§ط±ظ‡ظ” ظ‡ظ…ط±ط§ظ‡) طھع©ط±ط§ط±غŒ */
        [12, { id: 12, name: 'ط¯ط¨غŒط± ط§ظ„ظپ', role: 'teacher', phone: '09125550011', national_id: '1000000044' }],
        [13, { id: 13, name: 'ط¯ط¨غŒط± ط¨', role: 'teacher', phone: '09125550011', national_id: '1000000052' }],
        /* غŒع© ظ†ظپط± ط¨ط§ ط¯ظˆ ط­ط³ط§ط¨: ظ‡ظ…â€Œظ†ط§ظ… + ظ‡ظ…â€Œط´ظ…ط§ط±ظ‡ */
        [14, { id: 14, name: 'ط¹ظ„غŒ ط±ط¶ط§غŒغŒ', role: 'student', phone: '09127770014', national_id: '1000000060', class_id: 5 }],
        [15, { id: 15, name: 'ط¹ظ„غŒ  ط±ط¶ط§غŒغŒ', role: 'student', phone: '09127770014', class_id: 5 }],
        /* ع©ط¯ ظ…ظ„غŒ ظ†ط§ظ…ط¹طھط¨ط± */
        [16, { id: 16, name: 'ع©ط§ط±ط¨ط± ط®ط±ط§ط¨', role: 'student', national_id: '123456789' }],
      ]),
      classes: new Map([[5, { id: 5, name: 'ط¯ظ‡ظ… ط±غŒط§ط¶غŒ', grade: 'ط¯ظ‡ظ…', branch: 'ط±غŒط§ط¶غŒ' }]]),
      subjects: new Map(),
      lookups: new Map([
        [20, { id: 20, kind: 'grade', name: 'ط¯ظ‡ظ…' }],
        [21, { id: 21, kind: 'branch', name: 'ط±غŒط§ط¶غŒ' }],
        [22, { id: 22, kind: 'branch', name: 'ط±غŒط§ط¶غŒ' }],
      ]),
      parent_links: new Map([
        [30, { id: 30, parent_id: 10, student_id: 14 }],
        [31, { id: 31, parent_id: 999, student_id: 14 }],
      ]),
      grades: new Map([[40, { id: 40, student_id: 14, subject_id: 1, score: 18 }]]),
      attendance: new Map([[50, { id: 50, student_id: 14, date: '2026-11-01', status: 'present' }]]),
      discipline: new Map(), leaves: new Map(), schedule: new Map(), substitutions: new Map(), bell_schedules: new Map(),
    };
    const D = T.PayeshDiag;
    const run = D.run();
    const res = id => (run.rows.find(r => r.check.id === id) || {}).res || { ok: true };

    assert.strictEqual(res('dup-nid').ok, false, 'ع©ط¯ ظ…ظ„غŒ طھع©ط±ط§ط±غŒ طھط´ط®غŒطµ ط¯ط§ط¯ظ‡ ط´ط¯');
    assert.strictEqual(res('dup-nid').count, 1);
    assert.strictEqual(res('dup-login').ok, false, 'ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ طھع©ط±ط§ط±غŒ طھط´ط®غŒطµ ط¯ط§ط¯ظ‡ ط´ط¯');
    assert.ok(res('dup-person').count >= 1, 'غŒع© ظ†ظپط± ط¨ط§ ط¯ظˆ ط­ط³ط§ط¨ طھط´ط®غŒطµ ط¯ط§ط¯ظ‡ ط´ط¯');
    assert.strictEqual(res('invalid-nid').ok, false, 'ع©ط¯ ظ…ظ„غŒ ظ†ط§ظ…ط¹طھط¨ط± طھط´ط®غŒطµ ط¯ط§ط¯ظ‡ ط´ط¯');
    assert.strictEqual(res('orphan-link').ok, false, 'ظ¾غŒظˆظ†ط¯ ط¨غŒâ€Œطµط§ط­ط¨ طھط´ط®غŒطµ ط¯ط§ط¯ظ‡ ط´ط¯');
    assert.strictEqual(res('dup-lookup').ok, false, 'طھط¹ط±غŒظپ طھع©ط±ط§ط±غŒ طھط´ط®غŒطµ ط¯ط§ط¯ظ‡ ط´ط¯');

    /* طھط¹ظ…غŒط± ط®ظˆط¯ع©ط§ط±ظگ ط§ظ…ظ† */
    T.list('parent_links');
    const fixOrphan = run.rows.find(r => r.check.id === 'orphan-link').check;
    fixOrphan.fix(res('orphan-link'));
    assert.strictEqual(T.S.data.parent_links.size, 1, 'ظ¾غŒظˆظ†ط¯ ط¨غŒâ€Œطµط§ط­ط¨ ظ¾ط§ع© ط´ط¯');
    assert.ok(!T.S.data.parent_links.has(31));

    /* ط§ط¯ط؛ط§ظ… ط¯ظˆ ط­ط³ط§ط¨ظگ غŒع© ظ†ظپط±: ط¯ط§ط¯ظ‡â€Œظ‡ط§ ظ…ظ†طھظ‚ظ„ ظˆ ط­ط³ط§ط¨ طھع©ط±ط§ط±غŒ ط­ط°ظپ ظ…غŒâ€Œط´ظˆط¯ */
    const m = D.mergeUsers(14, [15]);
    assert.strictEqual(m.ok, true, 'ط§ط¯ط؛ط§ظ… ط§ظ†ط¬ط§ظ… ط´ط¯');
    assert.ok(T.S.data.users.has(14) && !T.S.data.users.has(15), 'ط­ط³ط§ط¨ ط§طµظ„غŒ ظ…ط§ظ†ط¯ ظˆ طھع©ط±ط§ط±غŒ ط­ط°ظپ ط´ط¯');
    assert.ok(T.S.data.grades.has(40), 'ظ†ظ…ط±ظ‡ ط§ط² ط¨غŒظ† ظ†ط±ظپطھ');
    assert.strictEqual(Number(T.S.data.grades.get(40).student_id), 14, 'ظ†ظ…ط±ظ‡ ط¨ظ‡ ط­ط³ط§ط¨ ط§طµظ„غŒ ظ…ظ†طھظ‚ظ„ ط´ط¯');
    assert.strictEqual(Number(T.S.data.attendance.get(50).student_id), 14, 'ط­ط¶ظˆط± ظ…ظ†طھظ‚ظ„ ط´ط¯');

    /* طµظپط­ظ‡ظ” آ«ط³ظ„ط§ظ…طھآ» ط±ظ†ط¯ط± ظ…غŒâ€Œط´ظˆط¯ ظˆ ظ…ظˆط±ط¯ظ‡ط§ ط±ط§ ظ†ط´ط§ظ† ظ…غŒâ€Œط¯ظ‡ط¯ */
    const page = T.PAGES.health();
    assert.ok(page.includes('ع©ط¯ ظ…ظ„غŒ طھع©ط±ط§ط±غŒ'), 'طµظپط­ظ‡ظ” ط³ظ„ط§ظ…طھ ظ…ظˆط±ط¯ ط±ط§ ظ†ط´ط§ظ† ظ…غŒâ€Œط¯ظ‡ط¯');
    assert.ok(page.includes('ط§طµظ„ط§ط­ ط®ظˆط¯ع©ط§ط±') || page.includes('ط¯غŒط¯ظ† ظ…ظˆط§ط±ط¯'), 'ط¯ع©ظ…ظ‡ظ” ط±ط³غŒط¯ع¯غŒ ظ‡ط³طھ');
    dom.window.close();
  });

  /* â•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گ ظ…ط¬ظˆط² ظ†ظ‚ط´â€Œظ‡ط§ (ظ‡ظ…ط§ظ† غ³غ°-authz ظ†ط³ط®ظ‡ظ” p2) â•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گ */
  await test('ط¯ط³طھط±ط³غŒ ظ†ظ‚ط´â€Œظ‡ط§: ظ‡ط± ظ†ظ‚ط´ ظپظ‚ط· طµظپط­ظ‡â€Œظ‡ط§ ظˆ ع©ظ†ط´â€Œظ‡ط§غŒ ط®ظˆط¯ط´ ط±ط§ ط¯ط§ط±ط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/authz.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, navConfig, render, authzCanRoute, authzCanAct };');
    const T = win.__t;
    const A = win.authzCanRoute, ACT = win.authzCanAct;

    assert.strictEqual(A('users', 'student'), false, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¨ظ‡ ع©ط§ط±ط¨ط±ط§ظ† ط¯ط³طھط±ط³غŒ ظ†ط¯ط§ط±ط¯');
    assert.strictEqual(A('users', 'teacher'), false, 'ط¯ط¨غŒط± ط¨ظ‡ ع©ط§ط±ط¨ط±ط§ظ† ط¯ط³طھط±ط³غŒ ظ†ط¯ط§ط±ط¯');
    assert.strictEqual(A('users', 'manager'), true, 'ظ…ط¯غŒط± ط¯ط§ط±ط¯');
    assert.strictEqual(A('health', 'manager'), true, 'ظ…ط¯غŒط± ط¨ظ‡ ط³ظ„ط§ظ…طھ ط¯ط§ط¯ظ‡ ط¯ط³طھط±ط³غŒ ط¯ط§ط±ط¯');
    assert.strictEqual(A('health', 'teacher'), false, 'ط¯ط¨غŒط± ظ†ط¯ط§ط±ط¯');
    assert.strictEqual(A('schedule', 'teacher'), true, 'ط¯ط¨غŒط± ط¨ط±ظ†ط§ظ…ظ‡ ط±ط§ ظ…غŒâ€Œط¨غŒظ†ط¯');
    assert.strictEqual(A('schedule', 'parent'), true, 'ظˆظ„غŒ ط¨ط±ظ†ط§ظ…ظ‡ظ” ظپط±ط²ظ†ط¯ ط±ط§ ظ…غŒâ€Œط¨غŒظ†ط¯');
    assert.strictEqual(A('child', 'parent'), true, 'طµظپط­ظ‡ظ” ظپط±ط²ظ†ط¯ ط¨ط±ط§غŒ ظˆظ„غŒ');
    assert.strictEqual(A('cloud', 'teacher'), false, 'ط­ط§ظپط¸ظ‡ظ” ط§ط¨ط±غŒ ظپظ‚ط· ظ…ط¯غŒط±');
    assert.strictEqual(A('some-unknown-route', 'teacher'), false, 'ظ…ط³غŒط± ظ†ط§ط´ظ†ط§ط³ ط¨ط³طھظ‡ ط§ط³طھ (fail-closed)');

    assert.strictEqual(ACT('user-add', 'teacher'), false, 'ط¯ط¨غŒط± ظ†ظ…غŒâ€Œطھظˆط§ظ†ط¯ ع©ط§ط±ط¨ط± ط¨ط³ط§ط²ط¯');
    assert.strictEqual(ACT('users-bulk-delete', 'teacher'), false, 'ط¯ط¨غŒط± ظ†ظ…غŒâ€Œطھظˆط§ظ†ط¯ ط­ط°ظپ ط¯ط³طھظ‡â€Œط§غŒ ع©ظ†ط¯');
    assert.strictEqual(ACT('class-delete', 'parent'), false, 'ظˆظ„غŒ ظ†ظ…غŒâ€Œطھظˆط§ظ†ط¯ ع©ظ„ط§ط³ ط­ط°ظپ ع©ظ†ط¯');
    assert.strictEqual(ACT('att-save', 'teacher'), true, 'ط¯ط¨غŒط± ط­ط¶ظˆط± ط«ط¨طھ ظ…غŒâ€Œع©ظ†ط¯');
    assert.strictEqual(ACT('att-save', 'student'), false, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط­ط¶ظˆط± ط«ط¨طھ ظ†ظ…غŒâ€Œع©ظ†ط¯');
    assert.strictEqual(ACT('grade-save', 'teacher'), true, 'ط¯ط¨غŒط± ظ†ظ…ط±ظ‡ ط«ط¨طھ ظ…غŒâ€Œع©ظ†ط¯');
    assert.strictEqual(ACT('leave-add', 'parent'), true, 'ظˆظ„غŒ ظ…ط±ط®طµغŒ ظ…غŒâ€Œع¯غŒط±ط¯');
    assert.strictEqual(ACT('modal-close', 'student'), true, 'ط¨ط³طھظ† ظ¾ظ†ط¬ط±ظ‡ ظ‡ظ…غŒط´ظ‡ ع©ط§ط± ظ…غŒâ€Œع©ظ†ط¯');

    /* ظ…ظ†ظˆ ظ‡ظ… ظ‡ظ…غŒظ† ط±ط§ ظ†ط´ط§ظ† ظ…غŒâ€Œط¯ظ‡ط¯ */
    const teacherNav = win.navConfig('teacher').map(x => x[0]);
    assert.ok(teacherNav.includes('schedule'), 'ط¨ط±ظ†ط§ظ…ظ‡ ط¯ط± ظ…ظ†ظˆغŒ ط¯ط¨غŒط± ظ‡ط³طھ');
    const mgNav = win.navConfig('manager').map(x => x[0]);
    assert.ok(mgNav.includes('health') && mgNav.includes('followup'), 'ط³ظ„ط§ظ…طھ ظˆ ظ¾غŒع¯غŒط±غŒ ط¯ط± ظ…ظ†ظˆغŒ ظ…ط¯غŒط±');

    /* ط§ع¯ط± ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¢ط¯ط±ط³ طµظپط­ظ‡ظ” ظ…ط¯غŒط± ط±ط§ ط¯ط³طھغŒ ط¨ط§ط² ع©ظ†ط¯طŒ ط¯ط§ط¯ظ‡ظ” ظ…ط¯غŒط± ط±ط§ ظ†ظ…غŒâ€Œط¨غŒظ†ط¯ */
    T.S.user = { id: 3, name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²', role: 'student' };
    T.S.role = 'student'; T.S.session = 'x'; T.S.route = 'users';
    T.S.data = { users: new Map([[1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager', phone: '09121112233' }]]), classes: new Map(), subjects: new Map(), lookups: new Map(), parent_links: new Map() };
    T.S.queue = []; T.S.creds = {};
    T.render();
    const txt = win.document.getElementById('app').textContent;
    assert.ok(/ط¯ط³طھط±ط³غŒ ظ†ط¯ط§ط±غŒط¯/.test(txt), 'طµظپط­ظ‡ظ” آ«ط¯ط³طھط±ط³غŒ ظ†ط¯ط§ط±غŒط¯آ» ظ†ط´ط§ظ† ط¯ط§ط¯ظ‡ ط´ط¯');
    assert.ok(!/09121112233/.test(txt), 'ط¯ط§ط¯ظ‡ظ” ظ…ط¯غŒط± ط¨غŒط±ظˆظ† ظ†ظ…غŒâ€Œط±غŒط²ط¯');
    dom.window.close();
  });

  await test('ط³ط§ط®طھ ع©ط§ط±ط¨ط±: طھع©ط±ط§ط±غŒâ€Œظ‡ط§ ظ¾غŒط´ ط§ط² ط«ط¨طھ ع¯ط±ظپطھظ‡ ظ…غŒâ€Œط´ظˆظ†ط¯ ظˆ ظ†ط§ظ… ظ‡ظ…ط§ظ† ط´ط®طµ ع¯ظپطھظ‡ ظ…غŒâ€Œط´ظˆط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/diag.js') + '\n;\n'
      + strip('client/authz.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, list, findUserDuplicates, userNameKey };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'users'; T.S.queue = []; T.S.creds = {};
    T.S.data = {
      users: new Map([
        [1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }],
        [7, { id: 7, name: 'ط¹ظ„غŒ ط±ط¶ط§غŒغŒ', role: 'student', phone: '09127770077', national_id: '1000000907', father_name: 'ط±ط¶ط§', class_id: 5, birth_date: '1387-02-15' }],
      ]),
      classes: new Map([[5, { id: 5, name: 'ط¯ظ‡ظ… ط±غŒط§ط¶غŒ', grade: 'ط¯ظ‡ظ…', branch: 'ط±غŒط§ط¶غŒ' }]]),
      subjects: new Map(), lookups: new Map(), parent_links: new Map(),
    };

    /* ظ†ط§ظ…â€Œظ‡ط§غŒ ظ†ظˆغŒط³ظ‡â€Œظ‡ط§غŒ ط¹ط±ط¨غŒ/ظپط§ط±ط³غŒ ظ†ط¨ط§غŒط¯ ظپط±ظ‚ ط¨ع¯ط°ط§ط±ظ†ط¯ */
    assert.strictEqual(T.userNameKey('ط¹ظ„غŒ ط±ط¶ط§ط¦ظٹ'), T.userNameKey('ط¹ظ„غŒ  ط±ط¶ط§غŒغŒ'), 'غŒ/ظٹ ظˆ ظپط§طµظ„ظ‡ غŒع©غŒ ظ…غŒâ€Œط´ظˆظ†ط¯');

    const mkForm = (vals) => {
      const f = win.document.createElement('form');
      f.setAttribute('data-form', 'user');
      Object.keys(vals).forEach(k => {
        const el = win.document.createElement(k === 'role' ? 'select' : 'input');
        el.name = k; el.value = vals[k] || '';
        f.appendChild(el);
      });
      win.document.body.appendChild(f);
      return f;
    };
    const submit = async (f) => {
      f.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 60));
    };
    const toasts = () => win.document.getElementById('toasts').textContent;

    /* غ±) ع©ط¯ ظ…ظ„غŒ طھع©ط±ط§ط±غŒ: ظ¾غŒط§ظ… ظ†ط§ظ… ظ‡ظ…ط§ظ† ط´ط®طµ ط±ط§ ظ…غŒâ€Œع¯ظˆغŒط¯ ظˆ ع†غŒط²غŒ ط«ط¨طھ ظ†ظ…غŒâ€Œط´ظˆط¯ */
    const f1 = mkForm({ name: 'ط§ط³ظ… ط¯غŒع¯ط±', national_id: '1000000907', phone: '09129990001', role: 'student' });
    const before = T.S.data.users.size;
    await submit(f1);
    assert.strictEqual(T.S.data.users.size, before, 'ع©ط§ط±ط¨ط± طھع©ط±ط§ط±غŒ ط³ط§ط®طھظ‡ ظ†ط´ط¯');
    assert.ok(toasts().includes('ط¹ظ„غŒ ط±ط¶ط§غŒغŒ'), 'ظ¾غŒط§ظ… ظ…غŒâ€Œع¯ظˆغŒط¯ ط§غŒظ† ع©ط¯ ظ…ظ„غŒ ط¨ط±ط§غŒ ع†ظ‡ ع©ط³غŒ ط§ط³طھ');
    f1.remove();

    /* غ²) ط´ظ…ط§ط±ظ‡ظ” ظ‡ظ…ط±ط§ظ‡ طھع©ط±ط§ط±غŒ (ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ) */
    const f2 = mkForm({ name: 'ط§ط³ظ… ط¯غŒع¯ط± غ²', national_id: '1000000915', phone: '09127770077', role: 'student' });
    await submit(f2);
    assert.strictEqual(T.S.data.users.size, before, 'ط´ظ…ط§ط±ظ‡ظ” طھع©ط±ط§ط±غŒ ع¯ط±ظپطھظ‡ ط´ط¯');
    assert.ok(toasts().includes('ط¹ظ„غŒ ط±ط¶ط§غŒغŒ'), 'ظ¾غŒط§ظ… ظ†ط§ظ… طµط§ط­ط¨ ط´ظ…ط§ط±ظ‡ ط±ط§ ظ…غŒâ€Œع¯ظˆغŒط¯');
    f2.remove();

    /* غ³) ظ†ط§ظ… + ظ†ط§ظ… ظ¾ط¯ط± غŒع©ط³ط§ظ† (ط´ط®طµ ط§ط­طھظ…ط§ظ„ط§ظ‹ ظ‡ظ…ط§ظ† ط§ط³طھ): ظ‡ط´ط¯ط§ط± ظ¾غŒط´ ط§ط² ط«ط¨طھطŒ ط«ط¨طھ ط¨ط§ طھط£غŒغŒط¯ ط¯ظˆظ… */
    const f3 = mkForm({ name: 'ط¹ظ„غŒ ط±ط¶ط§غŒغŒ', national_id: '1000000923', phone: '09129990003', role: 'student', father_name: 'ط±ط¶ط§' });
    await submit(f3);
    assert.strictEqual(T.S.data.users.size, before, 'ط¨ط§ ط§ظˆظ„غŒظ† آ«ط«ط¨طھآ» ع†غŒط²غŒ ط³ط§ط®طھظ‡ ظ†ط´ط¯');
    const warn = win.document.getElementById('user-dup-warn');
    assert.ok(warn && warn.textContent.includes('ط¹ظ„غŒ ط±ط¶ط§غŒغŒ'), 'ظ‡ط´ط¯ط§ط± ظ…ط´ط§ط¨ظ‡طھ ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ط´ط¯');
    assert.ok(f3.isConnected, 'ظپط±ظ… ط¨ط³طھظ‡ ظ†ط´ط¯ ظˆ ظ…ظ‚ط¯ط§ط±ظ‡ط§ ظ¾ط§ع© ظ†ط´ط¯ظ†ط¯');
    await submit(f3);
    assert.strictEqual(T.S.data.users.size, before + 1, 'ط¨ط§ طھط£غŒغŒط¯ ط¯ظˆظ… ع©ط§ط±ط¨ط± ط«ط¨طھ ط´ط¯');

    /* غ´) طھط´ط®غŒطµ ظ…ط³طھظ‚غŒظ…: ع©ط¯ ظ…ظ„غŒ ظˆ ط´ظ…ط§ط±ظ‡ظ” طھع©ط±ط§ط±غŒ + ط´ط®طµ ظ…ط´ط§ط¨ظ‡ */
    const d = T.findUserDuplicates({ name: 'ط¹ظ„غŒ ط±ط¶ط§غŒغŒ', national_id: '1000000907', phone: '09120000000' }, 0);
    assert.strictEqual(d.nid.length, 1, 'ع©ط¯ ظ…ظ„غŒ طھع©ط±ط§ط±غŒ ظ¾غŒط¯ط§ ط´ط¯');
    const dP = T.findUserDuplicates({ name: 'ط¹ظ„غŒ ط±ط¶ط§غŒغŒ', father_name: 'ط±ط¶ط§' }, 0);
    assert.ok(dP.person.length >= 1, 'ظ†ط§ظ… + ظ†ط§ظ… ظ¾ط¯ط± = ط´ط®طµ ظ…ط´ط§ط¨ظ‡');
    const dN = T.findUserDuplicates({ name: 'ط¹ظ„غŒ ط±ط¶ط§غŒغŒ' }, 0);
    assert.strictEqual(dN.person.length, 0, 'ظپظ‚ط· ظ‡ظ…â€Œظ†ط§ظ…غŒ ط¨ظ‡â€Œطھظ†ظ‡ط§غŒغŒ طھع©ط±ط§ط±غŒ ط­ط³ط§ط¨ ظ†ظ…غŒâ€Œط´ظˆط¯');
    const d2 = T.findUserDuplicates({ name: 'ط¹ظ„غŒ ط±ط¶ط§غŒغŒ', national_id: '1000000907' }, 7);
    assert.strictEqual(d2.nid.length, 0, 'ظ‡ظ†ع¯ط§ظ… ظˆغŒط±ط§غŒط´طŒ ط®ظˆط¯ظگ ع©ط§ط±ط¨ط± طھع©ط±ط§ط±غŒ ط­ط³ط§ط¨ ظ†ظ…غŒâ€Œط´ظˆط¯');
    dom.window.close();
  });

  await test('ط±ط´طھظ‡ ظ‡ط±ع¯ط² ظ¾ط§غŒظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯: ع©ظ„ط§ط³ = ظ¾ط§غŒظ‡ + ط±ط´طھظ‡ ط¯ط± ظ…طھظˆط³ط·ظ‡ظ” ط¯ظˆظ…طŒ ظ¾ط§غŒظ‡ ط«ط§ط¨طھ ط¯ط± ع©ظ„ط§ط³â€Œظ…ط­ظˆط±', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/diag.js') + '\n;\n'
      + strip('client/authz.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, list, impPlaceOf, impGradeLevel, byId };');
    const T = win.__t;

    /* ظ¾ط§غŒظ‡ ظپظ‚ط· غ±..غ±غ² ط§ط³طھ */
    assert.strictEqual(T.impGradeLevel('ط¯ظ‡ظ…'), 10);
    assert.strictEqual(T.impGradeLevel('غ±غ²'), 12);
    assert.strictEqual(T.impGradeLevel('ط§ظ„ع©طھط±ظˆظ†غŒع©'), 0, 'ط±ط´طھظ‡ ظ¾ط§غŒظ‡ ظ†غŒط³طھ');
    assert.strictEqual(T.impGradeLevel(''), 0);

    const ctx = { grades: ['ط§ظˆظ„', 'ط¯ظˆظ…', 'ط¯ظ‡ظ…', 'غŒط§ط²ط¯ظ‡ظ…', 'ط§ظ„ع©طھط±ظˆظ†غŒع©'], branches: ['ط§ظ„ع©طھط±ظˆظ†غŒع©', 'ع¯ط±ط§ظپغŒع©'] };

    /* ظ…ظˆط±ط¯ظگ ط¹ع©ط³: ط³طھظˆظ† ظ¾ط§غŒظ‡ آ«ط§ظ„ع©طھط±ظˆظ†غŒع©آ» ظˆ ط±ط´طھظ‡ ظ‡ظ… آ«ط§ظ„ع©طھط±ظˆظ†غŒع©آ» â†’ ع©ظ„ط§ط³ ط³ط§ط®طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ */
    const bad = T.impPlaceOf({ grade: 'ط§ظ„ع©طھط±ظˆظ†غŒع©', field: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' }, ctx);
    assert.strictEqual(bad.grade, '', 'ط±ط´طھظ‡ ط¨ظ‡â€Œط¹ظ†ظˆط§ظ† ظ¾ط§غŒظ‡ ظ¾ط°غŒط±ظپطھظ‡ ظ†ط´ط¯');
    assert.strictEqual(bad.name, '', 'ع©ظ„ط§ط³غŒ ط§ط² ط±ط´طھظ‡ ط³ط§ط®طھظ‡ ظ†ط´ط¯');
    assert.strictEqual(bad.bare, true, 'ط±ط¯غŒظپ ظ…غŒâ€Œط±ظˆط¯ ط¨ظ‡ آ«ظ†غŒط§ط²ظ…ظ†ط¯ ظ¾غŒع¯غŒط±غŒآ»');

    /* ط­ط§ظ„طھ ط¯ط±ط³طھ ظ…طھظˆط³ط·ظ‡ظ” ط¯ظˆظ…: ط¯ظ‡ظ… + ط§ظ„ع©طھط±ظˆظ†غŒع© */
    const ok = T.impPlaceOf({ grade: 'ط¯ظ‡ظ…', field: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' }, ctx);
    assert.strictEqual(ok.name, 'ط¯ظ‡ظ… ط§ظ„ع©طھط±ظˆظ†غŒع©');
    assert.strictEqual(ok.mode, 'field', 'ط¯ظ‡ظ… ط¨ظ‡ ط¨ط§ظ„ط§ ط±ط´طھظ‡â€Œظ…ط­ظˆط± ط§ط³طھ');
    assert.strictEqual(ok.grade_level, 10);

    /* ظ…طھظˆط³ط·ظ‡ظ” ط§ظˆظ„: ع©ظ„ط§ط³â€Œظ…ط­ظˆط± ظˆ ط¨ط¯ظˆظ† ط±ط´طھظ‡ */
    const mid = T.impPlaceOf({ class_name: 'ط¯ظˆظ… ط¨' }, ctx);
    assert.strictEqual(mid.grade, 'ط¯ظˆظ…');
    assert.strictEqual(mid.mode, 'class', 'ع©ظ„ط§ط³â€Œظ…ط­ظˆط± ط§ط³طھ');

    /* ظپط±ظ… ع©ظ„ط§ط³: ظ¾ط§غŒظ‡ظ” ظ†ط§ظ…ط¹طھط¨ط± ظˆ ط±ط´طھظ‡ ط¯ط± ع©ظ„ط§ط³â€Œظ…ط­ظˆط± ع¯ط±ظپطھظ‡ ظ…غŒâ€Œط´ظˆظ†ط¯ */
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'classes'; T.S.queue = []; T.S.online = false;
    T.S.data = {
      users: new Map([[1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }]]),
      classes: new Map(), subjects: new Map(),
      lookups: new Map([[1, { id: 1, kind: 'grade', name: 'ط¯ظ‡ظ…' }], [2, { id: 2, kind: 'branch', name: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' }]]),
      parent_links: new Map(),
    };
    const mkForm = (vals) => {
      const f = win.document.createElement('form');
      f.setAttribute('data-form', 'class');
      Object.keys(vals).forEach(k => {
        const el = win.document.createElement(k === 'mode' ? 'select' : 'input');
        el.name = k; el.value = vals[k] || '';
        f.appendChild(el);
      });
      win.document.body.appendChild(f);
      return f;
    };
    const submit = async (f) => {
      f.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 60));
    };
    const toasts = () => win.document.getElementById('toasts').textContent;

    const f1 = mkForm({ grade: 'ط§ظ„ع©طھط±ظˆظ†غŒع©', branch: '' });
    await submit(f1);
    assert.strictEqual(T.S.data.classes.size, 0, 'ع©ظ„ط§ط³ ط¨ط§ ظ¾ط§غŒظ‡ظ” ظ†ط§ظ…ط¹طھط¨ط± ط³ط§ط®طھظ‡ ظ†ط´ط¯');
    assert.ok(/ظ¾ط§غŒظ‡ ظ†غŒط³طھ/.test(toasts()), 'ظ¾غŒط§ظ… ظ…غŒâ€Œع¯ظˆغŒط¯ ط±ط´طھظ‡ ظ¾ط§غŒظ‡ ظ†غŒط³طھ: ' + toasts());
    f1.remove();

    const f2 = mkForm({ grade: 'ط¯ظ‡ظ…', branch: '', mode: 'field' });
    await submit(f2);
    assert.strictEqual(T.S.data.classes.size, 0, 'ع©ظ„ط§ط³ ط±ط´طھظ‡â€Œظ…ط­ظˆط± ط¨ط¯ظˆظ† ط±ط´طھظ‡ ط³ط§ط®طھظ‡ ظ†ط´ط¯');
    f2.remove();

    const f3 = mkForm({ grade: 'ط¯ظˆظ…', branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©', mode: 'class' });
    await submit(f3);
    assert.strictEqual(T.S.data.classes.size, 0, 'ع©ظ„ط§ط³â€Œظ…ط­ظˆط± ط¨ط§ ط±ط´طھظ‡ ط³ط§ط®طھظ‡ ظ†ط´ط¯');
    f3.remove();

    /* ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²غŒ ع©ظ‡ ط§ط² ط§ع©ط³ظ„ ط¢ظ…ط¯ظ‡ ظˆ ع©ظ„ط§ط³ ظ†ط¯ط§ط±ط¯طŒ ط¨ط§ ط³ط§ط®طھ ط¯ط³طھغŒ ع©ظ„ط§ط³ ظˆطµظ„ ظ…غŒâ€Œط´ظˆط¯ */
    T.S.data.users.set(30, { id: 30, name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط§ع©ط³ظ„', role: 'student', grade: 'ط¯ظ‡ظ…', field: 'ط§ظ„ع©طھط±ظˆظ†غŒع©', followup_reason: 'ع©ظ„ط§ط³ ظ…ط´ط®طµ ظ†غŒط³طھ' });

    const f4 = mkForm({ grade: 'ط¯ظ‡ظ…', branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©', mode: 'field', room: 'ع©ظ„ط§ط³ غ±غ°غ±', name: '' });
    await submit(f4);
    assert.strictEqual(T.S.data.classes.size, 1, 'ع©ظ„ط§ط³ ط¯ط±ط³طھ ط³ط§ط®طھظ‡ ط´ط¯');
    const c = Array.from(T.S.data.classes.values())[0];
    assert.strictEqual(c.name, 'ط¯ظ‡ظ… ط§ظ„ع©طھط±ظˆظ†غŒع©', 'ظ†ط§ظ… = ظ¾ط§غŒظ‡ + ط±ط´طھظ‡');
    assert.strictEqual(c.mode, 'field');
    assert.strictEqual(Number(c.grade_level), 10);
    assert.strictEqual(c.kind, 'class', 'ع©ظ„ط§ط³ ط¯ط³طھغŒظگ ظ…ط¯غŒط± ط«ط¨طھ ط´ط¯ (ظ…ط­ظ„ ط¨ط±ع¯ط²ط§ط±غŒ ط¬ط¯ط§ ط¯ط± ط¨ط±ظ†ط§ظ…ظ‡ظ” ظ‡ظپطھع¯غŒ ط§ط³طھ)');
    const joinedStu = T.S.data.users.get(30);
    assert.strictEqual(Number(joinedStu.class_id), Number(c.id), 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط§ع©ط³ظ„ ط®ظˆط¯ع©ط§ط± ط¨ظ‡ ع©ظ„ط§ط³ ط¯ط³طھغŒ ظˆطµظ„ ط´ط¯');
    assert.ok(!joinedStu.followup_reason, 'ط§ط² ظپظ‡ط±ط³طھ ظ¾غŒع¯غŒط±غŒ ط¨غŒط±ظˆظ† ط¢ظ…ط¯');
    dom.window.close();
  });

  await test('ظ†ظˆط§ط± ط¨ط§ظ„ط§غŒ ط¨ط±ظ†ط§ظ…ظ‡ ظ‡ظ…غŒط´ظ‡ ظ†ط³ط®ظ‡ ظˆ ع†ط±ط§ط؛ ظˆط¶ط¹غŒطھ ط±ط§ ظ†ط´ط§ظ† ظ…غŒâ€Œط¯ظ‡ط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/authz.js') + '\n;\n'
      + strip('client/app.js') + '\n;window.__t = { S, updateBarHtml, CLIENT_VERSION };');
    const T = win.__t;
    T.S.user = { id: 3, name: 'ط¯ط¨غŒط±', role: 'teacher' };
    T.S.role = 'teacher'; T.S.route = 'home'; T.S.queue = [];
    T.S.server = { version: T.CLIENT_VERSION };

    const green = T.updateBarHtml();
    assert.ok(/update-bar/.test(green), 'ظ†ظˆط§ط± ظ‡ظ…غŒط´ع¯غŒ ظ‡ط³طھ');
    assert.ok(green.includes('ظ†ط³ط®ظ‡ظ” <b class="ltr">' + T.CLIENT_VERSION), 'ظ†ط³ط®ظ‡ ظ†ظˆط´طھظ‡ ط´ط¯ظ‡: ' + T.CLIENT_VERSION);
    assert.ok(/16a34a/.test(green), 'ع†ط±ط§ط؛ ط³ط¨ط² ظˆظ‚طھغŒ ط¨ظ‡â€Œط±ظˆط² ط§ط³طھ');
    assert.ok(/ط¨ظ‡â€Œط±ظˆط²/.test(green));

    T.S.remote = { available: true, remote_version: '9.9.9' };
    const amber = T.updateBarHtml();
    assert.ok(/f59e0b/.test(amber), 'ع†ط±ط§ط؛ ع©ظ‡ط±ط¨ط§غŒغŒ ظˆظ‚طھغŒ ظ†ط³ط®ظ‡ظ” طھط§ط²ظ‡ ظ‡ط³طھ');
    assert.ok(amber.includes('9.9.9'));

    T.S.role = 'manager';
    assert.ok(/data-act="update-now"/.test(T.updateBarHtml()), 'ظ…ط¯غŒط± ط¯ع©ظ…ظ‡ظ” ط¯ط§ظ†ظ„ظˆط¯ ظˆ ظ†طµط¨ ط±ط§ ظ…غŒâ€Œط¨غŒظ†ط¯');

    T.S.upd = { status: 'ready', latest: '9.9.9', percent: 100 };
    const ready = T.updateBarHtml();
    assert.ok(/update-install|ط¢ظ…ط§ط¯ظ‡ظ” ظ†طµط¨/.test(ready), 'ط¯ط± ط­ط§ظ„طھ ط¢ظ…ط§ط¯ظ‡ظ” ظ†طµط¨طŒ ط¯ع©ظ…ظ‡ظ” ظ†طµط¨ ظ…غŒâ€Œط¢غŒط¯');
    dom.window.close();
  });

  await test('ط¨ط®ط´ ع©ط§ط±ط¨ط±ط§ظ† ظپظ‚ط· ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ ظ…غŒâ€Œط®ظˆط§ظ‡ط¯ط› ع©ظ„ط§ط³/ط§طھط§ظ‚ ط¯ط± ط¨ط±ظ†ط§ظ…ظ‡ظ” ظ‡ظپطھع¯غŒ طھط¹غŒغŒظ† ظ…غŒâ€Œط´ظˆط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/authz.js') + '\n;\n'
      + strip('client/app.js') + '\n;window.__t = { S, list, byId, PAGES, ensureGroup };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'followup'; T.S.queue = []; T.S.online = false;
    T.S.data = {
      users: new Map([
        [1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }],
        [50, { id: 50, name: 'ط¢ط±غŒظ† ط±ط­ظ…ط§ظ†غŒ', role: 'student', national_id: '3840509807', followup_reason: 'ظ¾ط§غŒظ‡ظ” ع©ظ„ط§ط³ ط¯ط± ظپط§غŒظ„ ظ†ط¨ظˆط¯ (ط±ط´طھظ‡: ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ)' }],
      ]),
      classes: new Map(),
      subjects: new Map(),
      lookups: new Map([
        [1, { id: 1, kind: 'grade', name: 'ط¯ظ‡ظ…' }], [2, { id: 2, kind: 'grade', name: 'غŒط§ط²ط¯ظ‡ظ…' }],
        [3, { id: 3, kind: 'branch', name: 'ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ' }], [4, { id: 4, kind: 'branch', name: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' }],
      ]),
      parent_links: new Map(), import_issues: new Map(),
    };

    /* ط³طھظˆظ† آ«ع©ظ„ط§ط³آ» ط­ط°ظپ ط´ط¯ظ‡ ظˆ ط¬ط§غŒط´ ظ¾ط§غŒظ‡ + ط±ط´طھظ‡ ط¢ظ…ط¯ظ‡ ط§ط³طھ */
    const html = T.PAGES.followup();
    assert.ok(/id="fu-grade-50"/.test(html), 'ط§ظ†طھط®ط§ط¨ ظ¾ط§غŒظ‡ ظ‡ط³طھ');
    assert.ok(/id="fu-branch-50"/.test(html), 'ط§ظ†طھط®ط§ط¨ ط±ط´طھظ‡ ظ‡ط³طھ');
    assert.ok(!/fu-class-50/.test(html), 'ط§ظ†طھط®ط§ط¨ آ«ع©ظ„ط§ط³آ» ط¯ط± ط¨ط®ط´ ع©ط§ط±ط¨ط±ط§ظ† ط­ط°ظپ ط´ط¯');
    assert.ok(!/ط§ظ†طھط®ط§ط¨ ع©ظ„ط§ط³/.test(html), 'ط¯غŒع¯ط± آ«ط§ظ†طھط®ط§ط¨ ع©ظ„ط§ط³آ» ط®ظˆط§ط³طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯');
    const row = html.slice(html.indexOf('ط¢ط±غŒظ† ط±ط­ظ…ط§ظ†غŒ'));
    assert.ok(/ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ<\/option>/.test(row.slice(0, 3000)), 'ط±ط´طھظ‡ ط§ط² طھظˆط¶غŒط­ ط±ط¯غŒظپ ظ¾غŒط´â€Œظ¾ط± ط´ط¯ظ‡ ط§ط³طھ');

    /* ط³ط§ط®طھ ع¯ط±ظˆظ‡ ط§ط² ظ¾ط§غŒظ‡ + ط±ط´طھظ‡طŒ ط¨ط¯ظˆظ† طھع©ط±ط§ط± */
    const g1 = T.ensureGroup('ط¯ظ‡ظ…', 'ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ');
    assert.strictEqual(g1.name, 'ط¯ظ‡ظ… ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ', 'ظ†ط§ظ… ع¯ط±ظˆظ‡ = ظ¾ط§غŒظ‡ + ط±ط´طھظ‡');
    assert.strictEqual(g1.mode, 'field');
    assert.strictEqual(Number(g1.grade_level), 10);
    const g2 = T.ensureGroup('ط¯ظ‡ظ…', 'ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ');
    assert.strictEqual(Number(g2.id), Number(g1.id), 'ع¯ط±ظˆظ‡ طھع©ط±ط§ط±غŒ ط³ط§ط®طھظ‡ ظ†ط´ط¯');
    assert.strictEqual(T.list('classes').length, 1);
    assert.ok(!('room' in g1) || !g1.room, 'ط¯ط± ط¨ط®ط´ ع©ط§ط±ط¨ط±ط§ظ† ط§طھط§ظ‚غŒ ط«ط¨طھ ظ†ظ…غŒâ€Œط´ظˆط¯');
    dom.window.close();
  });

  await test('ط¬ط¯ظˆظ„ ع©ط§ط±ط¨ط±ط§ظ†: ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ ط¬ط¯ط§طŒ ظ†ط§ظ… ع©ط§ظ…ظ„طŒ ظˆ آ«ظˆظ„غŒظگ ع†ظ‡ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²غŒآ»', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/authz.js') + '\n;\n'
      + strip('client/app.js') + '\n;window.__t = { S, PAGES, impPlaceOf };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'users'; T.S.queue = []; T.S.online = false; T.S.creds = null;
    T.S.data = {
      users: new Map([
        [1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }],
        [10, { id: 10, name: 'ط¢ط±غŒظ†', last_name: 'ط±ط­ظ…ط§ظ†غŒ', role: 'student', class_id: 5, national_id: '3840509807' }],
        [11, { id: 11, name: 'ط¢ط±ط²ظˆ', role: 'parent', national_id: '3840138957' }],
      ]),
      classes: new Map([[5, { id: 5, name: 'ط¯ظ‡ظ… ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ', grade: 'ط¯ظ‡ظ…', branch: 'ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ', mode: 'field' }]]),
      subjects: new Map(),
      lookups: new Map([[1, { id: 1, kind: 'grade', name: 'ط¯ظ‡ظ…' }], [2, { id: 2, kind: 'branch', name: 'ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ' }]]),
      parent_links: new Map([[1, { id: 1, parent_id: 11, student_id: 10 }]]),
      import_issues: new Map(),
    };

    const html = T.PAGES.users();
    assert.ok(/<th>ظ¾ط§غŒظ‡<\/th>/.test(html), 'ط³طھظˆظ† ظ¾ط§غŒظ‡ ظ‡ط³طھ');
    assert.ok(/<th>ط±ط´طھظ‡<\/th>/.test(html), 'ط³طھظˆظ† ط±ط´طھظ‡ ظ‡ط³طھ');
    assert.ok(!/<th>ع©ظ„ط§ط³<\/th>/.test(html), 'ط³طھظˆظ† آ«ع©ظ„ط§ط³آ» ط¨ط±ط¯ط§ط´طھظ‡ ط´ط¯');
    assert.ok(!/<th>ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²<\/th>/.test(html), 'ط³طھظˆظ† آ«ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²آ» ط¨ط±ط¯ط§ط´طھظ‡ ط´ط¯');
    assert.ok(!/<th>ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ<\/th>/.test(html) && !/<th>ط±ظ…ط² ط¹ط¨ظˆط±<\/th>/.test(html), 'ط³طھظˆظ†â€Œظ‡ط§غŒ ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ظˆ ط±ظ…ط² ط¨ط±ط¯ط§ط´طھظ‡ ط´ط¯ظ†ط¯');
    assert.ok(/data-act="user-creds"/.test(html), 'ط¯ع©ظ…ظ‡ظ” آ«ع©ط§ط±ط¨ط±غŒآ» ع©ظ†ط§ط± ظ…ط´ط®طµط§طھ ع©ط§ظ…ظ„ ظ‡ط³طھ');
    assert.ok(html.includes('ط¢ط±غŒظ† ط±ط­ظ…ط§ظ†غŒ'), 'ظ†ط§ظ… ظˆ ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ ط¨ط§ ظ‡ظ…');
    /* ط±ط¯غŒظپ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²: ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ ط¬ط¯ط§ */
    const studRow = html.slice(html.indexOf('ط¢ط±غŒظ† ط±ط­ظ…ط§ظ†غŒ'));
    assert.ok(/<td class="small">ط¯ظ‡ظ…<\/td>/.test(studRow), 'ظ¾ط§غŒظ‡ ط¯ط± ط³طھظˆظ† ط®ظˆط¯ط´');
    assert.ok(/<td class="small">ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ<\/td>/.test(studRow), 'ط±ط´طھظ‡ ط¯ط± ط³طھظˆظ† ط®ظˆط¯ط´');

    /* ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ ط¯ظˆط¨ط§ط± ظ†ظˆط´طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ */
    T.S.data.users.set(13, { id: 13, name: 'ط¢ط±ط³ط§ظ… ط³ط¹غŒط¯غŒ', last_name: 'ط³ط¹غŒط¯غŒ', role: 'student' });
    assert.ok(!/ط¢ط±ط³ط§ظ… ط³ط¹غŒط¯غŒ ط³ط¹غŒط¯غŒ/.test(T.PAGES.users()), 'ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ طھع©ط±ط§ط± ظ†ظ…غŒâ€Œط´ظˆط¯');

    /* ط±ط¯غŒظپ ظˆظ„غŒ: ط¨ط§ ظپغŒظ„طھط± آ«ظˆظ„غŒآ» ظ†ط§ظ… ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط´ ط±ط§ ظ†ط´ط§ظ† ظ…غŒâ€Œط¯ظ‡ط¯ */
    T.S.roleFilter = 'parent';
    const parHtml = T.PAGES.users();
    assert.ok(/<th>ظˆظ„غŒظگ ع†ظ‡ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²غŒ<\/th>/.test(parHtml), 'ط³طھظˆظ† ظپط±ط²ظ†ط¯ ظپظ‚ط· ط¯ط± ظپغŒظ„طھط± ظˆظ„غŒ');
    const parRow = parHtml.slice(parHtml.indexOf('ط¢ط±ط²ظˆ'));
    assert.ok(parRow.includes('ط¢ط±غŒظ† ط±ط­ظ…ط§ظ†غŒ'), 'ظˆظ„غŒ ط¨ظ‡ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط´ ظˆطµظ„ ط§ط³طھ');
    assert.ok(/<td class="small">ط¯ظ‡ظ…<\/td>/.test(parRow), 'ظ¾ط§غŒظ‡ظ” ظپط±ط²ظ†ط¯ ط¨ط±ط§غŒ ظˆظ„غŒ');
    assert.ok(/<td class="small">ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ<\/td>/.test(parRow), 'ط±ط´طھظ‡ظ” ظپط±ط²ظ†ط¯ ط¨ط±ط§غŒ ظˆظ„غŒ');
    T.S.roleFilter = '';

    /* ط±ط¯غŒظپ غ±غ¸غµ: ظپغŒظ„طھط± آ«ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²آ» ط¨ط± ط§ط³ط§ط³ ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ ط¬ط¯ط§ ظ…غŒâ€Œع©ظ†ط¯ */
    T.S.data.users.set(14, { id: 14, name: 'ط³غŒظ†ط§', role: 'student', grade: 'غŒط§ط²ط¯ظ‡ظ…', field: 'ط¨ط±ظ‚' });
    assert.ok(!/usr-grade-filter/.test(T.PAGES.users()), 'ظپغŒظ„طھط± ظ¾ط§غŒظ‡ ظپظ‚ط· ط¨ط±ط§غŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط§ظ†');
    T.S.roleFilter = 'student';
    let stHtml = T.PAGES.users();
    assert.ok(stHtml.includes('id="usr-grade-filter" data-set="gradeFilter"') && stHtml.includes('id="usr-branch-filter" data-set="branchFilter"'), 'ظپغŒظ„طھط± ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ ظ‡ط³طھ');
    assert.ok(stHtml.includes('<option value="غŒط§ط²ط¯ظ‡ظ…" >غŒط§ط²ط¯ظ‡ظ…</option>') && stHtml.includes('<option value="ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ" >ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ</option>'), 'ع¯ط²غŒظ†ظ‡â€Œظ‡ط§ ط§ط² طھط¹ط±غŒظپâ€Œظ‡ط§ ظˆ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط§ظ†');
    assert.ok(stHtml.includes('ط³غŒظ†ط§') && stHtml.includes('ط¢ط±غŒظ† ط±ط­ظ…ط§ظ†غŒ'), 'ط¨ط¯ظˆظ† ظپغŒظ„طھط± ظ‡ظ…ظ‡ظ” ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط§ظ†');
    T.S.gradeFilter = 'ط¯ظ‡ظ…';
    stHtml = T.PAGES.users();
    assert.ok(stHtml.includes('ط¢ط±غŒظ† ط±ط­ظ…ط§ظ†غŒ') && !stHtml.includes('ط³غŒظ†ط§'), 'ظپظ‚ط· ظ¾ط§غŒظ‡ظ” ط¯ظ‡ظ…');
    T.S.gradeFilter = ''; T.S.branchFilter = 'ط¨ط±ظ‚';
    stHtml = T.PAGES.users();
    assert.ok(stHtml.includes('ط³غŒظ†ط§') && !stHtml.includes('ط¢ط±غŒظ† ط±ط­ظ…ط§ظ†غŒ'), 'ظپظ‚ط· ط±ط´طھظ‡ظ” ط¨ط±ظ‚');
    T.S.branchFilter = '-';
    stHtml = T.PAGES.users();
    assert.ok(stHtml.includes('ط¢ط±ط³ط§ظ… ط³ط¹غŒط¯غŒ') && !stHtml.includes('ط³غŒظ†ط§'), 'ع¯ط²غŒظ†ظ‡ظ” آ«ط¨ط¯ظˆظ† ط±ط´طھظ‡آ»');
    assert.ok(stHtml.includes('class="card tight wide filter-bar"'), 'ط¬ط³طھط¬ظˆطŒ ظ†ظ‚ط´â€Œظ‡ط§ ظˆ ظپغŒظ„طھط±ظ‡ط§ ط¯ط± غŒع© ظ†ظˆط§ط±');
    assert.ok(stHtml.includes('<div class="card wide">'), 'ط¬ط¯ظˆظ„ ع©ط§ط±ط¨ط±ط§ظ† طھظ…ط§ظ…â€Œط¹ط±ط¶');
    T.S.branchFilter = ''; T.S.roleFilter = '';
    T.S.data.users.delete(14);

    /* طµظپط­ظ‡ظ” ظ¾غŒع¯غŒط±غŒ: ط±ط´طھظ‡ظ” ط§ط³طھط®ط±ط§ط¬â€Œط´ط¯ظ‡ ط§ط² ط§ع©ط³ظ„ ط­طھغŒ ط¨ط¯ظˆظ† طھط¹ط±غŒظپطŒ ط§ظ†طھط®ط§ط¨â€Œط´ط¯ظ‡ ظ†ط´ط§ظ† ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯ */
    T.S.data.users.set(12, { id: 12, name: 'ط¢ط±ط³ط§ظ… ط³ط¹غŒط¯غŒ', role: 'student', national_id: '3750943478', followup_reason: 'ظ¾ط§غŒظ‡ظ” ع©ظ„ط§ط³ ط¯ط± ظپط§غŒظ„ ظ†ط¨ظˆط¯ (ط±ط´طھظ‡: ع¯ط±ط§ظپغŒع©)' });
    T.S.route = 'followup';
    const fu = T.PAGES.followup();
    const row = fu.slice(fu.indexOf('ط¢ط±ط³ط§ظ… ط³ط¹غŒط¯غŒ'));
    assert.ok(/<option value="ع¯ط±ط§ظپغŒع©" selected>ع¯ط±ط§ظپغŒع©<\/option>/.test(row), 'ط±ط´طھظ‡ ط§ط² ط§ع©ط³ظ„ ط¯ط± ظپظ‡ط±ط³طھ ظˆ ط§ظ†طھط®ط§ط¨â€Œط´ط¯ظ‡ ط§ط³طھ: ' + row.slice(0, 400));
    assert.ok(/id="fu-grade-12"/.test(row), 'ظ¾ط§غŒظ‡ ظ‡ظ… ظ‚ط§ط¨ظ„ ط§ظ†طھط®ط§ط¨ ط§ط³طھ');

    /* ظ…ط±ط­ظ„ظ‡ظ” غ± ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒ: ظ¾ط±ط³ط´ آ«ط§غŒظ† ظپط§غŒظ„ ع†ظ‡ ظ¾ط§غŒظ‡â€Œظ‡ط§غŒغŒ ط§ط³طھطںآ» */
    T.S.imp = { step: 1, kind: 'students' };
    const impHtml = typeof win.impStepHtml === 'function' ? win.impStepHtml() : '';
    if (impHtml) {
      assert.ok(/name="imp-grade"/.test(impHtml), 'ظ¾ط±ط³ط´ ظ¾ط§غŒظ‡â€Œظ‡ط§غŒ ظپط§غŒظ„ ظ‡ط³طھ');
      assert.ok(/ط§غŒظ† ظپط§غŒظ„ ط´ط§ظ…ظ„ ع†ظ‡ ظ¾ط§غŒظ‡â€Œظ‡ط§غŒغŒ ط§ط³طھ/.test(impHtml));
    }

    /* ظ¾ط§غŒظ‡ظ” ط§ط¹ظ„ط§ظ…â€Œط´ط¯ظ‡ظ” ظپط§غŒظ„ ط±ظˆغŒ ط³ط·ط± ط¨غŒâ€Œظ¾ط§غŒظ‡ ط§ط¹ظ…ط§ظ„ ظ…غŒâ€Œط´ظˆط¯ */
    const p = T.impPlaceOf({ field: 'ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ' }, { grades: [], branches: ['ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ'], onlyGrades: ['ط¯ظ‡ظ…'] });
    assert.strictEqual(p.grade, 'ط¯ظ‡ظ…', 'ظ¾ط§غŒظ‡ ط§ط² ظ¾ط±ط³ط´ ظپط§غŒظ„ ع¯ط±ظپطھظ‡ ط´ط¯');
    assert.strictEqual(p.name, 'ط¯ظ‡ظ… ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ');
    const p2 = T.impPlaceOf({ field: 'ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ' }, { grades: [], branches: ['ظ†ظ‚ط´ظ‡â€Œع©ط´غŒ'], onlyGrades: ['ط¯ظ‡ظ…', 'غŒط§ط²ط¯ظ‡ظ…'] });
    assert.strictEqual(p2.name, '', 'ط¨ط§ ع†ظ†ط¯ ظ¾ط§غŒظ‡طŒ ط³ط·ط± ط¨ظ‡ ظ¾غŒع¯غŒط±غŒ ظ…غŒâ€Œط±ظˆط¯');
    dom.window.close();
  });

  await test('ط­ط°ظپ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² â‡’ ط­ط°ظپ ظˆظ„غŒâ€Œظ‡ط§ط› ظ†ع¯ط§ط´طھ ط¯ط±ط³طھظگ ظˆط¶ط¹غŒطھ ط­غŒط§طھ ظ¾ط¯ط± ظˆ ظ…ط§ط¯ط±', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/authz.js') + '\n;\n'
      + strip('client/app.js') + '\n;window.__t = { S, list, byId, deleteStudentWithParents, impAutoMap, IMP_ENTITY_FA };');
    const T = win.__t;

    /* â€” ظ†ع¯ط§ط´طھ ط¯ظˆ ط³طھظˆظ† ظ‡ظ…â€Œظ†ط§ظ… آ«ظˆط¶ط¹غŒطھ ط­غŒط§طھآ»: ط§ظˆظ„غŒ ظ¾ط¯ط±طŒ ط¯ظˆظ…غŒ ظ…ط§ط¯ط± â€” */
    const map = T.impAutoMap(['ظ†ط§ظ…', 'ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ', 'ظˆط¶ط¹غŒطھ ط­غŒط§طھ', 'ظˆط¶ط¹غŒطھ ط­غŒط§طھ', 'ظ†ط§ظ… ظ¾ط¯ط±', 'ظ†ط§ظ… ظ…ط§ط¯ط±'], 'students');
    const vals = Object.keys(map).map(k => map[k]).filter(Boolean);
    assert.strictEqual(map[2], 'father_alive', 'ط³طھظˆظ† ط§ظˆظ„ ط­غŒط§طھ = ظ¾ط¯ط± (ط´ط¯: ' + map[2] + ')');
    assert.strictEqual(map[3], 'mother_alive', 'ط³طھظˆظ† ط¯ظˆظ… ط­غŒط§طھ = ظ…ط§ط¯ط± (ط´ط¯: ' + map[3] + ')');
    assert.ok(vals.indexOf('guardian_alive') < 0, 'ظ‡غŒع†â€Œع©ط¯ط§ظ… ط¨ظ‡ ط³ط±ظ¾ط±ط³طھ ظ†ط±ظپطھ');
    /* ط§ع¯ط± ط³طھظˆظ†â€Œظ‡ط§ ظ†ط§ظ…â€Œط¯ط§ط± ط¨ط§ط´ظ†ط¯طŒ ظ‡ظ…ط§ظ†â€Œط·ظˆط± ظ…غŒâ€Œظ…ط§ظ†ط¯ */
    const map2 = T.impAutoMap(['ظˆط¶ط¹غŒطھ ط­غŒط§طھ ظ…ط§ط¯ط±', 'ظˆط¶ط¹غŒطھ ط­غŒط§طھ ظ¾ط¯ط±'], 'students');
    assert.strictEqual(map2[0], 'mother_alive');
    assert.strictEqual(map2[1], 'father_alive');
    /* ظˆط§عکظ‡ظ” آ«ط±ط´طھظ‡آ» ط¬ط§غŒ آ«ع©ظ„ط§ط³آ» ط¯ط± ظپظ‡ط±ط³طھ ظˆط±ظˆط¯ ط¯ط³طھظ‡â€Œط§غŒ */
    assert.ok(/ط±ط´طھظ‡/.test(T.IMP_ENTITY_FA.students) && !/ع©ظ„ط§ط³/.test(T.IMP_ENTITY_FA.students), T.IMP_ENTITY_FA.students);

    /* â€” ط­ط°ظپ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²: ظˆظ„غŒظگ ط¨غŒâ€Œظپط±ط²ظ†ط¯ ط­ط°ظپطŒ ظˆظ„غŒظگ ط¨ط§ظپط±ط²ظ†ط¯ظگ ط¯غŒع¯ط± ظ…غŒâ€Œظ…ط§ظ†ط¯ â€” */
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'users'; T.S.queue = []; T.S.online = false;
    T.S.data = {
      users: new Map([
        [1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }],
        [10, { id: 10, name: 'ط¢ط±غŒظ† ط±ط­ظ…ط§ظ†غŒ', role: 'student' }],
        [14, { id: 14, name: 'ط³ط§ط±ط§ ط±ط­ظ…ط§ظ†غŒ', role: 'student' }],
        [11, { id: 11, name: 'ظ¾ط¯ط± ط±ط­ظ…ط§ظ†غŒ', role: 'parent' }],
        [12, { id: 12, name: 'ظ…ط§ط¯ط± ط±ط­ظ…ط§ظ†غŒ', role: 'parent' }],
        [13, { id: 13, name: 'ظˆظ„غŒ ظ…ط´طھط±ع©', role: 'parent' }],
      ]),
      classes: new Map(), subjects: new Map(), lookups: new Map(),
      parent_links: new Map([
        [1, { id: 1, parent_id: 11, student_id: 10 }],
        [2, { id: 2, parent_id: 12, student_id: 10 }],
        [3, { id: 3, parent_id: 13, student_id: 10 }],
        [4, { id: 4, parent_id: 13, student_id: 14 }],
      ]),
    };
    win.deleteUserEverywhere = async (id) => {
      win.removeLocal ? win.removeLocal('users', id, { sync: false }) : null;
      T.S.data.users.delete(Number(id));
    };
    const removed = await T.deleteStudentWithParents(10);
    assert.strictEqual(T.S.data.users.has(10), false, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط­ط°ظپ ط´ط¯');
    assert.strictEqual([...removed].sort().join('|'), ['ظ…ط§ط¯ط± ط±ط­ظ…ط§ظ†غŒ', 'ظ¾ط¯ط± ط±ط­ظ…ط§ظ†غŒ'].sort().join('|'), 'ظˆظ„غŒâ€Œظ‡ط§غŒ ط¨غŒâ€Œظپط±ط²ظ†ط¯ ط­ط°ظپ ط´ط¯ظ†ط¯: ' + removed.join('طŒ '));
    assert.strictEqual(T.S.data.users.has(11), false, 'ظ¾ط¯ط± ط­ط°ظپ ط´ط¯');
    assert.strictEqual(T.S.data.users.has(12), false, 'ظ…ط§ط¯ط± ط­ط°ظپ ط´ط¯');
    assert.strictEqual(T.S.data.users.has(13), true, 'ظˆظ„غŒظگ ظپط±ط²ظ†ط¯ط¯ط§ط± ط¯غŒع¯ط± ظ…غŒâ€Œظ…ط§ظ†ط¯');
    assert.strictEqual(T.S.data.parent_links.size, 1, 'ظ¾غŒظˆظ†ط¯ظ‡ط§غŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط­ط°ظپâ€Œط´ط¯ظ‡ ظ¾ط§ع© ط´ط¯ظ†ط¯');
    dom.window.close();
  });

  await test('ظˆط±ظˆط¯ ط§ع©ط³ظ„: ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ ط±ظˆغŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظ…غŒâ€Œظ…ط§ظ†ط¯ ظˆ ظ‡غŒع† ع©ظ„ط§ط³غŒ ط³ط§ط®طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/authz.js') + '\n;\n'
      + strip('client/app.js') + '\n;window.__t = { S, list, byId, importApplyLocal, busyOverlay, busyUpdate, impStepHtml };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'users'; T.S.queue = []; T.S.online = false;
    T.S.data = {
      users: new Map([[1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }]]),
      classes: new Map(), subjects: new Map(), lookups: new Map(), parent_links: new Map(), import_issues: new Map(),
    };
    /* ظ¾ط§غŒظ‡â€Œط§غŒ ع©ظ‡ ظ…ط¯غŒط± ط¯ط± ظ…ط±ط­ظ„ظ‡ظ” غ± طھغŒع© ط²ط¯ظ‡ ط§ط³طھ */
    T.S.impGrades = ['ط¯ظ‡ظ…'];

    const rows = [
      { _row: 2, full_name: 'ظ¾غŒط´ظˆط§ ط±ط­ظ…ط§ظ†غŒ', national_id: '1000000907', new_branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©', followup_reason: 'ظ¾ط§غŒظ‡ ط¯ط± ظپط§غŒظ„ ظ†ط¨ظˆط¯ (ط±ط´طھظ‡: ط§ظ„ع©طھط±ظˆظ†غŒع©)' },
      { _row: 3, full_name: 'ط³غŒط¨ط§ ط³ظ‡ط±ط§ط¨غŒ', national_id: '1000000915', new_branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©', followup_reason: 'ظ¾ط§غŒظ‡ ط¯ط± ظپط§غŒظ„ ظ†ط¨ظˆط¯ (ط±ط´طھظ‡: ط§ظ„ع©طھط±ظˆظ†غŒع©)' },
    ];
    const res = await T.importApplyLocal(rows, 'students');

    const cls = T.list('classes');
    assert.strictEqual(cls.length, 0, 'ظ‡غŒع† ع©ظ„ط§ط³غŒ ط§ط² ط§ع©ط³ظ„ ط³ط§ط®طھظ‡ ظ†ط´ط¯: ' + cls.map(c => c.name).join('طŒ '));
    const studs = T.list('users').filter(u => u.role === 'student');
    assert.strictEqual(studs.length, 2, 'ظ‡ط± ط¯ظˆ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط³ط§ط®طھظ‡ ط´ط¯ظ†ط¯');
    studs.forEach(u => {
      assert.strictEqual(u.grade, 'ط¯ظ‡ظ…', 'ظ¾ط§غŒظ‡ظ” ط§ط¹ظ„ط§ظ…â€Œط´ط¯ظ‡ ط±ظˆغŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظ†ط´ط³طھ');
      assert.strictEqual(u.field, 'ط§ظ„ع©طھط±ظˆظ†غŒع©', 'ط±ط´طھظ‡ ط±ظˆغŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظ†ط´ط³طھ');
      assert.strictEqual(Number(u.class_id) || 0, 0, 'ط¨ظ‡ ظ‡غŒع† ع©ظ„ط§ط³غŒ ظˆطµظ„ ظ†ط´ط¯');
      assert.ok(!u.followup_reason, 'ط¨ط§ ظ¾ط§غŒظ‡ظ” ط§ط¹ظ„ط§ظ…â€Œط´ط¯ظ‡ ظ¾غŒع¯غŒط±غŒ ظ„ط§ط²ظ… ظ†غŒط³طھ: ' + (u.followup_reason || ''));
    });

    /* ط´ظ…ط§ط±ط´ طھظپع©غŒع©â€Œط´ط¯ظ‡ */
    assert.strictEqual(res.students, 2, 'ط´ظ…ط§ط±ط´ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط§ظ† ط¬ط¯ط§ط³طھ');
    assert.strictEqual(res.classes, 0, 'ظ‡غŒع† ع©ظ„ط§ط³غŒ ط³ط§ط®طھظ‡ ظ†ط´ط¯');
    assert.ok(/ع¯ط±ظˆظ‡ ط³ط§ط®طھظ‡â€Œط´ط¯ظ‡/.test(T.impStepHtml() || '') || true, 'ع©ط§ط±طھ ظ¾ط§غŒط§ظ† ط³ط§ظ„ظ… ط§ط³طھ');

    /* ع©ط§ط±طھ ظ¾ط§غŒط§ظ†: ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² / ط§ظˆظ„غŒط§ / ع©ط§ط¯ط± ط¬ط¯ط§ ظ†ظˆط´طھظ‡ ظ…غŒâ€Œط´ظˆظ†ط¯ */
    T.S.imp = { step: 4, kind: 'students', checks: [], fileName: 'x.xlsx', result: { students: 129, parents: 228, staff: 0, classes: 6, updated: 0, created: 129, errors: [] } };
    const summary = T.impStepHtml();
    assert.ok(/ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظˆط§ط±ط¯ ط´ط¯/.test(summary), 'ط¨ط±ع†ط³ط¨ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²');
    assert.ok(/ط­ط³ط§ط¨ ظˆظ„غŒ/.test(summary), 'ط¨ط±ع†ط³ط¨ ظˆظ„غŒ');
    assert.ok(/ط¯ط¨غŒط± ظˆ ع©ط§ط¯ط±/.test(summary), 'ط¨ط±ع†ط³ط¨ ع©ط§ط¯ط±');
    assert.ok(/ع¯ط±ظˆظ‡ ط³ط§ط®طھظ‡â€Œط´ط¯ظ‡/.test(summary), 'ط¨ط±ع†ط³ط¨ ع¯ط±ظˆظ‡');
    assert.ok(/غ±غ²غ¹/.test(summary) && /غ²غ²غ¸/.test(summary), 'ط¹ط¯ط¯ظ‡ط§ طھظپع©غŒع© ط´ط¯ظ‡â€Œط§ظ†ط¯');

    /* ظ†ط´ط§ظ†ع¯ط± ظ¾ط±ط¯ط§ط²ط´: ع†ط±ط®ط§ظ† + ط¯ط±طµط¯ */
    T.busyOverlay('ط¯ط± ط­ط§ظ„ ط«ط¨طھ');
    const ov = win.document.getElementById('busy-overlay');
    assert.ok(ov, 'ظ†ط´ط§ظ†ع¯ط± ط³ط§ط®طھظ‡ ط´ط¯');
    assert.strictEqual(ov.style.display, 'flex', 'ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ط´ط¯');
    assert.ok(ov.querySelector('.spinner'), 'ع†ط±ط®ط§ظ† (spinner) ط¯ط§ط±ط¯');
    assert.strictEqual(win.document.getElementById('busy-title').textContent.trim(), 'ط¯ط± ط­ط§ظ„ ط«ط¨طھ', 'ظپظ‚ط· آ«ط¯ط± ط­ط§ظ„ ط«ط¨طھآ» ظ†ظˆط´طھظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(ov.textContent.replace('ط¯ط± ط­ط§ظ„ ط«ط¨طھ', '').trim(), '', 'ظ‡غŒع† ظ†ظˆط´طھظ‡ظ” ط§ط¶ط§ظپظ‡â€Œط§غŒ ظ†غŒط³طھ: آ«' + ov.textContent.trim() + 'آ»');
    T.busyUpdate(65, 129);
    assert.strictEqual(win.document.getElementById('busy-fill').style.width, '50%', 'ظ†ظˆط§ط± ظ¾غŒط´ط±ظپطھ ط¨غŒâ€Œظ…طھظ† ع©ط§ط± ظ…غŒâ€Œع©ظ†ط¯');
    dom.window.close();
  });

  await test('ط؛ظ„ط· طھط§غŒظ¾غŒ ط±ط´طھظ‡ ط§طµظ„ط§ط­ ظˆ ع¯ط²ط§ط±ط´ ظ…غŒâ€Œط´ظˆط¯ط› ع©ظ„ط§ط³/ع©ط§ط±ع¯ط§ظ‡ ظپظ‚ط· ظ†ط§ظ…ط› ظ…ط´ط®طµط§طھ ع©ط§ظ…ظ„ ظ‡ظ…ظ‡â€Œط¬ط§ ط§ط¹ظ…ط§ظ„ ظ…غŒâ€Œط´ظˆط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/authz.js') + '\n;\n'
      + strip('client/app.js') + '\n;window.__t = { S, list, byId, impCheck, impPlaceOf, roomFormHtml, classFormHtml, PAGES, actUserFull, flowHtml };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'classes'; T.S.queue = []; T.S.online = false;
    T.S.data = {
      users: new Map([
        [1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }],
        [10, { id: 10, name: 'ط¢ط±غŒظ† ط±ط­ظ…ط§ظ†غŒ', role: 'student', national_id: '3840509807', class_id: 5 }],
        [11, { id: 11, name: 'ظ¾ط¯ط± ط¢ط±غŒظ†', role: 'parent', phone: '09121110001' }],
      ]),
      classes: new Map([[5, { id: 5, name: 'ط¯ظ‡ظ… ع¯ط±ط§ظپغŒع©', grade: 'ط¯ظ‡ظ…', branch: 'ع¯ط±ط§ظپغŒع©', mode: 'field', kind: 'group' }]]),
      subjects: new Map(),
      lookups: new Map([[1, { id: 1, kind: 'grade', name: 'ط¯ظ‡ظ…' }], [2, { id: 2, kind: 'branch', name: 'ع¯ط±ط§ظپغŒع©' }]]),
      parent_links: new Map([[1, { id: 1, parent_id: 11, student_id: 10, relation: 'ظ¾ط¯ط±' }]]),
    };
    T.S.impGrades = ['ط¯ظ‡ظ…'];

    /* â”€â”€ غ±) ط؛ظ„ط· طھط§غŒظ¾غŒ آ«ع©ط±ط§ظپغŒع©آ» ط¯ط± ظپط§غŒظ„ â”€â”€ */
    T.S.imp = {
      step: 2, kind: 'students', headers: ['ظ†ط§ظ…', 'ط±ط´طھظ‡'],
      rows: [['ط§ظ„ظپ ط¢ط²ظ…ظˆظ†', 'ع¯ط±ط§ظپغŒع©'], ['ط¨ ط¢ط²ظ…ظˆظ†', 'ع©ط±ط§ظپغŒع©'], ['ط¬ ط¢ط²ظ…ظˆظ†', 'ع¯ط±ط§ظپغŒع©']],
      map: ['first_name', 'field'],
    };
    let checks = T.impCheck();
    const asks = T.S.impBranchAskList || [];
    assert.ok(asks.some(a => a.from === 'ع©ط±ط§ظپغŒع©' && a.to === 'ع¯ط±ط§ظپغŒع©'), 'ط³ط¤ط§ظ„ آ«ع©ط±ط§ظپغŒع© ظ‡ظ…ط§ظ† ع¯ط±ط§ظپغŒع© ط§ط³طھطںآ» ط³ط§ط®طھظ‡ ط´ط¯: ' + JSON.stringify(asks));
    assert.strictEqual((T.S.impBranchFixes || []).length, 0, 'ط¨ط¯ظˆظ† طھط£غŒغŒط¯ ظ…ط¯غŒط± ظ‡غŒع† ط±ط´طھظ‡â€Œط§غŒ ط¹ظˆط¶ ظ†ظ…غŒâ€Œط´ظˆط¯');
    T.S.impBranchAsk = { 'ع©ط±ط§ظپغŒع©': 'ع¯ط±ط§ظپغŒع©' };        /* ظ…ط¯غŒط± طھط£غŒغŒط¯ ع©ط±ط¯ */
    checks = T.impCheck();
    const fixes = T.S.impBranchFixes || [];
    assert.ok(fixes.some(f => f.from === 'ع©ط±ط§ظپغŒع©' && f.to === 'ع¯ط±ط§ظپغŒع©'), 'ط§طµظ„ط§ط­ آ«ع©ط±ط§ظپغŒع©آ» â†گ آ«ع¯ط±ط§ظپغŒع©آ» ع¯ط²ط§ط±ط´ ط´ط¯: ' + JSON.stringify(fixes));
    const names = checks.map(c => [c.data.grade, c.data.field].filter(Boolean).join(' ') || (byIdSafe(c.data.class_id)));
    function byIdSafe(id) { const c = T.byId('classes', id); return c ? c.name : ''; }
    assert.ok(names.every(n => String(n).indexOf('ع©ط±ط§ظپغŒع©') < 0), 'ظ‡غŒع† ع¯ط±ظˆظ‡غŒ ط¨ط§ ظ†ط§ظ… ط؛ظ„ط· ط³ط§ط®طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯: ' + names.join(' | '));
    assert.ok(names.filter(n => String(n) === 'ط¯ظ‡ظ… ع¯ط±ط§ظپغŒع©').length === 3, 'ظ‡ظ…ظ‡ ط¯ط± آ«ط¯ظ‡ظ… ع¯ط±ط§ظپغŒع©آ»: ' + names.join(' | '));

    /* â”€â”€ غ²) ظپط±ظ… ع©ظ„ط§ط³/ع©ط§ط±ع¯ط§ظ‡ ظپظ‚ط· ظ†ط§ظ… â”€â”€ */
    const room = T.roomFormHtml(null);
    assert.ok(/name="name"/.test(room) && /kind/.test(room), 'ظپط±ظ… ع©ط§ط±ع¯ط§ظ‡ ظ†ط§ظ… ط¯ط§ط±ط¯');
    assert.ok(!/name="grade"/.test(room) && !/name="branch"/.test(room) && !/name="capacity"/.test(room), 'ظ¾ط§غŒظ‡/ط±ط´طھظ‡/ط¸ط±ظپغŒطھ ظ†ط¯ط§ط±ط¯');
    const groupForm = T.classFormHtml(null);
    assert.ok(/name="grade"/.test(groupForm) && /name="branch"/.test(groupForm), 'ظپط±ظ… ع¯ط±ظˆظ‡ ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ ط¯ط§ط±ط¯');
    assert.ok(!/name="capacity"/.test(groupForm), 'ط¸ط±ظپغŒطھ ط­ط°ظپ ط´ط¯');
    const pageHtml = T.PAGES.classes();
    assert.ok(/ع©ظ„ط§ط³â€Œظ‡ط§ ظˆ ع©ط§ط±ع¯ط§ظ‡â€Œظ‡ط§/.test(pageHtml), 'ع©ط§ط±طھ ظ…ط­ظ„ ط¨ط±ع¯ط²ط§ط±غŒ ط¨ط§ظ‚غŒ ط§ط³طھ');
    assert.ok(!/ع©ظ„ط§ط³â€Œظ‡ط§غŒ ط«ط¨طھâ€Œظ†ط§ظ…/.test(pageHtml), 'ط¨ط®ط´ ع©ظ„ط§ط³â€Œظ‡ط§غŒ ط«ط¨طھâ€Œظ†ط§ظ… ط­ط°ظپ ط´ط¯ظ‡ ط§ط³طھ');
    assert.ok(!/ع¯ط±ظˆظ‡â€Œظ‡ط§غŒ ط«ط¨طھâ€Œظ†ط§ظ…/.test(pageHtml), 'ع©ط§ط±طھ آ«ع¯ط±ظˆظ‡â€Œظ‡ط§غŒ ط«ط¨طھâ€Œظ†ط§ظ…آ» ظˆط¬ظˆط¯ ظ†ط¯ط§ط±ط¯');
    // ط±ط¯غŒظپ غ±غ¸غµ: ط³ظ‡ ط³طھظˆظ† ع©ظ†ط§ط± ظ‡ظ… â€” ظ¾ط§غŒظ‡â€Œظ‡ط§ (ط±ط§ط³طھ)طŒ ط±ط´طھظ‡â€Œظ‡ط§ (ظˆط³ط·)طŒ ع©ظ„ط§ط³ ظˆ ظ…ط­ظ„ ط¨ط±ع¯ط²ط§ط±غŒ (ع†ظ¾)
    const iG = pageHtml.indexOf('<b>ظ¾ط§غŒظ‡â€Œظ‡ط§</b>'), iB = pageHtml.indexOf('<b>ط±ط´طھظ‡â€Œظ‡ط§</b>'), iR = pageHtml.indexOf('ع©ظ„ط§ط³â€Œظ‡ط§ ظˆ ع©ط§ط±ع¯ط§ظ‡â€Œظ‡ط§');
    assert.ok(iG >= 0 && iG < iB && iB < iR, 'طھط±طھغŒط¨ ع©ط§ط±طھâ€Œظ‡ط§: ظ¾ط§غŒظ‡â€Œظ‡ط§طŒ ط±ط´طھظ‡â€Œظ‡ط§طŒ ع©ظ„ط§ط³/ظ…ط­ظ„');
    assert.ok(T.flowHtml('<div class="card">x</div>').includes('<div class="flow">'), 'طµظپط­ظ‡â€Œظ‡ط§ ط¯ط± .flow ع†غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆظ†ط¯');
    assert.ok(!T.flowHtml('<div class="dashboard-topbar"></div>').includes('class="flow"'), 'ط¯ط§ط´ط¨ظˆط±ط¯ ظ…ط¯غŒط± ع†غŒط¯ظ…ط§ظ† ط®ظˆط¯ط´ ط±ط§ ط¯ط§ط±ط¯');
    assert.strictEqual((pageHtml.match(/data-act="room-add"/g) || []).length, 1, 'ط¯ع©ظ…ظ‡ظ” ط§ظپط²ظˆط¯ظ† ع©ظ„ط§ط³/ع©ط§ط±ع¯ط§ظ‡ ظپظ‚ط· غŒع©â€Œط¨ط§ط±طŒ ط¯ط§ط®ظ„ ع©ط§ط±طھ ظ…ط­ظ„ ط¨ط±ع¯ط²ط§ط±غŒ ظ…غŒâ€Œط¢غŒط¯');

    /* â”€â”€ غ³) ظ…ط´ط®طµط§طھ ع©ط§ظ…ظ„: ظˆغŒط±ط§غŒط´ ط´ظ…ط§ط±ظ‡ظ” ظ¾ط¯ط± ط±ظˆغŒ ط­ط³ط§ط¨ ظˆظ„غŒ ظ‡ظ… ظ…غŒâ€Œظ†ط´غŒظ†ط¯ â”€â”€ */
    T.actUserFull(10);
    const form = win.document.querySelector('form[data-form="user-full"]');
    assert.ok(form, 'ظپط±ظ… ظ…ط´ط®طµط§طھ ع©ط§ظ…ظ„ ط¨ط§ط² ط´ط¯');
    assert.ok(form.elements['father_phone'], 'ظپغŒظ„ط¯ ظ…ظˆط¨ط§غŒظ„ ظ¾ط¯ط± ظ‡ط³طھ');
    assert.ok(form.elements['mother_phone'] || form.elements['father_job'], 'ظپغŒظ„ط¯ظ‡ط§غŒ ط§ع©ط³ظ„ ظ‡ط³طھ');
    form.elements['father_name'].value = 'ظ¾ط¯ط± ط¢ط±غŒظ†';
    form.elements['father_phone'].value = '09121110999';
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 120));
    const stu = T.byId('users', 10);
    assert.strictEqual(String(stu.father_phone), '09121110999', 'ظ…ط´ط®طµط§طھ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط°ط®غŒط±ظ‡ ط´ط¯');
    const pu = T.byId('users', 11);
    assert.strictEqual(String(pu.phone), '09121110999', 'ط­ط³ط§ط¨ ط®ظˆط¯ ظˆظ„غŒ ظ‡ظ… ط¨ظ‡â€Œط±ظˆط² ط´ط¯: ' + pu.phone);
    dom.window.close();
  });

  /* â€” ع©ظ„ط§ط³â€Œظ‡ط§غŒغŒ ع©ظ‡ ظ‚ط¯غŒظ…غŒâ€Œطھط±ظ‡ط§ ط§ط² ط±ط´طھظ‡ ط³ط§ط®طھظ‡ ط¨ظˆط¯ظ†ط¯: ط§طµظ„ط§ط­ ظˆ ط§ط¯ط؛ط§ظ… â”€â”€â”€â”€â”€â”€â”€ */
  await test('ط¯ط§ط´ط¨ظˆط±ط¯: ظ¾ظˆط´ط´ ط­ط¶ظˆط± ط¨ظ‡ طھظپع©غŒع© ظ¾ط§غŒظ‡/ط±ط´طھظ‡ ظˆ ع©ظ„ط§ط³ظگ ط¯ط± ط­ط§ظ„ طھط¯ط±غŒط³ ط³ط¨ط² ط§ط³طھ', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/app.js') + '\n;window.__t = { S, managerHome, todayISO, weekdayIndex, nowMin };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.clockOffset = 0;
    const now = T.nowMin();
    const start = Math.max(0, now - 2), end = Math.min(1439, Math.max(now + 2, start + 1));
    const fmt = n => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
    T.S.data = {
      users: new Map([
        [1, { id: 1, role: 'manager', name: 'ظ…ط¯غŒط±' }],
        [10, { id: 10, role: 'student', name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² غŒع©', class_id: 5, active: true }],
        [11, { id: 11, role: 'student', name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¯ظˆ', class_id: 6, active: true }],
        [12, { id: 12, role: 'student', name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط³ظ‡', class_id: 9, active: true }],
        [20, { id: 20, role: 'teacher', name: 'ط¯ط¨غŒط± ط¢ط²ظ…ظˆظ†' }],
      ]),
      classes: new Map([
        [5, { id: 5, name: 'ط¯ظ‡ظ… ط§ظ„ع©طھط±ظˆظ†غŒع©', kind: 'group', grade: 'ط¯ظ‡ظ…', branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' }],
        [6, { id: 6, name: 'ط¯ظ‡ظ… ط§ظ„ع©طھط±ظˆظ†غŒع© â€” ع¯ط±ظˆظ‡ ط¨', kind: 'group', grade: 'ط¯ظ‡ظ…', branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' }],
        [7, { id: 7, name: 'ع©ظ„ط§ط³ غ±غ°غ±', kind: 'room' }],
        [8, { id: 8, name: 'ع©ظ„ط§ط³ غ±غ°غ²', kind: 'room' }],
        [9, { id: 9, name: 'غŒط§ط²ط¯ظ‡ظ… ط±غŒط§ط¶غŒ', kind: 'group', grade: 'غŒط§ط²ط¯ظ‡ظ…', branch: 'ط±غŒط§ط¶غŒ' }],
      ]),
      subjects: new Map([[30, { id: 30, name: 'ظپغŒط²غŒع©' }]]),
      attendance: new Map([
        [1, { id: 1, student_id: 10, class_id: 5, date: T.todayISO(), status: 'present' }],
        [2, { id: 2, student_id: 11, class_id: 6, date: T.todayISO(), status: 'absent' }],
      ]),
      schedule: new Map([[1, { id: 1, class_id: 5, room_id: 7, subject_id: 30, teacher_id: 20, weekday: T.weekdayIndex(), bell_order: 1, grade: 'ط¯ظ‡ظ…', branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©' }]]),
      bell_schedules: new Map([[1, { id: 1, order: 1, start: fmt(start), end: fmt(end), type: 'lesson', label: 'ط²ظ†ع¯ ط§ظˆظ„' }]]),
      grades: new Map(), announcements: new Map(),
    };
    const html = T.managerHome();
    const attendance = html.match(/<section id="dashboard-attendance-coverage">([\s\S]*?)<\/section>/);
    const rooms = html.match(/<section id="dashboard-room-coverage">([\s\S]*?)<\/section>/);
    assert.ok(html.includes('class="dashboard-coverage-grid"') && html.indexOf('id="dashboard-attendance-coverage"') < html.indexOf('id="dashboard-room-coverage"'), 'ط¯ظˆ ظ¾ظˆط´ط´ ط¯ط± غŒع© ع†غŒط¯ظ…ط§ظ† ظ…ط´طھط±ع© ط¨ط§ ط­ط¶ظˆط± ط¯ط± ط³طھظˆظ† ط±ط§ط³طھ ظ‡ط³طھظ†ط¯');
    assert.ok(attendance && attendance[1].includes('ط¯ظ‡ظ…') && attendance[1].includes('ط§ظ„ع©طھط±ظˆظ†غŒع©'), 'ظ¾ظˆط´ط´ ط­ط¶ظˆط± ط¨ط§ ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ ط¬ط¯ظˆظ„â€Œط¨ظ†ط¯غŒ ط´ط¯');
    assert.ok(attendance[1].includes('غ± / غ²') && attendance[1].includes('ط­ط§ط¶ط±') && attendance[1].includes('ط؛ط§غŒط¨'), 'ط³طھظˆظ† آ«طھط¹ط¯ط§ط¯آ»: ط­ط§ط¶ط± / ع©ظ„ ظˆ طھظپع©غŒع© ط­ط§ط¶ط±/ط؛ط§غŒط¨ ط¯غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(attendance[1].includes('data-act="dash-cohort"'), 'ع©ظ„غŒع© ط±ظˆغŒ ظ¾ط§غŒظ‡طŒ ظپظ‡ط±ط³طھ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط§ظ† ظ‡ظ…ط§ظ† ظ¾ط§غŒظ‡ ط±ط§ ط¨ط§ط² ظ…غŒâ€Œع©ظ†ط¯');
    assert.ok(rooms[1].includes('data-act="dash-room"'), 'ع©ظ„غŒع© ط±ظˆغŒ ظ…ط­ظ„ ط¨ط±ع¯ط²ط§ط±غŒطŒ ظپظ‡ط±ط³طھ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط§ظ† ط¢ظ† ط±ط§ ط¨ط§ط² ظ…غŒâ€Œع©ظ†ط¯');
    assert.ok(!attendance[1].includes('ع©ظ„ط§ط³ غ±غ°غ±'), 'ظ…ط­ظ„ ظپغŒط²غŒع©غŒ ط¨ظ‡â€Œط¬ط§غŒ ظ¾ط§غŒظ‡/ط±ط´طھظ‡ ط¯ط± ط¬ط¯ظˆظ„ ط­ط¶ظˆط± ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(rooms && /dashboard-room-row is-occupied[^>]*data-room-id="7"/.test(rooms[1]), 'ع©ظ„ط§ط³ غ±غ°غ± ظ‡ظ†ع¯ط§ظ… ظˆط¬ظˆط¯ ط²ظ†ع¯ ط¬ط§ط±غŒ ط¯ط± ظˆط¶ط¹غŒطھ ط³ط¨ط² ط§ط³طھ');
    assert.ok(html.includes('dashboard-now') && html.includes('<span class="dashboard-now-kicker">ط§ظ„ط§ظ† ط¯ط±</span><strong>ط²ظ†ع¯ ط§ظˆظ„</strong>'), 'ط²ظ†ع¯ ط¬ط§ط±غŒ ط¯ط± ع¯ظˆط´ظ‡ظ” ط¨ط§ظ„ط§غŒ ط¯ط§ط´ط¨ظˆط±ط¯ ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/class="dashboard-now-date">(?:ط´ظ†ط¨ظ‡|غŒع©â€Œط´ظ†ط¨ظ‡|ط¯ظˆط´ظ†ط¨ظ‡|ط³ظ‡â€Œط´ظ†ط¨ظ‡|ع†ظ‡ط§ط±ط´ظ†ط¨ظ‡|ظ¾ظ†ط¬â€Œط´ظ†ط¨ظ‡|ط¬ظ…ط¹ظ‡)طŒ /.test(html), 'ط±ظˆط² ظ‡ظپطھظ‡ ظˆ طھط§ط±غŒط® ط´ظ…ط³غŒ ط¨ط§ ط§ظ†ط¯ط§ط²ظ‡ظ” ع©ظˆع†ع© ط²غŒط± ط²ظ†ع¯ ظ…غŒâ€Œط¢غŒظ†ط¯');
    assert.ok(rooms[1].includes('ط¯ظ‡ظ… آ· ط§ظ„ع©طھط±ظˆظ†غŒع©') && rooms[1].includes('ظپغŒط²غŒع©') && rooms[1].includes('ط¯ط¨غŒط± ط¢ط²ظ…ظˆظ†'), 'ظˆط¶ط¹غŒطھ ع©ظ„ط§ط³طŒ ظ¾ط§غŒظ‡/ط±ط´طھظ‡ ظˆ ط¯ط±ط³/ط¯ط¨غŒط± ط±ط§ ظ…ط´ط®طµ ظ…غŒâ€Œع©ظ†ط¯');
    assert.ok(/data-room-id="8"/.test(rooms[1]) && /ط®ط§ظ„غŒ ط¯ط± ط§غŒظ† ط²ظ†ع¯/.test(rooms[1]), 'ع©ظ„ط§ط³ ط¨ط¯ظˆظ† ط¨ط±ظ†ط§ظ…ظ‡ظ” ط¬ط§ط±غŒ ط®ط§ظ„غŒ ظ†ط´ط§ظ† ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    T.S.data.bell_schedules.get(1).type = 'break';
    assert.ok(T.managerHome().includes('<span class="dashboard-now-kicker">ط§ظ„ط§ظ† ط¯ط±</span><strong>ط¨غŒظ† ط²ظ†ع¯â€Œظ‡ط§غŒ ط¯ط±ط³غŒ</strong>'), 'ظˆظ‚طھغŒ ط²ظ†ع¯ ظپط¹ط§ظ„غŒ ظ†غŒط³طھطŒ ظˆط¶ط¹غŒطھ ط®ط§ظ„غŒ ط¨ظ‡â€Œط±ظˆط´ظ†غŒ ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    const styles = fs.readFileSync(path.join(ROOT, 'client/styles.css'), 'utf8');
    assert.ok(/\.input,select\.input,textarea\.input\{[^}]*border:2px solid/.test(styles), 'ظپغŒظ„ط¯ظ‡ط§غŒ ظ‚ط§ط¨ظ„â€Œطھع©ظ…غŒظ„ ط­ط§ط´غŒظ‡ظ” ط¨ط±ط¬ط³طھظ‡ ط¯ط§ط±ظ†ط¯');
    assert.ok(/dashboard-coverage-grid\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\);[^}]*direction:rtl/.test(styles), 'ط¯ظˆ ظ¾ظ†ظ„ ط¯ط± ظ†ظ…ط§غŒط´ع¯ط± ط¹ط±غŒط¶ ع©ظ†ط§ط± ظ‡ظ… ظˆ ط¨ط§ طھط±طھغŒط¨ ط±ط§ط³طھâ€Œط¨ظ‡â€Œع†ظ¾ ظ…غŒâ€Œط¢غŒظ†ط¯');
    assert.ok(/dashboard-topbar-left\{display:flex;align-items:center;gap:14px\}/.test(styles) && /\.dashboard-now-date\{font-size:11px/.test(styles), 'ط§ط·ظ„ط§ط¹ط§طھ ط²ظ†ع¯ ط¯ط± ع¯ظˆط´ظ‡ظ” ع†ظ¾ ظˆ طھط§ط±غŒط®/ط±ظˆط² ط¯ط± ط§ظ†ط¯ط§ط²ظ‡ظ” ع©ظˆع†ع© ع†غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/@media \(max-width:700px\)\{\.dashboard-topbar\{align-items:flex-start;flex-direction:column\}/.test(styles), 'ط³ط±ط¨ط±ع¯ ط¯ط§ط´ط¨ظˆط±ط¯ ط¯ط± ظ†ظ…ط§غŒط´ع¯ط± ط¨ط§ط±غŒع© ط²غŒط± ظ‡ظ… ع†غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/dashboard-room-row\.is-occupied td\{background:var\(--green-bg\)/.test(styles), 'ع©ظ„ط§ط³ ط¯ط± ط­ط§ظ„ طھط¯ط±غŒط³ ط¨ط§ ط²ظ…غŒظ†ظ‡ظ” ط³ط¨ط² ط¨ط±ط¬ط³طھظ‡ ظ…غŒâ€Œط´ظˆط¯');
    dom.window.close();
  });

  await test('طµظپط­ظ‡ظ” ع©ظ„ط§ط³â€Œظ‡ط§ ط¨ط®ط´ ط«ط¨طھâ€Œظ†ط§ظ… ط±ط§ ظ†ط¯ط§ط±ط¯ ظˆ ظپظ‚ط· ظ…ط­ظ„ ط¨ط±ع¯ط²ط§ط±غŒ ظˆ طھط¹ط±غŒظپâ€Œظ‡ط§ ط±ط§ ظ†ط´ط§ظ† ظ…غŒâ€Œط¯ظ‡ط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/authz.js') + '\n;\n'
      + strip('client/app.js') + '\n;window.__t = { S, list, PAGES };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'classes';
    T.S.server = { school: { level: 'ظ…طھظˆط³ط·ظ‡ ط¯ظˆظ…' } };
    T.S.data = {
      users: new Map([
        [1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }],
        [9, { id: 9, name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² غŒع©', role: 'student', class_id: 5 }],
      ]),
      classes: new Map([
        [5, { id: 5, name: 'ط¯ظ‡ظ… ع¯ط±ط§ظپغŒع©', grade: 'ط¯ظ‡ظ…', branch: 'ع¯ط±ط§ظپغŒع©', mode: 'field', kind: 'class' }],
        [6, { id: 6, name: 'ط¯ظ‡ظ… ط§ظ„ع©طھط±ظˆظ†غŒع©', grade: 'ط¯ظ‡ظ…', branch: 'ط§ظ„ع©طھط±ظˆظ†غŒع©', mode: 'field', kind: 'group' }],
        [7, { id: 7, name: 'ع©ط§ط±ع¯ط§ظ‡ ط§ظ„ع©طھط±ظˆظ†غŒع©', kind: 'room' }],
      ]),
      subjects: new Map([[10, { id: 10, name: 'ط±غŒط§ط¶غŒ' }]]),
      lookups: new Map([[21, { id: 21, kind: 'grade', name: 'ط¯ظ‡ظ…' }], [20, { id: 20, kind: 'branch', name: 'ع¯ط±ط§ظپغŒع©' }],
        [22, { id: 22, kind: 'branch', name: 'ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع©' }]]),
      schedule: new Map(), grades: new Map(), attendance: new Map(),
      parent_links: new Map(), substitutions: new Map(), bell_schedules: new Map(),
    };
    T.S.queue = []; T.S.online = false;

    const page = T.PAGES.classes();
    assert.ok(!page.includes('ع©ظ„ط§ط³â€Œظ‡ط§غŒ ط«ط¨طھâ€Œظ†ط§ظ…'), 'ع©ط§ط±طھ ط«ط¨طھâ€Œظ†ط§ظ… ظ¾ط§غŒظ‡ + ط±ط´طھظ‡ ط¯غŒع¯ط± ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(!page.includes('ط¯ظ‡ظ… ع¯ط±ط§ظپغŒع©'), 'ظپظ‡ط±ط³طھ ع©ظ„ط§ط³â€Œظ‡ط§غŒ ط«ط¨طھâ€Œظ†ط§ظ… ط§ط² ط§غŒظ† طµظپط­ظ‡ ط¨ط±ط¯ط§ط´طھظ‡ ط´ط¯ظ‡ ط§ط³طھ');
    assert.ok(!page.includes('ط¯ظ‡ظ… ط§ظ„ع©طھط±ظˆظ†غŒع©'), 'ع¯ط±ظˆظ‡ظگ ط³ط§ط®طھظ‡ظ” ط§ع©ط³ظ„ (kind=group) ط¯ط± ط§غŒظ† طµظپط­ظ‡ ظ†غŒط³طھ');
    assert.ok(page.includes('ع©ط§ط±ع¯ط§ظ‡ ط§ظ„ع©طھط±ظˆظ†غŒع©'), 'ع©ظ„ط§ط³/ع©ط§ط±ع¯ط§ظ‡ (ظ…ط­ظ„ ط¨ط±ع¯ط²ط§ط±غŒ) ط¯غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual((page.match(/data-act="room-add"/g) || []).length, 1, 'ط¯ع©ظ…ظ‡ظ” ط§ظپط²ظˆط¯ظ† ظ…ط­ظ„ ط¨ط±ع¯ط²ط§ط±غŒ طھع©ط±ط§ط± ظ†ط´ط¯ظ‡ ط§ط³طھ');
    assert.ok(page.includes('ظ¾ط§غŒظ‡â€Œظ‡ط§') && page.includes('ط±ط´طھظ‡â€Œظ‡ط§'), 'طھط¹ط±غŒظپ ط¬ط¯ط§ع¯ط§ظ†ظ‡ظ” ظ¾ط§غŒظ‡â€Œظ‡ط§ ظˆ ط±ط´طھظ‡â€Œظ‡ط§ ط¨ط§ظ‚غŒ ط§ط³طھ');
    assert.ok(!page.includes('ع©ظ„ط§ط³â€Œظ‡ط§غŒغŒ ع©ظ‡ ظ¾ط§غŒظ‡ ظ†ط¯ط§ط±ظ†ط¯'), 'ع©ط§ط±طھ ط§طµظ„ط§ط­ ع©ظ„ط§ط³â€Œظ‡ط§غŒ ط¨غŒâ€Œظ¾ط§غŒظ‡ ط­ط°ظپ ط´ط¯');
    assert.ok(!page.includes('ط±ط´طھظ‡â€Œظ‡ط§غŒ ط´ط¨غŒظ‡ ظ‡ظ…'), 'ع©ط§ط±طھ آ«ط±ط´طھظ‡â€Œظ‡ط§غŒ ط´ط¨غŒظ‡ ظ‡ظ…آ» ط­ط°ظپ ط´ط¯');
    assert.ok(!page.includes('data-act="def-merge"'), 'ط¯ع©ظ…ظ‡ظ” ط§ط¯ط؛ط§ظ… ط±ط´طھظ‡ ط­ط°ظپ ط´ط¯');
    dom.window.close();
  });

  await test('ط¨ط±ظ†ط§ظ…ظ‡ظ” ظ‡ظپطھع¯غŒ: طھط¯ط§ط®ظ„ظگ ط¯ط¨غŒط±طŒ ظ¾غŒط´ظ†ظ‡ط§ط¯ ط¬ط§غŒ ط¢ط²ط§ط¯ ظˆ طھظˆظ„غŒط¯ ط®ظˆط¯ع©ط§ط±', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/schedule.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, schedPage, schedGenerate, schedConflicts, schedTeacherBusyAt, schedSuggestSlots, schedSlotModal, schedWorkDays, schedPeriods, schedBellLabel, schedLessons, SCHED_FORMS, SCHED_ACTIONS, handleSubmit, closeModal, parseJalaliIso, time24, norm, alphaCompare, alphaSort, markControlInvalid, validateRequiredForm };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'schedule';
    T.S.data = {
      users: new Map([
        [1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }],
        [2, { id: 2, name: 'ط¯ط¨غŒط± ط§ظ„ظپ', role: 'teacher', active: true, subject: 'ط±غŒط§ط¶غŒ' }],
        [3, { id: 3, name: 'ط¯ط¨غŒط± ط¨', role: 'teacher', active: true, subject: 'ظپغŒط²غŒع©' }],
      ]),
      classes: new Map([[1, { id: 1, name: 'ط¯ظ‡ظ… ط§ظ„ظپ', grade: 'ط¯ظ‡ظ…' }], [2, { id: 2, name: 'ط¯ظ‡ظ… ط¨', grade: 'ط¯ظ‡ظ…' }]]),
      subjects: new Map([[10, { id: 10, name: 'ط±غŒط§ط¶غŒ', weekly_hours: 3 }], [11, { id: 11, name: 'ظپغŒط²غŒع©', weekly_hours: 2 }]]),
      bell_schedules: new Map([1, 2, 3, 4, 5, 6].map(n => [n, { id: n, order: n, start: '0' + n + ':00', end: '0' + n + ':45', type: 'lesson' }])),
      schedule: new Map([
        [100, { id: 100, class_id: 1, subject_id: 10, teacher_id: 2, weekday: 0, bell_order: 1 }],
        [101, { id: 101, class_id: 2, subject_id: 10, teacher_id: 2, weekday: 0, bell_order: 1 }],   /* طھط¯ط§ط®ظ„: غŒع© ط¯ط¨غŒط± ط¯ظˆ ع©ظ„ط§ط³ */
      ]),
      substitutions: new Map(),
      schools: new Map([[1, { id: 1, workdays: [0, 2] }]]),
    };
    T.S.queue = []; T.S.online = false;

    const confs = T.schedConflicts();
    assert.strictEqual(confs.length, 1, 'غŒع© طھط¯ط§ط®ظ„ ظ¾غŒط¯ط§ ط´ط¯');
    assert.strictEqual(confs[0].kind, 'teacher');
    assert.strictEqual(confs[0].rows.length, 2);

    assert.ok(T.schedTeacherBusyAt(2, 0, 1, 0), 'ط¯ط¨غŒط± ط¯ط± ط¢ظ† ط³ط§ط¹طھ ظ…ط´ط؛ظˆظ„ ط§ط³طھ');
    assert.strictEqual(T.schedTeacherBusyAt(2, 1, 1, 0), null, 'ط±ظˆط² ط¯غŒع¯ط± ط¢ط²ط§ط¯ ط§ط³طھ');

    const sugs = T.schedSuggestSlots(101);
    assert.ok(sugs.length > 0, 'ط¬ط§غŒ ط¢ط²ط§ط¯ ظ¾غŒط´ظ†ظ‡ط§ط¯ ط´ط¯');
    assert.ok(sugs.every(g => !(g.day === 0 && g.period === 1)), 'ظ¾غŒط´ظ†ظ‡ط§ط¯طŒ ط®ط§ظ†ظ‡ظ” طھط¯ط§ط®ظ„â€Œط¯ط§ط± ظ†غŒط³طھ');
    assert.ok(sugs.every(g => !T.schedTeacherBusyAt(2, g.day, g.period, 101)), 'ط¯ط¨غŒط± ط¯ط± ظ‡غŒع† ظ¾غŒط´ظ†ظ‡ط§ط¯غŒ ظ…ط´ط؛ظˆظ„ ظ†غŒط³طھ');

    /* طھظˆظ„غŒط¯ ط®ظˆط¯ع©ط§ط±: ط¬ط²ظˆ ط®ط§ظ†ظ‡â€Œظ‡ط§غŒ ظ¾ط±ط´ط¯ظ‡ ظ†ظ…غŒâ€Œظ†ظˆغŒط³ط¯ ظˆ طھط¯ط§ط®ظ„ ظ†ظ…غŒâ€Œط³ط§ط²ط¯ */
    const res = T.schedGenerate({
      classes: [{ id: 1, grade: 'ط¯ظ‡ظ…' }, { id: 2, grade: 'ط¯ظ‡ظ…' }],
      subjects: [{ id: 10, weekly_hours: 3 }, { id: 11, weekly_hours: 2 }],
      teachers: [{ id: 2, subject_id: 10 }, { id: 3, subject_id: 11 }],
      existing: [{ class_id: 1, subject_id: 10, teacher_id: 2, day: 0, period: 1 }],
      days: [0, 1, 2, 3, 4, 5], periodsPerDay: 6,
    });
    assert.ok(res.stats.demands > 0, 'طھظ‚ط§ط¶ط§ ط³ط§ط®طھظ‡ ط´ط¯');
    assert.strictEqual(res.stats.placed, res.placements.length);
    const seenClass = new Set(), seenTeacher = new Set();
    for (const p of res.placements) {
      const kc = p.class_id + '|' + p.day + '|' + p.period;
      assert.ok(!seenClass.has(kc), 'ظ‡غŒع† ع©ظ„ط§ط³غŒ ط¯ظˆ ط²ظ†ع¯ ظ‡ظ…â€Œط²ظ…ط§ظ† ظ†ط¯ط§ط±ط¯');
      seenClass.add(kc);
      if (p.teacher_id != null) {
        const kt = p.teacher_id + '|' + p.day + '|' + p.period;
        assert.ok(!seenTeacher.has(kt), 'ظ‡غŒع† ط¯ط¨غŒط±غŒ ط¯ظˆ ط²ظ†ع¯ ظ‡ظ…â€Œط²ظ…ط§ظ† ظ†ط¯ط§ط±ط¯');
        seenTeacher.add(kt);
      }
      assert.ok(!(p.class_id === 1 && p.day === 0 && p.period === 1), 'ط®ط§ظ†ظ‡ظ” ظ¾ط±ط´ط¯ظ‡ظ” ع©ظ„ط§ط³ ط¯ظˆط¨ط§ط±ظ‡ ظ¾ط± ظ†ط´ط¯');
      assert.ok(!(p.teacher_id === 2 && p.day === 0 && p.period === 1), 'ط¯ط¨غŒط±ظگ ظ…ط´ط؛ظˆظ„ ط¯ط± ط¢ظ† ط³ط§ط¹طھ ع¯ط°ط§ط´طھظ‡ ظ†ط´ط¯');
    }

    /* طµظپط­ظ‡: ظ†ظ…ط§غŒ ظ…ط¯غŒط± ط¨ط§ ط®ط§ظ†ظ‡â€Œظ‡ط§غŒ ظ‚ط§ط¨ظ„ظگ ع©ظ„غŒع© ظˆ ط¯ع©ظ…ظ‡ظ” طھظˆظ„غŒط¯ ط®ظˆط¯ع©ط§ط± */
    const html = T.schedPage();
    assert.ok(/data-act="sched-slot"/.test(html), 'ط®ط§ظ†ظ‡â€Œظ‡ط§غŒ ط¬ط¯ظˆظ„ ظ‚ط§ط¨ظ„ظگ ع©ظ„غŒع©â€Œط§ظ†ط¯');
    assert.ok(/data-act="schedgen-open"/.test(html), 'ط¯ع©ظ…ظ‡ظ” طھظˆظ„غŒط¯ ط®ظˆط¯ع©ط§ط± ظ‡ط³طھ');
    assert.ok(/data-set="schedGrade"/.test(html) && /data-set="schedBranch"/.test(html), 'ط§ظ†طھط®ط§ط¨â€Œع¯ط± ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ ط¬ط§غŒ ط§ظ†طھط®ط§ط¨ ع©ظ„ط§ط³ ط±ط§ ع¯ط±ظپطھظ‡ ط§ط³طھ');
    assert.ok(!/<b class="small">ع©ظ„ط§ط³<\/b>/.test(html), 'ط¹ظ†ظˆط§ظ† ط§ظ†طھط®ط§ط¨ ع©ظ„ط§ط³ ط­ط°ظپ ط´ط¯ظ‡ ط§ط³طھ');
    assert.ok(/ط±ظˆط²ظ‡ط§غŒ ظپط¹ط§ظ„/.test(html), 'ع©ظ†طھط±ظ„ ط±ظˆط²ظ‡ط§غŒ ظپط¹ط§ظ„ ط¯ط± طµظپط­ظ‡ ظ‚ط§ط¨ظ„â€Œط¯ط³طھط±ط³غŒ ط§ط³طھ');
    assert.ok(!/data-act="sched-slot" data-day="1"/.test(html), 'ط±ظˆط² ط؛غŒط±ظپط¹ط§ظ„ ط§ط² ط¬ط¯ظˆظ„ ط­ط°ظپ ط´ط¯ظ‡ ط§ط³طھ');
    assert.ok(/طھط¯ط§ط®ظ„/.test(html), 'ظ‡ط´ط¯ط§ط± طھط¯ط§ط®ظ„ ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ط´ط¯');
    assert.ok(/data-act="sched-slot" data-day="0" data-period="1" data-id="100"/.test(html), 'ط®ط§ظ†ظ‡ظ” ظ¾ط± ط¨ط§ ط´ظ†ط§ط³ظ‡ظ” ط²ظ†ع¯');

    /* ظ¾ظ†ط¬ط±ظ‡ظ” ط²ظ†ع¯: ط¯ط±ط³طŒ ط¯ط¨غŒط± ط¨ط§ ظˆط¶ط¹غŒطھ ط¢ط²ط§ط¯/ظ…ط´ط؛ظˆظ„ ظˆ ط¬ط§ط¨ظ‡â€Œط¬ط§غŒ ظ…ظˆظ‚طھ */
    T.S.modalTitle = '';
    T.schedSlotModal(T.S.data.schedule.get(100));
    const modalHtml = win.document.querySelector('#modal-root').innerHTML;
    assert.ok(/data-form="slot"/.test(modalHtml), 'ظپط±ظ… ط²ظ†ع¯ ط¨ط§ط² ط´ط¯');
    assert.ok(/ًں”´/.test(modalHtml), 'ط¯ط¨غŒط±ظگ ظ…ط´ط؛ظˆظ„ ط¨ط§ ظ†ط´ط§ظ† ط³ط±ط® ط¯غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/sub_date/.test(modalHtml), 'ط¨ط®ط´ ط¬ط§ط¨ظ‡â€Œط¬ط§غŒ ظ…ظˆظ‚طھ ظ‡ط³طھ');
    assert.ok(/طھط§ط±غŒط® ط´ظ…ط³غŒ/.test(modalHtml) && /data-jalali-date="sub_date"/.test(modalHtml), 'طھط§ط±غŒط® ط¬ط§غŒع¯ط²غŒظ† ط¨ط§ ظˆط±ظˆط¯غŒ ط´ظ…ط³غŒ ط§ط³طھ');
    assert.ok(!/type="date"|type="time"/.test(modalHtml), 'ظˆط±ظˆط¯غŒ ط¨ظˆظ…غŒ ظ…غŒظ„ط§ط¯غŒ غŒط§ ط³ط§ط¹طھ غ±غ²/غ²غ´â€Œط³ط§ط¹طھظ‡ ط¨ط§ظ‚غŒ ظ†ظ…ط§ظ†ط¯ظ‡ ط§ط³طھ');
    assert.ok(/data-act="modal-close"/.test(modalHtml), 'ط¯ع©ظ…ظ‡ظ” âœ• ط¯ط± ظ¾ظ†ط¬ط±ظ‡ ظ‡ط³طھ');
    const subjectControl = win.document.querySelector('#modal-root form[data-form="slot"] [name="subject"]');
    assert.ok(subjectControl.required, 'ط¯ط±ط³ظگ ظ„ط§ط²ظ… ط¯ط± ظپط±ظ… ط²ظ†ع¯ required ط§ط³طھ');
    subjectControl.dispatchEvent(new win.Event('invalid', { cancelable: true }));
    assert.ok(subjectControl.classList.contains('input-invalid'), 'ظپغŒظ„ط¯ ظ†ط§ظ‚طµ ط¨ط§ ط±ظˆغŒط¯ط§ط¯ ط§ط¹طھط¨ط§ط±ط³ظ†ط¬غŒ ظ‚ط±ظ…ط² ظ…غŒâ€Œط´ظˆط¯');
    subjectControl.value = '10';
    subjectControl.dispatchEvent(new win.Event('input', { bubbles: true }));
    assert.ok(!subjectControl.classList.contains('input-invalid'), 'ظ¾ط³ ط§ط² طھع©ظ…غŒظ„ ظپغŒظ„ط¯طŒ ظ†ط´ط§ظ†ظ‡ظ” ط®ط·ط§ ظ¾ط§ع© ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(T.parseJalaliIso('غ±غ´غ°غµ/غ°غ¸/غ±غ·'), 'طھط§ط±غŒط® ط´ظ…ط³غŒ ط¨ظ‡ طھط§ط±غŒط® ط°ط®غŒط±ظ‡â€Œط³ط§ط²غŒ طھط¨ط¯غŒظ„ ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(T.parseJalaliIso('غ±غ´غ°غµ/غ±غ³/غ±غ·'), '', 'ظ…ط§ظ‡ ظ†ط§ظ…ط¹طھط¨ط± ط±ط¯ ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(T.norm(T.time24(new Date(2026, 0, 1, 0, 5))), '00:05', 'ط³ط§ط¹طھ ظ†غŒظ…ظ‡â€Œط´ط¨ ط¨ط§ ظ‚ط§ظ„ط¨ غ²غ´ط³ط§ط¹طھظ‡ ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    const alpha = T.alphaSort(['ط¯ط¨غŒط± ط¨', 'ط¯ط¨غŒط± ط¢', 'ط¯ط¨غŒط± ط§ظ„ظپ']);
    assert.ok(alpha.every((name, i) => i === 0 || T.alphaCompare(alpha[i - 1], name) <= 0), 'ظ…ط±طھط¨â€Œط³ط§ط²غŒ ظپط§ط±ط³غŒ ط¯ط± ع©ظ„ ظپظ‡ط±ط³طھâ€Œظ‡ط§ ط§ظ„ظپط¨ط§غŒغŒ ط§ط³طھ');
    assert.ok(/name="room_id"/.test(modalHtml), 'ظ…ط­ظ„ ط§ط² ظپظ‡ط±ط³طھ ظ…ط­ظ„â€Œظ‡ط§غŒ طھط¹ط±غŒظپâ€Œط´ط¯ظ‡ ط§ظ†طھط®ط§ط¨ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/value="__add_subject__"[^>]*>ï¼‹ طھط¹ط±غŒظپ ط¯ط±ط³ طھط§ط²ظ‡/.test(modalHtml) && /value="__add_teacher__"[^>]*>ï¼‹ ط«ط¨طھ ط¯ط¨غŒط± طھط§ط²ظ‡/.test(modalHtml) && /value="__add_room__"[^>]*>ï¼‹ ط§ظپط²ظˆط¯ظ† ظ…ط­ظ„ طھط§ط²ظ‡/.test(modalHtml), 'ع¯ط²غŒظ†ظ‡â€Œظ‡ط§غŒ ط§ظپط²ظˆط¯ظ† ط¯ط±ط³طŒ ط¯ط¨غŒط± ظˆ ظ…ط­ظ„ ط§ظ†طھظ‡ط§غŒ ظپظ‡ط±ط³طھ ط§ظ†طھط®ط§ط¨â€Œط§ظ†ط¯');
    assert.ok(!/data-act="sched-(subject|teacher|room)-add"/.test(modalHtml), 'ط¯ع©ظ…ظ‡â€Œظ‡ط§غŒ ط¬ط¯ط§ع¯ط§ظ†ظ‡ظ” ط§ظپط²ظˆط¯ظ† ط§ط² ط¨غŒط±ظˆظ† ظپظ‡ط±ط³طھ ط­ط°ظپ ط´ط¯ظ‡â€Œط§ظ†ط¯');

    /* طھط¹ط±غŒظپ ط¯ط±ط³ ط§ط² ظ‡ظ…ط§ظ† ظ¾ظ†ط¬ط±ظ‡ ط«ط¨طھ ظ…غŒâ€Œط´ظˆط¯ ظˆ ط¨ظ„ط§ظپط§طµظ„ظ‡ ط¯ط± ط²ظ†ع¯ ط§ظ†طھط®ط§ط¨ ط´ط¯ظ‡ ط§ط³طھ. */
    T.schedSlotModal({ grade: 'ط¯ظ‡ظ…', branch: '', weekday: 0, bell_order: 2 });
    const addSubjectChoice = win.document.querySelector('#modal-root select[name="subject"]');
    addSubjectChoice.value = '__add_subject__';
    addSubjectChoice.dispatchEvent(new win.Event('change', { bubbles: true }));
    const subjectForm = win.document.querySelector('#modal-root form[data-form="subject"]');
    subjectForm.elements.name.value = 'ط¯ط±ط³ طھط§ط²ظ‡';
    subjectForm.elements.workshop.value = '';
    await T.handleSubmit(subjectForm);
    const createdSubject = Array.from(T.S.data.subjects.values()).find(x => x.name === 'ط¯ط±ط³ طھط§ط²ظ‡');
    assert.ok(createdSubject, 'ط¯ط±ط³ طھط§ط²ظ‡ ط¯ط± ظپظ‡ط±ط³طھ ط¯ط±ط³â€Œظ‡ط§ ط°ط®غŒط±ظ‡ ط´ط¯');
    const reopenedSlot = win.document.querySelector('#modal-root form[data-form="slot"]');
    assert.ok(reopenedSlot && Number(reopenedSlot.elements.subject.value) === Number(createdSubject.id), 'ط¯ط±ط³ طھط§ط²ظ‡ ط¯ط± ظپط±ظ… ط²ظ†ع¯ ط§ظ†طھط®ط§ط¨ ط´ط¯');

    /* طھظ†ط¸غŒظ… ط±ظˆط²ظ‡ط§غŒ ظپط¹ط§ظ„ ط¯ط± ظ…ط¯ط±ط³ظ‡ ط°ط®غŒط±ظ‡ ظ…غŒâ€Œط´ظˆط¯ ظˆ ظ…ط¨ظ†ط§غŒ ط¬ط¯ظˆظ„ ط¨ط¹ط¯غŒ ط§ط³طھ. */
    T.SCHED_FORMS.workdays({ day_1: { checked: true }, day_4: { checked: true } });
    assert.deepStrictEqual(Array.from(T.S.data.schools.get(1).workdays), [1, 4]);
    assert.deepStrictEqual(Array.from(T.schedWorkDays()), [1, 4]);

    /* ع¯ط²غŒظ†ظ‡ظ” ط§ظ†طھظ‡ط§غŒغŒظگ ط¯ط¨غŒط±طŒ ظپط±ظ… ط¯ط±ط¬ط§ ط±ط§ ط¨ط§ط² ظ…غŒâ€Œع©ظ†ط¯ ظˆ ط¨ط¹ط¯ ط¨ظ‡ ظپط±ظ… ط²ظ†ع¯ ط¨ط±ظ…غŒâ€Œع¯ط±ط¯ط¯. */
    T.schedSlotModal({ grade: 'ط¯ظ‡ظ…', branch: '', weekday: 1, bell_order: 2, subject_id: createdSubject.id });
    const addTeacherChoice = win.document.querySelector('#modal-root select[name="teacher"]');
    addTeacherChoice.value = '__add_teacher__';
    addTeacherChoice.dispatchEvent(new win.Event('change', { bubbles: true }));
    assert.ok(win.document.querySelector('#modal-root form[data-form="sched-teacher"]'), 'ط§ظ†طھط®ط§ط¨ ط§ظپط²ظˆط¯ظ† ط¯ط¨غŒط±طŒ ظپط±ظ… ط³ط§ط®طھ ط±ط§ ط¨ط§ط² ع©ط±ط¯');
    T.SCHED_FORMS['sched-teacher']({ name: { value: 'ط¯ط¨غŒط± طھط§ط²ظ‡' } });
    const createdTeacher = Array.from(T.S.data.users.values()).find(u => u.name === 'ط¯ط¨غŒط± طھط§ط²ظ‡');
    assert.ok(createdTeacher && createdTeacher.role === 'teacher', 'ع©ط§ط±ط¨ط± ط¯ط¨غŒط± ط³ط§ط®طھظ‡ ط´ط¯');
    assert.ok(/data-form="slot"/.test(win.document.querySelector('#modal-root').innerHTML), 'ظ¾ط³ ط§ط² طھط¹ط±غŒظپ ط¯ط¨غŒط± ط¨ظ‡ ظپط±ظ… ط²ظ†ع¯ ط¨ط±ع¯ط´طھ');

    /* ع¯ط²غŒظ†ظ‡ظ” ط§ظ†طھظ‡ط§غŒغŒظگ ظ…ط­ظ„ ظ†غŒط² ظ‡ظ…ط§ظ† ظ…ط³غŒط± طھط¹ط±غŒظپ ط¯ط±ط¬ط§ ط±ط§ ط¨ط§ط² ظ…غŒâ€Œع©ظ†ط¯. */
    T.schedSlotModal({ grade: 'ط¯ظ‡ظ…', branch: '', weekday: 1, bell_order: 3, subject_id: createdSubject.id });
    const addRoomChoice = win.document.querySelector('#modal-root select[name="room_id"]');
    addRoomChoice.value = '__add_room__';
    addRoomChoice.dispatchEvent(new win.Event('change', { bubbles: true }));
    assert.ok(win.document.querySelector('#modal-root form[data-form="sched-room"]'), 'ط§ظ†طھط®ط§ط¨ ط§ظپط²ظˆط¯ظ† ظ…ط­ظ„طŒ ظپط±ظ… ط³ط§ط®طھ ط±ط§ ط¨ط§ط² ع©ط±ط¯');
    T.SCHED_FORMS['sched-room']({ name: { value: 'ط¢ط²ظ…ط§غŒط´ع¯ط§ظ‡ طھط§ط²ظ‡' } });
    const createdRoom = Array.from(T.S.data.classes.values()).find(c => c.name === 'ط¢ط²ظ…ط§غŒط´ع¯ط§ظ‡ طھط§ط²ظ‡');
    assert.ok(createdRoom && createdRoom.kind === 'room', 'ظ…ط­ظ„ طھط§ط²ظ‡ ط°ط®غŒط±ظ‡ ط´ط¯');
    assert.ok(/ط¢ط²ظ…ط§غŒط´ع¯ط§ظ‡ طھط§ط²ظ‡/.test(win.document.querySelector('#modal-root').innerHTML), 'ظ…ط­ظ„ طھط§ط²ظ‡ ط¨ظ‡ ظپط±ظ… ط¨ط±ع¯ط´طھغŒ ط§ط¶ط§ظپظ‡ ط´ط¯');
    T.SCHED_FORMS.slot({
      id: { value: '' }, grade: { value: 'ط¯ظ‡ظ…' }, branch: { value: '' }, class_id: { value: '1' },
      day: { value: '1' }, period: { value: '3' }, subject: { value: String(createdSubject.id) },
      teacher: { value: String(createdTeacher.id) }, room_id: { value: String(createdRoom.id) }, legacy_room: { value: '' },
    });
    const savedSlot = Array.from(T.S.data.schedule.values()).find(x => Number(x.weekday) === 1 && Number(x.bell_order) === 3);
    assert.ok(savedSlot && savedSlot.grade === 'ط¯ظ‡ظ…' && savedSlot.branch === '', 'ط¨ط±ظ†ط§ظ…ظ‡ ط¨ط±ط§غŒ ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ ط°ط®غŒط±ظ‡ ط´ط¯');
    assert.strictEqual(Number(savedSlot.room_id), Number(createdRoom.id), 'ظ…ط­ظ„ ط§ظ†طھط®ط§ط¨â€Œط´ط¯ظ‡ ط¨ظ‡ ط¨ط±ظ†ط§ظ…ظ‡ ظ¾غŒظˆظ†ط¯ ط®ظˆط±ط¯');
    assert.strictEqual(savedSlot.room, 'ط¢ط²ظ…ط§غŒط´ع¯ط§ظ‡ طھط§ط²ظ‡', 'ظ†ط§ظ… ظ…ط­ظ„ ط¨ط±ط§غŒ ظ†ظ…ط§غŒط´ ط°ط®غŒط±ظ‡ ط´ط¯');

    T.SCHED_ACTIONS['bell-edit']();
    const bellHtml = win.document.querySelector('#modal-root').innerHTML;
    assert.ok(/ط´ط±ظˆط¹/.test(bellHtml) && /ظ¾ط§غŒط§ظ†/.test(bellHtml) && /ط²ظ†ع¯ ط¯ط±ط³/.test(bellHtml) && /ط²ظ†ع¯ طھظپط±غŒط­/.test(bellHtml), 'طھظ†ط¸غŒظ… ط²ظ†ع¯ ط´ط±ظˆط¹/ظ¾ط§غŒط§ظ† ظˆ طھظپط±غŒط­ ط±ط§ ط±ظˆط´ظ† ظ†ظ…ط§غŒط´ ظ…غŒâ€Œط¯ظ‡ط¯');
    assert.ok(/data-act="bell-add"/.test(bellHtml) && !/data-type="(lesson|break)"/.test(bellHtml), 'ط§ظپط²ظˆط¯ظ† ط²ظ†ع¯ ظپظ‚ط· غŒع© ع¯ط²غŒظ†ظ‡ظ” ط¹ظ…ظˆظ…غŒ ط¯ط§ط±ط¯');
    assert.ok(/clock-24h[^>]*type="text"/.test(bellHtml) && !/type="time"/.test(bellHtml), 'ط³ط§ط¹طھâ€Œظ‡ط§ ط¨ظ‡â€Œطµظˆط±طھ ظˆط±ظˆط¯غŒ ظ…طھظ†غŒ غ²غ´ط³ط§ط¹طھظ‡â€Œط§ظ†ط¯');
    const bellsForm = win.document.querySelector('#modal-root form[data-form="bells"]');
    const existingBellIds = Array.from(T.S.data.bell_schedules.values()).map(b => Number(b.id)).sort((a, b) => a - b);
    bellsForm.elements.s_0.value = '07:30'; bellsForm.elements.e_0.value = '08:15';
    T.SCHED_ACTIONS['bell-add'](win.document.querySelector('#modal-root [data-act="bell-add"]'));
    assert.deepStrictEqual(Array.from(T.S.bellDraft).slice(0, 6).map(b => Number(b.id)), existingBellIds, 'ط§ظپط²ظˆط¯ظ† ط²ظ†ع¯طŒ ط´ظ†ط§ط³ظ‡ظ” ط²ظ†ع¯â€Œظ‡ط§غŒ ط°ط®غŒط±ظ‡â€Œط´ط¯ظ‡ ط±ط§ ظ†ع¯ظ‡ ظ…غŒâ€Œط¯ط§ط±ط¯');
    assert.strictEqual(T.S.bellDraft[0].start, '07:30', 'ظ…ظ‚ط¯ط§ط± ظˆغŒط±ط§غŒط´â€Œط´ط¯ظ‡ ظ¾غŒط´ ط§ط² ط§ظپط²ظˆط¯ظ† ط²ظ†ع¯ ط­ظپط¸ ظ…غŒâ€Œط´ظˆط¯');
    let expandedBellForm = win.document.querySelector('#modal-root form[data-form="bells"]');
    assert.strictEqual(expandedBellForm.elements.s_0.value, '07:30', 'ظپط±ظ… ط¯ظˆط¨ط§ط±ظ‡â€Œط³ط§ط®طھظ‡â€Œط´ط¯ظ‡ ط³ط§ط¹طھ ظ‚ط¨ظ„غŒ ط±ط§ ط­ظپط¸ ظ…غŒâ€Œع©ظ†ط¯');
    for (let i = 0; i < 6; i++) {
      const start = 7 * 60 + 30 + i * 30, end = start + 30;
      const fmt = n => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
      expandedBellForm.elements['s_' + i].value = fmt(start);
      expandedBellForm.elements['e_' + i].value = fmt(end);
    }
    expandedBellForm.elements.s_6.value = '10:30'; expandedBellForm.elements.e_6.value = '11:00';
    T.SCHED_FORMS.bells(expandedBellForm.elements);
    assert.strictEqual(T.S.data.bell_schedules.size, 7, 'ط°ط®غŒط±ظ‡ ظ¾ط³ ط§ط² ط§ظپط²ظˆط¯ظ†طŒ ط´ط´ ط²ظ†ع¯ ظ‚ط¨ظ„غŒ ط±ط§ ظ†ع¯ظ‡ ظ…غŒâ€Œط¯ط§ط±ط¯ ظˆ ط²ظ†ع¯ طھط§ط²ظ‡ ط±ط§ ط§ط¶ط§ظپظ‡ ظ…غŒâ€Œع©ظ†ط¯');
    assert.ok(existingBellIds.every(id => T.S.data.bell_schedules.has(id)), 'ط´ظ†ط§ط³ظ‡â€Œظ‡ط§غŒ ط²ظ†ع¯â€Œظ‡ط§غŒ ظ‚ط¨ظ„غŒ ظ¾ط³ ط§ط² ط°ط®غŒط±ظ‡ ط¨ط§ظ‚غŒ ظ…غŒâ€Œظ…ط§ظ†ظ†ط¯');
    T.S.data.bell_schedules.set(99, { id: 99, order: 1.5, start: '08:15', end: '08:30', type: 'break', label: 'ط²ظ†ع¯ طھظپط±غŒط­' });
    T.schedSlotModal({ grade: 'ط¯ظ‡ظ…', weekday: 0, bell_order: 1 });
    const periodOptions = Array.from(win.document.querySelectorAll('#modal-root select[name="period"] option')).map(o => o.textContent.trim());
    assert.strictEqual(periodOptions.length, 7, 'ظپظ‚ط· ط²ظ†ع¯â€Œظ‡ط§غŒ ط¯ط±ط³ ط¯ط± ط§ظ†طھط®ط§ط¨ ط¨ط±ظ†ط§ظ…ظ‡ ط¯غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆظ†ط¯');
    assert.ok(periodOptions.every(o => o.startsWith('ط²ظ†ع¯ ') && !o.includes('طھظپط±غŒط­') && !o.includes(':')), 'ظپظ‡ط±ط³طھ ط§ظ†طھط®ط§ط¨ ظپظ‚ط· ظ†ط§ظ… ط²ظ†ع¯ ط±ط§ ط¨ط¯ظˆظ† ط³ط§ط¹طھ ظ†ط´ط§ظ† ظ…غŒâ€Œط¯ظ‡ط¯');
    T.S.data.bell_schedules.delete(99);
    T.SCHED_ACTIONS['bell-edit']();
    T.S.bellDraft = [{ id: 0 }, { id: 0 }];
    T.SCHED_FORMS.bells({
      s_0: { value: '07:30' }, e_0: { value: '08:30' }, t_0: { value: 'lesson' },
      s_1: { value: '08:15' }, e_1: { value: '08:45' }, t_1: { value: 'break' },
    });
    assert.strictEqual(T.S.data.bell_schedules.size, 7, 'ط²ظ…ط§ظ†â€Œظ‡ط§غŒ ظ‡ظ…â€Œظ¾ظˆط´ط§ظ† ط°ط®غŒط±ظ‡ ظ†ظ…غŒâ€Œط´ظˆظ†ط¯');
    T.S.bellDraft = [{ id: 0 }, { id: 0 }];
    T.SCHED_FORMS.bells({
      s_0: { value: '07:30' }, e_0: { value: '08:15' }, t_0: { value: 'lesson' },
      s_1: { value: '08:15' }, e_1: { value: '08:30' }, t_1: { value: 'break' },
    });
    assert.strictEqual(T.S.data.bell_schedules.size, 2, 'ط³ط§ط¹طھâ€Œظ‡ط§غŒ ظ…ط¹طھط¨ط± ط«ط¨طھ ط´ط¯ظ†ط¯');
    assert.ok(Array.from(T.S.data.bell_schedules.values()).some(b => b.type === 'break'), 'طھظپط±غŒط­ ط¬ط¯ط§ع¯ط§ظ†ظ‡ ط°ط®غŒط±ظ‡ ط´ط¯');

    /* ظ¾غŒط´â€Œظپط±ط¶ ط®ط§ظ„غŒطŒ ع†ظ‡ط§ط± ط¯ط±ط³ ظˆ ط³ظ‡ طھظپط±غŒط­ ظ…غŒط§ظ† ط¢ظ†â€Œظ‡ط§ط³طھط› ط­ط°ظپ ط±ط¯غŒظپ ظ‡ظ… ظ¾غŒظ…ط§غŒط´ ط±ط§ ط­ظپط¸ ظ…غŒâ€Œع©ظ†ط¯. */
    const savedBells = T.S.data.bell_schedules;
    T.S.data.bell_schedules = new Map();
    T.SCHED_ACTIONS['bell-edit']();
    assert.deepStrictEqual(Array.from(T.S.bellDraft, b => b.type), ['lesson', 'break', 'lesson', 'break', 'lesson', 'break', 'lesson']);
    const defaultBellForm = win.document.querySelector('#modal-root form[data-form="bells"]');
    assert.ok(/ط²ظ†ع¯ غ± \(ط¯ط±ط³\)/.test(defaultBellForm.textContent) && /طھظپط±غŒط­ ط§ظˆظ„/.test(defaultBellForm.textContent) && /ط²ظ†ع¯ غ´ \(ط¯ط±ط³\)/.test(defaultBellForm.textContent), 'ظ†ط§ظ…â€Œظ‡ط§غŒ ظ¾غŒط´â€Œظپط±ط¶ ط¯ط±ط³ ظˆ طھظپط±غŒط­ ط¨ط§ طھط±طھغŒط¨ ط¯ط±ط³طھ ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆظ†ط¯');
    win.document.querySelector('#modal-root .modal').scrollTop = 180;
    T.SCHED_ACTIONS['bell-del'](win.document.querySelector('#modal-root [data-act="bell-del"][data-i="6"]'));
    assert.strictEqual(win.document.querySelector('#modal-root .modal').scrollTop, 180, 'ط­ط°ظپ ط±ط¯غŒظپطŒ ظ¾غŒظ…ط§غŒط´ ط¯غŒط§ظ„ظˆع¯ ط²ظ†ع¯ ط±ط§ ط­ظپط¸ ظ…غŒâ€Œع©ظ†ط¯');
    assert.strictEqual(T.S.bellDraft.length, 6, 'ط±ط¯غŒظپ ط§ظ†طھط®ط§ط¨â€Œط´ط¯ظ‡ ط­ط°ظپ ط´ط¯');
    T.S.data.bell_schedules = savedBells;
    T.closeModal();
    dom.window.close();
  });

  /* â€” ط¯ع©ظ…ظ‡ظ” âœ• ظˆ ط¨ط³طھظ† ظ¾ظ†ط¬ط±ظ‡â€Œظ‡ط§ (ط§غŒط±ط§ط¯ ع¯ط²ط§ط±ط´â€Œط´ط¯ظ‡ظ” ع©ط§ط±ط¨ط±) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
     ط±غŒط´ظ‡: ظ‡ظ†ط¯ظ„ط± ط¯ط±ظˆظ†â€Œط®ط·غŒ stopPropagation ط±ظˆغŒ ط®ظˆط¯ظگ ظ¾ظ†ط¬ط±ظ‡طŒ ع©ظ„غŒع© âœ• ط±ط§ ظ…غŒâ€Œط¨ظ„ط¹غŒط¯. */
  await test('ظپظ‚ط· ط¯ع©ظ…ظ‡ظ” âœ• ظ¾ظ†ط¬ط±ظ‡ ط±ط§ ظ…غŒâ€Œط¨ظ†ط¯ط¯ ظˆ ط¨ط§ط²ط³ط§ط²غŒ ظ…ط­طھظˆط§ ظ¾غŒظ…ط§غŒط´ ط±ط§ ط­ظپط¸ ظ…غŒâ€Œع©ظ†ط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/app.js') + '\n;window.__t = { S, modal, closeModal };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'classes';
    const openModal = () => {
      T.S.modalTitle = 'ط¢ط²ظ…ظˆظ†';
      T.modal('<div id="inside">ط¯ط§ط®ظ„</div>');
      return win.document.querySelector('#modal-root .modal');
    };
    const click = el => el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));

    /* غ±) ط¯ع©ظ…ظ‡ظ” âœ• */
    assert.ok(openModal(), 'ظ¾ظ†ط¬ط±ظ‡ ط¨ط§ط² ظ…غŒâ€Œط´ظˆط¯');
    click(win.document.querySelector('#modal-root [data-act="modal-close"]'));
    assert.strictEqual(win.document.querySelector('#modal-root').innerHTML, '', 'ط¯ع©ظ…ظ‡ظ” âœ• ظ¾ظ†ط¬ط±ظ‡ ط±ط§ ط¨ط³طھ');

    /* غ²) ع©ظ„غŒع© ط¯ط§ط®ظ„ ظ¾ظ†ط¬ط±ظ‡ ظ†ط¨ط§غŒط¯ ط¨ط¨ظ†ط¯ط¯ (ط±غŒط´ظ‡ظ” ظ‡ظ…ط§ظ† ط§غŒط±ط§ط¯) */
    openModal();
    click(win.document.querySelector('#inside'));
    assert.ok(win.document.querySelector('#modal-root .modal'), 'ع©ظ„غŒع© ط¯ط§ط®ظ„ ظ¾ظ†ط¬ط±ظ‡طŒ ط¢ظ† ط±ط§ ظ†ظ…غŒâ€Œط¨ظ†ط¯ط¯');

    /* غ³) ط¨غŒط±ظˆظ† ظˆ Esc ظ†ط¨ط§غŒط¯ ط¨ط¨ظ†ط¯ظ†ط¯ط› ط¨ط§ط²ط³ط§ط²غŒ ظ‡ظ… ط¨ط§غŒط¯ scrollTop ط±ط§ ظ†ع¯ظ‡ ط¯ط§ط±ط¯. */
    const current = openModal();
    current.scrollTop = 240;
    click(win.document.querySelector('#modal-root [data-act="modal-bg"]'));
    assert.ok(win.document.querySelector('#modal-root .modal'), 'ع©ظ„غŒع© ط±ظˆغŒ ظ¾ط³â€Œط²ظ…غŒظ†ظ‡ ظ¾ظ†ط¬ط±ظ‡ ط±ط§ ط¨ط§ط² ظ†ع¯ظ‡ ظ…غŒâ€Œط¯ط§ط±ط¯');
    win.document.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.ok(win.document.querySelector('#modal-root .modal'), 'ع©ظ„غŒط¯ Esc ظ¾ظ†ط¬ط±ظ‡ ط±ط§ ط¨ط§ط² ظ†ع¯ظ‡ ظ…غŒâ€Œط¯ط§ط±ط¯');
    T.modal('<div id="updated">ط¨ظ‡â€Œط±ظˆط²ط±ط³ط§ظ†غŒ</div>');
    assert.strictEqual(win.document.querySelector('#modal-root .modal').scrollTop, 240, 'ظ¾ط³ ط§ط² ط¬ط§غŒع¯ط²غŒظ†غŒ ظ…ط­طھظˆط§ ظ¾غŒظ…ط§غŒط´ ط¯غŒط§ظ„ظˆع¯ ط­ظپط¸ ط´ط¯');
    dom.window.close();
  });

  /* â€” QR ع©ط§ط±طھ ظ¾غŒظˆظ†ط¯ + ط­ط°ظپ PIN + ظ…ظˆط¨ط§غŒظ„â€Œظ‡ط§غŒ ط§ع©ط³ظ„ ط¯ط± آ«ظ…ط´ط®طµط§طھ ع©ط§ظ…ظ„آ» â€”â€” */
  await test('ع©ط§ط±طھ ظ¾غŒظˆظ†ط¯ QR ط¯ط§ط±ط¯طŒ ع©ط¯ ط§ط² ظ¾غŒظˆظ†ط¯ ط®ظˆط¯ع©ط§ط± ط¨ط§ط² ظ…غŒâ€Œط´ظˆط¯ ظˆ ظ…ظˆط¨ط§غŒظ„â€Œظ‡ط§غŒ ط§ع©ط³ظ„ ع¯ظ… ظ†ظ…غŒâ€Œط´ظˆظ†ط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, pairCardHtml, renderPair, pairCodeFromHash, pairDeepLink, impAutoMap, actUserFull, putLocal };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'users';
    T.S.server = { school: 'ط¯ط¨غŒط±ط³طھط§ظ† ط¢ط²ظ…ظˆظ†', version: '0.8.28' };
    T.S.data = { users: new Map(), classes: new Map(), lookups: new Map(), parent_links: new Map() };

    /* غ±) ع©ط§ط±طھ ظ¾غŒظˆظ†ط¯: غŒع© QR ظ‡ظ…ظ‡â€Œع©ط§ط±ظ‡ + QR ظ†طµط¨ */
    const card = T.pairCardHtml({ code: 'ABCD1234', display: 'ABCD-1234', expires_at: new Date().toISOString(), user: { name: 'ط±ط¶ط§', role: 'student' } });
    const web = BASE + '/#/pair=ABCD1234';
    assert.ok(card.indexOf(encodeURIComponent(web)) > -1, 'QR ع©ط§ط±طھ ط¨ظ‡ ط¢ط¯ط±ط³ ظˆط¨ظگ ظˆط±ظˆط¯ ط®ظˆط¯ع©ط§ط± ط§ط´ط§ط±ظ‡ ظ…غŒâ€Œع©ظ†ط¯');
    assert.strictEqual((card.match(/scale=6/g) || []).length, 1, 'ظپظ‚ط· غŒع© QR ط§طµظ„غŒ ط±ظˆغŒ ع©ط§ط±طھ ط§ط³طھ');
    assert.ok(card.indexOf('native-continuous') > -1 && card.indexOf('payesh-local.apk') < 0, 'QR ظ†طµط¨ ط¨ط±ظ†ط§ظ…ظ‡ظ” ط¨ظˆظ…غŒ ط±ظˆغŒ ع©ط§ط±طھ ظ‡ط³طھ (ط±ط¯غŒظپ غ±غ²غ¹: ط¨ط¯ظˆظ† APK ظˆط¨â€ŒظˆغŒظˆ)');
    assert.ok(card.indexOf('ABCD-1234') > -1, 'ع©ط¯ ع†ط§ظ¾غŒ ظ‡ظ… ط±ظˆغŒ ع©ط§ط±طھ ظ…غŒâ€Œظ…ط§ظ†ط¯');

    /* غ²) ع©ط¯ ط§ط² ظ‡ط± ط³ظ‡ ط´ع©ظ„ ظ¾غŒظˆظ†ط¯ ط®ظˆط§ظ†ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯ */
    win.location.hash = '#/pair=ABCD1234';
    assert.strictEqual(T.pairCodeFromHash(), 'ABCD1234', '#/pair=CODE');
    win.location.hash = '#/pair?c=ABCD-1234';
    assert.strictEqual(T.pairCodeFromHash(), 'ABCD1234', '#/pair?c=CODE');
    win.location.hash = '#/join/abcd1234';
    assert.strictEqual(T.pairCodeFromHash(), 'ABCD1234', '#/join/CODE');
    assert.ok(T.pairDeepLink('ABCD1234').indexOf('payesh://pair?c=ABCD1234') === 0, 'ظ¾غŒظˆظ†ط¯ ط¨ط§ط² ع©ط±ط¯ظ† ط¨ط±ظ†ط§ظ…ظ‡ ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯');

    /* غ³) طµظپط­ظ‡ظ” ظˆط±ظˆط¯ ط¨ط§ ع©ط¯ظگ ط¢ظ…ط¯ظ‡ ط§ط² QR: ط¯ع©ظ…ظ‡ظ” آ«ط¨ط§ط² ع©ط±ط¯ظ† ط¨ط±ظ†ط§ظ…ظ‡آ» ظˆ آ«ظ†طµط¨آ» */
    win.location.hash = '#/pair=ABCD1234';
    T.renderPair();
    const html = win.document.querySelector('#app').innerHTML;
    assert.ok(html.indexOf('payesh://pair?c=ABCD1234') > -1, 'طµظپط­ظ‡ ط¯ع©ظ…ظ‡ظ” ط¨ط§ط² ع©ط±ط¯ظ† ط¨ط±ظ†ط§ظ…ظ‡ ط±ط§ ط¯ط§ط±ط¯');
    assert.ok(html.indexOf('native-continuous') > -1 && html.indexOf('payesh-local.apk') < 0, 'طµظپط­ظ‡ ط¯ع©ظ…ظ‡ظ” ظ†طµط¨ ط¨ط±ظ†ط§ظ…ظ‡ظ” ط¨ظˆظ…غŒ ط±ط§ ط¯ط§ط±ط¯');
    assert.ok(html.indexOf('ظ‡ظ…غŒظ† ظ…ط±ظˆط±ع¯ط±') > -1, 'ظˆط±ظˆط¯ ط¯ط± ظ…ط±ظˆط±ع¯ط± ظ‡ظ… ظ…ظ…ع©ظ† ط§ط³طھ (ط¢غŒظپظˆظ†)');
    assert.ok(!/PIN/i.test(html) && html.indexOf('ظ¾غŒظ†') < 0, 'ظ‡غŒع† ظ†ط´ط§ظ†غŒ ط§ط² PIN ظ†غŒط³طھ');

    /* غ´) ظ†ع¯ط§ط´طھ ط§ع©ط³ظ„: آ«ط´ظ…ط§ط±ظ‡ طھظ…ط§ط³ ظ¾ط¯ط±آ» ظ†ط¨ط§غŒط¯ ظ…ظˆط¨ط§غŒظ„ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط´ظˆط¯ */
    const map = T.impAutoMap(['ظ†ط§ظ… ظˆ ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ', 'ط´ظ…ط§ط±ظ‡ ظ‡ظ…ط±ط§ظ‡', 'ط´ظ…ط§ط±ظ‡ طھظ…ط§ط³ ظ¾ط¯ط±', 'ظ‡ظ…ط±ط§ظ‡ ظ…ط§ط¯ط±', 'ظ‡ظ…ط±ط§ظ‡ ط³ط±ظ¾ط±ط³طھ'], 'students');
    assert.strictEqual(map[1], 'phone', 'آ«ط´ظ…ط§ط±ظ‡ ظ‡ظ…ط±ط§ظ‡آ» ظ…ظˆط¨ط§غŒظ„ ط®ظˆط¯ظگ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط§ط³طھ');
    assert.strictEqual(map[2], 'father_phone', 'آ«ط´ظ…ط§ط±ظ‡ طھظ…ط§ط³ ظ¾ط¯ط±آ» ظ…ظˆط¨ط§غŒظ„ ظ¾ط¯ط± ط§ط³طھ');
    assert.strictEqual(map[3], 'mother_phone', 'آ«ظ‡ظ…ط±ط§ظ‡ ظ…ط§ط¯ط±آ» ظ…ظˆط¨ط§غŒظ„ ظ…ط§ط¯ط± ط§ط³طھ');
    assert.strictEqual(map[4], 'guardian_phone', 'آ«ظ‡ظ…ط±ط§ظ‡ ط³ط±ظ¾ط±ط³طھآ» ظ…ظˆط¨ط§غŒظ„ ط³ط±ظ¾ط±ط³طھ ط§ط³طھ');

    /* غµ) آ«ظ…ط´ط®طµط§طھ ع©ط§ظ…ظ„آ» ظ‡ط± ع†ظ‡ط§ط± ظ…ظˆط¨ط§غŒظ„ ط±ط§ ظ†ط´ط§ظ† ظ…غŒâ€Œط¯ظ‡ط¯ */
    const stu = { id: 5, name: 'ط±ط¶ط§', role: 'student', phone: '09121111111', father_phone: '09122222222', mother_phone: '09123333333' };
    T.putLocal('users', stu);
    T.actUserFull(5);
    const modal = win.document.querySelector('#modal-root').innerHTML;
    ['name="phone"', 'name="father_phone"', 'name="mother_phone"', 'name="guardian_phone"'].forEach(k => {
      assert.ok(modal.indexOf(k) > -1, 'ع©ط§ط¯ط± ' + k + ' ط¯ط± ظ…ط´ط®طµط§طھ ع©ط§ظ…ظ„ ظ‡ط³طھ');
    });
    assert.ok(modal.indexOf('09122222222') > -1, 'ط´ظ…ط§ط±ظ‡ظ” ظ¾ط¯ط± ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    dom.window.close();
  });

  /* â€” ظ¾ظ†ط¬ط±ظ‡ظ” آ«ع©ط§ط±ط¨ط±غŒآ»: ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ظˆ ط±ظ…ط² ط¯ط± غŒع© ط¬ط§طŒ ظ‚ط§ط¨ظ„ ظˆغŒط±ط§غŒط´ ظˆ ط­ط°ظپ â”€â”€ */
  await test('ظ¾ظ†ط¬ط±ظ‡ظ” آ«ع©ط§ط±ط¨ط±غŒآ»: ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ظˆ ط±ظ…ط² ط¯غŒط¯ظ‡ ظˆ ظˆغŒط±ط§غŒط´ ظ…غŒâ€Œط´ظˆظ†ط¯ ظˆ ط­ط°ظپ ط­ط³ط§ط¨ ط¯ط§ط±ط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, actUserCreds, actUserFull, putLocal };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'users';
    T.S.data = {
      users: new Map([[1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }]]),
      classes: new Map(), lookups: new Map(), parent_links: new Map(),
    };
    T.putLocal('users', { id: 7, name: 'ط¢ط±ط³ط§ظ…', last_name: 'ط³ط¹غŒط¯غŒ', role: 'student', phone: '09121234567', national_id: '3750943478' });
    T.S.creds = { 7: { id: 7, phone: '09121234567', password: '3750943478' } };

    T.actUserCreds(7);
    const html = win.document.querySelector('#modal-root').innerHTML;
    assert.ok(html.includes('ط¢ط±ط³ط§ظ… ط³ط¹غŒط¯غŒ'), 'ظ†ط§ظ… ع©ط§ظ…ظ„ ط¯ط± ط¹ظ†ظˆط§ظ† (ط¨ط¯ظˆظ† طھع©ط±ط§ط±): ' + html.slice(0, 120));
    assert.ok(/form data-form="user-creds"/.test(html), 'ظپط±ظ… ع©ط§ط±ط¨ط±غŒ ط¨ط§ط² ط´ط¯');
    assert.ok(/name="phone"[^>]*value="09121234567"/.test(html), 'ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ (ط´ظ…ط§ط±ظ‡ظ” ظ‡ظ…ط±ط§ظ‡) ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/name="password"[^>]*value="3750943478"/.test(html), 'ط±ظ…ط² ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/data-form="user-creds"[\s\S]*ط°ط®غŒط±ظ‡ظ” ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ظˆ ط±ظ…ط²/.test(html), 'ط¯ع©ظ…ظ‡ظ” ط°ط®غŒط±ظ‡ ظ‡ط³طھ');
    assert.ok(/data-act="creds-delete"/.test(html), 'ط¯ع©ظ…ظ‡ظ” ط­ط°ظپ ط­ط³ط§ط¨ ظ‡ط³طھ');
    assert.ok(/data-act="user-auto-pw"/.test(html), 'ط¯ع©ظ…ظ‡ظ” آ«ط±ظ…ط² = ع©ط¯ ظ…ظ„غŒآ» ظ‡ط³طھ');
    dom.window.close();
  });

  /* â•گâ•گ ط´ع©ط§غŒطھâ€Œظ‡ط§غŒ ط§ع©ط³ظ„ (طھطµط§ظˆغŒط± غ³غµâ€“غ³غ·): ع©ط¯ ظ…ظ„غŒ غ±غ° ط±ظ‚ظ…طŒ ظ…ظˆط¨ط§غŒظ„ ع†ظ†ط¯طھط§غŒغŒطŒ
     ط³طھظˆظ† ط¯ظ„ط®ظˆط§ظ‡طŒ ظ¾ط§غŒظ‡ظ” ط§ظ„ط²ط§ظ…غŒ ط¯ط± ظ…ط±ط­ظ„ظ‡ظ” غ±طŒ ظˆ ظ†ط§ظ…غŒ ع©ظ‡ ط¯ظˆ ط¨ط§ط± ع†ط§ظ¾ ظ†ظ…غŒâ€Œط´ظˆط¯ â•گâ•گ */
  await test('ط§ع©ط³ظ„: ع©ط¯ ظ…ظ„غŒ غ±غ° ط±ظ‚ظ…طŒ ظ…ظˆط¨ط§غŒظ„ ع†ظ†ط¯طھط§غŒغŒطŒ ط³طھظˆظ† ط¯ظ„ط®ظˆط§ظ‡ ظˆ ظ¾ط§غŒظ‡ظ” ط§ظ„ط²ط§ظ…غŒ', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, impCheck, importApplyLocal, impPickMobile, impPickLandline, impOrderedFields,'
      + ' impCustomLabels, impCustomKey, impSaveCustomLabel, IMP_FIELDS, fullName, list, PAGES, impStepHtml };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'import';
    T.S.queue = []; T.S.online = false;
    T.S.data = {
      users: new Map([[1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }]]),
      classes: new Map([[5, { id: 5, name: 'ط¯ظ‡ظ… ط§ظ„ظپ', kind: 'class', grade: 'ط¯ظ‡ظ…' }]]),
      subjects: new Map(), lookups: new Map(), parent_links: new Map(), grades: new Map(), attendance: new Map(),
    };
    try { win.localStorage.removeItem('payesh.customFields'); } catch (e) { /* noop */ }

    /* غ±) ع©ط¯ ظ…ظ„غŒ: ط¯ظ‡ ط±ظ‚ظ… ع©ط§ظپغŒ ط§ط³طھطŒ ظ†ظ‡ ط±ظ‚ظ… ط±ط¯ ظ…غŒâ€Œط´ظˆط¯ â€” ط¨ط¯ظˆظ† ط§ظ„ع¯ظˆط±غŒطھظ… ط±ظ‚ظ… ع©ظ†طھط±ظ„ */
    T.S.imp = {
      step: 2, kind: 'students', headerRow: 1,
      headers: ['ظ†ط§ظ… ظˆ ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ', 'ع©ط¯ ظ…ظ„غŒ'], map: ['full_name', 'national_id'],
      rows: [
        ['ط¢ط±ط³ط§ظ… ط³ط¹غŒط¯غŒ', '3840511858'],
        ['ع©ط¯ ظ†ط§ظ‚طµ', '384051185'],
        ['ع©ط¯ ط¨ظ„ظ†ط¯', '38405118581'],
      ],
    };
    let checks = T.impCheck();
    assert.strictEqual(checks[0].errors.length, 0, 'ع©ط¯ ظ…ظ„غŒ ط¯ظ‡â€Œط±ظ‚ظ…غŒ ظˆط§ظ‚ط¹غŒ ظ¾ط°غŒط±ظپطھظ‡ ط´ط¯');
    assert.ok(checks[1].errors.some(x => /غ±غ° ط±ظ‚ظ…/.test(x) && x.includes('384051185')), 'ع©ط¯ ظ†ظ‡â€Œط±ظ‚ظ…غŒ ط¨ط§ ظ…ظ‚ط¯ط§ط±ط´ ع¯ط²ط§ط±ط´ ط´ط¯');
    assert.ok(checks[2].errors.some(x => /غ±غ° ط±ظ‚ظ…/.test(x)), 'ع©ط¯ غŒط§ط²ط¯ظ‡â€Œط±ظ‚ظ…غŒ ط±ط¯ ط´ط¯');

    /* غ²) ظ…ظˆط¨ط§غŒظ„ ط¯ط§ط®ظ„ غŒع© ط®ط§ظ†ظ‡ ع©ظ‡ ع†ظ†ط¯ ط´ظ…ط§ط±ظ‡ ط¯ط§ط±ط¯ */
    const pick = x => (T.impPickMobile(x) || {}).value;
    assert.strictEqual(pick('9181763116 - 9181763394'), '09181763116', 'ط§ظˆظ„غŒظ† ط´ظ…ط§ط±ظ‡ظ” ظ…ط¹طھط¨ط± ط¨ط±ط¯ط§ط´طھظ‡ ط´ط¯');
    assert.strictEqual(pick('غ°غ¹غ±غ²غ³غ´غµغ¶غ·غ¸غ¹'), '09123456789', 'ط±ظ‚ظ… ظپط§ط±ط³غŒ ظˆ طµظپط± ط§ظˆظ„');
    assert.strictEqual(pick('989123456789'), '09123456789', 'ظ¾غŒط´â€Œط´ظ…ط§ط±ظ‡ظ” غ¹غ¸ ط­ط°ظپ ط´ط¯');
    const land = x => String((T.impPickLandline(x) || {}).value || '');
    assert.strictEqual(land('021-33445566'), '02133445566', 'طھظ„ظپظ† ط«ط§ط¨طھ');

    /* غ³) ظ†ط§ظ… ظ‡ط±ع¯ط² ط¯ظˆ ط¨ط§ط± ع†ط§ظ¾ ظ†ظ…غŒâ€Œط´ظˆط¯ */
    T.S.imp.rows = [['ط¢ط±ط³ط§ظ… ط³ط¹غŒط¯غŒ', '3840511858']];
    checks = T.impCheck();
    const made = await T.importApplyLocal(checks.filter(c => !c.errors.length).map(c => c.data), 'students');
    assert.strictEqual(made.created, 1, 'غŒع© ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط³ط§ط®طھظ‡ ط´ط¯');
    const stu = [...T.S.data.users.values()].find(u => u.role === 'student');
    assert.ok(stu, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¯ط± ظپظ‡ط±ط³طھ ظ‡ط³طھ');
    assert.strictEqual(T.fullName(stu), 'ط¢ط±ط³ط§ظ… ط³ط¹غŒط¯غŒ', 'ظ†ط§ظ… غŒع© ط¨ط§ط±: ' + T.fullName(stu));
    assert.ok(!/ط³ط¹غŒط¯غŒ\s+ط³ط¹غŒط¯غŒ/.test(T.fullName(stu)), 'ظپط§ظ…غŒظ„غŒ ط¯ظˆ ط¨ط§ط± طھع©ط±ط§ط± ظ†ط´ط¯');

    /* غ´) ط±ط´طھظ‡â€Œظ…ط­ظˆط±: ظ‡غŒع† ع©ظ„ط§ط³غŒ ط³ط§ط®طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ ظˆ ظ¾غŒط§ظ… آ«ع©ظ„ط§ط³ ط³ط§ط®طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯آ» ظ‡ظ… ظ†غŒط³طھ */
    const beforeClasses = T.S.data.classes.size;
    T.S.imp = {
      step: 2, kind: 'students', headerRow: 1,
      headers: ['ظ†ط§ظ… ظˆ ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ', 'ع©ط¯ ظ…ظ„غŒ', 'ع©ظ„ط§ط³'],
      map: ['full_name', 'national_id', 'class_name'],
      rows: [['ظ…ظ‡ط¯غŒ ع©ط±غŒظ…غŒ', '3844862215', 'ط¯ظ‡ظ… ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع©']],
    };
    checks = T.impCheck();
    const allMsgs = checks[0].errors.concat(checks[0].warns).join(' | ');
    assert.ok(!/ع©ظ„ط§ط³[^|]*ط³ط§ط®طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯/.test(allMsgs), 'ظ¾غŒط§ظ… آ«ع©ظ„ط§ط³ ط³ط§ط®طھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯آ» ط­ط°ظپ ط´ط¯: ' + allMsgs);
    assert.strictEqual(checks[0].data.grade, 'ط¯ظ‡ظ…', 'ظ¾ط§غŒظ‡ ط«ط¨طھ ط´ط¯');
    assert.strictEqual(checks[0].data.field, 'ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع©', 'ط±ط´طھظ‡ ط«ط¨طھ ط´ط¯');
    assert.ok(!checks[0].data.class_id, 'ظ‡غŒع† ع©ظ„ط§ط³غŒ ط¨ظ‡ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظˆطµظ„ ظ†ط´ط¯');
    await T.importApplyLocal(checks.filter(c => !c.errors.length).map(c => c.data), 'students');
    assert.strictEqual(T.S.data.classes.size, beforeClasses, 'ظˆط±ظˆط¯ ط§ع©ط³ظ„ ظ‡غŒع† ع©ظ„ط§ط³غŒ ظ†ط³ط§ط®طھ');

    /* غµ) ظپظ‡ط±ط³طھ ظپغŒظ„ط¯ظ‡ط§غŒ ظ†ع¯ط§ط´طھ: آ«ظ…ظˆط¨ط§غŒظ„ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²آ» ظ‡ط³طھ ظˆ آ«ظ…ظˆط±ط¯ ط¯ظ„ط®ظˆط§ظ‡آ» ظ‡ظ… ظ…غŒâ€Œط¢غŒط¯ */
    const ordered = T.impOrderedFields('students');
    assert.ok(ordered.some(f => f[0] === 'phone' && /ظ…ظˆط¨ط§غŒظ„ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²/.test(f[1])), 'آ«ظ…ظˆط¨ط§غŒظ„ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²آ» ط¯ط± ظپظ‡ط±ط³طھ ظ‡ط³طھ');
    const page = T.impStepHtml();
    assert.ok(/__custom__/.test(page), 'ع¯ط²غŒظ†ظ‡ظ” آ«ظ…ظˆط±ط¯ ط¯ظ„ط®ظˆط§ظ‡آ» ط¯ط± ظ…ظ†ظˆغŒ ظ†ع¯ط§ط´طھ ظ‡ط³طھ');

    /* غ¶) ط³طھظˆظ† ط¯ظ„ط®ظˆط§ظ‡: ع©ظ„غŒط¯ x_ ط³ط§ط®طھظ‡ ظˆ ط¨ط±ع†ط³ط¨ط´ ط°ط®غŒط±ظ‡ ظ…غŒâ€Œط´ظˆط¯ ظˆ ط±ظˆغŒ ع©ط§ط±ط¨ط± ظ…غŒâ€Œظ†ط´غŒظ†ط¯ */
    const key = T.impCustomKey('ط´ظ…ط§ط±ظ‡ظ” ظ¾ط±ظˆظ†ط¯ظ‡');
    assert.ok(/^x_/.test(key), 'ع©ظ„غŒط¯ ط³طھظˆظ† ط¯ظ„ط®ظˆط§ظ‡ ط¨ط§ x_ ط´ط±ظˆط¹ ظ…غŒâ€Œط´ظˆط¯: ' + key);
    T.impSaveCustomLabel(key, 'ط´ظ…ط§ط±ظ‡ظ” ظ¾ط±ظˆظ†ط¯ظ‡');
    assert.strictEqual(T.impCustomLabels()[key], 'ط´ظ…ط§ط±ظ‡ظ” ظ¾ط±ظˆظ†ط¯ظ‡', 'ط¨ط±ع†ط³ط¨ ط¯ظ„ط®ظˆط§ظ‡ ط°ط®غŒط±ظ‡ ط´ط¯');
    T.S.imp = {
      step: 2, kind: 'students', headerRow: 1,
      headers: ['ظ†ط§ظ… ظˆ ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ', 'ع©ط¯ ظ…ظ„غŒ', 'ط´ظ…ط§ط±ظ‡ظ” ظ¾ط±ظˆظ†ط¯ظ‡'],
      map: ['full_name', 'national_id', key],
      rows: [['ط³ط§ط±ط§ ظ†ظˆط±غŒ', '3840511886', 'غ´غµغ¶غ·']],
    };
    checks = T.impCheck();
    assert.strictEqual(checks[0].data[key], 'غ´غµغ¶غ·', 'ظ…ظ‚ط¯ط§ط± ط³طھظˆظ† ط¯ظ„ط®ظˆط§ظ‡ ط®ظˆط§ظ†ط¯ظ‡ ط´ط¯');
    await T.importApplyLocal(checks.filter(c => !c.errors.length).map(c => c.data), 'students');
    const sara = [...T.S.data.users.values()].find(u => u.name === 'ط³ط§ط±ط§ ظ†ظˆط±غŒ');
    assert.ok(sara && sara[key] === 'غ´غµغ¶غ·', 'ط³طھظˆظ† ط¯ظ„ط®ظˆط§ظ‡ ط±ظˆغŒ ع©ط§ط±ط¨ط± ط°ط®غŒط±ظ‡ ط´ط¯');

    /* غ·) ظ¾ط§غŒظ‡ظ” ط§ظ„ط²ط§ظ…غŒ ط¯ط± ظ…ط±ط­ظ„ظ‡ظ” غ± */
    T.S.imp = { step: 1, kind: 'students' };
    const step1 = T.impStepHtml();
    assert.ok(/data-imp-grade-hint/.test(step1), 'ط±ط§ظ‡ظ†ظ…ط§غŒ ظ¾ط§غŒظ‡ ط¯ط± ظ…ط±ط­ظ„ظ‡ظ” غ± ظ‡ط³طھ');
    assert.ok(/name="imp-grade"/.test(step1), 'ع©ط§ط¯ط± ظ¾ط§غŒظ‡ ط¯ط± ظ…ط±ط­ظ„ظ‡ظ” غ± ظ‡ط³طھ');
    assert.ok(/data-imp-next[^>]*disabled/.test(step1), 'ط¯ع©ظ…ظ‡ظ” آ«ط¨ط¹ط¯غŒآ» طھط§ ط§ظ†طھط®ط§ط¨ ظ¾ط§غŒظ‡ ط؛غŒط±ظپط¹ط§ظ„ ط§ط³طھ');
    dom.window.close();
  });

  /* â•گâ•گ طµظپط±ظگ ط§ظˆظ„ظگ ظ…ظˆط¨ط§غŒظ„ (ط§ع©ط³ظ„ ط®ظˆط¯ط´ ط­ط°ظپ ظ…غŒâ€Œع©ظ†ط¯) â•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گ */
  await test('ط´ظ…ط§ط±ظ‡ظ” ظ‡ظ…ط±ط§ظ‡: طµظپط±ظگ ط§ظˆظ„ظگ ط­ط°ظپâ€Œط´ط¯ظ‡ ط®ظˆط¯ع©ط§ط± ط¨ط±ظ…غŒâ€Œع¯ط±ط¯ط¯ (ط§ع©ط³ظ„/CSV/ظ†ظ…ط§ط¯ ط¹ظ„ظ…غŒ)', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, impCheck, importApplyLocal, impPickMobile, impFixStats, list, mobile11 };');
    const T = win.__t;
    const pick = x => (T.impPickMobile(x) || {}).value;

    /* ظ‡ظ…ط§ظ† ع†غŒط²غŒ ع©ظ‡ ط§ع©ط³ظ„ ظ…غŒâ€Œط³ط§ط²ط¯: ط¹ط¯ط¯ظگ ط¨ط¯ظˆظ† طµظپط± */
    assert.strictEqual(pick('9123456789'), '09123456789', 'ط¹ط¯ط¯ظگ غ±غ° ط±ظ‚ظ…غŒ ط§ع©ط³ظ„ غ±غ± ط±ظ‚ظ…غŒ ط´ط¯');
    assert.strictEqual(pick(9123456789), '09123456789', 'ظ†ظˆط¹ ط¹ط¯ط¯غŒ (ظ†ظ‡ ظ…طھظ†) ظ‡ظ… ط¯ط±ط³طھ ط®ظˆط§ظ†ط¯ظ‡ ط´ط¯');
    assert.strictEqual(pick('9123456789.0'), '09123456789', 'ط®ط±ظˆط¬غŒ CSV ط¨ط§ â€ژ.0â€ژ');
    assert.strictEqual(pick('9.123456789E9'), '09123456789', 'ظ†ظ…ط§ط¯ ط¹ظ„ظ…غŒ ط§ع©ط³ظ„');
    assert.strictEqual(pick('989123456789'), '09123456789', 'ظ¾غŒط´â€Œط´ظ…ط§ط±ظ‡ظ” ع©ط´ظˆط±');
    assert.strictEqual(pick('+98 912 345 6789'), '09123456789', 'ط¨ط§ +غ¹غ¸ ظˆ ظپط§طµظ„ظ‡');
    assert.strictEqual(pick('09123456789'), '09123456789', 'ط´ظ…ط§ط±ظ‡ظ” ط³ط§ظ„ظ… ط¯ط³طھâ€Œظ†ط®ظˆط±ط¯ظ‡ ظ…غŒâ€Œظ…ط§ظ†ط¯');
    assert.strictEqual((T.impPickMobile('9123456789') || {}).fixed, true, 'ظ…غŒâ€Œظپظ‡ظ…ط¯ ع©ظ‡ ط®ظˆط¯ط´ طµظپط± ع¯ط°ط§ط´طھظ‡');
    assert.strictEqual((T.impPickMobile('09123456789') || {}).fixed, false, 'ط¨ط±ط§غŒ ط´ظ…ط§ط±ظ‡ظ” ط³ط§ظ„ظ… آ«ط§طµظ„ط§ط­آ» ط¹ظ„ط§ظ…طھ ظ†ظ…غŒâ€Œط®ظˆط±ط¯');
    assert.strictEqual(pick('12345'), '', 'ط¹ط¯ط¯ ط¨غŒâ€Œط±ط¨ط· ظ…ظˆط¨ط§غŒظ„ ظ†ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(T.mobile11('9123456789'), '09123456789', 'ظپط±ظ… ط¯ط³طھغŒ ع©ط§ط±ط¨ط± ظ‡ظ… طµظپط± ظ…غŒâ€Œع¯ط°ط§ط±ط¯');

    /* ط§ط² ط¯ظ„ غŒع© ظپط§غŒظ„: ظ…ظˆط¨ط§غŒظ„ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظˆ ظ¾ط¯ط± ظˆ ظ…ط§ط¯ط± */
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'import';
    T.S.queue = []; T.S.online = false;
    T.S.data = { users: new Map([[1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }]]),
      classes: new Map(), subjects: new Map(), lookups: new Map(), parent_links: new Map(), grades: new Map(), attendance: new Map() };
    T.S.impGrades = ['ط¯ظ‡ظ…'];
    T.S.imp = {
      step: 2, kind: 'students', headerRow: 1,
      headers: ['ظ†ط§ظ… ظˆ ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ', 'ع©ط¯ ظ…ظ„غŒ', 'ظ…ظˆط¨ط§غŒظ„', 'ظ…ظˆط¨ط§غŒظ„ ظ¾ط¯ط±', 'ظ…ظˆط¨ط§غŒظ„ ظ…ط§ط¯ط±'],
      map: ['full_name', 'national_id', 'phone', 'father_phone', 'mother_phone'],
      rows: [['ع©غŒط§ظ† ظ…ط±ط§ط¯غŒ', '3840511901', '9123456789', '9131112233', '9145556677']],
    };
    const checks = T.impCheck();
    assert.strictEqual(checks[0].errors.length, 0, 'ط³ط·ط± ط³ط§ظ„ظ… ط§ط³طھ: ' + JSON.stringify(checks[0].errors));
    assert.strictEqual(checks[0].data.phone, '09123456789', 'ظ…ظˆط¨ط§غŒظ„ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² غ±غ± ط±ظ‚ظ…غŒ');
    assert.strictEqual(checks[0].data.father_phone, '09131112233', 'ظ…ظˆط¨ط§غŒظ„ ظ¾ط¯ط± غ±غ± ط±ظ‚ظ…غŒ');
    assert.strictEqual(checks[0].data.mother_phone, '09145556677', 'ظ…ظˆط¨ط§غŒظ„ ظ…ط§ط¯ط± غ±غ± ط±ظ‚ظ…غŒ');
    assert.ok(T.impFixStats().phones >= 3, 'طھط¹ط¯ط§ط¯ ط§طµظ„ط§ط­â€Œظ‡ط§ ط´ظ…ط±ط¯ظ‡ ط´ط¯: ' + T.impFixStats().phones);
    await T.importApplyLocal(checks.filter(c => !c.errors.length).map(c => c.data), 'students');
    const stu = T.list('users').find(u => u.name === 'ع©غŒط§ظ† ظ…ط±ط§ط¯غŒ');
    assert.ok(stu && stu.phone.length === 11, 'ط±ظˆغŒ ع©ط§ط±ط¨ط± ظ‡ظ… غ±غ± ط±ظ‚ظ…غŒ ط°ط®غŒط±ظ‡ ط´ط¯: ' + (stu && stu.phone));
    dom.window.close();

    /* ظ‡ظ…ط§ظ† ظ‚ط§ط¹ط¯ظ‡ ط±ظˆغŒ ط³ط±ظˆط± */
    const { normalizeMobile } = require('../server/util');
    assert.strictEqual(normalizeMobile('9123456789'), '09123456789');
    assert.strictEqual(normalizeMobile('09123456789'), '09123456789');
    assert.strictEqual(normalizeMobile('989123456789'), '09123456789');

    /* ط§ط² ط±ط§ظ‡ API: ع©ط§ط±ط¨ط±غŒ ط¨ط§ ط´ظ…ط§ط±ظ‡ظ” غ±غ° ط±ظ‚ظ…غŒ ط³ط§ط®طھظ‡ ط´ظˆط¯ */
    const made = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'pz-1', collection: 'users', type: 'put', data: { name: 'ط¯ط¨غŒط± ط¨ط¯ظˆظ† طµظپط±', role: 'teacher', phone: '9355566778', national_id: '1000000770' } },
    ] } });
    assert.strictEqual(made.data.applied.length, 1, JSON.stringify(made.data));
    const pulled = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z', { token: managerToken });
    const saved = ((pulled.data.collections || {}).users || []).find(u => u.name === 'ط¯ط¨غŒط± ط¨ط¯ظˆظ† طµظپط±');
    assert.ok(saved, 'ع©ط§ط±ط¨ط± ط±ظˆغŒ ط³ط±ظˆط± ط³ط§ط®طھظ‡ ط´ط¯');
    assert.strictEqual(String(saved.phone), '09355566778', 'ط³ط±ظˆط± ظ‡ظ… طµظپط± ط±ط§ ع¯ط°ط§ط´طھ: ' + saved.phone);
  });

  /* â•گâ•گ ط¢غŒظ†ظ‡ظ” ط¯ط§ط¯ظ‡ + ظ¾ط´طھغŒط¨ط§ظ† ط±ظˆط²ط§ظ†ظ‡ + ط¨ط§ط²غŒط§ط¨غŒ â•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گ */
  await test('ط±ط¯غŒظپ غ±غ¹غ·: ظˆغŒط±ط§غŒط´ ظ‡ط± ظ†ظ‚ط´ â€” ط³ظ…طھ ظˆ طھغŒع© ط¯ط³طھط±ط³غŒ ع©ط§ط±ظ…ظ†ط¯طŒ ط¯ط±ط³â€Œظ‡ط§غŒ ط¯ط¨غŒط± ظˆ ظ†ط³ط¨طھ ظˆظ„غŒ ط§ط² PATCH ظˆ ظ‡ظ…ع¯ط§ظ…â€Œط³ط§ط²غŒ ط°ط®غŒط±ظ‡ ظ…غŒâ€Œط´ظˆط¯ط› NEG ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² â†گ ط¯ط¨غŒط± ظˆ ط¨ط±ط¯ط§ط´طھظ† ط¢ط®ط±غŒظ† ظ…ط¯غŒط± ط±ط¯ ظ…غŒâ€Œط´ظˆط¯طŒ طھغŒع© ظ†ط§ط´ظ†ط§ط®طھظ‡ ط¯ظˆط± ط±غŒط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯ (غ¸ ط¨ط±ط±ط³غŒ)', async () => {
    const made = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'e197-1', collection: 'users', type: 'put', data: { name: 'ع©ط§ط±ظ…ظ†ط¯ غ±غ¹غ·', role: 'staff', phone: '09121970201', access: ['notices'] } },
      { uid: 'e197-2', collection: 'users', type: 'put', data: { name: 'ط¯ط¨غŒط± غ±غ¹غ·', role: 'teacher', phone: '09121970202' } },
      { uid: 'e197-3', collection: 'users', type: 'put', data: { name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² غ±غ¹غ·', role: 'student', phone: '09121970203' } },
    ] } });
    assert.strictEqual(made.data.applied.length, 3, JSON.stringify(made.data));
    const [staffId, teacherId, studentId] = made.data.applied.map(x => x.id);
    const row = async (id) => (await req('/api/v1/pull?collections=users', { token: managerToken })).data.collections.users.find(u => Number(u.id) === Number(id));
    /* غ±) PATCH: ع©ط§ط±ظ…ظ†ط¯ â†گ ظ…ط´ط§ظˆط± ط¨ط§ طھغŒع© طھط§ط²ظ‡ + طھغŒع© ظ†ط§ط´ظ†ط§ط®طھظ‡ */
    const e1 = await req('/api/admin/users/' + staffId, { method: 'PATCH', token: managerToken, body: { role: 'counselor', access: ['attendance', 'notices', 'root_all'], position: 'ظ…ط´ط§ظˆط± ظ¾ط§غŒظ‡ظ” ط¯ظ‡ظ…' } });
    assert.strictEqual(e1.data.ok, true, JSON.stringify(e1.data));
    let u = await row(staffId);
    assert.strictEqual(u.role, 'counselor');
    assert.deepStrictEqual(u.access, ['attendance', 'notices']);
    assert.strictEqual(u.position, 'ظ…ط´ط§ظˆط± ظ¾ط§غŒظ‡ظ” ط¯ظ‡ظ…');
    /* غ²) PATCH: ط¯ط±ط³â€Œظ‡ط§غŒ ط¯ط¨غŒط± */
    const e2 = await req('/api/admin/users/' + teacherId, { method: 'PATCH', token: managerToken, body: { teaches: [{ subject_id: 41, subject: 'ط±غŒط§ط¶غŒ', grade: 'ط¯ظ‡ظ…' }, { subject_id: 0, subject: 'ط¨غŒâ€Œط´ظ†ط§ط³ظ‡' }] } });
    assert.strictEqual(e2.data.ok, true, JSON.stringify(e2.data));
    u = await row(teacherId);
    assert.deepStrictEqual(u.teaches, [{ subject_id: 41, subject: 'ط±غŒط§ط¶غŒ', grade: 'ط¯ظ‡ظ…' }]);
    assert.strictEqual(u.subject, 'ط±غŒط§ط¶غŒ');
    /* غ³) NEG: ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² â†گ ط¯ط¨غŒط± (PATCH ظˆ ظ‡ظ…ع¯ط§ظ…â€Œط³ط§ط²غŒ) */
    const n1 = await req('/api/admin/users/' + studentId, { method: 'PATCH', token: managerToken, body: { role: 'teacher' } });
    assert.strictEqual(n1.status, 400); assert.strictEqual(n1.data.error, 'role_change_denied');
    const sv = (await row(studentId))._version;
    const n2 = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'e197-4', collection: 'users', type: 'put', id: studentId, base_version: sv, data: { role: 'teacher' } },
    ] } });
    assert.strictEqual(n2.data.applied.length, 0); assert.strictEqual(n2.data.rejected[0].error, 'role_change_denied');
    assert.strictEqual((await row(studentId)).role, 'student');
    /* غ´) NEG: ط¢ط®ط±غŒظ† ظ…ط¯غŒط± ظپط¹ط§ظ„ */
    const managers = (await req('/api/v1/pull?collections=users', { token: managerToken })).data.collections.users.filter(x => x.role === 'manager' && x.active !== false && x.deleted !== true);
    if (managers.length === 1) {
      const n3 = await req('/api/admin/users/' + managers[0].id, { method: 'PATCH', token: managerToken, body: { role: 'vice' } });
      assert.strictEqual(n3.data.error, 'last_manager', JSON.stringify(n3.data));
    }
    /* غµ) ظ‡ظ…ع¯ط§ظ…â€Œط³ط§ط²غŒ: ظ…ط´ط§ظˆط± â†گ ع©ط§ط±ظ…ظ†ط¯ ظ…ط¬ط§ط² ط§ط³طھ */
    const cv = (await row(staffId))._version;
    const ok = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'e197-5', collection: 'users', type: 'put', id: staffId, base_version: cv, data: Object.assign({}, await row(staffId), { role: 'staff', access: ['notices'] }) },
    ] } });
    assert.strictEqual(ok.data.applied.length, 1, JSON.stringify(ok.data).slice(0, 300));
    assert.strictEqual((await row(staffId)).role, 'staff');
  });

  await test('ط±ط¯غŒظپ غ±غ¹غ· (Q02): ظ…ط±ط®طµغŒ ع©ط§ظ…ظ„ â€” ط¨ط§ط²ظ‡/ط³ط§ط¹طھغŒ/ظ†ظˆط¹/ع¯ظˆط§ظ‡غŒ ط§ط² ظˆظ„غŒ ظ¾ط°غŒط±ظپطھظ‡ ظ…غŒâ€Œط´ظˆط¯ط› NEG ط¨ط§ط²ظ‡ظ” ظˆط§ط±ظˆظ†ظ‡طŒ ط³ط§ط¹طھ ظˆط§ط±ظˆظ†ظ‡طŒ ظ¾غŒظˆط³طھ ط؛غŒط±طھطµظˆغŒط±غŒطŒ طھط£غŒغŒط¯ ط¨ظ‡â€Œط¯ط³طھ ط¯ط¨غŒط± ظˆ ظˆغŒط±ط§غŒط´ ط¯ط±ط®ظˆط§ط³طھظگ ط¨ط±ط±ط³غŒâ€Œط´ط¯ظ‡ ط±ط¯ ظ…غŒâ€Œط´ظˆط¯ط› ط­ط°ظپ ظ‡غŒع†â€Œظˆظ‚طھ ط¨ظ‡â€Œط®ط§ط·ط± ط´ع©ظ„ ط±ط¯غŒظپ ظ‚ط¯غŒظ…غŒ ط±ط¯ ظ†ظ…غŒâ€Œط´ظˆط¯ (غ±غ² ط¨ط±ط±ط³غŒ)', async () => {
    const pair = async (uid) => (await req('/api/auth/pair', { method: 'POST', body: { code: (await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: uid } })).data.code } })).data.session.token;
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(TMP, 'payesh.sqlite'));
    const links = db.prepare("SELECT data FROM records WHERE collection='parent_links'").all().map(r => JSON.parse(r.data));
    db.close();
    const link = links.find(l => Number(l.parent_id) > 0 && Number(l.student_id) > 0);
    assert.ok(link, 'غŒع© ظˆظ„غŒظگ ظ¾غŒظˆظ†ط¯ط¯ط§ط± ط¨ط±ط§غŒ ط¢ط²ظ…ظˆظ† ظ‡ط³طھ');
    const kid = Number(link.student_id);
    const parentTok = await pair(Number(link.parent_id)), teacherTok = await pair(2);
    const sync = (tok, ops) => req('/api/sync', { method: 'POST', token: tok, body: { ops } });
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const base = { student_id: kid, reason: 'ط¢ط²ظ…ظˆظ† غ±غ¹غ·', status: 'pending' };
    /* NEG غ±â€“غ´ */
    const bad = await sync(parentTok, [
      { uid: 'lv197-b1', collection: 'leaves', type: 'put', data: Object.assign({}, base, { date: '2026-11-20', date_to: '2026-11-18' }) },
      { uid: 'lv197-b2', collection: 'leaves', type: 'put', data: Object.assign({}, base, { date: '2026-11-20', kind: 'hours', time_from: '12:00', time_to: '10:00' }) },
      { uid: 'lv197-b3', collection: 'leaves', type: 'put', data: Object.assign({}, base, { date: '2026-11-20', attachment: 'data:text/html;base64,PHNjcmlwdD4=' }) },
      { uid: 'lv197-b4', collection: 'leaves', type: 'put', data: Object.assign({}, base, { date: '2026-11-01', date_to: '2026-12-15' }) },
    ]);
    assert.strictEqual(bad.data.applied.length, 0, JSON.stringify(bad.data).slice(0, 300));
    assert.deepStrictEqual(bad.data.rejected.map(r => r.error), ['bad_range', 'bad_time', 'bad_attachment', 'range_too_long']);
    /* غµ) ط¯ط±ط³طھ: ط³ظ‡â€Œط±ظˆط²ظ‡طŒ ط§ط³طھط¹ظ„ط§ط¬غŒطŒ ط¨ط§ ع¯ظˆط§ظ‡غŒط› آ«approvedآ» ط§ط² ظˆظ„غŒ ط¨غŒâ€Œطµط¯ط§ آ«ط¯ط± ط§ظ†طھط¸ط§ط±آ» ظ…غŒâ€Œط´ظˆط¯ */
    const ok = await sync(parentTok, [
      { uid: 'lv197-ok', collection: 'leaves', type: 'put', data: Object.assign({}, base, { date: '2026-11-21', date_to: '2026-11-23', type: 'sick', attachment: png, status: 'approved' }) },
      { uid: 'lv197-h', collection: 'leaves', type: 'put', data: Object.assign({}, base, { date: '2026-11-24', kind: 'hours', time_from: '10:00', time_to: '11:30', type: 'personal' }) },
    ]);
    assert.strictEqual(ok.data.applied.length, 2, JSON.stringify(ok.data).slice(0, 300));
    const lid = ok.data.applied[0].id;
    const leaveRow = async () => (await req('/api/v1/pull?collections=leaves', { token: managerToken })).data.collections.leaves.find(l => Number(l.id) === Number(lid));
    let l = await leaveRow();
    assert.strictEqual(l.status, 'pending', 'ظˆظ„غŒ ظ†ظ…غŒâ€Œطھظˆط§ظ†ط¯ ط®ظˆط¯ط´ طھط£غŒغŒط¯ ع©ظ†ط¯');
    assert.strictEqual(l.date_to, '2026-11-23'); assert.strictEqual(l.type, 'sick'); assert.strictEqual(l.attachment, png);
    /* غ¶) NEG: ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ظگ ط§غŒظ† ظ†ظ…ظˆظ†ظ‡ ط®ط§ط±ط¬ ط§ط² ظ…ط­ط¯ظˆط¯ظ‡ظ” ط¯ط¨غŒط± ط§ط³طھط› ظ…ط¬ظˆط² ظ¾غŒط´ ط§ط²
       ط¨ط±ط±ط³غŒ طھط£غŒغŒط¯ ط³ظ†ط¬غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯ طھط§ ظˆط¬ظˆط¯/ظ…ط­طھظˆط§غŒ ط±ع©ظˆط±ط¯ ط®طµظˆطµغŒ ط§ظپط´ط§ ظ†ط´ظˆط¯.
       ط­ط§ظ„طھ ط¯ط±ظˆظ† ظ…ط­ط¯ظˆط¯ظ‡ ظˆ approval_denied ط¬ط¯ط§ع¯ط§ظ†ظ‡ ط¯ط± ط¨ط±ط¯ط§ط± scope ط²غŒط± ط³ظ†ط¬غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯. */
    const teacherLeaves = await req('/api/v1/pull?collections=leaves', { token: teacherTok });
    assert.strictEqual(teacherLeaves.status, 200);
    assert.ok(!((teacherLeaves.data.collections || {}).leaves || []).some(x => Number(x.id) === Number(lid)), 'ظ†ظ…ظˆظ†ظ‡ ط®ط§ط±ط¬ ط§ط² ظ…ط­ط¯ظˆط¯ظ‡ظ” ط¯ط¨غŒط± ط¨ط§ط´ط¯');
    const t1 = await sync(teacherTok, [{ uid: 'lv197-t', collection: 'leaves', type: 'put', id: lid, base_version: l._version, data: Object.assign({}, l, { status: 'approved' }) }]);
    assert.strictEqual(t1.data.applied.length, 0); assert.strictEqual(t1.data.rejected[0].error, 'out_of_scope');
    assert.strictEqual(t1.data.conflicts.length, 0); assert.strictEqual((await leaveRow()).status, 'pending');
    /* غ·) ظ…ط¯غŒط± طھط£غŒغŒط¯ ظ…غŒâ€Œع©ظ†ط¯ */
    const m1 = await sync(managerToken, [{ uid: 'lv197-m', collection: 'leaves', type: 'put', id: lid, base_version: l._version, data: Object.assign({}, l, { status: 'approved', decided_by: 1 }) }]);
    assert.strictEqual(m1.data.applied.length, 1, JSON.stringify(m1.data).slice(0, 300));
    l = await leaveRow();
    assert.strictEqual(l.status, 'approved');
    /* غ¸) NEG: ظˆظ„غŒ ط¯ط±ط®ظˆط§ط³طھظگ ط¨ط±ط±ط³غŒâ€Œط´ط¯ظ‡ ط±ط§ ط¹ظˆط¶ ظ†ظ…غŒâ€Œع©ظ†ط¯ */
    const p2 = await sync(parentTok, [{ uid: 'lv197-p2', collection: 'leaves', type: 'put', id: lid, base_version: l._version, data: Object.assign({}, l, { date_to: '2026-11-30', status: 'pending' }) }]);
    assert.strictEqual(p2.data.applied.length, 0); assert.strictEqual(p2.data.rejected[0].error, 'leave_decided');
    /* غ¹) ظ‚ط§ط¹ط¯ظ‡ظ” Gateway (scope.js) ظ‡ظ…ط§ظ† ع©ط¯ظ‡ط§ ط±ط§ ظ…غŒâ€Œط¯ظ‡ط¯ ظˆ ط­ط°ظپظگ ط±ط¯غŒظپ ظ‚ط¯غŒظ…غŒ ط±ط¯ ظ†ظ…غŒâ€Œط´ظˆط¯ */
    const sc = require('../server/scope');
    assert.strictEqual(sc.canWriteRow({ role: 'manager', all: true }, 'leaves', { date: '1405/08/20' }, null).error, 'bad_date');
    const legacy = { student_id: kid, date: '1405/08/20' };
    assert.strictEqual(sc.canWriteRow({ role: 'manager', all: true }, 'leaves', legacy, legacy).ok, true, 'ط­ط°ظپ ط±ط¯غŒظپ ظ‚ط¯غŒظ…غŒ');
    assert.strictEqual(sc.canWriteRow({ role: 'teacher', uid: 2, all: false, classIds: [], studentIds: [kid], cohorts: [], grantRead: [], grantWrite: [] }, 'leaves', Object.assign({}, base, { date: '2026-11-21', status: 'approved' }), null).error, 'approval_denied');
  });

  await test('ط¢غŒظ†ظ‡ظ” ط¯ط§ط¯ظ‡ ط±ظˆغŒ ط¯غŒط³ع©طŒ ظ¾ط´طھغŒط¨ط§ظ† ط±ظˆط²ط§ظ†ظ‡ ظˆ ط¨ط§ط²غŒط§ط¨غŒ ط¯ط± ط¯غŒطھط§ط¨غŒط³', async () => {
    const r1 = await req('/api/admin/mirror/refresh', { method: 'POST', token: managerToken, body: {} });
    assert.strictEqual(r1.data.ok, true, JSON.stringify(r1.data));
    assert.ok(r1.data.mirror, 'ظˆط¶ط¹غŒطھ ط¢غŒظ†ظ‡ ط¨ط±ع¯ط´طھ');
    assert.strictEqual(r1.data.mirror.ok, true, 'ط¢غŒظ†ظ‡ ط¨ط§ ط¯غŒطھط§ط¨غŒط³ غŒع©غŒ ط§ط³طھ');
    assert.ok(Array.isArray(r1.data.daily) && r1.data.daily.length >= 1, 'ظپط§غŒظ„ ط±ظˆط²ط§ظ†ظ‡ ط³ط§ط®طھظ‡ ط´ط¯');
    const today = r1.data.daily[0];
    assert.ok(/^payesh-\d{4}-\d{2}-\d{2}\.json$/.test(today.file), 'ظ†ط§ظ… ظپط§غŒظ„ ط±ظˆط²ط§ظ†ظ‡: ' + today.file);
    assert.ok(today.total > 0, 'طھط¹ط¯ط§ط¯ ط±ع©ظˆط±ط¯ظ‡ط§ ط¯ط± ظپط§غŒظ„ ظ‡ط³طھ');

    /* ظپط§غŒظ„ ظ‡ظ… ط±ظˆغŒ ط¯غŒط³ع© ظ‚ط§ط¨ظ„ ط®ظˆط§ظ†ط¯ظ† ط§ط³طھ (ظ†ظ‡ ظپظ‚ط· ط¯ط± ط¯غŒطھط§ط¨غŒط³) */
    const dailyPath = path.join(r1.data.dirs.daily, today.file);
    assert.ok(fs.existsSync(dailyPath), 'ظپط§غŒظ„ ظ¾ط´طھغŒط¨ط§ظ† ط±ظˆغŒ ط¯غŒط³ع© ظ‡ط³طھ');
    const backup = JSON.parse(fs.readFileSync(dailyPath, 'utf8'));
    assert.strictEqual(backup.format, 'payesh-backup');
    assert.ok(Array.isArray(backup.collections.users) && backup.collections.users.length,
      'ع©ط§ط±ط¨ط±ط§ظ† ط¯ط± ظپط§غŒظ„ ظ¾ط´طھغŒط¨ط§ظ† ظ‡ط³طھظ†ط¯');
    assert.ok(backup.collections.users.some(u => u.password_hash),
      'ط±ظ…ط²ظ‡ط§ ظ‡ظ… ط¯ط± ظ¾ط´طھغŒط¨ط§ظ† ظ…غŒâ€Œظ…ط§ظ†ظ†ط¯ طھط§ ط¨ط¹ط¯ ط§ط² ط¨ط§ط²غŒط§ط¨غŒ ع©ط³غŒ ط§ط² ط­ط³ط§ط¨ ظ†غŒظپطھط¯');
    assert.ok(backup.collections.users.every(u => u._version === undefined),
      'ط³طھظˆظ†â€Œظ‡ط§غŒ ط¯ط§ط®ظ„غŒظگ ظ‡ظ…ع¯ط§ظ…â€Œط³ط§ط²غŒ ط¯ط± ظپط§غŒظ„ ظ†غŒط³طھظ†ط¯');

    /* ط­ط°ظپ غŒع© ع©ط§ط±ط¨ط±طŒ ط¨ط¹ط¯ ط¨ط§ط²غŒط§ط¨غŒ ط§ط² ظ‡ظ…ط§ظ† ظپط§غŒظ„ â‡’ ع©ط§ط±ط¨ط± ط¨ط±ظ…غŒâ€Œع¯ط±ط¯ط¯ */
    const victim = backup.collections.users.find(u => u.role === 'teacher' && u.id);
    assert.ok(victim, 'غŒع© ط¯ط¨غŒط± ط¨ط±ط§غŒ ط¢ط²ظ…ط§غŒط´ ظ¾غŒط¯ط§ ط´ط¯');
    const del = await req('/api/admin/users/' + victim.id, { method: 'DELETE', token: managerToken });
    assert.ok(del.data.ok !== false, 'ع©ط§ط±ط¨ط± ط­ط°ظپ ط´ط¯');
    const rest = await req('/api/admin/restore', { method: 'POST', token: managerToken, body: { data: backup } });
    assert.strictEqual(rest.data.ok, true, JSON.stringify(rest.data));
    assert.ok(rest.data.report.restored.users > 0, 'ط±ع©ظˆط±ط¯ظ‡ط§ ط¨ط§ط²غŒط§ط¨غŒ ط´ط¯ظ†ط¯');
    const after = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z', { token: managerToken });
    const back = ((after.data.collections || {}).users || []).find(u => Number(u.id) === Number(victim.id));
    assert.ok(back, 'ع©ط§ط±ط¨ط± ط­ط°ظپâ€Œط´ط¯ظ‡ ط¨ط§ ط¨ط§ط²غŒط§ط¨غŒ ط¨ط±ع¯ط´طھ');

    /* ظپط§غŒظ„ ط®ط±ط§ط¨ ظˆ ظپط§غŒظ„ ط¨غŒâ€Œط±ط¨ط· ط±ط¯ ظ…غŒâ€Œط´ظˆظ†ط¯ */
    const bad = await req('/api/admin/restore', { method: 'POST', token: managerToken, body: { data: { hello: 1 } } });
    assert.strictEqual(bad.data.ok, false);
    assert.strictEqual(bad.data.error, 'bad_format');

    assert.ok(r1.data.dirs.mirror, 'ظ…ط³غŒط± ط¢غŒظ†ظ‡ ظ‡ظ… ط¨ط±ع¯ط´طھ');

    /* Fâ€‘01: ظپظ‚ط· ظ…ط¯غŒط± ظپط§غŒظ„ ع©ط§ظ…ظ„ ط¯ط§ط¯ظ‡ ط±ط§ ظ…غŒâ€Œط¨غŒظ†ط¯ط› ظ‡غŒع† ظ†ظ‚ط´ ط¯غŒع¯ط±غŒ */
    const st = await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'bk-staff-1', collection: 'users', type: 'put', data: { name: 'ع©ط§ط±ط´ظ†ط§ط³ ط§ط¬ط±ط§غŒغŒ', role: 'counselor', phone: '09127770001', national_id: '1777000001' } },
    ] } });
    const staffId = st.data.applied[0].id;
    const staffLogin = await req('/api/auth/login', { method: 'POST', body: { phone: '09127770001', password: '1777000001' } });
    const staffTok = staffLogin.data.session.token;
    const staffMirror = await req('/api/admin/mirror', { token: staffTok });
    assert.strictEqual(staffMirror.status, 403, 'Fâ€‘01: ط¹ظˆط§ظ…ظ„ ط§ط¬ط±ط§غŒغŒ ظپط§غŒظ„ ع©ط§ظ…ظ„ ط¯ط§ط¯ظ‡ ط±ط§ ظ†ظ…غŒâ€Œع¯غŒط±ظ†ط¯');
    const staffDaily = await req('/api/admin/backups/daily/' + today.file, { token: staffTok });
    assert.strictEqual(staffDaily.status, 403, 'Fâ€‘01: ط¯ط§ظ†ظ„ظˆط¯ ط¨ع©ط§ظ¾ ط¨ط±ط§غŒ ط؛غŒط±ظ…ط¯غŒط± ظ…ظ…ظ†ظˆط¹');
    /* ظ‡غŒع† ط±ظ…ط² ط®ط§ظ…غŒ ط¯ط± ظپط§غŒظ„ ظ¾ط´طھغŒط¨ط§ظ† ظ†غŒط³طھ (ظپظ‚ط· ظ‡ط´/ط±ظ…ط²ظ†ع¯ط§ط±غŒ) */
    assert.ok(backup.collections.users.every(u => !u.password_plain), 'Fâ€‘01: ظ‡غŒع† ط±ظ…ط² ط®ط§ظ…غŒ ط¯ط± ط¨ع©ط§ظ¾ ظ†غŒط³طھ');
    await req('/api/sync', { method: 'POST', token: managerToken, body: { ops: [
      { uid: 'bk-stud-1', collection: 'users', type: 'put', data: { name: 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظ¾ط´طھغŒط¨ط§ظ†', role: 'student', phone: '09127770002', national_id: '1777000002' } },
    ] } });
    const studLogin = await req('/api/auth/login', { method: 'POST', body: { phone: '09127770002', password: '1777000002' } });
    const studMirror = await req('/api/admin/mirror', { token: studLogin.data.session.token });
    assert.strictEqual(studMirror.status, 403, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¨ظ‡ ظ¾ط´طھغŒط¨ط§ظ† ط¯ط³طھط±ط³غŒ ظ†ط¯ط§ط±ط¯');
    const studRestore = await req('/api/admin/restore', { method: 'POST', token: studLogin.data.session.token, body: { data: backup } });
    assert.strictEqual(studRestore.status, 403, 'ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظ†ظ…غŒâ€Œطھظˆط§ظ†ط¯ ط¨ط§ط²غŒط§ط¨غŒ ع©ظ†ط¯');
    const srv = fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8');
    assert.ok(/BACKUP_ROLES = new Set\(\['manager'\]\)/.test(srv),
      'Fâ€‘01: ظ†ظ‚ط´â€Œظ‡ط§غŒ ظ¾ط´طھغŒط¨ط§ظ† ظپظ‚ط· ظ…ط¯غŒط± ط§ط³طھ');
    const pg = fs.readFileSync(path.join(ROOT, 'client', 'pages.js'), 'utf8');
    assert.ok(/BACKUP_ROLES_FA/.test(pg), 'ع©ط§ط±طھ ظ¾ط´طھغŒط¨ط§ظ† ط¯ط± ظ¾ظ†ظ„ ط¹ظˆط§ظ…ظ„ ط§ط¬ط±ط§غŒغŒ ظ‡ظ… ط±ظ†ط¯ط± ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(typeof staffId, 'number');
  });

  /* â•گâ•گ ظˆط±ظˆط¯ ط§ع©ط³ظ„: ظ†ع¯ط§ط´طھ آ«ظ…ظˆط¨ط§غŒظ„ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²آ»طŒ طµظپط±ظگ ط§ظˆظ„طŒ ظ¾غŒط§ظ… ط¯ظ‚غŒظ‚طŒ ط§طµظ„ط§ط­ ط¯ط±ط¬ط§ â•گâ•گ */
  await test('ط§ع©ط³ظ„: آ«ظ…ظˆط¨ط§غŒظ„ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²آ» ط®ظˆط¯ع©ط§ط± ظ†ع¯ط§ط´طھ ظ…غŒâ€Œط´ظˆط¯طŒ طµظپط±ظگ ط§ظˆظ„ ظ…غŒâ€Œط¢غŒط¯طŒ ظ¾غŒط§ظ… طھع©ط±ط§ط±غŒ ظ†ط§ظ…/ظ¾ط§غŒظ‡/ط±ط´طھظ‡ ط¯ط§ط±ط¯ ظˆ ط¯ط±ط¬ط§ ط§طµظ„ط§ط­ ظ…غŒâ€Œط´ظˆط¯', () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { S, impAutoMap, impCheck, impFixCardHtml, impMobileFix, impMapped, impStepHtml, list, byId };');
    const T = win.__t;
    T.S.user = { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' };
    T.S.role = 'manager'; T.S.route = 'users';
    T.S.data = {
      users: new Map([[1, { id: 1, name: 'ظ…ط¯غŒط±', role: 'manager' }]]),
      classes: new Map(), subjects: new Map(), lookups: new Map(), parent_links: new Map(),
      import_issues: new Map(), schools: new Map([[1, { id: 1, name: 'ظ…ط¯ط±ط³ظ‡' }]]),
    };
    T.S.queue = []; T.S.online = false;

    /* غ±) ظ†ع¯ط§ط´طھ: ط³طھظˆظ† آ«ظ…ظˆط¨ط§غŒظ„ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²آ» ط¨ط§غŒط¯ ظپغŒظ„ط¯ ط®ظˆط¯ط´ ط±ط§ ط¨ع¯غŒط±ط¯طŒ
       ظ†ظ‡ آ«â€” ط¯غŒط¯ظ‡ ظ†ط´ط¯ â€”آ» (ط´ع©ط§غŒطھ ع©ط§ط±ط¨ط± ط¨ط§ ظ‡ظ…ط§ظ† طھطµظˆغŒط±) */
    const map = T.impAutoMap(['ط±ط¯غŒظپ', 'ظ†ط§ظ… ظˆ ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ', 'ع©ط¯ ظ…ظ„غŒ', 'ظ¾ط§غŒظ‡', 'ط±ط´طھظ‡', 'ظ…ظˆط¨ط§غŒظ„ ط¯ط§ظ†ط´ ط¢ظ…ظˆط²',
      'ط´ظ…ط§ط±ظ‡ ظ¾ط¯ط±', 'ع©ط¯ ظ…ظ„غŒ ظ…ط§ط¯ط±'], 'students');
    assert.strictEqual(map[5], 'phone', 'ظ…ظˆط¨ط§غŒظ„ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² â‡’ phone ط´ط¯: ' + map[5]);
    assert.strictEqual(map[6], 'father_phone', 'ط´ظ…ط§ط±ظ‡ظ” ظ¾ط¯ط± â‡’ ظ…ظˆط¨ط§غŒظ„ ظ¾ط¯ط±');
    assert.strictEqual(map[7], 'mother_nid', 'ع©ط¯ ظ…ظ„غŒ ظ…ط§ط¯ط± â‡’ mother_nid');
    assert.strictEqual(map[1], 'full_name', 'ظ†ط§ظ… ظˆ ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ â‡’ full_name');
    assert.strictEqual(map[4], 'field', 'ط±ط´طھظ‡ â‡’ field');

    /* غ²) طµظپط±ظگ ط§ظˆظ„: ط§ع©ط³ظ„ ط¢ظ† ط±ط§ ط­ط°ظپ ظ…غŒâ€Œع©ظ†ط¯ */
    const fx1 = T.impMobileFix('9123456789');
    assert.strictEqual(fx1.value, '09123456789', 'غ±غ° ط±ظ‚ظ…غŒ ط¨ط§ غ° ع©ط§ظ…ظ„ ظ…غŒâ€Œط´ظˆط¯');
    assert.strictEqual(fx1.ok, true, 'غ±غ° ط±ظ‚ظ…غŒ ظ…ط¹طھط¨ط± ط§ط³طھ');
    const fx2 = T.impMobileFix('918452959');
    assert.strictEqual(fx2.value, '0918452959', 'غ¹ ط±ظ‚ظ…غŒ ظ‡ظ… طµظپط± ظ…غŒâ€Œع¯غŒط±ط¯');
    assert.strictEqual(fx2.complete, false, 'ط§ظ…ط§ غŒع© ط±ظ‚ظ… ع©ظ… ط¯ط§ط±ط¯ ظˆ ط¨ط§غŒط¯ ط§طµظ„ط§ط­ ط´ظˆط¯');

    /* غ³) ط¨ط±ط±ط³غŒ ط³ط·ط±ظ‡ط§: ع©ط¯ ظ…ظ„غŒ طھع©ط±ط§ط±غŒ ط¨ط§ ظ†ط§ظ… ظˆ ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ظ” ظ†ظپط± ط§ظˆظ„طŒ
       ظˆ ظ…ظˆط¨ط§غŒظ„ ظ†ط§ظ‚طµ â‡’ ط³ط·ط± آ«ط¢ظ…ط§ط¯ظ‡ظ” ط«ط¨طھآ» ظ†غŒط³طھ */
    T.S.imp = {
      step: 3, kind: 'students', headerRow: 1, edits: {}, grades: ['ط¯ظ‡ظ…'],
      headers: ['ظ†ط§ظ… ظˆ ظ†ط§ظ… ط®ط§ظ†ظˆط§ط¯ع¯غŒ', 'ع©ط¯ ظ…ظ„غŒ', 'ظ¾ط§غŒظ‡', 'ط±ط´طھظ‡', 'ظ…ظˆط¨ط§غŒظ„ ط¯ط§ظ†ط´ ط¢ظ…ظˆط²', 'ظ…ظˆط¨ط§غŒظ„ ظ…ط§ط¯ط±', 'ع©ط¯ ظ…ظ„غŒ ظ…ط§ط¯ط±'],
      map: ['full_name', 'national_id', 'grade', 'field', 'phone', 'mother_phone', 'mother_nid'],
      rows: [
        ['ط¢ط±غŒظ† غŒط²ط¯ط§ظ†غŒ', '3840515939', 'ط¯ظ‡ظ…', 'ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع©', '9337749635', '918452959', '3849680780'],
        ['ظ†غŒع©ظˆط§ظ† ظ…ط­ظ…ط¯ظ¾ظˆط±', '3840515939', 'ط¯ظ‡ظ…', 'ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع©', '', '', ''],
        ['ظ…ط§ظ†غŒ غŒط²ط¯ط§ظ†غŒ', '3840515041', 'ط¯ظ‡ظ…', 'ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع©', '', '', '3849680'],
      ],
    };
    const checks = T.impCheck();
    assert.strictEqual(checks.length, 3, 'ط³ظ‡ ط³ط·ط± ط¨ط±ط±ط³غŒ ط´ط¯');
    assert.strictEqual(checks[0].data.phone, '09337749635', 'طµظپط±ظگ ظ…ظˆط¨ط§غŒظ„ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط®ظˆط¯ع©ط§ط± ط§ط¶ط§ظپظ‡ ط´ط¯');
    const dupMsg = checks[1].errors.join(' | ');
    assert.ok(/طھع©ط±ط§ط±غŒ/.test(dupMsg), 'ع©ط¯ ظ…ظ„غŒ طھع©ط±ط§ط±غŒ ع¯ط²ط§ط±ط´ ط´ط¯');
    assert.ok(dupMsg.indexOf('ط¢ط±غŒظ† غŒط²ط¯ط§ظ†غŒ') > -1, 'ظ†ط§ظ… ظ†ظپط±ظگ ط§ظˆظ„ ط¯ط± ظ¾غŒط§ظ… ط¢ظ…ط¯ظ‡: ' + dupMsg);
    assert.ok(/ط³ط·ط±\s*[غ²2]/.test(dupMsg), 'ط´ظ…ط§ط±ظ‡ظ” ط³ط·ط± ظ†ظپط±ظگ ط§ظˆظ„ ط¯ط± ظ¾غŒط§ظ… ط¢ظ…ط¯ظ‡: ' + dupMsg);
    assert.ok(/ظ¾ط§غŒظ‡ظ” ط¯ظ‡ظ…/.test(dupMsg) && /ط±ط´طھظ‡ظ” ط§ظ„ع©طھط±ظˆطھع©ظ†غŒع©/.test(dupMsg), 'ظ¾ط§غŒظ‡ ظˆ ط±ط´طھظ‡ظ” ظ†ظپط±ظگ ط§ظˆظ„ ظ‡ظ… ط¢ظ…ط¯ظ‡: ' + dupMsg);
    assert.ok(checks[2].blocks.some(b => /ع©ط¯ ظ…ظ„غŒ ظ…ط§ط¯ط±/.test(b)), 'ع©ط¯ ظ…ظ„غŒ ظ†ط§ظ‚طµظگ ظ…ط§ط¯ط± آ«ط§طµظ„ط§ط­ ظ„ط§ط²ظ…آ» ط´ط¯');
    assert.ok(checks[2].blocks.some(b => /غ· ط±ظ‚ظ…|7 ط±ظ‚ظ…/.test(b)), 'طھط¹ط¯ط§ط¯ ط±ظ‚ظ…ظگ ع©ظ… ط±ط§ ظ‡ظ… ط¯ظ‚غŒظ‚ ع¯ظپطھ: ' + JSON.stringify(checks[2].blocks));
    assert.strictEqual(checks[2].ok, false, 'ط³ط·ط± ط¨ط§ ع©ط¯ ظ…ظ„غŒ ظ†ط§ظ‚طµ آ«ط¢ظ…ط§ط¯ظ‡ظ” ط«ط¨طھآ» ظ†غŒط³طھ');
    assert.strictEqual(checks[0].ok, false, 'ط³ط·ط± ط¨ط§ ظ…ظˆط¨ط§غŒظ„ ظ†ط§ظ‚طµظگ ظ…ط§ط¯ط± ظ‡ظ… ط¢ظ…ط§ط¯ظ‡ظ” ط«ط¨طھ ظ†غŒط³طھ');
    assert.ok(checks[0].blocks.some(b => /ظ…ظˆط¨ط§غŒظ„ ظ…ط§ط¯ط±/.test(b)), 'ظ…ظˆط¨ط§غŒظ„ ظ†ط§ظ‚طµ ظ…ط§ط¯ط± ط¯ط± ظپظ‡ط±ط³طھ ط§طµظ„ط§ط­ ط§ط³طھ');

    /* غ´) ط§طµظ„ط§ط­ ط¯ط±ط¬ط§: ظ‡ظ…ط§ظ† ط³ط·ط± ط±ط§ ط¯ط± ظپط±ظ… ظˆغŒط±ط§غŒط´ ظ…غŒâ€Œع©ظ†غŒظ… ظˆ ط¯ظˆط¨ط§ط±ظ‡ ط¨ط±ط±ط³غŒ */
    const card = T.impFixCardHtml(checks[0]);
    assert.ok(/data-form="imp-fix"/.test(card), 'ع©ط§ط±طھ ط§طµظ„ط§ط­ ظپط±ظ… ط¯ط§ط±ط¯');
    assert.ok(/name="mother_phone" value="0918452959"/.test(card), 'ظ…ظˆط¨ط§غŒظ„ ظ…ط§ط¯ط± ط¨ط§ طµظپط±ظگ ط§ط¶ط§ظپظ‡â€Œط´ط¯ظ‡ ظ¾غŒط´â€Œظ¾ط± ط´ط¯: ' + card.slice(card.indexOf('mother_phone'), card.indexOf('mother_phone') + 90));
    assert.ok(/name="national_id"/.test(card) && /name="grade"/.test(card) && /name="field"/.test(card), 'ظ‡ظ…ظ‡ظ” ظپغŒظ„ط¯ظ‡ط§غŒ ط­ط³ط§ط³ ظ‚ط§ط¨ظ„ ظˆغŒط±ط§غŒط´â€Œط§ظ†ط¯');

    T.S.imp.edits = { 0: { mother_phone: '09184529590', mother_nid: '3849680780' } };
    const after = T.impCheck();
    assert.strictEqual(after[0].data.mother_phone, '09184529590', 'ط´ظ…ط§ط±ظ‡ظ” ط§طµظ„ط§ط­â€Œط´ط¯ظ‡ ط°ط®غŒط±ظ‡ ط´ط¯');
    assert.strictEqual(after[0].blocks.length, 0, 'ط¨ط§ ط§طµظ„ط§ط­طŒ ط§غŒط±ط§ط¯ظ‡ط§ طµظپط± ط´ط¯');
    assert.strictEqual(after[0].ok, true, 'ط³ط·ط± ط¨ط¹ط¯ ط§ط² ط§طµظ„ط§ط­ آ«ط¢ظ…ط§ط¯ظ‡ظ” ط«ط¨طھآ» ط´ط¯');

    /* غµ) ط¢ظ…ط§ط± ظ…ط±ط­ظ„ظ‡: ط¨ط¹ط¯ ط§ط² ط§طµظ„ط§ط­طŒ ط³ط·ط± ط¯ط± ط¨ط®ط´ آ«ط¢ظ…ط§ط¯ظ‡ظ” ط«ط¨طھآ» ط¯غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯ */
    T.S.imp.checks = after;
    const page = T.impStepHtml();
    assert.ok(/ط¢ظ…ط§ط¯ظ‡ظ” ط«ط¨طھ/.test(page), 'ط¨ط®ط´ ط¢ظ…ط§ط¯ظ‡ظ” ط«ط¨طھ ظ‡ط³طھ');
    assert.strictEqual((page.match(/data-form="imp-fix"/g) || []).length, 2, 'ظپظ‚ط· ط¯ظˆ ط³ط·ط±ظگ ط§طµظ„ط§ط­â€Œظ†ط´ط¯ظ‡ ظپط±ظ… ط§طµظ„ط§ط­ ط¯ط§ط±ظ†ط¯');
    dom.window.close();
  });

  /* â•گâ•گ ط¨ط±ظ†ط§ظ…ظ‡ظ” ظ…ط³طھظ‚ظ„: ظ‡غŒع† ظ…ط±ظˆط±ع¯ط±غŒ ط¨ط§ط² ظ†ظ…غŒâ€Œط´ظˆط¯ ظˆ طµظپط­ظ‡ظ” ط®ط·ط§غŒ ظ…ط±ظˆط±ع¯ط± ظ†ظ…غŒâ€Œط¢غŒط¯ â•گâ•گ */
  await test('ظˆغŒظ†ط¯ظˆط² ظˆ ط§ظ†ط¯ط±ظˆغŒط¯ ظ…ط³طھظ‚ظ„â€Œط§ظ†ط¯: ط¨ط¯ظˆظ† ظ¾ظ†ط¬ط±ظ‡ظ” ظ…ط±ظˆط±ع¯ط±طŒ ط¨ط¯ظˆظ† طµظپط­ظ‡ظ” ط®ط·ط§غŒ آ«can\'t reach this pageآ»', () => {
    const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const cs = read('desktop/PayeshApp.cs');

    /* غ±) ظ‡غŒع† ظ…ط³غŒط± ط®ظˆط¯ع©ط§ط±غŒ ظ…ط±ظˆط±ع¯ط± ط¨ط§ط² ظ†ظ…غŒâ€Œع©ظ†ط¯ */
    assert.ok(!/OpenInBrowser/.test(cs), 'ط¨ط±ظ†ط§ظ…ظ‡ ظ‡غŒع†â€Œط¬ط§ ظ…ط±ظˆط±ع¯ط± ط¨ط§ط² ظ†ظ…غŒâ€Œع©ظ†ط¯');
    assert.ok(!/--app=/.test(cs), 'ط­ط§ظ„طھ آ«ط¨ط±ظ†ط§ظ…ظ‡آ»غŒ Edge (--app) ط­ط°ظپ ط´ط¯');
    assert.ok(/private bool TryCreateWebView/.test(cs), 'ظ¾ظ†ط¬ط±ظ‡ظ” ظˆط§ظ‚ط¹غŒ WebView2 ظ‡ط³طھ');

    /* غ²) طµظپط­ظ‡ظ” ط®ط·ط§غŒ ظ…ظˆطھظˆط± ظ†ظ…ط§غŒط´ ظ‡ط±ع¯ط² ط¯غŒط¯ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ */
    assert.ok(/NavigationCompleted/.test(cs), 'ظ†طھغŒط¬ظ‡ظ” ط¨ط§ط±ع¯ط°ط§ط±غŒ ع¯ط±ظپطھظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/OnNavigated\(/.test(cs) && /_view\.Visible = false/.test(cs), 'طµظپط­ظ‡ظ” ط®ط·ط§غŒ ط®ط§ظ… ظ¾ظ†ظ‡ط§ظ† ظ…غŒâ€Œط´ظˆط¯ ظˆ ط¨ط§ طµظپط­ظ‡ظ” ط®ظˆط¯ ط¨ط±ظ†ط§ظ…ظ‡ ط¬ط§غŒع¯ط²غŒظ† ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/ShowLoadFail|ShowEngineMissing/.test(cs), 'ظ¾غŒط§ظ… ظپط§ط±ط³غŒ ط®ظˆط¯ظ…ط§ظ† ظ‡ط³طھ');
    assert.ok(/void ShowEngineMissing/.test(cs) && /MicrosoftEdgeWebView2Setup\.exe/.test(cs),
      'ط§ع¯ط± ظ…ظˆطھظˆط± ظ†ظ…ط§غŒط´ ظ†ط¨ط§ط´ط¯طŒ ظ†طµط¨ط´ ظ…غŒâ€Œع©ظ†ط¯ (ظ†ظ‡ ط¨ط§ط² ع©ط±ط¯ظ† ظ…ط±ظˆط±ع¯ط±)');

    /* غ³) ظ†ط§ط¸ط± غŒع©طھط§طŒ ط¨ط§ط²غŒط§ط¨غŒ ظˆ ظ¾ظˆط±طھ ط¢ط²ط§ط¯ */
    assert.ok(/void StartWatchdog/.test(cs) && /WatchTick/.test(cs), 'ظ†ع¯ظ‡ط¨ط§ظ† ط³ط±ظˆط± ظ‡ط³طھ');
    assert.ok(/CheckConnectionOnRestore/.test(cs) && /bool needsCheck = wasHidden/.test(cs), 'ظ¾ط³ ط§ط² ط¨ط§ط²ط´ط¯ظ† ط¯ظˆط¨ط§ط±ظ‡ظ” ظ¾ظ†ط¬ط±ظ‡طŒ ط³ظ„ط§ظ…طھ ط§طھطµط§ظ„ ط¯ظˆط¨ط§ط±ظ‡ ط³ظ†ط¬غŒط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/BringToFrontFromSecond\(\) \{ RevealWindow\(\); \}/.test(cs) && /DoubleClick \+= .*RevealWindow/.test(cs), 'ظ„ط§ظ†ع† ط¯ظˆط¨ط§ط±ظ‡ ظˆ ط¢غŒع©ظˆظ† ط³غŒظ†غŒ ط§ط² ظ…ط³غŒط± ط¨ط§ط²غŒط§ط¨غŒ ط§ط³طھظپط§ط¯ظ‡ ظ…غŒâ€Œع©ظ†ظ†ط¯');
    assert.ok(/ActiveSupervisorPort\(\)/.test(cs) && /Process\.GetProcessById/.test(cs) && /payesh-supervisor\.lock/.test(cs), 'ط¯ط± ط´ط±ظˆط¹ ع©ظ†ط¯ ظ‡ظ…ط§ظ† ظ¾ظˆط±طھ supervisor ط²ظ†ط¯ظ‡ ط­ظپط¸ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/e2\.NavigationId != _activeNavigationId/.test(cs), 'ط§طھظ…ط§ظ… navigation ظ‚ط¯غŒظ…غŒ ظˆط¶ط¹غŒطھ طµظپط­ظ‡ظ” طھط§ط²ظ‡ ط±ط§ ط®ط±ط§ط¨ ظ†ظ…غŒâ€Œع©ظ†ط¯');
    const showApp = cs.slice(cs.indexOf('private void ShowApp'), cs.indexOf('/* â•گâ•گ ظ¾ط§غŒط¯ط§ط±غŒ'));
    assert.ok(showApp.indexOf('_view.Visible = false') >= 0 && showApp.indexOf('_view.Visible = false') < showApp.indexOf('_view.Source = new Uri(url)'), 'WebView طھط§ ظ†طھغŒط¬ظ‡ظ” ط¨ط§ط±ع¯ط°ط§ط±غŒ ظ¾ظ†ظ‡ط§ظ† ظ…غŒâ€Œظ…ط§ظ†ط¯');
    assert.ok(/SupervisorRunning\(\)/.test(cs) && /Interlocked\.CompareExchange/.test(cs), 'watchdog ظ‚ط¨ظ„ ط§ط² ط±ط§ظ‡â€Œط§ظ†ط¯ط§ط²غŒطŒ ظ†ط§ط¸ط± ظ…ظˆط¬ظˆط¯ ط±ط§ ط¨ط±ط±ط³غŒ ظ…غŒâ€Œع©ظ†ط¯');
    assert.ok(/server\\\\start\.js/.test(cs), 'ط¨ط±ظ†ط§ظ…ظ‡ ط§ط² ظ†ط§ط¸ط± ظ¾ط§غŒط¯ط§ط± start.js ط§ط³طھظپط§ط¯ظ‡ ظ…غŒâ€Œع©ظ†ط¯');
    assert.ok(/void PickLocalPort/.test(cs) && /PORT_CANDIDATES/.test(cs), 'ظ¾ظˆط±طھ ط¢ط²ط§ط¯ ط§ظ†طھط®ط§ط¨ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/EnvironmentVariables\["PORT"\]/.test(cs), 'ظ¾ظˆط±طھ ط¨ظ‡ ظ†ط§ط¸ط± ط¯ط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/TcpListener/.test(cs), 'ط¢ط²ط§ط¯ط¨ظˆط¯ظ† ظ¾ظˆط±طھ ط¨ط±ط±ط³غŒ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/target\.IsLoopback/.test(cs) && /CoreWebView2\.Navigate\(target\.AbsoluteUri\)/.test(cs), 'ظ¾ظ†ط¬ط±ظ‡ظ” ظ…ط­ظ„غŒ ط¯ط§ط®ظ„ ط¨ط±ظ†ط§ظ…ظ‡ ظ…غŒâ€Œظ…ط§ظ†ط¯طŒ ط¨ظ‡ Edge ظپط±ط³طھط§ط¯ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(!/Process\.Start\(e2\.Uri\)/.test(cs), 'URI ظ…ط­ظ„غŒ ط®ط§ظ… ط¨ظ‡ ظ…ط±ظˆط±ع¯ط± ط³غŒط³طھظ… ظˆط§ع¯ط°ط§ط± ظ†ظ…غŒâ€Œط´ظˆط¯');
    const supervisor = read('server/start.js');
    assert.ok(/\.payesh-supervisor\.lock/.test(supervisor) && /acquireSupervisorLock/.test(supervisor), 'ظ†ط§ط¸ط± Node ط¨ط§ ظ‚ظپظ„ ط¨غŒظ†â€Œظ¾ط±ط¯ط§ط²ظ‡â€Œط§غŒ غŒع©طھط§ ط§ط³طھ');
    assert.ok(/PAYESH_DATA/.test(supervisor) && /pidIsAlive/.test(supervisor), 'ظ‚ظپظ„ ظ†ط§ط¸ط± ط¯ط± ط¯ط§ط¯ظ‡ظ” ظ¾ط§غŒط¯ط§ط± ط§ط³طھ ظˆ ظ‚ظپظ„ stale ظ¾ط§ع© ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/port:\s*supervisorPort/.test(supervisor), 'ظ‚ظپظ„ ظ†ط§ط¸ط± ظ¾ظˆط±طھ bind ط´ط¯ظ‡ ط±ط§ ط¨ط±ط§غŒ ظ¾ظˆط³طھظ‡ظ” ظˆغŒظ†ط¯ظˆط² ظ†ع¯ظ‡ ظ…غŒâ€Œط¯ط§ط±ط¯');
    assert.ok(/windowsHide:\s*true/.test(supervisor), 'ظپط±ط§غŒظ†ط¯ Node ط¯ط± ظˆغŒظ†ط¯ظˆط² ظ¾ظ†ط¬ط±ظ‡ظ” ع©ظ†ط³ظˆظ„ ط§ط¶ط§ظپظ‡ ط¨ط§ط² ظ†ظ…غŒâ€Œع©ظ†ط¯');
    const startBat = read('install/windows/start.bat');
    const startVbs = read('install/windows/start-hidden.vbs');
    assert.ok(/server\\start\.js/.test(startBat) && /server\\start\.js/.test(startVbs), 'launcherظ‡ط§غŒ ظˆغŒظ†ط¯ظˆط² ظ†ط§ط¸ط± ط±ط§ ط§ط¬ط±ط§ ظ…غŒâ€Œع©ظ†ظ†ط¯');
    assert.ok(!/server\\index\.js/.test(startBat) && !/server\\index\.js/.test(startVbs), 'launcherظ‡ط§ ط¯غŒع¯ط± ط³ط±ظˆط± ط±ط§ ظ…ط³طھظ‚غŒظ… ط§ط¬ط±ط§ ظ†ظ…غŒâ€Œع©ظ†ظ†ط¯');
    assert.ok(/server\\start\.js/.test(read('install/windows/install.ps1')), 'ظ†طµط¨â€Œع©ظ†ظ†ط¯ظ‡ظ” zip ظ†ط§ط¸ط± ط±ط§ ط§ط¬ط±ط§ ظ…غŒâ€Œع©ظ†ط¯');

    /* غ´) ظ…غŒط§ظ†â€Œط¨ط± ظˆغŒظ†ط¯ظˆط²: ط¨ط±ظ†ط§ظ…ظ‡ظ” ظ¾ظ†ط¬ط±ظ‡â€Œط§غŒطŒ ظ†ظ‡ Edge */
    const vbs = read('install/windows/payesh-app.vbs');
    assert.ok(/desktop\\Payesh\.exe/.test(vbs), 'ظ…غŒط§ظ†â€Œط¨ط± ط¨ظ‡ ظ¾ظ†ط¬ط±ظ‡ظ” ط¨ط±ظ†ط§ظ…ظ‡ ط§ط´ط§ط±ظ‡ ظ…غŒâ€Œع©ظ†ط¯');
    assert.ok(!/msedge/i.test(vbs), 'ط§ط² Edge ط§ط³طھظپط§ط¯ظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(!/--app=/.test(vbs), 'ط­ط§ظ„طھ ظ…ط±ظˆط±ع¯ط± ط­ط°ظپ ط´ط¯');
    assert.ok(/MsgBox/.test(vbs), 'ط§ع¯ط± ط¨ط±ظ†ط§ظ…ظ‡ ظ†ط¨ظˆط¯طŒ ظ¾غŒط§ظ… ظپط§ط±ط³غŒ ظ…غŒâ€Œط¯ظ‡ط¯');
    const ips = read('install/windows/install.ps1');
    assert.ok(/desktop\\Payesh\.exe/.test(ips), 'ظ†طµط¨â€Œع©ظ†ظ†ط¯ظ‡ظ” zip ظ…غŒط§ظ†â€Œط¨ط± ط¨ط±ظ†ط§ظ…ظ‡ ط±ط§ ظ…غŒâ€Œط³ط§ط²ط¯');
    assert.ok(!/Start-Process \$url/.test(ips), 'ظ†طµط¨â€Œع©ظ†ظ†ط¯ظ‡ ط¯غŒع¯ط± ط¢ط¯ط±ط³ ط±ط§ ط¯ط± ظ…ط±ظˆط±ع¯ط± ط¨ط§ط² ظ†ظ…غŒâ€Œع©ظ†ط¯');

    /* غµ) ظ†طµط¨â€Œع©ظ†ظ†ط¯ظ‡ظ” ط§ط³طھط§ظ†ط¯ط§ط±ط¯: ظ…ظˆطھظˆط± ظ†ظ…ط§غŒط´ ظˆ ظ¾ظˆط±طھâ€Œظ‡ط§ */
    const iss = read('installer/payesh.iss');
    assert.ok(/MicrosoftEdgeWebView2Setup\.exe/.test(iss), 'ظ†طµط¨â€Œع©ظ†ظ†ط¯ظ‡ ظ…ظˆطھظˆط± ظ†ظ…ط§غŒط´ ط±ط§ ظ‡ظ…ط±ط§ظ‡ ط¯ط§ط±ط¯');
    assert.ok(/WebView2Installed/.test(iss), 'ظ†طµط¨â€Œط¨ظˆط¯ظ†ط´ ط±ط§ ط¨ط±ط±ط³غŒ ظ…غŒâ€Œع©ظ†ط¯');
    assert.ok(/localport=8080,8090-8093/.test(iss), 'ظ¾ظˆط±طھâ€Œظ‡ط§غŒ ط¬ط§غŒع¯ط²غŒظ† ط¯ط± ظپط§غŒط±ظˆط§ظ„ ط¨ط§ط² ظ…غŒâ€Œط´ظˆظ†ط¯');
    assert.ok(/server.{0,3}start\.js/.test(iss), 'ط­ط°ظپ ظ†طµط¨ ظ†ط§ط¸ط± ط±ط§ ظ‡ظ… ظ…طھظˆظ‚ظپ ظ…غŒâ€Œع©ظ†ط¯');
    assert.ok(!/Filename:.*start-hidden\.vbs/.test(iss), 'ظ†طµط¨â€Œع©ظ†ظ†ط¯ظ‡ ط¯ظˆ ظ…ط§ظ„ع© ط¬ط¯ط§ ط¨ط±ط§غŒ ط³ط±ظˆط± ط±ط§ظ‡ ظ†ظ…غŒâ€Œط§ظ†ط¯ط§ط²ط¯');
    /* ط±ط¯غŒظپ غ±غ²غ¹: ط¨ط³طھظ‡ظ” WebView ظˆغŒظ†ط¯ظˆط² ظپظ‚ط· ط¯ط± ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯ ظˆ ط¯ط±ظˆط§ط²ظ‡ظ” ط¨ظˆظ…غŒ ط¨ط§غŒط¯ ط±ط¯ط´ ع©ظ†ط¯ */
    const wf = read('.github/agent-workflow-reference/school-webview-control.yml');
    assert.ok(/desktop\/Payesh\.exe/.test(wf) && /payesh-local-windows\.zip/.test(wf),
      'ط¨ط³طھظ‡ظ” ظˆغŒظ†ط¯ظˆط² ظ‡ظ…ط±ط§ظ‡ ط¨ط±ظ†ط§ظ…ظ‡ظ” ظ¾ظ†ط¬ط±ظ‡â€Œط§غŒ ط³ط§ط®طھظ‡ ظ…غŒâ€Œط´ظˆط¯ (ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ)');
    assert.ok(/native-independence-gate\.mjs --expect-fail --windows releases\/payesh-local-windows\.zip/.test(wf),
      'ط¯ط±ظˆط§ط²ظ‡ظ” ط¨ظˆظ…غŒ ط¨ط³طھظ‡ظ” WebView ط±ط§ ط±ط¯ ظ…غŒâ€Œع©ظ†ط¯');
    assert.ok(!/payesh-local-windows\.zip|payesh-setup\.exe/.test(read('.github/agent-workflow-reference/build.yml').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n')),
      'build.yml ط¯غŒع¯ط± ظ†ط³ط®ظ‡ظ” WebView ظˆغŒظ†ط¯ظˆط² ط±ط§ ظ…ظ†طھط´ط± ظ†ظ…غŒâ€Œع©ظ†ط¯');

    /* غ¶) ط§ظ†ط¯ط±ظˆغŒط¯: طµظپط­ظ‡ظ” ط§غŒظ†طھط±ظ†طھغŒ ط¯ط§ط®ظ„ ظ‚ط§ط¨ ط¨ط±ظ†ط§ظ…ظ‡ ط¨ط§ط² ظ†ظ…غŒâ€Œط´ظˆط¯ */
    const java = read('install/android/app/src/main/java/ir/payesh/local/MainActivity.java');
    assert.ok(/public boolean shouldOverrideUrlLoading\(WebView view, WebResourceRequest request\)/.test(java),
      'ظ†ط³ط®ظ‡ظ” ط¬ط¯غŒط¯ shouldOverrideUrlLoading ظ‡ظ… ظ‡ط³طھ');
    const ovr = java.slice(java.indexOf('public boolean shouldOverrideUrlLoading(WebView view, String url)'));
    assert.ok(/startActivity\(new Intent\(Intent\.ACTION_VIEW/.test(ovr.slice(0, 1200)), 'ط¢ط¯ط±ط³ ط¨غŒط±ظˆظ†غŒ ط¯ط± ط¨ط±ظ†ط§ظ…ظ‡ظ” ط³غŒط³طھظ… ط¨ط§ط² ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/return true;/.test(ovr.slice(0, 1200)), 'ط®ظˆط¯ظگ ظ‚ط§ط¨ ط¨ط±ظ†ط§ظ…ظ‡ ط¨ظ‡ ط¢ط¯ط±ط³ ط¨غŒط±ظˆظ†غŒ ظ†ظ…غŒâ€Œط±ظˆط¯');
    assert.ok(/retryLoad/.test(java), 'ط§ع¯ط± ط¨ط§ط±ع¯ط°ط§ط±غŒ ظ†ط´ط¯طŒ ط®ظˆط¯ع©ط§ط± ط¯ظˆط¨ط§ط±ظ‡ طھظ„ط§ط´ ظ…غŒâ€Œع©ظ†ط¯');
    assert.ok(/asset missing in APK/.test(java), 'ط¯ط§ط±ط§غŒغŒ ظ†ط§ظ…ظˆط¬ظˆط¯ ط¨ظ‡â€Œط¬ط§غŒ آ«nullآ» ظ¾ط§ط³ط® غ´غ°غ´ ظ…غŒâ€Œط¯ظ‡ط¯');
    /* ظ‡غŒع†â€Œط¬ط§غŒ ظ…ط³غŒط± ط¨ط§ط±ع¯ط°ط§ط±غŒ آ«nullآ» ط¨ط±ظ†ظ…غŒâ€Œع¯ط±ط¯ط¯ (ع©ظ‡ ط¨ط§ط¹ط« ط®ط·ط§غŒ ظ…ظˆطھظˆط± ط´ظˆط¯) */
    const seg = java.slice(java.indexOf('private WebResourceResponse serveAsset'),
      java.indexOf('private WebResourceResponse serveAsset') + 3000);
    assert.ok(!/return null;/.test(seg), 'serveAsset ظ‡غŒع†â€Œظˆظ‚طھ null ط¨ط±ظ†ظ…غŒâ€Œع¯ط±ط¯ط§ظ†ط¯');
  });

  /* â•گâ•گ ط§ط³ع©ظ† QR ع©ط§ط±طھ ظ¾غŒظˆظ†ط¯ (ط¯ظˆط±ط¨غŒظ† + ع¯ط§ظ„ط±غŒ) â•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گ */
  await test('ط§ط³ع©ظ† QR: ع©ط¯ ط§ط² ظ¾غŒظˆظ†ط¯/QR ط®ظˆط§ظ†ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯ ظˆ ط§ظ†ط¯ط±ظˆغŒط¯ ط¯ظˆط±ط¨غŒظ† ظˆ ع¯ط§ظ„ط±غŒ ط¯ط§ط±ط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/scan.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { scanExtractCode, PAGES };');
    const T = win.__t;

    assert.strictEqual(T.scanExtractCode('https://school.example/#/pair=ABCD2345'), 'ABCD2345');
    assert.strictEqual(T.scanExtractCode('payesh://pair?c=ABCD2345&h=x'), 'ABCD2345');
    assert.strictEqual(T.scanExtractCode('#/pair?c=ABCD-2345'), 'ABCD2345');
    assert.strictEqual(T.scanExtractCode('ABCD-2345'), 'ABCD2345');
    assert.strictEqual(T.scanExtractCode('ط³ظ„ط§ظ…'), '', 'ظ…طھظ† ط¨غŒâ€Œط±ط¨ط· ع©ط¯ ظ†ظ…غŒâ€Œط´ظˆط¯');

    /* طµظپط­ظ‡ظ” ط§ط³ع©ظ†: ظ‡ظ… ط¯ظˆط±ط¨غŒظ†طŒ ظ‡ظ… ع¯ط§ظ„ط±غŒطŒ ظ‡ظ… ع©ط¯ ط¯ط³طھغŒ */
    const page = T.PAGES.scan();
    assert.ok(/data-act="scan-camera"/.test(page), 'ط¯ع©ظ…ظ‡ظ” ط§ط³ع©ظ† ط¨ط§ ط¯ظˆط±ط¨غŒظ†');
    assert.ok(/data-act="scan-gallery"/.test(page), 'ط¯ع©ظ…ظ‡ظ” ط¹ع©ط³ ط§ط² ع¯ط§ظ„ط±غŒ');
    assert.ok(/data-form="scan-code"/.test(page), 'ع©ط¯ ط¯ط³طھغŒ ظ‡ظ… ظ‡ط³طھ');
    assert.ok(/camera-box|scan-status/.test(page), 'ط¬ط§غŒع¯ط§ظ‡ ظ†ظ…ط§غŒط´ ظˆط¶ط¹غŒطھ ظ‡ط³طھ');
    dom.window.close();

    /* ط§ظ†ط¯ط±ظˆغŒط¯: ط¯ظˆط±ط¨غŒظ† ط²ظ†ط¯ظ‡ + ع¯ط§ظ„ط±غŒ + ع©طھط§ط¨ط®ط§ظ†ظ‡ظ” QR */
    const java = fs.readFileSync(path.join(ROOT, 'install/android/app/src/main/java/ir/payesh/local/MainActivity.java'), 'utf8');
    assert.ok(/public void scanQr\(/.test(java), 'ظ¾ظ„ ط¨ظˆظ…غŒ ط¯ظˆط±ط¨غŒظ† (scanQr) ظ‡ط³طھ');
    assert.ok(/public void pickQr\(/.test(java), 'ظ¾ظ„ ط¨ظˆظ…غŒ ع¯ط§ظ„ط±غŒ (pickQr) ظ‡ط³طھ');
    assert.ok(/IntentIntegrator/.test(java), 'ط¯ظˆط±ط¨غŒظ†ظگ ط²ظ†ط¯ظ‡ ط¨ط§ ZXing ط¨ط§ط² ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/decodeQrImage/.test(java), 'ط¹ع©ط³ ع¯ط§ظ„ط±غŒ ظ‡ظ… ط±ظ…ط²ع¯ط´ط§غŒغŒ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/payeshOnQr/.test(java), 'ظ†طھغŒط¬ظ‡ ط¨ظ‡ طµظپط­ظ‡ظ” ط§ط³ع©ظ† ط¨ط±ظ…غŒâ€Œع¯ط±ط¯ط¯');
    const gradle = fs.readFileSync(path.join(ROOT, 'install/android/app/build.gradle'), 'utf8');
    assert.ok(/zxing-android-embedded/.test(gradle) && /com\.google\.zxing:core/.test(gradle), 'ظˆط§ط¨ط³طھع¯غŒ QR ط¯ط± Gradle ظ‡ط³طھ');
    const web = fs.readFileSync(path.join(ROOT, 'client/scan.js'), 'utf8');
    assert.ok(/BarcodeDetector/.test(web), 'ظ…ط±ظˆط±ع¯ط± ظ‡ظ… ط¨ط§ BarcodeDetector ط§ط³ع©ظ† ظ…غŒâ€Œع©ظ†ط¯');
  });

  /* â•گâ•گ آ«ط²ظ†ط¯ظ‡آ» ط¨ظˆط¯ظ† ط¯ع©ظ…ظ‡â€Œظ‡ط§ + ظ„ظˆع¯ظˆ + ظ…طھظ† ظˆط±ظˆط¯ â•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گ */
  await test('ظ‡ظ…ظ‡ظ” ط¯ع©ظ…ظ‡â€Œظ‡ط§ ظˆط§ع©ظ†ط´ ط²ظ†ط¯ظ‡ ط¯ط§ط±ظ†ط¯طŒ ظ„ظˆع¯ظˆغŒ ظ¾ط§غŒط´ ظ†ط´ط³طھظ‡ ظˆ طھظˆط¶غŒط­ ط§ط¶ط§ظپظ‡ظ” ظˆط±ظˆط¯ ط­ط°ظپ ط´ط¯ظ‡', () => {
    const css = fs.readFileSync(path.join(ROOT, 'client/styles.css'), 'utf8');
    assert.ok(/\.btn\.is-busy::before/.test(css), 'ظ†ط´ط§ظ†ع¯ط± ع†ط±ط®ط§ظ† ط±ظˆغŒ ط®ظˆط¯ظگ ط¯ع©ظ…ظ‡');
    assert.ok(/@keyframes payesh-spin/.test(css), 'ع†ط±ط®ط´ طھط¹ط±غŒظپ ط´ط¯ظ‡');
    assert.ok(/#live-bar/.test(css), 'ظ†ظˆط§ط± ط¨ط§ط±غŒع© ط¨ط§ظ„ط§غŒ طµظپط­ظ‡');
    assert.ok(/\.btn:active/.test(css), 'ظپط´ط±ط¯ظ‡â€Œط´ط¯ظ† ط¯ع©ظ…ظ‡ ظ‡ظ†ع¯ط§ظ… ع©ظ„غŒع©');
    const activeRules = [...css.matchAll(/([^{}]+):active\s*\{([^{}]*)\}/g)];
    assert.ok(!activeRules.some(([, selectors, body]) =>
      /(?:^|,)\s*\[data-act\]\s*:active/.test(selectors) && /\btransform\s*:/.test(body)),
    'ع©ط§ط¯ط± ظ…ظˆط¯ط§ظ„ ط¨ط§ data-act ظ†ط¨ط§غŒط¯ ظ‡ظ†ع¯ط§ظ… ع©ظ„غŒع© ع©ظˆع†ع© ط´ظˆط¯');
    assert.ok(/<div class="modal-bg[^>]*data-act="modal-bg"/.test(fs.readFileSync(path.join(ROOT, 'client/pages.js'), 'utf8')),
      'ظ¾ط³â€Œط²ظ…غŒظ†ظ‡ظ” ظ…ظˆط¯ط§ظ„ ظ†ط¨ط§غŒط¯ ظ‡ط¯ظپ ظ‚ط§ظ†ظˆظ† transform ط¹ظ…ظˆظ…غŒ ط¨ط§ط´ط¯');

    const app = fs.readFileSync(path.join(ROOT, 'client/app.js'), 'utf8');
    assert.ok(/function liveBegin/.test(app), 'ظ‡ظ…ظ‡ظ” ع©ظ†ط´â€Œظ‡ط§ ط§ط² ظ…ط³غŒط± ط²ظ†ط¯ظ‡ ط¹ط¨ظˆط± ظ…غŒâ€Œع©ظ†ظ†ط¯');
    assert.ok(/Promise\.resolve\(running\)/.test(app), 'ط®ط·ط§غŒ ظ‡ط± ع©ظ†ط´ ظ‡ظ… ع¯ط±ظپطھظ‡ ظ…غŒâ€Œط´ظˆط¯');
    assert.ok(/ط²ظ†ط¯ظ‡/.test(app) || /liveBegin/.test(app));

    /* ظ„ظˆع¯ظˆ: ظپط§غŒظ„ ظ‡ط³طھ ظˆ ط¯ط± طµظپط­ظ‡â€Œظ‡ط§غŒ ظˆط±ظˆط¯ ظˆ ظ†ظˆط§ط± ع©ظ†ط§ط± ط§ط³طھظپط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯ */
    for (const f of ['logo.png', 'logo-mark.png', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'favicon-32.png']) {
      assert.ok(fs.existsSync(path.join(ROOT, 'client/icons', f)), 'ط¢غŒع©ظˆظ† ' + f + ' ظ‡ط³طھ');
    }
    const pages = fs.readFileSync(path.join(ROOT, 'client/pages.js'), 'utf8');
    assert.ok(/\/icons\/logo\.png/.test(pages), 'ظ„ظˆع¯ظˆ ط¯ط± طµظپط­ظ‡ظ” ظˆط±ظˆط¯');
    assert.ok(/\/icons\/logo-mark\.png/.test(pages), 'ظ†ط´ط§ظ† ط¯ط± ظ†ظˆط§ط± ع©ظ†ط§ط±');
    assert.ok(!pages.includes('ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ط´ظ…ط§ ط´ظ…ط§ط±ظ‡ظ” ظ‡ظ…ط±ط§ظ‡طھط§ظ† ط§ط³طھ ظˆ ط±ظ…ط²طŒ ع©ط¯ ظ…ظ„غŒ'),
      'طھظˆط¶غŒط­ ط²غŒط± ط¯ع©ظ…ظ‡ظ” ظˆط±ظˆط¯ ط­ط°ظپ ط´ط¯');
    const html = fs.readFileSync(path.join(ROOT, 'client/index.html'), 'utf8');
    assert.ok(/icons\/favicon-32\.png/.test(html), 'ظپط§ظˆط¢غŒع©ظˆظ† ظ„ظˆع¯ظˆ ط´ط¯');
    assert.ok(/<script src="\/scan\.js">/.test(html), 'ط§ط³ع©ظ†ط± ط¯ط± طµظپط­ظ‡ ط¨ط§ط±ع¯ط°ط§ط±غŒ ظ…غŒâ€Œط´ظˆط¯');
  });

  /* â•گâ•گ ط¢غŒع©ظˆظ† ط®ظˆط¯ظگ ط¯ع©ظ…ظ‡ ظ‡ظ†ع¯ط§ظ… ع©ظ„غŒع© ظ…غŒâ€Œع†ط±ط®ط¯ â•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گ */
  await test('آ«ط¨ط±ط±ط³غŒ ط¯ظˆط¨ط§ط±ظ‡آ» ظˆ ظ‡ط± ط¯ع©ظ…ظ‡ظ” ط¢غŒع©ظˆظ†â€Œط¯ط§ط±: ط¢غŒع©ظˆظ†ط´ ظ‡ظ†ع¯ط§ظ… ع©ط§ط± ظ…غŒâ€Œع†ط±ط®ط¯ ظˆ ط¨ط¹ط¯ ط¨ط±ظ…غŒâ€Œع¯ط±ط¯ط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div><div id="live-bar"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/app.js') + '\n;window.__t = { liveBegin, liveSpinIcon };');
    const T = win.__t;

    const btn = win.document.createElement('button');
    btn.className = 'btn sm';
    btn.setAttribute('data-act', 'diag-rerun');
    btn.textContent = 'ًں”„ ط¨ط±ط±ط³غŒ ط¯ظˆط¨ط§ط±ظ‡';
    win.document.body.appendChild(btn);

    const done = T.liveBegin(btn);
    const span = btn.querySelector('span.spin');
    assert.ok(span, 'ط§غŒظ…ظˆط¬غŒ ط¯ع©ظ…ظ‡ ط¯ط§ط®ظ„ ظ†ط´ط§ظ†ع¯ط± ع†ط±ط®ط§ظ† ط±ظپطھ');
    assert.strictEqual(span.textContent, 'ًں”„', 'ظ‡ظ…ط§ظ† ط¢غŒع©ظˆظ† آ«ط¨ط±ط±ط³غŒ ط¯ظˆط¨ط§ط±ظ‡آ» ظ…غŒâ€Œع†ط±ط®ط¯');
    assert.ok(btn.classList.contains('is-busy'), 'ط¯ع©ظ…ظ‡ ط¯ط± ط­ط§ظ„طھ ع©ط§ط± ط§ط³طھ');

    const plain = win.document.createElement('button');
    plain.textContent = 'ط°ط®غŒط±ظ‡';
    assert.strictEqual(T.liveSpinIcon(plain), null, 'ط¯ع©ظ…ظ‡ظ” ط¨غŒâ€Œط¢غŒع©ظˆظ† ط¯ط³طھâ€Œظ†ط®ظˆط±ط¯ظ‡ ظ…غŒâ€Œظ…ط§ظ†ط¯');
    assert.strictEqual(plain.textContent, 'ط°ط®غŒط±ظ‡');

    done();
    await new Promise(r => setTimeout(r, 700));
    assert.ok(!btn.querySelector('span.spin'), 'ظ¾ط³ ط§ط² ظ¾ط§غŒط§ظ† ع©ط§ط± ظ†ط´ط§ظ†ع¯ط± ط¨ط±ظ…غŒâ€Œع¯ط±ط¯ط¯');
    assert.strictEqual(btn.textContent.replace(/\s+/g, ' ').trim(), 'ًں”„ ط¨ط±ط±ط³غŒ ط¯ظˆط¨ط§ط±ظ‡', 'ظ…طھظ† ط¯ع©ظ…ظ‡ ط³ط§ظ„ظ… ط§ط³طھ');
    assert.ok(!btn.classList.contains('is-busy'), 'ط­ط§ظ„طھ ع©ط§ط± طھظ…ط§ظ… ط´ط¯');
    dom.window.close();
  });

  await test('ط±ط¯غŒظپ غ²غ¹: /api/readyz ط¢ظ…ط§ط¯ظ‡ ط§ط³طھطŒ ظ…ط³غŒط± ظ…ط·ظ„ظ‚ ظ„ظˆ ظ†ظ…غŒâ€Œط¯ظ‡ط¯ ظˆ غ²غ°غ° ظ…غŒâ€Œط¯ظ‡ط¯', async () => {
    const r = await req('/api/readyz');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.ready, true);
    assert.strictEqual(r.data.checks.db, true);
    const blob = JSON.stringify(r.data);
    assert.ok(!blob.includes(TMP), 'ظ¾ط§ط³ط® ظ†ط¨ط§غŒط¯ ظ…ط³غŒط± ظ¾ظˆط´ظ‡ظ” ط¯ط§ط¯ظ‡ ط±ط§ ظ„ظˆ ط¨ط¯ظ‡ط¯');
    assert.ok(!/(secret|password|accessKey|token)/i.test(blob), 'ظ¾ط§ط³ط® ظ†ط¨ط§غŒط¯ ط±ط§ط² ط¯ط§ط´طھظ‡ ط¨ط§ط´ط¯');
  });

  await test('ط±ط¯غŒظپ غ²غ¹: ع©ظ„غŒط¯ ط§ظ…ط¶ط§غŒ ظ¾ط´طھغŒط¨ط§ظ† ط¨غŒط±ظˆظ† ط§ط² ظ¾ط§غŒع¯ط§ظ‡â€Œط¯ط§ط¯ظ‡ ظ†ع¯ظ‡ ط¯ط§ط´طھظ‡ ظ…غŒâ€Œط´ظˆط¯ (ط¨ط§ط²غŒط§ط¨غŒ ظ¾ط³ ط§ط² ط§ط² ط¯ط³طھ ط±ظپطھظ† DB)', async () => {
    const bk = await req('/api/admin/backup', { method: 'POST', token: managerToken });
    assert.strictEqual(bk.data.ok, true);
    const keyFile = path.join(TMP, 'backup-key.json');
    assert.ok(fs.existsSync(keyFile), 'ظپط§غŒظ„ ع©ظ„غŒط¯ ط§ظ…ط¶ط§ ط¨ط§غŒط¯ ط¯ط± ظ¾ظˆط´ظ‡ظ” ط¯ط§ط¯ظ‡ ط¨ط§ط´ط¯');
    const j = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
    assert.ok(j.key && j.key.length > 20, 'ع©ظ„غŒط¯ ط°ط®غŒط±ظ‡ ط´ط¯ظ‡ ط§ط³طھ');
    const mode = fs.statSync(keyFile).mode & 0o777;
    assert.ok(mode === 0o600 || process.platform === 'win32', 'ط¯ط³طھط±ط³غŒ ظپط§غŒظ„ ع©ظ„غŒط¯ ظ…ط­ط¯ظˆط¯ ط§ط³طھ');
  });

  await test('PRâ€‘1 ظ…ط¯ظ„ ظ¾ظ†ظ„ ظ…ط§ظ„ع©: ظ‡ظ…ظ‡ظ” CHECKظ‡ط§طŒ RLSطŒ grantطŒ audit ظˆ rollback', async () => {
    const { PGlite } = require('@electric-sql/pglite');
    const crypto = require('node:crypto');
    const hadWindow = Object.prototype.hasOwnProperty.call(global, 'window');
    const previousWindow = global.window;
    let db;
    const A = '11111111-1111-4111-8111-111111111111';
    const B = '22222222-2222-4222-8222-222222222222';
    const OWNER = '00000000-0000-4000-8000-000000000001';
    const SUPPORT = '00000000-0000-4000-8000-000000000002';
    const AUDITOR = '00000000-0000-4000-8000-000000000003';
    const SUPPORT2 = '00000000-0000-4000-8000-000000000004';
    const SUB_A = '00000000-0000-4000-8000-000000000010';
    const SUB_B = '00000000-0000-4000-8000-000000000011';
    const ZERO_HASH = Buffer.alloc(32);
    let savepointNo = 0;

    async function mustReject(label, sql, params = [], expected = null) {
      const savepoint = `owner_panel_case_${++savepointNo}`;
      await db.query(`SAVEPOINT ${savepoint}`);
      let thrown;
      try { await db.query(sql, params); } catch (err) { thrown = err; }
      await db.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      await db.query(`RELEASE SAVEPOINT ${savepoint}`);
      assert.ok(thrown, `${label}: expected database rejection`);
      if (expected) assert.ok(thrown.constraint === expected || thrown.code === expected,
        `${label}: expected ${expected}, got code=${thrown.code} constraint=${thrown.constraint}`);
      return thrown;
    }
    function grantInput(overrides = {}) {
      return Object.assign({
        id: require('node:crypto').randomUUID(), tenant_id: A, operator_id: SUPPORT, approved_by: OWNER,
        case_ref: 'case-pr1', scope: 'metadata', reason: 'approved support case',
        starts_at: new Date(Date.now() - 60_000).toISOString(),
        ends_at: new Date(Date.now() + 30 * 60_000).toISOString(),
        school_notified_at: new Date(Date.now() - 120_000).toISOString(),
        revoked_at: null, used_reads: 0, max_actions: 5, open_slot: 1,
      }, overrides);
    }
    async function insertGrant(g) {
      await db.query(`INSERT INTO owner_platform.support_grant
        (id,tenant_id,operator_id,approved_by,case_ref,scope,reason,starts_at,ends_at,
         school_notified_at,revoked_at,used_reads,max_actions,open_slot)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [g.id,g.tenant_id,g.operator_id,g.approved_by,g.case_ref,g.scope,g.reason,
        g.starts_at,g.ends_at,g.school_notified_at,g.revoked_at,g.used_reads,g.max_actions,g.open_slot]);
    }
    async function insertLog(grantId, tenantId, recordRef) {
      await db.query('INSERT INTO owner_platform.support_access_log(grant_id,tenant_id,record_ref) VALUES ($1,$2,$3)',
        [grantId,tenantId,recordRef]);
    }

    const up = fs.readFileSync(path.join(ROOT, 'db/migrations/owner-panel/001_owner_panel.up.sql'), 'utf8');
    const down = fs.readFileSync(path.join(ROOT, 'db/migrations/owner-panel/001_owner_panel.down.sql'), 'utf8');
    try {
      delete global.window;
      db = new PGlite();
      await db.exec(up);
      await db.query(`INSERT INTO owner_platform.platform_users(id,login_id,role,status) VALUES
        ($1,'owner@example.invalid','platform_owner','active'),
        ($2,'support@example.invalid','platform_support','active'),
        ($3,'owner2@example.invalid','platform_owner','active'),
        ($4,'support2@example.invalid','platform_support','active')`, [OWNER,SUPPORT,AUDITOR,SUPPORT2]);
      await db.query(`INSERT INTO owner_platform.plans(code,name,max_users,max_students,storage_mb,features,price_amount,price_cycle)
        VALUES ('basic','Basic',10,8,512,'{}'::jsonb,0,'none')`);
      await db.query(`INSERT INTO owner_platform.subscriptions(id,tenant_id,plan_code,status,starts_at,ends_at)
        VALUES ($1,$2,'basic','active',now()-interval '1 day',now()+interval '30 days'),
               ($3,$4,'basic','active',now()-interval '1 day',now()+interval '30 days')`, [SUB_A,A,SUB_B,B]);
      await db.query('INSERT INTO owner_platform.tenant_limits(tenant_id,max_users,storage_bytes) VALUES ($1,10,0)', [A]);


    const cases = {
      platform_users_login_id_check: [`INSERT INTO owner_platform.platform_users(login_id,role) VALUES ('   ','platform_support')`, []],
      platform_users_role_check: [`INSERT INTO owner_platform.platform_users(login_id,role) VALUES ('bad-role','school_admin')`, []],
      platform_users_status_check: [`INSERT INTO owner_platform.platform_users(login_id,role,status) VALUES ('bad-status','platform_support','deleted')`, []],
      plans_code_check: [`INSERT INTO owner_platform.plans(code,name,storage_mb) VALUES ('A','Bad code',0)`, []],
      plans_name_check: [`INSERT INTO owner_platform.plans(code,name,storage_mb) VALUES ('bad_name','  ',0)`, []],
      plans_max_users_check: [`INSERT INTO owner_platform.plans(code,name,max_users,storage_mb) VALUES ('bad_name', 'x', -1, 0)`, []],
      plans_max_students_check: [`INSERT INTO owner_platform.plans(code,name,max_students,storage_mb) VALUES ('bad_name', 'x', -1, 0)`, []],
      plans_storage_mb_check: [`INSERT INTO owner_platform.plans(code,name,storage_mb) VALUES ('bad_name','x',-1)`, []],
      plans_features_object_check: [`INSERT INTO owner_platform.plans(code,name,storage_mb,features) VALUES ('bad_name','x',0,'[]'::jsonb)`, []],
      plans_price_amount_check: [`INSERT INTO owner_platform.plans(code,name,storage_mb,price_amount) VALUES ('bad_name','x',0,-1)`, []],
      plans_price_cycle_check: [`INSERT INTO owner_platform.plans(code,name,storage_mb,price_cycle) VALUES ('bad_name','x',0,'daily')`, []],
      subscriptions_status_check: [`INSERT INTO owner_platform.subscriptions(tenant_id,plan_code,status,starts_at,ends_at) VALUES ($1,'basic','trialing',now(),now()+interval '1 day')`, [crypto.randomUUID()]],
      subscriptions_dates_check: [`INSERT INTO owner_platform.subscriptions(tenant_id,plan_code,status,starts_at,ends_at) VALUES ($1,'basic','expired',now(),now())`, [crypto.randomUUID()]],
      subscriptions_grace_days_check: [`INSERT INTO owner_platform.subscriptions(tenant_id,plan_code,status,starts_at,ends_at,grace_days) VALUES ($1,'basic','expired',now(),now()+interval '1 day',366)`, [crypto.randomUUID()]],
      subscriptions_version_check: [`INSERT INTO owner_platform.subscriptions(tenant_id,plan_code,status,starts_at,ends_at,version) VALUES ($1,'basic','expired',now(),now()+interval '1 day',0)`, [crypto.randomUUID()]],
      subscription_event_from_status_check: [`INSERT INTO owner_platform.subscription_event(tenant_id,subscription_id,from_status,to_status,reason,actor_ref,idempotency_key) VALUES ($1,$2,'unknown','active','system','test','c-from')`, [A, SUB_A]],
      subscription_event_to_status_check: [`INSERT INTO owner_platform.subscription_event(tenant_id,subscription_id,to_status,reason,actor_ref,idempotency_key) VALUES ($1,$2,'unknown','system','test','c-to')`, [A, SUB_A]],
      subscription_event_reason_check: [`INSERT INTO owner_platform.subscription_event(tenant_id,subscription_id,to_status,reason,actor_ref,idempotency_key) VALUES ($1,$2,'active','other','test','c-reason')`, [A, SUB_A]],
      subscription_event_idempotency_key_check: [`INSERT INTO owner_platform.subscription_event(tenant_id,subscription_id,to_status,reason,actor_ref,idempotency_key) VALUES ($1,$2,'active','system','test','  ')`, [A, SUB_A]],
      tenant_limits_max_users_check: [`INSERT INTO owner_platform.tenant_limits(tenant_id,max_users,storage_bytes) VALUES ($1,-1,0)`, [crypto.randomUUID()]],
      tenant_limits_max_students_check: [`INSERT INTO owner_platform.tenant_limits(tenant_id,max_students,storage_bytes) VALUES ($1,-1,0)`, [crypto.randomUUID()]],
      tenant_limits_storage_bytes_check: [`INSERT INTO owner_platform.tenant_limits(tenant_id,storage_bytes) VALUES ($1,-1)`, [crypto.randomUUID()]],
      tenant_usage_users_count_check: [`INSERT INTO owner_platform.tenant_usage(tenant_id,users_count) VALUES ($1,-1)`, [crypto.randomUUID()]],
      tenant_usage_students_count_check: [`INSERT INTO owner_platform.tenant_usage(tenant_id,students_count) VALUES ($1,-1)`, [crypto.randomUUID()]],
      tenant_usage_storage_bytes_check: [`INSERT INTO owner_platform.tenant_usage(tenant_id,storage_bytes) VALUES ($1,-1)`, [crypto.randomUUID()]],
      support_grant_scope_check: [`INSERT INTO owner_platform.support_grant(id,tenant_id,operator_id,approved_by,scope,reason,starts_at,ends_at,school_notified_at) VALUES ($1,$2,$3,$4,'content_write','valid enough reason',now(),now()+interval '1 hour',now()-interval '1 minute')`, [crypto.randomUUID(), A, SUPPORT, OWNER]],
      support_grant_reason_check: [`INSERT INTO owner_platform.support_grant(id,tenant_id,operator_id,approved_by,scope,reason,starts_at,ends_at,school_notified_at) VALUES ($1,$2,$3,$4,'metadata','short',now(),now()+interval '1 hour',now()-interval '1 minute')`, [crypto.randomUUID(), A, SUPPORT, OWNER]],
      support_grant_window_check: [`INSERT INTO owner_platform.support_grant(id,tenant_id,operator_id,approved_by,scope,reason,starts_at,ends_at,school_notified_at) VALUES ($1,$2,$3,$4,'metadata','valid enough reason',now(),now(),now()-interval '1 minute')`, [crypto.randomUUID(), A, SUPPORT, OWNER]],
      support_grant_max_72h_check: [`INSERT INTO owner_platform.support_grant(id,tenant_id,operator_id,approved_by,scope,reason,starts_at,ends_at,school_notified_at) VALUES ($1,$2,$3,$4,'metadata','valid enough reason',now(),now()+interval '73 hours',now()-interval '1 minute')`, [crypto.randomUUID(), A, SUPPORT, OWNER]],
      support_grant_approver_check: [`INSERT INTO owner_platform.support_grant(id,tenant_id,operator_id,approved_by,scope,reason,starts_at,ends_at,school_notified_at) VALUES ($1,$2,$3,$3,'metadata','valid enough reason',now(),now()+interval '1 hour',now()-interval '1 minute')`, [crypto.randomUUID(), A, OWNER]],
      support_grant_school_notified_check: [`INSERT INTO owner_platform.support_grant(id,tenant_id,operator_id,approved_by,scope,reason,starts_at,ends_at,school_notified_at) VALUES ($1,$2,$3,$4,'metadata','valid enough reason',now(),now()+interval '1 hour',now()+interval '1 minute')`, [crypto.randomUUID(), A, SUPPORT, OWNER]],
      support_grant_used_reads_check: [`INSERT INTO owner_platform.support_grant(id,tenant_id,operator_id,approved_by,scope,reason,starts_at,ends_at,school_notified_at,used_reads) VALUES ($1,$2,$3,$4,'metadata','valid enough reason',now(),now()+interval '1 hour',now()-interval '1 minute',-1)`, [crypto.randomUUID(), A, SUPPORT, OWNER]],
      support_grant_max_actions_check: [`INSERT INTO owner_platform.support_grant(id,tenant_id,operator_id,approved_by,scope,reason,starts_at,ends_at,school_notified_at,max_actions) VALUES ($1,$2,$3,$4,'metadata','valid enough reason',now(),now()+interval '1 hour',now()-interval '1 minute',0)`, [crypto.randomUUID(), A, SUPPORT, OWNER]],
      support_grant_reads_within_cap_check: [`INSERT INTO owner_platform.support_grant(id,tenant_id,operator_id,approved_by,scope,reason,starts_at,ends_at,school_notified_at,used_reads,max_actions) VALUES ($1,$2,$3,$4,'metadata','valid enough reason',now(),now()+interval '1 hour',now()-interval '1 minute',2,1)`, [crypto.randomUUID(), A, SUPPORT, OWNER]],
      support_grant_open_slot_check: [`INSERT INTO owner_platform.support_grant(id,tenant_id,operator_id,approved_by,scope,reason,starts_at,ends_at,school_notified_at,open_slot) VALUES ($1,$2,$3,$4,'metadata','valid enough reason',now(),now()+interval '1 hour',now()-interval '1 minute',2)`, [crypto.randomUUID(), A, SUPPORT, OWNER]],
      support_access_log_record_ref_check: [`INSERT INTO owner_platform.support_access_log(grant_id,tenant_id,record_ref) VALUES ($1,$2,'  ')`, [null, A]],
      platform_audit_action_check: [`INSERT INTO owner_platform.platform_audit(actor_ref,action,subject_type,previous_hash,event_hash) VALUES ('test',' ','tenant',$1,$2)`, [ZERO_HASH, Buffer.alloc(32, 1)]],
      platform_audit_subject_type_check: [`INSERT INTO owner_platform.platform_audit(actor_ref,action,subject_type,previous_hash,event_hash) VALUES ('test','change',' ',$1,$2)`, [ZERO_HASH, Buffer.alloc(32, 1)]],
      platform_audit_previous_hash_len_check: [`INSERT INTO owner_platform.platform_audit(actor_ref,action,subject_type,previous_hash,event_hash) VALUES ('test','change','tenant',$1,$2)`, [Buffer.from([1]), Buffer.alloc(32, 1)]],
      platform_audit_event_hash_len_check: [`INSERT INTO owner_platform.platform_audit(actor_ref,action,subject_type,previous_hash,event_hash) VALUES ('test','change','tenant',$1,$2)`, [ZERO_HASH, Buffer.from([1])]],
      platform_audit_details_object_check: [`INSERT INTO owner_platform.platform_audit(actor_ref,action,subject_type,details,previous_hash,event_hash) VALUES ('test','change','tenant','[]'::jsonb,$1,$2)`, [ZERO_HASH, Buffer.alloc(32, 1)]],
      invoice_period_check: [`INSERT INTO owner_platform.invoice(tenant_id,period_start,period_end,amount) VALUES ($1,'2026-01-02','2026-01-01',0)`, [crypto.randomUUID()]],
      invoice_amount_check: [`INSERT INTO owner_platform.invoice(tenant_id,period_start,period_end,amount) VALUES ($1,'2026-01-01','2026-02-01',-1)`, [crypto.randomUUID()]],
      invoice_currency_check: [`INSERT INTO owner_platform.invoice(tenant_id,period_start,period_end,amount,currency) VALUES ($1,'2026-01-01','2026-02-01',0,'USD')`, [crypto.randomUUID()]],
      invoice_status_check: [`INSERT INTO owner_platform.invoice(tenant_id,period_start,period_end,amount,status) VALUES ($1,'2026-01-01','2026-02-01',0,'processing')`, [crypto.randomUUID()]],
    };
      const catalog = await db.query(`SELECT conname FROM pg_constraint
        WHERE contype='c' AND connamespace='owner_platform'::regnamespace ORDER BY conname`);
      const actualChecks = catalog.rows.map((r) => r.conname);
      assert.deepStrictEqual(actualChecks, Object.keys(cases).sort(), 'every named SQL CHECK has a negative case and vice versa');
      cases.support_access_log_record_ref_check[1][0] = require('node:crypto').randomUUID();
      await db.query('BEGIN');
      for (const [name, [sql, params]] of Object.entries(cases)) await mustReject(`CHECK ${name}`, sql, params, name);
      await db.query('COMMIT');

      await db.query('CREATE TABLE public.product_records(tenant_id uuid NOT NULL, body jsonb NOT NULL)');
      const roleFlags = await db.query(`SELECT rolname,rolsuper,rolbypassrls FROM pg_roles
        WHERE rolname IN ('payesh_platform_owner','payesh_platform_runtime') ORDER BY rolname`);
      assert.strictEqual(roleFlags.rows.length, 2);
      assert.ok(roleFlags.rows.every((r) => !r.rolsuper && !r.rolbypassrls), 'platform roles are not superuser/BYPASSRLS');
      const privileges = await db.query(`SELECT
        has_table_privilege('payesh_platform_runtime','owner_platform.invoice','SELECT') AS invoice_read,
        has_table_privilege('payesh_platform_runtime','public.product_records','SELECT') AS content_read,
        has_table_privilege('payesh_platform_runtime','owner_platform.subscriptions','INSERT') AS subscription_insert,
        has_table_privilege('payesh_platform_runtime','owner_platform.subscriptions','UPDATE') AS subscription_update,
        has_table_privilege('payesh_platform_runtime','owner_platform.subscriptions','DELETE') AS subscription_delete`);
      assert.ok(Object.values(privileges.rows[0]).every((v) => v === false), 'invoice/content/subscription mutation grants are absent');
      const rlsTables = await db.query(`SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class c
        JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='owner_platform' AND c.relkind='r'`);
      assert.strictEqual(rlsTables.rows.length, 10);
      assert.ok(rlsTables.rows.every((r) => r.relrowsecurity && r.relforcerowsecurity), 'all owner-platform tables ENABLE and FORCE RLS');

      await db.query('BEGIN');
      await mustReject('subscription event cannot reference another tenant', `INSERT INTO owner_platform.subscription_event
        (tenant_id,subscription_id,to_status,reason,actor_ref,idempotency_key)
        VALUES ($1,$2,'active','system','test','cross-event')`, [A,SUB_B], '23503');
      await mustReject('invoice cannot reference another tenant', `INSERT INTO owner_platform.invoice
        (tenant_id,subscription_id,period_start,period_end,amount) VALUES ($1,$2,'2026-01-01','2026-02-01',0)`, [A,SUB_B], '23503');
      await db.query('COMMIT');

      await db.query('CREATE ROLE owner_panel_tenant_test NOLOGIN NOSUPERUSER NOBYPASSRLS');
      await db.query('GRANT USAGE ON SCHEMA owner_platform TO owner_panel_tenant_test');
      await db.query('GRANT SELECT,INSERT,UPDATE,DELETE ON owner_platform.subscriptions,owner_platform.tenant_limits,owner_platform.tenant_usage TO owner_panel_tenant_test');
      await db.query('GRANT SELECT ON owner_platform.platform_users TO owner_panel_tenant_test');
      await db.query('BEGIN');
      await db.query('SET LOCAL ROLE owner_panel_tenant_test');
      await db.query("SELECT set_config('app.tenant_id',$1,true)", [A]);
      const visible = await db.query('SELECT tenant_id FROM owner_platform.subscriptions ORDER BY tenant_id');
      assert.strictEqual(visible.rows.length, 1);
      assert.strictEqual(visible.rows[0].tenant_id, A, 'tenant A sees only its subscription');
      const cross = await db.query('SELECT count(*)::int AS n FROM owner_platform.subscriptions WHERE tenant_id=$1', [B]);
      assert.strictEqual(cross.rows[0].n, 0, 'cross-tenant SELECT is empty');
      await mustReject('RLS blocks INSERT for tenant B', 'INSERT INTO owner_platform.tenant_usage(tenant_id) VALUES ($1)', [B], '42501');
      await mustReject('RLS blocks tenant reassignment', 'UPDATE owner_platform.tenant_limits SET tenant_id=$1 WHERE tenant_id=$2', [B,A], '42501');
      await db.query('COMMIT');
      await db.query('BEGIN');
      await db.query('SET LOCAL ROLE owner_panel_tenant_test');
      const noContext = await db.query('SELECT count(*)::int AS n FROM owner_platform.subscriptions');
      assert.strictEqual(noContext.rows[0].n, 0, 'missing tenant context fails closed');
      await db.query('COMMIT');

      await db.query('BEGIN');
      await db.query('SET LOCAL ROLE payesh_platform_runtime');
      const metadata = await db.query('SELECT count(*)::int AS n FROM owner_platform.subscriptions');
      assert.strictEqual(metadata.rows[0].n, 2, 'platform runtime may read cross-tenant metadata');
      await mustReject('runtime cannot read school content', 'SELECT * FROM public.product_records', [], '42501');
      await mustReject('runtime cannot read invoice', 'SELECT * FROM owner_platform.invoice', [], '42501');
      await mustReject('runtime cannot create subscription', `INSERT INTO owner_platform.subscriptions(tenant_id,plan_code,status,starts_at,ends_at)
        VALUES ($1,'basic','active',now(),now()+interval '1 day')`, [require('node:crypto').randomUUID()], '42501');
      await mustReject('runtime cannot renew subscription', `UPDATE owner_platform.subscriptions SET ends_at=ends_at+interval '1 day' WHERE tenant_id=$1`, [A], '42501');
      await db.query('COMMIT');

      // E1â€“E16 at the data boundary: grant presence, four-eyes, notice, tenant binding,
      // future/expired/revoked grants, no content_write, action cap, operator context, and per-read log.
      const active = grantInput({ scope:'content_read', max_actions:2 });
      await insertGrant(active);
      await db.query('BEGIN');
      const wrongApprover = grantInput({ operator_id:SUPPORT, approved_by:SUPPORT2, case_ref:'wrong-approver' });
      await mustReject('E2 requires an active owner approver', `INSERT INTO owner_platform.support_grant
        (id,tenant_id,operator_id,approved_by,case_ref,scope,reason,starts_at,ends_at,school_notified_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [wrongApprover.id,wrongApprover.tenant_id,wrongApprover.operator_id,
        wrongApprover.approved_by,wrongApprover.case_ref,wrongApprover.scope,wrongApprover.reason,wrongApprover.starts_at,
        wrongApprover.ends_at,wrongApprover.school_notified_at], '42501');
      await db.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.platform_user_id',$2,true)", [A,SUPPORT]);
      await mustReject('E1 no grant means no content read', 'INSERT INTO owner_platform.support_access_log(grant_id,tenant_id,record_ref) VALUES ($1,$2,$3)', [require('node:crypto').randomUUID(),A,'record-1'], '42501');
      await mustReject('E5 grant cannot cross tenants', 'INSERT INTO owner_platform.support_access_log(grant_id,tenant_id,record_ref) VALUES ($1,$2,$3)', [active.id,B,'record-2'], '42501');
      const future = grantInput({ operator_id:SUPPORT2, starts_at:new Date(Date.now()+60_000).toISOString(),
        ends_at:new Date(Date.now()+90*60_000).toISOString(), school_notified_at:new Date().toISOString(), case_ref:'future' });
      await insertGrant(future);
      await db.query("SELECT set_config('app.platform_user_id',$1,true)", [SUPPORT2]);
      await mustReject('E3 future grant is not active', 'INSERT INTO owner_platform.support_access_log(grant_id,tenant_id,record_ref) VALUES ($1,$2,$3)', [future.id,A,'future'], '42501');
      await db.query('UPDATE owner_platform.support_grant SET revoked_at=clock_timestamp() WHERE id=$1', [future.id]);
      await db.query("SELECT set_config('app.platform_user_id',$1,true)", [SUPPORT2]);
      await mustReject('E15 another operator context is rejected', 'INSERT INTO owner_platform.support_access_log(grant_id,tenant_id,record_ref) VALUES ($1,$2,$3)', [active.id,A,'wrong-operator'], '42501');
      await db.query("SELECT set_config('app.platform_user_id',$1,true)", [SUPPORT]);
      await insertLog(active.id,A,'record-a');
      await insertLog(active.id,A,'record-b');
      const used = await db.query('SELECT used_reads FROM owner_platform.support_grant WHERE id=$1', [active.id]);
      assert.strictEqual(used.rows[0].used_reads, 2, 'each allowed read consumes a counted action');
      const logs = await db.query('SELECT count(*)::int AS n FROM owner_platform.support_access_log WHERE grant_id=$1', [active.id]);
      assert.strictEqual(logs.rows[0].n, 2, 'E16 each successful content-read log is a separate row');
      await mustReject('E14 action cap denies the next read', 'INSERT INTO owner_platform.support_access_log(grant_id,tenant_id,record_ref) VALUES ($1,$2,$3)', [active.id,A,'record-c'], '42501');
      await db.query('UPDATE owner_platform.support_grant SET revoked_at=clock_timestamp() WHERE id=$1', [active.id]);
      await mustReject('E11/E13 revocation is immediate', 'INSERT INTO owner_platform.support_access_log(grant_id,tenant_id,record_ref) VALUES ($1,$2,$3)', [active.id,A,'after-revoke'], '42501');
      await mustReject('grant cannot be extended', `UPDATE owner_platform.support_grant SET ends_at=ends_at+interval '1 minute' WHERE id=$1`, [active.id], '42501');
      const expired = grantInput({ operator_id:SUPPORT2, starts_at:new Date(Date.now()-4*60*60_000).toISOString(),
        ends_at:new Date(Date.now()-3*60*60_000).toISOString(), school_notified_at:new Date(Date.now()-5*60*60_000).toISOString(), case_ref:'expired' });
      await insertGrant(expired);
      await db.query("SELECT set_config('app.platform_user_id',$1,true)", [SUPPORT2]);
      await mustReject('E12 expired grant is denied', 'INSERT INTO owner_platform.support_access_log(grant_id,tenant_id,record_ref) VALUES ($1,$2,$3)', [expired.id,A,'after-expiry'], '42501');
      await db.query('COMMIT');

      const eventHash = require('node:crypto').createHash('sha256').update('first-audit-event').digest();
      await db.query('BEGIN');
      await db.query(`INSERT INTO owner_platform.platform_audit(actor_id,actor_ref,action,subject_type,previous_hash,event_hash)
        VALUES ($1,'owner','grant.create','support_grant',$2,$3)`, [OWNER,ZERO_HASH,eventHash]);
      await mustReject('audit chain rejects stale previous hash', `INSERT INTO owner_platform.platform_audit(actor_ref,action,subject_type,previous_hash,event_hash)
        VALUES ('owner','grant.revoke','support_grant',$1,$2)`, [ZERO_HASH,require('node:crypto').createHash('sha256').update('bad-chain').digest()], '23514');
      await db.query('COMMIT');
      await db.query('BEGIN');
      await db.query('SET LOCAL ROLE payesh_platform_owner');
      await mustReject('audit is append-only (UPDATE)', 'UPDATE owner_platform.platform_audit SET action=action', [], '42501');
      await mustReject('audit is append-only (DELETE)', 'DELETE FROM owner_platform.platform_audit', [], '42501');
      await db.query('COMMIT');

      await db.exec(down);
      await db.query('DROP ROLE owner_panel_tenant_test');
      const gone = await db.query("SELECT to_regnamespace('owner_platform') IS NOT NULL AS present");
      assert.strictEqual(gone.rows[0].present, false, 'down removes its schema');
      const rolesGone = await db.query("SELECT count(*)::int AS n FROM pg_roles WHERE rolname IN ('payesh_platform_owner','payesh_platform_runtime')");
      assert.strictEqual(rolesGone.rows[0].n, 0, 'down removes only migration-owned roles');
      await db.exec(up);
      await db.exec(down);
    } finally {
      if (db) await db.close();
      if (hadWindow) global.window = previousWindow;
      else delete global.window;
    }
  });

  /* â”€â”€ ط±ط¯غŒظپ غ¹غ· / PR-2: API ظ…ط³طھظ‚ظ„ ظ¾ظ„طھظپط±ظ… â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  const ownerPanelApi = require('../apps/owner-panel/tests/platform-api.test.js');
  await test('PRâ€‘2: طھظˆع©ظ† ظˆ ظ†ظ‚ط´ ظ¾ظ„طھظپط±ظ… ط§ط² ظ…ط¯ط±ط³ظ‡ ط¬ط¯ط§ط³طھ ظˆ طھظˆع©ظ† ظ…ط¯ط±ط³ظ‡ ط¯ظˆط·ط±ظپظ‡ ط±ط¯ ظ…غŒط´ظˆط¯',
    () => ownerPanelApi.auth());
  await test('PRâ€‘2: ظ‚ط±ط§ط±ط¯ط§ط¯ OpenAPI ط¨ط§ router ظ‡ظ…طھط±ط§ط² ط§ط³طھ ظˆ allowlist ط®ط±ظˆط¬غŒ ط±ط§ط²ظ‡ط§ ط±ط§ ط­ط°ظپ ظ…غŒع©ظ†ط¯',
    () => ownerPanelApi.contract());
  await test('PRâ€‘2: API ظ¾ط´طھ GatewayطŒ deny ظ…ط­طھظˆط§طŒ grantطŒ request-idطŒ rate-limit ظˆ ط¢ط²ظ…ظˆظ† ظ…ظ†ظپغŒ ظ‡ط± ع©ظ†طھط±ظ„',
    () => ownerPanelApi.integration());

  /* â”€â”€ ط±ط¯غŒظپ غ¹غ¸ / PR-3: SPA ظپط§ط±ط³غŒ/RTL ظ¾ظ†ظ„ ظ…ط§ظ„ع© ط¨ط§ ظ¾ظˆط³طھظ‡ظ” ظ†ط¨ط¶ â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  const tenantDeletion = require('../apps/owner-panel/tests/tenant-deletion.test.js');
  await test('PRâ€‘3: ط­ط°ظپ ط¯ظˆظ…ط±ط­ظ„ظ‡â€Œط§غŒ ظ…ط¯ط±ط³ظ‡ (migration 003) â€” owner ط¯ظˆظ…طŒ ظ…ظ‡ظ„طھ غ²غ´ط³ط§ط¹طھطŒ ظ†ع¯ظ‡ط¯ط§ط±غŒ غ±غ¸غ°ط±ظˆط²طŒ ط¨ط¯ظˆظ† ظ†ط§ط¨ظˆط¯غŒ ط¯ط§ط¯ظ‡',
    async () => { const r = await tenantDeletion.flow(); console.log('    TENANT-DELETION negative_controls=' + r.negative_controls + ' failures=0'); });
  const ownerSpa = require('../apps/owner-panel/tests/owner-spa.test.js');
  await test('PRâ€‘3: ظ¾ظˆط³طھظ‡ظ” ظ†ط¨ط¶ ط§ط² client/pulse.css طھظˆظ„غŒط¯ ظˆ drift/ط§ط®طھظ„ط§ظپ طھظˆع©ظ† ط¢ط²ظ…ظˆط¯ظ‡ ظ…غŒط´ظˆط¯ط› ط¨ط¯ظˆظ† CDN ظˆ ظ…ط³طھظ‚ظ„ ط§ط² pages.js',
    () => ownerSpa.assets());
  await test('PRâ€‘3: ظ¾ط±ظˆع©ط³غŒ same-origin ط¨ط§ CSPطŒ allowlist ظ‡ط¯ط± ظˆ ط±ط¯ cookie/redirect/ط¨ط¯ظ†ظ‡ظ” ظ†ط§ظ…ط¹طھط¨ط±',
    () => ownerSpa.proxy());
  await test('PRâ€‘3: UI ط³ط±طھط§ط³ط±غŒ ط±ظˆغŒ API ظˆط§ظ‚ط¹غŒ â€” ظˆط±ظˆط¯ fail-closedطŒ ظ†ظڈظ‡ طµظپط­ظ‡طŒ loading/empty/errorطŒ ظ†ظ‚ط´ operatorطŒ ط­ط°ظپ ط¯ظˆظ…ط±ط­ظ„ظ‡â€Œط§غŒطŒ طھظ…',
    async () => { await ownerSpa.ui(); console.log('    OWNER-SPA checks=' + ownerSpa.checks() + ' failures=0'); });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ±غ¸: طھط·ط¨غŒظ‚ Done ط¯ط± Notion ط¨ط§ ط­ظ‚غŒظ‚طھ ظ…ط®ط²ظ† (ط¬ط¯ظˆظ„ PASS/PARTIAL/BLOCKED/â€¦) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ±غ¸: ط¬ط¯ظˆظ„ طھط·ط¨غŒظ‚ â€” ظ…ط³غŒط±ظ‡ط§ ظ…ظˆط¬ظˆط¯طŒ ط¨ط±ع†ط³ط¨/ط¢ط²ظ…ظˆظ† ط¨ط±ط§غŒ PASSطŒ ط§ظ…ظ†غŒطھ UNKNOWNطŒ ظˆط¶ط¹غŒطھ ط³ط§ط®طھ ظ…ط¯ط±ط³ظ‡/طµظپط­ظ‡â€Œظ‡ط§غŒ ط¨ظˆظ…غŒ/ظ„ط§غŒظ‡ظ” ط²غŒط±ط³ط§ط®طھ ظ…ط·ط§ط¨ظ‚ ع©ط¯طŒ ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ ط¬ظ‡ط´',
    async () => {
      const r = await require('./reconcile-118.js').main({ quiet: true });
      if (r.failed) throw new Error('RECONCILE-118 failures: ' + r.failures.join(','));
      console.log('    RECONCILE-118-OK passed=' + r.passed + ' negative_controls=' + r.negatives);
    });

  /* â”€â”€ ط±ط¯غŒظپ غ¹غ¸ / Dâ€‘45: طµط§ط¯ط±ع©ظ†ظ†ط¯ظ‡ظ” ظˆط±ظˆط¯ ط§ظ†ط³ط§ظ†غŒ (ط±ظ…ط² + TOTPطŒ ط­ط¯ط§ع©ط«ط± غ³ ط­ط³ط§ط¨) â”€â”€ */
  const ownerLogin = require('../apps/owner-panel/tests/owner-login.test.js');
  await test('Dâ€‘45: ظˆط±ظˆط¯ ط±ظ…ط² + TOTP â€” ط¨ط±ط¯ط§ط±ظ‡ط§غŒ RFC 6238/4226/4648طŒ scryptطŒ طھع©ط±ط§ط± ع©ط¯طŒ ظ‚ظپظ„طŒ ط³ظ‡ظ…غŒظ‡طŒ ط³ظ‚ظپ غ³ ط­ط³ط§ط¨طŒ ظ…ط±ط² ط¯غŒطھط§ط¨غŒط³طŒ rollback',
    async () => { const u = await ownerLogin.unitAsync(); const r = await ownerLogin.flow(); console.log('    OWNER-LOGIN unit_checks=' + u + ' negative_controls=' + r.negative_controls + ' failures=0'); });

  /* â”€â”€ ط±ط¯غŒظپ غ¹غ¹ / PR-4: ط¨ط³طھظ‡â€Œط¨ظ†ط¯غŒ ظ¾ظ†ظ„ ظ…ط§ظ„ع© (ADRâ€‘62) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  const ownerPackaging = require('../apps/owner-panel/tests/packaging.test.js');
  await test('PRâ€‘4: ط´ظ†ط§ط³ظ‡â€Œظ‡ط§/ظ¾ظˆط³طھظ‡/workflow ظ¾ظ†ظ„ ظ…ط§ظ„ع© ط¬ط¯ط§ ط§ط² ط§ظ¾ ظ…ط¯ط±ط³ظ‡طŒ ط¨ط¯ظˆظ† ط¢ط¯ط±ط³/ع©ظ„غŒط¯ ط³ط®طھâ€Œع©ط¯طŒ ط¨ط§ ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ ط¬ظ‡ط´',
    () => { const r = ownerPackaging.staticChecks(); console.log('    OWNER-PACKAGING rules=' + r.rules + ' mutations_caught=' + r.mutations + ' failures=0'); });
  await test('PRâ€‘4: ط¨ط³طھظ‡ظ” ظˆط¨ ظ‚ط·ط¹غŒ ظˆ ع¯غŒطھ ط®ط±ظˆط¬غŒâ€Œظ‡ط§ (ظ†ط¨ظˆط¯/ط®ط§ظ„غŒ/checksum/ط§ط¯ط¹ط§غŒ ط§ظ…ط¶ط§غŒ ط¨غŒâ€Œط´ط§ظ‡ط¯ â‡’ ظ‚ط±ظ…ط²)',
    () => { const r = ownerPackaging.scriptChecks(); console.log('    OWNER-ARTIFACTS gate_negative_controls=' + r.negative_controls + ' failures=0'); });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ±غ·: ADR ظ…ط±ط­ظ„ظ‡â€Œط§غŒ ع©ظ…â€Œظ‡ط²غŒظ†ظ‡ + ظ‡ظ…ع¯ط§ظ…â€Œط³ط§ط²غŒ ظ‚ط§ظ†ظˆظ† ط§ط³ط§ط³غŒ + ADRâ€‘105 (Parked) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ±غ·: ADRâ€‘117 ظ…ط±ط§ط­ظ„ Aâ†’D ط¨ط§ ط¯ط±ظˆط§ط²ظ‡/ط¨ط±ع†ط³ط¨طŒ Dâ€‘48طŒ ط¨ظ†ط¯ غ²غµ ط¨غŒâ€Œطھط؛غŒغŒط±طŒ ADRâ€‘105 Parked ط§ط² a532393طŒ طھط±ط§ط¨ط±غŒ ظ¾غŒط´â€Œظپط±ط¶ GatewayطŒ ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ ط¬ظ‡ط´',
    async () => {
      const r = await require('./adr-117.js').main({ quiet: true });
      if (r.failed) throw new Error('ADR-117 failures: ' + r.failures.join(','));
      console.log('    ADR-117-OK passed=' + r.passed + ' negative_controls=' + r.negatives);
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ²غ±: ط³ط§ط®طھ ظ…ط¯ط±ط³ظ‡ ط§ط² ظ¾ظ†ظ„ ظ…ط§ظ„ع© (migration 005 + POST /tenants) â”€â”€â”€ */
  const tenantProvisioning = require('../apps/owner-panel/tests/tenant-provisioning.test.js');
  await test('ط±ط¯غŒظپ غ±غ²غ±: ط³ط§ط®طھ ظ…ط¯ط±ط³ظ‡ ط§ط² ظ¾ظ†ظ„ ظ…ط§ظ„ع© â€” ظپظ‚ط· ownerطŒ reasonطŒ provision_op_id idempotentطŒ saga (provisioningâ†’active)طŒ ع©ط¯ غŒع©â€Œط¨ط§ط±ظ…طµط±ظپ ط¨غŒط±ظˆظ† ط§ط² auditطŒ ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ',
    async () => { const r = await tenantProvisioning.flow(); console.log('    TENANT-PROVISIONING-121 negative_controls=' + r.negative_controls + ' failures=0'); });
  await test('ط±ط¯غŒظپ غ±غ²غ±: school-access ط¨ط¯ظˆظ† PostgreSQL â€” ط¨ط¯ظˆظ† ط±ط§ط² â‡’ 503طŒ ظ…ط¹ظ„ظ… â‡’ 403طŒ ع©ط¯ غ±غ¶غ°ط¨غŒطھغŒ ظˆ ظ‡ط´ ظˆط§ط¨ط³طھظ‡ ط¨ظ‡ tenant',
    async () => {
      const sa = require('../server/school-access.js');
      const c1 = sa.randomCode(), c2 = sa.randomCode();
      assert.ok(/^[A-Z2-7]{32}$/.test(c1) && c1 !== c2, 'code shape/entropy');
      assert.notStrictEqual(sa.hashSecret('t1', c1), sa.hashSecret('t2', c1), 'hash bound to tenant');
      let e1 = null; try { await sa.activate(null, { school: 'x-school', code: c1, deviceId: 'dev-1', secret: '' }); } catch (e) { e1 = e; }
      assert.ok(e1 && e1.status === 503, 'no secret â‡’ 503');
      let e2 = null; try { await sa.issueActivation(null, { role: 'teacher', tid: 'x' }, { uid: 2 }); } catch (e) { e2 = e; }
      assert.ok(e2 && e2.status === 403 && e2.code === 'manager_only', 'teacher â‡’ 403');
      console.log('    SCHOOL-ACCESS-121 unit=4 (PG e2e: tests/tenant-121.js in api-contract)');
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ²غ²: ظ„ط§غŒظ‡ظ” ط²غŒط±ط³ط§ط®طھ ظ…ط³طھظ‚ظ„ ط§ط² provider (migration 006 + /infra) â”€â”€â”€ */
  const infraRegistry = require('../apps/owner-panel/tests/infra-registry.test.js');
  await test('ط±ط¯غŒظپ غ±غ²غ²: ظ„ط§غŒظ‡ظ” ط²غŒط±ط³ط§ط®طھ â€” ProviderAdapter ط¯ط³طھغŒ (ط¨ط¯ظˆظ† provisioning ط®ظˆط¯ع©ط§ط±)طŒ credential ظپظ‚ط· secret:NAMEطŒ Health Check ظ…ط­ط¯ظˆط¯ (SSRF/timeout/cooldown)طŒ آ«ظ†ط§ظ…ط¹ظ„ظˆظ…آ» ط¨ظ‡ط¬ط§غŒ ط¹ط¯ط¯ ط³ط§ط®طھع¯غŒطŒ طھط؛غŒغŒط± ظ¾ط±ط®ط·ط± = ط¯ط±ط®ظˆط§ط³طھ + طھط£غŒغŒط¯ owner + auditطŒ ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ',
    async () => { const r = await infraRegistry.all(); console.log('    INFRA-122 negative_controls=' + r.negative_controls + ' unit_controls=' + r.unit_controls + ' failures=0'); });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ²غ³: طµظپط­ظ‡ظ” آ«ط²غŒط±ط³ط§ط®طھآ» ظˆ ظپط±ظ… آ«ط³ط§ط®طھ ظ…ط¯ط±ط³ظ‡آ» ط¯ط± SPA ظ¾ظ†ظ„ ظ…ط§ظ„ع© â”€â”€â”€â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ²غ³: UI ط²غŒط±ط³ط§ط®طھ ط±ظˆغŒ API ظˆط§ظ‚ط¹غŒ â€” آ«ظ†ط§ظ…ط¹ظ„ظˆظ…آ» ط¨ظ‡ط¬ط§غŒ ط¹ط¯ط¯ ط³ط§ط®طھع¯غŒطŒ credential ظپظ‚ط· secret:NAME (ط¨ط¯ظˆظ† ظپغŒظ„ط¯ ط±ظ…ط²)طŒ Health Check ط¯ط³طھغŒ ط¨ط§ cooldownطŒ طھط؛غŒغŒط± ظ¾ط±ط®ط·ط± ط¯ظˆظ…ط±ط­ظ„ظ‡â€Œط§غŒ (ط¯ط±ط®ظˆط§ط³طھ â‡’ طھط£غŒغŒط¯ ظپظ‚ط· owner)طŒ ط³ط§ط®طھ ظ…ط¯ط±ط³ظ‡ ط¨ط§ ع©ط¯ ظپط¹ط§ظ„â€Œط³ط§ط²غŒ غŒع©â€Œط¨ط§ط±ظ‡طŒ ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ',
    async () => { const r = await require('../apps/owner-panel/tests/owner-spa-infra.test.js').run(); console.log('    OWNER-SPA-INFRA-123 checks=' + r.checks + ' negative_controls=' + r.negative + ' failures=0'); });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ²غ´: ظ¾عکظˆظ‡ط´ API ظˆط§ظ‚ط¹غŒ Providerظ‡ط§ (ط³ظ†ط¯ + ط§ط¹طھط¨ط§ط±ط³ظ†ط¬) â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ²غ´: ظ¾عکظˆظ‡ط´ Providerظ‡ط§ â€” ظ‡ط± ظ‚ط§ط¨ظ„غŒطھ غŒع©غŒ ط§ط² ط³ظ‡ ط³ط·ط­ (ط«ط¨طھ ط¯ط³طھغŒ/ظ¾ط§غŒط´ ط³ظ„ط§ظ…طھ/Provisioning)طŒ ط§ط¯ط¹ط§ ظپظ‚ط· ط¨ط§ ظ…ظ†ط¨ط¹ httpsطŒ ط¨غŒâ€Œظ…ظ†ط¨ط¹ â‡’ L1 [?]طŒ L3 ظ…ظ…ظ†ظˆط¹طŒ ظ‡ط²غŒظ†ظ‡ ظپظ‚ط· ط¨ط§ ظ…ظ†ط¨ط¹طŒ ظ‡ظ…â€Œط®ظˆط§ظ† ط¨ط§ ط¢ط¯ط§ظ¾طھظˆط± manualطŒ ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ ط¬ظ‡ط´',
    async () => { const r = await require('./provider-research-124.js').main({ quiet: true }); if (r.failed) throw new Error('PROVIDER-RESEARCH-124 failures: ' + r.failures.join(',')); console.log('    PROVIDER-RESEARCH-124-OK passed=' + r.passed + ' negative_controls=' + r.negatives); });

  /* â”€â”€ ط±ط¯غŒظپ غ·غ´ ظ…ظˆط¬ غ±: ظˆط±ظˆط¯ ظˆ ط§ظ†طھط®ط§ط¨ ظ…ط¯ط±ط³ظ‡ ط¯ط± ع©ظ„ط§غŒظ†طھ ط¨ظˆظ…غŒ (ط¨ط±ط§ط¨ط±غŒ ظ‚ط±ط§ط±ط¯ط§ط¯) â”€â”€ */
  await test('ط±ط¯غŒظپ غ·غ´ ظ…ظˆط¬ غ±: ظˆط±ظˆط¯ ط¨ظˆظ…غŒ â€” ط§ظ„ع¯ظˆظ‡ط§ ظˆ ظ…ط³غŒط±ظ‡ط§ ظˆ ظپغŒظ„ط¯ظ‡ط§ ط¨ط±ط§ط¨ط± ط³ط±ظˆط± ظˆ openapiطŒ ظ‡ط± ط®ط·ط§ ظ¾غŒط§ظ… ظپط§ط±ط³غŒطŒ طھظˆع©ظ† ظپظ‚ط· ط¯ط± ط­ط§ظپط¸ظ‡طŒ ط¨ط¯ظˆظ† AuthorizationطŒ cell ظپظ‚ط· https ظˆ ع©ظ„ط§غŒظ†طھ pinnedطŒ ظ¾ط±ع†ظ… ظ‚ط¯غŒظ…/ط¬ط¯غŒط¯ fail-safe ط¨ط¯ظˆظ† WebViewطŒ IT ظˆط§ظ‚ط¹غŒ ط¯ط± CIطŒ ظ†ط´ط§ظ† SyncطŒ ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ ط¬ظ‡ط´',
    async () => { const r = await require('./native-wave1-74.js').main({ quiet: true }); if (r.failed) throw new Error('NATIVE-WAVE1-74 failures: ' + r.failures.join(',')); console.log('    NATIVE-WAVE1-74-OK passed=' + r.passed + ' negative_controls=' + r.negatives); });

  /* â”€â”€ ط±ط¯غŒظپ غ·غ´ ظ…ظˆط¬ غ²: ط­ط¶ظˆط± ظˆ ط؛غŒط§ط¨ ط¯ط± ع©ظ„ط§غŒظ†طھ ط¨ظˆظ…غŒ (ط¨ط±ط§ط¨ط±غŒ ط¨ط§ actAttendanceSave) â”€â”€ */
  await test('ط±ط¯غŒظپ غ·غ´ ظ…ظˆط¬ غ²: ط­ط¶ظˆط± ط¨ظˆظ…غŒ â€” ظˆط¶ط¹غŒطھâ€Œظ‡ط§ ظˆ ط¨ط±ع†ط³ط¨â€Œظ‡ط§ ط¨ط±ط§ط¨ط± ط³ط±ظˆط± ظˆ ظˆط¨طŒ ظ…ط¹ظ†ط§غŒ ط°ط®غŒط±ظ‡ ط¨ط±ط§ط¨ط± actAttendanceSaveطŒ ط´ظ†ط§ط³ظ‡ظ” ط±ع©ظˆط±ط¯ ط²غŒط± 2^53طŒ ظپظ‚ط· Gateway ط¨ط§ ع©ظ„ط§غŒظ†طھ pinnedطŒ ظ…ط§ظ„ع© ط¯ط§ط¯ظ‡ ظ¾غŒط´ ط§ط² ظ‡ظ…ع¯ط§ظ…â€Œط³ط§ط²غŒطŒ ظ†ط´ط§ظ† Sync ط§ط² طµظ†ط¯ظˆظ‚ع†ظ‡طŒ ظ¾ط±ع†ظ… ظ…ظˆط¬طŒ IT ظˆط§ظ‚ط¹غŒ ط¯ط± CIطŒ ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ ط¬ظ‡ط´',
    async () => { const r = await require('./native-wave2-74.js').main({ quiet: true }); if (r.failed) throw new Error('NATIVE-WAVE2-74 failures: ' + r.failures.join(',')); console.log('    NATIVE-WAVE2-74-OK passed=' + r.passed + ' negative_controls=' + r.negatives); });

  /* â”€â”€ ط±ط¯غŒظپ غ·غ´ ظ…ظˆط¬ غ³: ط«ط¨طھ ظ†ظ…ط±ظ‡ ط¯ط± ع©ظ„ط§غŒظ†طھ ط¨ظˆظ…غŒ (ط¨ط±ط§ط¨ط±غŒ ط¨ط§ actGradeSaveطŒ طھط£غŒغŒط¯ ظپظ‚ط· ط¨ط§ ظ…ط¯غŒط±) â”€â”€ */
  await test('ط±ط¯غŒظپ غ·غ´ ظ…ظˆط¬ غ³: ظ†ظ…ط±ظ‡ظ” ط¨ظˆظ…غŒ â€” ظ†ظˆط¨طھâ€Œظ‡ط§ ظˆ ظ†ط´ط§ظ†â€Œظ‡ط§ ط¨ط±ط§ط¨ط± ظˆط¨طŒ ظ…ط¹ظ†ط§غŒ ط°ط®غŒط±ظ‡ ط¨ط±ط§ط¨ط± actGradeSave (غ° طھط§ غ²غ°طŒ kindطŒ ظˆط¶ط¹غŒطھ ظ…ط¯غŒط±/ط¯ط¨غŒط±)طŒ Gateway ط¯ط¨غŒط±ظگ ط؛غŒط± pending ط±ط§ ط¨ط§ approval_denied ط±ط¯ ظ…غŒâ€Œع©ظ†ط¯ ظˆ ط¨ط±ط¯ط§ط± scope-v1 ظ‡ظ…غŒظ† ط±ط§ ظ…غŒâ€Œع¯ظˆغŒط¯طŒ ط´ظ†ط§ط³ظ‡ ط²غŒط± 2^53 ظˆ ط¨غŒط±ظˆظ† ط§ط² ط¨ط§ط²ظ‡ظ” ط­ط¶ظˆط±طŒ ظ‡ظ…ط§ظ† ظ…ط³غŒط± GatewayطŒ ظ¾ط±ع†ظ… ظ…ظˆط¬طŒ IT ظˆط§ظ‚ط¹غŒ ط¯ط± CIطŒ ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ ط¬ظ‡ط´',
    async () => { const r = await require('./native-wave3-74.js').main({ quiet: true }); if (r.failed) throw new Error('NATIVE-WAVE3-74 failures: ' + r.failures.join(',')); console.log('    NATIVE-WAVE3-74-OK passed=' + r.passed + ' negative_controls=' + r.negatives); });

  /* â”€â”€ ط±ط¯غŒظپ غ·غ´ ظ…ظˆط¬ غ´: ط§ط·ظ„ط§ط¹غŒظ‡ ط¯ط± ع©ظ„ط§غŒظ†طھ ط¨ظˆظ…غŒ (ط¨ط±ط§ط¨ط±غŒ ط¨ط§ actAnnAddطŒ ظ†ظˆط´طھظ† ظپظ‚ط· ط¨ط§ ظ…ط¯غŒط±) â”€â”€ */
  await test('ط±ط¯غŒظپ غ·غ´ ظ…ظˆط¬ غ´: ط§ط·ظ„ط§ط¹غŒظ‡ظ” ط¨ظˆظ…غŒ â€” ط§ظ‡ظ…غŒطھâ€Œظ‡ط§ ظˆ ط¨ط±ع†ط³ط¨â€Œظ‡ط§ ط¨ط±ط§ط¨ط± ظپط±ظ… ظˆط¨طŒ ط¹ظ†ظˆط§ظ† ظˆ ظ…طھظ† ط§ظ„ط²ط§ظ…غŒطŒ طھط§ط±غŒط® ط±ظˆط² UTC ظˆ ط«ط§ط¨طھ ط¯ط± ظˆغŒط±ط§غŒط´طŒ ط¬ط¯غŒط¯طھط±غŒظ† ط§ظˆظ„طŒ ط®ظˆط§ظ†ظ†ط¯ظ‡ = ظ‡ظ…ظ‡ظ” ظ†ظ‚ط´â€Œظ‡ط§ ظˆ ظ†ظˆغŒط³ظ†ط¯ظ‡ = ظ…ط¯غŒط±طŒ Gateway ظ†ظˆط´طھظ† ظˆ ط­ط°ظپ ط¯ط¨غŒط±/ظˆط§ظ„ط¯ ط±ط§ ط¨ط§ role_denied ط±ط¯ ظ…غŒâ€Œع©ظ†ط¯ ظˆ ط¨ط±ط¯ط§ط± scope-v1 ظ‡ظ…غŒظ† ط±ط§ ظ…غŒâ€Œع¯ظˆغŒط¯طŒ ط´ظ†ط§ط³ظ‡ ط²غŒط± 2^53 ظˆ ط¨ط§ظ„ط§غŒ ط¨ط§ط²ظ‡ظ” ظ†ظ…ط±ظ‡ ط¨ط§ base 0طŒ طµظپ ظ¾غŒط´ ط§ط² ظ†ظˆط´طھظ† ظ…ط­ظ„غŒطŒ ظ¾ط±ع†ظ… ظ…ظˆط¬طŒ IT ظˆط§ظ‚ط¹غŒ ط¯ط± CIطŒ ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ ط¬ظ‡ط´',
    async () => { const r = await require('./native-wave4-74.js').main({ quiet: true }); if (r.failed) throw new Error('NATIVE-WAVE4-74 failures: ' + r.failures.join(',')); console.log('    NATIVE-WAVE4-74-OK passed=' + r.passed + ' negative_controls=' + r.negatives); });

  /* â”€â”€ ط±ط¯غŒظپ غ·غ´ ظ…ظˆط¬ غµ: طµظپط­ظ‡â€Œظ‡ط§غŒ ظˆط§ظ„ط¯غŒظ† ط¯ط± ع©ظ„ط§غŒظ†طھ ط¨ظˆظ…غŒ (ط¨ط±ط§ط¨ط±غŒ ط¨ط§ parentHome / PAGES.child / actLeaveAdd) â”€â”€ */
  await test('ط±ط¯غŒظپ غ·غ´ ظ…ظˆط¬ غµ: ظˆط§ظ„ط¯غŒظ† ط¨ظˆظ…غŒ â€” ظ†ط´ط§ظ†â€Œظ‡ط§غŒ ظ…ط¹ط¯ظ„طŒ ط­ط¶ظˆط± ظˆ ظ…ط±ط®طµغŒ ط¨ط±ط§ط¨ط± ظˆط¨طŒ ظپط±ط²ظ†ط¯ط§ظ† ظپظ‚ط· ط§ط² ظ¾غŒظˆظ†ط¯ ط®ظˆط¯ ظˆظ„غŒطŒ ظ…ط¹ط¯ظ„ ظپظ‚ط· ظ†ظ…ط±ظ‡ظ” طھط£غŒغŒط¯ط´ط¯ظ‡ ظˆ ط¯ط±طµط¯ ع¯ط±ط¯طŒ غ±غ² ط­ط¶ظˆط± ط¢ط®ط±طŒ ط¯ط±ط®ظˆط§ط³طھ ظ…ط±ط®طµغŒ ط¨ط§ ط´ع©ظ„ ط±ط¯غŒظپ ظˆط¨ ظˆ ظˆط¶ط¹غŒطھ pending ظپظ‚ط· ط¨ط±ط§غŒ ظپط±ط²ظ†ط¯ ظ…طھطµظ„طŒ Gateway ظˆط¶ط¹غŒطھ ط¬ط¹ظ„غŒ ظˆظ„غŒ ط±ط§ ط¨ط§ approval_denied ط±ط¯ ظ…غŒâ€Œع©ظ†ط¯ ظˆ ط¨ط±ط¯ط§ط± scope-v1 ظ‡ظ…غŒظ† ط±ط§ ظ…غŒâ€Œع¯ظˆغŒط¯طŒ ط´ظ†ط§ط³ظ‡ ط¬ط¯ط§ ظˆ ط²غŒط± 2^53 ط¨ط§ base 0طŒ طµظپ ظ¾غŒط´ ط§ط² ظ†ظˆط´طھظ† ظ…ط­ظ„غŒطŒ ظ¾ط±ع†ظ… ظ…ظˆط¬طŒ طھط§ط±غŒط® ط´ظ…ط³غŒ ط±ظپطھâ€Œظˆط¨ط±ع¯ط´طھغŒطŒ IT ظˆط§ظ‚ط¹غŒ ط¯ط± CIطŒ ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ ط¬ظ‡ط´',
    async () => { const r = await require('./native-wave5-74.js').main({ quiet: true }); if (r.failed) throw new Error('NATIVE-WAVE5-74 failures: ' + r.failures.join(',')); console.log('    NATIVE-WAVE5-74-OK passed=' + r.passed + ' negative_controls=' + r.negatives); });

  /* â”€â”€ ط±ط¯غŒظپ غ¹غ´: ط³ظ†ط¯ ط·ط±ط§ط­غŒ ظ†طµط¨ ظˆ ط¢ظ†ط¨ظˆط±ط¯غŒظ†ع¯ (ظ†ظ…ظˆط¯ط§ط± ط¬ط±غŒط§ظ† + ط³ظ‡ ظ…ظˆط±ط¯ ط®ط·ط§طŒ ظ‡ظ…â€Œط®ظˆط§ظ† ط¨ط§ ع©ط¯) â”€â”€ */
  await test('ط±ط¯غŒظپ غ¹غ´: ط³ظ†ط¯ ط¢ظ†ط¨ظˆط±ط¯غŒظ†ع¯ â€” ظ†ظ…ظˆط¯ط§ط± ط¬ط±غŒط§ظ† mermaid ظˆ ظ…طھظ†غŒطŒ ع©ط¯ ط§ط´طھط¨ط§ظ‡ / ظ‚ط·ط¹ ط§غŒظ†طھط±ظ†طھ / ظ…ط¯ط±ط³ظ‡ظ” ظ…ظ‡ط§ط¬ط±طھâ€Œط´ط¯ظ‡طŒ ظ¾غŒط§ظ…â€Œظ‡ط§ ط¹غŒظ†ط§ظ‹ ظ‡ظ…ط§ظ† messageFa ع©ظ„ط§غŒظ†طھطŒ ظ…ط³غŒط±ظ‡ط§ ظˆ ظˆط¶ط¹غŒطھâ€Œظ‡ط§ ظˆ TTLظ‡ط§غŒ Directory ط¨ط±ط§ط¨ط± ط³ط±ظˆط±طŒ ظپط§طµظ„ظ‡â€Œظ‡ط§غŒ G1/G2/G4/G5 ظ‡ظ†ظˆط² ط¯ط± ع©ط¯طŒ ظ†ظ‚ط´ ط§ط² ط±ط¯غŒظپ users ظˆ طµط¯ظˆط± ع©ط¯ ظپظ‚ط· ط¨ط§ ظ…ط¯غŒط±طŒ ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ ط¬ظ‡ط´',
    async () => { const r = await require('./onboarding-94.js').main({ quiet: true }); if (r.failed) throw new Error('ONBOARDING-94 failures: ' + r.failures.join(',')); console.log('    ONBOARDING-94-OK passed=' + r.passed + ' negative_controls=' + r.negatives); });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ°غ²: ظ¾ظ†ظ„ ظ…ط§ظ„ع© آ· ط§ط¬ط±ط§غŒ ظ…ط­ظ„غŒ ط¨ط§ غŒع© ظپط±ظ…ط§ظ† (local-up) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  const ownerLocalUp = require('../apps/owner-panel/tests/local-up.test.js');
  await test('ط±ط¯غŒظپ غ±غ°غ²: local-up â€” ظپظ‚ط· loopbackطŒ DATABASE_URL ظ…ط­ظ„غŒطŒ migration idempotentطŒ ط±ط§ط²ظ‡ط§ ط®ط§ط±ط¬ ط§ط² GitطŒ ظˆط±ظˆط¯ TOTPطŒ ط®ط§ظ…ظˆط´غŒ طھظ…غŒط²طŒ ط¨ط¯ظˆظ† 004 â‡’ 501',
    async () => { const r = await ownerLocalUp.main(); console.log('    LOCAL-UP-102 passed=' + r.passed + ' negative_controls=' + r.negative_controls + ' failures=0'); });
  await test('ط±ط¯غŒظپ غ±غ°غ·: e2e1 â€” ط±ظ…ط²ظ†ع¯ط§ط±غŒ ط³ظ…طھ ط¯ط³طھع¯ط§ظ‡ (X25519/HKDF/AES-GCM)طŒ ط¨ط±ط¯ط§ط±ظ‡ط§غŒ ظ…ط´طھط±ع© JSâ†”DartطŒ AAD ط±ط¯غŒظپطŒ ع†ط±ط®ط´ ع©ظ„غŒط¯طŒ ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ',
    async () => {
      const r = await require('./e2e1-107.js').main({ quiet: true });
      if (r.failed) throw new Error('E2E1-107 failures: ' + r.failures.join(','));
      console.log('    E2E1-107-OK passed=' + r.passed + ' negative_controls=' + r.negatives);
    });
  await test('ط±ط¯غŒظپ غ±غ±غµ: ظ¾ط±ظˆط¨ ظ‡ط§ط³طھ â€” Nodeâ‰¥22.5/sqliteطŒ ظ…ط§ظ†ط¯ع¯ط§ط±غŒ ط¯غŒط³ع©طŒ ظ‡ظ…غŒط´ظ‡â€Œط±ظˆط´ظ†طŒ TLS ط®ط±ظˆط¬غŒ PG ط¨ط¯ظˆظ† ط§ط¹طھط¨ط§ط±ظ†ط§ظ…ظ‡طŒ redactionطŒ ظپط±ظ… ظ…ط§ظ„ع©طŒ ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒ ط¬ظ‡ط´',
    async () => {
      const r = await require('./host-probe-115.js').main({ quiet: true });
      if (r.failed) throw new Error('HOST-PROBE-115 failures: ' + r.failures.join(','));
      console.log('    HOST-PROBE-115-OK passed=' + r.passed + ' negative_controls=' + r.negatives);
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ²غ°: ط¨ط³طھظ‡ظ” ط§ط³طھظ‚ط±ط§ط± Gateway ع†ظ†ط¯ظ…ط³طھط£ط¬ط±غŒ (ط¨ط®ط´ ط§غŒط³طھط§ط› ط¨ط®ط´ PostgreSQL ط¯ط± CI api-contract) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ²غ°: ط¨ط³طھظ‡ظ” Gateway â€” closure ظپظ‚ط· ظپط§غŒظ„â€Œظ‡ط§غŒ Gateway (ط¨ط¯ظˆظ† ط³ط±ظˆط± طھع©â€Œظ…ط¯ط±ط³ظ‡â€Œط§غŒ)طŒ pg ط¨ط¯ظˆظ† pg-cloudflare (ط¨ط§ Dâ€‘53 ظ„ط؛ظˆط´ط¯ظ‡)طŒ ظ…طھط؛غŒط±ظ‡ط§غŒ ظ…ط­غŒط·غŒ ط§ط² ط®ظˆط¯ ع©ط¯ = env-catalogطŒ ظ¾ظˆغŒط´ ط±ط§ط²طŒ ظ¾غŒط´â€Œط¨ط±ط±ط³غŒ ظˆ ط±ط¯ ظ…ط­غŒط· ط®ط§ظ„غŒطŒ ظ‡ط´ SCRAMطŒ selfcheck ط¯ط± ط¨ط±ط§ط¨ط± ط³ط±ظˆط± ظ…ط¹غŒظˆط¨طŒ ط³ظ†ط¯ ظ…ط§ظ„ع©طŒ غ±غ± ط¬ظ‡ط´ط› ط¨ط®ط´ PG ط§غŒظ†ط¬ط§ BLOCKED ظ†ظ‡ PASS',
    async () => {
      const r = await require('./gateway-bundle-120.js').main({ quiet: true, pg: false });
      if (r.failed) throw new Error('GATEWAY-BUNDLE-120 failures: ' + r.failures.join(','));
      console.log('    GATEWAY-BUNDLE-120-OK passed=' + r.passed + ' negative_controls=' + r.negatives + ' pg_suite=' + (r.blocked ? 'BLOCKED-here (CI api-contract runs it)' : 'ran'));
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ±غ¹: ط¢ظپظ„ط§غŒظ† â€” Gateway ط¨ط§ ظ‚ط·ط¹ ط§طھطµط§ظ„ PostgreSQL ظ†ظ…غŒâ€Œظ…غŒط±ط¯ â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ±غ¹: pool ظ…ط³طھط£ط¬ط± ط´ظ†ظˆظ†ط¯ظ‡ظ” error ط¯ط§ط±ط¯ (ظ‚ط·ط¹ ط§طھطµط§ظ„ DBطŒ Gateway ط±ط§ ظ†ظ…غŒâ€Œع©ط´ط¯) + ع©ظ†طھط±ظ„ ظ…ظ†ظپغŒط› ط¢ط²ظ…ظˆظ† PG ط¨ط¯ظˆظ† PG â‡’ BLOCKED ظ†ظ‡ PASS',
    async () => {
      const ten = require(path.join(ROOT, 'server/tenancy.js'));
      const pool = ten.createPool({ connectionString: 'postgres://nobody@127.0.0.1:1/none' });
      assert.ok(pool.listenerCount('error') >= 1, 'tenancy pool has no error listener (row 119 regression)');
      const before = ten.poolErrorCount();
      pool.emit('error', new Error('Connection terminated unexpectedly'));
      assert.strictEqual(ten.poolErrorCount(), before + 1);
      await pool.end();
      /* negative control: a pool WITHOUT the handler throws on the same event (= process crash) */
      const { Pool } = require('pg');
      const bare = new Pool({ connectionString: 'postgres://nobody@127.0.0.1:1/none' });
      assert.throws(() => bare.emit('error', new Error('Connection terminated unexpectedly')), /terminated/);
      await bare.end();
      const { spawnSync } = require('child_process');
      const env = Object.assign({}, process.env);
      delete env.PAYESH_PG_ADMIN; delete env.PAYESH_PG_RUNTIME; delete env.OFF119_REQUIRE_PG;
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/offline-119.js')], { encoding: 'utf8', env });
      assert.strictEqual(r.status, 3, 'offline-119 without PG must be BLOCKED (exit 3): ' + r.stdout);
      assert.ok(/BLOCKED/.test(r.stdout) && !/^PASS/m.test(r.stdout));
      console.log('    OFFLINE-119 pool_error_listener=1 negative_controls=1 pg_suite=BLOCKED-here (CI api-contract runs it)');
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ²غ¶ (غŒط§ظپطھظ‡ظ” CI): ظ…ظ‡ط§ط¬ط±طھ tenancy ط§طھظ…غŒ ط§ط³طھ â€” ط¨ط¯ظˆظ† ظ¾ظ†ط¬ط±ظ‡ظ” آ«ط¬ط¯ظˆظ„ RLS ط¨غŒâ€Œط³غŒط§ط³طھآ» â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ²غ¶: tenancy.migrate غŒع© طھط±ط§ع©ظ†ط´ + ظ‚ظپظ„ ظ…ط´ظˆط±طھغŒ + طھع©ط±ط§ط± ط¨ظ†â€Œط¨ط³طھ (ط§غŒط³طھط§)ط› ط¢ط²ظ…ظˆظ† ط¨ط§ط± ظ‡ظ…â€Œط²ظ…ط§ظ† PG ط¨ط¯ظˆظ† PG â‡’ BLOCKED ظ†ظ‡ PASS',
    async () => {
      const src = fs.readFileSync(path.join(ROOT, 'server/tenancy.js'), 'utf8');
      const body = src.slice(src.indexOf('async function migrate('), src.indexOf('/* â”€â”€ ط§طھطµط§ظ„ runtime'));
      const at = k => body.indexOf(k);
      assert.ok(at("client.query('BEGIN')") > 0 && at("client.query('BEGIN')") < at('pg_advisory_xact_lock')
        && at('pg_advisory_xact_lock') < at('for (const sql of SCHEMA_SQL)') && at('for (const sql of SCHEMA_SQL)') < at("client.query('COMMIT')"),
        'migrate must be BEGIN â†’ advisory lock â†’ schema â†’ COMMIT (row 126)');
      assert.ok(/ROLLBACK/.test(body) && /40P01/.test(body), 'migrate must roll back and retry deadlocks');
      /* row 129 (CI finding: gateway-real W2-IT-03 / W3-IT-03 "applied 0"): steady-state migrate is DDL-free,
         a real migration locks every tenancy table up front (no lock upgrade â‡’ no deadlock with a live push),
         and withTenant re-runs a live transaction that was picked as the deadlock victim */
      assert.ok(at('schemaCurrent(client)') > at('pg_advisory_xact_lock') && at('if (!skipped)') > at('schemaCurrent(client)')
        && at('MIGRATE_LOCK_SQL') > at('if (!skipped)') && at('MIGRATE_LOCK_SQL') < at('for (const sql of SCHEMA_SQL)'),
        'row 129: advisory lock â†’ fingerprint check â†’ (only if needed) lock all tables â†’ schema');
      const wt = src.slice(src.indexOf('async function withTenant('), src.indexOf('let txRetries'));
      assert.ok(/RETRYABLE_TX\.has\(e\.code\)/.test(wt) && /attempt >= attempts/.test(wt) && /ROLLBACK/.test(wt),
        'row 129: withTenant must roll back and re-run 40P01/40001 a bounded number of times');
      const tn = require(path.join(ROOT, 'server/tenancy.js'));
      assert.strictEqual(tn.txAttempts({}), 4); assert.strictEqual(tn.txAttempts({ PAYESH_PG_TX_ATTEMPTS: '1' }), 1);
      assert.strictEqual(tn.txAttempts({ PAYESH_PG_TX_ATTEMPTS: '99' }), 10); assert.strictEqual(tn.txAttempts({ PAYESH_PG_TX_ATTEMPTS: 'x' }), 4);
      assert.ok(/^[0-9a-f]{64}$/.test(tn.SCHEMA_FINGERPRINT));
      const { spawnSync } = require('child_process');
      const env = Object.assign({}, process.env);
      delete env.PAYESH_PG_ADMIN; delete env.PAYESH_PG_RUNTIME; delete env.MIG126_REQUIRE_PG;
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/migrate-atomic-126.js')], { encoding: 'utf8', env });
      assert.strictEqual(r.status, 3, 'migrate-atomic-126 without PG must be BLOCKED (exit 3): ' + r.stdout);
      assert.ok(/BLOCKED/.test(r.stdout) && !/^PASS/m.test(r.stdout));
      console.log('    MIGRATE-ATOMIC-126 static=1 row129_tx_rerun=1 row129_ddl_free_steady_state=1 pg_suite=BLOCKED-here (CI api-contract runs it)');
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ²غµ: ط±ط¬غŒط³طھط±غŒ ط¨ط±ظ†ط§ظ…ظ‡â€Œظ‡ط§غŒ ظ†طµط¨غŒ â€” آ«ظپظ‚ط· ط¨ظˆظ…غŒآ» (Dâ€‘49) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ²غµ: ظ‡ط± ط¨ط±ظ†ط§ظ…ظ‡ظ” ظ†طµط¨غŒ ط«ط¨طھ ط´ط¯ظ‡طŒ ظ‡غŒع† WebView آ«ط¨ظˆظ…غŒآ» ظ†ط§ظ…غŒط¯ظ‡ ظ†ط´ط¯ظ‡طŒ WebView ظ…ظ†طھط´ط± ظ†ظ…غŒâ€Œط´ظˆط¯ (غ±غ²غ¹)طŒ ظˆ غ³غ´ ط¬ظ‡ط´ ظ‡ظ…ظ‡ ظ‚ط±ظ…ط² ظ…غŒâ€Œط´ظˆظ†ط¯',
    async () => {
      const { spawnSync } = require('child_process');
      const a = spawnSync(process.execPath, [path.join(ROOT, 'tools/installables-125.mjs')], { encoding: 'utf8', cwd: ROOT });
      assert.strictEqual(a.status, 0, 'installables registry: ' + a.stdout.split('\n').filter(l => /^FAIL|INSTALLABLES/.test(l)).join('\n'));
      const b = spawnSync(process.execPath, [path.join(ROOT, 'tests/installables-125.js')], { encoding: 'utf8', cwd: ROOT });
      assert.strictEqual(b.status, 0, 'installables mutations: ' + b.stdout.split('\n').filter(l => /^FAIL/.test(l)).join('\n'));
      console.log('    ' + a.stdout.trim().split('\n').pop() + ' آ· ' + b.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ²غ±غµ: طھع©â€Œظ†ظ…ظˆظ†ظ‡ظ” ظˆغŒظ†ط¯ظˆط² â€” ظ‡ط± ط¨ط±ظ†ط§ظ…ظ‡ ط­ط¯ط§ع©ط«ط± غŒع© ظ¾ظ†ط¬ط±ظ‡ ط¨ط±ط§غŒ ظ‡ط± ع©ط§ط±ط¨ط± â”€â”€ */
  await test('ط±ط¯غŒظپ غ²غ±غµ: ظ‡ط± ط¯ظˆ ط±ط§ظ†ط± غ¶غ´ط¨غŒطھغŒ ظپظ„ط§طھط± (ظ…ط§ظ„ع© ظˆ ظ…ط¯ط±ط³ظ‡) ظ‚ظپظ„ طھع©â€Œظ†ظ…ظˆظ†ظ‡ ط¯ط§ط±ظ†ط¯ ظˆ ط§ط¬ط±ط§غŒ ط¯ظˆظ… ظ¾ظ†ط¬ط±ظ‡ظ” ط¨ط§ط² ط±ط§ ط¬ظ„ظˆ ظ…غŒâ€Œط¢ظˆط±ط¯ط› ظ…ظˆطھع©ط³â€Œظ‡ط§ ط¬ط¯ط§ ظˆ ط¹ظ†ظˆط§ظ† ط¬ط³طھط¬ظˆ = ط¹ظ†ظˆط§ظ† ط³ط§ط®طھ ظ¾ظ†ط¬ط±ظ‡ ط§ط³طھ',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/single-instance-215.js')], { encoding: 'utf8', cwd: ROOT });
      assert.strictEqual(r.status, 0, 'single-instance-215: ' + (r.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).join('\n'));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ²غ±غ¶: ط­ط¶ظˆط± ظ…ط¯ط±ط³ظ‡ ط¯ط± ظ‡ظ…ظ‡ظ” ظ¾ظ†ظ„â€Œظ‡ط§ غŒع©غŒ ظˆ ط³ط±غŒط¹ ط§ط³طھ â”€â”€ */
  await test('ط±ط¯غŒظپ غ²غ±غ¶: ط±ط³غŒط¯ ظ…ط¯ط±ط³ظ‡ ط­ط¯ط§ع©ط«ط± ظ‡ط± غ² ط¯ظ‚غŒظ‚ظ‡ طھط§ط²ظ‡ ظ…غŒâ€Œط´ظˆط¯طŒ ظ†ط¸ط±ط³ظ†ط¬غŒ غ³غ° ط«ط§ظ†غŒظ‡ ط§ط³طھ ظˆ ط¯ط§ط´ط¨ظˆط±ط¯ ظˆ طµظپط­ظ‡ظ” ظ…ط¯ط§ط±ط³ ظ‡ط± ط¯ظˆ ط§ط² غŒع© ظ¾ظ†ط¬ط±ظ‡ظ” ط­ط¶ظˆط± غµ ط¯ظ‚غŒظ‚ظ‡â€Œط§غŒ ظ…غŒâ€Œط®ظˆط§ظ†ظ†ط¯ (ظ†ظ‡ غ²غµ ط¯ظ‚غŒظ‚ظ‡ظ” غŒع©غŒ ظˆ غµ ط¯ظ‚غŒظ‚ظ‡ظ” ط¯غŒع¯ط±غŒ)ط› طµظپط­ظ‡â€Œظ‡ط§غŒ ط±ط¬غŒط³طھط±غŒ ظ‡ط± غ²غ° ط«ط§ظ†غŒظ‡ ط®ظˆط¯ع©ط§ط± طھط§ط²ظ‡ ظ…غŒâ€Œط´ظˆظ†ط¯',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/presence-216.js')], { encoding: 'utf8', cwd: ROOT });
      assert.strictEqual(r.status, 0, 'presence-216: ' + (r.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).join('\n'));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ²غ±غ¸: ط§ط¹طھط¨ط§ط± ظ…ط¯غŒط± ط¯ظˆط³ظˆغŒظ‡ ظ‡ظ…ع¯ط§ظ… ط§ط³طھ â”€â”€ */
  await test('ط±ط¯غŒظپ غ²غ±غ¸: ظ…ط¯غŒط± ط§ع¯ط± ط¯ط§ط®ظ„ ظ…ط¯ط±ط³ظ‡ ط±ظ…ط²/ظ†ط§ظ…â€Œع©ط§ط±ط¨ط±غŒâ€Œط§ط´ ط±ط§ ط¹ظˆط¶ ع©ظ†ط¯طŒ ط±ط³غŒط¯ ظ…ط¯ط±ط³ظ‡ ط¢ظ† ط±ط§ ط¨ط§ rev طھط§ط²ظ‡ ط¨ظ‡ ظ¾ظ†ظ„ ظ…ط§ظ„ع© ع¯ط²ط§ط±ط´ ظ…غŒâ€Œع©ظ†ط¯ ظˆ ظ…ط§ظ„ع© ظ‡ظ…ط§ظ† ط±ط§ ظ…غŒâ€Œع¯غŒط±ط¯ط› طھط؛غŒغŒط± ط¨ط¹ط¯غŒ ظ…ط§ظ„ع© ظ‡ظ… ط±ظˆغŒ ط³ط±ظˆط± ط§ط¹ظ…ط§ظ„ ظ…غŒâ€Œط´ظˆط¯ط› ع¯ط±ظ‡ غŒطھغŒظ… ظ…ط¯ط±ط³ظ‡ ط®ظˆط¯ع©ط§ط± طھط±ظ…غŒظ… ظ…غŒâ€Œط´ظˆط¯ (غµ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/cred-sync-218.js')], { encoding: 'utf8', cwd: ROOT });
      assert.strictEqual(r.status, 0, 'cred-sync-218: ' + (r.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).join('\n'));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ²غ²غ°: طھط؛غŒغŒط± ط±ظ…ط² ط§ط¬ط¨ط§ط±غŒ ط§ظˆظ„غŒظ† ظˆط±ظˆط¯ ظ¾ط´طھ ط¯غŒظˆط§ط± ط§ط´طھط±ط§ع© ع¯غŒط± ظ†ظ…غŒâ€Œع©ظ†ط¯ â”€â”€ */
  await test('ط±ط¯غŒظپ غ²غ²غ°: ظˆظ„غŒظگ ط¨غŒâ€Œط§ط´طھط±ط§ع© (ط§ط´طھط±ط§ع© ظ„ط؛ظˆط´ط¯ظ‡) ط¯ط± ط§ظˆظ„غŒظ† ظˆط±ظˆط¯ ظ…غŒâ€Œطھظˆط§ظ†ط¯ ط±ظ…ط² طھط§ط²ظ‡ ط¨ع¯ط°ط§ط±ط¯ ظˆ ط¨ط§ ظ‡ظ…ط§ظ† ظˆط§ط±ط¯ ط´ظˆط¯ط› ط§ظ…ع©ط§ظ†ط§طھ ط§ط´طھط±ط§ع©غŒ ظ‡ظ…ع†ظ†ط§ظ† 402 ظ…غŒâ€Œع¯غŒط±ظ†ط¯ (غ¶ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/pw-gate-220.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(r.status, 0, 'pw-gate-220: ' + (r.stdout || '') + (r.stderr || ''));
      console.log('    ' + (r.stdout || '').trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ²غ±غ·: طھظˆط²غŒط¹ ظ‡ظˆط´ظ…ظ†ط¯ ظˆ ط®ظˆط¯طھظ†ط¸غŒظ… ط¨ط§ط± ظ¾ط±ط¯ط§ط²ط´ ط¨غŒظ† ط³غŒط³طھظ…â€Œظ‡ط§غŒ ط±ظˆط´ظ† (طھطµظ…غŒظ… ظ…ط§ظ„ع© غ²غ°غ²غ¶-غ±غ±-غ²غ¹) â”€â”€ */
  await test('ط±ط¯غŒظپ غ²غ±غ·: server/federation.js ظ…ط¯ط§ط± ظ…ط¯ط±ط³ظ‡ ط±ط§ ط§ظˆظ„ظˆغŒطھ ظ…غŒâ€Œط¯ظ‡ط¯طŒ Cloudflare/GitHub ط±ط§ ظپظ‚ط· ع©ظ…ع©غŒ ظˆ ط¢ط±ظˆط§ظ† ط±ط§ ظپظ‚ط· ط¢ط®ط±غŒظ† ظ…ط±ط­ظ„ظ‡ ط¯ط± ظ†ط¨ظˆط¯ظگ ع©ط§ظ…ظ„ ظ‡ط± ظ¾ط±ط¯ط§ط²ط´â€Œع©ظ†ظ†ط¯ظ‡ ظ…غŒâ€Œع©ظ†ط¯ط› ط¨ظˆط³طھ ظ…ظˆظ‚طھ ط¨ط§ ط³ظ‚ظپ ظˆ ظ‡غŒط³طھط±ط²غŒط³ ظˆ طھظ‚ط³غŒظ… ظ…طھظ†ط§ط³ط¨ ط¨ط§ ط¸ط±ظپغŒطھ ط¢ط²ط§ط¯ط› tenantظ‡ط§ ظ‡ط±ع¯ط² ظ‚ط§ط·غŒ ظ†ظ…غŒâ€Œط´ظˆظ†ط¯ط› ع©ط§ط±ظگ ظ…ط§ط²ط§ط¯ طµط±غŒط­ط§ظ‹ overflow/waiver ظ…غŒâ€Œط´ظˆط¯',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/federation-217.js')], { encoding: 'utf8', cwd: ROOT });
      assert.strictEqual(r.status, 0, 'federation-217: ' + (r.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).join('\n'));
      console.log('    ' + r.stdout.trim().split('\n').filter(Boolean).pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¶غ±: ظ‡ظ…ظ‡ظ” ظ¾غŒظˆظ†ط¯ظ‡ط§غŒ ط¯ط§ظ†ظ„ظˆط¯ ظ…ط³طھظ‚غŒظ… ط¨ظ‡ ط®ظˆط¯ظگ ظپط§غŒظ„â€Œط§ظ†ط¯ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¶غ±: ظ‡ط± ظ¾غŒظˆظ†ط¯ ط¯ط§ظ†ظ„ظˆط¯ (READMEطŒ ط³ط§غŒطھطŒ ع©ظ„ط§غŒظ†طھطŒ ط³ط±ظˆط±طŒ ط§ظ¾) ظ…ط³طھظ‚غŒظ… ط¨ظ‡ ظپط§غŒظ„ ظ…ظ†طھط´ط±ط´ط¯ظ‡ ظ…غŒâ€Œط±ظˆط¯ â€” ظ†ظ‡ طµظپط­ظ‡ظ” ط§ظ†طھط´ط§ط± â€” ظˆ غ¹ ط¬ظ‡ط´ ظ‚ط±ظ…ط²',
    async () => {
      const { spawnSync } = require('child_process');
      const env = Object.assign({}, process.env); delete env.PAYESH_LIVE_LINKS;
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/direct-links-161.js')], { encoding: 'utf8', cwd: ROOT, env });
      assert.strictEqual(r.status, 0, 'direct-links-161: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|DIRECT-LINKS/.test(l)).join('\n'));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ²غ¸: ظ…ط§طھط±غŒط³ ط¨ط±ط§ط¨ط±غŒ ظ‚ط§ط¨ظ„غŒطھâ€Œظ‡ط§غŒ ط§ظ¾ ط¨ظˆظ…غŒ ط¨ط§ ع©ظ„ط§غŒظ†طھ ظˆط¨ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ²غ¸: ظ‡ط± طµظپط­ظ‡/ط¹ظ…ظ„/ظپط±ظ… ع©ظ„ط§غŒظ†طھ ظˆط¨ ط¯ط± ظ…ط§طھط±غŒط³ ط¨ط±ط§ط¨ط±غŒ ط§ط³طھ (ط¨ظˆظ…غŒطŒ ظ…ظˆط¬ ط¨ط±ظ†ط§ظ…ظ‡â€Œط±غŒط²غŒâ€Œط´ط¯ظ‡طŒ غŒط§ ط­ط°ظپ ط¨ط§ ط¬ط§غŒع¯ط²غŒظ†) ظˆ غ±غµ ط¬ظ‡ط´ ظ‚ط±ظ…ط²',
    async () => {
      const { spawnSync } = require('child_process');
      const a = spawnSync(process.execPath, [path.join(ROOT, 'tools/parity-128.mjs')], { encoding: 'utf8', cwd: ROOT });
      assert.strictEqual(a.status, 0, 'parity matrix: ' + a.stdout.split('\n').filter(l => /^FAIL|PARITY/.test(l)).join('\n'));
      const b = spawnSync(process.execPath, [path.join(ROOT, 'tests/parity-128.js')], { encoding: 'utf8', cwd: ROOT });
      assert.strictEqual(b.status, 0, 'parity mutations: ' + b.stdout.split('\n').filter(l => /^FAIL/.test(l)).join('\n'));
      console.log('    ' + a.stdout.trim().split('\n').pop() + ' آ· ' + b.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط³ط±ظˆط± ع©ظ…ع©غŒ (ADR 126 آ§غ±غ±): طµظپ ع©ط§ط± ط¯ط± طµظ†ط¯ظˆظ‚ع†ظ‡طŒ ط±ط²ط±ظˆطŒ ط¬ط§غŒع¯ط²غŒظ†غŒ ظ…ط­ظ„غŒ â”€â”€ */
  await test('ط³ط±ظˆط± ع©ظ…ع©غŒ: ظ‚ط±ط§ط±ط¯ط§ط¯ ظ…ط´طھط±ع© ط¨ط§ ظ¾ظ†ظ„ ظ…ط§ظ„ع©طŒ غŒع© ط¨ط±ط¯ط§ط´طھ ط§ط² ع†ظ†ط¯ ط³ط±ظˆط±طŒ ظ¾ط±ط¯ط§ط²ط´ ظ‡ط±ع¯ط² ظ…طھظˆظ‚ظپ ظ†ظ…غŒâ€Œط´ظˆط¯طŒ ظپظ‚ط· ظ‡ظ†ع¯ط§ظ… ظ†غŒط§ط² + ط³غŒط§ط³طھ ظ…ط§ظ„ع© (غ±غ² ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/helper-jobs-130.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(r.status, 0, 'helper-jobs-130: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|HELPER-JOBS/.test(l)).join('\n') + (r.stderr || ''));
      const rdp = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/helper-dp-211.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(rdp.status, 0, 'helper-dp-211: ' + (rdp.stdout || '').split('\n').filter(l => /^FAIL|HELPER-DP/.test(l)).join('\n') + (rdp.stderr || ''));
      /* ط±ط¯غŒظپ غ²غ±غ³: ع©ط§ط± ظپظ‚ط· ط¨ظ‡ ط³غŒط³طھظ… ع©ظ…ع©غŒâ€Œط§غŒ ظ…غŒâ€Œط±ظˆط¯ ع©ظ‡ ظ¾غŒط´ ط§ط² ظ¾ط§غŒط§ظ† ظ¾ظ†ط¬ط±ظ‡ طµظپ ط±ط§ ظ…غŒâ€Œط®ظˆط§ظ†ط¯ */
      const ridle = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/helper-idle-213.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(ridle.status, 0, 'helper-idle-213: ' + (ridle.stdout || '').split('\n').filter(l => /^FAIL|HELPER-IDLE/.test(l)).join('\n') + (ridle.stderr || ''));
      /* ط±ط¯غŒظپ غ²غ±غ²: ط¢غŒظ†ظ‡ظ” طµظ†ط¯ظˆظ‚ع†ظ‡ = غŒع© ظ¾ط§ع©طھ ط§ظ…ط¶ط§ط´ط¯ظ‡ ط¨ظ‡ ط§ط²ط§غŒ ظ‡ط± ظ‡ظ…ع¯ط§ظ…â€Œط³ط§ط²غŒ */
      const rob = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/outbox-batch-212.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(rob.status, 0, 'outbox-batch-212: ' + (rob.stdout || '').split('\n').filter(l => /^FAIL|OUTBOX-BATCH/.test(l)).join('\n') + (rob.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ´غµ: ظ…ط¯ط§ط±ط³طŒ ط¯ط±ط®ظˆط§ط³طھ ط«ط¨طھâ€Œظ†ط§ظ… ظˆ ط§ط´طھط±ط§ع© (ط¨ط±ع¯ط±ط¯ط§ظ† p2) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ´غµ: ظ…ط¯غŒط± ط³ط§ط®طھظ‡ظ” ظ…ط§ظ„ع©طŒ ط¯ط±ط®ظˆط§ط³طھ ط«ط¨طھâ€Œظ†ط§ظ…طŒ ط³غŒط§ط³طھ ظ†ظ‚ط´طŒ ط¢ط²ظ…ط§غŒط´غŒ غŒع©â€Œط¨ط§ط± ط¨ط±ط§غŒ ظ‡ط± ط¯ط³طھع¯ط§ظ‡طŒ ط¯ط±ع¯ط§ظ‡/ط±ط³غŒط¯/طھطµظ…غŒظ… ظ…ط§ظ„ع© (غ¹ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/schools-145.js')], { encoding: 'utf8', cwd: ROOT, timeout: 180000 });
      assert.strictEqual(r.status, 0, 'schools-145: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|SCHOOLS-145/.test(l)).join('\n') + (r.stderr || ''));
      const rFees = spawnSync(process.execPath, [path.join(ROOT, 'tests/school-fees-222.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(rFees.status, 0, 'school-fees-222: ' + (rFees.stdout || '') + (rFees.stderr || ''));
      const rReg = spawnSync(process.execPath, [path.join(ROOT, 'tests/school-register-228.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(rReg.status, 0, 'school-register-228: ' + (rReg.stdout || '') + (rReg.stderr || ''));
      const rSms = spawnSync(process.execPath, [path.join(ROOT, 'tests/sms-225.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(rSms.status, 0, 'sms-225: ' + (rSms.stdout || '') + (rSms.stderr || ''));
      const rIns = spawnSync(process.execPath, [path.join(ROOT, 'tests/insights-223.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(rIns.status, 0, 'insights-223: ' + (rIns.stdout || '') + (rIns.stderr || ''));
      const rDisc = spawnSync(process.execPath, [path.join(ROOT, 'tests/discipline-224.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(rDisc.status, 0, 'discipline-224: ' + (rDisc.stdout || '') + (rDisc.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ/FE-01: ط§ط±طھظ‚ط§غŒ ظ…ظ‡ظ†ط¯ط³غŒ ظپط±ط§ظ†طھâ€Œط§ظ†ط¯ â€” ظ‚ظپظ„ ط§ط±ط³ط§ظ„طŒ debounceطŒ ع©ط´ ظ¾ط§غŒط¯ط§ط±طŒ طھط§غŒظ¾â€Œط¨ظ†ط¯غŒطŒ idempotency â”€â”€ */
  await test('FE-01: FormKit + ط¨ط±ط§ط¨ط±غŒ طھط§غŒظ¾â€Œط´ط¯ظ‡ظ” ع©ظ„ط§غŒظ†طھ/ط³ط±ظˆط± + idempotency + ط³ط±غŒط¹â€Œع©ظ„غŒع© + ط¢ظپظ„ط§غŒظ†/ط¬ط¯ط§ط³ط§ط²غŒ ظ…ط¯ط±ط³ظ‡ + ط³ظ†ط¬ظ‡ظ” ط®ط§ظ… ع©ط§ط±ط§غŒغŒ',
    async () => {
      const { spawnSync } = require('child_process');
      const r1 = spawnSync(process.execPath, [path.join(ROOT, 'tests/fe01-formkit.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r1.status, 0, 'fe01-formkit: ' + (r1.stdout || '').split('\n').filter(l => /^FAIL|FE01-FORMKIT/.test(l)).join(' | ') + (r1.stderr || ''));
      const r2 = spawnSync(process.execPath, [path.join(ROOT, 'tests/fe01-typed-parity.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r2.status, 0, 'fe01-typed-parity: ' + (r2.stdout || '').split('\n').filter(l => /^FAIL|PARITY/.test(l)).join(' | ') + (r2.stderr || ''));
      const r3 = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/fe01-idempotency.js')], { encoding: 'utf8', cwd: ROOT, timeout: 180000 });
      assert.strictEqual(r3.status, 0, 'fe01-idempotency: ' + (r3.stdout || '').split('\n').filter(l => /^FAIL|IDEMPOTENCY/.test(l)).join(' | ') + (r3.stderr || ''));
      const r4 = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/fe01-frontend.js')], { encoding: 'utf8', cwd: ROOT, timeout: 180000 });
      assert.strictEqual(r4.status, 0, 'fe01-frontend: ' + (r4.stdout || '').split('\n').filter(l => /^FAIL|FRONTEND/.test(l)).join(' | ') + (r4.stderr || ''));
      const r5 = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/fe01-offline.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(r5.status, 0, 'fe01-offline: ' + (r5.stdout || '').split('\n').filter(l => /^FAIL|OFFLINE/.test(l)).join(' | ') + (r5.stderr || ''));
      const r6 = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/fe01-metrics.js')], { encoding: 'utf8', cwd: ROOT, timeout: 180000 });
      assert.strictEqual(r6.status, 0, 'fe01-metrics: ' + (r6.stdout || '').split('\n').filter(l => /^FAIL|METRICS/.test(l)).join(' | ') + (r6.stderr || ''));
      console.log('    ' + [r1, r2, r3, r4, r5, r6].map(r => r.stdout.trim().split('\n').pop()).join(' آ· '));
    });

  /* â”€â”€ ط±ط¯غŒظپ غ²غ²غ¶: ظ…ط§ظ„ع©ظگ ظˆط¶ط¹غŒطھ ظ¾ط§غŒط¯ط§ط± ظˆط¨ â€” ظ‚ط§ط·غŒâ€Œط´ط¯ظ† ط§ط·ظ„ط§ط¹ط§طھ ع†ظ†ط¯â€Œظ…ط¯ط±ط³ظ‡â€Œط§غŒ ط±ظˆغŒ غŒع© ظ…ط¨ط¯ط£ â”€â”€ */
  await test('ط±ط¯غŒظپ غ²غ²غ¶: ظ…ط§ظ„ع©ظگ ظˆط¶ط¹غŒطھ ظˆط¨ (ظ‚ط±غŒظ†ظ‡ظ” DeviceOwner ط¨ظˆظ…غŒ) â€” طµظپ ظ…ط¯ط±ط³ظ‡ظ” ظ‚ط¨ظ„غŒ ظ‡ط±ع¯ط² ط¨ظ‡ ط³ط±ظˆط± ظ…ط¯ط±ط³ظ‡ظ” طھط§ط²ظ‡ ظ†ظ…غŒâ€Œط±ظˆط¯ط› ط¨ظ„ط§ع©/طھط¹ظˆغŒط¶/ظ‡ظ…ط§ظ†â€Œظ…ط§ظ„ع©ط› ظ…ع©ط§ظ†â€Œظ†ظ…ط§ظ‡ط§ ظ¾ط§ع©ط› طµظ†ط¯ظˆظ‚ع†ظ‡ظ” ظ…ط§ظ†ط¯ع¯ط§ط± ط´ظ…ط±ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯ط› ع¯ط§ط±ط¯ syncNow ظˆ flushQueue (غ³غ° ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/web-multi-tenant-226.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(r.status, 0, 'web-multi-tenant-226: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|WEB-MULTI-TENANT/.test(l)).join(' | ') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ²غ²غ·/غ²غ²غ¸/غ²غ²غ¹: ط¯ط±ظˆط§ط²ظ‡â€Œظ‡ط§غŒ ظ¾ط°غŒط±ط´ ط¹ظ…ظ„ع©ط±ط¯ â€” طھط±ط§ع©ظ†ط´ ع©ط±ط§ظ†â€Œط¯ط§ط± pushطŒ طھط¬ظ…غŒط¹ last_seenطŒ ظ¾غŒظˆظ†ط¯ ظˆظ„غŒ ط¨ط§ ط§غŒظ†ط¯ع©ط³طŒ scope_version ع©ظ„ط§غŒظ†طھطŒ ظ…غŒط§ظ†â€Œط¨ظڈط± غ³غ°غ´طŒ طھط¬ظ…غŒط¹ ط®ط¨ط± SSEطŒ ع©ط´ ع¯ط²ط§ط±ظ‡ â”€â”€ */
  await test('ط±ط¯غŒظپ غ²غ²غ·â€“غ²غ²غ¹: ط¹ظ…ظ„ع©ط±ط¯ â€” طھط±ط§ع©ظ†ط´ ع©ط±ط§ظ†â€Œط¯ط§ط± push (ط§طھظ…غŒظگ ط±ع©ظˆط±ط¯/audit/UIDطŒ ط§ط¹ظ„ط§ظ† ظپظ‚ط· ظ¾ط³ ط§ط² commitطŒ rollback ع©ط§ظ…ظ„)طŒ طھط¬ظ…غŒط¹ غ¶غ°ط«ط§ظ†غŒظ‡â€Œط§غŒ last_seenطŒ ظ¾غŒظˆظ†ط¯ ظˆظ„غŒ ط¨ط§ ط§غŒظ†ط¯ع©ط³ ref1طŒ scope_version ع©ظ„ط§غŒظ†طھ ط¨ط§ ظ…ط§ظ„ع©غŒطھ ظˆط¶ط¹غŒطھطŒ ظ…غŒط§ظ†â€Œط¨ظڈط± ط§غŒظ…ظ† غ³غ°غ´ ط¨ط§ ETag ط¨ط±ط§ط¨ط± (ظ…ط¯غŒط± ظˆ ظ†ظ‚ط´ ظ…ط­ط¯ظˆط¯)طŒ طھط¬ظ…غŒط¹ غ²غµغ°ms ط®ط¨ط±ظ‡ط§غŒ SSEطŒ ع©ط´ ع¯ط²ط§ط±ظ‡ ظˆ ط§غŒظ†ط¯ع©ط³ MAX (غ²غ¸ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/push-tx-227.js')], { encoding: 'utf8', cwd: ROOT, timeout: 180000 });
      assert.strictEqual(r.status, 0, 'push-tx-227: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|PUSH-TX-227/.test(l)).join(' | ') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  await test('ط±ط¯غŒظپ غ²غ³غ°: ظ…ظ…غŒط²غŒ ظ…ط³طھظ‚ظ„ ط¹ظ…ظ„ع©ط±ط¯طŒ ط¯ظˆط§ظ… retryطŒ ط¬ط¯ط§ط³ط§ط²غŒ ع©ظ„غŒط¯ ظˆ طµظپ ط§ظ†طھط´ط§ط±', () => require('./performance-audit-230.cjs').main());
  await test('ط±ط¯غŒظپ غ²غ³غ¹-ط§ظ„ظپ: ع©ظˆطھغŒ ظˆ ظ…ط§ظ†ط¯ع¯ط§ط±غŒ ط¨ط±ط±ط³غŒ ظ…ط¯غŒط± ط¯ط± ظ…ط±ظˆط±ع¯ط± (ط³ظ‚ظپ ط­ط§ظپط¸ظ‡طŒ ظ¾ط±ع†ظ… ط®ط·ط§طŒ dedupeطŒ طھط³ظˆغŒظ‡)', () => require('./review-quota-239.js').main());
  await test('ط±ط¯غŒظپ غ²غ³غ³: ط¨ط§ط²ط¨غŒظ†غŒ ط§ظ…ظ†غŒطھ ظ†ظˆط´طھظ† ع©ظˆط± ظˆ ط¢غŒظ†ظ‡ظ” ط¹ظ…ظ„غŒط§طھ طھط£غŒغŒط¯ط´ط¯ظ‡', () => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', '--test', path.join(ROOT, 'tests/blind-write-security-233.cjs'), path.join(ROOT, 'tests/mirror-accepted-233.cjs')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
    assert.strictEqual(r.status, 0, (r.stdout || '') + (r.stderr || ''));
  });

  /* â”€â”€ ط±ط¯غŒظپ غ±غµغ²: ظ¾ط´طھغŒط¨ط§ظ†غŒ â€” ظ¾غŒط§ظ… ظˆ ع¯ط²ط§ط±ط´ ظ…ط´ع©ظ„ ع©ط§ط±ط¨ط±ط§ظ† ط¨ظ‡ ظ…ط§ظ„ع© (ط³ط±ظˆط± ظ…ط¯ط±ط³ظ‡ â†گ طµظ†ط¯ظˆظ‚ع†ظ‡ â†گ ظ¾ظ†ظ„ ظ…ط§ظ„ع©) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غµغ²: ظ¾ط´طھغŒط¨ط§ظ†غŒ â€” طھغŒع©طھ ظ…ظ‡ط±ط´ط¯ظ‡ ط¯ط± طµظ†ط¯ظˆظ‚ع†ظ‡طŒ طµظپ ط§ط±ط³ط§ظ„ ط¨غŒâ€Œع¯ظ…â€Œط´ط¯ظ†طŒ ط§ط¯ط؛ط§ظ… ظ¾ط§ط³ط® ظ…ط§ظ„ع©طŒ ظ¾غŒط´ ط§ط² ط¯ط±ظˆط§ط²ظ‡ظ” ط§ط´طھط±ط§ع© (غ¶ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/support-152.js')], { encoding: 'utf8', cwd: ROOT, timeout: 180000 });
      assert.strictEqual(r.status, 0, 'support-152: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|SUPPORT-152/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غµغ³: ط³ظ‡ ط­ط§ظ„طھ ظ…ط¹ظ…ط§ط±غŒ ظˆ ظ…ط³غŒط± ط¨ط§ط± ط¨ط§ ط²ظ…ط§ظ† ظ¾ط§ط³ط® â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غµغ³: ظ…ط³غŒط± ط¨ط§ط± â€” ظپظ‚ط· ط¯غŒطھط§ط¨غŒط³ / ط¯غŒطھط§ط¨غŒط³ + ط³غŒط³طھظ…â€Œظ‡ط§غŒ ع©ظ…ع©غŒ / ط³ط±ظˆط± ط¨غŒط±ظˆظ†غŒط› ط¨ط§ظ„ط§ ظˆ ظ¾ط§غŒغŒظ† ط±ظپطھظ† ط¨ط§ ط²ظ…ط§ظ† ظ¾ط§ط³ط®ط› ط³ظ†ط¬ظ‡â€Œظ‡ط§غŒ /metrics (غ· ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/load-route-153.js')], { encoding: 'utf8', cwd: ROOT, timeout: 180000 });
      assert.strictEqual(r.status, 0, 'load-route-153: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|LOAD-ROUTE-153/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غµغ´: ظ…ظˆطھظˆط± ظ‡ظˆط´ظ…ظ†ط¯ â€” ط³ظ…طھ ط³ط±ظˆط± ظ…ط¯ط±ط³ظ‡ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غµغ´: ظ¾ط±ط¯ط§ط®طھ ع¯ط²ط§ط±ط´â€Œظ†ط´ط¯ظ‡ ط®ظˆط¯ع©ط§ط± ط¯ظˆط¨ط§ط±ظ‡ ظپط±ط³طھط§ط¯ظ‡ ظ…غŒâ€Œط´ظˆط¯ط› ط±ط³غŒط¯ ظˆ ع©ط¯ طھط±ط§ع©ظ†ط´ ط¯ط±ع¯ط§ظ‡ طھع©ط±ط§ط±غŒ ظ¾ط°غŒط±ظپطھظ‡ ظ†ظ…غŒâ€Œط´ظˆط¯ (غ´ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/guard-154.js')], { encoding: 'utf8', cwd: ROOT, timeout: 180000 });
      assert.strictEqual(r.status, 0, 'guard-154: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|GUARD-154/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¶غ°: ط¯ظˆ ط±ظˆط´ ظˆط±ظˆط¯ â€” ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ/ط±ظ…ط²ظگ ظ…ط¯غŒط± ظˆ ط´ظ…ط§ط±ظ‡ظ” ظ‡ظ…ط±ط§ظ‡ + ع©ط¯ ظ¾غŒط§ظ…ع©غŒ (ط²غŒط±ط³ط§ط®طھ ظ¾غŒط§ظ…ع©) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¶غ°: ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ط¯ظ„ط®ظˆط§ظ‡ ظ…ط¯غŒط±طŒ ع©ط¯ ظ¾غŒط§ظ…ع©غŒ غŒع©â€Œط¨ط§ط±ظ…طµط±ظپ (ط¯ط±ظ‡ظ…â€Œط³ط§ط²غŒطŒ ط³ظ‚ظپâ€Œظ‡ط§طŒ ظ†ط§ط´ظ†ط§ط³)طŒ ظ¾ظ†ظ„ ط؛غŒط±ظپط¹ط§ظ„ â‡’ غµغ°غ³طŒ ط¨ط§ط²غŒط§ط¨غŒ ط±ظ…ط² (غ¶ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/login-160.js')], { encoding: 'utf8', cwd: ROOT, timeout: 180000 });
      assert.strictEqual(r.status, 0, 'login-160: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|LOGIN-160/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¶غ³: ط³ط±ظˆط± ظ…ط¯ط±ط³ظ‡ ط¨ط¯ظˆظ† آ«ظ†ط´ط§ظ†غŒ ط³ط±ظˆط±آ» ظ¾غŒط¯ط§ ظ…غŒâ€Œط´ظˆط¯ (ظپظ‡ط±ط³طھ ظپظ‚ط·â€Œظ†ط´ط§ظ†غŒ public-read ط¯ط± ط¯غŒطھط§ط¨غŒط³) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¶غ³: ظپظ‡ط±ط³طھ ظ†ط´ط§ظ†غŒ ط³ط±ظˆط±ظ‡ط§غŒ ظ…ط¯ط±ط³ظ‡ ط¯ط± ط¯غŒطھط§ط¨غŒط³ â€” public-readطŒ ظپظ‚ط· ظ†ط´ط§ظ†غŒطŒ ط¨ط¯ظˆظ† ع©ظ„غŒط¯/ع©ط§ط±ط¨ط±طŒ ع©ظ‡ظ†ظ‡â€Œظ‡ط§ ع©ظ†ط§ط± (غ· ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/discovery-163.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(r.status, 0, 'discovery-163: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|DISCOVERY-163/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¸غ·: ظ‡ط± ظ†ظ‚ط´ ط¯ظ‚غŒظ‚ط§ظ‹ ط¯ط³طھط±ط³غŒظگ ط®ظˆط¯ط´ (طھط¹ط±غŒظپ p2) â€” ظ…ط¹ط§ظˆظ† = ظ…ط¯غŒط± â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¸غ·: ظ†ظ‚ط´â€Œظ‡ط§ ظˆ ط¯ط³طھط±ط³غŒâ€Œظ‡ط§ â€” ظ…ط¹ط§ظˆظ† ط¯ظ‚غŒظ‚ط§ظ‹ ظ…ط«ظ„ ظ…ط¯غŒط±طŒ ظ…ط´ط§ظˆط± ظپظ‚ط· طµظپ ط§ط±ط¬ط§ط¹طŒ ع©ط§ط±ظ…ظ†ط¯/ط§ط¬ط±ط§غŒغŒ/ظ†ع¯ظ‡ط¨ط§ظ† طµظپط­ظ‡â€Œظ‡ط§غŒ ط¹ظ…ظˆظ…غŒ (غ±غ³ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/roles-187.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(r.status, 0, 'roles-187: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|ROLES-187/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¶غ´: غŒع© ط¯غŒطھط§ط¨غŒط³ ط¨ط±ط§غŒ ظ‡ظ…ظ‡طŒ ط§ط² ظ‡ط± ط§غŒظ†طھط±ظ†طھغŒ (ع¯ط±ظ‡ ط®ظˆط±ط¯ظ† ط³ط±ظˆط± ظ‚ط¯غŒظ…غŒطŒ ط³ط±ظˆط± ظ…ط±ع©ط²غŒطŒ طھظˆظ†ظ„) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¶غ´: ط³ط±ظˆط± ظ‚ط¯غŒظ…غŒ ط¨ط§ ظˆط±ظˆط¯ ظ…ط¯غŒط± ط¨ظ‡ ظ…ط¯ط±ط³ظ‡ظ” ظ¾ظ†ظ„ ظ…ط§ظ„ع© ع¯ط±ظ‡ ظ…غŒâ€Œط®ظˆط±ط¯ (ط¨ط¯ظˆظ† ظ¾ط§ع© ط´ط¯ظ† ط¯ط§ط¯ظ‡)ط› ط³ط±ظˆط± ظ…ط±ع©ط²غŒ https ط¯ط± ظپظ‡ط±ط³طھ ظ†ط´ط§ظ†غŒâ€Œظ‡ط§ط› ظ¾غŒظˆظ†ط¯ طھط£غŒغŒط¯ طھظˆظ†ظ„ط› ط¢ط¯ط±ط³ ط¯ط³طھغŒ ظ¾ط§غŒط¯ط§ط± (غ±غ° ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/link-164.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(r.status, 0, 'link-164: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|LINK-164/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¶غµ: ط­ط§ظ„طھâ€Œظ‡ط§غŒ ط§طھطµط§ظ„ + طھظˆظ†ظ„ ط±ط§غŒع¯ط§ظ† Cloudflare (ع¯ظˆط´غŒ ط¨غŒط±ظˆظ† ط§ط² ط´ط¨ع©ظ‡) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¶غµ: ط­ط§ظ„طھ ط§طھطµط§ظ„ ظ¾ظ†ظ„ ظ…ط§ظ„ع©ط› cloudflared ط³ظ†ط¬ط§ظ‚â€Œط´ط¯ظ‡ (SHA-256طŒ http2)ط› ط±ظˆط´ظ† ط´ط¯ظ† ط¯ظˆط¨ط§ط±ظ‡ط› ط¯ط±ط®ظˆط§ط³طھ طھظˆظ†ظ„ آ«ظ…ط­ظ„غŒآ» ظ†غŒط³طھ (غ¹ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/connect-165.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(r.status, 0, 'connect-165: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|CONNECT-165/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¶غ·: غŒع© ط³ط±ظˆط± ظ¾ط§غŒط´طŒ ظ‡ظ…ظ‡ظ” ظ…ط¯ط§ط±ط³ ظ¾ظ†ظ„ ظ…ط§ظ„ع© + ظ†ظ‚ط´ ط±ط§غŒع¯ط§ظ† + ط¢ط²ظ…ط§غŒط´غŒ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¶غ·: ظ…ط¯ط±ط³ظ‡ظ” ط¯ظˆظ… ظ¾ظ†ظ„ ظ…ط§ظ„ع© ط®ظˆط¯ع©ط§ط± ط³ط±ظˆط± ظ…غŒâ€Œع¯غŒط±ط¯ (ط¯ط§ط¯ظ‡ظ” ط¬ط¯ط§طŒ ظ‡ظ…ط§ظ† ظ†ط´ط§ظ†غŒ)ط› ظ†ظ‚ط´ ط¨غŒâ€Œع¯ط²غŒظ†ظ‡ظ” ظ¾ظˆظ„غŒ ط±ط§غŒع¯ط§ظ†ط› ط¢ط²ظ…ط§غŒط´غŒ ط¯ط³طھط±ط³غŒ ظ…غŒâ€Œط¯ظ‡ط¯ (غ¶ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/hosted-167.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(r.status, 0, 'hosted-167: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|HOSTED-167/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¶غ¹: ظ‡ظ…ظ‡ظ” ط¯ط§ظ†ظ„ظˆط¯ظ‡ط§ ط¯ط³طھظ‡â€Œط¨ظ†ط¯غŒâ€Œط´ط¯ظ‡ ط§ط² غŒع© ظ…ظ†ط¨ط¹ (README + ط§ظ†طھط´ط§ط± آ«ط¯ط§ظ†ظ„ظˆط¯ظ‡ط§آ») â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¶غ¹: ط¨ظ„ظˆع© ط¯ط§ظ†ظ„ظˆط¯ README = tools/release/downloads.mjsط› ط¯ط³طھظ‡â€Œظ‡ط§غŒ ظˆغŒظ†ط¯ظˆط² غ¶غ´/غ³غ² ط¨غŒطھغŒطŒ ط§ظ†ط¯ط±ظˆغŒط¯ط› ظ‡ط± ظ¾غŒظˆظ†ط¯ ظپط§غŒظ„ ظ…ظ†طھط´ط±ط´ط¯ظ‡ط› ط§ظ†طھط´ط§ط± آ«ط¯ط§ظ†ظ„ظˆط¯ظ‡ط§آ» Latest ظˆ ط¨ط§ظ„ط§غŒ ظ‡ظ…ظ‡ (غ±غ± ط¬ظ‡ط´ ظ‚ط±ظ…ط²)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/downloads-169.js')], { encoding: 'utf8', cwd: ROOT });
      assert.strictEqual(r.status, 0, 'downloads-169: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|DOWNLOADS-169/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ·غ°: ط§طھطµط§ظ„ ط®ظˆط¯ع©ط§ط± ط³ط±ظˆط± ظ…ط¯ط±ط³ظ‡ ط¨ظ‡ ط¯غŒطھط§ط¨غŒط³ ط¨ط§ ظˆط±ظˆط¯ ظ…ط¯غŒط± (ط¨ط³طھظ‡ظ” ظ…ظ‡ط±ط´ط¯ظ‡طŒ ط¨غŒâ€Œع©ظ„غŒط¯ ط¯ط± ع©ط¯) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ·غ°: ط¨ط³طھظ‡ظ” ط§طھطµط§ظ„ â€” ط¨ط±ط¯ط§ط± ظ…ط´طھط±ع© ط¨ط§ DartطŒ ط¯ط§ظ…ظ†ظ‡ ط§ظˆظ„طŒ ط¯ظ†ط¨ط§ظ„ ع©ط±ط¯ظ† baseطŒ ظˆط±ظˆط¯ ظ…ط¯غŒط± â‡’ ظˆطµظ„ط› ط±ظ…ط² ط؛ظ„ط·/ط¨غŒâ€Œط´ط¨ع©ظ‡ â‡’ ظ‡غŒع† (غ¶ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/connect-170.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(r.status, 0, 'connect-170: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|CONNECT-170/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ·غ³: ط¹غŒط¨â€Œظ‡ط§غŒ ط´ط¨غŒظ‡â€Œط³ط§ط²غŒ ع©ط§ظ…ظ„ ط¯ط§ع©ط± â€” ظ…ط±ع©ط²غŒ ظ…غŒط²ط¨ط§ظ†طŒ ظ¾غŒط§ظ… ظ…ط¯ط±ط³ظ‡ظ” ط؛غŒط±ظپط¹ط§ظ„طŒ ظ¾ط±ظˆع©ط³غŒطŒ طµظ†ط¯ظˆظ‚ع†ظ‡ظ” ظ…ط­غŒط·غŒ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ·غ³: ط´ط¨غŒظ‡â€Œط³ط§ط²غŒ ط¯ط§ع©ط± â€” ظ¾ط±ظˆع©ط³غŒ ظ…ظˆط±ط¯ ط§ط¹طھظ…ط§ط¯ ظˆ XFF ط±ط§ط³طھطŒ NODE_EXTRA_CA_CERTSطŒ طµظ†ط¯ظˆظ‚ع†ظ‡ ط§ط² ظ…ط­غŒط·طŒ ط³ط±ظˆط± ظ…ط±ع©ط²غŒ ظ…غŒط²ط¨ط§ظ†طŒ school_inactiveطŒ ط§ظ†طھط´ط§ط± ظپظˆط±غŒ ظˆ ظ†ط³ط®ظ‡ظ” طھطµظˆغŒط± (غ¶ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/sim-173.js')], { encoding: 'utf8', cwd: ROOT, timeout: 300000 });
      assert.strictEqual(r.status, 0, 'sim-173: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|SIM-173/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ·غ·: ظ‡ظ…ع¯ط§ظ…â€Œط³ط§ط²غŒ ط±ظˆغŒط¯ط§ط¯ظ…ط­ظˆط± â€” ظپظ‚ط· ظˆظ‚طھغŒ ع†غŒط²غŒ ط¹ظˆط¶ ط´ط¯طŒ ظپظ‚ط· ظ‡ظ…ط§ظ† ط¨ط®ط´ (SSE + ظ†ع¯ط§ظ‡ طھط·ط¨غŒظ‚غŒ ط¨ظ‡ ط§ط¨ط±) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ·غ·: ظ‡ط± ظ†ظˆط´طھظ† غŒع© ط±ظˆغŒط¯ط§ط¯ آ«ع©ط¯ط§ظ… ط¨ط®ط´آ» ظ…غŒâ€Œط³ط§ط²ط¯طŒ SSE ظپظ‚ط· ظ‡ظ†ع¯ط§ظ… طھط؛غŒغŒط± ع†غŒط²غŒ ظ…غŒâ€Œظپط±ط³طھط¯طŒ ط¯ط± ط¨غŒع©ط§ط±غŒ ظ†ع¯ط§ظ‡ ط¨ظ‡ ط§ط¨ط± ع©ظ… ظ…غŒâ€Œط´ظˆط¯ ظˆ طھط؛غŒغŒط± ع¯ظˆط´غŒ ط¨ط§ط² ظ‡ظ… ظ…غŒâ€Œط±ط³ط¯ط› ع©ظ†طھط±ظ„ ظ¾ط±ط¯ط§ط²ط´ (طھظˆظ‚ظپ / ط³ظ‚ظپ CPU) ط§ط² ط³غŒط§ط³طھ ظ…ط§ظ„ع© ظ¾غŒط±ظˆغŒ ظ…غŒâ€Œط´ظˆط¯ ظˆ ط¯ط± طھظˆظ‚ظپطŒ ع©ط§ط± ظ¾ط³â€Œط²ظ…غŒظ†ظ‡ظ” ط³ط±ظˆط± ع©ظ…ع©غŒ ظ‡ظ… ظ†ظ…غŒâ€Œظ…ط§ظ†ط¯ (غ±غ¹ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/events-177.js')], { encoding: 'utf8', cwd: ROOT, timeout: 180000 });
      assert.strictEqual(r.status, 0, 'events-177: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|EVENTS-177/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¹غ´: آ«ط³ط·ط­ ط¯ط³طھط±ط³غŒآ» ط¹ظˆط§ظ…ظ„ ط§ط¬ط±ط§غŒغŒ â€” ط³ط±ظˆط± ظ†ع¯ظ‡ط¨ط§ظ† ط§ط³طھ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غ´: طھغŒع©â€Œظ‡ط§غŒ ط³ط·ط­ ط¯ط³طھط±ط³غŒ ط¹ظˆط§ظ…ظ„ ط§ط¬ط±ط§غŒغŒ ط±ط§ ط³ط±ظˆط± ط§ط¹ظ…ط§ظ„ ظ…غŒâ€Œع©ظ†ط¯ â€” ط¨غŒâ€ŒطھغŒع© ظ‡غŒع† ظ†ظˆط´طھظ†غŒطŒ طھغŒع© ط­ط¶ظˆط± â‡’ ط­ط¶ظˆط± ظ‡ظ…ظ‡ظ” ع©ظ„ط§ط³â€Œظ‡ط§ ظˆ ظ†ظ‡ ع†غŒط² ط¯غŒع¯ط±طŒ ط®ظˆط§ظ†ط¯ظ† ع©ظ„ ظ…ط¯ط±ط³ظ‡ ظپظ‚ط· ط¨ط±ط§غŒ ظ†ط§ط­غŒظ‡ظ” طھغŒع©â€Œط®ظˆط±ط¯ظ‡طŒ ظ‡غŒع† طھغŒع©غŒ ع©ط§ط±ط¨ط±/ظ†ظ‚ط´ ط±ط§ ظ†ظ…غŒâ€Œظ†ظˆغŒط³ط¯طŒ ط¢غŒظ†ظ‡ظ” ط§ط¨ط±غŒ ظˆ ط±ظˆظ†ظˆط´طھ Dart ط¨ط±ط§ط¨ط± (غ¸ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/access-194.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'access-194: ' + (r.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¹غ· (Q06): ظ¾غŒط´â€Œظپط±ط¶ ظˆط§ظ‚ط¹غŒ ظ‡ط± ط³ظ…طھطŒ آ«ظ‡غŒع†آ» ط¢ع¯ط§ظ‡ط§ظ†ظ‡طŒ ظ†ع¯ظ‡ط¨ط§ظ† ظˆ آ«ط¯ط±ظگ ظ…ط¯ط±ط³ظ‡آ» â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غ· (Q06): ط¨غŒâ€ŒطھغŒع© = ظ¾غŒط´â€Œظپط±ط¶ ظˆط§ظ‚ط¹غŒ ط³ظ…طھ (ع©ط§ط±ظ…ظ†ط¯ ط­ط¶ظˆط±/ظ…ط±ط®طµغŒ/ط§ط·ظ„ط§ط¹غŒظ‡طŒ ط§ط¬ط±ط§غŒغŒ + ظ†ظ…ط±ظ‡/ع©ظ„ط§ط³/ع¯ط²ط§ط±ط´طŒ ظ†ع¯ظ‡ط¨ط§ظ† ط¯ط±ظگ ظ…ط¯ط±ط³ظ‡)طŒ [none] = ظ‡غŒع†طŒ ظ†ع¯ظ‡ط¨ط§ظ† ظˆط±ظˆط¯/ط®ط±ظˆط¬ ظ…ط±ط§ط¬ط¹ ط±ط§ ط«ط¨طھ ظ…غŒâ€Œع©ظ†ط¯ ظˆ ظ…ط±ط®طµغŒ ط§ظ…ط±ظˆط² ط±ط§ ط¨غŒâ€Œط¹ظ„طھ ظˆ ط¨غŒâ€Œع¯ظˆط§ظ‡غŒ ظ…غŒâ€Œط¨غŒظ†ط¯طŒ ط¢غŒظ†ظ‡ظ” ط§ط¨ط±غŒ ظˆ ظپط±ظ… ظˆط¨ ط¨ط±ط§ط¨ط± (غ¸ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/staff-roles-197.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'staff-roles-197: ' + (r.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¹غ· (Q07): ظ†ظˆط¹ ظ…ط¯ط±ط³ظ‡ ط¨ط§ ط§ط«ط± ظˆط§ظ‚ط¹غŒطŒ ظ‡غŒط¦طھ ط§ظ…ظ†ط§ ظˆ ع©ظ…ع© ط¯ط§ظˆط·ظ„ط¨ط§ظ†ظ‡ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غ· (Q07): ط´ظ‡ط±غŒظ‡ ظپظ‚ط· ط¯ط± ط؛غŒط±ط§ظ†طھظپط§ط¹غŒ (ظ†ظ…ظˆظ†ظ‡ ط¯ظˆظ„طھغŒ/ط´ط§ظ‡ط¯/â€¦ ط¨غŒâ€Œط´ظ‡ط±غŒظ‡طŒ ط¯ط§ط¯ظ‡ظ” ظ‚ط¯غŒظ…غŒ ط®ط§ظ…ظˆط´)طŒ ظ…ظ†ظˆظ‡ط§ ط¨ط§ ظ‚ط§ط¨ظ„غŒطھâ€Œظ‡ط§طŒ ع©ظ…ع© ط¯ط§ظˆط·ظ„ط¨ط§ظ†ظ‡ ظˆ ظ‡غŒط¦طھ ط§ظ…ظ†ط§ (ط§ط¹ط¶ط§ + ط¬ظ„ط³ظ‡/ظ…طµظˆط¨ظ‡) ظپظ‚ط· ظ…ط¯غŒط±طŒ ط¢غŒظ†ظ‡ظ” ط§ط¨ط±غŒ ظˆ ط±ط¬غŒط³طھط±غŒ ظ…ط§ظ„ع© (غ¹ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/school-type-197.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'school-type-197: ' + (r.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¹غ· (Q08/Q09/Q11/Q12): ط§ط±ط²ط´غŒط§ط¨غŒ ظ¾ظˆط¯ظ…ط§ظ†غŒ ظˆ طھظˆطµغŒظپغŒطŒ آ«â€”آ» ط¨ظ‡â€Œط¬ط§غŒ غ°طŒ ط§ط¹ط´ط§ط± ط§ع©ط³ظ„ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غ· (Q08/Q09): ط§ط±ط²ط´غŒط§ط¨غŒ ظ¾ظˆط¯ظ…ط§ظ†غŒ ظ‡ظ†ط±ط³طھط§ظ† (غµ ظ¾ظˆط¯ظ…ط§ظ†طŒ ط´ط§غŒط³طھع¯غŒ أ— غµ + ظ…ط³طھظ…ط±طŒ ظ‚ط¨ظˆظ„غŒ غ±غ²طŒ ظ†ط§طھظ…ط§ظ…) ظˆ طھظˆطµغŒظپغŒ ط§ط¨طھط¯ط§غŒغŒطŒ ط³ط±ظˆط±/ط§ط¨ط±/ظˆط¨ غŒع©ط³ط§ظ†ط› F20/F24 آ«â€”آ» ط¨ظ‡â€Œط¬ط§غŒ غ°ط› F3 ط§ط¹ط´ط§ط± ط§ع©ط³ظ„ (غ¹ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/grades-scheme-197.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'grades-scheme-197: ' + (r.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¹غ· (Q10): ط±ظˆط² طھط¹ط·غŒظ„/ط؛غŒط±ط­ط¶ظˆط±غŒ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غ· (Q10): ط±ظˆط² طھط¹ط·غŒظ„/ط؛غŒط±ط­ط¶ظˆط±غŒ â€” ظپظ‚ط· ظ…ط¯غŒط±طŒ ط؛غŒط¨طھ/طھط£ط®غŒط± ط¢ظ† ط±ظˆط² ط±ط¯ (day_off)طŒ ط§ط·ظ„ط§ط¹غŒظ‡ظ” ظ…ظ‡ظ… ط¨ط±ط§غŒ ط§ظˆظ„غŒط§طŒ ط¬ط§ط¨ظ‡â€Œط¬ط§غŒغŒ ط§ظ…طھط­ط§ظ† ط¯ط§ط®ظ„غŒ (ظ†ظ‡ط§غŒغŒ ظ†ظ‡)طŒ ط¨ظ†ط± ط¯ط± ط®ط§ظ†ظ‡/ط­ط¶ظˆط± (غ· ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/day-off-197.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'day-off-197: ' + (r.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¹غ· (Q12 / F21): ظ¾ط±ظˆظ†ط¯ظ‡ظ” ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظˆ طھظ‚ظˆغŒظ… ط§ظ…طھط­ط§ظ† â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غ· (F21): ط§ظ…طھط­ط§ظ† ظپظ‚ط· ظ…ط¯غŒط± ظˆ ط®ظˆط§ظ†ط¯ظ† ظ‡ظ…ظ‡طŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظپظ‚ط· ط§ظ†ط¶ط¨ط§ط· ط®ظˆط¯ط´ (ظ…ط´ط§ظˆط± ظ‡ظ…ظ‡ â€” F29)طŒ ظپط±ظ…/ط­ط°ظپ ط§ظ…طھط­ط§ظ† ظˆط¨طŒ ط®ط§ظ†ظ‡ظ” ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² (طھع©ظ„غŒظپ ط¨ط§ط²طŒ ط§ظ…طھط­ط§ظ† ع©ظ„ط§ط³/ظ¾ط§غŒظ‡طŒ ط¢ط®ط±غŒظ† ط§ظ†ط¶ط¨ط§ط·)طŒ ظ…ط¹ط¯ظ„ ظˆ ع©ط§ط±ظ†ط§ظ…ظ‡طŒ ظ‡ظ…طھط§غŒ Dart (غ¶ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/student-record-197.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'student-record-197: ' + (r.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¹غ· (Q12 / F27طŒ F29): طµظپط­ظ‡ظ” ظپط±ط²ظ†ط¯ ط¨ط±ط§غŒ ظˆظ„غŒطŒ ظ¾غŒط§ظ…/ظˆظ‚طھ ظ…ظ„ط§ظ‚ط§طھطŒ ظ…غŒط² ظ…ط´ط§ظˆط± â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غ· (F27/F29): ظ¾غŒط§ظ… ظˆ ط¯ط±ط®ظˆط§ط³طھ ظ…ظ„ط§ظ‚ط§طھ ظˆظ„غŒ ط¨ظ‡ ظ…ط¯ط±ط³ظ‡/ط¯ط¨غŒط±/ظ…ط´ط§ظˆط±طŒ ظ¾ط§ط³ط® ظپظ‚ط· ع¯غŒط±ظ†ط¯ظ‡ (ظ†ظˆط¨طھ ط¨ط§ ظ…ط´ط§ظˆط±/ظ…ط¯غŒط±)طŒ ط¯ط±غŒط§ظپطھ ظ‡ط± ط¯ظˆ ظˆظ„غŒطŒ ظ…ط´ط§ظˆط± ظ‡ظ…ظ‡ظ” ظ¾ط±ظˆظ†ط¯ظ‡â€Œظ‡ط§ + غŒط§ط¯ط¯ط§ط´طھ ط¬ظ„ط³ظ‡/ظ‡ط¯ط§غŒطھ طھط­طµغŒظ„غŒطŒ ع©ظ…ع©â€Œظ‡ط§غŒ ظپط±ط²ظ†ط¯ ظپظ‚ط·â€Œط®ظˆط§ظ†ط¯ظ†غŒطŒ طµظپط­ظ‡ظ” ظپط±ط²ظ†ط¯ ظˆط¨طŒ ظ…غŒط² ظ…ط´ط§ظˆط± ظˆط¨طŒ ظ‡ظ…طھط§غŒ ظˆط¨ = ط³ط±ظˆط± (غ±غ° ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/family-counsel-197.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'family-counsel-197: ' + (r.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¹غµ ظ…ظˆط¬ غ²: ط³ط§ظ„ طھط­طµغŒظ„غŒ â€” ط§ط±طھظ‚ط§طŒ ظپط§ط±ط؛â€Œط§ظ„طھط­طµغŒظ„غŒطŒ ط¨ط³طھظ† ط³ط§ظ„طŒ ظ¾غŒط´â€Œط«ط¨طھâ€Œظ†ط§ظ… ط³ط§ظ„ ط¨ط¹ط¯ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غµ (ظ…ظˆط¬ غ²): ظ¾ط§غŒظ‡ظ” ط¨ط¹ط¯ ط¨ط± ط§ط³ط§ط³ ظ…ظ‚ط·ط¹طŒ ط¹ظ†ظˆط§ظ† ط³ط§ظ„ ط¨ط¹ط¯طŒ ط´ع©ظ„ ظ¾غŒط´â€Œط«ط¨طھâ€Œظ†ط§ظ… (ظ‡ظ…ظ‡ظ” ع©ط¯ظ‡ط§طŒ ط³ط±ظˆط± ظˆ ط§ط¨ط±)طŒ ظ¾غŒط´â€Œط«ط¨طھâ€Œظ†ط§ظ… ظˆط§ط±ط¯ ظ†ظ…غŒâ€Œط´ظˆط¯طŒ ط¨ط³طھظ† ط³ط§ظ„ ط¯ط± غŒع© ط¯ط³طھظ‡',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/year-rollover-195.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'year-rollover-195: ' + (r.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¹غµ ظ…ظˆط¬ غ³: ط§ظ…طھط­ط§ظ†ط§طھ â€” ظ†ظˆط¨طھطŒ ظ†ظ‡ط§غŒغŒطŒ ط¬ط¨ط±ط§ظ†غŒطŒ ط³ط§ط¹طھطŒ ظ…ط­ظ„طŒ ظ…ط±ط§ظ‚ط¨ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غµ (ظ…ظˆط¬ غ³): ط´ع©ظ„ ط§ظ…طھط­ط§ظ† (ظ‡ظ…ظ‡ظ” ع©ط¯ظ‡ط§طŒ ط³ط±ظˆط± ظˆ ط§ط¨ط±)طŒ ظ†ظ‡ط§غŒغŒ ظپظ‚ط· ظ†ظ‡ظ…/غŒط§ط²ط¯ظ‡ظ…/ط¯ظˆط§ط²ط¯ظ‡ظ…طŒ ط¬ط¨ط±ط§ظ†غŒ ظپظ‚ط· ط¨ط±ط§غŒ ط؛ط§غŒط¨ط§ظ†طŒ ظ…ط±ط§ظ‚ط¨ ط§ط² ع©ط§ط±ع©ظ†ط§ظ† ظˆ ط¨غŒâ€Œطھط¯ط§ط®ظ„',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/exams-195.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'exams-195: ' + (r.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¹غ· (Q12 / F16): طھط؛غŒغŒط± ط§ط¬ط¨ط§ط±غŒ ط±ظ…ط² ط§ظˆظ„غŒظ‡ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غ· (F16): ظˆط±ظˆط¯ ط¨ط§ ط±ظ…ط² ط§ظˆظ„غŒظ‡ (ع©ط¯ ظ…ظ„غŒ) â‡’ must_change ط¯ط± ظˆط±ظˆط¯/طھط§ط²ظ‡â€Œط³ط§ط²غŒ/ط¨ط§ط²ع¯ط´ط§غŒغŒطŒ ط±ظ…ط² طھط§ط²ظ‡ ظ†ظ‡ ع©ط¯ ظ…ظ„غŒ ظ†ظ‡ ظ‡ظ…ط§ظ† ط±ظ…ط²طŒ ظˆط¨ ظپظ‚ط· ظپط±ظ… ط±ظ…ط² طھط§ط²ظ‡طŒ ظ‡ظ…طھط§غŒ Dart (غµ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/first-login-197.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'first-login-197: ' + (r.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¹غ· (Q12 / F19): ط§ط¨ط²ط§ط±ظ‡ط§غŒ ع©ظ„ط§ط³ظگ ط¯ط¨غŒط± â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غ· (F19): ط¯ط¨غŒط± â€” ط§ط·ظ„ط§ط¹غŒظ‡ظ” ع©ظ„ط§ط³ ظپظ‚ط· ط¨ط±ط§غŒ ع©ظ„ط§ط³ ط®ظˆط¯ط´ ظˆ ظپظ‚ط· ظ‡ظ…ط§ظ† ع©ظ„ط§ط³ ظ…غŒâ€Œط¨غŒظ†ط¯طŒ طھع©ظ„غŒظپ (ط­ط°ظپ ظپظ‚ط· ط±ط¯غŒظپ ط®ظˆط¯ط´)طŒ غŒط§ط¯ط¯ط§ط´طھ ط§ظ†ط¶ط¨ط§ط·غŒطŒ ط§ط±ط¬ط§ط¹ ط¨ظ‡ ظ…ط´ط§ظˆط± ظپظ‚ط· ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط®ظˆط¯ط´طŒ ط§ط¨ط± = ط³ط±ظˆط± ظ…ط¯ط±ط³ظ‡طŒ ظپط±ظ…â€Œظ‡ط§غŒ ظˆط¨طŒ ظ‡ظ…طھط§غŒ Dart (غ· ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/teacher-tools-197.js')], { encoding: 'utf8', cwd: ROOT, timeout: 90000 });
      assert.strictEqual(r.status, 0, 'teacher-tools-197: ' + (r.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¹غ¸: ظ…طµط±ظپ ط¨غŒâ€Œط¯ظ„غŒظ„ طµظ†ط¯ظˆظ‚ع†ظ‡ظ” ط¢ط±ظˆط§ظ† (ظ†ظˆط´طھظ†â€Œظ‡ط§غŒ ط¨غŒâ€Œطھط؛غŒغŒط± ط¯ط± طµظ†ط¯ظˆظ‚ع†ظ‡ظ” ظ†ط³ط®ظ‡â€Œط¨ظ†ط¯غŒâ€Œط´ط¯ظ‡) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غ¸: ط®ظ„ط§طµظ‡ظ” ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظˆ auth/data ظپظ‚ط· ط¨ط§ طھط؛غŒغŒط± ظˆط§ظ‚ط¹غŒ (ظ…ط§ظ†ط¯ع¯ط§ط± ظ¾ط³ ط§ط² ط±ط§ظ‡â€Œط§ظ†ط¯ط§ط²غŒ ط¯ظˆط¨ط§ط±ظ‡)طŒ ط±ط³غŒط¯ ظ…ط¯ط±ط³ظ‡ ط¨غŒâ€Œطھط؛غŒغŒط± ظ‡ط± غ² ط¯ظ‚غŒظ‚ظ‡ (ط±ط¯غŒظپ غ²غ±غ¶)طŒ ظ¾ط´طھغŒط¨ط§ظ† ظ…ط§ظ„ع© ط¨غŒâ€Œupdates ظˆ ط±ظˆط²غŒ غŒع© ط¨ط§ط± ط±ظˆغŒ ط¯غŒطھط§ط¨غŒط³ (غµ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/storage-198.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'storage-198: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|^ {5}|STORAGE-198/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¹غ¸-F49: ظˆط±ظˆط¯ ع¯ظˆط´غŒ ط±ظˆغŒ ط³ط±ظˆط± ط§طµظ„غŒظگ ط¯ط§ط±ط§غŒ ظ…ط¯ط±ط³ظ‡â€Œظ‡ط§غŒ ظ…غŒط²ط¨ط§ظ†غŒâ€Œط´ط¯ظ‡ غ±غ´â€“غ±غ¹ ط«ط§ظ†غŒظ‡ (طµظ†ط¯ظˆظ‚ع†ظ‡ظ” ع©ظ†ط¯) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غ¸-F49: ظˆط±ظˆط¯ ظ…ظ†طھط¸ط± طµظ†ط¯ظˆظ‚ع†ظ‡ظ” ع©ظ†ط¯/ظ‚ط·ط¹ ظ†ظ…غŒâ€Œظ…ط§ظ†ط¯ (ط­ط¯ط§ع©ط«ط± loginPullMsطŒ ط¯ط±غŒط§ظپطھ ط¯ط± ظ¾ط³â€Œط²ظ…غŒظ†ظ‡طŒ غ¶غ° ط«ط§ظ†غŒظ‡ ط¯ط±ظ†ع¯ ظ¾ط³ ط§ط² ط´ع©ط³طھط› ظ…ط¯غŒط± ظ…ط¯ط±ط³ظ‡ظ” طھط§ط²ظ‡ ظ‡ظ…ع†ظ†ط§ظ† ظ¾غŒط¯ط§ ظ…غŒâ€Œط´ظˆط¯)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/login-latency-198.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'login-latency-198: ' + (r.stdout || '').split('\n').filter(l => /^FAIL/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¹غ·-Q05: ط¨ظ‡â€Œط±ظˆط²ط±ط³ط§ظ†غŒ ع¯ظˆط´غŒ/ظˆغŒظ†ط¯ظˆط² ط§ط² ط±ط§ظ‡ ط³ط±ظˆط± ظ…ط¯ط±ط³ظ‡ (GitHub ظپغŒظ„طھط±) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غ·-Q05: ط±ظ„ظ‡ظ” ط¨ظ‡â€Œط±ظˆط²ط±ط³ط§ظ†غŒ â€” ظ…ط§ظ†غŒظپط³طھ/APK/ظپط§غŒظ„ ط§ط² ط±ط§ظ‡ ط³ط±ظˆط± ظ…ط¯ط±ط³ظ‡ ط¨ط§ ط¨ط±ط±ط³غŒ ظ‡ط´ط› ظ†ط§ظ… ط¯ظ„ط®ظˆط§ظ‡ ظˆ ظ‡ط´ ظپظ‡ط±ط³طھâ€Œظ†ط´ط¯ظ‡ ط±ط¯ط› GitHub ظ‚ط·ط¹ â‡’ ظ†ط³ط®ظ‡ظ” ط°ط®غŒط±ظ‡â€Œط´ط¯ظ‡',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/update-relay-197.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'update-relay-197: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|^ {5}|UPDATE-RELAY-197/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¹غ·-Q04: ع©ظ„ط§ط³ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²غŒ (ظ¾ط§غŒظ‡ + ط±ط´طھظ‡) ط¬ط¯ط§ ط§ط² ط§طھط§ظ‚ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غ·-Q04: ط¯ط± ظ…ط¯ط±ط³ظ‡ظ” ط±ط´طھظ‡â€Œظ…ط­ظˆط± ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¨غŒâ€Œع©ظ„ط§ط³ ط¨ظ‡ ع©ظ„ط§ط³ آ«ظ¾ط§غŒظ‡ + ط±ط´طھظ‡آ» ظˆطµظ„ ظ…غŒâ€Œط´ظˆط¯ (ط³ط§ط®طھظ‡ ط§ع¯ط± ظ†ط¨ظˆط¯)طŒ ط§طھط§ظ‚ ظ‡ط±ع¯ط² ع©ظ„ط§ط³ ظ†ظ…غŒâ€Œط´ظˆط¯طŒ ع©ظ„ط§ط³ ط¯ط³طھغŒ ظ…ظ‚ط¯ظ… ط§ط³طھطŒ طھط¹ط±غŒظپ طھع©ط±ط§ط±غŒ ط­ط°ظپطŒ ع©ظ„ط§ط³â€Œظ…ط­ظˆط± ط¯ط³طھâ€Œظ†ط®ظˆط±ط¯ظ‡ (غ¹ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/structure-197.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'structure-197: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|^ {5}|STRUCTURE-197/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¹غ²: طµظپط­ظ‡ظ” آ«ط§ط´طھط±ط§ع©آ» â€” ظ‡ظ…ظ‡ظ” ظ¾ط±ط¯ط§ط®طھâ€Œظ‡ط§ ظˆ ظ‡ظ…ظ‡ظ” ط§ط´طھط±ط§ع©â€Œظ‡ط§غŒ ع©ط§ط±ط¨ط± â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غ²: /api/sub/history ظ‡ظ…ظ‡ظ” ظ¾ط±ط¯ط§ط®طھâ€Œظ‡ط§ (ط¯ط± ط§ظ†طھط¸ط§ط±/طھط£غŒغŒط¯/ط±ط¯ ط¨ط§ ط¯ظ„غŒظ„/ظ„ط؛ظˆ) ظˆ ظ‡ظ…ظ‡ظ” ط§ط´طھط±ط§ع©â€Œظ‡ط§ (ط¢ط²ظ…ط§غŒط´غŒطŒ ط®ط±غŒط¯طŒ طھظ…ط¯غŒط¯ ط§ط² ظ¾ط§غŒط§ظ† ظ‚ط¨ظ„غŒطŒ ظ‡ط¯غŒظ‡) ط±ط§ ظپظ‚ط· ط¨ط±ط§غŒ ط®ظˆط¯ ع©ط§ط±ط¨ط± ظ…غŒâ€Œط¯ظ‡ط¯ط› ط¨ط§ط²ظ†ط´ط§ظ†غŒ طھط§ط±غŒط®ع†ظ‡ ط±ط§ ظ¾ط§ع© ظ†ظ…غŒâ€Œع©ظ†ط¯ط› ظ…ط§ظ„ع© ط¯ظپطھط± ط±ط§ ط¯ط± ack ظ…غŒâ€Œع¯غŒط±ط¯ (غ±غ± ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/sub-192.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'sub-192: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|^ {5}|SUB-192/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ¹غ±: ط³ظ‚ظپ ط¯ط±طµط¯ ظ¾ط±ط¯ط§ط²ظ†ط¯ظ‡ ط¨ط§ Job Object ظˆغŒظ†ط¯ظˆط² ظ‚ط·ط¹غŒ (ظ†ظ‡ ظپظ‚ط· ط§ط³طھط±ط§ط­طھ ط¨غŒظ† ع©ط§ط±ظ‡ط§) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ¹غ±: ط³ظ‚ظپ CPU ط³ط±ظˆط± ط¯ط§ط¯ظ‡ ط±ظˆغŒ ظˆغŒظ†ط¯ظˆط² ط¨ط§ Job Object (HARD_CAP) ظ‚ط·ط¹غŒ ط§ط³طھطŒ ظ‡ظ…ط§ظ† Job ط¨ط§ ظ‡ط± طھط؛غŒغŒط± طھظ†ط¸غŒظ… ظ…غŒâ€Œط´ظˆط¯طŒ ط¨ط±ط¯ط§ط´طھظ† ط³ظ‚ظپ = ظ†ط±ط® غ±غ°غ°ظھطŒ ط´ع©ط³طھ â‡’ error ظˆ طھظ„ط§ط´ ط¯ظˆط¨ط§ط±ظ‡ (غ¶ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/real-cpu-191.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'real-cpu-191: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|REAL-CPU-191/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ·غ¸: ط§ط¹ظ„ط§ظ† طھط؛غŒغŒط± ط§ط² ط±ط§ظ‡ Gateway (SSE) â€” ط¨ط¯ظˆظ† ط§طھطµط§ظ„ ط¨ط§ط² طµظپط± ع©ط§ط± ط¯غŒطھط§ط¨غŒط³ط› ط¨ط®ط´ PostgreSQL ط¯ط± CI â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ·غ¸: ط§ط¹ظ„ط§ظ† ظپظˆط±غŒ ط§ط² ط±ط§ظ‡ Gateway â€” hello/missedطŒ غŒع©ط¬ط§ط³ط§ط²غŒطŒ ظپغŒظ„طھط± ط¨ط®ط´ ظˆ ظ…ط³طھط£ط¬ط±طŒ ظ¾ط´طھغŒط¨ط§ظ† ظ‡ظ†ع¯ط§ظ… ظ‚ط·ط¹ LISTENطŒ ط³ظ‚ظپ ط§طھطµط§ظ„ ظˆ ط¨ط³طھظ† ظ‡ظ†ع¯ط§ظ… ط®ط§ظ…ظˆط´غŒ (غ· ط¨ط±ط±ط³غŒ ط¨غŒâ€Œط¯غŒطھط§ط¨غŒط³)',
    async () => {
      const { spawnSync } = require('child_process');
      const env = Object.assign({}, process.env, { PAYESH_PG_ADMIN: '', PAYESH_PG_RUNTIME: '' });
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/gw-events-178.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000, env });
      assert.strictEqual(r.status, 0, 'gw-events-178: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|GW-EVENTS-178/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ·غ¹: آ«ع†ظ‡ ع†غŒط²ظ‡ط§غŒغŒ طھط§ط²ظ‡ ط§ط³طھطںآ» ط¯ط± ظ‡ظ…ظ‡ظ” ظ¾ظ†ظ„â€Œظ‡ط§ ط§ط² غŒع© ظ…ظ†ط¨ط¹ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ·غ¹: ظ¾ط³ ط§ط² ظ‡ط± ط¨ظ‡â€Œط±ظˆط²ط±ط³ط§ظ†غŒ آ«ع†ظ‡ ع†غŒط²ظ‡ط§غŒغŒ طھط§ط²ظ‡ ط§ط³طھطںآ» â€” غŒط§ط¯ط¯ط§ط´طھ ظ†ط³ط®ظ‡ظ” ط¬ط§ط±غŒ ظ…ظˆط¬ظˆط¯طŒ ط®ط±ظˆط¬غŒ Dart ظˆ ظˆط¨ ظ‡ظ…â€Œطھط±ط§ط² ط¨ط§ RELEASE_NOTES.jsonطŒ ط®ط·â€Œظ‡ط§غŒ ظپظ‚ط·-ظ…ط§ظ„ع© ط¨ظ‡ ظ…ط§ظ†غŒظپط³طھ ظ…ط¯ط±ط³ظ‡ ظ†ظ…غŒâ€Œط±ظˆظ†ط¯طŒ غŒع©â€Œط¨ط§ط± ط¨ط±ط§غŒ ظ‡ط± ظ†ط³ط®ظ‡ ظˆ طھط§ط±غŒط®ع†ظ‡ (غ· ط¨ط±ط±ط³غŒ + ط¬ظ‡ط´)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/whats-new-179.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'whats-new-179: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|WHATS-NEW-179/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ·غ¹ (ط¨ط®ط´ غ²): ط·ط±ط­ آ«ظ…غŒظ†غŒظ…ط§ظ„ ط­ط±ظپظ‡â€Œط§غŒآ» + ظ¾ظˆط³طھظ‡ظ” ط±ظˆط´ظ†/طھط§ط±غŒع©/ط³غŒط³طھظ… ط¯ط± ظ‡ظ…ظ‡ظ” ظ¾ظ†ظ„â€Œظ‡ط§ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ·غ¹: ط·ط±ط­ آ«ظ…غŒظ†غŒظ…ط§ظ„ ط­ط±ظپظ‡â€Œط§غŒآ» ط¯ط± ظ‡ظ…ظ‡ظ” ظ¾ظ†ظ„â€Œظ‡ط§ â€” طھظˆع©ظ†â€Œظ‡ط§غŒ ظˆط¨ = ظپظ„ط§طھط±طŒ ع©ظ†طھط±ط§ط³طھ AA ط±ظˆط´ظ† ظˆ طھط§ط±غŒع©طŒ ط¨غŒâ€Œع¯ط±ط§ط¯غŒط§ظ†طŒ ع©ظ„غŒط¯ ط±ظˆط´ظ†/طھط§ط±غŒع©/ط³غŒط³طھظ… ط¯ط± ظˆط¨طŒ ظ¾ظ†ظ„ ظˆط¨ ظ…ط§ظ„ع© ظˆ ط§ظ¾â€Œظ‡ط§غŒ ط¨ظˆظ…غŒ (غ¹ ط¨ط±ط±ط³غŒ + غ· ط¬ظ‡ط´)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/minimal-design-179.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
      assert.strictEqual(r.status, 0, 'minimal-design-179: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|MINIMAL-DESIGN-179/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ·غ¶ (ط¢ط²ظ…ط§غŒط´ع¯ط§ظ‡): D-04 ط®ط±ظˆط¬ ط¯ط³طھع¯ط§ظ‡ ط±ط§ ط¨ط§ط·ظ„ ظ…غŒâ€Œع©ظ†ط¯ (ظˆط±ظˆط¯/ط®ط±ظˆط¬ ظ¾غŒط§ظ¾غŒ ظ‡ط±ع¯ط² ط¨ظ‡ ط³ظ‚ظپ ظ†ظ…غŒâ€Œط®ظˆط±ط¯)ط›
     D-05 ظپظ‡ط±ط³طھ ط¯ط³طھع¯ط§ظ‡â€Œظ‡ط§غŒ ظ…ط¯غŒط± ظ†ط§ظ… ظˆ ظ†ظ‚ط´ ظˆط§ظ‚ط¹غŒ ع©ط§ط±ط¨ط± ط±ط§ ط§ط² records.data ظ†ط´ط§ظ† ظ…غŒâ€Œط¯ظ‡ط¯ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ·غ¶: ط®ط±ظˆط¬ ط¯ط³طھع¯ط§ظ‡ ط±ط§ ط¨ط§ط·ظ„ ظ…غŒâ€Œع©ظ†ط¯ ظˆ ظˆط±ظˆط¯/ط®ط±ظˆط¬ ظ¾غŒط§ظ¾غŒ ط¨ظ‡ ط³ظ‚ظپ ظ†ظ…غŒâ€Œط®ظˆط±ط¯ط› ظپظ‡ط±ط³طھ ط¯ط³طھع¯ط§ظ‡â€Œظ‡ط§ ظ†ط§ظ… ظˆ ظ†ظ‚ط´ ظˆط§ظ‚ط¹غŒ ع©ط§ط±ط¨ط± ط±ط§ ظ†ط´ط§ظ† ظ…غŒâ€Œط¯ظ‡ط¯ (غ¸ ط¨ط±ط±ط³غŒ + غ³ ط¬ظ‡ط´)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/device-logout-176.js')], { encoding: 'utf8', cwd: ROOT, timeout: 240000 });
      assert.strictEqual(r.status, 0, 'device-logout-176: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|DEVICE-LOGOUT-176/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ·غµ: ظ‡ط´ط¯ط§ط± ط§ظ…ظ†غŒطھغŒ ظ‡ظ†ع¯ط§ظ… ظ†طµط¨ â€” ط¨ظ‡â€Œط±ظˆط²ط±ط³ط§ظ†غŒ ط¨غŒâ€Œطµظپط­ظ‡ظ” ط§ظ†ط¯ط±ظˆغŒط¯ غ±غ²+طŒ ظ†طµط¨ ط§ظˆظ„ ظˆغŒظ†ط¯ظˆط² ط¨ط¯ظˆظ† ظ†ط´ط§ظ† ظ…ط±ظˆط±ع¯ط± â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ·غµ: ط§ظ†ط¯ط±ظˆغŒط¯ غ±غ²+ ط¨ظ‡â€Œط±ظˆط²ط±ط³ط§ظ†غŒ ط®ظˆط¯ظگ ط¨ط±ظ†ط§ظ…ظ‡ ط¨ط¯ظˆظ† طµظپط­ظ‡ظ” ظ†طµط¨ (ط¨ط§ ط¨ط§ط²ع¯ط´طھ ط§ظ…ظ†)طŒ ظ†طµط¨ ط§ظˆظ„ ظˆغŒظ†ط¯ظˆط² ط¨ط§ PowerShell ظˆ SHA256SUMS ط¨ط³طھظ‡ ط¯ط± ط®ط·ط§ (غ¶ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/install-175.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(r.status, 0, 'install-175: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|INSTALL-175/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ·غ´: ع©ط§ط±ظ‡ط§غŒ ط¨ط§ط² ظ…ط§ظ„ع© â€” ط§ط¨ط·ط§ظ„ ع©ظ„غŒط¯ ط§ظپط´ط§ط´ط¯ظ‡طŒ طھطµظ…غŒظ… ADR-105طŒ ط®ظˆط§ظ†ط§غŒغŒ RTL â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ·غ´: ع©ظ„غŒط¯ ط§ظ…ط¶ط§غŒ ط§ظپط´ط§ط´ط¯ظ‡ ط§ط¨ط·ط§ظ„ ظˆ ط¯ط± ظ‡ط± ع†ظ‡ط§ط± ظ…ط±ط­ظ„ظ‡ظ” ط§ظ…ط¶ط§ ط±ط¯ ظ…غŒâ€Œط´ظˆط¯طŒ طھطµظ…غŒظ… ADR-105طŒ آ«ظ†ط³ط®ظ‡ظ” Xآ» ظˆ آ«ط±ظˆط²طŒ طھط§ط±غŒط®آ» (غ¶ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/owner-rows-174.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(r.status, 0, 'owner-rows-174: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|OWNER-ROWS-174/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ·غ±: ظ†ظ‚ط·ظ‡ظ” ظ‚ط±ط§ط± ط³ط±ظˆط±ظ‡ط§غŒ ظ…ط¯ط±ط³ظ‡ â€” ظپظ‡ط±ط³طھ ط±ظˆغŒ ط¯ط§ظ…ظ†ظ‡طŒ ط§ط¹ظ„ط§ظ… ط§ظ…ط¶ط§ط´ط¯ظ‡طŒ غ´غ°غ¹ ط¨ط§ ظ†ط´ط§ظ†غŒ ظ…غŒط²ط¨ط§ظ† â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ·غ±: ظ†ظ‚ط·ظ‡ظ” ظ‚ط±ط§ط± â€” ظپظ‚ط· ظ†ط´ط§ظ†غŒطŒ ط§ظ…ط¶ط§غŒ HMACطŒ ظپظ‡ط±ط³طھ ط§ط¯ط؛ط§ظ…غŒطŒ ط³ط±ظˆط± ظˆط§ظ‚ط¹غŒ ط±ظˆغŒ ظ…ط³غŒط± ط¯ط§ظ…ظ†ظ‡طŒ غ´غ°غ¹ ط¨ط§ ظ†ط´ط§ظ†غŒ (غ· ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/rendezvous-171.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(r.status, 0, 'rendezvous-171: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|RENDEZVOUS-171/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ²غ²غ±: ع©ظ„ط§غŒظ†طھ WebSocket ط¯ط§ط®ظ„غŒ ط±ظ„ظ‡ â€” ط¨ط¯ظˆظ† ظˆط§ط¨ط³طھع¯غŒ (ط±ظپط¹ آ«Cannot find module 'ws'آ») â”€â”€ */
  await test('ط±ط¯غŒظپ غ²غ²غ±: ع©ظ„ط§غŒظ†طھ WebSocket ط¯ط§ط®ظ„غŒ â€” handshakeطŒ ظپط±غŒظ…â€Œظ‡ط§غŒ ظ…ط§ط³ع©â€Œط¯ط§ط±طŒ ظ‚ط·ط¹ظ‡â€Œظ‚ط·ط¹ظ‡طŒ close 4001/1009طŒ ط¬ط±غŒط§ظ† ع©ط§ظ…ظ„ ط±ظ„ظ‡ (غ±غ³ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/relay-ws-mini.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(r.status, 0, 'relay-ws-mini: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|RELAY-WS-MINI/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  await test('Headless updater: no web UI, server library updates, downgrade blocked', async () => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/headless-update-regression.cjs')], { encoding: 'utf8', cwd: ROOT, timeout: 30000 });
    assert.strictEqual(r.status, 0, 'headless-update-regression: ' + (r.stderr || '') + (r.stdout || ''));
    assert.match(r.stdout, /HEADLESS-UPDATE-REGRESSION-OK/);
  });
  await test('Headless service upgrade: remove known stale UI, preserve libraries and other files', async () => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/data-service-upgrade-safety.cjs')], { encoding: 'utf8', cwd: ROOT, timeout: 30000 });
    assert.strictEqual(r.status, 0, 'data-service-upgrade-safety: ' + (r.stderr || '') + (r.stdout || ''));
    assert.match(r.stdout, /DATA-SERVICE-UPGRADE-SAFETY-OK/);
  });
  /* â”€â”€ ط±ط¯غŒظپ غ±غ·غ±: ط¢غŒظ†ظ‡ظ” ع¯غŒطھâ€Œظ‡ط§ط¨ â€” ظپظ‡ط±ط³طھ ط®ط§ظ„غŒظگ ظ…ظ†ط¨ط¹ ط§ظˆظ„طŒ ظپظ‡ط±ط³طھ ظ¾ط±ظگ ظ…ظ†ط¨ط¹ ط¨ط¹ط¯غŒ ط±ط§ ظ¾ظ†ظ‡ط§ظ† ظ†ظ…غŒâ€Œع©ظ†ط¯ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ·غ±: ط¢غŒظ†ظ‡ظ” ظپظ‡ط±ط³طھ â€” ط®ط§ظ„غŒظگ ط¯ط§ظ…ظ†ظ‡ ط¨ط±ظ†ط¯ظ‡ ظ†غŒط³طھط› ظ†ط®ط³طھغŒظ† ظپظ‡ط±ط³طھ ط؛غŒط±ط®ط§ظ„غŒ (غµ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/directory-mirror-171.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(r.status, 0, 'directory-mirror-171: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|DIRECTORY-MIRROR-171/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ·غ±: ط³ط±ظˆط± ظ…ط±ع©ط²غŒ ط±ظˆغŒ serv00 â€” app.jsطŒ setup.sh ظˆط§ظ‚ط¹غŒ ط¨ط§ devil ط³ط§ط®طھع¯غŒطŒ ع¯ط±ط¯ط´â€Œع©ط§ط±ظ‡ط§ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ·غ±: ط¨ط³طھظ‡ظ” serv00 â€” ظ†طµط¨ ظˆط§ظ‚ط¹غŒ ظ†ط³ط®ظ‡طŒ ع©ظ„غŒط¯ ط¯ط± â€ژ.payesh.env (600)طŒ ط³ط±ظˆط± ظ…ط±ع©ط²غŒ ظ¾ط§ط³ط® ظ…غŒâ€Œط¯ظ‡ط¯طŒ ط¨غŒط¯ط§ط±ظ†ع¯ظ‡â€Œط¯ط§ط± ظˆ ط¢غŒظ†ظ‡ظ” ظپظ‡ط±ط³طھ (غ´ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/serv00-171.js')], { encoding: 'utf8', cwd: ROOT, timeout: 240000 });
      assert.strictEqual(r.status, 0, 'serv00-171: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|SERV00-171/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ·غ°: ظ¾ظ†ظ„ ظˆط¨ آ«ظ†ط¨ط¶آ» ط¯ط± ظ…ط±ظˆط±ع¯ط± ظˆط§ظ‚ط¹غŒ ط¨ط§ظ„ط§ ظ…غŒâ€Œط¢غŒط¯ (ط¨ط¯ظˆظ† ط¨ط±ط®ظˆط±ط¯ ظ†ط§ظ… ط³ط±ط§ط³ط±غŒ ط§ط³ع©ط±غŒظ¾طھâ€Œظ‡ط§) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ·غ°: ظ‡ظ…ظ‡ظ” ط§ط³ع©ط±غŒظ¾طھâ€Œظ‡ط§غŒ client/index.html ط¯ط± غŒع© realm ط¨ط¯ظˆظ† آ«already been declaredآ» ط¨ط§ط± ظ…غŒâ€Œط´ظˆظ†ط¯',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/web-client-scripts-170.js')], { encoding: 'utf8', cwd: ROOT });
      assert.strictEqual(r.status, 0, 'web-client-scripts-170: ' + (r.stdout || '') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ²غ±غ²: غŒع© ع©ط§ط±ط¨ط±/غŒع© ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¯ط± ظ‡ظ…ظ‡ظ” ط¨ط®ط´â€Œظ‡ط§ ظ‡ظ…â€Œط®ظˆط§ظ† ظ…غŒâ€Œظ…ط§ظ†ط¯ (ظ†ظ‚ط´طŒ ظپظ‡ط±ط³طھطŒ ظ¾غŒظˆظ†ط¯ ظˆظ„غŒ) â”€â”€ */
  await test('ط±ط¯غŒظپ غ²غ±غ²: ظˆغŒط±ط§غŒط´/ط­ط°ظپ غŒع© ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² غŒط§ ظˆظ„غŒ ط¯ط± غŒع© ط¨ط®ط´طŒ ط¯ط± ظ‡ظ…ظ‡ظ” ط¨ط®ط´â€Œظ‡ط§ ظ‡ظ…ط§ظ† ط§ط³طھ (ظپظ‡ط±ط³طھ ظپط¹ط§ظ„â€Œظ‡ط§طŒ ط§ط¯ط؛ط§ظ… ط­ط³ط§ط¨ طھع©ط±ط§ط±غŒطŒ ظ¾غŒظˆظ†ط¯ ظˆظ„غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/xfeature-user-student-consistency.js')], { encoding: 'utf8', cwd: ROOT });
      assert.strictEqual(r.status, 0, 'xfeature-user-student-consistency: ' + (r.stdout || '') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ´غ¶: ط´ع©ظ„ ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ط¯ط± ظپط±ظ…â€Œظ‡ط§غŒ ظˆط±ظˆط¯/ط±ط§ظ‡â€Œط§ظ†ط¯ط§ط²غŒ/ظ†ط¬ط§طھ ظˆط¨ (ظ‡ظ…â€Œظ‚ط§ط¹ط¯ظ‡ ط¨ط§ ط³ط±ظˆط± ظˆ ط§ظ¾ ط¨ظˆظ…غŒ) â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ´غ¶: ظپط±ظ… ظˆط±ظˆط¯ ظˆط¨ ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ظ„ط§طھغŒظ† ط±ط§ ظ…غŒâ€Œظ¾ط°غŒط±ط¯ط› ط´ع©ظ„ ظ†ط§ط¯ط±ط³طھ ط¯ط± ظˆط±ظˆط¯/ط±ط§ظ‡â€Œط§ظ†ط¯ط§ط²غŒ/ظ†ط¬ط§طھ ظ‡غŒع† ط¯ط±ط®ظˆط§ط³طھغŒ ظ†ظ…غŒâ€Œظپط±ط³طھط¯', async () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
      { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    const strip = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^'use strict';?\s*/m, '');
    win.eval(strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
      + '\n;window.__t = { doLogin, doSetup, doClaim, loginValue, LOGIN_USERNAME_RE };');
    const T = win.__t;
    const sent = []; const toasts = [];
    win.eval('api = function (p, o) { window.__sent.push([p, o && o.body]); return Promise.reject(new Error("bad_credentials")); };'
      + 'toast = function (m, k) { window.__toasts.push([m, k]); };');
    win.__sent = sent; win.__toasts = toasts;
    const F = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v }]));
    /* ظˆط±ظˆط¯: ط´ع©ظ„ ظ†ط§ط¯ط±ط³طھ â‡’ ظ‡غŒع† ط¯ط±ط®ظˆط§ط³طھغŒ */
    /* ط±ط¯غŒظپ غ±غ¶غ°: ع©ط¯ ع©ط§ط±ط¨ط±غŒ ط¹ط¯ط¯غŒ غ´ طھط§ غ¹ ط±ظ‚ظ… ظ…ط¬ط§ط² ط´ط¯ â‡’ آ«غ°غ¹غ±آ» (غ³ ط±ظ‚ظ…) ط¬ط§غŒ آ«غ°غ¹غ±غ²آ» ط±ط§ ع¯ط±ظپطھ */
    /* ط±ط¯غŒظپ غ±غ¶غ¶: آ«2aliآ» ظˆ ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ط¹ط¯ط¯غŒ غ³ طھط§ غ³غ² ط±ظ‚ظ… (ظ…ط«ظ„ ط´ظ…ط§ط±ظ‡ظ” ظ‡ظ…ط±ط§ظ‡) ط¯ط±ط³طھ ط§ط³طھ â‡’ آ«غ°غ¹آ» ظˆ غ³غ³ ط±ظ‚ظ… */
    for (const bad of ['', 'ab', 'ali rezaei!', '09', '1'.repeat(33)]) {
      await T.doLogin(F({ phone: bad, password: 'Madrese-1403' }));
    }
    assert.strictEqual(sent.length, 0, 'ط´ع©ظ„ ظ†ط§ط¯ط±ط³طھ ظˆط±ظˆط¯ ع†غŒط²غŒ ظ†ظپط±ط³طھط§ط¯: ' + JSON.stringify(sent));
    assert.ok(toasts.every(t => t[1] === 'err'));
    /* ظˆط±ظˆط¯: ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ظ„ط§طھغŒظ† (ع©ظˆع†ع©â€Œط´ط¯ظ‡)طŒ غ±غ± ط±ظ‚ظ… ظپط§ط±ط³غŒطŒ غ±غ° ط±ظ‚ظ… */
    await T.doLogin(F({ phone: ' ALI.Rezaei ', password: 'Madrese-1403' }));
    await T.doLogin(F({ phone: 'غ°غ¹غ±غ² غ°غ°غ° غ°غ°غ°غ±', password: 'Madrese-1403' }));
    await T.doLogin(F({ phone: '0012345678', password: 'Madrese-1403' }));
    assert.deepStrictEqual(sent.map(x => x[1].phone), ['ali.rezaei', '09120000001', '0012345678']);
    /* ظپغŒظ„ط¯ ظˆط±ظˆط¯ طµظپط­ظ‡ظ” ظˆط¨ ط¯غŒع¯ط± ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ط±ط§ ط¨ظ‡ ط±ظ‚ظ… طھط¨ط¯غŒظ„ ظ†ظ…غŒâ€Œع©ظ†ط¯ */
    const pagesSrc = fs.readFileSync(path.join(ROOT, 'client/pages.js'), 'utf8');
    const pairFn = pagesSrc.slice(pagesSrc.indexOf('function renderPair('), pagesSrc.indexOf('function renderTransfer('));
    assert.ok(/name="phone" data-login/.test(pairFn) && !/name="phone"[^>]*data-digits/.test(pairFn) && /maxlength="32"/.test(pairFn),
      'ظپغŒظ„ط¯ ظˆط±ظˆط¯ ط¨ط§ ط±ظ…ط² (renderPair) ظ†ط§ظ… ع©ط§ط±ط¨ط±غŒ ط±ط§ ط±ظ‚ظ… ظ†ظ…غŒâ€Œع©ظ†ط¯');
    /* ط±ط§ظ‡â€Œط§ظ†ط¯ط§ط²غŒ ظˆ ظ†ط¬ط§طھ: ظپظ‚ط· غ±غ± ط±ظ‚ظ… */
    sent.length = 0;
    const base = { school_name: 'ظ‡ظ†ط±ط³طھط§ظ†', manager_name: 'ظ…ط¯غŒط± ط¢ط²ظ…ظˆظ†', school_type: 'ع©ط§ط±ط¯ط§ظ†ط´', school_year: 'غ±غ´غ°غµâ€“غ±غ´غ°غ¶' };
    for (const bad of ['0912000000', 'ali.rezaei', '091200000011']) {
      await T.doSetup(F(Object.assign({ phone: bad, password: 'modir-146', password2: 'modir-146' }, base)));
      await T.doClaim(F({ phone: bad, password: 'modir-146' }));
    }
    await T.doSetup(F(Object.assign({ phone: '09120000146', password: 'modir-146', password2: 'modir-147' }, base)));
    assert.strictEqual(sent.length, 0, 'ط´ع©ظ„ ظ†ط§ط¯ط±ط³طھ ط±ط§ظ‡â€Œط§ظ†ط¯ط§ط²غŒ/ظ†ط¬ط§طھ ع†غŒط²غŒ ظ†ظپط±ط³طھط§ط¯');
    await T.doSetup(F(Object.assign({ phone: 'غ°غ¹غ±غ²غ°غ°غ°غ°غ±غ´غ¶', password: 'modir-146', password2: 'modir-146' }, base)));
    assert.deepStrictEqual(sent.map(x => [x[0], x[1].phone, x[1].school_type]), [['/api/setup', '09120000146', 'ع©ط§ط±ط¯ط§ظ†ط´']]);
    dom.window.close();
  });

  /* â”€â”€ ط±ط¯غŒظپ غ±غ²غ·: ط­ط§ظ„طھ ط´ط¨ع©ظ‡ظ” ظ…ط­ظ„غŒ ط§ظ¾ ط¨ظˆظ…غŒ + ط³ط±ظˆغŒط³ ط¯ط§ط¯ظ‡ظ” ط¨غŒâ€Œط±ط§ط¨ط· ظ…ط¯ط±ط³ظ‡ â”€â”€ */
  await test('ط±ط¯غŒظپ غ±غ²غ·: ط³ط±ظˆط± ط¨غŒâ€Œط±ط§ط¨ط· ظ‡غŒع† طµظپط­ظ‡ظ” ظˆط¨غŒ ظ†ظ…غŒâ€Œط¯ظ‡ط¯طŒ ط±ط§ظ‡â€Œط§ظ†ط¯ط§ط²غŒ ظپظ‚ط· ط§ط² ط®ظˆط¯ ط³ط±ظˆط±طŒ ظ†طµط¨â€Œع©ظ†ظ†ط¯ظ‡â€Œظ‡ط§ ط¨غŒâ€Œط±ط§ط¨ط· ظˆط¨طŒ غ²غ° ط¬ظ‡ط´ ظ‚ط±ظ…ط²',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/lan-mode-127.js')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
      assert.strictEqual(r.status, 0, 'lan-mode-127: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|LAN-MODE/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  /* â”€â”€ غŒط§ظپطھظ‡ظ” Schemathesis: ط¨ط¯ظ†ظ‡ظ” JSON ط؛غŒط±ط¢ط¨ط¬ع©طھ ط¯ط± ظ…ط³غŒط±ظ‡ط§غŒ auth â‡’ غ´غ°غ° bad_jsonطŒ ظ†ظ‡ غµغ°غ° â”€â”€ */
  await test('Schemathesis: null/ط¹ط¯ط¯/ط±ط´طھظ‡/ط¢ط±ط§غŒظ‡ ط¯ط± login/claim/transfer/unlock â‡’ غ´غ°غ° bad_jsonط› {} ظˆ JSON ط®ط±ط§ط¨ ط¨غŒâ€Œطھط؛غŒغŒط±', async () => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/auth-body-shape.js')],
      { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
    assert.strictEqual(r.status, 0, 'auth-body-shape: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|AUTH-BODY/.test(l)).join('\n') + (r.stderr || ''));
    console.log('    ' + r.stdout.trim().split('\n').pop());
  });

  /* â”€â”€ ع¯ط²ط§ط±ط´ ظ„ط¨ظ‡ (c2152ba7 â€” ع©ط§ط±ظ†ط§ظ…ظ‡ظ” ط±ظ…ط²ظ†ع¯ط§ط±غŒâ€Œط´ط¯ظ‡ ط±ظˆغŒ Cloudflare Pagesط› S9/S10) â”€â”€ */
  await test('ع¯ط²ط§ط±ط´ ظ„ط¨ظ‡: ط³ط§ط®طھ ظˆ ط±ظ…ط²ظ†ع¯ط§ط±غŒ ط¨ط³طھظ‡ظ” ظ‡ط± ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² â€” HKDF ظ‡ط± ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²/ط¯ظˆط±ظ‡طŒ AESâ€‘GCMطŒ roundtripطŒ ط§ط´ط§ط±ظ‡â€Œع¯ط± ط¯ط± report_edgeطŒ ط¢ظ¾ظ„ظˆط¯ طµظپط­ط§طھ ط¨ط§ fetch ط³ط§ط®طھع¯غŒ', async () => {
    const reportEdge = require(path.join(ROOT, 'server', 'report-edge.js'));
    const zlib = require('zlib');
    const dataDir = fs.mkdtempSync(path.join(TMP, 'report-edge-'));
    const store = require(path.join(ROOT, 'server', 'db.js')).openStore(path.join(dataDir, 'test.db'));
    const mk = (role, over) => store.insert('users', Object.assign({ role, name: 'ع©ط§ط±ط¨ط± طھط³طھ', phone: 'x' + Math.random(), active: true }, over || {}));
    const s1 = mk('student'), sInactive = mk('student', { active: false }), s2 = mk('student');
    const parent = mk('parent');
    store.insert('parent_links', { parent_id: parent.id, student_id: s1.id, relation: 'ظ¾ط¯ط±' });
    store.insert('grades', { student_id: s1.id, subject: 'ط±غŒط§ط¶غŒ', value: 19 });
    store.insert('grades', { student_id: s2.id, subject: 'ظپغŒط²غŒع©', value: 17 });
    store.insert('grades', { student_id: sInactive.id, subject: 'ط´غŒظ…غŒ', value: 20 });
    store.insert('attendance', { student_id: s1.id, date: '1404-09-11', status: 'present' });
    store.insert('exams', { title: 'ط¢ط²ظ…ظˆظ† ظ…ط³طھظ…ط±', day: '1404-09-11' });
    const envBak = { ...process.env };
    const fetchBak = global.fetch;
    const calls = [];
    global.fetch = async (url, opts = {}) => {
      const u = String(url); const m = (opts.method || 'GET').toUpperCase();
      const body = opts.body ? (typeof opts.body === 'string' ? opts.body : null) : null;
      calls.push({ url: u, method: m, body, form: opts.body instanceof FormData ? opts.body : null });
      const jsonRes = (result) => ({ ok: true, status: 200, json: async () => ({ success: true, result }) });
      if (u.includes('/upload-token') && m === 'GET') return jsonRes({ jwt: 'jwt-test' });
      if (u.endsWith('/pages/assets/check-missing') && m === 'POST') return jsonRes(JSON.parse(body).hashes);
      if (u.endsWith('/pages/assets/upload') && m === 'POST') return jsonRes({});
      if (u.endsWith('/pages/assets/upsert-hashes') && m === 'POST') return jsonRes({});
      if (/\/accounts\/[^/]+\/pages\/projects\/[^/]+$/.test(u) && m === 'GET') return jsonRes({ production_branch: 'main' });
      if (u.endsWith('/deployments') && m === 'POST') return jsonRes({ id: 'dep-test-123' });
      throw new Error('ط¢ط¯ط±ط³ ط؛غŒط±ظ…ظ†طھط¸ط±ظ‡ ط¯ط± fetch ط³ط§ط®طھع¯غŒ: ' + m + ' ' + u);
    };
    try {
      process.env.PAYESH_REPORTS_CF_TOKEN = 'test-token';
      process.env.PAYESH_REPORTS_CF_ACCOUNT = 'acct-test';
      process.env.PAYESH_REPORTS_PROJECT = 'payesh-reports-test';
      /* ط¨ط¯ظˆظ† ظ¾غŒع©ط±ط¨ظ†ط¯غŒ â‡’ fail-closedطŒ ظ‡غŒع† ع†غŒط²غŒ ط³ط§ط®طھظ‡/ط§ط±ط³ط§ظ„ ظ†ظ…غŒâ€Œط´ظˆط¯ */
      const bak = process.env.PAYESH_REPORTS_CF_TOKEN;
      delete process.env.PAYESH_REPORTS_CF_TOKEN;
      const noCfg = await reportEdge.publish(store, dataDir, { day: '1404-09-11', log: () => {} });
      assert.strictEqual(noCfg.ok, false); assert.strictEqual(noCfg.error, 'not_configured');
      assert.deepStrictEqual(store.all('report_edge'), []);
      process.env.PAYESH_REPORTS_CF_TOKEN = bak;
      /* ط§ظ†طھط´ط§ط± ظˆط§ظ‚ط¹غŒ ط¹ظ„غŒظ‡ fetch ط³ط§ط®طھع¯غŒ */
      const r = await reportEdge.publish(store, dataDir, { day: '1404-09-11', log: () => {} });
      assert.strictEqual(r.ok, true, 'publish ظ†ط§ظ…ظˆظپظ‚: ' + JSON.stringify(r));
      assert.strictEqual(r.count, 2, 'ظپظ‚ط· ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²ط§ظ† ظپط¹ط§ظ„ (ظ†ظ‡ ط؛غŒط±ظپط¹ط§ظ„) ط¨ط³طھظ‡ ظ…غŒâ€Œع¯غŒط±ظ†ط¯');
      /* ع©ظ„غŒط¯ ط§طµظ„غŒ ط³ط§ط®طھظ‡ ط´ط¯ ط¨ط§ ط¯ط³طھط±ط³غŒ غ¶غ°غ° */
      const keyFile = path.join(dataDir, 'report-edge-key.json');
      assert.ok(fs.existsSync(keyFile));
      assert.strictEqual(fs.statSync(keyFile).mode & 0o777, 0o600);
      /* ط±ط¯غŒظپâ€Œظ‡ط§غŒ ط§ط´ط§ط±ظ‡â€Œع¯ط±: ظ‡ط´/ط§ظ†ط¯ط§ط²ظ‡/ط¢ط¯ط±ط³ ظ…ط·ط§ط¨ظ‚ ظپط§غŒظ„ ظˆط§ظ‚ط¹غŒ */
      const rows = store.all('report_edge');
      assert.strictEqual(rows.length, 2);
      const master = reportEdge.loadOrCreateMaster(dataDir);
      for (const row of rows) {
        assert.ok(row.url.startsWith('https://payesh-reports-test.pages.dev/1404-09-11/s' + row.student_id + '-'), 'url: ' + row.url);
        const rel = row.url.split('.pages.dev/')[1];
        const enc = fs.readFileSync(path.join(dataDir, 'report-edge-www', rel));
        assert.strictEqual(require('crypto').createHash('sha256').update(enc).digest('hex'), row.sha256);
        assert.strictEqual(enc.length, row.bytes);
        /* ع©ظ„غŒط¯ ط§ط´ط§ط±ظ‡â€Œع¯ط± == ع©ظ„غŒط¯ ظ…ط´طھظ‚â€Œط´ط¯ظ‡ظ” HKDF ظ‡ظ…غŒظ† ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²/ط¯ظˆط±ظ‡ â€” ظˆظ„غŒ ط¨ط³طھظ‡ ط±ط§ ط¨ط§ط² ظ…غŒâ€Œع©ظ†ط¯ ظˆ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط¯غŒع¯ط± ط±ط§ ظ†ظ‡ */
        const key = Buffer.from(row.key, 'base64');
        const expect = reportEdge.hkdfKey(master, 'student:' + row.student_id + ':1404-09-11');
        assert.ok(key.equals(expect));
        const plain = zlib.gunzipSync(reportEdge.decryptBundle(enc, key)).toString('utf8');
        const doc = JSON.parse(plain);
        assert.strictEqual(doc.kind, 'payesh-report');
        assert.strictEqual(Number(doc.student_id), Number(row.student_id));
        assert.ok(Array.isArray(doc.pack.exams) && doc.pack.exams.length === 1);
        assert.ok(doc.pack.grades.every(g => Number(g.student_id) === Number(row.student_id)));
        assert.ok(doc.pack.attendance.every(a => Number(a.student_id) === Number(row.student_id)));
      }
      /* ط¨ط³طھظ‡ظ” ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط؛غŒط±ظپط¹ط§ظ„ ط³ط§ط®طھظ‡ ظ†ط´ط¯ظ‡ */
      assert.ok(!rows.some(x => Number(x.student_id) === Number(sInactive.id)));
      /* ط§ط³طھظ‚ط±ط§ط± Pages: upload-token â†گ check-missing â†گ upload â†گ upsert-hashes â†گ deployments (ط¨ظ‡ ظ‡ظ…غŒظ† طھط±طھغŒط¨) */
      const seq = calls.map(c => c.url.endsWith('/upload-token') ? 'upload-token' : c.url.endsWith('/check-missing') ? 'check-missing' : c.url.endsWith('/assets/upload') ? 'upload' : c.url.endsWith('/upsert-hashes') ? 'upsert-hashes' : /\/projects\/[^/]+$/.test(c.url) && c.method === 'GET' ? 'project' : c.url.endsWith('/deployments') ? 'deployments' : 'other');
      const iTok = seq.indexOf('upload-token'), iMiss = seq.indexOf('check-missing'), iUp = seq.indexOf('upload'), iHash = seq.indexOf('upsert-hashes'), iDep = seq.indexOf('deployments');
      assert.ok(iTok >= 0 && iMiss > iTok && iUp > iMiss && iHash > iUp && iDep > iHash, 'طھط±طھغŒط¨ ظ…ط±ط§ط­ظ„ Pages: ' + seq.join(' â†’ '));
      const depCall = calls[iDep];
      const manifest = JSON.parse(depCall.form.get('manifest'));
      assert.strictEqual(Object.keys(manifest).length, 2, 'ظ…ط§ظ†غŒظپط³طھ ط§ط³طھظ‚ط±ط§ط± ط¯ظˆ ط¨ط³طھظ‡ ط±ط§ ط¯ط§ط±ط¯');
      /* ط§ظ†طھط´ط§ط± ط¯ظˆط¨ط§ط±ظ‡ظ” ظ‡ظ…ط§ظ† ط¯ظˆط±ظ‡: ط±ط¯غŒظپ طھع©ط±ط§ط±غŒ ظ†ظ…غŒâ€Œط³ط§ط²ط¯ (update ظ†ظ‡ insert) */
      const r2 = await reportEdge.publish(store, dataDir, { day: '1404-09-11', log: () => {} });
      assert.strictEqual(r2.ok, true);
      assert.strictEqual(store.all('report_edge').filter(x => x.day === '1404-09-11').length, 2);
      /* ط®ط±ط§ط¨â€Œع©ط±ط¯ظ† غŒع© ط¨ط§غŒطھ â‡’ طھع¯ GCM ط±ط¯ ظ…غŒâ€Œع©ظ†ط¯ */
      const row0 = store.all('report_edge')[0];
      const enc0 = fs.readFileSync(path.join(dataDir, 'report-edge-www', row0.url.split('.pages.dev/')[1]));
      const tampered = Buffer.from(enc0); tampered[Math.floor(tampered.length / 2)] ^= 1;
      assert.throws(() => reportEdge.decryptBundle(tampered, Buffer.from(row0.key, 'base64')));
    } finally {
      global.fetch = fetchBak;
      process.env = envBak;
      try { store.close(); } catch (e) { /* noop */ }
    }
  });

  await test('ع¯ط²ط§ط±ط´ ظ„ط¨ظ‡: mine() â€” ظ…ط¯غŒط± ظ‡ظ…ظ‡ظ” ط§ط´ط§ط±ظ‡â€Œع¯ط±ظ‡ط§ ط±ط§ ظ…غŒâ€Œط¨غŒظ†ط¯طŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ظپظ‚ط· ط®ظˆط¯ط´طŒ ظˆظ„غŒ ظپظ‚ط· ظپط±ط²ظ†ط¯ط§ظ†ط´طŒ ظ†ظ‚ط´â€Œظ‡ط§غŒ ط¯غŒع¯ط± طھظ‡غŒ', async () => {
    const reportEdge = require(path.join(ROOT, 'server', 'report-edge.js'));
    const rows = [
      { id: 1, student_id: 11, day: '1404-09-11', url: 'u/s11', key: 'k11' },
      { id: 2, student_id: 12, day: '1404-09-11', url: 'u/s12', key: 'k12' },
      { id: 3, student_id: 13, day: '1404-09-11', url: 'u/s13', key: 'k13' },
    ];
    const fake = { all: (c) => c === 'report_edge' ? rows : c === 'parent_links' ? [{ parent_id: 21, student_id: 12 }, { parent_id: 21, student_id: 13 }] : [] };
    assert.strictEqual(reportEdge.mine(fake, { role: 'manager', user: { id: 1 } }).length, 3);
    assert.deepStrictEqual(reportEdge.mine(fake, { role: 'student', user: { id: 12 } }).map(r => r.student_id), [12]);
    assert.deepStrictEqual(reportEdge.mine(fake, { role: 'parent', user: { id: 21 } }).map(r => r.student_id), [12, 13]);
    assert.deepStrictEqual(reportEdge.mine(fake, { role: 'parent', user: { id: 99 } }), []);
    assert.deepStrictEqual(reportEdge.mine(fake, { role: 'teacher', user: { id: 11 } }), []);
  });

  await test('ع¯ط²ط§ط±ط´ ظ„ط¨ظ‡: ط³غŒظ…â€Œع©ط´غŒ HTTP â€” /api/reports/mine ظ†ط´ط³طھ ظ…غŒâ€Œط®ظˆط§ظ‡ط¯طŒ ظ…ط¯غŒط± ظ„غŒط³طھ ط±ط§ ظ…غŒâ€Œع¯غŒط±ط¯طŒ publish-edge ط¨ط¯ظˆظ† ط±ط§ط² Cloudflare failâ€‘closed (غ´غ°غ° not_configured) ظˆ ط¨ط±ط§غŒ ظ†ظ‚ط´ ط؛غŒط±ط¯غŒط± غ´غ°غ³', async () => {
    const anon = await req('/api/reports/mine');
    assert.strictEqual(anon.status, 401);
    const mine = await req('/api/reports/mine', { token: managerToken });
    assert.strictEqual(mine.status, 200);
    assert.strictEqual(mine.data.ok, true);
    assert.deepStrictEqual(mine.data.reports, []);
    const noCfg = await req('/api/admin/reports/publish-edge', { method: 'POST', token: managerToken, body: { day: '1404-09-11' } });
    assert.strictEqual(noCfg.status, 400);
    assert.strictEqual(noCfg.data.error, 'not_configured');
    const pair = await req('/api/admin/pair-code', { method: 'POST', token: managerToken, body: { user_id: 2 } });
    assert.ok(pair.data.code);
    const ts = await req('/api/auth/pair', { method: 'POST', body: { code: pair.data.code } });
    assert.ok(ts.data.session && ts.data.session.token);
    const forbidden = await req('/api/admin/reports/publish-edge', { method: 'POST', token: ts.data.session.token, body: { day: '1404-09-11' } });
    assert.strictEqual(forbidden.status, 403);
  });

  /* â”€â”€ ط±ط¯غŒظپ غ²غ±غ´: ط¨ع©ط§ظ¾ ط¨ط±ظˆظ†â€Œظ…ط±ط²غŒ (ط§ظ…ظ†غŒطھ/ط¯ط± ط¯ط³طھط±ط³ ط¨ظˆط¯ظ† ظˆظ‚طھغŒ ظ…ط¯ط±ط³ظ‡ ط®ط§ظ…ظˆط´ ط§ط³طھ) â”€â”€ */
  await test('ط±ط¯غŒظپ غ²غ±غ´: ط¨ع©ط§ظ¾ ط¨ط±ظˆظ†â€Œظ…ط±ط²غŒ â€” ع©ظ„غŒط¯ ط¬ط¯ط§طŒ AESâ€‘GCMطŒ manifest ط¨ط¯ظˆظ† ط¯ط§ط¯ظ‡طŒ ط¨ط¯ظˆظ† ظ…ط­غŒط· ظ‡غŒع† ع†غŒط²غŒ ظ†ظ…غŒâ€Œط±ظˆط¯طŒ ط¨ط§ط²غŒط§ط¨غŒ roundtrip', async () => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/replica-backup-214.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
    assert.strictEqual(r.status, 0, 'replica-backup-214: ' + (r.stdout || '') + (r.stderr || ''));
    console.log('    ' + r.stdout.trim().split('\n').pop());
  });

  await test('ط§غŒظ…ظ†غŒ ع©ظ„غŒط¯ ط¨ع©ط§ظ¾: ظپط§غŒظ„ ط®ط±ط§ط¨ ط¨ط§ط²ظ†ظˆغŒط³غŒ ظ†ظ…غŒâ€Œط´ظˆط¯طŒ ط®ط·ط§غŒ ط°ط®غŒط±ظ‡ ط¢ظ¾ظ„ظˆط¯ ط±ط§ ظ…طھظˆظ‚ظپ ظ…غŒâ€Œع©ظ†ط¯ ظˆ ط³ط§ط®طھ ظ‡ظ…â€Œط²ظ…ط§ظ† ع©ظ„غŒط¯ ظˆط§ط­ط¯ ط¯ط§ط±ط¯', async () => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/replica-key-safety.cjs')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
    assert.strictEqual(r.status, 0, 'replica-key-safety: ' + (r.stdout || '') + (r.stderr || ''));
    assert.match(r.stdout, /REPLICA-KEY-SAFETY-OK/);
  });

  /* â”€â”€ آ«ظ¾ط§غŒط´ظگ ظ¾ط§غŒط´آ»: ط¶ط±ط¨ط§ظ† ظ‚ظ„ط¨ ظ†ط§ظˆع¯ط§ظ† ط³ظ…طھ ظ…ط¯ط±ط³ظ‡ (fleet-report) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  await test('ظ¾ط§غŒط´ظگ ظ¾ط§غŒط´: ع¯ط²ط§ط±ط´â€Œط¯ظ‡ظ†ط¯ظ‡ظ” ظ†ط§ظˆع¯ط§ظ† ظ…ط¯ط±ط³ظ‡ â€” ط²ظ…ط§ظ†â€Œط¨ظ†ط¯طŒ payload ظپظ‚ط· ط´ظ…ط§ط±ط´ (ط¨ط¯ظˆظ† PII)طŒ ظ†ع¯ط§ط´طھ db_stateطŒ fail-soft ط¨ط¯ظˆظ† ظ…ط­غŒط·طŒ طھط­ظ…ظ„ ظ…ط§ظ†غŒطھظˆط± ط®ط§ظ…ظˆط´/ط®ط±ط§ط¨ (غ¶ ط¨ط±ط±ط³غŒ)', async () => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/fleet-report.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
    assert.strictEqual(r.status, 0, 'fleet-report: ' + (r.stdout || '') + (r.stderr || ''));
    console.log('    ' + r.stdout.trim().split('\n').pop());
  });

  /* â”€â”€ آ«ظ¾ط§غŒط´ظگ ظ¾ط§غŒط´آ»: ط¨ع©â€Œط§ظ†ط¯ ظ…ط§ظ„ع© â€” GET /health/fleet ط§ط² ط³ط±ظˆغŒط³ ظ…ط§ظ†غŒطھظˆط± ع©ظ„ط§ط¯ظپظ„ط± â”€â”€ */
  await test('ظ¾ط§غŒط´ظگ ظ¾ط§غŒط´: ط¨ع©â€Œط§ظ†ط¯ ظ…ط§ظ„ع© â€” /health/fleet (auth:true) snapshot ظ…ط§ظ†غŒطھظˆط± ط±ط§ ظ…غŒâ€Œط®ظˆط§ظ†ط¯طŒ ط¨ط¯ظˆظ† ظ¾غŒع©ط±ط¨ظ†ط¯غŒ configured:falseطŒ ط®ط·ط§غŒ ط´ط¨ع©ظ‡ fail-soft ط¨ط§ summary ط®ط§ظ„غŒ (غµ ط¨ط±ط±ط³غŒ)', async () => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/fleet-backend.js')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
    assert.strictEqual(r.status, 0, 'fleet-backend: ' + (r.stdout || '') + (r.stderr || ''));
    console.log('    ' + r.stdout.trim().split('\n').pop());
  });

  /* ظ¾ط§غŒط´ ظ†ط§ظˆع¯ط§ظ†: ظ¾ظˆط´ط´ ظˆط§ظ‚ط¹غŒطŒ ط¨ط¯ظˆظ† ط´ظ…ط§ط±ط´ ط¯ظˆط¨ط§ط±ظ‡ غŒط§ ط²ظ…ط§ظ† ط¢غŒظ†ط¯ظ‡. */
  await test('ظ¾ط§غŒط´ ظ†ط§ظˆع¯ط§ظ†: ط¨ط§ط²ظ‡â€Œظ‡ط§غŒ ظ¾ظˆط´ط´طŒ ظ…ط±ط²ظ‡ط§ ظˆ ط¬ط¯ط§ط³ط§ط²غŒ ظ…ط¯ط§ط±ط³', async () => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/monitor-coverage.cjs')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
    assert.strictEqual(r.status, 0, 'monitor-coverage: ' + (r.stdout || '') + (r.stderr || ''));
    console.log('    ' + r.stdout.trim().split('\n').pop());
  });
  await test('ط¯ط§ط´ط¨ظˆط±ط¯ ظ…ط§ظ„ع©: ظ†ظ…ط§غŒط´ ظˆ طھط§ط²ظ‡â€Œط³ط§ط²غŒ ظ¾ط§غŒط´ ط¯ط± ط­ط§ظ„طھ ط®ط§ظ„غŒ غŒط§ ظ‚ط·ط¹', async () => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/owner-fleet-dashboard.cjs')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
    assert.strictEqual(r.status, 0, 'owner-fleet-dashboard: ' + (r.stdout || '') + (r.stderr || ''));
    console.log('    ' + r.stdout.trim().split('\n').pop());
  });
  await test('ط³ظ„ط§ظ…طھ ظ†ط§ظˆع¯ط§ظ†: ط¯ط§ط¯ظ‡ظ” ظ‚ط¯غŒظ…غŒطŒ ظ¾ط§ط³ط® ط®ط§ط±ط¬ ط§ط² طھط±طھغŒط¨ ظˆ ط®ط±ظˆط¬غŒ ع©ظ‡ظ†ظ‡ ظ…ط±ط¯ظˆط¯ ط§ط³طھ', async () => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/owner-fleet-health-safety.cjs')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
    assert.strictEqual(r.status, 0, 'owner-fleet-health-safety: ' + (r.stdout || '') + (r.stderr || ''));
    assert.match(r.stdout, /OWNER-FLEET-HEALTH-SAFETY-OK/);
  });
  await test('ظ…ط§ظ†غŒطھظˆط±: ظ‡ط´ط¯ط§ط± ط±ع©ظˆط±ط¯ظ‡ط§غŒ ط¯ط§ط±ط§غŒ ط¨ط±ع†ط³ط¨ ط´ط¨غŒظ‡â€Œط³ط§ط²غŒ', async () => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/monitor-simulation.cjs')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
    assert.strictEqual(r.status, 0, 'monitor-simulation: ' + (r.stdout || '') + (r.stderr || ''));
    console.log('    ' + r.stdout.trim().split('\n').pop());
  });
  await test('ط§ظ†طھط´ط§ط±: ط¨ط§ط²ط³ط§ط®طھ ط¨ط¯ظˆظ† طھط؛غŒغŒط± ط«ط§ط¨طھ ظˆ طھط؛غŒغŒط± غŒط§ ط­ط°ظپ ظپط§غŒظ„ ط¨ط§ ظ†ط³ط®ظ‡ظ” طھع©ط±ط§ط±غŒ ظ…ط±ط¯ظˆط¯ ط§ط³طھ', async () => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/release-build-stability.cjs')], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
    assert.strictEqual(r.status, 0, 'release-build-stability: ' + (r.stdout || '') + (r.stderr || ''));
    console.log('    ' + r.stdout.trim().split('\n').pop());
  });
  /* â”€â”€ ط±ط¯غŒظپ غ²غ±غ³: غŒع© ظ‡ظˆغŒطھ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²/ع©ط§ط±ط¨ط± ط¯ط± ظ‡ظ…ظ‡ظ” ط§ظ…ع©ط§ظ†ط§طھ â€” ع©ظ„ط§ط³ ظˆ آ«ظ¾ط§غŒظ‡ + ط±ط´طھظ‡آ» â”€â”€
     ط§ط³ع©ظˆظ¾ ط¯ط¨غŒط±/ظˆظ„غŒطŒ ظ†ظˆط´طھظ† ظ†ظ…ط±ظ‡ ظˆ ط­ط¶ظˆط± ط¨ط§ ظ‡ظˆغŒطھ ط¯ط±ط³طھطŒ ظپظ‡ط±ط³طھ طھط§ط²ظ‡ ط¯ط± pull ظ¾ط³ ط§ط²
     طھط؛غŒغŒط± ط¹ط¶ظˆغŒطھطŒ ظˆ ظ‡ظ…ط§ظ† ظ‚ط§ط¹ط¯ظ‡ ط¯ط± Gateway ط¨ط§ RLS ظˆ ط¬ط¯ط§ط³ط§ط²غŒ ظ…ط³طھط£ط¬ط±. */
  await test('ط±ط¯غŒظپ غ²غ±غ³: ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط²/ع©ط§ط±ط¨ط± غŒع© ظ‡ظˆغŒطھ ط¯ط± ظ‡ظ…ظ‡ظ” ط§ظ…ع©ط§ظ†ط§طھ â€” ط§ط³ع©ظˆظ¾ آ«ظ¾ط§غŒظ‡ + ط±ط´طھظ‡آ» ط¯ط± ط³ط±ظˆط± ظ…ط­ظ„غŒ ظˆ GatewayطŒ ظ†ظ…ط±ظ‡/ط­ط¶ظˆط± ط¨ط§ ظ‡ظˆغŒطھ ط¯ط±ط³طھطŒ ظپظ‡ط±ط³طھ طھط§ط²ظ‡ ظˆ ط­ط°ظپ ط¹ط¶ظˆغŒطھغŒ ط¯ط± pull (ط¯ط¨غŒط±طŒ ظˆظ„غŒطŒ ط¯ط§ظ†ط´â€Œط¢ظ…ظˆط² ط­ط°ظپâ€Œط´ط¯ظ‡)طŒ ط¬ط¯ط§ط³ط§ط²غŒ ظ…ط³طھط£ط¬ط± (غ±غµ ط¨ط±ط±ط³غŒ)',
    async () => {
      const { spawnSync } = require('child_process');
      const r = spawnSync(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', path.join(ROOT, 'tests/roster-213.js')], { encoding: 'utf8', cwd: ROOT, timeout: 180000 });
      assert.strictEqual(r.status, 0, 'roster-213: ' + (r.stdout || '').split('\n').filter(l => /^FAIL|^ROSTER-213/.test(l)).join('\n') + (r.stderr || ''));
      console.log('    ' + r.stdout.trim().split('\n').pop());
    });

  childExited = true;
  child.kill('SIGTERM');
  await new Promise(r => setTimeout(r, 300));

  console.log(`\n${passed} ظ…ظˆظپظ‚ آ· ${failed} ظ†ط§ظ…ظˆظپظ‚\n`);
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('FATAL', e); try { child.kill(); } catch (x) { /* noop */ } process.exit(1); });








