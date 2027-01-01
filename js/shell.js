/* Καλαμαριά-info — js/shell.js v1
 * Shell χωρίς inline κώδικα: service worker, deep links, modal, τοπικά δεδομένα,
 * διάγνωση φόρτωσης, προσβασιμότητα. Επιτρέπει CSP script-src 'self'.
 */
/* Ανίχνευση αποτυχίας φόρτωσης script — πριν φορτωθούν τα υπόλοιπα. */
window.__kaFailed = [];
window.addEventListener('error', function (e) {
  var t = e.target;
  if (t && t.tagName === 'SCRIPT' && t.src) window.__kaFailed.push(t.src);
}, true);
/* Shell: service worker, deep links, προσβασιμότητα modal, τοπικά δεδομένα, διάγνωση. */
(function () {
  'use strict';

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }

  function openView(name) {
    if (!name) return;
    var el = document.querySelector('.nav-item[data-view="' + name + '"]') ||
             document.querySelector('.menu-item[data-view="' + name + '"]') ||
             document.querySelector('.qa-btn[data-view="' + name + '"]');
    if (el) el.click();
  }

  function diagnose() {
    var missing = [];
    var failed = window.__kaFailed || [];
    if (!window.KalamariaMetro) missing.push('metro.js');
    if (!window.KalamariaGeo) missing.push('geo.js');
    if (!window.KA) missing.push('js/core.js');
    else {
      if (!window.KA.transit) missing.push('js/transit.js');
      if (!window.KA.city) missing.push('js/city.js');
      if (!window.KA.services) missing.push('js/services.js');
    }
    if (!window.KalamariaLinesModal) missing.push('lines-modal.js');
    if (!missing.length && !failed.length) return;

    var slot = document.getElementById('boot-error-slot');
    if (!slot) return;
    var list = missing.length ? missing : failed.map(function (u) { return u.split('/').slice(-2).join('/'); });
    var html = '<div class="boot-error"><b>Δεν φορτώθηκαν αρχεία της εφαρμογής</b>' +
      'Τα κουμπιά δεν θα λειτουργήσουν μέχρι να ανέβουν σωστά. Λείπουν ή αποτυγχάνουν:';
    list.forEach(function (m) { html += '<code>' + m + '</code>'; });
    html += '<br>Έλεγξε ότι υπάρχει φάκελος <b>js</b> στη ρίζα με τα πέντε αρχεία ' +
      '(core, transit, city, services, boot) και ότι το <b>app.js</b> δεν αναφέρεται πια.' +
      '</div>';
    slot.innerHTML = html;
  }

  document.addEventListener('DOMContentLoaded', function () {
    setTimeout(diagnose, 400);

    var params = new URLSearchParams(location.search);
    var v = params.get('view');
    if (v) setTimeout(function () { openView(v); }, 120);

    var modal = document.getElementById('notifications-modal');
    var lastFocus = null;
    if (modal) {
      var sync = function () {
        var open = !modal.classList.contains('hidden');
        document.body.classList.toggle('modal-open', open);
        if (open) {
          lastFocus = document.activeElement;
          var c = modal.querySelector('.close-btn');
          if (c) c.focus();
        } else if (lastFocus && lastFocus.focus) {
          try { lastFocus.focus(); } catch (e) {}
          lastFocus = null;
        }
      };
      new MutationObserver(sync).observe(modal, { attributes: true, attributeFilter: ['class'] });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
          if (typeof window.closeNotifications === 'function') window.closeNotifications();
          else modal.classList.add('hidden');
        }
      });
    }

    if (typeof window.closeNotifications !== 'function') {
      window.closeNotifications = function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        var m = document.getElementById('notifications-modal');
        if (m) m.classList.add('hidden');
      };
    }
    if (typeof window.saveWorkAddress !== 'function') {
      window.saveWorkAddress = function () {
        var st = document.getElementById('work-address-status');
        if (st) {
          st.textContent = 'Τα αρχεία js/services.js δεν φορτώθηκαν — δες το μήνυμα στην κορυφή.';
          st.style.color = '#C0392B';
        }
        diagnose();
      };
    }

    var clear = document.getElementById('btn-clear-local');
    if (clear) {
      clear.addEventListener('click', function () {
        var keys = ['kal_last_pos', 'kal_last_addr', 'kal_inside', 'workLocation', 'ka_splash', 'ka_splash_seen', 'ka_stop', 'ka_favs', 'ka_pos_v2', 'ka_user_name', 'ka_fav_dest', 'ka_auto_speak', 'ka_cloud_voice'];
        try { keys.forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {}
        var inp = document.getElementById('work-address-input');
        if (inp) inp.value = '';
        var nm = document.getElementById('user-name-input');
        if (nm) nm.value = '';
        var fd = document.getElementById('fav-dest-select');
        if (fd) fd.value = 'center';
        var cv = document.getElementById('cloud-voice-select');
        if (cv) cv.value = 'device';
        var card = document.getElementById('work-route-card');
        if (card) card.hidden = true;
        var st = document.getElementById('work-address-status');
        if (st) {
          st.textContent = 'Τα τοπικά δεδομένα διαγράφηκαν από τη συσκευή.';
          st.style.color = 'var(--good-text)';
        }
      });
    }

    document.querySelectorAll('.tab-mini').forEach(function (b) {
      b.addEventListener('click', function () {
        var group = b.closest('.tabs-mini');
        if (!group) return;
        group.querySelectorAll('.tab-mini').forEach(function (x) {
          x.setAttribute('aria-selected', x === b ? 'true' : 'false');
        });
      });
    });

    document.querySelectorAll('.nav-item').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('.nav-item').forEach(function (x) { x.removeAttribute('aria-current'); });
        b.setAttribute('aria-current', 'page');
      });
    });
  });
})();
/* Δέσιμο των χειριστών που παλιά ήταν inline onclick. */
(function () {
  'use strict';
  document.addEventListener('DOMContentLoaded', function () {
    var save = document.getElementById('btn-save-work');
    if (save) save.addEventListener('click', function () {
      if (typeof window.saveWorkAddress === 'function') window.saveWorkAddress();
    });
    var modal = document.getElementById('notifications-modal');
    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal && typeof window.closeNotifications === 'function') window.closeNotifications();
      });
      var sheet = modal.querySelector('.modal-content');
      if (sheet) sheet.addEventListener('click', function (e) { e.stopPropagation(); });
      var close = document.getElementById('btn-close-notif');
      if (close) close.addEventListener('click', function () {
        if (typeof window.closeNotifications === 'function') window.closeNotifications();
      });
    }
    var skip = document.querySelector('.skip-link');
    if (skip) skip.addEventListener('click', function () {
      var m = document.getElementById('main');
      if (m) { m.setAttribute('tabindex', '-1'); m.focus(); }
    });
  });
})();
