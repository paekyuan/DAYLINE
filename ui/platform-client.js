import {services,serviceRoute} from './platform-services.js?v=2';

export async function api(path,{owner,service,value,timeout=7000,keepalive=true}={}) {
  const headers = {};
  if (owner) headers['x-dayline-account'] = owner;
  if (service) headers['x-dayline-service'] = service;
  if (value) headers['Content-Type'] = 'application/json';
  const result = await fetch(path,{
    cache:'no-store', headers, signal:AbortSignal.timeout(timeout),
    ...(value ? {method:'POST',body:JSON.stringify(value),keepalive} : {}),
  });
  const packet = await result.json();
  if (!result.ok) throw Object.assign(new Error(packet.error || '연결을 확인해 주세요.'),{status:result.status});
  return packet;
}

export const accountSession = (owner,timeout) => api('/api/account/platform',{owner,timeout});

export function trackService(service,owner) {
  let writes = Promise.resolve();
  return (path,activate) => {
    writes = writes.then(() => api('/api/account/platform',{owner,value:{service,path,activate}})).catch(()=>{});
    return writes;
  };
}

export function node(tag,text,className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

export function mountSwitcher(target,current,{owner,blocked=()=>false,message}={}) {
  const switcher = node('details',null,'platform-switch');
  const summary = node('summary',null,'platform-switch-trigger');
  summary.setAttribute('aria-label',services[current].name+' 서비스 전환');
  summary.append(node('span','DAYLINE','platform-logotype'),node('span',current==='work'?'Work':'Study','platform-service-name'));
  const menu = node('nav',null,'platform-menu');
  menu.setAttribute('aria-label','DAYLINE 서비스');
  const go = async event => {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (blocked()) {
      switcher.open = false;
      message?.('작성 중인 내용이나 편집을 마친 뒤 전환해 주세요.');
      summary.focus();
      return;
    }
    if (switcher.dataset.loading) return;
    const service = event.currentTarget.dataset.service;
    const link = event.currentTarget;
    const id = owner?.();
    if (!id) {
      location.assign(services[service].home);
      return;
    }
    switcher.dataset.loading = 'true';
    link.setAttribute('aria-busy','true');
    let destination = services[service].home;
    try {
      const session = await accountSession(id);
      destination = serviceRoute(service,session.paths[service]) || destination;
    } catch (cause) {
      if ([401,409].includes(cause.status)) {
        message?.(cause.message);
        return;
      }
      // The destination still performs its own authenticated load.
    } finally {
      delete switcher.dataset.loading;
      link.removeAttribute('aria-busy');
    }
    if (blocked()) {
      message?.('작성 중인 내용이나 편집을 마친 뒤 전환해 주세요.');
      return;
    }
    location.assign(destination);
  };
  for (const [service,definition] of Object.entries(services)) {
    const item = node(service===current?'div':'a',null,'platform-service-item');
    const label = node('strong',definition.name);
    if (service === current) {
      item.setAttribute('aria-current','true');
      label.append(node('small','이용 중'));
    } else {
      item.href = definition.home;
      item.dataset.service = service;
      item.addEventListener('click',go);
    }
    const description = node('span',definition.description);
    description.id = 'platform-description-'+service;
    if (service !== current) {
      item.setAttribute('aria-label',definition.name);
      item.setAttribute('aria-describedby',description.id);
    }
    item.append(label,description);
    menu.append(item);
  }
  const account = node('a','DAYLINE Account','platform-account-link');
  account.href = '/account';
  account.addEventListener('click',event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !blocked()) return;
    event.preventDefault();
    message?.('작성 중인 내용이나 편집을 마친 뒤 계정을 열어 주세요.');
    switcher.open = false;
  });
  menu.append(account);
  switcher.append(summary,menu);
  switcher.addEventListener('keydown',event => {
    if (event.key !== 'Escape' || !switcher.open) return;
    event.stopPropagation();
    switcher.open = false;
    summary.focus();
  });
  document.addEventListener('click',event => {
    if (switcher.open && !switcher.contains(event.target)) switcher.open = false;
  });
  target.replaceChildren(switcher);
}
