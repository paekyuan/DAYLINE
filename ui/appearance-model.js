export const backgrounds = {
  plain:['기본','#ffffff'],
  mist:['미스트','#e1e7ed','#e9e6ee','#e1ebe9','#f5f6f7'],
  ocean:['오션','#cedfe5','#cdd8ea','#d7e8e5','#f1f4f7'],
  sunset:['선셋','#ebddd3','#ecd8df','#e0dced','#f8f5f2'],
  midnight:['미드나이트','#313746','#302e40','#23383e','#171c23']
};
export const strengths = {soft:'은은하게',standard:'표준',strong:'선명하게'};
export const defaults = Object.freeze({background:'mist',brightness:100,blur:12,glass:false,strength:'standard'});
export function validStyle(s) {
  return !!s && Object.keys(s).length===5 && Object.hasOwn(backgrounds,s.background) &&
    typeof s.background==='string' && typeof s.strength==='string' && Object.hasOwn(strengths,s.strength) &&
    Number.isInteger(s.brightness) && s.brightness>=70 && s.brightness<=125 &&
    Number.isInteger(s.blur) && s.blur>=0 && s.blur<=40 && typeof s.glass==='boolean';
}
export function mesh(key) {
  const [,a,b,c,base] = backgrounds[key];
  return base ? `radial-gradient(ellipse 62% 76% at 9% 12%,${a},transparent 86%),
    radial-gradient(ellipse 58% 72% at 94% 26%,${b},transparent 89%),
    radial-gradient(ellipse 68% 69% at 52% 103%,${c},transparent 84%),${base}` : a;
}
export function luminance(key,brightness) {
  const colors=backgrounds[key].slice(1);
  return colors.reduce((sum,hex)=>sum+hex.slice(1).match(/../g).reduce((v,x,i)=>
    v+[.2126,.7152,.0722][i]*Math.min(1,parseInt(x,16)*brightness/25500),0),0)/colors.length;
}
