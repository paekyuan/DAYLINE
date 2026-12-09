import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../portable/db.mjs';
import {authorizeConsole,consoleApi,registerConsoleAccount} from '../lib/console-admin.js';
import {textFingerprint} from '../lib/ai-data-policy.js';
import {usageSummary,meteredFetch} from '../lib/ai-usage.js';

const origin='https://console.example.test',host='https://dayline.example.test';
test('Owner authorization, free grants, effective quotas and append-only audit share the actual ledger',async t=>{
  const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:'a'.repeat(64),DAYLINE_CONSOLE_ORIGIN:origin,DAYLINE_CONSOLE_OWNER_ID:'owner'};
  t.after(()=>env.DB.close());
  const now=new Date('2026-12-05T05:00Z'),state='b'.repeat(64),verifier='a'.repeat(64);
  const challenge=await textFingerprint(verifier);
  const sign=who=>authorizeConsole(new Request(host+'/console/authorize?'+new URLSearchParams({state,challenge}),{
    headers:who?{'oai-authenticated-user-id':who}:{},
  }),env,now);
  assert.match((await sign(null)).headers.get('Location'),/^\/signin-with-chatgpt\?/);
  assert.match((await sign('customer')).headers.get('Location'),/forbidden/);
  const fragment=new URL((await sign('owner')).headers.get('Location')).hash;
  const code=new URLSearchParams(fragment.slice(1)).get('code');
  let token='';
  const api=(path,data,at=now,requestOrigin=origin)=>consoleApi(new Request(host+'/api/console/'+path,{
    headers:{Origin:requestOrigin,Authorization:token?'Bearer '+token:'','Content-Type':'application/json'},
    ...(data?{method:'POST',body:JSON.stringify(data)}:{}),
  }),env,at);
  assert.equal((await api('overview')).status,401);
  assert.equal((await api('exchange',{code,verifier},now,'https://other.example')).status,403);
  const session=await api('exchange',{code,verifier});
  assert.equal(session.status,200);
  token=(await session.json()).token;
  assert.equal((await api('exchange',{code,verifier})).status,401);
  await registerConsoleAccount(new Request(host,{headers:{'oai-authenticated-user-email':'test@example.test'}}),env,'customer');
  assert.equal((await usageSummary(env,'customer',now)).plan,'free');
  await env.DB.prepare(`INSERT INTO ai_usage_requests(owner,feature,id,day,state,reserved,charged,expires,created_at)
    VALUES ('customer','chat','fixture','2026-12-05','completed',0,200000,0,?)`).bind(now.toISOString()).run();
  const overview=await api('overview');
  assert.equal(overview.status,200);
  assert.equal((await overview.json()).users.total,2);
  assert.equal((await (await api('users?q=test%40example.test')).json()).rows.length,1);
  const base={owner:'customer',reason:'운영 테스트'};
  const grant=await api('pass',{...base,action:'grant',period:'d7',revision:0});
  assert.equal(grant.status,200);
  let {user,history}=await grant.json();
  assert.equal(user.plan_type,'complimentary');
  assert.equal(history[0].expires,'2026-12-12T05:00:00.000Z');
  assert.equal(user.points,200000);
  assert.equal((await usageSummary(env,'customer',now)).usedPercent,31);
  const fetchable=()=>meteredFetch(env,'customer','chat',now,async()=>new Response());
  await fetchable().context.start('test',{messages:[]});
  assert.equal((await usageSummary(env,'customer',new Date('2026-12-12T05:00Z'))).plan,'free');
  const extension=await api('pass',{...base,action:'extend',period:'d30',revision:user.revision});
  assert.equal(extension.status,200);({user}=await extension.json());
  assert.equal(user.expires,'2027-01-11T05:00:00.000Z');
  const revoked=await api('pass',{...base,action:'revoke',revision:user.revision});
  assert.equal(revoked.status,200);({user,history}=await revoked.json());
  assert.equal(user.plan,'free');
  assert.equal(user.points,200000);
  await assert.rejects(fetchable().context.start('test',{messages:[]}),{status:429});
  assert.equal((await api('pass',{...base,action:'grant',period:'d7',revision:0})).status,409);
  await env.DB.prepare("INSERT INTO ai_account_plans VALUES('customer','plus')").run();
  ({user}=await (await api('pass',{...base,action:'grant',period:'date',date:'2026-12-25',revision:user.revision})).json());
  const final=await api('pass',{...base,action:'revoke',revision:user.revision});
  assert.equal(final.status,200);({user,history}=await final.json());
  assert.equal(user.plan_type,'existing');
  assert.equal(user.points,200000);
  assert.equal(history.length,5);
  assert.equal(history[0].admin,'owner');
  assert.equal((await api('logout',{})).status,200);
  assert.equal((await api('overview')).status,401);
});
