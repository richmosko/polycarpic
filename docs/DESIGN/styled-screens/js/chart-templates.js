// Chart templates: states by URL hash; no hash = #new-trust. ?dark renders the dark theme.
// Each state names its page (entities, ledger, settings), which sets the breadcrumb, the active nav item and the entity selector.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ["new-person", "new-household", "new-trust", "new-business", "new-holding", "chooser-open", "chooser-no-saved", "chooser-other", "chooser-saved", "creating", "template-gone", "preview-trust", "preview-corp", "created", "chart-trust", "chart-viewer", "chart-search", "chart-search-none", "chart-corp", "picker", "picker-search", "picker-none", "save-as", "save-as-duplicate", "save-as-refused", "saved", "templates", "templates-empty", "template-menu", "template-view", "template-view-saved", "template-edit", "template-rename", "template-delete", "template-deleted"];
  var crumbs = { entities: 'Entities', ledger: 'General Ledger', settings: 'Settings \u203a Chart templates' };
  var nav = { entities: 'entities.html', ledger: 'general-ledger.html', settings: '' };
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
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
