import {explicitTimes,validDay} from './work-entry.js';
const maxImages=3;
const details={
  customerName:'고객명',business:'업체명',representative:'업체 담당자',phone:'연락처',address:'주소',
  outreachDate:'섭외 날짜',outreachBy:'섭외 담당자',cost:'금액 및 비용',requests:'고객 요청사항',
  precautions:'방문 시 주의사항',notes:'기타 참고사항',extraNotes:'추가 메모',
};
function element(tag,text,cls){
  const item=document.createElement(tag);
  if(text)item.textContent=text;
  if(cls)item.className=cls;
  return item;
}
function button(label,click,cls){
  const item=element('button',label,cls);
  item.type='button';
  item.onclick=click;
  return item;
}
export async function jpeg(file){
  if(!file.type.startsWith('image/')||file.size>25000000)throw Error('25MB 이하의 이미지 파일을 선택해 주세요.');
  let image;
  try{image=await createImageBitmap(file);}
  catch{throw Error('이 사진을 열지 못했어요. 사진 보관함에서 다시 선택하거나 JPEG로 변환해 주세요.');}
  try{
    const canvas=document.createElement('canvas');
    const context=canvas.getContext('2d',{alpha:false});
    for(const [max,quality] of [[1600,.83],[1400,.76],[1150,.69],[900,.65]]){
      const scale=Math.min(1,max/Math.max(image.width,image.height));
      canvas.width=Math.max(1,Math.round(image.width*scale));
      canvas.height=Math.max(1,Math.round(image.height*scale));
      context.fillStyle='#fff';
      context.fillRect(0,0,canvas.width,canvas.height);
      context.drawImage(image,0,0,canvas.width,canvas.height);
      const value=canvas.toDataURL('image/jpeg',quality);
      if(value.length<=610000)return value;
    }
    throw Error('사진 크기를 줄여 주세요.');
  }finally{image.close();}
}
function previewEnd(start){
  if(!/^\d\d:\d\d$/.test(start))return '';
  const [h,m]=start.split(':').map(Number);
  const end=h*60+m+30;
  return end>=1440?'':String(Math.floor(end/60)).padStart(2,'0')+':'+String(end%60).padStart(2,'0');
}

export function imageComposer({get,input,api,formatBody,userMessage,customers,onSaved,openRecord,cancelRecord,confirm,begin,end,redraw,status}){
  const add=get('image-add'),picker=get('image-picker'),tray=get('image-tray');
  const attachDialog=get('image-choices'),consent=get('image-reviewed'),selectedScope=get('image-scope');
  let files=[],proposal=null,loading=false,locked=false;
  const post=(path,body)=>api(path,{method:'POST',body:JSON.stringify(body)});
  function renderTray(){
    tray.hidden=!files.length;
    add.disabled=locked||loading;
    const list=get('image-preview');
    list.replaceChildren();
    for(const file of files){
      const item=element('figure',null,'ai-photo-thumb'),preview=element('img');
      preview.src=file.data;
      preview.alt=file.name;
      const remove=button('×',()=>{
        files=files.filter(current=>current!==file);
        consent.checked=false;
        renderTray();
      });
      remove.disabled=locked||loading;
      remove.setAttribute('aria-label',file.name+' 제거');
      item.append(preview,remove);
      list.append(item);
    }
    const current=selectedScope.value;
    selectedScope.replaceChildren(new Option('개인 식별정보 없는 사진',''),new Option('승인된 신규 고객','prospective'),
      ...customers().map(c=>new Option(c.name,c.id)));
    selectedScope.value=Array.from(selectedScope.options).some(option=>option.value===current)?current:'';
    consent.disabled=selectedScope.disabled=locked||loading;
  }
  add.onclick=()=>{
    attachDialog.hidden=!attachDialog.hidden;
    add.setAttribute('aria-expanded',String(!attachDialog.hidden));
  };
  for(const item of attachDialog.querySelectorAll('button')){
    item.onclick=()=>{
      const camera=item.dataset.source==='camera';
      picker.multiple=!camera;
      if(camera)picker.setAttribute('capture','environment');
      else picker.removeAttribute('capture');
      picker.accept=item.dataset.source==='file'?'image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif':'image/*';
      attachDialog.hidden=true;
      add.setAttribute('aria-expanded','false');
      picker.click();
    };
  }
  picker.onchange=async()=>{
    const chosen=Array.from(picker.files);
    picker.value='';
    if(!chosen.length||locked)return;
    if(chosen.length+files.length>maxImages){status('한 번에 사진을 최대 3장 첨부할 수 있어요.');return;}
    loading=true;
    renderTray();
    try{
      for(const file of chosen){
        const data=await jpeg(file);
        if(!files.some(row=>row.data===data))files.push({data,name:file.name||'첨부 사진'});
      }
      consent.checked=false;
      status('');
    }catch(error){status(error.message);}
    finally{loading=false;renderTray();}
  };
  selectedScope.onchange=()=>{consent.checked=false;};
  function infoList(row){
    const area=element('dl',null,'ai-vision-fields');
    for(const [key,label] of Object.entries(details)){
      if(!row[key])continue;
      area.append(element('dt',label),element('dd',row[key]));
    }
    return area;
  }
  function editor(row){
    const area=element('div',null,'ai-vision-edit');
    for(const [key,label,type] of [['date','방문 날짜','date'],['start','시작 시간','time'],['end','종료 시간','time'],['title','일정 제목','text'],['sourceText','사진에서 확인한 원문','textarea'],
      ['organizedBody','정리 내용','textarea']]){
      const field=element('label',label),value=element(type==='textarea'?'textarea':'input');
      if(type!=='textarea')value.type=type;
      value.value=row[key]||'';
      value.maxLength=key==='title'?200:4000;
      value.oninput=()=>{
        row[key]=value.value;
        if(key==='sourceText'){
          const times=explicitTimes(value.value);
          row.start=times?.start||'';row.end=times?.end||'';
        }
      };
      field.append(value);area.append(field);
    }
    const customer=element('label','연결 고객'),choices=element('select');
    choices.append(new Option('연결하지 않음',''),...customers().map(c=>new Option(c.name,c.id)));
    choices.value=row.customerId||'';
    choices.onchange=()=>{row.customerId=choices.value;if(choices.value)row.createCustomer=false;};
    customer.append(choices);area.append(customer);
    if(row.address||row.business){
      const option=element('label',' 방문 일정으로 표시','ai-vision-checkbox'),check=element('input');
      check.type='checkbox';check.checked=row.visit===true;
      check.onchange=()=>{row.visit=check.checked;};
      option.prepend(check);area.append(option);
    }
    return area;
  }
  function render(container){
    if(!proposal)return;
    container.append(userMessage(proposal.count+'장 첨부'));
    const card=element('section',null,'ai-vision-card');
    card.append(element('h3',proposal.schedules.length?'일정 등록 추천':'사진 분석 결과'));
    card.append(element('p',proposal.schedules.length?'사진에서 방문 일정 '+proposal.schedules.length+'건을 찾았어요. 확인 후 저장하세요.':'날짜나 방문 일정은 확인되지 않았어요.'));
    for(const doc of proposal.documents){
      const section=element('details',null,'ai-vision-document');
      section.append(element('summary','사진 '+doc.image+' 참고사항'),infoList(doc));
      if(doc.uncertainty.length)section.append(element('p','확인 필요 · '+doc.uncertainty.join(', ')));
      card.append(section);
    }
    for(const row of proposal.schedules){
      const block=element('section',null,'ai-vision-schedule'),heading=element('strong',row.title||'일정 제목 확인 필요');
      block.append(heading,element('p',[row.date||'날짜 확인 필요',row.start||'시간 미정',row.end?'– '+row.end:row.start?'시작':''].filter(Boolean).join(' ')));
      if(row.organizedBody){
        const summary=formatBody(row.organizedBody);
        summary.classList.add('ai-vision-summary');
        block.append(summary);
      }
      if(row.sourceText){
        const source=element('details',null,'ai-vision-document');
        source.append(element('summary','사진 원문'),element('p',row.sourceText,'longtext'));
        block.append(source);
      }else{
        const notes=infoList(row);
        if(notes.children.length)block.append(notes);
      }
      if(row.uncertainty.length&&!row.saved)block.append(element('p','확인 필요 · '+row.uncertainty.join(', '),'ai-vision-warning'));
      if(row.saved){
        block.append(button('등록된 일정 확인',()=>openRecord(row.saved),'ai-vision-secondary'),
          button('일정 수정',()=>openRecord(row.saved,true),'ai-vision-secondary'),
          button(row.cancelled?'취소됨':'등록 취소',async()=>{
            if(row.cancelled||!(await confirm('이 일정을 취소할까요?')))return;
            try{await cancelRecord(row.saved);row.cancelled=true;redraw(false);}
            catch(error){status(error.message);}
          },'ai-vision-secondary'));
      }else{
        if(row.customerMatch==='matched')block.append(element('p','기존 고객과 연결해요.'));
        if(['new','ambiguous'].includes(row.customerMatch))block.append(element('p',row.customerMatch==='ambiguous'?'같은 이름의 고객이 있어요. 연결할 고객을 직접 선택하세요.':'새 고객으로 함께 등록할 수 있어요.'));
        if(row.customerMatch==='new'){
          const field=element('label',row.customerName?' 새 고객도 함께 등록':' 업체명으로 고객 등록', 'ai-vision-checkbox'),checkbox=element('input');
          checkbox.type='checkbox';checkbox.checked=row.createCustomer===true;
          checkbox.onchange=()=>{row.createCustomer=checkbox.checked;};
          field.prepend(checkbox);block.append(field);
        }
        const edit=editor(row);
        edit.hidden=!row.editing;
        const actions=element('div',null,'ai-vision-actions');
        actions.append(button('일정 저장',()=>void save([row]),'ai-vision-primary'),
          button('내용 수정',()=>{
            row.editing=!row.editing;edit.hidden=!row.editing;
            if(row.editing)edit.querySelector('input').focus();
            else redraw(false);
          },'ai-vision-secondary'));
        block.append(actions,edit);
      }
      card.append(block);
    }
    const rest=proposal.schedules.filter(row=>!row.saved);
    if(rest.length>1)card.append(button('전체 일정 저장',()=>void save(rest),'ai-vision-primary'));
    if(proposal.error)card.append(element('p',proposal.error,'ai-vision-warning'));
    container.append(card);
  }
  let saving=false;
  async function save(rows){
    if(saving||locked)return;
    const invalid=rows.find(row=>!row.title?.trim()||!validDay(row.date)||Boolean(row.end&&(!row.start||row.start>=row.end))||row.visit===true&&(!row.start||!row.end));
    if(invalid){invalid.editing=true;proposal.error='제목과 날짜를 확인해 주세요. 시간이 있는 경우 시작·종료 순서도 확인해 주세요.';redraw(false);return;}
    saving=true;
    proposal.error='';
    try{
      const packet=await post('/api/martin/image-schedules',{proof:proposal.proof,rows});
      onSaved(packet);
      for(const row of rows)row.saved=packet.saved[row.id];
    }catch(error){proposal.error=error.message;}
    finally{saving=false;redraw(false);}
  }
  return {
    hasFiles:()=>files.length>0,
    hasResult:()=>Boolean(proposal),
    hasPendingChanges:()=>Boolean(files.length||loading||saving||proposal?.schedules.some(row=>row.editing&&!row.saved)),
    setLocked(value){locked=value;renderTray();},
    clear(){files=[];proposal=null;consent.checked=false;renderTray();},
    render,
    async submit(){
      if(locked||loading)return;
      if(!consent.checked){status('사진의 외부 처리 범위와 가려야 하는 정보를 확인해 주세요.');consent.focus();return;}
      const count=files.length;
      const images=files.map(file=>file.data);
      const question=input.value.trim();
      begin(count);
      try{
        const result=await post('/api/martin/images',{images,question,scope:selectedScope.value,reviewed:true});
        proposal={...result,count};
        for(const row of proposal.schedules)if(row.start&&!row.end)row.end=previewEnd(row.start);
        input.value='';
        input.style.height='';
        files=[];
        consent.checked=false;
      }catch(error){status(error.message);}
      finally{end();}
    },
  };
}
