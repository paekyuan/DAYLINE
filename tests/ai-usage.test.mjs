import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../portable/db.mjs';
import {handleApi} from '../lib/api.js';
import {chatReply} from '../lib/services.js';
import {meteredFetch,usageSummary,martinPlans} from '../lib/ai-usage.js';

const now=new Date('2026-12-05T14:59:59Z');
const midnight=new Date('2026-12-05T15:00:00Z');
const chunk=value=>'data: '+JSON.stringify(value)+'\n\n';
const sse=(input,output,complete=true)=>new Response(
  chunk({choices:[{delta:{content:'합성 응답'}}]})+
  chunk({choices:[],usage:{prompt_tokens:input,completion_tokens:output,total_tokens:input+output}})+
  (complete?'data: [DONE]\n\n':''),{headers:{'content-type':'text/event-stream'}});
function fixture(t){
  const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:'a'.repeat(64),CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'fixture'};
  t.after(()=>env.DB.close());
  const query=(q,...args)=>env.DB.prepare(q).bind(...args);
  const chat=(transport)=>chatReply([{role:'user',content:'안녕'}],env,transport,{stream:true});
  return {env,query,chat};
}
test('counts actual SSE usage and keeps fallback cost separate from user debit',async t=>{
  const {env,query,chat}=fixture(t);
  let calls=0;
  const a=meteredFetch(env,'a','chat',now,async(_url,{body})=>{
    assert.equal(JSON.parse(body).stream_options.include_usage,true);
    return sse(110,20);
  });
  await chat(a.transport);
  await a.context.settle(true);
  const b=meteredFetch(env,'a','chat',now,async(url,{body})=>{
    if(!calls++)return sse(120,11,false);
    assert.match(url,/\/run\//);
    assert.equal(JSON.parse(body).stream,undefined);
    return Response.json({result:{response:'대체 응답',usage:{prompt_tokens:120,completion_tokens:25}}});
  });
  await chat(b.transport);
  await b.context.settle(true);
  await b.context.settle(true);
  assert.deepEqual((await query('SELECT charged FROM ai_usage_requests ORDER BY charged').all()).results.map(x=>x.charged),[170,195]);
  const {results}=await query('SELECT input_tokens,output_tokens,outcome,usage_missing FROM ai_usage_attempts ORDER BY input_tokens,output_tokens').all();
  assert.deepEqual(results.map(x=>Object.values(x)),[[110,20,'ok',0],[120,11,'failed',0],[120,25,'ok',0]]);
});

test('estimates missing usage separately, with no failed request debit',async t=>{
  const {env,query,chat}=fixture(t);
  const a=meteredFetch(env,'a','chat',now,async()=>new Response(chunk({choices:[{delta:{content:'합성 응답'}}]})+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}}));
  await chat(a.transport);
  await a.context.settle(true);
  const b=meteredFetch(env,'a','chat',now,async()=>sse(100,30));
  await chat(b.transport);
  await b.context.settle(false);
  const saved=await query('SELECT * FROM ai_usage_attempts WHERE usage_missing=1').first();
  assert.equal(saved.input_tokens,null);
  assert.equal(saved.output_tokens,null);
  assert.ok(saved.estimated_input>0&&saved.estimated_output>0);
  assert.equal((await query("SELECT charged FROM ai_usage_requests WHERE state='failed'").first()).charged,0);
});

test('applies configured limits, serializes idempotent admission, isolates accounts and resets at midnight',async t=>{
  const {env,query,chat}=fixture(t);
  assert.equal(martinPlans.free.dailyPoints,160000);
  assert.equal(martinPlans.plus.dailyPoints,640000);
  await usageSummary(env,'a',now);
  await query("INSERT INTO ai_account_plans VALUES('b','plus')").run();
  for(const [owner,charged] of [['a',156500],['b',636500]]){
    await query("INSERT INTO ai_usage_requests(owner,feature,id,day,state,reserved,charged,expires,created_at) VALUES(?,'chat','seed','2026-12-05','completed',0,?,0,'test')",owner,charged).run();
  }
  const make=(owner,id)=>meteredFetch(env,owner,'chat',now,async()=>sse(100,20),id);
  const a=make('a','shared-request-id');
  const dup=make('a','shared-request-id');
  const concurrent=make('a','other-request-id');
  const b=make('b','shared-request-id');
  const replies=await Promise.allSettled([chat(a.transport),chat(dup.transport),chat(concurrent.transport),chat(b.transport)]);
  assert.equal(replies.filter(x=>x.status==='fulfilled').length,2);
  assert.equal(replies.filter(x=>x.reason?.status===409).length,1);
  assert.equal(replies.filter(x=>x.reason?.status===429).length,1);
  await Promise.all([a.context.settle(replies[0].status==='fulfilled'),dup.context.settle(replies[1].status==='fulfilled'),b.context.settle(true)]);
  assert.equal((await usageSummary(env,'b',now)).plan,'plus');
  assert.equal((await usageSummary(env,'b',now)).usedPercent,99);
  assert.equal((await usageSummary(env,'a',midnight)).usedPercent,0);
  assert.equal((await usageSummary(env,'third',now)).usedPercent,0);
  assert.equal((await usageSummary(env,'a',now)).resetAt,midnight.toISOString());
  const endpoint=path=>new Request('https://example.test'+path,{headers:{'oai-authenticated-user-id':'a'}});
  await query("UPDATE ai_usage_requests SET charged=160000 WHERE owner='a' AND id='seed'").run();
  assert.equal((await (await handleApi(endpoint('/api/ai/usage'),env,now)).json()).usedPercent,100);
  assert.equal((await handleApi(endpoint('/api/state'),env,now)).status,200);
});
