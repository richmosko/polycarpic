// Settings › Export: states by URL hash (no hash = #export). ?dark for dark mode.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ["export", "first", "last-empty", "last-other", "step-up", "working-start", "working", "done", "done-empty", "done-unposted", "failed", "dropped", "too-big", "too-many", "check-working", "check-ok", "check-changed", "check-not-reached", "check-no-head", "check-other", "check-unreadable", "check-failed", "not-found", "no-mfa", "locked", "locked-all", "reached-from"];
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
