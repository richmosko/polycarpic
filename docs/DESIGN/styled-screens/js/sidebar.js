// The sidebar collapse/expand buttons (was an inline onclick on each, which the docs
// server's CSP refuses): one delegated listener, the same class change.
document.addEventListener('click', function (e) {
  var side = document.getElementById('app-sidebar');
  if (!side) return;
  if (e.target.closest('.sidebar-collapse')) side.classList.add('collapsed');
  else if (e.target.closest('.sidebar-expand')) side.classList.remove('collapsed');
});
