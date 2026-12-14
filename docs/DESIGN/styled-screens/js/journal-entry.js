// Journal entries by hand: states by URL hash; no hash = #posted-tab.
// ?dark renders the page in the dark theme.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ['posted-tab', 'for-review', 'menu', 'menu-opening-taken', 'viewer', 'new', 'new-from-account', 'picker', 'picker-inactive', 'picker-kept', 'in-progress', 'unbalanced', 'invalid-amount', 'no-description', 'balanced', 'fifty', 'discard', 'posting', 'posted', 'refused-inactive', 'refused-not-postable', 'refused-role', 'refused-unavailable', 'refused-network', 'refused-date', 'popover', 'viewer-popover', 'correct-unchanged', 'correct-about', 'correct', 'correct-posting', 'corrected', 'correct-refused', 'opening', 'opening-loan', 'opening-invalid', 'opening-posting', 'opening-posted', 'opening-refused', 'added-offer', 'opening-on-posted', 'corrected-popover', 'opening-popover', 'opening-correct', 'opening-corrected', 'correct-inactive', 'popover-inactive'];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'posted-tab';
    var page = 'Transactions', open = false;
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
      if (!e.hidden && e.dataset.page) page = e.dataset.page;
      if (!e.hidden && e.querySelector('.modal-layer')) open = true;
    });
    // The sidebar and the breadcrumb follow the page behind the dialog.
    document.querySelectorAll('.sidebar-nav .nav-item').forEach(function (a) {
      var on = a.querySelector('.nav-label').textContent === page;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.querySelector('.breadcrumbs .crumb').textContent = page;
    // A dialog open: everything behind it is inert, as in the built app.
    document.getElementById('app-sidebar').inert = open;
    document.querySelector('.topbar').inert = open;
    document.querySelectorAll('.je-bg').forEach(function (e) { e.inert = open; });
    // Fifty lines: the dialog opens scrolled to its last line, where the work is.
    if (s === 'fifty') {
      var m = document.querySelector('[data-in="fifty"] .je-modal');
      if (m) m.scrollTop = m.scrollHeight;
    }
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
