const paths={
  update:'<path d="M20 7v5h-5M4 17v-5h5M4 12a8 8 0 0 1 14-5l2 5M20 12a8 8 0 0 1-14 5l-2-5"/>',
  usage:'<path d="m13 2-9 12h7l-1 8 10-12h-7z"/>',
  maintenance:'<path d="M14 6l4 4 3-3a6 6 0 0 1-7 8l-6 6-4-4 6-6a6 6 0 0 1 8-7z"/>',
  incident:'<path d="M12 8v4m0 4h.01M12 3l10 17H2z"/>',
  event:'<path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z"/>',
  general:'<path d="M5 17h14l-2-4V9a5 5 0 0 0-10 0v4zm5 3h4"/>',
};
export const noticeTypes={
  update:'서비스 업데이트',usage:'AI 사용량 및 한도',maintenance:'서비스 점검',
  incident:'장애 및 복구 안내',event:'이벤트',general:'일반 공지',
};
export const noticeDate=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'});
export function element(tag,text,className){
  const el=document.createElement(tag);
  if(text!=null)el.textContent=text;
  if(className)el.className=className;
  return el;
}
export function noticeCard(item,onOpen,expanded=false){
  const unread=!item.read_at;
  const row=element(onOpen?'button':'article',null,'official-notice-card'+(unread?' is-unread':'')+(expanded?' is-expanded':''));
  if(onOpen){row.type='button';row.onclick=onOpen;}
  const icon=element('span',null,'official-notice-icon');
  const path=Object.hasOwn(paths,item.type)?paths[item.type]:paths.general;
  icon.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+path+'</svg>';
  const copy=element('span',null,'official-notice-copy');
  const meta=element('span',null,'official-notice-meta');
  const title=element('strong',item.title);
  meta.append(element('span',noticeTypes[item.type]||noticeTypes.general));
  if(item.sent_at){
    const time=element('time',noticeDate.format(new Date(item.sent_at)));
    time.dateTime=item.sent_at;
    meta.append(time);
  }
  copy.append(meta,title,element('span',item.body,'official-notice-body'));
  if(unread)copy.append(element('span','읽지 않음','official-notice-unread'));
  if(expanded&&item.detail)copy.append(element('p',item.detail,'official-notice-detail'));
  if(expanded&&item.link?.startsWith('https://')){
    const link=element('a','관련 페이지 보기');
    link.href=item.link;link.target='_blank';link.rel='noopener noreferrer';
    copy.append(link);
  }
  row.append(icon,copy);
  return row;
}
