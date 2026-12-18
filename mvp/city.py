"""Integrated Seoul citydata. Only normalized, place-specific fields leave this module."""

import json
import os
import re
import stat
import threading
import time
from datetime import datetime, timedelta
from http.client import HTTPConnection
from pathlib import Path
from urllib.parse import quote, urlsplit
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException

KST = ZoneInfo("Asia/Seoul")
router = APIRouter()
folder = Path(os.getenv("NIGHT_CITY_DIR", Path(__file__).parent / ".private"))
lock = threading.Lock()
SAMPLE = "광화문·덕수궁"
PILOTS = {"jongno": "익선동", "seongsu": "성수카페거리"}
PLACES = (*PILOTS.values(), "종로·청계 관광특구")
LEVELS = ("여유", "보통", "약간 붐빔", "붐빔")
MAX_BYTES = 4_000_000


def load_poi():
    """121 Seoul citydata places, POI code -> exact AREA_NM. Fail closed on bad data."""
    data = json.loads((Path(__file__).parent / "places.json").read_text())
    if not isinstance(data, dict) or not all(
        re.fullmatch(r"POI[0-9]{3}", k) and string(v, 60) == v and v
        for k, v in data.items()
    ):
        raise ValueError("places.json")
    return dict(sorted(data.items()))


CODE = re.compile(r"POI[0-9]{3}").fullmatch
PLACE_TTL = 300  # one upstream attempt per place per 5 minutes, success or failure
BURST = 20  # at most this many upstream attempts per minute across all places


def credential():
    path = folder / "seoul_key"
    env = os.getenv("NIGHT_SEOUL_KEY", "").strip()
    valid = re.compile("[A-Za-z0-9]{10,100}").fullmatch
    try:
        with open(
            path,
            "rb",
            opener=lambda p, f: os.open(p, f | os.O_NOFOLLOW | os.O_NONBLOCK),
        ) as stream:
            mode = os.fstat(stream.fileno()).st_mode
            if not stat.S_ISREG(mode):
                return ""
            if stat.S_IMODE(mode) != 0o600:
                os.fchmod(stream.fileno(), 0o600)
            if valid(env):
                return env
            raw = stream.read(257)
            key = raw.decode("ascii").strip()
            if len(raw) < 257 and valid(key):
                return key
    except (OSError, UnicodeError):
        pass
    return env if valid(env) and os.getenv("NIGHT_SEOUL_HTTP") == "1" else ""


def string(value, limit=120):
    if (
        not isinstance(value, str)
        or len(value) > limit
        or any(ord(c) < 32 for c in value)
    ):
        return ""
    return value.strip()


def number(value, maximum=10**13, minimum=0, decimal=False):
    if value in (None, "", "-"):
        return None
    if not re.fullmatch(
        r"-?[0-9]{1,14}" + (r"(?:\.[0-9]{1,6})?" if decimal else ""), str(value)
    ):
        raise ValueError()
    result = float(value) if decimal else int(value)
    if not minimum <= result <= maximum:
        raise ValueError()
    return result


def bounds(row, prefix, population=False):
    cap = 10_000_000 if population else 10**13
    lo, hi = (number(row.get(prefix + k), cap) for k in ("MIN", "MAX"))
    if lo is None or hi is None:
        if population:
            raise ValueError()
        return None, None
    if hi < lo:
        raise ValueError()
    return lo, hi


def timestamp(value):
    return datetime.strptime(string(value), "%Y-%m-%d %H:%M").replace(tzinfo=KST)


def rows(value):
    if isinstance(value, dict):
        return [value]
    return [r for r in value if isinstance(r, dict)] if isinstance(value, list) else []


def first(value):
    return next(iter(rows(value)), {})


def commerce(row, now):
    lo, hi = bounds(row, "AREA_SH_PAYMENT_AMT_")
    food = []
    for r in rows(row.get("CMRCL_RSB")):
        name = string(r.get("RSB_MID_CTGR"), 50)
        if not name or not (
            "음식" in string(r.get("RSB_LRG_CTGR"))
            or name
            in ("한식", "일식/중식/양식", "카페", "제과/커피/패스트푸드", "기타요식")
        ):
            continue
        a, b = bounds(r, "RSB_SH_PAYMENT_AMT_")
        food.append(
            dict(
                name=name,
                level=string(r.get("RSB_PAYMENT_LVL"), 20),
                cnt=number(r.get("RSB_SH_PAYMENT_CNT"), 10**8),
                min=a,
                max=b,
            )
        )
    food.sort(key=lambda r: r["cnt"] or 0, reverse=True)
    stamp = string(row.get("CMRCL_TIME"))
    if stamp:
        dt = (
            datetime.strptime(stamp, "%Y%m%d %H%M").replace(tzinfo=KST)
            if "-" not in stamp
            else timestamp(stamp)
        )
        if dt > now + timedelta(minutes=5):
            raise ValueError()
        stamp = dt.isoformat()
    return dict(
        commercial_level=string(row.get("AREA_CMRCL_LVL"), 20),
        payment_cnt=number(row.get("AREA_SH_PAYMENT_CNT"), 10**8),
        payment_min=lo,
        payment_max=hi,
        cmrcl_time=stamp,
        food=food[:5],
    )


def events(data, now):
    result = []
    for r in rows(data):
        name = string(r.get("EVENT_NM"), 250)
        period = string(r.get("EVENT_PERIOD"))
        dates = re.findall(r"\d{4}-\d\d-\d\d", period)
        if not name or dates and dates[-1] < now.date().isoformat():
            continue
        url = string(r.get("URL"), 1024)
        try:
            parsed = urlsplit(url)
            if (
                parsed.scheme not in ("http", "https")
                or not parsed.hostname
                or parsed.username
            ):
                url = ""
        except ValueError:
            url = ""
        result.append(
            dict(name=name, period=period, place=string(r.get("EVENT_PLACE")), url=url)
        )
        if len(result) == 5:
            break
    return result


def composition(row, spending=False):
    """Separate live population proportions and domestic card-user proportions."""

    def ratio(key):
        try:
            val = number(row.get(key), 100, 0, True)
        except (ValueError, TypeError):
            return None
        return val

    result = {}
    for k in ("male", "female"):
        key = f"CMRCL_{k.upper()}_RATE" if spending else f"{k.upper()}_PPLTN_RATE"
        val = ratio(key)
        if val is not None:
            result[k] = val
    ages = {}
    for age in range(10, 70, 10) if spending else range(0, 80, 10):
        key = f"CMRCL_{age}_RATE" if spending else f"PPLTN_RATE_{age}"
        val = ratio(key)
        if val is not None:
            ages[str(age)] = val
    if ages:
        result["ages"] = ages
    return result


def parse(payload, place, now):
    if isinstance(payload, (bytes, str)):
        if len(payload) > MAX_BYTES:
            raise ValueError()
        payload = json.loads(payload)
    data = payload.get("CITYDATA") if isinstance(payload, dict) else None
    if not isinstance(data, dict) or data.get("AREA_NM") != place:
        raise ValueError()
    row = first(data.get("LIVE_PPLTN_STTS"))
    level = row.get("AREA_CONGEST_LVL")
    observed = timestamp(row.get("PPLTN_TIME"))
    if (
        row.get("AREA_NM", place) != place
        or level not in LEVELS
        or observed > now + timedelta(minutes=5)
    ):
        raise ValueError()
    low, high = bounds(row, "AREA_PPLTN_", True)
    hourly = {}
    for f in rows(row.get("FCST_PPLTN")):
        dt = timestamp(f.get("FCST_TIME"))
        if dt <= observed or dt > observed + timedelta(days=2) or dt.minute:
            continue
        lvl = f.get("FCST_CONGEST_LVL")
        if lvl and lvl not in LEVELS:
            raise ValueError()
        a, b = bounds(f, "FCST_PPLTN_", True)
        hourly[dt] = dict(
            time=dt.strftime("%Y-%m-%d %H:%M"), level=lvl or None, low=a, high=b
        )

    def at(hour):
        return hourly.get(now.replace(hour=hour, minute=0, second=0, microsecond=0))

    weather = first(data.get("WEATHER_STTS"))
    return dict(
        place=place,
        level=level,
        observed=observed.isoformat(),
        fetched=now.isoformat(),
        low=low,
        high=high,
        demographics=dict(
            population=composition(row),
            spending=composition(first(data.get("LIVE_CMRCL_STTS")), True),
        ),
        non_resident_rate=number(row.get("NON_RESNT_PPLTN_RATE"), 100, decimal=True),
        forecast_22=at(22),
        forecast_23=at(23),
        fcst=[hourly[k] for k in sorted(hourly)],
        **commerce(first(data.get("LIVE_CMRCL_STTS")), now),
        events=events(data.get("EVENT_STTS"), now),
        temp=number(weather.get("TEMP"), 65, -65, True),
        precpt_type=string(weather.get("PRECPT_TYPE")),
        pcp_msg=string(weather.get("PCP_MSG"), 240),
        pm25_index=string(weather.get("PM25_INDEX"), 20),
    )


def fetch(place, key, now):
    # Avoid HTTP client URL logs, redirects and propagating upstream errors.
    conn = HTTPConnection("openapi.seoul.go.kr", 8088, timeout=4)
    try:
        conn.set_debuglevel(0)
        conn.request("GET", f"/{quote(key, safe='')}/json/citydata/1/5/{quote(place)}")
        response = conn.getresponse()
        if response.status == 200:
            item = parse(response.read(MAX_BYTES + 1), place, now)
            if key == "sample" or key not in json.dumps(item, ensure_ascii=False):
                return item
    except Exception:
        pass
    finally:
        conn.close()
    raise ValueError("서울시 자료를 받지 못했습니다.")


def remember(old, item, now):
    """One near-the-hour observation per place, date and hour. Never use forecasts."""
    history = dict((old or {}).get("_observations", {}))
    cutoff = (now - timedelta(days=28)).strftime("%Y-%m-%d")
    history = {k: v for k, v in history.items() if k[:10] >= cutoff}
    for source in (old, item):
        if not source or "low" not in source or "high" not in source:
            continue
        stamp = datetime.fromisoformat(source["observed"]).astimezone(KST)
        if stamp.minute > 10:
            continue
        k = stamp.strftime("%Y-%m-%d %H")
        row = [stamp.minute, source["low"], source["high"]]
        if k not in history or history[k][0] >= stamp.minute:
            history[k] = row
    return history


def baseline(history, now):
    weeks = [(now - timedelta(weeks=i)).strftime("%Y-%m-%d") for i in range(1, 5)]
    out = []
    for hour in range(24):
        obs = [history.get(f"{day} {hour:02d}") for day in weeks]
        if all(obs):
            out.append(
                dict(
                    hour=hour,
                    low=sum(r[1] for r in obs) / 4,
                    high=sum(r[2] for r in obs) / 4,
                    weeks=4,
                )
            )
    return out


def record(place, key, now, refresh):
    target = folder / (place + ".json")
    try:
        raw = target.read_text()
        item = json.loads(raw)
        if (
            item["place"] != place
            or not isinstance(item.get("fcst"), list)
            or any(
                not isinstance(r, dict) or not isinstance(r.get("time"), str)
                for r in item["fcst"]
            )
            or (key and key != "sample" and key in raw)
        ):
            raise ValueError()
        observed = datetime.fromisoformat(item["observed"])
        fetched = datetime.fromisoformat(item["fetched"])
        if not observed <= fetched + timedelta(minutes=5) or fetched > now:
            raise ValueError()
    except (OSError, ValueError, TypeError, KeyError):
        item = None
    failed = False
    if refresh and (not item or now - fetched >= timedelta(minutes=5)):
        try:
            new = fetch(place, key, now)
            stamp = datetime.fromisoformat(new["observed"])
            if item and stamp < observed:
                raise ValueError()
            folder.mkdir(mode=0o700, exist_ok=True)
            tmp = target.with_suffix(".tmp")
            new["_observations"] = remember(item, new, now)
            tmp.write_text(json.dumps(new, ensure_ascii=False))
            tmp.replace(target)
            item, observed, fetched = new, stamp, now
        except Exception:
            failed = True
    if not item:
        return dict(place=place, status="unavailable" if failed else "empty")
    fresh = (
        now - observed <= timedelta(minutes=15)
        and now - fetched < timedelta(minutes=5)
        and not failed
    )
    item["usual"] = baseline(item.pop("_observations", {}), now)
    for hour in (22, 23):
        item[f"forecast_{hour}"] = next(
            (
                r
                for r in item["fcst"]
                if r["time"] == now.strftime(f"%Y-%m-%d {hour}:00")
            ),
            None,
        )
    return dict(**item, status="current" if fresh else "saved", failed=failed)


# Fetch outside the SQLite transaction. A slow or disconnected provider must never
# delay check-ins, clock changes or the SSE stream.
_latest = None
_next = 0
_running = False
_guard = threading.Lock()
POI = load_poi()


@router.get("/api/city")
def current(refresh: bool = False):
    global _latest, _next
    with lock:
        key = credential()
        now = datetime.now(KST)
        rows = [record(p, key, now, refresh and bool(key)) for p in PLACES]
        if not key:
            rows.append(record(SAMPLE, "sample", now, refresh))
        result = dict(places=rows, configured=bool(key), sample=SAMPLE)
        if refresh:
            with _guard:
                _latest = result
                _next = time.monotonic() + 60
        return result


def worker():
    global _running
    try:
        current(True)
    finally:
        with _guard:
            _running = False


def live():
    global _running
    ready = bool(credential())
    with _guard:
        valid = _latest and _latest["configured"] == ready
        if not _running and (not valid or time.monotonic() >= _next):
            _running = True
            threading.Thread(target=worker, daemon=True).start()
        return _latest if valid else dict(configured=ready, places=[], sample=SAMPLE)


# Individual lookups for the 121 places. Only the requested place is fetched; the
# per-place cooldown also covers failures, and a global budget caps bursts.
_tries = {}
_window = []


def _allow(place):
    clock = time.monotonic()
    with _guard:
        if clock - _tries.get(place, -PLACE_TTL) < PLACE_TTL:
            return False
        _window[:] = [t for t in _window if clock - t < 60]
        if len(_window) >= BURST:
            return False
        _tries[place] = clock
        _window.append(clock)
        return True


@router.get("/api/places")
def places():
    return POI


@router.get("/api/city/{code}")
def place(code: str):
    if not CODE(code) or code not in POI:
        raise HTTPException(404, "알 수 없는 장소 코드입니다.")
    name = POI[code]
    key = credential()
    if not key and name == SAMPLE:
        key = "sample"
    with lock:
        now = datetime.now(KST)
        ready = bool(key) and record(name, key, now, False).get("status") != "current"
        item = record(name, key, now, ready and _allow(name))
    item.pop("failed", None)
    if item["status"] == "empty":
        item["status"] = "unavailable"
    return dict(code=code, **item)
