import test from 'node:test';
import assert from 'node:assert/strict';
import { materials, edgeMap, installGlass } from '../ui/liquid-glass.js';

test('Glass Lab presets remain independent', () => {
  assert.deepEqual(Object.values(materials.regular), [35,20,35,45]);
  assert.deepEqual(Object.values(materials.clear), [65,4,10,75]);
});
test('lens offsets point inward and leave text area neutral', () => {
  const map = edgeMap(100,100,20);
  const at = (x,y) => [...map.slice((y*100+x)*4,(y*100+x+1)*4)];
  assert.deepEqual(at(50,50),[128,128,0,255]);
  assert.ok(at(0,50)[0]>128 && at(99,50)[0]<128);
  assert.ok(at(50,0)[1]>128 && at(50,99)[1]<128);
  assert.equal(edgeMap(1,1,22).length,4);
});
test('switch restores preference, disables immediately and follows other tabs', () => {
  const button = {setAttribute(k,v){this[k]=v}};
  let inserted = false, on, listener, saved = '1';
  const element = () => ({setAttribute(){},append(){},querySelector(){return button}});
  const mocks = {
    document:{documentElement:{toggleAttribute(k,v){on=v}},createElement:element,createElementNS:element,
      head:element(),body:element(),getElementById(id){return id==='settingsForm'?{before(){inserted=true}}:inserted?button:null}},
    window:{addEventListener(k,fn){listener=fn}},localStorage:{getItem(){return saved},setItem(k,v){saved=v}},
    MutationObserver:class {observe(){}},cancelAnimationFrame(){}
  };
  Object.assign(globalThis,mocks);
  try {
    installGlass();
    assert.equal(on,true);
    button.onclick();
    assert.equal(on,false);
    assert.equal(saved,'0');
    assert.equal(button['aria-checked'],'false');
    listener({key:'dayline.work.liquid-glass.v1',newValue:'1'});
    assert.equal(on,true);
  } finally { for(const key of Object.keys(mocks)) delete globalThis[key]; }
});
