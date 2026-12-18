"""그림 1: 밤 종류별 '평소보다 20% 넘게 붐빈 밤' 비율 (예보 시험 기간 2025-11~2026-10, 주요 상권 행정동 54곳)."""
import pathlib
import pandas as pd
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib import font_manager
HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE.parent / 'proposal' / 'figures'
font_manager.fontManager.addfont('/System/Library/Fonts/AppleSDGothicNeo.ttc')
plt.rcParams['font.family'] = 'Apple SD Gothic Neo'
te = pd.read_csv(HERE / 'forecast_test_now.csv', parse_dates=['date'])
plain = te[(te.eve == 0) & (te.hol == 0) & (te.dec == 0) & (te.ev_short == 0)]
# 대형 저녁 행사(행사장 동 추가 인파 5천 명 이상)가 열린 날의 행사장 동: forecast_variants.py와 같은 방식
import sys; sys.path.insert(0, str(HERE)); import geo
from forecast import build
full = build(); ee = pd.read_csv(HERE / 'event_effect.csv'); D = geo.dongs(); name2 = {(v['name'], v['gu']): k for k, v in D.items()}
ee['code'] = [name2.get((n, g)) for n, g in zip(ee.dong, ee.gu)]
big = ee[ee.peak_excess >= 5000].dropna(subset=['code']).copy(); big['date'] = pd.to_datetime(big.date); big = big.drop_duplicates(['code', 'date'])
k = big.merge(full[['dong', 'date', 'y', 'lag4']], left_on=['code', 'date'], right_on=['dong', 'date'])
k = k[k.lag4 >= 1000]   # 평소 밤 외부 체류가 1천 명 넘는 동만(주거 동은 22시−4시 값이 0 근처라 비율이 흔들림)
rows = [('평범한 밤', plain.busy.mean(), len(plain)),
        ('12월', te[te.dec == 1].busy.mean(), int((te.dec == 1).sum())),
        ('공휴일 전날', te[te.eve == 1].busy.mean(), int((te.eve == 1).sum())),
        ('대형 저녁 행사 날 행사장 동', (k.y >= 1.2 * k.lag4).mean(), len(k))]
print(rows)
fig, ax = plt.subplots(figsize=(6.4, 2.3), dpi=200)
ink, muted, accent, grid = '#1f2433', '#9aa1b1', '#1d3f8f', '#e6e8ee'
labels = [r[0] for r in rows]; vals = [r[1] * 100 for r in rows]
colors = [muted, muted, muted, accent]
bars = ax.barh(labels, vals, color=colors, height=0.56)
for b, v, r in zip(bars, vals, rows):
    ax.text(v + 0.8, b.get_y() + b.get_height() / 2, f'{v:.0f}%  ({r[2]:,}개 밤)', va='center', fontsize=8.5, color=ink)
ax.set_xlim(0, 85); ax.invert_yaxis()
ax.xaxis.set_visible(False)
for s in ['top', 'right', 'bottom']: ax.spines[s].set_visible(False)
ax.spines['left'].set_color(grid)
ax.tick_params(axis='y', length=0, labelsize=9, colors=ink)
fig.tight_layout()
fig.savefig(OUT / 'fig1_busy_nights.svg'); fig.savefig(OUT / 'fig1_busy_nights.png')
