import {columns,previousColumns,legacyColumns,maxWidgetRow,colors,registry,regions,retiredWidgets} from '../ui/widget-registry-grid.js';
import {keyFor,open,seal,loadDesk} from './store.js';

export class WidgetError extends Error {
 constructor(message,status=400){super(message);this.status=status;}
}
const invalid=()=>{throw new WidgetError('위젯 설정을 확인해 주세요.');};
const integer=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
const text=(v,max)=>typeof v==='string'&&v.length<=max?v:invalid();
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v);
const record=v=>v&&typeof v==='object'&&!Array.isArray(v);
const keyed=(value,fn)=>{
 if(!record(value)||Object.keys(value).some(key=>!Object.hasOwn(columns,key)))return invalid();
 return Object.fromEntries(Object.entries(value).map(([key,v])=>[key,fn(v,key)]));
};
export function validateLayout(value){
 if(![1,2,3].includes(value?.version)||!Array.isArray(value.widgets)||value.widgets.length>(value.version===1?49:54))return invalid();
 const ids=new Set(),types=new Set();
 const legacy=value.version===1;
 const oldGrid=value.version===2;
 return {version:value.version,widgets:value.widgets.filter(w=>!retiredWidgets.includes(w?.kind)).map(w=>{
   if(!/^[a-z\d-]{1,40}$/.test(w?.id)||!Object.hasOwn(registry,w.kind)||ids.has(w.id)||legacy&&types.has(w.kind)||!colors.includes(w.color))return invalid();
   ids.add(w.id);types.add(w.kind);
   const sizes=keyed(w.sizes,size=>(legacy?Object.hasOwn(registry[w.kind].legacySizes,size):registry[w.kind].sizes.includes(size))?size:invalid());
   const positions=keyed(w.positions,(p,key)=>record(p)&&(legacy?integer(p.x,legacyColumns[key]-2)&&integer(p.y,300)&&p.x%2===0&&p.y%2===0:integer(p.x,(oldGrid?previousColumns:columns)[key]-1)&&integer(p.y,oldGrid?100:maxWidgetRow))?{x:p.x,y:p.y}:invalid());
   if(!record(w.settings)||Object.keys(w.settings).length)return invalid();
   return {id:w.id,kind:w.kind,color:w.color,sizes,positions,settings:{}};
 })};
}
const safeUrl=value=>{
 try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}
};
const rows=(v,max,convert)=>Array.isArray(v)&&v.length<=max?v.map(convert):invalid();
function widgetImage(v){
 if(!record(v)||!/^[a-f0-9-]{36}$/.test(v.id)||typeof v.src!=='string'||!/^data:image\/webp;base64,[0-9A-Za-z+/]+={0,2}$/.test(v.src)||v.src.length>150000)return invalid();
 const header=atob(v.src.slice(23,39));
 if(header.slice(0,4)!=='RIFF'||header.slice(8,12)!=='WEBP')return invalid();
 return {id:v.id,src:v.src};
}
const layoutVersions={layout:1,'layout-v2':2,'layout-v3':3};
export function widgetValue(key,value){
 if(Object.hasOwn(layoutVersions,key))return value?.version===layoutVersions[key]?validateLayout(value):invalid();
 if(!record(value))return invalid();
 switch(key){
  case 'note':return {text:text(value.text,6000)};
  case 'countdown':return {title:text(value.title,120),date:date(value.date)||value.date===''?value.date:invalid(),start:date(value.start)?value.start:''};
  case 'free-time': {
   const {start,end}=value;
   if(![start,end].every(v=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v))||end<=start)return invalid();
   return {start,end};
  }
  case 'world-clock':return {zones:rows(value.zones,8,v=>{try{return new Intl.DateTimeFormat('ko',{timeZone:text(v,80)}).resolvedOptions().timeZone;}catch{return invalid();}})};
  case 'completion':return {period:[7,30,90].includes(value.period)?value.period:invalid()};
  case 'goals':return {title:text(value.title,120),progress:integer(value.progress,100)?value.progress:invalid()};
  case 'habits':return {title:text(value.title,120),days:rows([...new Set(value.days??[])],366,v=>date(v)?v:invalid())};
  case 'performance':return {target:integer(value.target,10000000)?value.target:invalid()};
  case 'quote':return {text:text(value.text,500)};
  case 'links':return {links:rows(value.links,12,w=>{
   const url=safeUrl(text(w.url,1000));
   if(!url||!['book','action','drafts','events'].includes(w.icon))return invalid();
   return {title:text(w.title,80),url,icon:w.icon};
  })};
  case 'ai-favorites':return {prompts:rows(value.prompts,8,w=>({title:text(w.title,80),prompt:text(w.prompt,500)}))};
  case 'weather':return {region:Object.hasOwn(regions,value.region)?value.region:invalid()};
  case 'photo':{
   const photos=rows(value.photos,5,widgetImage);
   if(photos.length!==new Set(photos.map(p=>p.id)).size)return invalid();
   return {photos,active:photos.some(p=>p.id===value.active)?value.active:photos[0]?.id??null,
    fit:value.fit==='contain'?'contain':'cover',x:integer(value.x,100)?value.x:50,y:integer(value.y,100)?value.y:50};
  }
  case 'briefing':return {day:date(value.day)?value.day:invalid(),reply:text(value.reply,4500)};
  default:return invalid();
 }
}
export async function ensureWidgetStorage(db){
 await db.prepare('CREATE TABLE IF NOT EXISTS widget_resources (owner TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL, revision INTEGER NOT NULL, modified TEXT NOT NULL, PRIMARY KEY(owner,id))').run();
}
export async function widgetResource(env,owner,id,input,now){
 if(!Object.hasOwn(layoutVersions,id)&&(!Object.hasOwn(registry,id)||!registry[id].settings&&id!=='briefing'))return invalid();
 await ensureWidgetStorage(env.DB);
 const key=await keyFor(env.DAYLINE_DATA_KEY);
 if(!input){
   const row=await env.DB.prepare('SELECT payload,revision,modified FROM widget_resources WHERE owner=? AND id=?').bind(owner,id).first();
   return row?{value:await open(key,owner,{...row,kind:'widget',id}),revision:row.revision,modified:row.modified}:{value:null,revision:0};
 }
 const {revision}=input;
 if(!Number.isSafeInteger(revision)||revision<0)return invalid();
 const value=widgetValue(id,input.value);
 const payload=await seal(key,owner,'widget',id,value), modified=now.toISOString();
 const result=await env.DB.prepare(`INSERT INTO widget_resources(owner,id,payload,revision,modified)
  SELECT ?,?,?,?,? WHERE ?=0 OR EXISTS(SELECT 1 FROM widget_resources WHERE owner=? AND id=? AND revision=?)
  ON CONFLICT(owner,id) DO UPDATE SET payload=excluded.payload,revision=excluded.revision,modified=excluded.modified
  WHERE widget_resources.revision=? RETURNING revision`)
   .bind(owner,id,payload,revision+1,modified,revision,owner,id,revision,revision).first();
 if(!result)throw new WidgetError('다른 화면에서 변경했어요. 최신 상태를 불러온 뒤 다시 저장해 주세요.',409);
 return {value,revision:result.revision,modified};
}
export async function widgetMemory(env,owner){
 const desk=await loadDesk(env,owner);
 const owners=new Map(desk.state.customers.filter(c=>c.ai_processing_denied!==true).map(c=>[c.id,c.name]));
 const rows=(await env.DB.prepare('SELECT customer, payload, day FROM radar_memory WHERE owner=? AND cursor=-1 ORDER BY day DESC LIMIT 30').bind(owner).all()).results;
 const key=await keyFor(env.DAYLINE_DATA_KEY);
 const memory=[];
 for(const row of rows){
   if(!owners.has(row.customer))continue;
   const data=await open(key,owner,{id:row.customer,kind:'radar',payload:row.payload});
   for(const item of data.memory??[])if(typeof item.text==='string')memory.push({customer:row.customer,name:owners.get(row.customer),date:row.day,text:item.text});
 }
 return {memory:memory.slice(0,60)};
}
const weatherInterval=3*60*60*1000;
const weatherTimeout=6000;
const unavailableWeather=()=>new WidgetError('날씨 제공처에 연결하지 못했어요.',503);
function storedForecast(row){
 const forecast=row&&JSON.parse(row.payload);
 if(!forecast)throw unavailableWeather();
 return forecast;
}

export async function widgetWeather(env,region,now,fetchImpl){
 if(!Object.hasOwn(regions,region))return invalid();
 const contact=env.DAYLINE_WEATHER_CONTACT?.trim();
 if(!contact||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact))throw new WidgetError('날씨 서비스의 운영 설정이 필요해요.',503);

 const db=env.DB, stamp=+now, started=performance.now();
 await db.prepare('CREATE TABLE IF NOT EXISTS widget_weather (id TEXT PRIMARY KEY, payload TEXT NOT NULL, expires INTEGER NOT NULL, modified TEXT)').run();
 const read=()=>db.prepare('SELECT payload,expires FROM widget_weather WHERE id=?').bind(region).first();
 const cached=await read();
 if(cached?.expires>stamp)return storedForecast(cached);

 // Reserve the next request window before fetching, across all Worker instances.
 const claimedAt=stamp+Math.ceil(performance.now()-started);
 const reservedUntil=claimedAt+weatherInterval+weatherTimeout;
 const claim=await db.prepare(`INSERT INTO widget_weather(id,payload,expires,modified) VALUES(?,'null',?,NULL)
   ON CONFLICT(id) DO UPDATE SET expires=excluded.expires
   WHERE widget_weather.expires<=? RETURNING payload,modified`)
   .bind(region,reservedUntil,claimedAt).first();
 if(!claim)return storedForecast(await read());

 const [,lat,lon]=regions[region];
 const headers={'User-Agent':'DAYLINE/1.0 '+contact,Accept:'application/json'};
 if(claim.modified)headers['If-Modified-Since']=claim.modified;
 let response;
 try{
   response=await fetchImpl('https://api.met.no/weatherapi/locationforecast/2.0/compact?'+new URLSearchParams({lat,lon}),
     {headers,signal:AbortSignal.timeout(weatherTimeout)});
 }catch{
   return storedForecast(claim);
 }

 const retryAfter=response.headers.get('retry-after');
 const retryAt=retryAfter&&/^\d+$/.test(retryAfter)
   ?stamp+Math.ceil(performance.now()-started)+Number(retryAfter)*1000
   :Date.parse(retryAfter);
 const expires=Math.max(reservedUntil,Date.parse(response.headers.get('expires'))||0,
   Number.isSafeInteger(retryAt)?retryAt:0);
 const update=(payload,modified)=>db.prepare('UPDATE widget_weather SET payload=?,expires=?,modified=? WHERE id=? AND expires=?')
   .bind(payload,expires,modified,region,reservedUntil).run();
 const lastModified=response.headers.get('last-modified');
 if(response.status===304&&claim.payload!=='null'){
   await update(claim.payload,lastModified??claim.modified);
   return storedForecast(claim);
 }
 if(response.ok){
   const data=await response.json().catch(()=>null);
   const series=data?.properties?.timeseries;
   const hours=Array.isArray(series)?series.slice(0,150).flatMap(item=>{
     const temp=item?.data?.instant?.details?.air_temperature;
     const symbol=item?.data?.next_1_hours?.summary?.symbol_code??item?.data?.next_6_hours?.summary?.symbol_code;
     return Number.isFinite(temp)&&typeof item.time==='string'&&Number.isFinite(Date.parse(item.time))
       ?[{at:item.time,temp,symbol:typeof symbol==='string'?symbol:undefined}]:[];
   }):[];
   if(hours.length){
     const result={hours,at:now.toISOString()};
     await update(JSON.stringify(result),lastModified);
     return result;
   }
 }
 await update(claim.payload,claim.modified);
 return storedForecast(claim);
}

export async function widgetBriefing(env,owner,day,now,generate){
 const db=env.DB;
 await db.prepare('CREATE TABLE IF NOT EXISTS widget_briefing_lease (owner TEXT PRIMARY KEY, token TEXT NOT NULL, expires INTEGER NOT NULL)').run();
 const existing=await widgetResource(env,owner,'briefing',null,now);
 if(existing.value?.day===day)return existing;
 const token=crypto.randomUUID();
 const lease=await db.prepare(`INSERT INTO widget_briefing_lease VALUES(?,?,?)
 ON CONFLICT(owner) DO UPDATE SET token=excluded.token,expires=excluded.expires
 WHERE widget_briefing_lease.expires<=? RETURNING token`).bind(owner,token,+now+120000,+now).first();
 if(!lease)throw new WidgetError('오늘 브리핑을 생성 중이에요. 잠시 후 다시 열어 주세요.',409);
 try{
   const snapshot=await widgetResource(env,owner,'briefing',null,now);
   if(snapshot.value?.day===day)return snapshot;
   const reply=await generate();
   if(typeof reply!=='string'||!reply.trim())throw new WidgetError('MARTIN 브리핑을 확인할 수 없어요.',502);
   return await widgetResource(env,owner,'briefing',{revision:snapshot.revision,value:{day,reply:reply.slice(0,4500)}},now);
 }finally{
   await db.prepare('DELETE FROM widget_briefing_lease WHERE owner=? AND token=?').bind(owner,token).run();
 }
}
