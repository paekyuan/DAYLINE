import {initialState,today} from './domain.js';
const codec = new TextEncoder();
const decoder = new TextDecoder();
const keyCache = new Map();
export function keyFor(secret) {
  if (!/^[a-f\d]{64}$/i.test(secret || '')) throw new Error('Database key unavailable');
  if (!keyCache.has(secret)) {
    const bytes = Uint8Array.from(secret.match(/../g), v=>parseInt(v,16));
    keyCache.set(secret, crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']));
  }
  return keyCache.get(secret);
}
function base64(bytes) {
  let value='';
  for (let i=0;i<bytes.length;i+=8192) value+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(value);
}
function cipherParams(owner,kind,id,iv) {
  return {name:'AES-GCM',iv,additionalData:codec.encode(JSON.stringify([owner,kind,id]))};
}
export async function seal(key,owner,kind,id,value) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=new Uint8Array(await crypto.subtle.encrypt(cipherParams(owner,kind,id,iv),key,codec.encode(JSON.stringify(value))));
  return base64(iv)+'.'+base64(encrypted);
}
export async function open(key,owner,row) {
  const [iv,data]=row.payload.split('.').map(x=>Uint8Array.from(atob(x),c=>c.charCodeAt(0)));
  return JSON.parse(decoder.decode(await crypto.subtle.decrypt(cipherParams(owner,row.kind,row.id,iv),key,data)));
}
export async function loadDesk(env,owner) {
  const key=await keyFor(env.DAYLINE_DATA_KEY);
  const db=env.DB;
  const [metadata,rows]=await db.batch([
    db.prepare('SELECT version,next_brief FROM desks WHERE owner=?').bind(owner),
    db.prepare('SELECT kind,id,payload FROM records WHERE owner=? ORDER BY kind,id').bind(owner)
  ]);
  const state=initialState();
  for(let start=0;start<rows.results.length;start+=40){
    const slice=rows.results.slice(start,start+40);
    const decoded=await Promise.all(slice.map(row=>open(key,owner,row)));
    slice.forEach((row,i)=>{if(row.kind==='settings') state.settings=decoded[i]; else state[row.kind].push(decoded[i]);});
  }
  return {state,version:metadata.results[0]?.version || 0,nextBrief:metadata.results[0]?.next_brief};
}
export function nextDue(state,now) {
  const day=today(now);
  const due=new Date(day+'T'+state.settings.briefing_time+':00+09:00');
  if(state.briefings.some(b=>b.date===day)) due.setUTCDate(due.getUTCDate()+1);
  return due.toISOString();
}
function entries(state,kind) {
  return kind==='settings'?[['settings',state.settings]]:state[kind].map(row=>[row.id,row]);
}
export class Conflict extends Error {}
export async function persist(env,owner,before,after,now,extraStatements=[]) {
  const db=env.DB, key=await keyFor(env.DAYLINE_DATA_KEY);
  const version=before.version+1;
  const batch=[db.prepare('INSERT INTO revisions(owner,version) VALUES (?,?)').bind(owner,version)];
  for(const kind of Object.keys(after)){
    const previous=new Map(entries(before.state,kind));
    const changed=[];
    let bytes=0;
    function flush(){
      if(!changed.length)return;
      batch.push(db.prepare("INSERT OR REPLACE INTO records(owner,kind,id,payload) SELECT ?,?,json_extract(value,'$.id'),json_extract(value,'$.payload') FROM json_each(?)").bind(owner,kind,JSON.stringify(changed)));
      changed.length=0;bytes=0;
    }
    for(const [id,value] of entries(after,kind)){
      const old=previous.get(id);
      previous.delete(id);
      if(JSON.stringify(old)===JSON.stringify(value))continue;
      const payload=await seal(key,owner,kind,id,value);
      if(payload.length>700000)throw new Error('Record exceeds storage limit');
      if(bytes+payload.length>500000)flush();
      changed.push({id,payload});bytes+=payload.length+128;
    }
    flush();
    if(previous.size)batch.push(db.prepare('DELETE FROM records WHERE owner=? AND kind=? AND id IN (SELECT value FROM json_each(?))').bind(owner,kind,JSON.stringify([...previous.keys()])));
  }
  batch.push(db.prepare('INSERT INTO desks(owner,version,next_brief) VALUES (?,?,?) ON CONFLICT(owner) DO UPDATE SET version=excluded.version,next_brief=excluded.next_brief').bind(owner,version,nextDue(after,now)));
  // Keeping the most recent guard prevents stale writers. Older ones must also
  // fail, so every committed version retains its small unique revision row.
  try{await db.batch([...batch,...extraStatements])}catch(err){
    if(/unique constraint failed: revisions/i.test(String(err)+' '+String(err.cause)))throw new Conflict();
    throw err;
  }
  return version;
}
