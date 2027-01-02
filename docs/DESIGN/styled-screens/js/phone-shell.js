(function () {
  if (/[?&]dark\b/.test(location.search)) document.documentElement.classList.add('dark');
  var states = ['closed', 'menu-open', 'menu-avatar', 'no-entity', 'one-entity', 'several', 'switcher-open', 'more-open', 'drill-down', 'unread', 'menu-unread', 'menu-avatar-unread'];
  var set = function () {
    var s = location.hash.slice(1);
    if (states.indexOf(s) < 0) s = 'closed';
    document.querySelectorAll('[data-in]').forEach(function (e) {
      e.hidden = e.dataset.in.split(' ').indexOf(s) < 0;
    });
    var shell = document.querySelector('.shell');
    var avatar = s === 'menu-avatar' || s === 'menu-avatar-unread';
    var open = s === 'menu-open' || s === 'menu-unread' || avatar;
    shell.classList.toggle('menu-open', open);
    document.getElementById('menu-trigger').setAttribute('aria-expanded', String(open));
    document.getElementById('avatar-trigger').setAttribute('aria-expanded', String(avatar));
    document.getElementById('shell-main').inert = open;
  };
  addEventListener('DOMContentLoaded', set);
  addEventListener('hashchange', set);
})();
