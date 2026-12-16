// Account register: states by URL hash; no hash = #register. ?dark renders the dark theme.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ["register", "register-viewer", "register-entry-loading", "register-entry-error", "register-contra", "register-empty", "register-expense"];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'register';
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
    });
    var st = document.querySelector('.state:not([hidden])');
    var crumbs = document.querySelectorAll('.breadcrumbs .crumb');
    if (st && crumbs.length) crumbs[crumbs.length - 1].textContent = st.dataset.crumb;
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
  document.addEventListener('click', function (e) {
    var c = e.target.closest('.je-copy');
    if (c) { if (navigator.clipboard) navigator.clipboard.writeText(c.dataset.id); c.classList.add('copied'); setTimeout(function () { c.classList.remove('copied'); }, 1200); return; }
    var b = e.target.closest('.je-toggle');
    if (!b) return;
    var open = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', open);
    document.getElementById(b.getAttribute('aria-controls')).hidden = !open;
  });
})();
