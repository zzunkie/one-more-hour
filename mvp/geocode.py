"""Exact, local-only matches to public building coordinates (OA-16094)."""

import json
import re
from pathlib import Path

INDEX = json.loads((Path(__file__).parent / "roads.json").read_text())
# Accept a Seoul street number and optional floor/unit, never a partial lot number.
ADDRESS = re.compile(
    r"^(?:서울(?:특별시|시)?\s+)?([^\s,()]+구)\s+([^\s,()]+(?:로|길))\s+([0-9]+(?:-[0-9]+)?)(?=[\s,(]|$)"
)


def locate(address):
    m = ADDRESS.match(address.strip())
    if not m:
        return {}
    district, road, number = m.groups()
    pair = INDEX.get(f"{district} {road}", {}).get(number)
    if pair is None:
        return {}
    return {"lat": (3700000 + pair[0]) / 100000, "lng": (12700000 + pair[1]) / 100000}
