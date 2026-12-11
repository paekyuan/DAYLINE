import {setThemeAccount} from './theme-settings.js';
import {accountSession,node} from './platform-client.js?v=2';
import {services} from './platform-services.js?v=1';

const choose = location.pathname === '/account/choose';
const status = document.querySelector('#account-status');
const main = document.querySelector('#account-services');

async function load() {
  const session = await accountSession();
  if (choose) {
    document.title = '서비스 선택 · DAYLINE';
    document.querySelector('h1').textContent = '어디에서 시작할까요?';
    status.textContent = '한 계정으로 Work와 Study를 오갈 수 있어요.';
  } else {
    setThemeAccount(session.id);
    document.querySelector('#account-theme').hidden = false;
    status.textContent = session.email || 'ChatGPT 계정으로 로그인했어요.';
  }
  for (const [service,definition] of Object.entries(services)) {
    if(service==='study'&&!session.studyEnabled)continue;
    const link = node('a',null,'account-service-card');
    link.href = session.paths[service] || definition.home;
    link.append(node('strong',definition.name),node('span',definition.description));
    main.append(link);
  }
  if (!choose) {
    const settings = node('a','프로필 및 계정 설정');
    settings.href = '/work#settings';
    main.append(settings);
  }
}
addEventListener('pageshow',event=>{if(event.persisted) location.reload();});
load().catch(cause => {
  status.textContent = cause.message || '계정을 불러오지 못했어요.';
  if (cause.status === 401) location.replace('/signin-with-chatgpt?return_to='+encodeURIComponent(location.pathname));
});
