import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {openDatabase} from '../portable/db.mjs';
import {applyPlanning,planningApi,quickText,studyDraft} from '../lib/study-planning.js';
import {studyDefaults,flow,pace,recovery,stats,nowPlan,scheduledPlan} from '../ui/planning-engine.js';

const morning=Date.parse('2026-12-07T09:00:00+09:00');
const apply=(s,op,fields={},now=morning)=>applyPlanning(s,{op,...fields},now);
const add=(s,items)=>apply(s,'plans',{items});

test('Flow 지연에도 고정 휴식·최대 학습량·배치 취소를 보존한다',()=>{
  const s=studyDefaults();
  s.settings.max=120;
  add(s,[{title:'수학',minutes:60},{title:'점심',start:660,minutes:60,kind:'break'},
    {title:'국어',minutes:60},{title:'영어',minutes:60}]);
  const now=morning+90*60000;
  const f=flow(s,'2026-12-07',now);
  assert.equal(f.slots.find(x=>x.p.title==='점심').start,660);
  assert.equal(f.slots.filter(x=>!x.p.fixed).length,2);
  assert.ok(f.slots.filter(x=>!x.p.fixed).every(x=>x.start>=730));
  assert.equal(f.pending.length,1);
  apply(s,'flow',{date:'2026-12-07'},now);
  assert.ok(s.plans.some(p=>!p.fixed&&p.start!==null));
  apply(s,'undo',{},now);
  assert.ok(s.plans.filter(p=>!p.fixed).every(p=>p.start===null));
});

test('Pace 배속·복습 계산, 제외 날짜, 부족량 및 중복 배정 방지',()=>{
  const s=studyDefaults();
  apply(s,'goal',{title:'강의',total:80,sourceMinutes:4800,review:50,speed:1,due:'2027-01-20',daily:300,unit:'강'});
  s.settings.skip.push('2026-12-08');
  const result=pace(s,s.goals[0],morning);
  assert.equal(result.minutes,7200);
  assert.equal(result.unallocated,0);
  assert.equal(result.days.some(d=>d.date==='2026-12-08'),false);
  assert.ok(result.days.every(d=>d.minutes<=300));
  apply(s,'pace',{id:s.goals[0].id});
  assert.equal(s.plans.reduce((n,p)=>n+p.amount,0),80);
  assert.equal(pace(s,s.goals[0],morning).days.length,0);
  const short=pace(studyDefaults(),{...s.goals[0],due:'2026-12-07'},morning);
  assert.ok(short.unallocated>0);
  assert.equal(short.end,null);
});

test('Recovery는 미완료 분량을 여러 날에 나누고 고정 건을 유지한다',()=>{
  const s=studyDefaults();
  add(s,[{title:'A',date:'2026-12-06',minutes:60,amount:4},{title:'B',date:'2026-12-06',minutes:60},
    {title:'고정',date:'2026-12-06',minutes:30,start:620,fixed:true}]);
  apply(s,'progress',{id:s.plans[0].id,quantity:2,position:'2강'});
  const proposed=recovery(s,morning);
  assert.equal(new Set(proposed.moves.map(m=>m.date)).size,2);
  apply(s,'recovery',{ids:proposed.moves.map(m=>m.id)});
  assert.equal(s.plans[0].done,2);
  assert.equal(s.plans[0].position,'2강');
  assert.equal(s.plans[2].date,'2026-12-06');
  apply(s,'undo');
  assert.ok(s.plans.every(p=>p.date==='2026-12-06'));
});

test('실제 집중 구간을 자정 기준으로 나누며 휴식을 순공에서 제외한다',()=>{
  const s=studyDefaults(), start=Date.parse('2026-12-07T23:55:00+09:00');
  add(s,[{title:'문제 풀기',amount:10,unit:'문제'}]);
  apply(s,'start',{plan:s.plans[0].id},start);
  const session=s.active.id;
  apply(s,'pause',{session},start+10*60000);
  apply(s,'resume',{session},start+20*60000);
  apply(s,'finish',{session,quantity:3,position:'3번'},start+25*60000);
  assert.equal(s.sessions[0].ms,15*60000);
  assert.equal(s.sessions[0].rest,10*60000);
  assert.equal(stats(s,'2026-12-07').today,5*60000);
  assert.equal(stats(s,'2026-12-08').today,10*60000);
  assert.equal(s.plans[0].status,'partial');
});

test('D1 CAS로 중복 집중 세션 방지, 재전송 멱등성 및 계정 격리',async t=>{
  const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:randomBytes(32).toString('hex')};
  t.after(()=>env.DB.close());
  const write=(revision,command,request=crypto.randomUUID())=>planningApi(env,'one',{revision,command,request},morning);
  const initial=await write(0,{op:'plans',items:[{title:'학습 A'},{title:'학습 B'}]});
  const command={op:'start',plan:initial.state.plans[0].id};
  const request=crypto.randomUUID();
  const races=await Promise.allSettled([write(1,command,request),write(1,command)]);
  assert.equal(races.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(races.filter(r=>r.status==='rejected')[0].reason.status,409);
  const current=await planningApi(env,'one',null,morning);
  const finished=await write(current.revision,{op:'finish',session:current.state.active.id,complete:true,next:initial.state.plans[1].id});
  assert.equal(finished.state.sessions.length,1);
  assert.equal(finished.state.active.plan,initial.state.plans[1].id);
  assert.equal((await planningApi(env,'two',null,morning)).state.plans.length,0);
  const retryId=crypto.randomUUID();
  const edit={op:'plans',items:[{title:'네트워크 재시도'}]};
  await write(finished.revision,edit,retryId);
  const retried=await write(finished.revision,edit,retryId);
  assert.equal(retried.state.plans.filter(p=>p.title==='네트워크 재시도').length,1);
  assert.ok(!(await env.DB.prepare('SELECT payload FROM dayline_study_planning').first()).payload.includes('학습'));
});

test('Quick Plan 텍스트는 실제 입력을 분리하고 AI 오류는 상태를 변경하지 않는다',async t=>{
  const rows=quickText('내일 수학 3강 듣고 국어 2지문 풀기','2026-12-07',[{id:'math',name:'수학'}]);
  assert.deepEqual(rows.map(p=>[p.date,p.amount,p.unit,p.subject]),[['2026-12-08',3,'강','math'],['2026-12-08',2,'지문',null]]);
  const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:randomBytes(32).toString('hex'),
    CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'injected-test-value'};
  t.after(()=>env.DB.close());
  let calls=0;
  const invalid=async()=>{calls++;return Response.json({success:true,result:{response:'{"items":[{"title": 1234}]}'}});};
  await assert.rejects(studyDraft(env,'one',{input:'계획 만들기',mode:'ai'},invalid),e=>e.status===503);
  assert.equal(calls,1);
  assert.equal((await planningApi(env,'one',null,morning)).revision,0);
});

test('MARTIN 발급량 계측과 정상 초안은 확인 전 실제 계획을 바꾸지 않는다',async t=>{
  const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:randomBytes(32).toString('hex'),
    CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'injected-test-value'};
  t.after(()=>env.DB.close());
  let payload;
  const fakeTransport=async (_url,options)=>{
    payload=JSON.parse(options.body);
    return Response.json({success:true,result:{choices:[{message:{content:'{"items":[{"title":"수학 개념","amount":3,"unit":"강","minutes":45}]}'},finish_reason:'stop'}],
      usage:{prompt_tokens:100,completion_tokens:20}}});
  };
  const res=await studyDraft(env,'one',{input:'수학 3강',mode:'ai',image:'data:image/jpeg;base64,'+Buffer.from([255,216,255,192,0,11,8,0,10,0,10,1,1,17,0,255,217]).toString('base64'),reviewed:true},fakeTransport);
  assert.equal(res.items[0].amount,3);
  assert.equal(res.items[0].estimated,true);
  assert.ok(payload.messages[1].content.some(x=>x.type==='image_url'));
  assert.equal((await planningApi(env,'one',null,morning)).state.plans.length,0);
  const usage=await env.DB.prepare('SELECT state,feature FROM ai_usage_requests WHERE owner=?').bind('one').first();
  assert.equal(usage.feature,'study-planning');
  assert.equal(usage.state,'completed');
});

const reportedInput='내일 오전 9시부터 밤 10시까지 공부할 거야. 수학 세젤쉬 4강 듣고 복습하기, 국어 문학 기출 3지문 풀기, 영어 단어 100개 외우기, 사회문화 개념 2단원 복습하기. 수학에 가장 많은 시간을 배정해 줘. 점심은 12시부터 1시까지, 저녁은 6시부터 7시까지로 고정해 줘.';

test('0.2.2 재현 문장을 MARTIN 분석, 수정 가능한 검토, 실제 저장까지 확인한다',async t=>{
  const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:randomBytes(32).toString('hex'),
    CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'injected-test-value'};
  t.after(()=>env.DB.close());
  const stamp=Date.parse('2026-12-07T22:10:00+09:00');
  const run=(op,value,revision=0,request=crypto.randomUUID())=>planningApi(env,'owner',{revision,command:{op,...value},request},stamp);
  const initial=await run('subject',{name:'수학',color:'blue'});
  const existingSubject=initial.state.subjects[0].id;
  let calls=0;
  const model=async (_url,options)=>{
    calls++;
    assert.match(options.body,/Asia\/Seoul/);
    return Response.json({success:true,result:{response:JSON.stringify({items:[
      {title:'수학 세젤쉬 4강',subject:null,date:'2026-12-07',minutes:480},
      {title:'수학에 가장 많은 시간을 배정',date:'2026-12-07'}
    ]})}});
  };
  const draft=await studyDraft(env,'owner',{mode:'ai',input:reportedInput,date:'2026-12-10',timeZone:'Asia/Seoul'},model,stamp);
  assert.equal(calls,1);
  assert.deepEqual(draft.windows,[{date:'2026-12-08',start:540,end:1320}]);
  const study=draft.items.filter(p=>p.kind==='study');
  assert.deepEqual(study.map(p=>[p.subjectName,p.amount,p.unit,p.minutes]),[
    ['수학',4,'강',155],['국어',3,'지문',45],['영어',100,'단어',40],['사회문화',2,'단원',50]
  ]);
  assert.equal(study[0].subject,existingSubject);
  assert.equal(study[0].estimated,true);
  assert.equal(study[0].priority,3);
  const preview=(await run('preview-quick',draft,1)).preview;
  assert.deepEqual(preview.days,[{date:'2026-12-08',windowMinutes:660,limit:300,requested:290,placed:4,unplaced:0,shortage:0,auto:true}]);
  assert.deepEqual((await planningApi(env,'owner',null,stamp)).state.subjects,initial.state.subjects);
  const request=crypto.randomUUID();
  const {state,revision}=await run('quick-plan',draft,1,request);
  assert.equal(state.subjects.length,4);
  assert.ok(state.plans.every(p=>p.date==='2026-12-08'&&p.start!==null));
  assert.deepEqual(state.plans.filter(p=>p.kind==='break').map(p=>[p.title,p.start,p.minutes]),[['점심',720,60],['저녁',1080,60]]);
  assert.deepEqual(study.map((row,i)=>state.plans.find(p=>p.title===row.title).start===preview.rows[i].start),[true,true,true,true]);
  assert.equal(scheduledPlan(state,'2026-12-08',stamp).p.subject,existingSubject);
  assert.equal(nowPlan(state,stamp),null);
  assert.equal(nowPlan(state,Date.parse('2026-12-08T09:00:00+09:00')).subject,existingSubject);
  assert.equal(nowPlan(state,Date.parse('2026-12-08T12:15:00+09:00')),null);
  assert.deepEqual(flow(state,'2026-12-08',stamp).pending,[]);
  assert.equal(stats(state,'2026-12-08').total,4);
  assert.equal(stats(state,'2026-12-08').today,0);
  assert.equal((await run('quick-plan',draft,1,request)).revision,revision);
  assert.equal((await planningApi(env,'other',null,stamp)).state.plans.length,0);
});

test('시간대별 상대 날짜, 여러 날짜와 고정 시간, 짧은 가용 구간의 부분 배치를 지원한다',async t=>{
  const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:randomBytes(32).toString('hex')};
  t.after(()=>env.DB.close());
  const stamp=Date.parse('2026-12-08T00:20:00+09:00');
  const input='내일 오전 9시부터 오전 11시까지 공부할 거야. 수학 100분 공부, 국어 15분 복습, 영어 15분 복습. 휴식 09:30~10:00. 모레 화학 20분 공부. 다음 주 금요일 경제 30분 공부.';
  const draft=await studyDraft(env,'one',{mode:'local',input,date:'2026-12-20',timeZone:'America/Los_Angeles'},undefined,stamp);
  const request=(op,value,revision=0)=>planningApi(env,'one',{revision,request:crypto.randomUUID(),command:{op,...value}},stamp);
  const review=(await request('preview-quick',draft)).preview;
  assert.deepEqual(review.days.map(d=>[d.date,d.placed,d.unplaced,d.shortage]),[['2026-12-08',2,1,100],['2026-12-09',1,0,0],['2026-12-18',1,0,0]]);
  const {state}=await request('quick-plan',draft);
  assert.equal(state.plans.find(p=>p.title==='수학 100분 공부').start,null);
  const proposal=recovery(state,stamp,'2026-12-08');
  assert.equal(proposal.moves.length,1);
  const moved=await request('recovery',{from:'2026-12-08',ids:[proposal.moves[0].id]},1);
  assert.notEqual(moved.state.plans.find(p=>p.title==='수학 100분 공부').date,'2026-12-08');
});

test('예상 시간은 명시 시간, 등록 자료, 실제 완료 기록을 기본값보다 먼저 사용한다',async t=>{
  const env={DB:openDatabase(':memory:'),DAYLINE_DATA_KEY:randomBytes(32).toString('hex')};
  t.after(()=>env.DB.close());
  const req=(op,value,revision,stamp=morning)=>planningApi(env,'recorded',{request:crypto.randomUUID(),revision,command:{op,...value}},stamp);
  const {state}=await req('subject',{name:'영어',color:'blue'},0);
  const subject=state.subjects[0].id;
  const authored=await req('plans',{items:[{title:'단어 암기',subject,amount:20,unit:'단어'}]},1);
  const p=authored.state.plans[0];
  const focus=await req('start',{plan:p.id},2);
  await req('finish',{session:focus.state.active.id,complete:true},3,morning+40*60000);
  await req('goal',{title:'세젤쉬',total:20,unit:'강',sourceMinutes:1000,due:'2027-01-01'},4);
  const planned=await studyDraft(env,'recorded',{input:'내일 영어 단어 15개 외우기, 수학 세젤쉬 4강 듣기, 국어 3지문 1시간 10분 풀기',mode:'local'},undefined,morning);
  assert.deepEqual(planned.items.map(p=>[p.timeSource,p.minutes,p.estimated]),[['history',30,true],['resource',200,true],['explicit',70,false]]);
});
