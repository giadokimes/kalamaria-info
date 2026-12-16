/**
 * Καλαμαριά-info — lines-modal.js v1.1
 * Clickable chips γραμμών -> modal με ΠΛΗΡΗ διαδρομή ανά κατεύθυνση.
 * Πηγή: data/oseth_lines_index.json + data/lines/<slug>.json (ΟΣΕΘ GTFS, στατικά).
 *
 * v1.1: FIX 404 — τα αρχεία ανά γραμμή είναι σχετικά με τον φάκελο data/,
 *       όχι με τη ρίζα του site. Λύνονται πλέον ως προς το URL του index,
 *       με εναλλακτικές διαδρομές και ρητή εμφάνιση του URL που απέτυχε.
 *       Διόρθωση πληθυντικού («1 κατεύθυνση»).
 *
 * Δεν αγγίζει app.js, worker, telematics, dedomeno. Δεν αντικαθιστά ζωντανές αφίξεις.
 */
(function () {
  'use strict';

  var INDEX_PATH = 'data/oseth_lines_index.json';
  var OSETH_URL = 'https://oseth.com.gr/';
  var G2L = { 'Α':'A','Β':'B','Ε':'E','Ζ':'Z','Η':'H','Ι':'I','Κ':'K','Μ':'M',
              'Ν':'N','Ο':'O','Ρ':'P','Τ':'T','Υ':'Y','Χ':'X' };

  var indexUrl = null;
  var indexPromise = null;
  var fileCache = {};
  var overlay = null;
  var lastFocus = null;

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

  function injectStyles() {
    if (document.getElementById('lm-styles')) return;
    var st = document.createElement('style');
    st.id = 'lm-styles';
    st.textContent = [
      '.lm-overlay{position:fixed;inset:0;z-index:120;display:flex;align-items:flex-end;justify-content:center;',
      'background:rgba(4,31,38,.6);-webkit-backdrop-filter:blur(5px);backdrop-filter:blur(5px)}',
      '.lm-overlay[hidden]{display:none}',
      '.lm-sheet{width:100%;max-width:620px;max-height:86vh;display:flex;flex-direction:column;',
      'background:var(--surface,#fff);color:var(--t-body,#33555C);border-radius:20px 20px 0 0;',
      'box-shadow:0 -8px 40px rgba(4,31,38,.35);padding-bottom:env(safe-area-inset-bottom,0px)}',
      '.lm-head{display:flex;align-items:flex-start;gap:10px;padding:14px 16px 10px;border-bottom:1px solid var(--line,rgba(11,60,73,.14))}',
      '.lm-badge{flex:0 0 auto;min-width:44px;height:32px;padding:0 10px;display:grid;place-items:center;',
      'border-radius:10px;background:linear-gradient(135deg,#E8B54A,#C98A2B);color:#041F26;font-weight:800;font-size:.95rem}',
      '.lm-title{margin:0;font-size:.95rem;font-weight:800;color:var(--t-strong,#10262B);line-height:1.3}',
      '.lm-sub{margin:2px 0 0;font-size:.7rem;color:var(--t-muted,#5E7A80)}',
      '.lm-close{margin-left:auto;flex:0 0 auto;width:36px;height:36px;border-radius:10px;cursor:pointer;',
      'border:1px solid var(--line,rgba(11,60,73,.14));background:var(--surface-2,#E8F1EE);color:inherit;font-size:1.1rem;line-height:1}',
      '.lm-tabs{display:flex;gap:6px;overflow-x:auto;padding:10px 16px;border-bottom:1px solid var(--line,rgba(11,60,73,.14))}',
      '.lm-tab{flex:0 0 auto;border:1px solid var(--line,rgba(11,60,73,.14));background:var(--surface-2,#E8F1EE);',
      'color:inherit;border-radius:999px;padding:7px 13px;font-size:.74rem;font-weight:700;cursor:pointer;white-space:nowrap}',
      '.lm-tab.active{background:linear-gradient(135deg,#062A33,#0E6BA8);color:#F1FAF6;border-color:transparent}',
      '.lm-body{overflow-y:auto;padding:10px 16px 16px}',
      '.lm-ends{font-size:.74rem;color:var(--t-muted,#5E7A80);margin:0 0 10px;line-height:1.5}',
      '.lm-stop{display:flex;gap:10px;align-items:flex-start;padding:8px 2px;border-bottom:1px dashed var(--line,rgba(11,60,73,.14))}',
      '.lm-stop:last-child{border-bottom:0}',
      '.lm-seq{flex:0 0 auto;width:26px;height:26px;border-radius:50%;display:grid;place-items:center;',
      'background:var(--surface-2,#E8F1EE);color:var(--t-muted,#5E7A80);font-size:.68rem;font-weight:800}',
      '.lm-stop.in-k .lm-seq{background:linear-gradient(135deg,#E8B54A,#C98A2B);color:#041F26}',
      '.lm-name{font-size:.84rem;font-weight:600;color:var(--t-strong,#10262B);line-height:1.35}',
      '.lm-stop.in-k .lm-name{color:var(--sea-700,#0F5B4F)}',
      '.lm-tag{display:inline-block;font-size:.58rem;font-weight:800;letter-spacing:.06em;margin-left:6px;',
      'padding:2px 7px;border-radius:999px;background:#DCF2E6;color:#178A5B}',
      '.lm-time{font-size:.66rem;color:var(--t-muted,#5E7A80);font-variant-numeric:tabular-nums}',
      '.lm-note{margin:12px 0 0;font-size:.68rem;color:var(--t-muted,#5E7A80);line-height:1.5}',
      '.lm-note a{color:inherit;font-weight:700}',
      '.lm-msg{padding:14px;border-radius:12px;background:#FBEED3;border:1px solid #C77E12;color:#8a5a0d;font-size:.82rem;line-height:1.5}',
      '.lm-msg code{display:block;margin-top:6px;font-size:.66rem;word-break:break-all;opacity:.85}',
      '.lm-choice{display:block;width:100%;text-align:left;margin:0 0 8px;padding:11px 12px;cursor:pointer;',
      'border:1px solid var(--line,rgba(11,60,73,.14));border-radius:12px;background:var(--surface-2,#E8F1EE);color:inherit}',
      '.lm-choice b{display:block;font-size:.86rem;color:var(--t-strong,#10262B)}',
      '.lm-choice span{font-size:.72rem;color:var(--t-muted,#5E7A80)}',
      '.line-badge,.sl-chip{cursor:pointer}'
    ].join('');
    document.head.appendChild(st);
  }

  function loadIndex() {
    if (!indexPromise) {
      indexUrl = abs(INDEX_PATH);
      indexPromise = fetch(indexUrl, { cache: 'no-cache' })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .catch(function (e) { indexPromise = null; throw e; });
    }
    return indexPromise;
  }

  // Τα παιδικά αρχεία είναι σχετικά με τον φάκελο του index (data/), ΟΧΙ με τη ρίζα.
  function candidateUrls(file) {
    var f = String(file || '').replace(/^\.?\//, '');
    var list = [];
    if (indexUrl) list.push(abs(f, indexUrl));
    list.push(abs('data/' + f));
    list.push(abs(f));
    return list.filter(function (u, i, a) { return a.indexOf(u) === i; });
  }

  function loadLine(file) {
    if (fileCache[file]) return fileCache[file];
    var urls = candidateUrls(file);
    var p = (function next(i, lastErr) {
      if (i >= urls.length) {
        var err = new Error(lastErr || 'HTTP 404');
        err.tried = urls;
        throw err;
      }
      return fetch(urls[i], { cache: 'no-cache' }).then(function (r) {
        if (!r.ok) return next(i + 1, 'HTTP ' + r.status);
        return r.json();
      }).catch(function (e) {
        return next(i + 1, e && e.message ? e.message : String(e));
      });
    })(0, null);
    fileCache[file] = p;
    p.catch(function () { delete fileCache[file]; });
    return p;
  }

  function buildOverlay() {
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.className = 'lm-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.innerHTML =
      '<div class="lm-sheet">' +
      '<div class="lm-head">' +
      '<span class="lm-badge" id="lm-badge">—</span>' +
      '<div style="min-width:0"><h3 class="lm-title" id="lm-title">Γραμμή</h3>' +
      '<p class="lm-sub" id="lm-sub"></p></div>' +
      '<button class="lm-close" id="lm-close" aria-label="Κλείσιμο">&times;</button>' +
      '</div>' +
      '<div class="lm-tabs" id="lm-tabs"></div>' +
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
    document.body.style.overflow = 'hidden';
    var c = overlay.querySelector('#lm-close');
    if (c) c.focus();
  }

  function close() {
    if (!overlay) return;
    overlay.hidden = true;
    document.body.style.overflow = '';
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

  function renderPatterns(entry, data) {
    var pats = (data && data.patterns) || [];
    if (!pats.length) { msg('Δεν βρέθηκε καταγεγραμμένη διαδρομή για αυτή τη γραμμή στο τρέχον GTFS.'); return; }
    var tabs = overlay.querySelector('#lm-tabs');
    var body = overlay.querySelector('#lm-body');
    var meta = (data && data.meta) || {};
    var single = pats.length === 1;

    tabs.innerHTML = pats.map(function (p, i) {
      var label = (single && p.circular) ? 'Κυκλική διαδρομή'
        : (p.toward || p.headsign || ('Κατεύθυνση ' + (p.direction_id || '0')));
      return '<button class="lm-tab' + (i === 0 ? ' active' : '') + '" data-i="' + i + '">' + esc(label) + '</button>';
    }).join('');

    function draw(i) {
      var p = pats[i];
      var stops = p.stops || [];
      var first = stops[0], last = stops[stops.length - 1];
      var inK = stops.filter(function (s) { return s.in_kalamaria; }).length;
      var head = '<p class="lm-ends">' +
        (p.circular ? '<b>Κυκλική διαδρομή</b><br>' : '') +
        'Αφετηρία: <b>' + esc(first ? first.stop_name : '—') + '</b><br>' +
        'Τέρμα: <b>' + esc(last ? last.stop_name : '—') + '</b><br>' +
        esc(stops.length) + ' στάσεις · ' + esc(inK) + ' εντός Καλαμαριάς' +
        (p.headsign ? '<br>' + esc(p.headsign) : '') + '</p>';

      var rows = stops.map(function (s) {
        var t = String(s.sample_departure || '').trim();
        return '<div class="lm-stop' + (s.in_kalamaria ? ' in-k' : '') + '">' +
          '<span class="lm-seq">' + esc(s.stop_sequence) + '</span>' +
          '<div style="min-width:0"><div class="lm-name">' + esc(s.stop_name) +
          (s.in_kalamaria ? '<span class="lm-tag">ΕΝΤΟΣ</span>' : '') + '</div>' +
          (t ? '<div class="lm-time">ενδεικτική ώρα ' + esc(t) + '</div>' : '') +
          '</div></div>';
      }).join('');

      var note = '<p class="lm-note">Στατική διαδρομή από το επίσημο GTFS του ΟΣΕΘ' +
        (meta.generated_at_utc ? ' (παραγωγή ' + esc(String(meta.generated_at_utc).slice(0, 10)) + ')' : '') +
        '. Οι ώρες είναι <b>ενδεικτικές</b> από δείγμα δρομολογίου, όχι ζωντανές αφίξεις. ' +
        '<a href="' + OSETH_URL + '" target="_blank" rel="noopener">Επίσημη ενημέρωση ΟΣΕΘ</a>.</p>';

      body.innerHTML = head + rows + note;
      body.scrollTop = 0;
    }

    tabs.querySelectorAll('.lm-tab').forEach(function (b) {
      b.addEventListener('click', function () {
        tabs.querySelectorAll('.lm-tab').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        draw(parseInt(b.dataset.i, 10));
      });
    });
    draw(0);
  }

  function showLine(entry) {
    var n = entry.patterns || 1;
    setHead(entry.display, entry.long_name || entry.display,
      (entry.circular ? 'Κυκλική · ' : '') + n + ' ' + plural(n, 'κατεύθυνση', 'κατευθύνσεις'));
    overlay.querySelector('#lm-tabs').innerHTML = '';
    overlay.querySelector('#lm-body').innerHTML = '<p class="lm-ends">Φόρτωση διαδρομής…</p>';
    loadLine(entry.file).then(function (data) {
      renderPatterns(entry, data);
    }).catch(function (e) {
      var tried = (e && e.tried ? e.tried : candidateUrls(entry.file)).join('\n');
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

  function openByLabel(raw) {
    var label = String(raw || '').trim();
    if (!label) return;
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
      msg('Δεν φορτώθηκε ο κατάλογος γραμμών (' + esc(e.message) + '). ' +
        'Βεβαιώσου ότι έχει τρέξει ο GTFS Producer και υπάρχει το αρχείο:' +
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
    openByLabel(label);
  }, true);

  window.KalamariaLinesModal = { open: openByLabel, close: close };
})();
