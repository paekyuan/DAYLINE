// Only outer sheets own a backdrop. Rows and inner cards borrow their parent's light.
export const targets = {
  regular: [
    '#sidebar','#topbar','#ai-panel','#ai-history','#ai-preferences',
    '.widget-card','.crm > .crm-list','.crm > .crm-detail','#main > .panel',
    '.schedule-month','.schedule-section','.consultation-day > .ds-list','.consultation-empty',
    '.visit-stats > div','.visit-rail > section','.visit-report','.visit-grid > .visit-map-panel',
    '.saved-grid > .visit-list','.saved-detail','.pref-layout > nav','.pref-layout > .pref-body',
    '.radar-hero','.radar-item','.radar-empty','.docSummary > div','.docShelf:not(.asGrid)',
    '.docShelf.asGrid > .sRow:not(.sHead)','.martin-card','.martin-metric','.ab-card',
    '.request-card:not(.panel *)','.work-window','dialog[open]'
  ].join(','),
  clear: [
    '#ai-launch','#ai-form','#ai-image-add','#ai-send','#ai-titlebar .ai-icon-button',
    '.work-dock-tab','#topbar .global-search','.notifications-popover','.platform-menu',
    '.ai-row-menu','#ai-image-choices','#account-popover','.widget-popover','.widget-toolbar-popover',
    '.work-clock','.visit-more-actions','.visit-map-tools','.cePopup','.visit-places'
  ].join(',')
};

export function optics(name,level){
  const depth={soft:.7,standard:1,strong:1.35}[level]||1;
  const clear=name==='clear';
  return {depth,specular:.45*depth,refraction:(clear?.013:.008)*depth,
    blur:(clear?3:10)/depth,opacity:(clear?19:50)-16*(depth-1)};
}

function rules(name,level){
  const m=optics(name,level);
  const selector='html[data-dl-glass] :is('+targets[name]+')';
  return `
    html[data-dl-glass] :where(${targets[name]}){
      --dl-film:var(--tone,var(--dlt-surface));
      --dl-opacity:min(94%,calc(${m.opacity}% + var(--dl-protection,0%)));
    }
    ${selector}{
      background:color-mix(in srgb,var(--dl-film) var(--dl-opacity),transparent)!important;
      -webkit-backdrop-filter:blur(${m.blur}px);backdrop-filter:blur(${m.blur}px);
    }
    ${selector}[data-slg-active]{-webkit-backdrop-filter:none;backdrop-filter:none}
    @media(prefers-reduced-transparency:reduce),(prefers-contrast:more),(forced-colors:active),print{
      ${selector}{background:Canvas!important;color:CanvasText!important;
        -webkit-backdrop-filter:none;backdrop-filter:none}
      .dl-output{display:none}
    }`;
}

function options(el,name,level){
  const m=optics(name,level);
  const r=getComputedStyle(el).borderTopLeftRadius;
  const side=Math.min(el.offsetWidth,el.offsetHeight);
  const radius=Math.min(side/2,(parseFloat(r)||0)*(r.endsWith('%')?side/100:1));
  return {optics:'liquidgl',liquidGL:{refraction:m.refraction,bevelDepth:.019*m.depth,
    bevelWidth:.16,frost:m.blur/8,specular:true},radius,blur:m.blur,specular:m.specular,
    map:'',scale:1,dispersion:0,classic:false,saturation:1,shadow:false,maxScale:1.5};
}

export function installGlass(initial){
  const html=document.documentElement, wall=document.getElementById('dl-wall');
  const style=document.createElement('style');
  document.head.append(style);
  const active=new Map();
  const reduce=matchMedia('(prefers-reduced-transparency:reduce),(prefers-contrast:more),(forced-colors:active)');
  let renderer,loading,frame,state;
  const resize=new ResizeObserver(entries=>{
    for(const {target} of entries){
      const item=active.get(target);
      if(item)item.engine.update(options(target,item.name,state.strength));
    }
  });
  function release(el,item){
    resize.unobserve(el);
    item.engine.destroy();
    item.output.remove();
    el.removeAttribute('data-slg-active');
    el.removeAttribute('data-slg-static');
    active.delete(el);
  }
  function mount(el,name){
    if(el.matches('input,textarea,select,img,canvas,svg'))return;
    if(getComputedStyle(el).position==='static')el.setAttribute('data-slg-static','');
    const output=document.createElement('span');
    output.className='dl-output';
    output.setAttribute('aria-hidden','true');
    el.append(output);
    try{
      const engine=renderer(el,output,wall,options(el,name,state.strength),status=>{
        el.toggleAttribute('data-slg-active',status==='active');
      });
      active.set(el,{engine,output,name});
      resize.observe(el);
    }catch{
      output.remove();
      el.removeAttribute('data-slg-static');
      el.removeAttribute('data-slg-active');
    }
  }
  const tracked=new Map();
  const visibility=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      const name=tracked.get(target);
      if(!name)continue;
      const item=active.get(target);
      if(isIntersecting&&!item)mount(target,name);
      if(!isIntersecting&&item)release(target,item);
    }
  },{rootMargin:'64px'});
  function reconcile(){
    frame=0;
    const next=new Map();
    if(state.glass&&renderer&&!reduce.matches){
      for(const [name,selector] of Object.entries(targets)){
        for(const el of document.querySelectorAll(selector)){
          if(!el.closest('#ai-panel:not(.is-open)'))next.set(el,name);
        }
      }
    }
    for(const [el,name] of tracked){
      const item=active.get(el);
      if(next.get(el)===name&&(!item||item.output.parentNode===el))continue;
      visibility.unobserve(el);
      tracked.delete(el);
      if(item)release(el,item);
    }
    for(const [el,name] of next)if(!tracked.has(el)){
      tracked.set(el,name);
      visibility.observe(el);
    }
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(reconcile)}
  const selector=Object.values(targets).join(',');
  const watch=new MutationObserver(records=>{
    for(const r of records){
      if(r.type==='attributes'){
        if(tracked.has(r.target)||r.target.matches(selector+',.docShelf'))return schedule();
      }else if([...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1&&
        (tracked.has(n)||n.matches(selector)||n.querySelector(selector)||
        (n.classList.contains('dl-output')&&!n.isConnected))))return schedule();
    }
  });
  function apply(value){
    const previous=state;
    state={...value};
    const {glass,strength:level}=state;
    html.toggleAttribute('data-dl-glass',glass);
    watch.disconnect();
    if(!glass){style.textContent='';reconcile();return}
    if(!previous?.glass||previous.strength!==level){
      style.textContent=Object.keys(targets).map(k=>rules(k,level)).join('')+`
        [data-slg-static]{position:relative}
        [data-slg-static],[data-slg-active]{isolation:isolate}
        .dl-output{position:absolute;inset:0;z-index:-1;pointer-events:none;overflow:hidden;
          border-radius:inherit;opacity:0}
        [data-slg-active]>.dl-output{opacity:calc(1 - var(--dl-opacity))}
        html[data-dl-glass] #main :is(.widget-card,.crm-list,.crm-detail,.schedule-month,.schedule-section,
          .ds-list,.radar-item,.pref-body,.pref-layout>nav,.docShelf:not(.asGrid),.docSummary>div,.visit-rail>section){
          border-color:light-dark(#a5b5cc54,#c5d9f226);
        }
        html[data-dl-glass] #main :is(.widget-card.tone-navy,.radar-hero){
          --dl-opacity:94%;
        }
        html[data-dl-glass] #main .radar-hero{--dl-film:var(--dlt-radar-surface)}
        html[data-dl-glass] #main .widget-card:is(.tone-sage,.tone-sand,.tone-lavender,.tone-blue){
          --dl-opacity:${level==='soft'?84:level==='strong'?64:74}%;
        }
        html[data-dl-glass] #main :is(.crm-grid>.panel,.pref-options,.place-fields,.visit-rail .visit-empty),
        html[data-dl-glass] .work-window .panel{
          background:color-mix(in srgb,var(--dlt-surface) 33%,transparent);
          border-color:var(--dlt-divider);box-shadow:none;
        }
        html[data-dl-glass] #main .visit-map-panel .ai-map-card:not(.ai-map-expanded):not(:fullscreen),
        html[data-dl-glass] #ai-panel .ai-footer,
        html[data-dl-glass] #dialog .modalhead{background:transparent}
        html[data-dl-glass] #main .visit-map-panel:has(.ai-map-expanded){
          backdrop-filter:none;-webkit-backdrop-filter:none
        }
        html[data-dl-glass] :is(#ai-panel,.work-window,dialog[open]){--dl-opacity:86%}
        html[data-dl-glass] #ai-launch{--dl-opacity:max(52%,var(--dl-protection,0%))}
        html[data-dl-glass] #ai-form{--dl-opacity:${level==='soft'?72:level==='strong'?43:58}%}
        html[data-dl-glass] #ai-form :is(#ai-send,#ai-image-add){
          backdrop-filter:none;-webkit-backdrop-filter:none;
        }
        html[data-dl-glass] #layout #main .docShelf.asGrid .sRow:is(.picked,:hover){
          --dl-film:var(--s-tint);--dl-opacity:90%
        }
        html[data-dl-glass] #ai-launch,html[data-dl-glass] #ai-image-add,
        html[data-dl-glass] #ai-titlebar .ai-icon-button{color:var(--dlt-primary)}
        html[data-dl-glass] #ai-send{--dl-film:var(--dlt-primary);--dl-opacity:92%;color:var(--dlt-primary-foreground)}
        html[data-dl-glass] :is(#ai-history,#ai-preferences,#ai-image-choices,#account-popover,.widget-popover,.widget-toolbar-popover,.visit-more-actions,.visit-places,.work-clock,.cePopup,.platform-menu,.notifications-popover,.ai-row-menu){--dl-opacity:87%}
        html[data-dl-glass] #sidebar,html[data-dl-glass] #topbar{color:var(--dlt-text-primary)}
        html[data-dl-glass] #topbar .global-search{--dl-opacity:58%;color:var(--dl-ink,var(--dlt-text-muted))}
        @media(max-width:760px){html[data-dl-glass] #main .crm-open .crm-detail{--dl-opacity:91%}}
        @media(max-width:820px){html[data-dl-glass] #sidebar{--dl-opacity:91%}}
      `;
      for(const [el,item] of active)item.engine.update(options(el,item.name,level));
    }
    if(wall&&!reduce.matches&&!loading){
      loading=import('./slg-webgl.js').then(module=>{
        renderer=module.createWebGLSurface;
        schedule();
      }).catch(()=>console.warn('Using CSS glass'));
    }
    watch.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','class']});
    schedule();
  }
  reduce.addEventListener('change',()=>apply(state));
  window.addEventListener('dayline-material',event=>apply(event.detail));
  apply(initial);
}
