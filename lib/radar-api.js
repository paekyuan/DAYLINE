import {aiProcessingOff,externalDataPolicy,limitedDataAllowed} from './ai-data-policy.js';
import {analyzeRadar,batches,radarSources} from './radar.js';
import {radarLocalFindings,radarWorkRequests} from './radar-context.js';
import {loadDesk,keyFor,open,seal,persist} from './store.js';
import {today,apply} from './domain.js';
import {cloudflareAIAvailable} from './services.js';

const encode=new TextEncoder();
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encode.encode(JSON.stringify(value)))),b=>b.toString(16).padStart(2,'0')).join('');
const locked='다른 분석이 진행 중이에요.';
export async function radarApi({env,owner,now,body,quota=undefined,fetchImpl}){
  const db=env.DB, key=await keyFor(env.DAYLINE_DATA_KEY);

  const sql=(q,...args)=>db.prepare(q).bind(...args);
  const day=today(now),time=now.getTime();
  const enabled=Boolean(await sql('SELECT 1 FROM radar_activation WHERE owner=?',owner).first());
  if(!body&&!enabled)return {enabled:false,items:[],last:null,status:'활성화 전'};
  const desk=await loadDesk(env,owner),sources=radarSources(desk.state);
  const radarPolicy=externalDataPolicy(env,owner,'radar',now,desk.state.settings);
  const memoryPolicy=externalDataPolicy(env,owner,'memory',now,desk.state.settings);
  const customers=new Map(desk.state.customers.map(c=>[c.id,c]));
  const notes=new Map(desk.state.consultations.map(c=>[c.id,c]));
  if(radarPolicy.configured&&memoryPolicy.configured)for(const [customerId,records] of sources){
    const customer=customers.get(customerId);
    for(const record of records){
      const scope={events:'schedule',tasks:'task',contacts:'contact',contracts:'insurance',customers:'notes'}[record.kind];
      if(scope){
        if(record.kind==='events'){
          const visit=desk.state.events.find(row=>row.id===record.id)?.visit;
          if(visit){
            record.fields.visit=true;
            const approved=await radarPolicy.reviewedText(customer,scope,visit.purpose);
            if(approved&&await memoryPolicy.reviewedText(customer,scope,approved))record.fields.visit_purpose=approved;
          }
        }
        if(record.kind==='customers'){
          const name=radarPolicy.structured(customer,'name',customer?.name);
          if(name!==undefined&&memoryPolicy.structured(customer,'name',name)!==undefined)record.fields.name=name;
        }
        const row=record.kind==='customers'?customer:record.kind==='contacts'?(customer?.contacts||[]).find(row=>row.id===record.id):
          record.kind==='contracts'?(customer?.contracts||[]).find(row=>row.id===record.id):desk.state[record.kind].find(row=>row.id===record.id);
        for(const key of ({customers:['notes'],events:['title','notes','source_text','organized'],tasks:['title','reason','source_text','organized'],contacts:['content'],contracts:['insurer','product','category','memo']})[record.kind]){
          const value=key==='organized'?(row?.organized&&!row.organized.stale?row.organized.body:undefined):row?.[key];
          const approved=await radarPolicy.reviewedText(customer,scope,value);
          if(approved!==undefined&&await memoryPolicy.reviewedText(customer,scope,approved)!==undefined)record.fields[key]=approved;
        }
        continue;
      }
      if(record.kind!=='consultations')continue;
      const note=notes.get(record.id);
      const review=async (label,value)=>{
        const approved=await radarPolicy.reviewedText(customer,label,value);
        return approved===undefined?undefined:memoryPolicy.reviewedText(customer,label,approved);
      };
      for(const [key,field] of [['summary','consultation'],['requests','requests'],['next_action','promises'],['meeting_notes','notes']]){
        const approved=await review(field,note[key]);
        if(approved!==undefined)record.fields[key]=approved;
      }
      if(note.analysis&&!note.analysis.stale){
        for(const [key,field] of [['customer_requests','requests'],['consultation_and_promises','promises'],['reference_notes','notes']]){
          const approved=(await Promise.all((note.analysis[key]||[]).map(line=>review(field,line)))).filter(Boolean);
          if(approved.length)record.fields[key]=approved.join('\n');
        }
      }
    }
  }
  const rows=body?[]:(await sql('SELECT * FROM radar_memory WHERE owner=?',owner).all()).results;
  const memories=new Map();
  for(const row of rows){
    if(!sources.has(row.customer))continue;
    const data=await open(key,owner,{kind:'radar',id:row.customer,payload:row.payload});
    memories.set(row.customer,{...row,data});
  }
  const work=new Map([...notes].map(([id,note])=>[id,radarWorkRequests(note)]));
  const fingerprint=records=>digest(records);
  const contextFor=records=>JSON.stringify(records.map(r=>r.kind==='consultations'?work.get(r.id)?.map(x=>x.subject)??[]:[]));
  const evidence=(keys,records)=>keys.map(key=>records.find(r=>r.kind+':'+r.id===key)).filter(Boolean)
    .map(({kind,id,fields})=>({kind,id,fields:Object.fromEntries(Object.entries(fields).filter(([key])=>
      ['date','start_at','due_at','signed','expires','renewal','status','next_contact_at','last_contact_at','renewal_at'].includes(key)))}));
  const rawKeys=['summary','requests','next_action','customer_requests','consultation_and_promises','reference_notes','name','notes','title','reason','content','insurer','product','category','memo'];
  const hasScopedRecords=records=>records.some(r=>rawKeys.some(key=>Object.hasOwn(r.fields,key)));
  const canSend=records=>!aiProcessingOff(desk.state.settings)&&(limitedDataAllowed(desk.state)||hasScopedRecords(records));
  if(!body){
    const items=[], timestamps=[];
    for(const [customer,m] of memories){
      const records=sources.get(customer);
      const current=m.cursor===-1&&m.fingerprint===await fingerprint(records)&&
        (m.data.localContext===undefined||m.data.localContext===contextFor(records));
      if(m.data.at)timestamps.push(m.data.at);
      for(const f of [...(current?m.data.findings:[]),...Object.values(m.data.history||{}).map(h=>h.item).filter(Boolean)]){
        if(items.some(item=>item.customer===customer&&item.id===f.id))continue;
        const h=m.data.history?.[f.id];
        const status=h?.status==='업무 등록됨'?'업무 등록됨':
          ['나중에 확인','해결됨','무시'].includes(h?.status)?h.status:
          h?.status==='사용자 처리 완료'||h?.status==='해결 확인됨'||f.handled?'해결됨':'확인 전';
        const sourceKeys=h?.sourceKeys||f.refs.map(ref=>m.data.keys[Number(ref.slice(1))-1]);
        const {title,issue,task,category,priority,due,id}=f;
        items.push({title,issue,task,category,priority,due,id,customer,status,taskId:h?.taskId??f.taskId,
          evidence:evidence(sourceKeys,records)});
      }
    }
    const lock=await sql('SELECT expires FROM radar_lock WHERE owner=?',owner).first();
    return {enabled,items,last:timestamps.sort().at(-1)||null,running:lock?.expires>Date.now(),status:lock?.expires>Date.now()?'분석 중':!sources.size?'분석할 기록 없음':memories.size<sources.size||[...memories.values()].some(m=>m.cursor!==-1)?'분석 대기':timestamps.length?'최근 분석 기록 있음':'분석 전'};
  }
  if(!enabled){
    if(body.op!=='activate')return {done:true};
    await sql('INSERT OR IGNORE INTO radar_activation VALUES(?,?)',owner,now.toISOString()).run();
  }
  if(body.op==='activate')body={op:'step'};
  const token=crypto.randomUUID();
  const acquired=await sql('INSERT INTO radar_lock VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET token=excluded.token,expires=excluded.expires WHERE radar_lock.expires<=? RETURNING token',owner,token,time+90000,time).first();
  if(!acquired)throw Error(locked);
  try{
    // Reread after acquiring the lease so concurrent browser tabs cannot
    // overwrite a newer checkpoint or a dismissal.
    const save=async (customer,hash,cursor,data,analysisDay=day)=>{
      const payload=await seal(key,owner,'radar',customer,data);
      await sql('INSERT OR REPLACE INTO radar_memory SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM radar_lock WHERE owner=? AND token=?)',owner,customer,hash,analysisDay,cursor,payload,owner,token).run();
    };
    const metadata=(await sql('SELECT customer,fingerprint,day,cursor FROM radar_memory WHERE owner=?',owner).all()).results;
    const meta=new Map(metadata.map(r=>[r.customer,r]));
    const queue=[...sources].sort(([a],[b])=>{
      const rank=id=>!meta.has(id)||meta.get(id).cursor>=0?'':meta.get(id).day;
      return rank(a).localeCompare(rank(b));
    });
    for(const [customer,records] of queue){
      if(body.op!=='step'&&customer!==body.customer)continue;
      const hash=await fingerprint(records);
      const localContext=contextFor(records);
      const current=row=>row?.fingerprint===hash&&row.cursor===-1;
      const row=await sql('SELECT * FROM radar_memory WHERE owner=? AND customer=?',owner,customer).first();
      const prior=row?await open(key,owner,{kind:'radar',id:customer,payload:row.payload}):null;
      if(['dismiss','status','task'].includes(body.op)){
        const history=prior?.history?.[body.id];
        const f=prior?.findings.find(x=>x.id===body.id)||history?.item;
        if(!f||!history&&!current(row))throw Error('발견 항목이 변경됐어요.');
        const status=body.op==='task'?'업무 등록됨':body.op==='dismiss'?'해결됨':body.status;
        if(!['확인 전','나중에 확인','해결됨','무시','업무 등록됨'].includes(status)||
          (body.op==='status'&&status==='업무 등록됨'))throw Error('처리 상태를 확인해 주세요.');
        if(body.op==='task'&&(history?.taskId||(!current(row)||!prior.findings.some(item=>item.id===f.id))))
          throw Error('이미 업무가 등록됐거나 발견 항목이 변경됐어요.');
        const sourceKeys=history?.sourceKeys||f.refs.map(ref=>prior.keys[Number(ref.slice(1))-1]);
        prior.history??={};
        const item={...f,handled:false};
        f.handled=false;
        prior.history[f.id]={id:f.id,title:f.title,status,item,sourceKeys,taskId:history?.taskId,anchors:history?.anchors??sourceKeys.map(key=>[key,prior.hashes?.[prior.keys.indexOf(key)]]).sort()};
        if(body.op==='task'){
          const state=apply(desk.state,{op:'save',type:'tasks',data:{...body.data,customer_id:customer}},now);
          prior.history[f.id].taskId=state.tasks.find(t=>!desk.state.tasks.some(old=>old.id===t.id)).id;
          const payload=await seal(key,owner,'radar',customer,prior);
          await persist(env,owner,desk,state,now,[sql('UPDATE radar_memory SET payload=? WHERE owner=? AND customer=?',payload,owner,customer)]);
          return {done:true};
        }
        await save(customer,row.fingerprint,row.cursor,prior,row.day);
        return {done:true};
      }
      if(body.op!=='step')throw Error('지원되지 않는 요청입니다.');
      if(row?.fingerprint===hash&&row.cursor===-1&&row.day===day&&prior.localContext===localContext)continue;
      const external=canSend(records);
      if(external&&!cloudflareAIAvailable(env))throw Error('Gemma 연결 설정을 확인해 주세요.');
      const resume=row?.fingerprint===hash&&row.cursor>=0&&prior.localContext===localContext&&external;
      const keys=records.map(r=>r.kind+':'+r.id);
      const hashes=await Promise.all(records.map(r=>digest([r.fields,r.kind==='consultations'?work.get(r.id)?.map(x=>x.subject)??[]:[]])));
      const previous=new Map((prior?.keys||[]).map((k,i)=>[k,i]));
      const full=!prior||!prior.verified||Date.parse(day)-Date.parse(prior.verified)>=7*86400000;
      const changed=keys.map((k,i)=>hashes[i]!==prior?.hashes?.[previous.get(k)]);
      const rebase=item=>{
        const indexes=item.refs.map(ref=>keys.indexOf(prior.keys?.[Number(ref.slice(1))-1]));
        if(indexes.some(i=>i<0||changed[i]))return null;
        return {...item,refs:indexes.map(i=>'R'+(i+1))};
      };
      const carried=(items=[])=>items.map(rebase).filter(Boolean);
      const daily=row?.day!==day;
      const indexes=resume?prior.indexes:records.map((_,i)=>i).filter(i=>full||changed[i]||daily);
      const input=indexes.map(i=>{
        const r=records[i];
        return {...r,ref:'R'+(i+1),fields:(resume?prior.fullIndexes?.includes(i):full||changed[i])?r.fields:Object.fromEntries(Object.entries(r.fields).filter(([,v])=>/^\d{4}-/.test(v)))};
      });
      const chunks=external?batches(input):[];
      if(!chunks.length)chunks.push([]);
      const index=resume?row.cursor:0;
      const usesReviewedText=hasScopedRecords(records);
      const safeReplay=!usesReviewedText&&!prior?.usedReviewedText;
      const history=prior?.history||{};
      const data=resume?prior:{keys,hashes,indexes,localContext,usedReviewedText:!safeReplay,fullIndexes:indexes.filter(i=>full||changed[i]),history,memory:full?[]:carried(prior?.memory),findings:full?[]:carried(prior?.findings),at:null,verified:full?day:prior.verified};
      const processed=Object.values(history);
      const local=radarLocalFindings(records,day,work);
      let answer={findings:[],memory:[],reviews:[]};
      if(external){
        const usage=crypto.randomUUID();
        await quota?.(env,owner,now);
        await sql('INSERT INTO radar_usage(owner,id,started) VALUES(?,?,?)',owner,usage,now.toISOString()).run();
        let metrics={};
        try{
          answer=await analyzeRadar({env,fetchImpl,date:day,records:chunks[index],memory:safeReplay?data.memory:[],processed:safeReplay?[...processed.map(f=>({id:f.id,title:f.title,state:f.status,linkedTask:f.taskId?'R'+(keys.indexOf('tasks:'+f.taskId)+1):null})),...data.findings.filter(f=>!history[f.id]).map(f=>({id:f.id,title:f.title,state:'확인 필요'}))]:[],observe:m=>{metrics=m}});
        }finally{
          await sql('UPDATE radar_usage SET finished=?,status=?,input_tokens=?,output_tokens=? WHERE owner=? AND id=?',new Date().toISOString(),metrics.httpStatus??null,metrics.inputTokens??null,metrics.outputTokens??null,owner,usage).run();
        }
      }
      const merged=new Map(data.memory.map(m=>[JSON.stringify([m.refs,m.text]),m]));
      for(const m of answer.memory)merged.set(JSON.stringify([m.refs,m.text]),m);
      data.memory=[...merged.values()];
      const anchors=f=>[...new Set(f.refs)].map(ref=>{
        const i=Number(ref.slice(1))-1;
        return [keys[i],hashes[i]];
      }).sort();
      for(const review of answer.reviews){
        const old=history[review.id];
        const item=data.findings.find(f=>f.id===review.id)||old?.item;
        if(!item||old)continue;
        if(review.status==='해결 확인됨'){
          history[item.id]={...item,status:'해결됨',item,anchors:anchors(review),sourceKeys:anchors(review).map(([key])=>key)};
        }
      }
      const allowedFindings=answer.findings.filter(f=>!local.some(item=>
        item.category===f.category&&item.refs.some(ref=>f.refs.includes(ref))));
      for(const f of [...local,...allowedFindings]){
        const sourceVersions=anchors(f);
        const id=await digest([customer,f.category,sourceVersions]);
        const same=record=>JSON.stringify(record)===JSON.stringify(sourceVersions);
        const saved=Object.values(history).find(h=>h.item?.category===f.category&&same(h.anchors??
          h.sourceKeys?.map(key=>[key,prior?.hashes?.[previous.get(key)]]).sort()));
        const existing=data.findings.findIndex(x=>x.id===id||(x.category===f.category&&same(anchors(x))));
        if(existing<0)data.findings.push({...f,id:saved?.id??id,handled:false});
        else if(local.includes(f))data.findings[existing]={...f,id:data.findings[existing].id,handled:false};
      }

      const next=index+1===chunks.length?-1:index+1;
      if(next===-1)data.at=now.toISOString();
      await save(customer,hash,next,data);
      return {done:false};
    }
    if(body.op!=='step')throw Error('발견 항목이 변경됐어요.');
    return {done:true};
  }finally{await sql('DELETE FROM radar_lock WHERE owner=? AND token=?',owner,token).run();}
}
