/* Καλαμαριά-info — js/boot.js v1
 * Εκκίνηση, πλοήγηση, PWA, ταυτότητα. Δεν περιέχει λογική πεδίων.
 */
(function (root) {
  'use strict';
  var KA = root.KA;
  if (!KA) return;

  function showView(v, opts) {
    opts = opts || {};
    KA.$$('.tab-content').forEach(function (t) { t.classList.remove('active'); });
    KA.$$('.nav-item').forEach(function (n) { n.classList.remove('active'); n.removeAttribute('aria-current'); });
    var target = document.getElementById('view-' + v);
    if (target) target.classList.add('active');
    var nav = KA.$('.nav-item[data-view="' + v + '"]');
    if (nav) { nav.classList.add('active'); nav.setAttribute('aria-current', 'page'); }
    root.scrollTo({ top: 0, behavior: 'auto' });
    KA.stopSpeak();
    if (v === 'transit' && KA.transit) KA.transit.refresh();
    if (v === 'news' && KA.services) KA.services.loadNews();
    if (v === 'health' && KA.services) {
      var tab = opts.health === 'hospitals' ? 'hospitals' : 'pharmacies';
      KA.$$('.tab-mini[data-health]').forEach(function (b) {
        var on = b.dataset.health === tab;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      KA.services.loadHealth(tab);
    }
    if (v === 'metro' && KA.city) KA.city.renderMetro();
    if (v === 'airport' && KA.services) KA.services.loadAirport('arrivals');
    if (v === 'home' && KA.city) KA.city.renderNow();
  }
  KA.showView = showView;

  function initNav() {
    KA.$$('.nav-item, .qa-btn, .menu-item[data-view]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        var v = b.dataset.view;
        if (v) { e.preventDefault(); showView(v, { health: b.dataset.health }); }
      });
    });
    KA.$$('.tab-mini[data-health]').forEach(function (b) {
      b.addEventListener('click', function () {
        KA.$$('.tab-mini[data-health]').forEach(function (x) {
          x.classList.remove('active');
          x.setAttribute('aria-selected', 'false');
        });
        b.classList.add('active');
        b.setAttribute('aria-selected', 'true');
        KA.services.loadHealth(b.dataset.health);
      });
    });
    KA.$$('.tab-mini[data-flight]').forEach(function (b) {
      b.addEventListener('click', function () {
        KA.$$('.tab-mini[data-flight]').forEach(function (x) {
          x.classList.remove('active');
          x.setAttribute('aria-selected', 'false');
        });
        b.classList.add('active');
        b.setAttribute('aria-selected', 'true');
        KA.services.loadAirport(b.dataset.flight);
      });
    });
    document.addEventListener('click', function (e) {
      if (e.target.closest('[data-action="emergency"]')) {
        var s = document.getElementById('emergency-sheet');
        if (s) {
          s.hidden = !s.hidden;
          if (!s.hidden) s.scrollIntoView({ behavior: KA.reduced() ? 'auto' : 'smooth', block: 'nearest' });
        }
        return;
      }
      if (e.target.closest('[data-action="board-refresh"]')) { KA.city.loadNotices(); return; }
      var more = e.target.closest('[data-action="board-more"]');
      if (more) {
        KA.$$('.board-item.board-hidden').forEach(function (x) { x.classList.remove('board-hidden'); });
        more.remove();
        return;
      }
      var n = e.target.closest('.now-action[data-view]');
      if (n) showView(n.dataset.view, { health: n.dataset.health });
    });
    var rt = document.getElementById('btn-refresh-traffic');
    if (rt) rt.addEventListener('click', function () { KA.city.loadTraffic(); });
    var ro = document.getElementById('btn-refresh-oasth');
    if (ro) ro.addEventListener('click', function () { KA.transit.refresh(); });
    var ar = document.getElementById('btn-alert-route');
    if (ar) ar.addEventListener('click', function () { showView('routes'); });
    var nb = document.getElementById('btn-notifications');
    if (nb) nb.addEventListener('click', function () { KA.city.openNotifications(); });
  }

  function initBrand() {
    var left = KA.$('.header-left');
    if (left && !document.getElementById('ka-logo')) {
      var wrap = document.createElement('span');
      wrap.id = 'ka-logo';
      wrap.className = 'ka-logo';
      var img = document.createElement('img');
      img.className = 'ka-logo-img';
      img.src = 'logo-kalamaria.png';
      img.alt = 'Καλαμαριά-info';
      img.decoding = 'async';
      img.addEventListener('load', function () { wrap.classList.add('has-img'); });
      img.addEventListener('error', function () { wrap.classList.remove('has-img'); });
      var mono = document.createElement('span');
      mono.className = 'ka-logo-mono';
      mono.setAttribute('aria-hidden', 'true');
      mono.textContent = 'Κ';
      wrap.appendChild(img);
      wrap.appendChild(mono);
      left.insertBefore(wrap, left.firstChild);
      document.body.classList.add('ka-has-logo');
    }
    var more = document.getElementById('view-more');
    if (more && !document.getElementById('ka-brand')) {
      var box = document.createElement('div');
      box.id = 'ka-brand';
      box.className = 'ka-brand';
      var im = document.createElement('img');
      im.src = 'logo-kalamaria-512.png';
      im.alt = 'Έμβλημα Καλαμαριά-info';
      im.addEventListener('error', function () { im.style.display = 'none'; });
      var t = document.createElement('div');
      t.className = 'kb-t';
      t.innerHTML = '<b>Καλαμαριά-info</b>' +
        '<span>Οδηγός πόλης για την Καλαμαριά. Μετρό, λεωφορεία, κίνηση, εφημερίες, πτήσεις.</span>' +
        '<em>ΕΚΔΟΣΗ ' + KA.esc(KA.version) + '</em>';
      box.appendChild(im);
      box.appendChild(t);
      more.insertBefore(box, more.firstChild);
    }
  }

  function initPWA() {
    var deferred = null;
    root.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferred = e;
      var b = document.getElementById('btn-install');
      if (!b) return;
      b.hidden = false;
      b.addEventListener('click', function () {
        if (!deferred) return;
        deferred.prompt();
        deferred.userChoice.then(function () { deferred = null; b.hidden = true; });
      });
    });
  }

  function splash() {
    if (KA.local.get('ka_splash_seen', false)) return;
    if (KA.reduced()) return;
    KA.local.set('ka_splash_seen', true);
    var el = document.createElement('div');
    el.className = 'ka-splash';
    var inner = document.createElement('div');
    inner.className = 'ka-splash-in';
    var img = document.createElement('img');
    img.src = 'logo-kalamaria-512.png';
    img.alt = '';
    img.addEventListener('error', function () { img.style.display = 'none'; });
    var b = document.createElement('b');
    b.textContent = 'Καλαμαριά-info';
    var sp = document.createElement('span');
    sp.textContent = 'Για την Καλαμαριά';
    inner.appendChild(img); inner.appendChild(b); inner.appendChild(sp);
    el.appendChild(inner);
    document.body.appendChild(el);
    requestAnimationFrame(function () { el.classList.add('in'); });
    var done = false;
    function kill() {
      if (done) return;
      done = true;
      el.classList.add('out');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 400);
    }
    el.addEventListener('click', kill);
    setTimeout(kill, 900);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1600);
  }

  document.addEventListener('DOMContentLoaded', function () {
    initBrand();
    splash();
    initNav();
    initPWA();
    KA.locate().then(function () {
      KA.city.init();
      KA.services.init();
      KA.transit.init();
    });
  });
})(window);
