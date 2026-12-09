export const action=(label,op,id='',primary=false)=>'<button type="button" class="'+(primary?'btn':'minor')+'" data-study-op="'+op+'" data-id="'+id+'">'+label+'</button>';
const calendarDate=new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',weekday:'short',timeZone:'Asia/Seoul'});
export const dateLabel=day=>calendarDate.format(new Date(day+'T12:00:00+09:00'));
export const lockIcon='<svg aria-hidden="true" class="icon" viewBox="0 0 24 24"><rect x="6" y="11" width="12" height="9" rx="2"/><path d="M9 11V8a3 3 0 0 1 6 0v3"/></svg>';
