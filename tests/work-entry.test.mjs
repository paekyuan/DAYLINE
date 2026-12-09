import test from 'node:test';
import assert from 'node:assert/strict';
import {workEntryData,explicitTimes} from '../ui/work-entry.js';
import {apply,initialState} from '../lib/domain.js';
import {handleApi} from '../lib/api.js';
import {openDatabase} from '../portable/db.mjs';

test('free-text work keeps the original and summary and preserves legacy schedule times',()=>{
  const day='2026-12-07',type='events';
  const source='  오후 2시부터 3시까지 회계 계약 제안. 방문 전 전화하기.\n';
  const organized={title:'회계 계약 제안',body:'## 준비\n- 방문 전 전화',stale:false};
  const data=workEntryData(type,{date:day,source,organized},null,day);
  const state=apply(initialState(),{op:'save',type,data});
  const [event]=state.events;
  assert.equal(event.source_text,source);
  assert.deepEqual(event.organized,organized);
  assert.equal(event.start_at,'2026-12-07T05:00:00.000Z');
  assert.equal(event.end_at,'2026-12-07T06:00:00.000Z');
  assert.equal(event.customer_id,null);
  assert.deepEqual(explicitTimes('밤 11시부터 다음 날 오전 1시까지'),{start:'23:00',end:'01:00'});
  const legacy=apply(state,{op:'save',type,data:{title:'기존 상담',notes:'연결된 참고사항',start_at:day+'T09:12',end_at:day+'T10:43'}}).events.at(-1);
  const moved=workEntryData(type,{date:'2026-12-08',source:'기존 참고사항 수정',organized:null},legacy,day);
  assert.equal(moved.title,'기존 상담');
  assert.equal(moved.start_at,'2026-12-08T00:12:00.000Z');
  assert.equal(moved.end_at,'2026-12-08T01:43:00.000Z');
  assert.equal(workEntryData(type,{date:day,source:'일반 미팅'},null,day).time_unspecified,true);
  assert.equal(workEntryData(type,{date:day,source:'오후 2시 미팅'},null,day).start_only,true);
  assert.equal(workEntryData('tasks',{date:'',source:'12월 9일까지 자료 전달'},null,day).due_at,'2026-12-09');
  assert.equal(workEntryData('tasks',{date:'',source:'자료 전달'},null,day).due_at,null);
  assert.equal(workEntryData('tasks',{date:'',source:'12월 9일까지 자료 전달'},{due_at:'2026-12-08'},day).due_at,null);
});

test('work analysis uses the existing metered provider and enforces workspace permission',async t=>{
  const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:'a'.repeat(64),CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'fixture'};
  t.after(()=>env.DB.close());
  const now=new Date('2026-12-05T06:00Z');
  const source='오후 2시부터 3시까지 일반 미팅. 검토가 필요한 제안서를 가져갈 것.';
  let calls=0;
  const provider=async(url,options)=>{
    calls++;
    assert.match(url,/gemma-4/);
    const messages=JSON.parse(options.body).messages;
    assert.equal(JSON.parse(messages[1].content).source,source);
    const output=JSON.stringify({title:'제안서 검토 미팅',body:'## 준비\n- 제안서',start:'14:00',end:'15:00'});
    return Response.json({result:{response:output,usage:{prompt_tokens:96,completion_tokens:48}}});
  };
  const request=(path,body,owner='auth-a')=>handleApi(new Request('https://dayline.example'+path,{
    headers:{'oai-authenticated-user-id':owner,'content-type':'application/json'},
    ...(body?{method:'POST',body:JSON.stringify(body)}:{}),
  }),env,now,provider);
  const analysis={type:'events',date:'2026-12-07',source};
  assert.equal((await request('/api/martin/work-analysis',analysis)).status,422);
  assert.equal(calls,0);
  const {version}=await (await request('/api/state')).json();
  assert.equal((await request('/api/action',{version,command:{op:'settings',data:{ai_consent:true}}})).status,200);
  assert.equal((await request('/api/martin/work-analysis',analysis,'auth-b')).status,422);
  const result=await request('/api/martin/work-analysis',analysis);
  assert.equal(result.status,200);
  assert.deepEqual((await result.json()).timing,{start:'14:00',end:'15:00'});
  assert.equal(calls,1);
  assert.equal((await env.DB.prepare("SELECT charged FROM ai_usage_requests WHERE feature='work-analysis'").first()).charged,240);
  assert.equal((await (await request('/api/state')).json()).state.events.length,0);
});
