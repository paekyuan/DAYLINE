import test from 'node:test';
import assert from 'node:assert/strict';
import {optics} from '../ui/liquid-glass.js';
import {execFileSync} from 'node:child_process';
test('browser module matches installed WebGL distribution and notices',()=>{
  execFileSync(process.execPath,['scripts/sync-glass.mjs','--check']);
  assert.ok(optics('clear','standard').blur<optics('regular','standard').blur);
});
import {defaults,validStyle,backgrounds,mesh,luminance} from '../ui/appearance-model.js';
import {accountThemeApi,accountThemeAttribute} from '../lib/account-theme.js';
import {openDatabase} from '../portable/db.mjs';

test('material optics scale independently from the five backgrounds',()=>{
  for(const key of Object.keys(backgrounds)){
    assert.ok(validStyle({...defaults,background:key}));
    assert.ok(mesh(key));
    assert.ok(luminance(key,70)<luminance(key,125));
  }
  for(const name of ['regular','clear']){
    const [a,b,c]=['soft','standard','strong'].map(x=>optics(name,x));
    for(const k of ['depth','specular','refraction'])assert.ok(a[k]<b[k]&&b[k]<c[k]);
    assert.ok(a.opacity>b.opacity&&b.opacity>c.opacity);
    assert.ok(c.opacity>0&&c.blur<a.blur);
  }
});
test('account style persists across sessions, isolates owners and survives turning off glass',async t=>{
  const DB=openDatabase(':memory:');t.after(()=>DB.close());
  const call=(owner,style,pin=owner)=>accountThemeApi(new Request('https://dayline.test/api/account/theme',{
    method:style?'POST':'GET',headers:{origin:'https://dayline.test','content-type':'application/json','x-dayline-account':pin},
    body:style?JSON.stringify({style}):undefined
  }),{DB},owner);
  const s={...defaults,glass:true,strength:'strong',background:'ocean'};
  assert.equal((await call('A',s)).status,200);
  assert.deepEqual((await (await call('A')).json()).style,s);
  assert.ok((await accountThemeAttribute(DB,'A')).includes(encodeURIComponent(JSON.stringify(s))));
  assert.equal((await call('B',s,'A')).status,409);
  assert.deepEqual(await (await call('B')).json(),{theme:'system'});
  for(const patch of [{background:'url(x)'},{strength:'custom'},{brightness:126},{blur:-1},{glass:'true'}])
    assert.equal((await call('A',{...s,...patch})).status,400);
  await call('A',{...s,glass:false});
  assert.deepEqual((await (await call('A')).json()).style,{...s,glass:false});
});

test('surface routing uses one outer regular sheet and clear floating controls',async()=>{
  const {targets}=await import('../ui/liquid-glass.js');
  for(const selector of ['.widget-card','.crm > .crm-list','.crm > .crm-detail','.schedule-section',
    '.visit-rail > section','.pref-layout > .pref-body','.consultation-day > .ds-list','.docSummary > div']){
    assert.ok(targets.regular.split(',').includes(selector));
  }
  assert.ok(!targets.regular.split(',').includes('.crm'));
  for(const selector of ['#ai-form','#ai-launch','.widget-popover','.notifications-popover']){
    assert.ok(targets.clear.split(',').includes(selector));
    assert.ok(!targets.regular.split(',').includes(selector));
  }
});
test('work backgrounds keep a restrained palette with a separate dark preset',()=>{
  assert.equal(defaults.background,'mist');
  assert.equal(mesh('plain'),'#ffffff');
  for(const [key,[, ...colors]] of Object.entries(backgrounds)){
    for(const hex of colors){
      const channels=hex.slice(1).match(/../g).map(v=>parseInt(v,16));
      assert.ok(Math.max(...channels)-Math.min(...channels)<=30);
    }
    assert.ok(key==='midnight'?luminance(key,100)<.3:luminance(key,100)>.84);
  }
});
