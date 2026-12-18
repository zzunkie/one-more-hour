"""기획안 v3 검증 표: 알림 시각별 입력, 19시 신호에 잡음을 섞었을 때, 붐빈 밤에서의 오차, 대형 행사장 동의 밤 10시."""
import sys, pathlib
import numpy as np, pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import geo
from forecast import build
HERE = pathlib.Path(__file__).resolve().parent
BASE = ['lag4', 'lag1', 'wd', 'hol', 'eve', 'after', 'month', 'dec', 'res', 'ev_here', 'ev_short', 'ev_near', 'ratio_ly']
full = build()
d = full[full.groupby('dong')['y'].transform('median') >= 3000]
tr = d[(d.date >= '2024-11-01') & (d.date < '2025-11-01')]; te0 = d[d.date >= '2025-11-01']
def fit(X):
    m = HistGradientBoostingRegressor(max_iter=400, learning_rate=0.05, random_state=0)
    m.fit(tr[X], tr['y'] / tr['lag4'].clip(lower=500)); return m
def score(te, pred, name):
    y = te.y; lag = te.lag4; err = (pred - y).abs() / y.abs().clip(lower=500)
    busy = y >= 1.2 * lag; pb = pred >= 1.2 * lag; tp = (busy & pb).sum()
    jn = te.dong == '11110615'
    return dict(name=name, err=round(err.median() * 100, 1), err_busy=round(err[busy].median() * 100, 1),
                prec=round(tp / max(pb.sum(), 1) * 100, 1), rec=round(tp / busy.sum() * 100, 1),
                fa_ratio=round((y[pb & ~busy] / lag[pb & ~busy]).median(), 3) if (pb & ~busy).any() else None,
                jongno_err=round(err[jn].median() * 100, 1), jongno_rec=round((busy & pb & jn).sum() / (busy & jn).sum() * 100, 1),
                jongno_prec=round((busy & pb & jn).sum() / max((pb & jn).sum(), 1) * 100, 1))
rows = []
te = te0.copy()
rows.append(score(te, te.lag4, '지난 4주 같은 요일 평균'))
rule = (te.eve == 1) | (te.dec == 1) | (te.ev_short > 0)   # 상인이 달력과 행사 안내로 아는 밤: 공휴일 전날, 12월, 근처 짧은 저녁 행사
rows.append(score(te, np.where(rule, 1.2 * te.lag4 + 1, te.lag4), '달력·행사 규칙(공휴일 전날, 12월, 저녁 행사)'))
for name, extra in [('달력·행사만 (오후 4시 알림)', []), ('+ 15·16시 인구 (오후 4시 30분 알림)', ['r15', 'r16']),
                    ('+ 18·19시 인구 (오후 7시 30분 알림)', ['r18', 'r19'])]:
    m = fit(BASE + extra); p = m.predict(te[BASE + extra]) * te.lag4.clip(lower=500)
    rows.append(score(te, p, name))
# 운영 때 19시 값은 실시간 도시데이터(장소 단위)로 대신하므로, 시험 기간 r18·r19에 잡음을 섞어 본다
m = fit(BASE + ['r18', 'r19']); rng = np.random.default_rng(0)
for sd in (0.05, 0.10):
    t2 = te.copy(); f = np.exp(rng.normal(0, sd, len(t2)))
    t2['r18'] = t2.r18 * f; t2['r19'] = t2.r19 * f * np.exp(rng.normal(0, sd / 2, len(t2)))
    p = m.predict(t2[BASE + ['r18', 'r19']]) * t2.lag4.clip(lower=500)
    rows.append(score(t2, p, f'19시 신호에 ±{int(sd*100)}% 잡음'))
out = pd.DataFrame(rows); print(out.to_string()); out.to_csv(HERE / 'forecast_variants.csv', index=False)
print('학습 밤', len(tr), '시험 밤', len(te), '동', te.dong.nunique(), '붐빈 밤', int((te.y >= 1.2 * te.lag4).sum()))
# 대형 저녁 행사(행사장 동 추가 인파 5천 명 이상)가 열린 날, 행사장 동의 밤 10시
ee = pd.read_csv(HERE / 'event_effect.csv'); D = geo.dongs()
name2 = {(v['name'], v['gu']): k for k, v in D.items()}
ee['code'] = [name2.get((n, g)) for n, g in zip(ee.dong, ee.gu)]
big = ee[ee.peak_excess >= 5000].dropna(subset=['code']).copy(); big['date'] = pd.to_datetime(big.date)
big = big.drop_duplicates(['code', 'date'])
k = big.merge(full[['dong', 'date', 'y', 'lag4']], left_on=['code', 'date'], right_on=['dong', 'date'])
k = k[k.lag4 >= 1000]   # 주거 동은 22시−4시 값이 0 근처라 비율이 흔들려 뺌
k['ratio'] = k.y / k.lag4.clip(lower=500)
print('대형 행사 동×날짜', len(big), '비교 가능', len(k), '밤 10시 평소 대비 중앙값', round(k.ratio.median(), 3), '20% 넘게 붐빈 비율', round((k.y >= 1.2 * k.lag4).mean(), 3))
# 같은 동들의 행사 없는 날
codes = set(k.code); oth = full[full.dong.isin(codes) & ~full.set_index(['dong', 'date']).index.isin(list(zip(k.code, k.date)))]
oth = oth[(oth.date >= k.date.min()) & (oth.date <= k.date.max()) & (oth.lag4 >= 1000)]   # 행사 표본과 같은 기간
print('같은 동 다른 날 20% 넘게 붐빈 비율', round((oth.y >= 1.2 * oth.lag4).mean(), 3), len(oth))
# 끝난 뒤 1시간 행사장 동 + 이웃 동에 남은 추가 인파
b2 = ee[ee.peak_excess >= 5000].sort_values('peak_excess', ascending=False).drop_duplicates(['dong', 'gu', 'date'])  # 같은 동·같은 날 행사는 한 번만
stay = (b2['ex_end+1'].fillna(0) + b2['nb_end+1'].fillna(0))
print('행사 수', len(b2), '끝난 뒤 1시간 행사장·이웃 동 추가 인파 중앙값', round(stay.median()), '절정 대비', round((stay / b2.peak_excess).median(), 3),
      '행사장 동만', round((b2['ex_end+1'] / b2.peak_excess).median(), 3))
# 시나리오 밤(2025-12-24, 종로1·2·3·4가동)의 알림 시각별 예보
for name, extra in [('16시 30분', ['r15', 'r16']), ('19시 30분', ['r18', 'r19'])]:
    m = fit(BASE + extra)
    for day in ['2025-12-24', '2026-05-16']:
        r = te0[(te0.dong == '11110615') & (te0.date == day)]
        p = float(m.predict(r[BASE + extra])[0] * r.lag4.clip(lower=500).iloc[0])
        print('시나리오', day, name, '평소', round(r.lag4.iloc[0]), '예보', round(p), f'({p / r.lag4.iloc[0] - 1:+.0%})', '실제', round(r.y.iloc[0]), f'오차 {abs(p / r.y.iloc[0] - 1):.1%}')
