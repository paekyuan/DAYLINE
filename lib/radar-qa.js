// Synthetic QA is constructed in memory. Neither the request nor the fixture
// can select an owner, a production customer or a consultation to transmit.
import {analyzeRadar} from './radar.js';
import {initialState} from './domain.js';
export function syntheticMartinDesk(day='2026-12-04'){
  const state=initialState(),customer_id='synthetic';
  state.customers.push({id:customer_id,name:'김민정',contracts:[{id:'contract',renewal:'2026-12-07'}]});
  state.consultations.push({id:'note',customer_id,date:'2026-12-02',summary:'김민정 고객은 현재 보험료와 보장이 어떻게 달라지는지 한눈에 보고 싶다고 했어요. 12월 3일까지 보험료 비교표를 보내기로 했지만 전송 여부는 아직 확인되지 않았어요. 같은 날 요청받은 주소 변경은 접수를 마쳤어요.'});
  state.tasks.push({id:'finished',title:'주소 변경 접수',status:'done',customer_id,due_at:'2026-12-03'});
  return {state,day};
}
export async function radarProbe(env,fetchImpl,scenario='baseline',savedConsultations=[]){
  const {state}=syntheticMartinDesk(),customer_id=state.customers[0].id;
  if(savedConsultations.length)state.consultations=savedConsultations;
  if(scenario==='renewal')state.consultations.push({id:'renew',customer_id,date:'2026-12-03',summary:'고객에게 12월 7일 보험 갱신 전에 12월 4일 안내 전화를 하기로 했고 캘린더 등록은 아직 하지 않았다.'});
  if(scenario==='followup')state.consultations.push({id:'proof',customer_id,date:'2026-12-04',summary:'보험료 비교표 전송 완료. 고객이 수신 확인했다.'});
  if(scenario==='elapsed'){
    state.consultations=[];state.tasks=[{id:'open',customer_id,title:'요청서 접수',due_at:'2026-12-05',status:'pending'}];
  }
  const date=scenario==='elapsed'?'2026-12-08':'2026-12-04';
  const customer=state.customers[0];
  const records=[{kind:'customers',id:customer.id,name:customer.name},
    ...customer.contracts.map(row=>({kind:'contracts',...row})),
    ...state.consultations.map(({analysis,...row})=>({kind:'consultations',...row,...(analysis&&!analysis.stale?{analysis}:{})})),
    ...state.tasks.map(row=>({kind:'tasks',...row}))].map((row,index)=>({ref:'R'+(index+1),...row}));
  let usage,raw;
  try{
    const result=await analyzeRadar({env,fetchImpl,date,records,memory:[],processed:[],observe:value=>usage=value,inspectSynthetic:text=>raw=text});
    return {scenario,date,records,result,usage};
  }catch(e){if(raw)return {scenario,date,records,validationError:e.message,syntheticModelOutput:raw,usage};throw e;}
}
