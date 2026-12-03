document.addEventListener('click', (e) => {
  const btn = e.target.closest('.je-copy');
  if (!btn) return;
  navigator.clipboard?.writeText(btn.dataset.id);
  btn.classList.add('copied');
  setTimeout(() => btn.classList.remove('copied'), 1200);
});
document.addEventListener('click', (e) => {
  const btn = e.target.closest('.je-toggle');
  if (!btn) return;
  const open = btn.getAttribute('aria-expanded') !== 'true';
  btn.setAttribute('aria-expanded', open);
  document.getElementById(btn.getAttribute('aria-controls')).hidden = !open;
});
const tabs = [...document.querySelectorAll('[role="tab"]')];
function selectTab(panelId) {
  tabs.forEach((tab) => {
    const panel = tab.getAttribute('aria-controls');
    tab.classList.toggle('active', panel === panelId);
    tab.setAttribute('aria-selected', panel === panelId);
    document.getElementById(panel).hidden = panel !== panelId;
  });
}
document.addEventListener('click', (e) => {
  const tab = e.target.closest('[role="tab"]');
  if (!tab) return;
  selectTab(tab.getAttribute('aria-controls'));
  history.replaceState(null, '', '#' + tab.getAttribute('aria-controls'));
});
function openFromHash() {
  const target = location.hash && document.getElementById(location.hash.slice(1));
  if (!target) return;
  const panel = target.closest('[role="tabpanel"]');
  if (panel) selectTab(panel.id);
  const toggle = target.querySelector(':scope > .je-toggle-cell .je-toggle');
  if (!toggle) return;
  if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
  target.scrollIntoView({ block: 'center' });
}
window.addEventListener('hashchange', openFromHash);
openFromHash();
