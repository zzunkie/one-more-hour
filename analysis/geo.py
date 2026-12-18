"""서울 행정동 경계(admdongkor, CC BY 4.0)와 이웃 관계, 좌표 → 행정동 찾기."""
import json, pathlib
from functools import lru_cache
from shapely.geometry import shape, Point
from shapely.strtree import STRtree
ROOT = pathlib.Path(__file__).resolve().parent.parent

@lru_cache(None)
def dongs():
    g = json.load(open(ROOT / 'data' / 'raw' / 'admdong_20260701.geojson'))
    out = {}
    for f in g['features']:
        p = f['properties']
        if not str(p.get('adm_cd2', '')).startswith('11'):
            continue
        code = str(p['adm_cd2'])[:8]
        out[code] = {'name': p['adm_nm'].split(' ')[-1], 'gu': p['adm_nm'].split(' ')[1], 'geom': shape(f['geometry'])}
    return out

@lru_cache(None)
def _tree():
    d = dongs(); codes = list(d); geoms = [d[c]['geom'] for c in codes]
    return codes, geoms, STRtree(geoms)

def dong_at(lon, lat):
    codes, geoms, tree = _tree(); pt = Point(lon, lat)
    for i in tree.query(pt):
        if geoms[i].contains(pt):
            return codes[i]
    return None

@lru_cache(None)
def neighbors():
    codes, geoms, tree = _tree(); nb = {}
    for i, c in enumerate(codes):
        g = geoms[i].buffer(1e-5)
        nb[c] = [codes[j] for j in tree.query(g) if j != i and geoms[j].intersects(g)]
    return nb
