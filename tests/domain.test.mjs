import assert from 'node:assert/strict';
import test from 'node:test';
import {apply, briefing, initialState, today} from '../lib/domain.js';

const now = new Date('2026-11-29T15:00:00Z');
const run = (state, command) => apply(state, command, now);
const seeded = () => run(initialState(), {op:'seed'});
const edit = (state,type,id,data) => run(state,{op:'save',type,id,data});
const message = (state, fields = {}) => run(state, {op:'draft',data:{customer_id:'c1',body:'요청하신 견적을 확인해 드릴까요?',reason:'상담 후속 조치',...fields}});

test('고객 등록, 상담, 일정과 업무 등록, 브리핑, 문자 수정과 승인', () => {
  let s = edit(initialState(),'customers',null,{name:'가상 업체',contact_permission:true,next_contact_at:'2026-11-30'});
  const customer_id = s.customers[0].id;
  s = edit(s,'consultations',null,{customer_id,channel:'방문',date:'2026-11-29',summary:'상담 기록',next_action:'답변 확인'});
  s = edit(s,'events',null,{customer_id,title:'방문',start_at:'2026-11-30T10:00',end_at:'2026-11-30T10:30'});
  s = edit(s,'tasks',null,{customer_id,title:'견적 발송',due_at:'2026-11-28'});
  assert.equal(s.events[0].start_at,'2026-11-30T01:00:00.000Z');
  s = run(s,{op:'brief'});
  assert.deepEqual(s.briefings[0].sources.map(x=>x.type),['tasks','events','customers','consultations']);
  assert.equal(s.customers[0].last_contact_at,'2026-11-29');
  s = message(s,{customer_id});
  const id = s.message_drafts[0].id;
  s = run(s,{op:'approve',id,data:{body:'확인하신 견적에 답변드릴까요?'}});
  assert.equal(s.message_drafts[0].status,'approved');
  assert.equal(s.message_drafts[0].body,'확인하신 견적에 답변드릴까요?');
  s = edit(s,'message_drafts',id,{body:'다시 작성한 초안'});
  assert.equal(s.message_drafts[0].status,'draft');
});
test('서울 자정과 날짜를 넘기는 일정의 포함 범위', () => {
  assert.equal(today(now),'2026-11-30');
  let s = edit(initialState(),'events',null,{title:'전날 종료',start_at:'2026-11-29T22:00',end_at:'2026-11-30T00:00'});
  s = edit(s,'events',null,{title:'계속 진행',start_at:'2026-11-29T22:00',end_at:'2026-11-30T00:01'});
  assert.deepEqual(briefing(s,now).sources.map(x=>x.title),['계속 진행']);
});
test('예약 재실행은 같은 날짜에 하나의 브리핑만 유지', () => {
  let s = run(seeded(),{op:'brief'});
  s = edit(s,'tasks','t1',{status:'done'});
  s = run(s,{op:'brief'});
  assert.equal(s.briefings.length,1);
  assert.deepEqual(s.briefings[0].task_ids,[]);
});
test('광고 동의, AI 동의, 수신 거부 및 삭제 시 과거 근거 제거', () => {
  let s = seeded();
  assert.throws(()=>message(s,{purpose:'marketing'}),/광고성/);
  assert.throws(()=>message(s,{mode:'ai'}),/AI/);
  s = edit(s,'customers','c1',{marketing_consent:true});
  s = message(s,{purpose:'marketing',body:'(광고) [상호명] 예시'});
  const id = s.message_drafts[0].id;
  assert.throws(()=>run(s,{op:'approve',id}),/광고 표시/);
  s = run(s,{op:'approve',id,data:{body:'(광고) 가상 업체 상담 안내. 무료 수신거부 안내는 문자 하단을 확인해 주세요.'}});
  s = run(s,{op:'brief'});
  s = edit(s,'customers','c1',{contact_permission:false});
  assert.equal(s.message_drafts.length,0);
  assert.equal(s.briefings.length,0);
  assert.deepEqual(briefing(s,now).sources.map(x=>x.type),['events']);
  assert.throws(()=>message(s),/동의/);
});
test('고객 삭제는 연결된 상담·일정·업무·문자와 근거를 함께 정리', () => {
  const seed = seeded();
  const s = run(run(message(seed),{op:'brief'}),{op:'delete',type:'customers',id:'c1'});
  for (const key of ['consultations','tasks','message_drafts','briefings']) assert.deepEqual(s[key],[]);
  assert.equal(s.events.length,1);
  assert.equal(seed.customers.length,2);
});
test('데이터 왕복은 관계를 유지하며 승인 및 외부 AI 동의를 복원하지 않음', () => {
  let s = run(message(seeded()),{op:'brief'});
  s = run(s,{op:'approve',id:s.message_drafts[0].id});
  s = run(s,{op:'settings',data:{ai_consent:true,briefing_time:'17:35',topics:'금리, 여행'}});
  const restored = run(initialState(),{op:'import',data:JSON.parse(JSON.stringify(s))});
  assert.equal(restored.settings.ai_consent,false);
  assert.equal(restored.settings.briefing_time,'17:35');
  assert.deepEqual(restored.settings.topics,['금리','여행']);
  assert.equal(restored.message_drafts[0].status,'draft');
  assert.deepEqual(restored.briefings,s.briefings);
});
test('실패한 가져오기는 부분 반영하지 않고 중복 및 고아 기록 차단', () => {
  const s = seeded();
  assert.throws(()=>run(s,{op:'import',data:{customers:[{id:'c3',name:'테스트'}],tasks:[{customer_id:'missing',title:'일'}]}}),/고객/);
  assert.equal(s.customers.length,2);
  assert.throws(()=>run(s,{op:'import',data:{customers:[s.customers[0],s.customers[0]]}}),/중복/);
  assert.throws(()=>run(s,{op:'seed'}),/비어/);
});
test('입력 검증과 허용된 작업만 처리', () => {
  const s = seeded();
  for (const [type,id,data] of [
    ['events','e1',{end_at:'2026-11-29T15:30'}],['events','e1',{start_at:'2026-02-30T11:00'}],
    ['tasks','t1',{due_at:'2026-02-30'}],['customers','c1',{contact_permission:'true'}],
    ['customers','c1',{name:'  '}],['tasks','missing',{title:'수정'}],['__proto__',null,{}]
  ]) assert.throws(()=>edit(s,type,id,data));
  assert.throws(()=>run(s,{op:'settings',data:{briefing_time:'24:00'}}));
  assert.throws(()=>run(s,{op:'send'}));
});
test('원본과 다른 과거 브리핑 내용, 근거, 날짜, 승인 상태 검증', () => {
  const archived = run(seeded(), {op:'brief'});
  const later = new Date(+now + 86400000);
  for (const mutate of [
    b => { b.summary = '계약 가능성이 높습니다.'; },
    b => { b.sources[0].title = '확인되지 않은 사실'; },
    b => { b.sources[0].id = 't1'; },
    b => { b.task_ids = []; },
    b => { b.date = '2026-11-29'; },
    b => { b.id = 'custom_id'; },
    b => { b.created_at = '2027-01-01T00:00:00Z'; }
  ]) {
    const forged = structuredClone(archived);
    mutate(forged.briefings[0]);
    assert.throws(() => apply(initialState(), {op:'import',data:forged}, later), /브리핑/);
  }
  assert.deepEqual(apply(initialState(), {op:'import',data:archived}, later).briefings, archived.briefings);
});
test('자동 생성된 빈 브리핑이 있어도 샘플 추가와 당일 브리핑 갱신이 가능', () => {
  const empty = run(initialState(), {op:'brief'});
  const result = run(empty, {op:'seed'});
  assert.equal(result.customers.length,2);
  assert.deepEqual(result.briefings, [briefing(result,now)]);
});
test('백업으로 수신 거부나 광고성 연락 철회를 되돌릴 수 없고 원본 업무는 계속 관리 가능', () => {
  const original = seeded();
  const revoked = edit(original,'customers','c1',{contact_permission:false});
  assert.throws(() => run(revoked,{op:'import',data:original}),/동의/);
  assert.ok(revoked.tasks.find(t => t.id === 't1'));
  assert.ok(!briefing(revoked, now).sources.some(src=>['t1','c1','s1'].includes(src.id)));
  const settingsImport = run(revoked,{op:'import',data:{settings:{ai_consent:true}}});
  assert.equal(settingsImport.settings.ai_consent,false);
});
test('한도와 위험한 식별자, 날짜 형식 오류는 원본에 영향 없이 거절', () => {
  for (const data of [
    {customers:Array(5001).fill({name:'테스트'})},
    {customers:[{id:'__proto__',name:'테스트'}]},
    {customers:[{id:'',name:'테스트'}]},
    {customers:[{name:'테스트',next_contact_at:0}]}
  ]) assert.throws(()=>run(initialState(), {op:'import',data}));
});

test('방문 일정은 기존 일정으로 저장되고 상담 기록을 완료 취소 후에도 유지한다',()=>{
  let s=seeded();
  const data={title:'검증 방문',start_at:'2026-12-06T10:00',end_at:'2026-12-06T11:00',
    visit:{title:'공개 장소',address:'공개 주소',purpose:'상담',x:126.8,y:37.6}};
  assert.throws(()=>edit(s,'events',null,{...data,all_day:true}),/시간/);
  s=edit(s,'events',null,data);
  const id=s.events.find(row=>row.visit).id;
  s=edit(s,'consultations',null,{event_id:id,date:'2026-12-06',channel:'방문',summary:'자료 후속 전달',meeting_result:''});
  assert.equal(s.events.find(row=>row.id===id).status,'done');
  assert.equal(s.consultations.find(row=>row.event_id===id).meeting_result,'');
  assert.equal(s.consultations.find(row=>row.event_id===id).customer_id,null);
  const {purpose,...place}=data.visit;
  s=edit(s,'events',id,{status:'scheduled',customer_id:'c2',visit:place});
  assert.equal(s.events.find(row=>row.id===id).visit.purpose,purpose);
  s=edit(s,'events',null,{...data,customer_id:'c2',visit:place});
  assert.equal(Object.hasOwn(s.events.find(row=>row.visit&&row.id!==id).visit,'purpose'),false);
  assert.equal(s.events.find(row=>row.id===id).visit.title,data.visit.title);
  assert.equal(s.consultations.find(row=>row.event_id===id).customer_id,'c2');
  assert.equal(s.consultations.find(row=>row.event_id===id).summary,'자료 후속 전달');
});
