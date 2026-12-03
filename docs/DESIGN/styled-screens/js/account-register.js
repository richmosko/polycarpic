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
