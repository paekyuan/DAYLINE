import {api} from './platform-client.js?v=2';
import {I} from './dayline-icons.js';

const choices = {light:'라이트', dark:'다크', system:'시스템 설정'};
let accountId;
let saveQueue = Promise.resolve();
let revision = 0;

export function setThemeAccount(id) {
  accountId = id;
}

function preview(theme) {
  return '<div class="theme-preview" data-theme="'+theme+'" aria-hidden="true">'+
    '<div class="theme-preview-top"><b>DAYLINE</b><i></i></div>'+
    '<div class="theme-preview-nav"><i></i><i></i><i></i></div>'+
    '<div class="theme-preview-content"><b></b><div><i></i><i></i></div><i></i></div></div>';
}

class ThemeSettings extends HTMLElement {
  connectedCallback() {
    if (!this.firstChild) {
      this.innerHTML = '<fieldset class="theme-settings"><legend class="ds-visually-hidden">화면 스타일</legend>'+
        '<div class="theme-options">'+Object.entries(choices).map(([value, label]) =>
          '<label class="theme-option"><input class="ds-visually-hidden" type="radio" name="dayline-theme" value="'+value+'">'+
          '<span class="theme-card">'+(value === 'system'
            ? '<span class="theme-system-preview">'+preview('light')+preview('dark')+'</span>'
            : preview(value))+'<span class="theme-label">'+label+
          '<span class="theme-check" aria-hidden="true">'+I('check')+'</span></span></span></label>').join('')+
        '</div><p class="theme-save-status" role="status"></p></fieldset>';
      this.addEventListener('change', event => {
        if (event.target.matches('input[name=dayline-theme]')) this.choose(event.target.value);
      });
    }
    this.syncControls = () => {
      const preference = document.documentElement.dataset.themePreference;
      for (const radio of this.querySelectorAll('input')) radio.checked = radio.value === preference;
    };
    this.syncControls();
    window.addEventListener('dayline-theme-change', this.syncControls);
  }

  disconnectedCallback() {
    window.removeEventListener('dayline-theme-change', this.syncControls);
  }

  choose(choice) {
    const theme = window.daylineTheme;
    const root = document.documentElement;
    const status = this.querySelector('.theme-save-status');
    const current = ++revision;
    theme.apply(choice, true);
    status.textContent = '';
    if (root.dataset.accountTheme === undefined) {
      if (!theme.saveGuest(choice)) status.textContent = '이 브라우저에 화면 스타일을 저장할 수 없어요.';
      return;
    }
    const owner = accountId;
    saveQueue = saveQueue.then(async () => {
      if (current !== revision) return;
      try {
        await api('/api/account/theme', {owner, value:{theme:choice}});
        root.dataset.accountTheme = choice;
      } catch {
        if (current !== revision) return;
        // Keep the selected appearance for this page and allow a direct retry.
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'textbtn';
        retry.textContent = '다시 저장';
        retry.onclick = () => this.choose(choice);
        status.replaceChildren('계정에 화면 스타일을 저장하지 못했어요. ', retry);
      }
    });
  }
}

customElements.define('dayline-theme-settings', ThemeSettings);
