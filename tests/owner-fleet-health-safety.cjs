'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'apps/owner-panel/web/index.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'apps/owner-panel/web/app.js'), 'utf8');
const claims = {typ:'platform',v:1,sub:'11111111-1111-4111-8111-111111111111',role:'platform_owner',exp:Date.now()+3600000};
const token = 'platform.v1.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.test';
const wait = () => new Promise(r => setTimeout(r, 25));
const response = body => ({status:200, headers:{get:()=> 'application/json'}, json:async()=>body});
const report = () => ({ok:true,configured:true,reachable:true,generated_at:Date.now(),stale_ms:900000,kpi:{schools_total:1,schools_online:1,infra_total:1,infra_ok:1,alerts_open:0,fleet_uptime_pct_24h:100,students_total:20,users_active_total:1,versions:{}},infra:[]});
const snapshot = () => ({ok:true,reachable:true,generated_at:Date.now(),stale_ms:900000,schools:[{school_id:'synthetic',name:'Synthetic',online:true,seen_at:Date.now(),stale_ms:0,db_state:'ok',relay_state:'ok'}]});
async function setup(shortTimeout = false) {
  const dom = new JSDOM(html, {url:'http://localhost/',runScripts:'outside-only'}), win=dom.window;
  win.OWNER_PANEL_NO_AUTOBOOT=true;
  if (shortTimeout) {
    const realSetTimeout = win.setTimeout.bind(win);
    win.setTimeout = (fn, ms) => realSetTimeout(fn, ms === 10000 ? 30 : ms);
  }
  let reports=report(), snap=snapshot(), resolveOld, reportCalls=0, timer=null, downloads=0, exported='';
  win.setInterval = fn => {timer=fn;return 1}; win.clearInterval=()=>{timer=null};
  win.Blob = function(parts) { exported=parts.join(''); };
  win.URL.createObjectURL=()=>{downloads++;return 'blob:test'}; win.URL.revokeObjectURL=()=>{};
  const fetch = async url => {
    if (url.endsWith('/health/fleet/report')) {reportCalls++; if(reports==='hang') return new Promise(()=>{}); if(reports==='defer') return new Promise(r => {resolveOld=body=>r(response(body))});return response(reports);}
    if (url.endsWith('/health/fleet')) return response(snap);
    if (url.includes('/health/fleet/events')) return response({ok:true,reachable:true,generated_at:Date.now(),events:[]});
    if (url.includes('/health/fleet/history')) return response({ok:true,reachable:true,generated_at:Date.now(),buckets:[{ts:Date.now(),online:true}]});
    if (url.endsWith('/health/summary')) return response({ok:true,configured:true,instance:'test',content_default:'deny'});
    if (url.endsWith('/dashboard')) return response({ok:true,dashboard:{}});
    return response({ok:true,tenants:[]});
  };
  win.eval(js); const app=win.OwnerPanel.createApp({document:win.document,window:win,fetch,session:token});
  await app.start(); await wait();
  return {win,doc:win.document,app,setReport:v=>{reports=v},setSnap:v=>{snap=v},resolveOld:v=>resolveOld(v),timer:()=>timer,downloads:()=>downloads,exported:()=>exported,calls:()=>reportCalls,close:()=>win.close()};
}
(async()=>{
  let n=0; async function test(name,fn){await fn(); n++; console.log('PASS '+name);}
  await test('stale report is not presented as live or green',async()=>{
    const x=await setup(); const r=report();r.generated_at-=3600000;x.setReport(r);await x.app.show('health'); await wait();
    assert.doesNotMatch(x.doc.querySelector('#page').textContent,/همه‌چیز سبز است/);
    assert.equal(x.doc.querySelector('[data-fleet-state="online"]'),null);x.close();
  });
  await test('incomplete KPI never appears green',async()=>{
    const x=await setup(); const r=report(); delete r.kpi.fleet_uptime_pct_24h; delete r.kpi.students_total;
    x.setReport(r); await x.app.show('health'); await wait();
    assert.doesNotMatch(x.doc.querySelector('#page').textContent,/همه‌چیز سبز است/);
    assert.match(x.doc.querySelector('#page').textContent,/ناقص یا قدیمی/); x.close();
  });
  await test('failed refresh removes previous chart and prevents stale export',async()=>{
    const x=await setup();await x.app.show('health');await wait();assert.ok(x.doc.querySelector('[data-fleet-state="online"]'));
    x.doc.querySelector('[data-action="fleet-chart"]').click();await wait();assert.ok(x.doc.querySelector('[data-fleet="chart"]'));
    x.setReport({ok:true,configured:true,reachable:false});x.doc.querySelector('[data-action="fleet-refresh"]').click();await wait();
    assert.equal(x.doc.querySelector('[data-fleet="chart"]'),null);
    x.doc.querySelector('[data-action="fleet-json"]').click();await wait();assert.equal(x.downloads(),0);x.close();
  });
  await test('old response cannot replace a later refresh',async()=>{
    const x=await setup();x.setReport('defer');const first=x.app.show('health');await wait();
    const newer=report();newer.kpi.schools_online=0;newer.kpi.alerts_open=1;x.setReport(newer);x.doc.querySelector('[data-action="fleet-refresh"]').click();await wait();
    const before=x.doc.querySelector('[data-metric="fleet-alerts"]').textContent;
    x.resolveOld(report());await first;await wait();assert.equal(x.doc.querySelector('[data-metric="fleet-alerts"]').textContent,before);x.close();
  });
  await test('stale snapshot and stale infra are not marked live',async()=>{
    const x=await setup();const s=snapshot();s.schools[0].seen_at-=3600000;const r=report();r.infra=[{name:'old',ok:true,fresh:true,checked_at:Date.now()-3600000,url:'test',status:200,ms:2}];x.setSnap(s);x.setReport(r);await x.app.show('health');await wait();
    assert.equal(x.doc.querySelector('[data-fleet-state="online"]'),null);
    assert.notEqual(x.doc.querySelector('[data-infra="old"]').textContent,'سالم');x.close();
  });
  await test('CSV neutralizes spreadsheet formulas in text fields',async()=>{
    for (const name of ['=1+1','+1','-1','@X','\t=2']) {
      const x=await setup(); const s=snapshot();s.schools[0].name=name;x.setSnap(s);
      await x.app.show('health');await wait();x.doc.querySelector('[data-action="fleet-csv"]').click();await wait();
      assert.equal(x.downloads(),1);assert.ok(x.exported().includes('"\''+name+'"'),x.exported());x.close();
    }
  });
  await test('hanging refresh times out and does not retain live state',async()=>{
    const x=await setup(true);await x.app.show('health');await wait();assert.ok(x.doc.querySelector('[data-fleet-state="online"]'));
    x.setReport('hang');x.doc.querySelector('[data-action="fleet-refresh"]').click();await new Promise(r=>setTimeout(r,100));
    assert.equal(x.doc.querySelector('[data-fleet-state="online"]'),null);
    assert.match(x.doc.querySelector('#page').textContent,/مهلت/);x.close();
  });
  await test('visible data expires without needing another server response',async()=>{
    const x=await setup();const r=report(),s=snapshot();r.stale_ms=120;s.stale_ms=120;x.setReport(r);x.setSnap(s);await x.app.show('health');await wait();
    assert.ok(x.doc.querySelector('[data-fleet-state="online"]'));await new Promise(r=>setTimeout(r,160));
    assert.equal(x.doc.querySelector('[data-fleet-state="online"]'),null);
    assert.match(x.doc.querySelector('#page').textContent,/منقضی/);x.close();
  });
  console.log('OWNER-FLEET-HEALTH-SAFETY-OK '+n);
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
