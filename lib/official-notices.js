import {grantActive,latestGrant} from './plan-access.js';

const types=['update','usage','maintenance','incident','event','general'];
const audiences=['all','free','plus','selected'];
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const accountId=/^[A-Za-z0-9_.-]{1,180}$/;
const issue=(message,status=400)=>Object.assign(new Error(message),{status});
const statement=(db,query,...args)=>db.prepare(query).bind(...args);
const sql=(env,query,...args)=>statement(env.DB,query,...args);
const members=`SELECT u.owner FROM console_accounts u
  LEFT JOIN ai_account_plans p ON p.owner=u.owner
  LEFT JOIN console_grants g ON g.seq=(${latestGrant('u.owner')})
  WHERE u.owner NOT IN ('dayline-gemma-preview','dayline-local','portable-owner') AND instr(u.owner,':')=0
  AND CASE ? WHEN 'all' THEN 1 WHEN 'selected' THEN u.owner IN (SELECT value FROM json_each(?))
  ELSE (CASE WHEN p.plan='plus' OR (${grantActive('g','?')}) THEN 'plus' ELSE 'free' END)=? END`;

const memberArgs=(draft,now)=>[draft.audience,JSON.stringify(draft.selected),now.toISOString(),draft.audience];

function parseDraft(input,now){
  const {type,audience}=input;
  if(!types.includes(type)||!audiences.includes(audience))throw issue('알림 유형과 발송 대상을 확인해 주세요.');
  function field(key,max,required=false){
    const value=(typeof input[key]==='string'?input[key]:'').trim();
    if(value.length>max||required&&!value)throw issue('제목과 본문의 길이를 확인해 주세요.');
    return value||null;
  }
  const title=field('title',120,true),body=field('body',600,true),detail=field('detail',2400),link=field('link',500);
  if(link){
    let valid=false;
    try{const url=new URL(link);valid=url.protocol==='https:'&&!url.username&&!url.password;}catch{}
    if(!valid)throw issue('관련 페이지 링크는 HTTPS 주소를 입력해 주세요.');
  }
  const selected=audience==='selected'&&Array.isArray(input.selected)?[...new Set(input.selected)]:[];
  if(audience==='selected'&&(!selected.length||selected.length>50||selected.some(id=>typeof id!=='string'||!accountId.test(id))))
    throw issue('발송할 사용자를 1명에서 50명까지 선택해 주세요.');
  let scheduledAt=null;
  if(input.schedule!=null&&input.schedule!==''){
    const kst=input.schedule;
    const millis=typeof kst==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(kst)?Date.parse(kst+'+09:00'):NaN;
    if(!Number.isFinite(millis)||new Date(millis+9*3600000).toISOString().slice(0,16)!==kst||millis<=+now)
      throw issue('한국 시간 기준으로 현재 이후의 발송 시간을 입력해 주세요.');
    scheduledAt=new Date(millis).toISOString();
  }
  return {type,audience,title,body,detail,link,selected,scheduledAt};
}

const stats=`SELECT n.*, (SELECT count(*) FROM official_notice_recipients r
  WHERE r.notice=n.id AND r.read_at IS NOT NULL) read_count FROM official_notices n`;
const present=({selected,write_id,author,...row})=>({...row,selected:JSON.parse(selected),
  read_rate:row.target_count?Math.round(row.read_count*1000/row.target_count)/10:0});

async function history(env,params){
  const mode=params.get('mode')||'history',page=Number(params.get('page')||1);
  if(!['history','scheduled'].includes(mode)||!Number.isSafeInteger(page)||page<1||page>10000)
    throw issue('목록 조회 조건을 확인해 주세요.');
  const {results}=await sql(env,`${stats} ${mode==='scheduled'
    ?"WHERE n.status='scheduled' ORDER BY n.scheduled_at,n.id"
    :"ORDER BY n.created_at DESC,n.id DESC"} LIMIT 26 OFFSET ?`,(page-1)*25).all();
  return {rows:results.slice(0,25).map(present),more:results.length>25};
}

function audit(env,id,writeId,actor,action,time){
  return sql(env,`INSERT OR IGNORE INTO official_notice_audit(request,notice,actor,action,at,target_count)
    SELECT ?,id,?,?,?,target_count FROM official_notices WHERE id=? AND write_id=?`,
    writeId,actor,action,time,id,writeId);
}

async function save(env,now,actor,input){
  const {id,request,revision,count}=input;
  const editing=revision!=null;
  if(!uuid.test(id||'')||!uuid.test(request||'')||!Number.isSafeInteger(count)||count<1||
    editing&&(!Number.isSafeInteger(revision)||revision<1))throw issue('발송 확인 정보가 올바르지 않아요.');
  const existing=await sql(env,'SELECT status,revision FROM official_notices WHERE id=?',id).first();
  if(await sql(env,'SELECT 1 FROM official_notice_audit WHERE request=? AND notice=? AND actor=?',request,id,actor).first())
    return {id,status:existing.status};
  const draft=parseDraft(input,now);
  if(draft.audience==='selected'&&count!==draft.selected.length)throw issue('선택한 대상 계정 수를 다시 확인해 주세요.');
  if(editing&&!draft.scheduledAt)throw issue('예약 발송 시간을 입력해 주세요.');
  const time=now.toISOString(),status=draft.scheduledAt?'scheduled':'sent',args=memberArgs(draft,now);
  const fields=[draft.type,draft.title,draft.body,draft.detail,draft.link,draft.audience,JSON.stringify(draft.selected),draft.scheduledAt||time];
  const countGuard=`(SELECT count(*) FROM (${members}))=? AND NOT EXISTS(SELECT 1 FROM official_notice_audit WHERE request=?)`;
  const write=editing?sql(env,`UPDATE official_notices SET type=?,title=?,body=?,detail=?,link=?,audience=?,selected=?,
      scheduled_at=?,target_count=?,revision=revision+1,write_id=?,failures=0
      WHERE id=? AND status='scheduled' AND scheduled_at>? AND revision=? AND ${countGuard}`,
      ...fields,count,request,id,time,revision,...args,count,request)
    :sql(env,`INSERT OR IGNORE INTO official_notices
      (id,type,title,body,detail,link,audience,selected,scheduled_at,author,created_at,sent_at,status,target_count,revision,write_id)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,? WHERE ${countGuard}`,
      id,...fields,actor,time,status==='sent'?time:null,status,count,request,...args,count,request);
  const written=`EXISTS(SELECT 1 FROM official_notices WHERE id=? AND write_id=?)
    AND NOT EXISTS(SELECT 1 FROM official_notice_audit WHERE request=?)`;
  const operations=[write];
  if(editing)operations.push(sql(env,`DELETE FROM official_notice_recipients WHERE notice=? AND ${written}`,id,id,request,request));
  operations.push(
    sql(env,`INSERT OR IGNORE INTO official_notice_recipients(notice,owner)
      SELECT ?,owner FROM (${members}) WHERE ${written}`,id,...args,id,request,request),
    audit(env,id,request,actor,editing?'edited':status,time),
  );
  const [saved]=await env.DB.batch(operations);
  if(!saved.meta.changes){
    const duplicate=await sql(env,'SELECT 1 FROM official_notice_audit WHERE request=? AND notice=? AND actor=?',request,id,actor).first();
    if(!duplicate)throw issue('대상 계정 또는 알림 상태가 변경됐어요. 다시 확인해 주세요.',409);
  }
  return {id,status};
}

async function changeStatus(env,now,actor,input){
  const {id,request,revision,action}=input;
  if(!uuid.test(id||'')||!uuid.test(request||'')||!Number.isSafeInteger(revision)||revision<1||
    !['cancel','recall'].includes(action))throw issue('알림 상태 변경을 확인해 주세요.');
  const time=now.toISOString();
  const before=action==='cancel'?'scheduled':'sent',after=action==='cancel'?'cancelled':'recalled';
  const [changed]=await env.DB.batch([
    sql(env,`UPDATE official_notices SET status=?,revision=revision+1,write_id=?
      WHERE id=? AND status=? AND revision=? AND (?='recall' OR scheduled_at>?)
      AND NOT EXISTS(SELECT 1 FROM official_notice_audit WHERE request=?)`,
      after,request,id,before,revision,action,time,request),
    audit(env,id,request,actor,after,time),
  ]);
  if(!changed.meta.changes&&!await sql(env,'SELECT 1 FROM official_notice_audit WHERE request=? AND notice=? AND actor=?',request,id,actor).first())
    throw issue('다른 작업에서 알림 상태가 변경됐어요. 목록을 다시 확인해 주세요.',409);
  return {id,status:after};
}

export async function manageNotices(env,now,actor,url,input){
  if(!input)return history(env,url.searchParams);
  if(input.action==='preview'){
    const draft=parseDraft(input,now);
    const {count}=await sql(env,`SELECT count(*) count FROM (${members})`,...memberArgs(draft,now)).first();
    if(!count||draft.audience==='selected'&&count!==draft.selected.length)throw issue('선택한 조건의 발송 대상 계정을 확인해 주세요.');
    return {draft,count};
  }
  if(input.action==='save')return save(env,now,actor,input);
  return changeStatus(env,now,actor,input);
}

export async function dispatchNotices(env,now=new Date()){
  const time=now.toISOString();
  const {results}=await sql(env,`SELECT id,revision FROM official_notices
    WHERE status='scheduled' AND scheduled_at<=? ORDER BY scheduled_at LIMIT 40`,time).all();
  for(const {id,revision} of results){
    const request=crypto.randomUUID();
    try{
      await env.DB.batch([
        sql(env,`UPDATE official_notices SET status='sent', sent_at=?, revision=revision+1,write_id=?
          WHERE id=? AND status='scheduled' AND revision=? AND scheduled_at<=?`,time,request,id,revision,time),
        audit(env,id,request,'system','sent',time),
      ]);
    }catch{
      console.warn('DAYLINE scheduled notice delivery failed');
      await env.DB.batch([
        sql(env,`UPDATE official_notices SET failures=failures+1,
          status=CASE WHEN failures>=2 THEN 'failed' ELSE 'scheduled' END,write_id=?,revision=revision+1
          WHERE id=? AND status='scheduled' AND revision=?`,request,id,revision),
        audit(env,id,request,'system','delivery_error',time),
      ]);
    }
  }
}

async function inbox(env,owner,offset){
  const visible=`FROM official_notice_recipients r JOIN official_notices n ON n.id=r.notice WHERE r.owner=? AND n.status='sent'`;
  const [{results},unread]=await env.DB.batch([
    sql(env,`SELECT n.id,n.type,n.title,n.body,n.detail,n.link,n.sent_at,r.read_at ${visible}
      ORDER BY n.sent_at DESC,n.id DESC LIMIT 31 OFFSET ?`,owner,offset),
    sql(env,`SELECT count(*) unread ${visible} AND r.read_at IS NULL`,owner),
  ]);
  return {items:results.slice(0,30),more:results.length>30,unread:unread.results[0].unread};
}

export async function officialInbox(request,env,owner,now=new Date()){
  const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
  const json=(value,status=200)=>Response.json(value,{status,headers});
  try{
    if(!owner)throw issue('로그인이 필요합니다.',401);
    if(request.headers.get('x-dayline-account')!==owner)throw issue('계정이 변경됐어요. 새로고침해 주세요.',409);
    const offset=Number(new URL(request.url).searchParams.get('offset')||0);
    if(!Number.isSafeInteger(offset)||offset<0||offset>30000)throw issue('조회 범위를 확인해 주세요.');
    if(request.method==='GET')return json(await inbox(env,owner,offset));
    if(request.method!=='POST')throw issue('지원하지 않는 요청이에요.',405);
    const target=request.headers.get('x-dayline-notice-read');
    if(target!=='all'&&!uuid.test(target||''))throw issue('읽을 알림을 확인해 주세요.');
    await sql(env,`UPDATE official_notice_recipients SET read_at=? WHERE owner=? AND read_at IS NULL
      AND (?='all' OR notice=?) AND notice IN (SELECT id FROM official_notices WHERE status='sent')`,
      now.toISOString(),owner,target,target).run();
    return json(await inbox(env,owner,offset));
  }catch(error){
    if(!error.status)console.warn('DAYLINE official inbox request failed');
    return json({error:error.status?error.message:'알림을 불러오지 못했어요. 다시 시도해 주세요.'},error.status||503);
  }
}
