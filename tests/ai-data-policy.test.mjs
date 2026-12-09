import test from 'node:test';
import assert from 'node:assert/strict';
import {externalDataPolicy,textFingerprint} from '../lib/ai-data-policy.js';

test('raw AI data requires matching owner, customer, purpose and exact reviewed value',async()=>{
  const customer={id:'customer',name:'가상 고객'};
  const original='  고객이 보험 보장 내용과 건강 상담을 문의했다.  ';
  const sha256=await textFingerprint(original);
  const now=new Date('2026-12-05T00:00:00Z');
  const grant={owner:'owner',customer:customer.id,recipient:'cloudflare-workers-ai',
    purposes:['consultation'],fields:['consultation','health','name'],basis:'TEST ordinary',
    transferBasis:'TEST transfer',sensitiveBasis:'TEST health',expiresAt:'2026-12-06T00:00:00Z',
    reviewedText:[{sha256,field:'consultation',sensitivity:'health'}]};
  const policy=(g=grant,owner='owner',purpose='consultation',time=now)=>externalDataPolicy(
    {DAYLINE_AI_DATA_POLICY:JSON.stringify([g])},owner,purpose,time);
  assert.equal(await policy().reviewedText(customer,'consultation',original),original);
  for(const p of [policy({...grant,sensitiveBasis:''}),policy(grant,'another'),policy(grant,'radar'),
    policy(grant,'owner','consultation',new Date('2026-12-07')),externalDataPolicy({},'owner','consultation',now)]){
    assert.equal(await p.reviewedText(customer,'consultation',original),undefined);
  }
  assert.equal(await policy().reviewedText(customer,'consultation',original.trim()),undefined);
  assert.equal(await policy().reviewedText({...customer,ai_processing_denied:true},'consultation',original),undefined);
  assert.equal(policy().structured(customer,'name',customer.name),customer.name);
  assert.equal(policy().structured(customer,'name','다른 고객'),undefined);
  for(const value of ['010-1234-5678','900101-1234567','비밀번호: hidden-value','API 키: hidden-value']){
    const review={sha256:await textFingerprint(value),field:'consultation',sensitivity:'ordinary'};
    assert.equal(await policy({...grant,reviewedText:[review]}).reviewedText(customer,'consultation',value),undefined);
  }
});

test('reviewed health context retains approved dates and phrases in chat output',async()=>{
  const {validateReply}=await import('../lib/chat-grounding.js');
  const approved=[{consultations:[{summary:'2027-01-08에 건강 상담을 요청함'}]}];
  const original='2027-01-08에 건강 상담을 요청했어요.';
  assert.equal(validateReply(original,{data:'',refs:[]},new Map(),{approved,reviewedHealth:true}),original);
  assert.equal(validateReply(original,{data:'',refs:[]},new Map(),{approved}),'[건강정보 제외]');
});

test('bulk scope covers new records for selected customers and is revocable',async()=>{
  const now=new Date('2026-12-05T00:00:00Z');
  const client={id:'approved',name:'검증 고객'};
  const external_ai={enabled:true,customerIds:['approved'],expiresAt:'2026-12-06T00:00:00Z'};
  const policy=(patch={},purpose='consultation')=>externalDataPolicy({},'owner',purpose,now,{external_ai:{...external_ai,...patch}});
  assert.equal(await policy().reviewedText(client,'consultation','새 보장 자료 요청'),'새 보장 자료 요청');
  assert.equal(await policy().reviewedText(client,'consultation','당뇨 치료 기록'),undefined);
  assert.equal(await policy({sensitiveBasis:'verified'}).reviewedText(client,'consultation','당뇨 치료 기록'),'당뇨 치료 기록');
  assert.equal(await policy({sensitiveBasis:'verified'},'draft').reviewedText(client,'consultation','당뇨 치료 기록'),undefined);
  assert.equal(await policy().reviewedText({...client,ai_processing_denied:true},'consultation','요청'),undefined);
  assert.equal(await policy().reviewedText(client,'notes','010-1234-5678'),undefined);
  assert.equal(await policy().reviewedText({id:'new-client'},'consultation','요청'),undefined);
  assert.equal(await policy({enabled:false}).reviewedText(client,'consultation','요청'),undefined);
  assert.equal(await policy({expiresAt:'2026-12-04T00:00:00Z'}).reviewedText(client,'consultation','요청'),undefined);
});
