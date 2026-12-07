import test from 'node:test';
import assert from 'node:assert/strict';
import { isolatedEnv } from '../../tools/devops/run-suite.mjs';
test('test subprocesses never inherit production credentials',()=>{
 const e=isolatedEnv({PATH:'/bin',ACTIONS_RUNTIME_TOKEN:'secret',CUSTOM_API_SECRET:'secret',PAYESH_DATA:'/production',PAYESH_FIELD_KEYS:'secret',PGURL:'production',DATABASE_URL:'production',AWS_SECRET_ACCESS_KEY:'secret',TELEGRAM_BOT_TOKEN:'secret',GH_TOKEN:'secret',NODE_OPTIONS:'--require=/unsafe'},'node');
 for(const k of ['ACTIONS_RUNTIME_TOKEN','CUSTOM_API_SECRET','PAYESH_DATA','PAYESH_FIELD_KEYS','PGURL','DATABASE_URL','AWS_SECRET_ACCESS_KEY','TELEGRAM_BOT_TOKEN','GH_TOKEN','NODE_OPTIONS']) assert.equal(k in e,false,k);
 assert.equal(e.PATH,'/bin');assert.equal(e.PAYESH_UPDATE_AUTO,'0');
});
for(const url of ['postgres://u:p@example.com/payesh_devops','postgres://u:p@127.0.0.1/production','postgres://u:p@localhost/school'])test('refuse non-dedicated PostgreSQL '+new URL(url).hostname+new URL(url).pathname,()=>assert.throws(()=>isolatedEnv({PAYESH_DEVOPS_DISPOSABLE_PG:'1',PAYESH_PG_ADMIN:url,PAYESH_PG_RUNTIME:url},'postgres')));
test('allow dedicated loopback throwaway database only',()=>{const url='postgres://postgres@127.0.0.1:5432/payesh_devops';const e=isolatedEnv({PAYESH_DEVOPS_DISPOSABLE_PG:'1',PAYESH_PG_ADMIN:url,PAYESH_PG_RUNTIME:url},'postgres');assert.equal(e.PAYESH_PG_ADMIN,url);assert.equal(e.OFF119_REQUIRE_PG,'1');});

for(const url of ['postgres://u@localhost/payesh_devops?host=example.com','https://u@localhost/payesh_devops'])test('reject PG protocol/query override '+new URL(url).protocol,()=>assert.throws(()=>isolatedEnv({PAYESH_DEVOPS_DISPOSABLE_PG:'1',PAYESH_PG_ADMIN:url,PAYESH_PG_RUNTIME:url},'postgres')));
test('reject absent disposable-cluster acknowledgment',()=>assert.throws(()=>isolatedEnv({PAYESH_PG_ADMIN:'postgres://u@localhost/payesh_devops'},'postgres')));

// Provider credential checks never accept expired/temporary/unknown tokens as permanent.
const {validateTokenResponse}=await import('../../tools/devops/verify-pages-credential.mjs');
test('Pages token introspection requires active non-expiring API identity',()=>{
 assert.equal(validateTokenResponse({success:true,result:{status:'active',expires_on:null}}).active,true);
 for(const j of [null,{}, {success:false}, {success:true,result:{status:'expired'}}, {success:true,result:{status:'active',expires_on:'2099-01-01'}}])assert.throws(()=>validateTokenResponse(j));
});
