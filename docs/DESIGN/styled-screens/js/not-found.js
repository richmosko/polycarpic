(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ['not-found', 'error', 'signed-out'];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'not-found';
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
    });
    document.title = (s === 'error' ? 'Something went wrong' : 'Page not found') + ' · Polycarpic';
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
