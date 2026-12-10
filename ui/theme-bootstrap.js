// Run in the head before the first paint. Authenticated documents carry the
// account preference from the server, independently of the browser's guest setting.
(() => {
  const root = document.documentElement;
  const media = matchMedia('(prefers-color-scheme: dark)');
  const key = 'dayline.theme';
  const valid = value => ['light', 'dark', 'system'].includes(value);
  let animation;
  function guestChoice() {
    try {
      const value = localStorage.getItem(key);
      return valid(value) ? value : 'system';
    } catch {
      return 'system';
    }
  }
  function apply(choice, animate = false) {
    const resolved = choice === 'system' ? (media.matches ? 'dark' : 'light') : choice;
    root.dataset.themePreference = choice;
    if (animate && resolved !== root.dataset.theme && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      root.classList.add('theme-changing');
      clearTimeout(animation);
      animation = setTimeout(() => root.classList.remove('theme-changing'), 200);
    }
    root.dataset.theme = resolved;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'dark' ? '#111722' : '#FFFFFF');
    window.dispatchEvent(new Event('dayline-theme-change'));
  }
  const accountChoice = root.dataset.accountTheme;
  apply(valid(accountChoice) ? accountChoice : guestChoice());
  const systemChanged = () => {
    if (root.dataset.themePreference === 'system') apply('system', true);
  };
  if (media.addEventListener) media.addEventListener('change', systemChanged);
  else media.addListener(systemChanged);
  window.addEventListener('storage', event => {
    if (root.dataset.accountTheme === undefined && (event.key === key || event.key === null)) apply(guestChoice(), true);
  });
  window.daylineTheme = {
    apply,
    guestChoice,
    saveGuest(choice) {
      try {
        localStorage.setItem(key, choice);
        return true;
      } catch {
        return false;
      }
    },
  };
})();
