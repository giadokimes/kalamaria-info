/* Καλαμαριά-info — js/services.js v6
 * Νέα, εφημερίες, πτήσεις, διαδρομές, διεύθυνση εργασίας.
 *
 * Νέο στη v4 — ΕΙΔΗΣΕΙΣ:
 *   Καθαρός τίτλος (κόψιμο στο «HH:MM HH/MM/YYYY» αν έρθει παλιά μορφή από cache),
 *   ημερομηνία «Σήμερα / Χθες / ΗΗ/ΜΜ» ώστε να φαίνεται αμέσως η φρεσκάδα,
 *   υπότιτλος όταν υπάρχει, και απόρριψη άρθρων άνω των 14 ημερών.
 */
(function (root) {
  'use strict';
  var KA = root.KA;
  if (!KA) return;
  var S = KA.services = {};

  var POI = {
    'ΚΤΕΛ ΜΑΚΕΔΟΝΙΑΣ': { name: 'ΚΤΕΛ Μακεδονίας (Γιαννιτσών 244)', lat: 40.6544298, lon: 22.9023247 },
    'ΚΤΕΛ': { name: 'ΚΤΕΛ Μακεδονίας (Γιαννιτσών 244)', lat: 40.6544298, lon: 22.9023247 },
    'ΑΕΡΟΔΡΟΜΙΟ': { name: 'Αεροδρόμιο Θεσσαλονίκης (SKG)', lat: 40.5197, lon: 22.9709 },
    'ΚΕΝΤΡΟ': { name: 'Κέντρο (Αριστοτέλους)', lat: 40.6320, lon: 22.9408 },
    'ΑΡΙΣΤΟΤΕΛΟΥΣ': { name: 'Κέντρο (Αριστοτέλους)', lat: 40.6320, lon: 22.9408 },
    'ΔΙΚΑΣΤΗΡΙΑ': { name: 'Δικαστήρια Θεσσαλονίκης', lat: 40.6384, lon: 22.9350 },
    'ΧΑΝΘ': { name: 'ΧΑΝΘ', lat: 40.6267, lon: 22.9515 }
  };
  function normQ(s) {
    return String(s || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-ZΑ-Ω0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function resolvePoi(q) {
    var n = normQ(q);
    if (!n) return null;
    if (POI[n]) return POI[n];
    var keys = Object.keys(POI);
    for (var i = 0; i < keys.length; i++) { if (n.indexOf(keys[i]) >= 0) return POI[keys[i]]; }
    return null;
  }

  /* ---------- Νέα ---------- */
  var NEWS_LINKS = [
    ['kalamaria.gr', 'Επίσημος ιστότοπος Δήμου Καλαμαριάς', 'https://kalamaria.gr'],
    ['ekalamaria.gr', 'Τοπική ενημέρωση Καλαμαριάς', 'https://ekalamaria.gr'],
    ['ΟΣΕΘ', 'Αλλαγές δικτύου λεωφορείων & Μετρό', 'https://oseth.com.gr/']
  ];
  var ICO_LINK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
  function linksHtml() {
    return '<div class="news-links">' + NEWS_LINKS.map(function (l) {
      return '<a class="news-link" href="' + KA.safeUrl(l[2]) + '" target="_blank" rel="noopener">' +
        '<span class="nl-ico">' + ICO_LINK + '</span><span><b>' + KA.esc(l[0]) + '</b><small>' + KA.esc(l[1]) + '</small></span></a>';
    }).join('') + '</div>';
  }
  function cleanTitle(t) {
    var s = String(t || '').replace(/\s+/g, ' ').trim();
    var m = s.match(/\d{1,2}:\d{2}\s+\d{1,2}\/\d{1,2}\/\d{4}/);
    if (m && m.index > 10) s = s.slice(0, m.index).trim();
    return s;
  }
  function athensYmd(d) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(d);
  }
  function newsDate(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var today = athensYmd(new Date());
    var yest = athensYmd(new Date(Date.now() - 86400000));
    var day = athensYmd(d);
    var hm = KA.hhmmAthens(d);
    if (day === today) return 'Σήμερα ' + hm;
    if (day === yest) return 'Χθες ' + hm;
    return d.toLocaleDateString('el-GR', { day: '2-digit', month: '2-digit' }) + ' ' + hm;
  }
  S.loadNews = function () {
    var c = document.getElementById('news-content');
    if (!c) return Promise.resolve();
    if (!KA.state.news) c.innerHTML = '<p class="loading-text">Φόρτωση νέων...</p>';
    return KA.get('/api/news').then(function (r) {
      var d = r.data || {};
      var raw = Array.isArray(d.items) ? d.items : [];
      var limit = Date.now() - 14 * 86400000;
      var items = raw.filter(function (i) {
        return i && i.title && i.date && Date.parse(i.date) >= limit;
      }).map(function (i) {
        return { title: cleanTitle(i.title), link: i.link, date: i.date, summary: i.summary || '' };
      }).filter(function (i) { return i.title.length >= 12; });
      items.sort(function (a, b) { return Date.parse(b.date) - Date.parse(a.date); });
      KA.set({ news: { items: items, source: d.source || '' } });

      if (!items.length) {
        c.innerHTML = '<div class="news-stale">Δεν υπάρχουν πρόσφατα άρθρα αυτή τη στιγμή.' +
          (r.error ? ' (' + KA.esc(r.error) + ')' : '') + '</div>' + linksHtml();
        return;
      }
      var newest = Date.parse(items[0].date);
      var stale = (Date.now() - newest) > 48 * 3600000;
      var html = '';
      if (stale) {
        html += '<div class="news-stale">Τελευταία δημοσίευση ' +
          new Date(newest).toLocaleDateString('el-GR') + '. Η ροή δεν έχει νεότερα άρθρα.</div>';
      }
      html += '<p class="news-src">Πηγή: ' + KA.esc(d.source || '—') + ' · ' + items.length + ' άρθρα</p>';
      html += items.slice(0, 12).map(function (i) {
        return '<article class="news-card"><a href="' + KA.safeUrl(i.link) + '" target="_blank" rel="noopener">' +
          '<h3 class="news-title">' + KA.txt(i.title) + '</h3>' +
          (i.summary ? '<p class="helper-text">' + KA.txt(i.summary) + '</p>' : '') +
          '<div class="news-meta">' + KA.esc(newsDate(i.date)) + '</div></a></article>';
      }).join('');
      c.innerHTML = html + linksHtml();
    });
  };

  /* ---------- Εφημερίες ---------- */
  var PHONE = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 1 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>';
  function isOpenNow(hours) {
    if (!hours) return true;
    var cur = KA.athensParts().minutes;
    var ranges = String(hours).split(',');
    var parsed = false;
    for (var i = 0; i < ranges.length; i++) {
      var m = ranges[i].trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
      if (!m) continue;
      parsed = true;
      var open = (+m[1]) * 60 + (+m[2]);
      var close = (+m[3]) * 60 + (+m[4]);
      if (close === 0) close = 1440;
      if (close <= open) { if (cur >= open || cur < close) return true; }
      else if (cur >= open && cur < close) return true;
    }
    return parsed ? false : true;
  }
  function mapLink(lat, lon) {
    if (lat == null || lon == null) return '';
    return '<a class="map-link" href="https://www.google.com/maps/dir/?api=1&destination=' +
      Number(lat) + ',' + Number(lon) + '" target="_blank" rel="noopener">Οδηγίες Χάρτη</a>';
  }
  function badgeDist(km) {
    if (km === 9999) return '';
    return '<span class="dist-badge">' + KA.esc(KA.distText(km)) + '</span>';
  }
  S.loadHealth = function (type) {
    var c = document.getElementById('health-content');
    if (!c) return Promise.resolve();
    c.innerHTML = '<p class="loading-text">Φόρτωση...</p>';
    var p = KA.state.pos;
    if (type === 'hospitals') {
      return KA.get('/api/hospitals').then(function (r) {
        var list = (r.data && r.data.hospitals) || [];
        if (!list.length) { c.innerHTML = '<div class="empty-state">Δεν βρέθηκαν νοσοκομεία.</div>'; return; }
        list.forEach(function (h) { h.distance = KA.distKm(p.lat, p.lng, h.lat, h.lon); });
        list.sort(function (a, b) { return a.distance - b.distance; });
        c.innerHTML = '<p class="list-item-sub" style="margin:0 0 12px">Τμήματα που εφημερεύουν σήμερα. Επιβεβαιώστε τηλεφωνικά. Σε έκτακτη ανάγκη καλέστε 166 ή 112.</p>' +
          list.map(function (h) {
            return '<div class="list-item"><div class="list-item-main"><div class="list-item-title">' + KA.esc(h.name) + '</div>' +
              '<div class="list-item-sub">' + KA.esc(h.address || '') + '<br>' + KA.esc((h.specialties || []).join(' · ')) + '<br>' +
              mapLink(h.lat, h.lon) + '</div></div>' +
              '<div class="list-item-right" style="display:flex;flex-direction:column;align-items:flex-end;gap:8px">' +
              badgeDist(h.distance) +
              (h.phone ? '<a href="tel:' + KA.safeTel(h.phone) + '" aria-label="Κλήση" style="color:var(--link)">' + PHONE + '</a>' : '') +
              '</div></div>';
          }).join('');
      });
    }
    return KA.get('/api/health').then(function (r) {
      var all = (r.data && r.data.pharmacies) || [];
      var list = all.filter(function (x) {
        return x && x.name && !/Φαρμακεία|Διημερεύοντα|Εφημερεύοντα/i.test(String(x.hours || '')) && isOpenNow(x.hours);
      });
      list.forEach(function (x) { x.distance = KA.distKm(p.lat, p.lng, x.lat, x.lon); });
      list.sort(function (a, b) { return a.distance - b.distance; });
      list = list.slice(0, 10);
      if (!list.length) { c.innerHTML = '<div class="empty-state">Δεν βρέθηκαν ανοιχτά εφημερεύοντα φαρμακεία.</div>'; return; }
      c.innerHTML = list.map(function (x) {
        return '<div class="list-item"><div class="list-item-main"><div class="list-item-title">' + KA.esc(x.name) + '</div>' +
          '<div class="list-item-sub">' + KA.esc(x.address || '') + '<br>' + KA.esc(x.hours || '') + '<br>' +
          mapLink(x.lat, x.lon) + '</div></div>' +
          '<div class="list-item-right" style="display:flex;flex-direction:column;align-items:flex-end;gap:8px">' +
          badgeDist(x.distance) +
          (x.phone ? '<a href="tel:' + KA.safeTel(x.phone) + '" aria-label="Κλήση" style="color:var(--link)">' + PHONE + '</a>' : '') +
          '</div></div>';
      }).join('');
    });
  };

  /* ---------- Πτήσεις ---------- */
  function athensYmdNum() {
    return parseInt(athensYmd(new Date()).replace(/-/g, ''), 10);
  }
  function nowKey() { return athensYmdNum() * 1440 + KA.athensParts().minutes; }
  function parseWhen(s) {
    var str = String(s || '').trim();
    var full = str.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/);
    if (full && +full[1] >= 2000) {
      var ymd = (+full[1]) * 10000 + (+full[2]) * 100 + (+full[3]);
      var mins = (+full[4]) * 60 + (+full[5]);
      return { key: ymd * 1440 + mins, hhmm: KA.pad2(+full[4]) + ':' + full[5] };
    }
    var only = str.match(/^(\d{1,2}):(\d{2})$/);
    if (only) {
      var m2 = (+only[1]) * 60 + (+only[2]);
      var base = athensYmdNum() * 1440;
      var nowM = KA.athensParts().minutes;
      if (m2 < nowM - 360) base += 1440;
      return { key: base + m2, hhmm: KA.pad2(+only[1]) + ':' + only[2] };
    }
    return null;
  }
  function flightStatus(f, type, nowK) {
    var raw = KA.decodeEntities(String(f.status || '')).replace(/\s+/g, ' ').trim();
    if (/ακυρ|cancel/i.test(raw)) return { label: 'Ακυρώθηκε', cls: 'cancelled' };
    if (/καθυστ|delay/i.test(raw)) return { label: raw || 'Καθυστέρηση', cls: 'delayed' };
    if (/τελευταία|last call/i.test(raw)) return { label: raw, cls: 'lastcall' };
    if (/επιβιβ|boarding|gate open/i.test(raw)) return { label: raw || 'Επιβίβαση', cls: 'boarding' };
    if (/προσγει|landed|arrived/i.test(raw)) return { label: raw || 'Προσγειώθηκε', cls: 'arrived' };
    if (/αναχωρ|departed|en route|εν πτη/i.test(raw)) return { label: raw || 'Αναχώρησε', cls: 'departed' };
    if (/αναμεν|expected/i.test(raw)) return { label: raw, cls: 'expected' };
    if (/προγραμ|scheduled/i.test(raw)) return { label: raw, cls: 'scheduled' };
    if (raw) return { label: raw, cls: 'unknown' };
    var w = parseWhen(f.esti) || parseWhen(f.sched);
    var future = w ? w.key > nowK : true;
    if (future) return { label: 'Προγραμματισμένη', cls: 'scheduled' };
    if (type === 'arrivals') return { label: 'Αναμένεται', cls: 'expected' };
    return { label: 'Αναχώρησε', cls: 'departed' };
  }
  S.loadAirport = function (type) {
    var c = document.getElementById('airport-content');
    if (!c) return Promise.resolve();
    c.innerHTML = '<p class="loading-text">Φόρτωση πτήσεων...</p>';
    return KA.get('/api/airport').then(function (r) {
      var d = r.data || {};
      var list = type === 'departures' ? (d.departures || []) : (d.arrivals || []);
      if (!list.length) { c.innerHTML = '<div class="empty-state">Δεν υπάρχουν δεδομένα πτήσεων αυτή τη στιγμή.</div>'; return; }
      var nowK = nowKey();
      var tomorrow = (athensYmdNum() + 1) * 1440;
      var rows = list.map(function (f) {
        var sched = parseWhen(f.sched);
        var esti = parseWhen(f.esti);
        var show = esti || sched;
        var st = flightStatus(f, type, nowK);
        var sub = (esti && sched && esti.hhmm !== sched.hhmm) ? 'προγρ. ' + sched.hhmm : '';
        var nextDay = show && show.key >= tomorrow;
        return {
          sortKey: show ? show.key : 9e15,
          html: '<div class="list-item"><div class="list-item-main">' +
            '<div class="list-item-title">' + KA.esc(f.alname || f.al || '') + ' ' + KA.esc(f.fnr || f.flight || '—') +
            ' · ' + KA.esc(f.apname || '—') + '</div>' +
            '<div class="list-item-sub"><span class="status-dot ' + st.cls + '"></span>' + KA.esc(st.label) +
            (sub ? ' · ' + KA.esc(sub) : '') + '</div></div>' +
            '<div class="list-item-right">' + KA.esc(show ? show.hhmm : '—') +
            (nextDay ? '<span class="next-day">+1</span>' : '') + '</div></div>'
        };
      });
      rows.sort(function (a, b) { return a.sortKey - b.sortKey; });
      c.innerHTML = rows.slice(0, 12).map(function (x) { return x.html; }).join('');

      var card = KA.$('#view-airport .card');
      if (card) {
        var st2 = document.getElementById('airport-updated');
        if (!st2) {
          st2 = document.createElement('span');
          st2.id = 'airport-updated';
          st2.className = 'timestamp';
          var row = card.querySelector('.tabs-mini');
          if (row && row.parentNode) row.parentNode.insertBefore(st2, row);
        }
        KA.stamp(st2, d.fetchedAt || d.updatedAt, { stale: KA.ageMin(d.fetchedAt || d.updatedAt) > 30 });
      }
    });
  };

  /* ---------- Διαδρομές ---------- */
  function showResult(host, r, label, fromLabel) {
    host.innerHTML = '<div class="route-result"><div class="big">' + r.time_min + ' λεπτά</div>' +
      '<div class="sub">' + KA.esc(String(r.distance_km)) + ' χλμ</div>' +
      '<div class="lbl">' + KA.esc(fromLabel || 'Η τοποθεσία μου') + ' → ' + KA.esc(label) + '</div>' +
      '<div class="sub">' + (typeof r.free_min === 'number'
        ? ('χωρίς κίνηση ' + r.free_min + '′' + (r.delay_pct > 0 ? ' · καθυστέρηση ' + r.delay_pct + '%' : ' · χωρίς καθυστέρηση'))
        : 'χρόνος οδήγησης με τρέχουσα κίνηση') + '</div></div>';
  }
  function originFromField() {
    var el = document.getElementById('route-from');
    var v = (el && el.value || '').trim();
    var p = KA.state.pos;
    if (!v || normQ(v) === 'Η ΤΟΠΟΘΕΣΙΑ ΜΟΥ') {
      return Promise.resolve({ lat: p.lat, lon: p.lng, label: 'Η τοποθεσία μου' });
    }
    var poi = resolvePoi(v);
    if (poi) return Promise.resolve({ lat: poi.lat, lon: poi.lon, label: poi.name });
    return KA.get('/api/geocode?q=' + encodeURIComponent(v) + '&lat=' + p.lat + '&lon=' + p.lng + '&radius=15000')
      .then(function (r) {
        if (r.ok && r.data && r.data.success) {
          return { lat: r.data.lat, lon: r.data.lon, label: r.data.address || v };
        }
        return null;
      });
  }
  function calcTo(dest, label) {
    var card = document.getElementById('route-result-card');
    var host = document.getElementById('route-result-content');
    if (!card || !host) return Promise.resolve();
    card.hidden = false;
    host.innerHTML = '<p class="loading-text">Υπολογισμός...</p>';
    return originFromField().then(function (org) {
      if (!org) {
        host.innerHTML = '<div class="empty-state">Δεν βρέθηκε η αφετηρία. Γράψε «Η τοποθεσία μου» ή έναν γνωστό προορισμό.</div>';
        return;
      }
      return KA.get('/api/route-single?startLat=' + org.lat + '&startLng=' + org.lon +
        '&endLat=' + dest.lat + '&endLng=' + dest.lon).then(function (r) {
        if (r.ok && r.data && r.data.success) showResult(host, r.data, label, org.label);
        else host.innerHTML = '<div class="empty-state">Αδυναμία υπολογισμού διαδρομής.</div>';
      });
    });
  }
  S.initRoutes = function () {
    var btn = document.getElementById('btn-calc-route');
    if (btn) {
      btn.addEventListener('click', function () {
        var to = (document.getElementById('route-to').value || '').trim();
        if (!to) return;
        var poi = resolvePoi(to);
        if (poi) { calcTo(poi, poi.name); return; }
        var card = document.getElementById('route-result-card');
        var host = document.getElementById('route-result-content');
        card.hidden = false;
        host.innerHTML = '<p class="loading-text">Αναζήτηση...</p>';
        var p = KA.state.pos;
        KA.get('/api/geocode?q=' + encodeURIComponent(to) + '&lat=' + p.lat + '&lon=' + p.lng + '&radius=15000')
          .then(function (r) {
            if (!r.ok || !r.data || !r.data.success) {
              host.innerHTML = '<div class="empty-state">Δεν βρέθηκε η διεύθυνση.</div>';
              return;
            }
            var far = KA.distKm(p.lat, p.lng, r.data.lat, r.data.lon);
            if (far > 60) {
              host.innerHTML = '<div class="empty-state">Το αποτέλεσμα απέχει ~' + Math.round(far) +
                ' χλμ. Δοκίμασε πιο συγκεκριμένη διεύθυνση ή γρήγορο προορισμό.</div>';
              return;
            }
            calcTo({ lat: r.data.lat, lon: r.data.lon }, r.data.address || to);
          });
      });
    }
    KA.$$('.dest-chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        var lat = parseFloat(chip.dataset.lat);
        var lng = parseFloat(chip.dataset.lng);
        if (isFinite(lat) && isFinite(lng)) calcTo({ lat: lat, lon: lng }, chip.textContent.trim());
        else {
          document.getElementById('route-to').value = chip.dataset.name;
          document.getElementById('btn-calc-route').click();
        }
      });
    });
  };

  /* ---------- Εργασία ---------- */
  S.work = KA.local.get('workLocation', null);
  S.fetchWorkRoute = function () {
    var card = document.getElementById('work-route-card');
    var host = document.getElementById('work-route-content');
    if (!S.work) { if (card) card.hidden = true; return Promise.resolve(); }
    if (card) card.hidden = false;
    var p = KA.state.pos;
    return KA.get('/api/route-single?startLat=' + p.lat + '&startLng=' + p.lng +
      '&endLat=' + S.work.lat + '&endLng=' + S.work.lon).then(function (r) {
      if (r.ok && r.data && r.data.success) {
        host.innerHTML = '<div class="route-result"><div class="big">' + r.data.time_min + ' λεπτά</div>' +
          '<div class="sub">' + KA.esc(String(r.data.distance_km)) + ' χλμ · ' +
          KA.esc(String(S.work.address || '').split(',')[0]) + '</div></div>';
      } else {
        host.innerHTML = '<p class="helper-text">Αδυναμία υπολογισμού.</p>';
      }
    });
  };
  root.saveWorkAddress = function () {
    var inp = document.getElementById('work-address-input');
    var st = document.getElementById('work-address-status');
    var q = (inp && inp.value || '').trim();
    if (!q) return;
    st.textContent = 'Αναζήτηση...';
    st.style.color = 'var(--t-muted)';
    var p = KA.state.pos;
    KA.get('/api/geocode?q=' + encodeURIComponent(q) + '&lat=' + p.lat + '&lon=' + p.lng + '&radius=15000')
      .then(function (r) {
        if (r.ok && r.data && r.data.success) {
          S.work = { lat: r.data.lat, lon: r.data.lon, address: r.data.address };
          KA.local.set('workLocation', S.work);
          inp.value = r.data.address;
          st.textContent = 'Αποθηκεύτηκε!';
          st.style.color = 'var(--good-text)';
          S.fetchWorkRoute();
        } else {
          st.textContent = 'Δεν βρέθηκε. Δοκίμασε πιο συγκεκριμένη διεύθυνση.';
          st.style.color = 'var(--bad-text)';
        }
      });
  };

  S.init = function () {
    S.initRoutes();
    if (S.work) {
      var inp = document.getElementById('work-address-input');
      if (inp) inp.value = S.work.address || '';
      S.fetchWorkRoute();
    }
  };
})(window);
