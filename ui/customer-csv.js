const customerColumns = [
  'id', 'name', 'phone', 'status', 'interests', 'notes',
  'contact_permission', 'marketing_consent', 'last_contact_at', 'next_contact_at', 'renewal_at',
];

function csvSafe(value) {
  let text = String(value ?? '');
  if (/^\s*[=+@-]|^[\t\r']/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export function serializeCustomerCSV(customers) {
  const rows = customers.map(customer => customerColumns.map(column =>
    column === 'interests' ? JSON.stringify(customer[column] || []) : customer[column]));
  return '\uFEFF' + [customerColumns, ...rows].map(row => row.map(csvSafe).join(',')).join('\r\n');
}

function csvRows(text) {
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  let afterQuote = false;

  function finishField() {
    row.push(value);
    value = '';
    afterQuote = false;
  }

  function finishRow() {
    finishField();
    if (row.some(field => field !== '')) rows.push(row);
    row = [];
  }

  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (quoted) {
      if (character !== '"') {
        value += character;
      } else if (text[index + 1] === '"') {
        value += '"';
        index++;
      } else {
        quoted = false;
        afterQuote = true;
      }
      continue;
    }

    if (afterQuote && ![',', '\r', '\n'].includes(character)) {
      throw Error('닫는 따옴표 뒤의 CSV 형식을 확인하세요.');
    }
    if (character === '"') {
      if (value !== '') throw Error('CSV 따옴표 형식을 확인하세요.');
      quoted = true;
    } else if (character === ',') {
      finishField();
    } else if (character === '\r' || character === '\n') {
      if (character === '\r' && text[index + 1] === '\n') index++;
      finishRow();
    } else {
      value += character;
    }
  }

  if (quoted) throw Error('CSV에 닫히지 않은 따옴표가 있어요.');
  finishRow();
  return rows;
}

/** Parses the customer columns after the file reader strips the optional BOM. */
export function parseCustomerCSV(text) {
  const [columns, ...rows] = csvRows(text);
  if (!columns?.includes('name') || new Set(columns).size !== columns.length ||
      columns.some(column => !customerColumns.includes(column))) {
    throw Error('고객 CSV의 열 이름을 확인하세요. 내보내기 파일을 양식으로 쓸 수 있어요.');
  }
  if (!rows.length) throw Error('가져올 고객 행이 없어요.');

  const customers = rows.map((row, index) => {
    if (row.length !== columns.length) throw Error((index + 2) + '행의 열 수가 맞지 않아요.');
    const customer = {};
    columns.forEach((column, position) => {
      let value = row[position];
      if (value.startsWith("'") && /^\s*[=+@-]|^['\t\r]/.test(value.slice(1))) {
        value = value.slice(1);
      }
      if (!value && column === 'id') return;
      if (column === 'contact_permission' || column === 'marketing_consent') {
        const consent = value.toLowerCase();
        if (!['true', 'false', '1', '0', ''].includes(consent)) {
          throw Error((index + 2) + '행의 동의 값은 true 또는 false로 입력하세요.');
        }
        value = consent === 'true' || consent === '1';
      }
      if (column === 'interests') {
        value = value.startsWith('[') ? JSON.parse(value) : value.split(',').map(item => item.trim()).filter(Boolean);
      }
      customer[column] = value;
    });
    return customer;
  });
  return {customers};
}
