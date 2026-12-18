"""음식점 전체(한식·중식·일식·양식·분식·치킨·호프 등 외식업)로 본 집적과 점포당 21~24시 매출 (2025년, 밤 유동인구 5분위 안 비교)."""
import pandas as pd, numpy as np
st = pd.read_csv('../data/raw/store_trdar_2025.csv', encoding='cp949', dtype={'trdar_cd': str})
s = pd.read_csv('../data/raw/sales_trdar_2025.csv', encoding='cp949', dtype={'상권_코드': str})
f = pd.read_csv('../data/raw/foot_trdar.csv', encoding='cp949', dtype={'상권_코드': str, '기준_년분기_코드': str})
f = f[f['기준_년분기_코드'].str.startswith('2025')]
FOOD = ['한식음식점', '중식음식점', '일식음식점', '양식음식점', '제과점', '패스트푸드점', '치킨전문점', '분식전문점', '호프-간이주점']
for ups, nm in [(FOOD, '음식점 전체'), (['한식음식점'], '한식')]:
    a = st[st.svc_induty_cd_nm.isin(ups)].groupby(['stdr_yyqu_cd', 'trdar_cd']).stor_co.sum().groupby('trdar_cd').mean().rename('stores')
    b = s[s['서비스_업종_코드_명'].isin(ups)].groupby('상권_코드')['시간대_21~24_매출_금액'].sum().div(4).rename('late')
    foot = f.groupby('상권_코드')['시간대_21_24_유동인구_수'].mean().rename('foot')
    m = pd.concat([a, b, foot], axis=1, join='inner').dropna(); m = m[(m.stores > 0) & (m.late > 0) & (m.foot > 0)]
    m['ps'] = m.late / m.stores
    q = m.stores.quantile([.2, .8]).values
    m['grp'] = np.where(m.stores <= q[0], 'low', np.where(m.stores >= q[1], 'high', 'mid'))
    m['fq'] = pd.qcut(m.foot, 5, labels=False)
    t = m.groupby(['fq', 'grp']).ps.median().unstack()
    X = np.column_stack([np.ones(len(m)), np.log(m.stores), np.log(m.foot)]); y = np.log(m.ps)
    beta = np.linalg.lstsq(X, y, rcond=None)[0]
    print(nm, '상권', len(m), '하위 20% 점포 수 ≤', q[0], '상위 20% ≥', q[1], '분위별 배율', (t['high'] / t['low']).round(2).tolist(), '탄력성', round(beta[1], 3))
