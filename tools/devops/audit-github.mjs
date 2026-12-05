// Explicitly read-only GitHub control audit. Never fetches secret values or changes a setting.
import fs from 'node:fs';
const repository=process.env.GITHUB_REPOSITORY||'rezaa2544/payesh.local';
if(!/^[-\w.]+\/[-\w.]+$/.test(repository))throw new Error('invalid repository');
const headers={Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
if(process.env.GH_TOKEN)headers.Authorization=`Bearer ${process.env.GH_TOKEN}`;
const results={};
for(const [name,route] of Object.entries({repository:'',main:'/branches/main',rulesets:'/rulesets?includes_parents=true',classic:'/branches/main/protection',permissions:'/actions/permissions/workflow',environments:'/environments'})){
 try{const r=await fetch(`https://api.github.com/repos/${repository}${route}`,{headers,signal:AbortSignal.timeout(15000)});results[name]={status:r.status,data:r.ok?await r.json():null};}catch{results[name]={status:0,data:null};}
}
const rules=[];
for(const r of results.rulesets.data||[]){
 try{const x=await fetch(`https://api.github.com/repos/${repository}/rulesets/${Number(r.id)}`,{headers,signal:AbortSignal.timeout(15000)});if(x.ok){const d=await x.json();rules.push({id:d.id,name:d.name,enforcement:d.enforcement,conditions:d.conditions,rules:d.rules,bypass_actors:d.bypass_actors});}}catch{}
}
const classic=results.classic.data;
const report={schema:1,at:new Date().toISOString(),repository,mode:'read-only',mainSha:results.main.data?.commit?.sha||null,
 endpointStatus:Object.fromEntries(Object.entries(results).map(([k,v])=>[k,v.status])),
 classicRequiredChecks:classic?.required_status_checks?.checks||[],rulesets:rules,
 workflowToken:results.permissions.data||null,
 environments:(results.environments.data?.environments||[]).map(e=>({name:e.name,protectionRules:e.protection_rules,deploymentBranchPolicy:e.deployment_branch_policy})),
 activationStatus:'manual-review-required; a configured environment is not evidence that publishers use it',
 productionDataRead:false,settingsChanged:false};
fs.writeFileSync(process.argv[2]||'devops-github-audit.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({mode:report.mode,mainSha:report.mainSha,endpointStatus:report.endpointStatus,environments:report.environments.map(e=>e.name)}));
if(Object.values(results).some(x=>![200,404].includes(x.status)))process.exitCode=1;
