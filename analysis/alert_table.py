"""기획안 6-2 검증 표: 알림 기준(예보가 평소의 1.15배 이상)에서의 포착률과 알린 밤의 실제 인구, 시장 규모용 골목상권 수."""
import pandas as pd, numpy as np
TH = 1.15
t = pd.read_csv('forecast_test_now.csv', dtype={'dong': str})          # 19시 30분 예보(pred)
ts = pd.read_csv('two_stage_pilots.csv', dtype={'dong': str})          # 시범지 두 동의 16시 30분 예보
v = pd.read_csv('forecast_variants.csv')
def row(name, y, lag, alert, pred=None):
    busy = y >= 1.2 * lag
    r = dict(name=name, alerts=int(alert.sum()), catch=round((alert & busy).sum() / busy.sum() * 100, 1),
             hit=round((alert & busy).sum() / max(alert.sum(), 1) * 100, 1),
             alerted_actual=round(float((y[alert] / lag[alert]).median()), 3) if alert.any() else None)
    if pred is not None:
        e = (pred - y).abs() / y.abs().clip(lower=500); r['err'] = round(e.median() * 100, 1); r['err_busy'] = round(e[busy].median() * 100, 1)
    return r
rows = []
rows.append(row('달력·행사 규칙', t.y, t.lag4, (t.eve == 1) | (t.dec == 1) | (t.ev_short > 0)))
# 16시 30분 예보(54개 동)는 forecast_variants 모델을 다시 돌려야 하므로 아래에서 계산
import sys, pathlib
sys.path.insert(0, str(pathlib.Path('.').resolve()))
from forecast import build
from sklearn.ensemble import HistGradientBoostingRegressor
BASE = ['lag4', 'lag1', 'wd', 'hol', 'eve', 'after', 'month', 'dec', 'res', 'ev_here', 'ev_short', 'ev_near', 'ratio_ly']
full = build(); d = full[full.groupby('dong')['y'].transform('median') >= 3000]
tr = d[(d.date >= '2024-11-01') & (d.date < '2025-11-01')]; te = d[d.date >= '2025-11-01'].copy()
m = HistGradientBoostingRegressor(max_iter=400, learning_rate=0.05, random_state=0).fit(tr[BASE + ['r15', 'r16']], tr.y / tr.lag4.clip(lower=500))
te['p16'] = m.predict(te[BASE + ['r15', 'r16']]) * te.lag4.clip(lower=500)
rows.append(row('16시 30분 예보', te.y, te.lag4, te.p16 >= TH * te.lag4, te.p16))
rows.append(row('19시 30분 확정 예보', t.y, t.lag4, t.pred >= TH * t.lag4, t.pred))
for dg, nm in [('11110615', '종로1·2·3·4가동'), ('11200690', '성수2가3동')]:
    x = t[t.dong == dg]; rows.append(row('19시 30분, ' + nm, x.y, x.lag4, x.pred >= TH * x.lag4, x.pred))
out = pd.DataFrame(rows); print(out.to_string()); out.to_csv('alert_table.csv', index=False)
# 시장 규모: 금·토 밤 방문 인구 상위 30개 동 안 골목상권 수
vis = pd.read_csv('dong_night_visitors.csv', dtype={'dong': str}).sort_values('visit22', ascending=False)
top30 = set(vis.head(30).dong)
a = pd.read_csv('trdar_area.csv', dtype={'ADSTRD_CD': str, 'TRDAR_CD': str})
g = a[a.TRDAR_SE_1 == '골목상권']
print('골목상권 전체', g.TRDAR_CD.nunique(), '상위 30개 동 안', g[g.ADSTRD_CD.isin(top30)].TRDAR_CD.nunique(), '상권 전체(상위30)', a[a.ADSTRD_CD.isin(top30)].TRDAR_CD.nunique())
