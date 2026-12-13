// Entries on linked accounts: states by URL hash; no hash = #ca-menu.
// ?dark renders the page in the dark theme.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ["ca-menu", "ca-menu-opening-taken", "ca-menu-no-imports", "ca-menu-brokerage", "ca-viewer", "ca-empty", "chart-menu", "chart-menu-no-imports", "adjust-popover", "adjust-posted", "adjust-correct", "adjust-correct-changed", "adjust-corrected", "adjust", "adjust-filled", "adjust-offset", "adjust-offset-picker", "adjust-card", "adjust-date-error", "adjust-refused-feed", "adjust-invalid", "adjust-pending", "adjust-dup", "adjust-dup-posted", "adjust-posting", "adjust-refused-role", "adjust-refused-network", "adjust-refused-unavailable", "adjust-brokerage", "posted", "viewer-posted", "viewer-popover", "for-review-mirror", "for-review-before-opening", "review-before-opening-refused", "opening-on-posted", "opening-popover", "opening", "opening-date-error", "opening-card", "opening-posting", "opening-refused-feed", "opening-refused-exists", "opening-posted", "picker-obe", "picker-transit", "picker-gains", "picker-adjustments", "picker-linked", "post-selected-before-opening"];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'ca-menu';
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
    // On a phone an open actions menu may sit below the fold: bring it into view.
    var m = !open && innerWidth <= 760 && document.querySelector('.je-bg:not([hidden]) [role="menu"]');
    if (m) m.scrollIntoView({ block: 'center' });
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
