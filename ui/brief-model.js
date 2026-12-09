// TextRank sentence extraction. Edges reflect shared Korean character bigrams.
export function extract(lines, limit=3) {
  const unique=[...new Set(lines.filter(Boolean))].slice(0,80);
  const terms=unique.map(line=>{
    const text=line.replace(/\s+/g,'');
    return new Set(Array.from({length:Math.max(0,text.length-1)},(_,i)=>text.slice(i,i+2)));
  });
  const edges=terms.map((a,i)=>terms.map((b,j)=>i===j?0:[...a].filter(t=>b.has(t)).length/(Math.sqrt(a.size*b.size)||1)));
  const totals=edges.map(row=>row.reduce((a,b)=>a+b,0));
  let ranks=unique.map(()=>1);
  for(let step=0;step<16;step++){
    ranks=unique.map((_,i)=>0.15+0.85*edges.reduce((sum,row,j)=>sum+(totals[j]?ranks[j]*row[i]/totals[j]:ranks[j]/unique.length),0));
  }
  return unique.map((line,i)=>({line,i,score:ranks[i]})).sort((a,b)=>b.score-a.score||a.i-b.i).slice(0,limit).sort((a,b)=>a.i-b.i).map(x=>x.line);
}
