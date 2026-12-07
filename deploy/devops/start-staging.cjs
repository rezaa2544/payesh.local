'use strict';
// Permanent loopback-only synthetic staging; no production files, credentials or ports.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
if(process.platform!=='win32')throw Error('Windows staging launcher');
const base=path.join(process.env.ProgramData||'C:\\ProgramData','PayeshDevOps','staging');
const source=path.resolve(process.argv[2]||'');
if(!source.startsWith(path.join(base,'releases')+path.sep)||!fs.existsSync(path.join(source,'server','index.js')))throw Error('Only a dedicated versioned staging source is allowed');
const allow=new Set(['PATH','Path','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','SystemRoot','WINDIR','COMSPEC','ComSpec','PATHEXT','TEMP','TMP','ProgramData','PROGRAMDATA','NUMBER_OF_PROCESSORS','OS']);
for(const k of Object.keys(process.env))if(!allow.has(k))delete process.env[k];
const data=path.join(base,'data');fs.mkdirSync(data,{recursive:true});
const keyFile=path.join(data,'synthetic-field-key');if(!fs.existsSync(keyFile))fs.writeFileSync(keyFile,crypto.randomBytes(32).toString('base64'),{flag:'wx'});
Object.assign(process.env,{HOST:'127.0.0.1',PORT:'19737',NODE_ENV:'test',PAYESH_DATA:data,PAYESH_FIELD_KEYS:'staging:'+fs.readFileSync(keyFile,'utf8'),PAYESH_PUBLIC_URL:'http://127.0.0.1:19737',PAYESH_TUNNEL_AUTO:'0',PAYESH_DISCOVERY:'0',PAYESH_HOSTING:'0',PAYESH_RELAY:'0',PAYESH_TUNNEL_INGRESS:'0',PAYESH_AUTO_BACKUP:'0',PAYESH_UPDATE_AUTO:'0',PAYESH_UPDATE_AUTO_APPLY:'0',PAYESH_CLOUD_AUTO:'0',PAYESH_REPLICA_AUTO:'0',PAYESH_MONITOR:'0',PAYESH_OUTBOX_AUTO:'0',PAYESH_LIVE_MS:'0'});
process.chdir(source);require(path.join(source,'server','index.js'));
