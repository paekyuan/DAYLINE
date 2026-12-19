// Work-only optical layer. No account, widget or chat dependencies.
export const materials = Object.freeze({
  regular: Object.freeze({ refraction: 35, blur: 20, opacity: 35, reflection: 45 }),
  clear: Object.freeze({ refraction: 65, blur: 4, opacity: 10, reflection: 75 })
});

const preference = 'dayline.work.liquid-glass.v1';
const targets = {
  regular: '#sidebar, #topbar, #ai-form, #ai-history, #ai-preferences, #dialog[open], #ai-dialog[open]',
  clear: '#ai-launch'
};

// Each pixel stores a signed offset from the rounded edge in R/G.
// Keep centers neutral, and limit displacement on compact controls.
export function edgeMap(width, height, radius) {
  const result = new Uint8ClampedArray(width * height * 4);
  const r = Math.min(radius, width / 2, height / 2);
  const depth = Math.min(22, width / 3, height / 3);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      const dx = x + .5 - width / 2, dy = y + .5 - height / 2;
      const a = Math.abs(dx) - width / 2 + r;
      const b = Math.abs(dy) - height / 2 + r;
      const length = Math.hypot(Math.max(a, 0), Math.max(b, 0));
      const distance = r - length - Math.min(Math.max(a, b), 0);
      const weight = 127 * Math.max(0, 1 - Math.abs(distance) / depth) ** 2;
      const nx = length ? Math.max(a, 0) / length : Number(a > b);
      const ny = length ? Math.max(b, 0) / length : Number(a <= b);
      result[i] = 128 - weight * Math.sign(dx) * nx;
      result[i+1] = 128 - weight * Math.sign(dy) * ny;
      result[i+3] = 255;
    }
  }
  return result;
}

const ns = 'http://www.w3.org/2000/svg';
function svg(name, attrs) {
  const el = document.createElementNS(ns, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

function lens(el, material, root, id) {
  const w = el.offsetWidth, h = el.offsetHeight;
  if (!w || !h) return;
  const scale = Math.min(1, 480 / Math.max(w, h));
  const map = document.createElement('canvas');
  map.width = Math.max(1, Math.round(w * scale));
  map.height = Math.max(1, Math.round(h * scale));
  const radius = getComputedStyle(el).borderTopLeftRadius;
  const r = radius.includes('%') ? Math.min(w,h) * parseFloat(radius) / 100 : parseFloat(radius);
  const ctx = map.getContext('2d');
  if (!ctx) return;
  ctx.putImageData(new ImageData(edgeMap(map.width, map.height, r * scale), map.width, map.height), 0, 0);
  const filter = svg('filter', { id, x:0, y:0, width:'100%', height:'100%', 'color-interpolation-filters':'sRGB' });
  filter.append(
    svg('feImage', { href:map.toDataURL(), width:'100%', height:'100%', preserveAspectRatio:'none', result:'edge' }),
    svg('feDisplacementMap', { in:'SourceGraphic', in2:'edge', xChannelSelector:'R', yChannelSelector:'G',
      scale:Math.min(w, h, 100) * material.refraction / 100 })
  );
  root.append(filter);
  el.style.setProperty('--dl-lens', 'url("#' + id + '")');
  return filter;
}

function rules(name, m) {
  const selector = 'html[data-dl-glass] :is(' + targets[name] + ')';
  const blur = 'blur(' + m.blur + 'px) saturate(140%)';
  const shine = m.reflection / 100;
  return selector + ` {
    background: linear-gradient(145deg,rgba(255,255,255,${shine * .34}),transparent 45%),
      rgba(255,255,255,${m.opacity / 100}) !important;
    -webkit-backdrop-filter: ${blur};
    backdrop-filter: ${blur};
    backdrop-filter: var(--dl-lens, blur(0px)) ${blur};
    box-shadow: inset 0 1px 1px rgba(255,255,255,${shine}),
      inset 0 -1px 1px rgba(68,89,120,.12), 0 6px 22px rgba(23,39,72,.09);
  }
  @supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))) {
    ${selector} { background: #f8faff !important; }
  }
  @media (prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active), print {
    ${selector} { background: Canvas !important; color: CanvasText !important;
      -webkit-backdrop-filter:none; backdrop-filter:none; box-shadow:none; }
  }`;
}

export function installGlass() {
  const html = document.documentElement;
  const style = document.createElement('style');
  style.textContent = Object.entries(materials).map(([k,v]) => rules(k,v)).join('\n') + `
    html[data-dl-glass] #ai-launch { color:#123d89; outline:1px solid #7892bd66; }
    html[data-dl-glass] :is(#dialog[open],#ai-dialog[open],#ai-preferences,#ai-history) {
      background-color:rgba(255,255,255,.82)!important;
    }
    .dl-material-control { display:flex; justify-content:space-between; align-items:center;
      gap:16px; padding:14px 0; margin-bottom:12px; border-bottom:1px solid var(--line,#ddd); }
    .dl-material-control small { display:block; margin-top:5px; font-weight:400; }
    .dl-material-control button[role=switch] { flex:none; min-width:46px; width:46px; height:28px;
      padding:3px; border:none; border-radius:20px; background:#737e90; cursor:pointer; }
    .dl-material-control button::before { content:''; display:block; width:22px; height:22px;
      border-radius:50%; background:white; box-shadow:0 1px 4px #0002; }
    .dl-material-control button[aria-checked=true] {background:#2064dc}
    .dl-material-control button[aria-checked=true]::before {transform:translateX(18px)}
  `;
  document.head.append(style);
  const root = svg('svg', { width:0, height:0, 'aria-hidden':'true', style:'position:absolute;pointer-events:none' });
  document.body.append(root);
  let enabled = false, serial = 0, frame = 0;
  const active = new Map();
  const supported = typeof ResizeObserver !== 'undefined' && CSS.supports('backdrop-filter','url("#lens")') &&
    typeof window.chrome !== "undefined" && typeof SVGFEImageElement !== 'undefined' && typeof SVGFEDisplacementMapElement !== 'undefined';
  const resize = supported ? new ResizeObserver(entries => {
    for (const {target} of entries) {
      const item = active.get(target);
      if (!item) continue;
      item.filter?.remove();
      target.style.removeProperty('--dl-lens');
      try { item.filter = lens(target, item.material, root, 'dl-lens-' + ++serial); }
      catch { /* Keep the CSS material when SVG rasterization is unavailable. */ }
    }
  }) : null;
  function reconcile() {
    frame = 0;
    const form = document.getElementById('settingsForm');
    if (form && !document.getElementById('dl-glass-switch')) {
      const row = document.createElement('div');
      row.className = 'dl-material-control';
      row.innerHTML = '<div><strong>Liquid Glass</strong><small>이 브라우저에서 메뉴와 MARTIN에 유리 효과를 적용합니다.</small></div><button type="button" id="dl-glass-switch" role="switch" aria-label="Liquid Glass"></button>';
      form.before(row);
      row.querySelector('button').onclick = () => {
        apply(!enabled);
        try { localStorage.setItem(preference, enabled ? '1' : '0'); }
        catch { row.querySelector('small').textContent = '저장 공간이 제한되어 현재 화면에만 적용됩니다.'; }
      };
    }
    document.getElementById('dl-glass-switch')?.setAttribute('aria-checked', String(enabled));
    if (!resize) return;
    for (const [el,item] of active) {
      if (enabled && el.isConnected && el.matches(item.selector)) continue;
      resize.unobserve(el);
      item.filter?.remove();
      el.style.removeProperty('--dl-lens');
      active.delete(el);
    }
    if (!enabled) return;
    for (const [name,selector] of Object.entries(targets)) {
      for (const el of document.querySelectorAll(selector)) {
        if (active.has(el)) continue;
        active.set(el,{selector,material:materials[name]});
        resize.observe(el);
      }
    }
  }
  function apply(value) {
    enabled = value;
    html.toggleAttribute('data-dl-glass',value);
    cancelAnimationFrame(frame);
    reconcile();
  }
  const watch = new MutationObserver(records => {
    if (frame || !records.some(r => !root.contains(r.target) &&
      (r.type === 'attributes' || [...r.addedNodes,...r.removedNodes].some(n => n.nodeType === 1)))) return;
    frame = requestAnimationFrame(reconcile);
  });
  watch.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open']});
  window.addEventListener('storage',e => {
    if (e.key === preference || e.key === null) apply(e.newValue === '1');
  });
  let initial = false;
  try { initial = localStorage.getItem(preference) === '1'; } catch {}
  apply(initial);
}
