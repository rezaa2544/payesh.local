'use strict';
// Synthetic fixture only. No production data. Shared password verifier avoids wasting fixture creation CPU.
const fs=require('fs'),path=require('path');process.env.PAYESH_ACCESS_TTL_MIN='1440';
const {openStore}=require('/app/server/db');const auth=require('/app/server/auth');
const root=process.argv[2]||'/labdata/template';fs.mkdirSync(root,{recursive:true});
const st=openStore(path.join(root,'payesh.sqlite'));let out={staff:[],students:[],parents:[],classes:[],subjects:[]};
st.db.exec('BEGIN');
const setup=auth.setup(st,{manager_name:'مدیر آزمایشی',phone:'09120000001',password:'capacity-fixture-only',school_name:'مدرسه ساختگی سنجش ظرفیت',school_type:'governmental'});if(!setup.ok)throw Error(JSON.stringify(setup));
const mgr=st.all('users')[0],hash=mgr.password_hash;
const credentials={password_hash:hash,phone_hash:hash,active:true,school_id:1};
function account(role,i,extra={}){const u=st.insert('users',{...credentials,name:'آزمون '+role+' '+i,phone:'09'+String(130000000+i).padStart(9,'0'),username:'capacity'+role+i,...extra,role});return u;}
function session(u){let r=auth.issueLogin(st,u,{name:'capacity-'+u.id,platform:'android'});if(!r.ok)throw Error(JSON.stringify(r));return {id:u.id,role:u.role,token:r.session.token,device_id:r.device_id,device_token:r.device_token,phone:u.phone,class_id:u.class_id};}
out.staff.push(session(mgr));for(let i=0;i<12;i++){out.classes.push(st.insert('classes',{name:'کلاس '+i,grade:'دهم',capacity:30,school_id:1}).id);out.subjects.push(st.insert('subjects',{name:'درس '+i,school_id:1}).id);}
for(let i=1;i<45;i++){let role=i<=35?'teacher':(i%2?'staff':'vice');let u=account(role,i);out.staff.push(session(u));for(let w=0;w<6;w++)st.insert('schedule',{class_id:out.classes[i%12],teacher_id:u.id,subject_id:out.subjects[i%12],weekday:w,bell_order:1,period:1,school_id:1});}
for(let i=0;i<350;i++){const c=out.classes[i%12];let u=account('student',1000+i,{class_id:c});out.students.push(session(u));for(let j=0;j<2;j++){let p=account('parent',2000+i*2+j);out.parents.push(session(p));st.insert('parent_links',{parent_id:p.id,student_id:u.id,relation:j?'mother':'father',school_id:1});}}
for(let d=0;d<180;d++){let date=new Date(Date.UTC(2025,8,1)+d*86400000).toISOString().slice(0,10);for(const s of out.students)st.insert('attendance',{student_id:s.id,class_id:s.class_id,date,status:s.id%23===0?'absent':'present',school_id:1,note:''});}
for(const s of out.students)for(let j=0;j<12;j++)for(let term=0;term<3;term++)st.insert('grades',{student_id:s.id,class_id:s.class_id,subject_id:out.subjects[j],teacher_id:out.staff[1+j].id,term:'term'+term,kind:'monthly',score:10+s.id%11,status:'approved',school_id:1});
for(let i=0;i<120;i++){st.insert('announcements',{title:'اطلاعیه ساختگی '+i,body:'اطلاعیه آزمایشی مدرسه '.repeat(20),audience:'all',date:'2026-11-01',school_id:1});st.insert('homework',{class_id:out.classes[i%12],title:'تکلیف '+i,body:'متن تکلیف ساختگی '.repeat(15),school_id:1});}
st.db.exec('COMMIT');out.counts={users:st.count('users'),attendance:st.count('attendance'),grades:st.count('grades'),parent_links:st.count('parent_links')};out.since=new Date().toISOString();st.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');st.close();fs.writeFileSync(path.join(root,'fixture.json'),JSON.stringify(out),{mode:0o600});console.log(JSON.stringify({seed:out.counts,sqlite_bytes:fs.statSync(path.join(root,'payesh.sqlite')).size}));
