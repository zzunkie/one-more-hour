"""Build an offline building index. Source: OA-16094 Seoul restaurant permits.

Input requires pyproj and the CP949 sheet export. Only the public road name,
building number and a coordinate survive. Drop inconsistent co-located points.
"""

import csv
import json
import re
import statistics
import sys
from collections import defaultdict
from pathlib import Path

from pyproj import Transformer

ROOT = Path(__file__).resolve().parent
convert = Transformer.from_crs(5174, 4326, always_xy=True)
road = re.compile(
    r"^서울특별시\s+(\S+구)\s+([^ ,()]+(?:로|길))\s+(\d+(?:-\d+)?)(?=[ ,(]|$)"
)


def build(source):
    points = defaultdict(list)
    with open(source, encoding="cp949", errors="replace", newline="") as f:
        for row in csv.DictReader(f):
            if row["영업상태명"] != "영업/정상":
                continue
            m = road.match(row["도로명주소"].strip())
            if not m or "\ufffd" in m[0]:
                continue
            try:
                x, y = convert.transform(
                    float(row["좌표정보(X)"]), float(row["좌표정보(Y)"])
                )
            except (TypeError, ValueError):
                continue
            if 37.41 <= y <= 37.72 and 126.75 <= x <= 127.20:
                points[m.groups()].append((y, x))
    output = defaultdict(dict)
    for (gu, street, number), xy in sorted(points.items()):
        ys, xs = zip(*xy)
        if max(ys) - min(ys) > 0.0006 or max(xs) - min(xs) > 0.0007:
            continue
        # Offset the Seoul coordinates for a compact portable data file.
        output[f"{gu} {street}"][number] = [
            round((statistics.median(ys) - 37) * 100000),
            round((statistics.median(xs) - 127) * 100000),
        ]
    return output


if __name__ == "__main__":
    data = build(sys.argv[1])
    print(
        "districts",
        len({k.split()[0] for k in data}),
        "streets",
        len(data),
        "buildings",
        sum(map(len, data.values())),
    )
    Path(sys.argv[2]).write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n"
    )
