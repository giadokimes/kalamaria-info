#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Kalamaria-info GTFS Producer v3
------------------------------
Κατεβάζει το επίσημο GTFS του ΟΣΕΘ (data.gov.gr), το επαληθεύει και παράγει
στατικά JSON + αναφορά στον φάκελο data/.

ΑΣΦΑΛΕΙΑ (κόκκινη γραμμή):
- Δεν καλεί telematics / dedomeno / TomTom. Δεν χρησιμοποιεί κανένα secret.
- Δεν τροποποιεί ΚΑΝΕΝΑ αρχείο εφαρμογής ή worker.
- Γράφει αποκλειστικά μέσα στο data/.
- Το crosswalk είναι ΜΟΝΟ αναφορά: δεν αντικαθιστά τους εσωτερικούς κωδικούς
  ΟΑΣΘ που τρέφουν το live.

Νέο στη v3:
1. data/stop_lines.json  — ΤΑΥΤΟΤΗΤΑ ΑΝΑ ΣΤΑΣΗ: κατευθύνσεις, γραμμές με
   τερματικά, ζεύγος απέναντι στάσης, πρώτη/τελευταία αναχώρηση σήμερα,
   και live κάλυψη (direct / via / none).
2. live_via — για στάση χωρίς 1:1 αντιστοίχιση κωδικού, αναζήτηση γειτονικής
   στάσης ΟΑΣΘ (<=200 μ) που εξυπηρετεί ΚΟΙΝΗ γραμμή. Δεν λέμε πλέον
   «δεν υπάρχει live» χωρίς αυτόν τον έλεγχο.
3. Ταξινόμηση διπλών ονομάτων κατά απόσταση: duplicate / poles / distinct.
4. data/freshness.json — ισχύς, ημέρες έως λήξη, stale/expiring_soon.
5. Διόρθωση κεφαλίδας calendar.txt (case/BOM) και ειλικρινές mode:
   «calendar+dates» μόνο όταν τα weekly είναι πραγματικά χρησιμοποιήσιμα.
6. compass ανά μοτίβο από το τερματικό· οι άγνωστοι τερματικοί καταγράφονται.
"""

import csv
import io
import os
import re
import json
import time
import math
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
UA = "Mozilla/5.0 (compatible; KalamariaInfoProducer/3.0)"
FETCH_OASTH = os.environ.get("FETCH_OASTH", "0") == "1"

G2L = {"Α": "A", "Β": "B", "Ε": "E", "Ζ": "Z", "Η": "H", "Ι": "I", "Κ": "K",
       "Μ": "M", "Ν": "N", "Ο": "O", "Ρ": "P", "Τ": "T", "Υ": "Y", "Χ": "X"}

# Επιμελημένη ταξινόμηση τερματικών. Ο,τι δεν ταξινομείται καταγράφεται
# στο report ως unclassified_termini και εμφανίζεται με το όνομά του.
EAST_TERMS = ["ΧΑΛΚΙΔΙΚΗΣ", "ΙΚΕΑ", "ΑΕΡΟΔΡΟΜΙΟ", "ΓΕΡΜΑΝΙΚΗ", "ΚΡΗΝΗΣ",
              "ΚΑΛΑΜΑΡΙΑ", "ΦΟΙΝΙΚΑΣ", "ΜΟΥΣΧΟΥΝΤΗ", "ΔΙΚΑΣΤΩΝ", "ΚΗΦΙΣΙΑ",
              "ΜΙΚΡΑΣ", "Ε.Α.Κ"]
WEST_TERMS = ["ΒΕΝΙΖΕΛΟΥ", "ΠΛΑΤΕΙΑ ΕΛΕΥΘΕΡΙΑΣ", "ΑΡΙΣΤΟΤΕΛΟΥΣ", "ΜΑΚΕΔΟΝΙΑ",
              "Κ.Τ.Ε.Λ", "ΚΤΕΛ", "Ν.Σ.ΣΤΑΘΜΟΣ", "ΣΤΑΘΜΟΣ Γ", "ΣΙΝΤΡΙΒΑΝΙ",
              "ΠΑΝΕΠΙΣΤΗΜΙΟ", "ΔΙΚΑΣΤΗΡΙΑ"]

OCR_CHECK_CODES = ["45091", "45093", "45089", "45088", "45090", "45028",
                   "45151", "45152", "45155", "45156", "45157", "45158",
                   "45040", "45041", "45096", "15062", "15055", "1434", "1421", "1440"]

CANON = {
    "routes.txt": ["route_id", "agency_id", "route_short_name", "route_long_name",
                   "route_desc", "route_type"],
    "stops.txt": ["stop_id", "stop_code", "stop_name", "stop_desc", "stop_lat",
                  "stop_lon", "location_type", "parent_station"],
    "trips.txt": ["route_id", "service_id", "trip_id", "trip_headsign",
                  "direction_id", "block_id", "shape_id"],
    "stop_times.txt": ["trip_id", "arrival_time", "departure_time", "stop_id",
                       "stop_sequence", "pickup_type", "drop_off_type"],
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
    return latin(s)


def match_key(s):
    return re.sub(r"^0+(?=\d)", "", latin(s))


def norm_txt(s):
    return re.sub(r"\s+", " ", str(s or "").strip().lower())


def fnum(v):
    try:
        return float(v)
    except Exception:
        return None


def slug(r):
    return "r" + hashlib.sha1(r.encode("utf-8")).hexdigest()[:10]


def tmin(s):
    m = re.match(r"^(\d{1,3}):(\d{2})(?::(\d{2}))?$", str(s or "").strip())
    if not m:
        return None
    return int(m.group(1)) * 60 + int(m.group(2))


def tfmt(v):
    if v is None:
        return None
    return "%02d:%02d" % (int(v) // 60 % 24, int(v) % 60)


def compass(toward, circular):
    if circular:
        return "C"
    t = str(toward or "").upper()
    if not t:
        return "U"
    for k in EAST_TERMS:
        if k in t:
            return "E"
    for k in WEST_TERMS:
        if k in t:
            return "W"
    return "U"


def http_get(url, tries=4, timeout=180):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:
            last = str(e)
            log("  retry %d/%d %s" % (i + 1, tries, last))
            time.sleep(2 + 2 * i)
    raise RuntimeError("download failed: %s" % last)


def athens_today():
    now = datetime.now(timezone.utc)

    def ls(m):
        d = date(now.year, m + 1, 1) - timedelta(days=1)
        while d.weekday() != 6:
            d -= timedelta(days=1)
        return d

    off = 3 if ls(3) <= now.date() < ls(10) else 2
    return (now + timedelta(hours=off)).date()


def parse_period(name):
    m = re.findall(r"(\d{2})/(\d{2})/(\d{4})", str(name or ""))
    if len(m) >= 2:
        return (date(int(m[0][2]), int(m[0][1]), int(m[0][0])),
                date(int(m[1][2]), int(m[1][1]), int(m[1][0])))
    return None, None


def discover(ds, fallback=None):
    info = {"dataset": ds, "method": None, "name": None, "url": None,
            "period_start": None, "period_end": None, "candidates": 0}
    try:
        pkg = json.loads(http_get(CKAN + ds, tries=3, timeout=60).decode("utf-8"))
        res = pkg["result"]["resources"]
        info["candidates"] = len(res)
        today = athens_today()
        sc = []
        for r in res:
            u = r.get("url") or ""
            if not u.lower().endswith(".zip"):
                continue
            a, b = parse_period(r.get("name"))
            sc.append(((1 if (a and b and a <= today <= b) else 0, b or date.min), r, a, b))
        if sc:
            sc.sort(key=lambda x: x[0], reverse=True)
            _, best, a, b = sc[0]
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
    def __init__(self, blob):
        self.zf = zipfile.ZipFile(io.BytesIO(blob))
        self.names = self.zf.namelist()
        self.missing = []
        self.member_map = {}
        self.headers = {}

    def members(self, logical):
        base = logical.lower()
        stem = base[:-4] if base.endswith(".txt") else base
        return sorted(n for n in self.names
                      if os.path.basename(n).lower() == base
                      or (os.path.basename(n).lower().startswith(stem)
                          and n.lower().endswith(".txt")))

    def rows(self, logical, required=False):
        mem = self.members(logical)
        self.member_map[logical] = mem
        if not mem:
            self.missing.append(logical)
            if required:
                raise RuntimeError("missing table %s" % logical)
            return
        for name in mem:
            text = self.zf.read(name).decode("utf-8-sig", errors="replace")
            header = None
            for rec in csv.reader(io.StringIO(text)):
                if not rec or all(not c.strip() for c in rec):
                    continue
                if header is None:
                    cells = [c.strip().lstrip("\ufeff").lower() for c in rec]
                    joined = ",".join(cells)
                    if any(k in joined for k in ("trip_id", "stop_id", "route_id", "service_id")):
                        header = cells
                        self.headers[logical] = cells
                        continue
                    header = CANON.get(logical, [])
                    self.headers[logical] = header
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
    dx = (d - b) * 111320.0 * math.cos(math.radians((a + c) / 2))
    dy = (c - a) * 110574.0
    return (dx * dx + dy * dy) ** 0.5


def write_json(rel, obj):
    p = os.path.join(DATA, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    return os.path.getsize(p)


def main():
    os.makedirs(DATA, exist_ok=True)
    today = athens_today()
    rep = {"producer": "gtfs_producer/3.0",
           "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           "date_athens": today.isoformat(),
           "safety": {"writes_only_under": "data/", "touches_live_path": False,
                      "uses_secrets": False},
           "warnings": [], "unknowns": [], "errors": []}

    src = discover(OSETH_DATASET, OSETH_FALLBACK)
    rep["source_oseth"] = src
    if not src["url"]:
        raise RuntimeError("no OSETH url")
    blob = http_get(src["url"])
    src["bytes"] = len(blob)
    src["sha256"] = hashlib.sha256(blob).hexdigest()
    feed = Feed(blob)
    src["files"] = feed.names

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
                          "lat": fnum(s.get("stop_lat")),
                          "lon": fnum(s.get("stop_lon"))}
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
    rep["tables"] = {"member_map": feed.member_map, "missing": feed.missing,
                     "headers": feed.headers}
    rep["totals"] = {"routes": len(routes), "stops": len(stops), "trips": len(trips),
                     "calendar_services": len(weekly),
                     "services_with_exceptions": len(exc),
                     "frequencies_rows": len(freq)}

    WD = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
    all_services = sorted(set(list(weekly) + list(exc)))
    services = {}
    all_dates = []
    weekly_usable = 0
    for sid in all_services:
        added = sorted({d for d, t in exc.get(sid, []) if str(t) == "1" and d})
        removed = sorted({d for d, t in exc.get(sid, []) if str(t) == "2" and d})
        all_dates += added
        e = {"added_dates": added, "removed_dates": removed}
        if sid in weekly:
            w = weekly[sid]
            wk = {d: (w.get(d) or None) for d in WD}
            e["weekly"] = wk
            e["start_date"] = w.get("start_date") or None
            e["end_date"] = w.get("end_date") or None
            if any(v in ("0", "1") for v in wk.values()) and e["start_date"] and e["end_date"]:
                weekly_usable += 1
        services[sid] = e
    mode = ("calendar+dates" if weekly_usable and exc else
            "calendar_dates_only" if exc else
            "calendar_only" if weekly_usable else "none")
    validity = {"start": min(all_dates) if all_dates else None,
                "end": max(all_dates) if all_dates else None}
    tstr = today.strftime("%Y%m%d")
    wd = WD[today.weekday()]
    active = []
    for sid, e in services.items():
        on = tstr in e["added_dates"]
        if not on and e.get("weekly") and e.get("start_date") and e.get("end_date"):
            if e["start_date"] <= tstr <= e["end_date"] and e["weekly"].get(wd) == "1":
                on = True
        if on and tstr not in e["removed_dates"]:
            active.append(sid)
    active_set = set(active)
    rep["service_calendar"] = {"mode": mode, "services": len(services),
                               "weekly_usable": weekly_usable, "validity": validity,
                               "active_today": len(active), "weekday": wd}
    if mode == "none":
        rep["warnings"].append("no usable calendar")
    if not active:
        rep["warnings"].append("no active service for %s" % today.isoformat())
    write_json("service_calendar.json",
               {"meta": {"mode": mode, "validity": validity,
                         "date_athens": today.isoformat(),
                         "generated_at_utc": rep["generated_at_utc"]},
                "active_today": active, "services": services})

    rings = load_polygon()
    legacy_codes = set()
    legacy_pairs = {}
    legacy_lines = {}
    lp = os.path.join(ROOT, "oasth_staseis_kalamarias.json")
    if os.path.exists(lp):
        try:
            with open(lp, "r", encoding="utf-8") as f:
                for s in json.load(f).get("stops", []):
                    code = str(s.get("stop_code") or "").strip()
                    if not code:
                        continue
                    legacy_codes.add(code)
                    legacy_pairs[code] = {
                        "oasth_stop_id": str(s.get("stop_id") or "").strip(),
                        "oasth_stop_name": s.get("stop_name"),
                        "lat": fnum(s.get("stop_lat")),
                        "lon": fnum(s.get("stop_lon")),
                        "stop_url": s.get("stop_url")}
                    legacy_lines[code] = {match_key(r.get("route_short_name"))
                                          for r in (s.get("routes") or [])}
        except Exception as e:
            rep["errors"].append("legacy stops json: %s" % e)
    bmethod = "geo/kalamaria-geo.json" if rings else "fallback: legacy stop_code list"
    if not rings:
        rep["warnings"].append("municipality polygon missing")

    def inside(st):
        if rings and st["lat"] is not None and st["lon"] is not None:
            return in_rings(st["lon"], st["lat"], rings)
        return st["stop_code"] in legacy_codes

    kal = {sid: st for sid, st in stops.items() if inside(st)}
    for sid, st in stops.items():
        st["in_kalamaria"] = sid in kal
    rep["boundary"] = {"method": bmethod, "stops_in_kalamaria": len(kal),
                       "legacy_pairs_available": len(legacy_pairs)}
    if not kal:
        raise RuntimeError("no stops inside municipality")

    kal_ids = set(kal)
    relevant = set()
    total_rows = 0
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
        seqs.setdefault(tid, []).append(
            (q, st.get("stop_id"), st.get("departure_time") or st.get("arrival_time")))
    for tid in seqs:
        seqs[tid].sort(key=lambda x: x[0])
    rep["totals"]["stop_times_rows"] = total_rows
    rep["totals"]["trips_touching_kalamaria"] = len(relevant)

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
            circ = bool(first_id and first_id == last_id)
            toward = stops.get(last_id, {}).get("stop_name")
            p = {"route_id": rid,
                 "display": display_name(routes[rid].get("route_short_name")),
                 "match_key": match_key(routes[rid].get("route_short_name")),
                 "raw_name": (routes[rid].get("route_short_name") or "").strip(),
                 "long_name": routes[rid].get("route_long_name") or "",
                 "direction_id": direction,
                 "headsign": (t.get("trip_headsign") or "").strip(),
                 "toward": toward,
                 "toward_stop_code": stops.get(last_id, {}).get("stop_code"),
                 "compass": compass(toward, circ),
                 "circular": circ,
                 "sample_trip_id": tid, "sample_service_id": t.get("service_id"),
                 "block_id": t.get("block_id"), "shape_id": t.get("shape_id"),
                 "trips_count": 0, "service_ids": set(), "stops": []}
            for q, sid, dep in seq:
                s = stops.get(sid, {})
                p["stops"].append({
                    "stop_sequence": q, "stop_id": sid,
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
    unclassified = sorted({p["toward"] for v in by_route.values() for p in v
                           if p["compass"] == "U" and p["toward"]})
    rep["unclassified_termini"] = unclassified

    ident = []
    collisions = {}
    for rid, r in routes.items():
        d, m = display_name(r.get("route_short_name")), match_key(r.get("route_short_name"))
        ident.append({"route_id": rid, "display": d, "match_key": m,
                      "serves_kalamaria": rid in by_route})
        collisions.setdefault(m, []).append({"route_id": rid, "display": d})
    coll = {k: v for k, v in collisions.items() if len({x["route_id"] for x in v}) > 1}
    kal_coll = {k: [x for x in v if x["route_id"] in by_route] for k, v in coll.items()}
    kal_coll = {k: v for k, v in kal_coll.items() if len(v) > 1}
    rep["identity"] = {"total_routes": len(ident), "match_key_collisions": coll,
                       "collisions_affecting_kalamaria": kal_coll}
    if kal_coll:
        rep["warnings"].append("match_key collision: %s" % ", ".join(kal_coll))

    line_index = []
    circular_lines = []
    for rid in sorted(by_route):
        pats = by_route[rid]
        r0 = pats[0]
        if len(pats) == 1 and r0["circular"]:
            circular_lines.append(r0["display"])
        f = "lines/%s.json" % slug(rid)
        size = write_json(f, {"meta": {"route_id": rid, "display": r0["display"],
                                       "match_key": r0["match_key"],
                                       "long_name": r0["long_name"],
                                       "generated_at_utc": rep["generated_at_utc"],
                                       "source": src["url"]},
                              "patterns": pats})
        line_index.append({"route_id": rid, "display": r0["display"],
                           "match_key": r0["match_key"], "long_name": r0["long_name"],
                           "file": f, "bytes": size, "patterns": len(pats),
                           "circular": len(pats) == 1 and r0["circular"],
                           "directions": [{"direction_id": p["direction_id"],
                                           "toward": p["toward"], "headsign": p["headsign"],
                                           "compass": p["compass"], "stops": len(p["stops"]),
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

    tt_index = []
    tt_total = 0
    tt_nodes = {}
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
                node = entries.setdefault(key, {
                    "stop_id": sid, "stop_code": stops[sid]["stop_code"],
                    "stop_name": stops[sid]["stop_name"],
                    "oasth_stop_id": legacy_pairs.get(stops[sid]["stop_code"], {}).get("oasth_stop_id"),
                    "direction_id": direction, "by_service": {}})
                node["by_service"].setdefault(svc, []).append(dep)
        for node in entries.values():
            for s in node["by_service"]:
                node["by_service"][s] = sorted(set(node["by_service"][s]))
        lst = sorted(entries.values(), key=lambda x: (x["stop_name"], x["direction_id"]))
        for n in lst:
            tt_nodes[(rid, n["stop_id"], n["direction_id"])] = n
        cnt = sum(len(v) for n in lst for v in n["by_service"].values())
        tt_total += cnt
        f = "timetable/%s.json" % slug(rid)
        size = write_json(f, {"meta": {"route_id": rid,
                                       "display": by_route[rid][0]["display"],
                                       "match_key": by_route[rid][0]["match_key"],
                                       "service_calendar_file": "service_calendar.json",
                                       "note": "Times >24:00 refer to next day. Static schedule, NOT live."},
                              "entries": lst})
        tt_index.append({"route_id": rid, "display": by_route[rid][0]["display"],
                         "match_key": by_route[rid][0]["match_key"], "file": f,
                         "bytes": size, "entries": len(lst), "departures": cnt})
    write_json("timetable_index.json",
               {"meta": {"generated_at_utc": rep["generated_at_utc"],
                         "service_calendar_file": "service_calendar.json"},
                "total_departures": tt_total, "lines": tt_index})
    rep["timetable"] = {"lines": len(tt_index), "departures": tt_total,
                        "largest_file_bytes": max([x["bytes"] for x in tt_index], default=0)}

    cw = {"purpose": "reference only - does NOT replace live stop ids",
          "primary_source": "oasth_staseis_kalamarias.json (repo)",
          "matched": [], "unmatched": [], "ambiguous": [],
          "distance_flags": [], "name_flags": []}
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
                        legacy_lines.setdefault(code, set())
                        extra += 1
                cw["secondary_added_pairs"] = extra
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
            rep["errors"].append("secondary OASTH zip: %s" % e)
    cw["stats"] = {"kalamaria_stops": len(kal), "matched": len(cw["matched"]),
                   "unmatched": len(cw["unmatched"]),
                   "distance_flags": len(cw["distance_flags"]),
                   "name_flags": len(cw["name_flags"])}
    write_json("stop_id_crosswalk.json", cw)
    if cw["unmatched"]:
        rep["unknowns"].append(
            "%d stops without a 1:1 code match (see live_via in stop_lines.json)" % len(cw["unmatched"]))

    per_stop = {}
    for rid, pats in by_route.items():
        for p in pats:
            for s in p["stops"]:
                code = s["stop_code"]
                if not code:
                    continue
                e = per_stop.setdefault(code, {
                    "stop_code": code, "stop_id": s["stop_id"], "stop_name": s["stop_name"],
                    "lat": s["lat"], "lon": s["lon"], "in_kalamaria": s["in_kalamaria"],
                    "oasth_stop_id": legacy_pairs.get(code, {}).get("oasth_stop_id"),
                    "lines": [], "_dirs": set(), "_circ": set(), "_first": {}, "_last": {}})
                e["lines"].append({"route_id": rid, "display": p["display"],
                                   "match_key": p["match_key"], "direction_id": p["direction_id"],
                                   "toward": p["toward"], "headsign": p["headsign"],
                                   "compass": p["compass"], "circular": p["circular"],
                                   "trips": p["trips_count"]})
                if p["circular"]:
                    e["_circ"].add(p["display"])
                elif p["compass"] in ("E", "W"):
                    e["_dirs"].add(p["compass"])
                node = tt_nodes.get((rid, s["stop_id"], p["direction_id"]))
                if node:
                    vals = [tmin(t) for svc, ts in node["by_service"].items()
                            if svc in active_set for t in ts]
                    vals = [v for v in vals if v is not None]
                    if vals:
                        key = p["compass"]
                        e["_first"][key] = min(e["_first"].get(key, 10 ** 9), min(vals))
                        e["_last"][key] = max(e["_last"].get(key, -1), max(vals))

    used = {s["stop_id"] for v in by_route.values() for p in v for s in p["stops"]}
    dup = {}
    for code, e in per_stop.items():
        if e["in_kalamaria"]:
            dup.setdefault(e["stop_name"], []).append(code)
    groups = {}
    for name, codes in dup.items():
        if len(codes) < 2:
            continue
        members = []
        for i, a in enumerate(codes):
            for b in codes[i + 1:]:
                ea, eb = per_stop[a], per_stop[b]
                if None in (ea["lat"], ea["lon"], eb["lat"], eb["lon"]):
                    continue
                d = dist_m(ea["lat"], ea["lon"], eb["lat"], eb["lon"])
                kind = "duplicate" if d <= 35 else ("poles" if d <= 200 else "distinct")
                members.append({"a": a, "b": b, "distance_m": round(d), "kind": kind})
        groups[name] = {"codes": sorted(codes), "pairs": members}
    twin = {}
    for name, g in groups.items():
        poles = [p for p in g["pairs"] if p["kind"] == "poles"]
        if len(g["codes"]) == 2 and len(poles) == 1:
            twin[poles[0]["a"]] = poles[0]["b"]
            twin[poles[0]["b"]] = poles[0]["a"]

    live_via_count = 0
    for code, e in per_stop.items():
        if e["oasth_stop_id"] or not e["in_kalamaria"]:
            continue
        if None in (e["lat"], e["lon"]):
            continue
        want = {l["match_key"] for l in e["lines"]}
        best = None
        for lc, pair in legacy_pairs.items():
            if not pair.get("oasth_stop_id") or lc == code:
                continue
            if None in (pair.get("lat"), pair.get("lon")):
                continue
            shared = want & legacy_lines.get(lc, set())
            if not shared:
                continue
            d = dist_m(e["lat"], e["lon"], pair["lat"], pair["lon"])
            if d > 200:
                continue
            cand = {"oasth_stop_id": pair["oasth_stop_id"], "oseth_stop_code": lc,
                    "distance_m": round(d), "shared_lines": sorted(shared),
                    "match": "proximity"}
            if best is None or cand["distance_m"] < best["distance_m"]:
                best = cand
        if best:
            e["live_via"] = best
            live_via_count += 1

    out_stops = {}
    for code, e in per_stop.items():
        dirs = sorted(e["_dirs"])
        circ = sorted(e["_circ"])
        if dirs == ["W"]:
            suffix = "προς Κέντρο"
        elif dirs == ["E"]:
            suffix = "προς Ανατολικά"
        elif len(dirs) > 1:
            suffix = "και οι δύο κατευθύνσεις"
        elif circ:
            suffix = "κυκλικές"
        else:
            suffix = None
        first = {k: tfmt(v) for k, v in e["_first"].items()}
        last = {k: tfmt(v) for k, v in e["_last"].items()}
        last_nd = {k: (v >= 1440) for k, v in e["_last"].items()}
        live = "direct" if e["oasth_stop_id"] else ("via" if e.get("live_via") else "none")
        out_stops[code] = {"stop_code": code, "stop_id": e["stop_id"],
                           "stop_name": e["stop_name"], "lat": e["lat"], "lon": e["lon"],
                           "in_kalamaria": e["in_kalamaria"],
                           "oasth_stop_id": e["oasth_stop_id"], "live": live,
                           "live_via": e.get("live_via"),
                           "dirs": dirs, "circular_lines": circ,
                           "label_suffix": suffix, "twin": twin.get(code),
                           "lines": sorted(e["lines"], key=lambda x: (x["display"], x["direction_id"])),
                           "first": first, "last": last, "last_next_day": last_nd}
    idx_bytes = write_json("stop_lines.json",
                           {"meta": {"generated_at_utc": rep["generated_at_utc"],
                                     "source": src["url"], "date_athens": today.isoformat(),
                                     "active_services": len(active),
                                     "period": [src["period_start"], src["period_end"]],
                                     "note": "Per-stop identity: directions, lines, live coverage, first/last departure for today."},
                            "total": len(out_stops), "stops": out_stops})
    rep["stop_index"] = {"stops": len(out_stops), "bytes": idx_bytes,
                         "live_direct": sum(1 for v in out_stops.values() if v["live"] == "direct"),
                         "live_via": live_via_count,
                         "live_none": sum(1 for v in out_stops.values() if v["live"] == "none"),
                         "twin_pairs": len(twin) // 2,
                         "duplicate_name_groups": len(groups)}
    rep["duplicate_stop_names_in_kalamaria"] = groups

    write_json("oseth_stops.json",
               {"meta": {"source": src["url"], "boundary": bmethod,
                         "period": [src["period_start"], src["period_end"]],
                         "generated_at_utc": rep["generated_at_utc"]},
                "total": len(used),
                "stops": [dict(stops[sid],
                               oasth_stop_id=legacy_pairs.get(stops[sid]["stop_code"], {}).get("oasth_stop_id"),
                               has_live_id=bool(legacy_pairs.get(stops[sid]["stop_code"], {}).get("oasth_stop_id"))
                               or bool(out_stops.get(stops[sid]["stop_code"], {}).get("live_via")))
                          for sid in sorted(used)]})

    end = None
    if src["period_end"]:
        try:
            end = date.fromisoformat(src["period_end"])
        except Exception:
            end = None
    days = (end - today).days if end else None
    fresh = {"generated_at_utc": rep["generated_at_utc"], "date_athens": today.isoformat(),
             "period": {"start": src["period_start"], "end": src["period_end"]},
             "expires_in_days": days, "stale": bool(days is not None and days < 0),
             "expiring_soon": bool(days is not None and 0 <= days <= 3),
             "active_today": len(active), "source": src["url"]}
    write_json("freshness.json", fresh)
    rep["freshness"] = fresh
    if fresh["stale"]:
        rep["errors"].append("static network EXPIRED %s" % src["period_end"])
    elif fresh["expiring_soon"]:
        rep["warnings"].append("static network expires in %s days" % days)

    by_code = {}
    for st in stops.values():
        by_code.setdefault(st["stop_code"], []).append(st)
    rep["ocr_code_check"] = [{"code": c, "present": c in by_code,
                              "names": sorted({s["stop_name"] for s in by_code.get(c, [])}),
                              "in_kalamaria": any(s["in_kalamaria"] for s in by_code.get(c, [])),
                              "oasth_stop_id": legacy_pairs.get(c, {}).get("oasth_stop_id"),
                              "live": out_stops.get(c, {}).get("live")} for c in OCR_CHECK_CODES]
    write_json("gtfs_report.json", rep)

    md = ["# GTFS Producer v3\n",
          "\nΗμερομηνία (Αθήνα): **%s**\n" % today.isoformat(),
          "Πηγή: `%s`\n" % src["url"],
          "Ισχύς: **%s - %s** (%s)\n" % (src["period_start"], src["period_end"], src["method"]),
          "\n## Σύνολα\n"]
    for k, v in rep["totals"].items():
        md.append("- %s: **%s**\n" % (k, v))
    md.append("\n## Ημερολόγιο\n- τρόπος: **%s**\n- υπηρεσίες: **%d**\n- ενεργές σήμερα: **%d** (%s)\n"
              % (mode, len(services), len(active), wd))
    md.append("\n## Δίκτυο Καλαμαριάς\n- γραμμές: **%d**\n- μοτίβα: **%d**\n- κυκλικές: %s\n"
              % (len(by_route), rep["kalamaria_network"]["patterns"],
                 ", ".join(sorted(circular_lines)) or "-"))
    md.append("\n## Ευρετήριο στάσης\n")
    for k, v in rep["stop_index"].items():
        md.append("- %s: **%s**\n" % (k, v))
    md.append("\n## Ωράρια\n- γραμμές: **%d**\n- αναχωρήσεις: **%d**\n" % (len(tt_index), tt_total))
    md.append("\n## Crosswalk\n")
    for k, v in cw["stats"].items():
        md.append("- %s: **%s**\n" % (k, v))
    if unclassified:
        md.append("\n## Τερματικοί χωρίς ταξινόμηση κατεύθυνσης\n")
        for t in unclassified[:40]:
            md.append("- %s\n" % t)
    if groups:
        md.append("\n## Διπλά ονόματα (ταξινόμηση κατά απόσταση)\n")
        for n, g in sorted(groups.items()):
            kinds = ", ".join("%s/%s %dm %s" % (p["a"], p["b"], p["distance_m"], p["kind"])
                              for p in g["pairs"])
            md.append("- **%s**: %s — %s\n" % (n, ", ".join(g["codes"]), kinds or "-"))
    for title, key in (("Σφάλματα", "errors"), ("Προειδοποιήσεις", "warnings"),
                       ("Εκκρεμότητες", "unknowns")):
        if rep[key]:
            md.append("\n## %s\n" % title)
            for w in rep[key]:
                md.append("- %s\n" % w)
    md.append("\n## Ασφάλεια\nΓράφει μόνο στο `data/`. Δεν αγγίζει worker/app/live. Χωρίς secrets.\n")
    with open(os.path.join(DATA, "GTFS_REPORT.md"), "w", encoding="utf-8") as f:
        f.write("".join(md))
    log("== DONE stop_lines=%d live_via=%d twins=%d"
        % (len(out_stops), live_via_count, len(twin) // 2))


if __name__ == "__main__":
    main()
