import {mountPlacePicker} from './visits.js?v=2';
import {validDay} from './work-entry.js';

const customerAddress = customer => customer?.address?.trim() ||
  customer?.notes?.match(/(?:^|\n)\s*(?:방문\s*주소|사업장\s*주소|주소)\s*[:：]\s*([^\r\n]+)/u)?.[1].trim() || '';
const koreanTime = (date, time) => date+'T'+time+':00+09:00';

export function buildVisitForm(body, {finish, requestClose}, {
  api, save, customers, old, date, start, end, place, customerId, memo, escape, field, input
}) {
  body.innerHTML = '<form class="visit-form"><div class="visit-form-fields">'+
    '<fieldset class="visit-customer"><legend>고객</legend>'+
      '<label class="ds-search"><span class="ds-visually-hidden">고객 이름 검색</span><input type="search" data-work-focus placeholder="고객 이름 검색"></label>'+
      '<select name="customer_id" aria-label="고객 선택" '+(!old||old.customer_id?'required':'')+'></select></fieldset>'+
    '<div class="visit-date-time">'+field('방문 날짜',input('date',date,'date',true))+
      '<fieldset><legend>방문 시간</legend><div class="visit-hours">'+
      field('시작',input('start',start,'time',true))+field('종료',input('end',end,'time',true))+'</div></fieldset></div>'+
    '<div class="visit-picker"><label class="field" for="visit-form-place">방문 장소</label>'+
      '<div class="visit-search ds-search"><input id="visit-form-place" type="search" maxlength="240" placeholder="장소 또는 주소" aria-describedby="visit-location-help" required>'+
      '<button type="button" class="minor">검색</button></div><div class="visit-places" aria-live="polite"></div><small id="visit-location-help">지도에 표시하려면 검색 결과에서 장소를 선택하세요.</small></div>'+
    field('메모 (선택)','<textarea name="notes" rows="3" maxlength="4000" placeholder="확인할 사항, 준비물 및 참고 사항">'+escape(memo)+'</textarea>')+
    '</div><p class="visit-form-status" role="status"></p><footer><button type="button" class="minor">취소</button>'+
    '<button type="submit" class="btn">'+(old?'변경 저장':'방문 등록')+'</button></footer></form>';
  const form = body.querySelector('form');
  const customerSearch = form.querySelector('[data-work-focus]');
  const customer = form.elements.customer_id;
  const picker = form.querySelector('.visit-picker');
  const address = picker.querySelector('input');
  const status = form.querySelector('.visit-form-status');
  const submit = form.querySelector('[type=submit]');
  const cancel = form.querySelector('footer .minor');
  const selectedCustomer = () => customers.find(row => row.id === customer.value);
  const sortedCustomers = [...customers].sort((a,b) => a.name.localeCompare(b.name, 'ko'));
  let saving = false;
  let pointLabel = place?.address || place?.title || '';
  let autoAddress = customerAddress(customers.find(row => row.id === customerId));
  address.value = pointLabel || autoAddress;

  function option(label, value) {
    const node = document.createElement('option');
    node.textContent = label;
    node.value = value;
    return node;
  }
  function options(query, selected) {
    const match = query.trim().toLocaleLowerCase();
    customer.replaceChildren(option('고객 선택', ''),
      ...sortedCustomers.filter(row => row.id === selected || row.name.toLocaleLowerCase().includes(match))
        .map(row => option(row.name, row.id)));
    customer.value = selected || '';
  }
  options('', customerId);

  function data() {
    const {date, start, end, notes} = form.elements;
    return {date:date.value, start:start.value, end:end.value, notes:notes.value,
      customer_id:customer.value || null, location:address.value.trim()};
  }
  const snapshot = () => JSON.stringify([data(),place?.x,place?.y,place?.title,place?.address]);
  const initial = snapshot();

  function refresh() {
    const value = data();
    const validTime = !value.start || !value.end || value.start < value.end;
    form.elements.end.setCustomValidity(validTime?'':'종료 시간은 시작 시간보다 늦어야 해요.');
    submit.disabled = saving || !validDay(value.date) || !value.location || !form.checkValidity();
    submit.textContent = saving?'저장 중…':old?'변경 저장':'방문 등록';
    submit.setAttribute('aria-busy', String(saving));
    cancel.disabled = saving;
  }
  customerSearch.addEventListener('input', () => options(customerSearch.value, customer.value));
  customerSearch.addEventListener('keydown', event => {
    if(event.key==='Enter'&&!event.isComposing){event.preventDefault();customer.focus();}
  });
  customer.addEventListener('change', () => {
    const previous = autoAddress;
    autoAddress = customerAddress(selectedCustomer());
    if (!address.value.trim() || address.value === previous && address.value !== pointLabel) {
      address.value = autoAddress;
      picker.querySelector('.visit-places').replaceChildren();
    }
    refresh();
  });
  form.elements.start.addEventListener('change', () => {
    if (!form.elements.end.value && form.elements.start.value) {
      const [hour, minute] = form.elements.start.value.split(':').map(Number);
      const end = Math.min(hour*60 + minute + 30, 1439);
      form.elements.end.value = String(Math.floor(end/60)).padStart(2,'0')+':'+String(end%60).padStart(2,'0');
    }
    refresh();
  });
  mountPlacePicker(picker,{api,choose(choice) {
    if (saving) return;
    place = choice;
    pointLabel = choice.address || choice.title;
    address.value = pointLabel;
    refresh();
  }});
  cancel.onclick = requestClose;
  form.addEventListener('input', refresh);
  form.addEventListener('change', refresh);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const {date, start, end, notes, customer_id, location} = data();
    const visit = place && location === pointLabel ? {
      title:place.title, address:place.address,
      ...(Number.isFinite(place.x)&&Number.isFinite(place.y)?{x:place.x,y:place.y}:{})
    } : {title:'',address:location};
    const title = (selectedCustomer()?.name || visit.title || visit.address)+' 방문';
    saving = true;
    status.textContent = '';
    const fields = [...form.querySelectorAll('input,select,textarea')];
    fields.forEach(field => field.readOnly = true);
    customer.disabled = true;
    refresh();
    try {
      const command = {op:'save',type:'events',...(old?{id:old.id}:{}),data:{
        title:old?.title || title.slice(0,200),customer_id,notes,
        start_at:koreanTime(date,start),end_at:koreanTime(date,end),
        all_day:false,time_unspecified:false,start_only:false,visit
      }};
      if (await save(command, message => status.textContent = message)) finish();
    } finally {
      saving = false;
      fields.forEach(field => field.readOnly = false);
      customer.disabled = false;
      refresh();
    }
  });
  refresh();
  return {
    busy:() => saving,
    dirty:() => snapshot() !== initial
  };
}
