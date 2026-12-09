import {localText} from './martin-privacy.js';
import {limitedPhraseAllowed} from './ai-data-policy.js';
import {workersCompletion} from './services.js';

// Only fixed vocabulary labels and ordinal references cross the provider boundary.
const vocabulary=[
 ['policy_insurer','보험사',/DB손해보험|삼성화재|현대해상|KB손해보험|한화생명|삼성생명|교보생명/gu],
 ['policy_category','보험 종류',/종합보험|실손보험|자동차보험|연금보험|종신보험/gu],
 ['policy_premium','납입 보험료',/(?:월\s*)?보험료(?:가|는|는 월)?\s*([\d,]+\s*(?:만\s*[\d,]*\s*천?|천)?\s*원)/gu],
 ['next_contact_at','다음 연락일',/(\d{4}-\d{2}-\d{2})\s*(?:에\s*)?(?:다시\s*)?(?:연락|전화)/gu]
];
const registrationDates=[
 ['policy_expires','만료 예정일','(?:계약\\s*)?만료(?:\\s*예정)?(?:일)?'],
 ['policy_renewal','갱신 예정일','(?:계약\\s*)?갱신(?:\\s*예정)?(?:일)?'],
 ['last_contact_at','최근 연락일','(?:최근|마지막)\\s*(?:연락|통화)(?:일)?'],
 ['next_contact_at','다음 연락 예정일','(?:다음\\s*연락(?:\\s*예정)?(?:일)?|다시\\s*연락|연락\\s*예정일)']
];
const numericDate='(\\d{4})[-./년]\\s*(\\d{1,2})[-./월]\\s*(\\d{1,2})(?:일)?';
const registrationDatePatterns=registrationDates.flatMap(([field,label,keyword])=>[
 [field,label,new RegExp(keyword+'\\s*(?:은|는|이|가)?\\s*[:=]?\\s*'+numericDate,'gu')],
 [field,label,new RegExp(numericDate+'\\s*(?:에|이|가)?\\s*'+keyword,'gu')]
]);
function registrationCandidates(sentence){
 const facts=[];
 for(const [field,label,pattern] of vocabulary.slice(0,2)){
  for(const match of sentence.matchAll(pattern))facts.push({field,label,value:match[0]});
 }
 for(const [field,label,pattern] of registrationDatePatterns){
  for(const [,year,month,day] of sentence.matchAll(pattern)){
   const value=[year,month.padStart(2,'0'),day.padStart(2,'0')].join('-');
   const instant=Date.parse(value+'T00:00:00Z');
   if(Number.isFinite(instant)&&new Date(instant).toISOString().slice(0,10)===value)facts.push({field,label,value});
  }
 }
 for(const [field,label,pattern] of [
  ['policy_insurer','보험사',/^보험사\s*[:：]\s*(.+)$/u],
  ['policy_category','보험 종류',/^보험\s*종류\s*[:：]\s*(.+)$/u]
 ]){
  const value=sentence.match(pattern)?.[1]?.trim();
  if(value&&!facts.some(fact=>fact.field===field))facts.push({field,label,value});
 }
 const note=sentence.match(/^(?:고객\s*)?메모\s*[:：]\s*(.+)/u)?.[1];
 if(note||(!facts.length&&!/^(?:보험사|보험\s*종류|만료(?:\s*예정)?일|갱신(?:\s*예정)?일|최근 연락일|다음 연락 예정일|고객 메모|메모|보험료|계약 상태|관심사|상담 기록)(?:\s*[:：]|\s*$)/u.test(sentence))){
  const signals=['선호','요청','비교','자료','문자','전화','문의','방문'].filter(word=>sentence.includes(word));
  facts.push({field:'notes',label:'고객 메모',value:note||sentence,signals});
 }
 return facts;
}
export function candidates(text,{registration=false,reviewed=false}={}){
 const out=[];
 for(const sentence of text.normalize('NFKC').split(/[\n。!?]+|(?<=다)\.\s*|(?<=요)\.\s*/u)){
  const s=sentence.trim();
  if(!s||(!reviewed&&!limitedPhraseAllowed(s)))continue;
  if(registration){out.push(...registrationCandidates(s));continue}
  for(const [field,label,pattern] of vocabulary)
   for(const hit of s.matchAll(pattern))out.push({field,label,value:hit[1]||hit[0]});
  const classified=/요청|희망|원하|알아봐/.test(s)?['visit_requests','고객 요청']: /상담|비교|보험료/.test(s)?['visit_summary','상담 내용']: /연락|문자|통화/.test(s)?['contact_content','연락 내용']:['notes','고객 메모'];
  const signals=['보험료','부담','비교','견적','요청','갱신','후속','연락','문자','상담','희망','예정','가입','자료','전달','문의','미확정'].filter(word=>s.includes(word));
  out.push({field:classified[0],label:classified[1],value:s,signals});
 }
 return [...new Map(out.map(fact=>[JSON.stringify([fact.field,fact.value]),fact])).values()].slice(0,80);
}
const fields={상담:'visit_summary',요청:'visit_requests',연락:'contact_content',메모:'notes'};
const guidance='고객 등록용 단서를 분석하세요. 중요한 항목 번호를 선택하고 상담, 요청, 연락, 메모로 분류하세요. 구조화 항목은 유지하세요. 새로운 사실은 추가하지 마세요. JSON 배열 [{"번호":0,"분류":"상담"}]을 반환하세요. 분류를 모르면 번호만 적어도 됩니다.';

function parseSelection(raw,count){
 const payloads=[raw,...Array.from(raw.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi),m=>m[1])];
 // An array with a trailing explanation still has a valid JSON prefix.
 for(const match of raw.matchAll(/\]/g)) {
  const start=raw.lastIndexOf('[',match.index);
  if(start>=0)payloads.push(raw.slice(start,match.index+1));
 }
 for(const payload of payloads){
  let parsed;
  try{parsed=JSON.parse(payload)}catch{continue}
  const rows=Array.isArray(parsed)?parsed:parsed?.items;
  if(!Array.isArray(rows))continue;
  const valid=rows.flatMap(row=>{
   const id=typeof row==='object'?row?.번호:row;
   const number=typeof id==='string'&&/^\d{1,2}$/.test(id)?Number(id):id;
   return Number.isInteger(number)&&number>=0&&number<count?[{number,category:row?.분류,summary:row?.요약}]:[];
  });
  if(valid.length||!rows.length)return valid;
 }
 const labelled=Array.from(raw.matchAll(/^\s*(?:[-*]\s*)?(?:번호\s*)?(\d{1,2})\s*[:.)-]\s*(상담|요청|연락|메모)\s*$/gm),match=>({number:Number(match[1]),category:match[2]})).filter(row=>row.number<count);
 if(labelled.length)return labelled;
 throw Object.assign(new Error('Unrecognized selection'),{stage:'selection'});
}

export async function organize(text,env,fetchImpl,onAttempt,{registration=false,approvedText}={}){
 const facts=candidates(text,{registration,reviewed:approvedText!==undefined});
 if(!facts.length)return [];
 const catalog=facts.map(({label,signals},i)=>({번호:i,종류:label,단서:signals||[]}));
 const messages=[{role:'system',content:registration?'신규 고객 등록에 필요한 구조화 항목과 보관할 메모의 번호를 선택하세요. 메모는 업무에 도움이 되는 것만 고르세요. 새로운 값이나 분류명을 작성하지 마세요. JSON 숫자 배열 [0,1]만 반환하세요.':guidance},{role:'user',content:JSON.stringify(approvedText===undefined?catalog:{원문:approvedText,항목:catalog})}];
 let selections;
 try{
  const raw=await workersCompletion(messages,env,fetchImpl,1000,onAttempt,{stream:true,disableThinking:true});
  selections=parseSelection(raw,facts.length);
 }catch(error){
  if(!['empty','response','selection'].includes(error.stage)&&!error.unsupportedUsage)throw error;
  const raw=await workersCompletion(messages,env,fetchImpl,1000,onAttempt,{disableThinking:true});
  selections=parseSelection(raw,facts.length);
 }
 // Explicit values extracted locally are safe to present for review even if
 // Gemma only selected the corresponding consultation sentence.
 if(selections.length){
  selections.push(...facts.flatMap((fact,number)=>fact.signals?[]:[{number}]));
 }
 const seen=new Set(),items=[];
 for(const {number,category,summary} of selections){
  if(seen.has(number))continue;
  seen.add(number);
  const fact=facts[number];
  const classified=!registration&&fact.signals&&typeof category==='string'&&Object.hasOwn(fields,category);
  const hint=typeof summary==='string'?summary.trim():'';
  items.push({
   field:classified?fields[category]:fact.field,
   label:classified?category:fact.label,
   value:fact.value,
   hint:fact.signals?.length&&hint.length<=60&&!/[0-9]/.test(hint)&&localText(hint)===hint?hint:''
  });
 }
 return items;
}
