import test from 'node:test';
import assert from 'node:assert/strict';
import {fitWindow,resizeWindow,genieFrame} from '../ui/martin-window.js';

const desktop={x:0,y:0,width:1440,height:900};

test('window geometry fits a smaller or shifted viewport and retains a default right-hand layout',()=>{
  assert.deepEqual(fitWindow(undefined,desktop),{x:1000,y:115,width:420,height:765});
  const portrait={x:0,y:0,width:768,height:1024};
  const landscape={x:0,y:0,width:1024,height:600};
  const dragged={x:380,y:255,width:620,height:710};
  assert.deepEqual(fitWindow(dragged,portrait),{x:128,y:255,width:620,height:710});
  assert.deepEqual(fitWindow(dragged,landscape),{x:380,y:20,width:620,height:560});
  const keyboard={x:12,y:260,width:600,height:320};
  assert.deepEqual(fitWindow(dragged,keyboard),{x:32,y:280,width:560,height:280});
});

test('edge and corner resizing preserve the opposite edge until the viewport limit',()=>{
  const rect={x:360,y:190,width:500,height:500};
  assert.deepEqual(resizeWindow(rect,'nw',90,75,desktop),{x:450,y:265,width:410,height:425});
  assert.deepEqual(resizeWindow(rect,'se',700,500,desktop),{x:360,y:190,width:1060,height:690});
  assert.deepEqual(resizeWindow(rect,'nw',400,300,desktop),{x:540,y:340,width:320,height:350});
});

test('genie outline converges exactly on the launcher even if the window is moved',()=>{
  const box={x:71,y:89,width:456,height:660};
  const button={x:1360,y:820,width:58,height:58};
  const start=genieFrame(box,button,0),middle=genieFrame(box,button,.5),end=genieFrame(box,button,1);
  for(const key of ['x','y','width','height']){
    assert.equal(start[key],box[key]);
    assert.equal(end[key],button[key]);
  }
  assert.match(middle.outline,/^polygon\(/);
  const rows=middle.outline.slice(8,-1).split(',').map(point=>parseFloat(point));
  assert.notEqual(rows[10]-rows[71],rows[30]-rows[51]);
  assert.ok(rows.every(x=>x>=0&&x<=100));
});
