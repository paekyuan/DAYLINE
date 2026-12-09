import {el,renderChatMarkdown} from './chat-markdown.js';
import {setupMapCards} from './martin-maps.js?v=visit-1';
import {floatingMartin} from './martin-window.js';
import {imageComposer} from './chat-images.js?v=study-foundation';
const icons = {
  minimize:'<path d="M5 12h14"/>',
  maximize:'<rect x="5" y="5" width="14" height="14" rx="2"/>',
  restore:'<path d="M9 5h8a2 2 0 0 1 2 2v8"/><rect x="5" y="9" width="10" height="10" rx="2"/>',
  attach:'<path d="M12 5v14M5 12h14"/>',
  back:'<path d="m12 5-7 7 7 7M5 12h14"/>',
  usage:'<path d="M4 19h16M7 15v-4m5 4V5m5 10V8"/>',
  compose:'<path d="M12 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-7M9 15l3-.6L21 5l-2-2-9.4 9z"/>',
  sidebar:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m7-11-3 3 3 3"/>',
  globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  insert:'<path d="M17 17 7 7m0 7V7h7"/>',
  list:'<path d="m3 6 2 2 3-3M3 15l2 2 3-3m4-8h9m-9 9h9"/>',
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  like:'<path d="M7 10h-3v10h3m0-10 4-7a2 2 0 0 1 2 2v4h5a2 2 0 0 1 2 2l-1 7a2 2 0 0 1-2 2H7z"/>',
  dislike:'<path transform="rotate(180 12 12)" d="M7 10h-3v10h3m0-10 4-7a2 2 0 0 1 2 2v4h5a2 2 0 0 1 2 2l-1 7a2 2 0 0 1-2 2H7z"/>',
  regenerate:'<path d="M20 7v5h-5m5 0a8 8 0 0 0-14-5M4 17v-5h5m-5 0a8 8 0 0 0 14 5"/>',
  more:'<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',

  spark:'<path d="M12 1.75C13.8 7.65 16.35 10.2 22.25 12 16.35 13.8 13.8 16.35 12 22.25 10.2 16.35 7.65 13.8 1.75 12 7.65 10.2 10.2 7.65 12 1.75Z"/>',
  menu:'<path d="M4 8h16M4 16h11"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18"/>',
  check:'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12 3 3 5-6"/>',
  chevron:'<path d="m9 6 6 6-6 6"/>',
  settings:'<circle cx="12" cy="12" r="3"/><path d="m10 3-.7 2.2-2 .9-2.2-1.1-2 3.5 1.7 1.5v2.4l-1.7 1.5 2 3.5 2.2-1.1 2 .9.7 2.2h4l.7-2.2 2-.9 2.2 1.1 2-3.5-1.7-1.5v-2.4l1.7-1.5-2-3.5-2.2 1.1-2-.9L14 3z"/>',
  send:'<path d="M12 19V5m-6 6 6-6 6 6"/>',
  people:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M17 5a3 3 0 0 1 0 6m1 3a5 5 0 0 1 3 4v2"/>',
  edit:'<path d="m4 20 1-5L16 4a2 2 0 0 1 4 4L9 19zM14 6l4 4"/>',
  archive:'<path d="M5 9v11h14V9M4 4h16v5H4zM10 13h4"/>',
  trash:'<path d="M4 6h16M10 6V3h4v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>'
};
const svg = icon => '<svg aria-hidden="true" viewBox="0 0 24 24">'+icons[icon]+'</svg>';
export const martinProfileLogo=()=>svg("spark");
const day = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'});
function historyGroup(stamp) {
  const days=(Date.parse(day.format(new Date()))-Date.parse(day.format(new Date(stamp))))/86400000;
  return days<=0?'오늘':days===1?'어제':days<=7?'최근 7일':days<=30?'최근 30일':'이전 대화';
}

const shortcuts={
  schedule:'오늘 일정을 확인해 줘',
  tasks:'해야 할 일을 정리해 줘',
  contacts:'이번 주 연락할 고객을 알려줘',
};

export function setupChat(api,serverEnabled,accountId,{qa=false,findRecord,openRecord,photoTools,userAvatar,scheduleMapVisit,studyStatus,studyWorkspace,studyProposal,openSettings}={}) {
  const get = id => document.getElementById('ai-'+id);
  const widget=get('widget'), panel=get('panel'), launch=get('launch'), form=get('form');
  if(!widget) return;
  const input=form.querySelector('textarea'), send=get('send');
  const history=get('history'), query=get('search'), dialog=get('dialog');
  const endpoint=studyStatus?'/api/study/chat':qa?'/api/chat/qa/sessions':'/api/chat/sessions';
  const maps=setupMapCards({api,endpoint,openRecord,schedule:scheduleMapVisit});
  const write=data=>api(endpoint,{method:'POST',body:JSON.stringify(data)});
  let current=null, turns=[], initialized=false, busy=false, archived=false, searchCounter=0, searchTimer;
  let failedSend=null, pending=null, managing=false, images;
  const webToggle=get('web-search');
  let webEnabled=false,webAvailable=false,mapAvailable=false;
  function toggleWeb(value){
    webEnabled=value;
    webToggle?.setAttribute('aria-pressed',String(value));
  }
  if(webToggle){webToggle.onclick=()=>toggleWeb(!webEnabled);}
  const preference='dayline.chat.selected.'+(studyStatus?'study.':qa?'qa.':'')+accountId;
  function userMessage(text){
    const bubble=el('div',text,'ai-message user');
    if(!userAvatar)return bubble;
    const row=el('div',null,'account-chat-user');
    const portrait=el('span',null,'account-chat-avatar');
    portrait.innerHTML=userAvatar();
    row.append(bubble,portrait);
    return row;
  }
  function refreshAvatar(){
    if(!userAvatar)return;
    for(const portrait of panel.querySelectorAll('.account-chat-avatar'))portrait.innerHTML=userAvatar();
  }
  function remember(id) {
    try { if(id) sessionStorage.setItem(preference,id); else sessionStorage.removeItem(preference); }
    catch { /* Remote history is available even when browser storage is disabled. */ }
  }
  function remembered() {
    try { return sessionStorage.getItem(preference); } catch { return null; }
  }
  widget.querySelectorAll('[data-icon]').forEach(node=>{node.innerHTML=svg(node.dataset.icon);});
  const windowUI=floatingMartin({widget,panel,launch,titlebar:get('titlebar'),minimize:get('minimize'),maximize:get('maximize'),
    mark:get('genie-mark'),storageKey:'dayline.martin-window.'+(studyStatus?'study.':'')+accountId,icons:svg});
  widget.hidden=false;
  widget.dataset.ready='true';
  const note=text=>{get('status').textContent=text;};
  function setBusy(value) {
    busy=value;
    get('new').disabled=get('history-new').disabled=value;
    panel.querySelectorAll('.ai-regenerate').forEach(button=>{button.disabled=value;});
    get('history-open').disabled=value;
    const locked=value||current?.archived===true||Boolean(turns.at(-1)&&!turns.at(-1).assistant);
    send.disabled=input.disabled=locked;
    images?.setLocked(locked);
    if(webToggle)webToggle.disabled=locked;
    panel.querySelectorAll('[data-ai]').forEach(btn=>{btn.disabled=locked;});
  }
  if(studyStatus){
    get('welcome').querySelector('h3').textContent='MARTIN';
    get('welcome').querySelector('p').textContent='오늘은 무엇을 공부할까요? 학습 계획부터 목표 달성까지, MARTIN과 함께하세요.';
    get('actions').replaceChildren();
    for(const text of ['오늘 학습 계획 세우기','내 학습 분석하기','밀린 계획 정리하기','시험 대비 계획 만들기']){
      const button=el('button',text);button.type='button';
      button.onclick=()=>{input.value=text;input.dispatchEvent(new Event('input'));input.focus();};
      get('actions').append(button);
    }
    input.placeholder='MARTIN에게 물어보세요';
    const memoryButton=el('button','Study 기억 관리','minor');
    memoryButton.type='button';
    memoryButton.onclick=()=>void manageStudyMemory();
    get('preferences-menu').append(memoryButton);
    setBusy(false);
  }
  async function manageStudyMemory(){
    try{
      const {memory}=await api(endpoint+'?memory=1');
      const choices=el('select');
      choices.setAttribute('aria-label','관리할 기억');
      const add=el('option','새 기억 추가');add.value='add';choices.append(add);
      for(const item of memory){
        const edit=el('option','수정 · '+item.text);edit.value='edit:'+item.id;choices.append(edit);
        const remove=el('option','삭제 · '+item.text);remove.value='delete:'+item.id;choices.append(remove);
      }
      const choice=await ask('Study 기억 관리',choices);
      if(!choice)return;
      const [operation,id]=choice.split(':');
      if(operation==='delete'){
        if(await ask('선택한 Study 기억을 삭제할까요?'))await write({op:'memory-delete',memoryId:id});
      }else{
        const field=el('textarea');
        field.setAttribute('aria-label','학습 선호');
        field.placeholder='예: 수학을 오전에 공부하는 것을 선호해요';
        field.value=memory.find(item=>item.id===id)?.text||'';
        const selected=await ask(operation==='edit'?'Study 기억 수정':'Study 기억 추가',field);
        if(selected?.trim())await write({op:'memory-save',...(id?{memoryId:id}:{}),text:selected.trim()});
      }
      note('Study 기억을 관리했어요.');
    }catch(e){note(e.message);}
  }
  function resize() {
    if (window.visualViewport) {
      panel.style.setProperty('--ai-height',window.visualViewport.height+'px');
      panel.style.setProperty('--ai-top',window.visualViewport.offsetTop+'px');
    }
  }
  window.visualViewport?.addEventListener('resize',resize);
  window.visualViewport?.addEventListener('scroll',resize);
  function recordCard(title) {
    const record=findRecord?.(title);
    if(!record)return null;
    const card=el('button',null,'ai-record '+(record.type==='events'?'ai-event':'ai-task'));
    card.type='button';
    const icon=el('span',null,'ai-record-icon');
    icon.innerHTML=svg(record.type==='events'?'calendar':'check');
    const body=el('span',null,'ai-record-text');
    body.append(el('strong',record.title),el('small',record.detail));
    card.append(icon,body);
    if(record.dueToday)card.append(el('span','오늘 마감','ai-due'));
    if(record.type==='events'){
      const arrow=el('span',null,'ai-record-arrow');
      arrow.innerHTML=svg('chevron');
      card.append(arrow);
    }
    card.onclick=()=>{if(!windowUI.floating)void toggle(false);openRecord?.(record.type,record.id);};
    return card;
  }
  function answerActions(turn) {
    const actions=el('div',null,'ai-answer-actions');
    const copy=iconButton('copy','답변 복사',async()=>{
      try{await navigator.clipboard.writeText(turn.assistant);note('답변을 복사했어요.');}
      catch{note('답변을 복사할 수 없어요.');}
    });
    const key=preference+'.feedback.'+current?.id+'.'+turn.id;
    let vote='';
    try{vote=sessionStorage.getItem(key)||'';}catch{}
    const like=iconButton('like','도움이 됐어요',()=>rate('like'));
    const dislike=iconButton('dislike','도움이 되지 않았어요',()=>rate('dislike'));
    function updateVote(){
      like.setAttribute('aria-pressed',String(vote==='like'));
      dislike.setAttribute('aria-pressed',String(vote==='dislike'));
    }
    function rate(value){
      vote=vote===value?'':value;
      try{sessionStorage.setItem(key,vote);}catch{}
      updateVote();
    }
    updateVote();
    actions.append(copy,like,dislike);
    if(turn===turns.at(-1)&&!current?.archived){
      const retry=iconButton('regenerate','같은 질문 다시 보내기',()=>void communicate({content:turn.user,messageId:crypto.randomUUID()}));
      retry.classList.add('ai-regenerate');
      actions.append(retry);
    }
    return actions;
  }
  function webSources(web){
    const section=el('section',null,'ai-web-sources');
    const title=el('strong','웹 출처');
    if(web.at)title.append(el('small',' · '+new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeZone:'Asia/Seoul'}).format(new Date(web.at))));
    section.append(title);
    for(const source of web.sources){
      const url=new URL(source.url);
      if(!['https:','http:'].includes(url.protocol))continue;
      const link=el('a',null,'ai-web-source');
      link.href=url.href;
      link.target='_blank';link.rel='noopener noreferrer';
      const icon=el('span',null,'ai-web-icon');icon.innerHTML=svg('globe');
      const meta=el('span');
      meta.append(el('strong','['+source.id+'] '+source.title),el('small',source.site+(source.publishedAt?' · '+source.publishedAt.slice(0,10):'')));
      link.append(icon,meta);
      section.append(link);
    }
    return section;
  }
  const paintedMapTurns=new Map();
  function paint(scroll=true) {
    const previousScroll=get('scroll').scrollTop;
    form.classList.toggle('has-text',Boolean(input.value.trim()));
    get('welcome').hidden=turns.length>0||Boolean(pending)||Boolean(images?.hasResult());
    panel.classList.toggle('has-messages',get('welcome').hidden);
    const messages=get('messages');
    const desired=[];
    const mountedTurns=new Set();
    const append=(...nodes)=>desired.push(...nodes);
    for(const turn of turns) {
      const saved=paintedMapTurns.get(turn.id);
      if(saved&&saved.text===turn.assistant&&saved.archived===current?.archived){
        saved.answer.querySelector('.ai-regenerate')?.toggleAttribute('hidden',turn!==turns.at(-1));
        append(saved.user,saved.answer);
        mountedTurns.add(turn.id);
        continue;
      }
      const user=userMessage(turn.user);
      append(user);
      if(turn.assistant) {
        const answer=el('div',null,'ai-message assistant'), badge=el('span',null,'ai-mark');
        badge.innerHTML=svg('spark');
        const content=el('div',null,'ai-answer');
        const byline=el('div',null,'ai-byline');
        byline.append(badge,el('span','Martin'));
        content.append(renderChatMarkdown(qa?turn.assistant:turn.assistant.replace(/마틴|\bMARTIN\b/g,'Martin'),recordCard));
        if(turn.web?.sources?.length)content.append(webSources(turn.web));
        const mapCard=maps.build(turn,current?.id);
        if(mapCard)content.append(mapCard);
        if(turn.proposal&&studyProposal){
          const card=el('div',null,'ai-record');
          const info=el('span',null,'ai-record-text');
          if(turn.proposal.memory){
            info.append(el('strong','Study 기억'),el('small',turn.proposal.memory));
          }else if(turn.proposal.items){
            const learning=turn.proposal.items.filter(item=>item.kind!=='break');
            info.append(el('strong','학습 계획 '+learning.length+'개'),el('small',learning.map(p=>p.date+' · '+(p.subjectName||'과목 미지정')+' · '+p.title+' · '+p.minutes+'분'+(p.estimated?' 예상':'')).join(' / ')));
          }else if(turn.proposal.recovery)info.append(el('strong','미완료 계획 '+turn.proposal.count+'개'),el('small','재배치할 날짜를 확인해 주세요.'));
          else info.append(el('strong',turn.proposal.goal?.title||'장기 목표'));
          const button=el('button',turn.proposal.memory?'기억 저장':'내용 확인');
          button.type='button';button.className='minor';
          button.onclick=async()=>{
            if(!turn.proposal.memory){await studyProposal(turn.proposal);return;}
            button.disabled=true;
            try{await write({op:'memory-confirm',id:current.id,messageId:turn.id});button.textContent='저장했어요.';}
            catch(error){button.disabled=false;note(error.message);}
          };
          card.append(info,button);content.append(card);
        }
        content.append(answerActions(turn));
        answer.append(byline,content);append(answer);
        if(mapCard){
          paintedMapTurns.set(turn.id,{user,answer,text:turn.assistant,archived:current?.archived});
          mountedTurns.add(turn.id);
        }
      } else if(turn.id!==pending?.messageId) {
        const retry=el('button','답변 다시 요청','ai-retry');
        retry.type='button';retry.disabled=current?.archived===true;
        retry.addEventListener('click',()=>void communicate({messageId:turn.id}));
        append(retry);
        if(turn.searchPending){
          const skip=el('button','웹 검색 없이 답변','ai-retry');
          skip.type='button';skip.disabled=retry.disabled;
          skip.onclick=()=>void communicate({messageId:turn.id,skipSearch:true});
          append(skip);
        }
      }
    }
    const imageNodes=document.createDocumentFragment();
    images?.render(imageNodes);
    append(...imageNodes.childNodes);
    if(pending){
      if(pending.photos)append(userMessage(pending.photos+'장 첨부'));
      if(pending.content&&!turns.some(turn=>turn.id===pending.messageId)) append(userMessage(pending.content));
      const row=el('div',null,'ai-message assistant ai-thinking'), badge=el('span',null,'ai-mark');
      badge.innerHTML=svg('spark');
      const pulse=el('div',null,'ai-thinking-bubble'), dots=el('span',null,'ai-thinking-dots');
      dots.setAttribute('aria-hidden','true');
      for(let i=0;i<3;i++) dots.append(el('i'));
      const status=el('span',pending.status|| (pending.photos?'사진 분석 중':pending.webSearch?'검색어를 준비하고 있어요.':'생각 중'));
      status.id='ai-turn-progress';status.setAttribute('role','status');
      pulse.append(status,dots);
      row.append(badge,pulse);
      append(row);
    }
    const wanted=new Set(desired);
    for(const node of Array.from(messages.children)){
      if(!wanted.has(node))node.remove();
    }
    let anchor=messages.firstElementChild;
    for(const node of desired){
      if(node===anchor)anchor=anchor.nextElementSibling;
      else messages.insertBefore(node,anchor);
    }
    for(const id of paintedMapTurns.keys()){
      if(!mountedTurns.has(id))paintedMapTurns.delete(id);
    }
    setBusy(busy);
    const viewport=get('scroll');
    if(scroll&&(!windowUI.floating||windowUI.isOpen()))viewport.scrollTop=viewport.scrollHeight;
    else viewport.scrollTop=previousScroll;
  }
  async function loadSession(id) {
    const packet=await api(endpoint+'?id='+encodeURIComponent(id));
    current=packet.session;remember(current.id);turns=packet.turns;failedSend=null;input.value='';input.style.height='';images?.clear();paint();
  }
  let initialization;
  async function toggle(open) {
    if(!open) {
      if(!windowUI.isOpen())return;
      if(dialog.open)dialog.close('cancel');
      preferences(null);
      windowUI.close(true);
      return;
    }
    resize();
    const shown=windowUI.open(()=>{(dialog.open?get('dialog-cancel'):get('close')).focus({preventScroll:true});});
    if(!initialized&&!initialization){
      initialization=(async()=>{
        setBusy(true);note('대화를 불러오는 중이에요.');
        try {
          const {sessions,webSearchEnabled,mapEnabled}=await api(endpoint);
          mapAvailable=mapEnabled===true;
          webAvailable=webSearchEnabled===true;
          if(webToggle)webToggle.hidden=!webAvailable;
          const last=sessions.find(item=>item.id===remembered()) ?? sessions.find(item=>!item.archived);
          if(last)await loadSession(last.id);
          initialized=true;note('');
        }catch(e){note(e.message);}
        finally{setBusy(false);}
      })().finally(()=>{initialization=null;});
    }
    await Promise.all([shown,initialization]);
  }
  function iconButton(icon,label,call) {
    const button=el('button',null,'ai-icon-button');
    button.type='button';button.title=label;button.setAttribute('aria-label',label);button.innerHTML=svg(icon);
    button.addEventListener('click',call);return button;
  }
  dialog.addEventListener('submit',event=>{
    event.preventDefault();
    dialog.close('accept');
  });
  get('dialog-cancel').onclick=()=>dialog.close('cancel');
  function ask(title,field) {
    if(dialog.open)return Promise.resolve(null);
    get('dialog-title').textContent=title;
    get('dialog-fields').replaceChildren(...(field?[field]:[]));
    dialog.returnValue='';
    return new Promise(resolve=>{
      dialog.addEventListener('close',()=>resolve(dialog.returnValue==='accept'?(field?.value??true):null),{once:true});
      if(windowUI.floating)dialog.show();
      else dialog.showModal();
      if(!windowUI.floating||windowUI.isOpen())field?.focus();
      if(field?.tagName==='INPUT')field.select();
    });
  }
  async function manage(session,op) {
    if(managing||busy)return;
    managing=true;
    try {
      let extra={};
      if(op==='rename') {
        const field=el('input');field.value=session.title;field.maxLength=80;field.setAttribute('aria-label','새 제목');
        const title=await ask('대화 제목 바꾸기',field);
        if(!title?.trim()) return;
        extra={title};
      }
      if(op==='delete'&&!(await ask('이 대화를 영구 삭제할까요?'))) return;
      if(op==='archive') extra={archived:!session.archived};
      const packet=await write({op,id:session.id,...extra});
      if(current?.id===session.id) {
        if(op==='delete') {current=null;remember(null);turns=[];failedSend=null;}
        else current=packet.session;
        paint();
      }
      await listHistory();
    } catch(e) {note(e.message);get('history-list').prepend(el('p',e.message));}
    finally{managing=false;}
  }
  async function listHistory() {
    const sequence=++searchCounter;
    const container=get('history-list');
    try {
      const params=new URLSearchParams({q:query.value,archived:archived?'1':'0'});
      const {sessions}=await api(endpoint+'?'+params);
      if(sequence!==searchCounter)return;
      container.replaceChildren();
      let previous,section;
      for(const session of sessions.filter(item=>item.archived===archived)) {
        const label=historyGroup(session.updated);
        if(label!==previous) {section=el('section',null,'ai-history-group');section.append(el('h4',label));container.append(section);previous=label;}
        const row=el('div',null,'ai-history-row'), open=el('button',session.title);
        open.type='button';open.title=session.title;
        if(session.id===current?.id)open.setAttribute('aria-current','true');
        open.addEventListener('click',async()=>{
          if(busy)return;
          setBusy(true);
          try{await loadSession(session.id);note('');showHistory(false);get('history-open').focus();}
          catch(e){container.prepend(el('p',e.message));}
          finally{setBusy(false);}
        });
        const menu=el('details',null,'ai-row-menu'), trigger=el('summary');
        trigger.setAttribute('aria-label','대화 옵션');trigger.innerHTML=svg('more');
        const options=el('div',null,'ai-row-options');
        options.append(iconButton('edit','제목 수정',()=>void manage(session,'rename')),
          iconButton('archive',session.archived?'보관 해제':'대화 보관',()=>void manage(session,'archive')),
          iconButton('trash','대화 삭제',()=>void manage(session,'delete')));
        menu.append(trigger,options);
        row.append(open,menu);
        section.append(row);
      }
      if(!container.children.length)container.append(el('p',query.value?'일치하는 대화가 없어요.':'저장된 대화가 없어요.'));
    } catch(e) {if(sequence===searchCounter)container.replaceChildren(el('p',e.message));}
  }
  let preferenceView=null, usageSequence=0, refreshTimer;
  const preferencesPanel=get('preferences');
  const conversationRegions=panel.querySelectorAll(':scope > :is(.ai-header,#ai-scroll,.ai-footer)');
  const formatReset=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'numeric',minute:'2-digit',hour12:true});
  function preferences(view){
    preferenceView=view;
    clearInterval(refreshTimer);
    const open=Boolean(view), usage=view==='usage';
    preferencesPanel.hidden=!open;
    showHistory(false);
    if(!open)return;
    get('preferences-title').textContent=usage?'사용량':'설정';
    get('preferences-menu').hidden=usage;
    get('usage-view').hidden=!usage;
    get('preferences-back').focus();
    if(usage){
      get('usage-data').hidden=true;
      get('usage-status').hidden=false;
      get('usage-status').textContent='사용량을 불러오는 중이에요.';
      void refreshUsage();
      refreshTimer=setInterval(refreshUsage,30000);
    }
  }
  async function refreshUsage(){
    if(preferenceView!=='usage'||document.hidden)return;
    const seq=++usageSequence;
    try{
      const data=await api('/api/ai/usage');
      if(seq!==usageSequence||preferenceView!=='usage')return;
      get('usage-status').hidden=true;
      get('usage-data').hidden=false;
      get('plan-name').textContent=data.name;
      get('used-percent').textContent=data.usedPercent+'%';
      get('remaining-percent').textContent=data.remainingPercent+'% 남음';
      const bar=get('usage-progress');
      bar.value=data.usedPercent;
      bar.dataset.level=data.usedPercent>=95?'critical':data.usedPercent>=80?'near':'normal';
      get('usage-reset').textContent='내일 '+formatReset.format(new Date(data.resetAt))+'에 초기화';
      const warning=get('usage-warning');
      warning.hidden=data.usedPercent<80;
      warning.textContent=data.usedPercent===100?'오늘의 사용 한도를 모두 소진했어요.':'일일 사용 한도에 가까워지고 있어요.';
      get('plus-offer').hidden=data.plan!=='free';
      get('plus-active').hidden=data.plan!=='plus';
      get('plus-active').querySelector('p').textContent=data.planType==='complimentary'?'DAYLINE에서 제공한 무료 이용권 · 결제 금액 0원 · 자동 결제 없음':'MARTIN Plus를 이용 중이에요.';
      if(data.plan==='free'){
        get('plus-price').textContent='월 '+new Intl.NumberFormat('ko-KR').format(data.plusMonthlyKrw)+'원';
        get('plus-benefit').textContent='✓ '+data.plusMultiplier+'배 더 많은 AI 사용량';
      }
    }catch(error){
      if(seq!==usageSequence||preferenceView!=='usage')return;
      get('usage-status').hidden=false;
      get('usage-status').textContent=error.message;
    }
  }
  document.addEventListener('martin-usage-update',refreshUsage);
  document.addEventListener('visibilitychange',refreshUsage);
  get('settings').onclick=()=>preferences('settings');
  get('usage-open').onclick=()=>preferences('usage');
  get('preferences-back').onclick=()=>{if(preferenceView==='usage')preferences('settings');else{preferences(null);showHistory(true);}};
  get('preferences-close').onclick=()=>void toggle(false);
  get('account-open').onclick=()=>{if(!windowUI.floating)void toggle(false);else preferences(null);if(openSettings)openSettings();else location.hash='settings';};
  get('plus-upgrade').onclick=()=>{get('plus-notice').hidden=false;};
  function showHistory(open) {
    conversationRegions.forEach(region=>{region.inert=open||Boolean(preferenceView);});
    history.inert=!open;
    history.classList.toggle('is-open',open);
    get('history-backdrop').hidden=!open;
    get('history-open').setAttribute('aria-expanded',String(open));
    if(open){get('history-close').focus();void listHistory();}
  }
  async function communicate(data) {
    if(busy)return;
    if(!serverEnabled()){note('Martin의 AI 연결 설정을 확인해 주세요.');return;}
    setBusy(true);note('');pending=data;paint();
    let finished=false,progressTimer;
    try {
      if(!current) {const packet=await write({op:'create',id:crypto.randomUUID()});current=packet.session;remember(current.id);}
      failedSend=data;
      const progressPath=endpoint+'?'+new URLSearchParams({id:current.id,searchTurn:data.messageId});
      async function updateProgress(){
        if(finished)return;
        try{
          const {stage}=await api(progressPath);
          const status=get('turn-progress');
          const labels={prepare:'검색어를 준비하고 있어요.',search:'웹에서 관련 정보를 검색하고 있어요.',mapPlace:'장소를 검색하고 있어요.',mapNearby:'주변 장소를 찾고 있어요.',mapLocation:'위치 정보를 확인하고 있어요.',mapRoute:'이동 경로를 확인하고 있어요.',answer:'검색 결과를 분석해 답변을 쓰고 있어요.'};
          if(!finished&&status&&labels[stage]&&status.textContent!==labels[stage]){
            status.textContent=labels[stage];
            status.closest('.ai-thinking').querySelector('.ai-mark').innerHTML=svg('globe');
          }
        }catch{}
        if(!finished)progressTimer=setTimeout(updateProgress,1000);
      }
      if(webAvailable||mapAvailable)progressTimer=setTimeout(updateProgress,900);
      const packet=await write({op:'send',id:current.id,...data,...(studyStatus?{timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone}: {})});
      if(packet.healthRequest){
        const accept=dialog.querySelector('button[value="accept"]');
        accept.textContent='조회하기';
        let confirmed;
        try{confirmed=await ask('요청하신 내용에는 고객의 민감한 건강정보가 포함되어 있습니다. 해당 정보를 조회하시겠습니까?');}
        finally{accept.textContent='확인';}
        const response=await write({op:confirmed?'healthConfirm':'healthCancel',id:current.id,nonce:packet.healthRequest});
        pending=failedSend=null;input.value='';paint();
        if(confirmed)await ask(response.healthResult);
        get('dialog-title').textContent='';
        return;
      }
      maps.capture(packet);
      current=packet.session;turns=packet.turns;failedSend=null;pending=null;
      toggleWeb(false);
      input.value='';input.style.height='';note('');paint();
      if(qa&&packet.audit){
        const message=turns.find(t=>t.id===data.messageId);
        console.info('DAYLINE QA',JSON.stringify({...packet.audit,
          receivedLatest:message?.user===data.content, renderedProviderReply:packet.audit.modelResponseReceived&&Boolean(message?.assistant)}));
      }
    } catch(e) {
      pending=null;paint(false);
      if(current) {
        try{
          const packet=await api(endpoint+'?id='+encodeURIComponent(current.id));
          current=packet.session;turns=packet.turns;
          if(turns.some(turn=>turn.id===data.messageId)) {failedSend=null;input.value='';input.style.height='';}
          paint();
        } catch { /* Keep the original request ID for retry after a connection loss. */ }
      }
      note(e.message);
    } finally {finished=true;clearTimeout(progressTimer);setBusy(false);}
  }
  launch.addEventListener('click',()=>void toggle(true));
  get('close').onclick=()=>void toggle(false);
  get('history-open').onclick=()=>showHistory(true);
  get('history-close').onclick=get('history-backdrop').onclick=()=>{showHistory(false);get('history-open').focus();};
  get('archive-filter').onclick=event=>{
    archived=!archived;
    const button=event.currentTarget;
    button.setAttribute('aria-pressed',String(archived));
    button.title=archived?'활성 대화 보기':'보관된 대화';
    button.setAttribute('aria-label',button.title);
    void listHistory();
  };
  query.addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(listHistory,250);});
  get('new').onclick=get('history-new').onclick=async()=>{
    if(busy)return;
    setBusy(true);
    try {
      const packet=await write({op:'create',id:crypto.randomUUID()});
      current=packet.session;remember(current.id);turns=[];input.value='';input.style.height='';failedSend=null;images?.clear();note('');showHistory(false);paint();
    } catch(e){note(e.message);}
    finally{setBusy(false);if(history.inert)input.focus();}
  };
  if(photoTools){
    images=imageComposer({get,input,api,formatBody:renderChatMarkdown,userMessage,customers:photoTools.customers,onSaved:photoTools.onSaved,
      openRecord:(id,edit)=>{if(!windowUI.floating)void toggle(false);photoTools.openRecord(id,edit);},
      cancelRecord:photoTools.cancelRecord,confirm:ask,redraw:paint,status:note,
      begin(count){setBusy(true);note('');pending={photos:count};paint();},
      end(){pending=null;setBusy(false);paint();},
    });
  }else get('image-add').hidden=true;
  form.addEventListener('submit',event=>{
    event.preventDefault();
    if(images?.hasFiles()){void images.submit();return;}
    const content=input.value.trim();
    if(content.includes('[고객 이름]')){
      note('입력창의 [고객 이름]을 조회할 고객 이름으로 바꿔 주세요.');
      input.focus();
      const start=input.value.indexOf('[고객 이름]');
      input.setSelectionRange(start,start+'[고객 이름]'.length);
      return;
    }
    if(content)void communicate(failedSend?.content===content?failedSend:{content,messageId:crypto.randomUUID(),webSearch:webEnabled});
  });
  input.addEventListener('input',()=>{form.classList.toggle('has-text',Boolean(input.value.trim()));input.style.height='auto';input.style.height=Math.min(input.scrollHeight,112)+'px';});
  input.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing&&!matchMedia('(pointer:coarse)').matches){event.preventDefault();form.requestSubmit();}
  });
  panel.addEventListener('click',event=>{
    const action=event.target.closest('[data-ai]')?.dataset.ai;
    if(!Object.hasOwn(shortcuts,action)||input.disabled)return;
    input.value=shortcuts[action];
    input.dispatchEvent(new Event('input'));
    note('');
    input.focus();
    const start=input.value.indexOf('[고객 이름]');
    input.setSelectionRange(start<0?input.value.length:start,
      start<0?input.value.length:start+'[고객 이름]'.length);
  });
  panel.addEventListener('keydown',event=>{
    if(event.key!=='Escape')return;
    if(dialog.open){
      if(windowUI.floating){event.stopPropagation();dialog.close('cancel');}
      return;
    }
    event.stopPropagation();
    if(preferenceView) get('preferences-back').click();
    else if(!history.inert) get('history-close').click();
    else void toggle(false);
  });
  const draft=async text=>{
    await toggle(true);
    if(input.disabled)return;
    if(!input.value.trim()){
      input.value=text;
      input.dispatchEvent(new Event('input'));
      note('');
    }else{
      note('작성 중인 메시지가 있어요. 입력을 비우고 다시 열면 생일 축하 요청을 채울 수 있어요.');
    }
    input.focus();
  };
  draft.ask=async (text,webSearch=false)=>{
    await toggle(true);
    if(busy||input.disabled)return;
    await communicate({content:text,messageId:crypto.randomUUID(),webSearch});
  };
  draft.web=async()=>{await toggle(true);if(webAvailable)toggleWeb(true);else note('웹 검색 연결 상태를 확인해 주세요.');input.focus();};
  draft.camera=async()=>{await toggle(true);get('image-add').click();};
  draft.thread=async id=>{await toggle(true);if(!busy)await loadSession(id);};
  draft.openUsage=async()=>{
    await toggle(true);
    preferences('usage');
  };
  draft.open=()=>toggle(true);
  draft.refreshAvatar=refreshAvatar;
  draft.hasPendingChanges=()=>busy||managing||pending||failedSend||input.value.trim()||images?.hasPendingChanges();
  return draft;
}
