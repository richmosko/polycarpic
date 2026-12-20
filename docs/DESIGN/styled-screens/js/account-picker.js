// The account picker (POLY-262 design): states by URL hash; no hash = #a-open.
// ?dark renders the page in the dark theme.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ['a-closed', 'a-open', 'a-deep', 'a-search', 'a-number', 'a-none', 'a-focus', 'b-closed', 'b-open', 'b-deep', 'b-search', 'b-number', 'b-none', 'b-focus'];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'a-open';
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
      if (r) l.scrollTop += r.getBoundingClientRect().top - l.getBoundingClientRect().top - l.clientHeight / 2 + r.offsetHeight / 2;
    });
    // On a phone the open list may sit below the fold: bring it into view.
    var p = cur && innerWidth <= 760 && cur.querySelector('.pk-pop');
    if (p) p.scrollIntoView({ block: 'center' });
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
