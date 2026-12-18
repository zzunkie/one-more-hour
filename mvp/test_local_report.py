"""자치구 상권 보고서 프런트(static/local-report.js) 독립 브라우저 테스트.

python test_local_report.py  — 격리 uvicorn(:18756, NIGHT_DB=.qa/)을 띄우고
Playwright route로 /api/places·/api/streets·/api/club-stats fixture를 공급한다.
fixture는 이 테스트 안에서만 존재한다. 스크린샷은 .qa/local-report-*.png.
"""

import csv as csv_parser
import json
import os
import subprocess
import sys
import time
import urllib.request
from datetime import date, timedelta
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
QA = HERE / ".qa"
PORT = 18756
BASE = f"http://127.0.0.1:{PORT}"
TODAY = date(2026, 12, 18)
PLACES = {"POI004": "이태원 관광특구", "POI014": "익선동", "POI021": "성수카페거리"}

HOST = """<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<link rel="stylesheet" href="/static/style.css"><link rel="stylesheet" href="/static/weekly.css">
<link rel="stylesheet" href="/static/shop.css"><link rel="stylesheet" href="/static/visitor.css">
<link rel="stylesheet" href="/static/district.css"><link rel="stylesheet" href="/static/studio.css">
</head><body><div id="root"></div><dialog id="sheet"></dialog><div role="status" id="notice"></div>
<script type="module">document.body.className="local-report";await import("/static/local-report.js");</script>
</body></html>"""


def stats_fixture():
    days = []
    streets = [("POI004", "이태원 우사단길"), ("POI014", "익선 수표로"), ("POI021", "성수 연무장길")]
    for back in range(0, 56):
        d = (TODAY - timedelta(days=back)).isoformat()
        for i, (area, title) in enumerate(streets):
            if (back + i) % 4 == 3:
                continue
            joined = 3 + (back * 7 + i * 3) % 5
            operated = joined - (back + i) % 3 if (back + i) % 5 else 2
            reported = min(operated, 2 + (back + i) % 3)
            orders = 40 + (56 - back) * (3 + i) + (back % 7) * 11
            days.append(
                {
                    "day": d, "area": area, "title": title, "joined": joined,
                    "confirmed": operated >= 3, "operated": operated,
                    "visits": orders * 2 + 15, "reported": reported, "orders": orders,
                    "sales": orders * 23000 if reported >= 3 else None,
                    "covered": max(0, reported - 1),
                }
            )
    return {"day": TODAY.isoformat(), "minute": 1335, "days": days}


def streets_fixture(minute=1335):
    shop = lambda i, name, last: {  # noqa: E731
        "id": f"{i:016x}", "name": name, "menu": "하이볼", "address": f"서울 용산구 {i}", "last": last,
        "start": 1290 if i == 1 else 1320, "end": 1440 if i == 1 else 1380, "mode": "solo" if i == 1 else "group"}
    return {
        "day": TODAY.isoformat(), "minute": minute,
        "streets": [
            {"id": "a1b2c3d4e5f60718", "area": "POI004", "title": "이태원 우사단길",
             "shops": [shop(1, "=CMD 바", 1410), shop(2, "오렌지 포차", 1360), shop(3, "지난 가게", 1330)]},
            {"id": "0918f7e6d5c4b3a2", "area": "POI021", "title": "성수 연무장길",
             "shops": [shop(4, "연무장 비스트로", 1370), shop(5, "성수, \"심야\"", 1380), shop(6, "골목 와인", 1350)]},
        ],
    }


def wait_up():
    for _ in range(60):
        try:
            urllib.request.urlopen(BASE + "/static/local-report.js", timeout=1)
            return
        except Exception:
            time.sleep(0.2)
    raise SystemExit("server did not start")


def browser(p):
    exe = str(next((Path.home() / "Library/Caches/ms-playwright/chromium_headless_shell-1234").rglob("chrome-headless-shell")))
    return p.chromium.launch(headless=True, executable_path=exe)


def page_with(b, *, stats, streets, places=PLACES, viewport=(1440, 1000), fail=False):
    ctx = b.new_context(viewport={"width": viewport[0], "height": viewport[1]}, accept_downloads=True,
                        device_scale_factor=2 if viewport[0] < 600 else 1)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route(BASE + "/qa/local-report", lambda r: r.fulfill(body=HOST, content_type="text/html"))
    body = {"/api/places": places, "/api/streets": streets, "/api/club-stats": stats}
    for path, data in body.items():
        page.route(BASE + path, (lambda d: lambda r: r.fulfill(status=503, body="{}") if fail else r.fulfill(json=d))(data))
    page.goto(BASE + "/qa/local-report")
    page.wait_for_selector(".lr-body, .lr-empty")
    page.evaluate("document.fonts.ready")
    return ctx, page, errors


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("ok ·", msg)


def no_overflow(page, label):
    w = page.evaluate("[document.documentElement.scrollWidth, innerWidth]")
    check(w[0] <= w[1], f"{label}: 가로 스크롤 없음 {w}")


def run():
    stats, streets = stats_fixture(), streets_fixture()
    with sync_playwright() as p:
        b = browser(p)

        # 1. 데스크톱 기본 4주
        ctx, page, errors = page_with(b, stats=stats, streets=streets)
        check(page.locator(".lr-kpi").count() == 6, "KPI 6개")
        kpi = page.locator(".lr-kpi", has_text="매출 기록률").inner_text()
        check("64%" in kpi and "연장 241건 중 기록 154건" in kpi, f"매출 기록률 칸 ({kpi!r})")
        check(page.locator(".lr-bar").count() == 28, "4주 = 28일 막대 (오늘 제외)")
        check(page.locator(".lr-prev").count() == 1, "직전 기간 비교선")
        check("지난 가게" not in page.inner_text(".lr-today") and page.locator(".lr-streets li").count() == 2,
              "last 지난 점포 필터")
        font = page.evaluate("getComputedStyle(document.querySelector('.lr-kpi-value b')).fontFamily")
        check("Outfit" in font, f"숫자 Outfit ({font})")
        bg = page.evaluate("getComputedStyle(document.body).backgroundColor")
        check(bg == "rgb(255, 255, 255)", "본문 흰 배경 (기존 navy 미누수)")
        check(page.locator("img[src='/static/art/wordmark.svg']").count() == 1, "브랜드 wordmark 1회")
        page.screenshot(path=str(QA / "local-report-desktop.png"), full_page=True)
        page.hover(".lr-bar:nth-of-type(20)")
        check(page.locator(".lr-tip").is_visible(), "차트 hover 툴팁")
        no_overflow(page, "desktop")

        # 단축키: 기간·지표·지역·상세
        page.locator("body").click(position={"x": 5, "y": 5})
        page.keyboard.press("1")
        check(page.locator(".lr-bar").count() == 7, "단축키 1 → 7일")
        page.keyboard.press("3")
        check(page.locator(".lr-bar").count() == 56 and page.locator(".lr-prev").count() == 0, "단축키 3 → 8주, 비교선 없음")
        page.keyboard.press("2")
        page.keyboard.press("m")
        check(page.locator(".lr-tabs [aria-selected=true]").inner_text() == "QR 방문", "단축키 M 지표 전환")
        page.keyboard.press("]")
        check("이태원" in page.inner_text(".lr-period strong"), "단축키 ] 지역 전환")
        check("range=4w" in page.url and "area=POI004" in page.url, "URL에 필터 유지")
        page.keyboard.press("[")
        page.locator(".lr-bar").nth(26).click()
        check(page.locator(".lr-detail table").is_visible(), "막대 클릭 → 상세 표")
        rows = page.locator(".lr-detail tbody tr").count()
        check(1 <= rows <= 3, f"선택 날짜 행만 ({rows})")
        page.screenshot(path=str(QA / "local-report-detail.png"), full_page=True)

        # 매출 최소 공유
        txt = page.inner_text(".lr-kpis")
        check("3곳 미만" in txt, "sales:null 행 제외 표시")
        page.locator(".lr-tabs button", has_text="연장 매출").click()
        check(page.locator(".lr-lock").count() > 0, "비공개 매출일 표식")

        # 파트너 내보내기
        with page.expect_download() as d:
            page.locator(".lr-today .lr-export button", has_text="CSV").click()
        csv = Path(d.value.path()).read_text(encoding="utf-8-sig")
        lines = csv.strip().splitlines()
        check(lines[0] == "street_id,area,street,shop_id,name,menu,address,last,start,end,mode", "CSV 헤더")
        exported = {r["shop_id"]: r for r in csv_parser.DictReader(lines)}
        one = exported[f"{1:016x}"]
        check([one[k] for k in ("start","last","end","mode")] == ["21:30","23:30","24:00","solo"], "단독 연장과 자정 마감")
        check(len(lines) == 1 + 5, "확정·영업중 점포만 5곳")
        check("'=CMD" in csv and '"성수, ""심야"""' in csv, "CSV 수식 주입·따옴표 이스케이프")
        check("sales" not in csv and "code" not in csv.split("\n")[0], "CSV에 매출·초대코드 없음")
        with page.expect_download() as d:
            page.locator(".lr-today .lr-export button", has_text="JSON").click()
        js = json.loads(Path(d.value.path()).read_text())
        check(len(js["shops"]) == 5 and set(js["shops"][0]) == {"street_id", "area", "street", "shop_id", "name", "menu", "address", "last", "start", "end", "mode"},
              "JSON 필드 최소화")
        two = next(r for r in js['shops'] if r['shop_id'] == f"{2:016x}")
        check([two[k] for k in ("start","last","end","mode")] == ["22:00","22:40","23:00","group"], "공동 연장과 개별 마지막 주문")

        # 인쇄 A4 1장
        page.emulate_media(media="print")
        pdf = page.pdf(format="A4", prefer_css_page_size=True, print_background=True)
        pages = pdf.count(b"/Type /Page") - pdf.count(b"/Type /Pages")
        check(pages == 1, f"인쇄 A4 1장 ({pages})")
        (QA / "local-report-print.pdf").write_bytes(pdf)
        page.set_viewport_size({"width": 794, "height": 1123})
        page.screenshot(path=str(QA / "local-report-print.png"), full_page=True)
        check(not errors, f"JS 오류 없음 {errors}")
        ctx.close()

        # 2. 모바일
        ctx, page, errors = page_with(b, stats=stats, streets=streets, viewport=(390, 844))
        no_overflow(page, "mobile")
        page.screenshot(path=str(QA / "local-report-mobile.png"), full_page=True)
        page.keyboard.press("d")
        no_overflow(page, "mobile detail")
        check(not errors, "모바일 JS 오류 없음")
        ctx.close()

        # 23시가 지나도 마지막 주문을 받는 단독 가게는 유지한다.
        ctx, page, errors = page_with(b, stats=stats, streets=streets_fixture(1385))
        check(page.locator(".lr-streets li").count() == 1 and "24:00" in page.inner_text(".lr-today"), "23시 이후 자정 마감 점포 유지")
        ctx.close()
        # 3. 모두 주문 마감
        ctx, page, errors = page_with(b, stats={"day": TODAY.isoformat(), "minute": 1410, "days": []},
                                      streets=streets_fixture(1410))
        check(page.locator(".lr-kpi").count() == 0 and page.locator(".lr-empty").count() == 1, "통계 없으면 빈 화면, 가짜 수치 없음")
        check(page.locator(".lr-streets li").count() == 0 and "끝났어요" in page.inner_text(".lr-today"), "마지막 주문 시각이 되면 미노출")
        check(page.locator(".lr-today .lr-export button:disabled").count() == 2, "빈 상태 내보내기 비활성")
        page.screenshot(path=str(QA / "local-report-empty.png"), full_page=True)
        ctx.close()

        # 4. API 실패
        ctx, page, errors = page_with(b, stats=stats, streets=streets, fail=True)
        check("불러오지 못했어요" in page.inner_text(".lr"), "API 오류 상태")
        ctx.close()

        # 5. 순수 함수
        ctx, page, _ = page_with(b, stats=stats, streets=streets)
        r = page.evaluate("""async () => { const m = await import('/static/local-report.js');
          const rows = [{day:'2026-12-17',area:'A',title:'t',joined:4,confirmed:true,operated:3,visits:10,reported:2,orders:5,sales:null,covered:1},
                        {day:'2026-12-17',area:'B',title:'u',joined:3,confirmed:true,operated:3,visits:2,reported:3,orders:7,sales:70000,covered:3},
                        {day:'2026-12-16',area:'A',title:'t',joined:3,confirmed:false,operated:2,visits:1,reported:0,orders:0,sales:null,covered:0}];
          const s = m.summarize(rows); const w = m.windowOf('2026-12-18', 7);
          return {s: {...s}, w, ser: m.series(rows, w, 'sales').slice(-2), ch: [m.change(12,10), m.change(1,0), m.change(0,0)],
                  live: m.liveShops([{area:'A',shops:[{last:1380},{last:1330}]}], 1381).length,
                  night: m.liveShops([{area:'A',shops:[{last:1530},{last:1380}]}], 1470).map((x) => x.shops.length),
                  times: [m.hhmm(1530), m.hhmm(1440), m.hhmm(1380)], wall: m.wallClock('2026-12-18', 1470)};}""")
        s = r["s"]
        check(s["jointDays"] == 1 and s["orders"] == 12 and s["sales"] == 70000 and s["hiddenRows"] == 1, "summarize 집계")
        check(r["w"] == {"start": "2026-12-11", "end": "2026-12-17"}, "기간은 어제까지 완료된 밤")
        check(r["ser"][1]["hidden"] and r["ser"][1]["value"] == 70000 and r["ser"][0]["value"] == 0, "매출 series 비공개 분리")
        check(abs(r["ch"][0] - 0.2) < 1e-9 and r["ch"][1] is None and r["ch"][2] == 0, "변화율")
        check(r["live"] == 0 and s["eveningShare"] is None, "23시 이후 0, 18시 비중 null")
        check(r["night"] == [1] and r["times"] == ["01:30", "24:00", "23:00"], "자정 넘긴 영업은 01:30처럼 접어 씀")
        check(r["wall"] == {"day": "2026-12-19", "minute": 30}, "밤 날짜 1470분은 다음 날 00:30")
        ctx.close()
        b.close()


if __name__ == "__main__":
    QA.mkdir(exist_ok=True)
    env = dict(os.environ, NIGHT_DB=str(QA / "local-report.sqlite"))
    server = subprocess.Popen([sys.executable, "-m", "uvicorn", "app:app", "--port", str(PORT), "--host", "127.0.0.1"],
                              cwd=HERE, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        wait_up()
        run()
        print("ALL PASS")
    finally:
        server.terminate()
        server.wait(10)
