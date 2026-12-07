(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ["entities", "entities-b", "selector", "selector-b", "reset", "link", "link-b", "unlocked"];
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
