import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseCustomerCSV,serializeCustomerCSV} from '../ui/customer-csv.js';

test('customer CSV preserves formula-like text, quotes, multiline notes and consent on round trip', () => {
  const customer = {
    id: 'customer-1',
    name: '=1+1',
    phone: '+82 00',
    interests: ['제품, 서비스'],
    notes: '첫 줄 "인용"\r\n둘째 줄',
    contact_permission: true,
    marketing_consent: false,
  };
  const csv = serializeCustomerCSV([customer]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /"'=1\+1"/);
  const {customers:[restored]} = parseCustomerCSV(csv.slice(1));
  for (const [column, value] of Object.entries(customer)) assert.deepEqual(restored[column], value);
});

test('customer CSV retains the existing validation for malformed rows and consent', () => {
  assert.throws(() => parseCustomerCSV('name\n"홍길동"뒤'), /닫는 따옴표/);
  assert.throws(() => parseCustomerCSV('name,notes\n홍길동'), /2행의 열 수/);
  assert.throws(() => parseCustomerCSV('name,contact_permission\n홍길동,yes'), /2행의 동의 값/);
});
