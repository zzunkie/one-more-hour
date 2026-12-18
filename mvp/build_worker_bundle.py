#!/usr/bin/env python3
"""Generate only the public replay inputs and static files. No database or server."""

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WORKER = ROOT / "worker"


def build():
    os.environ["NIGHT_BUILD_BUNDLE"] = "1"
    from app import DATA, DEFAULT_SCENARIOS, PLACE_BY_AREA, SCENARIOS
    from city import PLACES, POI, SAMPLE

    bundle = {
        "data": DATA,
        "scenarios": SCENARIOS,
        "defaultScenarios": DEFAULT_SCENARIOS,
        "placeByArea": PLACE_BY_AREA,
        "places": PLACES,
        "sample": SAMPLE,
        "poi": POI,
        "validation": json.loads((ROOT / "replay/recheck_summary.json").read_text()),
        "checkinHtml": (ROOT / "checkin.html").read_text(),
    }
    static = ROOT / "static"
    # 체험 모드 엔진: 공개 서버와 같은 골목 규칙(worker/src/clubs.js)을 브라우저용으로 묶는다.
    subprocess.run(
        [str(WORKER / "node_modules/.bin/esbuild"), "src/try-entry.js", "--bundle", "--format=esm",
         "--minify", "--platform=browser", "--log-level=warning", "--outfile=" + str(static / "try-engine.js")],
        cwd=WORKER, check=True)
    if static.is_symlink() or any(p.is_symlink() for p in static.rglob("*")):
        raise ValueError("Static assets must not contain symlinks")
    public = WORKER / "public"
    if public.exists():
        shutil.rmtree(public)
    shutil.copytree(static, public / "static", ignore=shutil.ignore_patterns(".*"))
    shutil.copyfile(static / "index.html", public / "index.html")
    (public / "_headers").write_text("/static/*\n  Cache-Control: no-cache\n")
    (WORKER / "src/bundle.json").write_text(
        json.dumps(bundle, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    )
    print(
        f"Worker bundle: {len(DATA)} areas, {sum(map(len, SCENARIOS.values()))} scenarios, {len(POI)} places"
    )


if __name__ == "__main__":
    venv = ROOT / ".venv"
    if (venv / "bin/python").is_file() and Path(sys.prefix) != venv:
        os.execv(venv / "bin/python", ["python", str(ROOT / "build_worker_bundle.py")])
    build()
