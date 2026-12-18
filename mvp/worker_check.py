"""Run against a disposable local HTTPS Wrangler instance, never production."""

import io
import re
import sys
from urllib.parse import parse_qs, urlsplit

import zxingcpp
from PIL import Image
from playwright.sync_api import expect, sync_playwright

from browser_check import ROUTES, browser_options, layout, replay_path


def verify(port):
    base = f"https://127.0.0.1:{int(port)}/"
    errors = []

    def context(mobile=False):
        ctx = browser.new_context(
            base_url=base,
            ignore_https_errors=True,
            viewport={"width": 390, "height": 844}
            if mobile
            else {"width": 1280, "height": 800},
            is_mobile=mobile,
            has_touch=mobile,
        )
        ctx.set_default_timeout(6000)
        ctx.on("weberror", lambda e: errors.append(type(e.error).__name__))
        ctx.on(
            "console",
            lambda msg: errors.append(msg.type) if msg.type == "error" else None,
        )
        ctx.on(
            "request",
            lambda req: (
                errors.append("SSE") if req.url.endswith("/api/events") else None
            ),
        )
        return ctx

    def screen(ctx, path):
        page = ctx.new_page()
        res = page.goto(base + replay_path(path))
        assert res.status == 200 and res.headers["cache-control"] == "no-store"
        page.locator(ROUTES[path]).first.wait_for()
        if not path:
            page.frame_locator("iframe").first.locator(".decision").wait_for()
        layout(page, path)
        return page

    def cookie(ctx):
        (entry,) = [c for c in ctx.cookies() if c["name"] == "night_room"]
        assert entry["httpOnly"] and entry["secure"] and entry["sameSite"] == "Lax"
        assert re.fullmatch("[a-f0-9]{16}", entry["value"])
        return entry["value"]

    def state(ctx):
        data = ctx.request.get("/api/state").json()
        assert data["transport"] == "poll"
        return data

    def night(ctx):
        return state(ctx)["nights"]["jongno"]

    with sync_playwright() as pw:
        browser = pw.chromium.launch(**browser_options(pw))
        a, b, phone = context(), context(), context(True)
        one, two = screen(a, ""), screen(b, "")
        room = cookie(a)
        assert room != cookie(b) and night(a)["run"] != night(b)["run"]
        left = one.frame_locator('iframe[title="사장님 앱"]')
        right = one.frame_locator('iframe[title="손님 지도"]')
        other = two.frame_locator('iframe[title="손님 지도"]')
        expect(other.locator(".tray h3")).to_contain_text("2 / 3")
        left.locator("[data-do=join]").click()
        expect(right.locator(".map.lit .marker")).to_have_count(3, timeout=1200)
        assert night(a)["confirmed"] and not night(b)["confirmed"]
        assert len(a.request.get("/api/open/jongno").json()["shops"]) == 3
        assert not b.request.get("/api/open/jongno").json()["shops"]
        print("Independent room cookies, immediate iframe sync and map isolation PASS")

        control = screen(a, "control")
        expect(control.locator("#lanStatus")).to_have_text("QR 체크인 사용 가능")
        expect(control.locator("#lanToggle")).to_be_hidden()
        for mode in ["start", "stop"]:
            assert a.request.post("/api/lan/" + mode).json() == {
                "enabled": True,
                "public": True,
                "seconds": 0,
                "url": base + "checkin",
            }
        control.locator('[data-time="1320"]').click()
        expect(right.locator(".maptitle time")).to_have_text("22:00")
        right.locator('.shops [data-shop="0"]').click()
        qr = right.locator("#phoneBox img.qr")
        expect(qr).to_be_visible()
        assert qr.evaluate(
            "async el => {await el.decode(); return el.naturalWidth > 0}"
        )
        expect(right.locator("figcaption")).to_have_text("QR 체크인 사용 가능")
        code = zxingcpp.read_barcode(Image.open(io.BytesIO(qr.screenshot())))
        assert code and code.format == zxingcpp.BarcodeFormat.QRCode
        url = urlsplit(code.text)
        assert url._replace(query="").geturl() == base + "checkin"
        assert parse_qs(url.query) == {
            "visit": ["0"],
            "area": ["jongno"],
            "run": [night(a)["run"]],
            "room": [room],
            "en": ["0"],
        }
        assert not phone.cookies()
        mobile = phone.new_page()
        for _ in range(2):
            assert mobile.goto(code.text).status == 200
            layout(mobile, "phone")
            mobile.get_by_role("button", name="방문 인증하기").click()
            expect(mobile.locator("h1")).to_have_text("방문 인증 완료")
            expect(qr).to_be_hidden(timeout=3000)
        assert night(a)["via_qr"] == night(a)["visits"] == 1
        assert night(b)["via_qr"] == night(b)["visits"] == 0
        expect(other.locator(".tray h3")).to_contain_text("2 / 3")
        print(
            "Rendered QR decoded, HTTPS mobile check-in twice, only A counted once PASS"
        )

        control.locator('[data-mode="live"]').click()
        expect(control.locator("[data-do=clock]")).to_be_visible()
        assert night(a)["scenario"] == "live"
        city = a.request.get("/api/city?refresh=1").json()
        assert not city["configured"] and city["places"][-1]["place"] == city["sample"]
        print(
            "Seoul public sample:",
            city["places"][-1]["status"],
            city["places"][-1].get("observed"),
        )
        control.locator('[data-mode="history"]').click()
        expect(control.locator("#scenario")).to_be_visible()
        for area in ["jongno", "seongsu"]:
            if area != "jongno":
                control.locator(f'[data-area="{area}"]').click()
            expect(control.locator(f'[data-area="{area}"]')).to_have_attribute(
                "aria-pressed", "true"
            )
            for sid in control.locator("#scenario option").evaluate_all(
                "els=>els.map(e=>e.value)"
            ):
                with control.expect_response("**/api/action") as response:
                    control.select_option("#scenario", sid)
                assert response.value.json()["nights"][area]["scenario"] == sid
        assert night(b)["joined"] == [1, 2]
        print("Live mode, history and all replay scenarios PASS")
        for ctx in [b, phone]:
            for path in ROUTES:
                page = screen(ctx, path)
                page.close()
        for path in ["static/main.js", "static/style.css", "sw.js"]:
            res = b.request.get("/" + path)
            assert res.status == 200 and res.headers["cache-control"] == "no-cache"
        assert b.request.get("/api/validation").status == 200
        assert b.request.get("/api/events").status == 204
        assert b.request.get("/api/push/key").json()["inApp"]
        assert not errors, errors
        print(
            "6 routes x desktop/mobile, cache headers, no overflow, no SSE, no JS/console errors PASS"
        )
        browser.close()


if __name__ == "__main__":
    verify(sys.argv[1])
