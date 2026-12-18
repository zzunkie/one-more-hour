"""Recalculate the 2025 overnight averages using Seoul OA-15572 and OA-15577."""

import csv
import io
import json
import zipfile
from collections import defaultdict
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
CODES = {"11110615": "jongno", "11200690": "seongsu"}
KINDS = {
    "한식음식점": "한식",
    "일식음식점": "일식",
    "중식음식점": "중식",
    "양식음식점": "양식",
}


def read(dataset, seq):
    cache = ROOT / ".qa" / f"{dataset}.zip"
    cache.parent.mkdir(exist_ok=True)
    if not cache.exists():
        request = Request(
            "https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?&useCache=false",
            data=f"infId=OA-{dataset}&seq={seq}&infSeq=3&seqNo=".encode(),
        )
        with urlopen(request, timeout=60) as response:
            cache.write_bytes(response.read())
    with zipfile.ZipFile(cache) as z:
        with z.open(z.namelist()[0]) as f:
            yield from csv.DictReader(
                io.TextIOWrapper(f, encoding="cp949", errors="replace")
            )


def aggregate():
    with (ROOT.parent / "analysis/trdar_area.csv").open() as f:
        areas = {
            r["TRDAR_CD"]: CODES[r["ADSTRD_CD"]]
            for r in csv.DictReader(f)
            if r["ADSTRD_CD"] in CODES
        }
    totals = defaultdict(lambda: defaultdict(lambda: [0, 0, 0]))
    for r in read(15577, 20):
        area = areas.get(r["trdar_cd"])
        kind = KINDS.get(r["svc_induty_cd_nm"])
        if area and kind:
            totals[area, kind][r["stdr_yyqu_cd"]][0] += int(r["stor_co"])
    for r in read(15572, 51):
        area = areas.get(r["상권_코드"])
        kind = KINDS.get(r["서비스_업종_코드_명"])
        if area and kind:
            record = totals[area, kind][r["기준_년분기_코드"]]
            record[1] += int(r["시간대_건수~24_매출_건수"])
            record[2] += int(r["시간대_21~24_매출_금액"])
    output = {a: {} for a in CODES.values()}
    for (area, kind), quarters in sorted(totals.items()):
        if set(quarters) != {"20251", "20252", "20253", "20254"}:
            raise ValueError(quarters)
        stores, orders, sales = map(sum, zip(*quarters.values()))
        output[area][kind] = dict(
            stores=stores / 4,
            orders=orders,
            sales=sales,
            usual=round(orders / stores / 91 / 3, 2),
            ticket=round(sales / orders),
        )
    return output


if __name__ == "__main__":
    data = aggregate()
    (ROOT / "sales.json").write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    )
