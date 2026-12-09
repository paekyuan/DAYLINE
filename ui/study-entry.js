import {setupPlanning} from './study-planner.js?v=study-martin-1';
import {dayAt, nowPlan, recovery, stats} from './planning-engine.js?v=reliability-1';
import {accountSession,api,mountSwitcher,trackService} from './platform-client.js?v=3';
import {studyPages,studyRoutes,studyMartin,studySettings} from './platform-services.js?v=2';
import {studyCatalog,studyLayout} from './study-widgets.js?v=3';
import {createWidgets} from './widget-controls-weather.js?v=adaptive';
import {accountProfile} from './account-profile.js?v=study-refinement';
import {notificationMenu} from './dashboard-notifications.js?v=service-flags';
import {setupChat,martinProfileLogo} from './chat.js?v=study-martin-1';
import {I} from './dayline-icons.js';

const $=(selector)=>document.querySelector(selector);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const selfSettings='/api/study/settings';
const navIcons=['dashboard','events','clock','customers','pulse','assistant'];
const dialog=$('#dialog');
const main=$('#main');
const today=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',weekday:'short'});
let session,remember,chat,packet,toastTimer,widgetDesk,planning,weatherPacket,weatherPending,cardPacket,cardValues,writing=false;

function toast(message){
  clearTimeout(toastTimer);
  $('#toast').textContent=message;
  toastTimer=setTimeout(()=>{$('#toast').textContent='';},4200);
}
function modal(title,content){
  dialog.innerHTML='<div class="modalhead"><h2 id="modalTitle">'+esc(title)+'</h2><button class="iconbtn" type="button" aria-label="닫기">'+I('close')+'</button></div><div class="modalbody">'+content+'<p role="alert" class="modalerror"></p></div>';
  dialog.setAttribute('aria-labelledby','modalTitle');
  dialog.querySelector('.modalhead button').onclick=()=>dialog.close();
  if(!dialog.open)dialog.showModal();
}
const call=(path,value)=>api(path,{owner:session.id,service:'study',value});
const current=()=>studyRoutes.find(page=>page.path===location.pathname)??studyPages[0];
const blocked=()=>writing||widgetDesk?.hasPendingChanges()||dialog.open||chat?.hasPendingChanges();

function navigate(path){
  if(blocked()){
    toast('편집을 저장하거나 닫은 뒤 이동해 주세요.');
    return;
  }
  document.body.classList.remove('menu');
  if(location.pathname===path)return;
  history.pushState(null,'',path);
  void remember(path,false);
  render();
  scrollTo(0,0);
  main.focus({preventScroll:true});

}
function redrawProfile(){
  $('#study-profile-sidebar').innerHTML=profile.button();
  $('#study-profile-mobile').innerHTML=profile.button(true);
  profile.renderControls();
  chat?.refreshAvatar();
}
const profile=accountProfile({
  api:(path,options)=>call('/api/study/profile',options?.body?JSON.parse(options.body):undefined),
  account:()=>session,escape:esc,icon:I,modal,dialog,redraw:redrawProfile,usage:()=>chat.openUsage(),
  settings:()=>navigate(studySettings.path),martinLogo:martinProfileLogo(),serviceLabel:'DAYLINE Study',preferencesEnabled:false,
});
const notifications=notificationMenu({icon:I,account:()=>session,service:'study'});

function chrome(){
  const nav=(page,glyph)=>'<button type="button" class="nav" data-study-path="'+page.path+'">'+I(glyph)+page.label+'</button>';
  $('#sidebar').innerHTML='<div class="account-sidebar-scroll"><nav aria-label="주 메뉴"><div class="navgroup">'+
    [...studyPages,{...studyMartin,label:'AI 어시스턴트'}].map((page,index)=>nav(page,navIcons[index])).join('')+
    '</div><div class="railfoot"><div class="navgroup">'+nav(studySettings,'settings')+'</div></div></nav></div><div id="study-profile-sidebar"></div>';
  $('#topbar').innerHTML='<button class="iconbtn mobile" type="button" aria-label="메뉴 열기" aria-controls="sidebar" aria-expanded="false">'+I('menu')+'</button><div id="study-switcher"></div>'+
    '<button class="global-search study-search" type="button" aria-label="학습 검색">'+I('search')+'<span>학습 계획, 과목, 시험 검색</span></button><div class="identity"><div id="study-profile-mobile"></div></div>';
  $('#topbar .identity').append(notifications.root);
  $('.study-search').onclick=()=>planning.search();
  const menuButton=$('#topbar .mobile');
  const close=()=>{document.body.classList.remove('menu');menuButton.setAttribute('aria-expanded','false');};
  menuButton.onclick=()=>menuButton.setAttribute('aria-expanded',String(document.body.classList.toggle('menu')));
  $('#shade').onclick=close;
  $('#sidebar').onclick=event=>{
    const button=event.target.closest('[data-study-path]');
    if(button){close();navigate(button.dataset.studyPath);}
  };
  document.addEventListener('keydown',event=>{if(event.key==='Escape')close();});
  mountSwitcher($('#study-switcher'),'study',{owner:()=>session.id,blocked,message:toast});
  redrawProfile();
}
function dashboard(){
  main.innerHTML='<div class="welcome"><div><strong>안녕하세요 👋</strong><h1>오늘도 한 걸음 더 성장해 볼까요?</h1><p>DAYLINE이 오늘의 학습 목표를 달성할 수 있도록 도와드릴게요.</p></div>'+
    '<div class="dashboard-meta"><div id="dashboardWidgetTools"></div><b>'+esc(today.format(new Date()))+'</b></div></div><section id="personalWidgets" aria-label="나의 위젯"></section>';
  paintWidgets();

}
function paintWidgets(){
  if($('#personalWidgets'))widgetDesk.render($('#personalWidgets'),$('#dashboardWidgetTools'),{},planning.packet()?.revision??0);
}
function studyCard(kind,preview){
  if(kind==='clock')return null;
  const result=document.createElement('div');
  result.className='widget-content';
  const p=planning.packet();
  if(kind==='study-weather'&&!preview&&!weatherPending){
    weatherPending=call('/api/study/weather').then(value=>{weatherPacket=value;paintWidgets();}).catch(()=>{});
  }
  const s=p?.state, next=studyValues(p)['study-now-plan'];
  const values=studyValues(p);
  const temperature=weatherPacket?.hours?.find(hour=>Date.parse(hour.at)>=Date.now()-3600000)?.temp;
  if(kind==='study-weather'&&temperature!=null)values[kind]='서울 '+temperature+'°C';
  const line=document.createElement('p');line.textContent=preview?'실제 학습 데이터가 표시돼요.':values[kind]||'표시할 기록이 없어요.';result.append(line);
  if(!preview&&kind!=='study-quote'&&kind!=='study-weather'){
    const button=document.createElement('button');button.type='button';button.className='widget-link';
    const start=kind==='study-now'&&next&&!s.active;
    button.textContent=start?'공부 시작':'열기';
    button.onclick=()=>start?void planning.command({op:'start',plan:next.id}):
      navigate(kind==='study-insight'?'/study/martin':kind==='study-active'?'/study/focus':['study-streak','study-week','study-subjects','study-today','study-rate'].includes(kind)?'/study/analytics':'/study/planner');
    result.append(button);
  }
  return result;
}
function studyValues(p){
  if(cardValues&&cardPacket===p)return cardValues;
  cardPacket=p;
  const s=p?.state,now=p?.now??Date.now(),day=dayAt(now,s?.timeZone);
  const a=s?stats(s,day):null;
  const next=s?nowPlan(s,now):null;
  const exam=s?.exams.filter(e=>!e.archived&&e.date>=day).sort((a,b)=>a.date.localeCompare(b.date))[0];
  const carry=s?.plans.findLast(x=>x.position&&x.status!=='archived');
  const planCount=s?.plans.filter(x=>x.date===day&&x.kind==='study'&&x.status!=='archived').length;
  cardValues={
    'study-now-plan':next,'study-today':a?Math.floor(a.today/60000)+'분':null,'study-plan':planCount==null?null:planCount+'건',
    'study-daily':a?a.done+' / '+a.total+' 완료':null,'study-exam':exam?'D-'+Math.round((Date.parse(exam.date)-Date.parse(day))/86400000)+' · '+exam.title:null,
    'study-streak':a?a.streak+'일':null,'study-week':a?Math.floor(a.week/60000)+'분':null,
    'study-subjects':a?Object.entries(a.subjects).map(([id,ms])=>(s.subjects.find(x=>x.id===id)?.name??'과목 미지정')+' '+Math.round(ms/a.today*100)+'%').join(' · '):null,
    'study-active':s?.active?.title,'study-now':next?.title,'study-carry':carry?carry.title+' · '+carry.position:null,
    'study-insight':'학습 기록으로 전략을 제안받아 보세요.','study-recovery':s?recovery(s,now).moves.length+'개 복구 가능':null,
    'study-pace':s?s.goals.filter(g=>g.done<g.total).length+'개 진행 중':null,'study-calendar':day,
    'study-quote':'배우고 때때로 익히니 또한 기쁘지 아니한가. — 논어',
    'study-weather':'서울 날씨를 확인하는 중이거나 연결을 사용할 수 없어요.',
    'study-rate':a&&a.total?Math.round(a.done/a.total*100)+'%':null,
  };
  return cardValues;
}
function upcoming(page){
  main.innerHTML='<div class="pagehead"><div><h1>'+esc(page===studyMartin?'AI 어시스턴트':page.label)+'</h1><p class="sub">'+esc(page.detail)+'</p></div></div>'+
    '<section class="panel"><p class="quiet">Study '+esc(page.release)+'에서 제공 예정</p>'+
    (page===studyMartin?'<button type="button" class="minor" id="study-open-martin">MARTIN 열기</button>':'')+'</section>';
  $('#study-open-martin')?.addEventListener('click',()=>void chat.open());
}
function settings(){
  main.innerHTML='<div class="pagehead"><h1>설정</h1></div><section class="panel"><div class="sectionhead"><h2>DAYLINE Account</h2></div>'+
    '<p>프로필과 구독은 DAYLINE 계정에 연결돼 있어요.</p><a class="minor" href="/account">계정 관리</a> <button class="minor" id="study-environment">학습 환경 설정</button></section>';
  $('#study-environment').onclick=()=>planning.packet()?planning.settings():toast('학습 정보를 불러오는 중이에요.');
}
function render(){
  const page=current();
  document.title=page.path==='/study'?'DAYLINE Study':page.label+' · DAYLINE Study';
  $('#sidebar').querySelectorAll('[data-study-path]').forEach(button=>{
    const active=button.dataset.studyPath===page.path;
    button.classList.toggle('active',active);
    if(active)button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  });
  if(planning.render(page.path))return;
  if(page===studyPages[0])dashboard();
  else if(page===studySettings)settings();
  else upcoming(page);
}
async function boot(){
  try{
    session=await accountSession();
    document.body.classList.add('dayline-study');
    chrome();
    chat=setupChat((path,options)=>{
      if(path==='/api/ai/usage')return call('/api/study/account-usage');
      if(path.startsWith('/api/study/chat'))return api(path,{owner:session.id,service:'study',value:options?.body?JSON.parse(options.body):undefined,timeout:45000});
      throw Error('Study에서 지원하지 않는 기능이에요.');
    },()=>true,session.id,{studyStatus:true,studyWorkspace:()=>{navigate('/study/martin');},
      studyProposal:proposal=>planning.showProposal(proposal),userAvatar:profile.avatar,openSettings:()=>navigate(studySettings.path)});
    planning=setupPlanning({owner:session.id,main,dialog,modal,esc,toast,navigate,
      call:value=>call('/api/study/planning',value),
      aiCall:value=>api('/api/study/draft',{owner:session.id,service:'study',value,timeout:29000,keepalive:!value.image}),
      onData:()=>paintWidgets()});
    widgetDesk=createWidgets({
      icon:I,actions:{},profile:profile.profile,errorToast:toast,
      catalog:studyCatalog,layout:studyLayout,workspaceName:'학습 공간',suggestions:Object.keys(studyCatalog.registry),widgetLimit:18,onePerKind:true,customCard:studyCard,
      storage:{
        async read(){packet=await call(selfSettings);return packet;},
        async write(value,revision){
          writing=true;
          try{
            packet=await call(selfSettings,{revision,value:{...packet.value,widgets:value.widgets}});
            return {value:studyLayout.migrateLayout(packet.value),revision:packet.revision};
          }finally{writing=false;}
        }
      }
    });
    remember=trackService('study',session.id);
    void remember(current().path,true);
    render();
    void profile.refresh().catch(()=>{});
    notifications.start();

  }catch(cause){
    if(cause.status===401){
      location.replace('/signin-with-chatgpt?return_to='+encodeURIComponent(location.pathname+location.search));
      return;
    }
    main.innerHTML='<div class="pagehead"><h1>Study에 연결할 수 없어요.</h1></div><section class="panel"><p>'+esc(cause.message)+'</p><a class="minor" href="/work">Work 열기</a></section>';
  }
}
addEventListener('popstate',()=>{if(remember){void remember(current().path,false);render();}});
addEventListener('beforeunload',event=>{if(blocked()){event.preventDefault();event.returnValue='';}});
addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
void boot();
