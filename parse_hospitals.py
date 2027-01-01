import pandas as pd
import requests
import json
from datetime import datetime, timedelta
import io
import calendar
import sys
from zoneinfo import ZoneInfo

ATHENS = ZoneInfo("Europe/Athens")

def athens_now():
    # GitHub runners are in UTC; the duty roster follows Greek time (shift changes at 08:00 Athens)
    return datetime.now(ATHENS).replace(tzinfo=None)

# Οι μήνες όπως τους γράφει το 3ype.gr (π.χ. Nov, Dec)
MONTHS_MAP = {1: "Jan", 2: "Feb", 3: "Mar", 4: "Apr", 5: "May", 6: "Jun", 7: "Jul", 8: "Aug", 9: "Sep", 10: "Oct", 11: "Nov", 12: "Dec"}

HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
}

SPECIALTIES_MAP = {
    "Παθ": "Παθολογικό", "Καρδ": "Καρδιολογικό", "Αιμοδ": "Αιμοδοσία",
    "Νευρολ": "Νευρολογικό", "Χειρ": "Χειρουργικό", "Ορθοπ": "Ορθοπεδικό",
    "Πλαστ χειρ": "Πλαστική Χειρουργική", "Πλαστ.χειρ": "Πλαστική Χειρουργική",
    "ΩΡΛ": "ΩΡΛ", "Γναθοχ": "Γναθοχειρουργικό", "Νευροχ": "Νευροχειρουργικό",
    "Θωρ/χη": "Θωρακοχειρουργικό", "Θωρ/κή": "Θωρακοχειρουργικό",
    "Καρδοχ": "Καρδιοχειρουργικό", "Οφθ": "Οφθαλμολογικό", "Αγγειοχ": "Αγγειοχειρουργικό",
    "Πνευμον": "Πνευμονολογικό", "Παιδοψυχ": "Παιδοψυχιατρικό", "Ψυχ": "Ψυχιατρικό",
    "Ουρ": "Ουρολογικό", "Οδον": "Οδοντιατρικό", "Γυν": "Γυναικολογικό",
    "Παιδ": "Παιδιατρικό", "Νεογν": "Νεογνολογικό", "Μ/Γ": "Μαιευτικό/Γυναικολογικό",
    "Παιδοχ": "Παιδοχειρουργικό", "Παιδοορθ": "Παιδοορθοπεδικό"
}

HOSPITAL_INFO = {
    "ΑΧΕΠΑ": {"address": "Στ. Κυριακίδη 1, 54636", "phone": "2313 303110"},
    "ΙΠΠΟΚΡΑΤΕΙΟ": {"address": "Κωνσταντινουπόλεως 49, 54642", "phone": "2313 312000"},
    "ΠΑΠΑΓΕΩΡΓΙΟΥ": {"address": "Περιφερειακή Οδός, Ν. Ευκαρπία", "phone": "2313 323000"},
    "ΓΕΩΡΓΙΟΣ ΠΑΠΑΝΙΚΟΛΑΟΥ": {"address": "Εξοχή, 57010", "phone": "2313 307000"},
    "ΓΕΩΡΓΙΟΣ ΓΕΝΝΗΜΑΤΑΣ": {"address": "Εθν. Αντιστάσεως 41, 55134", "phone": "2310 308000"},
    "ΑΓΙΟΣ ΔΗΜΗΤΡΙΟΣ": {"address": "Εγνατία 144, 54622", "phone": "2310 985000"},
    "ΑΓΙΟΣ ΠΑΥΛΟΣ": {"address": "Εθν. Αντιστάσεως 161, 55134", "phone": "2310 494000"},
    "ΨΝΘ": {"address": "Σταυρούπολη, 56429", "phone": "2313 324000"}
}

def find_excel_url():
    now = athens_now()
    
    # Δοκιμάζουμε τον τρέχοντα και τον επόμενο μήνα (για σιγουριά)
    for offset in range(0, 3):
        target_month = now.month + offset
        target_year = now.year
        if target_month > 12:
            target_month -= 12
            target_year += 1
            
        month_str = MONTHS_MAP[target_month]
        year_short = str(target_year)[-2:]
        
        # Ο φάκελος uploads είναι συνήθως ο προηγούμενος μήνας από τον μήνα του αρχείου·
        # δοκιμάζουμε και τον ίδιο μήνα (ορισμένες αναρτήσεις καθυστερούν).
        upload_month = target_month - 1 if target_month > 1 else 12
        upload_year = target_year if target_month > 1 else target_year - 1
        folders = [(upload_year, upload_month), (target_year, target_month)]

        # Δοκιμάζουμε εκδόσεις v1 έως v5
        for (uy, um) in folders:
            for v in range(1, 6):
                url = f"https://www.3ype.gr/wp-content/uploads/{uy}/{um:02d}/ef_{month_str}{year_short}_v{v}.xlsx"
                try:
                    # Στέλνουμε ένα μικρό HEAD request για να δούμε αν το αρχείο υπάρχει
                    res = requests.head(url, headers=HEADERS, timeout=5)
                    if res.status_code == 200:
                        print(f"Βρέθηκε το αρχείο: {url}")
                        return url
                except:
                    pass
                
    raise Exception("Δεν βρέθηκε κανένα αρχείο Excel με τους γνωστούς συνδυασμούς.")

def fetch_and_parse():
    excel_url = find_excel_url()
    
    response = requests.get(excel_url, headers=HEADERS, timeout=60)
    response.raise_for_status()
    df = pd.read_excel(io.BytesIO(response.content), header=None)
    date_row = df.iloc[2]
    now = athens_now()
    target_date = now - timedelta(days=1) if now.hour < 8 else now
    target_date_str = target_date.strftime('%Y-%m-%d')
    
    date_col_index = -1
    for index, val in date_row.items():
        if pd.notna(val) and isinstance(val, datetime):
            if val.strftime('%Y-%m-%d') == target_date_str:
                date_col_index = index
                break
                
    if date_col_index == -1: 
        print("Δεν βρέθηκε ημερομηνία στο αρχείο.")
        return None
    
    hospitals_data = {}
    current_hospital = None
    for index in range(3, len(df)):
        row = df.iloc[index]
        hospital_name, clinic = row[0], row[1]
        if pd.notna(hospital_name) and str(hospital_name).strip() != "":
            current_hospital = str(hospital_name).strip()
            hospitals_data[current_hospital] = set()
        if pd.notna(clinic) and current_hospital:
            if pd.notna(row[date_col_index]) and str(row[date_col_index]).strip() != "":
                full_name = SPECIALTIES_MAP.get(str(clinic).strip(), str(clinic).strip())
                hospitals_data[current_hospital].add(full_name)
                
    result = []
    for hosp_name, specs in hospitals_data.items():
        if len(specs) > 0:
            info = HOSPITAL_INFO.get(hosp_name, {"address": "Δ/νση μη διαθέσιμη", "phone": None})
            result.append({"name": hosp_name, "address": info["address"], "phone": info["phone"], "specialties": sorted(specs)})
    # Ρητή ημερομηνία/πηγή ώστε η εφαρμογή να μην παρουσιάζει παλαιό πρόγραμμα ως τρέχον.
    return {
        "hospitals": result,
        "meta": {
            "date": target_date_str,
            "source_url": excel_url,
            "fetched_at": datetime.now(ATHENS).isoformat(timespec="seconds"),
        },
    }

if __name__ == "__main__":
    try:
        data = fetch_and_parse()
    except Exception as exc:
        print(f"Σφάλμα: {exc}")
        sys.exit(1)          # fail the workflow, keep the last good hospitals.json
    if not data or not data.get("hospitals"):
        print("Κενό αποτέλεσμα: το hospitals.json ΔΕΝ αντικαταστάθηκε.")
        sys.exit(1)
    with open("hospitals.json", "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    print(f"Αποθηκεύτηκαν {len(data['hospitals'])} νοσοκομεία στο hospitals.json (εφημερία {data['meta']['date']})")
