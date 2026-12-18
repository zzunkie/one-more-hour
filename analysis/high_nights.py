"""동네마다 '밤 장사가 되는 밤'(밤 10시 외부 체류 인구가 같은 달 같은 요일 중앙값의 1.3배 이상)이 며칠인지,
그 가운데 같은 동이나 이웃 동에서 행사가 열린 날이 얼마인지 셉니다."""
import sys, pathlib
import pandas as pd
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import geo
from event_effect import load_lp, load_events

def nightly(lp):
    piv = lp[lp.hour.isin([4, 22])].pivot_table(index=['dong', 'date'], columns='hour', values='pop')
    d = (piv[22] - piv[4]).rename('visit22').reset_index()
    d['ym'] = d.date.dt.to_period('M'); d['wd'] = d.date.dt.dayofweek
    d['base'] = d.groupby(['dong', 'ym', 'wd'])['visit22'].transform('median')
    return d

def event_days():
    e = load_events(); nb = geo.neighbors(); out = {}
    from event_effect import parse_hours
    e = e[((e['t'] - e['s']).dt.days <= 3) & e['분류'].str.contains('축제|콘서트', na=False)]
    e = e[e['행사시간'].map(lambda v: (parse_hours(v) or (0, 0))[1] >= 20)]
    for _, r in e.iterrows():
        x, y = pd.to_numeric(r['경도(X좌표)'], errors='coerce'), pd.to_numeric(r['위도(Y좌표)'], errors='coerce')
        if pd.isna(x) or pd.isna(y):
            continue
        dg = geo.dong_at(x, y)
        if not dg:
            continue
        for day in pd.date_range(r['s'], r['t']):
            for c in [dg] + nb.get(dg, []):
                out.setdefault(c, set()).add(day)
    return out

if __name__ == '__main__':
    d = nightly(load_lp()); ev = event_days(); D = geo.dongs()
    d['high'] = (d.visit22 >= 1.3 * d.base) & (d.visit22 - d.base >= 1000) & (d.base > 0)
    d['event'] = [day in ev.get(c, ()) for c, day in zip(d.dong, d.date)]
    g = d.groupby('dong').agg(nights=('date', 'size'), high=('high', 'sum'), base=('base', 'median'),
                              high_event=('event', lambda s: int((s & d.loc[s.index, 'high']).sum())),
                              event_nights=('event', 'sum'))
    g['high_event_share'] = g.high_event / g.high.where(g.high > 0)
    g['p_high_if_event'] = g.high_event / g.event_nights.where(g.event_nights > 0)
    g['p_high_if_none'] = (g.high - g.high_event) / (g.nights - g.event_nights)
    g['name'] = [(D[c]['gu'] + ' ' + D[c]['name']) if c in D else c for c in g.index]
    g.to_csv(pathlib.Path(__file__).resolve().parent / 'high_nights.csv')
    big = g[g.base >= 5000].sort_values('high', ascending=False)
    pd.set_option('display.width', 200)
    print(big.head(25).round(2).to_string())
    a = d[d.base >= 5000]
    print('외부 체류 5천 명 이상 동: 밤', len(a), '높은 밤', int(a.high.sum()), '행사 있는 밤 중 높은 밤 비율', round(a[a.event].high.mean(), 3), '행사 없는 밤', round(a[~a.event].high.mean(), 3))
