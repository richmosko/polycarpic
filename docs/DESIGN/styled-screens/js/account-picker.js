// The account picker (POLY-262 design): states by URL hash; no hash = #open.
// ?dark renders the page in the dark theme.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ['closed', 'open', 'deep', 'search', 'number', 'none', 'focus'];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'open';
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
    });
    var cur = document.querySelector('[data-in="' + s + '"]');
    var ent = (cur && cur.dataset.entity) || 'Mosko household';
    document.querySelector('.entity-selector-name').textContent = ent;
    document.querySelector('.entity-selector').setAttribute('aria-label', 'Entity: ' + ent + '. Switch entity');
    // A dialog open: everything behind it is inert, as in the built app.
    var open = !!(cur && cur.querySelector('.modal-layer'));
    document.getElementById('app-sidebar').inert = open;
    document.querySelector('.topbar').inert = open;
    document.querySelectorAll('.state > :not(.modal-layer)').forEach(function (e) { e.inert = open; });
    // The chosen (or active) row shows when the list opens: scrolled to the middle of the list.
    if (cur) cur.querySelectorAll('[data-scroll-to]').forEach(function (l) {
      var r = cur.querySelector('#' + l.dataset.scrollTo);
      if (!r) return;
      // Its parent row sits just under the rows held at the top, with the chosen row below it; when the chosen row would then
      // fall below the list's foot, it sits in the middle of the room under the held rows instead.
      var li = r.closest('li'), held = 0, b = li.parentElement.closest('.pk-block');
      for (var x = b; x; x = x.parentElement.closest('.pk-block')) held += x.querySelector('li.is-stuck').offsetHeight;
      var par = li.previousElementSibling, lvl = +li.getAttribute('aria-level');
      while (par && !(par.getAttribute('aria-level') && +par.getAttribute('aria-level') < lvl)) par = par.previousElementSibling;
      var top = function (e) { return e.getBoundingClientRect().top - l.getBoundingClientRect().top; };
      l.scrollTop += par && !par.classList.contains('is-stuck') ? top(par) - held : top(r) - held;
      if (top(r) + r.offsetHeight > l.clientHeight) l.scrollTop += top(r) - held - (l.clientHeight - held) / 2 + r.offsetHeight / 2;
    });
    // On a phone the open list may sit below the fold: bring it into view.
    var p = cur && innerWidth <= 760 && cur.querySelector('.pk-pop');
    if (p) p.scrollIntoView({ block: 'center' });
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
