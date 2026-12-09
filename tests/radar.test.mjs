import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState} from '../lib/domain.js';
import {radarSources,batches} from '../lib/radar.js';
import {openDatabase} from '../portable/db.mjs';
import {radarApi} from '../lib/radar-api.js';
import {persist} from '../lib/store.js';
const now=new Date('2026-12-04T01:00:00Z');
test('external projection excludes free text and denied records; batch coverage is complete',()=>{
 const state=initialState();
 state.customers.push({id:'a',name:'가상A',notes:'비밀 내용',renewal_at:'2026-12-14'},{id:'b',name:'가상B',ai_processing_denied:true});
 for(let i=0;i<1500;i++)state.consultations.push({id:String(i),customer_id:'a',summary:'010-1234-5678',date:'2026-12-03'});
 state.tasks.push({id:'forbidden',customer_id:'b',status:'pending'});
 const groups=radarSources(state),chunks=batches(groups.get('a'));
 assert.deepEqual([...groups.keys()],['a']);assert.ok(chunks.length>1);
 assert.equal(new Set(chunks.flat().map(r=>r.ref)).size,1501);
 assert.doesNotMatch(JSON.stringify(chunks),/010-1234-5678|비밀 내용|가상A|forbidden/);
});
test('offline and failed analyses do not create findings; owner and quota separation',async t=>{
 const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:'1'.repeat(64),CLOUDFLARE_ACCOUNT_ID:'2'.repeat(32),CLOUDFLARE_AI_TOKEN:'test'};
 t.after(()=>env.DB.close());
 const state=initialState();state.settings.ai_consent=true;state.customers.push({id:'test',name:'가상'});
 await persist(env,'a',{state:initialState(),version:0},state,now);
 let quotaCount=0;
 const call=(owner,body)=>radarApi({env,owner,body,now,quota:async()=>{quotaCount++},fetchImpl:async()=>new Response('',{status:503})});
 assert.equal((await call('a',null)).enabled,false);
 await assert.rejects(call('a',{op:'activate'}));assert.equal(quotaCount,1);
 assert.deepEqual((await call('a',null)).items,[]);
 assert.equal((await call('b',null)).enabled,false);
 assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM radar_lock').first()).n,0);
 await assert.rejects(call('a',{op:'step'}));assert.equal(quotaCount,2);
});
test('stored finding actions are tenant-scoped; task and registration status commit together',async t=>{
 const {seal,keyFor,loadDesk}=await import('../lib/store.js');
 const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:'3'.repeat(64)};
 t.after(()=>env.DB.close());
 const state=initialState();state.settings.ai_consent=true;
 const c={id:'qa-customer',name:'가상 고객',renewal_at:'2026-12-12'};state.customers.push(c);
 await persist(env,'a',{state:initialState(),version:0},state,now);
 const records=radarSources(state).get(c.id);
 const {createHash}=await import('node:crypto');
 const hash=createHash('sha256').update(JSON.stringify(records)).digest('hex');
 const data={keys:['customers:'+c.id],findings:[{id:'qa-item',title:'저장 경로 검증',refs:['R1']}],history:{}};
 const encrypted=await seal(await keyFor(env.DAYLINE_DATA_KEY),'a','radar',c.id,data);
 await env.DB.prepare('INSERT INTO radar_activation VALUES(?,?)').bind('a',now.toISOString()).run();
 await env.DB.prepare('INSERT INTO radar_memory VALUES(?,?,?,?,?,?)').bind('a',c.id,hash,'2026-12-04',-1,encrypted).run();
 const call=(body,owner='a')=>radarApi({env,owner,body,now});
 assert.equal((await call(null)).items.length,1);
 assert.deepEqual((await call(null,'b')).items,[]);
 const task={op:'task',customer:c.id,id:'qa-item',data:{customer_id:c.id,title:'가상 업무',due_at:'2026-12-10'}};
 await call(task);
 await assert.rejects(call(task));
 const stored=await loadDesk(env,'a');assert.equal(stored.state.tasks.length,1);assert.equal(stored.state.tasks[0].customer_id,c.id);
 assert.deepEqual((await call(null)).items.map(({status,taskId})=>[status,taskId]),[['업무 등록됨',stored.state.tasks[0].id]]);
});

test('local RADAR keeps work intent, restores status and only reopens for changed evidence',async t=>{
 const {loadDesk}=await import('../lib/store.js');
 const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:'4'.repeat(64)};
 t.after(()=>env.DB.close());
 const state=initialState();
 state.settings.external_ai={enabled:false};
 state.customers.push({id:'customer',name:'고객'});
 state.consultations.push({id:'note',customer_id:'customer',date:'2026-12-03',
   summary:'당뇨 치료 중이며 기존 보장 유지와 월 보험료 절감을 요청함. 연락처 010-1234-5678'});
 state.tasks.push({id:'old',title:'미완료 업무',status:'pending',due_at:'2026-12-01'});
 await persist(env,'owner',{state:initialState(),version:0},state,now);
 const call=(body,owner='owner',date=now)=>radarApi({env,owner,body,now:date,fetchImpl:()=>assert.fail('External AI must not be called')});
 async function scan(op,date=now){
   for(let i=0;i<5;i++)if((await call({op},'owner',date)).done)return;
   else op='step';
   assert.fail('RADAR did not finish');
 }
 await scan('activate');
 let result=await call(null);
 const finding=result.items.find(x=>x.category==='고객 요청');
 assert.match(finding.issue,/보험료 절감.*보장 유지/);
 assert.doesNotMatch(JSON.stringify(result),/당뇨|010-1234|건강정보 제외/);
 assert.equal(result.items.find(x=>x.category==='기한 초과').priority,'high');
 for(const status of ['나중에 확인','무시','확인 전','해결됨']){
   const action={op:'status',id:finding.id,customer:finding.customer,status};
   await call(action);
   assert.equal((await call(null)).items.find(x=>x.id===finding.id).status,status);
 }
 await scan('step',new Date('2026-12-05T01:00:00Z'));
 result=await call(null);
 assert.deepEqual(result.items.filter(x=>x.category==='고객 요청').map(x=>x.status),['해결됨']);
 const desk=await loadDesk(env,'owner');
 const updated=structuredClone(desk.state);
 updated.consultations[0].summary='특약 보장 비교를 요청함';
 await persist(env,'owner',desk,updated,now);
 await scan('step');
 result=await call(null);
 assert.equal(result.items.find(x=>x.id===finding.id).status,'해결됨');
 assert.match(result.items.find(x=>x.category==='고객 요청'&&x.status==='확인 전').issue,/보장 비교/);
 assert.deepEqual((await call(null,'other')).items,[]);
 assert.equal((await loadDesk(env,'owner')).state.consultations[0].summary,'특약 보장 비교를 요청함');
});
