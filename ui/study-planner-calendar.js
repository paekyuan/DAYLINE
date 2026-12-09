import {I} from './dayline-icons.js';
import {shiftDay} from './planning-engine.js?v=reliability-1';
import {action,dateLabel,lockIcon} from './study-planner-markup.js';

export function renderPlannerCalendar({state,view,selected,esc,subjectName}){
  const month=view==='month';
  const first=month?selected.slice(0,7)+'-01':shiftDay(selected,-((new Date(selected).getUTCDay()+6)%7));
  const days=month?new Date(Date.UTC(+first.slice(0,4),+first.slice(5,7),0)).getUTCDate():7;
  const leading=month?(new Date(first).getUTCDay()+6)%7:0;
  const weekdays=['월','화','수','목','금','토','일'];
  return '<section class="panel ap-card"><div class="ap-card-head"><h2>'+ (month?selected.slice(0,4)+'년 '+Number(selected.slice(5,7))+'월':dateLabel(first)+' – '+dateLabel(shiftDay(first,6)))+'</h2>'+action('과목·시험 관리','manage')+'</div>'+
    '<div class="ap-calendar ap-calendar-redesign '+(month?'ap-month':'ap-week')+'">'+weekdays.map(day=>'<div class="ap-weekday">'+day+'</div>').join('')+'<div class="ap-day-gap" aria-hidden="true" style="--leading:'+leading+'"></div>'+Array.from({length:days},(_,i)=>{
    const d=shiftDay(first,i);
    const list=state.plans.filter(p=>p.date===d&&p.status!=='archived');
    const events=[...state.exams.filter(e=>e.date===d&&!e.archived).map(e=>['시험',e.title,'exam',e.id]),
      ...state.goals.filter(g=>g.due===d).map(g=>['목표',g.title,'goal',g.id]),
      ...state.plans.filter(p=>p.due===d&&p.date!==d&&p.status!=='archived').map(p=>['마감',p.title,'detail',p.id])];
    const total=list.reduce((sum,p)=>p.kind==='study'?sum+p.minutes:sum,0);
    return '<div class="ap-day" data-drop-day="'+d+'">'+action((month?Number(d.slice(8)):dateLabel(d))+'','pick',d)+
      (!month&&list.length?'<small class="quiet">예상 '+total+'분 · '+list.filter(p=>p.status==='done').length+'/'+list.length+' 완료</small>':'')+
      list.slice(0,month?3:8).map(p=>'<div draggable="'+(!p.fixed&&p.status!=='done')+'" class="ap-calendar-item" data-plan="'+p.id+'">'+
        action((p.status==='done'?I('check'):p.fixed?lockIcon:'')+esc(p.title),'detail',p.id)+(!month&&p.subject?'<small>'+subjectName(p.subject)+(p.amount?' · '+p.done+'/'+p.amount+' '+esc(p.unit):'')+'</small>':'')+'</div>').join('')+
      events.slice(0,3).map(([label,name,op,id])=>'<div class="ap-calendar-mark">'+action(label+' · '+esc(name),op,id)+'</div>').join('')+
      (list.length>(month?3:8)||events.length>3?action('더 보기','pick',d):'')+'</div>';
  }).join('')+'</div></section>';
}
