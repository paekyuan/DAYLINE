import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {openDatabase} from '../portable/db.mjs';
import {studyMartin} from '../lib/study-martin.js';
import {planningApi} from '../lib/study-planning.js';
import {studyApi} from '../lib/study.js';
import {meteredFetch,usageSummary} from '../lib/ai-usage.js';
import {workersCompletion} from '../lib/services.js';

const now=Date.parse('2026-12-08T10:00:00+09:00');
function setup(t){
  const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:randomBytes(32).toString('hex'),
    CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'fixture'};
  t.after(()=>env.DB.close());
  const sent=[];
  const provider=async (_url,options)=>{
    sent.push(JSON.parse(options.body));
    return Response.json({success:true,result:{response:'확인한 내용을 안내할게요.',usage:{prompt_tokens:100,completion_tokens:20}}});
  };
  const call=(owner,body,query='')=>studyMartin(env,owner,body,new URLSearchParams(query),now,provider);
  return {env,call,sent,provider};
}
test('Study 대화는 사용자와 Work의 기록에서 분리되며 검색·변경·삭제할 수 있다',async t=>{
  const {env,call,sent}=setup(t);
  const a=crypto.randomUUID(),b=crypto.randomUUID(),messageId=crypto.randomUUID();
  await call('one',{op:'create',id:a});
  await call('two',{op:'create',id:b});
  await call('one',{op:'memory-save',text:'나는 수학을 오전에 공부해요'});
  const answer=await call('one',{op:'send',id:a,messageId,content:'내 수학 학습 계획을 알려줘'});
  assert.equal(answer.turns.length,1);
  assert.match(JSON.stringify(sent[0]),/수학을 오전에/);
  assert.equal(JSON.stringify(sent[0]).includes('고객'),true);
  assert.equal((await call('two',null)).sessions.length,1);
  await assert.rejects(call('two',null,'id='+a),e=>e.status===404);
  assert.equal((await call('two',null,'memory=1')).memory.length,0);
  assert.equal((await call('one',null,'q=수학')).sessions.length,1);
  await call('one',{op:'rename',id:a,title:'내 학습'});
  assert.equal((await call('one',null,'id='+a)).session.title,'내 학습');
  const raw=await env.DB.prepare('SELECT payload FROM study_chat_turns WHERE owner=?').bind('one').first();
  assert.equal(raw.payload.includes('수학'),false);
  await call('one',{op:'delete',id:a});
  assert.equal((await call('one',null)).sessions.length,0);
});
test('일반 질문은 학습 데이터와 개인화 선호를 모델에 전달하지 않으며 Work 정보는 접근하지 않는다',async t=>{
  const {env,call,sent}=setup(t);
  const id=crypto.randomUUID();
  await call('one',{op:'create',id});
  await call('one',{op:'memory-save',text:'수학을 오전에 공부해요'});
  await planningApi(env,'one',{revision:0,request:crypto.randomUUID(),command:{op:'plans',items:[{title:'개인 학습 계획'}]}},now);
  await call('one',{op:'send',id,messageId:crypto.randomUUID(),content:'정적분이 뭐야?'});
  const modelInput=JSON.stringify(sent[0]);
  assert.equal(modelInput.includes('개인 학습 계획'),false);
  assert.equal(modelInput.includes('수학을 오전에 공부해요'),false);
  const restricted=await call('one',{op:'send',id,messageId:crypto.randomUUID(),content:'내 고객 상담 기록을 알려줘'});
  assert.match(restricted.turns.at(-1).assistant,/DAYLINE Work/);
  assert.equal(sent.length,1);
});
test('Study 계획 제안은 저장 없이 생성하고 기존 엔진 확인 및 저장으로 반영한다',async t=>{
  const {env,call}=setup(t);
  const id=crypto.randomUUID(),messageId=crypto.randomUUID();
  await call('one',{op:'create',id});
  const response=await call('one',{op:'send',id,messageId,content:'내일 수학 3시간 공부 계획을 만들어줘'});
  const proposal=response.turns[0].proposal;
  assert.ok(proposal.items?.length);
  assert.equal((await planningApi(env,'one',null,now)).state.plans.length,0);
  const input={request:crypto.randomUUID(),revision:0,command:{...proposal,op:'quick-plan'}};
  const saved=await planningApi(env,'one',input,now);
  assert.ok(saved.state.plans.length);
  assert.equal((await planningApi(env,'one',input,now)).state.plans.length,saved.state.plans.length);
});
test('Study AI와 Work AI는 같은 계정 사용량을 사용한다',async t=>{
  const {env,call,provider}=setup(t);
  const id=crypto.randomUUID();await call('one',{op:'create',id});
  const {transport,context}=meteredFetch(env,'one','chat',new Date(now),provider,crypto.randomUUID(),{personalize:false});
  await workersCompletion([{role:'user',content:'hello'}],env,transport,20);
  await context.settle(true);
  await call('one',{op:'send',id,messageId:crypto.randomUUID(),content:'정적분이 뭐야?'});
  const rows=(await env.DB.prepare('SELECT owner,feature,state FROM ai_usage_requests ORDER BY feature').all()).results;
  assert.deepEqual(rows.map(r=>[r.owner,r.feature,r.state]),[['one','chat','completed'],['one','study-chat','completed']]);
  assert.equal((await usageSummary(env,'one',new Date(now))).plan,'free');
});
test('Study API는 범위 위조와 다른 계정 접근을 거부한다',async t=>{
  const {env}=setup(t);
  const request=new Request('https://dayline.test/api/study/chat',{headers:{'x-dayline-account':'one','x-dayline-service':'work'}});
  assert.equal((await studyApi(request,env,'one')).status,403);
  const wrong=new Request('https://dayline.test/api/study/chat',{headers:{'x-dayline-account':'other','x-dayline-service':'study'}});
  assert.equal((await studyApi(wrong,env,'one')).status,409);
});
