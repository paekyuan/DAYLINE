import {element,noticeCard} from './official-notice-card.js?v=1';

const pageSize=30;
const pollMs=60000;

function button(text,action,className){
  const el=element('button',text,className);
  el.type='button';el.onclick=action;
  return el;
}

export function notificationMenu({icon,account,service}){
  const root=element('div',null,'dashboard-notifications');
  const panel=element('section',null,'notifications-popover');
  panel.id='dayline-notifications';
  panel.setAttribute('popover','auto');
  panel.setAttribute('aria-label','알림');
  const bell=button('',null,'notifications-trigger');
  bell.innerHTML=icon('bell');
  bell.setAttribute('aria-label','알림');
  bell.setAttribute('popovertarget',panel.id);
  bell.setAttribute('aria-controls',panel.id);
  const dot=element('span',null,'notifications-dot');
  dot.hidden=true;dot.setAttribute('aria-hidden','true');
  bell.append(dot);root.append(bell,panel);

  let packet=null,failure='',offset=0,selected=null,signature='',pending=false,last=0;
  const queuedReads=new Set();
  function paint(){
    const heading=element('div',null,'notifications-heading');
    heading.append(element('h2','알림'));
    const mark=button('모두 읽음',()=>void refresh('all'),'notifications-action');
    mark.disabled=!packet?.unread||pending;
    heading.append(mark);
    const list=element('div',null,'notifications-list');
    const current=packet?.items.find(item=>item.id===selected);
    if(current){
      list.append(button('목록으로',()=>{selected=null;paint();},'notifications-action'),noticeCard(current,null,true));
    }else if(packet?.items.length){
      for(const item of packet.items){
        list.append(noticeCard(item,()=>{
          selected=item.id;
          paint();
          if(!item.read_at)void refresh(item.id);
          else void refresh(null,10000);
        }));
      }
      if(offset||packet.more){
        const nav=element('div',null,'notifications-pages');
        if(offset)nav.append(button('이전',()=>void changePage(-pageSize),'notifications-action'));
        if(packet.more)nav.append(button('다음',()=>void changePage(pageSize),'notifications-action'));
        list.append(nav);
      }
    }else list.append(element('p',packet?'새로운 알림이 없습니다':failure?'알림을 표시할 수 없어요.':'알림을 불러오고 있어요.','widget-muted'));
    if(failure){
      const status=element('p',failure,'widget-muted');status.setAttribute('role','status');
      list.append(status,button('다시 시도',()=>void refresh(selected&&!current?.read_at?selected:null),'notifications-action'));
    }
    panel.replaceChildren(heading,list);
  }

  async function changePage(delta){
    if(pending)return;
    offset+=delta;selected=null;
    await refresh();
    panel.scrollTop=0;
  }

  async function refresh(read=null,minAge=0){
    const owner=account()?.id;
    if(!owner||!read&&Date.now()-last<minAge)return;
    if(pending){if(read)queuedReads.add(read);return;}
    pending=true;
    try{
      const headers={'x-dayline-account':owner};
      if(service)headers['x-dayline-service']=service;
      if(read)headers['x-dayline-notice-read']=read;
      const res=await fetch('/api/notifications?offset='+offset,{method:read?'POST':'GET',headers,cache:'no-store'});
      if(!res.ok)throw Error('알림을 동기화하지 못했어요.');
      const next=await res.json();
      if(account()?.id!==owner)return;
      const changed=JSON.stringify(next)!==signature||failure;
      signature=JSON.stringify(next);packet=next;failure='';last=Date.now();
      dot.hidden=next.unread===0;
      bell.setAttribute('aria-label',next.unread?'알림, 읽지 않은 알림 '+next.unread+'개':'알림');
      if(changed&&panel.matches(':popover-open')){
        pending=false;
        paint();
      }
    }catch(error){
      failure=error.message;
      if(panel.matches(':popover-open')){pending=false;paint();}
    }finally{
      pending=false;
      const queued=queuedReads.values().next().value;
      if(queued){queuedReads.delete(queued);void refresh(queued);}
    }
  }

  function poll(){if(!document.hidden)void refresh(null,10000);}
  panel.addEventListener('beforetoggle',event=>{
    if(event.newState!=='open')return;
    selected=null;
    paint();
    poll();
  });
  return {root,start(){
    poll();
    setInterval(poll,pollMs);
    document.addEventListener('visibilitychange',poll);
  }};
}
