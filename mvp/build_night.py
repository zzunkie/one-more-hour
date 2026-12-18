#!/usr/bin/env python3
"""동네별 밤 손님 추정 자료를 만든다.

서울시 상권분석서비스 추정매출(OA-15572)과 점포(OA-15577)의 2025년 네 분기에서
동네 중심 300m 안 상권의 업종별 저녁(17~21시)·밤(21~24시) 결제 건수와 점포 수를 요일별 하루 값으로 바꾸고,
collect_shops.py로 모은 카카오맵 영업시간에서 시각별로 문을 연 가게 비율을 센다.

사용: python3 build_night.py 추정매출.csv 점포.csv POI116 POI068 ...
결과: static/area/<장소코드>.json
"""
import csv
import io
import json
import math
import sys
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
AREA_CSV = HERE.parent / "analysis" / "trdar_area.csv"
RADIUS = 300
YEAR = "2025"
GROUP = {
    "한식음식점": "food",
    "중식음식점": "food",
    "일식음식점": "food",
    "양식음식점": "food",
    "분식전문점": "food",
    "치킨전문점": "food",
    "패스트푸드점": "food",
    "호프-간이주점": "bar",
    "커피-음료": "cafe",
    "제과점": "cafe",
    "일반의류": "shop",
    "화장품": "shop",
    "신발": "shop",
    "가방": "shop",
    "문구": "shop",
    "서적": "shop",
    "노래방": "culture",
    "PC방": "culture",
    "당구장": "culture",
    "골프연습장": "culture",
}
KINDS = ("food", "bar", "cafe", "shop", "culture")
# 카카오맵 업종 이름으로 상권분석서비스 세부 업종을 맞춘다. 맞춘 가게가 충분하면 세부 업종의 영업시간 비율을 따로 쓴다.
KAKAO_SUB = {
    "노래방": "노래방",
    "코인노래방": "노래방",
    "PC방": "PC방",
    "게임방,PC방": "PC방",
    "당구장": "당구장",
    "당구장,포켓볼": "당구장",
    "당구": "당구장",
    "골프연습장": "골프연습장",
    "스크린골프장": "골프연습장",
    "의류판매": "일반의류",
    "화장품": "화장품",
    "신발": "신발",
    "가방": "가방",
    "문구,사무용품": "문구",
    "서점": "서적",
    "도서": "서적",
}
MIN_KNOWN = 10
DAYS = ["월요일", "화요일", "수요일", "목요일", "금요일", "토요일", "일요일"]
# 업종 손님층: 하루 전체 결제 건수의 성별·연령대 비중(상권분석서비스는 시간대와 교차하지 않는다)
AGES = ["10", "20", "30", "40", "50", "60_이상"]
WHO = ["남성_매출_건수", "여성_매출_건수"] + [f"연령대_{a}_매출_건수" for a in AGES]
# 17시부터 다음 날 06시 전까지(24~29시는 자정 넘긴 같은 밤)
HOURS = range(17, 30)


def dist(a, b):
    dy = (a[0] - b[0]) * 111320
    dx = (a[1] - b[1]) * 111320 * math.cos(math.radians(a[0]))
    return math.hypot(dx, dy)


def rows(path):
    with open(path, "rb") as f:
        yield from csv.DictReader(io.TextIOWrapper(f, encoding="cp949"))


def weekday_counts(year):
    d, out = date(int(year), 1, 1), Counter()
    while d.year == int(year):
        out[d.weekday()] += 1
        d += timedelta(days=1)
    return out


def main():
    sales_csv, store_csv, codes = sys.argv[1], sys.argv[2], sys.argv[3:]
    centers = json.loads((HERE / "static" / "centers.json").read_text())
    places = json.loads((HERE / "places.json").read_text())
    areas = list(csv.DictReader(AREA_CSV.open(encoding="utf-8")))
    # 동네 중심 300m 안에 중심점이 있는 상권. 전통시장은 업종 구성이 달라 뺀다.
    pick = {}
    for code in codes:
        c = centers[code]
        # 300m 안에 상권 중심점이 없으면(홍대처럼 상권이 넓은 곳) 600m까지 넓힌다
        for radius in (RADIUS, RADIUS * 2):
            near = [r for r in areas if r["TRDAR_SE_1"] != "전통시장" and dist(c, (float(r["lat"]), float(r["lon"]))) <= radius]
            if near:
                break
        pick[code] = {r["TRDAR_CD"]: r["TRDAR_CD_N"] for r in near}
    # 한 상권이 여러 동네 반경에 걸치면 그 동네 모두에 넣는다
    owner = defaultdict(list)
    for code, ts in pick.items():
        for t in ts:
            owner[t].append(code)

    sales = defaultdict(Counter)
    for r in rows(sales_csv):
        if r["기준_년분기_코드"].startswith(YEAR) and r["상권_코드"] in owner and r["서비스_업종_코드_명"] in GROUP:
            # 업종 묶음(음식점·술집·카페)과 세부 업종(한식음식점 등)을 함께 모은다
            for key in [k for c in owner[r["상권_코드"]] for k in ((c, GROUP[r["서비스_업종_코드_명"]]), (c, r["서비스_업종_코드_명"]))]:
              s = sales[key]
              for k in ["당월_매출_건수", "시간대_건수~21_매출_건수", "시간대_건수~24_매출_건수", "시간대_17~21_매출_금액", "시간대_21~24_매출_금액", "시간대_건수~06_매출_건수", "시간대_00~06_매출_금액"] + [d + "_매출_건수" for d in DAYS] + WHO:
                s[k] += float(r[k] or 0)
    stores = defaultdict(Counter)
    for r in rows(store_csv):
        if r["stdr_yyqu_cd"].startswith(YEAR) and r["trdar_cd"] in owner and r["svc_induty_cd_nm"] in GROUP:
            for key in [k for c in owner[r["trdar_cd"]] for k in ((c, GROUP[r["svc_induty_cd_nm"]]), (c, r["svc_induty_cd_nm"]))]:
                stores[key][r["stdr_yyqu_cd"]] += float(r["similr_induty_stor_co"] or 0)

    days = weekday_counts(YEAR)

    def open_rows(mine):
        """요일별로 영업시간이 있는 가게 수와, 각 시각(30분)에 문을 연 비율"""
        open_share, known = [], []
        for i in range(7):
            with_hours = [x for x in mine if str(i) in x["hours"]]
            known.append(len(with_hours))
            row = {}
            for h in HOURS:
                t = h * 60 + 30
                # 자정 넘긴 시각은 그 요일 영업이 1440분을 넘겨 이어지거나(카카오 형식), 다음 날 영업이 그 시각을 덮으면 연 것으로 본다
                nxt = str((i + 1) % 7)
                n = sum(
                    1
                    for x in with_hours
                    if (x["hours"][str(i)] and x["hours"][str(i)][0] <= t < x["hours"][str(i)][1])
                    or (t >= 1440 and x["hours"].get(nxt) and x["hours"][nxt][0] <= t - 1440 < x["hours"][nxt][1])
                )
                row[h] = round(n / len(with_hours), 3) if with_hours else None
            open_share.append(row)
        return open_share, known

    def sub_of(shop):
        for name in reversed(shop.get("cat") or []):
            if name in KAKAO_SUB:
                return KAKAO_SUB[name]
        return None

    def late_of(s):
        """자정 넘긴 같은 밤(요일 i의 밤 → 다음 날 00~06시) 하루 결제. 상권분석서비스는 달력 날짜 기준이라 다음 요일 값을 쓴다."""
        out = []
        for i in range(7):
            j = (i + 1) % 7
            share = s[DAYS[j] + "_매출_건수"] / s["당월_매출_건수"]
            out.append(round(s["시간대_건수~06_매출_건수"] * share / days[j], 1))
        return out

    def per_day(s, q):
        """요일별 하루 결제 = 시간대 결제 × 그 요일 결제 비중 ÷ 그해 그 요일 수"""
        evening, night = [], []
        for i, d in enumerate(DAYS):
            share = s[d + "_매출_건수"] / s["당월_매출_건수"]
            evening.append(round(s["시간대_건수~21_매출_건수"] * share / days[i], 1))
            night.append(round(s["시간대_건수~24_매출_건수"] * share / days[i], 1))
        return {
            "stores": round(sum(q.values()) / len(q), 1),
            "evening": evening,
            "night": night,
            "late": late_of(s),
            "ticket_night": round(s["시간대_21~24_매출_금액"] / s["시간대_건수~24_매출_건수"]) if s["시간대_건수~24_매출_건수"] else None,
            "ticket_late": round(s["시간대_00~06_매출_금액"] / s["시간대_건수~06_매출_건수"]) if s["시간대_건수~06_매출_건수"] else None,
            "who": who_of(s),
        }

    def who_of(s):
        """결제 건수의 성별·연령대 비중(%)"""
        sex, age = s["남성_매출_건수"] + s["여성_매출_건수"], sum(s[f"연령대_{a}_매출_건수"] for a in AGES)
        if not sex or not age:
            return None
        return {
            "male": round(s["남성_매출_건수"] / sex * 100, 1),
            "female": round(s["여성_매출_건수"] / sex * 100, 1),
            "ages": {a[:2]: round(s[f"연령대_{a}_매출_건수"] / age * 100, 1) for a in AGES},
        }
    # 동네 안에 같은 세부 업종 가게가 적으면, 모은 모든 동네의 같은 업종 영업시간을 합쳐 쓴다(노래방은 어디서나 늦게 닫는다)
    files = {f.stem: json.loads(f.read_text()) for f in sorted((HERE / "static" / "shops").glob("*.json"))}
    every = {c: d["shops"] for c, d in files.items()}
    latest = max((d["collected"] for d in files.values() if d.get("collected")), default=None)
    pooled = {}
    for name in set(KAKAO_SUB.values()):
        found = {c: [x for x in shops if sub_of(x) == name] for c, shops in every.items()}
        rows_, known_ = open_rows([x for xs in found.values() for x in xs])
        if min(known_) >= MIN_KNOWN:
            pooled[name] = {"open": rows_, "kakao": {"total": sum(map(len, found.values())), "known": known_, "areas": sum(1 for xs in found.values() if xs)}}
    # 카카오맵 가게 자료를 아직 모으지 못한 동네는 모은 모든 동네의 같은 업종 묶음 영업시간을 합쳐 쓴다
    pooled_kind = {}
    for kind in KINDS:
        found = {c: [x for x in shops if x["kind"] == kind] for c, shops in every.items()}
        rows_, known_ = open_rows([x for xs in found.values() for x in xs])
        pooled_kind[kind] = {"open": rows_, "kakao": {"total": sum(map(len, found.values())), "known": known_, "areas": sum(1 for xs in found.values() if xs)}}

    for code in codes:
        own_file = HERE / "static" / "shops" / f"{code}.json"
        shops = json.loads(own_file.read_text()) if own_file.exists() else None
        kinds = {}
        for kind in KINDS:
            s = sales.get((code, kind))
            q = stores.get((code, kind))
            if not s or not q or not s["당월_매출_건수"]:
                continue
            n_stores = sum(q.values()) / len(q)
            # 요일별 하루 결제 = 시간대 결제 × 그 요일 결제 비중 ÷ 그해 그 요일 수
            evening, night = [], []
            for i, d in enumerate(DAYS):
                share = s[d + "_매출_건수"] / s["당월_매출_건수"]
                evening.append(round(s["시간대_건수~21_매출_건수"] * share / days[i], 1))
                night.append(round(s["시간대_건수~24_매출_건수"] * share / days[i], 1))
            mine = [x for x in shops["shops"] if x["kind"] == kind] if shops else []
            if shops:
                open_share, known = open_rows(mine)
                kakao = {"total": len(mine), "known": known}
            else:
                open_share, kakao = pooled_kind[kind]["open"], pooled_kind[kind]["kakao"]
                known = kakao["known"]
            # 상점과 문화·여가는 묶음 비율을 쓰지 않으므로(seoul.js STRICT) 묶음 영업시간 표본 수를 따지지 않는다
            strict = kind in ("shop", "culture")
            if min(known) < MIN_KNOWN and not strict:
                continue
            sub = {}
            for name, g in GROUP.items():
                ss, qq = sales.get((code, name)), stores.get((code, name))
                if g == kind and ss and qq and ss["당월_매출_건수"] and sum(qq.values()) / len(qq) >= 3:
                    sub[name] = per_day(ss, qq)
                    own, own_known = open_rows([x for x in mine if sub_of(x) == name])
                    if min(own_known) >= MIN_KNOWN:
                        sub[name]["open"] = own
                        sub[name]["kakao"] = {"total": sum(1 for x in mine if sub_of(x) == name), "known": own_known}
                    elif name in pooled:
                        sub[name].update(pooled[name])
            # 세부 업종 영업시간이 하나도 없어도 남긴다: 앱이 '영업시간이 적어서'와 '결제 통계가 없어서'를 가려 알린다
            kinds[kind] = {
                "sub": sub,
                "stores": round(n_stores, 1),
                "evening": evening,
                "night": night,
                "late": late_of(s),
                "ticket_evening": round(s["시간대_17~21_매출_금액"] / s["시간대_건수~21_매출_건수"]) if s["시간대_건수~21_매출_건수"] else None,
                "ticket_night": round(s["시간대_21~24_매출_금액"] / s["시간대_건수~24_매출_건수"]) if s["시간대_건수~24_매출_건수"] else None,
                "ticket_late": round(s["시간대_00~06_매출_금액"] / s["시간대_건수~06_매출_건수"]) if s["시간대_건수~06_매출_건수"] else None,
                "open": open_share,
                "kakao": kakao,
            }
        out = {
            "area": code,
            "place": places.get(code),
            "year": YEAR,
            "trdar": [{"code": k, "name": v} for k, v in pick[code].items()],
            "collected": shops["collected"] if shops else latest,
            "radius": shops["radius"] if shops else None,
            # 이 동네 가게 영업시간을 모으지 못해 다른 동네 것을 합쳐 쓴 경우
            "pooled": not shops,
            "kinds": kinds,
        }
        path = HERE / "static" / "area" / f"{code}.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
        print(code, places.get(code), list(pick[code].values()))
        for kind, v in kinds.items():
            sat = v["open"][5]
            print(f"  {kind}: 점포 {v['stores']}, 토요일 밤 결제 {v['night'][5]}건, 토 문 연 비율 21시 {sat[21]} 22시 {sat[22]} 23시 {sat[23]} (영업시간 {v['kakao']['known'][5]}/{v['kakao']['total']})")
            for name, x in v["sub"].items():
                print(f"    {name}: 점포 {x['stores']}, 토 밤 {x['night'][5]}건" + (f", 세부 업종 영업시간 {x['kakao']['known'][5]}곳" + (f"(동네 {x['kakao']['areas']}곳 합침)" if "areas" in x["kakao"] else "") + f" 토 22시 {x['open'][5][22]}" if "open" in x else ""))
    # 손님 지도에서 고를 수 있는 동네: 상권 자료와 카카오맵 가게 자료가 모두 있는 곳
    ready = sorted(p.stem for p in (HERE / "static" / "area").glob("POI*.json") if (HERE / "static" / "shops" / p.name).exists())
    (HERE / "static" / "area" / "index.json").write_text(json.dumps(ready))
    # 사장님 앱에서 고를 수 있는 동네: 예상 손님을 낼 상권 자료가 있는 곳(영업시간은 다른 동네 것을 합쳐 쓸 수 있다)
    estimate = sorted(p.stem for p in (HERE / "static" / "area").glob("POI*.json") if json.loads(p.read_text())["kinds"])
    (HERE / "static" / "area" / "estimate.json").write_text(json.dumps(estimate))


if __name__ == "__main__":
    main()
