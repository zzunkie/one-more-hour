"""시제품(prototype/data.json)에 넣을 자료를 만듭니다: 시범 골목 경계 안의 영업 중 음식점, 예보 시험 결과, 객단가, 18시 이후 매출 비중."""
import io, json, pathlib
import pandas as pd
from pyproj import Transformer
from shapely.geometry import shape, Point
HERE = pathlib.Path(__file__).resolve().parent; ROOT = HERE.parent
geo = json.load(open(ROOT / 'prototype' / 'trdar.geojson'))
polys = {f['properties']['code']: shape(f['geometry']) for f in geo['features']}
AREAS = [
    dict(id='jongno', name='종로3가~익선동', en='Jongno 3-ga & Ikseon-dong', dong='11110615', dongName='종로1·2·3·4가동', trdar=['3120009', '3120008', '3120011'], event=None),
    dict(id='seongsu', name='성수카페거리 일대', en='Seongsu Cafe Street', dong='11200690', dongName='성수2가3동', trdar=['3120052', '3110131', '3130071', '3110137'], event=None),
]
# 밤마다 근처에서 끝나는 대형 저녁 행사 (서울시 문화행사 정보)
EVENTS = {'jongno': [dict(name='서울빛초롱축제', en='Seoul Lantern Festival', end='22:00', lat=37.5690855, lon=126.9775763, start='2025-12-12', stop='2026-01-18'),
                     dict(name='연등회 연등행렬', en='Lotus Lantern Parade', end='22:00', lat=37.5701, lon=126.9829, start='2026-05-16', stop='2026-05-16')]}
NIGHT_KINDS = {'호프/통닭': '호프', '정종/대포집/소주방': '주점', '감성주점': '주점', '한식': '한식', '경양식': '양식', '일식': '일식', '중국식': '중식', '횟집': '한식', '라이브카페': '주점', '이자카야': '주점'}
raw = open(ROOT / 'data' / 'raw' / 'restaurants.csv', 'rb').read().decode('cp949', errors='replace')
r = pd.read_csv(io.StringIO(raw), dtype=str)
r = r[r['영업상태명'] == '영업/정상'].copy()
r['x'] = pd.to_numeric(r['좌표정보(X)'].str.strip(), errors='coerce'); r['y'] = pd.to_numeric(r['좌표정보(Y)'].str.strip(), errors='coerce')
r = r.dropna(subset=['x', 'y'])
t = Transformer.from_crs('EPSG:5174', 'EPSG:4326', always_xy=True)
r['lon'], r['lat'] = t.transform(r['x'].values, r['y'].values)
te = pd.read_csv(HERE / 'forecast_test_now.csv', parse_dates=['date'], dtype={'dong': str})
ts = pd.read_csv(HERE / 'two_stage_pilots.csv', parse_dates=['date'], dtype={'dong': str})[['dong', 'date', 'p1630']]
te = te.merge(ts, on=['dong', 'date'], how='left')
s = pd.read_csv(ROOT / 'data' / 'raw' / 'sales_trdar_2025.csv', encoding='cp949', dtype={'상권_코드': str})
c = ['시간대_00~06_매출_금액', '시간대_06~11_매출_금액', '시간대_11~14_매출_금액', '시간대_14~17_매출_금액', '시간대_17~21_매출_금액', '시간대_21~24_매출_금액']
area_tbl = pd.read_csv(HERE / 'trdar_area.csv', dtype={'TRDAR_CD': str, 'ADSTRD_CD': str})
sx = s.merge(area_tbl[['TRDAR_CD', 'ADSTRD_CD']], left_on='상권_코드', right_on='TRDAR_CD')
WD = '월화수목금토일'
out = {'areas': []}
for a in AREAS:
    poly = None
    for code in a['trdar']:
        poly = polys[code] if poly is None else poly.union(polys[code])
    inside = r[[poly.buffer(0.0004).contains(Point(lo, la)) for lo, la in zip(r.lon, r.lat)]]
    inside = inside[inside['업태구분명'].isin(NIGHT_KINDS)]
    shops = []
    for i, (_, row) in enumerate(inside.sort_values('업태구분명').iterrows()):
        shops.append(dict(id=i, kind=NIGHT_KINDS[row['업태구분명']], raw=row['업태구분명'], lat=round(row.lat, 6), lon=round(row.lon, 6)))
    tt = te[te.dong == a['dong']]
    pick = tt[tt.date.isin(pd.to_datetime(['2025-12-19', '2025-12-24', '2026-01-15', '2026-03-10', '2026-05-16']))]
    if a['id'] == 'seongsu':
        pick = tt[tt.date.isin(pd.to_datetime(['2025-12-19', '2025-12-24', '2026-04-30', '2026-03-10', '2026-05-22']))]
    nights = []
    for _, n in pick.sort_values('date').iterrows():
        why = []
        if n.date.month == 12: why.append('12월')
        if n.eve == 1: why.append('공휴일 전날')
        ev = next((dict(e) for e in EVENTS.get(a['id'], []) if e['start'] <= n.date.strftime('%Y-%m-%d') <= e['stop']), None)
        if ev: why.append(f"{ev['name']} {ev['end']} 종료")
        elif n.ev_near > 0: why.append('근처 저녁 행사')
        why.append(f"저녁 7시 인구 평소보다 {n.r19 * 100 - 100:+.0f}%")
        nights.append(dict(date=n.date.strftime('%Y-%m-%d'), wd=WD[n.date.dayofweek], base=round(n.naive), pred=round(n.pred), pre1630=round(n.p1630), actual=round(n.y), why=why, event=ev))
    xx = sx[sx.ADSTRD_CD == a['dong']]; tot = xx[c].sum()
    share = (0.75 * tot[c[4]] + tot[c[5]] + tot[c[0]]) / tot.sum()
    tick = {}; per_hour = {}
    st = pd.read_csv(ROOT / 'data' / 'raw' / 'store_trdar_2025.csv', encoding='cp949', dtype={'trdar_cd': str})
    codes = area_tbl[area_tbl.ADSTRD_CD == a['dong']].TRDAR_CD.tolist()
    for up, key in [('호프-간이주점', '호프'), ('호프-간이주점', '주점'), ('한식음식점', '한식'), ('양식음식점', '양식'), ('일식음식점', '일식'), ('중식음식점', '중식')]:
        y = xx[xx['서비스_업종_코드_명'] == up][['시간대_21~24_매출_금액', '시간대_건수~24_매출_건수']].sum()
        tick[key] = round(y.iloc[0] / y.iloc[1]) if y.iloc[1] else None
        # 점포당 21~24시 한 시간 결제 건수: 분기 결제 건수 ÷ 점포 수 ÷ 91일 ÷ 3시간 (2025년 네 분기 평균, 문 닫은 점포까지 나눈 값)
        n = st[st.trdar_cd.isin(codes) & (st.svc_induty_cd_nm == up)].groupby('stdr_yyqu_cd').stor_co.sum().mean()
        per_hour[key] = round(y.iloc[1] / 4 / n / 91 / 3, 2) if n else None
    pc = poly.centroid
    out['areas'].append(dict(a, shops=shops, nights=nights, ticket=tick, perHour=per_hour, share18=round(share, 3), center=[pc.y, pc.x],
                             polygon=[[[round(y, 6), round(x, 6)] for x, y in polys[code].exterior.coords] for code in a['trdar']]))
    print(a['name'], per_hour, tick, '음식점', len(shops), pd.Series([s_['raw'] for s_ in shops]).value_counts().to_dict(), '밤', len(nights), '18시 이후', round(share, 3))
out['seoul'] = dict(share18=0.308, target=0.5)
json.dump(out, open(ROOT / 'prototype' / 'data.json', 'w'), ensure_ascii=False)
