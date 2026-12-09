(function themeController() {
  'use strict';

  const STORAGE_KEY = 'velofox-theme';
  const root = document.documentElement;

  function storedTheme() {
    try {
      const value = localStorage.getItem(STORAGE_KEY);
      return value === 'light' || value === 'dark' ? value : null;
    } catch {
      return null;
    }
  }

  function preferredTheme() {
    return storedTheme()
      || (window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  }

  function apply(theme) {
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === 'light' ? '#f4efe5' : '#0b0b0b';
    const button = document.querySelector('.theme-toggle');
    if (button) {
      const next = theme === 'light' ? 'dark' : 'light';
      button.textContent = `${next === 'light' ? 'Light' : 'Dark'} mode`;
      button.setAttribute('aria-label', `Switch to ${next} mode`);
      button.setAttribute('aria-pressed', String(theme === 'light'));
    }
    root.dispatchEvent(new CustomEvent('velofox:theme', { detail: { theme } }));
  }

  function set(theme) {
    if (theme !== 'light' && theme !== 'dark') return;
    try { localStorage.setItem(STORAGE_KEY, theme); } catch { /* storage unavailable */ }
    apply(theme);
  }

  window.VeloFoxTheme = {
    get() { return root.dataset.theme || preferredTheme(); },
    set,
    toggle() { set(this.get() === 'light' ? 'dark' : 'light'); },
  };

  apply(preferredTheme());

  window.addEventListener('DOMContentLoaded', () => {
  if (!document.querySelector('.project-notice')) {
    const notice = document.createElement('aside');
    notice.className = 'project-notice';
    notice.setAttribute('role', 'note');
    notice.textContent = 'Project demo only. No new real or sample personal information, payment or card details, reservation records, or other data are being added. No new data has been seeded.';
    notice.style.cssText = 'position:relative;z-index:30;margin:0;padding:10px 16px;border-bottom:1px solid currentColor;background:#0b0b0b;color:#f4f1ea;font:12px/1.5 system-ui,sans-serif;text-align:center;';
    document.body.prepend(notice);
  }
});

window.addEventListener('DOMContentLoaded', () => {
    /* Pages with the accessibility menu own the theme controls. */
    if (document.querySelector('.a11y-menu')) return;
    let button = document.querySelector('.theme-toggle');
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'theme-toggle';
      document.body.append(button);
    }
    if (button.dataset.themeBound !== 'true') {
      button.dataset.themeBound = 'true';
      button.addEventListener('click', () => {
        set(root.dataset.theme === 'light' ? 'dark' : 'light');
      });
    }
    apply(root.dataset.theme || preferredTheme());
  });
}());
