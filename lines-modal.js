/**
 * Καλαμαριά-info — lines-modal.js v2
 * Modal πλήρους διαδρομής ανά κατεύθυνση, με ώρες ΑΓΚΥΡΩΜΕΝΕΣ στο τώρα.
 *
 * Διορθώσεις από v1:
 *  1. Δεν δείχνει πια sample_departure (μία αυθαίρετη ώρα δείγματος).
 *     Υπολογίζει μετατοπίσεις ανά στάση από το μοτίβο και τις προσθέτει στην
 *     ΕΠΟΜΕΝΗ αναχώρηση της αφετηρίας για τις υπηρεσίες που ισχύουν σήμερα.
 *     Αν η σημερινή εξυπηρέτηση τελείωσε, βρίσκει την επόμενη ημέρα με dịch.
 *  2. Ανοίγει στην κατεύθυνση της στάσης που πατήθηκε, όχι πάντα στην πρώτη.
 *  3. Χρυσό ΜΟΝΟ στους κωδικούς γραμμών. Οι αριθμοί στάσεων ουδέτεροι·
 *     το «εντός Δήμου» δηλώνεται με διακριτικό, όχι με δεύτερη κωδικοποίηση.
 *  4. Οι caches έχουν TTL — δεν κρατούν παλιά δεδομένα μέχρι reload.
 *  5. Ώρες 24h χωρίς δευτερόλεπτα, με ένδειξη (+1) όταν περνούν τα μεσάνυχτα.
 *  6. Τονίζει τη στάση που πατήθηκε μέσα στη διαδρομή.
 *
 * Δεν αγγίζει worker / telematics / live αφίξεις.
 */
(function (root) {
  'use strict';

  var INDEX_PATH = 'data/oseth_lines_index.json';
  var OSETH_URL = 'https://oseth.com.gr/';
  var TTL = 10 * 60 * 1000;
  var G2L = { 'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T', 'Υ': 'Y', 'Χ': 'X' };

  var indexUrl = null;
  var cache = {};
  var overlay = null;
  var lastFocus = null;
  var ctxCode = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function latin(s) {
    return String(s || '').trim().split('').map(function (c) { return G2L[c] || c; }).join('');
  }
  function matchKey(s) { return latin(s).replace(/^0+(?=\d)/, ''); }
  function abs(p, base) {
    try { return new URL(p, base || document.baseURI).href; } catch (e) { return p; }
  }
  function plural(n, one, many) { return n === 1 ? one : many; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function tmin(s) {
    var m = String(s || '').trim().match(/^(\d{1,3}):(\d{2})/);
    return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null;
  }
  function tfmt(v) { return pad(Math.floor(v / 60) % 24) + ':' + pad(v % 60); }
  function athens() {
    var parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(new Date());
    function g(t) {
      for (var i = 0; i < parts.length; i++) { if (parts[i].type === t) return parts[i].value; }
      return '00';
    }
    return {
      ymd: g('year') + g('month') + g('day'),
      minutes: (parseInt(g('hour'), 10) % 24) * 60 + parseInt(g('minute'), 10),
      label: g('day') + '/' + g('month')
    };
  }

  /* ---------- fetch με TTL ---------- */
  function load(url) {
    var now = Date.now();
    var hit = cache[url];
    if (hit && hit.exp > now) return hit.p;
    var p = fetch(url, { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .catch(function (e) { delete cache[url]; throw e; });
    cache[url] = { p: p, exp: now + TTL };
    return p;
  }
  function loadIndex() {
    if (!indexUrl) indexUrl = abs(INDEX_PATH);
    return load(indexUrl);
  }
  function candidateUrls(file) {
    var f = String(file || '').replace(/^\.?\//, '');
    var list = [];
    if (indexUrl) list.push(abs(f, indexUrl));
    list.push(abs('data/' + f));
    list.push(abs(f));
    return list.filter(function (u, i, a) { return a.indexOf(u) === i; });
  }
  function loadFirst(urls) {
    return (function next(i, lastErr) {
      if (i >= urls.length) {
        var err = new Error(lastErr || 'HTTP 404');
        err.tried = urls;
        throw err;
      }
      return load(urls[i]).catch(function (e) {
        return next(i + 1, e && e.message ? e.message : String(e));
      });
    })(0, null);
  }
  function ttUrlFor(lineFile) {
    return abs(String(lineFile || '').replace(/^lines\//, 'timetable/'), indexUrl || abs('data/'));
  }

  /* ---------- στυλ (μόνο όσα δεν καλύπτει το style.css) ---------- */
  function injectStyles() {
    if (document.getElementById('lm-styles')) return;
    var st = document.createElement('style');
    st.id = 'lm-styles';
    st.textContent = [
      '.lm-overlay{position:fixed;inset:0;z-index:120;display:flex;align-items:flex-end;justify-content:center;',
      'background:var(--scrim,rgba(4,31,38,.55));-webkit-backdrop-filter:blur(5px);backdrop-filter:blur(5px)}',
      '.lm-overlay[hidden]{display:none}',
      '.lm-sheet{width:100%;max-width:var(--max-w,620px);max-height:86vh;display:flex;flex-direction:column;',
      'background:var(--surface,#fff);color:var(--t-body,#33555C);border-radius:20px 20px 0 0;',
      'box-shadow:0 -8px 40px rgba(4,31,38,.35);padding-bottom:env(safe-area-inset-bottom,0px)}',
      '.lm-head{display:flex;align-items:flex-start;gap:10px;padding:14px 16px 10px;border-bottom:1px solid var(--line,rgba(11,60,73,.14))}',
      '.lm-badge{flex:0 0 auto;min-width:44px;height:32px;padding:0 10px;display:grid;place-items:center;border-radius:10px;',
      'background:var(--grad-brass,linear-gradient(135deg,#E8B54A,#C98A2B));color:var(--sea-950,#041F26);font-weight:800;font-size:.95rem}',
      '.lm-title{margin:0;font-size:.95rem;font-weight:800;color:var(--t-strong,#10262B);line-height:1.3}',
      '.lm-sub{margin:2px 0 0;font-size:.7rem;color:var(--t-muted,#5E7A80)}',
      '.lm-close{margin-left:auto;flex:0 0 auto;width:36px;height:36px;border-radius:10px;cursor:pointer;',
      'border:1px solid var(--line,rgba(11,60,73,.14));background:var(--surface-2,#E8F1EE);color:inherit;font-size:1.1rem;line-height:1}',
      '.lm-tabs{display:flex;gap:6px;overflow-x:auto;padding:10px 16px;border-bottom:1px solid var(--line,rgba(11,60,73,.14))}',
      '.lm-tab{flex:0 0 auto;border:1px solid var(--line,rgba(11,60,73,.14));background:var(--surface-2,#E8F1EE);color:inherit;',
      'border-radius:999px;padding:7px 13px;font-size:.74rem;font-weight:700;cursor:pointer;white-space:nowrap}',
      '.lm-tab.active{background:var(--grad-sea,linear-gradient(135deg,#062A33,#0E6BA8));color:var(--on-dark,#F1FAF6);border-color:transparent}',
      '.lm-body{overflow-y:auto;padding:10px 16px 16px;overscroll-behavior:contain}',
      '.lm-ends{font-size:.74rem;color:var(--t-muted,#5E7A80);margin:0 0 10px;line-height:1.5}',
      '.lm-when{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;padding:10px 12px;border-radius:12px;margin:0 0 12px;',
      'background:var(--surface-2,#E8F1EE);border:1px solid var(--line,rgba(11,60,73,.14));font-size:.76rem;color:var(--t-body,#33555C)}',
      '.lm-when b{font-size:1.15rem;font-weight:800;color:var(--t-strong,#10262B);font-variant-numeric:tabular-nums}',
      '.lm-when .lm-tagline{font-size:.66rem;color:var(--t-muted,#5E7A80)}',
      '.lm-when.past{background:var(--warn-100,#FBEED3);border-color:var(--warn-text,#A96F1D);color:var(--warn-text,#A96F1D)}',
      '.lm-stop{display:flex;gap:10px;align-items:flex-start;padding:8px 2px;border-bottom:1px dashed var(--line,rgba(11,60,73,.14))}',
      '.lm-stop:last-child{border-bottom:0}',
      '.lm-seq{flex:0 0 auto;width:26px;height:26px;border-radius:50%;display:grid;place-items:center;',
      'background:var(--surface-2,#E8F1EE);color:var(--t-muted,#5E7A80);font-size:.68rem;font-weight:800}',
      '.lm-name{font-size:.84rem;font-weight:600;color:var(--t-strong,#10262B);line-height:1.35}',
      '.lm-tag{display:inline-block;font-size:.58rem;font-weight:800;letter-spacing:.06em;margin-left:6px;padding:2px 7px;border-radius:999px}',
      '.lm-time{font-size:.66rem;color:var(--t-muted,#5E7A80);font-variant-numeric:tabular-nums}',
      '.lm-stop.here{background:var(--sea-100,#D7EFE7);border-radius:10px;padding-left:6px;padding-right:6px}',
      '.lm-here-tag{display:inline-block;font-size:.56rem;font-weight:800;letter-spacing:.06em;margin-left:6px;padding:2px 7px;',
      'border-radius:999px;background:var(--grad-sea,linear-gradient(135deg,#062A33,#0E6BA8));color:var(--on-dark,#F1FAF6)}',
      '.lm-sparse{display:inline-block;font-size:.58rem;font-weight:800;padding:2px 7px;border-radius:999px;',
      'background:var(--warn-100,#FBEED3);color:var(--warn-text,#A96F1D);margin-left:6px}',
      '.lm-note{margin:12px 0 0;font-size:.68rem;color:var(--t-muted,#5E7A80);line-height:1.5}',
      '.lm-note a{color:inherit;font-weight:700}',
      '.lm-msg{padding:14px;border-radius:12px;font-size:.82rem;line-height:1.5}',
      '.lm-msg code{display:block;margin-top:6px;font-size:.66rem;word-break:break-all;opacity:.85}',
      '.lm-choice{display:block;width:100%;text-align:left;margin:0 0 8px;padding:11px 12px;cursor:pointer;',
      'border:1px solid var(--line,rgba(11,60,73,.14));border-radius:12px;background:var(--surface-2,#E8F1EE);color:inherit}',
      '.lm-choice b{display:block;font-size:.86rem;color:var(--t-strong,#10262B)}',
      '.lm-choice span{font-size:.72rem;color:var(--t-muted,#5E7A80)}',
      '.lm-tabs,.lm-body{scrollbar-width:thin;scrollbar-color:var(--scroll-thumb,#2E9C86) var(--scroll-track,#E8F1EE)}',
      '.lm-tabs::-webkit-scrollbar,.lm-body::-webkit-scrollbar{width:9px;height:7px}',
      '.lm-tabs::-webkit-scrollbar-track,.lm-body::-webkit-scrollbar-track{background:var(--scroll-track,#E8F1EE);border-radius:999px}',
      '.lm-tabs::-webkit-scrollbar-thumb,.lm-body::-webkit-scrollbar-thumb{background:var(--scroll-thumb,#2E9C86);border-radius:999px}',
      '.lm-tabs::-webkit-scrollbar-thumb:hover,.lm-body::-webkit-scrollbar-thumb:hover{background:var(--brass-500,#C98A2B)}',
      '.line-badge,.sl-chip{cursor:pointer}'
    ].join('');
    document.head.appendChild(st);
  }

  /* ---------- overlay ---------- */
  function buildOverlay() {
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.className = 'lm-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'lm-title');
    overlay.innerHTML =
      '<div class="lm-sheet">' +
      '<div class="lm-head">' +
      '<span class="lm-badge" id="lm-badge">—</span>' +
      '<div style="min-width:0"><h3 class="lm-title" id="lm-title">Γραμμή</h3>' +
      '<p class="lm-sub" id="lm-sub"></p></div>' +
      '<button class="lm-close" id="lm-close" aria-label="Κλείσιμο">&times;</button>' +
      '</div>' +
      '<div class="lm-tabs" id="lm-tabs" role="tablist"></div>' +
      '<div class="lm-body" id="lm-body"></div>' +
      '</div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    overlay.querySelector('#lm-close').addEventListener('click', close);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && overlay && !overlay.hidden) close();
    });
    return overlay;
  }
  function open() {
    injectStyles();
    buildOverlay();
    lastFocus = document.activeElement;
    overlay.hidden = false;
    document.body.classList.add('modal-open');
    var c = overlay.querySelector('#lm-close');
    if (c) c.focus();
  }
  function close() {
    if (!overlay) return;
    overlay.hidden = true;
    document.body.classList.remove('modal-open');
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) {} }
  }
  function setHead(badge, title, sub) {
    overlay.querySelector('#lm-badge').textContent = badge;
    overlay.querySelector('#lm-title').textContent = title;
    overlay.querySelector('#lm-sub').textContent = sub || '';
  }
  function msg(html) {
    overlay.querySelector('#lm-tabs').innerHTML = '';
    overlay.querySelector('#lm-body').innerHTML = '<div class="lm-msg">' + html + '</div>';
  }

  /* ---------- ώρα τώρα ---------- */
  function activeSet(cal) {
    var s = {};
    ((cal && cal.active_today) || []).forEach(function (x) { s[String(x)] = true; });
    return s;
  }
  function departuresOf(node, act) {
    var out = [];
    if (!node || !node.by_service) return out;
    Object.keys(node.by_service).forEach(function (svc) {
      if (!act[String(svc)]) return;
      node.by_service[svc].forEach(function (t) {
        var v = tmin(t);
        if (v != null) out.push(v);
      });
    });
    return out.sort(function (a, b) { return a - b; }).filter(function (v, i, a) { return i === 0 || v !== a[i - 1]; });
  }
  function nextServiceDay(cal, fromYmd) {
    var services = (cal && cal.services) || {};
    var base = new Date(fromYmd.slice(0, 4) + '-' + fromYmd.slice(4, 6) + '-' + fromYmd.slice(6, 8) + 'T00:00:00Z');
    for (var i = 1; i <= 14; i++) {
      var d = new Date(base.getTime() + i * 86400000);
      var ymd = d.toISOString().slice(0, 10).replace(/-/g, '');
      var ids = Object.keys(services).filter(function (sid) {
        var added = services[sid].added_dates || [];
        var removed = services[sid].removed_dates || [];
        return added.indexOf(ymd) >= 0 && removed.indexOf(ymd) < 0;
      });
      if (ids.length) {
        return { ymd: ymd, ids: ids, label: pad(d.getUTCDate()) + '/' + pad(d.getUTCMonth() + 1) };
      }
    }
    return null;
  }
  function anchorFor(tt, pattern, cal) {
    var stops = pattern.stops || [];
    if (!stops.length) return null;
    var first = stops[0];
    var entries = (tt && tt.entries) || [];
    var node = null;
    for (var i = 0; i < entries.length; i++) {
      if (String(entries[i].stop_id) === String(first.stop_id) &&
          String(entries[i].direction_id) === String(pattern.direction_id)) { node = entries[i]; break; }
    }
    if (!node) return null;
    var now = athens();
    var act = activeSet(cal);
    var deps = departuresOf(node, act);
    if (deps.length) {
      var next = null;
      for (var j = 0; j < deps.length; j++) { if (deps[j] >= now.minutes) { next = deps[j]; break; } }
      if (next != null) return { base: next, when: 'next', last: deps[deps.length - 1] };
      var nd = nextServiceDay(cal, now.ymd);
      if (nd) {
        var set = {};
        nd.ids.forEach(function (x) { set[String(x)] = true; });
        var d2 = departuresOf(node, set);
        if (d2.length) return { base: d2[0], when: 'later', dateLabel: nd.label, last: deps[deps.length - 1] };
      }
      return { base: null, when: 'ended', last: deps[deps.length - 1] };
    }
    return null;
  }

  /* ---------- επιλογή κατεύθυνσης ---------- */
  function preferredPattern(pats) {
    var code = ctxCode;
    var KA = root.KA;
    if (!code && KA && KA.state) code = KA.state.selected;
    if (!code) return 0;
    var stop = null;
    if (KA && KA.state && KA.state.stops) {
      for (var i = 0; i < KA.state.stops.length; i++) {
        if (String(KA.state.stops[i].stop_code) === String(code)) { stop = KA.state.stops[i]; break; }
      }
    }
    var want = stop && stop.dirs && stop.dirs.length === 1 ? stop.dirs[0] : null;
    if (!want) {
      for (var k = 0; k < pats.length; k++) {
        var ss = pats[k].stops || [];
        for (var m = 0; m < ss.length; m++) {
          if (String(ss[m].stop_code) === String(code) && ss[m].in_kalamaria) return k;
        }
      }
      return 0;
    }
    for (var a = 0; a < pats.length; a++) { if (pats[a].compass === want) return a; }
    for (var b = 0; b < pats.length; b++) {
      var s2 = pats[b].stops || [];
      for (var c = 0; c < s2.length; c++) { if (String(s2[c].stop_code) === String(code)) return b; }
    }
    return 0;
  }

  /* ---------- render ---------- */
  function renderPatterns(entry, data, tt, cal) {
    var pats = (data && data.patterns) || [];
    if (!pats.length) { msg('Δεν βρέθηκε καταγεγραμμένη διαδρομή για αυτή τη γραμμή στο τρέχον GTFS.'); return; }
    var tabs = overlay.querySelector('#lm-tabs');
    var body = overlay.querySelector('#lm-body');
    var single = pats.length === 1;
    var start = preferredPattern(pats);

    tabs.innerHTML = pats.map(function (p, i) {
      var label = (single && p.circular) ? 'Κυκλική διαδρομή'
        : (p.toward || p.headsign || ('Κατεύθυνση ' + (p.direction_id || '0')));
      return '<button class="lm-tab' + (i === start ? ' active' : '') + '" role="tab" aria-selected="' +
        (i === start ? 'true' : 'false') + '" data-i="' + i + '">' + esc(label) + '</button>';
    }).join('');

    function draw(i) {
      var p = pats[i];
      var stops = p.stops || [];
      var first = stops[0];
      var last = stops[stops.length - 1];
      var inK = stops.filter(function (s) { return s.in_kalamaria; }).length;
      var anchor = anchorFor(tt, p, cal);
      var base0 = first ? tmin(first.sample_departure) : null;

      var when;
      if (anchor && anchor.when === 'next') {
        when = '<div class="lm-when"><span>Επόμενη αναχώρηση από την αφετηρία</span><b>' + tfmt(anchor.base) + '</b>' +
          '<span class="lm-tagline">κατά πρόγραμμα · τελευταία σήμερα ' + tfmt(anchor.last) + '</span></div>';
      } else if (anchor && anchor.when === 'later') {
        when = '<div class="lm-when past"><span>Η σημερινή εξυπηρέτηση τελείωσε (' + tfmt(anchor.last) + ').</span>' +
          '<b>' + tfmt(anchor.base) + '</b><span class="lm-tagline">επόμενη ' + esc(anchor.dateLabel) + ' · κατά πρόγραμμα</span></div>';
      } else if (anchor && anchor.when === 'ended') {
        when = '<div class="lm-when past"><span>Τελευταία αναχώρηση σήμερα</span><b>' + tfmt(anchor.last) + '</b>' +
          '<span class="lm-tagline">δεν βρέθηκε επόμενη ημέρα εξυπηρέτησης</span></div>';
      } else {
        when = '<div class="lm-when past"><span>Δεν φορτώθηκε το ωράριο — οι ώρες δεν υπολογίζονται.</span></div>';
      }

      var sparse = (p.trips_count != null && p.trips_count <= 3)
        ? '<span class="lm-sparse">αραιά δρομολόγια</span>' : '';

      var head = '<p class="lm-ends">' +
        (p.circular ? '<b>Κυκλική διαδρομή</b>' + sparse + '<br>' : sparse) +
        'Αφετηρία: <b>' + esc(first ? first.stop_name : '—') + '</b><br>' +
        'Τέρμα: <b>' + esc(last ? last.stop_name : '—') + '</b><br>' +
        esc(stops.length) + ' στάσεις · ' + esc(inK) + ' εντός Καλαμαριάς' +
        (p.headsign ? '<br>' + esc(p.headsign) : '') + '</p>';

      var hereIdx = -1;
      var rows = stops.map(function (s, idx) {
        var mine = ctxCode && String(s.stop_code) === String(ctxCode);
        if (mine && hereIdx < 0) hereIdx = idx;
        var timeHtml = '';
        if (anchor && anchor.base != null && base0 != null) {
          var off = tmin(s.sample_departure);
          if (off != null) {
            var v = anchor.base + (off - base0);
            timeHtml = '<div class="lm-time">' + tfmt(v) + (v >= 1440 ? ' (+1)' : '') + '</div>';
          }
        }
        return '<div class="lm-stop' + (s.in_kalamaria ? ' in-k' : '') + (mine ? ' here' : '') + '">' +
          '<span class="lm-seq">' + esc(s.stop_sequence) + '</span>' +
          '<div style="min-width:0"><div class="lm-name">' + esc(s.stop_name) +
          (s.in_kalamaria ? '<span class="lm-tag">ΕΝΤΟΣ</span>' : '') +
          (mine ? '<span class="lm-here-tag">ΕΔΩ</span>' : '') + '</div>' +
          timeHtml + '</div></div>';
      }).join('');

      var note = '<p class="lm-note">Στατική διαδρομή από το επίσημο GTFS του ΟΣΕΘ. ' +
        'Οι ώρες είναι <b>κατά πρόγραμμα</b>, υπολογισμένες από την επόμενη αναχώρηση της αφετηρίας — ' +
        'όχι ζωντανές αφίξεις. Ενδέχεται να αποκλίνουν λίγα λεπτά. ' +
        '<a href="' + OSETH_URL + '" target="_blank" rel="noopener">Επίσημη ενημέρωση ΟΣΕΘ</a>.</p>';

      body.innerHTML = when + head + rows + note;
      body.scrollTop = 0;
      if (hereIdx >= 0) {
        var el = body.querySelectorAll('.lm-stop')[hereIdx];
        if (el && el.scrollIntoView) {
          try { el.scrollIntoView({ block: 'center', behavior: 'auto' }); } catch (e) { el.scrollIntoView(); }
        }
      }
    }

    tabs.querySelectorAll('.lm-tab').forEach(function (b) {
      b.addEventListener('click', function () {
        tabs.querySelectorAll('.lm-tab').forEach(function (x) {
          x.classList.remove('active');
          x.setAttribute('aria-selected', 'false');
        });
        b.classList.add('active');
        b.setAttribute('aria-selected', 'true');
        draw(parseInt(b.dataset.i, 10));
      });
    });
    draw(start);
  }

  function showLine(entry) {
    var n = entry.patterns || 1;
    setHead(entry.display, entry.long_name || entry.display,
      (entry.circular ? 'Κυκλική · ' : '') + n + ' ' + plural(n, 'κατεύθυνση', 'κατευθύνσεις'));
    overlay.querySelector('#lm-tabs').innerHTML = '';
    overlay.querySelector('#lm-body').innerHTML = '<p class="lm-ends">Φόρτωση διαδρομής και ωραρίου…</p>';

    var lineUrls = candidateUrls(entry.file);
    var ttUrls = [ttUrlFor(entry.file)];
    var calUrls = [abs('service_calendar.json', indexUrl || abs('data/'))];

    Promise.all([
      loadFirst(lineUrls),
      loadFirst(ttUrls).catch(function () { return null; }),
      loadFirst(calUrls).catch(function () { return null; })
    ]).then(function (res) {
      renderPatterns(entry, res[0], res[1], res[2]);
    }).catch(function (e) {
      var tried = (e && e.tried ? e.tried : lineUrls).join('\n');
      msg('Δεν φορτώθηκε η διαδρομή (' + esc(e.message) + '). Δοκίμασε ξανά ή δες την ' +
        '<a href="' + OSETH_URL + '" target="_blank" rel="noopener">επίσημη ενημέρωση</a>.' +
        '<code>' + esc(tried) + '</code>');
    });
  }

  function showChoices(label, list) {
    setHead(label, 'Διάλεξε γραμμή', 'Δύο διαφορετικές γραμμές μοιράζονται τον ίδιο κωδικό εμφάνισης.');
    overlay.querySelector('#lm-tabs').innerHTML = '';
    var body = overlay.querySelector('#lm-body');
    body.innerHTML = list.map(function (e, i) {
      return '<button class="lm-choice" data-i="' + i + '"><b>' + esc(e.display) + '</b>' +
        '<span>' + esc(e.long_name || '') + '</span></button>';
    }).join('');
    body.querySelectorAll('.lm-choice').forEach(function (b) {
      b.addEventListener('click', function () { showLine(list[parseInt(b.dataset.i, 10)]); });
    });
  }

  function openByLabel(raw, code) {
    var label = String(raw || '').trim();
    if (!label) return;
    ctxCode = code ? String(code) : null;
    open();
    setHead(label, 'Γραμμή ' + label, 'Φόρτωση…');
    overlay.querySelector('#lm-tabs').innerHTML = '';
    overlay.querySelector('#lm-body').innerHTML = '<p class="lm-ends">Φόρτωση καταλόγου…</p>';

    loadIndex().then(function (idx) {
      var lines = (idx && idx.lines) || [];
      var key = matchKey(label);
      var exact = lines.filter(function (l) { return matchKey(l.display) === key; });
      var cands = exact.length ? exact : lines.filter(function (l) { return l.match_key === key; });
      if (!cands.length) {
        msg('Η γραμμή <b>' + esc(label) + '</b> δεν υπάρχει στον κατάλογο του ΟΣΕΘ για την Καλαμαριά. ' +
          'Δες την <a href="' + OSETH_URL + '" target="_blank" rel="noopener">επίσημη ενημέρωση</a>.');
        return;
      }
      if (cands.length > 1) { showChoices(label, cands); return; }
      showLine(cands[0]);
    }).catch(function (e) {
      msg('Δεν φορτώθηκε ο κατάλογος γραμμών (' + esc(e.message) + ').' +
        '<code>' + esc(abs(INDEX_PATH)) + '</code>');
    });
  }

  document.addEventListener('click', function (e) {
    var chip = e.target.closest ? e.target.closest('.sl-chip, .line-badge') : null;
    if (!chip) return;
    var b = chip.querySelector('b');
    var label = (b ? b.textContent : chip.textContent) || '';
    label = label.trim();
    if (!label) return;
    e.preventDefault();
    e.stopPropagation();
    var code = chip.dataset ? chip.dataset.stop : null;
    if (!code) {
      var host = chip.closest ? chip.closest('#oasth-live-content') : null;
      if (host) {
        var active = host.querySelector('.stop-chip.active');
        if (active) code = active.dataset.code;
      }
    }
    openByLabel(label, code);
  }, true);

  root.KalamariaLinesModal = { open: openByLabel, close: close };
})(window);
