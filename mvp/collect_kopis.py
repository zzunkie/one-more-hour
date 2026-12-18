"""Collect KOPIS performances near the pilot neighborhoods into static/kopis.json.

Usage: .venv/bin/python collect_kopis.py 2026-05-16 2026-12-18:2026-12-25
Each argument is a date or an inclusive start:end range. The key is read from
.private/kopis_key and never printed. API responses are cached in
.private/kopis_cache.json so reruns only fetch what is new.
"""

import json
import math
import os
import re
import stat
import sys
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

ROOT = Path(__file__).parent
PRIVATE = ROOT / ".private"
CACHE = PRIVATE / "kopis_cache.json"
OUT = ROOT / "static" / "kopis.json"
BASE = "http://www.kopis.or.kr/openApi/restful"
KST = ZoneInfo("Asia/Seoul")
SOURCE = "(재)예술경영지원센터 공연예술통합전산망(www.kopis.or.kr)"
# 예상 손님 자료가 있는 동네(static/area/estimate.json, build_night.py가 만듦)
AREAS = json.loads((ROOT / "static" / "area" / "estimate.json").read_text())
RADIUS = 1000
# Public holidays: KOPIS lists their times under "HOL(...)" instead of the weekday.
HOLIDAYS = {"2026-05-05", "2026-05-24", "2026-05-25", "2026-06-03", "2026-06-06", "2026-08-15",
            "2026-08-17", "2026-09-24", "2026-09-25", "2026-09-26", "2026-10-03", "2026-10-05",
            "2026-10-09", "2026-12-25", "2027-01-01"}
DAYS = "월화수목금토일"
# The KOPIS firewall rejects the default Python-urllib user agent.
AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"


def credential():
    path = PRIVATE / "kopis_key"
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as stream:
        mode = os.fstat(stream.fileno()).st_mode
        if not stat.S_ISREG(mode):
            sys.exit("kopis_key is not a file")
        if stat.S_IMODE(mode) != 0o600:
            os.fchmod(stream.fileno(), 0o600)
        key = stream.read(200).decode("ascii").strip()
    if not re.fullmatch(r"[A-Za-z0-9]{10,100}", key):
        sys.exit("kopis_key is malformed")
    return key


KEY = credential()


def fetch(path, **params):
    url = f"{BASE}/{path}?" + urlencode({"service": KEY, **params})
    for attempt in range(4):
        try:
            with urlopen(Request(url, headers={"User-Agent": AGENT}), timeout=20) as res:
                root = ET.fromstring(res.read())
            return root
        except Exception as error:  # the message may contain the url; never print it
            if attempt == 3:
                raise RuntimeError(f"{path} failed: {type(error).__name__}") from None
            time.sleep(1.5 * (attempt + 1))


def text(node, tag):
    value = node.findtext(tag)
    return value.strip() if value else ""


def load_cache():
    try:
        return json.loads(CACHE.read_text())
    except (OSError, ValueError):
        return {"shows": {}, "venues": {}}


def save_cache(cache):
    tmp = CACHE.with_suffix(".tmp")
    tmp.write_text(json.dumps(cache, ensure_ascii=False))
    tmp.replace(CACHE)


def listing(start, end):
    """All Seoul performances whose run overlaps [start, end] (max 31 days per call)."""
    ids, page = {}, 1
    while True:
        root = fetch(
            "pblprfr",
            stdate=start.strftime("%Y%m%d"),
            eddate=end.strftime("%Y%m%d"),
            cpage=page,
            rows=100,
            signgucode=11,
        )
        rows = root.findall("db")
        for db in rows:
            ids[text(db, "mt20id")] = text(db, "prfnm")
        if len(rows) < 100:
            return ids
        page += 1


def show_detail(show_id):
    db = fetch(f"pblprfr/{show_id}").find("db")
    if db is None:
        return None
    return {
        k: text(db, k)
        for k in (
            "mt20id prfnm mt10id mt13id fcltynm prfpdfrom prfpdto prfruntime "
            "genrenm dtguidance prfstate openrun"
        ).split()
    }


def venue_detail(venue_id):
    db = fetch(f"prfplc/{venue_id}").find("db")
    if db is None:
        return None
    halls = {}
    for hall in db.iter("mt13"):
        seats = re.sub(r"[^0-9]", "", text(hall, "seatscale"))
        halls[text(hall, "mt13id")] = {
            "name": text(hall, "prfplcnm"),
            "seats": int(seats) if seats else None,
        }
    seats = re.sub(r"[^0-9]", "", text(db, "seatscale"))
    return {
        "name": text(db, "fcltynm"),
        "lat": float(text(db, "la") or "nan"),
        "lon": float(text(db, "lo") or "nan"),
        "seats": int(seats) if seats else None,
        "address": text(db, "adres"),
        "halls": halls,
    }


def distance(a, b):
    lat1, lon1, lat2, lon2 = map(math.radians, (*a, *b))
    h = (
        math.sin((lat2 - lat1) / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    )
    return 2 * 6371000 * math.asin(math.sqrt(h))


def runtime_minutes(raw):
    hours = re.search(r"(\d+)\s*시간", raw)
    minutes = re.search(r"(\d+)\s*분", raw)
    if not hours and not minutes:
        return None
    return (int(hours.group(1)) * 60 if hours else 0) + (int(minutes.group(1)) if minutes else 0)


def day_set(spec):
    """'화요일 ~ 금요일', '토요일', '월요일 ~ 일요일' -> set of weekday indexes."""
    spec = spec.replace("요일", "").replace(" ", "")
    if spec in ("HOL", "공휴일"):
        return set()
    found = set()
    for part in spec.split(","):
        r = re.fullmatch(f"([{DAYS}])~([{DAYS}])", part)
        if r:
            a, b = DAYS.index(r.group(1)), DAYS.index(r.group(2))
            found |= {(a + i) % 7 for i in range(((b - a) % 7) + 1)}
        elif part and part[0] in DAYS and len(part) == 1:
            found.add(DAYS.index(part))
    return found


def start_times(guidance, day):
    """Times listed for this date's weekday in a dtguidance string like
    '화요일 ~ 금요일(20:00), 토요일(16:00,19:00), 일요일(15:00,18:00)'."""
    times, holiday = [], []
    for spec, slots in re.findall(r"([^()]+?)\(([^()]*)\)", guidance):
        spec = spec.strip(" ,")
        if spec == "HOL":
            holiday += re.findall(r"\d{1,2}:\d{2}", slots)
        elif day.weekday() in day_set(spec):
            times += re.findall(r"\d{1,2}:\d{2}", slots)
    if day.isoformat() in HOLIDAYS and holiday:
        times = holiday
    return sorted({t.zfill(5) for t in times})


def in_run(show, day):
    try:
        a = datetime.strptime(show["prfpdfrom"], "%Y.%m.%d").date()
        b = datetime.strptime(show["prfpdto"], "%Y.%m.%d").date()
    except ValueError:
        return True
    return a <= day <= b


def parse_dates(args):
    days = []
    for arg in args:
        a, _, b = arg.partition(":")
        start = date.fromisoformat(a)
        end = date.fromisoformat(b) if b else start
        days += [start + timedelta(i) for i in range((end - start).days + 1)]
    return sorted(set(days))


def windows(days):
    """Contiguous runs of days, split at 31 days, for the listing call."""
    runs, current = [], [days[0]]
    for d in days[1:]:
        if (d - current[-1]).days == 1 and (d - current[0]).days < 31:
            current.append(d)
        else:
            runs.append(current)
            current = [d]
    runs.append(current)
    return [(r[0], r[-1]) for r in runs]


def main():
    days = parse_dates(sys.argv[1:] or ["2026-05-16", "2026-12-18:2026-12-25"])
    names = json.loads((ROOT / "places.json").read_text())
    centers = json.loads((ROOT / "static" / "centers.json").read_text())
    areas = {code: tuple(centers[code]) for code in AREAS}
    cache = load_cache()

    ids = {}
    for start, end in windows(days):
        ids.update(listing(start, end))
    missing = [i for i in ids if i not in cache["shows"]]
    print(f"listed {len(ids)} Seoul shows, fetching {len(missing)} details", file=sys.stderr)
    with ThreadPoolExecutor(6) as pool:
        for i, detail in zip(missing, pool.map(show_detail, missing)):
            cache["shows"][i] = detail
    save_cache(cache)

    venues = {s["mt10id"] for i in ids if (s := cache["shows"].get(i)) and s["mt10id"]}
    missing = [v for v in venues if v not in cache["venues"]]
    print(f"{len(venues)} venues, fetching {len(missing)}", file=sys.stderr)
    with ThreadPoolExecutor(6) as pool:
        for v, detail in zip(missing, pool.map(venue_detail, missing)):
            cache["venues"][v] = detail
    save_cache(cache)

    shows = []
    for show_id in ids:
        show = cache["shows"].get(show_id)
        venue = show and cache["venues"].get(show["mt10id"])
        if not venue or math.isnan(venue["lat"]):
            continue
        point = (venue["lat"], venue["lon"])
        area, dist = min(((c, distance(point, p)) for c, p in areas.items()), key=lambda x: x[1])
        if dist > RADIUS:
            continue
        hall = venue["halls"].get(show["mt13id"], {})
        runtime = runtime_minutes(show["prfruntime"])
        for day in days:
            if not in_run(show, day):
                continue
            times = start_times(show["dtguidance"], day)
            if not times and show["dtguidance"] and re.search(r"\d{1,2}:\d{2}", show["dtguidance"]):
                continue  # schedule lists times, none on this weekday: no show that day
            base = {
                "id": show_id,
                "name": show["prfnm"],
                "genre": show["genrenm"],
                "venue": show["fcltynm"],
                "lat": round(venue["lat"], 6),
                "lon": round(venue["lon"], 6),
                "seats": hall.get("seats") or venue["seats"] or None,
                "date": day.isoformat(),
                "runtime": runtime,
                "area": area,
                "dist": round(dist),
            }
            if not times:
                shows.append({**base, "start": None, "end": None,
                              "note": f"시작 시각 없음: {show['dtguidance'] or '공연시간 안내 비어 있음'}"})
                continue
            for t in times:
                end = None
                if runtime:
                    h, m = map(int, t.split(":"))
                    finish = datetime(day.year, day.month, day.day, h, m) + timedelta(minutes=runtime)
                    end = finish.strftime("%H:%M") if finish.date() == day else finish.strftime("%H:%M+1")
                row = {**base, "start": t, "end": end}
                if not runtime:
                    row["note"] = f"공연 시간 없음: {show['prfruntime'] or '비어 있음'}"
                shows.append(row)

    shows.sort(key=lambda s: (s["date"], s["area"], s["start"] or "99", s["name"]))
    OUT.write_text(json.dumps({
        "meta": {
            "source": SOURCE,
            "collected": datetime.now(KST).strftime("%Y-%m-%dT%H:%M+09:00"),
            "dates": [d.isoformat() for d in days],
            "radius_m": RADIUS,
            "areas": {c: names[c] for c in AREAS},
        },
        "shows": shows,
    }, ensure_ascii=False, indent=1) + "\n")

    print(f"wrote {OUT.relative_to(ROOT)}: {len(shows)} show-times")
    for day in days:
        counts = {}
        for s in shows:
            if s["date"] == day.isoformat():
                counts[s["area"]] = counts.get(s["area"], 0) + 1
        line = ", ".join(f"{names[c]} {counts.get(c, 0)}" for c in AREAS)
        print(f"{day} ({DAYS[day.weekday()]}): {line}")


if __name__ == "__main__":
    main()
