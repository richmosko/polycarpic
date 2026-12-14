// Correct an imported entry: states by URL hash; no hash = #posted.
// ?dark renders the page in the dark theme.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ["posted", "popover", "popover-transfer", "popover-closed", "viewer", "viewer-popover", "viewer-corrected-popover", "quick-picker", "quick-confirm", "quick-desc", "quick-desc-dialog", "quick-refused", "quick-network", "refused-check", "refused-import-check", "quick-done", "corrected-wf-popover", "correct", "correct-about", "correct-why", "correct-category", "correct-text", "correct-posting", "correct-inactive", "correct-grouped", "split", "split-off", "split-picker", "split-posting", "corrected", "corrected-popover", "original-popover", "refused-corrected", "refused-corrected-bare", "refused-role", "refused-not-postable", "refused-closed", "refused-network"];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'posted';
    var page = 'Transactions', open = false;
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
      if (!e.hidden && e.dataset.page) page = e.dataset.page;
      if (!e.hidden && e.querySelector('.modal-layer')) open = true;
    });
    document.getElementById('app-sidebar').inert = open;
    document.querySelector('.topbar').inert = open;
    document.querySelectorAll('.je-bg').forEach(function (e) { e.inert = open; });
    // On a phone an open popover or picker may sit below the fold: bring it into view.
    var m = !open && innerWidth <= 760 && document.querySelector('.je-ov:not([hidden]) .je-popover, .je-bg:not([hidden]) .ci-cat-cell .combo-pop');
    if (m) m.scrollIntoView({ block: 'start' });
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
