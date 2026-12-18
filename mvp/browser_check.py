import os
import re
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import sync_playwright


def offline_app():
    import app, city, clubs
    from test_city import fixture

    def offline(place, key, now):
        if os.environ["QA_FIXTURE"] != "1":
            raise TimeoutError()
        observed = now.replace(hour=min(now.hour, 19))
        return city.parse(fixture(place, observed), place, now)

    if os.environ.get("TEST_KST"):
        from datetime import datetime

        instant = datetime.fromisoformat(os.environ["TEST_KST"])
        clubs.now = lambda: instant
    city.fetch = offline
    if os.environ["QA_FIXTURE"] == "1":
        (city.folder / "seoul_key").write_text("Z" * 20)
    return app.app


def browser_options(pw):
    if os.environ.get("CHROMIUM"):
        return dict(executable_path=os.environ["CHROMIUM"])
    if (
        not Path(pw.chromium.executable_path).exists()
        and Path("/Applications/Google Chrome.app").exists()
    ):
        return dict(channel="chrome")
    return {}


@contextmanager
def server(*, fixture=False, at=""):
    cache = Path(__file__).parent / ".qa"
    cache.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=cache) as tmp:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        url = f"http://127.0.0.1:{port}/"
        process = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "browser_check:offline_app",
                "--factory",
                "--host",
                "127.0.0.1",
                "--port",
                str(port),
                "--no-access-log",
                "--timeout-graceful-shutdown",
                "1",
            ],
            cwd=Path(__file__).parent,
            env={
                **os.environ,
                "NIGHT_DB": str(Path(tmp).resolve() / "qa.sqlite"),
                "NIGHT_CITY_DIR": str(Path(tmp).resolve()),
                "NIGHT_SEOUL_KEY": "",
                "QA_FIXTURE": str(int(fixture)),
                "TEST_KST": at,
            },
        )
        try:
            for _ in range(100):
                try:
                    with urllib.request.urlopen(url, timeout=1):
                        break
                except OSError:
                    time.sleep(0.1)
            else:
                raise RuntimeError("Local test server did not start")
            yield url
        finally:
            process.terminate()
            process.wait(timeout=8)


def shot(p, k):
    p.wait_for_timeout(300)
    if os.environ.get("SCREENSHOTS"):
        Path(".qa").mkdir(exist_ok=True)
        p.screenshot(path=".qa/" + k + ".png")
    layout(p, k)


def press(p, q):
    p.locator(q).first.click(timeout=2400)


def expect(p, txt):
    p.get_by_text(txt, exact=False).first.wait_for(timeout=3000)


errors = []
BANNED = (
    "시연 시각",
    "시연용",
    "시연 2/3",
    "세 곳이 모이면 함께 열어요",
    "과거 예보 재생 · 22시와 04시 생활인구 차이",
    "가게명·영업시간은 시연용",
    "시연용 정산입니다",
    "시연용 방문 인증",
)
ROUTES = {
    "": "#stage iframe",
    "merchant": ".decision",
    "map": ".tray",
    "map?en=1": ".tray",
    "district": ".columns",
    "control": "#replay .areas",
}


def layout(p, label):
    for f in p.frames:
        f.evaluate("document.fonts.ready")
        assert f.evaluate(
            "document.documentElement.scrollWidth<=innerWidth && document.body.scrollWidth<=innerWidth"
        ), (label, f.url)
        if f.locator(".app-shell,.tray,.columns").count():
            text = f.locator("body").inner_text()
            assert not any(s in text for s in BANNED), (label, text)
            assert "NaN" not in text and "undefined" not in text


def visible(frame, selector):
    frame.locator(selector).first.wait_for(timeout=4000)
    assert frame.locator(selector).evaluate_all("""els=>els.every(e=>{
       const r=e.getBoundingClientRect();
       return r.top>=0 && r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight && e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
    })"""), (frame.url, selector)


def replay_path(route):
    return route + ("&" if "?" in route else "?") + "replay=1"


def open_screen(b, base, route, width=1280, height=800):
    p = b.new_page(viewport={"width": width, "height": height})
    p.context.on("weberror", lambda e: errors.append(str(e.error)))
    p.context.route(
        "**/*", lambda r: r.continue_() if r.request.url.startswith(base) else r.abort()
    )
    p.goto(base + replay_path(route))
    p.locator(ROUTES[route]).first.wait_for(timeout=5500)
    if route == "":
        p.frame_locator('iframe[title="사장님 앱"]').locator(".decision").wait_for(
            timeout=4000
        )
    p.set_default_timeout(4500)
    return p


def dual(p):
    left = p.frame(url=re.compile("/merchant"))
    right = p.frame(url=re.compile("/map"))
    visible(left, ".decision .cta")
    visible(right, ".tray")
    for frame in (left, right):
        assert frame.evaluate(
            "document.documentElement.scrollHeight<=innerHeight && !scrollY"
        ), frame.url
    assert p.evaluate(
        "Array.from(document.querySelectorAll('.phone')).every(el=>el.getBoundingClientRect().bottom<=innerHeight)"
    )
    return left, right


def regression():
    with server() as base, sync_playwright() as pw:
        b = pw.chromium.launch(**browser_options(pw))
        pages = {route: open_screen(b, base, route) for route in ROUTES}
        p, m, q, en, d, c = pages.values()
        for route, page in pages.items():
            for w, h in [(390, 844), (1280, 800)]:
                page.set_viewport_size(dict(width=w, height=h))
                page.wait_for_timeout(160)
                layout(page, (route, w, h))
                if route:
                    shot(
                        page,
                        route.replace("?en=1", "-en")
                        + (
                            "-desktop"
                            if w == 1280 and route.startswith(("merchant", "map"))
                            else "-mobile"
                            if w == 390 and route in ("control", "district")
                            else ""
                        ),
                    )
        print("6 routes x 2 sizes, no overflow or demo copy PASS", flush=True)
        p.set_viewport_size(dict(width=702, height=837))
        shot(p, "compact")
        dual(p)
        p.set_viewport_size(dict(width=1280, height=800))
        p.frame_locator('iframe[title="손님 지도"]').locator(".tray").wait_for()
        left, right = dual(p)
        shot(p, "dual-ready")
        start = time.monotonic()
        press(left, "[data-do=join]")
        expect(right, "열린 가게 3곳")
        expect(en, "Dalbit Kitchen")
        print(
            "join to independent EN map",
            round(time.monotonic() - start, 3),
            "s",
            flush=True,
        )
        assert not re.search("[가-힣]", en.locator("body").inner_text())
        for w, h in [(702, 837), (1280, 800), (1440, 900)]:
            p.set_viewport_size(dict(width=w, height=h))
            p.wait_for_timeout(900)
            left, right = dual(p)
            assert right.locator(".shops button").count() == 3
            visible(right, ".shops button")
            visible(right, ".marker b")
            shot(p, {702: "dual-tablet", 1280: "dual", 1440: "dual-large"}[w])
        q.set_viewport_size(dict(width=390, height=844))
        shot(q, "map-open")
        press(q, "[data-do=plus]")
        pin = q.locator(".marker").first
        before = pin.bounding_box()
        q.mouse.move(54, 375)
        q.mouse.down()
        q.mouse.move(96, 393, steps=6)
        q.mouse.up()
        assert abs(pin.bounding_box()["x"] - before["x"]) > 20
        press(q, "[data-do=center]")
        press(m, "[data-do=shutdown]")
        press(m, "#confirm")
        expect(en, "2 of 3")
        press(c, "[data-do=validation]")
        expect(c, "20,075건")
        assert all(
            v in c.locator("dialog").inner_text() for v in ("56 / 61", "56 / 77")
        )
        layout(c, "validation")
        press(c, "dialog [data-do=close]")
        for key, label, value, pct in [
            ("jongno-hanbok", "종로한복축제", "39,348", "+17.1"),
            ("jongno-quiet", "한산한 평일", "26,078", "-3.5"),
        ]:
            c.select_option("#scenario", key)
            for page in (m, q, d, left, right):
                expect(page, label)
            expect(m, value)
            expect(m, pct)
            expect(d, value)
            for page in pages.values():
                layout(page, key)
        press(m, "[data-do=cost]")
        m.fill("input[name=people]", "2")
        expect(m, "53,500")
        press(m, "form button")
        expect(m, "53,500")
        press(c, "[data-area=seongsu]")
        expect(en, "Eve of Labor Day")
        press(m, "[data-do=join]")
        expect(en, "Seongsu Table")
        press(en, ".marker")
        assert en.locator("dialog .shops button").count() == 3
        press(en, "dialog .shops button:nth-child(2)")
        expect(en, "Evening Soba")
        press(c, "[data-area=jongno]")
        expect(q, "한산한 평일")
        press(c, "[data-mode=live]")
        for page in (m, q, d, left, right):
            expect(page, "오늘 실시간")
        expect(c, "샘플을 불러오지 못했습니다")
        for page in pages.values():
            layout(page, "live")
        if c.locator('[data-time="1170"]').is_enabled():
            press(c, '[data-time="1170"]')
        else:
            press(c, '[data-time="990"]')
            expect(c, "지정 시각")
            press(c, '[data-time="1170"]')
        expect(q, "0 / 3곳")
        for i in range(3):
            m.select_option("#store", str(i))
            press(m, "[data-do=join]")
            if i < 2:
                expect(q, f"{i + 1} / 3곳")
        expect(q, "열린 가게 3곳")
        press(c, '[data-time="1320"]')
        q.locator(".maptitle time", has_text="22:00").wait_for(timeout=4000)
        press(q, ".shops button")
        with q.expect_popup() as popup:
            press(q, "dialog a")
        v = popup.value
        for _ in range(2):
            press(v, "[data-do=visit]")
            expect(v, "방문 인증 완료")
            layout(v, "visit")
            v.reload()
        v.close()
        press(c, '[data-time="1350"]')
        expect(en, "1 open until")
        press(c, '[data-time="1980"]')
        expect(m, "어젯밤 매출 기록하기")
        press(m, "[data-page=report]")
        m.fill("input[name=sales]", "100000")
        m.fill("input[name=count]", "2")
        press(m, "#reportForm button")
        expect(m, "저장 완료")
        expect(m, "11,850")
        expect(d, "2건 · 100,000원")
        expect(d, "QR 0건 · 노트북 1건")
        layout(m, "report")
        press(c, "[data-do=clock]")
        expect(c, "한국 표준시")
        p.locator("[data-do=clock][disabled]").wait_for(state="attached")
        press(p, "[data-do=drawer]")
        press(p, "[data-mode=history]")
        for page in (q, c, d):
            expect(page, "연등행렬")
        press(c, "[data-mode=live]")
        expect(d, "오늘 실시간")
        expect(d, "2건 · 100,000원")
        print(
            "dual, SSE scenarios, offline live, signups, deduplicated visits, settlement, restore PASS",
            flush=True,
        )
        b.close()
    with server(fixture=True) as base, sync_playwright() as pw:
        b = pw.chromium.launch(**browser_options(pw))
        c = open_screen(b, base, "control")
        p = open_screen(b, base, "")
        press(c, "[data-mode=live]")
        left = p.frame(url=re.compile("/merchant"))
        right = p.frame(url=re.compile("/map"))
        expect(left, "신한카드")
        expect(right, "3,000~3,500명")
        dual(p)
        layout(p, "observations")
        for frame in (left, right):
            press(frame, "[data-do=conditions]")
            expect(frame, "골목 음악회")
            expect(frame, "한식")
            press(frame, "dialog [data-do=close]")
        press(c, "[data-area=seongsu]")
        expect(right, "성수카페거리")
        assert not errors, errors
        print("city fixture, JS errors 0 PASS", flush=True)
        b.close()


if __name__ == "__main__":
    regression()
