import {health,localText} from './martin-privacy.js';

const safeValue=/^(?:C\d+|\d{4}-\d{2}-\d{2}|\d{2}:\d{2}(?:–(?:\d{4}-\d{2}-\d{2} )?\d{2}:\d{2})?|\d{2}:\d{2} 시작|시간 미정|만 \d{1,3}세|보험료 [\d,]+원|(?:계약일|만료일|갱신일|마지막 연락일|다음 연락 예정일|계약 갱신일) \d{4}-\d{2}-\d{2}|여성|남성|종일|월납|예정|완료|취소|미완료|높음|보통|낮음|일반|고객|상담|계약|후속 연락|계약 성사|검토 중|추가 상담 필요|계약 거절|미팅 취소|미등록)$/u;
const blocked=/주민등록|여권|계좌\s*번호|카드\s*번호|전화번호|연락처|비밀번호|인증|토큰|api[ _-]*(?:key|token)/iu;

export function groundedContext(detail){
  const values=new Map();
  const ids=new Set(detail.refs.map(ref=>ref.alias));
  const data=detail.data.split('\n').filter(Boolean).slice(0,100).map(line=>line.split(' · ').map(value=>{
    if(health.test(value)||blocked.test(value))return '[보호 항목 제외]';
    if(/^보험료 [\d,]+원$/.test(value))return '보험료 '+Number(value.replace(/[^\d]/g,'')).toLocaleString('ko-KR')+'원';
    if(safeValue.test(value)&&(!/^C\d+$/.test(value)||ids.has(value)))return value;
    const cleaned=localText(value);
    if(!cleaned||/\[(?:비공개|건강정보|인증)/.test(cleaned))return '[보호 항목 제외]';
    const slot='REF'+(values.size+1)+'END';
    values.set(slot,cleaned);
    return slot;
  }));
  return {data,values};
}

export function validateReply(raw,detail,values,{approved=[],reviewedHealth=false}={}){
  const aliases=new Set(detail?.refs.map(ref=>ref.alias));
  let output=localText(raw,reviewedHealth);
  if(detail){
    const dates=new Set([...(detail.data+' '+JSON.stringify(approved)).matchAll(/\d{4}-\d{2}-\d{2}/g)].map(m=>m[0]));
    output=output.replace(/\d{4}-\d{2}-\d{2}/g,date=>dates.has(date)?date:'[날짜 미확인]');
    output=output.replace(/\bC\d+\b/g,alias=>aliases.has(alias)?alias:'[고객 미확인]');
    output=output.replace(/\bREF\d+END\b/g,slot=>values?.get(slot)||'[항목 미확인]');
  }
  return output;
}
