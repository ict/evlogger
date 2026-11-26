// Set the theme before first paint (see src/theme.js).
(function () {
  var pref = 'system';
  try { pref = localStorage.getItem('evlogger-theme') || 'system'; } catch (e) {}
  var dark = pref === 'dark' || (pref !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
