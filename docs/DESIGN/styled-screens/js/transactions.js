document.addEventListener('click', (e) => {
  const btn = e.target.closest('.je-copy');
  if (!btn) return;
  navigator.clipboard?.writeText(btn.dataset.id);
  btn.classList.add('copied');
  setTimeout(() => btn.classList.remove('copied'), 1200);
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
function selectFromHash() {
  const panel = location.hash ? document.getElementById(location.hash.slice(1)) : null;
  if (panel?.matches('[role="tabpanel"]')) selectTab(panel.id);
}
window.addEventListener('hashchange', selectFromHash);
selectFromHash();
