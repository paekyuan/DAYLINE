import {currentLocation,kakaoLink,setupMapCards} from './martin-maps.js?v=visit-2';

const el=(tag,text,cls)=>{
  const node=document.createElement(tag);
  if(text!==undefined&&text!==null)node.textContent=text;
  if(cls)node.className=cls;
  return node;
};
const button=(text,click,cls='minor')=>{
  const node=el('button',text,cls);
  node.type='button';node.onclick=click;
  return node;
};
const link=(text,url)=>{
  const node=el('a',text,'minor');
  node.href=url;node.target='_blank';node.rel='noopener noreferrer';
  return node;
};
const formatDistance=value=>value>=1000?(value/1000).toFixed(1)+' km':value+' m';
const formatTime=value=>'약 '+Math.ceil(value/60)+'분';
const statusLabels={scheduled:'방문 예정',done:'방문 완료',cancelled:'방문 취소'};
const hasPoint=place=>Number.isFinite(place?.x)&&Number.isFinite(place?.y);

export function mountPlacePicker(root,{api,choose}){
  const search=root.querySelector('input'),submit=root.querySelector('button'),results=root.querySelector('.visit-places');
  async function find(){
    const query=search.value.trim();
    if(!query||submit.disabled)return;
    submit.disabled=true;results.textContent='장소를 찾고 있어요.';
    try{
      const data=await api('/api/visits/map',{method:'POST',body:JSON.stringify({op:'search',query})});
      if(search.value.trim()!==query)return;
      results.replaceChildren();
      if(!data.places.length){results.textContent='검색 결과가 없어요. 지역이나 도로명을 함께 입력해 보세요.';return;}
      for(const place of data.places){
        const option=button('',()=>{choose(place);results.textContent=place.title+' 선택됨';},'visit-place-option');
        option.append(el('strong',place.title),el('small',place.address));
        results.append(option);
      }
    }catch(error){if(search.value.trim()===query)results.textContent=error.message;}
    finally{submit.disabled=false;}
  }
  submit.onclick=find;
  search.addEventListener('input',()=>results.replaceChildren());
  search.onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();void find();}};
}

export function visitDesk({api,today,localDate,offset,time,icon,edit,meeting,record,update,askMartin}){
  let day=today(),selectedId,location,searchedPlace,routeCache,routeStamp,root,currentState,mapPlaces=[],rows=[];
  let view='map',mapTools;
  const mobile=matchMedia('(max-width:700px)');
  const iconButton=(label,glyph,action)=>{
    const control=button('',action,'iconbtn');
    control.innerHTML=icon(glyph);
    control.setAttribute('aria-label',label);
    control.title=label;
    return control;
  };
  const map=setupMapCards({api,endpoint:'/api/chat/sessions',compact:true,pickPlace:place=>{
    if(place.event)select(place.event,{fromMap:true});
  }});
  function name(row){
    return currentState.customers.find(c=>c.id===row.customer_id)?.name||row.visit.title||row.visit.address||row.title;
  }
  function setDay(next){
    if(!/^\d{4}-\d{2}-\d{2}$/u.test(next)||Number.isNaN(Date.parse(next)))return;
    day=next;selectedId=null;searchedPlace=null;routeCache=null;render(root,currentState);
  }
  function makeList(panel){
    const heading=el('h2','방문 일정');
    const list=el('ol',null,'visit-rows');
    rows.forEach((row,index)=>{
      const item=el('li');
      const rowButton=button('',()=>select(row.id,{fromList:true}),'visit-row');
      rowButton.dataset.visitId=row.id;
      rowButton.setAttribute('aria-pressed',String(row.id===selectedId));
      const number=el('span',row.status==='done'?'':String(index+1),'visit-number '+row.status);
      number.setAttribute('aria-hidden','true');
      if(row.status==='done')number.innerHTML=icon('check');
      const label=el('span',null,'visit-row-copy');
      label.append(el('strong',name(row)),el('small',row.visit.address||row.visit.title));
      const start=el('time',time(row.start_at));
      start.dateTime=row.start_at;
      rowButton.append(number,start,label,el('span',statusLabels[row.status],'visit-status '+row.status));
      item.append(rowButton);
      list.append(item);
    });
    panel.append(heading,list);
    if(!rows.length)list.replaceWith(el('p','선택한 날짜에 등록된 방문이 없어요.','visit-empty'));
    const route=button('방문 동선 보기',()=>{
      if(routeCache){showRoute(routeCache);return;}
      const confirmation=el('div',null,'visit-route-confirm');
      confirmation.append(el('p','이 날짜 방문지의 좌표를 카카오맵에 보내 자동차 동선을 조회해요.'),
        button('동선 조회',async()=>{
          route.disabled=true;confirmation.textContent='경로를 조회하고 있어요.';
          const requestedDay=day;
          try{
            const data=await api('/api/visits/map',{method:'POST',body:JSON.stringify({op:'route',date:day,confirmed:true})});
            if(day!==requestedDay||!confirmation.isConnected)return;
            routeCache=data;confirmation.remove();showRoute(data);showMap();
          }catch(error){confirmation.textContent=error.message;}
          finally{route.disabled=false;}
        }));
      route.parentNode.querySelector('.visit-route-confirm')?.remove();
      route.after(confirmation);
    });
    route.disabled=rows.filter(r=>r.status!=='cancelled').length<2;
    const footer=el('footer',null,'visit-list-footer');
    const progress=el('progress');
    progress.max=Math.max(1,rows.filter(r=>r.status!=='cancelled').length);
    progress.value=rows.filter(r=>r.status==='done').length;
    progress.setAttribute('aria-label','방문 완료 진행률');
    footer.append(progress,route,el('div',null,'visit-route-result'));
    panel.append(footer);
    if(routeCache)showRoute(routeCache,panel);
  }
  function showRoute(data,parent=root){
    const result=parent.querySelector('.visit-route-result');
    result.replaceChildren();
    if(data.totals)result.append(el('strong',formatDistance(data.totals.distance)+' · '+formatTime(data.totals.seconds)));
    else result.append(el('p','전체 거리와 시간은 모든 구간이 확인되면 표시돼요.','quiet'));
    const lookup=id=>rows.find(row=>row.id===id);
    for(const segment of data.segments){
      const a=lookup(segment.from),b=lookup(segment.to);
      if(!a||!b)continue;
      result.append(el('p',name(a)+' → '+name(b)+' · '+(Number.isFinite(segment.distance)?
        formatDistance(segment.distance)+' / '+formatTime(segment.seconds):'경로 미확인')));
      if(!Number.isFinite(segment.distance)&&hasPoint(a.visit)&&hasPoint(b.visit)){
        const point=row=>encodeURIComponent(row.visit.title||row.visit.address||'방문 장소')+','+row.visit.y+','+row.visit.x;
        result.append(link('카카오맵 길찾기','https://map.kakao.com/link/by/car/'+point(a)+'/'+point(b)));
      }
    }
    result.append(button('MARTIN 동선 분석',()=>askMartin(day+' 방문 동선을 분석해 줘. 시간은 바꾸지 말고 개선안을 제안해 줘.')));
  }
  function showDetail(){
    const detail=root.querySelector('.visit-detail');
    const row=rows.find(item=>item.id===selectedId);
    detail.replaceChildren();
    detail.hidden=!row;
    if(!row)return;
    const copy=el('div',null,'visit-detail-copy');
    const meta=el('div',null,'visit-detail-meta');
    meta.append(el('span',statusLabels[row.status],'visit-status '+row.status),el('span',time(row.start_at)+'–'+time(row.end_at)));
    const title=el('h2',name(row));
    const place=el('p',[row.visit.title,row.visit.address].filter((value,index,values)=>value&&values.indexOf(value)===index).join(' · '));
    const note=row.notes||row.source_text;
    copy.append(meta,title,place);
    if(note)copy.append(el('p',note,'visit-memo'));
    const actions=el('div',null,'visit-actions');
    const details=el('details',null,'visit-more');
    const more=el('div',null,'visit-more-actions');
    details.append(el('summary','더 보기','minor'),more);
    more.append(button('방문 수정',()=>edit({id:row.id})));
    if(hasPoint(row.visit))more.append(link('길찾기',kakaoLink({...row.visit,title:row.visit.title||row.visit.address},'to')));
    if(currentState.customers.some(c=>c.id===row.customer_id))more.append(button('고객 정보',()=>record('customers',row.customer_id)));
    more.append(button('일정 상세',()=>record('events',row.id)));
    if(row.status==='scheduled'){
      actions.append(button('방문 완료',()=>update(row.id,'done'),'btn'));
      more.append(button('방문 취소',()=>update(row.id,'cancelled')),button('상담 결과 기록',()=>meeting(row.id)));
    }else if(row.status==='done'){
      actions.append(button('상담 결과 기록',()=>meeting(row.id),'btn'),button('완료 취소',()=>update(row.id,'scheduled')));
      const consultation=currentState.consultations.find(item=>item.event_id===row.id);
      if(consultation?.next_date)more.append(button('다음 연락 일정 등록',()=>edit({contact:true,date:consultation.next_date,customer:row.customer_id})));
      more.append(button('다음 방문 등록',()=>edit({date:offset(day,1),customer:row.customer_id,place:row.visit})),
        button('후속 업무 등록',()=>edit({task:true,customer:row.customer_id})));
    }else actions.append(button('방문 예정으로 되돌리기',()=>update(row.id,'scheduled')));
    actions.append(details,iconButton('방문 상세 닫기','close',()=>{
      const previous=root.querySelector('.visit-row[aria-pressed=true]');
      select(null);
      if(mobile.matches)root.querySelector('.visit-view button[aria-pressed=true]')?.focus();
      else previous?.focus();
    }));
    detail.append(copy,actions);
  }
  function setView(next){
    view=next;
    root.dataset.view=next;
    root.querySelectorAll('[data-visit-view]').forEach(control=>control.setAttribute('aria-pressed',String(control.dataset.visitView===next)));
  }
  function select(id,{fromMap=false,fromList=false}={}){
    selectedId=id;
    let selectedButton;
    root.querySelectorAll('[data-visit-id]').forEach(btn=>{
      const selected=btn.dataset.visitId===id;
      btn.setAttribute('aria-pressed',String(selected));
      if(selected)selectedButton=btn;
    });
    if(fromMap&&!mobile.matches)selectedButton?.scrollIntoView({block:'nearest'});
    if(fromList&&mobile.matches)setView('map');
    showDetail();
    const index=mapPlaces.findIndex(place=>id&&place.event===id);
    if(!fromMap)map.select('visit-map',index);
    if(fromList&&mobile.matches)root.querySelector('.visit-view button[aria-pressed=true]')?.focus();
  }
  function showMap(focus){
    const host=root.querySelector('.visit-map-host');
    mapPlaces=rows.flatMap((row,index)=>hasPoint(row.visit)?[{...row.visit,number:index+1,status:row.status,title:row.visit.title||name(row),event:row.id}]:[]);
    if(location)mapPlaces.push({...location,title:'현재 위치',current:true});
    if(searchedPlace)mapPlaces.push({...searchedPlace,preview:true});
    const activeIndex=focus==='location'?mapPlaces.findIndex(place=>place.current):
      focus==='search'?mapPlaces.findIndex(place=>place.preview):
      mapPlaces.findIndex(place=>selectedId&&place.event===selectedId);
    map.capture({liveMap:{turn:'visit-map',places:mapPlaces,showEmptyMap:true,
      paths:routeCache?.segments.flatMap(segment=>segment.path?.length?[segment.path]:[])||[],activeIndex}});
    host.replaceChildren(map.build({id:'visit-map'},'visits',mapTools));
  }
  function render(target,state){
    root=target;currentState=state;
    rows=state.events.filter(row=>row.visit&&localDate(row.start_at)===day).sort((a,b)=>a.start_at.localeCompare(b.start_at));
    const stamp=JSON.stringify(rows.map(row=>[row.id,row.start_at,row.status,row.visit.x,row.visit.y]));
    if(stamp!==routeStamp){routeCache=null;routeStamp=stamp;}
    if(!rows.some(row=>row.id===selectedId))selectedId=null;
    root.className='visit-page';
    const head=el('header',null,'pagehead');
    const title=el('h1','방문 관리');
    const add=button('방문 추가',()=>edit({date:day}),'btn');
    add.insertAdjacentHTML('afterbegin',icon('plus'));
    head.append(title,add);

    const toolbar=el('div',null,'visit-date');
    const date=el('input');
    date.type='date';date.value=day;date.setAttribute('aria-label','방문 날짜 선택');
    date.onchange=()=>{setDay(date.value);root.querySelector('.visit-date input').focus({preventScroll:true});};
    const moveDay=(label,glyph,offsetBy)=>iconButton(label,glyph,()=>{
      setDay(offset(day,offsetBy));
      root.querySelector('.visit-date button[aria-label="'+label+'"]').focus({preventScroll:true});
    });
    const completed=rows.filter(r=>r.status==='done').length;
    const total=rows.filter(r=>r.status!=='cancelled').length;
    toolbar.append(moveDay('이전 날짜','prev',-1),date,moveDay('다음 날짜','next',1),
      button('오늘',()=>{setDay(today());root.querySelector('.visit-today').focus({preventScroll:true});},'minor visit-today'),
      el('span',completed+' / '+total+'건 완료','visit-progress-label'));

    const tabs=el('div',null,'visit-view');
    tabs.setAttribute('role','group');
    tabs.setAttribute('aria-label','방문 관리 보기');
    for(const [key,label] of [['map','지도'],['list','방문 일정']]){
      const tab=button(label,()=>setView(key),'minor');
      tab.dataset.visitView=key;
      tabs.append(tab);
    }
    const grid=el('div',null,'visit-grid'),mapPanel=el('section',null,'visit-map-panel'),list=el('section',null,'visit-list');
    mapTools=el('div',null,'visit-map-tools');
    const picker=el('div',null,'visit-picker');
    picker.innerHTML='<div class="visit-search ds-search"><input type="search" maxlength="160" aria-label="장소 또는 주소" placeholder="장소 또는 주소 검색"><button type="button" class="iconbtn" aria-label="검색">'+icon('search')+'</button></div><div class="visit-places" aria-live="polite"></div>';
    const addFromPlace=button('이 장소로 방문 추가',async()=>{
      if(document.fullscreenElement)await document.exitFullscreen();
      root.querySelector('.ai-map-expanded .ai-map-header button')?.click();
      edit({date:day,place:searchedPlace});
    },'minor visit-search-add');
    addFromPlace.hidden=!searchedPlace;
    picker.append(addFromPlace);
    mountPlacePicker(picker,{api,choose:place=>{
      searchedPlace=place;
      selectedId=null;
      select(null);
      picker.querySelector('input').value=place.title;
      addFromPlace.hidden=false;
      showMap('search');
      picker.querySelector('input').focus({preventScroll:true});
    }});
    picker.querySelector('input').addEventListener('input',()=>{addFromPlace.hidden=true;});
    if(searchedPlace)picker.querySelector('input').value=searchedPlace.title;
    const locationStatus=el('span',null,'visit-location-status');
    locationStatus.setAttribute('role','status');
    const locationButton=iconButton('현재 위치','target',async()=>{
      locationButton.disabled=true;
      locationStatus.textContent='현재 위치를 확인하고 있어요.';
      const requestingRoot=root;
      try{
        location=await currentLocation();
        if(root===requestingRoot&&root.isConnected){showMap('location');locationStatus.textContent='현재 위치를 표시했어요.';}
      }catch(error){locationStatus.textContent=error.message;}
      finally{locationButton.disabled=false;}
    });
    mapTools.append(picker,locationButton,locationStatus);
    mapPanel.append(el('div',null,'visit-map-host'),el('section',null,'visit-detail'));
    grid.append(list,mapPanel);
    root.replaceChildren(head,toolbar,tabs,grid);
    setView(view);makeList(list);showDetail();showMap();
  }
  return {render};
}
