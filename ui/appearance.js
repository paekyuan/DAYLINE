import {api} from './platform-client.js?v=2';
import {backgrounds, strengths, defaults, validStyle, mesh, luminance} from './appearance-model.js';

const html=document.documentElement;
const guest=html.dataset.accountTheme===undefined;
const key='dayline.work.appearance.v2';
const work=!!document.getElementById('topbar');
let owner, timer, pending=false, revision=0, queue=Promise.resolve(), read=0;
function initial(){
  try {
    const stored=guest ? JSON.parse(localStorage.getItem(key)) :
      JSON.parse(decodeURIComponent(html.dataset.accountStyle||'null'));
    if(validStyle(stored)) return stored;
    if(guest)return {...defaults,glass:localStorage.getItem('dayline.work.liquid-glass.v1')==='1'};
  }catch{}
  return {...defaults};
}
let state=initial();
const backdrop=document.createElement('div');
backdrop.id='dl-wall';
backdrop.setAttribute('aria-hidden','true');
if(work) document.body.prepend(backdrop);
function paint(){
  if(work){
    const dark=html.dataset.theme==='dark';
    const light=luminance(state.background,state.brightness);
    const midnight=state.background==='midnight';
    const risk=dark||midnight?light:1-light;
    if(html.dataset.wall!==state.background)backdrop.style.background=mesh(state.background);
    backdrop.style.filter='brightness('+state.brightness+'%) blur('+state.blur+'px)';
    backdrop.style.opacity=midnight?'1':String(1-Math.min(.91,Math.max(0,(risk-.13)*1.15)));
    html.style.setProperty('--dl-ink',risk>.33?'var(--dlt-text-primary)':'var(--dlt-text-muted)');
    html.style.setProperty('--dl-protection',Math.round(risk*64)+'%');
    html.dataset.wall=state.background;
    window.dispatchEvent(new CustomEvent('dayline-material',{detail:state}));
  }
  document.querySelectorAll('dl-appearance').forEach(el=>el.sync());
}
function status(message, retry=false){
  for(const el of document.querySelectorAll('dl-appearance [role=status]')){
    el.textContent=message;
    if(retry){
      const button=document.createElement('button');
      button.type='button'; button.textContent='다시 저장'; button.onclick=save;
      el.append(button);
    }
  }
}
function save(){
  clearTimeout(timer);timer=0;
  const current=revision, value={style:{...state}};
  if(guest){
    try{localStorage.setItem(key,JSON.stringify(state)); pending=false}
    catch{status('브라우저에 저장할 수 없어요. ',true)}
    return;
  }
  queue=queue.then(async()=>{
    if(current!==revision)return;
    try{
      if(!owner)throw Error();
      await api('/api/account/theme',{owner,value});
      if(current===revision){pending=false;status('')}
    }catch{if(current===revision)status('계정에 저장하지 못했어요. ',true)}
  });
}
async function refresh(){
  if(guest||!owner||pending||document.hidden)return;
  const current=revision, ticket=++read, themeBefore=html.dataset.themePreference;
  try{
    const data=await api('/api/account/theme',{owner});
    if(current!==revision||ticket!==read||pending)return;
    if(validStyle(data.style)&&JSON.stringify(data.style)!==JSON.stringify(state)){
      state=data.style;paint();
    }
  }catch{/* Retain the last confirmed appearance while offline. */}
}
export function connectAppearance(id){owner=id}
export function currentAppearance(){return state}
window.addEventListener('dayline-theme-change',paint);
window.addEventListener('storage',e=>{
  if(guest && (e.key===key||e.key===null)){state=initial();paint()}
});
window.addEventListener('focus',refresh);
window.addEventListener('pageshow',e=>{if(e.persisted)refresh()});
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden) refresh();
  else if(timer && pending) save();
});
if(!guest && work) setInterval(refresh,60000);

class Appearance extends HTMLElement {
  connectedCallback(){
    if(!this.firstChild){
      this.innerHTML=`
        <fieldset><legend>배경</legend><div class="dl-swatches">
        ${Object.entries(backgrounds).map(([id,[label]])=>`<button type="button" data-background="${id}"><i style="background:${mesh(id)}"></i>${label}</button>`).join('')}
        </div>
        <label>밝기<input type="range" name="brightness" min="70" max="125"><output></output></label>
        <label>블러<input type="range" name="blur" min="0" max="40"><output></output></label></fieldset>
        <div class="dl-switch-row">Liquid Glass<button type="button" role="switch" aria-label="Liquid Glass"></button></div>
        <div class="dl-levels" role="group" aria-label="유리 효과 강도">
        ${Object.entries(strengths).map(([id,label])=>`<button type="button" data-strength="${id}">${label}</button>`).join('')}</div>
        <div role="status"></div>`;
      this.onclick=e=>{
        const b=e.target.closest('button');
        if(!b||b.closest('[role=status]'))return;
        this.change(b.dataset.background?{background:b.dataset.background}:
          b.dataset.strength?{strength:b.dataset.strength}:{glass:!state.glass});
      };
      this.oninput=e=>{
        if(e.target.type==='range') this.change({[e.target.name]:e.target.valueAsNumber},true);
      };
      this.onchange=()=>{if(pending)save()};
    }
    this.sync();
  }
  change(patch,drag=false){
    state={...state,...patch}; revision++;pending=true;status('');paint();
    clearTimeout(timer);
    if(drag) timer=setTimeout(save,280);else save();
  }
  sync(){
    for(const b of this.querySelectorAll('[data-background],[data-strength]')){
      b.setAttribute('aria-pressed',String(b.dataset.background===state.background||b.dataset.strength===state.strength));
      if(b.dataset.strength)b.disabled=!state.glass;
    }
    this.querySelector('[role=switch]').setAttribute('aria-checked',String(state.glass));
    for(const input of this.querySelectorAll('input')){
      input.value=state[input.name];
      input.nextElementSibling.value=input.value+(input.name==='brightness'?'%':'px');
    }
  }
}
customElements.define('dl-appearance',Appearance);
paint();
