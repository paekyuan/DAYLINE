import {attachment} from './image-schedule.js';
import {error} from './platform.js';
import {keyFor,open,seal} from './store.js';
import {cloudflareAIAvailable,workersCompletion} from './services.js';
import {meteredFetch} from './ai-usage.js';
import {studyDefaults,dayAt,shiftDay,flow,nowPlan,pace,recovery,remaining,capacity,settingsOn,minuteAt} from '../ui/planning-engine.js';

import {dateFromText,findSubject,parseQuickPlan,subjectKey} from './study-quick-plan.js';

const setup=new WeakMap();
const kind='study-planning',id='adaptive-v1';
const fail=(message='입력 값을 확인해 주세요.',status=400)=>{throw error(message,status);};
const text=(value,max=160)=>typeof value==='string'&&value.length<=max?value.trim():fail();
const int=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max?value:fail();
const num=(value,min,max)=>Number.isFinite(value)&&value>=min&&value<=max?value:fail();
const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value?value:fail('날짜를 확인해 주세요.');
const entry=(list,key)=>list.find(x=>x.id===key)??fail('해당 기록을 찾을 수 없어요.',404);
const optional=(list,key)=>key?entry(list,key).id:null;
const key=()=>crypto.randomUUID();
const colorList=['blue','navy','violet','orange','teal','gray'];
const requestId=/^[a-zA-Z0-9-]{12,64}$/;

function put(list,item){
  const index=list.findIndex(x=>x.id===item.id);
  if(index<0)list.push(item);
  else list[index]=item;
}
function plan(state,x,today){
  if(!x||typeof x!=='object')fail();
  const prior=x.id?entry(state.plans,x.id):null;
  if(prior&&prior.id===state.active?.plan)fail('집중 세션을 먼저 마쳐 주세요.',409);
  const title=text(x.title);
  if(!title)fail('학습 제목을 입력해 주세요.');
  const minutes=int(x.minutes??45,1,720), start=x.start==null?null:int(x.start,0,1439);
  const target=optional(state.goals,x.goal), subject=optional(state.subjects,x.subject);
  const scheduled=date(x.date??today), due=x.due?date(x.due):null;
  if(due&&scheduled>due)fail('학습일은 마감일 이내여야 해요.');
  const kind=x.kind==='break'?'break':'study', fixed=Boolean(x.fixed||kind==='break');
  const amount=int(x.amount??0,0,1000000);
  if(target){
    const g=entry(state.goals,target);
    const reserved=state.plans.filter(p=>p.goal===target&&p.id!==prior?.id&&!['done','archived','deferred'].includes(p.status)).reduce((sum,p)=>sum+remaining(p),0);
    if(amount-(prior?.done??0)+reserved+g.done>g.total&&prior?.status!=='done')fail('장기 목표의 남은 분량을 초과해요.');
    if(amount&&(x.unit||'개')!==g.unit)fail('연결된 목표와 학습량 단위를 맞춰 주세요.');
  }
  if(start!==null&&start+minutes>1440||fixed&&start===null)fail('고정 일정의 시작과 종료 시간을 확인해 주세요.');
  if(fixed&&state.plans.some(p=>p.fixed&&p.id!==prior?.id&&p.date===scheduled&&p.status!=='archived'&&start<p.start+p.minutes&&start+minutes>p.start))fail('다른 고정 일정과 겹쳐요.',409);
  if(!prior&&state.plans.some(p=>p.status!=='archived'&&p.title===title&&p.date===scheduled&&p.subject===subject))fail('같은 날짜에 동일한 제목과 과목의 계획이 있어요.',409);
  if(prior?.done>amount)fail('이미 완료한 분량보다 목표를 작게 설정할 수 없어요.');
  if(prior?.done&&prior.goal!==target)fail('진도가 기록된 계획의 연결 목표는 유지해야 해요.');
  const status=prior?.status==='done'?'done':prior?.status==='deferred'?'pending':prior?.status??'pending';
  return {id:prior?.id??key(),title,subject,goal:target,date:scheduled,due,minutes,estimated:x.estimated===true,amount,
    unit:text(x.unit||'개',16),priority:int(x.priority??1,0,3),start,fixed,kind,memo:text(x.memo??'',1000),status,done:prior?.done??0,...(prior?.position?{position:prior.position}:{})};
}
function recordProgress(state,p,quantity,position,complete){
  const delta=int(quantity??(complete?remaining(p):0),0,remaining(p));
  p.done+=delta;
  if(position!==undefined&&position!=='')p.position=text(position,120);
  if(p.goal){
    const goal=entry(state.goals,p.goal);
    goal.done=Math.min(goal.total,goal.done+delta);
    if(p.position)goal.position=p.position;
  }
  p.status=(complete&&(!p.amount||p.done===p.amount))||p.amount>0&&p.done===p.amount?'done':p.done?'partial':'pending';
}
function settleSegment(active,now){
  if(active.running===null)return;
  const end=Math.max(active.running,now);
  if(end>active.running)active.segments.push([active.running,end]);
  active.ms+=end-active.running;
  active.running=null;
}
function startFocus(state,p,mode,length,now){
  if(state.active)fail('다른 기기 또는 화면에서 이미 집중 중이에요.',409);
  if(p.kind==='break'||['done','archived','deferred'].includes(p.status))fail('진행할 수 없는 계획이에요.');
  const modeName=['stopwatch','countdown','pomodoro','continuous'].includes(mode)?mode:'continuous';
  state.active={id:key(),plan:p.id,title:p.title,goal:p.goal,subject:p.subject,mode:modeName,
    target:modeName==='stopwatch'||modeName==='continuous'?null:int(length??25,1,720)*60000,
    started:now,running:now,pausedAt:null,rest:0,ms:0,segments:[]};
}
function transition(state,c,now){
  const active=state.active;
  const stamp=Number.isSafeInteger(c.at)?Math.max(now-86400000,Math.min(now,c.at)):now;
  now=Math.max(active?.running??0,active?.pausedAt??0,active?.started??0,stamp);
  if(c.op==='start'){
    startFocus(state,entry(state.plans,c.plan),c.mode,c.length,now);
    return;
  }
  if(!active||c.session!==active.id)fail('집중 세션이 다른 화면에서 변경됐어요.',409);
  if(c.op==='pause'){
    if(active.running!==null){settleSegment(active,now);active.pausedAt=now;}
    return;
  }
  if(c.op==='resume'){
    if(active.running===null){
      active.rest+=Math.max(0,now-(active.pausedAt??now));
      active.running=now;active.pausedAt=null;
    }
    return;
  }
  const p=entry(state.plans,active.plan);
  if(c.op==='finish'){
    const end=c.end==null?now:int(c.end,active.started,now);
    if(active.segments.some(([,b])=>b>end))fail('마지막으로 저장된 집중 구간 이후의 시각을 입력해 주세요.');
    settleSegment(active,end);
    if(active.pausedAt!==null)active.rest+=Math.max(0,end-active.pausedAt);
    const memo=text(c.memo??'',500);
    state.sessions.push({...active,ended:end,memo});
    recordProgress(state,p,c.quantity,c.position,c.complete===true);
    if(c.defer===true&&p.status!=='done')p.status='deferred';
    state.active=null;
    if(c.next){
      const next=c.next==='auto'?nowPlan(state,now,[p.id]):entry(state.plans,c.next);
      if(next)startFocus(state,next,active.mode,active.target?active.target/60000:null,now);
    }
  }
}
function timeZone(value){
  if(value==null)return 'Asia/Seoul';
  if(typeof value!=='string'||value.length>80||!/^[A-Za-z][A-Za-z_+0-9/-]*$/.test(value))fail('시간대를 확인해 주세요.');
  try{return new Intl.DateTimeFormat('en',{timeZone:value}).resolvedOptions().timeZone;}
  catch{fail('시간대를 확인해 주세요.');}
}
function applyQuickPlan(state,c,now){
  if(!Array.isArray(c.items)||!c.items.length||c.items.length>50||!Array.isArray(c.windows??[])||(c.windows?.length??0)>20)fail();
  const zone=timeZone(c.timeZone??state.timeZone), today=dayAt(now,zone);
  state.timeZone=zone;
  const results=[], ids=new Set(), dates=new Set();
  const windows=new Map((c.windows??[]).map(window=>{
    const start=int(window.start,0,1439);
    return [date(window.date),{start,end:int(window.end,start+1,1440)}];
  }));
  const entries=c.items.map((row,index)=>({row,index})).sort((a,b)=>Number(Boolean(b.row?.fixed||b.row?.kind==='break'))-Number(Boolean(a.row?.fixed||a.row?.kind==='break')));
  for(const {row,index} of entries){
    if(!row||typeof row!=='object')fail();
    const subjectName=row.kind==='break'?'':text(row.subjectName??'',80);
    let subject=row.kind==='break'?null:row.subject;
    if(!subject&&subjectName){
      let match=findSubject(state.subjects,subjectName);
      if(!match){
        match={id:key(),name:subjectName,color:colorList[state.subjects.length%colorList.length],archived:false,target:0,weight:1};
        state.subjects.push(match);
      }
      subject=match.id;
    }
    const existing=row.kind==='break'&&!row.id&&state.plans.find(p=>p.kind==='break'&&p.status!=='archived'&&p.date===row.date&&p.start===row.start&&p.minutes===row.minutes);
    const p=existing||plan(state,{...row,subject},today);
    if(!existing)put(state.plans,p);
    dates.add(p.date);ids.add(p.id);
    results.push({index,p});
    const repeats=int(row.repeat??1,1,28);
    for(let i=1;i<repeats;i++){
      const repeated=plan(state,{...row,subject,id:null,date:shiftDay(p.date,i*(row.interval===7?7:1))},today);
      put(state.plans,repeated);dates.add(repeated.date);ids.add(repeated.id);
    }
  }
  state.windows={...state.windows,...Object.fromEntries([...windows].filter(([day])=>dates.has(day)))};
  const days=[], placed=new Map();
  for(const day of [...dates].sort()){
    const s=settingsOn(state,day);
    const floor=day===today?Math.min(s.end,Math.max(s.start,minuteAt(now,zone))):s.start;
    const {slots,pending}=flow(state,day,now,[],state.plans.filter(p=>p.date===day&&!ids.has(p.id)).map(p=>p.id));
    const relevant=state.plans.filter(p=>p.date===day&&p.kind==='study'&&ids.has(p.id));
    const fixed=slots.filter(({p})=>p.kind==='break');
    const windowMinutes=day<today||s.skip.includes(day)?0:Math.max(0,s.end-floor-fixed.reduce((n,x)=>n+Math.max(0,Math.min(x.end,s.end)-Math.max(x.start,floor)),0));
    const limit=Math.min(s.max,s.weekday[new Date(day).getUTCDay()]);
    for(const slot of slots.filter(({p})=>ids.has(p.id))){
      if(s.auto&&!slot.p.fixed)slot.p.start=slot.start;
      if(slot.p.start!==null)placed.set(slot.p.id,{start:slot.start,end:slot.end});
    }
    const unplaced=relevant.filter(p=>!placed.has(p.id));
    const requested=relevant.reduce((n,p)=>n+p.minutes,0);
    days.push({date:day,windowMinutes,limit,requested,placed:relevant.length-unplaced.length,unplaced:unplaced.length,
      shortage:pending.filter(p=>ids.has(p.id)).reduce((n,p)=>n+p.minutes,0),auto:s.auto});
  }
  return {days,rows:results.sort((a,b)=>a.index-b.index).map(({p})=>placed.get(p.id)??null)};
}
export function applyPlanning(state,c,now){
  const today=dayAt(now,state.timeZone);
  switch(c.op){
    case 'quick-plan':applyQuickPlan(state,c,now);break;
    case 'plans':{
      if(!Array.isArray(c.items)||!c.items.length||c.items.length>50)fail();
      for(const x of c.items){
        const p=plan(state,x,today);put(state.plans,p);
        const repeats=int(x.repeat??1,1,28);
        for(let i=1;i<repeats;i++)put(state.plans,plan(state,{...x,id:null,date:shiftDay(p.date,i*(x.interval===7?7:1))},today));
      }
      break;
    }
    case 'subject':{
      const name=text(c.name,80);
      if(!name||!colorList.includes(c.color))fail();
      const item={id:c.id?entry(state.subjects,c.id).id:key(),name,color:c.color,archived:c.archived===true,
        target:int(c.target??0,0,1440),weight:int(c.weight??1,0,3)};
      if(state.subjects.some(s=>s.id!==item.id&&!s.archived&&s.name===name))fail('같은 이름의 과목이 있어요.');
      put(state.subjects,item);break;
    }
    case 'exam':{
      const title=text(c.title);if(!title)fail();
      put(state.exams,{id:c.id?entry(state.exams,c.id).id:key(),title,date:date(c.date),subject:optional(state.subjects,c.subject),archived:c.archived===true});break;
    }
    case 'goal':{
      const title=text(c.title), total=int(c.total,1,1000000), prior=c.id?entry(state.goals,c.id):null;
      if(!title)fail();
      const done=int(c.done??prior?.done??0,0,total);
      const reserved=state.plans.filter(p=>p.goal===prior?.id&&!['done','archived','deferred'].includes(p.status)).reduce((n,p)=>n+remaining(p),0);
      if(done+reserved>total)fail('이미 배정된 학습량을 포함한 목표량을 입력해 주세요.');
      put(state.goals,{id:prior?.id??key(),title,total,done,baseline:prior?.baseline??done,unit:text(c.unit||'개',16),
        sourceMinutes:int(c.sourceMinutes,1,1000000),speed:num(c.speed??1,.25,4),review:int(c.review??0,0,300),
        daily:int(c.daily??300,1,720),due:date(c.due),subject:optional(state.subjects,c.subject),position:text(c.position??prior?.position??'',120),priority:int(c.priority??1,0,3)});break;
    }
    case 'pace':{
      const g=entry(state.goals,c.id), proposal=pace(state,g,now);
      for(const d of proposal.days)put(state.plans,plan(state,{...d,title:g.title,subject:g.subject,goal:g.id,unit:g.unit,due:g.due,priority:g.priority},today));
      break;
    }
    case 'settings':{
      const start=int(c.start,0,1438),end=int(c.end,start+1,1440);
      if(!Array.isArray(c.weekday)||c.weekday.length!==7||!Array.isArray(c.skip)||c.skip.length>128)fail();
      state.settings={start,end,max:int(c.max,1,1440),break:int(c.break,0,120),weekday:c.weekday.map(n=>int(n,0,1440)),skip:[...new Set(c.skip.map(date))],auto:c.auto===true};
      break;
    }
    case 'flow':{
      const {slots}=flow(state,date(c.date),now),previous=[];
      for(const {p,start} of slots)if(!p.fixed&&p.start!==start){previous.push({id:p.id,date:p.date,start:p.start});p.start=start;}
      if(previous.length)state.undo=previous;
      break;
    }
    case 'recovery':{
      const proposal=recovery(state,now,c.from?date(c.from):undefined), choices=Array.isArray(c.ids)?new Set(c.ids):null;
      const previous=[];
      for(const item of proposal.moves){
        if(choices&&!choices.has(item.id))continue;
        const p=entry(state.plans,item.id);
        const destination=c.dates?.[item.id]?date(c.dates[item.id]):item.date;
        const length=p.amount?Math.max(1,Math.ceil(p.minutes*remaining(p)/p.amount)):p.minutes;
        if(destination<today||(p.due&&destination>p.due)||capacity(state,destination,now)<length)fail('선택한 날짜에 해당 계획을 배치할 여유 시간이 없어요.',409);
        previous.push({id:p.id,date:p.date,start:p.start});p.date=destination;p.start=null;
      }
      if(previous.length)state.undo=previous;
      break;
    }
    case 'undo':
      for(const change of state.undo??[]){
        const p=entry(state.plans,change.id);
        if(p.fixed||p.id===state.active?.plan)fail('고정된 일정 또는 집중 중인 계획은 되돌릴 수 없어요.',409);
        p.date=change.date;p.start=change.start;
      }
      state.undo=null;break;
    case 'progress':
      if(state.active?.plan===c.id)fail('집중 세션에서 진도를 기록해 주세요.',409);
      recordProgress(state,entry(state.plans,c.id),c.quantity,c.position,c.complete===true);break;
    case 'archive':
      if(state.active?.plan===c.id)fail('집중 세션을 먼저 마쳐 주세요.',409);
      entry(state.plans,c.id).status='archived';break;
    case 'exclude':
      entry(state.plans,c.id);state.excluded=[...new Set([...state.excluded,c.id])];break;
    case 'start':case 'pause':case 'resume':case 'finish':
      transition(state,c,now);break;
    default:fail('지원하지 않는 학습 작업이에요.');
  }
  return state;
}
async function table(db){
  if(!setup.has(db))setup.set(db,db.prepare('CREATE TABLE IF NOT EXISTS dayline_study_planning (owner TEXT PRIMARY KEY NOT NULL, revision INTEGER NOT NULL, payload TEXT NOT NULL)').run().catch(e=>{setup.delete(db);throw e;}));
  await setup.get(db);
}
async function read(env,owner){
  await table(env.DB);
  const row=await env.DB.prepare('SELECT revision,payload FROM dayline_study_planning WHERE owner=?').bind(owner).first();
  return {revision:row?.revision??0,state:row?await open(await keyFor(env.DAYLINE_DATA_KEY),owner,{...row,id,kind}):studyDefaults()};
}
export async function planningApi(env,owner,body,now=Date.now()){
  const {state,revision}=await read(env,owner);
  if(!body)return {state,revision,now};
  const {request,command}=body;
  if(!requestId.test(request??'')||!command||typeof command!=='object')fail();
  if(state.requests.includes(request))return {state,revision,now};
  if(body.revision!==revision)fail('다른 화면에서 학습 기록이 변경됐어요. 최신 내용을 불러온 뒤 다시 시도해 주세요.',409);
  if(command.op==='preview-quick')return {preview:applyQuickPlan(state,command,now)};
  if(!['flow','recovery','undo'].includes(command.op))state.undo=null;
  applyPlanning(state,command,now);
  state.requests=[...state.requests.slice(-249),request];
  const payload=await seal(await keyFor(env.DAYLINE_DATA_KEY),owner,kind,id,state);
  if(payload.length>1500000)fail('현재 학습 저장 한도를 초과했어요.',413);
  const row=await env.DB.prepare(`INSERT INTO dayline_study_planning(owner,revision,payload)
    SELECT ?,?,? WHERE ?=0 OR EXISTS(SELECT 1 FROM dayline_study_planning WHERE owner=? AND revision=?)
    ON CONFLICT(owner) DO UPDATE SET revision=excluded.revision,payload=excluded.payload
    WHERE dayline_study_planning.revision=? RETURNING revision`).bind(owner,revision+1,payload,revision,owner,revision,revision).first();
  if(!row)fail('다른 화면에서 학습 기록이 변경됐어요.',409);
  return {state,revision:row.revision,now};
}

export function quickText(input,today,subjects){
  return parseQuickPlan(input,today,{subjects}).items;
}
export async function studyDraft(env,owner,body,fetchImpl=fetch,stamp=Date.now()){
  const image=body?.image?attachment(body.image):null;
  if(image&&(body.mode!=='ai'||body.reviewed!==true))fail('이미지를 전송하기 전에 확인해 주세요.');
  const input=text(body?.input??'',3000);
  if(!input&&!image)fail('계획을 입력해 주세요.');
  const {state}=await read(env,owner);
  const now=new Date(stamp), zone=timeZone(body.timeZone??state.timeZone), today=dayAt(stamp,zone);
  const selected=body.date?date(body.date):today;
  const parsedInput=parseQuickPlan(input,today,state,selected);
  const localResult={items:parsedInput.items,windows:parsedInput.windows,timeZone:zone,source:'local'};
  const knownText=!image&&body.mode!=='advice'&&parsedInput.items.some(p=>p.kind==='study')&&parsedInput.unhandled===0&&
    parsedInput.items.every(p=>p.kind==='break'||p.subjectName)&&
    !/장기\s*목표|완강|완독|옮겨|변경|수정|반복|매일|매주|마감/u.test(input);
  if(body.mode==='local')return localResult;
  if(!cloudflareAIAvailable(env)){
    if(knownText)return localResult;
    fail('MARTIN에 연결할 수 없어요. 텍스트 빠른 등록을 이용해 주세요.',503);
  }
  const {transport,context}=meteredFetch(env,owner,'study-planning',now,fetchImpl,body.request,{personalize:false});
  const subjects=state.subjects.filter(s=>!s.archived).slice(0,60).map(({id,name})=>({id,name}));
  const goals=state.goals.slice(0,40).map(({id,title,total,done,unit,due})=>({id,title,total,done,unit,due}));
  const advice=body.mode==='advice';
  const plans=state.plans.filter(p=>p.date>=today&&p.status!=='archived').slice(0,20)
    .map(({id,title,date,minutes,done,amount,status,fixed,subject})=>({id,title,date,minutes,done,amount,status,fixed,subject}));
  const contextText=JSON.stringify({today,selected,timeZone:zone,input,subjects,goals,plans,...(advice?{settings:state.settings,
    exams:state.exams.slice(0,20),recent:state.sessions.slice(-12).map(({title,ended,ms})=>({title,ended,minutes:Math.round(ms/60000)}))}:{})});
  const content=image?[{type:'text',text:'제공된 이미지에서 학습 계획 또는 목차만 읽고 실제 보이는 항목만 사용하세요. '+contextText},{type:'image_url',image_url:{url:image}}]:contextText;
  let success=false;
  try{
    const output=await workersCompletion([
      {role:'system',content:advice?
        'DAYLINE Study 학습 조언을 한국어로 간결하게 답하세요. 입력에 제공된 학습 정보만 사용하세요. 등록하거나 수정했다고 주장하지 마세요. 학습 요청만 처리하세요.':
        '학습 문장을 계획으로 나누세요. JSON 객체 {"items":[{"title":"제목","date":"YYYY-MM-DD","subject":null,"subjectName":"과목 이름","goal":null,"amount":0,"unit":"개","minutes":45,"estimated":true,"repeat":1,"interval":1}]}만 출력하세요. subject와 goal은 제공 ID 또는 null. subjectName에 새 과목 이름을 적으세요. 날짜는 상대 날짜를 today 기준으로 계산하고, 날짜 언급 없으면 selected. 식사, 학습 가능 시간, 우선순위 지시는 일반 학습 항목에서 제외하세요. 시간을 단위 개수에서 임의 확정하지 마세요. 사용자가 직접 말한 시간만 estimated=false. 임의의 마감일이나 고정 시각을 생성하지 마세요. 최대 20개. 기존 계획의 이동 또는 수정을 직접 요청한 경우에만 기존 항목의 id를 넣으세요. 고정 계획은 변경하지 마세요. 장기 목표를 등록하는 명확한 요청이고 전체량과 원본 시간과 목표일을 모두 추출할 수 있으면 대신 {"goal":{"title":"목표","total":1,"unit":"강","sourceMinutes":60,"due":"YYYY-MM-DD","daily":300,"subject":null}}로 답하세요. 없는 값은 임의로 확정하지 마세요.'},
      {role:'user',content}
    ],env,transport,advice?550:1700,undefined,{disableThinking:true,vision:Boolean(image)});
    if(advice){success=true;return {reply:text(output,4000),source:'martin'};}
    const parsed=JSON.parse(output.replace(/^\s*```(?:json)?\s*|\s*```\s*$/giu,''));
    if(knownText&&Array.isArray(parsed?.items)&&parsed.items.length){
      success=true;
      return {...localResult,source:'martin'};
    }
    if(parsed.goal){
      const scratch=structuredClone(state);
      applyPlanning(scratch,{...parsed.goal,op:'goal',id:null},+now);
      success=true;
      return {goal:scratch.goals.at(-1),source:'martin'};
    }
    if(!Array.isArray(parsed.items)||!parsed.items.length||parsed.items.length>20)fail();
    const rows=parsed.items.filter(row=>image||row?.id||typeof row?.title!=='string'||!/^(?:아침|점심|저녁|휴식)(?:은|는| 시간|$)|가장 많은 시간을 배정/u.test(row.title));
    const items=rows.map((row,index)=>{
      if(!row||typeof row!=='object')fail();
      const old=row.id?entry(state.plans,row.id):null;
      if(old?.fixed||old?.status==='done')fail('고정 또는 완료한 계획은 바꾸지 않아요.');
      const localTasks=parsedInput.items.filter(p=>p.kind==='study');
      const inferred=parseQuickPlan(String(row.title??''),today,state,selected).items.find(p=>p.kind==='study');
      const local=localTasks.find(p=>p.title===row.title)??(localTasks.length===rows.length?localTasks[index]:null);
      const label=row.subjectName==null?null:text(row.subjectName,80);
      const name=local?.subjectName??inferred?.subjectName??label;
      const linked=local?.subject||findSubject(state.subjects,name)?.id||row.subject;
      const when=local?.date??dateFromText(row.title,today)??(parsedInput.hasDate&&localTasks.length===1?localTasks[0].date:row.date);
      const change={title:row.title,date:when,subject:linked,goal:row.goal,amount:local?.amount||row.amount,unit:local?.amount?local.unit:row.unit,
        minutes:local?.minutes??inferred?.minutes??45,priority:local?.priority,start:local?.start,fixed:local?.fixed};
      const data=Object.fromEntries(Object.entries(change).filter(([,value])=>value!=null));
      const p=plan(state,{...old,...data,estimated:local?.estimated??true},selected);
      const {id,status,done,...fields}=p;
      if(old)fields.id=id;
      return {...fields,subjectName:name??undefined,timeSource:local?.timeSource??inferred?.timeSource??'default',repeat:int(row.repeat??1,1,28),interval:row.interval===7?7:1};
    });
    success=true;
    return {items:[...items,...parsedInput.items.filter(p=>p.kind==='break')],windows:parsedInput.windows,timeZone:zone,source:'martin'};
  }catch(cause){
    if(context.blocked)throw context.blocked;
    if(knownText)return localResult;
    throw error('MARTIN의 결과를 확인할 수 없어요. 다시 요청하거나 빠른 등록을 이용해 주세요.',503);
  }finally{await context.settle(success);}
}
