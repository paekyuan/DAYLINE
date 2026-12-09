const edge = 20;
const minimum = {width:320,height:350};
const duration = 460;
const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
const mix = (a,b,t) => a+(b-a)*t;
const smooth = t => t*t*(3-2*t);

export function fitWindow(rect, viewport) {
  const gap=Math.min(edge,Math.max(0,(Math.min(viewport.width,viewport.height)-160)/2));
  const maxWidth=Math.max(1,viewport.width-gap*2), maxHeight=Math.max(1,viewport.height-gap*2);
  const width=clamp(rect?.width??420,Math.min(minimum.width,maxWidth),maxWidth);
  const height=clamp(rect?.height??Math.round(viewport.height*.85),Math.min(minimum.height,maxHeight),maxHeight);
  const x=viewport.x+gap, y=viewport.y+gap;
  return {x:clamp(rect?.x??x+maxWidth-width,x,x+maxWidth-width),
    y:clamp(rect?.y??y+maxHeight-height,y,y+maxHeight-height),width,height};
}

export function resizeWindow(rect, direction, dx, dy, viewport) {
  const minWidth=Math.min(minimum.width,rect.width), minHeight=Math.min(minimum.height,rect.height);
  const gapX=Math.min(edge,Math.max(0,(viewport.width-160)/2));
  const gapY=Math.min(edge,Math.max(0,(viewport.height-160)/2));
  const left=direction.includes('w')?clamp(rect.x+dx,viewport.x+gapX,rect.x+rect.width-minWidth):rect.x;
  const top=direction.includes('n')?clamp(rect.y+dy,viewport.y+gapY,rect.y+rect.height-minHeight):rect.y;
  const right=direction.includes('e')?clamp(rect.x+rect.width+dx,rect.x+minWidth,viewport.x+viewport.width-gapX):rect.x+rect.width;
  const bottom=direction.includes('s')?clamp(rect.y+rect.height+dy,rect.y+minHeight,viewport.y+viewport.height-gapY):rect.y+rect.height;
  return fitWindow({x:left,y:top,width:right-left,height:bottom-top},viewport);
}

// Each cross section narrows and moves toward the launcher's center. The foot
// reaches that center before the upper edge, producing a curved neck both ways.
export function genieFrame(windowRect, button, t) {
  const progress=smooth(clamp(t,0,1));
  const y=mix(windowRect.y,button.y,progress);
  const height=mix(windowRect.height,button.height,progress);
  const fromCenter=windowRect.x+windowRect.width/2, toCenter=button.x+button.width/2;
  const slices=Array.from({length:41},(_,i)=>{
    const row=i/40;
    const bend=progress+.45*progress*(1-progress)*(2*row-1);
    const radius=16;
    const cap=clamp(Math.min(row,1-row)*windowRect.height/radius,0,1);
    const halfWindow=windowRect.width/2-radius+radius*Math.sqrt(1-(1-cap)**2);
    const halfButton=button.width/2*Math.sqrt(Math.max(0,1-(2*row-1)**2));
    const center=mix(fromCenter,toCenter,bend);
    const half=mix(halfWindow,halfButton,clamp(bend+.9*Math.sin(Math.PI*progress)*row*row,0,1));
    return {left:center-half,right:center+half,row};
  });
  const x=Math.min(...slices.map(slice=>slice.left));
  const width=Math.max(...slices.map(slice=>slice.right))-x;
  const point=(slice,side)=>((slice[side]-x)/width*100).toFixed(3)+'% '+(slice.row*100).toFixed(2)+'%';
  return {x,y,width,height,progress,outline:'polygon('+[
    ...slices.map(slice=>point(slice,'left')),...slices.reverse().map(slice=>point(slice,'right'))
  ].join(',')+')'};
}

export function floatingMartin({widget,panel,launch,titlebar,minimize,maximize,mark,storageKey,icons}) {
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const tablet=/iPad/i.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
  const phone=!tablet&&(/iPhone|iPod|Android.*Mobile/i.test(navigator.userAgent)||navigator.userAgentData?.mobile===true);
  let bounds;
  let mode='closed',expanded=false,animation=null,drag=null;
  try {
    const saved=JSON.parse(localStorage.getItem(storageKey));
    if(saved&&['x','y','width','height'].every(key=>Number.isFinite(saved[key]))&&saved.width>0&&saved.height>0)bounds=saved;
  }catch{}
  const viewport=()=>{
    const view=window.visualViewport;
    return {x:view?.offsetLeft??0,y:view?.offsetTop??0,width:view?.width??innerWidth,height:view?.height??innerHeight};
  };
  const floating=!phone;
  widget.classList.toggle('ai-floating',floating);
  widget.dataset.windowState=mode;
  function rect() {
    const view=viewport();
    if(!expanded)return fitWindow(bounds,view);
    const gap=8;
    return {x:view.x+gap,y:view.y+gap,width:Math.max(1,view.width-gap*2),height:Math.max(1,view.height-gap*2)};
  }
  function layout(box=rect()) {
    for(const [key,value] of Object.entries(box))panel.style.setProperty('--ai-window-'+key,value+'px');
    panel.classList.toggle('ai-maximized',expanded);
  }
  function settle(target,focus) {
    mode=target;
    const open=target==='open';
    widget.dataset.windowState=target;
    panel.classList.toggle('is-open',open);
    panel.classList.remove('ai-genie');
    panel.inert=!open;
    launch.setAttribute('aria-expanded',String(open));
    for(const key of ['--ai-genie-transform','--ai-genie-outline','--ai-genie-color','--ai-genie-glyph','--ai-genie-inverse'])panel.style.removeProperty(key);
    if(open){if(focus)focus();}
    else if(focus&&document.hasFocus())launch.focus({preventScroll:true});
  }
  function animate(open,focus) {
    if(animation)return animation.promise;
    const target=open?'open':'minimized';
    if(!floating||reduced.matches){
      settle(target,focus);
      return Promise.resolve();
    }
    layout();
    panel.classList.add('is-open','ai-genie');
    panel.inert=true;
    launch.setAttribute('aria-expanded','true');
    mode=open?'opening':'minimizing';
    widget.dataset.windowState=mode;
    const box=rect(),button=launch.getBoundingClientRect();
    let frameId,resolve;
    const promise=new Promise(done=>{resolve=done;});
    const finish=()=>{
      cancelAnimationFrame(frameId);
      animation=null;
      settle(target,focus);
      resolve();
    };
    animation={promise,finish};
    let started;
    const paint=t=>{
      const frame=genieFrame(box,button,t);
      const sx=frame.width/box.width,sy=frame.height/box.height;
      panel.style.setProperty('--ai-genie-transform','translate('+ (frame.x-box.x)+'px,'+(frame.y-box.y)+'px) scale('+sx+','+sy+')');
      panel.style.setProperty('--ai-genie-outline',frame.outline);
      panel.style.setProperty('--ai-genie-color',String(clamp((frame.progress-.76)/.24,0,1)));
      panel.style.setProperty('--ai-genie-glyph',String(clamp((frame.progress-.86)/.14,0,1)));
      panel.style.setProperty('--ai-genie-inverse','scale('+1/sx+','+1/sy+')');
    };
    paint(open?1:0);
    function step(time){
      started??=time;
      const elapsed=Math.min(1,(time-started)/duration);
      if(elapsed===1){finish();return;}
      paint(open?1-elapsed:elapsed);
      frameId=requestAnimationFrame(step);
    }
    frameId=requestAnimationFrame(step);
    return promise;
  }
  function open(focus){
    if(animation)return animation.promise.then(()=>mode==='open'?undefined:open(focus));
    if(mode==='open')return Promise.resolve();
    if(floating)layout();
    return animate(true,focus);
  }
  function close(focus) {
    if(animation)return;
    if(mode==='open')settle('closed',focus);
  }
  function setExpanded(value) {
    if(!floating||animation||drag||mode!=='open')return;
    expanded=value;
    const label=value?'MARTIN 창 복원':'MARTIN 창 최대화';
    maximize.title=label;
    maximize.setAttribute('aria-label',label);
    maximize.setAttribute('aria-pressed',String(value));
    maximize.innerHTML=icons(value?'restore':'maximize');
    layout();
  }
  function persist(){
    try{localStorage.setItem(storageKey,JSON.stringify(bounds));}catch{}
  }
  function begin(event,direction) {
    if(!floating||expanded||animation||drag||mode!=='open'||event.button!==0)return;
    if(!direction&&event.target.closest('button'))return;
    const node=event.currentTarget;
    node.setPointerCapture(event.pointerId);
    drag={node,id:event.pointerId,direction,x:event.clientX,y:event.clientY,rect:rect(),latest:null};
    panel.classList.add('ai-window-dragging');
    event.preventDefault();
  }
  function move(event) {
    if(!drag||event.pointerId!==drag.id)return;
    const x=event.clientX-drag.x,y=event.clientY-drag.y;
    if(!x&&!y&&!drag.latest)return;
    drag.latest=drag.direction?resizeWindow(drag.rect,drag.direction,x,y,viewport()):
      fitWindow({...drag.rect,x:drag.rect.x+x,y:drag.rect.y+y},viewport());
    layout(drag.latest);
  }
  function end(event) {
    if(!drag||event&&event.pointerId!==drag.id)return;
    const {node,id,latest}=drag;
    drag=null;
    if(node.hasPointerCapture(id))node.releasePointerCapture(id);
    panel.classList.remove('ai-window-dragging');
    if(latest){bounds=latest;persist();}
  }
  function bind(node,direction='') {
    node.addEventListener('pointerdown',event=>begin(event,direction));
    node.addEventListener('pointermove',move);
    for(const type of ['pointerup','pointercancel','lostpointercapture'])node.addEventListener(type,end);
  }

  if(floating){
    bind(titlebar);
    for(const grip of panel.querySelectorAll('[data-resize]'))bind(grip,grip.dataset.resize);
    minimize.onclick=()=>{if(mode==='open'&&!drag)void animate(false,true);};
    maximize.onclick=()=>setExpanded(!expanded);
    mark.innerHTML=icons('spark');
    const adapt=()=>{
      animation?.finish();
      end();
      layout();
    };
    window.addEventListener('resize',adapt);
    window.visualViewport?.addEventListener('resize',adapt);
    window.visualViewport?.addEventListener('scroll',adapt);
    reduced.addEventListener('change',()=>animation?.finish());
    layout();
  }
  return {floating,open,close,isOpen:()=>mode==='open'||mode==='opening'};
}
