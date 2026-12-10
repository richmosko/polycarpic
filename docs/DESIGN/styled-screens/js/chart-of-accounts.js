// General Ledger › Chart of accounts: states by URL hash; no hash = #list.
// ?dark renders the page in the dark theme.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ['list', 'loading', 'viewer', 'empty', 'empty-viewer', 'tax-treatments', 'map-placeholder', 'journal-placeholder', 'add', 'add-tag', 'add-income', 'add-under', 'add-parent-search', 'add-parent-none', 'add-name-missing', 'add-name-chars', 'rename-chars', 'add-duplicate', 'add-saving', 'add-refused', 'added', 'rename', 'rename-duplicate', 'add-account', 'add-held-yes', 'add-cash-on-hand', 'add-asset', 'add-self-wallet', 'add-liability', 'add-equity', 'add-page-category', 'add-parent-all', 'add-custodial', 'added-custodial', 'added-account', 'menu', 'menu-used', 'menu-balance', 'menu-parent', 'menu-inactive', 'remove', 'remove-refused', 'removed', 'inactive', 'inactive-refused', 'made-inactive', 'made-active', 'add-custodial-brokerage', 'add-card', 'add-card-no', 'add-card-custodial', 'add-bad-tag', 'add-bad-parent', 'add-range-full', 'remove-children', 'remove-not-editable', 'inactive-children', 'rename-account'];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'list';
    var cur = null;
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
      if (!e.hidden) cur = e;
    });
    // The entity selector names the state's entity.
    var ent = cur && cur.dataset.entity;
    if (ent) {
      document.querySelector('.entity-selector-name').textContent = ent;
      document.querySelector('.entity-selector').setAttribute('aria-label', 'Entity: ' + ent + '. Switch entity');
    }
    // A dialog open: everything behind it is inert, as in the built app.
    var open = !!(cur && cur.querySelector('.modal-layer'));
    document.getElementById('app-sidebar').inert = open;
    document.querySelector('.topbar').inert = open;
    document.querySelectorAll('.state > :not(.modal-layer)').forEach(function (e) { e.inert = open; });
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
