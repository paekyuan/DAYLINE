import {latestGrant,planColumns,planLimitSql} from './plan-access.js';
import {personalizationPrompt} from './account-profile.js';
import {today} from './domain.js';

export const martinPlans=Object.freeze({
  free:Object.freeze({name:'MARTIN Free',dailyPoints:160000,monthlyKrw:0}),
  plus:Object.freeze({name:'MARTIN Plus',dailyPoints:640000,monthlyKrw:4900}),
});
export const martinRates=Object.freeze({outputWeight:3,krwPerUsd:1350,usdPerPoint:0.0000001});
const leaseMs=180000;
const encoder=new TextEncoder();
const usageError=(message,status)=>Object.assign(new Error(message),{status});
const exhausted='오늘의 사용 한도를 모두 소진했어요.';
const pending='진행 중인 요청이나 남은 한도로 이 요청을 시작할 수 없어요.';
const contexts=new WeakMap();
const initialized=new WeakSet();

export async function ensureUsageTables(env){
  const db=env.DB;
  if(initialized.has(db))return;
  // An unresolved D1 operation belongs to its originating Worker request.
  await db.batch([
      db.prepare("CREATE TABLE IF NOT EXISTS ai_account_plans (owner TEXT PRIMARY KEY, plan TEXT NOT NULL CHECK(plan IN ('free','plus')))"),
      db.prepare("CREATE TABLE IF NOT EXISTS ai_usage_days (owner TEXT NOT NULL, day TEXT NOT NULL, opened_at TEXT NOT NULL, PRIMARY KEY(owner,day))"),
      db.prepare("CREATE TABLE IF NOT EXISTS ai_usage_requests (owner TEXT NOT NULL, feature TEXT NOT NULL, id TEXT NOT NULL, day TEXT NOT NULL, state TEXT NOT NULL, reserved INTEGER NOT NULL, charged INTEGER NOT NULL DEFAULT 0, expires INTEGER NOT NULL, created_at TEXT NOT NULL, finished_at TEXT, PRIMARY KEY(owner,feature,id))"),
      db.prepare('CREATE INDEX IF NOT EXISTS ai_usage_requests_day ON ai_usage_requests(owner,day)'),
      db.prepare('CREATE INDEX IF NOT EXISTS ai_usage_requests_console_day ON ai_usage_requests(day,state)'),
      db.prepare("CREATE TABLE IF NOT EXISTS ai_usage_attempts (owner TEXT NOT NULL, feature TEXT NOT NULL, request_id TEXT NOT NULL, attempt INTEGER NOT NULL, model TEXT NOT NULL, started_at TEXT NOT NULL, finished_at TEXT, http_status INTEGER, outcome TEXT NOT NULL, input_tokens INTEGER, output_tokens INTEGER, estimated_input INTEGER, estimated_output INTEGER, usage_missing INTEGER NOT NULL DEFAULT 1, estimated_cost_usd REAL, estimated_cost_krw REAL, PRIMARY KEY(owner,feature,request_id,attempt))")
  ]);
  initialized.add(db);
}

async function openDay(env,owner,now){
  await ensureUsageTables(env);
  const sql=(q,...args)=>env.DB.prepare(q).bind(...args);
  const day=today(now);
  await sql('INSERT OR IGNORE INTO ai_usage_days(owner,day,opened_at) VALUES(?,?,?)',owner,day,now.toISOString()).run();
  return {sql,day};
}

const planLimit=planLimitSql();
const totals="SELECT COALESCE(SUM(charged+CASE WHEN state='pending' AND expires>? THEN reserved ELSE 0 END),0) FROM ai_usage_requests WHERE owner=? AND day=?";

export async function usageSummary(env,owner,now){
  const {sql,day}=await openDay(env,owner,now);
  const row=await sql(`SELECT ${planColumns('?')},g.expires,
    (SELECT COALESCE(SUM(charged),0) FROM ai_usage_requests WHERE owner=? AND day=?) AS used
    FROM (SELECT ? AS owner) u LEFT JOIN ai_account_plans p ON p.owner=u.owner
    LEFT JOIN console_grants g ON g.seq=(${latestGrant('u.owner')})`,now.toISOString(),now.toISOString(),owner,day,owner).first();
  const plan=martinPlans[row.plan]??martinPlans.free;
  const usedPercent=row.used>=plan.dailyPoints?100:Math.floor(row.used*100/plan.dailyPoints);
  const resetAt=new Date(Date.parse(day+'T00:00:00+09:00')+86400000).toISOString();
  return {plan:row.plan,name:plan.name,planType:row.plan_type,expiresAt:row.plan_type==='complimentary'?row.expires:null,usedPercent,remainingPercent:100-usedPercent,resetAt,
    ...(row.plan==='free'?{plusMonthlyKrw:martinPlans.plus.monthlyKrw,plusMultiplier:martinPlans.plus.dailyPoints/plan.dailyPoints}:{})};
}

const count=value=>Number.isSafeInteger(value)&&value>=0?value:null;
const pointValue=(i,o)=>i+martinRates.outputWeight*o;

export function meteredFetch(env,owner,feature,now,fetchImpl,requestId,{personalize=true}={}){
  const id=/^[a-zA-Z0-9_-]{12,90}$/.test(requestId??'')?requestId:crypto.randomUUID();
  const created=now.toISOString(),start=Date.now();
  let ledger,preferences,reservation=0,attempts=0,last=null,blocked=null,searchTotal=null;
  // Keep the existing fetch interface so business logic and injected test transports stay unchanged.
  const transport=(...args)=>fetchImpl(...args);
  const context={
    get blocked(){return blocked;},
    profilePrompt(){
      if(!personalize||feature==='connection-test')return '';
      preferences??=personalizationPrompt(env,owner).catch(()=>{
        console.warn('Martin personalization unavailable');
        return '';
      });
      return preferences;
    },
    label(value){if(!attempts)feature=value;},
    continueSearch(){searchTotal=last??0;},
    async start(model,body){
      if(blocked)throw blocked;
      ledger??=await openDay(env,owner,now);
      const {sql,day}=ledger;
      let photos=0;
      const messages=body.messages?.map(message=>Array.isArray(message.content)?{
        ...message,content:message.content.map(part=>{
          if(part.type!=='image_url')return part;
          photos++;
          return {type:'image_url'};
        }),
      }:message);
      // Reserve for image inference, not the size of its base64 transport.
      const input=photos*4096+encoder.encode(JSON.stringify(messages??body.input??body.text??[])).length+
        (body.instructions?encoder.encode(body.instructions).length:0)+
        (body.tools?encoder.encode(JSON.stringify(body.tools)).length:0)+
        (body.response_format?encoder.encode(JSON.stringify(body.response_format)).length:0)+64;
      const output=body.max_completion_tokens??body.max_tokens??body.max_output_tokens??0;
      const next=Math.max(reservation,(searchTotal??0)+pointValue(input,output));
      const clock=Date.now();
      const limits=[owner,owner,now.toISOString(),martinPlans.plus.dailyPoints,martinPlans.free.dailyPoints];
      let admitted;
      if(!attempts){
        admitted=await sql(`INSERT INTO ai_usage_requests(owner,feature,id,day,state,reserved,expires,created_at)
          SELECT ?,?,?,?,'pending',?,?,? WHERE (${totals})+?<=${planLimit}
          ON CONFLICT(owner,feature,id) DO NOTHING RETURNING id`,
          owner,feature,id,day,next,start+leaseMs,created,clock,owner,day,next,...limits).first();
      }else{
        admitted=await sql(`UPDATE ai_usage_requests SET reserved=? WHERE owner=? AND feature=? AND id=? AND state='pending' AND expires>?
          AND (${totals})-reserved+?<=${planLimit} RETURNING id`,
          next,owner,feature,id,clock,clock,owner,day,next,...limits).first();
      }
      if(!admitted){
        if(!attempts&&await sql('SELECT id FROM ai_usage_requests WHERE owner=? AND feature=? AND id=?',owner,feature,id).first()){
          blocked=usageError('이미 처리 중이거나 완료된 요청이에요.',409);
        }else{
          const summary=await usageSummary(env,owner,now);
          blocked=usageError(summary.usedPercent===100?exhausted:pending,429);
        }
        throw blocked;
      }
      reservation=next;
      const index=++attempts;
      await sql("INSERT INTO ai_usage_attempts(owner,feature,request_id,attempt,model,started_at,outcome) VALUES(?,?,?,?,?,?,'pending')",
        owner,feature,id,index,model,new Date().toISOString()).run();
      return async({usage,content,httpStatus,outcome})=>{
        const measuredInput=count(usage?.prompt_tokens??usage?.input_tokens);
        const measuredOutput=count(usage?.completion_tokens??usage?.output_tokens);
        const estimatedInput=measuredInput===null?input:null;
        const estimatedOutput=measuredOutput===null?(typeof content==='string'?Math.min(output,encoder.encode(content).length):null):null;
        const missing=measuredInput===null||measuredOutput===null;
        const points=pointValue(measuredInput??estimatedInput,measuredOutput??estimatedOutput??0);
        const priced=model==='@cf/google/gemma-4-26b-a4b-it';
        const cost=!priced||(measuredOutput===null&&estimatedOutput===null&&output>0)?null:points*martinRates.usdPerPoint;
        await sql(`UPDATE ai_usage_attempts SET finished_at=?,http_status=?,outcome=?,input_tokens=?,output_tokens=?,estimated_input=?,estimated_output=?,
          usage_missing=?,estimated_cost_usd=?,estimated_cost_krw=? WHERE owner=? AND feature=? AND request_id=? AND attempt=?`,
          new Date().toISOString(),httpStatus??null,outcome,measuredInput,measuredOutput,estimatedInput,estimatedOutput,
          Number(missing),cost,cost===null?null:cost*martinRates.krwPerUsd,owner,feature,id,index).run();
        if(outcome==='ok')last=(searchTotal??0)+points;
        if(feature.endsWith('-qa'))console.info('MARTIN usage QA',JSON.stringify({feature,index,httpStatus,outcome,measuredInput,measuredOutput,missing}));
      };
    },
    async settle(success){
      if(!attempts)return;
      await ledger.sql(`UPDATE ai_usage_requests SET state=?,charged=?,reserved=0,finished_at=?
        WHERE owner=? AND feature=? AND id=? AND state='pending'`,
        success?'completed':'failed',success?(last??0):0,new Date().toISOString(),owner,feature,id).run();
    },
  };
  contexts.set(transport,context);
  return {transport,context};
}

export function startInference(fetchImpl,model,body){
  return contexts.get(fetchImpl)?.start(model,body);
}

export function inheritInference(parent,child){
  const context=contexts.get(parent);
  if(context)contexts.set(child,context);
  return child;
}
export function labelInference(fetchImpl,feature){
  contexts.get(fetchImpl)?.label(feature);
}

export function inferencePreferences(fetchImpl){
  return contexts.get(fetchImpl)?.profilePrompt();
}

export function chargeSearchAnswer(fetchImpl){
  contexts.get(fetchImpl)?.continueSearch();
}
