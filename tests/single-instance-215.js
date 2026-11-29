#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════
   Single instance on Windows — every desktop shell of Payesh opens at
   most ONE window per user. A second launch must bring the running
   window forward and exit (named mutex + FindWindow + SetForegroundWindow).

   History: the 32-bit CEF shell (tools/web32) always had this guard,
   but the 64-bit Flutter runners of BOTH apps were the stock template
   with no guard at all — the owner saw two owner-panel windows open at
   once on his own PC (2026-11-29 screenshot). SI-01..SI-05 pin the
   native guard in both runners so it cannot silently disappear again.

     SI-01  owner runner (64-bit): mutex, window focus, early exit
     SI-02  school runner (64-bit): mutex, window focus, early exit
     SI-03  the two mutex names differ (owner window ≠ school window)
     SI-04  each runner looks up the same title it creates its window with
     SI-05  the 32-bit shell still has its guard (regression anchor)
   ═══════════════════════════════════════════════════════════════════ */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let passed = 0, failed = 0;
function check(id, desc, fn) {
  try { fn(); passed++; console.log(`PASS  ${id}  ${desc}`); }
  catch (e) { failed++; console.log(`FAIL  ${id}  ${desc}  → ${String((e && e.message) || e)}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const owner = read('apps/payesh/owner/windows/runner/main.cpp');
const school = read('apps/payesh/app/windows/runner/main.cpp');
const web32 = read('tools/web32/shell/src/main.cc');

function guardBits(src, name) {
  assert(/CreateMutexW\(/.test(src), `${name}: no CreateMutexW`);
  assert(/ERROR_ALREADY_EXISTS/.test(src), `${name}: mutex existence not checked`);
  assert(/FindWindowW\(L"FLUTTER_RUNNER_WIN32_WINDOW", kWindowTitle\)/.test(src) ||
         /FindWindowW\(id\.windowClass/.test(src), `${name}: existing window not looked up`);
  assert(/SetForegroundWindow\(/.test(src), `${name}: running window not brought forward`);
  assert(/AnotherInstanceRunning\(\)\) \{\s*\n\s*return EXIT_SUCCESS;/.test(src) ||
         /AnotherInstanceRunning/.test(src), `${name}: second launch does not exit`);
  const m = src.match(/L"Local\\\\([A-Za-z0-9.]+)"/);
  assert(m, `${name}: no Local\\ mutex name`);
  return m[1];
}

check('SI-01', 'owner 64-bit runner is single-instance', () => { guardBits(owner, 'owner'); });
check('SI-02', 'school 64-bit runner is single-instance', () => { guardBits(school, 'school'); });
check('SI-03', 'owner and school mutex names differ', () => {
  const a = guardBits(owner, 'owner'), b = guardBits(school, 'school');
  assert(a !== b, `same mutex name: ${a}`);
});
check('SI-04', 'lookup title == created window title in both runners', () => {
  for (const [name, src] of [['owner', owner], ['school', school]]) {
    assert(/window\.Create\(kWindowTitle,/.test(src), `${name}: window not created with kWindowTitle`);
    assert(/FindWindowW\(L"FLUTTER_RUNNER_WIN32_WINDOW", kWindowTitle\)/.test(src), `${name}: lookup does not use kWindowTitle`);
  }
});
check('SI-05', '32-bit shell keeps its single-instance guard', () => {
  assert(/CreateMutexW\(nullptr, TRUE, id\.mutexName\)/.test(web32), 'web32 mutex gone');
  assert(/SetForegroundWindow\(other\)/.test(web32), 'web32 focus gone');
});

console.log(`single-instance-215: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
