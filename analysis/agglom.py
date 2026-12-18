# 같은 상권 안에 호프·주점이 몇 곳 모였는지와 점포당 21~24시 매출의 관계 (2025년, 상권분석서비스)
# 밤 유동인구(21~24시 길단위 유동인구)를 함께 넣어 '사람이 많아서'를 덜어낸다.
import pandas as pd, numpy as np
st = pd.read_csv('../data/raw/store_trdar_2025.csv', encoding='cp949', dtype={'trdar_cd': str})
s = pd.read_csv('../data/raw/sales_trdar_2025.csv', encoding='cp949', dtype={'상권_코드': str})
f = pd.read_csv('../data/raw/foot_trdar.csv', encoding='cp949', dtype={'상권_코드': str, '기준_년분기_코드': str})
f = f[f['기준_년분기_코드'].str.startswith('2025')]
UP = ['호프-간이주점']
a = st[st['svc_induty_cd_nm'].isin(UP)].groupby('trdar_cd')['stor_co'].mean().rename('stores')
b = s[s['서비스_업종_코드_명'].isin(UP)].groupby('상권_코드')[['시간대_21~24_매출_금액', '시간대_건수~24_매출_건수']].sum() / 4
b.columns = ['late_amt', 'late_cnt']
foot = f.groupby('상권_코드')['시간대_21_24_유동인구_수'].mean().rename('foot')
m = pd.concat([a, b, foot], axis=1, join='inner').dropna()
m = m[(m.stores >= 1) & (m.late_amt > 0) & (m.foot > 0)]
m['per_store'] = m.late_amt / m.stores
m['grp'] = pd.cut(m.stores, [0, 5, 10, 20, 1000], labels=['1~5', '6~10', '11~20', '21+'])
print(len(m))
print(m.groupby('grp', observed=True).agg(n=('stores', 'size'), per_store=('per_store', 'median'), foot=('foot', 'median')).round(0))
# 로그 회귀: log(점포당 밤 매출) ~ log(점포 수) + log(밤 유동인구)
X = np.column_stack([np.ones(len(m)), np.log(m.stores), np.log(m.foot)])
y = np.log(m.per_store)
beta, *_ = np.linalg.lstsq(X, y, rcond=None)
res = y - X @ beta
sig = np.sqrt(res @ res / (len(m) - 3) * np.diag(np.linalg.inv(X.T @ X)))
print('beta', beta.round(3), 'se', sig.round(3))
# 밤 유동인구가 비슷한 상권끼리(5분위) 묶어 비교
m['fq'] = pd.qcut(m.foot, 5, labels=False)
t = m.groupby(['fq', 'grp'], observed=True)['per_store'].median().unstack().round(-4) / 1e4
print(t)
