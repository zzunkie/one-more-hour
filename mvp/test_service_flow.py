"""Exercise isolated shop clients and the guest directory. No production requests."""

from datetime import datetime, timedelta, timezone

from playwright.sync_api import sync_playwright

from browser_check import browser_options, server

# 시험 서버의 도시데이터 고정본은 실제 오늘 날짜로 만들어지므로, 화면 시각도 오늘 18:30으로 맞춘다(자정을 넘기면 날짜가 어긋난다).
MOMENT = datetime.now(timezone(timedelta(hours=9))).strftime("%Y-%m-%dT18:30:00+09:00")


def check():
    with server(fixture=True, at=MOMENT) as base, sync_playwright() as pw:
        b = pw.chromium.launch(**browser_options(pw))
        errors = []

        def phone(path, w=390):
            p = b.new_page(viewport={"width": w, "height": 844}, locale="ko-KR")
            p.clock.set_fixed_time(datetime.fromisoformat(MOMENT))
            p.set_default_timeout(6500)
            p.on("pageerror", lambda e: errors.append(str(e)))
            p.route(
                "**/*",
                lambda route: (
                    route.continue_()
                    if route.request.url.startswith(base)
                    else route.abort()
                ),
            )
            p.goto(base + path)
            return p

        def tap(p, a):
            p.locator("[data-tap=" + a + "]:visible").first.click()

        def submit(p, form):
            p.click("#f-" + form + " [type=submit]")

        def shop(p, i):
            p.fill("[name=name]", "식당" + str(i))
            p.fill("[name=address]", "서울 성동구 아차산로 " + str([103, 104, 107][i]))
            p.fill("[name=menu]", "국밥")
            p.select_option("[name=start]", "1320")
            if i == 0:
                p.locator("#photo").set_input_files("static/art/afterhours.webp")
                p.wait_for_function(
                    'document.querySelector("#pv").style.backgroundImage.includes("data:image/webp")'
                )
            submit(p, "store")

        p = phone("")
        p.click("#enter-store")
        p.fill("#q", "성수카페")
        p.click("[data-key=POI068]")
        shop(p, 0)
        p.fill("input[name=usual]", "90000")
        submit(p, "budget")
        p.wait_for_selector('[data-tap="solo"]')
        p.locator('[data-tap="len"][data-len="90"]').click()
        # 연장 방식과 마지막 주문은 연장 확인 창에서 고른다
        tap(p, "solo")
        p.select_option("[data-plan=last]", "1380")
        submit(p, "apply")
        p.wait_for_selector("[data-tap=openqr]:visible")

        def public():
            return p.request.get(base + "api/streets").json()["streets"][0]

        x = public()
        assert not x["groupConfirmed"] and len(x["shops"]) == 1
        first = x["shops"][0]
        assert (
            first["mode"] == "solo"
            and first["start"] == 1320
            and first["end"] == 1410
            and first["last"] == 1380
            and first["photo"]
        )
        single = phone("map?area=POI068")
        single.wait_for_selector(".nb-shop")
        assert single.locator(".nb-shop").count() == 1
        print("single store immediate listing, real upload, 23:30 end PASS")
        # 이웃 초대는 홈의 이웃 가게 줄에서 연다
        tap(p, "alley")
        tap(p, "share")
        invite = p.locator("#invite-url").input_value()
        p.keyboard.press("Escape")
        for i in (1, 2):
            x = phone(invite[len(base) :])
            tap(x, "profile")
            shop(x, i)
            tap(x, "solo")
            tap(x, "group")
            submit(x, "apply")
            if i == 1:
                x.locator("#invite-url").wait_for()
                assert len(public()["shops"]) == 1
            else:
                x.wait_for_selector("[data-tap=openqr]:visible")
                assert public()["groupConfirmed"] and len(public()["shops"]) == 3
        print("group confirmation and hidden waiting store PASS")
        v = phone("map?area=POI068")
        v.wait_for_selector(".nb-shop")
        assert v.locator(".nb-shop").count() == 3
        tap(x, "shutdown")
        tap(x, "confirm-shutdown")
        x.wait_for_selector("[data-tap=shutdown]", state="hidden")
        assert len(public()["shops"]) == 1 and public()["shops"][0]["mode"] == "solo"
        print("guest map, interrupted group, no impact on solo PASS")
        v.reload()
        v.wait_for_selector(".nb-shop")
        assert v.locator(".nb-shop").count() == 1
        # A second street contributes regular shops to both views. It never
        # counts as an extension or a pledge for this store.
        c = p.request.post(
            base + "api/clubs", data={"area": "POI068", "title": "다른 골목"}
        ).json()
        for i, (category, start, end) in enumerate(
            [("cafe", 690, 1420), ("culture", 1200, 1340)]
        ):
            result = p.request.post(
                base + "api/clubs/" + c["code"],
                headers={"X-Store-Key": str(i + 7) * 32},
                data={
                    "kind": "join",
                    "category": category,
                    "name": ["낮커피", "공연장"][i],
                    "day": MOMENT[:10],
                    "address": "성동구 아차산로 " + str([110, 111][i]),
                    "mode": "regular",
                    "start": start,
                    "end": end,
                    "last": end - 5,
                    "menu": "오늘의 메뉴",
                },
            )
            assert result.ok
        v.reload()
        v.wait_for_selector(".nb-shop")
        text = v.locator(".nb-sheet").inner_text()
        assert "이용 가능한 가게 2곳" in text and "연장 1곳" in text
        assert "입장 마감" in text or "20:00에 열어요" in text
        p.reload()
        # 휴대폰 홈은 인구 예보를 한 줄로 두고, 누르면 시트로 연다
        tap(p, "crowd")
        p.locator("#ro-shops").wait_for()
        p.locator("[data-tap=hour]").filter(has_text="22시").first.click()
        p.wait_for_function(
            "document.querySelector('#ro-shops').textContent.includes('3곳')"
        )
        assert "연장 1곳" in p.locator("#ro-shops").inner_text()
        p.locator("[data-tap=hour]").filter(has_text="23시").first.click()
        assert "연장 0곳" in p.locator("#ro-shops").inner_text()
        print(
            "Regular cafe and timed cultural venue across invitations, guest/merchant counts PASS"
        )
        assert not errors, errors
        b.close()


if __name__ == "__main__":
    check()
