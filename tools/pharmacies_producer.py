#!/usr/bin/env python3
"""Παράγει data/pharmacies.json από το open247.gr (επίσημο πρόγραμμα ΦΣΘ).

- Διαβάζει τη σελίδα περιοχής Καλαμαριάς: κατάλογος φαρμακείων + εφημερίες ανά ημέρα.
- Αν η πηγή δεν απαντά: ΔΕΝ αγγίζει το υπάρχον αρχείο (last-good), γράφει
  data/pharmacies_source_status.json και βγαίνει με exit 75.
- Γράφει ΜΟΝΟ μέσα στο data/.
"""
import json
import re
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "pharmacies.json"
STATUS = ROOT / "data" / "pharmacies_source_status.json"
URL = "https://open247.gr/efimeries/kalamaria/"
UA = {"User-Agent": "Mozilla/5.0 (compatible; KalamariaSimera/4.0; +https://giadokimes.github.io/Kalamaria-simera/)"}


def fetch(url: str, timeout: int = 25) -> str:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def athens_today() -> str:
    # Europe/Athens = UTC+2 (χειμώνας) / UTC+3 (καλοκαίρι). Απλό offset αρκεί για ημερομηνία.
    now = datetime.now(timezone.utc)
    month = now.month
    offset = 3 if 4 <= month <= 10 else 2
    return (now + timedelta(hours=offset)).strftime("%Y-%m-%d")


def parse_directory(html: str):
    # Ζεύγη: link ονόματος προς /farmakeio/... ακολουθούμενα από διεύθυνση & τηλέφωνο.
    items = []
    pat = re.compile(
        r'\[\*\*(?P<name>[^\]]+)\*\*\]\(https://open247\.gr/farmakeio/[^)]+\)\s*\n\s*(?P<addr>[^\n·]+?)\s*·\s*\[(?P<phone>[0-9 +]+)\]',
        re.M,
    )
    for m in pat.finditer(html):
        items.append({
            "name": m.group("name").strip(),
            "address": m.group("addr").strip(),
            "phone": re.sub(r"[^0-9+]", "", m.group("phone")),
        })
    return items


def parse_duty(html: str, today: str):
    # Αν η σημερινή ενότητα δηλώνει «Δεν υπάρχει ακόμη πρόγραμμα», published=False.
    dd = datetime.strptime(today, "%Y-%m-%d")
    greek_days = ["Δευτέρα", "Τρίτη", "Τετάρτη", "Πέμπτη", "Παρασκευή", "Σάββατο", "Κυριακή"]
    heading = f"{greek_days[dd.weekday()]} {dd.strftime('%d/%m/%Y')}"
    idx = html.find(heading)
    if idx < 0:
        return {"published": False, "entries": []}
    seg = html[idx: idx + 4000]
    if "Δεν υπάρχει ακόμη πρόγραμμα" in seg.split("##")[0]:
        return {"published": False, "entries": []}
    entries = []
    for m in re.finditer(r'\*\*(?P<name>[^*]+)\*\*[^\n]*\n(?P<rest>[^\n#]*)', seg):
        name = m.group("name").strip()
        rest = m.group("rest")
        hours = re.search(r"\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2}", rest)
        if name and len(name) > 3:
            entries.append({"name": name, "hours": hours.group(0) if hours else ""})
    return {"published": bool(entries), "entries": entries}


def main() -> int:
    existing = {}
    if OUT.exists():
        try:
            existing = json.loads(OUT.read_text(encoding="utf-8"))
        except Exception:
            existing = {}
    try:
        html = fetch(URL)
    except Exception as e:  # noqa: BLE001
        STATUS.write_text(json.dumps({
            "ok": False, "source": URL, "error": str(e),
            "checked_at_utc": datetime.now(timezone.utc).isoformat(),
            "kept_last_good": OUT.exists(),
        }, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"source unreachable: {e}; kept last-good", file=sys.stderr)
        return 75

    today = athens_today()
    directory = parse_directory(html)
    duty = parse_duty(html, today)
    base = existing or {}
    out = {
        "meta": {
            **(base.get("meta") or {}),
            "generated_at_utc": datetime.now(timezone.utc).isoformat(),
            "date_athens": today,
            "source": "open247.gr / Φαρμακευτικός Σύλλογος Θεσσαλονίκης (fsth.gr)",
            "duty_published_today": duty["published"],
        },
        "regular_hours": base.get("regular_hours") or {},
        "duty": {**(base.get("duty") or {}), today: duty},
        "nearby_areas": base.get("nearby_areas") or [],
        "directory": directory or (base.get("directory") or []),
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    STATUS.write_text(json.dumps({
        "ok": True, "source": URL, "checked_at_utc": datetime.now(timezone.utc).isoformat(),
        "directory_count": len(out["directory"]), "duty_published_today": duty["published"],
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"wrote {OUT} (directory={len(out['directory'])}, duty_today={duty['published']})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
