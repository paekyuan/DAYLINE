import {accountAvatar,characters} from './account-characters.js';

export function accountProfile({api, account, escape, icon, modal, dialog, redraw, usage, settings, martinLogo, serviceLabel, preferencesEnabled=true}) {
  let packet;
  let refreshId=0;
  let anchor;
  const popover=document.createElement('section');
  popover.id='account-popover';
  popover.setAttribute('aria-label','개인 프로필 메뉴');
  popover.hidden=true;
  document.body.append(popover);
  const profile=()=>packet?.profile||{};
  const name=()=>profile().name||account()?.email?.split('@')[0]||'사용자';
  const plan=()=>packet?.plan?.name||'요금제 확인 중';
  const avatar=(character=profile().character,text=name())=>accountAvatar(character,text,escape);
  function button(mobile=false){
    if(!account()?.id)return '';
    return '<button type="button" class="account-trigger '+(mobile?'account-mobile':'account-sidebar')+'" aria-label="개인 프로필 메뉴" aria-expanded="false" aria-controls="account-popover">'+avatar()+
      (mobile?'':'<span class="account-label"><strong>'+escape(name())+'</strong><small>'+escape(serviceLabel||'DAYLINE 업무공간')+'</small></span>'+icon('next'))+'</button>';
  }
  function paint(){
    const actions=[['profile','customers','내 프로필'],['preferences','edit','개인 맞춤 설정'],['usage','clock','사용량'],['subscription','book','구독 관리'],['settings','settings','설정']];
    popover.innerHTML='<div class="account-summary">'+avatar()+'<div><strong>'+escape(name())+'</strong><small>'+escape(plan())+'</small></div></div>'+
      actions.filter(([key])=>preferencesEnabled||key!=='preferences').map(([key,glyph,label])=>'<button type="button" data-account-action="'+key+'">'+icon(glyph)+label+'</button>').join('')+
      '<a target="_top" href="/signout-with-chatgpt?return_to=/">'+icon('logout')+'로그아웃</a>';
  }
  async function refresh(){
    if(!account()?.id)return;
    const id=++refreshId;
    const data=await api('/api/profile');
    if(id!==refreshId)return;
    const changed=!packet||packet.revision!==data.revision||JSON.stringify(packet.plan)!==JSON.stringify(data.plan);
    packet=data;
    if(changed)redraw();
  }
  function close(restore=false){
    popover.hidden=true;
    anchor?.setAttribute('aria-expanded','false');
    if(restore)anchor?.focus();
    anchor=null;
  }
  function place(){
    if(!anchor?.isConnected||!anchor.getClientRects().length){close();return;}
    const rect=anchor.getBoundingClientRect();
    const mobile=anchor.classList.contains('account-mobile');
    popover.style.left=Math.max(8,Math.min(innerWidth-popover.offsetWidth-8,mobile?rect.right-popover.offsetWidth:rect.left))+'px';
    popover.style.top=Math.max(8,mobile?rect.bottom+8:rect.top-popover.offsetHeight-8)+'px';
  }
  async function toggle(trigger){
    if(anchor===trigger){close(true);return;}
    close();
    anchor=trigger;
    anchor.setAttribute('aria-expanded','true');
    paint();
    popover.hidden=false;
    place();
    popover.querySelector('button').focus({preventScroll:true});
    const id=++refreshId;
    try{
      const data=await api('/api/profile');
      if(id!==refreshId)return;
      packet=data;
      redraw();
    }catch{
      if(anchor===trigger&&!packet)popover.querySelector('small').textContent='요금제를 불러오지 못했어요.';
    }
  }
  function renderControls(){
    if(!anchor)return;
    const selector=anchor.classList.contains('account-mobile')?'.account-mobile':'.account-sidebar';
    const action=document.activeElement?.dataset.accountAction;
    anchor=document.querySelector(selector);
    if(!anchor){close();return;}
    anchor.setAttribute('aria-expanded','true');
    paint();
    place();
    if(action)popover.querySelector('[data-account-action="'+action+'"]')?.focus({preventScroll:true});
  }
  const input=(label,key,value,max,required=false)=>'<label class="field">'+label+'<input name="'+key+'" value="'+escape(value||'')+'" maxlength="'+max+'"'+(required?' required':'')+'></label>';
  const actions=()=>'<div class="formactions"><button type="button" class="minor" data-account-cancel>취소</button><button type="submit" class="btn">저장</button></div>';
  function summary(){
    const p=profile();
    return '<div class="account-summary account-profile-summary">'+avatar()+'<div><strong>'+escape(name())+'</strong>'+
      (p.profession?'<span>'+escape(p.profession)+'</span>':'')+'<small>'+escape(plan())+'</small></div></div>';
  }
  function profileModal(title,html,kind='profile'){
    modal(title,html);
    dialog.dataset.accountView=kind;
  }
  function profileHeader(editing){
    const p=profile();
    const portrait=editing?avatar():'<button type="button" class="account-avatar-edit" aria-label="프로필 캐릭터 변경">'+avatar()+'<span>'+icon('edit')+'</span></button>';
    return '<div class="account-hero">'+portrait+'<strong>'+escape(name())+'</strong>'+
      (p.profession?'<span class="account-job">'+escape(p.profession)+'</span>':'')+
      '<span class="account-plan">'+escape(plan())+'</span></div>';
  }
  function view(editing=false){
    const p=profile();
    const details=editing?'<form class="account-form">'+
      input('이름','name',name(),80,true)+input('직업','profession',p.profession,100)+input('소속','organization',p.organization,120)+actions()+'</form>':
      '<dl class="account-details">'+[['이름',name()],['직업',p.profession],['소속',p.organization]].map(([label,value])=>
        '<div><dt>'+label+'</dt><dd>'+escape(value||'미등록')+'</dd></div>').join('')+'</dl>';
    profileModal('내 프로필',profileHeader(editing)+'<section class="account-basics"><div class="account-section-heading"><h3>기본 정보</h3>'+
      (editing?'':'<button type="button" class="account-text-action" data-account-edit>'+icon('edit')+'편집</button>')+
      '</div>'+details+'</section>'+
      (editing||!preferencesEnabled?'':'<button type="button" class="account-personalize" data-account-personalize><span class="account-personalize-mark">'+martinLogo+
        '</span><span><strong>개인 맞춤 설정</strong><small>나에게 맞는 MARTIN을 만들어 보세요.</small></span>'+icon('next')+'</button>'));
    if(editing){
      const form=dialog.querySelector('form');
      bind(form,'profile',data=>({name:data.get('name'),profession:data.get('profession'),organization:data.get('organization')}),()=>view(),()=>view());
      form.elements.name.focus();
      return;
    }
    dialog.querySelector('[data-account-edit]').onclick=()=>view(true);
    dialog.querySelector('.account-avatar-edit').onclick=characterPicker;
    dialog.querySelector('[data-account-personalize]')?.addEventListener('click',()=>preferences());
  }
  function characterPicker(){
    const current=profile().character;
    profileModal('프로필 캐릭터','<form class="account-picker">'+
      '<p>나를 표현하는 캐릭터를 선택하세요.</p><div class="account-character-preview" aria-live="polite">'+avatar()+'</div>'+
      '<fieldset class="account-character-grid"><legend class="account-sr">프로필 캐릭터</legend>'+
      Object.entries(characters).map(([character,label])=>'<label class="account-character">'+
        '<input class="account-sr" type="radio" name="character" value="'+character+'"'+(character===current?' checked':'')+'>'+
        '<span class="account-character-frame">'+avatar(character)+'<span class="account-character-check">'+icon('check')+'</span></span>'+
        '<span>'+label+'</span></label>').join('')+'</fieldset>'+
      '<div class="formactions"><button type="button" class="minor" data-account-cancel>취소</button>'+
      '<button type="submit" class="btn"'+(current?'':' disabled')+'>선택 완료</button></div></form>','character');
    const form=dialog.querySelector('form');
    const submit=form.querySelector('[type=submit]');
    form.addEventListener('change',()=>{
      const selected=form.elements.character.value;
      form.querySelector('.account-character-preview').innerHTML=avatar(selected)+'<span class="account-sr">'+characters[selected]+'</span>';
      submit.disabled=false;
    });
    bind(form,'character',data=>({character:data.get('character')}),()=>view(),()=>view());
  }
  function bind(form,section,changes,onSaved,onCancel){
    const revision=packet.revision;
    const error=dialog.querySelector('.modalerror');
    form.querySelector('[data-account-cancel]').onclick=onCancel;
    form.onsubmit=async event=>{
      event.preventDefault();
      const submit=form.querySelector('[type=submit]');
      if(submit.disabled)return;
      error.textContent='';
      try{
        const body={section,revision,...changes(new FormData(form))};
        submit.disabled=true;
        ++refreshId;
        const updated=await api('/api/profile',{method:'POST',body:JSON.stringify(body)});
        ++refreshId;
        packet=updated;
        redraw();
        if(form.isConnected&&dialog.open)onSaved();
      }catch(errorResponse){error.textContent=errorResponse.message;}
      finally{submit.disabled=false;}
    };
  }
  function preferences(saved=false){
    const p=profile();
    modal('개인 맞춤 설정','<form class="account-form">'+(saved?'<p class="account-saved" role="status">설정을 저장했어요.</p>':'')+
      '<label class="tick"><input type="checkbox" name="enabled"'+(p.enabled?' checked':'')+'>개인 맞춤 설정 사용</label>'+
      '<label class="field">MARTIN이 나에 대해 알아야 할 정보<textarea name="about" maxlength="1500" placeholder="직업, 담당 업무, 일하는 방식을 알려주세요.">'+escape(p.about||'')+'</textarea></label>'+
      '<label class="field">MARTIN이 응답하는 방식<textarea name="style" maxlength="1500" placeholder="원하는 말투나 정리 방식을 알려주세요.">'+escape(p.style||'')+'</textarea></label>'+
      '<p class="small">활성화하면 입력한 내용이 AI 응답에 참고될 수 있어요. 고객의 개인정보는 입력하지 마세요.</p>'+
      '<button type="button" class="textbtn" data-account-reset>입력 내용 초기화</button>'+actions()+'</form>');
    const form=dialog.querySelector('form');
    form.querySelector('[data-account-reset]').onclick=()=>{form.elements.about.value='';form.elements.style.value='';form.elements.about.focus();};
    bind(form,'preferences',data=>({enabled:data.has('enabled'),about:data.get('about'),style:data.get('style')}),()=>preferences(true),()=>dialog.close());
  }
  async function open(action){
    close();
    document.body.classList.remove('menu');
    if(action==='usage'){await usage();return;}
    if(action==='settings'){settings();return;}
    if(!packet){
      try{await refresh();}
      catch{modal('개인 프로필','<p>프로필을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</p>');return;}
    }
    if(action==='profile')view();
    else if(action==='preferences')preferences();
    else if(action==='subscription'){
      const plus=packet.plan?.id==='plus';
      const complimentary=packet.plan?.type==='complimentary';
      const until=packet.plan?.expiresAt?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'long',timeStyle:'short'}).format(new Date(packet.plan.expiresAt)):'무기한';
      modal('구독 관리',summary()+(complimentary?'<p>DAYLINE에서 제공한 무료 이용권</p><p>결제 금액 0원 · 자동 결제 없음</p><p>이용권 만료 '+escape(until)+'</p>':'<p>'+escape(plus?'MARTIN Plus · 월 4,900원':'Plus 업그레이드 및 결제는 출시 예정이에요.')+'</p>'));
    }
  }
  document.addEventListener('click',event=>{
    const trigger=event.target.closest('.account-trigger');
    if(trigger){void toggle(trigger);return;}
    if(!popover.contains(event.target))close();
  });
  popover.addEventListener('click',event=>{
    const action=event.target.closest('[data-account-action]')?.dataset.accountAction;
    if(action)void open(action);
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!popover.hidden){event.preventDefault();close(true);}
  });
  window.addEventListener('resize',()=>{if(anchor)place();});
  return {avatar,button,refresh,renderControls,profile:()=>packet?.profile};
}
