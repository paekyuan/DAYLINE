export const health=/건강(?!보험)|질병|병명|병력|진단|질환|환자|수술|복용|처방|투약|약물|항암|입원|통원|치료|임신|장애|혈액형|우울증|당뇨|혈압|골절|알레르기|천식|심근경색|뇌졸중|통증|두통|폐렴|감염|검진|검사\s*결과|(?:위|간|폐|유방|대장|갑상선)암|cancer|diagnos|medical|diabet|surgery|medication|patient|HIV/iu;
const secret=/비밀번호|패스워드|인증(?:정보|코드|번호)|api[ _-]*(?:key|token)|토큰|bearer|secret|password|카카오톡|카톡|개인\s*연락처|아이디\s*[:=]/iu;
export function localText(value,includeHealth=false){
  return String(value??'').normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/g,'').split(/((?<=[.!?。])\s+|[\n;·]+)/).map(part=>{
    if(secret.test(part))return '[인증·연락 정보 제외]';
    if(!includeHealth&&health.test(part))return '[건강정보 제외]';
    return part.replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}|https?:\/\/\S+|\b(?:sk|ghp|gho|xoxb)[-_][\w-]+|\b[a-z\d_-]{32,}\b|\d{6}[ -]?[1-8]\d{6}|(?:\+?82[ .()-]*)?0?1[016789][ .()-]*\d{3,4}[ .()-]*\d{4}|0\d{1,2}[- .)]?\d{3,4}[- .]?\d{4}|\b\d{7,}\b/giu,'[비공개]');
  }).join('').trim();
}
