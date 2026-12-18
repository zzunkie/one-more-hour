"""앱 동네(예상 손님 자료가 있는 곳)별 금·토 22시 단기체류 외국인(OA-23018) 수, 생활인구 대비 비율, 상위 국적 3개 → mvp/static/foreign.json.

실행: analysis/.venv/bin/python analysis/foreign_area.py [평균에 쓸 달 YYYYMM ...]
필요: data/raw/forn/fs_YYYYMM.zip, data/raw/admdong_20260701.geojson,
      비율용 내국인 캐시 analysis/cache/lp250_YYYYMM.parquet(analysis/prep_lp.py로 만듦).
"""
import io, json, pathlib, re, sys, zipfile
import pandas as pd
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import geo

ROOT = pathlib.Path(__file__).resolve().parent.parent
FORN = ROOT / 'data' / 'raw' / 'forn'
CACHE = ROOT / 'analysis' / 'cache'
OUT = ROOT / 'mvp' / 'static' / 'foreign.json'
# 예상 손님 자료(상권 결제와 카카오맵 영업시간)가 있는 동네(mvp/static/area/estimate.json, build_night.py가 만듦)
AREAS = json.loads((ROOT / 'mvp' / 'static' / 'area' / 'estimate.json').read_text())
MONTHS = sys.argv[1:] or ['202609', '202610', '202611']
DEMO_DATE, DEMO_AREA, HOUR = '2026-05-16', 'POI116', 22
NOT_NATION = {'일자', '시간', '행정동코드', '생활인구합계', '기타'}


def read_month(ym):
    """한 달 zip의 모든 CSV(달 하나짜리든 하루 하나씩이든)를 읽어 22시 행만 남깁니다.
    값 '*'는 소수라 공개하지 않은 칸이므로 0이 아닌 빈 값(NaN)으로 둡니다."""
    z = zipfile.ZipFile(FORN / f'fs_{ym}.zip'); parts = []
    for info in z.infolist():
        b = z.read(info).decode('cp949', errors='replace')
        if b[:5000].count('";"') > 10:   # 2026-09 이후 일별 파일: 세미콜론 구분, 줄 끝에 빈 칸이 더 붙음
            b = re.sub(r'(;"")+\r?\n', '\n', b).replace('";"', '","')
        parts.append(pd.read_csv(io.StringIO(b), dtype=str))
    f = pd.concat(parts, ignore_index=True)
    f.columns = [c.strip().strip('"') for c in f.columns]
    f['행정동코드'] = f['행정동코드'].str.strip()
    f['date'] = pd.to_datetime(f['일자'], format='%Y%m%d'); f['hour'] = f['시간'].astype(int)
    f = f[f.hour == HOUR].copy()
    for c in [c for c in f.columns if c not in ('일자', '시간', '행정동코드', 'date', 'hour')]:
        f[c] = pd.to_numeric(f[c].replace('*', pd.NA), errors='coerce')
    return f


def load_lp(dates):
    ps = [CACHE / f'lp250_{d:%Y%m}.parquet' for d in sorted({pd.Timestamp(x).to_period('M').to_timestamp() for x in dates})]
    ps = [p for p in ps if p.exists()]
    if not ps:
        return None
    lp = pd.concat([pd.read_parquet(p) for p in ps], ignore_index=True).drop_duplicates(['date', 'hour', 'dong'])
    return lp[(lp.hour == HOUR) & lp.date.isin(dates)]


def top3(rows, nations):
    m = rows[nations].mean(skipna=True).dropna().sort_values(ascending=False)
    return [[k, round(float(v))] for k, v in m.head(3).items()]


def summarize(f, codes, lp):
    """f: 22시 행(금·토만 고른 것). codes: 동네 → 행정동코드. 비율 분모는 외국인 + 내국인 생활인구(foreign_night.py와 같음)."""
    nations = [c for c in f.columns if c not in NOT_NATION and c not in ('date', 'hour')]
    g = f.groupby('행정동코드')['생활인구합계'].mean()
    lpg = lp.groupby('dong')['pop'].mean() if lp is not None else None
    lp_dates = set(lp.date) if lp is not None else set()
    full_lp = lp is not None and set(f.date) <= lp_dates
    out = {}
    for poi, code in codes.items():
        rows = f[f['행정동코드'] == code]; n = g.get(code)
        share = None
        if full_lp and n is not None and code in lpg:
            share = round(float(n / (n + lpg[code])), 4)
        out[poi] = {'code': code, 'fri_sat_22': None if n is None else round(float(n)), 'share': share,
                    'nights': int(rows.date.nunique()), 'top': top3(rows, nations)}
    seoul = f.groupby('date')['생활인구합계'].sum().mean()
    return out, round(float(seoul))


def main():
    D = geo.dongs()
    centers = json.load(open(ROOT / 'mvp' / 'static' / 'centers.json'))
    places = json.load(open(ROOT / 'mvp' / 'places.json'))
    codes = {p: geo.dong_at(centers[p][1], centers[p][0]) for p in AREAS}

    data = {ym: read_month(ym) for ym in sorted(set(MONTHS) | {'202605'})}
    fs = lambda f: f[f.date.dt.day_of_week.isin([4, 5])]
    recent = fs(pd.concat([data[m] for m in MONTHS], ignore_index=True))
    lp = load_lp(sorted(set(recent.date)))
    areas, seoul = summarize(recent, codes, lp)
    for p in AREAS:
        areas[p] = {'name': places[p] if isinstance(places[p], str) else places[p].get('name', p),
                    'dong': D[codes[p]]['name'], **areas[p]}

    # 달별 값(검산·발표용)
    by_month = {}
    for m in MONTHS:
        mf = fs(data[m]); ml = load_lp(sorted(set(mf.date)))
        a, s = summarize(mf, codes, ml)
        by_month[f'{m[:4]}-{m[4:]}'] = {'seoul_fri_sat_22': s, 'nights': int(mf.date.nunique()),
                                        'areas': {p: {k: a[p][k] for k in ('fri_sat_22', 'share')} for p in AREAS}}

    # 체험판 날짜 하루
    day = data['202605'][data['202605'].date == DEMO_DATE]
    dl = load_lp([pd.Timestamp(DEMO_DATE)])
    da, ds = summarize(day, {DEMO_AREA: codes[DEMO_AREA]}, dl)
    demo = {'date': DEMO_DATE, 'area': DEMO_AREA, 'dong': D[codes[DEMO_AREA]]['name'],
            'n': da[DEMO_AREA]['fri_sat_22'], 'share': da[DEMO_AREA]['share'], 'top': da[DEMO_AREA]['top'],
            'seoul': ds}

    out = {'meta': {'source': '서울시 단기체류 외국인 생활인구(OA-23018)', 'credit': '출처: 서울특별시·KT, 서울시 통신데이터',
                    'definition': '90일 미만 체류 목적으로 입국해 해외 통신사 로밍을 쓰는 외국인, KT 로밍데이터로 추계',
                    'months': [f'{m[:4]}-{m[4:]}' for m in MONTHS], 'hour': HOUR, 'days': '금·토',
                    'value': '해당 시각 행정동 단기체류 외국인 추계 인구, 금·토 밤 평균',
                    'share': '단기체류 외국인 / (단기체류 외국인 + 내국인 생활인구 OA-23016), 내국인 자료가 없는 달은 null',
                    'top': "국적별 평균 상위 3개('기타' 제외, 소수 비공개 '*' 값은 빈 값으로 두고 평균)"},
           'seoul_fri_sat_22': seoul, 'areas': areas, 'by_month': by_month, 'demo': demo}
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n')
    print(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
