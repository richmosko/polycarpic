// Custodial Accounts states by URL hash (no hash = the full reference).
// ?dark renders the page in the dark theme.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ['full', 'empty', 'empty-viewer', 'no-prices', 'viewer', 'create', 'create-invalid', 'create-saving', 'created', 'create-refused', 'create-failed', 'create-number', 'create-warn'];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'full';
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
    });
    // A dialog open: everything behind it is inert, as in the built app.
    var open = s.indexOf('create') === 0 && s !== 'created';
    document.getElementById('app-sidebar').inert = open;
    document.querySelector('.topbar').inert = open;
    document.querySelector('main.content').inert = open;
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
