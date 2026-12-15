// Contra accounts: states by URL hash; no hash = #chart.
// ?dark renders the page in the dark theme.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ['chart', 'picker-under', 'picker-je', 'add-no-under', 'add-asset-off', 'add-asset-on', 'add-liability-on', 'add-equity-off', 'add-equity-on', 'add-under-contra', 'cat-off', 'cat-on', 'cat-expense-on', 'opening-contra', 'opening-contra-liability', 'je-contra-asset', 'je-contra-equity', 'je-contra-income', 'je-gloss', 'edit-unused', 'edit-editable', 'edit-locked', 'edit-refused', 'tree'];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'chart';
    var open = false;
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
      if (!e.hidden && e.querySelector('.modal-layer')) open = true;
    });
    // A dialog open: everything behind it is inert, as in the built app.
    document.getElementById('app-sidebar').inert = open;
    document.querySelector('.topbar').inert = open;
    document.querySelectorAll('.je-bg').forEach(function (e) { e.inert = open; });
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
