"""같은 상권 안에서 분기마다 21~24시 유동인구가 늘면 21~24시 결제 건수도 그만큼 느는지 (2025년 1~4분기, 상권분석서비스)."""
import numpy as np, pandas as pd
s = pd.read_csv('../data/raw/sales_trdar_2025.csv', encoding='cp949', dtype={'상권_코드': str, '기준_년분기_코드': str})
f = pd.read_csv('../data/raw/foot_trdar.csv', encoding='cp949', dtype={'상권_코드': str, '기준_년분기_코드': str})
f = f[f['기준_년분기_코드'].str.startswith('2025')][['기준_년분기_코드', '상권_코드', '시간대_21_24_유동인구_수']]
for ups, name in [(None, '전체 업종'), (['한식음식점'], '한식'), (['호프-간이주점'], '호프·간이주점')]:
    x = s if ups is None else s[s['서비스_업종_코드_명'].isin(ups)]
    p = x.groupby(['기준_년분기_코드', '상권_코드'])['시간대_건수~24_매출_건수'].sum().rename('pay').reset_index()
    m = p.merge(f, on=['기준_년분기_코드', '상권_코드'])
    m = m[(m.pay > 0) & (m['시간대_21_24_유동인구_수'] > 0)]
    m['lp'] = np.log(m.pay); m['lf'] = np.log(m['시간대_21_24_유동인구_수'])
    # 상권 고정효과와 분기 고정효과를 빼고 본 기울기 (상권 안 변화)
    for c in ['lp', 'lf']:
        m[c + 'd'] = m[c] - m.groupby('상권_코드')[c].transform('mean') - m.groupby('기준_년분기_코드')[c].transform('mean') + m[c].mean()
    b = (m.lpd * m.lfd).sum() / (m.lfd ** 2).sum()
    res = m.lpd - b * m.lfd; n = m['상권_코드'].nunique()
    se = np.sqrt((res ** 2).sum() / (len(m) - n - 4) / (m.lfd ** 2).sum())
    # 분기 고정효과 없이 (계절 차이까지 포함)
    for c in ['lp', 'lf']:
        m[c + 'w'] = m[c] - m.groupby('상권_코드')[c].transform('mean')
    b2 = (m.lpw * m.lfw).sum() / (m.lfw ** 2).sum()
    print(name, '상권', n, '관측', len(m), '탄력성(상권·분기 고정)', round(b, 3), 'se', round(se, 3), '탄력성(상권 고정만)', round(b2, 3))
