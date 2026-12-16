#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Kalamaria-info GTFS Producer
---------------------------
Κατεβάζει το ΕΠΙΣΗΜΟ GTFS του ΟΣΕΘ (data.gov.gr), το επαληθεύει και παράγει
στατικά JSON + αναφορά στον φάκελο data/.

ΑΣΦΑΛΕΙΑ (κόκκινη γραμμή):
- Δεν καλεί telematics / dedomeno / TomTom. Δεν χρησιμοποιεί κανένα secret.
- Δεν τροποποιεί ΚΑΝΕΝΑ υπάρχον αρχείο της εφαρμογής ή του worker.
- Γράφει αποκλειστικά μέσα στο data/ (νέα αρχεία).
- Το crosswalk ΟΑΣΘ stop_id <-> ΟΣΕΘ stop_code είναι ΜΟΝΟ αναφορά.
  Δεν αντικαθιστά τους εσωτερικούς κωδικούς που τρέφουν το live.

Έξοδοι:
  data/gtfs_report.json          πλήρης αναφορά (μηχαναγνώσιμη)
  data/GTFS_REPORT.md            αναφορά για ανθρώπινη ανάγνωση
  data/oseth_stops.json          στάσεις που εξυπηρετούνται από γραμμές Καλαμαριάς
  data/oseth_lines.json          γραμμές + μοτίβα ανά κατεύθυνση (πλήρεις ακολουθίες)
  data/oseth_timetable_local.json ωράρια εστιασμένων γραμμών σε στάσεις Καλαμαριάς
  data/stop_id_crosswalk.json    αντιστοίχιση κωδικών (αναφορά, όχι αντικατάσταση)
"""

import csv
import io
import json
import os
import re
import sys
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

# Fallback αν αποτύχει η ανακάλυψη μέσω CKAN (τρέχον resource κατά την συγγραφή).
OSETH_FALLBACK = (
    "https://data.gov.gr/dataset/42c9a7da-c86c-48b1-914c-f340e8bef00d/resource/"
    "9b6fb1db-ac37-44b3-a2d0-6928f2f5c47f/download/20261210_gtfs.zip"
)

UA = "Mozilla/5.0 (compatible; KalamariaInfoProducer/1.0)"

# Γραμμές-στόχοι: οι νέες/τροποποιημένες της Απόφ. 47/2026 + οι τοπικές.
# Τα ονόματα στο GTFS μπορεί να είναι 03Χ/02Μ αντί X3/M2 - ελέγχονται και τα δύο.
FOCUS_LINES = ["06Α", "06Β", "07Τ", "04A", "04M", "02Μ", "03Χ", "X3", "M2",
               "6A", "6B", "7T", "05", "05A", "05B", "33", "39"]

# Κωδικοί που εμφανίστηκαν στο OCR της Απόφασης και πρέπει να διασταυρωθούν.
OCR_CHECK_CODES = ["45091", "45093", "45089", "45088", "45090", "45028",
                   "45151", "45152", "45155", "45156", "45157", "45158",
                   "45040", "45041", "45096", "15062", "15055", "1434", "1421", "1440"]

GREEK_TO_LATIN = {"Α": "A", "Β": "B", "Ε": "E", "Ζ": "Z", "Η": "H", "Ι": "I",
                  "Κ": "K", "Μ": "M", "Ν": "N", "Ο": "O", "Ρ": "P", "Τ": "T",
                  "Υ": "Y", "Χ": "X"}


def log(msg):
    print(msg, flush=True)


def norm_line(s):
    """Κανονικοποίηση ονόματος γραμμής: Greek->Latin lookalikes, χωρίς leading zeros."""
    t = "".join(GREEK_TO_LATIN.get(c, c) for c in str(s or "").strip())
    return re.sub(r"^0+(?=\d)", "", t)


def http_get(url, tries=4, timeout=180):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:
            last = str(e)
            log("  retry %d/%d %s -> %s" % (i + 1, tries, url[:90], last))
            time.sleep(2 + 2 * i)
    raise RuntimeError("download failed: %s (%s)" % (url, last))


def athens_today():
    # Ελλάδα: UTC+2 χειμώνα / UTC+3 καλοκαίρι. Απλός υπολογισμός τελευταίας Κυριακής.
    now = datetime.now(timezone.utc)
    year = now.year

    def last_sunday(month):
        d = date(year, month + 1, 1) - timedelta(days=1)
        while d.weekday() != 6:
            d -= timedelta(days=1)
        return d

    start, end = last_sunday(3), last_sunday(10)
    offset = 3 if start <= now.date() < end else 2
    return (now + timedelta(hours=offset)).date()


def parse_period(name):
    """'GTFS 03/12/2026-23/12/2026' -> (date, date)"""
    m = re.findall(r"(\d{2})/(\d{2})/(\d{4})", str(name or ""))
    if len(m) >= 2:
        a = date(int(m[0][2]), int(m[0][1]), int(m[0][0]))
        b = date(int(m[1][2]), int(m[1][1]), int(m[1][0]))
        return a, b
    return None, None


def discover(dataset_id, fallback=None):
    """Βρίσκει το resource whose period καλύπτει σήμερα, αλλιώς το νεότερο."""
    info = {"dataset": dataset_id, "method": None, "name": None, "url": None,
            "period_start": None, "period_end": None, "candidates": 0}
    try:
        raw = http_get(CKAN + dataset_id, tries=3, timeout=60)
        pkg = json.loads(raw.decode("utf-8"))
        res = pkg["result"]["resources"]
        info["candidates"] = len(res)
        today = athens_today()
        scored = []
        for r in res:
            url = r.get("url") or ""
            if not url.lower().endswith(".zip"):
                continue
            a, b = parse_period(r.get("name"))
            active = bool(a and b and a <= today <= b)
            key = (1 if active else 0, b or date.min)
            scored.append((key, r, a, b))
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


def rows(zf, filename, canonical):
    """Generator εγγραφών CSV. Αν λείπει header, χρησιμοποιεί τη canonical σειρά."""
    try:
        raw = zf.read(filename)
    except KeyError:
        return
    text = raw.decode("utf-8-sig", errors="replace")
    reader = csv.reader(io.StringIO(text))
    header = None
    for rec in reader:
        if not rec or all(not c.strip() for c in rec):
            continue
        if header is None:
            joined = ",".join(rec).lower()
            if any(k in joined for k in ("trip_id", "stop_id", "route_id", "service_id")):
                header = [c.strip() for c in rec]
                continue
            header = canonical
        d = {}
        for i, key in enumerate(header):
            d[key] = rec[i].strip() if i < len(rec) else ""
        yield d


def decode_ring(flat):
    pts = [[flat[0] / 10000.0, flat[1] / 10000.0]]
    x, y = flat[0], flat[1]
    for i in range(2, len(flat) - 1, 2):
        x += flat[i]
        y += flat[i + 1]
        pts.append([x / 10000.0, y / 10000.0])
    return pts


def load_polygon():
    path = os.path.join(ROOT, "geo", "kalamaria-geo.json")
    if not os.path.exists(path):
        return None
    with open(path, "r", encoding="utf-8") as f:
        doc = json.load(f)
    m = (doc.get("m") or [None])[0]
    if not m:
        return None
    return [decode_ring(r) for r in (m.get("p") or [])]


def in_rings(lon, lat, rings):
    inside = False
    for ring in rings:
        j = len(ring) - 1
        for i in range(len(ring)):
            xi, yi = ring[i][0], ring[i][1]
            xj, yj = ring[j][0], ring[j][1]
            if (yi > lat) != (yj > lat):
                if lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi:
                    inside = not inside
            j = i
    return inside


def dist_m(lat1, lon1, lat2, lon2):
    import math
    dx = (lon2 - lon1) * 111320.0 * math.cos(math.radians((lat1 + lat2) / 2))
    dy = (lat2 - lat1) * 110574.0
    return (dx * dx + dy * dy) ** 0.5


def fnum(v):
    try:
        return float(v)
    except Exception:
        return None


def main():
    os.makedirs(DATA, exist_ok=True)
    today = athens_today()
    report = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "generated_for_date_athens": today.isoformat(),
        "producer": "gtfs_producer/1.0",
        "safety": {
            "writes_only_under": "data/",
            "touches_live_path": False,
            "uses_secrets": False,
            "calls_telematics_or_dedomeno": False,
        },
        "warnings": [],
        "unknowns": [],
    }

    # ---------- 1. Ανακάλυψη πηγών ----------
    log("== Ανακάλυψη ΟΣΕΘ resource")
    oseth = discover(OSETH_DATASET, OSETH_FALLBACK)
    report["source_oseth"] = oseth
    log("  %s | %s | %s" % (oseth["method"], oseth["name"], oseth["url"]))
    if not oseth["url"]:
        raise RuntimeError("Δεν βρέθηκε URL για το ΟΣΕΘ GTFS")

    log("== Λήψη ΟΣΕΘ GTFS")
    blob = http_get(oseth["url"])
    report["source_oseth"]["bytes"] = len(blob)
    report["source_oseth"]["sha256"] = hashlib.sha256(blob).hexdigest()
    zf = zipfile.ZipFile(io.BytesIO(blob))
    report["source_oseth"]["files"] = zf.namelist()
    log("  %d bytes, αρχεία: %s" % (len(blob), ", ".join(zf.namelist())))

    # ---------- 2. Βασικοί πίνακες ----------
    routes = {}
    for r in rows(zf, "routes.txt",
                  ["route_id", "agency_id", "route_short_name", "route_long_name",
                   "route_desc", "route_type", "route_url", "route_color", "route_text_color"]):
        rid = r.get("route_id")
        if rid:
            routes[rid] = r
    log("== routes: %d" % len(routes))

    stops = {}
    for s in rows(zf, "stops.txt",
                  ["stop_id", "stop_code", "stop_name", "stop_desc", "stop_lat", "stop_lon",
                   "zone_id", "location_type", "parent_station", "stop_timezone",
                   "wheelchair_boarding", "level_id"]):
        sid = s.get("stop_id")
        if not sid:
            continue
        stops[sid] = {
            "stop_id": sid,
            "stop_code": (s.get("stop_code") or sid).strip(),
            "stop_name": s.get("stop_name") or "",
            "lat": fnum(s.get("stop_lat")),
            "lon": fnum(s.get("stop_lon")),
        }
    log("== stops: %d" % len(stops))

    trips = {}
    for t in rows(zf, "trips.txt",
                  ["route_id", "service_id", "trip_id", "trip_headsign", "trip_short_name",
                   "direction_id", "block_id", "shape_id", "wheelchair_accessible", "bikes_allowed"]):
        tid = t.get("trip_id")
        if tid:
            trips[tid] = t
    log("== trips: %d" % len(trips))

    services = {}
    for c in rows(zf, "calendar.txt",
                  ["service_id", "monday", "tuesday", "wednesday", "thursday",
                   "friday", "saturday", "sunday", "start_date", "end_date"]):
        if c.get("service_id"):
            services[c["service_id"]] = c
    exceptions = {}
    for c in rows(zf, "calendar_dates.txt", ["service_id", "date", "exception_type"]):
        if c.get("service_id"):
            exceptions.setdefault(c["service_id"], []).append(
                {"date": c.get("date"), "exception_type": c.get("exception_type")})
    frequencies = list(rows(zf, "frequencies.txt",
                            ["trip_id", "start_time", "end_time", "headway_secs", "exact_times"]))
    log("== calendar: %d services, %d με εξαιρέσεις, frequencies: %d"
        % (len(services), len(exceptions), len(frequencies)))

    report["totals"] = {
        "routes": len(routes), "stops": len(stops), "trips": len(trips),
        "calendar_services": len(services),
        "services_with_exceptions": len(exceptions),
        "frequencies_rows": len(frequencies),
        "has_frequencies": len(frequencies) > 0,
    }
    if not services:
        report["warnings"].append("Λείπει calendar.txt - τα ωράρια δεν μπορούν να αποδοθούν σε ημέρες.")

    # ---------- 3. Όρια Δήμου ----------
    rings = load_polygon()
    boundary_method = "geo/kalamaria-geo.json (πολύγωνο Δήμου)"
    if not rings:
        boundary_method = "fallback: κωδικοί από oasth_staseis_kalamarias.json"
        report["warnings"].append("Δεν βρέθηκε πολύγωνο Δήμου - χρησιμοποιείται fallback λίστα κωδικών.")
    legacy_codes = set()
    legacy_path = os.path.join(ROOT, "oasth_staseis_kalamarias.json")
    if os.path.exists(legacy_path):
        try:
            with open(legacy_path, "r", encoding="utf-8") as f:
                legacy = json.load(f)
            for s in legacy.get("stops", []):
                legacy_codes.add(str(s.get("stop_code") or "").strip())
        except Exception as e:
            report["warnings"].append("Αποτυχία ανάγνωσης legacy stops json: %s" % e)

    def is_inside(st):
        if rings and st["lat"] is not None and st["lon"] is not None:
            return in_rings(st["lon"], st["lat"], rings)
        return st["stop_code"] in legacy_codes

    kal_stops = {sid: st for sid, st in stops.items() if is_inside(st)}
    for st in stops.values():
        st["in_kalamaria"] = st["stop_id"] in kal_stops
    report["boundary"] = {"method": boundary_method, "stops_in_kalamaria": len(kal_stops)}
    log("== στάσεις εντός Δήμου: %d (%s)" % (len(kal_stops), boundary_method))

    if not kal_stops:
        raise RuntimeError("Καμία στάση εντός Δήμου - έλεγχος ορίων/πηγής")

    # ---------- 4. Ποια trips αγγίζουν Καλαμαριά (πέρασμα 1) ----------
    kal_ids = set(kal_stops.keys())
    relevant_trips = set()
    total_rows = 0
    for st in rows(zf, "stop_times.txt",
                   ["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence",
                    "stop_headsign", "pickup_type", "drop_off_type", "shape_dist_traveled", "timepoint"]):
        total_rows += 1
        if st.get("stop_id") in kal_ids:
            relevant_trips.add(st.get("trip_id"))
    log("== stop_times σύνολο εγγραφών: %d | trips που αγγίζουν Καλαμαριά: %d"
        % (total_rows, len(relevant_trips)))
    report["totals"]["stop_times_rows"] = total_rows
    report["totals"]["trips_touching_kalamaria"] = len(relevant_trips)

    # ---------- 5. Πλήρεις ακολουθίες για αυτά τα trips (πέρασμα 2) ----------
    seqs = {}
    for st in rows(zf, "stop_times.txt",
                   ["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence",
                    "stop_headsign", "pickup_type", "drop_off_type", "shape_dist_traveled", "timepoint"]):
        tid = st.get("trip_id")
        if tid not in relevant_trips:
            continue
        try:
            seq = int(st.get("stop_sequence") or 0)
        except ValueError:
            seq = 0
        seqs.setdefault(tid, []).append((seq, st.get("stop_id"), st.get("departure_time") or st.get("arrival_time")))
    for tid in seqs:
        seqs[tid].sort(key=lambda x: x[0])

    # ---------- 6. Ομαδοποίηση σε μοτίβα ανά γραμμή/κατεύθυνση ----------
    patterns = {}
    for tid, seq in seqs.items():
        t = trips.get(tid)
        if not t:
            continue
        rid = t.get("route_id")
        if rid not in routes:
            continue
        direction = t.get("direction_id") or "0"
        headsign = (t.get("trip_headsign") or "").strip()
        signature = (rid, direction, tuple(s[1] for s in seq))
        p = patterns.get(signature)
        if p is None:
            last_id = seq[-1][1] if seq else None
            p = {
                "route_id": rid,
                "line": norm_line(routes[rid].get("route_short_name")),
                "raw_name": (routes[rid].get("route_short_name") or "").strip(),
                "long_name": routes[rid].get("route_long_name") or "",
                "direction_id": direction,
                "headsign": headsign,
                "toward": stops.get(last_id, {}).get("stop_name"),
                "toward_stop_code": stops.get(last_id, {}).get("stop_code"),
                "circular": bool(seq and seq[0][1] == seq[-1][1]),
                "sample_trip_id": tid,
                "sample_service_id": t.get("service_id"),
                "shape_id": t.get("shape_id"),
                "trips_count": 0,
                "service_ids": set(),
                "stops": [],
            }
            for p_seq, sid, dep in seq:
                s = stops.get(sid, {})
                p["stops"].append({
                    "stop_sequence": p_seq,
                    "stop_id": sid,
                    "stop_code": s.get("stop_code"),
                    "stop_name": s.get("stop_name"),
                    "lat": s.get("lat"),
                    "lon": s.get("lon"),
                    "in_kalamaria": s.get("in_kalamaria", False),
                    "sample_departure": dep,
                })
            patterns[signature] = p
        p["trips_count"] += 1
        if t.get("service_id"):
            p["service_ids"].add(t["service_id"])

    lines_out = []
    for p in patterns.values():
        p["service_ids"] = sorted(p["service_ids"])
        p["stops_in_kalamaria"] = sum(1 for s in p["stops"] if s["in_kalamaria"])
        lines_out.append(p)
    lines_out.sort(key=lambda x: (x["line"], x["direction_id"], -x["trips_count"]))

    serving_routes = sorted({p["route_id"] for p in lines_out})
    report["kalamaria_network"] = {
        "routes_serving_kalamaria": len(serving_routes),
        "patterns": len(lines_out),
        "lines": sorted({p["line"] for p in lines_out}),
    }
    log("== γραμμές που εξυπηρετούν Καλαμαριά: %d, μοτίβα: %d"
        % (len(serving_routes), len(lines_out)))

    # ---------- 7. Έλεγχος γραμμών-στόχων (Απόφ. 47/2026) ----------
    by_norm = {}
    for rid, r in routes.items():
        by_norm.setdefault(norm_line(r.get("route_short_name")), []).append(rid)
    focus = []
    for want in FOCUS_LINES:
        key = norm_line(want)
        rids = by_norm.get(key, [])
        entry = {"requested": want, "normalized": key, "found_in_feed": bool(rids)}
        if rids:
            rid = rids[0]
            pats = [p for p in lines_out if p["route_id"] == rid]
            entry.update({
                "route_id": rid,
                "long_name": routes[rid].get("route_long_name"),
                "serves_kalamaria": bool(pats),
                "patterns": len(pats),
                "trips_total": sum(p["trips_count"] for p in pats),
                "stops_per_pattern": [len(p["stops"]) for p in pats],
                "has_stop_times": any(p["trips_count"] > 0 for p in pats),
            })
        focus.append(entry)
    report["focus_lines"] = focus

    # ---------- 8. Ωράρια εστιασμένων γραμμών σε στάσεις Καλαμαριάς ----------
    focus_rids = {rid for want in FOCUS_LINES for rid in by_norm.get(norm_line(want), [])}
    timetable = {}
    for tid, seq in seqs.items():
        t = trips.get(tid)
        if not t or t.get("route_id") not in focus_rids:
            continue
        rid = t["route_id"]
        svc = t.get("service_id") or "unknown"
        direction = t.get("direction_id") or "0"
        for _, sid, dep in seq:
            if sid not in kal_ids or not dep:
                continue
            key = "%s|%s|%s" % (sid, rid, direction)
            node = timetable.setdefault(key, {
                "stop_id": sid,
                "stop_code": stops[sid]["stop_code"],
                "stop_name": stops[sid]["stop_name"],
                "route_id": rid,
                "line": norm_line(routes[rid].get("route_short_name")),
                "direction_id": direction,
                "by_service": {},
            })
            node["by_service"].setdefault(svc, []).append(dep)
    for node in timetable.values():
        for svc in node["by_service"]:
            node["by_service"][svc] = sorted(set(node["by_service"][svc]))
    tt_list = sorted(timetable.values(), key=lambda x: (x["stop_name"], x["line"], x["direction_id"]))
    report["timetable_local"] = {
        "entries": len(tt_list),
        "focus_routes": sorted(focus_rids),
        "departures_total": sum(len(v) for n in tt_list for v in n["by_service"].values()),
    }
    log("== ωράρια τοπικών: %d συνδυασμοί στάσης/γραμμής/κατεύθυνσης" % len(tt_list))

    # ---------- 9. Crosswalk με το ΠΑΛΙΟ OASTH feed (αναφορά μόνο) ----------
    crosswalk = {"purpose": "reference only - does NOT replace live stop ids",
                 "oasth_source": None, "matched": [], "unmatched": [], "ambiguous": [],
                 "distance_flags": []}
    try:
        log("== Ανακάλυψη OASTH resource (για crosswalk)")
        oasth_info = discover(OASTH_DATASET)
        crosswalk["oasth_source"] = oasth_info
        if oasth_info.get("url"):
            oblob = http_get(oasth_info["url"])
            ozf = zipfile.ZipFile(io.BytesIO(oblob))
            code_to_ids, oasth_stops = {}, {}
            for s in rows(ozf, "stops.txt",
                          ["stop_id", "stop_code", "stop_name", "stop_desc", "stop_lat", "stop_lon",
                           "zone_id", "location_type", "parent_station", "stop_timezone",
                           "wheelchair_boarding", "level_id"]):
                sid = s.get("stop_id")
                code = (s.get("stop_code") or "").strip()
                if not sid:
                    continue
                oasth_stops[sid] = {"name": s.get("stop_name"),
                                    "lat": fnum(s.get("stop_lat")), "lon": fnum(s.get("stop_lon"))}
                if code:
                    code_to_ids.setdefault(code, []).append(sid)
            crosswalk["oasth_stops_total"] = len(oasth_stops)
            for sid, st in kal_stops.items():
                code = st["stop_code"]
                ids = code_to_ids.get(code, [])
                if len(ids) == 1:
                    oid = ids[0]
                    crosswalk["matched"].append({
                        "oseth_stop_code": code, "oseth_stop_name": st["stop_name"],
                        "oasth_stop_id": oid, "oasth_stop_name": oasth_stops[oid]["name"],
                    })
                    o = oasth_stops[oid]
                    if None not in (st["lat"], st["lon"], o["lat"], o["lon"]):
                        d = dist_m(st["lat"], st["lon"], o["lat"], o["lon"])
                        if d > 150:
                            crosswalk["distance_flags"].append(
                                {"stop_code": code, "distance_m": round(d),
                                 "oseth_name": st["stop_name"], "oasth_name": o["name"]})
                elif len(ids) > 1:
                    crosswalk["ambiguous"].append({"stop_code": code, "oasth_stop_ids": ids})
                else:
                    crosswalk["unmatched"].append({"oseth_stop_code": code, "oseth_stop_name": st["stop_name"]})
    except Exception as e:
        crosswalk["error"] = str(e)
        report["warnings"].append("Crosswalk: απέτυχε η λήψη του παλιού OASTH feed (%s)." % e)

    crosswalk["stats"] = {
        "kalamaria_stops": len(kal_stops),
        "matched": len(crosswalk["matched"]),
        "unmatched": len(crosswalk["unmatched"]),
        "ambiguous": len(crosswalk["ambiguous"]),
        "distance_flags": len(crosswalk["distance_flags"]),
    }
    log("== crosswalk: %d matched / %d unmatched / %d ambiguous"
        % (len(crosswalk["matched"]), len(crosswalk["unmatched"]), len(crosswalk["ambiguous"])))
    if crosswalk["unmatched"]:
        report["unknowns"].append(
            "%d στάσεις Καλαμαριάς χωρίς γνωστό εσωτερικό ΟΑΣΘ id - γι' αυτές ΔΕΝ υπάρχει live."
            % len(crosswalk["unmatched"]))

    # ---------- 10. Διασταυρώσεις / ασυνέπειες ----------
    code_check = []
    by_code = {}
    for st in stops.values():
        by_code.setdefault(st["stop_code"], []).append(st)
    for code in OCR_CHECK_CODES:
        found = by_code.get(code, [])
        code_check.append({
            "code": code,
            "present": bool(found),
            "names": sorted({s["stop_name"] for s in found}),
            "in_kalamaria": any(s["in_kalamaria"] for s in found),
            "coords": [{"lat": s["lat"], "lon": s["lon"]} for s in found],
        })
    report["ocr_code_check"] = code_check

    dup_names = {}
    for st in kal_stops.values():
        dup_names.setdefault(st["stop_name"], []).append(st["stop_code"])
    report["duplicate_stop_names_in_kalamaria"] = {
        n: sorted(c) for n, c in dup_names.items() if len(c) > 1
    }

    # Αντίστροφη επαλήθευση X3/M2 μέσω headsign/shape
    alias_probe = []
    for p in lines_out:
        hs = (p["headsign"] or "").upper()
        sh = str(p["shape_id"] or "").upper()
        if sh.startswith("X3") or sh.startswith("M2"):
            alias_probe.append({"line": p["line"], "route_id": p["route_id"],
                                "shape_id": p["shape_id"], "headsign": p["headsign"],
                                "toward": p["toward"]})
    report["x3_m2_alias_probe"] = alias_probe

    # ---------- 11. Εγγραφή εξόδων ----------
    used_stop_ids = {s["stop_id"] for p in lines_out for s in p["stops"]}
    out_stops = [stops[sid] for sid in sorted(used_stop_ids) if sid in stops]

    def write(name, obj):
        path = os.path.join(DATA, name)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
        log("  έγραψε %s (%d bytes)" % (name, os.path.getsize(path)))

    write("oseth_stops.json", {
        "meta": {"source": oseth["url"], "period": [oseth["period_start"], oseth["period_end"]],
                 "generated_at_utc": report["generated_at_utc"], "boundary": boundary_method},
        "total": len(out_stops), "stops": out_stops})
    write("oseth_lines.json", {
        "meta": {"source": oseth["url"], "period": [oseth["period_start"], oseth["period_end"]],
                 "generated_at_utc": report["generated_at_utc"]},
        "total_patterns": len(lines_out), "patterns": lines_out})
    write("oseth_timetable_local.json", {
        "meta": {"source": oseth["url"], "generated_at_utc": report["generated_at_utc"],
                 "note": "Ώρες αναχώρησης ανά υπηρεσία. Ώρες >24:00 αφορούν επόμενη ημέρα."},
        "calendar": services, "calendar_dates": exceptions,
        "frequencies": frequencies, "entries": tt_list})
    write("stop_id_crosswalk.json", crosswalk)
    write("gtfs_report.json", report)

    # Ανθρώπινη αναφορά
    md = []
    md.append("# GTFS Producer - Αναφορά\n")
    md.append("Ημερομηνία (Αθήνα): **%s**\n" % today.isoformat())
    md.append("Πηγή ΟΣΕΘ: `%s`\n" % oseth["url"])
    md.append("Περίοδος ισχύος: **%s - %s** (μέθοδος: %s)\n"
              % (oseth["period_start"], oseth["period_end"], oseth["method"]))
    md.append("\n## Σύνολα\n")
    for k, v in report["totals"].items():
        md.append("- %s: **%s**\n" % (k, v))
    md.append("\n## Όρια Δήμου\n- μέθοδος: %s\n- στάσεις εντός: **%d**\n"
              % (boundary_method, len(kal_stops)))
    md.append("\n## Δίκτυο Καλαμαριάς\n- γραμμές: **%d**\n- μοτίβα: **%d**\n- %s\n"
              % (report["kalamaria_network"]["routes_serving_kalamaria"],
                 report["kalamaria_network"]["patterns"],
                 ", ".join(report["kalamaria_network"]["lines"])))
    md.append("\n## Γραμμές-στόχοι (Απόφ. 47/2026)\n")
    md.append("| Ζητούμενο | Βρέθηκε | route_id | Εξυπηρετεί Καλαμαριά | Μοτίβα | Στάσεις/μοτίβο |\n")
    md.append("|---|---|---|---|---|---|\n")
    for e in focus:
        md.append("| %s | %s | %s | %s | %s | %s |\n" % (
            e["requested"], "ναι" if e["found_in_feed"] else "ΟΧΙ",
            e.get("route_id", "-"),
            ("ναι" if e.get("serves_kalamaria") else "όχι") if e["found_in_feed"] else "-",
            e.get("patterns", "-"), e.get("stops_per_pattern", "-")))
    md.append("\n## Ωράρια τοπικών\n")
    md.append("- συνδυασμοί στάσης/γραμμής/κατεύθυνσης: **%d**\n" % report["timetable_local"]["entries"])
    md.append("- συνολικές αναχωρήσεις: **%d**\n" % report["timetable_local"]["departures_total"])
    md.append("\n## Crosswalk (αναφορά μόνο)\n")
    for k, v in crosswalk["stats"].items():
        md.append("- %s: **%s**\n" % (k, v))
    if crosswalk.get("distance_flags"):
        md.append("\n### Αποκλίσεις συντεταγμένων >150μ\n")
        for d in crosswalk["distance_flags"][:40]:
            md.append("- `%s` %s <-> %s : %d μ\n" % (d["stop_code"], d["oseth_name"], d["oasth_name"], d["distance_m"]))
    md.append("\n## Έλεγχος κωδικών OCR\n")
    md.append("| Κωδικός | Υπάρχει | Ονόματα | Εντός Δήμου |\n|---|---|---|---|\n")
    for c in code_check:
        md.append("| %s | %s | %s | %s |\n" % (c["code"], "ναι" if c["present"] else "ΟΧΙ",
                                               ", ".join(c["names"]) or "-",
                                               "ναι" if c["in_kalamaria"] else "όχι"))
    if report["duplicate_stop_names_in_kalamaria"]:
        md.append("\n## Διπλά ονόματα στάσεων εντός Δήμου\n")
        for n, codes in sorted(report["duplicate_stop_names_in_kalamaria"].items()):
            md.append("- **%s**: %s\n" % (n, ", ".join(codes)))
    if alias_probe:
        md.append("\n## Ένδειξη X3/M2 μέσω shape\n")
        for a in alias_probe:
            md.append("- %s (%s) shape=%s toward=%s\n" % (a["line"], a["route_id"], a["shape_id"], a["toward"]))
    if report["warnings"]:
        md.append("\n## Προειδοποιήσεις\n")
        for w in report["warnings"]:
            md.append("- %s\n" % w)
    if report["unknowns"]:
        md.append("\n## Άγνωστα / εκκρεμότητες\n")
        for u in report["unknowns"]:
            md.append("- %s\n" % u)
    md.append("\n## Ασφάλεια\n- Γράφει μόνο στο `data/`. Δεν αγγίζει worker/app/live. Χωρίς secrets.\n")

    with open(os.path.join(DATA, "GTFS_REPORT.md"), "w", encoding="utf-8") as f:
        f.write("".join(md))
    log("== ΤΕΛΟΣ. Δες data/GTFS_REPORT.md")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("ΑΠΟΤΥΧΙΑ: %s" % exc, file=sys.stderr, flush=True)
        raise
