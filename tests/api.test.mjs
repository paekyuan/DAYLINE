import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {openDatabase} from '../portable/db.mjs';
import {handleApi} from '../lib/api.js';

const before=new Date('2026-11-29T23:59:00Z'); // 08:59 KST
const after=new Date('2026-11-30T00:00:00Z');
function fixture(t){
  const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:randomBytes(32).toString('hex')};
  t.after(()=>env.DB.close());
  async function call(owner,path,body,now=before,headers={},fetchImpl=fetch){
    const base='https://dayline.example';
    const request=new Request(base+path,{method:body?'POST':'GET',headers:{...(owner?{'oai-authenticated-user-id':owner}:{}),'Content-Type':'application/json',...headers},body:body?JSON.stringify(body):undefined});
    const response=await handleApi(request,env,now,fetchImpl);
    return {status:response.status,result:await response.json()};
  }
  return {env,call};
}
test('로그인, 출처 검증, 계정별 DB 격리, 암호문 저장',async t=>{
  const {env,call}=fixture(t);
  assert.equal((await call(null,'/api/state')).status,401);
  const add={version:0,command:{op:'save',type:'customers',data:{name:'가상 테스트 고객',notes:'가상 메모'}}};
  assert.equal((await call('a','/api/action',add,before,{Origin:'https://elsewhere.example'})).status,403);
  assert.equal((await call('a','/api/action',add)).status,200);
  const stored=await env.DB.prepare('SELECT payload FROM records').all();
  assert.equal(stored.results.length,1);
  assert.ok(!stored.results[0].payload.includes('가상'));
  assert.equal((await call('b','/api/state')).result.state.customers.length,0);
  assert.equal((await call('a','/api/state')).result.state.customers[0].name,'가상 테스트 고객');
});
test('동시 입력은 한 건만 반영하며 이전 버전 재시도는 충돌을 표시',async t=>{
  const {call}=fixture(t);
  const data={version:0,command:{op:'seed'}};
  const replies=await Promise.all([call('a','/api/action',data),call('a','/api/action',data)]);
  assert.deepEqual(replies.map(x=>x.status).sort(),[200,409]);
  assert.equal((await call('a','/api/action',data)).status,409);
  assert.equal((await call('a','/api/state')).result.state.customers.length,2);
});
test('실제 DB에서 고객 등록 → 상담 → 일정 → 문자 검토·승인',async t=>{
  const {env,call}=fixture(t);
  let current=(await call('owner','/api/state')).result;
  async function act(command,now=before){
    const response=await call('owner','/api/action',{version:current.version,command},now);
    assert.equal(response.status,200,JSON.stringify(response.result));current=response.result;
  }
  await act({op:'save',type:'customers',data:{name:'가상 상점',contact_permission:true,next_contact_at:'2026-11-30'}});
  const customer_id=current.state.customers[0].id;
  await act({op:'save',type:'consultations',data:{customer_id,date:'2026-11-29',channel:'전화',summary:'견적 상담',next_action:'견적 재확인'}});
  await act({op:'save',type:'events',data:{customer_id,title:'후속 상담',start_at:'2026-11-30T14:00',end_at:'2026-11-30T14:30'}});
  current=(await call('owner','/api/state',null,after)).result;
  assert.equal(current.state.events.length,1);
  assert.deepEqual(current.state.briefings,[]);
  await act({op:'generate',data:{customer_id,purpose:'service',consent:false}},after);
  const draft=current.state.message_drafts[0];
  assert.equal(draft.mode,'template');assert.match(draft.body,/견적/);
  await act({op:'approve',id:draft.id},after);
  assert.equal(current.state.message_drafts[0].status,'approved');
});
test('Gemma workflow uses authenticated synthetic records, anonymized facts and explicit failures',async t=>{
  const {env,call}=fixture(t);
  Object.assign(env,{CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'mock-secret',CLOUDFLARE_AI_MODEL:'@cf/google/gemma-4-26b-a4b-it'});
  let version=0;
  async function save(command){
    const response=await call('owner','/api/action',{version,command});
    assert.equal(response.status,200,JSON.stringify(response.result));
    version=response.result.version;
    return response.result.state;
  }
  const state=await save({op:'save',type:'customers',data:{name:'가상 테스트 고객',phone:'010-0000-0000',contact_permission:true,next_contact_at:'2026-11-30'}});
  const customer_id=state.customers[0].id;
  await save({op:'save',type:'consultations',data:{customer_id,date:'2026-11-29',summary:'자동차보험 문의 고객비밀원문',next_action:'비교 자료 준비 완료'}});
  await save({op:'save',type:'events',data:{customer_id,title:'가상 일정 원문',start_at:'2026-11-30T14:00',end_at:'2026-11-30T14:30'}});
  await save({op:'settings',data:{ai_consent:true}});
  let requests=0;
  const provider=async (url,options)=>{
    requests++;
    assert.match(url,/^https:\/\/api\.cloudflare\.com\/.+\/ai\/run\/@cf\/google\/gemma-4-26b-a4b-it$/);
    assert.equal(options.headers.Authorization,'Bearer mock-secret');
    assert.doesNotMatch(options.body,/가상 테스트 고객|010-0000|고객비밀원문|가상 일정 원문|mock-secret/);
    assert.ok(Array.isArray(JSON.parse(options.body).messages));
    return Response.json({success:true,result:{choices:[{finish_reason:'stop',message:{content:'자료가 준비되었습니다. 편하실 때 답장 주세요.'}}]}});
  };
  for(const action of ['briefing','consultation','schedule','contacts']){
    let response=await call('owner','/api/chat',{action,customer_id},before,{},provider);
    assert.equal(response.status,200,JSON.stringify(response.result));
    assert.match(response.result.reply,/자료가 준비/);
  }
  assert.equal((await call('other','/api/chat',{action:'consultation',customer_id},before,{},provider)).status,404);
  assert.equal((await call(null,'/api/chat',{action:'briefing'},before,{},provider)).status,401);
  const draft=await call('owner','/api/action',{version,command:{op:'generate',data:{customer_id,purpose:'service',consent:true}}},before,{},provider);
  assert.equal(draft.status,200);
  assert.equal(draft.result.state.message_drafts[0].status,'draft');
  assert.equal(draft.result.state.message_drafts[0].mode,'ai');
  assert.equal(requests,5);
  const failure=await call('owner','/api/chat',{action:'briefing'},before,{},()=>new Response(null,{status:503}));
  assert.equal(failure.status,502);
  assert.equal(failure.result.reply,undefined);
});

test('standalone briefing is retired and chat uses workspace aggregates without personal data',async t=>{
  const {env,call}=fixture(t);
  Object.assign(env,{CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'fixture'});
  const owner='a';
  const data={customers:[{id:'c',name:'비공개 고객',phone:'010-0000-0000',contact_permission:true,next_contact_at:'2026-11-30'}],
    events:[{title:'비공개 일정',start_at:'2026-11-30T10:00:00+09:00',end_at:'2026-11-30T11:00:00+09:00'}]};
  assert.equal((await call(owner,'/api/action',{version:0,command:{op:'import',data}},after)).status,200);
  let invocations=0;
  const provider=async (url,options)=>{
    invocations++;
    assert.doesNotMatch(options.body,/비공개|010-0000/);
    const packet=JSON.parse(options.body);
    if(packet.tools)return new Response(null,{status:400});
    const {조회자료:facts}=JSON.parse(packet.messages.at(-1).content);
    assert.equal(facts.오늘일정,1);
    assert.equal(facts.연락예정,1);
    return Response.json({choices:[{message:{content:'일정과 연락 대상이 각각 한 건 있어요.'}}]});
  };
  assert.equal((await call(owner,'/api/briefing/ai',{date:'2026-11-30'},after,{},provider)).status,410);
  assert.deepEqual((await call(owner,'/api/state',null,after,{},provider)).result.state.briefings,[]);
  assert.equal(invocations,0);
  const path='/api/chat/sessions',id=crypto.randomUUID();
  await call(owner,path,{op:'create',id},after);
  const response=await call(owner,path,{op:'send',id,messageId:crypto.randomUUID(),action:'overview'},after,{},provider);
  assert.equal(response.status,200);
  assert.match(response.result.turns[0].assistant,/각각 한 건/);
  assert.equal(invocations,1);
});

test('대화는 계정별로 저장되고 스트리밍 응답과 문맥, 재시도, 검색 및 보관을 지원한다',async t=>{
  const {env,call}=fixture(t);
  Object.assign(env,{CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'mock-secret'});
  const endpoint='/api/chat/sessions';
  const id=crypto.randomUUID();
  const messageId=crypto.randomUUID();
  const get=(owner='a')=>call(owner,endpoint+'?id='+id);
  assert.equal((await call('a',endpoint,{op:'create',id})).status,200);
  assert.equal((await get('b')).status,404);
  assert.equal((await call('b',endpoint,{op:'delete',id})).status,404);
  assert.equal((await get(null)).status,401);
  let requests=[];
  const gemma=async(url,options)=>{
    const body=JSON.parse(options.body);
    assert.match(url,/\/v1\/chat\/completions$/);
    assert.equal(body.stream,true);
    assert.equal(body.store,false);
    assert.doesNotMatch(options.body,/example\.com|mock-secret/);
    requests.push(body.messages);
    const chunk=content=>'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n';
    return new Response(chunk('**테스트** ')+chunk('완료')+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
  };
  const send=(body,provider=gemma)=>call('a',endpoint,{op:'send',id,...body},before,{},provider);
  assert.equal((await send({messageId,content:'가상 프로젝트 별빛 · ref@example.com'},async()=>new Response(null,{status:503}))).status,502);
  assert.equal((await get()).result.turns[0].assistant,null);
  const sent=await send({messageId});
  assert.equal(sent.result.turns[0].assistant,'**테스트** 완료');
  assert.ok(!sent.result.turns[0].user.includes('@'));
  assert.equal((await send({messageId})).status,200);
  assert.equal(requests.length,1);
  assert.equal((await send({messageId:crypto.randomUUID(),content:'프로젝트 이름이 뭐였지?'})).status,200);
  assert.match(requests[1][1].content,/별빛/);
  assert.equal((await send({messageId:crypto.randomUUID(),content:'환자의 복용 기록'})).status,400);
  assert.equal((await get()).result.turns.length,2);
  const records=await env.DB.prepare('SELECT payload,reply FROM chat_turns').all();
  assert.doesNotMatch(JSON.stringify(records),/별빛|테스트|example/);
  assert.equal((await call('a',endpoint,{op:'rename',id,title:'새 제목'})).result.session.title,'새 제목');
  assert.equal((await call('a',endpoint+'?q='+encodeURIComponent('프로젝트 이름'))).result.sessions[0].id,id);
  assert.equal((await call('a',endpoint,{op:'archive',id,archived:true})).result.session.archived,true);
  assert.equal((await call('a',endpoint,{op:'delete',id})).status,200);
  assert.equal((await get()).status,404);
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM chat_turns').first()).n,0);
});

test('latest general question reaches Gemma unchanged and QA conversations are isolated',async t=>{
  const {env,call}=fixture(t);
  Object.assign(env,{CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'fixture'});
  const normal='/api/chat/sessions',qa='/api/chat/qa/sessions',id=crypto.randomUUID();
  await call('a',normal,{op:'create',id});
  const first='9+5는?',follow='방금 첫 번째 질문의 답이 뭐였지?';
  const messages=[];
  const provider=async(url,options)=>{
    const packet=JSON.parse(options.body);
    messages.push(packet.messages);
    assert.equal(packet.tools,undefined);
    return Response.json({choices:[{message:{content:'14입니다.'}}]});
  };
  for(const content of [first,follow]){
    const reply=await call('a',normal,{op:'send',id,messageId:crypto.randomUUID(),content},before,{},provider);
    assert.equal(reply.status,200);
    assert.equal(reply.result.turns.at(-1).assistant,'14입니다.');
    assert.equal(messages.at(-1).at(-1).content,content);
  }
  assert.deepEqual(messages[1].map(m=>m.role),['system','user','assistant','user']);
  assert.equal(messages[1][1].content,first);
  assert.equal((await call('a',qa+'?id='+id)).status,404);
  await call('a',qa,{op:'create',id});
  const qaReply=await call('a',qa,{op:'send',id,messageId:crypto.randomUUID(),content:first},before,{},provider);
  assert.equal(qaReply.status,200);
  assert.equal(qaReply.result.audit.intent,null);
  assert.equal(qaReply.result.audit.facts,null);
  assert.equal((await call('a',normal+'?id='+id)).result.turns.length,2);
  assert.equal((await call('b',qa+'?id='+id)).status,404);
  assert.equal((await call('a',normal,{op:'send',id,messageId:crypto.randomUUID(),content:'가상 검증: 브리핑'})).status,400);
});

// Provider stub echoes the exact outbound facts so restoration and redaction are tested at the API boundary.
const groundedProvider=async(url,options)=>{
  assert.match(String(url),/cloudflare/);
  assert.doesNotMatch(options.body,/김서윤|가상고객|가상기존|가상상품A|비교표 전달|아침 회의|고혈압|당뇨|900101|010-1234/);
  const {조회자료,조회상태,업무근거}=JSON.parse(JSON.parse(options.body).messages.at(-1).content);
  const content=[...조회자료.map(row=>row.join(' · ')),업무근거?.주제,조회상태].filter(Boolean).join('\n');
  return Response.json({choices:[{message:{content}}]});
};

test('MARTIN 상세 조회는 Gemma 응답에만 조회된 날짜·시간·참조를 복원한다',async t=>{
  const {call,env}=fixture(t);
  Object.assign(env,{CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'fixture'});
  const day='2026-11-30',path='/api/chat/sessions';
  const data={customers:[{id:'c',name:'김서윤',next_contact_at:'2026-12-02',renewal_at:'2026-12-03',contact_permission:true}],
    consultations:[{id:'n',customer_id:'c',date:day,summary:'견적 비교 요청',next_action:'비교표 전달'}],
    events:[{title:'레크레이션',start_at:day+'T12:30:00+09:00',end_at:day+'T13:30:00+09:00'},{title:'아침 회의',start_at:day+'T08:00:00+09:00',end_at:day+'T09:00:00+09:00'}],
    tasks:[{title:'자료 전달',due_at:day,status:'pending'}]};
  assert.equal((await call('a','/api/action',{version:0,command:{op:'import',data}},after)).status,200);
  const id=crypto.randomUUID();
  await call('a',path,{op:'create',id});
  const ask=async(content,provider=groundedProvider)=>{
    const r=await call('a',path,{op:'send',id,messageId:crypto.randomUUID(),content},after,{},provider);
    assert.equal(r.status,200);return r.result.turns.at(-1).assistant;
  };
  assert.match(await ask('오늘 레크리에이션 일정은 몇 시부터 몇 시까지야?'),/12:30–13:30.*레크레이션/);
  assert.match(await ask('오늘 예정된 일정을 시간순으로 알려줘'),/아침 회의[\s\S]*레크레이션/);
  assert.match(await ask('김서윤 고객의 다음 연락 예정일은 언제야?'),/김서윤.*2026-12-02/);
  assert.match(await ask('김서윤 고객의 최근 상담 내용을 요약해 줘'),/견적 비교 요청.*비교표 전달/);
  assert.match(await ask('이번 주 보험 갱신 예정 고객을 알려줘'),/김서윤.*2026-12-03/);
  assert.match(await ask('오늘까지 완료해야 할 업무를 알려줘'),/자료 전달.*2026-11-30/);
  assert.match(await ask('김서윤 고객의 최근 상담 내용을 바탕으로 맞춤형 연락 문자를 작성해 줘'),/견적/);
  assert.match(await ask('미등록인 고객의 상담 기록을 알려줘'),/찾지 못/);
  assert.equal((await call('b',path+'?id='+id)).status,404);
});

test('건강정보 확인은 계정과 요청에 묶이고 취소·재사용은 조회되지 않는다',async t=>{
  const {call,env}=fixture(t);
  Object.assign(env,{CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'fixture'});
  const path='/api/chat/sessions',id=crypto.randomUUID();
  const data={customers:[{id:'c',name:'가상고객',notes:'자동차보험 가입. 월 보험료 7만원. 당뇨 진단. 010-1234-5678'}],
    consultations:[{id:'n',customer_id:'c',date:'2026-11-29',summary:'견적 요청. 고혈압 치료. 900101-1234567'},{id:'m',customer_id:'c',date:'2026-11-28',summary:'계약 문의'}]};
  await call('a','/api/action',{version:0,command:{op:'import',data}},after);
  for(const owner of ['a','b'])await call(owner,path,{op:'create',id},after);
  const send=(content)=>call('a',path,{op:'send',id,messageId:crypto.randomUUID(),content},after,{},groundedProvider);
  const history=(await send('가상고객 전체 상담 기록')).result.turns.at(-1);
  assert.match(history.user,/가상고객/);assert.match(history.assistant,/보호 항목 제외/);assert.match(history.assistant,/계약 문의/);assert.doesNotMatch(history.assistant,/고혈압|1234567/);
  const info=(await send('그 고객 보험 가입 정보')).result.turns.at(-1);
  assert.match(info.assistant,/보호 항목 제외|자동차보험/);assert.doesNotMatch(info.assistant,/당뇨|5678/);
  const request=async()=>(await send('가상고객 건강정보 조회')).result.healthRequest;
  const nonce=await request();assert.ok(nonce);
  assert.equal((await call('b',path,{op:'healthConfirm',id,nonce},after)).status,409);
  assert.deepEqual((await call('a',path,{op:'healthCancel',id,nonce},after)).result,{cancelled:true});
  assert.equal((await call('a',path,{op:'healthConfirm',id,nonce},after)).status,409);
  const next=await request();
  const answer=(await call('a',path,{op:'healthConfirm',id,nonce:next},after)).result.healthResult;
  assert.match(answer,/당뇨/);assert.doesNotMatch(answer,/010-1234|900101/);
  assert.equal((await call('a',path,{op:'healthConfirm',id,nonce:next},after)).status,409);
});

test('CRM 2.0 기존 고객 보존, 이름만 등록, 계약별 수정, 상담 누적, Martin 조회',async t=>{
  const {call,env}=fixture(t);
  Object.assign(env,{CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'fixture'});
  let version=0;
  async function save(command){
    const response=await call('crm','/api/action',{version,command},after);
    assert.equal(response.status,200);version=response.result.version;return response.result.state;
  }
  let state=await save({op:'import',data:{customers:[{id:'legacy',name:'가상기존',notes:'보존 메모'}],events:[{id:'e',customer_id:'legacy',title:'가상 일정',start_at:'2026-12-02T10:00',end_at:'2026-12-02T11:00'}],tasks:[{id:'t',customer_id:'legacy',title:'가상 업무'}]}});
  const original=state.customers.find(x=>x.id==="legacy");
  state=await save({op:'save',type:'customers',data:{name:'가상신규'}});
  assert.deepEqual(state.customers.find(x=>x.id==='legacy'),original);
  assert.ok(state.customers.find(x=>x.name==='가상신규').registered);
  state=await save({op:'save',type:'customers',id:'legacy',data:{contracts:[{id:'p1',product:'가상상품A'},{id:'p2',product:'가상상품B'}],contacts:[{id:'l1',channel:'방문',content:'자료 전달'}]}});
  const contracts=state.customers.find(x=>x.id==="legacy").contracts;
  state=await save({op:'save',type:'customers',id:'legacy',data:{contracts:[{...contracts[0],premium:'8만원'},contracts[1]]}});
  assert.deepEqual(state.customers.find(x=>x.id==="legacy").contracts[1],contracts[1]);assert.equal(state.customers.find(x=>x.id==="legacy").notes,'보존 메모');
  for(const title of ['첫 상담','두 번째 상담'])state=await save({op:'save',type:'consultations',data:{customer_id:'legacy',title,date:'2026-11-30',summary:title,requests:'자료 요청'}});
  assert.equal(state.consultations.length,2);
  assert.equal(state.events[0].customer_id,'legacy');assert.equal(state.tasks[0].customer_id,'legacy');
  const path='/api/chat/sessions',id=crypto.randomUUID();
  await call('crm',path,{op:'create',id},after);
  const result=await call('crm',path,{op:'send',id,messageId:crypto.randomUUID(),content:'가상기존 고객 보험 가입 정보'},after,{},groundedProvider);
  assert.match(result.result.turns[0].assistant,/가상상품A/);assert.match(result.result.turns[0].assistant,/8만원/);
});

test('기존 자료 전환은 사용자별 원본 암호문과 모든 관계를 그대로 보존한다',async t=>{
 const {env,call}=fixture(t);
 await call('a','/api/action',{version:0,command:{op:'seed'}});
 const snapshot=()=>env.DB.prepare('SELECT * FROM records ORDER BY owner,kind,id').all();
 const original=await snapshot();
 for(const owner of ['a','a','b']){
  const packet=await call(owner,'/api/customer-transition',{});
  assert.equal(packet.status,200);
  assert.equal(packet.result.linked,owner==='a'?2:0);
 }
 assert.equal((await call('a','/api/customer-transition',{dismiss:true})).result.dismissed,1);
 assert.equal((await call('b','/api/customer-transition',{})).result.dismissed,0);
 assert.deepEqual(await snapshot(),original);
});
test('기존 고객 추가 상담을 저장해도 첫 상담 원본은 보존된다',async t=>{
 const {call}=fixture(t);
 const cmd={op:'save',type:'customers',data:{name:'검증용 고객'},firstConsultation:{date:'2026-12-01',summary:'기존 상담'}};
 const saved=(await call('a','/api/action',{version:0,command:cmd})).result;
 const next=await call('a','/api/action',{version:saved.version,command:{...cmd,id:saved.state.customers[0].id,firstConsultation:{date:'2026-12-02',summary:'추가 상담'}}});
 assert.equal(next.status,200);
 assert.equal(next.result.state.consultations.length,2);
 assert.deepEqual(next.result.state.consultations.find(x=>x.id===saved.state.consultations[0].id),saved.state.consultations[0]);
});
test('AI 정리 전송 항목 최소화, 제공자 오류 후 재시도, 선택 전 원본 보존',async t=>{
 const {call,env}=fixture(t);
 await call('a','/api/action',{version:0,command:{op:'settings',data:{ai_consent:true}}});
 const input={text:'테스트이름 고객이 보험료 비교를 요청했어요.\n건강 진단: 당뇨\n010-0000-0000'};
 const before=(await call('a','/api/state')).result;
 const failing=async()=>new Response('',{status:429});
 assert.equal((await call('a','/api/customer-intake',input,after,{},failing)).status,429);
 let calls=0;
 const provider=async(_url,options)=>{
  calls++;
  assert.doesNotMatch(options.body,/테스트이름|당뇨|010-0000|비교를 요청했어요/);
  return Response.json({choices:[{message:{content:'분석 결과입니다.\n```json\n'+JSON.stringify([{번호:'0',분류:'요청'},{번호:999},{분류:'메모'}])+'\n```'}}]});
 };
 const result=await call('a','/api/customer-intake',input,after,{},provider);
 assert.equal(result.status,200);assert.equal(calls,1);
 assert.equal(result.result.items[0].field,'visit_requests');
 assert.deepEqual((await call('a','/api/state')).result,before);
 assert.equal((await call('b','/api/customer-intake',input,after,{},provider)).status,403);
 await env.DB.prepare("UPDATE ai_usage_requests SET charged=160000 WHERE state='completed' AND owner=?").bind('a').run();
 assert.equal((await call('a','/api/customer-intake',input,after,{},provider)).status,429);
 assert.equal(calls,1);
});

test('간소화 등록의 AI 미리보기와 저장이 기존 고객 및 계약 기록을 보존한다',async t=>{
 const {env,call}=fixture(t);
 await call('a','/api/action',{version:0,command:{op:'seed'}});
 let {version}= (await call('a','/api/state')).result;
 await call('a','/api/action',{version,command:{op:'settings',data:{ai_consent:true}}});
 const before=(await call('a','/api/state')).result;
 const snapshot=await env.DB.prepare("SELECT * FROM records WHERE owner='a' ORDER BY kind,id").all();
 const input={registration:true,text:'삼성화재 실손보험\n만료일: 2027-12-01\n갱신일: 2027년 11월 30일\n최근 연락일: 2026-12-01\n2026-12-08에 다시 연락\n메모: 자료 비교 요청\n보험료: 85,000원\n관심사: 여행\n연락처: 010-0000-0000'};
 const provider=async(_url,options)=>{
  assert.doesNotMatch(options.body,/삼성화재|2027-12-01|자료 비교 요청|85,000|010-0000|여행/);
  return Response.json({choices:[{message:{content:'[6]'}}]});
 };
 const {status,result}=await call('a','/api/customer-intake',input,after,{},provider);
 assert.equal(status,200);
 const fields=Object.fromEntries(result.items.map(({field,value})=>[field,value]));
 assert.deepEqual(fields,{notes:'자료 비교 요청',policy_insurer:'삼성화재',policy_category:'실손보험',policy_expires:'2027-12-01',policy_renewal:'2027-11-30',last_contact_at:'2026-12-01',next_contact_at:'2026-12-08'});
 assert.deepEqual((await call('a','/api/state')).result,before);
 const saved=await call('a','/api/action',{version:before.version,command:{op:'save',type:'customers',data:{name:'등록 동작 확인',contracts:[{id:crypto.randomUUID(),insurer:fields.policy_insurer,category:fields.policy_category,expires:fields.policy_expires,renewal:fields.policy_renewal}],notes:fields.notes,next_contact_at:fields.next_contact_at}}});
 assert.equal(saved.status,200);
 const added=saved.result.state.customers.find(c=>c.name==='등록 동작 확인');
 assert.equal(added.contracts[0].expires,'2027-12-01');
 assert.equal(added.contracts[0].renewal,'2027-11-30');
 const current=await env.DB.prepare("SELECT * FROM records WHERE owner='a' AND id<>? ORDER BY kind,id").bind(added.id).all();
 assert.deepEqual(current,snapshot);
});

test('문자 상담 조회는 연락 동의와 별개이며 명시적 처리 거부는 저장 및 조회에서 보호한다',async t=>{
 const {call,env}=fixture(t);
 Object.assign(env,{CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'fixture'});
 const action='/api/action',chat='/api/chat/sessions';
 const imported=await call('a',action,{version:0,command:{op:'import',data:{
  customers:[{id:'normal',name:'가상허용'},{id:'denied',name:'가상거부',ai_processing_denied:true}],
  consultations:[{id:'normal-note',customer_id:'normal',date:'2026-11-27',summary:'견적 비교 요청'},{id:'denied-note',customer_id:'denied',date:'2026-11-27',summary:'보호할 자료 요청'}]
 }}});
 assert.equal(imported.status,200);
 const edited=await call('a',action,{version:imported.result.version,command:{op:'save',type:'customers',id:'denied',data:{notes:'수정 메모',ai_processing_denied:false}}});
 assert.equal(edited.result.state.customers.find(c=>c.id==='denied').ai_processing_denied,true);
 const id=crypto.randomUUID();
 await call('a',chat,{op:'create',id});
 assert.equal((await call('b',chat+'?id='+id)).status,404);
 const ask=async (content,check)=>call('a',chat,{id,op:'send',messageId:crypto.randomUUID(),content},before,{},async(_url,options)=>{
  const data=JSON.parse(JSON.parse(options.body).messages.at(-1).content);
  check(data);
  return Response.json({choices:[{message:{content:'조회 결과를 확인했습니다.'}}]});
 });
 const allowed=await ask('가상허용 고객의 문자 상담 내용을 요약해 줘',data=>{
  assert.equal(data.조회유형,'상담 기록');
  assert.equal(data.조회상태,'조회 완료');
  assert.ok(data.조회자료.length);
  assert.deepEqual(data.업무근거.확인된요청및조치,['견적 비교 요청']);
 });
 assert.equal(allowed.status,200);
 const denied=await ask('가상거부 고객의 상담 내용을 요약해 줘',data=>{
  assert.match(data.조회상태,/처리 거부/);
  assert.deepEqual(data.조회자료,[]);
  assert.equal(data.업무근거,undefined);
 });
 assert.equal(denied.status,200);
 assert.deepEqual(edited.result.state.consultations.toSorted((a,b)=>a.id.localeCompare(b.id)),imported.result.state.consultations.toSorted((a,b)=>a.id.localeCompare(b.id)));
});
