import {I} from './dayline-icons.js';

export function designUI(escape){
 function radioGroup({label,name,values,selected,extra='',classes=''}) {
   return '<fieldset class="ds-radio '+classes+'"><legend>'+escape(label)+'</legend><div>'+
     values.map(value=>'<label><input type="radio" name="'+escape(name)+'" value="'+escape(value)+'" '+
       (value===selected?'checked':'')+'><span>'+escape(value)+'</span></label>').join('')+extra+'</div></fieldset>';
 }

 function item({icon,title,description='',trailing='',annotation=''}) {
   return '<span class="ds-icon">'+I(icon)+'</span><span class="ds-item-copy"><span class="ds-item-title">'+
     escape(title)+annotation+'</span>'+(description?'<span class="ds-item-description">'+escape(description)+'</span>':'')+
     '</span>'+trailing;
 }

 function aiHeading(tag,options,attributes=''){
   return '<'+tag+' class="ds-ai-heading ds-item" '+attributes+'>'+
     item({icon:'briefings',trailing:I('next'),...options})+'</'+tag+'>';
 }

 function loading(message){
   return '<div class="ds-loading" role="status">'+I('briefings')+'<span>'+escape(message)+
     '</span><span class="ds-loading-dots" aria-hidden="true"><i></i><i></i><i></i></span></div>';
 }

 return {radioGroup,item,aiHeading,loading};
}
