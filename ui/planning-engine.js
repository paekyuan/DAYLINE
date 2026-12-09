export const units=['분','강','문제','페이지','단어','지문','챕터','개'];
const formatters=new Map();
function localParts(ms,zone){
  if(!formatters.has(zone))formatters.set(zone,new Intl.DateTimeFormat('sv-SE',{
    timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  }));
  return Object.fromEntries(formatters.get(zone).formatToParts(ms).map(({type,value})=>[type,value]));
}
const seoul=zone=>!zone||zone==='Asia/Seoul';
export function dayAt(ms=Date.now(),zone){
  if(seoul(zone))return new Date(ms+32400000).toISOString().slice(0,10);
  const {year,month,day}=localParts(ms,zone);
  return [year,month,day].join('-');
}
export function minuteAt(ms=Date.now(),zone){
  if(seoul(zone))return Math.floor(((ms+32400000)%86400000+86400000)%86400000/60000);
  const {hour,minute}=localParts(ms,zone);
  return Number(hour)*60+Number(minute);
}
export const shiftDay=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
export const settingsOn=(state,day)=>({...state.settings,...state.windows?.[day]});
export const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
export const studyDefaults=()=>({plans:[],subjects:[],goals:[],exams:[],sessions:[],active:null,excluded:[],requests:[],undo:null,
  settings:{start:540,end:1320,max:300,break:10,weekday:[300,300,300,300,300,300,300],skip:[],auto:true}});
export const elapsed=(s,now)=>s.ms+(s.running==null?0:Math.max(0,now-s.running));
export const remaining=p=>Math.max(0,p.amount-p.done);
const open=p=>!['done','archived','deferred'].includes(p.status);
const leftMinutes=p=>p.amount?Math.max(1,Math.ceil(p.minutes*remaining(p)/p.amount)):p.minutes;
const order=(a,b)=>(a.due||'9999').localeCompare(b.due||'9999')||b.priority-a.priority||a.date.localeCompare(b.date)||a.title.localeCompare(b.title,'ko');

export function flow(state,day,now=Date.now(),ignore=[],preserve=[]){
  const s=settingsOn(state,day), zone=state.timeZone, today=dayAt(now,zone), candidates=state.plans.filter(p=>p.date===day&&p.status!=='archived'&&!ignore.includes(p.id));
  const reserved=p=>p.fixed||p.start!==null&&open(p)&&preserve.includes(p.id);
  const fixed=candidates.filter(reserved).map(p=>({start:p.start,end:p.start+p.minutes,p}));
  const used=state.sessions.reduce((total,session)=>total+minutesOn(session,day,zone),0)/60000;
  const active=state.active&&state.plans.find(p=>p.id===state.active.plan);
  const activeEnd=active&&day===today&&state.active.running!==null?minuteAt(now,zone)+Math.max(0,leftMinutes(active)-Math.floor(elapsed(state.active,now)/60000))+s.break:0;
  let budget=Math.max(0,Math.min(s.max,s.weekday[new Date(day).getUTCDay()])-Math.ceil(used)-
    fixed.filter(x=>x.p.kind!=='break'&&open(x.p)).reduce((sum,x)=>sum+x.p.minutes,0));
  const floor=day===today?Math.max(s.start,minuteAt(now,zone),activeEnd):s.start;
  const slots=[...fixed].sort((a,b)=>a.start-b.start), pending=[];
  if(day>=today&&!s.skip.includes(day))for(const p of candidates.filter(p=>!reserved(p)&&open(p)&&active?.id!==p.id).sort(order)){
    const length=leftMinutes(p);
    let start=Math.max(floor,p.start??0);
    if(s.auto||p.start==null){
      for(const slot of slots){
        if(start+length+s.break<=slot.start)break;
        if(start<slot.end+s.break)start=slot.end+s.break;
      }
    }
    if(start+length>s.end||length>budget||slots.some(x=>start<x.end&&start+length>x.start)){pending.push(p);continue;}
    budget-=length;
    slots.push({start,end:start+length,p});
    slots.sort((a,b)=>a.start-b.start);
  }
  else pending.push(...candidates.filter(p=>!reserved(p)&&open(p)));
  return {slots,pending,budget};
}

export function nowPlan(state,now=Date.now(),skip=[]){
  const zone=state.timeZone, today=dayAt(now,zone);
  const {slots}=flow(state,today,now);
  const m=minuteAt(now,zone);
  if(slots.some(x=>x.p.fixed&&x.p.kind==='break'&&x.start<=m&&m<x.end))return null;
  const score=p=>{
    const subject=state.subjects.find(s=>s.id===p.subject);
    const exam=state.exams.filter(e=>!e.archived&&p.subject&&e.subject===p.subject&&e.date>=today).map(e=>e.date).sort()[0];
    const due=[p.due,exam].filter(Boolean).sort()[0];
    return (subject?.weight??1)+p.priority*5+(due?Math.max(0,14-(Date.parse(due)-Date.parse(today))/86400000):0);
  };
  const nextFixed=slots.find(x=>x.p.fixed&&x.start>m);
  return slots.filter(x=>(state.settings.auto||x.p.start!==null)&&open(x.p)&&x.p.kind!=='break'&&!state.excluded.includes(x.p.id)&&!skip.includes(x.p.id)&&
    (x.p.fixed?x.start<=m&&m<x.end:!nextFixed||x.start<nextFixed.start)).map(x=>x.p).sort((a,b)=>score(b)-score(a)||order(a,b))[0]??null;
}
export function scheduledPlan(state,date,now=Date.now()){
  return flow(state,date,now).slots.find(({p})=>(state.settings.auto||p.start!==null)&&p.kind==='study'&&open(p)&&!state.excluded.includes(p.id))??null;
}
export function capacity(state,date,now){
  const {slots,budget}=flow(state,date,now), s=settingsOn(state,date), zone=state.timeZone;
  if(s.skip.includes(date))return 0;
  let cursor=date===dayAt(now,zone)?Math.max(s.start,minuteAt(now,zone)):s.start, max=0;
  for(const slot of slots){
    max=Math.max(max,slot.start-s.break-cursor);
    cursor=Math.max(cursor,slot.end+s.break);
  }
  return Math.max(0,Math.min(budget,Math.max(max,s.end-cursor)));
}
export function recovery(state,now=Date.now(),from){
  const today=dayAt(now,state.timeZone), sandbox=structuredClone(state);
  const candidates=from&&from>=today?flow(state,from,now).pending:state.plans.filter(p=>p.date<today);
  const overdue=candidates.filter(p=>open(p)&&!p.fixed&&p.id!==state.active?.plan).sort(order);
  const moves=[], unresolved=[];
  for(const p of overdue){
    const candidates=Array.from({length:14},(_,i)=>shiftDay(from&&from>=today?shiftDay(from,1):today,i)).filter(d=>(!p.due||d<=p.due)&&capacity(sandbox,d,now)>=leftMinutes(p));
    candidates.sort((a,b)=>moves.filter(x=>x.date===a).length-moves.filter(x=>x.date===b).length||a.localeCompare(b));
    if(!candidates.length){unresolved.push(p);continue;}
    const date=candidates[0];
    moves.push({id:p.id,date,from:p.date});
    Object.assign(sandbox.plans.find(x=>x.id===p.id),{date,start:null});
  }
  return {moves,unresolved};
}
export const goalMinutes=g=>Math.ceil(g.sourceMinutes/g.speed*(1+g.review/100));
export function pace(state,g,now=Date.now()){
  const today=dayAt(now,state.timeZone), minutes=goalMinutes(g);
  const completed=Math.min(g.total,g.done);
  const linked=state.plans.filter(p=>p.goal===g.id&&open(p));
  const observed=state.sessions.filter(s=>s.goal===g.id).reduce((n,s)=>n+s.ms/60000,0);
  const measured=completed>g.baseline&&observed>0?observed/(completed-g.baseline):minutes/g.total;
  let amount=Math.max(0,g.total-completed-linked.reduce((n,p)=>n+remaining(p),0));
  const days=[];
  for(let i=0;i<180&&amount>0;i++){
    const date=shiftDay(today,i);
    if(date>g.due)break;
    if(linked.some(p=>p.date===date))continue;
    const available=Math.min(g.daily,capacity(state,date,now));
    const quantity=Math.min(amount,Math.floor(available/measured));
    if(quantity<1)continue;
    days.push({date,amount:quantity,minutes:Math.min(available,Math.ceil(quantity*measured))});
    amount-=quantity;
  }
  const last=[...days.map(d=>d.date),...linked.map(p=>p.date)].sort().at(-1)??(completed>=g.total?today:null);
  return {days,unallocated:amount,shortMinutes:Math.ceil(amount*measured),end:amount?null:last,minutes,neededPerDay:Math.ceil((g.total-completed)/Math.max(1,Math.floor((Date.parse(g.due)-Date.parse(today))/86400000)+1))};
}
const midnightCache=new Map();
function midnight(day,zone){
  if(seoul(zone))return Date.parse(day+'T00:00:00+09:00');
  const key=zone+'/'+day;
  if(midnightCache.has(key))return midnightCache.get(key);
  let lo=Date.parse(day)-86400000, hi=lo+172800000;
  while(hi-lo>60000){
    const mid=Math.floor((lo+hi)/120000)*60000;
    if(dayAt(mid,zone)<day)lo=mid;
    else hi=mid;
  }
  if(midnightCache.size>=2048)midnightCache.clear();
  midnightCache.set(key,hi);
  return hi;
}
export function minutesOn(session,day,zone){
  const start=midnight(day,zone), end=midnight(shiftDay(day,1),zone);
  return session.segments.reduce((sum,[a,b])=>sum+Math.max(0,Math.min(b,end)-Math.max(a,start)),0);
}
export function stats(state,day){
  let today=0,week=0,month=0,subjects={};
  const days=new Set();
  for(const s of state.sessions){
    const ms=minutesOn(s,day,state.timeZone);
    today+=ms;
    if(ms>0)subjects[s.subject??'none']=(subjects[s.subject??'none']??0)+ms;
    for(let i=0;i<31;i++){
      const date=shiftDay(day,-i);
      const value=minutesOn(s,date,state.timeZone);
      if(value>0)days.add(date);
      if(i<7)week+=value;
      if(date.slice(0,7)===day.slice(0,7))month+=value;
    }
  }
  let streak=0;
  for(let i=days.has(day)?0:1;days.has(shiftDay(day,-i));i++)streak++;
  const todayPlans=state.plans.filter(p=>p.date===day&&p.kind==='study'&&p.status!=='archived');
  const done=todayPlans.filter(p=>p.status==='done').length;
  return {today,week,month,subjects,streak,done,total:todayPlans.length,planned:todayPlans.reduce((n,p)=>n+p.minutes,0)};
}
