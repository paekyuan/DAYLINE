// The provider renders its own basemap. Match the surrounding DAYLINE controls.
if (parent !== window) {
  try {
    const parentRoot = parent.document.documentElement;
    const syncTheme = () => {
      document.documentElement.dataset.theme = parentRoot.dataset.theme || 'light';
    };
    syncTheme();
    new MutationObserver(syncTheme).observe(parentRoot, {attributes:true, attributeFilter:['data-theme']});
  } catch {
    // Standalone frames use the browser's color scheme.
  }
}

const origin=new URL(location.href).origin;
const box=document.querySelector('#map'),status=document.querySelector('#status');
let map,overlays=[],places=[],pinInfo,stage='frame',timeout,firstTiles=false;
const frameToken=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
const tell=(type,value)=>parent.postMessage({type,value},origin);
function setStage(next){
  stage=next;
  tell('martin-map-stage',next);
}
function fail(reason=stage){
  if(firstTiles)return;
  clearTimeout(timeout);
  status.textContent='지도 렌더링을 완료하지 못했어요.';
  tell('martin-map-error',reason);
}
function relayout(){
  if(!map||!box.clientWidth||!box.clientHeight)return;
  const center=map.getCenter();
  map.relayout();
  map.setCenter(center);
}
function loadTiles(payload){
  const deadline=Date.now()+16000;
  const attempt=()=>{
    if(map||Date.now()>=deadline)return;
    if(box.clientWidth<2||box.clientHeight<2){
      setTimeout(attempt,150);
      return;
    }
    setStage('map');
    try{draw(payload);}catch(error){fail(error.name==='SecurityError'?'sandbox':'map');}
  };
  setStage('container');
  // A scrollable conversation can leave the iframe outside its visible region.
  // In that case animation frames and resize observations may be suspended.
  attempt();
}
function highlight(index,pan){
  if(index!==-1&&!overlays[index])return;
  overlays.forEach((overlay,i)=>overlay.getContent().classList.toggle('selected',i===index));
  pinInfo?.close();
  if(index===-1)return;
  if(pan)map.panTo(overlays[index].getPosition());
  const label=document.createElement('span');
  label.textContent=places[index].title;
  const container=document.createElement('div');
  container.className='map-pin-label';
  container.append(label);
  pinInfo=new kakao.maps.InfoWindow({position:overlays[index].getPosition(),content:container,removable:true});
  pinInfo.open(map);
}
function draw(payload){
  places=payload.places;
  const positions=places.map(place=>new kakao.maps.LatLng(place.y,place.x));
  if(!positions.length&&!payload.diagnostic&&!payload.showEmptyMap)return;
  // This is the public map center in Kakao's official Web SDK guide, used only by the Owner's connection check.
  map=new kakao.maps.Map(box,{center:positions[0]??(payload.diagnostic?new kakao.maps.LatLng(33.450701,126.570667):new kakao.maps.LatLng(37.5665,126.9780)),level:positions.length?4:8});
  const bounds=new kakao.maps.LatLngBounds();
  overlays=positions.map((position,index)=>{
    bounds.extend(position);
    const content=document.createElement('button');
    content.type='button';
    const place=places[index];
    content.textContent=place.current?'':place.status==='done'?'✓':place.preview?'⌖':place.number??index+1;
    content.setAttribute('aria-label',places[index].title);
    content.style.cssText='width:32px;height:32px;border:2px solid var(--dlt-on-strong);border-radius:50%;background:var(--dlt-map-marker);color:var(--dlt-on-strong);font-size:14px;font-weight:700;box-shadow:0 1px 5px var(--dlt-shadow)';
    if(payload.compact&&!place.current&&!place.preview&&place.status==='scheduled')content.style.background='var(--dlt-strong-surface)';
    if(place.current)content.style.cssText+=';width:17px;height:17px;background:var(--dlt-map-position);cursor:default';
    else if(place.status==='done')content.style.background='var(--dlt-map-completed)';
    else if(place.status==='cancelled')content.style.background='var(--dlt-map-cancelled)';
    content.addEventListener('click',()=>{highlight(index,false);tell('martin-map-pin',index);});
    return new kakao.maps.CustomOverlay({position,content,map,clickable:true,xAnchor:.5,yAnchor:.5});
  });
  const paths=payload.paths??[payload.path??[]];
  for(const points of paths){
    const line=points.map(p=>new kakao.maps.LatLng(p.y,p.x));
    if(!line.length)continue;
    line.forEach(p=>bounds.extend(p));
    new kakao.maps.Polyline({map,path:line,strokeWeight:5,strokeColor:getComputedStyle(document.documentElement).getPropertyValue('--dlt-map-route').trim(),strokeOpacity:.85});
  }
  if(positions.length>1||paths.some(points=>points.length))map.setBounds(bounds,35,35,35,35);
  document.querySelector('#plus').onclick=()=>map.setLevel(Math.max(1,map.getLevel()-1));
  document.querySelector('#minus').onclick=()=>map.setLevel(Math.min(14,map.getLevel()+1));
  setStage('tiles');
  kakao.maps.event.addListener(map,'tilesloaded',()=>{
    if(firstTiles)return;
    firstTiles=true;
    clearTimeout(timeout);
    status.textContent=payload.diagnostic?'카카오 지도 SDK 진단 화면':'';
    tell('martin-map-ready');
  });
  if(typeof ResizeObserver==='function')new ResizeObserver(relayout).observe(box);
  addEventListener('resize',relayout);
}
function applyTheme(theme){
  if(theme==='light'||theme==='dark')document.documentElement.dataset.theme=theme;
}
let loaded=false;
addEventListener('message',event=>{
  if(event.source!==parent||event.origin!==origin)return;
  if(event.data?.type==='martin-map-ping'){tell('martin-map-frame-ready',frameToken);return;}
  if(event.data?.type==='martin-map-relayout'){requestAnimationFrame(relayout);return;}
  if(event.data?.type==='martin-map-highlight'){highlight(event.data.index,true);return;}
  if(event.data?.type==='martin-map-theme'){applyTheme(event.data.theme);return;}
  if(event.data?.type!=='martin-map-init'||event.data.token!==frameToken||loaded)return;
  loaded=true;
  const {key,places,path,paths,diagnostic,showEmptyMap,compact,theme}=event.data;
  if(compact){document.body.classList.add('visit-map-frame');applyTheme(theme);}
  if(typeof key!=='string'||!key.trim()){fail('key');return;}
  const script=document.createElement('script');
  script.referrerPolicy='origin';
  script.src='https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&appkey='+encodeURIComponent(key.trim());
  timeout=setTimeout(()=>fail(),18000);
  setStage('sdk');
  script.addEventListener('error',()=>fail('sdk'));
  script.addEventListener('load',()=>{
    if(!window.kakao?.maps?.load){fail('sdk-runtime');return;}
    setStage('sdk-runtime');
    try{kakao.maps.load(()=>loadTiles({places,path,paths,diagnostic,showEmptyMap,compact}));}catch(error){fail(error.name==='SecurityError'?'sandbox':'sdk-runtime');}
  });
  document.head.append(script);
});
addEventListener('securitypolicyviolation',event=>{
  if(!firstTiles&&/^https:\/\/(?:[^/]+\.)?(?:kakao\.com|kakaocdn\.net|daumcdn\.net|daum\.net)(?:\/|$)/u.test(event.blockedURI))
    fail('csp');
});
tell('martin-map-frame-ready',frameToken);
