import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../portable/db.mjs';
import {handleApi} from '../lib/api.js';
import {meteredFetch} from '../lib/ai-usage.js';
import {workersCompletion} from '../lib/services.js';

test('profiles are account scoped and only active, permitted preferences reach the inference request',async t=>{
  const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:'a'.repeat(64),CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'fixture'};
  t.after(()=>env.DB.close());
  const now=new Date('2026-12-05T12:00:00Z');
  const request=(owner,body)=>handleApi(new Request('https://example.test/api/profile'+(body?'':'?owner=a'),{
    headers:{...(owner?{'oai-authenticated-user-id':owner}:{}),'content-type':'application/json'},
    ...(body?{method:'POST',body:JSON.stringify(body)}:{}),
  }),env,now);
  const saved=async(owner,body)=>{
    const response=await request(owner,body);
    assert.equal(response.status,200);
    return response.json();
  };
  assert.equal((await request(null)).status,401);
  const basics={section:'profile',revision:0,name:'가상사용자',profession:'보험설계사',organization:'가상조직'};
  assert.equal((await saved('a',basics)).profile.name,basics.name);
  assert.equal((await request('a',basics)).status,409);
  const custom={section:'preferences',revision:1,enabled:true,about:'방문 상담이 많아요.',style:'짧은 목록으로 답변해 주세요.'};
  assert.equal((await saved('a',custom)).profile.updatedAt,now.toISOString());
  const isolated=await saved('b');
  assert.equal(isolated.profile.name,'');
  assert.equal(isolated.plan.name,'MARTIN Free');
  assert.equal((await saved('a')).profile.profession,basics.profession);
  const stored=await env.DB.prepare('SELECT payload FROM account_profiles WHERE owner=?').bind('a').first();
  assert.ok(!stored.payload.includes(basics.name)&&!stored.payload.includes(custom.style));
  async function infer(owner,feature='chat'){
    let system;
    const {transport,context}=meteredFetch(env,owner,feature,now,async(_url,{body})=>{
      system=JSON.parse(body).messages[0].content;
      return Response.json({result:{response:'테스트 전송 결과',usage:{prompt_tokens:80,completion_tokens:10}}});
    });
    await workersCompletion([{role:'system',content:'기존 지시'},{role:'user',content:'질문'}],env,transport,40);
    await context.settle(true);
    return system;
  }
  const active=await infer('a');
  assert.ok(active.startsWith('기존 지시')&&active.includes(custom.style)&&active.includes(basics.profession));
  assert.ok(!active.includes(basics.name)&&!active.includes(basics.organization));
  assert.equal(await infer('b'),'기존 지시');
  assert.equal(await infer('a','connection-test'),'기존 지시');
  const disabled=await saved('a',{...custom,revision:2,enabled:false});
  assert.equal(disabled.profile.style,custom.style);
  assert.equal(await infer('a'),'기존 지시');
});

test('character updates are validated, scoped and preserve a previously saved profile photo',async t=>{
  const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:'a'.repeat(64)};
  t.after(()=>env.DB.close());
  const {keyFor,seal,open}=await import('../lib/store.js');
  const request=(owner,body)=>handleApi(new Request('https://example.test/api/profile',{
    headers:{'oai-authenticated-user-id':owner,'content-type':'application/json'},
    ...(body?{method:'POST',body:JSON.stringify(body)}:{}),
  }),env,new Date());
  assert.equal((await (await request('a')).json()).profile.character,null);
  const photo='data:image/jpeg;base64,legacy-photo';
  const key=await keyFor(env.DAYLINE_DATA_KEY);
  const legacy=await seal(key,'a','account-profile','profile',{name:'테스트',photo,style:'간결하게'});
  await env.DB.prepare('INSERT INTO account_profiles VALUES(?,1,?)').bind('a',legacy).run();
  assert.equal((await request('a',{section:'character',character:'horse',revision:1})).status,400);
  const set={section:'character',character:'rabbit',revision:1};
  const response=await request('a',set);
  assert.equal(response.status,200);
  const record=await response.json();
  assert.equal(record.profile.character,'rabbit');
  assert.equal(record.profile.style,'간결하게');
  assert.equal(Object.hasOwn(record.profile,'photo'),false);
  assert.equal((await request('a',set)).status,409);
  const persisted=await (await request('a')).json();
  assert.equal(persisted.profile.character,'rabbit');
  assert.equal((await (await request('b')).json()).profile.character,null);
  const row=await env.DB.prepare('SELECT payload FROM account_profiles WHERE owner=?').bind('a').first();
  const decrypted=await open(key,'a',{id:'profile',kind:'account-profile',payload:row.payload});
  assert.equal(decrypted.photo,photo);
});
