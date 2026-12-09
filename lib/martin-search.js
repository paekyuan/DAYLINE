import {limitedChatPolicy} from './ai-data-policy.js';

const host='https://api.keenable.ai';
const allowance=100000;
export const webSearchTool={type:'function',function:{
  name:'search_public_web',
  description:'Search the public web for current external information or at the explicit request of the user. Never search for a private person or internal record.',
  parameters:{type:'object',properties:{query:{type:'string',description:'Short query using only words directly present in the latest user question, without private details.'}},required:['query'],additionalProperties:false}
}};
export const searchInstruction='웹 검색은 최신 공개 외부 정보나 명시적 검색 요청에 사용해. 인사, 개념 설명, 글쓰기, 계산, 내부 데이터만 필요한 질문은 그대로 답해. 내부 자료와 최신 공개 정보가 둘 다 필요하면 공개 주제만 검색해. 검색어는 최신 사용자 질문에 실제로 있는 단어만 사용하고 고객·상담·연락처·개인 정보나 내부 기록을 포함하지 마. 검색 도구를 쓰지 않았다면 웹에서 확인했다고 말하지 마.';
export const searchConfigured=env=>Boolean(env.KEENABLE_API_KEY?.trim());
export const searchAllowed=(env,owner)=>searchConfigured(env)&&(env.DAYLINE_SEARCH_PUBLIC==='true'||owner===env.DAYLINE_CONSOLE_OWNER_ID);
const words=text=>text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)??[];
export function publicSearchQuery(query,question,state){
  if(typeof query!=='string'||query.length>200)return null;
  const clean=limitedChatPolicy(state);
  const privateTopic=/고객|상담\s*(?:기록|내역)|연락처|주민등록|비공개|전화번호|업무\s*(?:목록|현황)|내\s*일정/;
  const original=words(question);
  const vocabulary=new Set(original.flatMap(word=>[word,word.replace(/(?:에서|에게|으로|은|는|이|가|을|를|의|에)$/u,'')]));
  if(vocabulary.has('대한민국'))vocabulary.add('한국');
  if(vocabulary.has('한국'))vocabulary.add('대한민국');
  const requested=words(query);
  const approved=requested.filter(word=>vocabulary.has(word));
  const value=approved.join(' ');
  if(!value||privateTopic.test(value)||clean(value)!==value)return null;
  if(approved.length===requested.length||approved.length>=2&&approved.length*2>=requested.length)return value;
  return null;
}

export async function searchStorage(db){
  await db.prepare(`CREATE TABLE IF NOT EXISTS martin_search_calls (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, month TEXT NOT NULL, started INTEGER NOT NULL,
    http_status INTEGER, elapsed_ms INTEGER, outcome TEXT NOT NULL, paid INTEGER
  )`).run();
  await db.prepare('CREATE INDEX IF NOT EXISTS martin_search_month ON martin_search_calls(month,started)').run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS martin_search_progress (
    owner TEXT NOT NULL, session TEXT NOT NULL, turn TEXT NOT NULL, stage TEXT NOT NULL,
    PRIMARY KEY(owner,session,turn)
  )`).run();
}
export function searchProgress(db,owner,session,turn,stage){
  const key=[owner,session,turn];
  return stage===undefined?db.prepare('SELECT stage FROM martin_search_progress WHERE owner=? AND session=? AND turn=?').bind(...key).first():
    stage===null?db.prepare('DELETE FROM martin_search_progress WHERE owner=? AND session=? AND turn=?').bind(...key).run():
    db.prepare(`INSERT INTO martin_search_progress VALUES (?,?,?,?)
      ON CONFLICT(owner,session,turn) DO UPDATE SET stage=excluded.stage`).bind(...key,stage).run();
}

export function sourceResults(results,limit){
  const sources=[],seen=new Set();
  for(const row of results){
    if(sources.length>=limit)break;
    if(typeof row?.url!=='string'||row.url.length>2048)continue;
    let url;
    try{url=new URL(row.url);}catch{continue;}
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||!url.hostname.includes('.')||
      url.hostname.endsWith('.local')||url.hostname.endsWith('.localhost')||
      /^(?:\d+\.){3}\d+$/.test(url.hostname)||seen.has(url.href))continue;
    seen.add(url.href);
    sources.push({id:sources.length+1,url:url.href,site:url.hostname,title:String(row.title||url.hostname).slice(0,240),
      publishedAt:typeof row.published_at==='string'&&!Number.isNaN(Date.parse(row.published_at))?new Date(row.published_at).toISOString():null,
      snippet:typeof row.snippet==='string'?row.snippet.slice(0,700):''});
  }
  return sources;
}

const searchError=(message,status)=>Object.assign(new Error(message),{search:true,status});
export async function runWebSearch({env,owner,query,fetchImpl=fetch,limit=5}){
  if(!searchConfigured(env))throw searchError('웹 검색 키가 등록되지 않았어요.',503);
  const started=Date.now(),month=new Date(started).toISOString().slice(0,7),id=crypto.randomUUID(),db=env.DB;
  const reserved=await db.prepare(`INSERT INTO martin_search_calls(id,owner,month,started,outcome)
    SELECT ?,?,?,?,'pending' WHERE
      (SELECT count(*) FROM martin_search_calls WHERE month=?) < ?
      AND (SELECT count(*) FROM martin_search_calls WHERE month=? AND started>?) < 10
      AND NOT EXISTS (SELECT 1 FROM martin_search_calls WHERE month=? AND (http_status=402 OR paid=1)) RETURNING id`
  ).bind(id,owner,month,started,month,allowance,month,started-1000,month).first();
  if(!reserved)throw searchError('웹 검색 무료 한도 또는 동시 요청 한도에 도달했어요. 일반 대화는 계속 사용할 수 있어요.',429);
  let status=null,paid=null,outcome='network';
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),8000);
  try{
    const response=await fetchImpl(host+'/v1/search',{method:'POST',redirect:'manual',signal:controller.signal,
      headers:{'Content-Type':'application/json','X-API-Key':env.KEENABLE_API_KEY.trim()},
      body:JSON.stringify({query,max_results:limit,snippet_max_length:700,disable_cards:true})});
    status=response.status;
    if(!response.ok){
      outcome='http_error';
      const message=status===402?'이번 달 무료 웹 검색 한도를 소진했어요.':status===429?'웹 검색 요청이 몰렸어요. 잠시 뒤 다시 시도해 주세요.':
        [401,403].includes(status)?'웹 검색 키 인증에 실패했어요.':'웹 검색 서비스에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
      throw searchError(message,status===429?429:503);
    }
    outcome='invalid_response';
    const data=await response.json();
    if(typeof data.usage?.paid==='boolean')paid=Number(data.usage.paid);
    if(paid===1)throw searchError('무료 사용 범위를 벗어난 응답이 감지되어 웹 검색을 중단했어요.',503);
    if(!Array.isArray(data.results)||paid!==0)throw searchError('웹 검색 응답 또는 무료 사용량을 확인하지 못했어요.',502);
    const sources=sourceResults(data.results,limit);
    outcome=sources.length?'success':'empty';
    if(!sources.length)throw searchError('관련 웹 검색 결과를 찾지 못했어요. 검색어를 바꿔 다시 시도해 주세요.',422);
    return {sources,at:new Date().toISOString(),httpStatus:status,elapsedMs:Date.now()-started};
  }catch(err){
    if(err.search)throw err;
    if(controller.signal.aborted)outcome='timeout';
    console.warn('MARTIN SEARCH transport failure',JSON.stringify({outcome,status,name:err.name,
      diagnostic:String(err.message).replaceAll(env.KEENABLE_API_KEY.trim(),'[redacted]').replace(/https?:\/\/[^\s]+/g,'[url]').slice(0,160)}));
    throw searchError(outcome==='timeout'?'웹 검색 응답이 늦어졌어요. 다시 시도해 주세요.':'웹 검색 응답을 확인하지 못했어요. 다시 시도해 주세요.',502);
  }finally{
    clearTimeout(timeout);
    await db.prepare('UPDATE martin_search_calls SET http_status=?,elapsed_ms=?,outcome=?,paid=? WHERE id=?')
      .bind(status,Date.now()-started,outcome,paid,id).run();
  }
}

export function modelSearchQuery(result){
  if(typeof result==='string')return /^WEB_SEARCH:\s*([^\r\n]+)$/u.exec(result.trim())?.[1]??null;
  if(result?.calls?.length!==1||result.calls[0].function?.name!==webSearchTool.function.name)return null;
  try{return JSON.parse(result.calls[0].function.arguments).query;}catch{return null;}
}

export function webCitations(answer,sources){
  const ids=new Set();
  const text=answer.replace(/\[(?:W)?(\d+)\]/giu,(_,raw)=>{
    const id=Number(raw);
    if(!sources.some(source=>source.id===id))return '';
    ids.add(id);
    return '['+id+']';
  });
  const selected=ids.size?sources.filter(source=>ids.has(source.id)):sources;
  return {text,sources:selected.map(({snippet,...source})=>source)};
}
