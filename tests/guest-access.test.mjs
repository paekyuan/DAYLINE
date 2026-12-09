import test from 'node:test';
import assert from 'node:assert/strict';
import {handleApi} from '../lib/api.js';
import {initialState} from '../lib/domain.js';
import {openDatabase} from '../portable/db.mjs';

const now = new Date('2026-12-08T03:00:00Z');
const request = (path, owner, body) => new Request('https://dayline.test'+path, {
  method:body === undefined ? 'GET' : 'POST',
  headers:{'Content-Type':'application/json',...(owner ? {'oai-authenticated-user-id':owner} : {})},
  body:body === undefined ? undefined : JSON.stringify(body),
});

test('anonymous requests cannot contact AI or access account state', async () => {
  for (const path of ['/api/ai/test','/api/chat','/api/chat/sessions','/api/chat/qa/sessions',
    '/api/radar','/api/radar/qa','/api/martin/work-analysis','/api/martin/images','/api/martin/image-schedules',
    '/api/action','/api/consultation/analyze','/api/consultation-qa/analyze','/api/briefing/ai',
    '/api/customer-intake','/api/guest-import','/api/widgets?id=briefing']) {
    const response = await handleApi(request(path, null, {}), {}, now, () => assert.fail('provider called'));
    assert.equal(response.status, 401, path);
  }
  assert.equal((await handleApi(request('/api/state'), {}, now)).status, 401);
});

test('guest transfer preserves member records and settings, imports widgets, and tolerates retries', async t => {
  const env = {DB:openDatabase(':memory:'), DAYLINE_DATA_KEY:'2'.repeat(64)};
  t.after(() => env.DB.close());
  const call = async (path, owner, body) => {
    const response = await handleApi(request(path, owner, body), env, now);
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    return response.json();
  };
  const first = await call('/api/action','member',{
    version:0,command:{op:'save',type:'customers',data:{name:'Member record'}},
  });
  await call('/api/action','member',{version:first.version,command:{op:'settings',data:{industry:'Member industry'}}});
  await call('/api/widgets?id=note','member',{revision:0,value:{text:'Member note'}});
  const state = initialState();
  state.customers = [{id:first.state.customers[0].id,name:'Guest collision'}, {id:'guest-customer', name:'Guest alias',favorite:true}];
  state.consultations = [{id:'guest-note',customer_id:'guest-customer',date:'2026-12-08',summary:'Request for project materials'}];
  state.tasks = [{id:'guest-task',title:'Prepare materials',customer_id:'guest-customer'}];
  state.settings.industry = 'Guest industry';
  state.settings.dashboard_mode = 'overview';
  const payload = {id:crypto.randomUUID(),version:3,state,widgets:{
    note:{value:{text:'Guest note'}},'layout-v3':{value:{version:3,widgets:[]}},
  }};
  await call('/api/guest-import','member',payload);
  const result = await call('/api/guest-import','member',payload);
  assert.equal(result.state.customers.find(row=>row.id===first.state.customers[0].id).name,'Member record');
  assert.equal(result.state.customers.find(row=>row.id==='guest-customer').favorite,true);
  assert.equal(result.state.consultations.length,1);
  assert.equal(result.state.tasks.length,1);
  assert.equal(result.state.settings.industry,'Member industry');
  assert.equal(result.state.settings.dashboard_mode,'overview');
  assert.equal((await call('/api/widgets?id=note','member')).value.text,'Member note');
  assert.deepEqual((await call('/api/widgets?id=layout-v3','member')).value,{version:3,widgets:[]});
  assert.equal((await call('/api/state','other')).state.customers.length,0);
});
