/* Καλαμαριά-info — js/settings.js v1.1
 * Εξατομίκευση ενημέρωσης: όνομα, αγαπημένος προορισμός.
 * Όλα αποθηκεύονται ΜΟΝΟ στη συσκευή (localStorage) — κανένα δεν φεύγει σε server.
 */
(function (root) {
  'use strict';
  var KA = root.KA;
  if (!KA) return;
  var S = KA.settings = {};

  var DESTS = {
    center: { label: 'το Κέντρο', short: 'Αριστοτέλους', lat: 40.6320, lon: 22.9408, ring: 'Δυτικά' },
    airport: { label: 'το Αεροδρόμιο', short: 'Αεροδρόμιο', lat: 40.5197, lon: 22.9709, ring: 'Ανατολικά' },
    ktel: { label: 'το ΚΤΕΛ Μακεδονίας', short: 'ΚΤΕΛ Μακεδονίας', lat: 40.6544298, lon: 22.9023247, ring: 'Δυτικά' },
    courts: { label: 'τα Δικαστήρια', short: 'Δικαστήρια', lat: 40.6384, lon: 22.9350, ring: 'Δυτικά' },
    hanth: { label: 'τη ΧΑΝΘ', short: 'ΧΑΝΘ', lat: 40.6267, lon: 22.9515, ring: 'Δυτικά' },
    work: { label: 'την εργασία σου', short: 'εργασία', lat: null, lon: null, ring: 'Δυτικά' }
  };

  S.name = function () {
    return String(KA.local.get('ka_user_name', '') || '').trim().slice(0, 40);
  };
  S.destKey = function () {
    var k = KA.local.get('ka_fav_dest', 'center');
    return DESTS[k] ? k : 'center';
  };
  S.dest = function () {
    var k = S.destKey(), d = DESTS[k];
    if (k === 'work') {
      var w = KA.local.get('workLocation', null);
      if (w && typeof w.lat === 'number' && typeof w.lon === 'number') {
        return { key: 'work', label: d.label, short: String(w.address || 'εργασία').split(',')[0], lat: w.lat, lon: w.lon, ring: d.ring };
      }
      return Object.assign({ key: 'center' }, DESTS.center);
    }
    return Object.assign({ key: k }, d);
  };
  S.autoSpeak = function () { return false; }; /* διατηρείται για συμβατότητα — η ενημέρωση είναι πλέον μόνο με κουμπί */
  S.cloudVoice = function () {
    var v = KA.local.get('ka_cloud_voice', '');
    return ['despina', 'kore', 'charon', 'puck'].indexOf(v) >= 0 ? v : '';
  };

  function init() {
    var nameInp = document.getElementById('user-name-input');
    if (nameInp) {
      nameInp.value = S.name();
      nameInp.addEventListener('change', function () {
        KA.local.set('ka_user_name', nameInp.value.trim().slice(0, 40));
        if (KA.city && KA.city.greeting) KA.city.greeting();
      });
    }
    var sel = document.getElementById('fav-dest-select');
    if (sel) {
      sel.value = S.destKey();
      sel.addEventListener('change', function () {
        KA.local.set('ka_fav_dest', sel.value);
      });
    }
    var cv = document.getElementById('cloud-voice-select');
    if (cv) {
      cv.value = S.cloudVoice() || 'device';
      cv.addEventListener('change', function () {
        KA.local.set('ka_cloud_voice', cv.value === 'device' ? '' : cv.value);
      });
    }
  }
  document.addEventListener('DOMContentLoaded', init);
})(window);
