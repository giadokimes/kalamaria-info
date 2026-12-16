#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Kalamaria-info GTFS Producer v2
------------------------------
Κατεβάζει το επίσημο GTFS του ΟΣΕΘ (data.gov.gr), το επαληθεύει και παράγει
στατικά JSON + αναφορά στον φάκελο data/.

ΑΣΦΑΛΕΙΑ (κόκκινη γραμμή):
- Δεν καλεί telematics / dedomeno / TomTom. Δεν χρησιμοποιεί κανένα secret.
- Δεν τροποποιεί ΚΑΝΕΝΑ υπάρχον αρχείο εφαρμογής ή worker.
- Γράφει αποκλειστικά μέσα στο data/.
- Το crosswalk είναι ΜΟΝΟ αναφορά: δεν αντικαθιστά τους εσωτερικούς κωδικούς
  ΟΑΣΘ που τρέφουν το live.

Διορθώσεις v2:
1. Crosswalk από το υπάρχον oasth_staseis_kalamarias.json (εγγυημένα ζεύγη).
   Προαιρετικά (FETCH_OASTH=1) και από το παλιό OASTH zip, με ρητή αναζήτηση μελών.
2. Ρητά σφάλματα: κάθε πίνακας που λείπει καταγράφεται, δεν "καταπίνεται".
3. Στήριξη calendar_dates-only feed (νόμιμο GTFS) + ενεργές υπηρεσίες σήμερα.
4. Ταυτότητα γραμμής: route_id (κλειδί) / display (επίσημο, π.χ. 03X) /
   match_key (για join με telematics). Αναφορά συγκρούσεων (01N vs 1N).
5. Κυκλικές γραμμές (1 μοτίβο, πρώτη==τελευταία στάση).
6. Sharded έξοδοι ανά γραμμή (index + per-line) για mobile.
"""

import csv
import io
import os
import re
import json
import time
import hashlib
import zipfile
import urllib.request
from datetime import datetime, date, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")

CKAN = "https://data.gov.gr/api/3/action/package_show?id="
OSETH_DATASET = "dedomena-astikon-sygkoinonion-p-e-thessalonikis"
OASTH_DATASET = "oasth-gtfs"
OSETH_FALLBACK = (
    "https://data.gov.gr/dataset/42c9a7da-c86c-48b1-914c-f340e8bef00d/resource/"
    "9b6fb1db-ac37-44b3-a2d0-6928f2f5c47f/download/20261210_gtfs.zip"
)
UA = "Mozilla/5.0 (compatible; KalamariaInfoProducer/2.0)"
FETCH_OASTH = os.environ.get("FETCH_OASTH", "0") == "1"

FOCUS_LINES = ["06Α", "06Β", "07Τ", "04A", "04M", "02Μ", "03Χ",
               "05", "05A", "05B", "33", "33A", "33B", "39", "39A", "39B", "39Σ",
               "01N", "1N", "01X", "02K", "03K", "45Y"]

OCR_CHECK_CODES = ["45091", "45093", "45089", "45088", "45090", "45028",
                   "45151", "45152", "45155", "45156", "45157", "45158",
                   "45040", "45041", "45096", "15062", "15055", "1434", "1421", "1440"]

G2L = {"Α": "A", "Β": "B", "Ε": "E", "Ζ": "Z", "Η": "H", "Ι": "I", "Κ": "K",
       "Μ": "M", "Ν": "N", "Ο": "O", "Ρ": "P", "Τ": "T", "Υ": "Y", "Χ": "X"}

CANON = {
    "routes.txt": ["route_id", "agency_id", "route_short_name", "route_long_name",
                   "route_desc", "route_type", "route_url", "route_color", "route_text_color"],
    "stops.txt": ["stop_id", "stop_code", "stop_name", "stop_desc", "stop_lat", "stop_lon",
                  "zone_id", "location_type", "parent_station", "stop_timezone",
                  "wheelchair_boarding", "level_id"],
    "trips.txt": ["route_id", "service_id", "trip_id", "trip_headsign", "trip_short_name",
                  "direction_id", "block_id", "shape_id", "wheelchair_accessible", "bikes_allowed"],
    "stop_times.txt": ["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence",
                       "stop_headsign", "pickup_type", "drop_off_type",
                       "shape_dist_traveled", "timepoint"],
    "calendar.txt": ["service_id", "monday", "tuesday", "wednesday", "thursday",
                     "friday", "saturday", "sunday", "start_date", "end_date"],
    "calendar_dates.txt": ["service_id", "date", "exception_type"],
    "frequencies.txt": ["trip_id", "start_time", "end_time", "headway_secs", "exact_times"],
}


def log(m):
    print(m, flush=True)


def latin(s):
    return "".join(G2L.get(c, c) for c in str(s or "").strip())


def display_name(s):
    """Επίσημο όνομα εμφάνισης: λατινικοί χαρακτήρες, ΧΩΡΙΣ αφαίρεση leading zeros."""
    return latin(s)


def match_key(s):
    """Κλειδί αντιστοίχισης με telematics: αφαίρεση leading zeros πριν από ψηφίο."""
    return re.sub(r"^0+(?=\d)", "", latin(s))


def norm_txt(s):
    return re.sub(r"\s+", " ", str(s or "").strip().lower())


def http_get(url, tries=4, timeout=180):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:
            last = str(e)
            log("  retry %d/%d %s -> %s" % (i + 1, tries, url[:80], last))
            time.sleep(2 + 2 * i)
    raise RuntimeError("download failed: %s (%s)" % (url, last))


def athens_today():
    now = datetime.now(timezone.utc)

    def last_sunday(month):
        d = date(now.year, month + 1, 1) - timedelta(days=1)
        while d.weekday() != 6:
            d -= timedelta(days=1)
        return d

    off = 3 if last_sunday(3) <= now.date() < last_sunday(10) else 2
    return (now + timedelta(hours=off)).date()


def parse_period(name):
    m = re.findall(r"(\d{2})/(\d{2})/(\d{4})", str(name or ""))
    if len(m) >= 2:
        return (date(int(m[0][2]), int(m[0][1]), int(m[0][0])),
                date(int(m[1][2]), int(m[1][1]), int(m[1][0])))
    return None, None


def discover(dataset_id, fallback=None):
    info = {"dataset": dataset_id, "method": None, "name": None, "url": None,
            "period_start": None, "period_end": None, "candidates": 0}
    try:
        pkg = json.loads(http_get(CKAN + dataset_id, tries=3, timeout=60).decode("utf-8"))
        res = pkg["result"]["resources"]
        info["candidates"] = len(res)
        today = athens_today()
        scored = []
        for r in res:
            u = r.get("url") or ""
            if not u.lower().endswith(".zip"):
                continue
            a, b = parse_period(r.get("name"))
            scored.append(((1 if (a and b and a <= today <= b) else 0, b or date.min), r, a, b))
        if scored:
            scored.sort(key=lambda x: x[0], reverse=True)
            _, best, a, b = scored[0]
            info.update(method="ckan-active" if (a and b and a <= today <= b) else "ckan-latest",
                        name=best.get("name"), url=best.get("url"),
                        period_start=a.isoformat() if a else None,
                        period_end=b.isoformat() if b else None)
            return info
    except Exception as e:
        info["error"] = str(e)
    if fallback:
        info.update(method="fallback", name="pinned", url=fallback)
    return info


class Feed:
    """Ρητή ανάγνωση πινάκων: βρίσκει μέλη με suffix, καταγράφει όσα λείπουν."""

    def __init__(self, blob):
        self.zf = zipfile.ZipFile(io.BytesIO(blob))
        self.names = self.zf.namelist()
        self.missing = []
        self.member_map = {}

    def members(self, logical):
        base = logical.lower()
        stem = base[:-4] if base.endswith(".txt") else base
        hits = [n for n in self.names
                if os.path.basename(n).lower() == base
                or (os.path.basename(n).lower().startswith(stem)
                    and n.lower().endswith(".txt"))]
        return sorted(hits)

    def rows(self, logical, required=False):
        mem = self.members(logical)
        self.member_map[logical] = mem
        if not mem:
            self.missing.append(logical)
            if required:
                raise RuntimeError("Λείπει υποχρεωτικός πίνακας: %s (μέλη zip: %s)"
                                   % (logical, ", ".join(self.names[:20])))
            log("  [ΠΡΟΣΟΧΗ] δεν βρέθηκε: %s" % logical)
            return
        for name in mem:
            text = self.zf.read(name).decode("utf-8-sig", errors="replace")
            header = None
            for rec in csv.reader(io.StringIO(text)):
                if not rec or all(not c.strip() for c in rec):
                    continue
                if header is None:
                    joined = ",".join(rec).lower()
                    if any(k in joined for k in ("trip_id", "stop_id", "route_id", "service_id")):
                        header = [c.strip() for c in rec]
                        continue
                    header = CANON.get(logical, [])
                yield {k: (rec[i].strip() if i < len(rec) else "")
                       for i, k in enumerate(header)}


def decode_ring(flat):
    pts = [[flat[0] / 10000.0, flat[1] / 10000.0]]
    x, y = flat[0], flat[1]
    for i in range(2, len(flat) - 1, 2):
        x += flat[i]
        y += flat[i + 1]
        pts.append([x / 10000.0, y / 10000.0])
    return pts


def load_polygon():
    p = os.path.join(ROOT, "geo", "kalamaria-geo.json")
    if not os.path.exists(p):
        return None
    with open(p, "r", encoding="utf-8") as f:
        doc = json.load(f)
    m = (doc.get("m") or [None])[0]
    return [decode_ring(r) for r in (m.get("p") or [])] if m else None


def in_rings(lon, lat, rings):
    inside = False
    for ring in rings:
        j = len(ring) - 1
        for i in range(len(ring)):
            xi, yi = ring[i]
            xj, yj = ring[j]
            if (yi > lat) != (yj > lat):
                if lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi:
                    inside = not inside
            j = i
    return inside


def dist_m(a, b, c, d):
    import math
    dx = (d - b) * 111320.0 * math.cos(math.radians((a + c) / 2))
    dy = (c - a) * 110574.0
    return (dx * dx + dy * dy) ** 0.5


def fnum(v):
    try:
        return float(v)
    except Exception:
        return None


def slug(route_id):
    return "r" + hashlib.sha1(route_id.encode("utf-8")).hexdigest()[:10]


def write_json(rel, obj):
    path = os.path.join(DATA, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    return os.path.getsize(path)


def main():
    os.makedirs(DATA, exist_ok=True)
    today = athens_today()
    rep = {
        "producer": "gtfs_producer/2.0",
        "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "date_athens": today.isoformat(),
        "safety": {"writes_only_under": "data/", "touches_live_path": False,
                   "uses_secrets": False, "calls_telematics_or_dedomeno": False},
        "warnings": [], "unknowns": [], "errors": [],
    }

    # 1. Πηγή
    src = discover(OSETH_DATASET, OSETH_FALLBACK)
    rep["source_oseth"] = src
    log("== ΟΣΕΘ: %s | %s" % (src["method"], src["url"]))
    if not src["url"]:
        raise RuntimeError("Δεν βρέθηκε URL ΟΣΕΘ GTFS")
    blob = http_get(src["url"])
    src["bytes"] = len(blob)
    src["sha256"] = hashlib.sha256(blob).hexdigest()
    feed = Feed(blob)
    src["files"] = feed.names
    log("  %d bytes, %d μέλη" % (len(blob), len(feed.names)))

    # 2. Πίνακες
    routes = {}
    for r in feed.rows("routes.txt", required=True):
        if r.get("route_id"):
            routes[r["route_id"]] = r
    stops = {}
    for s in feed.rows("stops.txt", required=True):
        sid = s.get("stop_id")
        if sid:
            stops[sid] = {"stop_id": sid,
                          "stop_code": (s.get("stop_code") or sid).strip(),
                          "stop_name": s.get("stop_name") or "",
                          "lat": fnum(s.get("stop_lat")), "lon": fnum(s.get("stop_lon"))}
    trips = {}
    for t in feed.rows("trips.txt", required=True):
        if t.get("trip_id"):
            trips[t["trip_id"]] = t
    weekly = {}
    for c in feed.rows("calendar.txt"):
        if c.get("service_id"):
            weekly[c["service_id"]] = c
    exc = {}
    for c in feed.rows("calendar_dates.txt"):
        sid = c.get("service_id")
        if sid:
            exc.setdefault(sid, []).append((c.get("date"), c.get("exception_type")))
    freq = list(feed.rows("frequencies.txt"))
    rep["tables"] = {"member_map": feed.member_map, "missing": feed.missing}
    rep["totals"] = {"routes": len(routes), "stops": len(stops), "trips": len(trips),
                     "calendar_services": len(weekly), "services_with_exceptions": len(exc),
                     "frequencies_rows": len(freq)}
    log("== routes %d | stops %d | trips %d" % (len(routes), len(stops), len(trips)))

    # 3. Ημερολόγιο υπηρεσιών (στήριξη calendar_dates-only)
    all_services = sorted(set(list(weekly.keys()) + list(exc.keys())))
    services = {}
    all_dates = []
    for sid in all_services:
        added = sorted({d for d, t in exc.get(sid, []) if str(t) == "1" and d})
        removed = sorted({d for d, t in exc.get(sid, []) if str(t) == "2" and d})
        all_dates += added
        entry = {"added_dates": added, "removed_dates": removed}
        if sid in weekly:
            w = weekly[sid]
            entry["weekly"] = {d: w.get(d) for d in
                               ("monday", "tuesday", "wednesday", "thursday",
                                "friday", "saturday", "sunday")}
            entry["start_date"] = w.get("start_date")
            entry["end_date"] = w.get("end_date")
        services[sid] = entry
    mode = ("calendar+dates" if weekly and exc else
            "calendar_only" if weekly else
            "calendar_dates_only" if exc else "none")
    validity = {"start": min(all_dates) if all_dates else None,
                "end": max(all_dates) if all_dates else None}
    tstr = today.strftime("%Y%m%d")
    wd = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"][today.weekday()]
    active = []
    for sid, e in services.items():
        on = tstr in e["added_dates"]
        if not on and e.get("weekly"):
            s, en = e.get("start_date"), e.get("end_date")
            if s and en and s <= tstr <= en and e["weekly"].get(wd) == "1":
                on = True
        if on and tstr not in e["removed_dates"]:
            active.append(sid)
    rep["service_calendar"] = {"mode": mode, "services": len(services),
                               "validity": validity, "active_today": len(active),
                               "weekday": wd}
    if mode == "none":
        rep["warnings"].append("Δεν υπάρχει calendar.txt ούτε calendar_dates.txt: τα ωράρια δεν αποδίδονται σε ημέρες.")
    elif mode == "calendar_dates_only":
        log("== calendar_dates-only feed: %d υπηρεσίες, %d ενεργές σήμερα" % (len(services), len(active)))
    if not active:
        rep["warnings"].append("Καμία ενεργή υπηρεσία για %s (έλεγχος ημερολογίου/ισχύος)." % today.isoformat())
    write_json("service_calendar.json",
               {"meta": {"mode": mode, "validity": validity, "date_athens": today.isoformat(),
                         "generated_at_utc": rep["generated_at_utc"]},
                "active_today": active, "services": services})

    # 4. Όρια Δήμου
    rings = load_polygon()
    legacy_codes, legacy_pairs = set(), {}
    lp = os.path.join(ROOT, "oasth_staseis_kalamarias.json")
    if os.path.exists(lp):
        try:
            with open(lp, "r", encoding="utf-8") as f:
                for s in json.load(f).get("stops", []):
                    code = str(s.get("stop_code") or "").strip()
                    if code:
                        legacy_codes.add(code)
                        legacy_pairs[code] = {"oasth_stop_id": str(s.get("stop_id") or "").strip(),
                                              "oasth_stop_name": s.get("stop_name"),
                                              "lat": s.get("stop_lat"), "lon": s.get("stop_lon"),
                                              "stop_url": s.get("stop_url")}
        except Exception as e:
            rep["errors"].append("Αποτυχία ανάγνωσης legacy stops json: %s" % e)
    bmethod = "geo/kalamaria-geo.json" if rings else "fallback: legacy stop_code list"
    if not rings:
        rep["warnings"].append("Λείπει το πολύγωνο Δήμου - χρησιμοποιείται fallback λίστα κωδικών.")

    def inside(st):
        if rings and st["lat"] is not None and st["lon"] is not None:
            return in_rings(st["lon"], st["lat"], rings)
        return st["stop_code"] in legacy_codes

    kal = {sid: st for sid, st in stops.items() if inside(st)}
    for sid, st in stops.items():
        st["in_kalamaria"] = sid in kal
    rep["boundary"] = {"method": bmethod, "stops_in_kalamaria": len(kal),
                       "legacy_pairs_available": len(legacy_pairs)}
    log("== εντός Δήμου: %d (%s)" % (len(kal), bmethod))
    if not kal:
        raise RuntimeError("Καμία στάση εντός Δήμου")

    # 5. stop_times: δύο περάσματα
    kal_ids = set(kal)
    relevant, total_rows = set(), 0
    for st in feed.rows("stop_times.txt", required=True):
        total_rows += 1
        if st.get("stop_id") in kal_ids:
            relevant.add(st.get("trip_id"))
    seqs = {}
    for st in feed.rows("stop_times.txt", required=True):
        tid = st.get("trip_id")
        if tid not in relevant:
            continue
        try:
            q = int(st.get("stop_sequence") or 0)
        except ValueError:
            q = 0
        seqs.setdefault(tid, []).append((q, st.get("stop_id"),
                                         st.get("departure_time") or st.get("arrival_time")))
    for tid in seqs:
        seqs[tid].sort(key=lambda x: x[0])
    rep["totals"]["stop_times_rows"] = total_rows
    rep["totals"]["trips_touching_kalamaria"] = len(relevant)
    log("== stop_times %d εγγραφές | trips Καλαμαριάς %d" % (total_rows, len(relevant)))

    # 6. Μοτίβα
    patterns = {}
    for tid, seq in seqs.items():
        t = trips.get(tid)
        if not t or t.get("route_id") not in routes:
            continue
        rid = t["route_id"]
        direction = t.get("direction_id") or "0"
        sig = (rid, direction, tuple(s[1] for s in seq))
        p = patterns.get(sig)
        if p is None:
            last_id = seq[-1][1] if seq else None
            first_id = seq[0][1] if seq else None
            p = {"route_id": rid,
                 "display": display_name(routes[rid].get("route_short_name")),
                 "match_key": match_key(routes[rid].get("route_short_name")),
                 "raw_name": (routes[rid].get("route_short_name") or "").strip(),
                 "long_name": routes[rid].get("route_long_name") or "",
                 "direction_id": direction,
                 "headsign": (t.get("trip_headsign") or "").strip(),
                 "toward": stops.get(last_id, {}).get("stop_name"),
                 "toward_stop_code": stops.get(last_id, {}).get("stop_code"),
                 "circular": bool(first_id and first_id == last_id),
                 "sample_trip_id": tid, "sample_service_id": t.get("service_id"),
                 "block_id": t.get("block_id"), "shape_id": t.get("shape_id"),
                 "trips_count": 0, "service_ids": set(), "stops": []}
            for q, sid, dep in seq:
                s = stops.get(sid, {})
                p["stops"].append({"stop_sequence": q, "stop_id": sid,
                                   "stop_code": s.get("stop_code"), "stop_name": s.get("stop_name"),
                                   "lat": s.get("lat"), "lon": s.get("lon"),
                                   "in_kalamaria": s.get("in_kalamaria", False),
                                   "oasth_stop_id": legacy_pairs.get(s.get("stop_code"), {}).get("oasth_stop_id"),
                                   "sample_departure": dep})
            patterns[sig] = p
        p["trips_count"] += 1
        if t.get("service_id"):
            p["service_ids"].add(t["service_id"])

    by_route = {}
    for p in patterns.values():
        p["service_ids"] = sorted(p["service_ids"])
        p["stops_in_kalamaria"] = sum(1 for s in p["stops"] if s["in_kalamaria"])
        by_route.setdefault(p["route_id"], []).append(p)
    for rid in by_route:
        by_route[rid].sort(key=lambda x: (x["direction_id"], -x["trips_count"]))

    # 7. Ταυτότητα / συγκρούσεις
    ident, collisions = [], {}
    for rid, r in routes.items():
        d, m = display_name(r.get("route_short_name")), match_key(r.get("route_short_name"))
        ident.append({"route_id": rid, "display": d, "match_key": m,
                      "serves_kalamaria": rid in by_route})
        collisions.setdefault(m, []).append({"route_id": rid, "display": d})
    coll = {k: v for k, v in collisions.items() if len({x["route_id"] for x in v}) > 1}
    rep["identity"] = {"total_routes": len(ident), "match_key_collisions": coll,
                       "note": "Το route_id είναι το πραγματικό κλειδί. Το match_key μπορεί να συγκρούεται (π.χ. 01N/1N)."}
    kal_coll = {k: [x for x in v if x["route_id"] in by_route] for k, v in coll.items()}
    kal_coll = {k: v for k, v in kal_coll.items() if len(v) > 1}
    rep["identity"]["collisions_affecting_kalamaria"] = kal_coll
    if kal_coll:
        rep["warnings"].append("Σύγκρουση match_key σε γραμμές Καλαμαριάς: %s" % ", ".join(kal_coll))

    # 8. Έξοδοι γραμμών (index + sharded)
    line_index, circular_lines = [], []
    for rid in sorted(by_route):
        pats = by_route[rid]
        r0 = pats[0]
        if len(pats) == 1 and pats[0]["circular"]:
            circular_lines.append(r0["display"])
        f = "lines/%s.json" % slug(rid)
        size = write_json(f, {"meta": {"route_id": rid, "display": r0["display"],
                                       "match_key": r0["match_key"], "long_name": r0["long_name"],
                                       "generated_at_utc": rep["generated_at_utc"],
                                       "source": src["url"]},
                              "patterns": pats})
        line_index.append({"route_id": rid, "display": r0["display"], "match_key": r0["match_key"],
                           "long_name": r0["long_name"], "file": f, "bytes": size,
                           "patterns": len(pats),
                           "circular": len(pats) == 1 and pats[0]["circular"],
                           "directions": [{"direction_id": p["direction_id"], "toward": p["toward"],
                                           "headsign": p["headsign"], "stops": len(p["stops"]),
                                           "stops_in_kalamaria": p["stops_in_kalamaria"],
                                           "trips": p["trips_count"]} for p in pats]})
    write_json("oseth_lines_index.json",
               {"meta": {"generated_at_utc": rep["generated_at_utc"], "source": src["url"],
                         "period": [src["period_start"], src["period_end"]]},
                "total_lines": len(line_index), "lines": line_index})
    rep["kalamaria_network"] = {"routes": len(by_route),
                                "patterns": sum(len(v) for v in by_route.values()),
                                "displays": sorted({p["display"] for v in by_route.values() for p in v}),
                                "circular_lines": sorted(circular_lines)}
    log("== γραμμές Καλαμαριάς %d | μοτίβα %d | κυκλικές %d"
        % (len(by_route), rep["kalamaria_network"]["patterns"], len(circular_lines)))

    # 9. Γραμμές-στόχοι
    by_match = {}
    for rid, r in routes.items():
        by_match.setdefault(match_key(r.get("route_short_name")), []).append(rid)
    focus = []
    for want in FOCUS_LINES:
        k = match_key(want)
        rids = by_match.get(k, [])
        e = {"requested": want, "match_key": k, "found": bool(rids)}
        if rids:
            rid = rids[0]
            pats = by_route.get(rid, [])
            e.update({"route_id": rid, "display": display_name(routes[rid].get("route_short_name")),
                      "long_name": routes[rid].get("route_long_name"),
                      "serves_kalamaria": bool(pats), "patterns": len(pats),
                      "stops_per_pattern": [len(p["stops"]) for p in pats],
                      "circular": len(pats) == 1 and bool(pats and pats[0]["circular"]),
                      "trips": sum(p["trips_count"] for p in pats)})
        focus.append(e)
    rep["focus_lines"] = focus

    # 10. Ωράρια (sharded ανά γραμμή, μόνο στάσεις Καλαμαριάς)
    tt_index, tt_total = [], 0
    for rid in sorted(by_route):
        entries = {}
        for tid, seq in seqs.items():
            t = trips.get(tid)
            if not t or t.get("route_id") != rid:
                continue
            svc = t.get("service_id") or "unknown"
            direction = t.get("direction_id") or "0"
            for _, sid, dep in seq:
                if sid not in kal_ids or not dep:
                    continue
                key = "%s|%s" % (sid, direction)
                node = entries.setdefault(key, {"stop_id": sid,
                                                "stop_code": stops[sid]["stop_code"],
                                                "stop_name": stops[sid]["stop_name"],
                                                "oasth_stop_id": legacy_pairs.get(stops[sid]["stop_code"], {}).get("oasth_stop_id"),
                                                "direction_id": direction, "by_service": {}})
                node["by_service"].setdefault(svc, []).append(dep)
        for node in entries.values():
            for s in node["by_service"]:
                node["by_service"][s] = sorted(set(node["by_service"][s]))
        lst = sorted(entries.values(), key=lambda x: (x["stop_name"], x["direction_id"]))
        cnt = sum(len(v) for n in lst for v in n["by_service"].values())
        tt_total += cnt
        f = "timetable/%s.json" % slug(rid)
        size = write_json(f, {"meta": {"route_id": rid,
                                       "display": by_route[rid][0]["display"],
                                       "match_key": by_route[rid][0]["match_key"],
                                       "service_calendar_file": "service_calendar.json",
                                       "note": "Ώρες >24:00 αφορούν επόμενη ημέρα. Στατικό ωράριο, ΟΧΙ live."},
                              "entries": lst})
        tt_index.append({"route_id": rid, "display": by_route[rid][0]["display"],
                         "match_key": by_route[rid][0]["match_key"], "file": f, "bytes": size,
                         "entries": len(lst), "departures": cnt})
    write_json("timetable_index.json",
               {"meta": {"generated_at_utc": rep["generated_at_utc"],
                         "service_calendar_file": "service_calendar.json"},
                "total_departures": tt_total, "lines": tt_index})
    rep["timetable"] = {"lines": len(tt_index), "departures": tt_total,
                        "largest_file_bytes": max([x["bytes"] for x in tt_index], default=0)}
    log("== ωράρια: %d γραμμές, %d αναχωρήσεις" % (len(tt_index), tt_total))

    # 11. Crosswalk (αναφορά μόνο)
    cw = {"purpose": "reference only - does NOT replace live stop ids",
          "primary_source": "oasth_staseis_kalamarias.json (repo)",
          "matched": [], "unmatched": [], "ambiguous": [], "distance_flags": [], "name_flags": []}
    for sid, st in kal.items():
        code = st["stop_code"]
        pair = legacy_pairs.get(code)
        if pair and pair.get("oasth_stop_id"):
            cw["matched"].append({"oseth_stop_code": code, "oseth_stop_name": st["stop_name"],
                                  "oasth_stop_id": pair["oasth_stop_id"],
                                  "oasth_stop_name": pair.get("oasth_stop_name"),
                                  "stop_url": pair.get("stop_url")})
            if None not in (st["lat"], st["lon"], pair.get("lat"), pair.get("lon")):
                d = dist_m(st["lat"], st["lon"], pair["lat"], pair["lon"])
                if d > 150:
                    cw["distance_flags"].append({"stop_code": code, "distance_m": round(d)})
            if norm_txt(st["stop_name"]) != norm_txt(pair.get("oasth_stop_name")):
                cw["name_flags"].append({"stop_code": code, "oseth": st["stop_name"],
                                         "oasth": pair.get("oasth_stop_name")})
        else:
            cw["unmatched"].append({"oseth_stop_code": code, "oseth_stop_name": st["stop_name"]})
    if FETCH_OASTH:
        try:
            oi = discover(OASTH_DATASET)
            cw["secondary_source"] = oi
            if oi.get("url"):
                of = Feed(http_get(oi["url"]))
                extra = 0
                for s in of.rows("stops.txt", required=True):
                    code = (s.get("stop_code") or "").strip()
                    if code and code not in legacy_pairs:
                        legacy_pairs[code] = {"oasth_stop_id": s.get("stop_id"),
                                              "oasth_stop_name": s.get("stop_name"),
                                              "lat": fnum(s.get("stop_lat")),
                                              "lon": fnum(s.get("stop_lon"))}
                        extra += 1
                cw["secondary_added_pairs"] = extra
                cw["secondary_missing_tables"] = of.missing
                still = []
                for u in cw["unmatched"]:
                    p = legacy_pairs.get(u["oseth_stop_code"])
                    if p:
                        cw["matched"].append({"oseth_stop_code": u["oseth_stop_code"],
                                              "oseth_stop_name": u["oseth_stop_name"],
                                              "oasth_stop_id": p["oasth_stop_id"],
                                              "oasth_stop_name": p.get("oasth_stop_name"),
                                              "source": "oasth_zip"})
                    else:
                        still.append(u)
                cw["unmatched"] = still
        except Exception as e:
            cw["secondary_error"] = str(e)
            rep["errors"].append("Δευτερεύον OASTH zip: %s" % e)
    cw["stats"] = {"kalamaria_stops": len(kal), "matched": len(cw["matched"]),
                   "unmatched": len(cw["unmatched"]), "distance_flags": len(cw["distance_flags"]),
                   "name_flags": len(cw["name_flags"])}
    write_json("stop_id_crosswalk.json", cw)
    log("== crosswalk: %d matched / %d unmatched" % (len(cw["matched"]), len(cw["unmatched"])))
    if cw["unmatched"]:
        rep["unknowns"].append("%d στάσεις χωρίς γνωστό εσωτερικό ΟΑΣΘ id: γι' αυτές δεν υπάρχει live (μόνο στατικό)."
                               % len(cw["unmatched"]))
    if not cw["matched"]:
        rep["errors"].append("Crosswalk κενό: έλεγχος ότι το oasth_staseis_kalamarias.json υπάρχει στη ρίζα του repo.")

    # 12. Στάσεις + διασταυρώσεις
    used = {s["stop_id"] for v in by_route.values() for p in v for s in p["stops"]}
    out_stops = []
    for sid in sorted(used):
        st = dict(stops[sid])
        st["oasth_stop_id"] = legacy_pairs.get(st["stop_code"], {}).get("oasth_stop_id")
        st["has_live_id"] = bool(st["oasth_stop_id"])
        out_stops.append(st)
    write_json("oseth_stops.json",
               {"meta": {"source": src["url"], "boundary": bmethod,
                         "period": [src["period_start"], src["period_end"]],
                         "generated_at_utc": rep["generated_at_utc"]},
                "total": len(out_stops), "stops": out_stops})

    by_code = {}
    for st in stops.values():
        by_code.setdefault(st["stop_code"], []).append(st)
    rep["ocr_code_check"] = [{"code": c, "present": c in by_code,
                              "names": sorted({s["stop_name"] for s in by_code.get(c, [])}),
                              "in_kalamaria": any(s["in_kalamaria"] for s in by_code.get(c, [])),
                              "oasth_stop_id": legacy_pairs.get(c, {}).get("oasth_stop_id")}
                             for c in OCR_CHECK_CODES]
    dup = {}
    for st in kal.values():
        dup.setdefault(st["stop_name"], []).append(st["stop_code"])
    rep["duplicate_stop_names_in_kalamaria"] = {n: sorted(c) for n, c in dup.items() if len(c) > 1}

    probe = []
    for tid, t in trips.items():
        rid = t.get("route_id")
        if rid not in by_route:
            continue
        blk, shp = str(t.get("block_id") or ""), str(t.get("shape_id") or "")
        if blk.upper().startswith(("X3", "M2")) or shp.upper().startswith(("X3", "M2")):
            probe.append({"route_id": rid, "display": display_name(routes[rid].get("route_short_name")),
                          "block_id": blk, "shape_id": shp, "headsign": t.get("trip_headsign")})
    seen, uniq = set(), []
    for p in probe:
        k = (p["route_id"], p["block_id"])
        if k not in seen:
            seen.add(k)
            uniq.append(p)
    rep["x3_m2_alias_probe"] = uniq[:40]
    rep["x3_m2_note"] = "Τα X301/X302/M201/M202 εμφανίζονται στο block_id (ΟΧΙ shape_id). Το shape_id είναι αριθμητικό."

    write_json("gtfs_report.json", rep)

    # 13. Ανθρώπινη αναφορά
    md = ["# GTFS Producer v2 - Αναφορά\n",
          "Ημερομηνία (Αθήνα): **%s**\n" % today.isoformat(),
          "Πηγή: `%s`\n" % src["url"],
          "Ισχύς: **%s - %s** (%s)\n" % (src["period_start"], src["period_end"], src["method"]),
          "\n## Σύνολα\n"]
    for k, v in rep["totals"].items():
        md.append("- %s: **%s**\n" % (k, v))
    md.append("\n## Ημερολόγιο\n- τρόπος: **%s**\n- υπηρεσίες: **%d**\n- ενεργές σήμερα: **%d** (%s)\n"
              % (mode, len(services), len(active), wd))
    md.append("\n## Όρια Δήμου\n- μέθοδος: %s\n- στάσεις εντός: **%d**\n" % (bmethod, len(kal)))
    md.append("\n## Δίκτυο Καλαμαριάς\n- γραμμές: **%d**\n- μοτίβα: **%d**\n- κυκλικές: %s\n- %s\n"
              % (len(by_route), rep["kalamaria_network"]["patterns"],
                 ", ".join(sorted(circular_lines)) or "-",
                 ", ".join(rep["kalamaria_network"]["displays"])))
    md.append("\n## Γραμμές-στόχοι\n| Ζητούμενο | Display | Βρέθηκε | Καλαμαριά | Μοτίβα | Κυκλική | Στάσεις |\n|---|---|---|---|---|---|---|\n")
    for e in focus:
        md.append("| %s | %s | %s | %s | %s | %s | %s |\n" % (
            e["requested"], e.get("display", "-"), "ναι" if e["found"] else "ΟΧΙ",
            ("ναι" if e.get("serves_kalamaria") else "όχι") if e["found"] else "-",
            e.get("patterns", "-"), ("ναι" if e.get("circular") else "όχι") if e["found"] else "-",
            e.get("stops_per_pattern", "-")))
    md.append("\n## Ταυτότητα γραμμών\n- συγκρούσεις match_key (όλο το δίκτυο): **%d**\n"
              % len(coll))
    if kal_coll:
        md.append("- **προσοχή, επηρεάζουν Καλαμαριά:**\n")
        for k, v in kal_coll.items():
            md.append("  - `%s`: %s\n" % (k, ", ".join("%s (%s)" % (x["display"], x["route_id"]) for x in v)))
    md.append("\n## Ωράρια (στατικά)\n- γραμμές: **%d**\n- αναχωρήσεις: **%d**\n- μεγαλύτερο αρχείο: **%d bytes**\n"
              % (len(tt_index), tt_total, rep["timetable"]["largest_file_bytes"]))
    md.append("\n## Crosswalk (αναφορά μόνο)\n")
    for k, v in cw["stats"].items():
        md.append("- %s: **%s**\n" % (k, v))
    if cw["unmatched"]:
        md.append("\n### Χωρίς live id (στατικό μόνο)\n")
        for u in cw["unmatched"][:60]:
            md.append("- `%s` %s\n" % (u["oseth_stop_code"], u["oseth_stop_name"]))
    if cw["distance_flags"]:
        md.append("\n### Αποκλίσεις συντεταγμένων >150μ\n")
        for d in cw["distance_flags"][:40]:
            md.append("- `%s`: %d μ\n" % (d["stop_code"], d["distance_m"]))
    md.append("\n## Έλεγχος κωδικών OCR\n| Κωδικός | Υπάρχει | Ονόματα | Εντός | ΟΑΣΘ id |\n|---|---|---|---|---|\n")
    for c in rep["ocr_code_check"]:
        md.append("| %s | %s | %s | %s | %s |\n" % (c["code"], "ναι" if c["present"] else "ΟΧΙ",
                                                    ", ".join(c["names"]) or "-",
                                                    "ναι" if c["in_kalamaria"] else "όχι",
                                                    c["oasth_stop_id"] or "-"))
    if rep["duplicate_stop_names_in_kalamaria"]:
        md.append("\n## Διπλά ονόματα εντός Δήμου\n")
        for n, codes in sorted(rep["duplicate_stop_names_in_kalamaria"].items()):
            md.append("- **%s**: %s\n" % (n, ", ".join(codes)))
    if uniq:
        md.append("\n## X3/M2 -> 03X/02M (ένδειξη)\n%s\n" % rep["x3_m2_note"])
        for p in uniq[:12]:
            md.append("- %s (%s) block=%s shape=%s | %s\n"
                      % (p["display"], p["route_id"], p["block_id"], p["shape_id"], p["headsign"]))
    for title, key in (("Σφάλματα", "errors"), ("Προειδοποιήσεις", "warnings"), ("Εκκρεμότητες", "unknowns")):
        if rep[key]:
            md.append("\n## %s\n" % title)
            for w in rep[key]:
                md.append("- %s\n" % w)
    md.append("\n## Ασφάλεια\nΓράφει μόνο στο `data/`. Δεν αγγίζει worker/app/live. Χωρίς secrets.\n")
    with open(os.path.join(DATA, "GTFS_REPORT.md"), "w", encoding="utf-8") as f:
        f.write("".join(md))
    log("== ΤΕΛΟΣ - δες data/GTFS_REPORT.md")


if __name__ == "__main__":
    main()
