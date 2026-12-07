// Main-only provider credential introspection. No token/id/endpoint response body is logged.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
export function validateTokenResponse(j){
 if(j?.success!==true||j.result?.status!=='active')throw Error('Pages API token is not verified active');
 if(j.result.expires_on)throw Error('Persistent publication requires a non-expiring API token, not temporary OAuth');
 return {schema:1,active:true,expires:false,provider:'cloudflare',scope:'credential-metadata-only'};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const token=process.env.CLOUDFLARE_API_TOKEN;if(!token)throw Error('Pages API token missing');
  const r=await fetch('https://api.cloudflare.com/client/v4/user/tokens/verify',{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error('Pages API credential introspection refused; configure an account-scoped API token');
  const result=validateTokenResponse(await r.json());fs.writeFileSync('devops-pages-credential.json',JSON.stringify({...result,checkedAt:new Date().toISOString()},null,2)+'\n');console.log('PAGES-CREDENTIAL-VERIFIED active=true expires=false');
 }catch(e){console.error('PAGES-CREDENTIAL-BLOCKED '+e.message);process.exitCode=1;}
}
