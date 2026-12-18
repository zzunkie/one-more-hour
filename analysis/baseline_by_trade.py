"""세부 업종별 '평소 밤 결제' 기준선이 얼마나 안정적인지 본다 (2025년 1~4분기, 서울시 상권분석서비스).

앱의 예상 손님은 2025년 네 분기의 21~24시 결제 건수를 점포 수와 요일로 나눈 '평소' 값에서 출발한다.
한 분기를 빼고 나머지 세 분기 평균으로 그 분기의 점포당 하루 21~24시 결제를 맞혀 보고, 상대 오차의 중앙값을 업종별로 센다.
같은 방법으로 요일별 하루치(요일 비중으로 나눈 값)도 따로 본다.

사용: python3 baseline_by_trade.py 추정매출.csv 점포.csv [결과.json]
대상: 네 분기 모두 같은 업종 점포가 5곳 이상이고 21~24시 결제가 있는 상권
결과.json을 주면 앱 계산 창에 쓰는 업종별·요일별 오차 중앙값을 적는다(mvp/static/trade_check.json).
"""
import csv
import io
import json
import statistics
import sys
from collections import defaultdict
from datetime import date, timedelta

TRADES = {
    "한식음식점": "한식", "중식음식점": "중식", "일식음식점": "일식", "양식음식점": "양식",
    "분식전문점": "분식", "치킨전문점": "치킨", "패스트푸드점": "패스트푸드",
    "호프-간이주점": "호프·주점", "커피-음료": "커피·음료", "제과점": "빵·디저트",
    "일반의류": "옷가게", "화장품": "화장품", "신발": "신발", "가방": "가방", "문구": "문구·소품", "서적": "책방",
    "노래방": "노래방", "PC방": "PC방", "당구장": "당구장", "골프연습장": "골프연습장",
}
MIN_STORES = 5


def rows(path):
    with open(path, "rb") as f:
        yield from csv.DictReader(io.TextIOWrapper(f, encoding="cp949"))


DAYS = ["월요일", "화요일", "수요일", "목요일", "금요일", "토요일", "일요일"]


def quarter_days(q):
    """분기 코드(20251)의 날짜 수와 요일별 날짜 수(0=월)"""
    y, n = int(q[:4]), int(q[4])
    d, end = date(y, 3 * n - 2, 1), date(y + (n == 4), (3 * n) % 12 + 1, 1)
    days, week = 0, [0] * 7
    while d < end:
        days += 1
        week[d.weekday()] += 1
        d += timedelta(days=1)
    return days, week


def main():
    sales_csv, store_csv = sys.argv[1], sys.argv[2]
    stores = {}
    for r in rows(store_csv):
        if r["stdr_yyqu_cd"].startswith("2025") and r["svc_induty_cd_nm"] in TRADES:
            stores[(r["trdar_cd"], r["svc_induty_cd_nm"], r["stdr_yyqu_cd"])] = float(r["similr_induty_stor_co"] or 0)
    per = defaultdict(dict)  # (상권, 업종) -> {분기: (하루, 토요일)}
    for r in rows(sales_csv):
        q, t, k = r["기준_년분기_코드"], r["상권_코드"], r["서비스_업종_코드_명"]
        if not q.startswith("2025") or k not in TRADES:
            continue
        n = stores.get((t, k, q), 0)
        night, total = float(r["시간대_건수~24_매출_건수"] or 0), float(r["당월_매출_건수"] or 0)
        if n < MIN_STORES or night <= 0 or total <= 0:
            continue
        days, week = quarter_days(q)
        # 앱과 같이 21~24시 결제를 그 요일 결제 비중으로 나눠 요일별 하루치를 만든다
        by_day = [night * float(r[DAYS[i] + "_매출_건수"] or 0) / total / n / week[i] for i in range(7)]
        per[(t, k)][q] = [night / n / days] + by_day
    out = defaultdict(lambda: ([[] for _ in range(8)], set()))
    for (t, k), qs in per.items():
        if len(qs) < 4:
            continue
        for q, now in qs.items():
            rest = [v for p, v in qs.items() if p != q]
            errs, names = out[k]
            for i in range(8):
                guess = sum(v[i] for v in rest) / 3
                if now[i] > 0:
                    errs[i].append(abs(guess - now[i]) / now[i])
            names.add(t)
    result = {}
    print("업종\t상권 수\t하루 오차 중앙값\t토요일 오차 중앙값")
    for k in TRADES:
        if k in out:
            errs, names = out[k]
            med = [round(statistics.median(e) * 100, 1) for e in errs]
            result[k] = {"trdar": len(names), "all": med[0], "week": med[1:]}
            print(f"{TRADES[k]}\t{len(names)}\t{med[0]}%\t{med[6]}%")
    if len(sys.argv) > 3:
        meta = {"source": "서울시 상권분석서비스 추정매출·점포 2025년 1~4분기", "method": "한 분기를 나머지 세 분기 평균으로 맞힌 점포당 하루 21~24시 결제의 상대 오차 중앙값(%)", "min_stores": MIN_STORES}
        with open(sys.argv[3], "w") as f:
            json.dump({"meta": meta, "trades": result}, f, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
