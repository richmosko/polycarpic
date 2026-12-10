// Transactions › For review and Posted (imported drafts): states by URL hash; no hash = #for-review.
// ?dark renders the page in the dark theme.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ['for-review', 'loading', 'empty-new', 'caught-up', 'selected', 'selected-mixed', 'group-over-cap',
    'post-many', 'post-many-stopped', 'bulk-result', 'review-pass', 'bank-details', 'rule-override', 'rule-remove', 'gate-fail',
    'create-rule', 'split', 'out-of-balance', 'mixed-sides', 'group', 'posting', 'posted', 'refused', 'viewer', 'viewer-dialog', 'posted-tab', 'posted-tab-viewer',
    'sources', 'row-post-changed', 'suggest-bank', 'suggest-none', 'suggest-inactive', 'account-search', 'blocked-card', 'entry-popover'];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'for-review';
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
    });
    // The entity selector names the state's entity (Family Trust unless the state says otherwise).
    var cur = document.querySelector('[data-in="' + s + '"]');
    var ent = (cur && cur.dataset.entity) || 'Family Trust';
    document.querySelector('.entity-selector-name').textContent = ent;
    document.querySelector('.entity-selector').setAttribute('aria-label', 'Entity: ' + ent + '. Switch entity');
    document.querySelectorAll('[data-indeterminate]').forEach(function (e) { e.indeterminate = true; });
    document.querySelectorAll('[data-inert]').forEach(function (e) { e.inert = true; });
    // A dialog open: everything behind it is inert, as in the built app.
    var open = !!document.querySelector('[data-in="' + s + '"] .modal-layer');
    document.getElementById('app-sidebar').inert = open;
    document.querySelector('.topbar').inert = open;
    document.querySelectorAll('.state > :not(.modal-layer)').forEach(function (e) { e.inert = open; });
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
