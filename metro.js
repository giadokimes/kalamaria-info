/* Μετρό Θεσσαλονίκης: στατικά δεδομένα και λογική ωραρίου (καμία κλήση δικτύου).
 * Πηγή: ανακοίνωση «Μετρό Θεσσαλονίκης» για το πλήρες ωράριο από 27/8/2026 (μέσω Ελεύθερος Τύπος, 27/8/2026).
 * Οι ώρες αφορούν την ΠΡΩΤΗ και την ΤΕΛΕΥΤΑΙΑ αναχώρηση από τους τερματικούς σταθμούς
 * (Νέος Σιδηροδρομικός Σταθμός, Νέα Ελβετία, Μίκρα). Αν αλλάξει το ωράριο, άλλαξε ΜΟΝΟ τις σταθερές εδώ.
 */
(function (root) {
  'use strict';

  var FIRST_DEP = 5 * 60 + 15;                       // 05:15
  // Λήξη υπηρεσίας σε λεπτά από τα μεσάνυχτα της ΗΜΕΡΑΣ ΕΝΑΡΞΗΣ (ξεπερνά τα 1440 όταν περνά τα μεσάνυχτα).
  // 0=Κυριακή ... 6=Σάββατο
  var END_BY_DAY = { 0: 24 * 60 + 30, 1: 24 * 60 + 30, 2: 24 * 60 + 30, 3: 24 * 60 + 30, 4: 24 * 60 + 30, 5: 26 * 60, 6: 26 * 60 };

  var HOURS_TABLE = [
    ['Δευτέρα – Πέμπτη', '05:15 – 00:30'],
    ['Παρασκευή – Σάββατο', '05:15 – 02:00'],
    ['Κυριακή', '05:15 – 00:30']
  ];
  var STATIONS = ['Νομαρχία', 'Καλαμαριά', 'Αρετσού', 'Νέα Κρήνη', 'Μίκρα'];
  var HEADWAY_MAIN = '3';            // λεπτά, κεντρικό τμήμα (ενδεικτικό)
  var HEADWAY_KALAMARIA = '4,5';     // λεπτά, προς Καλαμαριά (ενδεικτικό)
  var OFFICIAL_URL = 'https://www.thessmetro.gr/';

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmt(mins) {
    var m = ((mins % 1440) + 1440) % 1440;
    return pad(Math.floor(m / 60)) + ':' + pad(m % 60);
  }
  function human(mins) {
    mins = Math.max(0, Math.round(mins));
    if (mins < 60) return mins + ' λεπτά';
    var h = Math.floor(mins / 60), m = mins % 60;
    return h + ' ώρ.' + (m ? ' ' + m + ' λεπτά' : '');
  }

  // day: 0..6 (Κυρ..Σαβ) σε ώρα Αθήνας, minutes: λεπτά από τα μεσάνυχτα
  function status(day, minutes) {
    var svcDay = day, m = minutes;
    if (minutes < FIRST_DEP) { svcDay = (day + 6) % 7; m = minutes + 1440; }   // μετά τα μεσάνυχτα: ουρά της προηγούμενης ημέρας
    var end = END_BY_DAY[svcDay];
    if (m >= FIRST_DEP && m < end) {
      return { open: true, lastTime: fmt(end), minsToLast: end - m, nextTime: null, minsToOpen: 0 };
    }
    return { open: false, lastTime: fmt(end), minsToLast: 0, nextTime: fmt(FIRST_DEP), minsToOpen: (1440 + FIRST_DEP) - m };
  }

  function describe(st) {
    if (st.open) {
      var soon = st.minsToLast <= 30;
      return {
        tone: soon ? 'medium' : 'good',
        headline: 'Σε λειτουργία',
        short: 'κάθε ~' + HEADWAY_KALAMARIA + '′ προς το κέντρο',
        detail: (soon ? 'Τελευταία δρομολόγια. ' : '') + 'Τελευταία αναχώρηση από τους τερματικούς στις ' + st.lastTime + ' (σε ' + human(st.minsToLast) + ').'
      };
    }
    return {
      tone: 'bad',
      headline: 'Εκτός ωραρίου',
      short: 'πρώτη αναχώρηση ' + st.nextTime,
      detail: 'Πρώτη αναχώρηση στις ' + st.nextTime + ' (σε ' + human(st.minsToOpen) + ').'
    };
  }

  // πρωί 05:00-12:00, μεσημέρι 12:00-17:00, απόγευμα 17:00-21:00, νύχτα 21:00-05:00 (ίδια όρια με τον χαιρετισμό)
  function slot(minutes) {
    if (minutes >= 300 && minutes < 720) return 'morning';
    if (minutes >= 720 && minutes < 1020) return 'noon';
    if (minutes >= 1020 && minutes < 1260) return 'evening';
    return 'night';
  }

  function mapsUrl(name) {
    return 'https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=' + encodeURIComponent('Σταθμός Μετρό ' + name + ', Θεσσαλονίκη');
  }

  var api = {
    status: status, describe: describe, slot: slot, mapsUrl: mapsUrl, fmt: fmt, human: human,
    HOURS_TABLE: HOURS_TABLE, STATIONS: STATIONS, HEADWAY_MAIN: HEADWAY_MAIN, HEADWAY_KALAMARIA: HEADWAY_KALAMARIA, OFFICIAL_URL: OFFICIAL_URL
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.KalamariaMetro = api;
})(typeof window !== 'undefined' ? window : globalThis);
