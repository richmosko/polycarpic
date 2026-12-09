// Settings › Export: states by URL hash (no hash = #export). ?dark for dark mode.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ["export", "first", "step-up", "working", "done", "done-empty", "failed", "check-working", "check-ok", "check-bad", "check-file-changed", "check-unreadable", "check-other", "viewer", "no-mfa", "locked", "locked-all", "reached-from"];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = states[0];
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
    });
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
