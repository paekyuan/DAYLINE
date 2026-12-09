import * as workCatalog from './widget-registry-grid.js?v=widget-refinement';
import * as workGrid from './widget-layout-grid.js?v=study-foundation';
import {renderWidget,node,button,updateClock,updateLocalClock} from './widget-views-weather.js?v=study-refinement';
import {setupMapCards} from './martin-maps.js?v=visit-1';

const shadeNames=['화이트','네이비','소프트 블루','세이지','라벤더','샌드'];
const apiURL=id=>'/api/widgets?'+new URLSearchParams({id});
const personal={note:{text:''},countdown:{title:'',date:'',start:''},'free-time':{start:'09:00',end:'18:00'},
 'world-clock':{zones:['Asia/Seoul','Europe/London','America/New_York']},completion:{period:30},
 goals:{title:'',progress:0},habits:{title:'',days:[]},performance:{target:0},weather:{region:'seoul'},
 quote:{text:''},links:{links:[]},photo:{photos:[],fit:'cover',x:50,y:50}};
const emptyState={customers:[],consultations:[],events:[],tasks:[],message_drafts:[]};
const samples=()=>{
 const now=new Date(), slot=new Date(+now+3600000), end=new Date(+now+7200000);
 return {...emptyState,events:[{id:'preview',title:'프로젝트 점검 미팅',status:'scheduled',start_at:slot.toISOString(),end_at:end.toISOString()}],
  tasks:[{id:'preview',title:'미팅 자료 준비',status:'pending'},{id:'two',title:'정리한 내용 공유',status:'pending'}]};
};
async function compress(file){
 if(!['image/jpeg','image/png','image/webp','image/avif'].includes(file?.type)||file.size>12000000)throw Error('12MB 이하의 JPEG, PNG, WebP 또는 AVIF를 선택해 주세요.');
 const image=await createImageBitmap(file);
 try{
   const canvas=document.createElement('canvas');
   for(const limit of [720,540,400,300]){
     const scale=Math.min(1,limit/Math.max(image.width,image.height));
     canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
     canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
     const src=canvas.toDataURL('image/webp',0.78);
     if(src.startsWith('data:image/webp;')&&src.length<=150000)return {id:crypto.randomUUID(),src};
   }
   throw Error('이 사진을 압축할 수 없어요.');
 }finally{image.close();}
}
function textField(parent,label,value,type='text',attributes={}){
 const wrap=node('label',label);
 const input=type==='textarea'?node('textarea'):node('input');
 if(type!=='textarea')input.type=type;
 Object.assign(input,attributes);input.value=value??'';wrap.append(input);parent.append(wrap);return input;
}
function selection(parent,label,choices,value){
 const wrap=node('label',label),field=node('select');
 for(const [key,caption] of choices){const option=node('option',caption);option.value=key;field.append(option);}
 field.value=value??'';wrap.append(field);parent.append(wrap);return field;
}
export function createWidgets({api,icon,actions,profile,errorToast,launchMap,catalog=workCatalog,layout=workGrid,storage,workspaceName="업무 공간",suggestions,widgetLimit=54,onePerKind=false,customCard,guest=()=>false,login}){
 const {registry,groups,summaryKinds,columns,colors,emptyLayout,regions,cities}=catalog;
 const {packWidgets,placeWidget,migrateLayout,widgetWidth,widgetDimensions,canPlaceWidget,rememberPlacements}=layout;
 function sizeLabel(kind,size,device){
  const {w,h}=widgetDimensions(kind,size,device);
  return w+' × '+h+'칸'+(w!==size?' (가로 '+size+'칸 규격)':'');
 }
 let mount, toolbar, state, version, saved, draft, revision=0, activeDevice, layoutReady, layoutError, grid, editing=false, status, briefing;
 let gallery, configure, menu, moving, added, focusHandle;
 const data=new Map(), shared=new Map(), choices=new Map(), liveMaps=new Map();
 let nextMap=0, noteTimer, statusTimer;
 const widthObserver=new ResizeObserver(()=>{if(activeDevice!==device()&&!moving)paint();});
 const cur=()=>draft||saved||emptyLayout();
 const phone=matchMedia('(max-width: 599px), (max-height: 500px) and (pointer: coarse)');
 const device=()=>phone.matches?'phone':innerWidth<1100?'tablet':'desktop';
 const resource=key=>data.get(key)?.value??personal[key]??{};
 const loadValue=key=>api(apiURL(key));
 const postValue=(key,value,revision)=>api(apiURL(key),{method:'POST',body:JSON.stringify({revision,value})});
 function notify(){if(gallery?.open){gallery.refreshWeather?.();return;}if(mount?.isConnected)paint();}
 async function loadLayout(){
  if(layoutReady)return layoutReady;
  layoutReady=(storage?storage.read():loadValue('layout-v3')).then(async packet=>{
    const previous=storage?packet.value:packet.value??(await loadValue('layout-v2')).value??(await loadValue('layout')).value;
    saved=migrateLayout(previous);revision=packet.revision;layoutError=null;
  })
   .catch(e=>{layoutError=e.message;}).finally(notify);
  return layoutReady;
 }
 function cached(map,key,fn,ttl){
   let entry=map.get(key);
   if(editing&&map===shared&&!key.startsWith('weather:')||entry&&(entry.pending||entry.until>Date.now()))return entry;
   entry={...entry,pending:true,error:null};map.set(key,entry);
   entry.promise=Promise.resolve().then(fn).then(value=>{entry.value=value;entry.until=Date.now()+ttl;})
    .catch(e=>{entry.error=e.message;entry.until=Date.now()+60000;}).finally(()=>{entry.pending=false;notify();});
   return entry;
 }
 const need=key=>cached(data,key,async()=>{const r=await loadValue(key);const current=data.get(key);current.revision=r.revision;return r.value??personal[key]??{};},300000);
 async function saveContent(key,value){
   let entry=data.get(key)||need(key);
   if(entry.pending)await entry.promise;
   if(entry.revision==null){errorToast(entry.error||'저장 상태를 확인할 수 없어요.');return;}
   if(entry.saving){entry.queued=value;return entry.saving;}
   entry.saving=(async()=>{
     let next=value;
     do{
       entry.queued=undefined;
       try{
         const updated=await postValue(key,next,entry.revision??0);
         Object.assign(entry,updated,{error:null,until:Date.now()+300000});
       }catch(e){entry.error=e.message;errorToast(e.message);return;}
       next=entry.queued;
     }while(next);
   })().finally(()=>{entry.saving=null;notify();});
   return entry.saving;
 }
 function bindExternal(kind){
   if(kind==='usage')return {usage:cached(shared,'usage',()=>api('/api/ai/usage'),60000)};
   if(kind==='memory')return {memory:cached(shared,'memory',async()=>(await loadValue('memory')).memory,120000)};
   if(kind==='radar'||kind==='recommend')return {radar:cached(shared,'radar',()=>api('/api/radar'),60000)};
   if(['chat','search'].includes(kind)){
     if(kind==='chat')return {history:cached(shared,'history',async()=>(await api('/api/chat/sessions')).sessions,120000)};
     return {searchHistory:cached(shared,'searchHistory',async()=>(await loadValue('search-history')).results,120000)};
   }
   if(kind==='weather'){
     const region=resource('weather').region;
     return region&&!data.get('weather')?.pending?{weather:cached(shared,'weather:'+region,()=>api(apiURL('weather-feed')+'&region='+encodeURIComponent(region)),10800000)}:{};
   }
   if(kind==='places'||kind==='visit-route')return {[kind==='places'?'places':'route']:shared.get(kind)};
   return {};
 }
 function mapView(widget,points,route){
   const signature=JSON.stringify([points,route?.segments]);
   const current=liveMaps.get(widget.id);
   if(current?.signature===signature)return current.node;
   const cards=setupMapCards({api,endpoint:'/api/chat/sessions',compact:true,pickPlace:p=>{if(p.event)actions.record('events',p.event);else launchMap(p);}});
   const id='widget-'+(++nextMap);
   cards.capture({liveMap:{turn:id,places:points,paths:route?.segments.flatMap(s=>s.path?.length?[s.path]:[])||[]}});
   const host=node('div',null,'widget-map');host.append(cards.build({id},id));
   liveMaps.set(widget.id,{signature,node:host});return host;
 }
 function loadPlaces(text,b){
   b.disabled=true;
   shared.delete('places');
   cached(shared,'places',async()=>(await api('/api/visits/map',{method:'POST',body:JSON.stringify({op:'search',query:text})})).places,60000);
   notify();
 }
 function route(){
   if(!confirm('오늘 방문 위치를 카카오맵에 보내 자동차 경로를 조회할까요?'))return;
   const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',dateStyle:'short'}).format(new Date());
   cached(shared,'visit-route',()=>api('/api/visits/map',{method:'POST',body:JSON.stringify({op:'route',date,confirmed:true})}),120000);
   notify();
 }
 async function makeBrief(){
   if(briefing)return;
   briefing=true;notify();
   try{
      const r=await api('/api/chat',{method:'POST',body:JSON.stringify({action:'briefing',widget:true})});
      if(r.widget)Object.assign(data.get('briefing')||{},r.widget);
      else throw Error('저장된 브리핑을 확인할 수 없어요.');
   }catch(e){errorToast(e.message);}
   finally{briefing=false;notify();}
 }
 function card(widget,size,{preview=false}={}){
   const d=registry[widget.kind], box=node('article',null,'widget-card widget-'+size+' tone-'+widget.color);
   box.dataset.kind=widget.kind;
   box.dataset.span=size;
   const summary=size===1?summaryKinds[widget.kind]:null;
   if(summary)box.classList.add('widget-stat');
   const title=summary?.label||(widget.kind==='customers'?'고객 현황':widget.kind==='tasks'?'업무 추천':d.name);
   const header=node('header',null,'widget-card-head');header.insertAdjacentHTML('afterbegin',icon(d.icon));header.append(node('h3',title));
   box.append(header);
   const restricted=guest()&&['briefing','chat','memory','search','radar','vision','recommend','usage','ai-favorites','messages'].includes(widget.kind);
   if(restricted&&!editing){
     const body=node('div',null,'widget-card-body');
     body.append(button('로그인하고 사용',()=>login(widget.kind==='messages'?'drafts':widget.kind),'widget-link'));
     box.append(body);
     return box;
   }
   const needs=!restricted&&(d.settings||widget.kind==='briefing');
   const personalEntry=needs&&(!preview||widget.kind==='weather')?need(widget.kind):null;
   const connections=!restricted&&(widget.kind==='weather'||!preview&&(!['chat','search'].includes(widget.kind)||d.presentation[size]==='L'))?bindExternal(widget.kind):{};
   const value=preview&&widget.kind!=='weather'?{...personal[widget.kind]}:{...resource(widget.kind),...choices.get(widget.id)};
   if(widget.kind==='weather')header.append(node('span',regions[value.region]?.[0]||'서울','widget-weather-region'));
   if(!restricted&&d.settings&&widget.kind!=='links'){
     const settings=button(({habits:'습관 편집','world-clock':'도시 설정'})[widget.kind]||'설정',()=>setup(widget.kind),'widget-link');
     if(widget.kind==='weather')settings.setAttribute('aria-label','날씨 지역 설정');
     header.append(settings);
   }
   if(widget.kind==='today-events'&&!summary)header.append(button('전체 일정',()=>actions.summary('events','today-events'),'widget-link'));
   const body=node('div',null,'widget-card-body');
   if(!preview&&!summary)body.tabIndex=0;
   const connectionStates=Object.values(connections).filter(Boolean);
   const blocking=widget.kind==='weather'&&connectionStates.find(x=>x.error);
   if(blocking)body.append(node('p',blocking.error,'widget-muted'));
   else if(restricted)body.append(node('p','로그인 후 이용할 수 있어요.','widget-muted'));
   else body.append(customCard?.(widget.kind,preview)??renderWidget(widget.kind,size,{state:preview&&!suggestions&&!guest()?samples():state,now:new Date(),value,preview,
    external:Object.fromEntries(Object.entries(connections).map(([k,e])=>[k,e?.value])),
    act:{...actions,icon,setup,personal:saveContent,briefing:makeBrief,places:loadPlaces,route,place:launchMap,
      memo(text){const entry=data.get('note');if(entry)entry.value={text};clearTimeout(noteTimer);noteTimer=setTimeout(()=>{noteTimer=null;void saveContent('note',{text});},550);},
      map:(points,route)=>preview?node('p','방문 위치가 등록되면 지도가 표시돼요.','widget-muted'):editing?(liveMaps.get(widget.id)?.node??node('p','지도 보기','widget-muted')):mapView(widget,points,route),
      calendar(date,inline){if(inline){choices.set(widget.id,{selected:date});paint();}else actions.calendar(date);}
    }}));
   if(personalEntry?.pending||connectionStates.some(x=>x.pending)||widget.kind==='briefing'&&briefing){
     const load=node('p',d.loading,'widget-loading');load.setAttribute('role','status');body.append(load);
   }
   const problem=personalEntry?.error||connectionStates.find(x=>x.error)?.error;
   if(problem&&!blocking){
     body.append(node('p',problem,'widget-muted'),button('다시 시도',()=>{
       if(personalEntry?.error)data.delete(widget.kind);
       for(const entry of connectionStates)if(entry.error)entry.until=0;
       paint();
     }));
   }
   box.append(body);
   if(summary&&!preview&&!editing){
     const hit=button('',()=>actions.summary(summary.page,widget.kind),'widget-stat-hit');
     hit.setAttribute('aria-label',title+' '+body.textContent.trim());box.append(hit);
   }
   if(preview)box.inert=true;
   return box;
 }
 function refresh(){
   if(document.visibilityState==='hidden'||editing||gallery?.open||configure?.open||!mount?.isConnected||mount.contains(document.activeElement)&&document.activeElement?.matches('input,textarea,select'))return;
   paint();
 }
 function openMenu(anchor,title,build,style=''){
   closeMenu();
   const panel=node('section',null,'widget-popover '+style);
   panel.setAttribute('popover','auto');panel.setAttribute('aria-label',title);
   panel.append(node('h3',title));build(panel);
   document.body.append(panel);
   const rect=anchor.getBoundingClientRect();
   const viewportWidth=document.documentElement.clientWidth;
   panel.style.setProperty('--menu-right',Math.max(12,Math.min(viewportWidth-284,viewportWidth-rect.right))+'px');
   panel.style.setProperty('--menu-top',Math.max(12,Math.min(rect.bottom+7,innerHeight-340))+'px');
   menu=panel;
   anchor.setAttribute('aria-expanded','true');
   panel.addEventListener('toggle',event=>{
     if(event.newState==='closed'){panel.remove();anchor.setAttribute('aria-expanded','false');if(menu===panel)menu=null;}
   });
   panel.showPopover();
   panel.querySelector('button')?.focus({preventScroll:true});
 }
 function closeMenu(){
   if(!menu)return;
   const panel=menu;menu=null;panel.hidePopover();
 }
 function editButton(text,fn,edge,iconName,label){
   const b=button(text,fn,'widget-corner '+edge);
   if(iconName)b.innerHTML=icon(iconName);
   b.setAttribute('aria-label',label);
   return b;
 }
 function showWidgetMenu(anchor,w,pos){
   const definition=registry[w.kind];
   openMenu(anchor,definition.name,panel=>{
     const group=(title,content)=>{
       const field=node('fieldset');field.append(node('legend',title),content);panel.append(field);
     };
     const sizes=node('div',null,'widget-options');
     for(const size of definition.sizes){
       const option=button(sizeLabel(w.kind,size,activeDevice),()=>{closeMenu();if(!placeWidget(draft,activeDevice,w.id,null,size))errorToast('현재 위치에 이 크기를 놓을 공간이 없어요.');focusHandle=w.id;drawGrid();});
       option.setAttribute('aria-pressed',String(pos.size===size));sizes.append(option);
     }
     group('크기 (가로 × 세로)',sizes);
     const palette=node('div',null,'widget-options');
     for(const [i,color] of colors.entries()){
       const swatch=button(w.color===color?'✓':'',()=>{
         const box=grid.querySelector('[data-id="'+w.id+'"] .widget-card');
         box.classList.replace('tone-'+w.color,'tone-'+color);
         w.color=color;
         for(const choice of palette.children){const selected=choice===swatch;choice.textContent=selected?'✓':'';choice.setAttribute('aria-pressed',String(selected));}
       },'widget-swatch tone-'+color);
       swatch.setAttribute('aria-label',shadeNames[i]);swatch.setAttribute('aria-pressed',String(w.color===color));palette.append(swatch);
     }
     group('색상',palette);
     if(definition.settings)panel.append(button('위젯 설정 열기',()=>{closeMenu();void setup(w.kind);}));
   });
 }
 function gridGeometry(){
   const style=getComputedStyle(grid), gap=parseFloat(style.columnGap), rowGap=parseFloat(style.rowGap);
   const rowPitch=parseFloat(style.gridAutoRows)+rowGap;
   return {gap,rowGap,rowPitch,
     pitch:(grid.clientWidth+gap)/columns[activeDevice],
     maxRow:Math.round((grid.clientHeight+rowGap)/rowPitch)};
 }
 function drawGrid(){
   if(!grid)return;
   const oldPositions=new Map([...grid.querySelectorAll('.widget-cell')].map(cell=>[cell.dataset.id,cell.getBoundingClientRect()]));
   const items=cur().widgets;
   const placed=packWidgets(items,activeDevice);
   grid.style.setProperty('--columns',columns[activeDevice]);
   const fragment=document.createDocumentFragment();
   for(const w of [...items].sort((a,b)=>{
     const p=placed.get(a.id),q=placed.get(b.id);return p.y-q.y||p.x-q.x;
   })){
     const pos=placed.get(w.id),cell=node('div',null,'widget-cell');
     cell.dataset.id=w.id;
     cell.dataset.rows=pos.h;
     cell.style.gridColumn=(pos.x+1)+' / span '+pos.w;
     cell.style.gridRow=(pos.y+1)+' / span '+pos.h;
     if(w.id===added)cell.classList.add('widget-enter');
     cell.append(card(w,pos.size));
     if(editing){
       cell.firstChild.inert=true;cell.firstChild.setAttribute('aria-hidden','true');
       cell.tabIndex=0;
       cell.setAttribute('role','group');
       const name=cell.querySelector('h3').textContent;
       cell.setAttribute('aria-label',name+' 위젯. 방향키로 위치 변경');
       cell.dataset.handle=w.id;
       cell.onkeydown=e=>{
         if(e.target!==cell)return;
         const steps={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
         if(!steps[e.key])return;
         e.preventDefault();const [dx,dy]=steps[e.key];
         placeWidget(draft,activeDevice,w.id,{x:pos.x+dx,y:Math.min(gridGeometry().maxRow,pos.y+dy)});focusHandle=w.id;drawGrid();
       };
       const remove=editButton('',()=>{closeMenu();draft.widgets=draft.widgets.filter(x=>x.id!==w.id);drawGrid();},'start','minus',name+' 제거');
       const options=editButton('···',()=>showWidgetMenu(options,w,pos),'end',null,name+' 설정');
       options.setAttribute('aria-expanded','false');options.setAttribute('aria-haspopup','dialog');
       cell.append(remove,options);
       bindDrag(cell,w.id,pos,placed);
     }
     fragment.append(cell);
   }
   if(!items.length)fragment.append(node('p','위젯을 추가해 '+workspaceName+'을 구성해 보세요.','widget-muted'));
   grid.replaceChildren(fragment);
   if(editing&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
     for(const cell of grid.querySelectorAll('.widget-cell')){
       const previous=oldPositions.get(cell.dataset.id);
       if(!previous)continue;
       const next=cell.getBoundingClientRect(),x=previous.x-next.x,y=previous.y-next.y;
       if(x||y)cell.animate([{transform:'translate('+x+'px,'+y+'px)'},{transform:'none'}],{duration:180,easing:'ease-out'});
     }
   }
   if(focusHandle){grid.querySelector('[data-handle="'+focusHandle+'"]')?.focus();focusHandle=null;}
 }
 function bindDrag(cell,id,pos,placed){
   let gesture;
   function eligible(event){return !event.target.closest('.widget-corner')&&status!=='저장 중…';}
   function begin(x,y,touch){
     if(gesture||moving)return;
     gesture={x,y,touch,target:null,gridTop:grid.getBoundingClientRect().top};
     if(touch)gesture.timer=setTimeout(activate,240);
   }
   function activate(){
     if(!gesture||moving)return;
     closeMenu();moving=gesture;cell.classList.add('widget-moving');
     gesture.preview=node('div',null,'widget-drop-preview');grid.append(gesture.preview);
     update(gesture.x,gesture.y);
   }
   function update(x,y){
     if(!gesture)return;
     const dx=x-gesture.x,dy=y-gesture.y;
     if(moving!==gesture){
       if(Math.hypot(dx,dy)<5)return;
       if(gesture.touch){finishGesture(false);return;}
       activate();
     }
     const {gap,rowGap,pitch,rowPitch,maxRow}=gridGeometry(),maxColumn=columns[activeDevice]-pos.w;
     const offsetX=Math.min((maxColumn-pos.x)*pitch,Math.max(-pos.x*pitch,dx));
     const offsetY=Math.min((maxRow-pos.y)*rowPitch,Math.max(-pos.y*rowPitch,dy+gesture.gridTop-grid.getBoundingClientRect().top));
     cell.style.translate=offsetX+'px '+offsetY+'px';
     const column=Math.round(pos.x+offsetX/pitch),row=Math.round(pos.y+offsetY/rowPitch);
     const target={x:column,y:row};
     gesture.target=canPlaceWidget(placed,activeDevice,id,target,pos)?target:null;
     gesture.preview.classList.toggle('widget-drop-blocked',!gesture.target);
     Object.assign(gesture.preview.style,{left:column*pitch+'px',top:row*rowPitch+'px',
       width:(pos.w*pitch-gap)+'px',height:(pos.h*rowPitch-rowGap)+'px'});
   }
   function finishGesture(commit){
     if(!gesture)return;
     const {timer,target,preview}=gesture;
     clearTimeout(timer);gesture=null;
     if(!preview)return;
     preview.remove();moving=null;cell.classList.remove('widget-moving');cell.style.translate='';
     if(commit&&target&&(target.x!==pos.x||target.y!==pos.y)){
       placeWidget(draft,activeDevice,id,target);focusHandle=id;drawGrid();
     }
   }
   cell.onpointerdown=e=>{
     if(e.pointerType==='touch'||e.button!==0||!eligible(e))return;
     cell.setPointerCapture(e.pointerId);begin(e.clientX,e.clientY,false);
   };
   cell.onpointermove=e=>{if(e.pointerType!=='touch')update(e.clientX,e.clientY);};
   cell.onpointerup=e=>{if(e.pointerType!=='touch')finishGesture(true);};
   cell.onlostpointercapture=()=>finishGesture(false);
   cell.addEventListener('touchstart',e=>{
     if(e.touches.length===1&&eligible(e))begin(e.touches[0].clientX,e.touches[0].clientY,true);
   },{passive:true});
   cell.addEventListener('touchmove',e=>{
     if(!gesture?.touch||e.touches.length!==1)return;
     if(moving===gesture){if(!e.cancelable){finishGesture(false);return;}e.preventDefault();}
     update(e.touches[0].clientX,e.touches[0].clientY);
   },{passive:false});
   cell.addEventListener('touchend',e=>{
     if(gesture?.touch){if(moving===gesture&&e.cancelable)e.preventDefault();finishGesture(true);}
   });
   cell.addEventListener('touchcancel',()=>finishGesture(false));
   cell.oncontextmenu=e=>e.preventDefault();
 }
 async function finish(){
   if(!draft||moving||status==='저장 중…')return;
   closeMenu();
   const value=draft;clearTimeout(statusTimer);status='저장 중…';paint();
   try{
     const result=await (storage?storage.write(value,revision):postValue('layout-v3',value,revision));
     saved=result.value;revision=result.revision;draft=null;editing=false;status='위젯 배치를 저장했어요.';
     clearTimeout(statusTimer);statusTimer=setTimeout(()=>{status='';mount?.querySelector('.widget-toast')?.replaceChildren();},2800);
   }catch(e){status=e.message;}
   paint();
 }
 function paint(){
   if(!mount?.isConnected||moving)return;
   // Keep ongoing interaction state intact during a background refresh.
   if(mount.contains(document.activeElement)&&document.activeElement.matches('textarea,input[type=search]'))return;
   activeDevice=device();
   const tools=node('div',null,'widget-toolbar');
   if(!editing){
     const edit=button('편집',()=>{draft=structuredClone(cur());rememberPlacements(draft,activeDevice);editing=true;status='';paint();},'widget-header-button');
     edit.insertAdjacentHTML('afterbegin',icon('settings'));tools.append(edit);
   }
   else{
     const add=button('위젯 추가',openGallery,'widget-header-button');
     add.insertAdjacentHTML('afterbegin',icon('plus'));
     const more=button('···',()=>openMenu(more,'편집 옵션',panel=>{
       panel.append(button('기본 배치 복원',()=>{
         closeMenu();
         if(confirm('위젯 배치를 기본값으로 복원할까요?')){draft=emptyLayout();drawGrid();}
       }));
     },'widget-toolbar-popover'),'widget-header-button widget-more');
     more.setAttribute('aria-label','편집 더보기');more.setAttribute('aria-expanded','false');
     tools.append(add,more,button('취소',()=>{closeMenu();draft=null;editing=false;status='';paint();},'widget-header-button'),
       button('완료',finish,'widget-header-button primary'));
     if(status==='저장 중…')for(const control of tools.querySelectorAll('button'))control.disabled=true;
   }
   const live=node('p',layoutError||status||'','widget-toast');live.setAttribute('role','status');
   if(layoutError)tools.append(button('다시 불러오기',()=>{layoutReady=null;void loadLayout();}));
   if(!saved)tools.querySelector('button').disabled=true;
   if(status==='저장 중…')tools.setAttribute('aria-busy','true');
   grid=node('div',null,'widget-grid'+(editing?' widget-editing':''));
   if(status==='저장 중…')grid.inert=true;
   closeMenu();
   toolbar.replaceChildren(tools);
   mount.replaceChildren(live,grid);
   if(saved)drawGrid();
   if(added)setTimeout(()=>{added=null;},350);
 }
 function openGallery(){
   gallery=node('dialog',null,'widget-gallery');
   gallery.ariaLabel='위젯 갤러리';
   const panel=node('div',null,'widget-gallery-grid'),nav=node('aside',null,'widget-gallery-nav'),area=node('section',null,'widget-gallery-area');
   const search=node('input');search.type='search';search.placeholder='위젯 검색';search.setAttribute('aria-label','위젯 검색');
   const navList=node('div',null,'widget-gallery-links');nav.append(search,navList);
   const close=button('닫기',()=>gallery.close(),'widget-gallery-close');
   let category=-1,selected=null,index=0,touch,previewDevice=device();
   function previewCard(definition,size,style){
     const {w,h}=widgetDimensions(definition.id,size,previewDevice);
     const wrapper=node('div',null,style);
     wrapper.dataset.rows=h;
     wrapper.style.setProperty('--span-x',w);
     wrapper.style.setProperty('--span-y',h);
     wrapper.append(card({id:'p-'+definition.id,kind:definition.id,color:definition.color},size,{preview:true}));
     return wrapper;
   }
   const filtered=()=>Object.values(registry).filter(d=>(category===-1||d.category===category)&&[d.name,d.description].some(t=>t.toLowerCase().includes(search.value.trim().toLowerCase())));
   function redrawNav(){
     navList.replaceChildren();
     const categories=node('div',null,'widget-categories');
     for(const [i,title] of ['제안',...groups].entries()){
       const b=button(title,()=>{category=i-1;selected=null;search.value='';redrawNav();redraw();},'widget-category');
       b.setAttribute('aria-pressed',String(category===i-1&&!selected));categories.append(b);
     }
     navList.append(categories);
     if(search.value||category!==-1||selected)for(const d of filtered()){
       const b=button(d.name,()=>{selected=d;index=d.sizes.indexOf(d.defaultSize);redrawNav();redraw();},'widget-gallery-item');
       b.insertAdjacentHTML('afterbegin',icon(d.icon));b.setAttribute('aria-pressed',String(selected?.id===d.id));navList.append(b);
     }
   }
   function redraw(){
     previewDevice=device();
     area.style.setProperty('--columns',columns[previewDevice]);
     area.replaceChildren();
     if(!selected){
       const title=node('h2',search.value?'검색 결과':category===-1?'제안':groups[category]);
       const subtitle=node('p', workspaceName+'에 추가하기 전에 크기와 구성을 확인하세요.', 'widget-muted');
       const tiles=node('div',null,'widget-gallery-tiles');
       const known=profile()?.occupation||profile()?.job||'';
       const picks=suggestions??[state.events.some(e=>e.visit)?'next-visit':'next-event','today-events','tasks','note',/보험|영업|상담/.test(known)?'renewals':'goals','chat','week-events','photo'];
       const suggested=category===-1&&!search.value?picks.map(k=>registry[k]):filtered();
       suggested.forEach((d,i)=>{
         const s=category===-1&&!search.value?d.sizes[[0,2,1,0,1,2][i%6]%d.sizes.length]:d.defaultSize;
         const tile=previewCard(d,s,'widget-gallery-tile');
         tile.append(button(d.name,()=>{selected=d;index=d.sizes.indexOf(s);redrawNav();redraw();},'widget-tile-select'));
         tiles.append(tile);
       });
       area.append(title,subtitle,node('span',suggestions?'미리보기':'미리보기 · 예시 데이터','widget-preview-label'),tiles);
       if(!suggested.length)area.append(node('p','검색 결과가 없어요.','widget-muted'));
       return;
     }
     const stage=node('div',null,'widget-carousel');
     stage.style.setProperty('--current-span',widgetDimensions(selected.id,selected.sizes[index],previewDevice).w);
     const set=i=>{const next=Math.min(selected.sizes.length-1,Math.max(0,i));if(next!==index){index=next;redraw();}};
     stage.onpointerdown=e=>{touch=e.clientX;};stage.onpointerup=e=>{if(Number.isFinite(touch)&&Math.abs(e.clientX-touch)>35)set(index+(touch>e.clientX?1:-1));touch=null;};
     for(let i=index-1;i<=index+1;i++){
       const size=selected.sizes[i];
       if(!size)continue;
       const position=i===index?'current':i<index?'previous adjacent':'next adjacent';
       stage.append(previewCard(selected,size,'widget-slide '+position));
     }
     const indicators=node('div',null,'widget-indicators');
     const previous=button('‹',()=>set(index-1));previous.ariaLabel='이전 크기';previous.disabled=index===0;
     const next=button('›',()=>set(index+1));next.ariaLabel='다음 크기';next.disabled=index===selected.sizes.length-1;
     indicators.append(previous,...selected.sizes.map((s,i)=>{const b=button(sizeLabel(selected.id,s,previewDevice),()=>set(i));b.setAttribute('aria-pressed',String(i===index));return b;}),next);
     const exists=draft.widgets.some(w=>w.kind===selected.id&&(onePerKind||widgetWidth(w,previewDevice)===selected.sizes[index]));
     const add=button(exists?'이미 추가됨':'위젯 추가',()=>{
       const kind=selected.id,id=onePerKind?kind:crypto.randomUUID();
       draft.widgets.push({id,kind,color:selected.color,settings:{},sizes:{[previewDevice]:selected.sizes[index]},positions:{}});
       added=id;gallery.close();drawGrid();grid.querySelector('[data-id="'+id+'"]')?.scrollIntoView({block:'nearest',behavior:'smooth'});
     },'widget-button primary');add.disabled=exists||draft.widgets.length>=widgetLimit;
     const back=button('목록',()=>{selected=null;redrawNav();redraw();});
     area.append(back,node('h2',selected.name),node('p',selected.description,'widget-muted'),node('span',suggestions?'미리보기':'미리보기 · 예시 데이터','widget-preview-label'),stage,indicators,add);
   }
   gallery.refreshWeather=()=>{
     if(selected?.id==='weather'||!selected&&search.value&&filtered().some(d=>d.id==='weather'))redraw();
   };
   search.oninput=()=>{selected=null;category=-1;redrawNav();redraw();};
   panel.append(nav,area);gallery.append(close,panel);document.body.append(gallery);
   const resize=()=>{if(previewDevice!==device())redraw();};
   window.addEventListener('resize',resize);
   gallery.addEventListener('close',()=>{window.removeEventListener('resize',resize);gallery.remove();},{once:true});
   gallery.onclick=e=>{if(e.target===gallery)gallery.close();};
   redrawNav();redraw();gallery.showModal();search.focus();
 }
 async function setup(kind){
   const entry=need(kind);
   if(entry.pending)await entry.promise;
   if(entry.error){errorToast(entry.error);return;}
   const value=structuredClone(resource(kind));
   configure=node('dialog',null,'widget-config');configure.ariaLabel=registry[kind].name+' 설정';
   const form=node('form');form.append(node('h2',registry[kind].name+' 설정'));
   let collect;const fields=node('div',null,'widget-fields');form.append(fields);
   const field=(...args)=>textField(fields,...args);
   const select=(...args)=>selection(fields,...args);
   switch(kind){
     case 'countdown':{const title=field('목표 제목',value.title,'text',{maxLength:120});const date=field('목표 날짜',value.date,'date');const start=field('시작 날짜',value.start,'date');collect=()=>({title:title.value,date:date.value,start:start.value});break;}
     case 'free-time':{const start=field('업무 시작',value.start,'time',{required:true});const end=field('업무 종료',value.end,'time',{required:true});collect=()=>({start:start.value,end:end.value});break;}
     case 'world-clock':{const inputs=Object.entries(cities).map(([zone,label])=>{const i=field(label,'','checkbox');i.checked=value.zones?.includes(zone);return [zone,i];});collect=()=>({zones:inputs.filter(([,i])=>i.checked).map(([z])=>z)});break;}
     case 'completion':{const input=select('집계 기간',[[7,'7일'],[30,'30일'],[90,'90일']],value.period);collect=()=>({period:+input.value});break;}
     case 'goals':{const title=field('목표',value.title,'text',{maxLength:120});const n=field('진행률(%)',value.progress,'number',{min:0,max:100,step:1});collect=()=>({title:title.value,progress:+n.value});break;}
     case 'habits':{const title=field('습관',value.title,'text',{maxLength:120});collect=()=>({...value,title:title.value});break;}
     case 'performance':{const n=field('월간 목표 계약 수',value.target,'number',{min:0,max:10000000,step:1});collect=()=>({target:+n.value});break;}
     case 'weather':{
       const n=select('예보 지역',Object.entries(regions).map(([k,[title]])=>[k,title]),value.region);
       const credit=node('p','MET Norway 예보를 DAYLINE 표시용으로 변환했어요.');
       for(const [label,url] of [['MET Norway','https://api.met.no/weatherapi/locationforecast/2.0/documentation'],['CC BY 4.0','https://creativecommons.org/licenses/by/4.0/']]){const a=node('a',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';credit.append(' · ',a);}
       fields.append(credit);
       fields.append(button('현재 위치에서 가까운 예보 지역 찾기',()=>{
         if(!navigator.geolocation){message.textContent='이 기기는 현재 위치 조회를 지원하지 않아요.';return;}
         navigator.geolocation.getCurrentPosition(({coords})=>{
           const distance=([,lat,lon])=>(lat-coords.latitude)**2+((lon-coords.longitude)*Math.cos(coords.latitude*Math.PI/180))**2;
           const [key]=Object.entries(regions).sort((a,b)=>distance(a[1])-distance(b[1]))[0];
           n.value=key;message.textContent='가까운 예보 지역 '+regions[key][0]+'을 선택했어요.';
         },()=>{message.textContent='위치 권한을 확인할 수 없어요. 지역을 직접 선택해 주세요.';},{timeout:8000});
       }));
       collect=()=>({region:n.value});break;
     }
     case 'quote':case 'note':{const n=field(kind==='quote'?'나만의 문장':'메모',value.text,'textarea',{maxLength:kind==='quote'?500:6000});collect=()=>({text:n.value});break;}
     case 'links':case 'ai-favorites':{
       const links=kind==='links', key=links?'links':'prompts', list=node('div');fields.append(list);
       const controls=[];const max=links?12:8;
       const add=entry=>{
         if(controls.length>=max)return;
         const line=node('div',null,'widget-config-row');list.append(line);
         const title=textField(line,'이름',entry.title,'text',{maxLength:80});
         const content=textField(line,links?'웹 주소':'MARTIN 질문',links?entry.url:entry.prompt,links?'url':'textarea',{maxLength:links?1000:500});
         const icon=links?selection(line,'아이콘',[['action','바로가기'],['book','자료'],['drafts','이메일'],['events','일정']],entry.icon||'action'):null;
         const control={title,content,icon};controls.push(control);
         line.append(button('제거',()=>{controls.splice(controls.indexOf(control),1);line.remove();}));
       };
       for(const item of value[key]||[])add(item);
       fields.append(button('항목 추가',()=>add({})));
       collect=()=>({[key]:controls.filter(r=>r.title.value&&r.content.value).map(r=>({title:r.title.value,...(links?{url:r.content.value,icon:r.icon.value}:{prompt:r.content.value})}))});break;
     }
     case 'photo':{
       const photos=value.photos||[];
       const current=select('표시할 사진',[],value.active);
       const camera=field('사진 추가','','file',{accept:'image/jpeg,image/png,image/webp,image/avif',multiple:true});
       const fit=select('비율',[['cover','영역 채우기'],['contain','전체 표시']],value.fit);
       const x=field('가로 위치',value.x,'range',{min:0,max:100});const y=field('세로 위치',value.y,'range',{min:0,max:100});
       const strip=node('div',null,'widget-photo-strip');fields.append(strip);
       const update=active=>{
         current.replaceChildren(...photos.map((p,i)=>{const o=node('option','사진 '+(i+1));o.value=p.id;return o;}));
         current.value=photos.some(p=>p.id===active)?active:photos[0]?.id||'';strip.replaceChildren();
         for(const [i,p] of photos.entries()){const img=node('img');img.src=p.src;img.alt='사진 '+(i+1);const thumb=button('',()=>{current.value=p.id;});thumb.append(img);strip.append(thumb);}
       };
       update(value.active);
       camera.onchange=async()=>{try{
         const files=[...camera.files];if(files.length+photos.length>5)throw Error('최대 5장까지 등록할 수 있어요.');
         camera.disabled=save.disabled=true;
         const incoming=await Promise.all(files.map(compress));
         photos.push(...incoming);update(incoming[0]?.id);
       }catch(e){message.textContent=e.message;}finally{camera.disabled=save.disabled=false;camera.value='';}};
       fields.append(button('선택한 사진 원본 삭제',()=>{const i=photos.findIndex(p=>p.id===current.value);if(i>=0&&confirm('저장한 이 사진을 삭제할까요? 저장을 누르면 반영돼요.')){photos.splice(i,1);update();}}));
       collect=()=>({photos,active:current.value,fit:fit.value,x:+x.value,y:+y.value});break;
     }
   }
   if(!collect)return;
   const message=node('p','');message.setAttribute('role','alert');
   const save=node('button','저장','widget-button primary');save.type='submit';
   const footer=node('footer');footer.append(button('취소',()=>configure.close()),save);form.append(message,footer);
   form.onsubmit=async e=>{e.preventDefault();save.disabled=true;
     await saveContent(kind,collect());save.disabled=false;
     if(entry.error)message.textContent=entry.error;
     else {configure.close();notify();}
   };
   configure.append(form);document.body.append(configure);configure.addEventListener('close',()=>configure.remove(),{once:true});configure.showModal();
 }
 document.addEventListener('martin-usage-update',()=>{shared.delete('usage');shared.delete('history');shared.delete('searchHistory');if(mount?.isConnected&&!editing&&saved?.widgets.some(w=>w.kind==='usage'))refresh();});
 setInterval(()=>{
   if(document.hidden)return;
   const now=new Date();
   for(const dial of document.querySelectorAll('.widget-clock-dial'))updateClock(dial,now);
   for(const clock of document.querySelectorAll('.widget-local-clock'))updateLocalClock(clock,now);
 },1000);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refresh();});
 window.addEventListener('resize',()=>{if(activeDevice!==device())refresh();});
 setInterval(refresh,60000);
 return {hasPendingChanges:()=>editing||Boolean(noteTimer)||[...data.values()].some(entry=>entry.saving),render(target,header,next,rev){
   if(version!==rev){version=rev;shared.delete('visit-route');shared.delete('radar');shared.delete('memory');}
   widthObserver.disconnect();mount=target;toolbar=header;widthObserver.observe(mount);state=next;
   if(!layoutReady)void loadLayout();
   paint();
 }};
}
