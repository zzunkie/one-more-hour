"""Usage: python pilot_scope.py INPUT_DIRECTORY [YYYY-MM-DD].
Read public source files only. Print aggregate results, never person-level data.
Dependencies: pyshp, pyproj, shapely >= 2. See review/pilot-scope-2026-12-18.md.
"""

import csv
import html
import io
import json
import re
import sys
import zipfile
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path
from statistics import mean

import shapefile
from pyproj import Transformer
from shapely.geometry import Point, shape
from shapely.strtree import STRtree

root = Path(__file__).resolve().parents[1]
src = Path(sys.argv[1])
ref = date.fromisoformat(sys.argv[2] if len(sys.argv) > 2 else "2026-12-18")


def load(name):
    with zipfile.ZipFile(src / name) as z:
        r = shapefile.Reader(
            **{
                p[-3:]: io.BytesIO(z.read(p))
                for p in z.namelist()
                if p.endswith((".shp", ".dbf", ".shx"))
            }
        )
        for rec in r.iterShapeRecords():
            yield rec.record.as_dict(), shape(rec.shape.__geo_interface__).buffer(0)


zones = {r["AREA_CD"]: p for r, p in load("zones.zip")}
shops = list(load("trdar.zip"))
assert len({r["TRDAR_CD"] for r, _ in shops}) == len(shops)
assert set(zones) == set(json.loads((root / "mvp/places.json").read_text()))
alleys = [p for r, p in shops if r["TRDAR_SE_1"] == "골목상권"]
print(len(shops), Counter(r["TRDAR_SE_1"] for r, p in shops))
print("districts", len({r["SIGNGU_CD"] for r, p in shops}))
zoneIndex = STRtree(list(zones.values()))
nearIndex = STRtree(alleys)
codes = list(zones)
project = Transformer.from_crs(4326, 5181, always_xy=True)
with open(src / "events.csv", encoding="cp949", errors="replace", newline="") as f:
    rows = list(csv.DictReader(f))


def field(r):
    return tuple(html.unescape(r[k]).strip() for k in ("공연/행사명", "장소"))


def dates(r):
    return r["시작일"][:10], r["종료일"][:10]


def geo(r):
    try:
        x, y = float(r["경도(X좌표)"]), float(r["위도(Y좌표)"])
    except ValueError:
        return None, None
    if not (126.7 <= x <= 127.25 and 37.35 <= y <= 37.75):
        return None, None
    hits = zoneIndex.query(Point(x, y), predicate="intersects")
    code = codes[min(hits, key=lambda i: zones[codes[i]].area)] if len(hits) else None
    return code, Point(*project.transform(x, y))


print(
    "culture events",
    len(rows),
    "unique links",
    len({r["문화포털상세URL"] for r in rows if r["문화포털상세URL"]}),
)
print(
    "start_date_range", min(dates(r)[0] for r in rows), max(dates(r)[0] for r in rows)
)
# Only explicit clock ranges, with the end in the evening. Do not infer
# show duration from a single start time. A row can contain several sessions.
times = re.compile(
    r"(?<!\d)([01]?\d|2[0-3]):([0-5]\d)\s*[~～–-]\s*(2[0-4]):([0-5]\d)(?!\d)"
)


def late(r):
    return any(
        int(c) * 60 + int(d) <= 1440 and int(a) * 60 + int(b) < int(c) * 60 + int(d)
        for a, b, c, d in times.findall(r["행사시간"])
    )


for tag, subset in [
    ("day", [r for r in rows if dates(r)[0] <= ref.isoformat() <= dates(r)[1]]),
    (
        "trailing year",
        [
            r
            for r in rows
            if (ref - timedelta(days=364)).isoformat() <= dates(r)[0] <= ref.isoformat()
        ],
    ),
    (
        "YTD",
        [r for r in rows if str(ref.year) + "-01-01" <= dates(r)[0] <= ref.isoformat()],
    ),
]:
    result = []
    for r in subset:
        code, point = geo(r)
        if not point:
            continue
        neighbors = nearIndex.query(point, predicate="dwithin", distance=500)
        result.append((code, neighbors, r))
    print(
        tag,
        len(subset),
        "valid_xy",
        len(result),
        "all_near_alley",
        sum(bool(len(ix)) for _, ix, _ in result),
    )
    matched = [(k, ix, r) for k, ix, r in result if k and all(field(r))]
    if tag == "day":
        chosen = {
            (x["name"], x["place"], x["area"])
            for x in json.loads((root / "mvp/static/events.json").read_text())
        }
        linked = {(*field(r), k) for k, ix, r in matched}
        print(
            "matches app",
            linked == chosen,
            "app",
            len(chosen),
            "shared",
            len(linked & chosen),
        )
        print("classifications", Counter(r["분류"] for k, ix, r in matched))
    print(
        "in_poi",
        len(matched),
        "POIs",
        len({k for k, ix, r in matched}),
        "in_poi_near_alley",
        sum(bool(len(ix)) for k, ix, r in matched),
        "distinct_alleys",
        len({i for k, ix, r in matched for i in ix}),
        "unique_venues_near",
        len({field(r)[1] for k, ix, r in matched if len(ix)}),
    )

    sample = [(k, ix, r) for k, ix, r in matched if len(ix) and late(r)]
    print(
        "clock sample",
        len(sample),
        "zones",
        len({k for k, _, _ in sample}),
        "alleys",
        len({i for _, ix, _ in sample for i in ix}),
        "categories",
        Counter(r["분류"] for k, ix, r in sample).most_common(5),
    )
    if tag == "trailing year":
        dest = src / "candidate-counts.csv"
        names = json.loads((root / "mvp/places.json").read_text())
        with dest.open("w", encoding="utf-8-sig", newline="") as out:
            w = csv.writer(out)
            w.writerow(
                [
                    "장소코드",
                    "서울시 주요 장소",
                    "20시 이후 종료 일정이 있는 행사 등록 건수",
                    "500m 내 골목상권 수(장소 안에서 중복 제거)",
                ]
            )
            for k in sorted({c for c, _, _ in sample}):
                a = [ix for c, ix, _ in sample if c == k]
                w.writerow([k, names[k], len(a), len({i for ix in a for i in ix})])
    if tag == "day":
        print([(r["공연/행사명"][:34], r["행사시간"][:55]) for k, ix, r in sample][:7])
groups = defaultdict(list)
with zipfile.ZipFile(src / "foreign.zip") as z:
    for f in z.namelist():
        if not f.endswith(".csv"):
            continue
        with z.open(f) as stream:
            fields = next(csv.reader([stream.readline().decode("cp949")]))
            first = stream.readline().decode("cp949")
            delim = ";" if '";"' in first else ","
            from itertools import chain

            for data in csv.reader(
                chain([first], io.TextIOWrapper(stream, encoding="cp949")),
                delimiter=delim,
            ):
                if (
                    len(data) < 4
                    or data[1].strip() != "22"
                    or data[2].strip() not in ("11110615", "11200690")
                ):
                    continue
                if date.fromisoformat(data[0]).weekday() not in [4, 5]:
                    continue
                groups[data[2].strip()].append(dict(zip(fields, data)))
for dong, items in groups.items():
    complete = {
        k: round(mean(float(r[k]) for r in items))
        for k in fields[4:]
        if k != "기타" and all(r[k].strip() not in ("*", "") for r in items)
    }
    print(
        dong,
        len(items),
        "avg",
        round(mean(float(r["생활인구합계"]) for r in items)),
        "top among complete",
        Counter(complete).most_common(4),
    )
