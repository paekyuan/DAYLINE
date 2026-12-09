import test from 'node:test';
import assert from 'node:assert/strict';
import {birthdaysOn} from '../ui/birthdays.js';

test('당일 월일 일치, 미등록 제외, 생년월일 변경 반영',()=>{
 const customers=[
  {id:'b',name:'나 고객',birth:'1990-12-03'},
  {id:'a',name:'가 고객',birth:'2000-12-03'},
  {id:'c',name:'다 고객',birth:'1980-12-04'},
  {id:'d',name:'라 고객',birth:null}
 ];
 assert.deepEqual(birthdaysOn(customers,'2026-12-03').map(c=>c.id),['a','b']);
 assert.deepEqual(birthdaysOn(customers,'2026-12-02'),[]);
 customers[1].birth='2000-12-04';
 assert.deepEqual(birthdaysOn(customers,'2026-12-03').map(c=>c.id),['b']);
 assert.deepEqual(birthdaysOn(customers,'2026-12-04').map(c=>c.id),['a','c']);
});

test('2월 29일 생일은 실제 해당 월일에만 표시',()=>{
 const customers=[{id:'a',name:'가 고객',birth:'2000-02-29'}];
 assert.equal(birthdaysOn(customers,'2027-02-28').length,0);
 assert.equal(birthdaysOn(customers,'2028-02-29').length,1);
});
