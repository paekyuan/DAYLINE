import {privateJson as json,readUtf8Body} from './http.js';
import {importGuest} from './guest-import.js';
import {WidgetError,widgetBriefing,widgetMemory,widgetResource,widgetWeather} from './widgets.js';
import {visitMapAction} from './martin-maps.js';
import {organizeWork} from './work-analysis.js';
import {explicitTimes,validDay} from '../ui/work-entry.js';
import {accountProfilePacket} from './profile-api.js';
import {analyzeImages,imageScheduleRows} from './image-schedule.js';
import {meteredFetch,usageSummary} from './ai-usage.js';
import {aiProcessingOff,approvedCustomerContext,externalDataPolicy,limitedDataAllowed,limitedChatPolicy,mayUseCustomer} from './ai-data-policy.js';
import {analyzeConsultation,consultationFingerprint,validAnalysis} from './consultation-analysis.js';
import {radarProbe,syntheticMartinDesk} from './radar-qa.js';
import {radarApi} from './radar-api.js';
import {organize} from './customer-intake.js';
import {aiReadableDesk,health,localText} from './martin-privacy.js';
import {handleChatSessions} from './chat-sessions.js';
import {apply,briefing,today} from './domain.js';
import {chatReply,cloudflareAIAvailable,consultationSignals,generateDraft,testWorkersClassification,workersCompletion} from './services.js';
import {Conflict,loadDesk,persist,keyFor,seal,open} from './store.js';

class InputError extends Error {
  constructor(message,status=400){super(message);this.status=status;}
}
async function parse(request,limit=2000000){
  if(request.headers.get('content-type')?.split(';')[0]!=='application/json')throw new InputError('JSON 형식으로 요청해 주세요.',415);
  const body=await readUtf8Body(request,limit,{
    missing:()=>new InputError('요청 본문이 필요합니다.'),
    oversized:()=>new InputError('요청 용량 한도를 초과했어요.',413),
  });
  try{return JSON.parse(body);}catch{throw new InputError('JSON 형식을 확인해 주세요.');}
}
function pack(state,version,env){
  return {state,version,aiEnabled:cloudflareAIAvailable(env)};
}
const aiRoutes=new Map([
  ['/api/chat/sessions','chat'],['/api/chat/qa/sessions','chat-qa'],['/api/chat','chat-legacy'],
  ['/api/consultation/analyze','consultation'],['/api/consultation-qa/analyze','consultation-qa'],
  ['/api/martin/images','vision'],['/api/martin/work-analysis','work-analysis'],['/api/customer-intake','customer-intake'],['/api/radar','radar-memory'],['/api/radar/qa','radar-qa'],
  ['/api/action','draft'],['/api/ai/test','connection-test'],
]);

export async function handleApi(request,env,now=new Date(),fetchImpl=fetch){
  const url=new URL(request.url);
  const owner=request.headers.get('oai-authenticated-user-id');
  const route=url.pathname==='/api/consultation-qa/action'?'/api/action':url.pathname;
  const feature=aiRoutes.get(route);
  if(!owner||!feature||request.method!=='POST')return handleRequest(request,env,now,fetchImpl);
  const {transport,context}=meteredFetch(env,owner,feature,now,fetchImpl,request.headers.get('x-dayline-ai-request'));
  const response=await handleRequest(request,env,now,transport);
  await context.settle(response.ok&&!context.blocked);
  if(context.blocked)return json({error:context.blocked.message},context.blocked.status);
  return response;
}

async function handleRequest(request,env,now,fetchImpl){
  try{
    const url=new URL(request.url);
    let path=url.pathname;
    const owner=request.headers.get('oai-authenticated-user-id');
    const origin=request.headers.get('origin');
    if(request.method==='POST'&&origin&&origin!==url.origin)throw new InputError('요청 출처가 일치하지 않습니다.',403);
    if(!owner&&path==='/api/widgets'&&request.method==='GET'&&url.searchParams.get('id')==='weather-feed'){
      try{return json(await widgetWeather(env,url.searchParams.get('region'),now,fetchImpl));}
      catch(error){if(error instanceof WidgetError)throw new InputError(error.message,error.status);throw error;}
    }
    if(!owner)throw new InputError('로그인이 필요합니다.',401);
    if(path==='/api/widgets'&&['GET','POST'].includes(request.method)){
      const id=url.searchParams.get('id')??'layout';
      try{
        if(request.method==='POST'&&id==='briefing')throw new WidgetError('브리핑은 MARTIN에서 생성해 주세요.',405);
        if(request.method==='GET'&&id==='search-history'){
          const historyUrl=new URL('/api/chat/sessions?widgetSearchHistory=1',url);
          return handleChatSessions(new Request(historyUrl),env,owner,now,fetchImpl,parse);
        }
        if(request.method==='GET'&&id==='memory')return json(await widgetMemory(env,owner));
        if(request.method==='GET'&&id==='weather-feed')return json(await widgetWeather(env,url.searchParams.get('region'),now,fetchImpl));
        return json(await widgetResource(env,owner,id,request.method==='POST'?await parse(request):null,now));
      }catch(error){if(error instanceof WidgetError)throw new InputError(error.message,error.status);throw error;}
    }
    if(path==='/api/profile'&&['GET','POST'].includes(request.method)){
      return json(await accountProfilePacket(env,owner,request.method==='POST'?await parse(request):null,now));
    }
    if(path==='/api/visits/map'&&request.method==='POST'){
      const body=await parse(request);
      const {state}=await loadDesk(env,owner);
      try{return json(await visitMapAction({env,owner,now,state,fetchImpl},body));}
      catch(error){if(error.map)throw new InputError(error.message,error.status);throw error;}
    }
    if(path==='/api/ai/usage'&&request.method==='GET')return json(await usageSummary(env,owner,now));
    const consultationQA=['/api/consultation-qa/state','/api/consultation-qa/action','/api/consultation-qa/analyze'].includes(path);
    const workspace=consultationQA?'dayline-consultation-qa:'+owner:owner;
    if(['/api/consultation/analyze','/api/consultation-qa/analyze'].includes(path)&&request.method==='POST'){
      const input=await parse(request);
      if(typeof input?.summary!=='string'||!input.summary.trim()||input.summary.length>4000||
         !/^\d{4}-\d{2}-\d{2}$/.test(input.date)||typeof input.channel!=='string'||input.channel.length>30)
        throw new InputError('상담일과 상담 내용을 확인하세요.');
      const {state}=await loadDesk(env,workspace);
      const event=input.event_id&&state.events.find(row=>row.id===input.event_id);
      if(input.event_id&&!event)throw new InputError('연결할 일정을 확인해 주세요.',404);
      const customer=input.customer_id?state.customers.find(row=>row.id===input.customer_id):event&&!event.customer_id?{id:'prospective'}:null;
      if(!customer)throw new InputError('조회 권한이 있는 고객을 선택해 주세요.',404);
      if(!mayUseCustomer(customer))throw new InputError('이 고객의 개인정보 처리 거부 기록이 있어 분석할 수 없어요.',403);
      if(!consultationQA){
        if(aiProcessingOff(state.settings))throw new InputError('외부 AI 처리가 비활성화되어 있어요.',403);
        const reviewed=await externalDataPolicy(env,owner,'consultation',now,state.settings).reviewedText(customer,'consultation',input.summary);
        if(reviewed===undefined)
          throw new InputError('이 원문에 적용되는 외부 처리 승인을 확인할 수 없어요. 상담 기록은 그대로 저장할 수 있어요.',422);
      }
      let status;
      try{
        const analysis=await analyzeConsultation(input,env,fetchImpl,metrics=>{status=metrics.httpStatus});
        const analysisToken=await seal(await keyFor(env.DAYLINE_DATA_KEY),workspace,'consultation-analysis',input.customer_id||'meeting:'+event.id,analysis);
        return json({analysis,analysisToken,providerStatus:status});
      }catch(e){
        const reason=e.stage||(e instanceof SyntaxError?'json':status===200?'response-validation':'request');
        console.warn('DAYLINE consultation analysis failed',{reason,status:e.upstreamStatus??status,code:e.code??null});
        throw new InputError(reason==='timeout'?'Gemma 응답 시간이 초과됐어요.':reason==='json'||reason==='response-validation'?'Gemma 분석 응답의 형식이 올바르지 않아요.':'Gemma 상담 분석에 실패했어요.',502);
      }
    }
    if(consultationQA)path=path.replace('/consultation-qa/','/');
    if(path==='/api/radar/qa'&&request.method==='POST'){
      const {scenario='baseline'}=await parse(request);
      if(!['baseline','renewal','followup','elapsed'].includes(scenario))throw new InputError('검증 시나리오를 확인하세요.');
      const id=crypto.randomUUID();
      await env.DB.prepare('INSERT INTO radar_usage(owner,id,started) VALUES(?,?,?)').bind(owner,id,now.toISOString()).run();
      try{
        const saved=scenario==='baseline'?(await loadDesk(env,'dayline-consultation-qa:'+owner)).state.consultations:[];
        const result=await radarProbe(env,fetchImpl,scenario,saved),m=result.usage;
        await env.DB.prepare('UPDATE radar_usage SET finished=?,status=?,input_tokens=?,output_tokens=? WHERE owner=? AND id=?').bind(new Date().toISOString(),m.httpStatus,m.inputTokens,m.outputTokens,owner,id).run();
        return json(result);
      }catch(e){throw new InputError('가상 RADAR 분석 실패 · '+(e.upstreamStatus||e.stage||'응답 검증'),502)}
    }
    if(path==='/api/radar'&&['GET','POST'].includes(request.method)){
      return json(await radarApi({env,owner,now,body:request.method==='POST'?await parse(request):null,fetchImpl}));
    }
    if(['/api/chat/sessions','/api/chat/qa/sessions'].includes(path)&&['GET','POST'].includes(request.method)) {
      return await handleChatSessions(request,env,owner,now,fetchImpl,parse,{qa:path==='/api/chat/qa/sessions'});
    }
    if(path==='/api/customer-transition'&&request.method==='POST'){
      const {dismiss}=await parse(request);
      const db=env.DB;
      // Snapshot membership once. Links keep following the original live records.
      await db.batch([
        db.prepare("INSERT OR IGNORE INTO customer_transition(owner,customer_id,status) SELECT owner,id,'linked' FROM records WHERE owner=? AND kind='customers' AND NOT EXISTS(SELECT 1 FROM customer_transition_notice WHERE owner=?)").bind(owner,owner),
        db.prepare('INSERT OR IGNORE INTO customer_transition_notice(owner) VALUES(?)').bind(owner)
      ]);
      if(dismiss===true)await db.prepare('UPDATE customer_transition_notice SET dismissed=1 WHERE owner=?').bind(owner).run();
      const row=await db.prepare("SELECT dismissed,(SELECT count(*) FROM customer_transition t JOIN records r ON r.owner=t.owner AND r.id=t.customer_id AND r.kind='customers' WHERE t.owner=n.owner) AS linked FROM customer_transition_notice n WHERE owner=?").bind(owner).first();
      return json({...row,legacyAnalysis:'excluded_unverified_basis'});
    }
    if(path==='/api/martin/work-analysis'&&request.method==='POST'){
      const input=await parse(request);
      if(!['events','tasks'].includes(input?.type)||typeof input.source!=='string'||!input.source.trim()||input.source.length>5000||
        !(validDay(input.date)||input.type==='tasks'&&input.date===''))
        throw new InputError('날짜와 정리할 내용을 확인해 주세요.');
      if(!cloudflareAIAvailable(env))throw new InputError('Martin AI 연결 상태를 확인해 주세요.',503);
      const {state}=await loadDesk(env,owner);
      const matches=state.customers.filter(customer=>customer.id===input.customerId||customer.name&&input.source.includes(customer.name));
      if(input.customerId&&!matches.some(customer=>customer.id===input.customerId))
        throw new InputError('연결된 고객을 확인해 주세요.',404);
      if(aiProcessingOff(state.settings)||matches.some(customer=>!mayUseCustomer(customer)))
        throw new InputError('외부 AI 처리 권한을 확인해 주세요. 원문으로 등록할 수 있어요.',403);
      const field=input.type==='events'?'schedule':'task';
      const policy=externalDataPolicy(env,owner,matches.length?'chat':'intake',now,state.settings);
      const scopes=matches.length?matches:[{id:'prospective'}];
      const reviewed=(await Promise.all(scopes.map(customer=>policy.reviewedText(customer,field,input.source)))).every(value=>value!==undefined);
      const source=reviewed?input.source:limitedDataAllowed(state)?limitedChatPolicy(state)(input.source):null;
      if(!source?.trim())throw new InputError('이 내용의 외부 AI 처리 범위를 확인해 주세요. 원문으로 등록할 수 있어요.',422);
      let providerStatus;
      try{
        const {organized,timing}=await organizeWork({kind:input.type==='events'?'일정':'업무',date:input.date,source,
          ...(input.type==='events'?{confirmedTimes:explicitTimes(input.source)}:{})},env,fetchImpl,metrics=>{providerStatus=metrics.httpStatus});
        return json({organized,timing,providerStatus});
      }catch(error){
        if(error.status)throw error;
        throw new InputError('MARTIN이 내용을 정리하지 못했어요. 다시 시도하거나 원문으로 등록할 수 있어요.',502);
      }
    }
    if(path==='/api/martin/images'&&request.method==='POST'){
      const {state}=await loadDesk(env,owner);
      return json(await analyzeImages({body:await parse(request),env,owner,now,state,fetchImpl}));
    }
    if(path==='/api/martin/image-schedules'&&request.method==='POST'){
      const input=await parse(request);
      const rows=await imageScheduleRows(input,env,owner,now);
      for(let attempt=0;attempt<3;attempt++){
        const desk=await loadDesk(env,owner);
        let next;
        try{next=apply(desk.state,{op:'image-schedule',data:rows},now);}
        catch(error){throw new InputError(error.message);}
        const idOf=row=>next.events.find(event=>event.id===row.id||
          event.start_at===new Date(row.start_at).toISOString()&&event.title.normalize('NFKC').replace(/\s+/g,'').toLowerCase()===row.title.normalize('NFKC').replace(/\s+/g,'').toLowerCase())?.id;
        const saved=Object.fromEntries(rows.map(row=>[row.id,idOf(row)]));
        try{
          const version=next.events.length===desk.state.events.length?desk.version:await persist(env,owner,desk,next,now);
          return json({...pack(next,version,env),saved});
        }catch(error){if(!(error instanceof Conflict)||attempt===2)throw error;}
      }
    }
    if(path==='/api/customer-intake'&&request.method==='POST'){
      const body=await parse(request);
      if(typeof body?.text!=='string'||!body.text.trim()||body.text.length>5000)throw new InputError('1~5,000자로 입력해 주세요.');
      const desk=await loadDesk(env,owner);
      const policy=externalDataPolicy(env,owner,'intake',now,desk.state.settings);
      const customer=body.customer_id?desk.state.customers.find(row=>row.id===body.customer_id):{id:'prospective'};
      const approvedText=await policy.reviewedText(customer,'consultation',body.text);
      if(approvedText===undefined&&!limitedDataAllowed(desk.state))throw new InputError('설정에서 제한된 AI 처리 권한을 확인해 주세요.',403);
      const attempts=[];
      try{
        const items=await organize(body.text,env,fetchImpl,({httpStatus,elapsedMs})=>attempts.push({httpStatus,elapsedMs}),{registration:body.registration===true,approvedText});
        console.info('DAYLINE intake',JSON.stringify({attempts,items:items.length}));
        return json({items});
      }catch(error){
        console.warn('DAYLINE intake failed',JSON.stringify({attempts,stage:error.stage??null,status:error.upstreamStatus??null,code:error.code??null}));
        if(error.upstreamStatus===429)throw new InputError('Cloudflare AI 사용량 제한에 도달했어요. 잠시 후 다시 시도해 주세요.',429);
        if(error.stage==='timeout')throw new InputError('Martin 응답 시간이 초과됐어요. 입력은 유지됩니다.',504);
        if(error.stage==='selection')throw new InputError('Martin 응답에서 정리 항목을 읽지 못했어요. 입력은 유지됩니다.',502);
        throw new InputError('Martin 정리에 실패했어요. 입력 내용은 유지됩니다. 다시 시도해 주세요.',502);
      }
    }
    if(path==='/api/briefing/ai')throw new InputError('업무 현황은 AI 어시스턴트에 물어보세요.',410);
    if(path==='/api/ai/test'&&request.method==='POST'){
      if(!cloudflareAIAvailable(env))throw new InputError('서버에 Workers AI 토큰을 등록해 주세요.',503);
      try{
        const reply=await workersCompletion([{role:'user',content:'연결 테스트입니다. 연결 성공이라고만 답하세요.'}],env,fetchImpl,160);
        return json({reply});
      }catch(error){
        const describe = failure => {
          if (failure.upstreamStatus) return 'HTTP '+failure.upstreamStatus+(failure.code?' / '+failure.code:'');
          return {timeout:'시간 초과', fetch:'Cloudflare HTTP 응답 수신 전 실패', response:'응답 형식 오류', empty:'빈 모델 응답'}[failure.stage] || '서버 오류';
        };
        let classification = '성공';
        try {
          await testWorkersClassification(env,fetchImpl);
        } catch (failure) {
          classification = describe(failure);
        }
        const reason = error.paidRequired ? 'Cloudflare가 이 모델에 유료 플랜을 요구해요.' : 'Martin 연결 실패';
        throw new InputError(reason+' ('+describe(error)+') · DistilBERT '+classification,502);
      }
    }
    if(path==='/api/chat'&&request.method==='POST'){
      if(aiProcessingOff((await loadDesk(env,owner)).state.settings))throw new InputError('외부 AI 처리가 비활성화되어 있어요.',403);
      if(!cloudflareAIAvailable(env))throw new InputError('서버 AI 연결이 필요해요.',503);
      const {messages,action,customer_id,widget}=await parse(request) || {};
      if(action){
        const desk=await loadDesk(env,owner);
        const day=today(now);
        const state=aiReadableDesk(desk.state);
        const summary=briefing(state,now);
        const events=state.events.filter(e=>e.status==='scheduled'&&today(e.start_at)<=day&&today(new Date(Date.parse(e.end_at)-1))>=day);
        const tasks=state.tasks.filter(t=>t.status==='pending'&&t.due_at&&t.due_at<=day);
        const contacts=state.customers.filter(c=>c.contact_permission&&c.next_contact_at&&c.next_contact_at<=day)
          .sort((a,b)=>a.next_contact_at.localeCompare(b.next_contact_at));
        const lookup={
          schedule:()=>({facts:{일정:events.length,미완료:tasks.length},items:[...events.slice(0,8),...tasks.slice(0,8)].map(row=>row.title)}),
          contacts:()=>({facts:{연락예정:contacts.length,기한경과:contacts.filter(c=>c.next_contact_at<day).length},items:contacts.slice(0,12).map(c=>c.name+' · '+c.next_contact_at)}),
          briefing:()=>({facts:{일정:events.length,업무:tasks.length,연락예정:contacts.length},items:summary.sources.slice(0,8).map(row=>row.title)}),
          consultation:()=>{
            const customer=state.customers.find(c=>c.id===customer_id);
            if(desk.state.customers.find(c=>c.id===customer_id)?.ai_processing_denied===true)throw new InputError('개인정보 처리 거부 기록이 있어 조회할 수 없어요.',403);
            if(!customer)throw new InputError('고객을 선택해 주세요.',404);
            const facts=consultationSignals(state,customer,day);
            if(!facts.count)throw new InputError('저장된 상담 기록이 없어요.');
            return {facts,items:[]};
          },
        };
        if(!Object.hasOwn(lookup,action))throw new InputError('지원하지 않는 요청입니다.');
        const {facts,items}=lookup[action]();
          try{
          const content='이 자료를 실제 업무 기준으로 간결하게 요약해 주세요. pending은 확인된 완료 없음, materials는 자료 준비, checked는 확인 완료입니다. 새로운 사실, 이름, 추천 상품을 만들지 마세요. '+JSON.stringify({action,facts});
          const generate=()=>chatReply([{role:'user',content}],env,fetchImpl,widget===true?{stream:true}:undefined);
          if(widget===true&&action==='briefing')return json({widget:await widgetBriefing(env,owner,day,now,generate)});
          return json({reply:await generate(),items});
        }catch(error){if(error instanceof WidgetError)throw new InputError(error.message,error.status);
          if(widget===true)console.warn('DAYLINE widget briefing failure',{stage:error.stage??null,status:error.upstreamStatus??null});
          throw new InputError('AI 응답을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.',502);}
      }
      if(!Array.isArray(messages)||!messages.length||messages.length>9||
        messages.some((m,i)=>m?.role!==(i%2?'assistant':'user')||typeof m.content!=='string'||!m.content.trim()||m.content.length>2000)||
        messages.at(-1).role!=='user')throw new InputError('대화 형식을 확인해 주세요.');
      const {state}=await loadDesk(env,owner);
      const identifiers=[...new Set(state.customers.flatMap(c=>[c.name,c.phone]).filter(Boolean))].sort((a,b)=>b.length-a.length);
      const clean=content=>{
        for(const term of identifiers)content=content.replaceAll(term,'[비공개]');
        if(health.test(content))return '[건강정보 제외]';
        return localText(content).replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'[이메일]')
          .replace(/(?:\d[ .-]*){7,}/g,'[번호]');
      };
      try{return json({reply:await chatReply(messages.slice(-5).map(({role,content})=>({role,content:clean(content)})),env,fetchImpl)});}
      catch{throw new InputError('AI 응답을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.',502);}
    }
    let desk=await loadDesk(env,workspace);
    if(path==='/api/guest-import'&&request.method==='POST'){
      const result=await importGuest(env,owner,desk,await parse(request,9500000),now);
      return json(pack(result.state,result.version,env));
    }
    if(consultationQA&&!desk.version){
      const synthetic=syntheticMartinDesk().state;
      try{await persist(env,workspace,desk,{...desk.state,customers:synthetic.customers},now);}
      catch(e){if(!(e instanceof Conflict))throw e;}
      desk=await loadDesk(env,workspace);
    }
    if(path==='/api/state'&&request.method==='GET')return json(pack(desk.state,desk.version,env));
    if(path!=='/api/action'||request.method!=='POST')throw new InputError('지원하지 않는 요청입니다.',404);
    const input=await parse(request);
    if(!Number.isSafeInteger(input?.version)||!input?.command)throw new InputError('버전과 작업을 확인해 주세요.');
    if(input.version!==desk.version)throw new Conflict();
    if(input.command.op==='external-ai-policy'){
      if(consultationQA)throw new InputError('운영 계정 설정에서 관리해 주세요.',403);
      const data=input.command.data;
      if(typeof data?.enabled!=='boolean')throw new InputError('외부 AI 처리 상태를 확인해 주세요.');
      const next=structuredClone(desk.state);
      const previous=next.settings.external_ai;
      const settings={...previous,enabled:data.enabled,updatedAt:now.toISOString()};
      if(data.enabled){
        const {basis,transferBasis,sensitiveBasis='',expiresAt}=data;
        if(data.authorized!==true||![basis,transferBasis].every(value=>typeof value==='string'&&value.trim()&&value.length<=200)||
           typeof sensitiveBasis!=='string'||sensitiveBasis.length>200||typeof expiresAt!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(expiresAt)||
           !(Date.parse(expiresAt+'T23:59:59+09:00')>+now))
          throw new InputError('승인 근거와 유효기간, 승인 범위를 확인해 주세요.');
        const eligible=next.customers.filter(mayUseCustomer).map(c=>c.id);
        const customerIds=data.allCustomers===true?eligible:[...new Set(Array.isArray(data.customerIds)?data.customerIds:[])];
        if(customerIds.some(id=>!eligible.includes(id))||(!customerIds.length&&data.prospective!==true))
          throw new InputError('외부 처리가 승인된 고객을 선택해 주세요.');
        Object.assign(settings,{basis:basis.trim(),transferBasis:transferBasis.trim(),sensitiveBasis:sensitiveBasis.trim(),
          expiresAt:expiresAt+'T23:59:59+09:00',customerIds,prospective:data.prospective===true});
      }
      next.settings.external_ai=settings;
      const version=await persist(env,owner,desk,next,now);
      return json(pack(next,version,env));
    }
    let command=input.command;
    if(!['save','delete','import','settings','seed','approve','generate'].includes(command.op))throw new InputError('지원하지 않는 작업입니다.');
    if(consultationQA&&(command.type!=='consultations'||!['save','delete'].includes(command.op)))
      throw new InputError('가상 환경에서는 상담 기록만 수정할 수 있어요.',403);
    if(command.op==='save'&&command.type==='consultations'){
      const old=desk.state.consultations.find(row=>row.id===command.id);
      const data={...command.data};
      const hash=await consultationFingerprint({...old,...data});
      delete data.analysis;
      if(typeof data.analysisToken==='string'){
        const customerId=(data.customer_id??old?.customer_id)||'meeting:'+(data.event_id??old?.event_id);
        let analysis;
        try{analysis=await open(await keyFor(env.DAYLINE_DATA_KEY),workspace,{kind:'consultation-analysis',id:customerId,payload:data.analysisToken});}
        catch{throw new InputError('분석 결과를 확인할 수 없어요. 다시 요약하거나 원문만 저장해 주세요.');}
        if(!validAnalysis(analysis)||analysis.source_hash!==hash)throw new InputError('최신 상담 원문으로 다시 요약해 주세요.');
        data.analysis=analysis;
      }else if(old?.analysis)data.analysis={...old.analysis,stale:old.analysis.source_hash!==hash};
      delete data.analysisToken;
      command={...command,data};
    }
    let approvedContext;
    if(command.op==='generate'){
      if(command.data?.consent===true){
        const customer=desk.state.customers.find(row=>row.id===command.data.customer_id);
        const policy=externalDataPolicy(env,owner,'draft',now,desk.state.settings);
        if(policy.configured)approvedContext=await approvedCustomerContext(policy,desk.state,customer,today(now));
        if(!cloudflareAIAvailable(env)||(!approvedContext&&!limitedDataAllowed(desk.state)))throw new InputError('Cloudflare AI 연결과 사용 동의를 확인해 주세요.',503);
        }
      try{command={op:'draft',data:await generateDraft(desk.state,command.data,env,fetchImpl,approvedContext)};}catch(e){throw new InputError(e.message);}
    }
    let state;
    try{state=apply(desk.state,command,now,{approvedDraft:Boolean(approvedContext)});}catch(e){throw new InputError(e.message);}
    if(new TextEncoder().encode(JSON.stringify(state)).length>8000000)throw new InputError('업무 공간 용량 8MB에 도달했습니다. 내보낸 뒤 오래된 기록을 정리해 주세요.',413);
    const version=await persist(env,workspace,desk,state,now);
    return json(pack(state,version,env));
  }catch(error){
    if(error instanceof Conflict)return json({error:'다른 화면에서 기록이 변경되었습니다. 새로고침 후 다시 시도해 주세요.'},409);
    if(error instanceof InputError||[400,403,409,429,502,503].includes(error.status))return json({error:error.message},error.status);
    console.error('DAYLINE operation failed',error.name);
    return json({error:'업무 기록을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'},500);
  }
}
