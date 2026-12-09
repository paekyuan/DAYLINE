import {readUtf8Body} from './http.js';
import {studyEnabled,setStudyEnabled} from './service-flags.js';
import {manageNotices} from './official-notices.js';
import {textFingerprint} from './ai-data-policy.js';
import {ensureProfileTable,readProfile} from './account-profile.js';
import {ensureUsageTables,martinPlans,martinRates} from './ai-usage.js';
import {grantActive,latestGrant,planColumns} from './plan-access.js';
import {today} from './domain.js';

const idPattern=/^[A-Za-z0-9_.-]{1,180}$/;
const hex=/^[a-f0-9]{64}$/;
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const error=(message,status=400)=>Object.assign(new Error(message),{status});
const ownerId=env=>idPattern.test(env.DAYLINE_CONSOLE_OWNER_ID??'')?env.DAYLINE_CONSOLE_OWNER_ID:null;
const consoleOrigin=env=>{
  try{const u=new URL(env.DAYLINE_CONSOLE_ORIGIN);return u.protocol==='https:'&&u.origin===env.DAYLINE_CONSOLE_ORIGIN?u.origin:null;}catch{return null;}
};
const sqlFor=env=>(query,...values)=>env.DB.prepare(query).bind(...values);
const stamp=()=>new Date().toISOString();

export async function registerConsoleAccount(request,env,owner){
  if(!owner||!consoleOrigin(env))return;
  const sql=sqlFor(env);
  const time=stamp();
  const email=request.headers.get('oai-authenticated-user-email')?.slice(0,320)||null;
  await sql(`INSERT INTO console_accounts(owner,email,first_seen,last_seen) VALUES(?,?,?,?)
    ON CONFLICT(owner) DO UPDATE SET email=COALESCE(excluded.email,console_accounts.email),
    first_seen=COALESCE(console_accounts.first_seen,excluded.first_seen),last_seen=excluded.last_seen
    WHERE console_accounts.last_seen IS NULL OR console_accounts.last_seen<? OR
    (excluded.email IS NOT NULL AND excluded.email IS NOT console_accounts.email)`,
    owner,email,time,time,new Date(Date.now()-300000).toISOString()).run();
}

export async function indexConsoleProfile(env,owner,profile){
  if(!consoleOrigin(env))return;
  await sqlFor(env)(`INSERT INTO console_accounts(owner,name,character) VALUES(?,?,?)
    ON CONFLICT(owner) DO UPDATE SET name=excluded.name,character=excluded.character`,
    owner,profile.name||'',profile.character||null).run();
}

const redirect=(location)=>new Response(null,{status:303,headers:{Location:location,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
export async function authorizeConsole(request,env,now=new Date()){
  const url=new URL(request.url);
  const origin=consoleOrigin(env);
  if(!origin||request.method!=='GET')return new Response('콘솔 연결을 확인할 수 없어요.',{status:404});
  const state=url.searchParams.get('state'),challenge=url.searchParams.get('challenge');
  if(!hex.test(state||'')||!hex.test(challenge||''))return new Response('콘솔에서 로그인해 주세요.',{status:400});
  const send=values=>redirect(origin+'/#'+new URLSearchParams({state,...values}));
  if(!ownerId(env))return send({error:'owner_unset'});
  const owner=request.headers.get('oai-authenticated-user-id');
  if(!owner)return redirect('/signin-with-chatgpt?return_to='+encodeURIComponent(url.pathname+url.search));
  if(owner!==ownerId(env))return send({error:'forbidden'});
  await registerConsoleAccount(request,env,owner);
  const sql=sqlFor(env),code=random();
  await env.DB.batch([
    sql('DELETE FROM console_access WHERE expires<=?',+now),
    sql('INSERT INTO console_access(digest,owner,challenge,expires) VALUES(?,?,?,?)',await textFingerprint(code),owner,challenge,+now+90000),
  ]);
  return send({code});
}

const directoryReads=new WeakMap();
function refreshDirectory(env){
  const previous=directoryReads.get(env.DB);
  if(previous&&Date.now()-previous.at<15000)return previous.done;
  const done=seedDirectory(env).catch(error=>{directoryReads.delete(env.DB);throw error;});
  directoryReads.set(env.DB,{at:Date.now(),done});
  return done;
}
async function seedDirectory(env){
  const sql=sqlFor(env);
  await Promise.all([ensureUsageTables(env),ensureProfileTable(env.DB)]);
  await sql(`INSERT OR IGNORE INTO console_accounts(owner)
    SELECT owner FROM (SELECT owner FROM desks UNION SELECT owner FROM ai_account_plans
      UNION SELECT owner FROM account_profiles UNION SELECT owner FROM ai_usage_days)
    WHERE instr(owner,':')=0 AND owner NOT IN ('dayline-gemma-preview','dayline-local')`).run();
  const {results}=await sql(`SELECT a.owner FROM console_accounts a JOIN account_profiles p ON p.owner=a.owner
    WHERE a.name IS NULL ORDER BY a.owner LIMIT 40`).all();
  for(const {owner} of results){
    const entry=await readProfile(env,owner);
    await indexConsoleProfile(env,owner,entry.profile);
  }
}
const joins=`FROM console_accounts u LEFT JOIN ai_account_plans p ON p.owner=u.owner
  LEFT JOIN console_grants g ON g.seq=(${latestGrant('u.owner')})`;
const dayLimits=now=>[today(now),new Date(Date.parse(today(now)+'T00:00:00+09:00')+86400000).toISOString()];
const periodDays={d7:7,d30:30,d90:90};
function expiry(period,date,base,now){
  if(period==='unlimited')return null;
  if(Object.hasOwn(periodDays,period))return new Date(+base+periodDays[period]*86400000).toISOString();
  if(period==='y1'){
    const target=new Date(+base);
    const month=target.getUTCMonth();
    target.setUTCFullYear(target.getUTCFullYear()+1);
    if(target.getUTCMonth()!==month)target.setUTCDate(0);
    return target.toISOString();
  }
  if(period==='date'&&typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)){
    const midnight=new Date(date+'T00:00:00Z');
    if(Number.isFinite(+midnight)&&midnight.toISOString().slice(0,10)===date){
      const until=new Date(+midnight+15*3600000);
      if(until>now)return until.toISOString();
    }
  }
  throw error('유효한 이용 기간이나 만료일을 입력해 주세요.');
}

async function metrics(env,now,actor){
  const sql=sqlFor(env),iso=now.toISOString(),[day,resetAt]=dayLimits(now);
  const start=new Date(resetAt).getTime()-86400000;
  const users=await sql(`SELECT count(*) total,COALESCE(sum(plan='free'),0) free,COALESCE(sum(plan='plus'),0) plus,
    COALESCE(sum(active_grant),0) complimentary,COALESCE(sum(first_seen>=?),0) newlyObserved
    FROM (SELECT ${planColumns('?')},u.first_seen,(${grantActive('g','?')}) active_grant ${joins})`,
    new Date(start).toISOString(),iso,iso,iso).first();
  const ai=await sql(`SELECT count(*) requests,COALESCE(sum(state='completed'),0) succeeded,COALESCE(sum(state='failed'),0) failed,
    COALESCE(sum(state='pending'),0) pending,COALESCE(sum(charged),0) points
    FROM ai_usage_requests WHERE day=? AND feature NOT LIKE '%-qa'`,day).first();
  const services=(await sql(`SELECT CASE WHEN feature LIKE 'study-%' THEN 'study' ELSE 'work' END AS service,
    count(*) requests,COALESCE(sum(state='completed'),0) succeeded,COALESCE(sum(state='failed'),0) failed,
    COALESCE(sum(charged),0) points FROM ai_usage_requests WHERE day=? AND feature NOT LIKE '%-qa' GROUP BY service`,day).all()).results;
  const serviceCosts=(await sql(`SELECT CASE WHEN feature LIKE 'study-%' THEN 'study' ELSE 'work' END AS service,
    count(*) attempts,COALESCE(sum(estimated_cost_usd),0) estimatedCostUsd,
    avg(CASE WHEN finished_at IS NOT NULL THEN (julianday(finished_at)-julianday(started_at))*86400 END) averageSeconds
    FROM ai_usage_attempts WHERE started_at>=? AND started_at<? GROUP BY service`,new Date(start).toISOString(),resetAt).all()).results;
  const owner=await sql('SELECT name,email FROM console_accounts WHERE owner=?',actor).first();
  return {actor:{id:actor,name:owner?.name||null,email:owner?.email||null,role:'Owner'},users,ai,services,serviceCosts,
    plans:martinPlans,rates:{krwPerUsd:martinRates.krwPerUsd},timezone:'KST',resetAt,
    status:{api:'확인됨',database:'조회 확인됨',auth:'Owner 세션 확인됨',martin:'실시간 점검 미실행',neurons:'Cloudflare 계정 집계 미연결'}};
}

async function listAccounts(env,now,params,actor){
  const sql=sqlFor(env),iso=now.toISOString();
  const kind=params.get('filter')||'all',owner=params.get('id'),q=(params.get('q')||'').trim().slice(0,120);
  const page=Number(params.get('page')||1);
  if(!['all','free','existing','complimentary'].includes(kind)||!Number.isSafeInteger(page)||page<1||page>100000)throw error('조회 조건을 확인해 주세요.');
  const clause=owner?'WHERE owner=?':`WHERE (?='all' OR plan_type=?) AND (?='' OR instr(lower(coalesce(name,'')),lower(?))>0 OR instr(lower(coalesce(email,'')),lower(?))>0)`;
  const args=owner?[owner]:[kind,kind,q,q,q];
  const cte=`WITH accounts AS (SELECT u.*, ${planColumns('?')}, g.seq revision,
    CASE WHEN ${grantActive('g','?')} THEN 1 ELSE 0 END complimentary, g.expires
    ${joins})`;
  const {results}=await sql(`${cte} SELECT a.*,(SELECT COALESCE(sum(charged),0) FROM ai_usage_requests
    WHERE owner=a.owner AND day=? AND feature NOT LIKE '%-qa') points FROM accounts a ${clause}
    ORDER BY COALESCE(last_seen,'') DESC,owner LIMIT 26 OFFSET ?`,iso,iso,iso,today(now),...args,(page-1)*25).all();
  const rows=results.slice(0,25).map(row=>({...row,isOwner:row.owner===actor}));
  if(!owner)return {rows,page,more:results.length>25};
  if(!rows.length)throw error('사용자를 찾을 수 없어요.',404);
  const auditBefore=params.get('before');
  if(auditBefore&&(!/^\d{1,15}$/.test(auditBefore)||Number(auditBefore)<1))throw error('이력 페이지를 확인해 주세요.');
  const {results:history}=await sql('SELECT * FROM console_grants WHERE owner=? AND seq<? ORDER BY seq DESC LIMIT 51',owner,auditBefore?Number(auditBefore):Number.MAX_SAFE_INTEGER).all();
  return {user:rows[0],history:history.slice(0,50),historyBefore:history.length>50?history[49].seq:null};
}

async function changePass(env,now,actor,entry){
  const {owner,action,period,date,revision}=entry;
  const reason=typeof entry.reason==='string'?entry.reason.trim():'';
  if(typeof owner!=='string'||!idPattern.test(owner)||!['grant','extend','change','revoke'].includes(action)||
    !reason||reason.length>400||!Number.isSafeInteger(revision)||revision<0)throw error('대상, 작업 및 사유를 확인해 주세요.');
  const sql=sqlFor(env);
  const {user}=await listAccounts(env,now,new URLSearchParams({id:owner}),actor);
  if((user.revision||0)!==revision)throw error('다른 작업에서 이용권이 변경됐어요. 다시 조회해 주세요.',409);
  if(action==='grant'?user.complimentary:!user.complimentary)throw error('현재 이용권 상태에서 실행할 수 없는 작업이에요.',409);
  if(action==='extend'&&!user.expires)throw error('무기한 이용권의 만료일은 기간 변경에서 지정해 주세요.');
  const until=action==='revoke'?null:expiry(period,date,action==='extend'?new Date(user.expires):now,now);
  if(action==='extend'&&until&&until<=user.expires)throw error('연장한 만료일은 기존 만료일보다 늦어야 해요.');
  const result=await sql(`INSERT INTO console_grants(owner,admin,action,before_plan,after_plan,expires,reason,at)
    SELECT ?,?,?,?,CASE WHEN ?<>'revoke' OR EXISTS(SELECT 1 FROM ai_account_plans WHERE owner=? AND plan='plus')
    THEN 'plus' ELSE 'free' END,?,?,?
    WHERE COALESCE((${latestGrant('?')}),0)=? RETURNING seq`,
    owner,actor,action,user.plan,action,owner,until,reason,now.toISOString(),owner,revision).first();
  if(!result)throw error('다른 작업에서 이용권이 변경됐어요. 다시 조회해 주세요.',409);
  return listAccounts(env,now,new URLSearchParams({id:owner}),actor);
}

export async function consoleApi(request,env,now=new Date()){
  const origin=consoleOrigin(env);
  if(!origin||request.headers.get('Origin')!==origin)return new Response(null,{status:403});
  const headers={'Access-Control-Allow-Origin':origin,'Vary':'Origin','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  const json=(value,status=200)=>Response.json(value,{status,headers});
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type'}});
  try{
    const admin=ownerId(env);
    if(!admin)throw error('최초 Owner 계정을 등록해 주세요.',503);
    const url=new URL(request.url),path=url.pathname,sql=sqlFor(env);
    const post=request.method==='POST';
    async function input(limit=4096){
      if(request.headers.get('Content-Type')?.split(';')[0]!=='application/json')throw error('JSON 요청이 필요해요.',415);
      const body=await readUtf8Body(request,limit,{
        missing:()=>error('요청 내용을 확인해 주세요.'),
        oversized:()=>error('요청이 너무 길어요.',413),
      });
      try{const value=JSON.parse(body);if(value&&typeof value==='object'&&!Array.isArray(value))return value;}catch{}
      throw error('요청 내용을 확인해 주세요.');
    }
    if(path.endsWith('/exchange')&&post){
      const {code,verifier}=await input();
      if(!hex.test(code||'')||!hex.test(verifier||''))throw error('로그인 요청을 확인해 주세요.',401);
      const ticket=await sql('DELETE FROM console_access WHERE digest=? AND owner=? AND challenge=? AND expires>? RETURNING owner',
        await textFingerprint(code),admin,await textFingerprint(verifier),+now).first();
      if(!ticket)throw error('로그인이 만료됐어요. 다시 로그인해 주세요.',401);
      const token=random(),expires=+now+30*60000;
      await sql('INSERT INTO console_access(digest,owner,challenge,expires) VALUES(?,?,NULL,?)',await textFingerprint(token),admin,expires).run();
      return json({token,expires});
    }
    const token=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if(!token)throw error('관리자 로그인이 필요해요.',401);
    const digest=await textFingerprint(token);
    const access=await sql('SELECT owner FROM console_access WHERE digest=? AND owner=? AND challenge IS NULL AND expires>?',digest,admin,+now).first();
    if(!access)throw error('관리자 세션이 만료됐어요.',401);
    if(path.endsWith('/logout')&&post){
      await sql('DELETE FROM console_access WHERE digest=?',digest).run();
      return json({ok:true});
    }
    if(path==='/api/console/services'&&(post||request.method==='GET')){
      if(post){
        const {study}=await input();
        if(typeof study!=='boolean')throw error('Study 운영 상태를 확인해 주세요.');
        await setStudyEnabled(env.DB,study);
        return json({work:true,study});
      }
      return json({work:true,study:await studyEnabled(env.DB)});
    }
    if(path.endsWith('/overview')&&request.method==='GET'){await refreshDirectory(env);return json(await metrics(env,now,admin));}
    if(path.endsWith('/users')&&request.method==='GET'){await refreshDirectory(env);return json(await listAccounts(env,now,url.searchParams,admin));}
    if(path.endsWith('/pass')&&post)return json(await changePass(env,now,admin,await input()));
    if(path==='/api/console/notices'&&(post||request.method==='GET')){
      const entry=post?await input(32768):null;
      if(entry&&['preview','save'].includes(entry.action))await refreshDirectory(env);
      return json(await manageNotices(env,now,admin,url,entry));
    }
    throw error('지원하지 않는 콘솔 작업이에요.',404);
  }catch(caught){
    if(caught.status)return json({error:caught.message},caught.status);
    console.warn('DAYLINE Console request failed');
    return json({error:'운영 DB에 연결하지 못했어요. 다시 시도해 주세요.'},503);
  }
}
