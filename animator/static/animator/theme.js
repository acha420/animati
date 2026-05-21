(function () {
  const root = document.documentElement;
  const buttons = document.querySelectorAll('[data-theme-toggle]');

  function applyTheme(theme) {
    root.dataset.theme = theme;
    localStorage.setItem('animati-theme', theme);
    buttons.forEach(button => {
      button.textContent = theme === 'dark' ? 'Light' : 'Dark';
      button.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
    });
  }

  applyTheme(root.dataset.theme || 'light');

  buttons.forEach(button => {
    button.addEventListener('click', () => {
      applyTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
    });
  });
})();
