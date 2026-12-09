// Server-persisted workspace policy with read-only compatibility for old grants.
import {aiReadableDesk,health,localText} from './martin-privacy.js';

const fields=new Set(['name','age','consultation','insurance','requests','promises','notes','health','question','schedule','task','contact']);
const purposes=new Set(['chat','consultation','radar','memory','intake','draft']);
const forbidden=/(?:\+?82[\s.()-]*)?0(?:1[016789]|70|50[2-8]|[2-6][1-5]?)[\s.()-]*\d{3,4}[\s.-]*\d{4}|\d{6}[\s-]?[1-8]\d{6}|(?:비밀번호|password|api[ _-]*(?:key|token|키|토큰)|bearer|secret)\s*(?:[:=]\s*|\s+)\S+|\b(?:sk|ghp|gho|xoxb)[-_][\w-]+/iu;
const encoder=new TextEncoder();
const searchable=value=>value.normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/g,'');
const hasExcludedValue=value=>forbidden.test(searchable(value));

export async function textFingerprint(value){
  const hash=await crypto.subtle.digest('SHA-256',encoder.encode(value));
  return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
}

export function externalDataPolicy(env,owner,purpose,now=new Date(),settings){
  let grants;
  try{grants=JSON.parse(env.DAYLINE_AI_DATA_POLICY||'[]');}catch{grants=[];}
  if(!Array.isArray(grants)||!purposes.has(purpose))grants=[];
  const bulk=settings?.external_ai;
  const active=(bulk?[]:grants).filter(g=>g?.owner===owner&&g.recipient==='cloudflare-workers-ai'&&
    Array.isArray(g.purposes)&&g.purposes.includes(purpose)&&Array.isArray(g.fields)&&
    typeof g.basis==='string'&&g.basis.trim()&&typeof g.transferBasis==='string'&&g.transferBasis.trim()&&
    Number.isFinite(Date.parse(g.expiresAt))&&Date.parse(g.expiresAt)>+now);
  const bulkEnabled=bulk?.enabled===true&&purposes.has(purpose)&&Date.parse(bulk.expiresAt)>+now;
  const eligible=new Set(bulk?.customerIds||[]);
  const bulkAllows=customer=>bulkEnabled&&(eligible.has(customer.id)||purpose==='intake'&&customer.id==='prospective'&&bulk.prospective===true);
  let reviewedHealth=false;
  return {
    get reviewedHealth(){return reviewedHealth;},
    photoScopeAllowed(customer){return mayUseCustomer(customer)&&bulkAllows(customer);},
    get configured(){return bulkEnabled||active.length>0;},
    async reviewedText(customer,field,value){
      if(!customer||customer.ai_processing_denied===true||!fields.has(field)||typeof value!=='string'||!value.trim()||hasExcludedValue(value))return undefined;
      if(bulkAllows(customer)){
        if(field==='question')return undefined;
        if(health.test(searchable(value))){
          if(!bulk.sensitiveBasis||purpose==='draft')return undefined;
          reviewedHealth=true;
        }
        return value;
      }
      const fingerprint=await textFingerprint(value);
      for(const grant of active){
        if(grant.customer!==customer.id||!grant.fields.includes(field)||!Array.isArray(grant.reviewedText))continue;
        const review=grant.reviewedText.find(row=>row?.sha256===fingerprint&&row.field===field);
        if(review?.sensitivity==='health'&&grant.fields.includes('health')&&typeof grant.sensitiveBasis==='string'&&grant.sensitiveBasis.trim()){
          reviewedHealth=true;
          return value;
        }
        if(review?.sensitivity==='ordinary')return value;
      }
      return undefined;
    },
    structured(customer,field,value){
      if(!customer||customer.ai_processing_denied===true||!['name','age'].includes(field))return undefined;
      if(field==='age'&&(!Number.isInteger(value)||value<0||value>130))return undefined;
      if(field==='name'&&(typeof value!=='string'||value!==customer.name||!value.trim()||hasExcludedValue(value)))return undefined;
      return bulkAllows(customer)||active.some(g=>g.customer===customer.id&&g.fields.includes(field))?value:undefined;
    }
  };
}

// The existing opt-in applies only to the current limited AI payload.
export const limitedPhraseAllowed=value=>localText(value)===value;
export const aiProcessingOff=settings=>settings?.external_ai?.enabled===false;
export const limitedDataAllowed=state=>!aiProcessingOff(state?.settings)&&state?.settings?.ai_consent===true;
export const mayUseCustomer=customer=>Boolean(customer&&customer.ai_processing_denied!==true);

export async function approvedCustomerContext(policy,state,customer,day){
  if(!mayUseCustomer(customer))return undefined;
  const age=customer.birth?Number(day.slice(0,4))-Number(customer.birth.slice(0,4))-Number(day.slice(5)<customer.birth.slice(5)):undefined;
  const profile={name:policy.structured(customer,'name',customer.name),age:policy.structured(customer,'age',age),
    notes:await policy.reviewedText(customer,'notes',customer.notes)};
  const consultations=[];
  const desk=aiReadableDesk(state);
  const recent=desk.consultations.filter(row=>row.customer_id===customer.id&&row.date<=day).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,4);
  for(const row of recent){
    const summary=await policy.reviewedText(customer,'consultation',row.summary);
    const requests=await policy.reviewedText(customer,'requests',row.requests);
    const promises=await policy.reviewedText(customer,'promises',row.next_action);
    const analysis={};
    if(row.analysis&&!row.analysis.stale){
      for(const [key,field] of [['customer_requests','requests'],['consultation_and_promises','promises'],['reference_notes','notes']]){
        const lines=await Promise.all((row.analysis[key]||[]).map(line=>policy.reviewedText(customer,field,line)));
        if(lines.some(Boolean))analysis[key]=lines.filter(Boolean);
      }
    }
    const meeting=await policy.reviewedText(customer,'consultation',JSON.stringify({result:row.meeting_result,notes:row.meeting_notes,nextDate:row.next_date}));
    if(summary||requests||promises||Object.keys(analysis).length||meeting&&meeting!=='{}')
      consultations.push({date:row.date,summary,requests,promises,analysis,...(meeting&&meeting!=='{}'?{meeting:JSON.parse(meeting)}:{})});
  }
  const insurance=[];
  for(const contract of (customer.contracts||[]).slice(0,6)){
    const details=await policy.reviewedText(customer,'insurance',JSON.stringify(Object.fromEntries(
      ['insurer','product','category','signed','expires','renewal','premium','cycle','coverage','memo']
        .filter(key=>typeof contract[key]==='string').map(key=>[key,contract[key]]))));
    if(details)insurance.push(JSON.parse(details));
  }
  const linked=async(rows,field)=> (await Promise.all(rows.slice(0,8).map(async row=>{
    const approved=await policy.reviewedText(customer,field,JSON.stringify(row));
    return approved===undefined?null:JSON.parse(approved);
  }))).filter(Boolean);
  const schedules=await linked(desk.events.filter(row=>row.customer_id===customer.id).map(({title,start_at,end_at,status,notes,source_text,organized,time_unspecified,start_only,visit})=>({title,start_at,end_at,status,notes,source_text,organized:organized?.stale?undefined:organized,time_unspecified,start_only,...(visit?{visit:{title:visit.title,address:visit.address,purpose:visit.purpose}}:{})})),'schedule');
  const tasks=await linked(desk.tasks.filter(row=>row.customer_id===customer.id).map(({title,reason,due_at,status,source_text,organized})=>({title,reason,due_at,status,source_text,organized:organized?.stale?undefined:organized})),'task');
  const contacts=await linked((customer.contacts||[]).map(({date,channel,content})=>({date,channel,content})),'contact');
  if(Object.values(profile).some(value=>value!==undefined)||consultations.length||insurance.length||schedules.length||tasks.length||contacts.length)
    return {profile,consultations,insurance,schedules,tasks,contacts};
}

const sensitive = /진단|질환|병력|환자|수술|복용|처방|투약|약물|항암|입원|통원|검사\s*결과|치료|임신|장애\s*등급|혈액형|우울증|당뇨|고혈압|암\s*(보험|진단|치료|환자|에)|주민등록|여권\s*번호|계좌\s*번호|카드\s*번호|비밀번호|api[ _-]*(key|token)|bearer\s|secret|\b(?:HIV|cancer|diagnos\w*|medication|patient|prescription|surgery|pregnan\w*|medical|symptoms?|password|ssn)\b/iu;
const direct = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:\d[ .()+-]*){7,}|(?:https?:\/\/|www\.)\S+|\b[A-Za-z0-9_-]{32,}\b|\b(sk|ghp|gho|xoxb)[-_][\w-]+/giu;

export function limitedChatPolicy(state={customers:[]}) {
  const identifiers = [...new Set(state.customers.flatMap(c=>[c.name,c.phone]).filter(Boolean))].sort((a,b)=>b.length-a.length);
  return text => {
    const normalized = text.normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/g,'');
    if (health.test(normalized)||sensitive.test(normalized)) return null;
    let result = localText(normalized).replace(direct,'[비공개]');
    for (const value of identifiers) result = result.replaceAll(value.normalize('NFKC'),'[비공개]');
    return result;
  };
}

