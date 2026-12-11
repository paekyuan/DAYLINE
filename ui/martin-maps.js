const make=(tag,text,cls)=>{
  const element=document.createElement(tag);
  if(text)element.textContent=text;
  if(cls)element.className=cls;
  return element;
};
const button=(text,fn)=>{
  const element=make('button',text,'ai-map-action');
  element.type='button';
  element.onclick=fn;
  return element;
};
function link(text,url){
  const node=make('a',text,'ai-map-action');
  node.href=url;node.target='_blank';node.rel='noopener noreferrer';
  return node;
}
const routeLink=(data)=>{
  if(!data.routeMode||data.places.length!==2)return null;
  const mode=data.routeMode==='transit'?'traffic':data.routeMode;
  return 'https://map.kakao.com/link/by/'+mode+'/'+data.places.map(p=>encodeURIComponent(p.title)+','+p.y+','+p.x).join('/');
};
export const kakaoLink=(p,action)=>'https://map.kakao.com/link/'+action+'/'+encodeURIComponent(p.title)+','+p.y+','+p.x;
export function currentLocation(){
  return new Promise((resolve,reject)=>{
    if(!navigator.geolocation){reject(new Error('현재 위치를 사용할 수 없어요. 기준 장소를 알려주세요.'));return;}
    navigator.geolocation.getCurrentPosition(({coords})=>resolve({x:coords.longitude,y:coords.latitude}),
      ()=>reject(new Error('위치 권한을 허용하거나 기준 장소를 알려주세요.')),{timeout:12000,maximumAge:30000});
  });
}
const mapErrors={
  frame:'지도 창을 초기화하지 못했어요.',
  key:'지도 JavaScript 키를 불러오지 못했어요.',
  sdk:'카카오 지도 SDK 요청에 실패했어요. 네트워크와 등록 도메인을 확인해 주세요.',
  'sdk-runtime':'카카오 지도 SDK 초기화에 실패했어요.',
  sandbox:'브라우저가 지도 SDK 실행을 제한했어요.',
  csp:'브라우저 보안 정책이 지도 리소스 로딩을 차단했어요.',
  container:'지도 영역의 크기를 확인하지 못했어요.',
  map:'지도 화면을 초기화하지 못했어요.',
  tiles:'카카오 지도 타일 응답을 확인하지 못했어요.'
};

export function setupMapCards({api,endpoint,openRecord,schedule,pickPlace,compact=false}){
  const entries=new Map(),cards=new Map();
  let key;
  const keyForFrame=()=>key??=(api(endpoint+'?mapSdk=1').then(r=>r.key).catch(error=>{key=null;throw error;}));
  const listener=event=>{
    if(event.origin!=='null')return;
    for(const card of cards.values()){
      if(card.frame?.contentWindow!==event.source)continue;
      if(event.data?.type==='martin-map-frame-ready')card.start?.(event.data.value);
      if(event.data?.type==='martin-map-stage'&&Object.hasOwn(mapErrors,event.data.value))card.stage=event.data.value;
      if(event.data?.type==='martin-map-pin')card.select(event.data.value,false,true);
      if(event.data?.type==='martin-map-ready'){
        clearTimeout(card.timer);
        card.frame.dataset.loaded='true';
        card.retry?.remove();card.retry=null;
        if(!card.data?.sdkCheck)card.status.textContent=card.data?.notice||'';
        if(card.active>=0&&(compact||card.active>0))card.frame.contentWindow?.postMessage({type:'martin-map-highlight',index:card.active},'*');
        if(card.data?.sdkCheck)card.status.textContent='지도 SDK가 연결됐어요. REST 장소 검색 권한은 별도로 확인해야 해요.';
      }
      if(event.data?.type==='martin-map-error')card.fail?.(event.data.value);
      break;
    }
  };
  addEventListener('message',listener);
  const theme=()=>document.documentElement.dataset.theme;
  if(compact)addEventListener('dayline-theme-change',()=>{
    for(const card of cards.values())card.frame?.contentWindow?.postMessage({type:'martin-map-theme',theme:theme()},'*');
  });
  function build(turn,session,controls){
    const data=entries.get(turn.id);
    if(!data&&!turn.map)return null;
    const cached=cards.get(turn.id);
    if(cached?.data===data&&cached?.session===session)return cached.element;
    const section=make('section',null,'ai-map-card');
    section.setAttribute('aria-label',compact?'방문 위치 지도':'Martin 지도');
    const card={data,session,element:section};
    cards.set(turn.id,card);
    const header=make('header',null,'ai-map-header');
    if(!compact)header.append(make('strong','카카오 지도'));
    section.append(header);
    const status=make('p',data?.notice||'','ai-map-status');status.setAttribute('role','status');
    card.status=status;section.append(status);
    const restore=async(control,options)=>{
      control.disabled=true;
      status.textContent='위치 정보를 확인하고 있어요.';
      try{
        const {map}=await api(endpoint,{method:'POST',body:JSON.stringify({op:'restoreMap',id:session,messageId:turn.id,...await options()})});
        entries.set(turn.id,map);
        section.replaceWith(build(turn,session));
      }catch(error){status.textContent=error.message;control.disabled=false;}
    };
    function mapFrame(positions,path,diagnostic=false,paths){
      const frame=make('iframe',null,'ai-map-frame');
      frame.title=diagnostic?'카카오 지도 SDK 연결 확인':'카카오 지도와 장소 마커';
      frame.sandbox='allow-scripts';
      frame.referrerPolicy='origin';
      card.frame=frame;
      card.stage='frame';
      let initializedToken;
      const fail=reason=>{
        if(card.frame!==frame||!frame.isConnected||frame.dataset.loaded==='true')return;
        clearTimeout(card.timer);
        status.textContent=mapErrors[reason]||mapErrors.frame;
        console.warn('[Martin Maps] render stage:',Object.hasOwn(mapErrors,reason)?reason:'frame');
        if(card.retry)return;
        card.retry=button('지도 다시 불러오기',()=>{
          key=null;
          card.retry.remove();card.retry=null;
          status.textContent=data?.notice||'';
          frame.replaceWith(mapFrame(positions,path,diagnostic,paths));
        });
        status.after(card.retry);
      };
      card.fail=fail;
      card.start=async token=>{
        if(typeof token!=='string'||initializedToken===token||card.frame!==frame||!frame.isConnected)return;
        initializedToken=token;
        delete frame.dataset.loaded;
        try{
          card.stage='key';
          const value=await keyForFrame();
          if(initializedToken!==token||card.frame!==frame||!frame.isConnected)return;
          frame.contentWindow.postMessage({type:'martin-map-init',token,key:value,places:positions,path,paths,diagnostic,showEmptyMap:data?.showEmptyMap===true,compact,theme:compact?theme():undefined},'*');
        }catch{if(initializedToken===token)fail('key');}
      };
      frame.addEventListener('load',()=>{
        if(card.frame!==frame||!frame.isConnected)return;
        clearTimeout(card.timer);
        if(frame.dataset.loaded!=='true')card.timer=setTimeout(()=>fail(card.stage),23000);
        frame.contentWindow?.postMessage({type:'martin-map-ping'},'*');
      });
      frame.src='/martin-map-frame.html?v=visit-2';
      return frame;
    }
    if(!data?.places?.length&&!data?.showEmptyMap){
      const info=data??turn.map;
      if(info.needsLocation){
        const use=button('현재 위치 사용',()=>restore(use,async()=>({location:await currentLocation()})));
        section.append(use);
      }else if(info.needsRecords){
        const confirm=button('카카오맵에 위치 확인',()=>restore(confirm,async()=>({confirmedLocation:true})));
        section.append(confirm);
      }else if(!data&&info.restore){
        const open=button('지도 다시 열기',()=>restore(open,async()=>({})));
        section.append(open);
      }else if(data?.sdkCheck){
        const check=button('지도 SDK 연결 확인',()=>{
          check.remove();
          section.append(mapFrame([],[],true));
        });
        section.append(check);
      }else if(!data)status.textContent='현재 위치를 사용한 지도예요. 새 대화에서 위치를 다시 확인할 수 있어요.';
      return section;
    }
    let active=Number.isInteger(data.activeIndex)?data.activeIndex:0;
    const frame=mapFrame(data.places.map(({x,y,title,status,number,current,preview})=>({x,y,title,status,number,current,preview})),data.route?.path,false,data.paths);
    section.append(frame);
    const expand=button('전체 화면',async()=>{
      if(document.fullscreenElement===section){await document.exitFullscreen();return;}
      if(section.classList.contains('ai-map-expanded')){
        if(typeof section.hidePopover==='function'&&section.matches(':popover-open'))section.hidePopover();
        section.removeAttribute('popover');
        section.classList.remove('ai-map-expanded');
        expand.textContent='전체 화면';
      }else{
        try{await section.requestFullscreen();}catch{
          section.classList.add('ai-map-expanded');
          if(typeof section.showPopover==='function'){
            section.setAttribute('popover','manual');
            try{section.showPopover();}catch{section.removeAttribute('popover');}
          }
          expand.textContent='전체 화면 닫기';
        }
      }
      card.frame?.contentWindow?.postMessage({type:'martin-map-relayout'},'*');
    });
    header.append(expand);
    if(controls)section.append(controls);
    section.addEventListener('fullscreenchange',()=>{
      expand.textContent=document.fullscreenElement===section?'전체 화면 닫기':'전체 화면';
      card.frame?.contentWindow?.postMessage({type:'martin-map-relayout'},'*');
    });
    if(data.route){
      const distance=data.route.distance>=1000?(data.route.distance/1000).toLocaleString('ko-KR',{maximumFractionDigits:1})+' km':data.route.distance+' m';
      section.append(make('p',data.route.mode+' · '+distance+' · 약 '+Math.max(1,Math.ceil(data.route.seconds/60))+'분','ai-map-route'));
    }
    if(data.missing)section.append(make('p',data.missing+'개 일정의 장소는 확정하지 못했어요.','ai-map-status'));
    const list=make('ol',null,'ai-map-list');
    const items=data.places.map((place,index)=>{
      const item=make('li');
      const pick=button((index+1)+'. '+place.title,()=>select(index,true));
      pick.className='ai-map-pick';
      pick.setAttribute('aria-pressed',String(index===active));
      item.append(pick);
      if(place.address)item.append(make('small',place.address));
      if(place.category)item.append(make('small',place.category));
      if(data.distanceBasis&&Number.isFinite(place.distance))item.append(make('small','기준점에서 '+place.distance+' m'));
      const actions=make('div',null,'ai-map-actions');
      actions.append(link('카카오맵 열기',place.url||kakaoLink(place,'map')),link('길찾기',routeLink(data)||kakaoLink(place,'to')));
      if(place.event)actions.append(button('관련 일정 보기',()=>openRecord?.('events',place.event)));
      actions.append(button('방문 일정에 추가',()=>schedule?.(place,data.visit)));
      item.append(actions);list.append(item);
      return {item,pick};
    });
    function select(index,pan,notify=false){
      if(!Number.isInteger(index)||!items[index]&&!(compact&&index===-1))return;
      active=index;card.active=index;
      if(notify)pickPlace?.(data.places[index]);
      items.forEach(({item,pick},i)=>{item.classList.toggle('active',i===active);pick.setAttribute('aria-pressed',String(i===active));});
      if(pan)card.frame?.contentWindow?.postMessage({type:'martin-map-highlight',index},'*');
    }
    card.select=select;
    select(active,false);
    if(!compact)section.append(list);
    return section;
  }
  return {capture(packet){if(packet.liveMap)entries.set(packet.liveMap.turn,packet.liveMap);},build,select(id,index){cards.get(id)?.select?.(index,true);}};
}
