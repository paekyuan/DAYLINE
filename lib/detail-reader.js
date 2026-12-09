import {workText} from '../ui/work-entry.js';
import {aiReadableDesk,localText} from './martin-privacy.js';
import {today} from './domain.js';
import {dateOffset} from './personal-intelligence.js';
import {consultationSignals} from './services.js';

const types={general:'일반',customer:'고객',consultation:'상담',contract:'계약',followup:'후속 연락'};
const statuses={scheduled:'예정',done:'완료',cancelled:'취소',pending:'미완료'};
const priorities={high:'높음',medium:'보통',low:'낮음'};
const clock=value=>new Date(Date.parse(value)+32400000).toISOString().slice(11,16);
const normalize=s=>s.normalize('NFKC').replace(/레크(?:리|레)에이션|[래레]크레이션/g,'레크리에이션').replace(/\s/g,'').toLowerCase();

export function readDetail({state,intent,question,now,ids,previous,selected,unknown}) {
  if(!['일정','업무 계획','고객 프로필','연락 이력','갱신 예정일','상담 기록','문자 초안','방문 이력'].includes(intent))return null;
  const refs=[];
  function alias(id){
    const index=state.customers.findIndex(c=>c.id===id);
    if(index<0)return '';
    const alias='C'+(index+1);
    if(!refs.some(r=>r.id===id))refs.push({alias,id});
    return alias;
  }
  const result=(data,signals)=>({data,refs,signals});
  if(ids.length>1)return {...result(''),status:'고객 이름이 중복됨. 고객을 다시 지정해야 함'};
  if(unknown)return {...result(''),status:'현재 계정에서 고객을 찾지 못함'};
  const ordinal=question.match(/(첫|두|세)\s*번째/);
  const id=ids[0]??(ordinal?previous[{첫:0,두:1,세:2}[ordinal[1]]]:(/그\s*고객|고객의|그 사람/.test(question)||['상담 기록','고객 프로필','문자 초안','연락 이력'].includes(intent)?previous[0]??selected:selected));
  const c=state.customers.find(c=>c.id===id);
  const scoped=['고객 프로필','연락 이력','상담 기록','문자 초안'].includes(intent);
  if((scoped||ordinal)&&!c)return {...result(''),status:'고객 지정 필요'};
  if(c?.ai_processing_denied===true)return {...result(''),status:'이 고객은 개인정보 처리 거부 기록이 있어 Martin에서 조회할 수 없음'};
  state=aiReadableDesk(state);
  const day=today(now);
  const week=/이번\s*주|주간/.test(question);
  const start=question.match(/\d{4}-\d{2}-\d{2}/)?.[0]??(week?dateOffset(day,-((new Date(day).getUTCDay()+6)%7)):/내일/.test(question)?dateOffset(day,1):day);
  const end=week?dateOffset(start,6):start;
  const associated=r=>!c||r.customer_id===c.id;
  const list=rows=>rows.length?result(rows.join('\n')):{...result(''),status:'조회 조건에 해당하는 기록 없음'};
  if(intent==='방문 이력'){
    let rows=state.events.filter(event=>associated(event)&&(event.event_type==='customer'||state.consultations.some(note=>note.event_id===event.id)));
    if(/오늘|내일|이번\s*주|주간|\d{4}-\d{2}-\d{2}/.test(question))rows=rows.filter(event=>today(event.start_at)>=start&&today(event.start_at)<=end);
    const named=rows.filter(event=>normalize(question).includes(normalize(event.title))||
      event.title.length>4&&normalize(question).includes(normalize(event.title.replace(/\s*방문$/,''))));
    if(named.length)rows=named;
    const notes=new Map(state.consultations.filter(note=>note.event_id).map(note=>[note.event_id,note]));
    return list(rows.sort((a,b)=>b.start_at.localeCompare(a.start_at)).map(event=>{
      const note=notes.get(event.id);
      return [today(event.start_at),event.time_unspecified?'시간 미정':event.all_day?'종일':clock(event.start_at),event.title,alias(event.customer_id),statuses[event.status],note?.meeting_result,
        note?.next_date,note?.next_action,note?.meeting_notes,event.notes,workText(event)].filter(Boolean).join(' · ');
    }));
  }
  if(intent==='일정'){
    let rows=state.events.filter(e=>associated(e)&&today(e.start_at)<=end&&today(Date.parse(e.end_at)-1)>=start);
    const title=question.match(/(?:오늘|내일|이번\s*주|\d{4}-\d{2}-\d{2})\s+(.+?)\s*일정/)?.[1]?.trim();
    if(title&&!/^(예정된|예정|전체|모든|등록된)$/.test(title))rows=rows.filter(e=>normalize(e.title).includes(normalize(title)));
    else {
      const named=rows.filter(e=>normalize(question).includes(normalize(e.title)));
      if(named.length)rows=named;
      else if(/몇\s*시/.test(question)&&/일정\s*중/.test(question))return list([]);
    }
    if(/예정/.test(question))rows=rows.filter(e=>e.status==='scheduled');
    return list(rows.sort((a,b)=>a.start_at.localeCompare(b.start_at)).map(e=>[today(e.start_at),e.time_unspecified?'시간 미정':e.all_day?'종일':e.start_only?clock(e.start_at)+' 시작':clock(e.start_at)+'–'+(today(e.end_at)!==today(e.start_at)?today(e.end_at)+' ':'')+clock(e.end_at),e.title,types[e.event_type]||'일반',statuses[e.status],workText(e)].filter(Boolean).join(' · ')));
  }
  if(intent==='업무 계획'){
    const rows=state.tasks.filter(t=>associated(t)&&(!/완료된|완료한|완료\s*여부/.test(question)?t.status==='pending':/완료\s*여부/.test(question)||t.status==='done')&&
      (!/오늘|내일|이번\s*주|주간|\d{4}-/.test(question)||(t.due_at&&t.due_at<=end&&(/까지/.test(question)||t.due_at>=start))));
    return list(rows.sort((a,b)=>(a.due_at||'9999').localeCompare(b.due_at||'9999')).map(t=>[t.title,t.reason,workText(t),alias(t.customer_id),t.due_at||'마감일 미등록',priorities[t.priority],statuses[t.status]].filter(Boolean).join(' · ')));
  }
  if(intent==='갱신 예정일'&&!c){
    const items=state.customers.flatMap(x=>[...new Set([x.renewal_at,...(x.contracts||[]).map(p=>p.renewal)])]
      .filter(d=>d&&d>=start&&d<=end).map(date=>({id:x.id,date})));
    return {...list(items.sort((a,b)=>a.date.localeCompare(b.date)).map(x=>alias(x.id)+' · '+x.date)),signals:{조회시작일:start,조회종료일:end,갱신해당건수:items.length}};
  }
  const who=alias(c.id);
  if(intent==='고객 프로필'||intent==='연락 이력'||intent==='갱신 예정일'){
    if(c.contracts?.length&&/보험|가입|상품|계약|갱신|만료/.test(question)){
      return list(c.contracts.map(p=>[who,p.insurer,p.product,p.category,p.status,p.signed&&'계약일 '+p.signed,p.expires&&'만료일 '+p.expires,p.renewal&&'갱신일 '+p.renewal,p.premium&&'보험료 '+p.premium,p.cycle,p.coverage,p.memo].filter(Boolean).join(' · ')));
    }
    if(/나이|몇\s*살|성별|직업/.test(question)&&(c.birth||c.gender||c.occupation)){
      return result([who,c.birth&&'만 '+(Number(day.slice(0,4))-Number(c.birth.slice(0,4))-Number(day.slice(5)<c.birth.slice(5)))+'세',c.gender,c.occupation].filter(Boolean).join(' · '));
    }
    if(/보험|가입|상품|보험료|계약 정보|메모|나이|성별/.test(question)&&!/갱신/.test(question)){
      const records=state.consultations.filter(n=>n.customer_id===c.id&&n.date<=day);
      const pattern=/보험|가입|상품|보험료|계약/.test(question)?/보험|가입|상품|보험료|계약/:/나이|성별/.test(question)?/\d+\s*세|남성|여성|남자|여자/:null;
      const lines=pattern?[c.notes,...records.map(n=>[n.summary,n.next_action].filter(Boolean).join(' · '))].filter(x=>x&&pattern.test(x)):[c.notes].filter(Boolean);
      return result(who+' · '+(lines.join('\n')||'미등록'));
    }
    if(intent==='연락 이력'){
      const contacts=state.consultations.filter(n=>n.customer_id===c.id&&n.date<=day).sort((a,b)=>b.date.localeCompare(a.date));
      return result([who+' · 마지막 연락일 '+(c.last_contact_at||'미등록')+' · 다음 연락 예정일 '+(c.next_contact_at||'미등록'),...(c.contacts||[]).map(r=>[r.date,r.channel,r.content].filter(Boolean).join(' · ')),...contacts.map(n=>n.date+' · '+(n.channel||'상담'))].join('\n'));
    }
    const fields=[['마지막 연락일',c.last_contact_at],['다음 연락 예정일',c.next_contact_at],['계약 갱신일',c.renewal_at],['생년월일',c.birth],['성별',c.gender],['직업',c.occupation]];
    const subset=/다음.*연락/.test(question)?[fields[1]]:/마지막|최근.*연락/.test(question)?[fields[0]]:/갱신/.test(question)?[fields[2]]:/생년월일|생일/.test(question)?[fields[3]]:fields;
    return result(who+' · '+subset.map(([k,v])=>k+' '+(v||'미등록')).join(' · '));
  }
  const notes=state.consultations.filter(n=>n.customer_id===c.id&&n.date<=day).sort((a,b)=>b.date.localeCompare(a.date));
  if(!notes.length)return {...result(who),status:'상담 기록 없음'};
  const latest=notes[0];
  if(intent==='상담 기록'){
    const excerpt=text=>{
      if(!/요약/.test(question)||!text||text.length<=240)return text;
      const sentences=text.split(/(?<=[.!?。])\s+|\n+/);
      const requests=sentences.filter(line=>/요청|문의|희망|예정|결정/.test(line));
      return (requests.length?requests:sentences).slice(0,3).join(' ').slice(0,240)+'…';
    };
    const detail=list((/이력|내역|전체|모든|전부|기록(?!.*요약)/.test(question)?notes:[latest]).map(n=>[who,n.date,n.time,n.title,n.meeting_result,excerpt(n.summary),n.meeting_notes,n.requests&&excerpt(n.requests),n.next_date,n.next_action&&'후속 조치 '+excerpt(n.next_action)].filter(Boolean).join(' · ')));
    const safeSummary=[latest.summary,latest.requests,latest.next_action].map(text=>localText(text)).join(' ');
    const requested=[
      [/견적.*비교|비교.*견적/,'견적 비교 요청'],
      [/자료.*요청|요청.*자료/,'자료 요청'],
      [/추가.*설명|상세.*설명/,'추가 설명'],
      [/비교표.*전달/,'후속 조치로 비교 자료 전달 예정. 전달 완료 확인 없음'],
    ].filter(([pattern])=>pattern.test(safeSummary)).map(([,label])=>label);
    return {...detail,signals:{주제:consultationSignals(state,c,day).topic,확인된요청및조치:requested}};
  }
  if(!c.contact_permission)return {...result(who),status:'연락 동의 확인 안 됨. 문자 초안 생성 불가'};
  const signals=consultationSignals(state,c,day);
  return result(who,{주제:signals.topic,진행상태:{pending:'완료 확인 없음',materials:'자료 준비 완료',checked:'확인 완료'}[signals.status]});
}
