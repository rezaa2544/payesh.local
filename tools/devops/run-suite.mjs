import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const node = (...args) => [process.execPath, '--experimental-sqlite', '--disable-warning=ExperimentalWarning', ...args];
const suites = {
  guardrails: [node('--test', 'tests/devops/gate.test.mjs', 'tests/devops/recovery.test.mjs', 'tests/devops/operations.test.mjs', 'tests/devops/release.test.mjs', 'tests/devops/probe.test.mjs', 'tests/devops/data-service-sums.test.mjs'), node('tools/devops/audit-workflows.mjs')],
  node: [node('tests/run.js'), node('tests/data-service-upgrade-safety.cjs'), node('tests/release-build-stability.cjs'), node('tests/fuzz83-independent-replay.js')],
  security: [node('tests/leak-matrix-57.js'), node('tests/pull-leak-57.js'), node('tests/pull-leak-57-negative.js'), node('tests/replica-key-safety.cjs')],
  offline: [node('tests/outbox-40.js'), node('tests/convergence-41.js'), node('tests/chaos-47.js')] ,
  recovery: [node('--test', 'tests/devops/recovery.test.mjs'), node('tests/replica-backup-214.js')],
  postgres: [node('tools/backup-111.mjs', 'drill', '--fresh-cluster'), node('tests/offline-119.js'), node('tests/migrate-atomic-126.js'), node('tests/migrations-86.js')],
};
export function isolatedEnv(source, group) {
  // Default deny: do not pass arbitrary secrets, runner artifact tokens or preload flags.
  const inherited = new Set(['PATH','HOME','USER','LOGNAME','LANG','LC_ALL','TZ','TERM','CI','TMP','TEMP','TMPDIR','USERPROFILE','APPDATA','LOCALAPPDATA','SystemRoot','WINDIR','COMSPEC','PATHEXT','SYSTEMDRIVE','OS','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE']);
  const env = Object.fromEntries(Object.entries(source).filter(([k]) => inherited.has(k)));
  if(group === 'postgres') {
    if(source.PAYESH_DEVOPS_DISPOSABLE_PG !== '1') throw new Error('Explicit disposable PostgreSQL acknowledgment required');
    for (const k of ['PAYESH_PG_ADMIN', 'PAYESH_PG_RUNTIME']) {
      const u = new URL(source[k] || 'invalid:');
      if (!['postgres:','postgresql:'].includes(u.protocol) || u.search || u.hash || !['127.0.0.1','localhost','[::1]'].includes(u.hostname) || !['payesh_devops','postgres'].includes(u.pathname.slice(1))) throw new Error('Postgres suite permits only the dedicated loopback CI database');
      env[k] = source[k];
    }
    for (const k of ['PAYESH_PG_BIN','PAYESH_PG_CLIENT_BIN']) if(source[k]) env[k] = source[k];
    env.OFF119_REQUIRE_PG='1'; env.MIG126_REQUIRE_PG='1';env.MG86_REQUIRE_PG='1';
  }
  env.PAYESH_AUTO_BACKUP='0';env.PAYESH_UPDATE_AUTO='0';env.PAYESH_CLOUD_AUTO='0';env.PAYESH_REPLICA_AUTO='0';
  return env;
}
if(process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [group, outDir = '.devops-evidence'] = process.argv.slice(2);
  try {
    if (!suites[group]) throw new Error('unknown suite');
    const major=Number(process.versions.node.split('.')[0]); if(major<22)throw new Error('Node >=22 required');
    const sha=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).stdout.trim();
    if(!/^[0-9a-f]{40}$/.test(sha))throw new Error('cannot identify tested commit');
    const sandbox=fs.mkdtempSync(path.join(os.tmpdir(),'payesh-devops-'));
    const env=isolatedEnv(process.env,group);env.PAYESH_DATA=path.join(sandbox,'data');
    const clean=()=>{const r=spawnSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'});return r.status===0&&r.stdout.trim()==='';};
    const treeClean=clean();
    const receipt={schema:1,group,sha,treeClean,scope:'synthetic',status:'failure',exitCode:1,startedAt:new Date().toISOString(),commands:[]};
    fs.mkdirSync(outDir,{recursive:true});const log=fs.openSync(path.join(outDir,group+'.log'),'w',0o600);
    try {
      for(const argv of suites[group]) {
        console.log('DEVOPS-RUN',group,argv.slice(1).join(' '));
        const r=spawnSync(argv[0],argv.slice(1),{cwd:root,env,stdio:['ignore',log,log],timeout:12*60000,killSignal:'SIGKILL'});
        const code=r.status ?? 1;receipt.commands.push({argv:[path.basename(argv[0]),...argv.slice(1)],exitCode:code});
        // Continue collecting diagnostics; aggregate still fails on any nonzero exit.
      }
      receipt.exitCode=receipt.commands.length===suites[group].length&&receipt.commands.every(c=>c.exitCode===0)?0:1;
      receipt.status=receipt.exitCode===0?'success':'failure';
    } finally {
      receipt.treeClean=receipt.treeClean&&clean()&&spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).stdout.trim()===sha;
      fs.closeSync(log);fs.rmSync(sandbox,{recursive:true,force:true});receipt.finishedAt=new Date().toISOString();
      fs.writeFileSync(path.join(outDir,group+'.receipt.json'),JSON.stringify(receipt,null,2)+'\n');
    }
    console.log(JSON.stringify({group,status:receipt.status,commands:receipt.commands.length}));process.exitCode=receipt.exitCode;
  }catch(e){console.error('DEVOPS-SUITE-BLOCKED',e.message);process.exitCode=1;}
}
