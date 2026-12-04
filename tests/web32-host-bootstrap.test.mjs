// پل فایل باید پیش از شروع فلاتر آماده باشد؛ نبودن آن نباید داده را به مخزن مرورگر ببرد.
import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
for(const app of ['app','owner']){
 const html=fs.readFileSync(new URL(`../apps/payesh/${app}/web/index.html`,import.meta.url),'utf8');
 const inline=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('host-retry'));
 test(`${app}: نگهبان پیش از راه‌اندازی در هر دو قالب وجود دارد`,()=>{assert.ok(inline);assert.ok(!/<script\s+src="flutter_bootstrap.js"/.test(html))});
 function run({host=false,retry=0,browser=false}={}){let loads=[],redirects=[],loading={textContent:''};let location={protocol:browser?'https:':'http:',host:browser?'app.payeshschool.ir':'payesh.localhost',pathname:'/index.html',search:retry?'?host-retry='+retry:'',hash:'#keep',replace:x=>redirects.push(x)};vm.runInNewContext(inline,{location,window:host?{payeshHost:{}}:{},document:{createElement:()=>({}),body:{appendChild:s=>loads.push(s.src)},getElementById:()=>loading}});return{loads,redirects,loading}}
 test(`${app}: پل موجود، فلاتر فقط یک بار شروع می‌شود`,()=>assert.deepEqual(run({host:true}).loads,['flutter_bootstrap.js']));
 test(`${app}: نبودن پل، بارگذاری دوباره پیش از فلاتر`,()=>{const r=run();assert.deepEqual(r.loads,[]);assert.deepEqual(r.redirects,['/index.html?host-retry=1#keep'])});
 test(`${app}: سقف تلاش بدون حلقه و بدون مخزن جایگزین`,()=>{const r=run({retry:3});assert.deepEqual(r.loads,[]);assert.deepEqual(r.redirects,[]);assert.match(r.loading.textContent,/دوباره اجرا/)});
 test(`${app}: مرورگر عادی به نگهبان پوسته وابسته نیست`,()=>assert.deepEqual(run({browser:true}).loads,['flutter_bootstrap.js']));
}
