import {accountSession, node} from './platform-client.js?v=2';

async function launch() {
  if (document.documentElement.hasAttribute('data-study-enabled') && location.pathname === '/' && !location.search && !location.hash) {
    try {
      const account = await accountSession(undefined,1800);
      if (account.lastService === null) {
        location.replace('/account/choose');
        return;
      }
      if (account.lastService === 'study') {
        location.replace(account.paths.study);
        return;
      }
    } catch {
      // Existing Work entry still works if the new preference endpoint is unavailable.
    }
  }
  await import('./dayline-dashboard-weather.js?v=consultation-redesign');
}
launch().catch(()=>{
  const link = node('a','업무 공간 다시 열기');
  link.href = '/work';
  document.querySelector('#main').replaceChildren(node('p','업무 공간을 불러오지 못했어요.'),link);
});

// Optional appearance enhancement must never block the Work entry point.
import('./liquid-glass.js?v=1').then(({installGlass}) => installGlass())
  .catch(() => console.warn('Liquid Glass unavailable'));
