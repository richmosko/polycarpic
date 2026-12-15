// Combine posted entries: states by URL hash; no hash = #posted.
// ?dark renders the page in the dark theme.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ["posted", "select-two", "select-three", "select-one", "select-dates", "select-hand", "select-unmatched", "viewer", "posted-empty", "combine", "combine-about", "combine-lines", "combine-off", "combine-zero", "combine-posting", "combine-done", "combine-done-popover", "original-popover", "viewer-combine-popover", "refused-changed", "refused-generic", "refused-network"];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'posted';
    var open = false;
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
      if (!e.hidden && e.querySelector('.modal-layer')) open = true;
    });
    document.getElementById('app-sidebar').inert = open;
    document.querySelector('.topbar').inert = open;
    document.querySelectorAll('.je-bg').forEach(function (e) { e.inert = open; });
    // On a phone an open popover may sit below the fold: bring it into view.
    var m = !open && innerWidth <= 760 && document.querySelector('.je-ov:not([hidden]) .je-popover');
    if (m) m.scrollIntoView({ block: 'start' });
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
