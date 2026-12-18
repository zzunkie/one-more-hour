"""단기체류 외국인 생활인구: 금·토 밤 10시 시범지 행정동의 외국인 수와 순위 (2025-12, 2026-05, 2026-10)."""
import zipfile, io, pathlib, sys, re
import pandas as pd
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import geo
from event_effect import load_lp
ROOT = pathlib.Path(__file__).resolve().parent.parent
fr = []
for p in sorted((ROOT / 'data' / 'raw' / 'forn').glob('fs_*.zip')):
    z = zipfile.ZipFile(p); b = z.read(z.infolist()[0]).decode('cp949', errors='replace')
    if b[:5000].count('";"') > 10:   # 2026-10 파일은 값 사이가 세미콜론이고 줄 끝에 빈 칸이 더 붙음
        b = re.sub(r'(;"")+\r?\n', '\n', b).replace('";"', '","')
    df = pd.read_csv(io.StringIO(b), dtype=str, usecols=['일자', '시간', '행정동코드', '생활인구합계', '중국', '일본', '미국'])
    fr.append(df)
f = pd.concat(fr); f['행정동코드'] = f['행정동코드'].str.strip(); f['date'] = pd.to_datetime(f['일자']); f['hour'] = f['시간'].astype(int)
for c in ['생활인구합계', '중국', '일본', '미국']: f[c] = pd.to_numeric(f[c], errors='coerce')
f = f[(f.hour == 22) & (f.date.dt.dayofweek.isin([4, 5]))]
g = f.groupby('행정동코드')['생활인구합계'].mean().sort_values(ascending=False)
D = geo.dongs()
print('금·토 22시 서울 단기외국인 평균 합계', round(g.sum()))
top = g.head(12)
for code, v in top.items(): print(code, D.get(code, {}).get('name'), round(v))
for code in ['11110615', '11200690', '11110650']:
    print(code, D.get(code, {}).get('name'), '외국인', round(g.get(code, 0)), '순위', int((g > g.get(code, 0)).sum()) + 1, '/', len(g))
lp = load_lp(); lp = lp[(lp.hour == 22) & lp.date.isin(f.date.unique())]
lpg = lp.groupby('dong')['pop'].mean()
for code in ['11110615', '11200690']:
    print(code, '내국인 22시', round(lpg.get(code, 0)), '외국인 비율', round(g.get(code, 0) / (g.get(code, 0) + lpg.get(code, 0)) * 100, 1))
print('상위 10개 동 비중', round(g.head(10).sum() / g.sum() * 100, 1))
