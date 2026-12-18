"""야간 행사 날, 행사장 행정동과 이웃 행정동의 시간대별 생활인구를 평소(같은 달 같은 요일 중앙값)와 비교합니다."""
import io, re, sys, pathlib
import pandas as pd
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import geo
ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / 'analysis' / 'cache'

def load_lp():
    lp = pd.concat([pd.read_parquet(p) for p in sorted(CACHE.glob('lp250_*.parquet'))], ignore_index=True)
    return lp.drop_duplicates(['date', 'hour', 'dong'])

def load_events():
    raw = open(ROOT / 'data' / 'raw' / 'events.csv', 'rb').read().decode('cp949', errors='replace')
    e = pd.read_csv(io.StringIO(raw))
    e['s'] = pd.to_datetime(e['시작일'], errors='coerce'); e['t'] = pd.to_datetime(e['종료일'], errors='coerce')
    return e

TIME = re.compile(r'(\d{1,2})\s*[:시]\s*(\d{2})?\s*(?:분)?\s*[~\-]\s*(\d{1,2})\s*[:시]')

def parse_hours(s):
    m = TIME.search(str(s))
    if not m:
        return None
    a, b = int(m.group(1)), int(m.group(3))
    return (a, b) if 0 <= a < b <= 24 else None

def baseline(lp):
    lp = lp.copy(); lp['ym'] = lp['date'].dt.to_period('M'); lp['wd'] = lp['date'].dt.weekday
    return {d: g for d, g in lp.groupby('dong')}

def effect(lpb, dong, day, hours):
    """dong의 day 하루 시간대별 (실제, 평소) 표. 평소는 같은 달 같은 요일의 다른 날 중앙값이고,
    그 동에서 다른 저녁 행사가 열린 날은 평소 계산에서 뺍니다."""
    ym = day.to_period('M'); wd = day.weekday()
    g = lpb[dong]; sub = g[(g['ym'] == ym) & (g['wd'] == wd)]
    skip = EVENT_DAYS.get(dong, set()) | {day}
    base = sub[~sub['date'].isin(skip)].groupby('hour')['pop'].median()
    act = sub[sub['date'] == day].set_index('hour')['pop']
    return pd.DataFrame({'act': act, 'base': base}).loc[hours]

EVENT_DAYS = {}

def run(min_peak=3000):
    raw = load_lp(); have = set(raw['date'].dt.to_period('M').unique()); lp = baseline(raw)
    e = load_events(); nb = geo.neighbors(); D = geo.dongs()
    e = e[e['분류'].str.contains('축제|콘서트|기타', na=False) & ((e['t'] - e['s']).dt.days <= 2)].copy()
    e['dong'] = [geo.dong_at(float(x), float(y)) if pd.notna(pd.to_numeric(x, errors='coerce')) and pd.notna(pd.to_numeric(y, errors='coerce')) else None
                 for x, y in zip(e['경도(X좌표)'], e['위도(Y좌표)'])]
    for _, r in e.dropna(subset=['dong']).iterrows():
        for day in pd.date_range(r['s'], r['t']):
            EVENT_DAYS.setdefault(r['dong'], set()).add(day)
    rows = []
    for _, r in e.iterrows():
        hrs = parse_hours(r['행사시간'])
        if not hrs or hrs[1] < 20 or pd.isna(r['경도(X좌표)']):
            continue
        try:
            dong = geo.dong_at(float(r['경도(X좌표)']), float(r['위도(Y좌표)']))
        except ValueError:
            continue
        if dong is None:
            continue
        for day in pd.date_range(r['s'], r['t']):
            if day.to_period('M') not in have:
                continue
            a, b = hrs; hours = list(range(max(a, 12), min(b + 3, 24)))
            ev = effect(lp, dong, day, hours)
            if ev['act'].isna().any() or ev['base'].isna().any():
                continue
            ex = ev['act'] - ev['base']
            peak_h = ex.loc[[h for h in hours if h < b]].idxmax(); peak = ex.loc[peak_h]
            if peak < min_peak:
                continue
            nsum = {}
            for h in [b - 1, b, b + 1, b + 2]:
                if h > 23:
                    continue
                tot = 0
                for n in nb[dong]:
                    en = effect(lp, n, day, [h])
                    tot += float((en['act'] - en['base']).iloc[0])
                nsum[h] = tot
            rows.append({'event': r['공연/행사명'], 'date': day.date(), 'wd': day.day_name()[:3], 'end': b, 'dong': D[dong]['name'], 'gu': D[dong]['gu'],
                         'peak_h': peak_h, 'peak_excess': round(peak), 'base_peak': round(ev['base'].loc[peak_h]),
                         'ex_end+1': round(ex.get(b, float('nan'))) if b in ex.index else None,
                         'ex_end+2': round(ex.get(b + 1, float('nan'))) if b + 1 in ex.index else None,
                         'nb_end-1': round(nsum.get(b - 1, 0)), 'nb_end+1': round(nsum.get(b, 0)), 'nb_end+2': round(nsum.get(b + 1, 0)) if b + 1 in nsum else None})
    return pd.DataFrame(rows)

if __name__ == '__main__':
    df = run()
    df.to_csv(ROOT / 'analysis' / 'event_effect.csv', index=False)
    pd.set_option('display.width', 250)
    print(df.sort_values('peak_excess', ascending=False).to_string())
