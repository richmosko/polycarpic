// Chart templates: states by URL hash; no hash = #new-trust. ?dark renders the dark theme.
// Each state names its page (entities or ledger), which sets the breadcrumb, the active nav item and the entity selector.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ["new-person", "new-household", "new-trust", "new-business", "new-holding", "chooser-open", "chooser-own-only", "chooser-other", "chooser-copy", "creating", "copy-refused", "copy-row-refused", "copy-too-many", "preview-trust", "preview-corp", "preview-copy", "created-copy", "created", "chart-trust", "chart-viewer", "chart-search", "chart-search-none", "chart-corp", "picker", "picker-search", "picker-none"];
  var crumbs = { entities: 'Entities', ledger: 'General Ledger' };
  var nav = { entities: 'entities.html', ledger: 'general-ledger.html' };
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'new-trust';
    var cur = null;
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
      if (!e.hidden) cur = e;
    });
    if (!cur) return;
    var page = cur.dataset.page, ent = cur.dataset.entity;
    document.getElementById('ct-crumb').textContent = crumbs[page];
    document.getElementById('ct-entity').textContent = ent;
    document.getElementById('ct-entity-btn').setAttribute('aria-label', 'Entity: ' + ent + '. Switch entity');
    document.querySelectorAll('.sidebar-nav .nav-item').forEach(function (a) {
      a.classList.toggle('active', a.getAttribute('href') === nav[page]);
    });
    // The chosen row shows when the list opens: scrolled to the middle of the list.
    cur.querySelectorAll('[data-scroll-chosen]').forEach(function (l) {
      var r = l.querySelector('.is-chosen');
      if (r) l.scrollTop += r.getBoundingClientRect().top - l.getBoundingClientRect().top - (l.clientHeight - r.offsetHeight) / 2;
    });
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
