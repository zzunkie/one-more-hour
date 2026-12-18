#!/usr/bin/env python3
"""카카오맵 장소 정보에서 동네 중심 반경 안의 가게와 요일별 영업시간을 모은다.

사용: python3 collect_shops.py POI116=익선동 POI068=성수동2가 ...
      python3 collect_shops.py --more POI116=익선동 ...   (상점·문화·여가을 더해 기존 파일에 합친다)
결과: static/shops/<장소코드>.json
"""
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
RADIUS = 300
WAIT = 0.6
DAYS = "월화수목금토일"
WORDS = ("음식점", "술집", "카페")
MORE = ("옷가게", "소품샵", "화장품", "서점", "노래방", "PC방", "당구장", "방탈출", "공방", "볼링장")
HERE = Path(__file__).resolve().parent
KST = timezone(timedelta(hours=9))


def get(url, headers):
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, **headers})
            with urllib.request.urlopen(req, timeout=15) as r:
                return json.load(r)
        except Exception as e:  # 잠깐 막히면 쉬었다가 다시 묻는다
            print("  retry", attempt + 1, url[:80], str(e)[:80], flush=True)
            time.sleep(3 * (attempt + 1))
    return None


def dist(a, b):
    dy = (a[0] - b[0]) * 111320
    dx = (a[1] - b[1]) * 111320 * math.cos(math.radians(a[0]))
    return math.hypot(dx, dy)


def search(keyword, center, words):
    found = {}
    for word in words:
        empty = 0
        for page in range(1, 41):
            q = urllib.parse.urlencode({"q": f"{keyword} {word}", "msFlag": "A", "sort": "2", "page": page})
            d = get("https://search.map.kakao.com/mapsearch/map.daum?" + q, {"Referer": "https://map.kakao.com/"})
            time.sleep(WAIT)
            places = (d or {}).get("place") or []
            if not places:
                break
            inside = 0
            for p in places:
                try:
                    at = (float(p["lat"]), float(p["lon"]))
                except (KeyError, TypeError, ValueError):
                    continue
                if dist(center, at) <= RADIUS:
                    inside += 1
                    found.setdefault(p["confirmid"], p)
            empty = empty + 1 if inside == 0 else 0
            if empty >= 4 and len(found):
                break
        print(f"  {keyword} {word}: 누적 {len(found)}곳", flush=True)
    return found


def minutes(text):
    h, m = text.split(":")
    return int(h) * 60 + int(m)


def hours_of(open_hours):
    """요일(0=월)별 [여는 시각, 닫는 시각] 분. 휴무는 None, 정보가 없는 요일은 빠진다."""
    out = {}
    for period in (open_hours or {}).get("week_from_today", {}).get("week_periods", []) or []:
        for day in period.get("days", []) or []:
            label = day.get("day_of_the_week_desc") or ""
            if not label or label[0] not in DAYS:
                continue
            idx = DAYS.index(label[0])
            if day.get("off_days_desc"):
                out[idx] = None
                continue
            text = (day.get("on_days") or {}).get("start_end_time_desc") or ""
            if "24시간" in text:
                out[idx] = [0, 1440]
                continue
            m = re.match(r"\s*(\d{1,2}:\d{2})\s*~\s*(\d{1,2}:\d{2})", text)
            if not m:
                continue
            a, b = minutes(m.group(1)), minutes(m.group(2))
            if b <= a:
                b += 1440
            last = None
            for t in (day.get("on_days") or {}).get("break_times_desc") or []:
                lm = re.search(r"(\d{1,2}:\d{2})\s*라스트\s*오더", t)
                if lm:
                    last = minutes(lm.group(1))
                    if last < a:
                        last += 1440
            out[idx] = [a, b] + ([last] if last else [])
    return out


def kind_of(cat):
    names = [cat.get(k) or "" for k in ("name1", "name2", "name3", "name4")]
    if "카페" in names:
        return "cafe"
    if "술집" in names:
        return "bar"
    if names[0] == "음식점":
        return "food"
    # 앱의 업종 선택지(상점, 문화·여가)에 맞춘다. 편의점·병원처럼 밤 연장과 관계없는 곳은 뺀다.
    if names[1] in ("여가시설", "미술,공예", "공연장,연극극장", "전시관") or names[0] == "스포츠,레저" or "방탈출카페" in names:
        return "culture"
    if names[0] == "가정,생활" and names[1] in ("패션", "생활용품점", "화장품", "서점", "문구,사무용품", "인테리어용품", "선물,기념품", "액세서리"):
        return "shop"
    # 화장품 가게는 미용실과 같은 '미용' 아래에 있어 세 번째 이름으로 가린다
    if names[0] == "가정,생활" and names[2] == "화장품":
        return "shop"
    if names[0] == "문화,예술" and names[1] == "도서":
        return "shop"
    return None


def detail(pid):
    return get(
        f"https://place-api.map.kakao.com/places/panel3/{pid}",
        {"pf": "web", "Referer": "https://place.map.kakao.com/", "Origin": "https://place.map.kakao.com"},
    )


def menu_of(j, fallback):
    items = (((j or {}).get("menu") or {}).get("menus") or {}).get("items") or []
    for it in items:
        name = (it.get("name") or "").strip()
        if 1 < len(name) <= 16 and not name.isdigit():
            return name
    return fallback


def collect(code, keyword, centers, places, more=False):
    center = tuple(centers[code])
    path = HERE / "static" / "shops" / f"{code}.json"
    print(f"{code} {places.get(code)} ({keyword}){' 상점·문화' if more else ''}", flush=True)
    old = json.loads(path.read_text()) if more and path.exists() else None
    have = {s["id"] for s in old["shops"]} if old else set()
    found = {k: v for k, v in search(keyword, center, MORE if more else WORDS).items() if k not in have}
    shops = list(old["shops"]) if old else []
    for i, (pid, p) in enumerate(sorted(found.items())):
        j = detail(pid)
        time.sleep(WAIT)
        summary = (j or {}).get("summary") or {}
        cat = summary.get("category") or {}
        kind = kind_of(cat) if cat else ("cafe" if "카페" in (p.get("cate_name_depth2") or "") else "food")
        if more and kind not in ("shop", "culture"):
            continue
        if kind is None:
            continue
        img = (p.get("img") or "").replace("http://", "https://")
        shops.append(
            {
                "id": pid,
                "name": p.get("name"),
                "kind": kind,
                "cat": [cat.get(k) for k in ("name1", "name2", "name3", "name4") if cat.get(k)],
                "type": cat.get("name3") or cat.get("name2") or p.get("last_cate_name") or "",
                "menu": menu_of(j, cat.get("name3") or p.get("last_cate_name") or ""),
                "address": p.get("new_address") or p.get("address") or "",
                "lat": round(float(p["lat"]), 6),
                "lon": round(float(p["lon"]), 6),
                "img": img if img.startswith("https://") else "",
                "hours": hours_of((j or {}).get("open_hours")),
                "ok": j is not None,
            }
        )
        if (i + 1) % 25 == 0:
            print(f"  상세 {i + 1}/{len(found)}", flush=True)
    with_hours = sum(1 for s in shops if s["hours"])
    out = {
        "area": code,
        "place": places.get(code),
        "center": list(center),
        "radius": RADIUS,
        "collected": old["collected"] if old else datetime.now(KST).strftime("%Y-%m-%dT%H:%M+09:00"),
        **({"collected_more": datetime.now(KST).strftime("%Y-%m-%dT%H:%M+09:00")} if more else {}),
        "source": "카카오맵 장소 정보",
        "total": len(shops),
        "with_hours": with_hours,
        "shops": shops,
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    print(f"  저장 {path.name}: {len(shops)}곳, 영업시간 있음 {with_hours}곳", flush=True)


def main():
    centers = json.loads((HERE / "static" / "centers.json").read_text())
    places = json.loads((HERE / "places.json").read_text())
    more = "--more" in sys.argv
    for arg in (a for a in sys.argv[1:] if a != "--more"):
        code, keyword = arg.split("=", 1)
        collect(code, keyword, centers, places, more)


if __name__ == "__main__":
    main()
