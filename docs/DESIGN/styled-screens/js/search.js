// Search: states by URL hash; no hash = #results. ?dark renders the dark theme.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ["closed", "open", "results", "single-entity", "journal-id", "loading", "error", "no-match", "long", "show-all", "viewer"];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'results';
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
    });
    // #show-all is #long with a group opened: its list is shown scrolled to the end, where the cap line is.
    if (s === 'show-all') { var b = document.querySelector('[data-in="show-all"] .search-body'); if (b) b.scrollTop = b.scrollHeight; }
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
