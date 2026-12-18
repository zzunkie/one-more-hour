"""Save a small timestamped public observation, without storing any request details."""

import sys, json
from datetime import datetime
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "mvp"))
import city

folder = root / "analysis/onsite"
name = "성수카페거리"
target = "2026-12-18 22:00"


def save(data):
    assert data["place"] == name
    row = {
        k: data.get(k) for k in ["place", "observed", "fetched", "level", "low", "high"]
    }
    if not row["observed"].startswith("2026-12-18"):
        return
    row["forecast"] = next(
        (x for x in data.get("fcst", []) if x["time"] == target), None
    )
    t = datetime.fromisoformat(row["observed"])
    folder.mkdir(exist_ok=True)
    fn = folder / (t.strftime("%Y%m%d-%H%M") + ".json")
    if not fn.exists():
        with fn.open("x") as f:
            json.dump(row, f, ensure_ascii=False, indent=2)
            f.write("\n")
    print(row)


def fetch():
    key = city.credential()
    if not key:
        raise SystemExit("No contest key")
    save(city.fetch(name, key, datetime.now(city.KST)))


if __name__ == "__main__":
    if "--cache" in sys.argv:
        save(json.loads((city.folder / (name + ".json")).read_text()))
    else:
        fetch()
