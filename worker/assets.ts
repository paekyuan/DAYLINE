const files=import.meta.glob('../ui/*',{query:'?raw',import:'default',eager:true});
const guestShared=import.meta.glob('../lib/{domain,ai-data-policy,martin-privacy}.js',{query:'?raw',import:'default',eager:true});
const avatarAssets=import.meta.glob('../ui/avatars/*.webp',{query:'?inline',import:'default',eager:true});
const brandAssets=import.meta.glob('../ui/brand-v1/*.{png,ico}',{query:'?inline',import:'default',eager:true});
const mime:Record<string,string>={html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml',json:'application/json',webmanifest:'application/manifest+json'};

export function serveAsset(request: Request, entryAsset: string | null, studyEntry: boolean, studyEnabled: boolean, themeAttribute = '') {
  const name=entryAsset ?? new URL(request.url).pathname.slice(1);
  const brandName=name==='favicon.ico'?'brand-v1/favicon.ico':name;
  const icon=brandAssets['../ui/'+brandName];
  if(typeof icon==='string'&&['GET','HEAD'].includes(request.method)){
    const bytes=request.method==='HEAD'?null:Uint8Array.from(atob(icon.slice(icon.indexOf(',')+1)),byte=>byte.charCodeAt(0));
    return new Response(bytes,{headers:{
      'Content-Type':brandName.endsWith('.ico')?'image/x-icon':'image/png',
      'Cache-Control':name===brandName?'public, max-age=31536000, immutable':'public, max-age=0, must-revalidate',
      'X-Content-Type-Options':'nosniff'
    }});
  }
  const avatar=avatarAssets['../ui/'+name];
  if(typeof avatar==='string'&&['GET','HEAD'].includes(request.method)){
    const bytes=request.method==='HEAD'?null:Uint8Array.from(atob(avatar.slice(avatar.indexOf(',')+1)),byte=>byte.charCodeAt(0));
    return new Response(bytes,{headers:{'Content-Type':'image/webp','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'}});
  }
  const asset=name.startsWith('guest-shared/')
    ?guestShared['../lib/'+name.slice('guest-shared/'.length)]?.toString().replace("'../ui/martin-privacy.js'","'/martin-privacy.js'")
    :files['../ui/'+name];
  if(typeof asset!=='string'||!['GET','HEAD'].includes(request.method))return new Response(null,{status:404});
  const html=studyEntry?asset.replace('<title>DAYLINE Work</title>','<title>DAYLINE Study</title>')
    .replace(/\/work-launch\.js\?v=[^"]+/,'/study-entry.js?v=adaptive-theme')
    .replace('</head>','<link rel="stylesheet" href="/study-refinement.css?v=reliability-1"></head>'):name==='index.html'?
    asset.replace('<html lang="ko">','<html lang="ko" data-dayline-platform'+(studyEnabled?' data-study-enabled':'')+'>').replace('/work-launch.js?v=2','/work-launch.js?v=service-flags'):asset;
  const document = themeAttribute ? html.replace('<html lang="ko"','<html lang="ko"'+themeAttribute) : html;
  return new Response(request.method==='HEAD'?null:document,{headers:{
    'Content-Type':(mime[name.split('.').pop()!]||'text/plain')+'; charset=utf-8',
    'Cache-Control':name.endsWith('.html')?'private, no-store':'public, max-age=0, must-revalidate',
    'Referrer-Policy':name==='martin-map-frame.html'?'origin':'no-referrer','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':name==='martin-map-frame.html'
      ?"default-src 'none'; script-src 'self' https://dapi.kakao.com https://t1.daumcdn.net https://t1.kakaocdn.net; style-src 'self' 'unsafe-inline'; img-src https://*.daumcdn.net https://*.kakaocdn.net https://*.kakao.com https://*.daum.net data:; connect-src https://*.kakao.com https://*.kakaocdn.net https://*.daumcdn.net https://*.daum.net; base-uri 'none'; frame-ancestors 'self'"
      :"default-src 'self'; frame-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; object-src 'none'; form-action 'self'"
  }});
}
