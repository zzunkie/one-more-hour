"""Run with python -m unittest test_replay. No running server or production database needed."""

import os
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

sandbox = tempfile.TemporaryDirectory()
with patch.dict(os.environ, NIGHT_DB=str(Path(sandbox.name) / "test.sqlite")):
    import app


class Replay(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app.app)
        self.addCleanup(self.client.close)
        self.area = "jongno"
        self.run_id = self.night()["run"]
        self.do("new", minute=1170)
        self.run_id = self.night()["run"]

    def night(self):
        return self.client.get("/api/state").json()["nights"][self.area]

    def openings(self):
        return self.client.get("/api/open/" + self.area).json()["shops"]

    def do(self, kind, status=200, **fields):
        data = dict(kind=kind, area=self.area, run=self.run_id) | fields
        res = self.client.post("/api/action", json=data)
        self.assertEqual(res.status_code, status, res.text)
        return res.json()

    def test_race_emergency_and_round_isolation(self):
        self.assertFalse(self.openings())
        with ThreadPoolExecutor(max_workers=2) as pool:
            codes = list(
                pool.map(
                    lambda _: (
                        self.client.post(
                            "/api/action",
                            json=dict(kind="join", area=self.area, run=self.run_id),
                        ).status_code
                    ),
                    range(2),
                )
            )
        self.assertEqual(sorted(codes), [200, 409])
        self.assertEqual(len(self.openings()), 3)
        self.do("leave", 409)
        self.do("shutdown")
        self.assertFalse(self.openings())
        self.do("join", 409)
        self.do("join", shop=3)
        self.assertEqual(len(self.openings()), 3)
        self.do("new", minute=990)
        self.do("join", 409)
        self.assertNotIn("p1930", self.night()["forecast"])

    def test_clock_isolation_and_settlement(self):
        self.do("join")
        jongno = self.run_id
        self.area = "seongsu"
        self.run_id = self.night()["run"]
        self.do("new", minute=1170)
        self.run_id = self.night()["run"]
        self.do("leave", shop=1)
        self.do("join", shop=1)
        self.do("play")
        with patch.object(app.time, "time", return_value=app.time.time() + 20):
            self.assertTrue(self.night()["expired"])
        self.do("join", 409)
        self.assertFalse(self.openings())
        self.area = "jongno"
        self.run_id = jongno
        self.assertEqual(len(self.openings()), 3)
        self.do("visit", 409, visitor="a")
        self.do("advance", minute=1320)
        self.do("report", 409, count=2, sales=100000)
        for _ in range(2):
            self.do("visit", visitor="a")
        self.assertEqual(self.night()["visits"], 1)
        self.do("advance", minute=1350)
        self.assertEqual(len(self.openings()), 1)
        self.do("visit", 409, visitor="b")
        self.do("advance", minute=1980)
        self.assertFalse(self.openings())
        self.do("report", count=0, sales=0)
        self.do("report", count=2, sales=100000)
        self.assertEqual(
            self.night()["reports"], {"0": dict(count=2, sales=100000, margin=11850)}
        )
        self.do("report", 409, shop=3, count=2, sales=100000)

    def test_scenarios_and_rehearsal(self):
        for area, expected in (("jongno", 6), ("seongsu", 4)):
            self.area = area
            self.run_id = self.night()["run"]
            options = self.night()["scenarios"]
            self.assertEqual(len(options), expected)
            for option in options:
                night = self.do("scenario", scenario=option["id"])["nights"][area]
                self.run_id = night["run"]
                self.assertEqual(night["date"], option["date"])
                self.assertNotIn("y", night["forecast"])
                self.do("advance", minute=1980)
                self.assertGreater(self.night()["forecast"]["y"], 0)
        self.do("scenario", 409, scenario="jongno-quiet")
        s = self.do("rehearse", minute=990)
        self.assertEqual(s["nights"]["jongno"]["scenario"], "jongno-lantern")
        self.assertEqual(s["nights"]["seongsu"]["forecast"]["p1930"], 12269)

    def test_live_rollover_and_rehearsal_preserve_settlement(self):
        from datetime import datetime, timedelta

        now = datetime(2026, 12, 18, 16, 30, tzinfo=app.city.KST)
        with (
            patch.object(app, "now_kst", return_value=now) as clock,
            patch.object(
                app.city, "live", return_value=dict(places=[], configured=False)
            ),
        ):
            self.do("scenario", scenario="live")
            self.run_id = self.night()["run"]
            self.assertEqual(self.night()["forecast"], {})
            self.assertEqual(self.night()["minute"], 990)
            self.do("advance", minute=1170)
            self.assertEqual(self.night()["joined"], [])
            for i in range(3):
                self.do("join", shop=i)
            self.do("advance", minute=1320)
            self.do("visit", visitor="local")
            self.do("clock")
            self.assertEqual(self.night()["minute"], 990)
            original = self.run_id
            self.do("rehearse", minute=1170)
            self.run_id = self.night()["run"]
            self.do("scenario", scenario="live")
            self.assertEqual(self.night()["run"], original)
            self.assertEqual(self.night()["visits"], 1)
            clock.return_value = now + timedelta(hours=16)
            self.run_id = original
            self.assertEqual(self.night()["joined"], [])
            self.do("report", 409, count=2, sales=100000)
            clock.return_value += timedelta(hours=1)
            result = self.do("report", count=2, sales=100000)
            self.assertEqual(
                result["previous"]["jongno"]["reports"]["0"]["margin"], 11850
            )
            self.run_id = self.night()["run"]
            self.do("rehearse", minute=1170)
