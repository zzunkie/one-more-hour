"""Generate public discovery data only. Inputs: Seoul OA-21285 seq24, OA-15486 CSV."""

import csv
import html
import io
import json
import sys
import zipfile
from pathlib import Path

import shapefile
from shapely.geometry import shape, Point
from shapely.strtree import STRtree

ROOT = Path(__file__).parent
areas = json.loads((ROOT / "places.json").read_text())
with zipfile.ZipFile(sys.argv[1]) as archive:
    r = shapefile.Reader(
        **{
            Path(name).suffix[1:]: io.BytesIO(archive.read(name))
            for name in archive.namelist()
            if name.endswith((".dbf", ".shp", ".shx"))
        }
    )
    geom = {
        rec.record["AREA_CD"]: shape(rec.shape.__geo_interface__).buffer(0)
        for rec in r.iterShapeRecords()
    }
assert set(areas) == set(geom)
centers = {}
for code, p in geom.items():
    c = p.centroid if p.covers(p.centroid) else p.representative_point()
    centers[code] = [round(c.y, 6), round(c.x, 6)]
assert all(37 < y < 38 and 126 < x < 128 for y, x in centers.values())
geoms = list(geom.values())
tree = STRtree(geoms)
codes = list(geom)
events = []
seen = set()
with open(sys.argv[2], encoding="cp949", errors="replace", newline="") as f:
    for row in csv.DictReader(f):
        a, b = row["시작일"][:10], row["종료일"][:10]
        if not a <= sys.argv[3] <= b:
            continue
        try:
            pt = Point(float(row["경도(X좌표)"]), float(row["위도(Y좌표)"]))
        except ValueError:
            continue
        within = tree.query(pt, predicate="intersects")
        if len(within) == 0:
            continue
        code = codes[min(within, key=lambda i: geoms[i].area)]
        name = html.unescape(row["공연/행사명"]).strip()
        place = html.unescape(row["장소"]).strip()
        if not name or not place or (name, place) in seen:
            continue
        seen.add((name, place))
        events.append(dict(name=name, place=place, area=code, period=a + " ~ " + b))
for key, data in [("centers", centers), ("events", events)]:
    (ROOT / "static" / (key + ".json")).write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    )
print(len(centers), len(events), len(set(i["area"] for i in events)))
