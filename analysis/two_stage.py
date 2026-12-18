"""시범지 두 동의 모든 검증 밤에 대해 16시 30분·19시 30분 예보를 함께 저장 (시제품과 시나리오용)."""
import sys, pathlib
import numpy as np, pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from forecast import build
HERE = pathlib.Path(__file__).resolve().parent
BASE = ['lag4', 'lag1', 'wd', 'hol', 'eve', 'after', 'month', 'dec', 'res', 'ev_here', 'ev_short', 'ev_near', 'ratio_ly']
full = build(); d = full[full.groupby('dong')['y'].transform('median') >= 3000]
tr = d[(d.date >= '2024-11-01') & (d.date < '2025-11-01')]; te = d[(d.date >= '2025-11-01') & d.dong.isin(['11110615', '11200690'])].copy()
for name, extra in [('p1630', ['r15', 'r16']), ('p1930', ['r18', 'r19'])]:
    m = HistGradientBoostingRegressor(max_iter=400, learning_rate=0.05, random_state=0).fit(tr[BASE + extra], tr.y / tr.lag4.clip(lower=500))
    te[name] = m.predict(te[BASE + extra]) * te.lag4.clip(lower=500)
te['busy'] = te.y >= 1.2 * te.lag4
out = te[['dong', 'date', 'wd', 'hol', 'eve', 'dec', 'ev_here', 'ev_short', 'ev_near', 'lag4', 'p1630', 'p1930', 'y', 'busy', 'r16', 'r19']]
out.to_csv(HERE / 'two_stage_pilots.csv', index=False)
j = out[(out.dong == '11110615') & out.busy & (out.p1630 >= 1.2 * out.lag4) & (out.p1930 >= 1.2 * out.lag4)].copy()
j['u16'] = (j.p1630 / j.lag4 - 1) * 100; j['u19'] = (j.p1930 / j.lag4 - 1) * 100; j['act'] = (j.y / j.lag4 - 1) * 100; j['err'] = (j.p1930 / j.y - 1) * 100
print(j[['date', 'wd', 'hol', 'eve', 'dec', 'ev_near', 'lag4', 'u16', 'u19', 'act', 'err']].round(1).to_string())
