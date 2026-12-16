// Moving an account: states by URL hash; no hash = #chart.
// ?dark renders the page in the dark theme.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ['chart', 'menu', 'menu-inactive', 'menu-nowhere', 'moved', 'moved-group', 'viewer', 'menu-move-too-large', 'menu-add-deep', 'move', 'move-picker', 'move-search', 'move-preview', 'move-saving', 'move-group', 'move-group-self', 'move-group-sail', 'preview-too-deep', 'preview-range-full', 'move-alloc', 'move-alloc-out', 'move-alloc-securities', 'move-kept', 'move-bank', 'move-name', 'move-inactive-parent', 'move-inactive', 'refused-numbers', 'refused-busy', 'refused-name', 'refused-parent', 'refused-cycle', 'refused-contra', 'refused-deep', 'refused-range-full', 'refused-move-too-large', 'refused-same-parent', 'refused-not-found', 'refused-not-editable', 'refused-wrong-class', 'refused-bad-tag', 'refused-invalid', 'add-too-deep'];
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
