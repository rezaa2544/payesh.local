// Fail-closed, same-SHA release admission. Only reads GitHub; never builds or publishes.
import fs from 'node:fs';
import {verdict} from './authorize-release.mjs';
const sha=process.argv[2],repo=process.env.GITHUB_REPOSITORY||'rezaa2544/payesh.local',token=process.env.GH_TOKEN;
if(!/^[a-f0-9]{40}$/.test(sha||'')||!/^[-\w.]+\/[-\w.]+$/.test(repo)||!token)throw new Error('Release admission requires source identity and read token');
const deadline=Date.now()+90*60*1000;
async function get(route){const r=await fetch(`https://api.github.com/repos/${repo}${route}`,{headers:{Authorization:`Bearer ${token}`,Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(20000)});if(!r.ok)throw new Error('Admission API unavailable');return r.json();}
try{
 while(true){
  const branch=await get('/branches/main');if(branch.commit.sha!==sha)throw new Error('Source is not the current main; stale publication refused');
  const runs=[];
  for(const name of ['devops-assurance.yml','native-client.yml','win32-edition.yml']){
   const j=await get(`/actions/workflows/${name}/runs?head_sha=${sha}&event=push&per_page=100`);runs.push(...j.workflow_runs);
  }
  const r=verdict(runs,{sha,repository:repo});
  if(r.ok){fs.writeFileSync('devops-release-admission.json',JSON.stringify(r,null,2)+'\n');console.log('DEVOPS-RELEASE-ADMITTED '+sha);break;}
  const failed=r.evidence.some(e=>['failure','cancelled','skipped','timed_out','action_required','stale'].includes(e.conclusion));
  if(failed||Date.now()>deadline)throw new Error('Required build failed, cancelled or unavailable');
  console.log('DEVOPS-RELEASE-WAITING '+sha);await new Promise(r=>setTimeout(r,20000));
 }
}catch(e){console.error('DEVOPS-RELEASE-BLOCKED '+e.message);process.exitCode=1;}
