"""생활인구(250m 집계, 행정동·시간) 월별 zip을 작은 parquet로 줄입니다.
남기는 칸: 일자, 시간, 행정동코드, 총인구, 20~39세 인구."""
import sys, zipfile, io, pathlib
import pandas as pd
RAW = pathlib.Path(__file__).resolve().parent.parent / 'data' / 'raw'
OUT = pathlib.Path(__file__).resolve().parent / 'cache'
OUT.mkdir(exist_ok=True)
for z in sorted(RAW.glob('lp250_*.zip')):
    out = OUT / (z.stem + '.parquet')
    if out.exists():
        continue
    zf = zipfile.ZipFile(z)
    parts = []
    for info in zf.infolist():
        text = zf.read(info).decode('cp949', errors='replace')
        if text[:5000].count('";"') > 10:
            text = text.replace('";"', '","')
        parts.append(pd.read_csv(io.StringIO(text), dtype=str))
    df = pd.concat(parts, ignore_index=True)
    df.columns = [c.strip().strip('"') for c in df.columns]
    df['행정동코드'] = df['행정동코드'].str.strip()
    young = [c for c in df.columns if any(k in c for k in ['20~24', '25~29', '30~34', '35~39'])]
    small = pd.DataFrame({
        'date': pd.to_datetime(df['일자'], format='%Y%m%d'),
        'hour': df['시간'].astype(int).astype('int8'),
        'dong': df['행정동코드'],
        'pop': pd.to_numeric(df['생활인구합계'], errors='coerce').astype('float32'),
        'young': df[young].apply(pd.to_numeric, errors='coerce').sum(axis=1).astype('float32'),
    })
    small.to_parquet(out)
    print(out.name, len(small), small['date'].min().date(), small['date'].max().date(), small['dong'].nunique())
