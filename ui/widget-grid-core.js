export function createWidgetGrid({columns, registry, maxWidgetRow}){
 function widgetWidth(widget,device){
  return widget.sizes[device]??registry[widget.kind].defaultSize;
 }

 function widgetDimensions(kind,size,device){
  return {size,w:Math.min(size,columns[device]),h:registry[kind].heights[size]};
 }

 function packWidgets(widgets,device,priorityId){
  const cols=columns[device],packed=new Map(),rows=[],displaced=[],unplaced=[];
  const ordered=priorityId?[...widgets.filter(w=>w.id===priorityId),...widgets.filter(w=>w.id!==priorityId)]:widgets;
  for(const widget of ordered){
    const dimensions=widgetDimensions(widget.kind,widgetWidth(widget,device),device);
    const preferred=widget.positions[device];
    const entry={id:widget.id,dimensions,mask:(1<<dimensions.w)-1};
    if(!preferred){unplaced.push(entry);continue;}
    const x=Math.min(Math.max(0,preferred.x),cols-dimensions.w),y=Math.min(Math.max(0,preferred.y),maxWidgetRow);
    if(available(entry,x,y))occupy(entry,x,y);
    else displaced.push({entry,x,y});
  }
  // Let unaffected placements keep their cells before moving overlapping widgets.
  for(const {entry,x,y} of displaced){
    let next=y+1;
    while(next<=maxWidgetRow&&!available(entry,x,next))next++;
    if(next<=maxWidgetRow)occupy(entry,x,next);
    else unplaced.push(entry);
  }
  for(const entry of unplaced){
    let x=0,y=0;
    while(!available(entry,x,y)){
      x++;
      if(x+entry.dimensions.w>cols){x=0;y++;}
    }
    occupy(entry,x,y);
  }
  return packed;

  function available({mask,dimensions:{h}},x,y){
    for(let row=y;row<y+h;row++)if(rows[row]&(mask<<x))return false;
    return true;
  }
  function occupy({id,dimensions,mask},x,y){
    for(let row=y;row<y+dimensions.h;row++)rows[row]=(rows[row]||0)|(mask<<x);
    packed.set(id,{x,y,...dimensions});
  }
 }

 function canPlaceWidget(placed,device,id,position,dimensions){
  const {x,y}=position,{w,h}=dimensions;
  return Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&y<=maxWidgetRow&&x+w<=columns[device]&&
    [...placed].every(([other,p])=>other===id||x+w<=p.x||p.x+p.w<=x||y+h<=p.y||p.y+p.h<=y);
 }

 function rememberPlacements(layout,device,placed=packWidgets(layout.widgets,device)){
  for(const widget of layout.widgets){
    const {x,y}=placed.get(widget.id);
    widget.positions[device]={x,y};
  }
 }

 function placeWidget(layout,device,id,position,size){
  const target=layout.widgets.find(w=>w.id===id);
  if(!target)return false;
  const placed=packWidgets(layout.widgets,device),current=placed.get(id);
  if(size!=null&&!registry[target.kind].sizes.includes(size))return false;
  const dimensions=widgetDimensions(target.kind,size??current.size,device);
  const next=position??{x:Math.min(current.x,columns[device]-dimensions.w),y:current.y};
  if(!canPlaceWidget(placed,device,id,next,dimensions))return false;
  rememberPlacements(layout,device,placed);
  if(size!=null)target.sizes[device]=size;
  target.positions[device]={x:next.x,y:next.y};
  return true;
 }
 return {widgetWidth,widgetDimensions,packWidgets,canPlaceWidget,rememberPlacements,placeWidget};
}
