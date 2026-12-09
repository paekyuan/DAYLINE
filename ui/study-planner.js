import {renderPlannerCalendar} from './study-planner-calendar.js';
import {action,dateLabel,lockIcon} from './study-planner-markup.js';
import {I} from './dayline-icons.js';
import {jpeg} from './chat-images.js?v=adaptive';
import {dayAt,shiftDay,minuteAt,clock,units,flow,nowPlan,scheduledPlan,pace,recovery,stats,elapsed,remaining,minutesOn} from './planning-engine.js?v=reliability-1';

const colors=['blue','navy','violet','orange','teal','gray'];
const status={pending:'미완료',partial:'부분 완료',done:'완료',deferred:'연기',archived:'보관'};
const option=(value,label,selected)=>'<option value="'+value+'"'+(selected?' selected':'')+'>'+label+'</option>';
const section=(title,body)=>'<section class="panel ap-panel"><h2>'+title+'</h2>'+body+'</section>';
const duration=ms=>[Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60].map(x=>String(x).padStart(2,'0')).join(':');
const named=(list,id)=>list.find(x=>x.id===id);
const timeLabel=ms=>{const m=Math.floor(ms/60000);return ms>0&&m===0?'1분 미만':m>=60?Math.floor(m/60)+'시간 '+m%60+'분':m+'분';};
const symbols={
  microphone:'<svg aria-hidden="true" class="icon" viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0m-7 7v3m-3 0h6"/></svg>',
  image:'<svg aria-hidden="true" class="icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="m5 17 5-5 4 4 3-3 3 4"/><circle cx="15" cy="9" r="1"/></svg>',
};
const ctime=value=>value?Number(value.slice(0,2))*60+Number(value.slice(3)):null;

export function setupPlanning({call,aiCall,owner,main,dialog,modal,esc,toast,navigate,onData}){
  const browserZone=Intl.DateTimeFormat().resolvedOptions().timeZone||'Asia/Seoul';
  let packet, loading, busy=false, view='day', selected=dayAt(Date.now(),browserZone), skip=[], pending, lastPath, clockOffset=0;
  const zone=()=>packet?.state.timeZone||browserZone;
  const localToday=()=>dayAt(now(),zone());
  let fullscreen=false, quickText='', scheduleNotice='', restoredDate=null;
  const recoveredKey='dayline.study.pending.'+owner;
  const now=()=>Date.now()+clockOffset;
  function update(value){if(packet&&value.revision<packet.revision)return;packet=value;clockOffset=value.now-Date.now();drawController();onData?.(value);}
  async function load(){
    if(!loading)loading=call().then(update).finally(()=>{loading=null;});
    await loading;
  }
  function clearPending(){pending=null;try{localStorage.removeItem(recoveredKey);}catch{}}
  function persistPending(value){pending=value;try{localStorage.setItem(recoveredKey,JSON.stringify(value));}catch{}}
  async function commit(command){
    if(busy)return false;
    if(pending&&command){toast('먼저 전송이 끊긴 기록을 복구해 주세요.');return false;}
    if(!pending&&!command)return false;
    busy=true;
    if(command)persistPending({request:crypto.randomUUID(),revision:packet.revision,command:{...command,at:now()}});
    const sent=pending.command;
    const priorShift=sent.op==='flow'?flow(state(),selected,now()).slots.reduce((max,{p,start})=>!p.fixed&&p.start!==null?Math.max(max,Math.abs(start-p.start)):max,0):0;
    try{
      update(await call(pending));
      if(sent.op==='quick-plan'){
        selected=(sent.items.find(p=>p.kind!=='break')??sent.items[0]).date;
        view='day';skip=[];
      }
      restoredDate=sent.op==='undo'?selected:null;
      scheduleNotice=sent.op==='undo'?'최근 일정 변경을 되돌렸어요.':sent.op==='flow'&&priorShift?'이후 학습 일정이 최대 '+priorShift+'분 조정되었어요.':'';
      clearPending();
      if(dialog.open)dialog.close();
      if(sent.op==='quick-plan'&&lastPath!=='/study/planner')navigate('/study/planner');
      else if(lastPath)render(lastPath,true);
      toast(scheduleNotice||'저장했어요.');
      return true;
    }catch(e){
      if(e.status&&e.status<500)clearPending();
      if(e.status===409){
        await load().catch(()=>{});
        if(lastPath&&!dialog.open)render(lastPath,true);
      }
      const feedback=dialog.open?dialog.querySelector('.modalerror'):null;
      if(feedback)feedback.textContent=e.message;
      else toast(e.message);
      drawController();
      return false;
    }finally{busy=false;drawController();}
  }
  const state=()=>packet.state;
  const subjectName=id=>esc(named(state().subjects,id)?.name||'과목 미지정');
  function subjectOptions(id){
    return option('','과목 미지정',!id)+state().subjects.filter(s=>!s.archived||s.id===id).map(s=>option(s.id,esc(s.name),s.id===id)).join('');
  }
  const goalOptions=id=>option('','연결 없음',!id)+state().goals.map(g=>option(g.id,esc(g.title),g.id===id)).join('');
  const field=(label,name,type,value='',attrs='')=>'<label class="field">'+label+'<input name="'+name+'" type="'+type+'" value="'+esc(value??'')+'" '+attrs+'></label>';
  const select=(label,name,options)=>'<label class="field">'+label+'<select name="'+name+'">'+options+'</select></label>';
  function form(title,html,fn,{label='저장',prefix=''}={}){
    modal(title,prefix+'<form class="ap-form">'+html+'<div class="formactions"><button class="minor" type="button" data-study-op="close">취소</button><button class="btn" type="submit">'+label+'</button></div></form>');
    dialog.querySelector('form').onsubmit=async e=>{
      e.preventDefault();
      const button=e.submitter;
      if(button)button.disabled=true;
      try{await fn(Object.fromEntries(new FormData(e.target)));}
      catch(cause){dialog.querySelector('.modalerror').textContent=cause.message;}
      finally{if(button)button.disabled=false;}
    };
  }
  function planForm(id,preset={}){
    const p=id?named(state().plans,id):preset;
    form(id?'학습 계획 수정':'학습 계획 추가',field('학습 내용','title','text',p.title,'required maxlength="160"')+
      '<div class="ap-fields">'+select('과목','subject',subjectOptions(p.subject))+field('날짜','date','date',p.date||selected,'required')+'</div>'+
      '<details'+(id?' open':'')+'><summary>상세 설정</summary><div class="ap-fields">'+
      field('예상 소요 시간 (분)','minutes','number',p.minutes,'min="1" max="720" placeholder="45"')+
      field('시작 시각','start','time',p.start==null?'':clock(p.start))+
      field('목표량','amount','number',p.amount,'min="0" max="1000000"')+
      '<label class="field">단위<input name="unit" list="ap-units" maxlength="16" value="'+esc(p.unit||'개')+'"><datalist id="ap-units">'+units.map(u=>option(u,u)).join('')+'</datalist></label>'+
      select('종류','kind',option('study','학습',p.kind!=='break')+option('break','휴식',p.kind==='break'))+
      select('우선순위','priority',[0,1,2,3].map((x)=>option(x,['낮음','보통','높음','긴급'][x],x===(p.priority??1))).join(''))+
      field('마감일','due','date',p.due)+select('장기 목표','goal',goalOptions(p.goal))+
      field('반복 횟수','repeat','number',p.repeat??1,'min="1" max="28"')+select('반복 간격','interval',option(1,'매일',p.interval!==7)+option(7,'매주',p.interval===7))+
      '</div><label><input type="checkbox" name="fixed" '+(p.fixed?'checked':'')+'> 시각 고정</label>'+
      field('메모','memo','text',p.memo,'maxlength="1000"')+'</details>'+(id?action('계획 삭제','archive',id):''),
      v=>commit({op:'plans',items:[{...v,id:id||undefined,minutes:v.minutes?Number(v.minutes):undefined,estimated:!v.minutes,start:ctime(v.start),amount:Number(v.amount),priority:Number(v.priority),repeat:Number(v.repeat||1),interval:Number(v.interval),fixed:v.fixed==='on'}]}),id?{}:{label:'계획 추가',prefix:addTabs('direct')});
  }
  function tab(label,op,id,pressed){
    return '<button type="button" data-study-op="'+op+'" data-id="'+id+'" aria-pressed="'+pressed+'">'+label+'</button>';
  }
  function addTabs(mode){
    return '<div class="ap-segments ap-add-tabs" role="group" aria-label="등록 방식">'+
      tab('AI로 계획 추가','add','ai',mode==='ai')+tab('직접 추가','add','direct',mode==='direct')+'</div>';
  }
  function iconButton(label,icon,op,id=''){
    return '<button type="button" class="ap-icon-btn" aria-label="'+label+'" title="'+label+'" data-study-op="'+op+'" data-id="'+id+'">'+icon+'</button>';
  }
  function addPlan(mode='ai'){
    if(mode==='direct'){planForm('');return;}
    const audio=window.SpeechRecognition||window.webkitSpeechRecognition;
    modal('학습 계획 추가',addTabs('ai')+'<form class="ap-form ap-ai-form" data-quick data-ap-dialog>'+
      '<label class="field"><span class="ap-sr">학습 계획 입력</span><textarea name="input" maxlength="3000" rows="3" placeholder="어떤 공부를 할 예정인가요?">'+esc(quickText)+'</textarea></label>'+
      '<p class="quiet">예: 내일 수학 3강 듣고 영어 단어 100개 외우기</p>'+
      '<div class="ap-ai-tools">'+iconButton('이미지 첨부',symbols.image,'image')+
      '<input hidden data-ap-image type="file" accept="image/*">'+(audio?iconButton('음성 입력',symbols.microphone,'speech'):'')+
      '<span class="ap-powered">Powered by MARTIN</span></div>'+
      '<div data-ap-attachment hidden><p data-ap-filename></p><label><input type="checkbox" name="reviewed"> 학습 자료만 들어 있는 사진임을 확인했어요.</label> '+action('첨부 제거','remove-image')+'</div>'+
      '<p class="quiet">AI로 분석할 때 입력과 관련 학습 정보가 MARTIN에 전달돼요.</p>'+
      '<div class="ap-actions ap-ai-submit"><button class="btn" type="submit" value="ai">계획 생성</button></div>'+
      '<details class="ap-local-options"><summary>다른 입력 옵션</summary><button class="minor ap-local-draft" type="submit" value="local">AI 없이 초안 만들기</button></details></form>');
    const input=dialog.querySelector('textarea');
    input.addEventListener('input',event=>{quickText=event.target.value;});
    input.focus();
  }
  function goalForm(id,preset={}){
    const g=named(state().goals,id)||preset;
    form('장기 목표','<div class="ap-fields">'+field('목표 이름','title','text',g.title,'required maxlength="160"')+
      select('과목','subject',subjectOptions(g.subject))+field('총 학습량','total','number',g.total,'required min="1" max="1000000"')+
      field('단위','unit','text',g.unit||'강','maxlength="16"')+field('완료한 양','done','number',g.done??0,'min="0"')+
      field('전체 원본 소요 시간 (분)','sourceMinutes','number',g.sourceMinutes,'required min="1" max="1000000"')+
      field('완료 목표일','due','date',g.due||shiftDay(selected,30),'required')+
      field('하루 최대 투자 시간 (분)','daily','number',g.daily??300,'required min="1" max="720"')+
      field('강의 배속','speed','number',g.speed??1,'min="0.25" max="4" step="0.05"')+
      field('복습 시간 비율 (%)','review','number',g.review??0,'min="0" max="300"')+
      field('마지막 학습 위치','position','text',g.position,'maxlength="120"')+'</div>',
      v=>commit({op:'goal',...v,id:id||undefined,...Object.fromEntries(['total','done','sourceMinutes','daily','speed','review'].map(k=>[k,Number(v[k])]))}));
  }
  function subjectForm(id){
    const s=named(state().subjects,id)||{};
    form('과목',field('과목 이름','name','text',s.name,'required maxlength="80"')+
      select('색상','color',colors.map((c,i)=>option(c,['블루','네이비','퍼플','오렌지','틸','회색'][i],s.color===c)).join(''))+
      field('하루 목표 시간 (분)','target','number',s.target??0,'min="0" max="1440"')+field('중요도','weight','number',s.weight??1,'min="0" max="3"')+
      (id?'<label><input name="archived" type="checkbox" '+(s.archived?'checked':'')+'> 보관</label>':''),
      v=>commit({op:'subject',...v,id:id||undefined,target:Number(v.target),weight:Number(v.weight),archived:v.archived==='on'}));
  }
  function examForm(id){
    const x=named(state().exams,id)||{};
    form('시험 일정',field('시험 이름','title','text',x.title,'required')+field('시험일','date','date',x.date||selected,'required')+
      select('과목','subject',subjectOptions(x.subject))+(id?'<label><input name="archived" type="checkbox"> 보관</label>':''),
      v=>commit({op:'exam',...v,id:id||undefined,archived:v.archived==='on'}));
  }
  function settingsForm(){
    const s=state().settings;
    form('학습 환경','<div class="ap-fields">'+field('시작 시각','start','time',clock(s.start),'required')+
      field('학습 종료 시각','end','time',clock(Math.min(1439,s.end)),'required')+
      field('하루 최대 학습 시간 (분)','max','number',s.max,'required min="1" max="1440"')+
      field('최소 휴식 (분)','break','number',s.break,'required min="0" max="120"')+
      ['일','월','화','수','목','금','토'].map((day,i)=>field(day+'요일 가능 시간 (분)','day'+i,'number',s.weekday[i],'required min="0" max="1440"')).join('')+
      '</div>'+field('제외 날짜 (쉼표로 구분)','skip','text',s.skip.join(', '))+
      '<label><input type="checkbox" name="auto" '+(s.auto?'checked':'')+'> 자동 시간 재배치</label><p class="quiet">일정과 통계는 한국 시간으로 표시돼요. 고정 식사·휴식은 플래너에서 추가할 수 있어요.</p>',
      v=>commit({op:'settings',start:ctime(v.start),end:ctime(v.end),max:Number(v.max),break:Number(v.break),weekday:Array.from({length:7},(_,i)=>Number(v['day'+i])),skip:v.skip.split(',').map(x=>x.trim()).filter(Boolean),auto:v.auto==='on'}));
  }
  function progressForm(p,finish=false){
    const active=state().active;
    form(finish?'집중 기록 확인':'학습 진도 기록',
      (p.amount?field('이번에 완료한 분량 ('+esc(p.unit)+')','quantity','number',0,'min="0" max="'+remaining(p)+'"'):'')+
      carryMarkup(p)+field('마지막 학습 위치','position','text',p.position??'','maxlength="120" placeholder="예: 82페이지"')+
      '<label><input type="checkbox" name="complete"> 계획 완료</label>'+
      (finish?field('메모','memo','text','','maxlength="500"')+(now()-active.started>8*3600000?field('실제 종료 시각 (이 기기의 시간대)','end','datetime-local'):'')+
      select('이후','next',option('','종료')+option('auto','다음 추천 학습')+state().plans.filter(x=>x.id!==p.id&&x.date===localToday()&&x.kind==='study'&&['pending','partial'].includes(x.status)).map(x=>option(x.id,esc(x.title))).join('')):''),
      v=>commit({op:finish?'finish':'progress',id:p.id,session:active?.id,quantity:Number(v.quantity||0),position:v.position,
        complete:v.complete==='on',next:v.next,memo:v.memo,end:v.end?new Date(v.end).getTime():undefined}));
  }
  function focusCommand(op,extra={}){
    const a=state().active;
    if(op==='finish'&&now()-a.started>8*3600000){progressForm(named(state().plans,a.plan),true);return;}
    void commit({op,session:a.id,...extra});
  }
  function drawController(){
    const box=document.querySelector('#ap-controller');
    if(!box||!packet)return;
    const a=state().active;
    box.innerHTML=(pending&&!busy?'<p>전송이 끊긴 변경이 있어요. '+action('다시 전송','retry')+'</p>':'')+
      (a?'<strong>'+esc(a.title)+'</strong> <span data-ap-clock></span> <span>'+(!a.running?'휴식 중':'집중 중')+'</span>'+
      '<div class="ap-actions">'+action(a.running?'잠시 휴식':'공부 재개',a.running?'pause':'resume')+
      action('다음 학습','next')+action('집중 화면','focus-page')+action('종료','end')+'</div>':'');
    box.hidden=!box.textContent;
    tick();
  }
  function tick(){
    const a=packet?.state.active;
    if(!a)return;
    const ms=elapsed(a,now());
    document.querySelectorAll('[data-ap-clock]').forEach(el=>{
      if(!a.running&&a.mode==='pomodoro'&&a.pausedAt!==null){
        el.textContent='휴식 '+duration(Math.max(0,300000-(now()-a.pausedAt)));
        return;
      }
      el.textContent=a.target?duration(Math.max(0,a.target-ms))+(ms>=a.target?' · 목표 시간 도달':''):duration(ms);
    });
  }
  function carryMarkup(p){
    const pointer=p.position||named(state().goals,p.goal)?.position;
    if(!pointer)return '';
    const next=pointer.match(/^(\d{1,7})\s*(강|페이지|번|챕터)$/u);
    return '<p class="quiet">지난 학습 · '+esc(pointer)+(next?' · '+(Number(next[1])+1)+next[2]+'부터 이어가기':'')+'</p>';
  }
  function planDetail(id){
    const p=named(state().plans,id);
    if(!p)return;
    const active=state().active?.plan===id;
    modal(p.title,'<p class="quiet">'+subjectName(p.subject)+' · '+dateLabel(p.date)+' · '+p.minutes+'분'+(p.estimated?' 예상':'')+
      (p.amount?' · '+p.done+' / '+p.amount+' '+esc(p.unit):'')+'</p>'+
      carryMarkup(p)+(p.memo?'<p class="ap-note">'+esc(p.memo)+'</p>':'')+
      '<div class="ap-actions ap-detail-actions">'+(active?action('집중 화면','open-focus'):action('계획 수정','plan',id))+
      (!active&&p.kind==='study'&&p.status!=='done'?action('진도 기록','progress',id):'')+
      (!active&&!p.fixed&&p.status!=='done'?action('다른 날짜로 이동','move',id):'')+
      (!active?action('계획 삭제','archive',id):'')+'</div>');
  }
  function planRow(p,time,isNext){
    const active=state().active;
    const running=active?.plan===p.id;
    const color=named(state().subjects,p.subject)?.color||'blue';
    const subject=p.kind==='break'?(/아침|점심|저녁|식사|휴식/u.test(p.title)?'휴식':'고정 일정'):subjectName(p.subject);
    const actual=state().sessions.filter(s=>s.plan===p.id).reduce((total,s)=>total+minutesOn(s,selected,zone()),0);
    const done=p.status==='done', highlight=running||isNext;
    const canStart=!active&&p.date<=localToday()&&p.kind==='study'&&['pending','partial'].includes(p.status);
    const classes=['ap-plan-line','ap-color-'+color,done?'is-done':'',highlight?'is-highlight':'',p.kind==='break'?'is-break':''].join(' ');
    return '<li class="'+classes+'" draggable="'+(!p.fixed&&['pending','partial'].includes(p.status)&&p.kind==='study'&&!running)+'" data-plan="'+p.id+'">'+
      '<button class="ap-plan-detail" type="button" data-study-op="detail" data-id="'+p.id+'">'+
      '<span class="ap-state"><span class="ap-sr">'+(running?'집중 중':status[p.status]||'미완료')+(p.fixed?' · 고정':'')+'</span>'+(done?I('check'):p.fixed?lockIcon:'')+'</span>'+
      '<span class="ap-plan-time">'+esc(time)+'</span><span class="ap-plan-info"><span class="ap-subject">'+subject+'</span> <strong>'+esc(p.title)+'</strong></span>'+
      '<span class="ap-plan-length">'+(running?'<span data-ap-clock></span>':actual?timeLabel(actual):p.minutes+'분')+'</span></button>'+
      (canStart?iconButton('공부 시작 · '+esc(p.title),I('radarPlay'),'start',p.id):running?iconButton(active.running?'잠시 휴식':'공부 재개',I('clock'),active.running?'pause':'resume'):'<span class="ap-plan-space"></span>')+'</li>';
  }
  function weeklyGoals(goal,days){
    const totals=new Map();
    for(const item of days){
      const monday=shiftDay(item.date,-((new Date(item.date).getUTCDay()+6)%7));
      totals.set(monday,(totals.get(monday)??0)+item.amount);
    }
    return '<details><summary>주간 배분 보기</summary><ul>'+[...totals].map(([week,total])=>
      '<li>'+dateLabel(week)+' 주간 · '+total+' '+esc(goal.unit)+'</li>').join('')+'</ul></details>';
  }
  function goalCards(){
    const goals=[...state().goals].sort((a,b)=>Number(a.done>=a.total)-Number(b.done>=b.total));
    return goals.map(g=>{
      const p=pace(state(),g,now());
      return '<article class="ap-row"><div><strong>'+esc(g.title)+'</strong><p class="quiet">'+g.done+'/'+g.total+' '+esc(g.unit)+(g.done>=g.total?' · 완료':' · 진행 중')+' · 예상 '+p.minutes+'분 · 마감 '+g.due+'</p>'+
        '<p>'+ (p.unallocated?'배치 가능 시간이 '+p.shortMinutes+'분 부족해요. 마감일이나 가능 시간을 조정해 보세요.':('예상 완료 '+(p.end??'—')))+' · 하루 평균 '+p.neededPerDay+' '+esc(g.unit)+'</p>'+
        (p.days.length?'<details><summary>일일 배분 보기</summary><ul>'+p.days.map(d=>'<li>'+d.date+' · '+d.amount+' '+esc(g.unit)+' · '+d.minutes+'분</li>').join('')+'</ul></details>'+weeklyGoals(g,p.days):'')+'</div>'+
        '<div class="ap-actions">'+action('수정','goal',g.id)+(p.days.length?action('학습 계획으로 배치','pace',g.id,true):'')+'</div></article>';
    }).join('')||'<p class="quiet">목표량과 마감일을 입력하면 학습량을 나눠 드려요.</p>';
  }
  function timeline(slots){
    const begin=Math.min(state().settings.start,...slots.map(x=>x.start));
    const end=Math.max(state().settings.end,...slots.map(x=>x.end));
    const startHour=Math.floor(begin/60)*60, columns=Math.max(1,Math.ceil((end-startHour)/60));
    const marker=selected===localToday()?minuteAt(now(),zone()):null;
    const distance=m=>Math.max(0,Math.min(100,(m-startHour)/(columns*60)*100));
    return '<div class="ap-time-axis" aria-label="시간대별 배치">'+Array.from({length:columns},(_,i)=>
      '<button type="button" data-hour="'+(startHour+i*60)+'" data-drop-day="'+selected+'" class="ap-hour" aria-label="'+clock(startHour+i*60)+'에 계획 추가">'+clock(startHour+i*60)+'</button>').join('')+
      slots.map(({p,start,end})=>'<span class="ap-block '+(p.fixed?'ap-block-fixed':'')+'" style="left:'+distance(start)+'%;width:'+(distance(end)-distance(start))+'%" title="'+esc(p.title)+' '+clock(start)+'"></span>').join('')+
      (marker!==null&&marker>=startHour&&marker<startHour+columns*60?'<i class="ap-now-line" style="left:'+distance(marker)+'%" aria-label="현재 시각"></i>':'')+'</div>';
  }
  function management(){
    const exams=state().exams.filter(x=>!x.archived).sort((a,b)=>a.date.localeCompare(b.date));
    modal('플래너 관리','<div class="ap-actions">'+action('과목 추가','subject')+action('시험 추가','exam')+
      action('학습 환경 설정','settings')+'</div>'+
      (state().subjects.length?section('과목',state().subjects.map(s=>action(esc(s.name)+(s.archived?' (보관)':''),'subject',s.id)).join(' ')):'')+
      (exams.length?section('시험 일정',exams.map(x=>action(esc(x.title)+' · '+dateLabel(x.date),'exam',x.id)).join(' ')):''));
  }
  function plannerNotices(projection,dayPlans){
    const recoverable=recovery(state(),now());
    const shift=projection.slots.reduce((max,{p,start})=>!p.fixed&&p.start!==null?Math.max(max,Math.abs(start-p.start)):max,0);
    const warnings=[];
    if(projection.pending.length&&selected>=localToday())warnings.push(['배치하지 못한 계획 '+projection.pending.length+'개가 있어요.','고정 일정과 학습 가능 시간을 확인해 주세요.',action('재배치 확인','recovery',selected)]);
    if(recoverable.moves.length)warnings.push(['미완료 학습 '+recoverable.moves.length+'개를 재배치할 수 있어요.','학습 가능한 날짜에 나눠 배치합니다.',action('확인','recovery')]);
    else if(recoverable.unresolved.length)warnings.push(['미완료 학습을 배치할 시간이 부족해요.','가능 시간을 늘리거나 마감일을 확인해 주세요.',action('확인','recovery')]);
    if(scheduleNotice||shift)warnings.push([scheduleNotice||'이후 학습 일정이 최대 '+shift+'분 조정되었어요.','고정 일정과 휴식은 유지합니다.',state().undo?.length?action('되돌리기','undo'):action('조정 저장','flow')]);
    const risk=state().goals.filter(g=>g.done<g.total).find(g=>pace(state(),g,now()).unallocated>0);
    if(risk)warnings.push(['목표일까지 학습 시간이 부족해요.',esc(risk.title),action('목표 보기','view','goals')]);
    const exam=state().exams.find(e=>!e.archived&&e.date===selected);
    if(exam&&dayPlans.length===0)warnings.push(['선택한 날짜에 시험이 있어요.',esc(exam.title),action('시험 보기','exam',exam.id)]);
    const row=([title,message,cta])=>'<div class="ap-notice-row"><span class="ap-notice-icon">'+I('refresh')+'</span><div><strong>'+title+'</strong><p class="quiet">'+message+'</p></div>'+cta+'</div>';
    return warnings.length?'<aside class="ap-notice" aria-label="학습 일정 안내">'+row(warnings[0])+
      (warnings.length>1?'<details><summary>안내 '+(warnings.length-1)+'개 더 보기</summary>'+warnings.slice(1).map(row).join('')+'</details>':'')+'</aside>':'';
  }
  function activityCard(summary){
    const percent=summary.total?Math.round(summary.done/summary.total*100):null;
    return '<section class="panel ap-card"><h2>'+(selected===localToday()?'오늘의 학습':'선택 날짜 학습')+'</h2>'+
      '<div class="ap-activity"><div class="ap-donut" style="--ap-value:'+(percent??0)+'%" role="img" aria-label="'+(percent===null?'계획 없음':'계획 완료율 '+percent+'%')+'"><strong>'+(percent===null?'—':percent+'%')+'</strong></div>'+
      '<dl><div><dt>'+I('clock')+' 순공 시간</dt><dd>'+timeLabel(summary.today)+'</dd></div>'+
      '<div><dt>'+I('check')+' 완료한 계획</dt><dd>'+summary.done+' / '+summary.total+'</dd></div></dl></div></section>';
  }
  function nextCard(recommendation,scheduled){
    if(selected>localToday())return '<section class="panel ap-card ap-next"><h2>예정 학습</h2>'+
      (scheduled?'<div class="ap-next-info"><div class="ap-next-icon">'+I('book')+'</div><div><strong>'+subjectName(scheduled.p.subject)+' · '+esc(scheduled.p.title)+
        '</strong><p class="quiet">'+clock(scheduled.start)+' · '+scheduled.p.minutes+'분</p></div></div>':'<p class="quiet">이 날짜에 배치된 학습이 없어요.</p>')+'</section>';
    const active=state().active;
    if(active)return '<section class="panel ap-card ap-next"><h2>현재 집중</h2>'+
      '<div class="ap-next-info"><div class="ap-next-icon">'+I('clock')+'</div><div><strong>'+subjectName(active.subject)+' · '+esc(active.title)+'</strong><p class="quiet" data-ap-clock></p></div></div>'+
      '<div class="ap-actions">'+action(active.running?'휴식':'재개',active.running?'pause':'resume')+
      action('완료 후 다음','complete-next','',true)+action('다음 학습','next')+'</div></section>';
    return '<section class="panel ap-card ap-next"><h2>다음 학습</h2>'+
      (recommendation?'<div class="ap-next-info"><div class="ap-next-icon">'+I('book')+'</div><div><strong>'+subjectName(recommendation.subject)+' · '+esc(recommendation.title)+'</strong><p class="quiet">예상 '+recommendation.minutes+'분</p></div>'+
      action(I('radarPlay')+' 공부 시작','start',recommendation.id,true)+'</div>'+
      '<details class="ap-next-more"><summary>추천 상세</summary><p class="quiet">학습 가능 시간, 마감일, 우선순위를 반영했어요.</p>'+carryMarkup(recommendation)+
      '<div class="ap-actions">'+action('다른 학습','skip',recommendation.id)+action('나중에','later',recommendation.id)+action('추천 제외','exclude',recommendation.id)+'</div></details>':
      '<p class="quiet">지금 추천할 학습이 없어요.</p>')+'</section>';
  }
  function goalsCard(){
    const g=state().goals.find(item=>item.done<item.total);
    if(!g)return '<section class="panel ap-card"><h2>진행 중인 목표</h2><div class="ap-card-empty"><p class="quiet">등록된 목표가 없어요.</p>'+action('목표 추가','goal')+'</div></section>';
    const percent=Math.round(g.done/g.total*100);
    const projection=pace(state(),g,now());
    return '<section class="panel ap-card"><div class="ap-card-head"><h2>진행 중인 목표</h2>'+action('전체 보기','view','goals')+'</div>'+
      '<button type="button" class="ap-goal-summary" data-study-op="goal" data-id="'+g.id+'"><span class="ap-next-icon">'+I('book')+
      '</span><span><strong>'+esc(g.title)+'</strong><span class="ap-progress" role="progressbar" aria-label="진행 중인 목표 달성률" aria-valuenow="'+percent+'"><i style="width:'+percent+'%"></i></span>'+
      '<small>'+g.total+esc(g.unit)+' 중 '+g.done+esc(g.unit)+' 완료'+(projection.end?' · 예상 완료일 '+dateLabel(projection.end):' · 계획 시간 확인')+'</small></span><b>'+percent+'%</b></button></section>';
  }
  function effectiveSlots(dayPlans,projection){
    const projected=new Map(projection.slots.map(slot=>[slot.p.id,slot]));
    return dayPlans.map(p=>{
      const actual=state().sessions.filter(s=>s.plan===p.id&&minutesOn(s,selected,zone())>0);
      const actualStart=actual.length?minuteAt(Math.min(...actual.map(s=>s.started)),zone()):null;
      const lastEnd=actual.length?Math.max(...actual.map(s=>s.ended)):null;
      if(p.status==='done'&&actual.length&&p.start===null)return {p,start:actualStart,end:dayAt(lastEnd,zone())===selected?minuteAt(lastEnd,zone()):1440};
      return ((!state().settings.auto||restoredDate===selected)&&!p.fixed?null:projected.get(p.id))??
        {p,start:p.start,end:p.start===null?null:p.start+p.minutes};
    }).sort((a,b)=>(a.start??1500)-(b.start??1500));
  }
  function dayView(){
    const scheduled=selected>localToday()?scheduledPlan(state(),selected,now()):null;
    const recommendation=selected===localToday()?nowPlan(state(),now(),skip):scheduled?.p;
    const projection=flow(state(),selected,now());
    const summary=stats(state(),selected);
    const dayPlans=state().plans.filter(p=>p.date===selected&&p.status!=='archived');
    const title=selected===localToday()?'오늘의 계획':dateLabel(selected)+' 계획';
    const dayRows=effectiveSlots(dayPlans,projection).map(({p,start,end})=>
      planRow(p,start===null?'미배치':clock(start)+' – '+clock(end),recommendation?.id===p.id));
    return plannerNotices(projection,dayPlans)+'<div class="ap-planner-layout"><section class="panel ap-card ap-day-plan">'+
      '<div class="ap-card-head ap-day-head"><div><h2>'+title+'</h2><span class="quiet">'+summary.done+' / '+summary.total+' 완료</span></div>'+
      '<div class="ap-day-tools"><button type="button" class="ap-switch" role="switch" aria-label="자동 조정" aria-checked="'+state().settings.auto+'" data-study-op="auto">자동 조정 <i></i></button>'+
      '<details class="ap-menu"><summary aria-label="계획 더보기">···</summary><div>'+action('시간대별 보기','timeline')+action('배치 적용','flow')+
      (state().undo?.length?action('최근 배치 되돌리기','undo'):'')+action('과목·시험 관리','manage')+action('학습 환경 설정','settings')+'</div></details></div></div>'+
      (dayRows.length?'<ol id="ap-plan-list" class="ap-plan-list">'+dayRows.join('')+'</ol>':'<div class="ap-empty"><p>아직 등록된 학습 계획이 없어요.</p></div>')+
      '<div class="ap-add-bottom">'+action(I('plus')+' 학습 계획 추가','add','ai')+'</div></section>'+
      '<aside class="ap-right">'+activityCard(summary)+nextCard(recommendation,scheduled)+goalsCard()+'</aside></div>';
  }
  function planner(){
    return '<div class="ap-redesign"><div class="pagehead ap-planner-heading"><div><h1>플래너</h1><p class="sub">공부에만 집중하세요. 계획은 DAYLINE이 관리합니다.</p></div>'+
      action(I('plus')+' 계획 추가','add','ai',true)+'</div>'+
      '<div class="ap-navigation"><div class="ap-date-nav">'+iconButton('이전 날짜',I('prev'),'prev')+
      '<label class="ap-date-label">'+I('events')+'<span>'+dateLabel(selected)+'</span><input aria-label="기준 날짜" type="date" data-ap-date value="'+selected+'"></label>'+
      iconButton('다음 날짜',I('next'),'forward')+action('오늘','today')+'</div>'+
      '<div class="ap-segments" role="group" aria-label="보기 방식">'+
      ['day','week','month','goals'].map((v,i)=>tab(['일간','주간','월간','장기 목표'][i],'view',v,view===v)).join('')+'</div></div>'+
      (view==='day'?dayView():view==='goals'?section('장기 목표',goalCards()+action('목표 추가','goal','',true)):renderPlannerCalendar({state:state(),view,selected,esc,subjectName}))+'</div>';
  }
  function focus(){
    const a=state().active;
    if(a)return '<div class="pagehead"><h1>집중</h1>'+action(fullscreen?'집중 화면 닫기':'전체 화면','fullscreen')+'</div>'+
      section(esc(a.title),'<p class="ap-time" data-ap-clock></p>'+
      (now()-a.started>8*3600000?'<p>오래 진행된 세션이에요. 기록에서 실제 종료 시간을 확인해 주세요.</p>':'')+
      '<div class="ap-actions">'+action(a.running?'잠시 휴식':'공부 재개',a.running?'pause':'resume')+action('완료 및 다음 과목','complete-next','',true)+
      action('다음 과목으로 이동','next')+action('진도 저장·과목 변경','end')+action('연기','defer')+action('오늘의 학습 종료','stop')+'</div>');
    return '<div class="pagehead"><h1>집중</h1></div>'+section('공부 시작','<form data-focus class="ap-form">'+
      select('학습 계획', 'plan', state().plans.filter(p=>p.date===localToday()&&p.kind==='study'&&['pending','partial'].includes(p.status)).map(p=>option(p.id,esc(p.title))).join(''))+
      select('타이머','mode',option('continuous','연속 집중',true)+option('stopwatch','스톱워치')+option('countdown','카운트다운')+option('pomodoro','포모도로'))+
      field('카운트다운·포모도로 길이 (분)','length','number',25,'min="1" max="720"')+
      (state().plans.some(p=>p.date===localToday()&&p.kind==='study'&&['pending','partial'].includes(p.status))?'<button class="btn" type="submit">공부 시작</button>':action('플래너 열기','planner-page'))+'</form>');
  }
  function analytics(){
    const a=stats(state(),selected);
    const periods=['today','week','month'].map((key,i)=>section(['오늘 순공','최근 7일 순공','이달 순공'][i],'<strong>'+Math.floor(a[key]/60000)+'분</strong>')).join('');
    return '<div class="pagehead"><h1>학습 분석</h1>'+field('기준 날짜','date','date',selected,'data-ap-date')+'</div><div class="ap-summary">'+periods+'</div>'+
      section('오늘의 목표와 기록','<p>완료율 '+(a.total?Math.round(a.done/a.total*100):0)+'% · 계획 '+a.planned+'분 · 실제 '+Math.floor(a.today/60000)+'분 · 연속 '+a.streak+'일</p>'+
      Object.entries(a.subjects).map(([id,ms])=>'<p>'+subjectName(id)+' · '+Math.floor(ms/60000)+'분'+(named(state().subjects,id)?.target?' / 목표 '+named(state().subjects,id).target+'분':'')+'</p>').join(''))+
      section('최근 집중 기록',state().sessions.slice(-15).reverse().map(s=>'<div class="ap-row"><strong>'+esc(s.title)+'</strong><span>'+dayAt(s.started)+' · '+duration(s.ms)+' · 휴식 '+duration(s.rest)+'</span></div>').join('')||'<p>저장한 집중 기록이 없어요.</p>');
  }
  function martin(){
    return '<div class="pagehead"><h1>MARTIN Study</h1></div>'+section('학습 계획과 전략','<form data-quick data-martin>'+
      '<label class="field">MARTIN에게 요청<textarea name="input" required maxlength="3000" rows="3" placeholder="이번 주 학습 계획을 짜 줘"></textarea></label>'+
      '<div class="ap-actions"><button class="btn" value="ai">계획 초안 만들기</button><button class="minor" value="advice">학습 전략 묻기</button></div></form><div id="ap-reply" role="status"></div>');
  }
  const screens={'/study/planner':planner,'/study/focus':focus,'/study/analytics':analytics,'/study/martin':martin};
  function render(path,force=false){
    lastPath=screens[path]?path:null;
    main.classList.toggle('ap-planner-page',path==='/study/planner');
    if(!lastPath)return false;
    if(!packet){
      main.innerHTML='<p role="status">학습 데이터를 불러오는 중이에요.</p>';
      start().then(()=>{if(location.pathname===path)render(path,true);}).catch(e=>{
        if(location.pathname===path){main.innerHTML='<p>'+esc(e.message)+'</p>'+action('다시 불러오기','reload');}
      });
      return true;
    }
    if(force||screens[path]){
      const focused=document.activeElement;
      const op=main.contains(focused)?focused.dataset.studyOp:null;
      const id=focused?.dataset.id;
      const dateFocused=main.contains(focused)&&focused.matches('[data-ap-date]');
      main.innerHTML=screens[path]();
      if(dateFocused)main.querySelector('[data-ap-date]')?.focus({preventScroll:true});
      else if(op)main.querySelector('[data-study-op="'+CSS.escape(op)+'"][data-id="'+CSS.escape(id??'')+'"]')?.focus({preventScroll:true});
    }
    tick();
    return true;
  }
  function showDraft(result){
    const {items:draft,windows=[],timeZone}=result;
    let ready=false;
    if(!draft?.length)throw Error('입력에서 등록할 학습 계획을 찾지 못했어요.');
    const subjectChoices=p=>subjectOptions(p.subject||((p.subjectName&&p.kind!=='break')?'__new':null))+(!p.subject&&p.subjectName?option('__new',esc(p.subjectName)+' · 신규',true):'');
    const windowFields=windows.map((w,i)=>'<fieldset class="ap-draft-item"><legend>학습 가능 시간</legend><div class="ap-fields">'+
      field('날짜','windowDate'+i,'date',w.date,'required')+field('시작','windowStart'+i,'time',clock(w.start),'required')+
      field('종료','windowEnd'+i,'time',w.end===1440?'00:00':clock(w.end),'required')+'</div></fieldset>').join('');
    const fields=draft.map((p,i)=>'<fieldset class="ap-draft-item" data-draft-index="'+i+'"><legend class="ap-sr">계획 '+(i+1)+'</legend>'+
      '<div class="ap-draft-row"><div><strong data-draft-title>'+esc(p.title)+'</strong><p class="quiet" data-draft-meta></p></div>'+
      '<div class="ap-actions">'+action('수정','edit-draft',i)+'<label class="ap-keep"><input name="keep'+i+'" type="checkbox"'+(p.excluded?'':' checked')+'> 포함</label></div></div>'+
      '<div class="ap-fields" data-draft-editor hidden>'+field('제목','title'+i,'text',p.title,'maxlength="160"')+
      field('날짜','date'+i,'date',p.date,'required')+(p.kind==='break'?field('시작','start'+i,'time',clock(p.start),'required'):select('과목','subject'+i,subjectChoices(p))+(p.fixed?field('시작','start'+i,'time',clock(p.start),'required'):''))+
      select('연결 목표','goal'+i,goalOptions(p.goal))+field(p.estimated?'시간 (분, 예상값)':'시간 (분)','minutes'+i,'number',p.minutes,'min="1" max="720"')+
      field('학습량','amount'+i,'number',p.amount,'min="0"')+field('단위','unit'+i,'text',p.unit,'maxlength="16"')+
      (p.kind==='break'?'':select('우선순위','priority'+i,option(1,'보통',(p.priority??1)<=1)+option(2,'높음',p.priority===2)+option(3,'가장 높음',p.priority===3)))+
      (!p.fixed&&p.amount>1&&p.minutes>1?'<button type="button" class="minor" data-draft-split="'+i+'">나눠 배치</button>':'')+
      '</div></fieldset>').join('');
    function draftCommand(values,op){
      const items=draft.flatMap((p,i)=>{
        if(!values['keep'+i])return [];
        const subject=values['subject'+i];
        const minutes=Number(values['minutes'+i]);
        return [{...p,title:values['title'+i],date:values['date'+i],subject:subject==='__new'?null:subject,
          subjectName:subject==='__new'?p.subjectName:undefined,goal:values['goal'+i],minutes,
          estimated:p.estimated&&p.minutes===minutes,amount:Number(values['amount'+i]),unit:values['unit'+i],
          priority:Number(values['priority'+i]??1),start:p.fixed?ctime(values['start'+i]):p.start}];
      });
      return {op,items,timeZone,windows:windows.map((_w,i)=>({date:values['windowDate'+i],
        start:ctime(values['windowStart'+i]),end:ctime(values['windowEnd'+i])||1440}))};
    }
    form('학습 계획 확인',windowFields+fields+'<p class="quiet ap-draft-total" role="status"></p>',async values=>{
      if(!ready)throw Error('배치 확인이 끝난 뒤 다시 시도해 주세요.');
      const command=draftCommand(values,'quick-plan');
      if(!command.items.length)throw Error('등록할 계획을 선택해 주세요.');
      if(await commit(command))quickText='';
    },{label:'계획 추가'});
    const preview=dialog.querySelector('form');
    const summary=preview.querySelector('.ap-draft-total');
    const submit=preview.querySelector('button[type=submit]');
    let sequence=0,timer;
    function summarize(){
      const command=draftCommand(Object.fromEntries(new FormData(preview)),'preview-quick');
      const rows=[...preview.querySelectorAll('[data-draft-index]')];
      const included=[];
      for(const [i,row] of rows.entries()){
        const elements=preview.elements, p=draft[i];
        const selected=elements['keep'+i].checked;
        const length=Number(elements['minutes'+i].value)||0;
        const amount=Number(elements['amount'+i].value)||0;
        row.classList.toggle('is-excluded',!selected);
        row.querySelector('[data-draft-title]').textContent=elements['title'+i].value;
        const subject=elements['subject'+i]?.value;
        const label=p.kind==='break'?'고정 휴식':subject==='__new'?p.subjectName+' · 신규 과목':named(state().subjects,subject)?.name||'과목 미지정';
        const start=p.fixed?ctime(elements['start'+i].value):null;
        const base=label+' · '+elements['date'+i].value+' · '+(p.estimated&&length===p.minutes?'예상 ':'')+length+'분'+
          (start===null?'':' · '+clock(start)+'–'+clock(start+length))+(amount?' · '+amount+' '+elements['unit'+i].value:'');
        const meta=row.querySelector('[data-draft-meta]');
        meta.textContent=base;
        if(selected)included.push({meta,base,fixed:p.fixed});
      }
      const ticket=++sequence;
      clearTimeout(timer);
      submit.textContent='계획 '+command.items.length+'개 추가';
      submit.disabled=true;ready=false;
      if(!command.items.length){summary.textContent='등록할 계획을 선택해 주세요.';return;}
      summary.textContent='배치 가능 시간을 확인하고 있어요…';
      timer=setTimeout(async()=>{
        try{
          const {preview:allocation}=await call({revision:packet.revision,request:crypto.randomUUID(),command});
          if(ticket!==sequence||!preview.isConnected)return;
          allocation.rows.forEach((slot,i)=>{
            const row=included[i];
            if(!row.fixed)row.meta.textContent=row.base+(slot?' · '+clock(slot.start)+'–'+clock(slot.end):' · 미배치');
          });
          summary.textContent=allocation.days.map(d=>dateLabel(d.date)+' 가용 '+d.windowMinutes+'분 · 일일 한도 '+d.limit+'분 · 학습 '+d.requested+
            '분 · '+d.placed+'개 배치'+(d.unplaced?' · '+d.unplaced+'개 미배치'+(d.auto?' ('+d.shortage+'분)':' (자동 조정 꺼짐)'):'')).join(' / ')+
            (allocation.days.some(d=>d.unplaced)?' 날짜, 예상 시간 또는 우선순위를 수정해 다시 확인할 수 있어요.':'');
          submit.disabled=false;ready=true;
        }catch(error){if(ticket===sequence&&preview.isConnected)summary.textContent=error.message;}
      },180);
    }
    preview.addEventListener('click',event=>{
      const button=event.target.closest('[data-draft-split]');
      if(!button||!preview.reportValidity())return;
      const index=Number(button.dataset.draftSplit);
      if(draft[index].id||draft.length>=50)return;
      const values=Object.fromEntries(new FormData(preview));
      const all={...values};
      draft.forEach((_p,i)=>{all['keep'+i]='on';});
      const edited=draftCommand(all,'quick-plan');
      const p=edited.items[index];
      if(p.amount<2||p.minutes<2)return;
      const amount=Math.ceil(p.amount/2),minutes=Math.min(p.minutes-1,Math.ceil(p.minutes*amount/p.amount));
      edited.items.forEach((item,i)=>{item.excluded=!values['keep'+i];});
      edited.items.splice(index,1,
        {...p,title:p.title.slice(0,153)+' (1/2)',amount,minutes},
        {...p,title:p.title.slice(0,153)+' (2/2)',amount:p.amount-amount,minutes:p.minutes-minutes,date:shiftDay(p.date,1)});
      showDraft(edited);
    });
    preview.addEventListener('input',summarize);
    summarize();
  }
  const handlers={
    add:mode=>addPlan(mode||'ai'),detail:planDetail,manage:management,
    image:()=>dialog.querySelector('[data-ap-image]')?.click(),
    'remove-image':()=>{const input=dialog.querySelector('[data-ap-image]');input.value='';setAttachment(input);},
    'edit-draft':i=>{
      const editor=dialog.querySelector('[data-draft-index="'+i+'"] [data-draft-editor]');
      if(!editor)return;
      editor.hidden=!editor.hidden;
      if(!editor.hidden)editor.querySelector('input')?.focus();
    },
    auto:()=>commit({op:'settings',...state().settings,auto:!state().settings.auto}),
    'open-focus':()=>{dialog.close();navigate('/study/focus');},
    unplaced:()=>{const list=main.querySelector('#ap-plan-list');list?.scrollIntoView({block:'nearest'});list?.querySelector('button')?.focus();},
    timeline:()=>{
      const projection=flow(state(),selected,now());
      modal('시간대별 보기',timeline(projection.slots)+'<p class="quiet">시간대를 선택해 계획을 추가하거나 아래 항목을 끌어 놓으세요.</p>'+
        '<ol class="ap-plan-list">'+effectiveSlots(state().plans.filter(p=>p.date===selected&&p.status!=='archived'),projection)
          .map(({p,start,end})=>planRow(p,start===null?'미배치':clock(start)+' – '+clock(end),false)).join('')+'</ol>');
    },
    close:()=>dialog.close(),reload:()=>render(location.pathname),retry:()=>commit(null),
    archive:id=>{if(confirm('이 계획을 목록에서 삭제할까요? 실제 집중 기록은 유지돼요.'))void commit({op:'archive',id});},
    move:id=>{const p=named(state().plans,id);form('학습 일정 이동',field('날짜','date','date',p.date,'required')+field('시작 시각','start','time',p.start===null?'':clock(p.start)),v=>commit({op:'plans',items:[{...p,date:v.date,start:ctime(v.start)}]}));},
    plan:planForm,goal:goalForm,subject:subjectForm,exam:examForm,settings:settingsForm,
    progress:id=>progressForm(named(state().plans,id)),
    start:id=>commit({op:'start',plan:id}),pause:()=>focusCommand('pause'),resume:()=>focusCommand('resume'),
    stop:()=>focusCommand('finish'),next:()=>focusCommand('finish',{next:'auto'}),
    defer:()=>focusCommand('finish',{defer:true,next:'auto'}),
    end:()=>progressForm(named(state().plans,state().active.plan),true),
    'complete-next':()=>focusCommand('finish',{complete:true,next:'auto'}),
    'focus-page':()=>navigate('/study/focus'),'planner-page':()=>navigate('/study/planner'),
    exclude:id=>commit({op:'exclude',id}), later:id=>{skip.push(id);render(lastPath,true);},
    skip:id=>{skip.push(id);render(lastPath,true);},
    view:id=>{view=id;render(lastPath,true);},
    today:()=>{selected=localToday();render(lastPath,true);},
    pick:id=>{selected=id;view='day';render(lastPath,true);},
    prev:()=>step(-1),forward:()=>step(1),
    flow:()=>commit({op:'flow',date:selected}),undo:()=>commit({op:'undo'}),
    pace:id=>commit({op:'pace',id}),
    recovery:from=>{
      const r=recovery(state(),now(),from||undefined);
      form('복구 계획',r.moves.map(m=>'<label class="field"><span><input name="'+m.id+'" type="checkbox" checked> '+esc(named(state().plans,m.id).title)+' · '+m.from+' → '+m.date+'</span></label>'+field('배치할 날짜','date_'+m.id,'date',m.date,'required')).join('')+
        r.unresolved.map(p=>'<p class="quiet">'+esc(p.title)+' · 여유 시간이 부족해요.</p>').join(''),
        values=>{const ids=r.moves.filter(m=>values[m.id]).map(m=>m.id);if(ids.length)return commit({op:'recovery',from:from||undefined,ids,dates:Object.fromEntries(ids.map(id=>[id,values['date_'+id]]))});});
    },
    fullscreen:async()=>{
      try{
        if(document.fullscreenElement)await document.exitFullscreen();
        else if(main.requestFullscreen)await main.requestFullscreen();
        else main.classList.toggle('ap-fullscreen');
        fullscreen=Boolean(document.fullscreenElement)||main.classList.contains('ap-fullscreen');
        render(lastPath,true);
      }catch{toast('현재 브라우저에서 전체 화면을 열 수 없어요.');}
    },
    speech:()=>{
      const Voice=window.SpeechRecognition||window.webkitSpeechRecognition;
      if(!Voice)return;
      const recognition=new Voice();
      recognition.lang='ko-KR';
      recognition.onresult=event=>{const input=dialog.querySelector('[data-quick] textarea');if(input){input.value+=(input.value?' ':'')+event.results[0][0].transcript;quickText=input.value;}};
      recognition.onerror=()=>toast('음성 받아쓰기를 사용할 수 없어요.');
      try{recognition.start();}catch{toast('음성 받아쓰기를 시작할 수 없어요.');}
    },
  };
  function step(n){
    if(view==='month'){
      const d=new Date(selected.slice(0,7)+'-01T00:00Z');
      d.setUTCMonth(d.getUTCMonth()+n);selected=d.toISOString().slice(0,10);
    }else selected=shiftDay(selected,n*(view==='week'?7:1));
    render(lastPath,true);
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-study-op]');
    if(b&&handlers[b.dataset.studyOp])void handlers[b.dataset.studyOp](b.dataset.id);
    const hour=e.target.closest('[data-hour]');
    if(hour)planForm('',{date:hour.dataset.dropDay,start:Number(hour.dataset.hour)});
  });
  main.addEventListener('change',e=>{
    if(e.target.matches('[data-ap-date]')&&e.target.value){selected=e.target.value;restoredDate=null;scheduleNotice='';render(lastPath,true);}
  });
  function setAttachment(input){
    const panel=input.form.querySelector('[data-ap-attachment]');
    const file=input.files[0];
    panel.hidden=!file;
    panel.querySelector('[data-ap-filename]').textContent=file?.name??'';
    panel.querySelector('input[type=checkbox]').checked=false;
  }
  dialog.addEventListener('change',event=>{if(event.target.matches('[data-ap-image]'))setAttachment(event.target);});
  document.addEventListener('submit',async e=>{
    const target=e.target;
    if(!target.matches('[data-quick],[data-focus]'))return;
    e.preventDefault();
    const data=Object.fromEntries(new FormData(target));
    if(target.matches('[data-focus]')){if(data.plan)await commit({op:'start',...data,length:Number(data.length)});return;}
    const b=e.submitter, mode=b?.value||'local';
    const inModal=target.hasAttribute('data-ap-dialog');
    const controls=[...target.querySelectorAll('button,input,textarea')].filter(el=>!el.disabled);
    if(inModal){
      controls.forEach(el=>el.disabled=true);
      if(b)b.textContent='계획 생성 중…';
      dialog.querySelector('.modalerror').textContent='';
    }else if(b)b.disabled=true;
    try{
      const file=target.querySelector('[data-ap-image]')?.files?.[0];
      if(file&&mode!=='ai')throw Error('이미지를 분석하려면 MARTIN으로 분석을 선택해 주세요.');
      if(file&&data.reviewed!=='on')throw Error('사진의 전송 범위를 먼저 확인해 주세요.');
      const image=file?await jpeg(file):undefined;
      const result=await aiCall({input:data.input,mode,request:crypto.randomUUID(),image,reviewed:!!image,date:selected,timeZone:zone()});
      if(result.reply){const reply=main.querySelector('#ap-reply');if(reply)reply.textContent=result.reply;}
      else if(target.isConnected&&result.goal)goalForm('',result.goal);
      else if(target.isConnected)showDraft(result);
    }catch(error){
      if(inModal&&target.isConnected){
        dialog.querySelector('.modalerror').textContent=error.message;
        if(!target.querySelector('[data-ap-image]').files.length&&mode==='ai'&&data.input.trim())target.querySelector('.ap-local-options').open=true;
      }else toast(error.message);
    }finally{
      if(inModal){
        controls.forEach(el=>el.disabled=false);
        if(b)b.textContent=b.value==='local'?'AI 없이 초안 만들기':'계획 생성';
      }else if(b)b.disabled=false;
    }
  });
  function movePlan(id,target){
    const p=named(state().plans,id);
    if(p&&!p.fixed)void commit({op:'plans',items:[{...p,date:target.dataset.dropDay,start:target.dataset.hour===undefined?null:Number(target.dataset.hour)}]});
  }
  let touch;
  document.addEventListener('touchstart',event=>{
    const row=event.target.closest('[data-plan][draggable="true"]');
    if(!row||event.target.closest('input,a,button:not(.ap-plan-detail)')||event.touches.length!==1)return;
    touch={id:row.dataset.plan,x:event.touches[0].clientX,y:event.touches[0].clientY};
    touch.timer=setTimeout(()=>{if(touch)touch.ready=true;},280);
  },{passive:true});
  document.addEventListener('touchmove',event=>{
    if(!touch||event.touches.length!==1)return;
    const t=event.touches[0];
    if(touch.ready){if(event.cancelable)event.preventDefault();}
    else if(Math.hypot(t.clientX-touch.x,t.clientY-touch.y)>8){clearTimeout(touch.timer);touch=null;}
  },{passive:false});
  function finishTouch(event){
    if(!touch)return;
    const {id,ready,timer}=touch;
    touch=null;clearTimeout(timer);
    if(!ready||event.type==='touchcancel')return;
    const point=event.changedTouches[0];
    const drop=document.elementFromPoint(point.clientX,point.clientY)?.closest('[data-drop-day]');
    if(drop){if(event.cancelable)event.preventDefault();movePlan(id,drop);}
  }
  document.addEventListener('touchend',finishTouch);
  document.addEventListener('touchcancel',finishTouch);
  document.addEventListener('dragstart',e=>{
    const item=e.target.closest('[data-plan][draggable="true"]');
    if(item)e.dataTransfer.setData('text/plain',item.dataset.plan);
  });
  document.addEventListener('dragover',e=>{if(e.target.closest('[data-drop-day]'))e.preventDefault();});
  document.addEventListener('drop',e=>{
    const target=e.target.closest('[data-drop-day]');
    if(!target)return;
    e.preventDefault();
    movePlan(e.dataTransfer.getData('text/plain'),target);
  });
  function search(){
    if(!packet){toast('학습 정보를 불러오는 중이에요.');return;}
    modal('학습 검색','<label class="field">검색어<input id="ap-search" type="search" maxlength="120" placeholder="학습 계획, 과목, 시험"></label><div id="ap-search-results" aria-live="polite"></div>');
    const field=dialog.querySelector('#ap-search');
    field.oninput=()=>{
      const q=field.value.trim().toLocaleLowerCase();
      const rows=[...state().plans.filter(p=>p.status!=='archived').map(p=>[p.title,'plan',p.id]),
        ...state().subjects.filter(s=>!s.archived).map(s=>[s.name,'subject',s.id]),
        ...state().exams.filter(e=>!e.archived).map(e=>[e.title,'exam',e.id])];
      const matches=q?rows.filter(([name])=>name.toLocaleLowerCase().includes(q)).slice(0,25):[];
      dialog.querySelector('#ap-search-results').innerHTML=matches.map(([name,op,id])=>action(esc(name),op,id)).join(' ')||(q?'<p>검색 결과가 없어요.</p>':'');
    };
    field.focus();
  }
  const controller=document.createElement('aside');
  controller.id='ap-controller';controller.hidden=true;controller.setAttribute('aria-label','집중 세션');
  document.body.append(controller);
  try{pending=JSON.parse(localStorage.getItem(recoveredKey)||'null');}catch{}
  let started;
  function start(){
    if(!started)started=load().catch(e=>{started=null;throw e;});
    return started;
  }
  setInterval(tick,1000);
  setInterval(()=>{
    if(document.hidden||busy||dialog.open)return;
    void load().then(()=>{
      if(lastPath==='/study/planner'&&view==='day'&&selected===localToday()&&!main.contains(document.activeElement)&&!main.querySelector('details[open]'))render(lastPath,true);
    }).catch(()=>{});
  },45000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!busy)void load().catch(()=>{});});
  addEventListener('online',()=>{if(pending&&!busy)void commit(null);});
  void start().then(()=>{if(pending)void commit(null);}).catch(()=>{});
  return {render,command:commit,packet:()=>packet,settings:settingsForm,openPlan:()=>addPlan(), search,
    async showProposal(proposal){await load();if(proposal.recovery)handlers.recovery();else if(proposal.goal)goalForm('',proposal.goal);else showDraft(proposal);}
  };
}
