import {I} from './dayline-icons.js';

export const consultationChannels=['전화','방문','문자','기타'];
const channelIcons={전화:'phone',방문:'visits',문자:'consultations',기타:'book'};
const summarySections=[
 ['customer_requests','고객 요청사항'],
 ['consultation_and_promises','상담 및 약속내용'],
 ['reference_notes','참고사항']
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
 function row(note,name,showDate=false){
   const current=note.analysis&&!note.analysis.stale?note.analysis:null;
   const summary=summarySections.flatMap(([key])=>current?.[key]??[]).join(' · ');
   const preview=(summary||note.summary||'').trim().replace(/\s+/g,' ').slice(0,260);
   const title=note.title?.trim();
   return '<button type="button" class="consultation-row" data-act="record" data-type="consultations" '+dat('id',note.id)+'>'+
     '<span class="consultation-channel-icon">'+I(channelIcons[channelGroup(note.channel)])+'</span>'+
     '<span class="consultation-row-copy"><span class="consultation-row-meta"><strong>'+esc(name)+'</strong><span>'+
       esc(showDate?[formatDate(note.date),note.channel||'기타'].join(' · '):note.channel||'기타')+'</span>'+(note.analysis?'<span class="consultation-summary-badge">'+
       (note.analysis.stale?'이전 MARTIN 요약':'MARTIN 요약')+'</span>':'')+'</span>'+
     (title?'<span class="consultation-row-title">'+esc(title)+'</span>':'')+
     '<span class="consultation-preview">'+esc(preview)+'</span></span>'+I('next')+'</button>';
 }
 function summary(analysis,{stale=analysis?.stale}={}){
   if(!analysis)return '';
   return '<h3>MARTIN 요약</h3>'+(stale?'<p class="quiet">이전 상담 내용으로 작성된 요약이에요.</p>':'')+
     summarySections.map(([key,label])=>'<section><h4>'+label+'</h4>'+
       (analysis[key]?.length?'<ul>'+analysis[key].map(value=>'<li>'+esc(value)+'</li>').join('')+'</ul>':
        '<p class="quiet">해당 사항 없음</p>')+'</section>').join('');
 }
 function detail(note,name){
   const attr=dat('type','consultations')+' '+dat('id',note.id);
   const extra=[['미팅 결과',note.meeting_result],['고객 요청',note.requests],['후속 조치',note.next_action],
     ['다음 연락 예정일',note.next_date&&formatDate(note.next_date)],['참고사항',note.meeting_notes]];
   return '<article class="consultation-detail"><header><h3>'+esc(name)+'</h3><p class="quiet">'+
     esc([formatDate(note.date),note.time,note.channel||'기타'].filter(Boolean).join(' · '))+'</p></header>'+
     (note.title?'<h3>'+esc(note.title)+'</h3>':'')+'<section><h3>상담 원문</h3><p class="consultation-original">'+
     esc(note.summary)+'</p></section>'+
     (note.analysis?'<section class="consultation-analysis-result">'+summary(note.analysis)+'</section>':'')+
     extra.filter(([,value])=>value).map(([label,value])=>'<section><h3>'+label+'</h3><p class="consultation-original">'+esc(value)+'</p></section>').join('')+
     '<div class="formactions">'+act('delete','삭제','textbtn danger push',attr)+act('edit','수정','btn',attr,'edit')+'</div></article>';
 }
 function channels(selected){
   const choices=consultationChannels.includes(selected)?consultationChannels:[...consultationChannels,selected];
   return '<fieldset class="consultation-channels wide"><legend>상담 채널</legend><div>'+
     choices.map(value=>'<label><input type="radio" name="channel" value="'+esc(value)+'" '+(value===selected?'checked':'')+
       '><span>'+esc(value)+'</span></label>').join('')+'</div></fieldset>';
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
