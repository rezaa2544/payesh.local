import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../../tools/devops/gate.mjs';
const sha = 'a'.repeat(40), now = Date.now();
const policy = { schema: 1, groups: ['a', 'b'], maxEvidenceAgeHours: 24 };
const receipt = group => ({ schema: 1, group, sha, scope: 'synthetic', treeClean: true, status: 'success', exitCode: 0, finishedAt: new Date(now).toISOString(), commands: [{ argv: ['test'], exitCode: 0 }] });
const run = e => evaluate(policy, e, { sha, now });
test('accept complete same-SHA successful receipts', () => assert.equal(run(['a', 'b'].map(receipt)).ok, true));
for (const status of ['skipped', 'cancelled', 'neutral', 'failure', 'timed_out', 'unknown', undefined]) test(`reject ${status}`, () => { const r = receipt('b'); r.status = status; assert.equal(run([receipt('a'), r]).ok, false); });
test('reject missing dependency receipt', () => assert.equal(run([receipt('a')]).ok, false));
test('reject duplicate group', () => assert.equal(run([receipt('a'), receipt('b'), receipt('a')]).ok, false));
for (const [key,value] of [['treeClean',false],['sha','b'.repeat(40)],['scope','production'],['exitCode',1],['schema',2],['commands',[]],['finishedAt','invalid']]) test(`reject invalid ${key}`, () => { const r = receipt('b'); r[key] = value; assert.equal(run([receipt('a'), r]).ok, false); });
test('reject stale receipt', () => { const r = receipt('b'); r.finishedAt = new Date(now - 25*3600000).toISOString(); assert.equal(run([receipt('a'),r]).ok,false); });
test('reject future receipt', () => { const r = receipt('b'); r.finishedAt = new Date(now + 3600000).toISOString(); assert.equal(run([receipt('a'),r]).ok,false); });
test('reject hidden command failure', () => { const r=receipt('b');r.commands[0].exitCode=1;assert.equal(run([receipt('a'),r]).ok,false); });
test('reject malformed policy', () => assert.equal(evaluate({...policy,groups:[]},[],{sha,now}).ok,false));
test('reject absent evidence', () => assert.equal(evaluate(policy,null,{sha,now}).ok,false));

for(const maxEvidenceAgeHours of [undefined,0,-1,25,Infinity,'24'])test('reject invalid freshness policy '+maxEvidenceAgeHours,()=>assert.equal(evaluate({...policy,maxEvidenceAgeHours},['a','b'].map(receipt),{sha,now}).ok,false));
