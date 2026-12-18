"""Build local SVG street artwork from the OSM v0.6 map API. Keep only geometry."""

from collections import defaultdict
from pathlib import Path
from urllib.request import urlretrieve
import xml.etree.ElementTree as ET

HERE = Path(__file__).parent
areas = {
    "jongno": ("j", "126.986,37.5695,126.994,37.5755", 37.57238, 126.98952),
    "seongsu": ("s", "127.049,37.5438,127.057,37.5495", 37.546674, 127.052927),
}

for area, (letter, bbox, lat, lon) in areas.items():
    cache = HERE / ".qa" / f"{letter}.osm"
    cache.parent.mkdir(exist_ok=True)
    if not cache.exists():
        urlretrieve("https://api.openstreetmap.org/api/0.6/map?bbox=" + bbox, cache)
    root = ET.parse(cache)
    nodes = {
        n.get("id"): (
            round(500 + (float(n.get("lon")) - lon) * 140000, 1),
            round(500 - (float(n.get("lat")) - lat) * 176500, 1),
        )
        for n in root.findall("node")
    }
    groups = defaultdict(list)
    for way in root.findall("way"):
        tags = {t.get("k"): t.get("v") for t in way.findall("tag")}
        road = tags.get("highway")
        if "building" in tags:
            group = "building"
        elif tags.get("leisure") == "park":
            group = "park"
        elif road in ("primary", "secondary", "tertiary"):
            group = "road"
        elif road:
            group = "lane"
        else:
            continue
        coords = [nodes[n.get("ref")] for n in way.findall("nd")]
        groups[group].append("M" + " ".join(f"{x},{y}" for x, y in coords))
    with (HERE / "static" / (area + ".svg")).open("w") as f:
        print(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000"><title>© OpenStreetMap contributors, ODbL 1.0</title><rect width="1000" height="1000" fill="#14213b"/>',
            file=f,
        )
        for k, fill, stroke, w in [
            ("park", "#1b404c", "none", 0),
            ("building", "#213354", "#31446a", 0.95),
            ("lane", "none", "#465d84", 3),
            ("road", "none", "#516990", 12),
            ("road", "none", "#34486b", 9),
        ]:
            print(
                f'<path fill="{fill}" stroke="{stroke}" stroke-width="{w}" stroke-linejoin="round" d="{"".join(groups[k])}"/>',
                file=f,
            )
        print("</svg>", file=f)
