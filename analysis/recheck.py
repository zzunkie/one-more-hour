"""Rerun both stages on a train-only cohort, without changing the preliminary results."""

import json
from pathlib import Path

import forecast
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from threadpoolctl import threadpool_limits

HERE = Path(__file__).resolve().parent
TRAIN = "2024-11-01"
CUT = "2025-11-01"
END = "2026-11-01"
JONGNO = "11110615"
SEONGSU = "11200690"
BASE = [
    "lag4",
    "lag1",
    "wd",
    "hol",
    "eve",
    "after",
    "month",
    "dec",
    "res",
    "ev_here",
    "ev_short",
    "ev_near",
    "ratio_ly",
]


def score(frame, col):
    alert = (frame.lag4 > 0) & (frame[col] >= 1.15 * frame.lag4)
    busy = (frame.lag4 > 0) & (frame.y >= 1.2 * frame.lag4)
    error = (frame[col] - frame.y).abs() / frame.y.abs().clip(lower=500)
    return dict(
        nights=len(frame),
        median_pct=round(error.median() * 100, 6),
        busy=int(busy.sum()),
        alerts=int(alert.sum()),
        hits=int((busy & alert).sum()),
        busy_median_pct=round(error[busy].median() * 100, 6),
    )


def fit(tr, te, features):
    model = HistGradientBoostingRegressor(
        max_iter=400, learning_rate=0.05, random_state=0
    )
    model.fit(tr[features], tr.y / tr.lag4.clip(lower=500))
    return model.predict(te[features]) * te.lag4.clip(lower=500)


def check(d):
    tr = d.loc[(d.date >= TRAIN) & (d.date < CUT)].copy()
    population = tr.groupby("dong").agg(
        nights=("date", "size"), visitor=("y", "median"), resident=("p4", "median")
    )
    group = population.loc[population.visitor >= 3000]
    tr = tr[tr.dong.isin(group.index)].copy()
    te = d.loc[(d.date >= CUT) & (d.date < END) & d.dong.isin(group.index)].copy()
    # Both sides must use the same frozen statistic.
    for frame in (tr, te):
        assert frame.res.eq(frame.dong.map(group.resident)).all()
        assert not frame.duplicated(["dong", "date"]).any()
    assert tr.date.max() < te.date.min()
    assert set(te.dong) == set(group.index)
    print(
        "cohort",
        len(group),
        "train",
        len(tr),
        "test",
        len(te),
        "coverage",
        te.groupby("dong").size().value_counts().to_dict(),
        flush=True,
    )
    ev_cols = ["ev_here", "ev_near", "ev_short"]
    earlier = forecast.event_features(prior_day=True).set_index(["dong", "date"])

    def restricted(frame):
        result = frame.copy()
        result[ev_cols] = (
            earlier.reindex(pd.MultiIndex.from_frame(frame[["dong", "date"]]))[ev_cols]
            .fillna(0)
            .to_numpy()
        )
        return result

    with threadpool_limits(limits=2):
        te["prior_day"] = fit(restricted(tr), restricted(te), BASE + ["r18", "r19"])
        for name, features in [
            ("p1930", BASE + ["r18", "r19"]),
            ("p1630", BASE + ["r15", "r16"]),
            (
                "no_events",
                [f for f in BASE if not f.startswith("ev_")] + ["r18", "r19"],
            ),
        ]:
            te[name] = fit(tr, te, features)
            print(name, score(te, name), score(te[te.dong == JONGNO], name), flush=True)
    original = pd.read_csv(
        HERE / "forecast_test_now.csv", dtype={"dong": str}, parse_dates=["date"]
    )
    shared = te.merge(
        original, on=["dong", "date"], suffixes=("", "_old"), validate="1:1"
    )
    diffs = {
        field: int((shared[field] - shared[field + "_old"]).abs().gt(0.01).sum())
        for field in ["y", "lag4", "ev_here", "ev_short", "ev_near"]
    }
    stats = dict(
        training=[TRAIN, CUT],
        testing=[CUT, END],
        train_rows=len(tr),
        test_rows=len(te),
        districts=len(group),
        entrants=sorted(set(te.dong) - set(original.dong)),
        exits=sorted(set(original.dong) - set(te.dong)),
        shared=len(shared),
        changed=diffs,
        old_all=score(original, "pred"),
        old_jongno=score(original[original.dong == JONGNO], "pred"),
        floor_count=int((te.y.abs() < 500).sum()),
    )
    stats["nonpositive_baseline"] = int((te.lag4 <= 0).sum())
    stats["raw_median_pct"] = {
        c: float(((te[c] - te.y).abs() / te.y.abs()).median() * 100)
        for c in ["lag4", "p1930"]
    }
    stats["affected_event_days"] = int(
        (restricted(te)[ev_cols] != te[ev_cols]).any(axis=1).sum()
    )
    for label, frame in [
        ("all", te),
        ("jongno", te[te.dong == JONGNO]),
        ("seongsu", te[te.dong == SEONGSU]),
    ]:
        stats[label] = {
            col: score(frame, col)
            for col in ["lag4", "p1630", "p1930", "no_events", "prior_day"]
        }
    cols = ["dong", "date", "lag4", "p1630", "p1930", "y", "no_events", "prior_day"]
    pilots = te.loc[te.dong.isin([JONGNO, SEONGSU]), cols]
    te[cols].to_csv(
        HERE / "recheck_all.csv.gz",
        index=False,
        float_format="%.8f",
        compression={"method": "gzip", "mtime": 0},
    )
    group.to_csv(HERE / "recheck_cohort.csv", float_format="%.4f")
    print(
        pilots[
            pilots.date.isin(pd.to_datetime(["2026-05-16", "2026-04-30"]))
        ].to_string(index=False),
        flush=True,
    )
    stats["event_rows"] = len(forecast.load_events())
    (HERE / "recheck_summary.json").write_text(
        json.dumps(stats, indent=2, ensure_ascii=False) + "\n"
    )
    return stats


if __name__ == "__main__":
    files = sorted((HERE / "cache" / "finals").glob("lp250_*.parquet"))
    expected = [
        "lp250_" + m.strftime("%Y%m") + ".parquet"
        for m in pd.date_range("2023-11", "2026-10", freq="MS")
    ]
    if [f.name for f in files] != expected:
        raise RuntimeError("restore exactly 202311–202610 with fetch_recheck.py")
    restored = pd.concat([pd.read_parquet(f) for f in files], ignore_index=True)
    check(forecast.build(training=(TRAIN, CUT), population=restored))
