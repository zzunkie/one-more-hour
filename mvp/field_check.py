"""Exercise isolated rehearsals. --lan and --push opt in to actual transports."""

import argparse
import io
import ipaddress
import tempfile
import time
from pathlib import Path
from urllib.parse import urlsplit

import zxingcpp
from PIL import Image
from playwright.sync_api import sync_playwright

from browser_check import browser_options, expect, press, server, shot, dual, layout
from weekly_check import verify_observation, verify_report


def check_push(p):
    press(p, "[data-do=push]")
    p.locator("#pushStatus").filter(has_text="시험 알림 수신 확인").wait_for(
        timeout=32000
    )
    print("push provider -> browser showNotification -> receipt: OK", flush=True)


def notification(p, phrase):
    p.wait_for_function(
        """async text => (await (await navigator.serviceWorker.ready).getNotifications()).some(n=>n.body.includes(text))""",
        arg=phrase,
        timeout=14000,
    )
    print("received", phrase, flush=True)


def test_lan(p, b, base, control):
    press(control, "#lanToggle")
    p.wait_for_function("document.querySelector('.qr')?.naturalWidth>0", timeout=6000)
    p.page.screenshot(path=".qa/lan-qr.png")
    qr = zxingcpp.read_barcode(Image.open(io.BytesIO(p.locator("img.qr").screenshot())))
    assert qr, "Unable to decode displayed QR"
    url = qr.text
    addr = urlsplit(url)
    assert (
        ipaddress.ip_address(addr.hostname).is_private
        and not ipaddress.ip_address(addr.hostname).is_loopback
    )
    phone = b.new_page(
        viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True
    )
    phone.goto(url)
    shot(phone, "phone-lan")
    for _ in range(2):
        phone.get_by_role("button").tap()
        expect(phone, "방문 인증 완료")
        phone.reload()
    assert (
        phone.request.get(addr.scheme + "://" + addr.netloc + "/api/state").status
        == 404
    )
    assert (
        phone.request.get(base + "api/state").json()["nights"]["jongno"]["visits"] == 1
    )
    print(
        "QR decoded, LAN check-in twice counted once; presentation API absent",
        flush=True,
    )
    phone.close()
    expect(p, "방문 인증을 확인했어요.")
    press(p, ".shops button")
    control.locator("#lanToggle[data-do=lanStop]").wait_for(timeout=3000)
    press(control, "#lanToggle")
    expect(control, "웹에서만")
    assert not p.locator("img.qr").count()


def run(push, lan, paced):
    errors = []
    with (
        server() as base,
        sync_playwright() as pw,
        tempfile.TemporaryDirectory(dir=Path(__file__).parent / ".qa") as profile,
    ):
        ctx = pw.chromium.launch_persistent_context(
            profile,
            headless=True,
            **(dict(channel="chrome") if push else browser_options(pw)),
            permissions=["notifications"] if push else [],
            ignore_default_args=["--disable-background-networking"] if push else [],
            viewport={"width": 1280, "height": 800},
        )
        ctx.set_default_timeout(5000)
        ctx.on("weberror", lambda e: errors.append(str(e.error)))
        if not push:
            ctx.route(
                "**/*",
                lambda r: (
                    r.continue_() if r.request.url.startswith(base) else r.abort()
                ),
            )
            ctx.add_init_script(
                "Object.defineProperty(Notification, 'requestPermission', {value:async()=> 'denied'})"
            )
        p = ctx.pages[0]
        p.goto(base + "?replay=1")
        c = ctx.new_page()
        c.goto(base + "control")
        d = ctx.new_page()
        d.goto(base + "district?replay=1")
        if push:
            check_push(c)
        else:
            press(c, "[data-do=push]")
            expect(c, "알림 권한이 없어")
        c.select_option("#scenario", "jongno-quiet")
        expect(d, "한산한 평일")
        press(c, "[data-area=seongsu]")
        c.select_option("#scenario", "seongsu-quiet")
        expect(d, "2026.06.09")
        c.check("#rotation")
        press(c, "[data-do=quick]")
        expect(p, "0:30")
        expect(d, "69,542명")
        expect(d, "12,269명")

        def mark(seconds):
            if paced:
                p.wait_for_timeout(
                    max(0, (seconds - (time.monotonic() - start)) * 1000)
                )
                print("cue", seconds, p.locator("#timer").inner_text(), flush=True)

        start = time.monotonic()
        mark(9)
        left, right = dual(p)
        press(left, "[data-do=join]")
        expect(p, "다시 체험")
        expect(right, "열린 가게 3곳")
        shot(p, "quick")
        mark(25)
        press(p, "[data-do=forward]")
        expect(left, "2/3")
        press(c, "[data-mode=live]")
        expect(left, "오늘 실시간")
        press(c, "[data-do=tour]")
        expect(p, "오후 예보")
        expect(left, "39,021명")
        expect(right, "연등행렬")
        expect(d, "12,269명")
        start = time.monotonic()
        if push:
            notification(c, "16:30")
        shot(p, "tour")

        def forward():
            press(p, "[data-do=forward]")

        mark(23)
        forward()
        expect(left, "69,542명")
        if push:
            notification(c, "19:30")
        mark(51)
        press(left, "[data-do=join]")
        expect(p, "영문 지도")
        mark(68)
        forward()
        eng = p.frame_locator('iframe[title="손님 지도"]')
        expect(eng, "Dalbit Kitchen")
        assert not any("가" <= ch <= "힣" for ch in eng.locator("body").inner_text())
        mark(84)
        forward()
        expect(p, "두 가게만")
        expect(p.frame_locator('iframe[title="손님 지도"]'), "근로자의 날 전날")
        mark(96)
        forward()
        expect(p, "자동 취소됐어요")
        expect(c, "성수역 · 21:00")
        mark(109)
        forward()
        visitor = p.frame_locator('iframe[title="손님 지도"]')
        expect(visitor, "방문 인증 열기")
        if lan:
            test_lan(p.frames[1], ctx.browser, base, c)
        mark(122)
        with p.expect_popup() as popup:
            press(visitor, "dialog a")
        visit = popup.value
        press(visit, "[data-do=visit]")
        expect(visit, "방문 인증 완료")
        visit.close()
        visitor.locator("dialog[open]").wait_for(state="hidden")
        expect(p, "다음 날 정산")
        mark(136)
        forward()
        merchant = p.frame_locator('iframe[title="사장님 앱"]')
        expect(merchant, "11,850")
        mark(147)
        press(merchant, "#reportForm button")
        expect(merchant, "저장 완료")
        mark(156)
        forward()
        expect(p, "마치기")
        board = p.frame_locator('iframe[title="자치구 대시보드"]')
        expect(board, "100,000원")
        expect(d, "QR 1건 · 노트북 1건" if lan else "QR 0건 · 노트북 1건")
        print("30s and 3min rehearsal, canonical reset and settlement PASS", flush=True)
        shot(p, "tour-board")
        verify_report(d)
        mark(174)
        forward()
        if push:
            press(c, "[data-do=pushOff]")
            expect(c, "껐어요")
        for page in (p, c, d):
            page.set_viewport_size({"width": 390, "height": 844})
        press(p, "[data-do=drawer]")
        shot(p, "settings-mobile")
        press(p, "[data-do=quick]")
        expect(p, "0:30")
        press(p.frame_locator('iframe[title="사장님 앱"]'), "[data-do=join]")
        expect(p, "다시 체험")
        expect(p.frame_locator('iframe[title="손님 지도"]'), "열린 가게 3곳")
        shot(p, "vote-mobile")
        verify_observation(d, c)
        layout(c, "control")
        assert not errors, errors
        ctx.close()
        print("PASS")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--push", action="store_true")
    parser.add_argument("--lan", action="store_true")
    parser.add_argument("--paced", action="store_true")
    args = parser.parse_args()
    run(args.push, args.lan, args.paced)
