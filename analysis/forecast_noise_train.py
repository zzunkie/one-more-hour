"""운영 때 당일 저녁 인구(실시간 도시데이터)가 생활인구와 어긋나는 경우를 대비해, 학습 때도 같은 크기의 잡음을 섞어 학습하면 어떻게 되는지."""
import sys, pathlib
import numpy as np, pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from forecast import build
BASE = ['lag4', 'lag1', 'wd', 'hol', 'eve', 'after', 'month', 'dec', 'res', 'ev_here', 'ev_short', 'ev_near', 'ratio_ly']
full = build(); d = full[full.groupby('dong')['y'].transform('median') >= 3000]
tr = d[(d.date >= '2024-11-01') & (d.date < '2025-11-01')].copy(); te = d[d.date >= '2025-11-01'].copy()
def noisy(df, sd, seed):
    r = np.random.default_rng(seed); df = df.copy(); f = np.exp(r.normal(0, sd, len(df)))
    df['r18'] = df.r18 * f; df['r19'] = df.r19 * f * np.exp(r.normal(0, sd / 2, len(df))); return df
X = BASE + ['r18', 'r19']
for sd in (0.05, 0.10):
    trn = pd.concat([noisy(tr, sd, s) for s in range(3)])
    m = HistGradientBoostingRegressor(max_iter=400, learning_rate=0.05, random_state=0).fit(trn[X], trn.y / trn.lag4.clip(lower=500))
    t2 = noisy(te, sd, 99); p = m.predict(t2[X]) * t2.lag4.clip(lower=500)
    err = (p - t2.y).abs() / t2.y.abs().clip(lower=500); busy = t2.y >= 1.2 * t2.lag4; pb = p >= 1.2 * t2.lag4; tp = (busy & pb).sum()
    jn = t2.dong == '11110615'
    print(f'±{int(sd*100)}% 잡음으로 학습·시험', 'err', round(err.median() * 100, 1), 'busy err', round(err[busy].median() * 100, 1), 'prec', round(tp / pb.sum() * 100, 1), 'rec', round(tp / busy.sum() * 100, 1),
          'jongno err', round(err[jn].median() * 100, 1), 'jongno rec', round((busy & pb & jn).sum() / (busy & jn).sum() * 100, 1))
