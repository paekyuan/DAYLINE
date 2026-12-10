import {privateJson as json} from '../lib/http.js';
import {hostedWorkRoutes} from '../lib/work-routes.js';
import {serveAsset} from './assets';
import {studyEnabled} from '../lib/service-flags.js';
import {dispatchNotices,officialInbox} from '../lib/official-notices.js';
import {authorizeConsole,consoleApi,registerConsoleAccount} from '../lib/console-admin.js';
import {radarApi} from '../lib/radar-api.js';
import {handleApi} from '../lib/api.js';
import {accountApi} from '../lib/platform.js';
import {accountThemeApi,accountThemeAttribute} from '../lib/account-theme.js';
import {studyApi} from '../lib/study.js';
import {serviceRoute} from '../ui/platform-services.js';
import {meteredFetch} from '../lib/ai-usage.js';

const worker = {
  async scheduled(event: ScheduledController,env: Cloudflare.Env) {
    if(event.cron==='* * * * *'){
      await dispatchNotices(env);
      return;
    }
    // Only workspaces explicitly activated by a signed-in owner are eligible.
    const db=env.DB!;
    const owners=await db.prepare("SELECT owner FROM radar_activation ORDER BY enabled_at LIMIT 8").all<{owner:string}>();
    for(const workspace of owners.results){
      const now=new Date(), owner=workspace.owner;
      const {transport,context}=meteredFetch(env,owner,'radar-memory',now,fetch);
      let handled=false;
      try{await radarApi({env,owner,now,body:{op:'step'},fetchImpl:transport});handled=true}
      catch{console.warn('RADAR scheduled step incomplete')}
      finally{await context.settle(handled);await db.prepare('UPDATE radar_activation SET enabled_at=? WHERE owner=?').bind(new Date().toISOString(),workspace.owner).run()}
    }
  },
  async fetch(request: Request, env: Cloudflare.Env) {
    const url=new URL(request.url);
    const owner=request.headers.get('oai-authenticated-user-id');
    const path=url.pathname;
    const studyPage=path==='/study'||path.startsWith('/study/');
    const studyApiPath=path==='/api/study'||path.startsWith('/api/study/');
    const platformPage=['/','/work','/index.html','/account','/account/choose'].includes(path);
    const enabled=(studyPage||studyApiPath||platformPage||path==='/api/account/platform'||(path==='/api/notifications'&&request.headers.get('x-dayline-service')==='study'))&&await studyEnabled(env.DB);
    if(!enabled&&(studyPage||path==='/account/choose'))return new Response(null,{status:302,headers:{Location:'/work','Cache-Control':'private, no-store'}});
    if(path==='/api/account/theme')return accountThemeApi(request,env,owner);
    if(path==='/api/account/platform')return accountApi(request,env,owner,enabled);
    if(studyApiPath)return enabled?studyApi(request,env,owner):json({error:'DAYLINE Study 운영이 일시 중단되었어요.'},503);
    if(!enabled&&path==='/api/notifications'&&request.headers.get('x-dayline-service')==='study')return json({error:'DAYLINE Study 운영이 일시 중단되었어요.'},503);
    if(url.pathname==='/api/notifications')return officialInbox(request,env,owner);
    if(url.pathname==='/console/authorize')return authorizeConsole(request,env);
    if(url.pathname.startsWith('/api/console/'))return consoleApi(request,env);
    if(url.pathname==='/api/session'){
      try{await registerConsoleAccount(request,env,owner);}catch{console.warn('Console account observation skipped');}
      return Response.json({id:owner,email:owner?request.headers.get('oai-authenticated-user-email'):null},{headers:{'Cache-Control':'private, no-store'}});
    }
    if(hostedWorkRoutes.has(path)){
      const scope=request.headers.get('x-dayline-service');
      if(owner && scope!==null && scope!=='work')return json({error:'서비스 접근 범위를 확인해 주세요.'},403);
      if(owner && request.headers.get('x-dayline-account')!==owner)return Response.json({error:'계정이 변경됐어요. 새로고침해 주세요.'},{status:409});
      return handleApi(request,env);
    }
    if(url.pathname.startsWith('/api/') && !owner){
      return Response.json({error:'로그인이 필요합니다.'},{status:401,headers:{'Cache-Control':'private, no-store'}});
    }
    const workEntry=['/','/index.html','/work'].includes(url.pathname);
    const studyEntry=Boolean(serviceRoute('study',url.pathname));
    const accountEntry=['/account','/account/choose'].includes(url.pathname);
    const entry=workEntry||studyEntry||accountEntry;
    if(entry&&!['GET','HEAD'].includes(request.method))return new Response(null,{status:405});
    if(!owner&&(studyEntry||accountEntry)){
      return new Response(null,{status:302,headers:{
        Location:'/signin-with-chatgpt?return_to='+encodeURIComponent(url.pathname+url.search),
        'Cache-Control':'private, no-store',
      }});
    }
    if(['study.html','platform-account.html'].includes(url.pathname.slice(1)))return new Response(null,{status:404});
    const entryAsset=workEntry||studyEntry?'index.html':accountEntry?'platform-account.html':null;
    const theme = entry ? await accountThemeAttribute(env.DB,owner) : '';
    return serveAsset(request,entryAsset,studyEntry,enabled,theme);
  }
};

export default worker;
