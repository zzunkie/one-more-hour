"""Offline fixtures reflect the integrated citydata JSON response."""

import json
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import city


def fixture(place, now):
    def stamp(hour):
        return now.strftime(f"%Y-%m-%d {hour}:00")

    return {
        "CITYDATA": {
            "AREA_NM": place,
            "LIVE_PPLTN_STTS": [
                dict(
                    AREA_NM=place,
                    AREA_CONGEST_LVL="보통",
                    AREA_PPLTN_MIN="4000",
                    AREA_PPLTN_MAX="4500",
                    PPLTN_TIME=now.strftime("%Y-%m-%d %H:%M"),
                    NON_RESNT_PPLTN_RATE="64.5",
                    FCST_PPLTN=[
                        dict(
                            FCST_TIME=stamp(h),
                            FCST_PPLTN_MIN="3000",
                            FCST_PPLTN_MAX="3500",
                            FCST_CONGEST_LVL="여유",
                        )
                        for h in (21, 22, 23)
                    ],
                )
            ],
            "LIVE_CMRCL_STTS": dict(
                AREA_CMRCL_LVL="보통",
                AREA_SH_PAYMENT_CNT="54",
                AREA_SH_PAYMENT_AMT_MIN=1000000,
                AREA_SH_PAYMENT_AMT_MAX=1100000,
                CMRCL_TIME=now.strftime("%Y%m%d %H%M"),
                CMRCL_RSB=[
                    dict(
                        RSB_LRG_CTGR=group,
                        RSB_MID_CTGR=name,
                        RSB_SH_PAYMENT_CNT=cnt,
                        RSB_PAYMENT_LVL="바쁜",
                        RSB_SH_PAYMENT_AMT_MIN=10000,
                        RSB_SH_PAYMENT_AMT_MAX=15000,
                    )
                    for group, name, cnt in [
                        ("음식·음료", "카페", 6),
                        ("유통", "편의점", 24),
                        ("음식·음료", "한식", 15),
                    ]
                ],
            ),
            "WEATHER_STTS": [
                dict(TEMP="-1.3", PRECPT_TYPE="없음", PCP_MSG="맑음", PM25_INDEX="보통")
            ],
            "EVENT_STTS": [
                dict(
                    EVENT_NM="골목 음악회",
                    EVENT_PERIOD=now.date().isoformat(),
                    EVENT_PLACE=place,
                    URL="javascript:alert(1)",
                )
                for _ in range(7)
            ],
        }
    }


class City(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 12, 18, 19, 30, tzinfo=city.KST)
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.enterContext(patch.object(city, "folder", Path(self.tmp.name)))
        self.enterContext(
            patch.dict(city.os.environ, NIGHT_SEOUL_KEY="", NIGHT_SEOUL_HTTP="")
        )
        self.enterContext(patch.object(city, "_latest", None))

    def test_integrated(self):
        data = fixture("익선동", self.now)
        result = city.parse(json.dumps(data), "익선동", self.now)
        self.assertEqual(result["forecast_22"]["low"], 3000)
        self.assertEqual(result["forecast_23"], result["fcst"][2])
        self.assertEqual(result["non_resident_rate"], 64.5)
        self.assertEqual(
            result["food"][0],
            dict(name="한식", cnt=15, level="바쁜", min=10000, max=15000),
        )
        self.assertEqual(len(result["food"]), 2)
        self.assertEqual(result["payment_max"], 1100000)
        self.assertEqual(result["temp"], -1.3)
        self.assertEqual(len(result["events"]), 5)
        self.assertEqual(result["events"][0]["url"], "")
        self.assertIsNone(
            city.parse(data, "익선동", self.now + timedelta(days=1))["forecast_22"]
        )

    def test_invalid(self):
        for k, v in [
            ("PPLTN_TIME", "2026-12-18 20:00"),
            ("AREA_PPLTN_MIN", "5000"),
            ("AREA_PPLTN_MAX", "10000001"),
            ("NON_RESNT_PPLTN_RATE", "NaN"),
            ("AREA_CONGEST_LVL", "unknown"),
            ("AREA_NM", "성수카페거리"),
        ]:
            data = fixture("익선동", self.now)
            data["CITYDATA"]["LIVE_PPLTN_STTS"][0][k] = v
            with self.subTest(k=k), self.assertRaises(ValueError):
                city.parse(data, "익선동", self.now)

    def test_outage_preserves_place_and_time(self):
        item = city.parse(fixture("익선동", self.now), "익선동", self.now)
        with patch.object(city, "fetch", return_value=item) as fetch:
            fresh = city.record("익선동", "", self.now, True)
            city.record("익선동", "", self.now + timedelta(minutes=4), True)
            self.assertEqual(fetch.call_count, 1)
        self.assertEqual(fresh["status"], "current")
        with patch.object(city, "fetch", side_effect=TimeoutError):
            old = city.record("익선동", "", self.now + timedelta(hours=1), True)
            other = city.record("성수카페거리", "", self.now, True)
        self.assertEqual(old["status"], "saved")
        self.assertEqual(old["observed"], fresh["observed"])
        self.assertEqual(other["status"], "unavailable")

    def test_key_reload_and_sample_isolation(self):
        with patch.object(city, "fetch", side_effect=TimeoutError) as fetch:
            city.os.environ["NIGHT_SEOUL_KEY"] = "X" * 20
            result = city.current(True)
            self.assertEqual(fetch.call_count, 1)
            self.assertEqual(fetch.call_args.args[0], city.SAMPLE)
            self.assertEqual(
                [r["status"] for r in result["places"]], ["empty"] * 3 + ["unavailable"]
            )
            city.os.environ["NIGHT_SEOUL_HTTP"] = "1"
            self.assertTrue(city.current()["configured"])
            city.os.environ["NIGHT_SEOUL_HTTP"] = ""
            path = city.folder / "seoul_key"
            path.write_text("  " + "Y" * 20 + "\n")
            self.assertTrue(city.credential() == "X" * 20)
            city.os.environ["NIGHT_SEOUL_KEY"] = ""
            result = city.current(True)
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            self.assertEqual([r["place"] for r in result["places"]], list(city.PLACES))
            self.assertNotIn("Y" * 20, json.dumps(result))
            path.write_text("Y" * 20 + "\ninvalid")
            self.assertFalse(city.credential())

    def test_upstream_errors_are_generic(self):
        with patch.object(city, "HTTPConnection") as conn:
            conn.return_value.request.side_effect = OSError("private value")
            with self.assertRaises(ValueError) as exc:
                city.fetch("익선동", "private value", self.now)
            self.assertNotIn("private", str(exc.exception))


class Places(unittest.TestCase):
    """121 individual lookups: code validation, freshness, cooldown, burst budget."""

    def setUp(self):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient

        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.enterContext(patch.object(city, "folder", Path(self.tmp.name)))
        self.enterContext(
            patch.dict(city.os.environ, NIGHT_SEOUL_KEY="K" * 20, NIGHT_SEOUL_HTTP="1")
        )
        self.enterContext(patch.object(city, "_tries", {}))
        self.enterContext(patch.object(city, "_window", []))
        self.clock = [1000.0]
        self.enterContext(patch.object(city.time, "monotonic", lambda: self.clock[0]))
        self.now = now = datetime(2026, 12, 18, 19, 30, tzinfo=city.KST)

        class Fixed(datetime):
            @classmethod
            def now(cls, tz=None):
                return now

        self.enterContext(patch.object(city, "datetime", Fixed))
        app = FastAPI()
        app.include_router(city.router)
        self.client = TestClient(app)

    def fake(self, place, key, now):
        return city.parse(fixture(place, self.now), place, now)

    def test_catalog(self):
        data = self.client.get("/api/places").json()
        self.assertEqual(len(data), 121)
        self.assertEqual(data["POI001"], "강남 MICE 관광특구")
        self.assertEqual(data["POI004"], "이태원 관광특구")
        source = Path(__file__).parent.parent / "ideas/flow/places.json"
        if source.exists():
            self.assertEqual(data, json.loads(source.read_text()))

    def test_code_validation(self):
        with patch.object(city, "fetch") as fetch:
            for code in ("POI999", "poi004", "POI0044", "POI04", "X", "POI004%2F.."):
                with self.subTest(code=code):
                    self.assertEqual(
                        self.client.get(f"/api/city/{code}").status_code, 404
                    )
            self.assertEqual(fetch.call_count, 0)

    def test_fetch_once_then_cache(self):
        with patch.object(city, "fetch", side_effect=self.fake) as fetch:
            first = self.client.get("/api/city/POI004").json()
            again = self.client.get("/api/city/POI004").json()
        self.assertEqual(fetch.call_count, 1)
        self.assertEqual(fetch.call_args.args[0], "이태원 관광특구")
        for item in (first, again):
            self.assertEqual(item["status"], "current")
        self.assertEqual(first["code"], "POI004")
        self.assertEqual(first["place"], "이태원 관광특구")
        self.assertEqual(first["level"], "보통")
        self.assertEqual((first["low"], first["high"]), (4000, 4500))
        self.assertEqual(first["temp"], -1.3)
        self.assertRegex(first["observed"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:00\+09:00$")
        self.assertEqual(set(first["fcst"][0]), {"time", "level", "low", "high"})
        self.assertRegex(first["fcst"][0]["time"], r"^\d{4}-\d\d-\d\d \d\d:\d\d$")
        self.assertLessEqual({"name", "period", "place"}, set(first["events"][0]))
        self.assertNotIn("failed", first)
        self.assertNotIn("K" * 20, json.dumps(first, ensure_ascii=False))

    def test_failure_cooldown_and_saved(self):
        with patch.object(city, "fetch", side_effect=TimeoutError("K" * 20)) as fetch:
            a = self.client.get("/api/city/POI004")
            b = self.client.get("/api/city/POI004")
        self.assertEqual(fetch.call_count, 1)
        self.assertEqual(a.json()["status"], "unavailable")
        self.assertEqual(b.json()["status"], "unavailable")
        self.assertNotIn("K" * 20, a.text)
        # A reading older than 15 minutes is "saved", not "current".
        old = city.parse(
            fixture("이태원 관광특구", self.now - timedelta(minutes=30)),
            "이태원 관광특구",
            self.now - timedelta(minutes=30),
        )
        (city.folder / "이태원 관광특구.json").write_text(
            json.dumps(old, ensure_ascii=False)
        )
        with patch.object(city, "fetch", side_effect=TimeoutError) as fetch:
            saved = self.client.get("/api/city/POI004").json()
            self.assertEqual(fetch.call_count, 0)  # still inside 5-minute cooldown
        self.assertEqual(saved["status"], "saved")
        self.assertEqual(saved["observed"], old["observed"])

    def test_burst_budget(self):
        codes = sorted(city.POI)[: city.BURST + 5]
        with patch.object(city, "fetch", side_effect=TimeoutError) as fetch:
            for code in codes:
                self.client.get(f"/api/city/{code}")
            self.assertEqual(fetch.call_count, city.BURST)
            self.clock[0] += 61
            self.client.get(f"/api/city/{codes[-1]}")
            self.assertEqual(fetch.call_count, city.BURST + 1)

    def test_no_key_only_sample(self):
        city.os.environ.update(NIGHT_SEOUL_KEY="", NIGHT_SEOUL_HTTP="")
        with patch.object(city, "fetch", side_effect=self.fake) as fetch:
            other = self.client.get("/api/city/POI004").json()
            sample = self.client.get("/api/city/POI009").json()
        self.assertEqual(other["status"], "unavailable")
        self.assertEqual(sample["place"], city.SAMPLE)
        self.assertEqual(sample["status"], "current")
        self.assertEqual([c.args[1] for c in fetch.call_args_list], ["sample"])


class Baseline(unittest.TestCase):
    def test_only_four_matching_weekday_observations(self):
        today = datetime(2026, 12, 18, 19, 30, tzinfo=city.KST)
        item = None
        for i in (4, 3, 2, 1):
            for minute in (5, 0, 20):
                ts = (today - timedelta(weeks=i)).replace(hour=22, minute=minute)
                new = {
                    "observed": ts.isoformat(),
                    "low": 100 * i + minute,
                    "high": 100 * i + minute + 100,
                }
                new["_observations"] = city.remember(item, new, today)
                item = new
            if i > 1:
                self.assertEqual(city.baseline(item["_observations"], today), [])
        self.assertEqual(
            city.baseline(item["_observations"], today),
            [dict(hour=22, low=250, high=350, weeks=4)],
        )
        self.assertEqual(
            city.baseline(item["_observations"], today + timedelta(days=1)), []
        )


class Composition(unittest.TestCase):
    def test_aggregate_shares_are_separate_and_missing_is_not_zero(self):
        instant = datetime(2026, 12, 18, 19, 0, tzinfo=city.KST)
        data = fixture("익선동", instant)
        data["CITYDATA"]["LIVE_PPLTN_STTS"][0].update(
            MALE_PPLTN_RATE="43.2",
            FEMALE_PPLTN_RATE="56.8",
            PPLTN_RATE_0="0.0",
            PPLTN_RATE_20="35.4",
            PPLTN_RATE_30="*",
            PPLTN_RATE_40="101.1",
        )
        data["CITYDATA"]["LIVE_CMRCL_STTS"].update(
            CMRCL_20_RATE=32.6, CMRCL_FEMALE_RATE=62.4
        )
        r = city.parse(data, "익선동", instant)["demographics"]
        self.assertEqual(
            r["population"],
            {"male": 43.2, "female": 56.8, "ages": {"0": 0, "20": 35.4}},
        )
        self.assertEqual(r["spending"], {"female": 62.4, "ages": {"20": 32.6}})
