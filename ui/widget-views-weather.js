import {registry,summaryKinds,cities} from './widget-registry-grid.js?v=widget-refinement';
import {kakaoLink} from './martin-maps.js?v=visit-1';

export function node(tag,text,cls){
 const n=document.createElement(tag);
 if(text!==undefined&&text!==null)n.textContent=text;
 if(cls)n.className=cls;
 return n;
}
export function button(text,fn,cls='widget-button'){
 const b=node('button',text,cls);b.type='button';b.onclick=fn;return b;
}
const block=(...items)=>{const d=node('div',null,'widget-content');d.append(...items.filter(Boolean));return d;};
const p=(text,cls)=>node('p',text,cls);
const metric=(n,label)=>block(node('strong',n,'widget-number'),p(label,'widget-muted'));
const listing=(rows,render)=>{const n=node('div',null,'widget-rows');n.append(...rows.map(render));return n;};
const hint=text=>p(text,'widget-muted');
const row=(title,subtitle,click)=>{const b=click?button('',click,'widget-row'):node('div',null,'widget-row');b.append(node('strong',title),subtitle?node('small',subtitle):'');return b;};
const browse=(title,href)=>{const a=node('a',title,'widget-button');a.href=href;a.target='_blank';a.rel='noopener noreferrer';return a;};
const clock=(date,zone='Asia/Seoul')=>new Intl.DateTimeFormat('ko-KR',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date);
const day=value=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));
const stamp=value=>value?.length===10?value:value?day(value):'';
const delta=(date,count)=>new Date(Date.parse(date+'T00:00Z')+count*86400000).toISOString().slice(0,10);
const weekStart=date=>delta(date,-((new Date(date+'T00:00Z').getUTCDay()+6)%7));
const monthStart=(date,offset)=>new Date(Date.UTC(Number(date.slice(0,4)),Number(date.slice(5,7))-1+offset,1)).toISOString().slice(0,10);
const pretty=date=>date?date.slice(5,7)+'월 '+date.slice(8,10)+'일':'기한 없음';
const within=(date,lo,hi)=>date&&date>=lo&&date<=hi;
const sort=(list,key,desc=false)=>[...list].sort((a,b)=>String(a[key]||'').localeCompare(String(b[key]||''))*(desc?-1:1));
const pct=(done,total)=>total?Math.round(done*100/total):0;
const isPoint=x=>Number.isFinite(x?.x)&&Number.isFinite(x?.y);
const localInstant=(date,hhmm)=>Date.parse(date+'T'+hhmm+':00+09:00');
const status={scheduled:'예정',done:'완료',cancelled:'취소',draft:'검토 대기',approved:'승인 완료'};
const quotes=['오늘의 중요한 일을 하나 골라보세요.','작게 시작하면 다음 단계가 보여요.','생각을 적으면 하루가 선명해져요.','약속을 기억하는 것도 일의 일부예요.','잘한 일을 하나 돌아보세요.','여백도 계획의 일부예요.','지금 할 수 있는 일부터 시작해요.'];
export function weatherCondition(symbol){
 const code=String(symbol||'').toLowerCase();
 const night=code.endsWith('_night');
 if(code.includes('thunder'))return {graphic:'thunder',label:'뇌우',night};
 if(code.includes('sleet'))return {graphic:'sleet',label:'진눈깨비',night};
 if(code.includes('snow'))return {graphic:'snow',label:'눈',night};
 if(code.includes('rain'))return {graphic:'rain',label:'비',night};
 if(code.startsWith('partlycloudy'))return {graphic:'partly',label:'구름 조금',night};
 if(code.startsWith('cloudy'))return {graphic:'cloud',label:'흐림',night};
 if(code.startsWith('fog'))return {graphic:'fog',label:'안개',night};
 if(code.startsWith('fair'))return {graphic:'partly',label:'대체로 맑음',night};
 if(code.startsWith('clearsky'))return {graphic:'clear',label:'맑음',night};
 return {graphic:null,label:'날씨 상태 정보 없음',night};
}
function weatherHero(first){
 const {graphic,label,night}=weatherCondition(first.symbol);
 const hero=node('div',null,'widget-weather-hero');
 const readings=node('div',null,'widget-weather-readings');
 readings.append(node('strong',Math.round(first.temp)+'°','widget-number'),hint(label));
 hero.append(readings);
 if(graphic){
   const art=node('span',null,'widget-weather-art');
   art.dataset.condition=graphic;
   if(night)art.dataset.night='';
   art.setAttribute('aria-hidden','true');
   art.append(node('span',null,'widget-weather-sky'),node('span',null,'widget-weather-cloud'),node('span',null,'widget-weather-detail'));
   hero.append(art);
 }
 return hero;
}
const clockFormats=new Map();
export function updateClock(dial,now){
 const zone=dial.dataset.zone;
 if(!clockFormats.has(zone))clockFormats.set(zone,new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}));
 const time=clockFormats.get(zone).format(now);
 const [h,m,s]=time.split(':').map(Number);
 for(const [key,angle] of Object.entries({hour:(h%12+m/60)*30,minute:(m+s/60)*6,second:s*6}))dial.style.setProperty('--'+key,angle+'deg');
 dial.setAttribute('aria-label',time);
}
function analogClock(zone,now){
 const face=node('div',null,'widget-clock-dial');
 face.dataset.zone=zone;face.setAttribute('role','img');
 for(const hand of ['hour','minute','second'])face.append(node('i',null,'widget-clock-'+hand));
 const tile=node('div',null,'widget-clock-city');
 updateClock(face,now);
 tile.append(face,node('span',cities[zone]||zone.replaceAll('_',' ')));
 return tile;
}
export function freeWindows(events,date,now,start='09:00',end='18:00'){
 const from=Math.max(+now,localInstant(date,start)),to=localInstant(date,end);
 let cursor=from;
 const slots=[];
 for(const e of sort(events,'start_at')){
   const a=Date.parse(e.start_at),b=Date.parse(e.end_at);
   if(e.status==='cancelled'||b<=cursor||a>=to||b<=a)continue;
   if(a>cursor)slots.push([cursor,Math.min(a,to)]);
   cursor=Math.max(cursor,b);
 }
 if(cursor<to)slots.push([cursor,to]);
 return slots;
}
function gauge(value,caption){
 const n=node('div',null,'widget-gauge');n.style.setProperty('--progress',value+'%');
 n.setAttribute('role','img');n.setAttribute('aria-label',value+'%');
 n.append(node('strong',value+'%'));return block(n,hint(caption));
}
function bars(values,labels){
 const chart=node('div',null,'widget-bars');const max=Math.max(...values,1);
 values.forEach((value,i)=>{
   const item=node('div',null,'widget-bar');const fill=node('i');fill.style.height=(value/max*46)+'px';
   item.append(node('small',value),fill,node('small',labels[i]));chart.append(item);
 });
 return chart;
}
function queryBox(placeholder,run,initial=''){
 const form=node('form',null,'widget-query');
 const input=node('input');input.type='search';input.placeholder=placeholder;input.setAttribute('aria-label',placeholder);input.value=initial;input.required=true;input.maxLength=400;
 const go=node('button','실행','widget-button');form.append(input,go);
 form.onsubmit=event=>{event.preventDefault();if(input.value.trim())void run(input.value.trim(),go);};return form;
}
const localClockFormat=new Intl.DateTimeFormat('ko-KR',{hour:'numeric',minute:'2-digit'});
export function updateLocalClock(node,now){
 node.dateTime=now.toISOString();
 node.textContent=localClockFormat.format(now);
}

export function renderWidget(kind,size,c){
 const {state,now,value:v={},act,external:ext={},preview}=c;
 if(kind==='clock'){
   const value=node('time',null,'widget-metric-value widget-local-clock');
   updateLocalClock(value,now);
   return block(value);
 }
 const tier=registry[kind].presentation[size],small=tier==='S',large=tier==='L',today=day(now),week=weekStart(today),month=monthStart(today,0),priorMonth=monthStart(today,-1),endWeek=delta(week,6);
 const {customers,events,tasks,consultations,message_drafts}=state;
 const limit=registry[kind].heights[size]===1||small?1:large?12:4, customer=id=>customers.find(c=>c.id===id);
 const compact=rows=>rows.slice(0,limit);
 const records=(kind,list,title,sub)=>listing(compact(list),r=>row(title(r),sub(r),()=>act.record(kind,r.id)));
 const empty=label=>hint(label||'표시할 기록이 없어요.');
 const nav=(title,tab)=>button(title,()=>act.go(tab));
 const setup=(text='설정 열기')=>button(text,()=>act.setup(kind));
 const sortedEvents=sort(events.filter(e=>e.status!=='cancelled'),'start_at');
 const daily=sortedEvents.filter(e=>stamp(e.start_at)<=today&&stamp(+new Date(e.end_at)-1)>=today);
 const coming=sortedEvents.filter(e=>e.status==='scheduled'&&Date.parse(e.end_at)>+now);
 const openTasks=sort(tasks.filter(t=>t.status!=='done'),'due_at').sort((a,b)=>Number(!a.due_at)-Number(!b.due_at));
 const visits=sort(events.filter(e=>e.visit&&stamp(e.start_at)===today),'start_at');
 const activeVisits=visits.filter(e=>e.status!=='cancelled');

 const visitName=e=>e.visit.title||e.visit.address||e.title;
 const visitRows=list=>records('events',list,visitName,e=>clock(new Date(e.start_at))+' · '+status[e.status]);
 if(size===1&&summaryKinds[kind]){
   const permitted=id=>!id||customer(id)?.contact_permission;
   const counts={customers:customers.length,'today-events':daily.length,
     tasks:openTasks.filter(t=>permitted(t.customer_id)).length,
     messages:message_drafts.filter(d=>d.status==='draft'&&permitted(d.customer_id)).length,
     contact:customers.filter(c=>c.contact_permission&&c.next_contact_at&&c.next_contact_at<=today).length};
   return node('strong',counts[kind]+(['customers','contact'].includes(kind)?'명':'건'),'widget-number');
 }
 const taskRows=list=>listing(compact(list),t=>{
   const n=node('div',null,'widget-task'),check=node('input');
   check.type='checkbox';check.className='widget-check';check.setAttribute('aria-label',t.title+' 완료');
   check.onchange=async()=>{check.disabled=true;try{await act.complete(t);}finally{check.checked=false;check.disabled=false;}};
   n.append(check,row(t.title,[pretty(t.due_at),({high:'높음',medium:'보통',low:'낮음'})[t.priority],customer(t.customer_id)?.name].filter(Boolean).join(' · '),()=>act.record('tasks',t.id)));
   return n;
 });
 const eventsList=list=>listing(compact(list),e=>{
   const line=button('',()=>act.record('events',e.id),'widget-event');
   const start=clock(new Date(e.start_at)),end=clock(new Date(e.end_at));
   line.append(node('time',e.time_unspecified?'시간 미정':e.all_day?'종일':e.start_only?start:start+'–'+end),
     row(e.title,[stamp(e.start_at)!==today?pretty(stamp(e.start_at)):'',customer(e.customer_id)?.name,e.visit?.address].filter(Boolean).join(' · ')),
     node('span',status[e.status]||'','widget-event-status'));
   return line;
 });
 const customerRows=list=>records('customers',list,x=>x.name,x=>x.next_contact_at?pretty(x.next_contact_at):'');
 const linked=customers.flatMap(c=>(c.contracts??[]).map(x=>({...x,customer:c})));
 const nextRecord=(r,visit=false)=>{
   if(!r)return empty('예정된 '+(visit?'방문':'일정')+'이 없어요.');
   const minutes=Math.max(0,Math.ceil((Date.parse(r.start_at)-+now)/60000));
   const time=clock(new Date(r.start_at));
   const remaining=minutes===0?'진행 중':minutes<60?minutes+'분 남음':Math.floor(minutes/60)+'시간 '+minutes%60+'분 남음';
   if(visit&&small){
     const title=visitName(r);
     const detail=button(title,()=>act.record('events',r.id),'widget-next-detail');
     detail.title=title;
     const compactVisit=node('div',null,'widget-next-compact');
     const timing=node('div',null,'widget-visit-time');
     timing.append(node('strong',time,'widget-number'),node('span',remaining,'widget-muted'));
     compactVisit.append(timing,detail);
     return compactVisit;
   }
   return block(metric(time,remaining),row(visit?visitName(r):r.title,!small?(r.visit?.address||r.notes):null,()=>act.record('events',r.id)),
    (!small&&visit||large)?hint([r.visit?.purpose,customer(r.customer_id)?.name,r.organized?.body].filter(Boolean).join(' · ')):null,
    (large||visit&&!small)&&isPoint(r.visit)?browse('길찾기',kakaoLink({...r.visit,title:visitName(r)},'to')):null);
 };
 switch(kind){
  case 'next-event':return nextRecord(coming[0]);
  case 'today-events':return block(daily.length?eventsList(daily):empty('오늘 등록된 일정이 없어요.'),large?button('일정 추가',()=>act.add('events')):null);
  case 'week-events':{
   const list=Array.from({length:7},(_,i)=>sortedEvents.filter(e=>stamp(e.start_at)===delta(week,i)));
   return block(bars(list.map(r=>r.length),[...'월화수목금토일']),large?eventsList(list.flat()):nav('주간 일정 열기','events'));
  }
  case 'month':{
   const grid=node('div',null,'widget-calendar'),selected=v.selected||today;
   const first=monthStart(selected,0),offset=new Date(first+'T00:00Z').getUTCDay(),end=monthStart(first,1);
   grid.append(...[...'일월화수목금토'].map(x=>node('span',x)));
   for(let i=0;i<offset;i++)grid.append(node('span'));
   for(let d=first;d<end;d=delta(d,1)){
     const has=sortedEvents.some(e=>stamp(e.start_at)===d);
     const date=d;
     const b=button(String(Number(d.slice(8))),()=>act.calendar(date,large),'widget-day'+(d===selected?' selected':'')+(has?' marked':''));
     b.setAttribute('aria-label',date+(has?' 일정 있음':''));grid.append(b);
   }
   const panel=node('div',null,'widget-month-layout'+(large?' widget-month-split':''));
   const calendar=node('div',null,'widget-month-calendar'),monthBar=node('div',null,'widget-month-bar');
   const previous=button('‹',()=>act.calendar(monthStart(first,-1),true)),next=button('›',()=>act.calendar(monthStart(first,1),true));
   previous.setAttribute('aria-label','이전 달');next.setAttribute('aria-label','다음 달');
   monthBar.append(previous,node('strong',Number(first.slice(5,7))+'월'),next);
   calendar.append(monthBar,grid);panel.append(calendar);
   if(large){
     const detail=node('section',null,'widget-month-events');
     const list=sortedEvents.filter(e=>stamp(e.start_at)<=selected&&stamp(+new Date(e.end_at)-1)>=selected);
     detail.append(node('strong',pretty(selected)),list.length?eventsList(list):empty('선택한 날의 일정이 없어요.'));
     panel.append(detail);
   }
   return panel;
  }
  case 'countdown':{
   if(!v.date)return block(empty('목표 날짜를 설정해 주세요.'),setup());
   const n=Math.round((Date.parse(v.date)-Date.parse(today))/86400000);
   return block(metric(n===0?'D-Day':'D'+(n>0?'−':'+')+Math.abs(n),v.title||'목표'),small?null:hint(pretty(v.date)+(v.start&&v.date>v.start?' · '+Math.min(100,Math.max(0,Math.round((Date.parse(today)-Date.parse(v.start))*100/(Date.parse(v.date)-Date.parse(v.start)))))+'% 경과':'')),setup('목표 편집'));
  }
  case 'free-time':{
   const slots=freeWindows(daily,today,now,v.start,v.end);
   const mins=Math.floor(slots.reduce((n,[a,b])=>n+b-a,0)/60000);
   return block(metric(Math.floor(mins/60)+'시간 '+mins%60+'분','오늘 남은 빈 시간'),small?null:listing(slots.slice(0,4),([a,b])=>row(clock(new Date(a))+'–'+clock(new Date(b)))),setup('업무시간'));
  }
  case 'world-clock':{
   const grid=node('div',null,'widget-clocks');
   for(const zone of (v.zones?.length?v.zones:['Asia/Seoul','Europe/London','America/New_York']).slice(0,[1,1,4,8][size]))grid.append(analogClock(zone,now));
   return grid;
  }
  case 'tasks':return block(openTasks.length?taskRows(openTasks):empty('대기 중인 업무가 없어요.'),nav('전체 업무','tasks'));
  case 'deadlines':{const list=openTasks.filter(t=>t.due_at&&t.due_at<=delta(today,7));return block(metric(list.length+'건','기한 초과·7일 내 마감'),taskRows(list));}
  case 'completion':{
   const period=v.period||30,start=delta(today,1-period);
   const eligible=tasks.filter(t=>[t.completed_at,t.created_at,t.due_at].some(d=>within(stamp(d),start,today)));
   const count=eligible.filter(t=>t.status==='done').length;
   return block(gauge(pct(count,eligible.length),'최근 '+period+'일 · 완료 '+count+' / '+eligible.length+'건'),large?hint('미완료 '+(eligible.length-count)+'건'):null,setup('집계 기간'));
  }
  case 'productivity':{
   const completed=tasks.filter(t=>t.status==='done'&&t.completed_at);
   const values=Array.from({length:7},(_,i)=>completed.filter(t=>day(t.completed_at)===delta(week,i)).length);
   const current=values.reduce((a,b)=>a+b,0),last=completed.filter(t=>within(day(t.completed_at),delta(week,-7),delta(week,-1))).length;
   return block(bars(values,[...'월화수목금토일']),hint('이번 주 '+current+'건 · 지난주 '+last+'건'),large?hint('이전 완료 시각이 없는 업무는 주간 집계에서 제외돼요.'):null);
  }
  case 'priority':{const list=openTasks.filter(t=>t.priority==='high');return list.length?taskRows(list):empty('높은 우선순위 업무가 없어요.');}
  case 'note':{
   const input=node('textarea');input.placeholder='메모를 적어 보세요';input.setAttribute('aria-label','빠른 메모');input.value=v.text||'';input.maxLength=6000;input.readOnly=preview;
   input.oninput=()=>act.memo(input.value);return input;
  }
  case 'create':{const grid=node('div',null,'widget-quick-create');grid.append(...[['일정','events'],['업무','tasks'],['고객','customers'],['상담','consultations']].map(([label,key])=>{
   const control=button(label+' 등록',()=>act.add(key));control.insertAdjacentHTML('afterbegin',act.icon(key));return control;
  }));return grid;}
  case 'goals':return block(v.title?gauge(v.progress??0,v.title):empty('목표를 설정해 주세요.'),setup(v.title?'진행률 수정':'목표 설정'));
  case 'habits':{
    const days=new Set(v.days||[]);const completed=days.has(today);
    return block(v.title?node('strong',v.title):empty('습관을 설정해 주세요.'),v.title?button(completed?'오늘 완료 취소':'오늘 완료',()=>act.personal(kind,{...v,days:completed?[...days].filter(d=>d!==today):[...days,today].sort().slice(-366)})):null,
     !small?hint('이번 주 '+[...days].filter(d=>within(d,week,endWeek)).length+'일 · 이번 달 '+[...days].filter(d=>d>=month&&d<=today).length+'일'):null,
     large?bars(Array.from({length:7},(_,i)=>Number(days.has(delta(week,i)))),[...'월화수목금토일']):null);
  }
  case 'activity':{
   const types={customers,consultations,events,tasks}, labels={customers:'고객',consultations:'상담',events:'일정',tasks:'업무'};
   const recent=sort(Object.entries(types).flatMap(([type,rows])=>rows.filter(r=>r.updated_at||r.created_at).map(r=>({...r,type,when:r.updated_at||r.created_at}))), 'when',true);
   return recent.length?listing(compact(recent),r=>row(r.name||r.title||'상담 기록',labels[r.type]+' · '+pretty(stamp(r.when)),()=>act.record(r.type,r.id))):empty('변경 시각이 기록된 업무가 없어요.');
  }
  case 'customers':{
   const rows=sort(customers,'registered',true).slice(0,8);
   const table=node('table',null,'widget-customer-table'),head=node('thead'),body=node('tbody'),header=node('tr');
   for(const label of ['고객명','직업','보험 종류','다음 연락'])header.append(node('th',label));
   head.append(header);table.append(head,body);
   for(const person of rows){
     const tr=node('tr'),name=node('td');
     name.append(button(person.name,()=>act.record('customers',person.id),'widget-customer-name'));
     tr.append(name,node('td',person.occupation||'—'),node('td',(person.contracts||[]).map(c=>c.category).filter(Boolean).join(', ')||'—'),node('td',person.next_contact_at?pretty(person.next_contact_at):'—'));
     body.append(tr);
   }
   return block(rows.length?table:empty('등록 고객이 없어요.'),button('고객 등록',()=>act.add('customers')),nav('전체 고객','customers'));
  }
  case 'new-customers':{
   const current=customers.filter(c=>within(c.registered,month,today)),previous=customers.filter(c=>c.registered>=priorMonth&&c.registered<month);
   return block(metric(current.length+'명','이번 달 신규 고객'),hint('지난달 '+previous.length+'명'),small?null:customerRows(current));
  }
  case 'contact':{
   const list=sort(customers.filter(c=>c.contact_permission&&c.next_contact_at),'next_contact_at');
   return block(metric(list.filter(c=>c.next_contact_at<=today).length+'명','오늘까지 연락 예정'),customerRows(list),large?nav('고객 관리','customers'):null);
  }
  case 'birthdays':{
   const dates=Array.from({length:31},(_,i)=>delta(today,i));
   const list=dates.flatMap(date=>customers.filter(c=>c.birth?.slice(5)===date.slice(5)||(date.slice(5)==='02-28'&&delta(date,1).slice(5)==='03-01'&&c.birth?.slice(5)==='02-29')).map(c=>({c,date})));
   return block(metric(list.filter(r=>r.date===today).length+'명','오늘 생일'),listing(compact(list),({c,date})=>row(c.name,pretty(date),()=>act.record('customers',c.id))));
  }
  case 'consultations':{const list=sort(consultations,'date',true);return list.length?records('consultations',list,r=>customer(r.customer_id)?.name||r.title||'상담',r=>pretty(r.date)+' · '+r.summary):empty();}
  case 'renewals':{
   const list=sort(linked.flatMap(r=>{const date=r.expires||r.renewal;return date>=today?[{...r,date}]:[];}),'date');
   return block(metric(list.filter(r=>r.date<=delta(today,30)).length+'건','30일 내 갱신'),listing(compact(list),r=>row(r.product||r.insurer||r.customer.name,pretty(r.date)+' · '+r.customer.name,()=>act.record('customers',r.customer.id))));
  }
  case 'growth':{
   const months=Array.from({length:large?6:3},(_,i)=>monthStart(today,i-(large?5:2)));
   return block(bars(months.map(m=>customers.filter(c=>c.registered?.startsWith(m.slice(0,7))).length),months.map(m=>Number(m.slice(5,7))+'월')),hint('신규 등록일 기준'));
  }
  case 'favorites':{const list=customers.filter(c=>c.favorite);return list.length?block(metric(list.length+'명','즐겨찾는 고객'),customerRows(list)):block(empty('즐겨찾기에 추가한 고객이 없어요.'),nav('고객 관리','customers'));}
  case 'contracts':{
   const counts={};for(const r of linked){const k=r.status||'상태 미입력';counts[k]=(counts[k]||0)+1;}
   return block(metric(linked.length+'건','등록 계약'),listing(Object.entries(counts).slice(0,limit),([label,n])=>row(label,n+'건')),large?listing(compact(linked),r=>row(r.product||r.insurer||r.customer.name,r.status||'상태 미입력',()=>act.record('customers',r.customer.id))):null);
  }
  case 'performance':{
   const actual=linked.filter(r=>within(r.signed,month,today)).length;
   return block(v.target?gauge(Math.min(100,pct(actual,v.target)),actual+' / '+v.target+'건 · 서명일 기준'):metric(actual+'건','이번 달 서명 계약'),setup('월 목표 설정'));
  }
  case 'places':return block(small?button('장소 검색',()=>act.go('visits')):queryBox('장소 또는 주소',(q,b)=>act.places(q,b)),!small?block(...['카페','주차장','식당'].map(t=>button(t,()=>act.ask('근처 '+t+' 찾아줘.')))):null,ext.places?listing(ext.places.slice(0,large?6:3),r=>row(r.title,r.address,()=>act.place(r))):null,large&&ext.places?.length?act.map(ext.places):null);
  case 'visit-rate':{const completed=activeVisits.filter(r=>r.status==='done').length;return block(gauge(pct(completed,activeVisits.length),'완료 '+completed+' · 남은 '+(activeVisits.length-completed)),large?visitRows(visits):null);}
  case 'visit-map':case 'visit-route':{
   const isRoute=kind==='visit-route', list=isRoute?activeVisits:visits, points=list.flatMap((r,i)=>isPoint(r.visit)?[{...r.visit,title:visitName(r),status:r.status,number:i+1,event:r.id}]:[]);
   const plan=ext.route;
   return block(isRoute?visitRows(list):null,points.length&&(!isRoute||large)?act.map(points,plan):null,!points.length?empty('오늘 지도에 표시할 방문 장소가 없어요.'):null,
     isRoute&&list.length>1?button('자동차 경로 조회',()=>act.route()):null,
     isRoute&&plan?listing(plan.segments,s=>{const a=list.find(r=>r.id===s.from),b=list.find(r=>r.id===s.to);return row((a?visitName(a):'')+' → '+(b?visitName(b):''),Number.isFinite(s.distance)?(s.distance/1000).toFixed(1)+' km · '+Math.ceil(s.seconds/60)+'분':'경로 미확인');}):null,
     nav('방문 관리','visits'));
  }
  case 'next-visit':return nextRecord(coming.find(e=>e.visit),true);
  case 'visits':return block(visits.length?visitRows(visits):empty(),nav('방문 관리','visits'));
  case 'briefing':return block(v.day===today&&v.reply?p(v.reply,large?'widget-copy':'widget-excerpt'):empty('오늘 생성된 브리핑이 없어요.'),
   v.day!==today||!v.reply?button('MARTIN 브리핑 생성',()=>act.briefing()):null,!small?eventsList(daily):null,large?taskRows(openTasks):null);
  case 'chat':return block(small?button('MARTIN 열기',()=>act.chat()):queryBox('MARTIN에게 질문',(q)=>act.ask(q)),
    !small?button('오늘 일정 정리',()=>act.ask('오늘 일정을 정리해 줘.')):null,
    large?listing(compact(ext.history||[]),s=>row(s.title,null,()=>act.thread(s.id))):null);
  case 'memory':return block(metric((ext.memory||[]).length+'건','최근에 확인한 기억'),!small?listing(compact(ext.memory||[]),m=>row(m.text,m.name,()=>act.record('customers',m.customer))):null,nav('RADAR에서 확인','radar'));
  case 'search':return block(small?button('웹 검색 열기',()=>act.web()):queryBox('웹에서 찾을 정보',q=>act.ask(q,true)),
    large?listing(compact(ext.searchHistory||[]),s=>row(s.user,null,()=>act.thread(s.session))):null);
  case 'radar':case 'recommend':{
   const list=ext.radar?.items||[];
   return block(kind==='radar'?metric(list.length+'건','확인할 발견 항목'):null,small?null:listing(compact(list),r=>row(r.title,r.issue,()=>act.go('radar'))),!list.length?empty('확인할 항목이 없어요.'):null,nav('RADAR에서 검토','radar'));
  }
  case 'vision':return block(button('사진 첨부 · 촬영',()=>act.camera()),!small?hint('사진 속 일정, 메모, 업무 정보를 읽어요.'):null);
  case 'messages':{
   const drafts=sort(message_drafts,'created_at',true);
   return block(metric(drafts.filter(d=>d.status==='draft').length+'건','검토할 문자'),records('message_drafts',drafts,d=>customer(d.customer_id)?.name||'고객 문자',d=>status[d.status]+' · '+d.body),nav('추천 문자','drafts'));
  }
  case 'usage':return ext.usage?block(gauge(ext.usage.usedPercent,ext.usage.remainingPercent+'% 남음'),!small?hint('초기화 · '+pretty(day(ext.usage.resetAt))+' '+clock(new Date(ext.usage.resetAt))):null,button('사용량 보기',()=>act.usage())):empty('사용량을 확인하고 있어요.');
  case 'ai-favorites':{
   const prompts=v.prompts??[{title:'상담 요약',prompt:'최근 상담에서 확인할 점을 정리해 줘.'},{title:'문자 작성',prompt:'고객에게 보낼 후속 안내 문자를 작성해 줘.'},{title:'일정 정리',prompt:'오늘 일정을 정리해 줘.'},{title:'웹 검색',prompt:'오늘 주요 경제 뉴스를 웹에서 찾아줘.'}];
   return block(listing(compact(prompts),x=>row(x.title,null,()=>act.ask(x.prompt,x.title==='웹 검색'))),setup('즐겨찾기 편집'));
  }
  case 'weather':{
   const hours=ext.weather?.hours?.filter(h=>Date.parse(h.at)>=+now-3600000)||[];
   const first=hours[0];
   const todayHours=hours.filter(h=>day(h.at)===today);
   const weekHours=Object.values(Object.groupBy(hours,h=>day(h.at))).slice(0,7);
   return block(first?weatherHero(first):empty('날씨 데이터 연결을 확인해 주세요.'),
     !small&&todayHours.length?hint('최저 '+Math.round(Math.min(...todayHours.map(h=>h.temp)))+'° · 최고 '+Math.round(Math.max(...todayHours.map(h=>h.temp)))+'°'):null,
     large?listing(hours.slice(0,6),h=>row(clock(new Date(h.at)),weatherCondition(h.symbol).label+' · '+Math.round(h.temp)+'°')):null,
     large?listing(weekHours,group=>row(pretty(day(group[0].at)),Math.round(Math.min(...group.map(h=>h.temp)))+'° / '+Math.round(Math.max(...group.map(h=>h.temp)))+'°')):null,
     null);
  }
  case 'quote':return block(p(v.text||quotes[Math.floor(Date.parse(today)/86400000)%quotes.length],'widget-quote'),!small?setup('나만의 문장 설정'):null);
  case 'links':{
   const manage=setup('링크 관리');manage.classList.add('widget-link-manage');
   return block(manage,listing(compact(v.links||[]),r=>{
     const a=browse(r.title,r.url);a.textContent='';
     a.insertAdjacentHTML('afterbegin',act.icon(r.icon));a.append(node('span',r.title));a.title=r.title;return a;
   }));
  }
  case 'photo':{
   const selected=v.photos?.find(p=>p.id===v.active);
   if(!selected)return block(empty('선택한 사진이 없어요.'),setup('사진 추가'));
   const img=node('img',null,'widget-photo');img.src=selected.src;img.alt='선택한 사진';img.style.objectFit=v.fit||'cover';img.style.objectPosition=(v.x??50)+'% '+(v.y??50)+'%';
   return block(img,large?setup('사진 및 표시 위치 관리'):null);
  }
 }
 return empty();
}
