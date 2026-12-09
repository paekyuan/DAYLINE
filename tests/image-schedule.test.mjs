import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../portable/db.mjs';
import {handleApi} from '../lib/api.js';
import {readDetail} from '../lib/detail-reader.js';
import {classifyQuestion} from '../lib/personal-intelligence.js';

// Minimal JPEG marker fixture for routing tests. Model transport is injected.
const photo='data:image/jpeg;base64,'+Buffer.from([255,216,255,192,0,11,8,0,10,0,10,1,1,17,0,255,217]).toString('base64');
const now=new Date('2026-12-05T06:00:00Z');
test('image preview, model usage, explicit save, tenant binding and appointment dedupe',async t=>{
 const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:'a'.repeat(64),CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'fixture'};
 t.after(()=>env.DB.close());
 let calls=0;
 const provider=async(url,options)=>{
  calls++;
  assert.match(url,/v1\/chat\/completions$/);
  const payload=JSON.parse(options.body);
  assert.equal(payload.model,'@cf/google/gemma-4-26b-a4b-it');
  assert.equal(payload.messages[1].content.filter(x=>x.type==='image_url').length,2);
  const schedules=[
   {image:1,title:'봄빛상점 방문',business:'봄빛상점',date:'2026-12-06',sourceText:'봄빛상점 방문 원문',organizedBody:'## 목적\n- 안내 자료 전달'},
   {image:2,title:'가상 고객 방문',customerName:'가상 고객',customerEvidence:'고객명: 가상 고객',representative:'다른 담당자',date:'2026-12-06',start:'14:00',end:'14:30',notes:'안내 자료'},
  ];
  return Response.json({choices:[{message:{content:JSON.stringify({schedules,documents:[]})}}],usage:{prompt_tokens:420,completion_tokens:75}});
 };
 async function call(path,body,owner='a'){
  const request=new Request('https://dayline.example'+path,{method:body?'POST':'GET',headers:{'oai-authenticated-user-id':owner,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
  const r=await handleApi(request,env,now,provider);
  return {status:r.status,body:await r.json()};
 }
 const state=async()=> (await call('/api/state')).body;
 const act=async command=>call('/api/action',{version:(await state()).version,command});
 const image={reviewed:true,images:[photo,photo]};
 assert.equal((await call('/api/martin/images',image)).status,403);
 assert.equal(calls,0);
 assert.equal((await act({op:'settings',data:{ai_consent:true}})).status,200);
 assert.equal((await act({op:'save',type:'customers',data:{name:'가상 고객'}})).status,200);
 const customer=(await state()).state.customers[0];
 const first=await call('/api/martin/images',image);
 assert.equal(first.status,200,JSON.stringify(first.body));
 assert.equal((await state()).state.events.length,0);
 const {schedules,proof}=first.body;
 assert.equal(schedules[0].customerId,'');
 assert.equal(schedules[1].customerId,customer.id);
 const ledger=await env.DB.prepare("SELECT input_tokens,output_tokens,usage_missing FROM ai_usage_attempts WHERE feature='vision'").first();
 assert.deepEqual({...ledger},{input_tokens:420,output_tokens:75,usage_missing:0});
 assert.equal((await env.DB.prepare("SELECT charged FROM ai_usage_requests WHERE feature='vision'").first()).charged,645);
 const payload={proof,rows:schedules};
 assert.equal((await call('/api/martin/image-schedules',payload,'b')).status,400);
 const saved=await call('/api/martin/image-schedules',payload);
 assert.equal(saved.status,200,JSON.stringify(saved.body));
 const unscheduled=saved.body.state.events.find(row=>row.title==='봄빛상점 방문');
 assert.equal(unscheduled.time_unspecified,true);
 assert.equal(unscheduled.source_text,'봄빛상점 방문 원문');
 assert.equal(unscheduled.organized.body,'## 목적\n- 안내 자료 전달');
 assert.equal(Object.keys(saved.body.saved).length,2);
 const a=saved.body.saved[schedules[0].id];
 const b=saved.body.saved[schedules[1].id];
 const second=await call('/api/martin/images',image);
 assert.equal(calls,2);
 await call('/api/martin/image-schedules',{proof:second.body.proof,rows:second.body.schedules});
 assert.equal((await state()).state.events.length,2);
 assert.equal((await act({op:'save',type:'events',id:b,data:{status:'cancelled'}})).status,200);
 const add=await act({op:'save',type:'consultations',data:{event_id:a,date:'2026-12-05',channel:'방문',meeting_result:'검토 중',summary:'가상 원문',next_action:'안내 자료 준비',next_date:'2026-12-08'}});
 assert.equal(add.status,200,JSON.stringify(add.body));
 const note=add.body.state.consultations[0];
 assert.equal(note.customer_id,null);
 assert.equal(add.body.state.events.find(x=>x.id===a).status,'done');
 const identified=await act({op:'save',type:'consultations',id:note.id,data:{customer_id:customer.id}});
 assert.equal(identified.status,200);
 assert.equal(identified.body.state.consultations[0].summary,'가상 원문');
 assert.equal(identified.body.state.customers[0].next_contact_at,'2026-12-08');
 assert.equal(identified.body.state.events.find(x=>x.id===a).customer_id,customer.id);
 const question='봄빛상점 방문 결과 알려줘';
 assert.match(readDetail({state:identified.body.state,intent:classifyQuestion(question),question,now,ids:[],previous:[]}).data,/검토 중/);
});
