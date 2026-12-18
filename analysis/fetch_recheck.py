"""Restore only the columns required by the finals backtest. Run from analysis/."""

import hashlib
import io
import subprocess
import zipfile
from pathlib import Path

import pandas as pd

BASE = Path(__file__).resolve().parent
RAW = BASE.parent / "data" / "raw"
CACHE = BASE / "cache" / "finals"
URL = "https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?&useCache=false"


def restore(month):
    out = CACHE / f"lp250_{month}.parquet"
    z = RAW / f"lp250_{month}.zip"
    if out.exists() and z.exists() and out.stat().st_mtime >= z.stat().st_mtime:
        return
    if not z.exists():
        subprocess.run(
            [
                "curl",
                "-fsSL",
                "--max-time",
                "90",
                "--retry",
                "2",
                "-d",
                f"infId=OA-23016&seq={month}&infSeq=1&seqNo=",
                URL,
                "-o",
                str(z),
            ],
            check=True,
        )
    with zipfile.ZipFile(z) as archive:
        parts = []
        for member in archive.namelist():
            if not member.lower().endswith(".csv"):
                continue
            with archive.open(member) as stream:
                stream.readline()
                first = stream.readline()
            sep = ";" if b'";"' in first else ","
            with archive.open(member) as stream:
                for d in pd.read_csv(
                    io.TextIOWrapper(stream, encoding="cp949", errors="replace"),
                    header=None,
                    skiprows=1,
                    sep=sep,
                    usecols=[0, 1, 2, 3],
                    dtype=str,
                    chunksize=50000,
                ):
                    d.columns = ["date", "hour", "dong", "pop"]
                    d["hour"] = d.hour.astype("int8")
                    d = d[d.hour.isin([4, 15, 16, 17, 18, 19, 20, 22])].copy()
                    d["date"] = pd.to_datetime(d.date, format="%Y%m%d")
                    d["dong"] = d.dong.str.strip()
                    d["pop"] = pd.to_numeric(d["pop"], errors="raise").astype("float32")
                    parts.append(d)
    d = pd.concat(parts, ignore_index=True)
    if not d.date.dt.strftime("%Y%m").eq(month).all():
        raise ValueError(month)
    # Match event_effect.load_lp: the 202511 archive includes Nov 28 twice.
    dup = d.duplicated(["date", "dong", "hour"])
    if dup.any():
        conflicts = d.groupby(["date", "dong", "hour"])["pop"].nunique().gt(1).sum()
        print("duplicates", month, dup.sum(), "conflicts", conflicts, flush=True)
        d = d[~dup]
    d.to_parquet(out)
    print(month, len(d), d.dong.nunique(), flush=True)


if __name__ == "__main__":
    RAW.mkdir(exist_ok=True, parents=True)
    CACHE.mkdir(exist_ok=True, parents=True)
    for filename, url, form in [
        (
            "admdong_20260701.geojson",
            "https://raw.githubusercontent.com/vuski/admdongkor/master/ver20260701/HangJeongDong_ver20260701.geojson",
            None,
        ),
        (
            "events.csv",
            "https://datafile.seoul.go.kr/bigfile/iot/sheet/csv/download.do",
            "srvType=S&infId=OA-15486&serviceKind=1&pageNo=1&ssUserId=SAMPLE_VIEW",
        ),
    ]:
        path = RAW / filename
        if not path.exists():
            subprocess.run(
                [
                    "curl",
                    "-fsSL",
                    "--retry",
                    "2",
                    *(["-d", form] if form else []),
                    url,
                    "-o",
                    str(path),
                ],
                check=True,
            )
    for date in pd.date_range("2023-11", "2026-10", freq="MS")[::-1]:
        month = date.strftime("%Y%m")
        restore(month)
    inputs = [RAW / "events.csv", RAW / "admdong_20260701.geojson"] + sorted(
        RAW.glob("lp250_*.zip")
    )
    with (CACHE / "recheck.sha256").open("w") as out:
        for path in inputs:
            with path.open("rb") as f:
                print(
                    hashlib.file_digest(f, "sha256").hexdigest(),
                    path.name,
                    sep="  ",
                    file=out,
                )
