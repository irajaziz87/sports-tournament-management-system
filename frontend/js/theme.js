/*
 * Applies the saved light/dark theme BEFORE the page is painted (loaded in <head>,
 * not as a module) so dark-mode users never see a white flash.
 * The theme is a display preference only - no application data is stored in the browser.
 */
(function applySavedTheme() {
  var saved = localStorage.getItem('stms_theme');
  var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.setAttribute('data-theme', saved || (prefersDark ? 'dark' : 'light'));
})();
