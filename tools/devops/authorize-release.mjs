// Read-only release authorization. No upload/deploy/version mutation is implemented here.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const required=['devops-assurance.yml','native-client.yml','win32-edition.yml'];
export function verdict(runs,{sha,repository}) {
 const errors=[],evidence=[];
 if(!/^[a-f0-9]{40}$/.test(sha||'')||!/^[-\w.]+\/[-\w.]+$/.test(repository||''))return {ok:false,errors:['invalid_identity']};
 for(const workflow of required){
  const all=runs.filter(r=>r.path===`.github/workflows/${workflow}`&&r.head_sha===sha&&r.head_branch==='main'&&r.event==='push'&&r.repository?.full_name===repository);
  const latest=all.sort((a,b)=>b.run_number-a.run_number||b.run_attempt-a.run_attempt)[0];
  if(latest)evidence.push({workflow,runId:latest.id,runAttempt:latest.run_attempt,url:latest.html_url,sha:latest.head_sha,conclusion:latest.conclusion});
  if(!latest||latest.status!=='completed'||latest.conclusion!=='success')errors.push(`blocked:${workflow}`);
 }
 return {ok:errors.length===0,sha,repository,errors,evidence};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const [sha]=process.argv.slice(2),repository=process.env.GITHUB_REPOSITORY,token=process.env.GH_TOKEN;
  if(!token||!repository||!/^[a-f0-9]{40}$/.test(sha||''))throw new Error('identity and read-only API token required');
  const runs=[];
  for(const workflow of required){
   const url=`https://api.github.com/repos/${repository}/actions/workflows/${workflow}/runs?head_sha=${sha}&event=push&per_page=100`;
   const r=await fetch(url,{headers:{Authorization:`Bearer ${token}`,Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(20000)});
   if(!r.ok)throw new Error('GitHub read failed');
   runs.push(...(await r.json()).workflow_runs);
  }
  const r=verdict(runs,{sha,repository});console.log(JSON.stringify(r,null,2));process.exitCode=r.ok?0:1;
 }catch{console.error('DEVOPS-RELEASE-BLOCKED unverifiable build evidence');process.exitCode=1;}
}
