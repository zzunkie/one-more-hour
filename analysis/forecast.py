"""골목 단위 '오늘 밤 손님 예보' 실험.
목표값: 행정동별 밤 10시 외부 체류 인구(22시 인구 - 같은 날 새벽 4시 인구).
학습: 2024-11 ~ 2025-10, 시험: 2025-11 ~ 2026-10 (시험 기간은 한 번도 보지 않음).
비교 기준: 같은 동, 같은 요일의 지난 4주 평균(상인이 감으로 쓰는 방식에 가장 가까운 기준).
예보 모델: 지난 4주 같은 요일 평균에 달력(요일, 공휴일 전날·당일, 12월), 근처 저녁 행사, 동 특성을 더한 그라디언트 부스팅.
"""
import sys, pathlib
import numpy as np, pandas as pd, holidays
from sklearn.ensemble import HistGradientBoostingRegressor
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import geo
from event_effect import load_lp, load_events, parse_hours
HERE = pathlib.Path(__file__).resolve().parent

def event_features(*, prior_day=False):
    """동·날짜별 근처(같은 동과 이웃 동) 저녁 축제·공연 수."""
    e = load_events(); nb = geo.neighbors(); rows = []
    e = e[((e['t'] - e['s']).dt.days <= 60) & e['분류'].str.contains('축제|콘서트|기타', na=False)]
    for _, r in e.iterrows():
        h = parse_hours(r['행사시간'])
        if not h or h[1] < 20:
            continue
        x, y = pd.to_numeric(r['경도(X좌표)'], errors='coerce'), pd.to_numeric(r['위도(Y좌표)'], errors='coerce')
        if pd.isna(x) or pd.isna(y):
            continue
        dg = geo.dong_at(x, y)
        if not dg:
            continue
        short = (r['t'] - r['s']).days <= 3
        registered = pd.to_datetime(r['신청일'], errors='coerce') if prior_day else None
        for day in pd.date_range(r['s'], r['t']):
            if prior_day and (pd.isna(registered) or registered >= day):
                continue
            rows.append((dg, day, 1, int(short)))
            for c in nb.get(dg, []):
                rows.append((c, day, 0, 0))
    ev = pd.DataFrame(rows, columns=['dong', 'date', 'ev_here', 'ev_short'])
    ev['ev_near'] = 1
    return ev.groupby(['dong', 'date']).agg(ev_here=('ev_here', 'sum'), ev_short=('ev_short', 'sum'), ev_near=('ev_near', 'sum')).reset_index()

def build(*, training=None, population=None):
    lp = load_lp() if population is None else population
    lp = lp[(lp.date >= '2023-11-01') & (lp.date <= '2026-10-31')]
    H = [4, 15, 16, 17, 18, 19, 20, 22]
    piv = lp[lp.hour.isin(H)].pivot_table(index=['dong', 'date'], columns='hour', values='pop').reset_index()
    piv.columns = ['dong', 'date'] + [f'p{h}' for h in H]
    d = piv.dropna().sort_values(['dong', 'date'])
    d['y'] = d.p22 - d.p4
    d['wd'] = d.date.dt.dayofweek
    g = d.groupby(['dong', 'wd'])['y']
    d['lag4'] = g.transform(lambda s: s.shift(1).rolling(4, min_periods=2).mean())   # 지난 4주 같은 요일 평균
    d['lag1'] = g.shift(1)
    # 오늘 저녁 일찍 보이는 신호: 오늘 18·19·20시 인구가 지난 4주 같은 요일 같은 시각보다 얼마나 많은지
    for h in (15, 16, 17, 18, 19, 20):
        col = f'p{h}'; base = d.groupby(['dong', 'wd'])[col].transform(lambda s: s.shift(1).rolling(4, min_periods=2).mean())
        d[f'r{h}'] = d[col] / base
    kr = holidays.KR(years=range(2024, 2028)); hol = {pd.Timestamp(x) for x in kr}
    d['hol'] = d.date.isin(hol).astype(int)
    d['eve'] = d.date.map(lambda x: int((x + pd.Timedelta(days=1)) in hol and x not in hol))
    d['after'] = d.date.map(lambda x: int((x - pd.Timedelta(days=1)) in hol))
    d['month'] = d.date.dt.month; d['dec'] = (d.month == 12).astype(int)
    # Keep the historical run reproducible. For finals freeze this feature before evaluation.
    if training is None:
        d['res'] = d.groupby('dong')['p4'].transform('median')
    else:
        start, stop = training
        past = d[(d.date >= start) & (d.date < stop)]
        d['res'] = d.dong.map(past.groupby('dong').p4.median())
    ev = event_features(); d = d.merge(ev, on=['dong', 'date'], how='left').fillna({'ev_here': 0, 'ev_short': 0, 'ev_near': 0})
    # 작년 같은 시기(52주 전, 같은 요일)에 평소 대비 얼마나 붐볐는지: 해마다 돌아오는 행사·연말을 잡습니다
    d['ratio'] = d['y'] / d['lag4'].clip(lower=500)
    ly = d[['dong', 'date', 'ratio']].copy(); ly['date'] = ly['date'] + pd.Timedelta(days=364); ly = ly.rename(columns={'ratio': 'ratio_ly'})
    d = d.merge(ly, on=['dong', 'date'], how='left')
    return d.dropna(subset=['lag4'])

NOW = '--now' in sys.argv   # 오후 7시 무렵 그날 저녁 인구까지 보고 예보하는 경우

if __name__ == '__main__':
    d = build()
    d = d[d.groupby('dong')['y'].transform('median') >= 3000]          # 밤에 외부 인구가 3천 명 넘게 머무는 상업 동네
    tr = d[(d.date >= '2024-11-01') & (d.date < '2025-11-01')]; te = d[d.date >= '2025-11-01']
    X = ['lag4', 'lag1', 'wd', 'hol', 'eve', 'after', 'month', 'dec', 'res', 'ev_here', 'ev_short', 'ev_near', 'ratio_ly'] + (['r18', 'r19'] if NOW else [])
    m = HistGradientBoostingRegressor(max_iter=400, learning_rate=0.05, random_state=0)
    m.fit(tr[X], tr['y'] / tr['lag4'].clip(lower=500), )
    te = te.copy(); te['pred'] = m.predict(te[X]) * te['lag4'].clip(lower=500); te['naive'] = te['lag4']
    def mape(a, b): return float(np.median(np.abs(a - b) / np.abs(b).clip(lower=500)))
    # '열 만한 밤': 그 동 평소(지난 4주 같은 요일 평균)보다 20% 넘게 많은 밤
    te['busy'] = te.y >= 1.2 * te.lag4
    te['pred_busy'] = te.pred >= 1.2 * te.lag4
    tp = (te.busy & te.pred_busy).sum(); fp = (~te.busy & te.pred_busy).sum(); fn = (te.busy & ~te.pred_busy).sum()
    print('동 수', te.dong.nunique(), '시험 밤(동×날짜)', len(te))
    print('오차 중앙값: 지난 4주 평균', round(mape(te.naive, te.y), 3), '예보 모델', round(mape(te.pred, te.y), 3))
    print('열 만한 밤', int(te.busy.sum()), f'({te.busy.mean():.1%})', '예보가 맞힌 것', int(tp), '정밀도', round(tp / max(tp + fp, 1), 3), '재현율', round(tp / max(tp + fn, 1), 3))
    for k in ['eve', 'hol', 'dec']:
        print(k, '열 만한 밤 비율', round(te[te[k] == 1].busy.mean(), 3))
    print('평범한 밤 열 만한 밤 비율', round(te[(te.eve == 0) & (te.hol == 0) & (te.dec == 0)].busy.mean(), 3))
    te.to_csv(HERE / ('forecast_test_now.csv' if NOW else 'forecast_test.csv'), index=False)
