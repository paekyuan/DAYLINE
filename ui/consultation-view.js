import {I} from './dayline-icons.js';
import {designUI} from './design-system.js';

export const consultationChannels=['전화','방문','문자','기타'];
const channelIcons={전화:'phone',방문:'visits',문자:'consultations',기타:'book'};
const summarySections=[
 ['customer_requests','고객 요청사항','consultations'],
 ['consultation_and_promises','상담 및 약속 내용','events'],
 ['reference_notes','참고사항','notebookPen']
];
const channelGroup=value=>consultationChannels.includes(value)?value:'기타';
const normalized=value=>String(value??'').normalize('NFKC').toLocaleLowerCase('ko-KR');

export function consultationGroups(records,customers,{query='',channel='전체'}={}){
 const names=new Map(customers.map(({id,name})=>[id,name]));
 const needle=normalized(query).trim();
 const ordered=records.filter(note=>(channel==='전체'||channelGroup(note.channel)===channel)&&
   (!needle||[names.get(note.customer_id),note.title,note.summary,note.requests,note.next_action,note.meeting_notes,
     ...summarySections.flatMap(([key])=>note.analysis?.[key]??[])].some(text=>normalized(text).includes(needle))))
   .sort((a,b)=>b.date.localeCompare(a.date)||(b.time||'').localeCompare(a.time||'')||
     (b.created_at||'').localeCompare(a.created_at||''));
 const groups=new Map();
 for(const note of ordered){
   if(!groups.has(note.date))groups.set(note.date,[]);
   groups.get(note.date).push(note);
 }
 return groups;
}

export function consultationViews({esc,dat,act,formatDate}){
 const ui=designUI(esc);
 function row(note,name,showDate=false){
   const current=note.analysis&&!note.analysis.stale?note.analysis:null;
   const summary=summarySections.flatMap(([key])=>current?.[key]??[]).join(' · ');
   const preview=(summary||note.summary||note.title||'').trim().replace(/\s+/g,' ').slice(0,260);
   const annotation=(note.analysis?'<span class="consultation-summary-mark" role="img" aria-label="'+
     (note.analysis.stale?'이전 MARTIN 요약':'MARTIN 요약')+'">'+I('briefings')+'</span>':'')+
     (showDate?'<small>'+esc(formatDate(note.date))+'</small>':'');
   return '<button type="button" class="ds-item consultation-row" data-act="record" data-type="consultations" '+dat('id',note.id)+'><span class="ds-visually-hidden">'+esc(note.channel||'기타')+'</span>'+
     ui.item({icon:channelIcons[channelGroup(note.channel)],title:name,description:preview,annotation,trailing:I('next')})+'</button>';
 }
 function summary(analysis,{stale=analysis?.stale,retry='',open=true}={}){
   if(!analysis)return '';
   const groups=summarySections.map(([key,label,icon])=>'<section class="ds-item">'+
     '<span class="ds-icon">'+I(icon)+'</span><div><h4>'+label+'</h4>'+
     (analysis[key]?.length?analysis[key].map(value=>'<p>'+esc(value)+'</p>').join(''):
       '<p class="quiet">해당 사항 없음</p>')+'</div></section>').join('');
   return '<details class="ds-ai-card consultation-summary"'+(open?' open':'')+'>'+
     ui.aiHeading('summary',{title:'MARTIN 요약',description:'상담 내용 정리가 완료되었습니다.'})+
     '<div class="consultation-summary-body">'+(stale?'<p class="quiet">이전 상담 내용으로 작성된 요약이에요.</p>':'')+
     '<div class="ds-list ds-ai-summary">'+groups+'</div>'+retry+'</div></details>';
 }
 function detail(note,name){
   const attr=dat('type','consultations')+' '+dat('id',note.id);
   const extra=[['미팅 결과',note.meeting_result],['고객 요청',note.requests],['후속 조치',note.next_action],
     ['다음 연락 예정일',note.next_date&&formatDate(note.next_date)],['참고사항',note.meeting_notes]];
   return '<article class="consultation-detail"><header><h3>'+esc(name)+'</h3><p class="quiet">'+
     esc([formatDate(note.date),note.time,note.channel||'기타'].filter(Boolean).join(' · '))+'</p></header>'+
     (note.title?'<h3>'+esc(note.title)+'</h3>':'')+'<section><h3>상담 원문</h3><p class="consultation-original">'+
     esc(note.summary)+'</p></section>'+
     (note.analysis?'<section aria-label="MARTIN 요약">'+summary(note.analysis,{retry:act('consultationReanalyze','다시 요약하기','ds-retry',attr,'refresh')})+'</section>':'')+
     extra.filter(([,value])=>value).map(([label,value])=>'<section><h3>'+label+'</h3><p class="consultation-original">'+esc(value)+'</p></section>').join('')+
     '<div class="formactions">'+act('delete','삭제','textbtn danger push',attr)+act('edit','수정','btn',attr,'edit')+'</div></article>';
 }
 function channels(selected){
   const choices=consultationChannels.includes(selected)?consultationChannels:[...consultationChannels,selected];
   return ui.radioGroup({label:'상담 채널',name:'channel',values:choices,selected,classes:'wide'});
 }
 return {row,summary,detail,channels};
}

export function growConsultationText(form){
 const textarea=form.elements.summary;
 function size(){
   textarea.style.blockSize='auto';
   textarea.style.blockSize=textarea.scrollHeight+textarea.offsetHeight-textarea.clientHeight+'px';
 }
 textarea.addEventListener('input',size);
 size();
}
