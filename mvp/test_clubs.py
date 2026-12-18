"""'오늘 서울' 골목 API: python -m unittest test_clubs (no network, fixed server clock)."""

import os
import tempfile
import unittest
from datetime import datetime
from unittest.mock import patch

sandbox = tempfile.TemporaryDirectory()
from fastapi.testclient import TestClient  # noqa: E402

import clubs  # noqa: E402

with patch.dict(os.environ, NIGHT_DB=os.path.join(sandbox.name, "clubs.sqlite")):
    from app import app

KEYS = [f"{i:x}" * 32 for i in range(1, 7)]
DAY, NEXT = "2026-12-18", "2026-12-19"
SHOP_PLAN = {"mode", "start", "end", "status", "deadline"}


def at(day, hhmm):
    return datetime.fromisoformat(f"{day}T{hhmm}:00+09:00")


class Clubs(unittest.TestCase):
    def setUp(self):
        db = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(
            patch.dict(os.environ, NIGHT_DB=os.path.join(db, "clubs.sqlite"))
        )
        self.c = self.enterContext(TestClient(app))
        self.time = at(DAY, "18:00")
        p = patch.object(clubs, "now", lambda: self.time)
        p.start()
        self.addCleanup(p.stop)
        r = self.c.post(
            "/api/clubs", json={"area": "POI004", "title": "  해방촌   골목 "}
        )
        self.assertEqual(r.status_code, 200)
        self.code = r.json()["code"]

    def post(self, key, body, status=200):
        h = {"X-Store-Key": key} if key else {}
        r = self.c.post(f"/api/clubs/{self.code}", json=body, headers=h)
        self.assertEqual(r.status_code, status, r.text)
        return r.json()

    def get(self, key=None):
        h = {"X-Store-Key": key} if key else {}
        return self.c.get(f"/api/clubs/{self.code}", headers=h).json()

    def join(self, i, status=200, **kw):
        body = {
            "kind": "join",
            "name": f"가게{i}",
            "menu": "국밥",
            "address": f"서울 용산구 {i}길",
            "last": 1350,
            "day": DAY,
        } | kw
        return self.post(KEYS[i], body, status)

    def test_food_picture_and_building_on_public_street(self):
        prefix = "data:image/webp;base64,"
        payload = (
            prefix
            + "UklGRiwAAABXRUJQVlA4TCAAAAAv38F3AAdQzvpH/wNCgsT/461E9D/jP//5z3/+85//Fw=="
        )
        self.join(0, 422, photo="https://example.com/test")
        self.join(0, 422, photo=prefix + "YWJj")
        self.join(0, 413, photo=prefix + "A" * 81924)
        res = self.join(0, photo=payload, address="서울 성동구 아차산로 103, 2층")
        store = res["shops"][0]
        self.assertAlmostEqual(store["lat"], 37.545, places=3)
        self.assertAlmostEqual(store["lng"], 127.0558, places=3)
        url = store["photo"]
        blob = self.c.get(url)
        self.assertEqual(blob.headers["content-type"], "image/webp")
        self.assertEqual(blob.content[:4], b"RIFF")
        self.join(1, address="부산 성동구 아차산로 103")
        self.join(2)
        rows = self.c.get("/api/streets").json()["streets"][0]["shops"]
        self.assertEqual(rows[0]["photo"], url)
        self.assertEqual(rows[0]["lat"], store["lat"])
        self.assertNotIn("lat", rows[1])
        self.assertNotIn("photo", rows[1])
        self.post(KEYS[0], {"day": DAY, "kind": "shutdown"})
        self.assertEqual(self.c.get(url).status_code, 404)

    def test_registered_details_can_change_without_reopening_choice(self):
        before = self.join(1, mode="solo", end=1410)
        update = dict(
            kind="update",
            day=DAY,
            name="한옥",
            address="서울 종로구 돈화문로11길 15",
            menu="커피",
            category="cafe",
            photo=None,
        )
        self.post(KEYS[2], update, 409)
        self.post(KEYS[1], update | {"end": 1440}, 422)
        self.time = at(DAY, "21:05")
        after = self.post(KEYS[1], update)
        for key in ["checkin", "status", "mode", "start", "end", "last"]:
            self.assertEqual(before["shops"][0][key], after["shops"][0][key])
        posted = self.c.get("/api/streets").json()["streets"][0]["shops"][0]
        self.assertEqual(posted["name"], "한옥")
        self.assertEqual(posted["category"], "cafe")
        self.assertIn("lat", posted)

    def test_create_and_validation(self):
        self.assertRegex(self.code, r"^[0-9a-f]{16}$")
        g = self.get()
        self.assertEqual(
            (g["title"], g["area"], g["mine"], g["previous"]),
            ("해방촌 골목", "POI004", "none", None),
        )
        for bad in (
            {"area": "POI999", "title": "x"},
            {"area": "POI004", "title": ""},
            {"area": "POI004", "title": "x", "extra": 1},
            {"area": "POI004", "title": "가" * 31},
        ):
            self.assertEqual(self.c.post("/api/clubs", json=bad).status_code, 422)
        self.assertEqual(self.c.get("/api/clubs/" + "0" * 16).status_code, 404)
        self.assertEqual(self.c.get("/api/clubs/../x").status_code, 404)
        self.assertEqual(
            self.c.get(
                f"/api/clubs/{self.code}", headers={"X-Store-Key": "A" * 32}
            ).status_code,
            422,
        )
        self.post(None, {"kind": "leave", "day": DAY}, 403)
        for bad in (
            {"last": 1320},
            {"last": 1381},
            {"last": True},
            {"name": " "},
            {"menu": "a\nb"},
            {"day": "2026-12-1"},
            {"extra": 1},
            {"mode": "alone"},
            {"start": 1350},  # start must be before last
            {"end": 1340},  # last <= end
            {"start": -1},
            {"start": 1800},
            {"end": 1801, "last": 1801},
            {"start": 1320.5},
        ):
            self.join(0, 422, **bad)
        self.post(KEYS[0], {"kind": "leave", "day": DAY, "now": "2027-01-01"}, 422)
        r = self.c.post(
            f"/api/clubs/{self.code}", content=b"{", headers={"X-Store-Key": KEYS[0]}
        )
        self.assertEqual(r.status_code, 422)
        r = self.c.post(
            f"/api/clubs/{self.code}",
            content=b"x" * 5000,
            headers={"X-Store-Key": KEYS[0]},
        )
        self.assertEqual(r.status_code, 413)
        self.assertEqual(
            self.c.post(
                f"/api/clubs/{self.code}", json={}, headers={"Origin": "http://evil"}
            ).status_code,
            403,
        )

    def test_confirm_privacy_and_settlement(self):
        self.join(0, day=NEXT, status=409)  # client cannot move the clock
        s = self.join(0)
        self.assertEqual((s["mine"], s["count"], s["confirmed"]), ("waiting", 1, False))
        self.join(
            1, name=" 가게0 ", address="서울 용산구 0길", status=409
        )  # duplicate shop
        self.join(1)
        self.post(
            KEYS[1], {"kind": "leave", "day": DAY}
        )  # free withdrawal before 21:00
        self.join(1)
        s = self.join(2)
        self.assertEqual(
            (s["mine"], s["count"], s["confirmed"]), ("confirmed", 3, True)
        )
        self.post(
            KEYS[2], {"kind": "leave", "day": DAY}, 409
        )  # confirmed: shutdown, not leave
        s = self.join(3)
        self.assertEqual((s["mine"], s["count"]), ("confirmed", 4))
        public = self.get()
        self.assertEqual(
            [x["name"] for x in public["shops"]], ["가게0", "가게1", "가게2", "가게3"]
        )
        self.assertEqual(
            set(public["shops"][0]),
            {"name", "menu", "address", "last", "mine", "category", "regularEnd"}
            | SHOP_PLAN,
        )
        self.assertEqual(
            {k: public["shops"][0][k] for k in SHOP_PLAN},
            {
                "mode": "group",
                "start": 1320,
                "end": 1380,
                "status": "confirmed",
                "deadline": 1260,
            },
        )
        self.assertNotIn(KEYS[0], str(public))
        self.assertEqual(
            [x["mine"] for x in self.get(KEYS[1])["shops"]], [False, True, False, False]
        )
        self.post(KEYS[3], {"kind": "shutdown", "day": DAY})  # 4 -> 3 still on
        self.assertTrue(self.get()["confirmed"])
        self.time = at(DAY, "21:00")
        self.join(4, status=409)
        self.time = at(DAY, "22:30")
        s = self.post(
            KEYS[2], {"kind": "shutdown", "day": DAY}
        )  # actually opened at 22:00
        self.assertEqual(
            (s["mine"], s["confirmed"], s["expired"]), ("closed", False, False)
        )
        self.time = at(NEXT, "08:59")
        prev = self.get(KEYS[0])["previous"]
        self.assertEqual(
            prev,
            {"day": DAY, "eligible": False, "report": None}
            | {"mode": "group", "start": 1320, "end": 1380},
        )
        report = {
            "kind": "report",
            "day": DAY,
            "count": 12,
            "sales": 300000,
            "margin": 90000,
        }
        self.post(KEYS[0], report, 409)
        self.time = at(NEXT, "09:00")
        self.assertTrue(
            self.get(KEYS[2])["previous"]["eligible"]
        )  # 22:30 shutdown keeps it
        self.assertFalse(
            self.get(KEYS[3])["previous"]["eligible"]
        )  # closed before 22:00
        self.post(KEYS[3], report, 409)
        self.post(KEYS[4], report, 409)
        self.post(KEYS[0], report | {"margin": 300001}, 422)
        s = self.post(KEYS[0], report)
        self.assertEqual(
            s["previous"]["report"], {"sales": 300000, "count": 12, "margin": 90000}
        )
        self.assertEqual(s["day"], NEXT)
        self.assertEqual((s["count"], s["mine"]), (0, "none"))
        self.post(KEYS[0], report, 409)  # once only
        self.assertIsNone(
            self.get(KEYS[1])["previous"]["report"]
        )  # others' finances hidden
        self.assertIsNone(self.get()["previous"])

    def test_deadline_cancel_and_temporary_close(self):
        self.join(0), self.join(1), self.join(2)
        self.post(KEYS[2], {"kind": "shutdown", "day": DAY})  # below 3: guidance stops
        s = self.get(KEYS[0])
        self.assertEqual((s["confirmed"], s["count"], s["mine"]), (False, 2, "waiting"))
        self.post(
            KEYS[0], {"kind": "leave", "day": DAY}
        )  # unconfirmed again -> free leave
        self.join(2, status=409)  # closed shop cannot rejoin same day
        self.time = at(DAY, "21:00")
        s = self.get(KEYS[1])
        self.assertEqual((s["expired"], s["mine"]), (True, "expired"))
        self.post(KEYS[1], {"kind": "leave", "day": DAY}, 409)
        self.time = at(NEXT, "10:00")
        self.assertFalse(self.get(KEYS[1])["previous"]["eligible"])

    def test_streets_visits_and_stats(self):
        V = ["a" * 32, "b" * 32, "c" * 32]
        self.assertEqual(self.c.get("/api/streets").json()["streets"], [])
        self.join(0), self.join(1)
        # An application gets its QR right away; check-ins wait for confirmation
        pre = self.get(KEYS[0])["shops"][0]["checkin"]
        self.assertEqual(self.c.get(f"/api/visit-code/{pre}").json()["state"], "waiting")
        r = self.c.post(f"/api/visit-code/{pre}", json={"visitor": "d" * 32})
        self.assertEqual((r.status_code, r.json()["reason"]), (409, "closed"))
        s = self.join(2)
        tok = s["shops"][2]["checkin"]
        self.assertRegex(tok, r"^[0-9a-f]{32}$")
        self.assertEqual([("checkin" in x) for x in s["shops"]], [False, False, True])
        self.assertNotIn("checkin", str(self.get()))
        self.assertNotIn("checkin", str(self.get(KEYS[3])))
        tok0 = self.get(KEYS[0])["shops"][0]["checkin"]
        self.assertEqual(tok0, pre)
        st = self.c.get("/api/streets").json()
        self.assertEqual((st["day"], st["minute"]), (DAY, 1080))
        (street,) = st["streets"]
        self.assertEqual(
            set(street), {"id", "area", "title", "groupConfirmed", "shops"}
        )
        self.assertTrue(street["groupConfirmed"])
        self.assertRegex(street["id"], r"^[0-9a-f]{16,}$")
        self.assertNotEqual(street["id"], self.code)
        self.assertEqual(
            set(street["shops"][0]),
            {"id", "name", "menu", "address", "last", "mode", "start", "end"}
            | {"category", "regularEnd"},
        )
        self.assertEqual(
            (street["shops"][0]["category"], street["shops"][0]["regularEnd"]),
            ("food", None),
        )
        raw = str(st)
        for secret in [self.code, tok, tok0, *KEYS]:
            self.assertNotIn(secret, raw)
        info = self.c.get(f"/api/visit-code/{tok}").json()
        self.assertEqual(
            info,
            {
                "name": "가게2",
                "menu": "국밥",
                "category": "food",
                "day": DAY,
                "last": 1350,
                "minute": 1080,
            }
            | {"start": 1320, "end": 1380, "from": 1290, "until": 1410}
            | {"state": "early"},
        )
        self.assertEqual(self.c.get("/api/visit-code/" + "0" * 32).status_code, 404)
        self.assertEqual(self.c.get("/api/visit-code/xyz").status_code, 404)
        qr = self.c.get(f"/api/visit-qr/{tok}")
        self.assertEqual(
            (qr.status_code, qr.headers["content-type"]), (200, "image/svg+xml")
        )
        self.assertIn(b"<svg", qr.content)
        self.assertEqual(self.c.get("/api/visit-qr/" + "0" * 32).status_code, 404)

        def go(t, v, code=200, reason=None):
            r = self.c.post(f"/api/visit-code/{t}", json={"visitor": v})
            self.assertEqual((r.status_code, r.json().get("reason")), (code, reason))
            return r.json()

        go(tok, V[0], 409, "early")  # window opens 30 min before 22:00
        self.time = at(DAY, "21:30")
        self.assertEqual(self.c.get(f"/api/visit-code/{tok}").json()["state"], "open")
        self.time = at(DAY, "22:10")
        go(tok, "A" * 32, 422)
        self.assertEqual(
            self.c.post(
                f"/api/visit-code/{tok}", json={"visitor": V[0], "x": 1}
            ).status_code,
            422,
        )
        self.assertEqual(go(tok, V[0]), {"ok": True})
        self.assertEqual(go(tok, V[0]), {"ok": True, "again": True})  # once
        go(tok, V[1]), go(tok0, V[0])
        self.post(KEYS[0], {"kind": "shutdown", "day": DAY})
        go(tok0, V[2], 409, "closed")  # closed shop
        self.assertEqual(
            self.c.get(f"/api/visit-code/{tok0}").json()["state"], "closed"
        )
        self.time = at(DAY, "22:30")
        go(tok, V[2], 409, "closed")  # shop 0 left after 22:00: group broken
        self.time = at(DAY, "23:00")
        self.assertEqual(self.c.get("/api/streets").json()["streets"], [])
        self.time = at(DAY, "23:30")  # 30 min after the 23:00 end
        go(tok, V[2], 409, "late"), go(tok0, V[2], 409, "late")
        self.time = at(NEXT, "22:10")
        go(tok, V[2], 409, "late")  # other business day
        self.time = at(NEXT, "09:00")
        r = {"kind": "report", "day": DAY, "count": 10, "sales": 200000, "margin": 1000}
        self.post(KEYS[0], r), self.post(KEYS[1], r | {"margin": -5})
        row = lambda: self.c.get("/api/club-stats").json()["days"][0]
        self.assertEqual(
            row(),
            {
                "day": DAY,
                "area": "POI004",
                "title": "해방촌 골목",
                "joined": 3,
                "confirmed": True,
                "operated": 3,
                "solo": 0,
                "groupOperated": 3,
                "visits": 3,
                "reported": 2,
                "orders": 20,
                "sales": None,
                "covered": 1,
            },
        )
        self.post(KEYS[2], r)
        self.assertEqual((row()["sales"], row()["covered"]), (600000, 2))
        self.assertNotIn("가게", str(self.c.get("/api/club-stats").json()))
        self.time = at("2027-02-11", "09:00")  # day 56 still kept
        self.assertEqual(len(self.c.get("/api/club-stats").json()["days"]), 1)
        self.time = at("2027-02-12", "09:00")
        self.assertEqual(self.c.get("/api/club-stats").json()["days"], [])

    def test_unconfirmed_street_has_no_visits(self):
        self.join(0), self.join(1), self.join(2)
        tok = self.get(KEYS[1])["shops"][1]["checkin"]
        self.post(KEYS[2], {"kind": "shutdown", "day": DAY})  # temporary close below 3
        self.assertEqual(self.get(KEYS[1])["shops"][1]["checkin"], tok)  # waiting again
        self.assertEqual(self.c.get("/api/streets").json()["streets"], [])
        self.time = at(DAY, "22:10")
        r = self.c.post(f"/api/visit-code/{tok}", json={"visitor": "a" * 32})
        self.assertEqual((r.status_code, r.json()["reason"]), (409, "closed"))
        s = self.c.get("/api/club-stats").json()["days"][0]
        self.assertEqual((s["confirmed"], s["operated"], s["visits"]), (True, 0, 0))

    def test_legacy_entry_defaults_and_qr(self):
        self.join(0), self.join(1), self.join(2)
        with clubs.connection() as db:
            raw = db.execute("SELECT payload FROM club WHERE code=?", (self.code,))
            club = __import__("json").loads(raw.fetchone()[0])
            for e in club["days"][DAY]["entries"].values():
                for k in ("mode", "start", "end"):
                    e.pop(k)
            clubs.save(db, self.code, club)
        s = self.get(KEYS[0])
        self.assertEqual(
            (s["mine"], s["shops"][0]["mode"], s["shops"][0]["end"]),
            ("confirmed", "group", 1380),
        )
        tok = s["shops"][0]["checkin"]
        self.time = at(DAY, "22:05")
        r = self.c.post(f"/api/visit-code/{tok}", json={"visitor": "a" * 32})
        self.assertEqual(r.status_code, 200)

    def test_solo_join_any_time_before_last(self):
        self.time = at(DAY, "22:30")  # group deadline long gone; solo still ok
        s = self.join(0, mode="solo", start=1320, end=1410, last=1400)
        self.assertEqual(
            (s["mine"], s["confirmed"], s["count"]), ("confirmed", False, 1)
        )
        self.assertEqual(s["shops"][0]["deadline"], 1400)
        tok = s["shops"][0]["checkin"]
        st = self.c.get("/api/streets").json()["streets"]
        self.assertEqual((len(st), st[0]["groupConfirmed"]), (1, False))
        self.assertEqual(st[0]["shops"][0]["mode"], "solo")
        go = lambda v: (
            self.c.post(f"/api/visit-code/{tok}", json={"visitor": v}).status_code
        )
        self.time = at(DAY, "21:59")  # over 30 min before it really joined
        self.assertEqual(go("a" * 32), 409)
        self.time = at(DAY, "22:31")
        self.assertEqual(go("a" * 32), 200)
        self.join(0, mode="group", start=1320, end=1410, last=1400, status=409)
        self.join(0, mode="solo", start=1320, end=1400, last=1400, status=409)
        self.post(
            KEYS[0], {"kind": "leave", "day": DAY}, 409
        )  # confirmed: shutdown only
        self.time = at(DAY, "23:20")
        self.join(
            1, mode="solo", start=1320, end=1440, last=1400, status=409
        )  # past last
        self.time = at(NEXT, "09:00")
        p = self.get(KEYS[0])["previous"]
        self.assertEqual((p["eligible"], p["mode"], p["end"]), (True, "solo", 1410))
        row = self.c.get("/api/club-stats").json()["days"][0]
        self.assertEqual(
            (
                row["confirmed"],
                row["operated"],
                row["solo"],
                row["groupOperated"],
                row["visits"],
            ),
            (False, 1, 1, 0, 1),
        )

    def test_checkin_window_runs_past_midnight(self):
        s = self.join(0, mode="solo", start=1380, end=1440, last=1430)  # 23-24
        tok = s["shops"][0]["checkin"]
        info = lambda: self.c.get(f"/api/visit-code/{tok}").json()

        def go(v):
            r = self.c.post(f"/api/visit-code/{tok}", json={"visitor": v})
            return r.status_code, r.json().get("reason")

        self.assertEqual((info()["from"], info()["until"]), (1350, 1470))
        self.time = at(DAY, "22:29")
        self.assertEqual(go("a" * 32), (409, "early"))
        self.time = at(DAY, "22:30")
        self.assertEqual(go("a" * 32), (200, None))
        self.time = at(DAY, "23:55")  # last order 23:50 passed: still eating
        self.assertEqual(go("b" * 32), (200, None))
        self.time = at(NEXT, "00:29")  # 24:00 end passed, next KST day
        self.assertEqual((info()["day"], info()["state"]), (DAY, "open"))
        self.assertEqual(go("c" * 32), (200, None))
        self.time = at(NEXT, "00:30")
        self.assertEqual(info()["state"], "late")
        self.assertEqual(go("d" * 32), (409, "late"))
        self.time = at(NEXT, "09:00")
        self.assertEqual(self.c.get("/api/club-stats").json()["days"][0]["visits"], 3)

    def test_group_needs_common_overlap_with_solo_counted(self):
        # A 20-21, B 20:30-21:30, C 21-22: only pairs overlap -> not confirmed
        self.join(0, start=1200, end=1260, last=1250)
        self.join(1, start=1230, end=1290, last=1280)
        s = self.join(2, start=1260, end=1320, last=1310)
        self.assertEqual((s["confirmed"], s["mine"], s["count"]), (False, "waiting", 3))
        self.assertEqual(s["shops"][0]["deadline"], 1140)
        # a solo overlapping A and B completes A-B-solo at 20:30-21:00
        s = self.join(3, mode="solo", start=1200, end=1260, last=1250)
        self.assertTrue(s["confirmed"])
        st = {x["name"]: x["status"] for x in s["shops"]}
        self.assertEqual(
            st,
            {
                "가게0": "confirmed",
                "가게1": "confirmed",
                "가게2": "waiting",
                "가게3": "confirmed",
            },
        )
        self.assertTrue(
            self.c.get("/api/streets").json()["streets"][0]["groupConfirmed"]
        )
        # C may still switch to solo or withdraw before its own deadline (20:00)
        self.post(KEYS[2], {"kind": "leave", "day": DAY})

    def test_expired_group_not_revived_but_can_go_solo(self):
        self.join(0), self.join(1)  # two groups at 22:00-23:00
        self.time = at(DAY, "21:00")
        s = self.get(KEYS[0])
        self.assertEqual((s["mine"], s["expired"], s["count"]), ("expired", True, 0))
        self.join(2, mode="solo")  # late solo must not revive the lapsed groups
        s = self.get(KEYS[0])
        self.assertEqual((s["mine"], s["confirmed"], s["count"]), ("expired", False, 1))
        self.join(0, status=409)  # group again: no
        self.join(0, start=1380, end=1440, last=1400, status=409)  # moving hours: no
        s = self.join(0, mode="solo")  # expired -> solo: yes
        self.assertEqual(
            (s["mine"], s["confirmed"], s["count"]), ("confirmed", False, 2)
        )
        self.post(KEYS[1], {"kind": "leave", "day": DAY}, 409)

    def test_mixed_waiting_and_confirmed_and_per_shop_expiry(self):
        self.join(0), self.join(1), self.join(2)  # 22-23 confirmed
        self.join(3, start=1380, end=1440, last=1430)  # 23-24 waiting, deadline 22:00
        self.time = at(DAY, "22:00")
        s = self.get(KEYS[3])
        self.assertEqual(
            (s["mine"], s["confirmed"], s["expired"], s["count"]),
            ("expired", True, False, 3),
        )
        self.assertEqual(self.get(KEYS[0])["mine"], "confirmed")

    def test_shutdown_breaks_group_but_keeps_solo_and_settlement(self):
        self.join(0), self.join(1)
        s = self.join(2, mode="solo")
        self.assertEqual((s["confirmed"], s["count"]), (True, 3))
        tok0 = self.get(KEYS[0])["shops"][0]["checkin"]
        tok2 = s["shops"][2]["checkin"]
        self.time = at(DAY, "22:10")
        go = lambda t, v: (
            self.c.post(f"/api/visit-code/{t}", json={"visitor": v}).status_code
        )
        self.assertEqual(go(tok0, "a" * 32), 200)
        self.post(KEYS[1], {"kind": "shutdown", "day": DAY})
        s = self.get(KEYS[0])
        self.assertEqual((s["mine"], s["confirmed"], s["count"]), ("expired", False, 1))
        self.assertEqual(go(tok0, "b" * 32), 409)  # broken group: QR blocked
        self.assertEqual(go(tok2, "b" * 32), 200)  # solo unaffected
        (street,) = self.c.get("/api/streets").json()["streets"]
        self.assertEqual(
            ([x["name"] for x in street["shops"]], street["groupConfirmed"]),
            (["가게2"], False),
        )
        self.time = at(NEXT, "09:00")
        for k in (0, 1, 2):
            self.assertTrue(self.get(KEYS[k])["previous"]["eligible"], k)
        row = self.c.get("/api/club-stats").json()["days"][0]
        self.assertEqual(
            (row["operated"], row["solo"], row["groupOperated"], row["visits"]),
            (3, 1, 2, 2),
        )

    def test_natural_end_does_not_cancel_others(self):
        self.join(0, start=1320, end=1350, last=1340)
        self.join(1, start=1320, end=1440, last=1430)
        self.join(2, start=1320, end=1440, last=1430)
        self.join(3, mode="solo", start=1320, end=1440, last=1430)
        self.time = at(DAY, "22:40")  # shop 0 ended on schedule
        tok = self.get(KEYS[1])["shops"][0][
            "checkin"
        ]  # ended shop 0 is no longer listed
        s = self.get(KEYS[1])
        self.assertEqual((s["mine"], s["count"]), ("confirmed", 3))
        self.assertTrue(
            self.c.get("/api/streets").json()["streets"][0]["groupConfirmed"]
        )
        self.post(KEYS[0], {"kind": "shutdown", "day": DAY}, 409)  # past own end
        r = self.c.post(f"/api/visit-code/{tok}", json={"visitor": "a" * 32})
        self.assertEqual(r.status_code, 200)

    def test_streets_scoped_to_invite_code(self):
        other = self.c.post(
            "/api/clubs", json={"area": "POI004", "title": "옆 골목"}
        ).json()["code"]
        self.join(0), self.join(1)
        h = {"X-Store-Key": KEYS[2]}
        body = {
            "kind": "join",
            "name": "다른집",
            "menu": "술",
            "address": "서울 용산구 9길",
            "last": 1350,
            "day": DAY,
        }
        r = self.c.post(f"/api/clubs/{other}", json=body, headers=h)
        self.assertEqual((r.json()["mine"], r.json()["count"]), ("waiting", 1))
        self.assertEqual(self.get(KEYS[0])["count"], 2)
        self.assertEqual(self.c.get("/api/streets").json()["streets"], [])

    # Shops' own regular hours: public, but never an extension.
    def regular(self, i, status=200, **kw):
        body = {"mode": "regular", "category": "cafe", "start": 1080, "end": 1260}
        return self.join(i, status, **(body | {"last": 1230} | kw))

    def streets(self):
        return self.c.get("/api/streets").json()["streets"]

    def test_regular_alone_is_public_without_qr_or_stats(self):
        self.regular(0, 422, category="bank")
        self.regular(0, 422, mode="night")
        self.join(0, 422, mode="regular", last=1230)  # hours required
        self.regular(0, 422, start=1300)  # start < last <= end
        s = self.regular(0, menu="드립 커피")
        self.assertEqual((s["mine"], s["count"], s["confirmed"]), ("regular", 1, False))
        shop = s["shops"][0]
        self.assertEqual(
            {k: shop[k] for k in ("mode", "status", "category", "regularEnd", "last")},
            {"mode": "regular", "status": "regular", "category": "cafe"}
            | {"regularEnd": 1260, "last": 1230},
        )
        self.assertNotIn("checkin", str(s))
        (street,) = self.streets()
        self.assertFalse(street["groupConfirmed"])
        row = street["shops"][0]
        self.assertEqual(
            {k: row[k] for k in ("mode", "start", "end", "last", "regularEnd")},
            {"mode": "regular", "start": 1080, "end": 1260, "last": 1230}
            | {"regularEnd": 1260},
        )
        self.assertNotIn("status", row)
        self.regular(1), self.regular(2)  # three regular shops: no pledge
        self.assertFalse(self.get(KEYS[0])["confirmed"])
        self.assertFalse(self.streets()[0]["groupConfirmed"])
        self.regular(3, 409, name="가게0", address="서울 용산구 0길")
        self.time = at(DAY, "20:30")  # past last order: off the map
        self.assertEqual(self.streets(), [])
        self.assertEqual(self.get(KEYS[0])["count"], 0)
        self.post(KEYS[0], {"kind": "shutdown", "day": DAY}, 409)  # not an extension
        self.time = at(NEXT, "09:00")
        self.assertIsNone(self.get(KEYS[0])["previous"]["eligible"] or None)
        r = {"kind": "report", "day": DAY, "count": 1, "sales": 1, "margin": 0}
        self.post(KEYS[0], r, 409)
        (row,) = self.c.get("/api/club-stats").json()["days"]
        self.assertEqual(
            (row["joined"], row["operated"], row["confirmed"]), (0, 0, False)
        )

    def test_regular_to_group_keeps_hours_until_three_extend(self):
        self.regular(0)
        s = self.join(0, mode="group", start=1320, end=1380, last=1350)
        mine = s["shops"][0]
        self.assertEqual(
            (s["mine"], mine["mode"], mine["start"], mine["regularEnd"]),
            ("waiting", "group", 1260, 1260),  # extension starts at regular end
        )
        self.join(0, 409, mode="group", start=1200, end=1380, last=1250)
        (street,) = self.streets()
        self.assertEqual(street["shops"][0]["mode"], "regular")  # unconfirmed
        self.regular(3)
        self.join(1, mode="group", start=1260, end=1380, last=1350)
        self.assertEqual(self.get(KEYS[0])["mine"], "waiting")  # regular not counted
        s = self.join(2, mode="group", start=1260, end=1380, last=1350)
        self.assertTrue(s["confirmed"])
        self.assertEqual(self.get(KEYS[0])["mine"], "confirmed")
        self.assertEqual(self.get(KEYS[3])["mine"], "regular")
        (street,) = self.streets()
        modes = {x["name"]: (x["mode"], x["start"]) for x in street["shops"]}
        self.assertEqual(modes["가게0"], ("group", 1260))
        self.assertEqual(modes["가게3"], ("regular", 1080))
        self.regular(0, 409)  # confirmed extension cannot fall back silently
        self.time = at(NEXT, "09:00")
        (row,) = self.c.get("/api/club-stats").json()["days"]
        self.assertEqual((row["joined"], row["operated"]), (3, 3))

    def test_group_lapse_or_leave_keeps_regular_and_solo_switch(self):
        self.regular(0, start=900, end=1200, last=1180)
        self.join(0, mode="group", start=1320, end=1380, last=1350)
        self.post(KEYS[0], {"kind": "leave", "day": DAY})  # pledge withdrawn
        s = self.get(KEYS[0])
        self.assertEqual((s["mine"], s["shops"][0]["mode"]), ("regular", "regular"))
        self.join(0, mode="group", start=1320, end=1380, last=1350)
        self.time = at(DAY, "19:01")  # deadline (start 20:00 - 60) passed unmet
        s = self.get(KEYS[0])
        self.assertEqual((s["mine"], s["shops"][0]["mode"]), ("expired", "regular"))
        self.assertEqual(self.streets()[0]["shops"][0]["mode"], "regular")
        s = self.join(0, mode="solo", start=1320, end=1380, last=1350)
        self.assertEqual(
            (s["mine"], s["shops"][0]["start"], s["shops"][0]["mode"]),
            ("confirmed", 1200, "solo"),
        )
        self.assertIn("checkin", s["shops"][0])
        self.assertEqual(self.streets()[0]["shops"][0]["mode"], "solo")
        self.post(KEYS[0], {"kind": "shutdown", "day": DAY})  # 휴점
        self.assertEqual(self.streets(), [])
        self.assertEqual(self.get(KEYS[0])["mine"], "closed")

    def test_regular_leave_and_photo(self):
        payload = (
            "data:image/webp;base64,"
            "UklGRiwAAABXRUJQVlA4TCAAAAAv38F3AAdQzvpH/wNCgsT/461E9D/jP//5z3/+85//Fw=="
        )
        url = self.regular(0, photo=payload)["shops"][0]["photo"]
        self.assertEqual(self.c.get(url).status_code, 200)
        self.post(KEYS[0], {"kind": "leave", "day": DAY})
        self.assertEqual(self.get(KEYS[0])["mine"], "none")
        self.assertEqual(self.c.get(url).status_code, 404)
        self.assertEqual(self.streets(), [])

    def test_night_clock_turns_at_six(self):
        t = lambda day, hhmm: clubs.clock(at(day, hhmm))
        self.assertEqual(
            (t(NEXT, "00:30")["day"], t(NEXT, "00:30")["minute"]), (DAY, 1470)
        )
        self.assertEqual(t(NEXT, "00:30")["previous"], "2026-12-17")
        self.assertEqual(
            (t(NEXT, "05:59")["day"], t(NEXT, "05:59")["minute"]), (DAY, 1799)
        )
        self.assertEqual(
            (t(NEXT, "06:00")["day"], t(NEXT, "06:00")["minute"]), (NEXT, 360)
        )

    def test_extension_past_midnight(self):
        late = self.join(2, start=1500, end=1800, last=1790)["shops"][0]
        self.assertEqual((late["end"], late["deadline"]), (1800, 1440))
        self.time = at(DAY, "23:00")
        s = self.join(0, mode="solo", start=1440, end=1560, last=1530)
        tok = next(x for x in s["shops"] if x["mine"])["checkin"]
        go = lambda v: (
            self.c.post(f"/api/visit-code/{tok}", json={"visitor": v}).status_code
        )
        self.time = at(NEXT, "00:30")  # still the night of DAY
        st = self.c.get("/api/streets").json()
        self.assertEqual((st["day"], st["minute"]), (DAY, 1470))
        self.assertEqual([x["end"] for x in st["streets"][0]["shops"]], [1560])
        self.assertEqual(go("a" * 32), 200)
        self.time = at(NEXT, "02:29")  # 02:00 end + 30
        self.assertEqual(self.streets(), [])
        self.assertEqual(go("b" * 32), 200)
        self.time = at(NEXT, "02:30")
        self.assertEqual(go("c" * 32), 409)
        self.time = at(NEXT, "08:59")
        p = self.get(KEYS[0])["previous"]
        self.assertEqual((p["day"], p["eligible"], p["end"]), (DAY, False, 1560))
        report = {
            "kind": "report",
            "day": DAY,
            "count": 4,
            "sales": 80000,
            "margin": 20000,
        }
        self.post(KEYS[0], report, 409)
        self.time = at(NEXT, "09:00")
        self.post(KEYS[0], report)
        row = self.c.get("/api/club-stats").json()["days"][0]
        self.assertEqual(
            (row["day"], row["operated"], row["visits"], row["orders"]), (DAY, 1, 2, 4)
        )

    def test_extend_confirmed_end(self):
        for i in (0, 1, 2):
            self.join(i)  # group 22:00-23:00, last 22:30
        tok = self.get(KEYS[0])["shops"][0]["checkin"]
        self.time = at(DAY, "22:40")  # past the group deadline, before its end
        self.join(0, end=1370, status=409)  # never shorter
        self.join(0, end=1440, last=1340, status=409)  # last order never earlier
        self.join(0, mode="solo", end=1440, last=1430, status=409)  # same mode
        self.join(0, start=1330, end=1440, last=1430, status=409)  # same start
        self.join(0, end=1440, last=1360, status=409)  # last already passed
        s = self.join(0, end=1500, last=1470)  # to 01:00
        own = next(x for x in s["shops"] if x["mine"])
        self.assertEqual(
            (s["confirmed"], own["status"], own["end"], own["last"], own["checkin"]),
            (True, "confirmed", 1500, 1470, tok),
        )
        self.time = at(DAY, "23:00")
        self.join(1, end=1440, last=1430, status=409)  # its own end reached
        self.time = at(NEXT, "00:50")
        self.assertEqual([x["end"] for x in self.streets()[0]["shops"]], [1500])
        self.time = at(NEXT, "01:29")
        info = self.c.get(f"/api/visit-code/{tok}").json()
        self.assertEqual((info["until"], info["state"]), (1530, "open"))

    def test_extend_from_regular_keeps_regular_end_as_start(self):
        self.regular(0, start=1080, end=1320, last=1300)
        self.time = at(DAY, "21:00")
        s = self.join(0, mode="solo", start=1080, end=1380, last=1370)
        self.assertEqual(
            (s["shops"][0]["start"], s["shops"][0]["status"]), (1320, "confirmed")
        )
        self.time = at(DAY, "22:50")
        s = self.join(0, mode="solo", start=1080, end=1560, last=1530)
        self.assertEqual(
            (s["shops"][0]["start"], s["shops"][0]["end"], s["shops"][0]["regularEnd"]),
            (1320, 1560, 1320),
        )

    def test_offer_discount_and_perk_are_separate(self):
        for bad in (
            {"discount": 51},
            {"discount": -1},
            {"discount": "10"},
            {"discount": True},
            {"perk": "가" * 21},
            {"perk": "음료\n한 잔"},
            {"perk": 3},
        ):
            self.join(0, 422, mode="solo", **bad)
        perk = "인증하면 음료 한 잔"
        s = self.join(0, mode="solo", discount=10, perk="  인증하면   음료 한 잔 ")
        self.assertEqual((s["shops"][0]["discount"], s["shops"][0]["perk"]), (10, perk))
        tok = s["shops"][0]["checkin"]

        def street():
            return self.streets()[0]["shops"][0]

        def visit():
            return self.c.get(f"/api/visit-code/{tok}").json()

        self.assertEqual((street()["discount"], street()["perk"]), (10, perk))
        self.assertEqual((visit()["discount"], visit()["perk"]), (10, perk))
        # Each join overwrites: only a perk now, then nothing at all.
        s = self.join(0, mode="solo", perk="디저트 무료")
        self.assertNotIn("discount", s["shops"][0])
        self.assertEqual(s["shops"][0]["perk"], "디저트 무료")
        s = self.join(0, mode="solo", discount=0, perk="  ")
        self.assertFalse({"discount", "perk"} & set(s["shops"][0]))
        self.assertFalse({"discount", "perk"} & (set(street()) | set(visit())))
        s = self.join(0, mode="solo", end=1440, discount=20)  # 더 연장하기
        self.assertEqual((s["shops"][0]["end"], s["shops"][0]["discount"]), (1440, 20))
        # Regular hours never carry an offer.
        s = self.regular(1, discount=10, perk="쿠폰")
        reg = next(x for x in s["shops"] if x["mode"] == "regular")
        self.assertFalse({"discount", "perk"} & set(reg))
        self.regular(1, 422, discount=60)


if __name__ == "__main__":
    unittest.main()
