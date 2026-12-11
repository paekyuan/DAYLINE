import {I} from './dayline-icons.js';

export function workWindows() {
  const windows = document.createElement('div');
  windows.className = 'work-windows';
  const dock = document.createElement('aside');
  dock.className = 'work-dock';
  dock.setAttribute('aria-label', '최소화된 작업창');
  dock.hidden = true;
  document.body.append(windows, dock);
  const items = new Map();
  let active;

  function open(key, {title, icon, opener = document.activeElement, build}) {
    if (items.has(key)) {
      items.get(key).restore();
      return;
    }

    const panel = document.createElement('section');
    panel.className = 'work-window';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', title);
    const header = document.createElement('header');
    const heading = document.createElement('h2');
    heading.textContent = title;
    const control = (label, symbol, action) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'iconbtn';
      button.setAttribute('aria-label', label);
      button.title = label;
      button.innerHTML = I(symbol);
      button.onclick = action;
      return button;
    };
    const tab = control(title+' 복원', icon, restore);
    tab.className = 'minor work-dock-tab';
    const tabLabel = document.createElement('span');
    tabLabel.textContent = title;
    tab.append(tabLabel);
    const body = document.createElement('div');
    body.className = 'work-window-body';

    function syncDock() {
      dock.hidden = !dock.querySelector('button:not([hidden])');
    }
    function minimize(focus = true) {
      panel.hidden = true;
      tab.hidden = false;
      if (active === key) active = undefined;
      syncDock();
      if (focus) tab.focus();
    }
    function restore() {
      if (active !== undefined && active !== key) items.get(active).minimize(false);
      active = key;
      panel.hidden = false;
      tab.hidden = true;
      syncDock();
      (body.querySelector('[data-work-focus]') || heading).focus({preventScroll:true});
    }
    function finish() {
      const moveFocus = panel.contains(document.activeElement) || tab === document.activeElement;
      items.delete(key);
      if (active === key) active = undefined;
      panel.remove();
      tab.remove();
      syncDock();
      if (moveFocus) {
        const target = opener?.isConnected ? opener : document.querySelector('#main h1');
        if (target?.matches('h1') && !target.hasAttribute('tabindex')) target.tabIndex = -1;
        target?.focus({preventScroll:true});
      }
    }
    function requestClose() {
      if (editor.busy()) return;
      if (!editor.dirty() || window.confirm('작성 중인 내용을 삭제할까요?')) finish();
    }

    heading.tabIndex = -1;
    header.append(heading, control('최소화', 'minus', minimize), control('닫기', 'close', requestClose));
    panel.append(header, body);
    const editor = build(body, {finish, requestClose});
    panel.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.stopPropagation();
      requestClose();
    });
    items.set(key, {restore, minimize});
    windows.append(panel);
    dock.append(tab);
    restore();
  }
  return {open};
}
