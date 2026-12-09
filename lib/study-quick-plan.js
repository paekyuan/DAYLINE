import {shiftDay} from '../ui/planning-engine.js';

const namedSubjects=['수학','국어','영어','사회문화','생활과 윤리','윤리와 사상','한국사','세계사','한국지리','세계지리','경제','정치와 법','통합사회','통합과학','물리학','화학','생명과학','지구과학','정보','프로그래밍','일본어','중국어','독일어','프랑스어','스페인어'];
const aliases={사문:'사회문화',생윤:'생활과 윤리',윤사:'윤리와 사상',정법:'정치와 법',물리:'물리학',생명:'생명과학'};
const datePattern=/(\d{4}-\d{2}-\d{2}|오늘|내일|모레|글피|다음\s*주(?:\s*[월화수목금토일]요일)?)/u;
const timePart='(?:(오전|오후|아침|점심|저녁|밤|새벽)\\s*)?(\\d{1,2})(?:시(?:\\s*(\\d{1,2})분)?|:(\\d{2}))';
const rangePattern=new RegExp(timePart+'\\s*(?:부터|~|–|-)\\s*'+timePart+'(?:\\s*까지)?','u');
const taskVerb=/(?:공부|복습|풀기|풀고|듣기|듣고|시청|암기|외우|읽[기고]|완강|완독|정리|작성|연습|풀이|수강)/u;
const control=/시간을?\s*(?:배정|배분|할당)|우선순위|먼저\s*(?:배정|배치)/u;
const rest=/(?:점심|저녁|아침)(?:\s*(?:식사|시간))?(?=은|는|을|를|\s|$)|식사|휴식|쉬는\s*시간|쉬기/u;
export const subjectKey=value=>String(value??'').normalize('NFKC').replace(/\s+/gu,'').toLocaleLowerCase('ko');
const taskKey=value=>subjectKey(value).replace(/[^\p{L}\p{N}]/gu,'');
const isDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
export const findSubject=(subjects,name)=>subjects.find(x=>!x.archived&&subjectKey(x.name)===subjectKey(name));

export function dateFromText(value,today){
  const token=value?.match(datePattern)?.[0];
  if(!token)return null;
  if(isDate(token))return token;
  if(token.startsWith('다음')){
    const monday=shiftDay(today,7-(new Date(today).getUTCDay()+6)%7);
    const weekday=token.match(/([월화수목금토일])요일/u)?.[1];
    return shiftDay(monday,weekday?'월화수목금토일'.indexOf(weekday):0);
  }
  const n=['오늘','내일','모레','글피'].indexOf(token);
  return n<0?null:shiftDay(today,n);
}
function rangeOf(clause,meal){
  const match=clause.match(rangePattern);
  if(!match)return null;
  const [,a,h,m,m2,b,k,n,n2]=match;
  const civil=(period,hour,minute)=>{
    const afternoon=['오후','점심','저녁','밤'].includes(period);
    return (+hour+(period&&+hour<=12?(+hour===12?-12:0)+(afternoon?12:0):0))*60+Number(minute??0);
  };
  const inferred=a??(meal==='저녁'?'저녁':meal==='점심'?'점심':meal==='아침'?'아침':null);
  let start=civil(inferred,h,m??m2),end=civil(b??inferred,k,n??n2);
  if(!b&&end<=start&&+k<=12)end+=720;
  if(start>=end||end>1440||+(m??m2??0)>59||+(n??n2??0)>59)return null;
  return {start,end,full:match[0]};
}
function getSubject(clause,subjects){
  const labels=[...subjects.filter(s=>!s.archived).map(s=>s.name),...namedSubjects,...Object.keys(aliases)];
  for(const name of [...new Set(labels)].sort((a,b)=>b.length-a.length)){
    if(name&&clause.normalize('NFKC').includes(name))return subjects.find(s=>!s.archived&&s.name===name)?.name??aliases[name]??name;
  }
  return null;
}
const perUnit={'강':35,'지문':15,'단원':25,'단어':0.4,'페이지':3,'문제':3,'챕터':25,'개':1,'쪽':3,'장':25};
function recordedMinutes(state,title,subject,unit,amount){
  if(!amount)return null;
  const canonical=taskKey(title).replace(/\d+(?:강|지문|단원|문제|페이지|단어|개|챕터)/gu,'').replace(/복습하기|듣기|듣고|풀기|외우기/gu,'');
  const goal=state.goals?.find(g=>g.unit===unit&&g.total>0&&g.title.length>=3&&canonical.includes(taskKey(g.title)));
  if(goal)return {minutes:Math.ceil(goal.sourceMinutes/goal.speed*(1+goal.review/100)*amount/goal.total),source:'resource'};
  if(!subject)return null;
  const comparable=state.plans?.filter(p=>p.subject===subject&&p.unit===unit&&p.status==='done'&&p.done>0)??[];
  let completed=0,ms=0;
  for(const p of comparable){
    const sessions=state.sessions?.filter(s=>s.plan===p.id)??[];
    if(!sessions.length)continue;
    completed+=p.done;ms+=sessions.reduce((total,s)=>total+s.ms,0);
  }
  return completed&&ms?{minutes:Math.ceil(ms*amount/completed/60000),source:'history'}:null;
}
export function parseQuickPlan(input,today,state,defaultDate=today){
  const items=[], windows=[], priorities=[];
  let current=isDate(defaultDate)?defaultDate:today;
  let hasDate=false, unhandled=0;
  for(const raw of input.normalize('NFKC').split(/\n|[,;.!?](?!\d)|(?:듣고|풀고|외우고|읽고|하고)\s+(?=(?:오늘|내일|모레|다음\s*주|(?!복습|정리|오답)[가-힣]{2,12}\s))/u)){
    let clause=raw.trim();
    if(!clause)continue;
    const explicit=dateFromText(clause,today);
    if(explicit){current=explicit;hasDate=true;clause=clause.replace(datePattern,'').trim();}
    if(!clause)continue;
    const subjectName=getSubject(clause,state.subjects);
    if(control.test(clause)){
      if(subjectName)priorities.push({name:subjectName,date:current});
      else unhandled++;
      continue;
    }
    const meal=clause.match(/^(아침|점심|저녁)(?:\s*식사)?(?=은|는|\s)/u)?.[1];
    const range=rangeOf(clause,meal);
    const appointment=range&&!subjectName&&/고정|수업|약속|병원|학원|이동|회의/u.test(clause)&&!/공부할|학습할|공부 가능/u.test(clause);
    if(range&&(appointment||rest.test(clause)&&(!taskVerb.test(clause)||meal))){
      items.push({title:meal??(clause.includes('식사')?'식사':rest.test(clause)?'휴식':clause.replace(range.full,'').replace(/(?:으로|로)?\s*고정해\s*줘.*/u,'').trim().slice(0,160)||'고정 일정'),date:current,subject:null,amount:0,unit:'개',
        kind:'break',fixed:true,start:range.start,minutes:range.end-range.start,estimated:false,timeSource:'explicit'});
      continue;
    }
    if(range&&!subjectName&&/공부|학습|가능|비워/u.test(clause)){
      windows.push({date:current,start:range.start,end:range.end});
      continue;
    }
    const fixed=Boolean(range&&/고정|부터|까지/u.test(clause)&&subjectName);
    if(!subjectName&&!taskVerb.test(clause)&&!/\d+\s*(?:강|지문|단원|페이지|챕터|문제)/u.test(clause)){unhandled++;continue;}
    if(/계획.{0,8}(?:만들|짜|수정|옮기)|(?:옮겨|변경해)\s*줘/u.test(clause)&&!subjectName){unhandled++;continue;}
    const amountMatch=clause.match(/(\d+)\s*(강(?!의)|문제|페이지|단어|지문|단원|챕터|개|쪽|장)(?=$|[^가-힣]|을|를|씩|만)/u);
    const amount=amountMatch?Math.min(1000000,Number(amountMatch[1])):0;
    const unit=amountMatch?.[2]==='개'&&/단어|어휘/u.test(clause)?'단어':amountMatch?.[2]??'개';
    const hours=clause.match(/(\d+)\s*시간(?:\s*(\d+)\s*분)?/u);
    const mins=clause.match(/(\d+)\s*분/u);
    const explicitMinutes=fixed?range.end-range.start:hours?+hours[1]*60+ +(hours[2]??0):mins?+mins[1]:0;
    const subject=findSubject(state.subjects,subjectName)?.id??null;
    const title=(fixed?clause.replace(range.full,''):clause).trim().slice(0,160);
    const estimate=explicitMinutes?{minutes:explicitMinutes,source:'explicit'}:
      recordedMinutes(state,title,subject,unit,amount)??{minutes:amount?Math.max(15,Math.ceil(amount*(perUnit[unit]??3)))+(unit==='강'&&/복습/u.test(clause)?15:0):45,source:'default'};
    items.push({title:title||subjectName,date:current,subject,subjectName:subjectName??undefined,amount,unit,
      minutes:Math.max(1,Math.min(720,estimate.minutes)),estimated:estimate.source!=='explicit',timeSource:estimate.source,
      start:fixed?range.start:null,fixed,kind:'study',priority:1});
  }
  for(const item of items){
    if(item.kind==='study'&&priorities.some(p=>p.date===item.date&&subjectKey(item.subjectName)===subjectKey(p.name)))item.priority=3;
  }
  return {items:items.slice(0,20),windows,hasDate,unhandled};
}

