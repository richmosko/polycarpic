// General Ledger: states by URL hash; no hash = #chart. A #je-… hash opens #journal on that row.
// ?dark renders the page in the dark theme.
(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ["chart", "chart-viewer", "chart-loss", "chart-empty", "map", "map-viewer", "map-loss", "map-empty", "journal", "journal-viewer", "date-range", "journal-none", "journal-empty", "journal-loading", "journal-error", "chart-five", "chart-five-capital", "map-five-capital"];
  var set = function () {
    var h = location.hash.slice(1);
    var je = /^je-\d{6}$/.test(h) ? h : null;
    var s = je ? 'journal' : h;
    if (states.indexOf(s) < 0) s = 'chart';
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
    });
    var ent = document.querySelector('.state:not([hidden])');
    if (ent) document.querySelector('.entity-selector-name').textContent = ent.dataset.entity;
    if (je) {
      var row = document.getElementById(je);
      if (row) {
        var t = row.querySelector('.je-toggle');
        if (t && t.getAttribute('aria-expanded') !== 'true') t.click();
        row.scrollIntoView({ block: 'center' });
      }
    }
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
