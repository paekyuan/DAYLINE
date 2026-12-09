import {columns,previousColumns,legacyColumns,legacyDefaults,registry,emptyLayout,maxWidgetRow,retiredWidgets} from './widget-registry-grid.js?v=widget-refinement';

import {createWidgetGrid} from './widget-grid-core.js?v=1';

export const {widgetWidth,widgetDimensions,packWidgets,canPlaceWidget,rememberPlacements,placeWidget}=
 createWidgetGrid({columns,registry,maxWidgetRow});

export function migrateLayout(value){
 if(!value)return emptyLayout();
 value={...value,widgets:value.widgets.filter(w=>!retiredWidgets.includes(w.kind))};
 if(value.version===3)return value;
 const legacyColors=['white','blue','white','sage','lavender','sand'];
 const untouched=value.version===1&&value.widgets.length===legacyDefaults.length&&value.widgets.every((w,i)=>
   w.id==='base-'+i&&w.kind===legacyDefaults[i]&&w.color===legacyColors[registry[w.kind].category]&&
   !Object.keys(w.sizes).length&&!Object.keys(w.positions).length&&!Object.keys(w.settings).length);
 if(untouched)return emptyLayout();

 const legacy=value.version===1;
 const result={version:3,widgets:value.widgets.map(w=>({...w,
   sizes:legacy?Object.fromEntries(Object.entries(w.sizes).map(([device,size])=>[device,registry[w.kind].legacySizes[size]])):{...w.sizes},
   positions:{}
 }))};
 for(const device of Object.keys(columns)){
   const oldRows=new Map();
   for(const [index,w] of value.widgets.entries()){
     const position=w.positions[device];
     if(!position)continue;
     const row=legacy?Math.floor(position.y/2):position.y;
     const widget=result.widgets[index];
     const oldColumns=legacy?legacyColumns[device]:previousColumns[device];
     const x=Math.round(position.x*columns[device]/oldColumns);
     const height=widgetDimensions(widget.kind,widgetWidth(widget,device),device).h;
     if(!oldRows.has(row))oldRows.set(row,[]);
     oldRows.get(row).push({widget,x,height});
   }
   let y=0;
   for(const row of [...oldRows.keys()].sort((a,b)=>a-b)){
     const widgets=oldRows.get(row);
     for(const {widget,x} of widgets)widget.positions[device]={x,y};
     y+=Math.max(...widgets.map(w=>w.height));
   }
   const placed=packWidgets(result.widgets,device);
   for(const widget of result.widgets){
     const {x,y}=placed.get(widget.id);
     widget.positions[device]={x,y};
   }
 }
 return result;
}
