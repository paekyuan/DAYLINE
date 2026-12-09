// The caller supplies a snapshot belonging to one authenticated account.
import {today} from './domain.js';
export function dateOffset(day,amount) {
  const date=new Date(day+'T00:00:00Z');
  date.setUTCDate(date.getUTCDate()+amount);
  return date.toISOString().slice(0,10);
}
export function createReadTools(state,day) {
  const customers=state.customers;
  const aliases=new Map(customers.map((c,i)=>[c.id,'C'+(i+1)]));
  const profile=c=>({customer:aliases.get(c.id),lastContact:c.last_contact_at||null,
    nextContact:c.next_contact_at||null,renewal:c.renewal_at||null});
  const selected=alias=>customers.find(c=>aliases.get(c.id)===alias);
  const between=(date,start,end)=>Boolean(date&&date>=start&&date<=end);
  const priority={high:0,medium:1,low:2};
  return {
    searchCustomers({mode,alias}) {
      if(alias){const c=selected(alias);return c?[profile(c)]:[];}
      const matches=customers.filter(c=>c.contact_permission && (mode==='inactive'
        ? c.last_contact_at&&c.last_contact_at<=dateOffset(day,-30)
        : c.next_contact_at&&c.next_contact_at<=day));
      const field=mode==='inactive'?'last_contact_at':'next_contact_at';
      return matches.sort((a,b)=>a[field].localeCompare(b[field])||a.id.localeCompare(b.id)).slice(0,12).map(profile);
    },
    getCustomerProfile({alias}) {const c=selected(alias);return c?profile(c):null;},
    getConsultationHistory({alias}) {
      const c=selected(alias);
      return c?state.consultations.filter(n=>n.customer_id===c.id&&n.date<=day)
        .sort((a,b)=>b.date.localeCompare(a.date)).slice(0,8)
        .map(n=>({date:n.date,hasRecordedFollowUp:Boolean(n.next_action)})):[];
    },
    getContactHistory({alias}) {
      const c=selected(alias);
      return c?{lastContact:c.last_contact_at||null,consultationDates:this.getConsultationHistory({alias}).map(n=>n.date)}:null;
    },
    getUpcomingSchedules({start,end}) {
      return state.events.filter(e=>e.status==='scheduled'&&today(e.start_at)<=end&&today(new Date(Date.parse(e.end_at)-1))>=start)
        .sort((a,b)=>a.start_at.localeCompare(b.start_at)).slice(0,15).map(e=>({date:today(e.start_at),start:e.time_unspecified?null:e.start_at,end:e.time_unspecified||e.start_only?null:e.end_at,customer:aliases.get(e.customer_id)||null}));
    },
    getExpiringContracts({start,end}) {
      return customers.filter(c=>between(c.renewal_at,start,end)).sort((a,b)=>a.renewal_at.localeCompare(b.renewal_at)).slice(0,15).map(c=>({customer:aliases.get(c.id),renewal:c.renewal_at}));
    },
    getPendingTasks({start,end}) {
      return state.tasks.filter(t=>t.status==='pending'&&between(t.due_at,start,end))
        .sort((a,b)=>a.due_at.localeCompare(b.due_at)||priority[a.priority]-priority[b.priority]).slice(0,15)
        .map(t=>({due:t.due_at,priority:t.priority,customer:aliases.get(t.customer_id)||null}));
    },
    getDailyOverview() {return {day,schedules:this.getUpcomingSchedules({start:day,end:day}),tasks:this.getPendingTasks({start:'0001-01-01',end:day}),contacts:this.searchCustomers({mode:'due'})};},
    getCustomerStatistics() {return {total:customers.length,contactAllowed:customers.filter(c=>c.contact_permission).length};}
  };
}

export const aggregateIntents=new Set(['업무 현황','업무 브리핑','업무 계획','일정','연락 우선순위','장기 미연락','갱신 예정일','고객 통계']);

export function classifyQuestion(question) {
  if (/^(?:방금|아까|이전|첫\s*번째).*?(?:질문|답변|답이|대답)/.test(question)) return null;
  if (/업무\s*현황|오늘.*(?:할 일|업무).*요약/.test(question)) return '업무 현황';
  if (/브리핑/.test(question) && /오늘|업무|해\s*줘|보여|알려|^브리핑[.!? ]*$/.test(question)) return '업무 브리핑';
  if (/(?:문자|문구|메시지)\s*(?:초안|작성|만들|써|보낼|추천)|(?:보낼|보내는)\s*(?:문자|문구|메시지)/.test(question) && /고객|상담|후속|갱신/.test(question)) return '문자 초안';
  if (/(?:계약|보험).*?(?:만료|갱신)|(?:갱신|만료).*?(?:예정|고객|일)|이번\s*주.*갱신/.test(question)) return '갱신 예정일';
  if(/(?:미팅|방문).*?(?:결과|이력|기록|후속|했어)|(?:결과|이력).*?(?:미팅|방문)/.test(question))return '방문 이력';
  if (/상담.*(?:요약|기록|내용|내역)|(?:요약|기록|내용|내역).*상담/.test(question)) return '상담 기록';
  if (/고객.*(?:통계|수는|몇 명)|고객\s*수|등록.*몇 명/.test(question)) return '고객 통계';
  if (/미연락|연락하지 않|연락 안 한/.test(question) && /고객|사람|며칠|\d+일/.test(question)) return '장기 미연락';
  if (/다음.*연락|마지막.*연락|계약.*종류|고객.*(?:검색|찾아)/.test(question)) return '고객 프로필';
  if (/상담.*(?:이력|후속|요청)/.test(question)) return '상담 기록';
  if (/업무.*(?:마감|완료|목록|알려|보여)|고객.*업무/.test(question)) return '업무 계획';
  if (/연락.*이력/.test(question)) return '연락 이력';
  if (/연락/.test(question) && /고객|누구|대상|우선순위/.test(question)) return '연락 우선순위';
  if (/일정/.test(question) && /고객|관련|오늘|내일|이번\s*주|주간|내\s*일정|예정|일정.*(?:알려|보여|확인)/.test(question)) return '일정';
  if (/해야\s*할\s*(?:업무|일)|미처리\s*업무|(?:오늘|내일|이번\s*주|주간).*업무|업무\s*우선순위/.test(question)) return '업무 계획';
  if (/가입 정보|보험료|가입한 보험|보험 가입|계약 정보|고객.*(?:메모|나이|몇\s*살|직업|성별|정보|보험)|(?:그 사람|고객).*계약/.test(question)) return '고객 프로필';
  if (/고객\s*(?:프로필|정보)/.test(question)) return '고객 프로필';
  return null;
}

export function validationDesk(day) {
  const customer=(id,name,last,next,renewal)=>({id,name,contact_permission:true,last_contact_at:dateOffset(day,last),next_contact_at:dateOffset(day,next),renewal_at:dateOffset(day,renewal)});
  return {customers:[{...customer('demo-a','김민정',-45,2,0),contact_permission:false,birth:'1985-05-17',contracts:[{product:'가상 보장 상품',premium:'85000원',cycle:'월납',renewal:day}]},customer('demo-b','가상고객 나래',-4,1,40)],
    consultations:[{id:'demo-note',customer_id:'demo-a',date:dateOffset(day,-2),next_action:'비교표 전달',summary:'견적 비교 요청'}],
    events:[{id:'demo-event',title:'레크레이션',start_at:day+'T09:15:00+09:00',end_at:day+'T10:40:00+09:00',event_type:'general',status:'scheduled'},
      {id:'demo-meeting',title:'자료 정리',start_at:day+'T13:10:00+09:00',end_at:day+'T13:40:00+09:00',event_type:'general',status:'scheduled'}],
    tasks:[{id:'demo-task',title:'비교표 작성',customer_id:'demo-a',due_at:day,priority:'high',status:'pending'}]};
}
