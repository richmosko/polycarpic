// Custodial accounts and their feeds: states by URL hash; no hash = #cards.
// ?dark renders the page in the dark theme.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ["cards", "menu-fed", "menu-fed-owner-only", "menu-unfed", "menu-new", "menu-ended", "card-moved", "card-after-unlink", "feed-ended", "card-open", "end-feed", "end-feed-posted-floor", "end-feed-blocked", "end-feed-mfa", "end-feed-refused", "menu-open", "card-held", "viewer", "ca-empty", "link-map", "link-map-empty", "link-map-error", "link-map-refused", "link-map-future", "link-map-none", "change-ended", "change-untrack", "change-untrack-pick", "change-mfa", "unlink-confirm", "unlink-confirm-pick", "unlinked", "fr-held", "fr-refused-review", "fr-refused-row", "fr-post-selected", "add-held-yes", "added-custodial", "move", "move-earlier", "move-earlier-blocked", "move-later", "move-later-blocked", "move-no-reason", "move-nothing-held", "move-mfa", "move-moving", "move-refused-hand", "move-refused-posted", "move-refused-role", "move-refused-network", "moved", "move-owners-told", "je-fed", "je-fed-date-error", "je-fed-refused", "je-unfed", "je-picker", "je-line-in-feed", "je-linked-meanwhile", "opening-unfed"];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'cards';
    var page = 'Custodial Accounts', open = false;
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
      if (!e.hidden && e.dataset.page) page = e.dataset.page;
      if (!e.hidden && e.querySelector('.modal-layer')) open = true;
    });
    document.querySelectorAll('.sidebar-nav .nav-item').forEach(function (a) {
      var on = a.querySelector('.nav-label').textContent === page;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.querySelector('.breadcrumbs .crumb').textContent = page;
    document.getElementById('app-sidebar').inert = open;
    document.querySelector('.topbar').inert = open;
    document.querySelectorAll('.je-bg').forEach(function (e) { e.inert = open; });
    var m = !open && innerWidth <= 760 && document.querySelector('.je-bg:not([hidden]) [role="menu"]');
    if (m) m.scrollIntoView({ block: 'center' });
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
