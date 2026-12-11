import {limitedDataAllowed} from './ai-data-policy.js';
export const meetingOutcomes=['계약 성사','검토 중','추가 상담 필요','계약 거절','미팅 취소','기타'];
const consultationAnalysisKeys=['customer_requests','consultation_and_promises','reference_notes'];
const editable = ['customers', 'consultations', 'events', 'tasks'];
const tables = [...editable, 'message_drafts', 'briefings'];
const limits = { customers: 5000, consultations: 20000, events: 10000, tasks: 20000, message_drafts: 10000, briefings: 730 };

function fail(message) { throw new Error(message); }

// Each command uses a fresh cloned state. Indexes follow the array identity,
// so filtering/deletion naturally discards the old index.
const indexes = new WeakMap();
function indexFor(rows) {
  let index = indexes.get(rows);
  if (!index) {
    index = new Map(rows.map((row, position) => [row.id, position]));
    indexes.set(rows, index);
  }
  return index;
}
function lookup(rows, id) {
  return rows[indexFor(rows).get(id)];
}

function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('입력 형식을 확인해 주세요.');
  return value;
}

function string(value, name, max = 250, required = false) {
  if (value == null) value = '';
  if (typeof value !== 'string' || value.length > max) fail(name + ' 입력 길이나 형식을 확인해 주세요.');
  const result = value.trim();
  if (required && !result) fail(name + ' 항목을 입력해 주세요.');
  return result;
}

function flag(value, fallback = false) {
  if (value == null) return fallback;
  if (typeof value !== 'boolean') fail('동의 또는 설정 값이 올바르지 않습니다.');
  return value;
}

function list(value) {
  if (typeof value === 'string') value = value.split(',');
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 30) fail('목록은 30개까지 입력할 수 있습니다.');
  return [...new Set(value.map(item => string(item, '목록', 80)).filter(Boolean))];
}

function option(value, allowed, fallback) {
  if (value == null || value === '') return fallback;
  if (!allowed.includes(value)) fail('선택한 값이 올바르지 않습니다.');
  return value;
}

function identifier(value) {
  if (typeof value !== 'string' || Object.hasOwn(Object.prototype, value) || !/^[a-zA-Z0-9_-]{1,80}$/.test(value)) fail('기록 식별자가 올바르지 않습니다.');
  return value;
}

function day(value, required = false) {
  if ((value == null || value === '') && !required) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail('날짜를 확인해 주세요.');
  const time = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(+time) || time.toISOString().slice(0, 10) !== value) fail('존재하는 날짜를 선택해 주세요.');
  return value;
}

function instant(value) {
  if (typeof value !== 'string') fail('일시를 입력해 주세요.');
  const parsed = /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/.exec(value);
  if (!parsed) fail('일시 형식이 올바르지 않습니다.');
  day(parsed[1], true);
  return new Date(parsed[2] ? value : value + '+09:00').toISOString();
}

export function today(now = new Date()) {
  return new Date(+new Date(now) + 9 * 3600000).toISOString().slice(0, 10);
}

export function initialState() {
  return {
    customers: [], consultations: [], events: [], tasks: [], message_drafts: [], briefings: [],
    settings: { dashboard_mode: 'widgets', industry: '', topics: [], briefing_time: '09:00', notifications: true, ai_consent: false }
  };
}

function settings(current, patch) {
  const value = { ...current, ...object(patch) };
  if (typeof value.briefing_time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.briefing_time)) fail('브리핑 시각을 확인해 주세요.');
  return {
    dashboard_mode: value.dashboard_mode==='overview'?'overview':'widgets',
    industry: string(value.industry, '업종', 80), topics: list(value.topics),
    briefing_time: value.briefing_time, notifications: flag(value.notifications), ai_consent: flag(value.ai_consent),
    ...(current.external_ai?{external_ai:current.external_ai}:{})
  };
}

function customerId(state, id, required) {
  if ((id == null || id === '') && !required) return null;
  if (!lookup(state.customers, identifier(id))) fail('연결할 고객을 확인해 주세요.');
  return id;
}

const contractFields=['insurer','product','category','status','signed','expires','renewal','premium','cycle','coverage','memo'];
function childRows(rows,fields){
  if(!Array.isArray(rows)||rows.length>500)fail('세부 기록 형식을 확인하세요.');
  const ids=new Set();
  return rows.map(row=>{
    const id=identifier(row.id);
    if(ids.has(id))fail('중복된 세부 기록입니다.');
    ids.add(id);
    return {id,...Object.fromEntries(fields.map(k=>[k,['signed','expires','renewal','date'].includes(k)?day(row[k]):string(row[k],k,2000)]))};
  });
}
function record(state, type, id, value) {
  if (type === 'customers') return {
    ...Object.fromEntries(['birth','registered'].filter(k=>value[k]!=null).map(k=>[k,day(value[k])])),
    ...Object.fromEntries(['gender','occupation','preferred'].filter(k=>value[k]!=null).map(k=>[k,string(value[k],k,100)])),
    ...(value.favorite!=null?{favorite:flag(value.favorite)}:{}),
    ...(value.contracts?{contracts:childRows(value.contracts,contractFields)}:{}),
    ...(value.contacts?{contacts:childRows(value.contacts,['date','channel','content'])}:{}),
    ...(value.updated_at?{updated_at:instant(value.updated_at)}:{}), id, name: string(value.name, '고객 이름', 100, true), phone: string(value.phone, '전화번호', 50) || null,
    status: string(value.status || '상담중', '상태', 40), interests: list(value.interests),
    notes: string(value.notes, '메모', 4000), contact_permission: flag(value.contact_permission),
    marketing_consent: flag(value.marketing_consent), last_contact_at: day(value.last_contact_at),
    next_contact_at: day(value.next_contact_at), renewal_at: day(value.renewal_at)
  };
  const event_id=type==='consultations'&&value.event_id?identifier(value.event_id):null;
  if(event_id&&!lookup(state.events,event_id))fail('연결할 일정을 확인해 주세요.');
  const customer_id = customerId(state, value.customer_id, type === 'consultations'&&!event_id);
  if (type === 'consultations') return {
    id, customer_id, date: day(value.date, true),
    ...(event_id?{event_id,meeting_result:lookup(state.events,event_id)?.visit&&!value.meeting_result?'':option(value.meeting_result,meetingOutcomes,'기타'),
      meeting_notes:string(value.meeting_notes,'미팅 참고사항',2000)}:{}),
    ...(value.created_at?{created_at:instant(value.created_at)}:{}),
    ...(value.updated_at?{updated_at:instant(value.updated_at)}:{}),
    ...(value.analysis?{analysis:{
      ...Object.fromEntries(consultationAnalysisKeys.map(key=>[key,(Array.isArray(value.analysis[key])?value.analysis[key].slice(0,16).map(line=>string(line,key,500,true)):[])])),
      analyzed_at:instant(value.analysis.analyzed_at),source_hash:string(value.analysis.source_hash,'분석 식별값',64),
      stale:value.analysis.stale===true
    }}:{}),
    channel: string(value.channel || '전화', '채널', 30),
    ...Object.fromEntries(['title','time','requests','next_date'].filter(k=>value[k]!=null).map(k=>[k,k==='next_date'?day(value[k]):string(value[k],k,2000)])),
    summary: (string(value.summary, '상담 내용', 4000, true), value.summary), next_action: string(value.next_action, '후속 조치', 1000)
  };
  const work=value.source_text!==undefined?{
    source_text:(string(value.source_text,'원문',5000,true),value.source_text),
    ...(value.organized?{organized:{title:string(value.organized.title,'정리 제목',200),
      body:(string(value.organized.body,'정리 내용',4000),value.organized.body??''),stale:value.organized.stale===true}}:{})
  }:{};
  const title = string(value.title, '제목', 200, true);
  const stamps=Object.fromEntries(['created_at','updated_at','completed_at'].filter(k=>value[k]).map(k=>[k,instant(value[k])]));
  if (type === 'tasks') return {
    id, customer_id, title, ...work, ...stamps, due_at: day(value.due_at), priority: option(value.priority, ['high','medium','low'], 'medium'),
    status: option(value.status, ['pending','done'], 'pending'), reason: string(value.reason, '해야 할 일', 1000)
  };
  const start_at = instant(value.start_at), end_at = instant(value.end_at);
  if (end_at <= start_at) fail('종료 시각은 시작 시각보다 늦어야 합니다.');
  const midnightRange=[start_at,end_at].every(at=>new Date(Date.parse(at)+32400000).toISOString().endsWith('T00:00:00.000Z'));
  const allDay=typeof value.all_day==='boolean'?value.all_day:midnightRange;
  if(allDay&&!midnightRange) fail('종일 일정은 한국 시간 자정을 기준으로 저장해 주세요.');
  const eventType=value.event_type || (customer_id?'customer':'general');
  if(!['general','customer','consultation','contract','followup'].includes(eventType)) fail('일정 유형을 확인해 주세요.');
  let visit;
  if(value.visit){
    const place=object(value.visit);
    if(allDay||value.start_only===true||value.time_unspecified===true)fail('방문 시작과 종료 시간을 직접 지정해 주세요.');
    const title=string(place.title,'방문 장소',180);
    const address=string(place.address,'방문 주소',240);
    if(!title&&!address)fail('방문 장소 또는 주소를 입력해 주세요.');
    const x=place.x,y=place.y;
    const point=Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x)<=180&&Math.abs(y)<=90?{x,y}:{};
    visit={title,address,...(place.purpose!=null?{purpose:string(place.purpose,'방문 목적',1000)}:{}),...point};
  }
  return { id, customer_id, title, ...work, ...stamps, ...(visit?{visit}:{}), ...(value.time_unspecified===true&&allDay?{time_unspecified:true}:{}), ...(value.start_only===true&&!allDay?{start_only:true}:{}), start_at, end_at, all_day:allDay, event_type:eventType, ...(value.notes?{notes:string(value.notes,'일정 참고사항',4000)}:{}), status: option(value.status, ['scheduled','done','cancelled'], 'scheduled') };
}

function canContact(state, customer_id, purpose) {
  const customer = lookup(state.customers, customer_id);
  if (!customer?.contact_permission) fail('연락에 동의한 고객만 문자를 준비할 수 있습니다.');
  if (purpose === 'marketing' && !customer.marketing_consent) fail('광고성 연락에 동의한 고객만 선택할 수 있습니다.');
}

function draft(state, id, value, now, importing = false, approvedDraft = false) {
  const customer_id = customerId(state, value.customer_id, true);
  const purpose = option(value.purpose, ['service','marketing'], 'service');
  canContact(state, customer_id, purpose);
  const mode = option(value.mode, ['ai','template'], 'template');
  if(!importing&&mode==='ai'&&!approvedDraft&&!limitedDataAllowed(state))fail('AI 전송 동의를 확인해 주세요.');
  return {
    id, customer_id, purpose, mode, body: string(value.body, '문자 초안', 3000, true),
    reason: string(value.reason, '작성 근거', 1000), status: 'draft',
    created_at: importing && value.created_at ? instant(value.created_at) : new Date(now).toISOString()
  };
}

function put(state, type, row) {
  const positions = indexFor(state[type]);
  const i = positions.get(row.id);
  if (i !== undefined) state[type][i] = row;
  else {
    if (state[type].length >= limits[type]) fail('기록 보관 한도를 초과했습니다.');
    positions.set(row.id, state[type].length);
    state[type].push(row);
  }
}

function invalidate(state, type, ids) {
  state.briefings = state.briefings.filter(b => !b.sources.some(src => src.type === type && ids.has(src.id)));
}

function save(state, type, id, value) {
  const old = lookup(state[type], id);
  if(type==='events'&&value.visit&&old?.visit?.purpose!=null&&value.visit.purpose===undefined){
    value={...value,visit:{...object(value.visit),purpose:old.visit.purpose}};
  }
  const row = record(state, type, id, value);
  if(type==='customers'&&(old?.ai_processing_denied===true||value.ai_processing_denied===true))row.ai_processing_denied=true;
  put(state, type, row);
  if (type === 'consultations') {
    const customer = lookup(state.customers, row.customer_id);
    if(customer&&(!customer.last_contact_at||customer.last_contact_at<row.date)&&row.meeting_result!=='미팅 취소')customer.last_contact_at=row.date;
    if(row.event_id){
      if(state.consultations.some(note=>note.id!==id&&note.event_id===row.event_id))fail('이 일정의 미팅 결과가 이미 있어요.');
      const event=lookup(state.events,row.event_id);
      event.customer_id=row.customer_id;
      if(customer){
        if(row.next_date)customer.next_contact_at=row.next_date;
      }
      if(row.meeting_result==='미팅 취소')event.status='cancelled';
      else event.status='done';
    }
  }
  if(type==='events'&&old&&old.customer_id!==row.customer_id){
    const meeting=state.consultations.find(note=>note.event_id===id);
    if(meeting)meeting.customer_id=row.customer_id;
  }
  if (type === 'customers' && old) {
    // Invalidate approvals and retained evidence on a changed permission.
    if (old.contact_permission && !row.contact_permission || old.marketing_consent && !row.marketing_consent) {
      state.message_drafts = state.message_drafts.filter(d => d.customer_id !== id || (row.contact_permission && (d.purpose !== 'marketing' || row.marketing_consent)));
    }
    if (old.contact_permission && !row.contact_permission) {
      invalidate(state, type, new Set([id]));
      for (const linked of ['consultations','events','tasks']) invalidate(state, linked, new Set(state[linked].filter(r => r.customer_id === id).map(r => r.id)));
    }
  }
}

function remove(state, type, id) {
  if (![...editable,'message_drafts'].includes(type)) fail('삭제할 수 없는 기록입니다.');
  if (!state[type].some(r => r.id === id)) fail('기록을 찾을 수 없습니다.');
  if(type==='events'&&state.consultations.some(row=>row.event_id===id))fail('미팅 결과가 연결된 일정은 상세 화면에서 취소할 수 있어요.');
  const drop = (key, ids) => {
    state[key] = state[key].filter(r => !ids.has(r.id));
    invalidate(state, key, ids);
  };
  drop(type, new Set([id]));
  if (type === 'customers') for (const key of ['consultations','events','tasks','message_drafts']) {
    drop(key, new Set(state[key].filter(r => r.customer_id === id).map(r => r.id)));
  }
}

export function briefing(state, now = new Date()) {
  const date = today(now);
  const customers = new Map(state.customers.map(c => [c.id, c]));
  const eligible = item => !item.customer_id || customers.get(item.customer_id)?.contact_permission;
  const rank = {high: 0, medium: 1, low: 2};
  const tasks = state.tasks.filter(t => eligible(t) && t.status === 'pending' && t.due_at && t.due_at <= date)
    .sort((a,b) => a.due_at.localeCompare(b.due_at) || rank[a.priority]-rank[b.priority] || a.id.localeCompare(b.id));
  const events = state.events.filter(e => eligible(e) && e.status === 'scheduled' && today(e.start_at) <= date && today(new Date(Date.parse(e.end_at)-1)) >= date)
    .sort((a,b) => a.start_at.localeCompare(b.start_at) || a.id.localeCompare(b.id));
  const customersDue = state.customers.filter(c => c.contact_permission && c.next_contact_at && c.next_contact_at <= date)
    .sort((a,b) => a.next_contact_at.localeCompare(b.next_contact_at) || a.id.localeCompare(b.id));
  const latest = new Map();
  for (const s of state.consultations) {
    if (s.date > date) continue;
    const prev = latest.get(s.customer_id);
    if (!prev || prev.date < s.date || (prev.date === s.date && prev.id < s.id)) latest.set(s.customer_id, s);
  }
  const taskSource = t => ({ type: 'tasks', id: t.id, title: t.title, reason: t.due_at + ' 기한' + (t.reason ? ' · '+t.reason : '') });
  const late = tasks.filter(t => t.due_at < date);
  const sources = [
    ...late.map(taskSource),
    ...events.map(e => ({ type: 'events', id: e.id, title: e.title, reason: '오늘 예정된 일정' })),
    ...tasks.filter(t => t.due_at === date).map(taskSource),
    ...customersDue.flatMap(c => {
      const s = latest.get(c.id);
      return [{ type:'customers', id:c.id, title:c.name+' 후속 연락', reason:c.next_contact_at+' 연락 예정' },
        ...(s?.next_action ? [{type:'consultations',id:s.id,title:s.next_action,reason:c.name+' · '+s.date+' 상담 후속 조치'}] : [])];
    })
  ];
  // Keep each encrypted snapshot readable within storage row and UI limits.
  // Counts still reflect all qualifying records in the workspace.
  const displayed = sources.slice(0, 100).map(source => ({
    ...source, title: source.title.slice(0, 200), reason: source.reason.slice(0, 240)
  }));
  const overflow = sources.length > displayed.length ? ' 근거 '+sources.length+'건 중 우선순위가 높은 100건을 표시합니다.' : '';
  return {
    id: 'b-' + date, date, created_at: new Date(now).toISOString(),
    summary: sources.length ? '기한이 지난 업무 '+late.length+'건, 오늘 일정 '+events.length+'건, 오늘 마감 업무 '+(tasks.length-late.length)+'건, 후속 연락 고객 '+customersDue.length+'명입니다.'+overflow : '오늘 확인할 기한 업무와 예정된 일정, 후속 연락이 없습니다.',
    task_ids: displayed.filter(item => item.type === 'tasks').map(item => item.id),
    event_ids: displayed.filter(item => item.type === 'events').map(item => item.id), sources: displayed
  };
}

function saveBrief(state, now) {
  const b = briefing(state, now);
  state.briefings = state.briefings.filter(old => old.date !== b.date);
  state.briefings.push(b);
  state.briefings.sort((a,b) => b.date.localeCompare(a.date));
  state.briefings.length = Math.min(state.briefings.length, limits.briefings);
}

function restoreBrief(state, value, now, budget) {
  const date = day(value.date, true);
  const stamp = instant(value.created_at);
  const message = '원본으로 확인할 수 없는 브리핑입니다. JSON에서 briefings 항목을 제외하고 다시 가져와 주세요.';
  if (value.id !== 'b-'+date || today(stamp) !== date || Date.parse(stamp) > +new Date(now)) fail(message);
  if (!Array.isArray(value.sources) || value.sources.length > 100) fail(message);
  const sourceKeys = ['type','id','title','reason'];
  const matches = b => b.created_at === stamp && b.summary === value.summary &&
    ['task_ids','event_ids'].every(k => Array.isArray(value[k]) && b[k].length === value[k].length &&
      b[k].every((id, i) => id === value[k][i])) &&
    b.sources.length === value.sources.length && b.sources.every((src, i) =>
      sourceKeys.every(k => src[k] === value.sources[i]?.[k]));
  const existing = lookup(state.briefings, value.id);
  if (existing && matches(existing)) return existing;
  budget.remaining -= editable.reduce((total, type) => total + state[type].length, 1);
  if (budget.remaining < 0) fail('브리핑 검증 범위를 초과했습니다. 원본 기록을 먼저 가져온 뒤 브리핑을 날짜별로 나눠 주세요.');
  const candidate = briefing(state, new Date(stamp));
  if (!matches(candidate)) fail(message);
  return candidate;
}

function importRows(state, data, now) {
  object(data);
  if (!tables.some(key => Object.hasOwn(data,key)) && !Object.hasOwn(data,'settings')) fail('가져올 데이터가 없습니다.');
  const budget = {remaining: 1000000};
  for (const key of ['customers','events','consultations','tasks','message_drafts','briefings']) {
    if (data[key] === undefined) continue;
    if (!Array.isArray(data[key]) || data[key].length > limits[key]) fail('가져오기 목록을 확인해 주세요.');
    const imported = new Set();
    for (const row of data[key]) {
      object(row);
      const id = row.id === undefined ? crypto.randomUUID() : identifier(row.id);
      if (imported.has(id)) fail('동일한 식별자가 중복되었습니다.');
      imported.add(id);
      if (editable.includes(key)) {
        if (key === 'customers') {
          const existing = lookup(state.customers, id);
          if (existing && ((!existing.contact_permission && row.contact_permission === true) ||
              (!existing.marketing_consent && row.marketing_consent === true))) {
            fail('가져온 고객이 현재 연락 동의와 충돌합니다. 고객 상세에서 동의를 직접 확인해 주세요.');
          }
        }
        save(state, key, id, row);
      }
      else if (key === 'message_drafts') put(state, key, draft(state, id, row, now, true));
      else put(state,key,restoreBrief(state,row,now,budget));
    }
  }
  if (data.settings !== undefined) state.settings = settings(state.settings, { ...object(data.settings), ai_consent: state.settings.ai_consent });
}

function seed(state, now) {
  if (editable.some(key => state[key].length) || state.message_drafts.length) fail('샘플은 기록이 비어 있는 작업 공간에서 사용할 수 있습니다.');
  importRows(state, {
    customers: [
      {id:'c1',name:'가상 고객 A',status:'상담중',interests:['서비스 견적'],contact_permission:true,last_contact_at:'2026-11-26',next_contact_at:'2026-11-30'},
      {id:'c2',name:'가상 고객 B',status:'기존 고객',contact_permission:true,next_contact_at:'2026-12-01'}
    ],
    consultations: [{id:'s1',customer_id:'c1',date:'2026-11-26',channel:'전화',summary:'견적 검토 중이며 추가 설명 요청',next_action:'견적 문의 확인'}],
    events:[{id:'e1',customer_id:'c2',title:'정기 상담',start_at:'2026-11-30T14:00:00+09:00',end_at:'2026-11-30T14:30:00+09:00',status:'scheduled'}],
    tasks:[{id:'t1',customer_id:'c1',title:'견적 후속 연락',due_at:'2026-11-30',priority:'high',status:'pending',reason:'고객이 추가 설명을 요청함'}]
  },now);
  if (state.briefings.some(b => b.date === today(now))) saveBrief(state, now);
}

export function apply(previous, command, now = new Date(), {approvedDraft=false}={}) {
  object(command);
  const state = structuredClone(previous);
  const {op, type, id, data} = command;
  switch (op) {
    case 'save': {
      if (type === 'message_drafts') {
        const d = state.message_drafts.find(r => r.id === identifier(id));
        if (!d) fail('문자 초안을 찾을 수 없습니다.');
        canContact(state,d.customer_id,d.purpose);
        d.body = string(object(data).body, '문자 초안', 3000, true);
        d.status = 'draft';
        break;
      }
      if (!editable.includes(type)) fail('저장할 수 없는 기록입니다.');
      object(data);
      const old = id ? state[type].find(r => r.id === identifier(id)) : undefined;
      if (id && !old) fail('수정할 기록을 찾을 수 없습니다.');
      const recordId=id||crypto.randomUUID();
      const stamp=now.toISOString();
      const consultationDates={created_at:old?.created_at||(!old?stamp:undefined),updated_at:stamp};
      if(type==='tasks'){
        const status=data.status??old?.status??'pending';
        consultationDates.completed_at=status==='done'?(old?.status==='done'?old.completed_at:stamp):null;
      }
      save(state,type,recordId,{...old,...data,...consultationDates,...(type==='customers'&&!old?{registered:today(now)}:{})});
      if(type==='customers'&&command.firstConsultation){
        save(state,'consultations',crypto.randomUUID(),{...object(command.firstConsultation),customer_id:recordId});
      }
      break;
    }
    case 'image-schedule': {
      if(!Array.isArray(data)||!data.length||data.length>20)fail('저장할 일정을 확인해 주세요.');
      for(const item of data){
        object(item);
        const eventId=identifier(item.id);
        const existing=state.events.find(event=>event.id===eventId||
          event.title.normalize('NFKC').replace(/\s+/g,'').toLowerCase()===item.title.normalize('NFKC').replace(/\s+/g,'').toLowerCase()&&
          event.start_at===instant(item.start_at));
        if(existing)continue;
        let linked=customerId(state,item.customer_id,false);
        if(!linked&&item.newCustomer){
          const names=state.customers.filter(customer=>customer.name.normalize('NFKC').replace(/\s+/g,'')===item.newCustomer.normalize('NFKC').replace(/\s+/g,''));
          if(names.length>1)fail('동명이인이 있어요. 연결할 고객을 직접 선택해 주세요.');
          linked=names[0]?.id;
          if(!linked){
            linked=crypto.randomUUID();
            save(state,'customers',linked,{name:item.newCustomer,registered:today(now)});
          }
        }
        save(state,'events',eventId,{...item,created_at:now.toISOString(),updated_at:now.toISOString(),customer_id:linked,event_type:linked?'customer':'general'});
      }
      break;
    }
    case 'delete': remove(state,type,identifier(id)); break;
    case 'seed': seed(state,now); break;
    case 'settings': state.settings = settings(state.settings,data); break;
    case 'brief': saveBrief(state,now); break;
    case 'import': importRows(state,data,now); break;
    case 'draft': put(state,'message_drafts',draft(state,crypto.randomUUID(),object(data),now,false,approvedDraft)); break;
    case 'approve': {
      const d = state.message_drafts.find(r => r.id === identifier(id));
      if (!d) fail('문자 초안을 찾을 수 없습니다.');
      canContact(state,d.customer_id,d.purpose);
      if (data?.body !== undefined) d.body = string(data.body,'문자 초안',3000,true);
      if (d.purpose === 'marketing' && (!d.body.startsWith('(광고)') || /\[\s*(상호명|연락처|무료\s*수신거부\s*방법)\s*\]/.test(d.body.normalize('NFKC')))) {
        fail('광고 표시와 상호명, 연락처, 무료 수신거부 안내를 확인해 주세요.');
      }
      d.status = 'approved';
      break;
    }
    default: fail('지원하지 않는 작업입니다.');
  }
  return state;
}
