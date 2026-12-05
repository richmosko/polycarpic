// Custodial Accounts states by URL hash (no hash = the full reference).
// ?dark renders the page in the dark theme.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ['full', 'empty', 'empty-viewer', 'no-prices', 'viewer'];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'full';
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
    });
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
