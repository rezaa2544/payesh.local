import test from 'node:test';import assert from 'node:assert/strict';import {verdict} from '../../tools/devops/authorize-release.mjs';
const sha='a'.repeat(40),repository='example/payesh',opts={sha,repository};
const runs=()=>['devops-assurance.yml','native-client.yml','win32-edition.yml'].map(path=>({path:'.github/workflows/'+path,head_sha:sha,head_branch:'main',event:'push',repository:{full_name:repository},run_number:4,run_attempt:1,status:'completed',conclusion:'success'}));
test('authorize all three successful workflows at identical SHA',()=>assert.equal(verdict(runs(),opts).ok,true));
for(const [key,value] of [['head_sha','b'.repeat(40)],['event','pull_request'],['head_branch','feature'],['conclusion','skipped'],['status','in_progress']])test('reject altered '+key,()=>{const r=runs();r[0][key]=value;assert.equal(verdict(r,opts).ok,false);});
test('reject evidence from another repository',()=>{const r=runs();r[0].repository.full_name='other/payesh';assert.equal(verdict(r,opts).ok,false);});
test('never use an earlier success to hide a failed rerun',()=>{const r=runs();r.push({...r[0],run_attempt:2,conclusion:'failure'});assert.equal(verdict(r,opts).ok,false);});
test('missing native workflow blocks authorization',()=>assert.equal(verdict(runs().slice(0,2),opts).ok,false));
