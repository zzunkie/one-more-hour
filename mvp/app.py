"""Local, single-worker live and replay server for 한 시간 더."""

import asyncio
import csv
import io
import json
import os
import secrets
import sqlite3
import time
from contextlib import contextmanager
from datetime import datetime, timedelta
from pathlib import Path
from typing import Literal

import segno
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

import alerts
import city
import clubs
from phone import Phone

ROOT = Path(__file__).resolve().parent
DB = Path(os.environ.get("NIGHT_DB", ROOT / "demo.sqlite"))
app = FastAPI(title="한 시간 더")
app.add_middleware(
    TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"]
)
app.include_router(alerts.router)
app.include_router(city.router)
app.include_router(clubs.router)


@app.middleware("http")
async def local_controls(request: Request, call_next):
    if request.method == "POST" and request.headers.get("origin") not in (
        None,
        str(request.base_url).rstrip("/"),
    ):
        return Response(status_code=403)
    response = await call_next(request)
    if request.url.path.startswith("/static/") and request.url.path.endswith(
        (".js", ".css")
    ):
        response.headers["Cache-Control"] = "no-cache"
    return response


app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")
# Replay minutes after midnight, next day 09:00 = 1980.
AFTERNOON, EVENING, DEADLINE, OPEN, CLOSE, MORNING = 990, 1170, 1260, 1320, 1380, 1980
LIMIT = 3
SCENARIOS = {
    "jongno": {
        "jongno-lantern": (
            "2026-05-16",
            "연등회",
            "연등행렬 · 22시 종각 종료",
            "Parade ends at Jonggak at 22:00",
        ),
        "jongno-hanbok": (
            "2026-09-11",
            "종로한복축제",
            "종로한복축제 · 21시 사직동 종료",
            "Hanbok Festival ends at Sajik-dong at 21:00",
        ),
        "jongno-winter": (
            "2025-12-21",
            "연말 빛초롱 시즌",
            "연말 빛초롱 시즌",
            "Seoul Lantern Festival season",
        ),
        "jongno-march1": (
            "2026-03-01",
            "삼일절 연휴",
            "삼일절 연휴",
            "Independence Movement Day weekend",
        ),
        "jongno-weekday": (
            "2026-01-15",
            "행사 없는 평일 급증",
            "행사 없는 평일 급증",
            "Weekday crowd surge",
        ),
        "jongno-quiet": ("2026-06-09", "한산한 평일", "한산한 평일", "Quiet weekday"),
    },
    "seongsu": {
        "seongsu-mayday": (
            "2026-04-30",
            "근로자의 날 전날",
            "근로자의 날 전날",
            "Eve of Labor Day",
        ),
        "seongsu-children": (
            "2026-05-04",
            "어린이날 전날",
            "어린이날 전날",
            "Eve of Children's Day",
        ),
        "seongsu-oct2": (
            "2026-10-02",
            "개천절 연휴 전날",
            "개천절 연휴 전날",
            "Before National Foundation Day weekend",
        ),
        "seongsu-quiet": ("2026-06-09", "한산한 평일", "한산한 평일", "Quiet weekday"),
    },
}
DEFAULT_SCENARIOS = {k: next(iter(v)) for k, v in SCENARIOS.items()}
PLACE_BY_AREA = city.PILOTS
PILOTS = {
    "jongno": (
        "3120009",
        [
            (200, "달빛식당", "Dalbit Kitchen", "된장찌개", "Soybean stew", 1350),
            (88, "골목우동", "Alley Udon", "유부우동", "Tofu udon", 1340),
            (210, "종로전집", "Jongno Jeon", "해물파전", "Seafood pancake", 1360),
            (629, "온기국밥", "Ongi Gukbap", "소고기국밥", "Beef soup", 1355),
        ],
    ),
    "seongsu": (
        "3130071",
        [
            (
                199,
                "성수밥상",
                "Seongsu Table",
                "돌솥비빔밥",
                "Stone pot bibimbap",
                1350,
            ),
            (98, "저녁소바", "Evening Soba", "메밀소바", "Buckwheat noodles", 1345),
            (111, "공방반점", "Gongbang Wok", "짬뽕", "Spicy noodle soup", 1360),
            (216, "나루분식", "Naru Bunsik", "떡볶이", "Spicy rice cakes", 1355),
        ],
    ),
}


def inside(poly, y, x):
    return (
        sum(
            (u > y) != (v > y) and x < (b - a) * (y - u) / (v - u) + a
            for (u, a), (v, b) in zip(poly, poly[1:] + poly[:1])
        )
        % 2
    )


def load_pilots():
    # The distributable directory only contains the validated pilot subset.
    if not (ROOT.parent / "prototype/data.json").is_file() or not all(
        (ROOT.parent / "analysis" / name).is_file()
        for name in ("two_stage_pilots.csv", "trdar_area.csv")
    ):
        return json.loads((ROOT / "replay/pilots.json").read_text(encoding="utf-8"))
    sales = json.loads((ROOT / "sales.json").read_text())
    sample = json.loads((ROOT.parent / "prototype/data.json").read_text())
    with (ROOT.parent / "analysis/trdar_area.csv").open() as f:
        districts = {r["TRDAR_CD"]: r for r in csv.DictReader(f)}
    with (ROOT.parent / "analysis/two_stage_pilots.csv").open() as f:
        rows = {(r["dong"], r["date"]): r for r in csv.DictReader(f)}
    data = {}
    for area in sample["areas"]:
        key = area["id"]
        code, shops = PILOTS[key]
        if districts[code]["ADSTRD_CD"] != area["dong"]:
            raise ValueError("상권과 예보 행정동이 다릅니다.")
        polygon = area["polygon"][area["trdar"].index(code)]
        forecasts = {}
        for sid, (date, *_) in SCENARIOS[key].items():
            row = rows[area["dong"], date]
            forecasts[sid] = {
                k: round(float(row[k])) for k in ("lag4", "p1630", "p1930", "y")
            }
        places = []
        for sid, name, en, menu, dish, last in shops:
            shop = next(s for s in area["shops"] if s["id"] == sid)
            if not inside(polygon, shop["lat"], shop["lon"]):
                raise ValueError(f"상권 밖 점포 {sid}")
            places.append(
                dict(
                    name=name,
                    en=en,
                    menu=menu,
                    dish=dish,
                    last=last,
                    lat=shop["lat"],
                    lon=shop["lon"],
                    kind=shop["kind"],
                    **sales[key][shop["kind"]],
                )
            )
        data[key] = dict(
            scenarios=[
                dict(id=sid, date=d, name=name)
                for sid, (d, name, *_) in SCENARIOS[key].items()
            ],
            dong=area["dongName"],
            share=area["share18"],
            code=code,
            forecasts=forecasts,
            shops=places,
        )
    return data


DATA = load_pilots()


def fresh(start=EVENING, scenario=None):
    return dict(
        scenario=scenario,
        run=secrets.token_hex(8),
        minute=start,
        play=None,
        joined=[1, 2] if start == EVENING else [],
        confirmed=False,
        closed=[],
        visits=[],
        via_qr=0,
        via_laptop=0,
        reports={},
        costs={},
        expired=False,
    )


@contextmanager
def connection():
    db = sqlite3.connect(DB, timeout=5)
    try:
        with db:
            yield db
    finally:
        db.close()


if os.getenv("NIGHT_BUILD_BUNDLE") != "1":
    with connection() as db:
        db.execute("PRAGMA journal_mode=WAL")
        db.execute(
            "CREATE TABLE IF NOT EXISTS room (id INTEGER PRIMARY KEY, rev INTEGER, payload TEXT)"
        )
        db.execute(
            "CREATE TABLE IF NOT EXISTS live_days (day TEXT PRIMARY KEY, payload TEXT NOT NULL)"
        )
        db.execute(
            "INSERT OR IGNORE INTO room VALUES (1,0,?)",
            (json.dumps(dict(area="jongno", nights={k: fresh() for k in DATA})),),
        )


class Costs(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    people: int = Field(ge=1, le=30)
    wage: int = Field(ge=1, le=1000000)
    food: int = Field(ge=0, le=95)
    usual: float = Field(ge=0, le=10000)
    ticket: int = Field(ge=1, le=10000000)


class Action(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    kind: Literal[
        "scenario",
        "clock",
        "area",
        "rehearse",
        "repeat",
        "new",
        "advance",
        "play",
        "pause",
        "join",
        "leave",
        "shutdown",
        "visit",
        "report",
    ]
    area: Literal["jongno", "seongsu"]
    run: str
    shop: int = Field(default=0, ge=0, le=3)
    scenario: str = Field(default="", max_length=40)
    minute: int = 0
    costs: Costs | None = None
    sales: int = Field(default=0, ge=0, le=100000000)
    count: int = Field(default=0, ge=0, le=10000)
    visitor: str = Field(default="", max_length=64)


def require(condition):
    if not condition:
        raise HTTPException(409, "상태가 바뀌었어요. 현재 화면을 확인해 주세요.")


def advance(n, minute):
    if n["scenario"] != "live" and n["minute"] < EVENING <= minute:
        # Neighbouring demo shops respond to the second forecast.
        for i in (1, 2):
            if i not in n["joined"] and i not in n["closed"]:
                n["joined"].append(i)
        n["confirmed"] = len(n["joined"]) >= LIMIT
    if n["minute"] < DEADLINE <= minute and not n["confirmed"]:
        n.update(joined=[], expired=True, costs={}, at_deadline=len(n["joined"]))
    n["minute"] = minute
    if minute >= DEADLINE:
        n["play"] = None


def defaults(shop):
    return dict(
        people=3, wage=16050, food=40, ticket=shop["ticket"], usual=shop["usual"]
    )


def now_kst():
    return datetime.now(city.KST)


def archive(db, nights):
    day = nights["jongno"]["date"]
    db.execute(
        "INSERT OR REPLACE INTO live_days VALUES (?,?)", (day, json.dumps(nights))
    )


def read_day(db, day):
    row = db.execute("SELECT payload FROM live_days WHERE day=?", (day,)).fetchone()
    return json.loads(row[0]) if row else None


def enter_live(db, state, now):
    day = now.date().isoformat()
    state["nights"] = read_day(db, day) or {
        k: dict(fresh(0, "live"), date=day) for k in DATA
    }
    for n in state["nights"].values():
        n.pop("override", None)
    state["previous"] = read_day(db, (now.date() - timedelta(days=1)).isoformat())


def is_live(state):
    return state["nights"]["jongno"].get("scenario") == "live"


def tick(db, state, now):
    if is_live(state):
        if state["nights"]["jongno"]["date"] != now.date().isoformat():
            archive(db, state["nights"])
            enter_live(db, state, now)
        for n in state["nights"].values():
            n["minute"] = n.get("override", now.hour * 60 + now.minute)
        if state["previous"]:
            for n in state["previous"].values():
                n["minute"] = 1440 + now.hour * 60 + now.minute
    else:
        for key, n in state["nights"].items():
            n["scenario"] = n.get("scenario") or DEFAULT_SCENARIOS[key]
            if n["play"]:
                advance(
                    n,
                    min(DEADLINE, max(n["minute"], int((time.time() - n["play"]) * 5))),
                )


def mutate(db, state, a, now, via_qr=False):
    live = is_live(state)
    n = state["nights"][a.area]
    if (
        a.kind == "report"
        and live
        and state["previous"]
        and a.run == state["previous"][a.area]["run"]
    ):
        n = state["previous"][a.area]
    require(a.run == n["run"])
    i, kind, t = a.shop, a.kind, n["minute"]
    shop = DATA[a.area]["shops"][i]
    joined = n["joined"]
    if live and (kind == "rehearse" or (kind == "scenario" and a.scenario != "live")):
        archive(db, state["nights"])
        state.pop("previous", None)
        state["nights"] = {k: fresh() for k in DATA}
    if kind == "scenario":
        state["area"] = a.area
        if a.scenario == "live":
            if not live:
                enter_live(db, state, now)
        else:
            require(a.scenario in SCENARIOS[a.area])
            state["nights"][a.area] = fresh(scenario=a.scenario)
    elif kind == "clock":
        require(live)
        n.pop("override", None)
    elif kind == "area":
        state["area"] = a.area
    elif kind == "rehearse":
        require(a.minute in (AFTERNOON, EVENING))
        state.update(
            area="jongno", nights={"jongno": fresh(a.minute), "seongsu": fresh()}
        )
        state["nights"]["jongno"]["quick"] = a.minute == EVENING
    elif kind == "repeat":
        require(
            state["area"] == a.area == "jongno"
            and n.get("quick")
            and t == EVENING
            and n["confirmed"]
            and not n["play"]
            and not n["visits"]
            and not n["reports"]
        )
        state["nights"]["jongno"] = dict(fresh(), quick=True)
    elif kind == "new":
        require(not live and a.minute in (AFTERNOON, EVENING))
        state["area"] = a.area
        state["nights"][a.area] = fresh(a.minute, n["scenario"])
    elif kind == "advance" and live:
        require(0 <= a.minute < 1440 or a.minute == MORNING)
        n["override"] = a.minute
    elif kind == "advance":
        require(
            a.minute in (EVENING, DEADLINE, OPEN, 1350, CLOSE, MORNING) and a.minute > t
        )
        n["play"] = None
        advance(n, a.minute)
    elif kind == "play":
        require(not live and t < DEADLINE and not n["play"])
        n["play"] = time.time() - t / 5
    elif kind == "pause":
        n["play"] = None
    elif kind == "join":
        require(t < DEADLINE and i not in joined and i not in n["closed"])
        joined.append(i)
        n["costs"][str(i)] = a.costs.model_dump() if a.costs else defaults(shop)
        n["confirmed"] = len(joined) >= LIMIT
    elif kind == "leave":
        require(t < DEADLINE and not n["confirmed"] and i in joined)
        joined.remove(i)
        n["costs"].pop(str(i), None)
    elif kind == "shutdown":
        require(n["confirmed"] and i in joined and t < CLOSE)
        joined.remove(i)
        n["closed"].append(i)
        n["confirmed"] = len(joined) >= LIMIT
        if not n["confirmed"] and t >= DEADLINE:
            n.update(joined=[], expired=True)
    elif kind == "visit":
        require(
            n["confirmed"] and i in joined and OPEN <= t < shop["last"] and a.visitor
        )
        if a.visitor not in n["visits"]:
            n["visits"].append(a.visitor)
            channel = "via_qr" if via_qr else "via_laptop"
            n[channel] = n.get(channel, 0) + 1
    elif kind == "report":
        require(
            t >= MORNING
            and n["confirmed"]
            and i in joined
            and bool(a.count) == bool(a.sales)
        )
        costs = n["costs"].get(str(i), defaults(shop))
        margin = (
            a.sales * (100 - costs["food"]) // 100 - costs["people"] * costs["wage"]
        )
        n["reports"][str(i)] = dict(count=a.count, sales=a.sales, margin=margin)
        if n is not state["nights"][a.area]:
            archive(db, state["previous"])


def snapshot(action=None, *, via_qr=False):
    with connection() as db:
        db.execute("BEGIN IMMEDIATE")
        rev, payload = db.execute("SELECT rev,payload FROM room WHERE id=1").fetchone()
        state = json.loads(payload)
        before = {k: (n["run"], n["minute"]) for k, n in state["nights"].items()}
        now = now_kst()
        tick(db, state, now)
        if action:
            mutate(db, state, action, now, via_qr)
            tick(db, state, now)
        observations = city.live() if is_live(state) else None
        # Revision includes city changes without persisting the provider response in room.
        state["city_revision"] = (
            json.dumps(
                [
                    (r["place"], r["status"], r.get("fetched"))
                    for r in observations["places"]
                ]
                + [observations["configured"]]
            )
            if observations
            else None
        )
        updated = json.dumps(state)
        if payload != updated:
            rev += 1
            db.execute("UPDATE room SET rev=?,payload=? WHERE id=1", (rev, updated))
    for key, n in state["nights"].items():
        run, minute = before[key]
        info = DATA[key].copy()
        forecasts = info.pop("forecasts")
        n.update(info)
        n["visits"] = len(n["visits"])
        n.setdefault("via_qr", 0)
        n.setdefault("via_laptop", 0)
        if observations:
            # A temporary clock override must never erase applications.
            if n["minute"] >= DEADLINE and not n["confirmed"] and not n["expired"]:
                n.update(expired=True, at_deadline=len(n["joined"]), joined=[])
            n.update(
                forecast={},
                event="오늘 실시간",
                event_en="Live today",
                city=next(
                    (
                        r
                        for r in observations["places"]
                        if r["place"] == city.PILOTS[key]
                        and r.get("observed")
                        and observations["configured"]
                    ),
                    None,
                ),
            )
            if state["previous"]:
                prev = state["previous"][key]
                prev["visits"] = len(prev["visits"])
                if not prev["confirmed"] and not prev["expired"]:
                    prev.update(
                        expired=True, at_deadline=len(prev["joined"]), joined=[]
                    )
                prev.update(
                    info, forecast={}, event="전날 영업", event_en="Previous night"
                )
            continue
        sid = n["scenario"]
        n["date"], _, n["event"], n["event_en"] = SCENARIOS[key][sid]
        n["forecast"] = forecasts[sid].copy()
        if (
            not (action and action.kind == "repeat")
            and key == state["area"]
            and (run != n["run"] or minute < EVENING <= n["minute"])
        ):
            alerts.forecast(key, n["minute"], n["forecast"])
        if n["minute"] < EVENING:
            del n["forecast"]["p1930"]
        if n["minute"] < MORNING:
            del n["forecast"]["y"]
    state.pop("city_revision")
    return dict(rev=rev, city=observations, **state)


@app.get("/merchant")
@app.get("/map")
@app.get("/district")
@app.get("/control")
@app.get("/try")
@app.get("/")
def home():
    return FileResponse(
        ROOT / "static/index.html", headers={"Cache-Control": "no-store"}
    )


@app.get("/api/validation")
def validation():
    return FileResponse(
        ROOT / "replay/recheck_summary.json", media_type="application/json"
    )


@app.get("/api/state")
def get_state():
    return snapshot()


@app.post("/api/action")
def change(action: Action):
    return snapshot(action)


@app.get("/api/open/{area}")
def openings(area: Literal["jongno", "seongsu"]):
    n = snapshot()["nights"][area]
    shops = []
    if n["confirmed"] and n["minute"] < CLOSE:
        for i in n["joined"]:
            s = n["shops"][i]
            if n["minute"] < s["last"]:
                shops.append(
                    {k: s[k] for k in ("name", "en", "menu", "dish", "lat", "lon")}
                    | {
                        "lastOrder": f"{s['last'] // 60:02}:{s['last'] % 60:02}",
                        "until": "23:00",
                    }
                )
    return dict(replay=n["scenario"] != "live", date=n["date"], area=area, shops=shops)


@app.get("/api/events")
async def events(request: Request):
    async def stream():
        last = -1
        while not await request.is_disconnected():
            state = await asyncio.to_thread(snapshot)
            if state["rev"] != last:
                last = state["rev"]
                yield "data: " + json.dumps(state, ensure_ascii=False) + "\n\n"
            await asyncio.sleep(0.25)

    return StreamingResponse(
        stream(), media_type="text/event-stream", headers={"Cache-Control": "no-store"}
    )


phone = Phone(
    lambda data: snapshot(Action(kind="visit", **data.model_dump()), via_qr=True)
)


@app.get("/api/lan")
def lan():
    return phone.describe()


@app.post("/api/lan/{mode}")
def set_lan(mode: Literal["start", "stop"]):
    return phone.start() if mode == "start" else phone.stop()


@app.get("/api/qr/{shop}")
def qr(
    request: Request,
    shop: int,
    area: Literal["jongno", "seongsu"],
    run: str,
    en: int = 0,
):
    n = snapshot()["nights"][area]
    require(run == n["run"] and n["confirmed"] and shop in n["joined"])
    base = phone.url
    if not base:
        raise HTTPException(409, "Phone mode off")
    url = f"{base}?visit={shop}&area={area}&run={run}&en={int(bool(en))}"
    buf = io.BytesIO()
    segno.make_qr(url).save(buf, kind="svg", scale=5, light="white")
    return Response(
        buf.getvalue(),
        media_type="image/svg+xml",
        headers={"Cache-Control": "no-store"},
    )
