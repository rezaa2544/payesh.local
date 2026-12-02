'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
(async () => {
  const source = fs.readFileSync('services/monitor-service/worker.js');
  const { FleetStore2 } = await import('data:text/javascript;base64,' + source.toString('base64'));
  const db = new DatabaseSync(':memory:');
  const sql = { exec(q, ...params) { const statement = db.prepare(q); return { toArray: () => statement.all(...params) }; } };
  const exec = sql.exec.bind(sql);
  sql.exec = (q, ...params) => {
    if (/^\s*(CREATE|INSERT|UPDATE|DELETE)/i.test(q)) { db.prepare(q).run(...params); return { toArray: () => [] }; }
    return exec(q, ...params);
  };
  const store = new FleetStore2({storage:{sql}}, {OWNER_TOKEN:'artificial-test-secret'});
  const insert = db.prepare('INSERT INTO schools(school_id,name,seen_at,first_seen_at) VALUES(?,?,?,?)');
  const now = Date.now();
  insert.run('synthetic-1', 'شبیه‌سازی ۰۱', now, now);
  insert.run('synthetic-2', 'شبیه سازی ۰۲', now, now);
  insert.run('other', 'مدرسه الف', now, now);
  const response = store.report(); const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.kpi.schools_total, 3);
  assert.equal(body.kpi.labeled_simulation_count, 2);
  for (const [i, name] of ['=1+1','+1','-1','@X','\t=2'].entries()) insert.run('formula-' + i, name, now, now);
  const csv = await store.exportCsv().text();
  for (const name of ['=1+1','+1','-1','@X','\t=2']) assert.ok(csv.includes('"\''+name+'"'), 'unsafe CSV field: ' + name);
  db.close();
  console.log('MONITOR-SIMULATION 3/3');
})().catch(e => {console.error(e.stack || e); process.exitCode=1;});
