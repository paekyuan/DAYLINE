import {currentLocation,kakaoLink,setupMapCards} from './martin-maps.js?v=visit-1';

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
      results.replaceChildren();
      if(!data.places.length){results.textContent='검색 결과가 없어요. 지역이나 도로명을 함께 입력해 보세요.';return;}
      for(const place of data.places){
        const option=button('',()=>{choose(place);results.textContent=place.title+' 선택됨';},'visit-place-option');
        option.append(el('strong',place.title),el('small',place.address));
        results.append(option);
      }
    }catch(error){results.textContent=error.message;}
    finally{submit.disabled=false;}
  }
  submit.onclick=find;
  search.onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();void find();}};
}

export function visitDesk({api,today,localDate,formatDay,offset,time,icon,edit,meeting,record,update,askMartin}){
  let day=today(),selectedId,location,routeCache,routeStamp,root,currentState,mapPlaces=[],rows=[];
  const map=setupMapCards({api,endpoint:'/api/chat/sessions',compact:true,pickPlace:place=>{
    if(place.event)select(place.event,true);
  }});
  function name(row){
    return currentState.customers.find(c=>c.id===row.customer_id)?.name||row.visit.title||row.visit.address||row.title;
  }
  function setDay(next){
    if(!/^\d{4}-\d{2}-\d{2}$/u.test(next)||Number.isNaN(Date.parse(next)))return;
    day=next;selectedId=null;routeCache=null;render(root,currentState);
  }
  function makeList(panel){
    panel.append(el('h2','방문 일정'));
    if(!rows.length)panel.append(el('p','선택한 날짜에 등록된 방문이 없어요.','quiet'));
    const list=el('div',null,'visit-rows');
    rows.forEach((row,index)=>{
      const rowButton=button('',()=>select(row.id,true),'visit-row');
      rowButton.dataset.visitId=row.id;
      rowButton.setAttribute('aria-pressed',String(row.id===selectedId));
      const label=el('span',null,'visit-row-copy');
      label.append(el('strong',name(row)),el('small',row.visit.purpose||row.title));
      if(!hasPoint(row.visit))label.append(el('small','지도로 확인한 위치 없음','quiet'));
      rowButton.append(el('span',String(index+1),'visit-number '+row.status),el('time',time(row.start_at)),label,
        el('span',statusLabels[row.status],'visit-status '+row.status));
      list.append(rowButton);
    });
    panel.append(list);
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
    panel.append(route,el('div',null,'visit-route-result'));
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
    detail.replaceChildren();
    const row=rows.find(item=>item.id===selectedId);
    detail.append(el('h2','방문 상세 정보'));
    if(!row){detail.append(el('p','방문 일정을 선택해 주세요.','quiet'));return;}
    const title=el('h3',name(row));
    title.append(el('span',statusLabels[row.status],'visit-status '+row.status));
    detail.append(title);
    const facts=el('dl',null,'visit-facts');
    for(const [label,value] of [['방문 시간',formatDay(localDate(row.start_at))+' · '+time(row.start_at)+'–'+time(row.end_at)],
      ['주소',row.visit.address||'등록된 주소 없음'],['방문 목적',row.visit.purpose||'별도 목적 없음'],['일정 내용',row.source_text||row.title],
      ['MARTIN 요약',row.organized&&!row.organized.stale?row.organized.body:null]]){
      if(value)facts.append(el('dt',label),el('dd',value));
    }
    detail.append(facts);
    const actions=el('div',null,'visit-actions');
    if(hasPoint(row.visit))actions.append(link('길찾기',kakaoLink({...row.visit,title:row.visit.title||row.visit.address},'to')));
    else actions.append(button('지도 위치 연결',()=>edit({id:row.id})));
    if(currentState.customers.some(c=>c.id===row.customer_id))actions.append(button('고객 정보',()=>record('customers',row.customer_id)));
    actions.append(button('일정 상세',()=>record('events',row.id)),button('방문 수정',()=>edit({id:row.id})),
      button('상담 결과 기록',()=>meeting(row.id),'btn'));
    if(row.status==='scheduled'){
      actions.append(button('방문 완료',()=>update(row.id,'done')),button('방문 취소',()=>update(row.id,'cancelled')));
    }else actions.append(button('방문 예정으로 되돌리기',()=>update(row.id,'scheduled')));
    if(row.status==='done'){
      const note=currentState.consultations.find(item=>item.event_id===row.id);
      if(note?.next_date)actions.append(button('다음 연락 일정 등록',()=>edit({contact:true,date:note.next_date,customer:row.customer_id})));
      actions.append(button('다음 방문 등록',()=>edit({date:offset(day,1),customer:row.customer_id,place:row.visit})),
        button('후속 업무 등록',()=>edit({task:true,customer:row.customer_id})));
    }
    detail.append(actions);
  }
  function select(id,pan){
    selectedId=id;
    root.querySelectorAll('[data-visit-id]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.visitId===id)));
    showDetail();
    const index=mapPlaces.findIndex(place=>place.event===id);
    if(pan&&index>=0)map.select('visit-map',index);
  }
  function showMap(){
    const host=root.querySelector('.visit-map-host');
    mapPlaces=rows.flatMap((row,index)=>hasPoint(row.visit)?[{...row.visit,number:index+1,status:row.status,title:row.visit.title||name(row),event:row.id}]:[]);
    if(location)mapPlaces.push({...location,title:'현재 위치',current:true});
    map.capture({liveMap:{turn:'visit-map',places:mapPlaces,showEmptyMap:true,
      paths:routeCache?.segments.flatMap(segment=>segment.path?.length?[segment.path]:[])||[],
      activeIndex:Math.max(0,mapPlaces.findIndex(place=>place.event===selectedId))}});
    host.replaceChildren(map.build({id:'visit-map'},'visits'));
  }
  function render(target,state){
    root=target;currentState=state;
    rows=state.events.filter(row=>row.visit&&localDate(row.start_at)===day).sort((a,b)=>a.start_at.localeCompare(b.start_at));
    const stamp=JSON.stringify(rows.map(row=>[row.id,row.start_at,row.status,row.visit.x,row.visit.y]));
    if(stamp!==routeStamp){routeCache=null;routeStamp=stamp;}
    if(!rows.some(row=>row.id===selectedId))selectedId=rows[0]?.id;
    root.className='visit-page';
    const head=el('header',null,'pagehead');
    const title=el('div');title.append(el('h1','방문 관리'),el('p','방문 계획부터 상담 결과까지.','sub'));
    const add=button('방문 추가',()=>edit({date:day}),'btn');
    add.insertAdjacentHTML('afterbegin',icon('plus'));
    head.append(title,add);
    const toolbar=el('section',null,'visit-date');
    const date=el('input');date.type='date';date.value=day;date.setAttribute('aria-label','방문 날짜 선택');date.onchange=()=>setDay(date.value);
    const previous=button('‹',()=>setDay(offset(day,-1)));previous.setAttribute('aria-label','이전 날짜');
    const next=button('›',()=>setDay(offset(day,1)));next.setAttribute('aria-label','다음 날짜');
    toolbar.append(previous,el('strong',formatDay(day)),next,button('오늘',()=>setDay(today())),date);
    const summary=el('section',null,'visit-stats');
    for(const [label,count] of [['방문 일정',rows.filter(r=>r.status!=='cancelled').length],['방문 완료',rows.filter(r=>r.status==='done').length],
      ['남은 방문',rows.filter(r=>r.status==='scheduled').length]]){
      const stat=el('article');stat.append(el('span',label),el('strong',String(count)));summary.append(stat);
    }
    const grid=el('div',null,'visit-grid'),mapPanel=el('section',null,'visit-map-panel'),list=el('section',null,'visit-list');
    const mapTools=el('div',null,'visit-map-tools');
    const picker=el('div',null,'visit-picker');
    picker.innerHTML='<div class="visit-search"><input type="search" maxlength="160" aria-label="장소 또는 주소" placeholder="장소 또는 주소 검색"><button type="button" class="minor">검색</button></div><div class="visit-places" aria-live="polite"></div>';
    mountPlacePicker(picker,{api,choose:place=>edit({date:day,place})});
    const locationStatus=el('span',null,'quiet');locationStatus.setAttribute('role','status');
    mapTools.append(picker,button('현재 위치',async()=>{
      try{location=await currentLocation();showMap();locationStatus.textContent='현재 위치를 표시했어요.';}
      catch(error){locationStatus.textContent=error.message;}
    }),locationStatus);
    mapPanel.append(mapTools,el('div',null,'visit-map-host'));grid.append(mapPanel,list);
    root.replaceChildren(head,toolbar,summary,grid,el('section',null,'visit-detail'));
    makeList(list);showDetail();showMap();
  }
  return {render};
}
