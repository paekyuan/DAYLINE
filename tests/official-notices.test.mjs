import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openDatabase} from '../portable/db.mjs';
import {authorizeConsole,consoleApi,registerConsoleAccount} from '../lib/console-admin.js';
import {dispatchNotices,officialInbox} from '../lib/official-notices.js';
import {textFingerprint} from '../lib/ai-data-policy.js';

const origin='https://console.example.test',host='https://dayline.example.test';
const now=new Date('2026-12-06T05:00:00Z');
const uuid=()=>crypto.randomUUID();
const submit={type:'usage',title:'MARTIN 사용량 안내',body:'공지 본문',detail:'상세 내용',link:'https://example.test/'};

async function setup(t){
  const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:'a'.repeat(64),DAYLINE_CONSOLE_ORIGIN:origin,DAYLINE_CONSOLE_OWNER_ID:'owner'};
  t.after(()=>env.DB.close());
  const verifier='c'.repeat(64),state='d'.repeat(64);
  const query=new URLSearchParams({state,challenge:await textFingerprint(verifier)});
  const authorize=id=>authorizeConsole(new Request(host+'/console/authorize?'+query,{headers:{'oai-authenticated-user-id':id}}),env,now);
  assert.match((await authorize('free-user')).headers.get('Location'),/error=forbidden/);
  const code=new URLSearchParams(new URL((await authorize('owner')).headers.get('Location')).hash.slice(1)).get('code');
  let token='';
  const call=(path,data,time=now,site=origin)=>consoleApi(new Request(host+'/api/console/'+path,{
    method:data?'POST':'GET',headers:{Origin:site,Authorization:'Bearer '+token,'Content-Type':'application/json'},
    ...(data?{body:JSON.stringify(data)}:{}),
  }),env,time);
  assert.equal((await call('notices')).status,401);
  assert.equal((await call('notices',null,now,host)).status,403);
  ({token}=await (await call('exchange',{code,verifier})).json());
  await call('overview');
  for(const id of ['free-user','paid-user','granted-user']){
    await registerConsoleAccount(new Request(host,{headers:{'oai-authenticated-user-email':id+'@example.test'}}),env,id);
  }
  await env.DB.prepare("INSERT INTO ai_account_plans VALUES('paid-user','plus')").run();
  assert.equal((await call('pass',{owner:'granted-user',action:'grant',period:'d7',reason:'검증',revision:0})).status,200);
  const api=(data,time)=>call('notices',data,time);
  const inbox=(owner,read,requested=owner)=>officialInbox(new Request(host+'/api/notifications',{
    method:read?'POST':'GET',headers:{...(requested?{'x-dayline-account':requested}:{}),...(read?{'x-dayline-notice-read':read}:{})}
  }),env,owner,now);
  async function result(response){
    const res=await response;
    const json=await res.json();
    assert.equal(res.status,200,JSON.stringify(json));
    return json;
  }
  async function draft(fields,time){
    const values={...submit,...fields};
    const {count}=await result(api({...values,action:'preview'},time));
    return {...values,count,action:'save',id:uuid(),request:uuid()};
  }
  return {env,api,call,inbox,result,draft};
}

test('real Console routes deliver to actual directory and plan membership without billing mutations',async t=>{
  const {env,api,call,inbox,result,draft}=await setup(t);
  assert.equal((await inbox(null)).status,401);
  assert.equal((await inbox('free-user',null,'paid-user')).status,409);
  const search=await result(call('users?q=granted-user%40example'));
  assert.equal(search.rows[0].owner,'granted-user');
  const global=await draft({audience:'all'});
  const free=await draft({audience:'free'});
  const plus=await draft({audience:'plus'});
  const specific=await draft({audience:'selected',selected:['free-user']});
  const multiple=await draft({audience:'selected',selected:['free-user','paid-user','free-user']});
  assert.deepEqual([global.count,free.count,plus.count,specific.count,multiple.count],[4,2,2,1,2]);
  assert.equal((await api({...plus,count:1})).status,409);
  for(const input of [global,free,plus,specific,multiple]){
    assert.equal((await result(api(input))).id,input.id);
  }
  const replays=await Promise.all([api(global),api(global)]);
  assert.deepEqual(replays.map(res=>res.status),[200,200]);
  assert.equal((await api({...global,id:uuid()})).status,409);
  const selected=(...inputs)=>inputs.map(item=>item.id).sort();
  const ids=async who=>(await result(inbox(who))).items.map(item=>item.id).sort();
  assert.deepEqual(await ids('free-user'),selected(global,free,specific,multiple));
  assert.deepEqual(await ids('paid-user'),selected(global,plus,multiple));
  assert.deepEqual(await ids('granted-user'),selected(global,plus));
  assert.deepEqual(await ids('owner'),selected(global,free));
  assert.equal((await result(inbox('free-user',plus.id))).unread,4);
  assert.equal((await result(inbox('free-user',global.id))).unread,3);
  assert.equal((await result(inbox('free-user'))).unread,3);
  assert.equal((await result(inbox('paid-user'))).unread,3);
  assert.equal((await result(inbox('free-user','all'))).unread,0);
  assert.equal((await result(inbox('paid-user'))).unread,3);
  let row=(await result(api())).rows.find(item=>item.id===global.id);
  assert.deepEqual([row.target_count,row.read_count,row.read_rate],[4,1,25]);
  const recall={id:global.id,action:'recall',request:uuid(),revision:row.revision};
  await result(api(recall));await result(api(recall));
  assert.deepEqual(await ids('owner'),selected(free));
  row=(await result(api())).rows.find(item=>item.id===global.id);
  assert.deepEqual([row.status,row.read_count],['recalled',1]);
  const audit=(await env.DB.prepare('SELECT action,actor FROM official_notice_audit WHERE notice=? ORDER BY rowid').bind(global.id).all()).results;
  assert.deepEqual(audit.map(({action,actor})=>[action,actor]),[['sent','owner'],['recalled','owner']]);
  assert.equal((await env.DB.prepare('SELECT count(*) AS total FROM ai_usage_requests').first()).total,0);
  assert.equal((await env.DB.prepare('SELECT count(*) AS total FROM ai_account_plans').first()).total,1);
});

test('KST reservation stays hidden until the server dispatcher runs, including edits and cancellation',async t=>{
  const {env,api,inbox,result,draft}=await setup(t);
  const cancelled=await draft({audience:'all',schedule:'2026-12-06T14:01'});
  const original=await draft({audience:'plus',schedule:'2026-12-06T14:02'});
  await result(api(cancelled));await result(api(original));
  const cancelledRequest={id:cancelled.id,revision:1,action:'cancel',request:uuid()};
  await result(api(cancelledRequest));await result(api(cancelledRequest));
  assert.equal((await api({...original,request:uuid(),revision:1,schedule:'2026-02-30T14:00'})).status,400);
  const revised=await draft({audience:'selected',selected:['free-user'],schedule:'2026-12-06T14:03',title:'수정된 예약'});
  const edit={...revised,id:original.id,revision:1};
  await result(api(edit));await result(api(edit));
  assert.equal((await api({...edit,request:uuid()})).status,409);
  assert.equal((await result(inbox('free-user'))).unread,0);
  await dispatchNotices(env,new Date('2026-12-06T05:02:59Z'));
  assert.equal((await result(inbox('free-user'))).unread,0);
  const due=new Date('2026-12-06T05:03:00Z');
  await Promise.all([dispatchNotices(env,due),dispatchNotices(env,due)]);
  const {items}=await result(inbox('free-user'));
  assert.deepEqual(items.map(({title,sent_at})=>[title,sent_at]),[['수정된 예약',due.toISOString()]]);
  assert.equal((await result(inbox('paid-user'))).items.length,0);
  assert.equal((await result(inbox('owner'))).items.length,0);
  const listing=await result(api());
  assert.deepEqual(listing.rows.find(row=>row.id===cancelled.id).status,'cancelled');
  assert.equal(listing.rows.find(row=>row.id===original.id).status,'sent');
  const actions=(await env.DB.prepare('SELECT action FROM official_notice_audit WHERE notice=? ORDER BY rowid').bind(original.id).all()).results;
  assert.deepEqual(actions.map(row=>row.action),['scheduled','edited','sent']);
});

test('header inbox reads official API independently of business data and AI usage events',()=>{
  const ui=readFileSync(new URL('../ui/dashboard-notifications.js',import.meta.url),'utf8');
  assert.match(ui,/fetch\('\/api\/notifications/);
  assert.doesNotMatch(ui,/localStorage|daily|state\.events|state\.tasks|state\.customers|radar|martin-usage-update/);
});
