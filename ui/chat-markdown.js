export const el = (tag,text,cls) => {
  const node = document.createElement(tag);
  if(text) node.textContent=text;
  if(cls) node.className=cls;
  return node;
};
function inline(node,text) {
  const pattern = /(`[^`]+\x60|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|~~[^~]+~~|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;
  let end = 0;
  for(const match of text.matchAll(pattern)) {
    node.append(text.slice(end,match.index));
    const token = match[0];
    if(token.startsWith('[')) {
      // Display a label without exposing a model-generated destination.
      node.append(token.slice(1,token.indexOf(']')));
    } else {
      const marker = /^(\*\*|__|~~)/.test(token) ? 2 : 1;
      node.append(el(token.startsWith('`')?'code':token.startsWith('~~')?'s':marker===2?'strong':'em',token.slice(marker,-marker)));
    }
    end = match.index+token.length;
  }
  node.append(text.slice(end));
}
export function renderChatMarkdown(text, recordCard) {
  const output=el('div');
  let list, paragraph, code;
  const lines=text.split(/\r?\n/);
  const cells=line=>line.trim().replace(/^\||\|$/g,'').split('|').map(value=>value.trim());
  for(let index=0;index<lines.length;index++){
    const line=lines[index];
    if(!code&&line.includes('|')&&/^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(lines[index+1]||'')){
      const table=el('table'),head=el('thead'),body=el('tbody');
      const headers=cells(line);
      function addRow(parent,tag,columns){
        const row=el('tr');
        for(let n=0;n<headers.length;n++){const cell=el(tag);inline(cell,columns[n]||'');row.append(cell);}
        parent.append(row);
      }
      addRow(head,'th',headers);
      index++;
      while(lines[index+1]?.includes('|')&&lines[index+1].trim())addRow(body,'td',cells(lines[++index]));
      table.append(head,body);
      const wrapper=el('div',null,'ai-table');wrapper.append(table);output.append(wrapper);
      list=paragraph=null;continue;
    }
    if(/^\s*```/.test(line)) {
      if(code) code=null;
      else { code=el('code');const pre=el('pre');pre.append(code);output.append(pre); }
      list=paragraph=null;
      continue;
    }
    if(code) { code.append(line+'\n');continue; }
    if(!line.trim()) { list=paragraph=null;continue; }
    const bullet=line.match(/^\s*(?:([-+*])|(\d+)[.)])\s+(.+)/);
    const rowText=(bullet?.[3]??line).trim();
    const named=rowText.match(/^\*\*([^*]+)\*\*(?:\s*[:·–-]\s*(.+))?$/);
    const card=recordCard?.(named?.[1]??rowText);
    if(card) {
      output.append(card);list=paragraph=null;
      if(named?.[2]){const detail=el('p');inline(detail,named[2]);output.append(detail);}
      continue;
    }
    if(bullet) {
      const tag=bullet[2]?'OL':'UL';
      if(list?.tagName!==tag) { list=el(tag);output.append(list); }
      const item=el('li');inline(item,bullet[3]);list.append(item);paragraph=null;continue;
    }
    list=null;
    const heading=line.match(/^#{1,6}\s+(.+)/);
    if(heading||line.startsWith('> ')) {
      const block=el(heading?'h4':'blockquote');inline(block,heading?.[1]??line.slice(2));output.append(block);paragraph=null;continue;
    }
    if(/^\s*([-*_])\1{2,}\s*$/.test(line)) {output.append(el('hr'));paragraph=null;continue;}
    if(!paragraph) { paragraph=el('p');output.append(paragraph); }
    else paragraph.append(el('br'));
    inline(paragraph,line);
  }
  return output;
}
