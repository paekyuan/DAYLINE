import {today} from './domain.js';
import {externalDataPolicy,limitedChatPolicy,mayUseCustomer} from './ai-data-policy.js';

export const mapsConfigured=env=>Boolean(env.KAKAO_REST_API_KEY?.trim()&&env.KAKAO_MAP_JS_KEY?.trim());
export const mapsAllowed=(env,owner)=>mapsConfigured(env)&&(env.DAYLINE_MAPS_PUBLIC==='true'||owner===env.DAYLINE_CONSOLE_OWNER_ID);
export const mapTool={type:'function',function:{name:'kakao_map',description:'Show a real map, locate places or addresses, search nearby places, show visit locations from DAYLINE, or prepare an editable visit draft. Use only when the user asks for geography or a visit with a selected place, not for general calendar queries.',
  parameters:{type:'object',properties:{
    operation:{type:'string',enum:['place','address','nearby','reverse','route','schedule','customer','visit','visitInfo','visitMap','visitNearby','visitRoute']},
    query:{type:'string',description:'Place or public address explicitly written by the user, or nearby facility category. Do not invent or copy personal addresses.'},
    anchor:{type:'string',description:'Named public reference place for a nearby search. Omit it to use the previous map or ask for current location.'},
    origin:{type:'string'},destination:{type:'string'},mode:{type:'string',enum:['car','transit','walk','bicycle']},
    date:{type:'string',description:'ISO date when looking up a schedule or preparing a visit'},
    week:{type:'boolean',description:'True only for a week-long lookup; date is any day in that week'},
    visitStatus:{type:'string',enum:['scheduled','done','cancelled','all']},
    start:{type:'string',description:'24h HH:MM only when user stated it'},end:{type:'string',description:'24h HH:MM only when user stated it'},
    limit:{type:'integer'},customer:{type:'integer',description:'Number of the customer from the current DAYLINE references'},
    index:{type:'integer',description:'1-based place number chosen from the previous map'}
  },required:['operation'],additionalProperties:false}}};

export const mapInstruction='지도, 장소나 주소 검색, 주변 시설, 이동 경로 및 방문 장소 확정은 kakao_map을 사용해. 일반 일정 조회만 요청하면 지도 도구를 쓰지 마. 출발지·도착지·상호·장소·시간은 지어내지 마. 근처라는 말에 기준이 없다면 anchor를 생략해. 주소와 장소는 사용자가 직접 말한 공개 장소 표현만 쓰고 내부 고객 정보나 기록을 검색어로 복사하지 마. 직전 지도는 index로 다시 참조할 수 있어. 일정 등록은 초안만 준비하고 저장했다고 말하지 마. 방문 관리의 등록된 기록을 정리하거나 남은 방문, 완료한 방문, 상담 결과, 방문 순서를 분석할 때는 visitInfo를 사용해. 방문 장소 지도는 visitMap, 방문 장소 주변 시설은 visitNearby, 실제 이동 거리·시간 조회는 visitRoute야. visitRoute는 지정일의 방문 순서 경로를 조회해. 날짜와 상태는 질문에서 확인하고 이번 주 요청만 week를 써.';
const limits={sdk:300000,place:100000,address:100000,reverse:100000,car:10000,transit:1000,walk:1000,bicycle:1000};
const local='https://dapi.kakao.com';
const problem=(message,status=422)=>Object.assign(new Error(message),{map:true,status});
const clip=(value,max)=>typeof value==='string'?value.trim().slice(0,max):'';
const dateOnly=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value))&&new Date(value).toISOString().startsWith(value)?value:null;
const clock=value=>typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value)?value:null;
export function coordinate(x,y){
  if(x===null||y===null||typeof x==='boolean'||typeof y==='boolean'||x===''||y==='')return null;
  x=Number(x);y=Number(y);
  return Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x)<=180&&Math.abs(y)<=90?{x,y}:null;
}
const pointString=p=>p.x+','+p.y;
const safeLink=text=>{
  try{
    const url=new URL(text);
    if(['http:','https:'].includes(url.protocol)&&url.hostname==='place.map.kakao.com'&&/^\/\d+$/.test(url.pathname))return 'https://place.map.kakao.com'+url.pathname;
  }catch{}
  return null;
};

export async function mapStorage(db){
  await db.prepare(`CREATE TABLE IF NOT EXISTS martin_map_calls (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, started INTEGER NOT NULL,
    http_status INTEGER, outcome TEXT NOT NULL, elapsed_ms INTEGER
  )`).run();
  await db.prepare('CREATE INDEX IF NOT EXISTS martin_map_day ON martin_map_calls(day,kind)').run();
}
async function reserve(env,owner,kind){
  const id=crypto.randomUUID(),start=Date.now(),day=today(start);
  const result=await env.DB.prepare(`INSERT INTO martin_map_calls(id,owner,day,kind,started,outcome)
    SELECT ?,?,?,?,?,'pending' WHERE
    (SELECT count(*) FROM martin_map_calls WHERE day=? AND kind=?) < ?
    AND (SELECT count(*) FROM martin_map_calls WHERE substr(day,1,7)=?) < 3000000 RETURNING id`)
    .bind(id,owner,day,kind,start,day,kind,limits[kind],day.slice(0,7)).first();
  if(!result)throw problem('오늘의 무료 지도 사용량을 소진했어요. 카카오맵에서 직접 이어갈 수 있어요.',429);
  return {id,start};
}
async function finish(env,reservation,status,outcome){
  await env.DB.prepare('UPDATE martin_map_calls SET http_status=?,outcome=?,elapsed_ms=? WHERE id=?')
    .bind(status,outcome,Date.now()-reservation.start,reservation.id).run();
}
export async function mapSdkKey(env,owner){
  if(!mapsAllowed(env,owner))throw problem('이 계정에서 지도가 활성화되지 않았어요.',403);
  await mapStorage(env.DB);
  const reservation=await reserve(env,owner,'sdk');
  await finish(env,reservation,null,'key_issued');
  return env.KAKAO_MAP_JS_KEY.trim();
}
async function kakao(ctx,kind,path,params,base=local){
  const {env,owner,fetchImpl}=ctx;
  const reservation=await reserve(env,owner,kind);
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6500);
  let status=null,outcome='network';
  try{
    const response=await fetchImpl(base+path+'?'+new URLSearchParams(params),{
      headers:{Authorization:'KakaoAK '+env.KAKAO_REST_API_KEY.trim()},redirect:'manual',signal:controller.signal
    });
    status=response.status;
    const data=await response.json();
    if(!response.ok){
      const message=[data.message,data.msg,data.errorType].filter(x=>typeof x==='string').join(' ');
      const code=Number.isInteger(data.code)?data.code:null;
      const reason=message.includes('OPEN_MAP_AND_LOCAL')?'local_disabled':
        /(?:allowed|registered|restrict|whitelist|unauthori[sz]ed).*ip|ip.*(?:allowed|registered|restrict|whitelist|unauthori[sz]ed)/i.test(message)?'ip_restricted':
        /(?:invalid|unknown|unsupported).*app.?key|app.?key.*invalid/i.test(message)?'app_key':
        /permission|not allowed|disabled/i.test(message)?'permission':'provider_denied';
      outcome='http_error:'+reason+(code===null?'':':'+code);
      if(status===401||status===403){
        const detail={local_disabled:'이 REST 키가 속한 앱의 카카오맵·로컬 API 권한을 카카오에서 비활성 상태로 반환했어요.',
          ip_restricted:'카카오 REST API의 호출 허용 IP 설정에 의해 거부됐어요.',
          app_key:'카카오가 등록된 REST API 키를 유효한 앱 키로 인식하지 못했어요.'}[reason];
        if(detail)throw problem(detail,503);
      }
      if(status===429||data.code===-10)throw problem('카카오 지도 무료 사용량 한도에 도달했어요.',429);
      if(status===401||status===403)throw problem('카카오 지도 인증 또는 앱 권한을 확인해 주세요.',503);
      throw problem('카카오 지도에서 요청을 처리하지 못했어요.',502);
    }
    outcome='success';
    return data;
  }catch(error){
    if(error.map)throw error;
    if(controller.signal.aborted)outcome='timeout';
    throw problem(outcome==='timeout'?'지도 응답이 늦어졌어요. 다시 시도해 주세요.':'카카오 지도에 연결하지 못했어요.',502);
  }finally{
    clearTimeout(timer);
    await finish(env,reservation,status,outcome);
  }
}
function places(data,kind){
  return (Array.isArray(data.documents)?data.documents:[]).flatMap(row=>{
    if(kind==='reverse')return [];
    const point=coordinate(row.x,row.y);
    const title=clip(row.place_name||row.road_address?.address_name||row.address_name,180);
    if(!point||!title)return [];
    const numericDistance=typeof row.distance==='string'&&/^\d+$/.test(row.distance)?Number(row.distance):null;
    return [{...point,title,address:clip(row.road_address_name||row.road_address?.address_name||row.address_name,240),
      category:clip(row.category_name,160),distance:numericDistance,url:safeLink(row.place_url),providerId:clip(row.id,30)}];
  });
}
async function locate(ctx,query,kind='place',size=5,center){
  const params={query,size};
  if(center)Object.assign(params,{x:center.x,y:center.y,radius:4000,sort:'distance'});
  const path=kind==='address'?'/v2/local/search/address.json':'/v2/local/search/keyword.json';
  return places(await kakao(ctx,kind,path,params),kind);
}
function publicTerm(value,ctx){
  const term=clip(value,160).normalize('NFKC');
  if(!term||/[\r\n]|\[비공개\]|고객님|고객\s*주소|내\s*주소/.test(term)||limitedChatPolicy(ctx.state)(term)!==term)return '';
  const words=text=>text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)??[];
  const all=words(ctx.current);
  const vocab=new Set(all.flatMap(word=>[word,word.replace(/(?:에서|까지|으로|에게|부터|으로|은|는|이|가|을|를|의|에)$/u,'')]));
  return words(term).every(word=>vocab.has(word))?term:'';
}
function addressIn(text){
  const places=[...String(text??'').matchAll(/(?:^|\n)\s*(?:방문\s*주소|사업장\s*주소|주소|장소|방문\s*장소|상호)\s*[:：]\s*([^\n]{2,150})/gu)];
  return places.at(-1)?.[1]?.trim()??'';
}
function dayQuery(value,now){
  return dateOnly(value)||today(now);
}
function ambiguity(found,query){
  const normalize=text=>text.replace(/\s+/g,'').toLowerCase();
  if(found.length<=1)return found[0];
  const exact=found.filter(place=>normalize(place.title)===normalize(query));
  if(exact.length===1)return exact[0];
  const parts=query.split(/\s+/u);
  if(parts.length>1){
    const name=parts.pop();
    const qualified=found.filter(place=>normalize(place.title)===normalize(name)&&parts.every(part=>normalize(place.address).includes(normalize(part))));
    if(qualified.length===1)return qualified[0];
  }
  return null;
}
const displayRouteMode={car:'자동차',transit:'대중교통',walk:'도보',bicycle:'자전거'};
function downsample(path){
  const step=Math.max(1,Math.ceil(path.length/1300));
  return path.filter((_,index)=>index%step===0||index===path.length-1);
}
function routeDetails(data,mode){
  if(mode==='car'){
    const route=data.routes?.find(r=>r.result_code===0);
    if(!route?.summary)return null;
    const path=(route.sections??[]).flatMap(s=>(s.roads??[]).flatMap(road=>{
      const out=[];
      if(!Array.isArray(road.vertexes))return out;
      for(let i=0;i<road.vertexes.length-1;i+=2){const point=coordinate(road.vertexes[i],road.vertexes[i+1]);if(point)out.push(point);}
      return out;
    }));
    return {distance:route.summary.distance,seconds:route.summary.duration,path:downsample(path)};
  }
  const route=mode==='transit'?data.routes?.[0]:data.route;
  if(!route)return null;
  if(mode==='transit'){
    const path=(route.steps??[]).flatMap(step=>(step.path?.points??[]).flatMap(pair=>coordinate(...pair)??[]));
    return {distance:route.properties?.totalDistance,seconds:route.properties?.totalTime,path:downsample(path)};
  }
  const legs=route.legs??[];
  const summary=route.summary??route.properties??{};
  const seconds=summary.totalTime??summary.time??summary.duration??(legs.length?legs.reduce((n,leg)=>n+Number(leg.properties?.time??0),0):null);
  const distance=summary.totalDistance??summary.distance??(legs.length?legs.reduce((n,leg)=>n+Number(leg.properties?.distance??0),0):null);
  const path=legs.flatMap(leg=>(leg.steps??[]).flatMap(step=>(step.path?.points??[]).flatMap(pair=>coordinate(...pair)??[])));
  return {distance,seconds,path:downsample(path)};
}
async function route(ctx,origin,destination,mode){
  const car=mode==='car';
  const path=car?'/v1/directions':'/v2/routing/'+(mode==='transit'?'publictraffic':mode);
  const params=car?{origin:pointString(origin),destination:pointString(destination),summary:'false'}:
    {start_x:origin.x,start_y:origin.y,end_x:destination.x,end_y:destination.y};
  try{
    const details=routeDetails(await kakao(ctx,mode,path,params,car?'https://apis-navi.kakaomobility.com':local),mode);
    if(!details||!Number.isFinite(details.distance)||!Number.isFinite(details.seconds)||details.distance<=0||details.seconds<=0)return null;
    return {...details,mode:displayRouteMode[mode]};
  }catch(error){
    if(!error.map)throw error;
    return null;
  }
}
function namedEndpoints(text){
  return /(?<from>[^.!?\n]{2,80}?)에서\s+(?<to>[^.!?\n]{2,80}?)까지/u.exec(text)?.groups;
}
function requestedMode(text){
  if(/대중교통|지하철|버스/u.test(text))return 'transit';
  if(/도보|걸어서/u.test(text))return 'walk';
  if(/자전거/u.test(text))return 'bicycle';
  if(/자동차|승용차|운전/u.test(text))return 'car';
  return null;
}
export function explicitMapRoute(text){
  if(!/(길\s*찾기|경로|소요 시간|얼마나 걸)/u.test(text))return null;
  const endpoints=namedEndpoints(text);
  if(!endpoints)return null;
  const mode=requestedMode(text)??'car';
  return {operation:'route',origin:endpoints.from,destination:endpoints.to,mode};
}
export function readMapCall(call){
  if(call?.function?.name!==mapTool.function.name)return null;
  try{const args=JSON.parse(call.function.arguments);return args&&typeof args==='object'?args:null;}catch{return null;}
}

function registeredVisits(state,date,{week=false,status='all'}={}){
  const start=new Date(date+'T00:00:00Z');
  if(week)start.setUTCDate(start.getUTCDate()-((start.getUTCDay()+6)%7));
  const from=start.toISOString().slice(0,10);
  start.setUTCDate(start.getUTCDate()+(week?7:1));
  const until=start.toISOString().slice(0,10);
  return state.events.filter(row=>{
    const day=today(row.start_at);
    return row.visit&&day>=from&&day<until&&(status==='all'||row.status===status);
  }).sort((a,b)=>a.start_at.localeCompare(b.start_at));
}
const visitPoint=row=>{
  const point=coordinate(row.visit.x,row.visit.y);
  return point&&{...point,title:row.visit.title||row.title,address:row.visit.address,event:row.id,status:row.status};
};
async function visitToolResult(ctx,args,recipe,query){
  const date=dayQuery(args.date,ctx.now);
  const week=args.week===true&&args.operation==='visitInfo';
  const status=['scheduled','done','cancelled','all'].includes(args.visitStatus)?args.visitStatus:
    args.operation==='visitInfo'?'all':'scheduled';
  const records=registeredVisits(ctx.state,date,{week,status:args.operation==='visitRoute'?'all':status})
    .filter(row=>!row.customer_id||mayUseCustomer(ctx.state.customers.find(c=>c.id===row.customer_id)));
  const effectiveRecipe={...recipe,date,visitStatus:status,...(week?{week}:{})};
  const active=records.filter(row=>row.status!=='cancelled');
  const places=(args.operation==='visitRoute'?active:records).map(visitPoint).filter(Boolean);
  if(args.operation==='visitInfo'){
    const policy=externalDataPolicy(ctx.env,ctx.owner,'chat',ctx.now,ctx.state.settings);
    const facts=await Promise.all(records.slice(0,40).map(async row=>{
      const customer=ctx.state.customers.find(c=>c.id===row.customer_id);
      const schedule=customer?await policy.reviewedText(customer,'schedule',JSON.stringify(row.visit)):undefined;
      const consultation=ctx.state.consultations?.find(record=>record.event_id===row.id);
      const result=consultation&&customer?await policy.reviewedText(customer,'consultation',consultation.summary):undefined;
      return {start:row.start_at,end:row.end_at,status:row.status,location:Boolean(visitPoint(row)),
        ...(schedule?{details:JSON.parse(schedule)}:{}),...(result?{consultation:result}:{})};
    }));
    return {places:[],visitFacts:{date,week,status,count:records.length,visits:facts},
      notice:records.length?'등록된 방문 기록을 확인했어요.':'해당 기간에 조건과 일치하는 방문 일정이 없어요.'};
  }
  if(args.operation==='visitMap'){
    return {places,missing:records.length-places.length,recipe:effectiveRecipe,
      notice:places.length?'등록된 방문 위치를 지도에 표시했어요.':'지도에 표시할 위치가 등록된 방문을 찾지 못했어요.'};
  }
  if(args.operation==='visitNearby'&&(!query||!places.length)){
    return {places:[],notice:query?'좌표가 등록된 방문 장소가 없어요.':'주변에서 찾을 시설을 알려주세요.'};
  }
  if(args.operation==='visitNearby'&&places.length>1&&!args.index){
    return {places,recipe:{...effectiveRecipe,operation:'visitMap'},notice:'방문 장소가 여러 곳이에요. 기준 장소의 번호를 알려주세요.'};
  }
  const center=places[Number(args.index??1)-1];
  if(args.operation==='visitNearby'&&!center)return {places:[],notice:'지도에 표시된 방문 장소 번호를 다시 확인해 주세요.'};
  if(args.operation==='visitRoute'&&places.length<2){
    return {places,recipe:{...effectiveRecipe,operation:'visitMap'},notice:'경로를 확인하려면 위치가 등록된 방문 장소가 두 곳 이상 필요해요.'};
  }
  const selectedRecipe={...effectiveRecipe,...(args.operation==='visitNearby'?{index:args.index??1}:{})};
  if(!ctx.confirmedLocation){
    return {places:[],needsRecords:true,recipe:selectedRecipe,notice:'등록된 방문 위치를 카카오맵에 보내 조회할까요?'};
  }
  if(args.operation==='visitNearby'){
    return {places:await locate(ctx,query,'place',recipe.limit,center),recipe:selectedRecipe,distanceBasis:true};
  }
  const {segments,totals}=await visitRouteDetails(ctx,active);
  return {places:active.map(visitPoint).filter(Boolean),paths:segments.flatMap(s=>s.path?.length?[s.path]:[]),
    ...(totals?{route:{...totals,mode:'자동차'}}:{}),recipe:selectedRecipe,
    notice:totals?'등록된 방문 순서의 자동차 경로를 조회했어요.':'모든 구간의 경로를 확인하지 못했어요. 각 장소의 길찾기를 사용할 수 있어요.'};
}

export async function runMap(ctx,args,{refresh=false,prior=null}={}){
  if(!mapsAllowed(ctx.env,ctx.owner))throw problem('지도 연결 설정을 확인해 주세요.',503);
  await mapStorage(ctx.env.DB);
  const op=args.operation;
  const allowed=term=>refresh?clip(term,160):publicTerm(term,ctx);
  const query=allowed(args.query);
  const anchor=allowed(args.anchor);
  const max=Math.min(10,Math.max(1,Math.trunc(Number(args.limit)||5)));
  const recipe={operation:op,...(query?{query}:{}),...(anchor?{anchor}:{}),limit:max};
  const found=places=>({places,recipe});
  if(['visitInfo','visitMap','visitNearby','visitRoute'].includes(op))return visitToolResult(ctx,args,recipe,query);
  if(op==='schedule'||op==='customer'||op==='nearby'&&(args.customer||args.customerId)){
    const date=dayQuery(args.date,ctx.now),customer=ctx.state.customers.find(c=>c.id===(refresh?args.customerId:ctx.customerIds?.[Number(args.customer)-1]));
    const candidates=op!=='schedule'?(customer?[{query:addressIn(customer.notes),title:customer.name}]:[]):
      ctx.state.events.filter(row=>row.status==='scheduled'&&today(row.start_at)===date).slice(0,8).map(row=>({
        query:addressIn(row.notes)||addressIn(row.source_text)||(/방문$/.test(row.title)?row.title.replace(/\s*방문$/,''):''),title:row.title,event:row.id
      }));
    const result=[],missing=[];
    for(const record of candidates){
      if(!record.query){missing.push(record.title);continue;}
      if(!ctx.confirmedLocation){
        return {places:[],needsRecords:true,recipe:{...recipe,date,...(customer?{customerId:customer.id}:{})},
          notice:'일정에 있는 주소나 장소명을 카카오맵에 보내 위치를 확인할까요?'};
      }
      const checked=localBusinessTerm(record.query,ctx.state);
      if(!checked){missing.push(record.title);continue;}
      const address=/\d/.test(checked)?await locate(ctx,checked,'address',3):[];
      const match=ambiguity(address.length?address:await locate(ctx,checked,'place',4),checked);
      if(match&&op==='nearby'&&query){
        result.push(...await locate(ctx,query,'place',max,match));
      }else if(match)result.push({...match,event:record.event,eventTitle:record.title});
      else missing.push(record.title);
    }
    return {places:result,missing:missing.length,distanceBasis:op==='nearby',recipe:{...recipe,date,...(customer?{customerId:customer.id}:{})},
      ...(!result.length?{notice:candidates.length?'확정할 주소나 장소가 없어요. 일정에 주소: 또는 장소:를 적거나 검색할 장소를 알려주세요.':'연결된 고객이나 해당 날짜의 방문 일정을 찾지 못했어요.'}:{})};
  }
  if(op==='visit'){
    const pick=prior?.places?.[Number(args.index??1)-1];
    let result=pick?[pick]:query?await locate(ctx,query,'place',5):[];
    return {places:result,recipe:query?{...recipe,operation:'place'}:prior?.recipe,
      visit:{date:dateOnly(args.date),start:clock(args.start),end:clock(args.end)},
      notice:result.length?'장소를 선택해 일정 초안을 열고 내용을 확인해 주세요.':'먼저 등록할 장소명을 알려주세요.'};
  }
  if(op==='nearby'||op==='reverse'){
    const seed=anchor?await locate(ctx,anchor,'place',5):[];
    const selected=anchor?ambiguity(seed,anchor):prior?.places?.[Number(args.index??1)-1];
    if(anchor&&!selected&&seed.length)return {places:seed,recipe:{operation:'place',query:anchor,limit:max},notice:'같은 이름의 기준 장소가 여러 곳이에요. 지도에서 확인한 뒤 장소 번호를 알려주세요.'};
    const center=selected??ctx.location;
    if(!center)return {places:[],needsLocation:true,recipe:{...recipe,index:args.index},notice:'검색 기준이 필요해요. 현재 위치를 사용하거나 기준 장소를 알려주세요.'};
    if(op==='reverse'){
      const data=await kakao(ctx,'reverse','/v2/local/geo/coord2address.json',center);
      const address=clip(data.documents?.[0]?.road_address?.address_name||data.documents?.[0]?.address?.address_name,240);
      return {places:address?[{x:center.x,y:center.y,title:'확인한 위치',address}]:[],notice:address?null:'해당 좌표의 주소를 확인하지 못했어요.'};
    }
    if(!query)return {places:[],notice:'주변에서 찾을 장소나 시설 종류를 알려주세요.'};
    const map=found(await locate(ctx,query,'place',max,{x:center.x,y:center.y}));
    if(!anchor&&!ctx.location&&prior?.recipe?.query)map.recipe.anchor=prior.recipe.query;
    if(ctx.location)delete map.recipe;
    map.distanceBasis=true;
    return map;
  }
  if(op==='route'){
    const mode=(!refresh?requestedMode(ctx.current):null)??(Object.hasOwn(displayRouteMode,args.mode)?args.mode:'car');
    const explicit=!refresh&&namedEndpoints(ctx.current);
    const originTerm=allowed(explicit?explicit.from:args.origin),destinationTerm=allowed(explicit?explicit.to:args.destination);
    const previousRequested=!refresh&&!explicit&&!args.destination&&/(?:그 장소|그곳|거기|아까 (?:장소|찾은)|이전 장소|\d+번)/u.test(ctx.current);
    if(explicit&&(!originTerm||!destinationTerm))return {places:[],notice:'출발지와 도착지를 각각 공개 장소명으로 다시 알려주세요.'};
    const from=originTerm?await locate(ctx,originTerm,'place',5):[];
    const to=destinationTerm?await locate(ctx,destinationTerm,'place',5):[];
    const origin=originTerm?ambiguity(from,originTerm):ctx.location;
    const destination=destinationTerm?ambiguity(to,destinationTerm):previousRequested?prior?.places?.[Number(args.index??1)-1]:null;
    if((originTerm&&!origin)||(destinationTerm&&!destination))return {places:!origin?from:to,notice:'출발지나 도착지를 한 곳으로 확인하지 못했어요. 지역명과 장소를 함께 알려주세요.'};
    if(!origin||!destination)return {places:[],needsLocation:!origin&&Boolean(destination),recipe:{...recipe,destination:destinationTerm,mode},
      notice:'출발지와 도착지를 알려주세요.'};
    const details=await route(ctx,origin,destination,mode);
    return {places:[{...origin,title:origin.title||'현재 위치'},destination],route:details,routeMode:mode,
      ...(!ctx.location&&originTerm&&destinationTerm?{recipe:{operation:'route',origin:originTerm,destination:destinationTerm,mode}}:{}),
      ...(!details?{notice:displayRouteMode[mode]+' 경로를 앱 안에서 확인하지 못했어요. 아래 길찾기에서 카카오맵으로 연결할 수 있어요.'}:{})};
  }
  if(!['address','place'].includes(op)||!query)return {places:[],notice:'지도에서 찾을 장소명이나 주소를 알려주세요.'};
  let result=await locate(ctx,query,op,max);
  if(!result.length&&op==='place'&&/\d/.test(query))result=await locate(ctx,query,'address',max);
  return {...found(result),...(!result.length?{notice:'일치하는 장소를 찾지 못했어요. 지역명이나 도로명 주소도 함께 입력해 주세요.'}:{})};
}
function localBusinessTerm(term,state){
  const value=clip(term,160).normalize('NFKC');
  if(!value||/[\r\n]|@|https?:|\b\d{6}[\s-]*\d{7}\b|\b01[016789][- ]?\d{3,4}[- ]?\d{4}\b/.test(value))return '';
  return state.customers.some(c=>c.name&&value.includes(c.name))?'':value;
}

// Visit management uses the same Kakao quota and validated response paths as MARTIN MAPS.
export async function visitMapAction(ctx,body){
  if(!mapsAllowed(ctx.env,ctx.owner))throw problem('지도 연결 설정을 확인해 주세요.',503);
  await mapStorage(ctx.env.DB);
  if(body.op==='search'){
    const query=localBusinessTerm(body.query,ctx.state);
    if(!query)throw problem('카카오맵에 보낼 장소명이나 주소만 입력해 주세요.');
    const isAddress=/\d/u.test(query);
    const first=await locate(ctx,query,isAddress?'address':'place',6);
    const places=first.length?first:await locate(ctx,query,isAddress?'place':'address',6);
    return {places};
  }
  if(body.op!=='route')throw problem('지원하지 않는 지도 요청이에요.');
  if(body.confirmed!==true||!dateOnly(body.date))throw problem('날짜와 카카오맵 전송을 확인해 주세요.');
  return visitRouteDetails(ctx,registeredVisits(ctx.state,body.date).filter(row=>row.status!=='cancelled'));
}

async function visitRouteDetails(ctx,visits){
  if(visits.length>12)throw problem('한 번에 최대 12개 방문의 동선을 조회할 수 있어요.');
  const segments=[];
  for(let i=1;i<visits.length;i++){
    const previous=visits[i-1],next=visits[i];
    const from=coordinate(previous.visit.x,previous.visit.y),to=coordinate(next.visit.x,next.visit.y);
    const details=from&&to?await route(ctx,from,to,'car'):null;
    segments.push({from:previous.id,to:next.id,...(details??{})});
  }
  const complete=segments.length>0&&segments.every(s=>Number.isFinite(s.distance)&&Number.isFinite(s.seconds));
  return {segments,totals:complete?{
    distance:segments.reduce((sum,s)=>sum+s.distance,0),
    seconds:segments.reduce((sum,s)=>sum+s.seconds,0)
  }:null};
}
