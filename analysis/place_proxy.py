"""운영 입력 검증: 행정동 전체 대신 '장소' 단위 당일 인구를 넣으면 예보 오차가 얼마나 커지는지.

운영 때 당일 15·16·18·19시 인구는 서울시 실시간 도시데이터(주요 장소 영역, 구간 값)에서 받습니다.
과거 실시간 값은 공개되지 않으므로, 집계구 단위 서울 생활인구(OA-14979, 행정동 자료와 다른 추계 방식)로
행정동 안 밤 인구가 몰린 집계구(상권 중심부)만 더해 '장소' 값을 만들고, 그 비율을 넣어 같은 모델로 다시 검증합니다.
모델은 행정동 값으로 학습한 그대로 둡니다(운영과 같은 조건).
"""
import sys, pathlib
import numpy as np, pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from forecast import build
HERE = pathlib.Path(__file__).resolve().parent
BASE = ['lag4', 'lag1', 'wd', 'hol', 'eve', 'after', 'month', 'dec', 'res', 'ev_here', 'ev_short', 'ev_near', 'ratio_ly']
TH = 1.15
JONGNO, SEONGSU = '11110615', '11200690'

agg = pd.concat([pd.read_csv(f, header=None, names=['date', 'hour', 'dong', 'agg', 'pop'], dtype={'dong': str, 'agg': str})
                 for f in sorted((HERE / 'cache' / 'agg54').glob('2*.csv'))])
agg['date'] = pd.to_datetime(agg.date.astype(str)); agg = agg.drop_duplicates(['date', 'hour', 'agg'])
months = sorted(agg.date.dt.strftime('%Y-%m').unique()); print('집계구 자료 달', months, '집계구 수', agg['agg'].nunique())

def core_set(share):
    """2025년 10월(검증 기간 전) 밤 방문 인구(22시 − 4시) 중앙값이 큰 집계구부터, 동 전체의 share를 덮을 때까지."""
    o = agg[agg.date.dt.strftime('%Y-%m') == '2025-10'].pivot_table(index=['dong', 'agg', 'date'], columns='hour', values='pop').reset_index()
    o['v'] = o[22] - o[4]
    v = o.groupby(['dong', 'agg'])['v'].median().clip(lower=0).reset_index().sort_values(['dong', 'v'], ascending=[True, False])
    v['cum'] = v.groupby('dong')['v'].cumsum() / v.groupby('dong')['v'].transform('sum')
    v['prev'] = v.groupby('dong')['cum'].shift(1).fillna(0)
    keep = v[v.prev < share]
    n_all = v.groupby('dong').size(); n_core = keep.groupby('dong').size()
    print(f'중심부 {int(share*100)}%: 동당 집계구 중앙값 {int(n_core.median())}/{int(n_all.median())}곳')
    return set(keep['agg'])

def core_ratios(cs, band=False):
    a = agg[agg['agg'].isin(cs) & agg.hour.isin([15, 16, 18, 19])]
    s = a.groupby(['dong', 'date', 'hour'])['pop'].sum().unstack('hour').reset_index().sort_values(['dong', 'date'])
    if band:   # 실시간 도시데이터처럼 구간 값(최소~최대)의 가운데로 받는다고 보고 반올림
        for h in (15, 16, 18, 19):
            w = np.select([s[h] >= 20000, s[h] >= 10000, s[h] >= 5000], [2000, 1000, 500], 200)
            s[h] = (s[h] / w).round() * w
    s['wd'] = s.date.dt.day_of_week
    for h in (15, 16, 18, 19):
        base = s.groupby(['dong', 'wd'])[h].transform(lambda x: x.shift(1).rolling(4, min_periods=2).mean())
        s[f'r{h}'] = s[h] / base
    return s[['dong', 'date', 'r15', 'r16', 'r18', 'r19']]

full = build()
d = full[full.groupby('dong')['y'].transform('median') >= 3000]
tr = d[(d.date >= '2024-11-01') & (d.date < '2025-11-01')]
models = {}
for name, extra in [('16시 30분', ['r15', 'r16']), ('19시 30분', ['r18', 'r19'])]:
    m = HistGradientBoostingRegressor(max_iter=400, learning_rate=0.05, random_state=0)
    m.fit(tr[BASE + extra], tr['y'] / tr['lag4'].clip(lower=500)); models[name] = (m, extra)

def score(te, pred, label):
    y = te.y; lag = te.lag4; err = (pred - y).abs() / y.abs().clip(lower=500)
    busy = y >= 1.2 * lag; al = pred >= TH * lag
    out = dict(label=label, nights=len(te), err=round(err.median() * 100, 1), err_busy=round(err[busy].median() * 100, 1),
               catch=round((busy & al).sum() / max(busy.sum(), 1) * 100, 1), hit=round((busy & al).sum() / max(al.sum(), 1) * 100, 1))
    for nm, code in [('jongno', JONGNO), ('seongsu', SEONGSU)]:
        k = te.dong == code
        out[f'{nm}_err'] = round(err[k].median() * 100, 1)
        out[f'{nm}_catch'] = round((busy & al & k).sum() / max((busy & k).sum(), 1) * 100, 1)
        out[f'{nm}_hit'] = round((busy & al & k).sum() / max((al & k).sum(), 1) * 100, 1)
    return out

test_months = [m for m in months if m >= '2025-11']
te0 = d[d.date.dt.strftime('%Y-%m').isin(test_months)].copy()
# 모든 행을 장소 값이 있는 같은 밤으로 맞춥니다
_k = core_ratios(core_set(0.5)).dropna()[['dong', 'date']]
te0 = te0.merge(_k, on=['dong', 'date'], how='inner')
rows = [score(te0, te0.lag4, '지난 4주 같은 요일 평균')]
rule = (te0.eve == 1) | (te0.dec == 1) | (te0.ev_short > 0)
rows.append(score(te0, np.where(rule, 1.2 * te0.lag4 + 1, te0.lag4), '달력·행사 규칙'))
variants = [('행정동 전체(검증 표와 같은 입력)', None, False)]
for share in (0.5, 0.3):
    variants.append((f'상권 중심부 {int(share*100)}%', core_set(share), False))
    variants.append((f'상권 중심부 {int(share*100)}%, 구간 값 반올림', core_set(share), True))
for vname, cs, band in variants:
    if cs is None:
        te = te0.copy()
    else:
        r = core_ratios(cs, band)
        te = te0.drop(columns=['r15', 'r16', 'r18', 'r19']).merge(r, on=['dong', 'date'], how='inner').dropna(subset=['r15', 'r16', 'r18', 'r19'])
    for mname, (m, extra) in models.items():
        p = m.predict(te[BASE + extra]) * te.lag4.clip(lower=500)
        rows.append(score(te, p, f'{mname} · {vname}'))
out = pd.DataFrame(rows); pd.set_option('display.width', 250); print(out.to_string())
out.to_csv(HERE / 'place_proxy.csv', index=False)
print('검증 달', test_months)
