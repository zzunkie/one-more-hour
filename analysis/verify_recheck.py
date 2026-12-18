"""Recompute the published figures with the standard library, without a fitted model."""

import csv
import gzip
import json
from datetime import date, timedelta
from pathlib import Path
from statistics import median

HERE = Path(__file__).resolve().parent


def verify():
    s = json.loads((HERE / "recheck_summary.json").read_text())
    with gzip.open(HERE / "recheck_all.csv.gz", "rt") as f:
        rows = list(csv.DictReader(f))
    keys = {(r["dong"], date.fromisoformat(r["date"])): r for r in rows}
    with (HERE / "recheck_cohort.csv").open() as f:
        districts = {r["dong"] for r in csv.DictReader(f)}
    assert len(rows) == len(keys) == s["test_rows"] == 365 * len(districts)
    assert all(
        (d, date(2025, 11, 1) + timedelta(days=i)) in keys
        for d in districts
        for i in range(365)
    )
    # Past weeks are independently checked wherever all four are in the held-out year.
    for (d, t), r in keys.items():
        if t >= date(2025, 11, 29):
            base = (
                sum(float(keys[(d, t - timedelta(weeks=k))]["y"]) for k in range(1, 5))
                / 4
            )
            assert abs(base - float(r["lag4"])) < 0.02
    for area, code in [("all", None), ("jongno", "11110615"), ("seongsu", "11200690")]:
        for col in ["lag4", "p1630", "p1930", "prior_day", "no_events"]:
            err = []
            busy = set()
            sent = set()
            for key, r in keys.items():
                if code and key[0] != code:
                    continue
                y, p, b = (float(r[k]) for k in ("y", col, "lag4"))
                err.append(100 * abs(y - p) / max(abs(y), 500))
                if b > 0 and y / b >= 1.2:
                    busy.add(key)
                if b > 0 and p / b >= 1.15:
                    sent.add(key)
            ref = s[area][col]
            assert abs(median(err) - ref["median_pct"]) < 1e-5
            assert (len(busy), len(sent), len(sent & busy)) == (
                ref["busy"],
                ref["alerts"],
                ref["hits"],
            )
            if col == "p1930":
                print(
                    area,
                    len(err),
                    round(median(err), 5),
                    len(busy),
                    len(sent),
                    len(sent & busy),
                )


if __name__ == "__main__":
    verify()
