// Custodial Accounts › Connections: states by URL hash; no hash = #list.
// ?dark renders the page in the dark theme.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ['list', 'viewer', 'loading', 'empty', 'empty-viewer', 'no-providers', 'connect-provider', 'connect-many', 'step-up', 'connect-discovering', 'connect-map', 'connect-saving', 'connect-none-found', 'connect-error', 'connect-unavailable', 'connect-too-many', 'connected', 'sync-running', 'sync-result', 'sync-nothing', 'sync-rate-limited', 'sync-limit-tomorrow', 'sync-untracked', 'sync-failed', 'sync-failed-busy', 'sync-failed-viewer', 'unlink-confirm', 'unlinking', 'unlinked', 'revoke-failing', 'change-accounts', 'connect-save-failed', 'change-save-failed', 'unlink-failed', 'unlink-too-many', 'unlink-gone', 'attention-principal', 'attention-key', 'slow-unlink', 'slow-unlink-viewer', 'slow-unlink-owner', 'unlink-retry-failed', 'unmapped', 'link-off', 'link-off-unlinking', 'link-off-viewer', 'link-off-empty', 'link-off-empty-viewer', 'schedule-off', 'schedule-off-viewer', 'no-custodial', 'no-custodial-viewer', 'connect-map-none', 'map-attach', 'map-create', 'map-type-missing', 'map-create-none', 'map-confirm', 'map-partial', 'map-already-linked', 'map-long', 'change-create'];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'list';
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
    });
    // A dialog open: everything behind it is inert, as in the built app.
    var open = !!document.querySelector('[data-in="' + s + '"] .modal-layer');
    document.getElementById('app-sidebar').inert = open;
    document.querySelector('.topbar').inert = open;
    document.querySelectorAll('.state > :not(.modal-layer)').forEach(function (e) { e.inert = open; });
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
