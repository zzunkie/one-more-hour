"""Run with the same isolated browser and local server as field_check."""

import io
import os
from pathlib import Path

from pypdf import PdfReader

from browser_check import expect, press, shot


def print_page(p, name):
    p.emulate_media(media="print")
    p.evaluate("document.fonts.ready")
    raw = p.pdf(prefer_css_page_size=True, print_background=True)
    if os.environ.get("SCREENSHOTS"):
        Path(".qa").mkdir(exist_ok=True)
        Path(".qa", name + ".pdf").write_bytes(raw)
    pdf = PdfReader(io.BytesIO(raw))
    box = pdf.pages[0].mediabox
    print(
        name,
        "page count",
        len(pdf.pages),
        "pt",
        float(box.width),
        float(box.height),
        flush=True,
    )
    assert len(pdf.pages) == 1
    text = "".join(pdf.pages[0].extract_text().split())
    assert all(t in text for t in ("골목공동연장주간보고서", "상인재참여의향", "1/1"))
    assert "서울열린데이터광장" in text
    assert "시험기록" not in text and "인쇄/PDF" not in text
    for cell in p.locator(".paper tbody td").all_inner_texts():
        assert "".join(cell.split()) in text, cell

    assert abs(float(box.width) - 595.28) < 1 and abs(float(box.height) - 841.89) < 1
    assert p.locator(".paper").evaluate("e => e.scrollHeight <= 273*96/25.4"), (
        "A4 height exceeded"
    )
    assert not p.locator(".paper-tools").is_visible()
    p.emulate_media(media="screen")


def verify_report(p):
    assert not p.locator(".observation").count()
    press(p, "[data-do=weekly]")
    assert "미달 취소" in p.locator(".records").inner_text()
    assert "2곳 신청" in p.locator(".records").inner_text()
    assert "3곳 확정" in p.locator(".records").inner_text()
    assert "100,000원" in p.locator(".records").inner_text()
    expect(p, "미정산 2곳")
    assert p.locator(".metrics tbody tr").count() == 6
    assert "50%" in p.locator(".metrics tbody tr").first.inner_text()
    assert "8.01%" in p.locator(".metrics").inner_text()
    assert "75,600명" in p.locator(".paper").inner_text()
    p.evaluate("window.print = () => window.printRequested = true")
    press(p, "#printSheet")
    assert p.evaluate("window.printRequested")
    print_page(p, "weekly")
    p.set_viewport_size({"width": 390, "height": 844})
    shot(p, "weekly-mobile")
    print_page(p, "weekly-mobile")
    p.set_viewport_size({"width": 1280, "height": 800})
    p.keyboard.press("Escape")
    expect(p, "주간 보고서")


def verify_observation(p, control):
    assert not p.locator(".observation").count()
    press(control, "[data-do=observe]")
    for name, v in [
        ("when", "22:15"),
        ("total", "10"),
        ("closed", "11"),
        ("answers", "2"),
        ("note", "시험 기록 <점포 이름 제외>"),
    ]:
        control.fill("#observed [name=" + name + "]", v)
    press(control, "#observed button")
    expect(control, "넘을 수 없어요")
    control.fill("#observed [name=closed]", "0")
    press(control, "#observed button")
    expect(p, "0곳 닫힘")
    expect(p, "<점포 이름 제외>")
    shot(p, "field-mobile")
    p.set_viewport_size({"width": 1280, "height": 800})
    shot(p, "field-vote")
    p.reload()
    expect(p, "0곳 닫힘")
    shot(p, "field-board")
    press(p, "[data-do=weekly]")
    assert not p.locator(".paper .observation").count()
    assert "사후 집계 대기" in p.locator(".paper").inner_text()
    assert "75,600명" not in p.locator(".paper").inner_text()
    print_page(p, "weekly-empty")
    press(p, "#backBoard")
    press(control, "[data-do=observe]")
    control.uncheck("#observed [name=visible]")
    press(control, "#observed button")
    p.locator(".observation").wait_for(state="detached")
    print("Observation validation, zero, persistence, visibility: OK")


if __name__ == "__main__":
    from playwright.sync_api import sync_playwright
    from browser_check import browser_options, open_screen, server, errors

    with server() as base, sync_playwright() as pw:
        b = pw.chromium.launch(**browser_options(pw))
        p = open_screen(b, base, "district")
        c = open_screen(b, base, "control")
        for mode in ("history", "live"):
            if mode == "live":
                press(c, "[data-mode=live]")
                expect(p, "오늘 실시간")
            press(p, "[data-do=weekly]")
            print_page(p, "weekly-" + mode)
            press(p, "#backBoard")
        assert not errors, errors
        b.close()
