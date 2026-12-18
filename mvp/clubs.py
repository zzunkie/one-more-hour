"""'오늘 서울' 골목: invite-code clubs where real shops extend together.

Kept apart from the demo room: own SQLite table `club`, own router.
Mirrors worker/src/clubs.js. The server clock is the only time source.
"""

import base64
import hashlib
import io
import json
import os
import re
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

import segno
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response
from starlette.concurrency import run_in_threadpool

from geocode import locate

ROOT = Path(__file__).resolve().parent
PLACES = json.loads((ROOT / "places.json").read_text(encoding="utf-8"))
OPEN, CLOSE, MORNING, LEAD, DAY_END = 1320, 1380, 540, 60, 1440
# A night's date turns at 06:00 KST: minutes run 360..1799 and an extension
# may end as late as 1800 (06:00 the next morning).
TURN, NIGHT_END = timedelta(hours=6), 1800
OPTIONAL = ("mode", "start", "end")
OFFER = ("discount", "perk")  # tonight's offer: percent off (0-50) and a short perk
CATEGORIES = ("food", "cafe", "bar", "shop", "culture", "other")
LIMIT, MAX_SHOPS, MAX_BODY, MAX_CLUBS = 3, 30, 84 * 1024, 20000
KEEP, MAX_VISITS, SMALL = 56, 5000, 3  # 8-week retention; sales hidden below 3 reports
KST = timezone(timedelta(hours=9))
MESSAGES = {
    403: "가게 키가 필요해요.",
    404: "골목을 찾을 수 없어요.",
    409: "상태가 바뀌었어요. 현재 화면을 확인해 주세요.",
    413: "요청이 너무 커요.",
    422: "입력값을 확인해 주세요.",
    429: "지금은 골목을 더 만들 수 없어요.",
}
FIELDS = {
    "update": ("kind", "day", "name", "menu", "address", "category"),
    "join": ("kind", "name", "menu", "address", "last", "day"),
    "leave": ("kind", "day"),
    "shutdown": ("kind", "day"),
    "report": ("kind", "day", "count", "sales", "margin"),
}
# Why a QR check-in was refused, so the guest screen can say so (HTTP 409).
REASONS = {
    "early": "아직 방문 인증 시간이 아니에요.",
    "late": "오늘 방문 인증 시간이 끝났어요.",
    "closed": "이 가게는 오늘 연장 영업을 하지 않아요.",
    "full": "오늘 방문 인증 인원이 다 찼어요.",
}
GRACE = 30  # check-in opens 30 min before the extension, closes 30 min after it
router = APIRouter()


class ClubError(Exception):
    def __init__(self, status=422, reason=None):
        super().__init__(
            REASONS.get(reason) or MESSAGES.get(status, "요청을 처리할 수 없어요.")
        )
        self.status = status
        self.reason = reason


def need(ok, status=422, reason=None):
    if not ok:
        raise ClubError(status, reason)


def now():
    return datetime.now(KST)


def clock(at):
    """day: the night's date (KST minus 6 h); minute: since that date's 00:00,
    so Saturday 00:30 is Friday's night at 1470."""
    base = at.astimezone(KST) - TURN
    day = base.date()
    return {
        "day": day.isoformat(),
        "previous": (day - timedelta(days=1)).isoformat(),
        "minute": base.hour * 60 + base.minute + 360,
        "cutoff": (day - timedelta(days=KEEP - 1)).isoformat(),
    }


def keys(v, wanted):
    return isinstance(v, dict) and len(v) == len(wanted) and all(k in v for k in wanted)


def integer(v, low, high):
    if type(v) is float and v.is_integer():
        v = int(v)
    need(type(v) is int and low <= v <= high)
    return v


def text(v, limit, empty=False):
    need(isinstance(v, str) and not re.search(r"[\x00-\x1f\x7f]", v))
    s = re.sub(r"\s+", " ", v.strip())
    need((empty or s) and len(s) <= limit)
    return s


def parse_create(v):
    need(keys(v, ("area", "title")) and isinstance(v["area"], str))
    need(v["area"] in PLACES)
    return {"area": v["area"], "title": text(v["title"], 30)}


def clean_jpeg(data):
    """Keep dimensions and compressed scan data, drop comments and APP metadata."""
    need(data.startswith(b"\xff\xd8"))
    clean = bytearray(data[:2])
    pos = 2
    frame = scan = False
    while pos + 2 <= len(data):
        need(data[pos] == 255)
        marker = data[pos + 1]
        if marker == 0xD9:
            need(scan and pos + 2 == len(data))
            return bytes(clean) + data[pos:]
        need(pos + 4 <= len(data))
        size = int.from_bytes(data[pos + 2 : pos + 4], "big")
        end = pos + size + 2
        need(size >= 2 and end <= len(data))
        if 0xE0 <= marker <= 0xEF or marker == 0xFE:
            pos = end
            continue
        need(marker in (0xC0, 0xC1, 0xC2, 0xC4, 0xDA, 0xDB, 0xDD))
        if marker in (0xC0, 0xC1, 0xC2):
            need(not frame and size >= 11 and data[pos + 4] == 8)
            h = int.from_bytes(data[pos + 5 : pos + 7], "big")
            w = int.from_bytes(data[pos + 7 : pos + 9], "big")
            need(1 <= h == w <= 480)
            frame = True
        if marker == 0xDA:
            need(frame and size >= 8)
            scan = True
            start = end
            while end + 1 < len(data):
                if data[end] != 255:
                    end += 1
                elif data[end + 1] == 0 or 0xD0 <= data[end + 1] <= 0xD7:
                    end += 2
                else:
                    break
            need(end > start)
        clean.extend(data[pos:end])
        pos = end
    raise ClubError()


def decode_photo(value):
    jpeg = isinstance(value, str) and value.startswith("data:image/jpeg;base64,")
    prefix = "data:image/jpeg;base64," if jpeg else "data:image/webp;base64,"
    need(isinstance(value, str) and value.startswith(prefix))
    need(len(value) - len(prefix) <= 81920, 413)
    try:
        data = base64.b64decode(value[len(prefix) :], validate=True)
    except ValueError:
        raise ClubError() from None
    need(len(data) <= 60 * 1024, 413)
    if jpeg:
        return clean_jpeg(data)
    # Browser canvas emits single-frame lossy or lossless WebP. Reject metadata,
    # animation, arbitrary trailing bytes and oversized or non-square images.
    need(len(data) >= 26 and data[:4] == b"RIFF" and data[8:12] == b"WEBP")

    def u(start, size):
        return int.from_bytes(data[start : start + size], "little")

    size = u(16, 4)
    need(u(4, 4) + 8 == len(data) and 20 + size + (size % 2) == len(data))
    if data[12:16] == b"VP8 ":
        need(size > 10 and data[23:26] == bytes.fromhex("9d012a"))
        w, h = u(26, 2) & 16383, u(28, 2) & 16383
    else:
        need(data[12:16] == b"VP8L" and data[20] == 47 and size > 5)
        w, h = (u(21, 4) & 16383) + 1, ((u(21, 4) >> 14) & 16383) + 1
    need(w == h and 1 <= w <= 480)
    return data


def public_details(e):
    fields = locate(e["address"])
    if e.get("image"):
        fields["photo"] = "/api/shop-photo/" + e["image"]
    return fields


def parse_action(v):
    is_join = isinstance(v, dict) and v.get("kind") == "join"
    is_update = isinstance(v, dict) and v.get("kind") == "update"
    has_photo = (is_join or is_update) and "photo" in v
    if is_update and has_photo:
        v = dict(v)
        photo = v.pop("photo")
    extra = {}
    if is_join:
        v = dict(v)
        photo = v.pop("photo", None)
        extra = {k: v.pop(k) for k in (*OPTIONAL, *OFFER, "category") if k in v}
    need(
        isinstance(v, dict)
        and isinstance(v.get("kind"), str)
        and v["kind"] in FIELDS
        and keys(v, FIELDS[v["kind"]])
    )
    need(isinstance(v["day"], str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", v["day"]))
    out = {"kind": v["kind"], "day": v["day"]}
    if is_update:
        need(isinstance(v["category"], str) and v["category"] in CATEGORIES)
        out.update(
            name=text(v["name"], 30),
            menu=text(v["menu"], 30),
            address=text(v["address"], 80),
            category=v["category"],
        )
        if has_photo:
            out["photo"] = decode_photo(photo) if photo is not None else None
    if v["kind"] == "join":
        if has_photo:
            out["photo"] = decode_photo(photo) if photo is not None else None
        mode = extra.get("mode", "group")
        need(isinstance(mode, str) and mode in ("group", "solo", "regular"))
        if mode == "regular":
            need("start" in extra and "end" in extra)  # the shop's own hours only
        category = extra.get("category", "food")
        need(isinstance(category, str) and category in CATEGORIES)
        start = integer(extra.get("start", OPEN), 0, NIGHT_END - 1)
        end = integer(extra.get("end", CLOSE), 1, NIGHT_END)
        last = integer(v["last"], 1, NIGHT_END)
        need(start < last <= end)
        out.update(
            discount=integer(extra.get("discount", 0), 0, 50),
            perk=text(extra.get("perk", ""), 20, empty=True),
        )
        out.update(
            name=text(v["name"], 30),
            menu=text(v["menu"], 30),
            address=text(v["address"], 80),
            last=last,
            mode=mode,
            category=category,
            start=start,
            end=end,
        )
    if v["kind"] == "report":
        sales = integer(v["sales"], 0, 10**9)
        out.update(
            count=integer(v["count"], 0, 100000),
            sales=sales,
            margin=integer(v["margin"], -30_000_000, sales),
        )
        need(bool(out["sales"]) == bool(out["count"]))
    return out


def same(s):
    return re.sub(r"\s", "", s.lower())


def ordered(entries):
    return sorted(entries.items(), key=lambda kv: kv[1]["seq"])


def normalize(club):
    """Legacy entries (before solo/custom hours) are group 22:00-23:00."""
    for night in club["days"].values():
        for e in night["entries"].values():
            e.setdefault("mode", "group")
            e.setdefault("start", OPEN)
            e.setdefault("end", CLOSE)
            e.setdefault("category", "food")
    return club


def deadline(e):
    return e["start"] - LEAD if e["mode"] == "group" else e["last"]


def begins(e):
    """First minute the shop really extends (a late solo starts when it joined)."""
    return max(e["start"], e.get("joined", e["start"]))


def live(e):
    return e["status"] == "confirmed" and not e.get("dropped")


def checkin_window(e):
    """Guests often scan after ordering: from 30 min before until 30 min after."""
    return begins(e) - GRACE, e["end"] + GRACE


def refusal(e, day, t):
    """None when a check-in for token day `day` is allowed now, else the reason."""
    start, until = checkin_window(e)
    if day == t["day"]:
        m = t["minute"]
    elif day == t["previous"]:
        m = t["minute"] + DAY_END  # extension running past midnight
    else:
        m = float("inf") if day < t["day"] else float("-inf")
    if m >= until:
        return "late"
    if not live(e):
        return "closed"
    return "early" if m < start else None


def lapsed(e, m):
    """Group application whose deadline passed unmet: never revived as group."""
    return e["status"] == "waiting" and e["mode"] == "group" and m >= deadline(e)


def pending(e, m):
    """Group application still gathering shops. It gets its QR on applying so the
    counter screen can go up early; check-ins still need a confirmed run."""
    return e["status"] == "waiting" and not lapsed(e, m)


def listed(e, m):
    return (
        e["status"] != "closed"
        and not e.get("dropped")
        and not lapsed(e, m)
        and m < e["end"]
    )


def regular_face(e):
    r = e["regular"]
    return {"mode": "regular", "status": "regular"} | {
        k: r[k] for k in ("start", "end", "last")
    }


def face(e, m):
    """Merchant view: the extension plan, else the shop's own regular hours."""
    if e["status"] == "closed" or e.get("dropped"):
        return None
    if e["mode"] != "regular" and listed(e, m):
        return {k: e[k] for k in ("mode", "start", "end", "last", "status")}
    r = e.get("regular")
    return regular_face(e) if r and m < r["last"] else None


def public_face(e, m):
    """Guests: confirmed extensions until end, regular hours until last order."""
    if live(e) and m < e["end"]:
        return {k: e[k] for k in ("mode", "start", "end", "last")}
    r = e.get("regular")
    if r and e["status"] != "closed" and not e.get("dropped") and m < r["last"]:
        return {k: v for k, v in regular_face(e).items() if k != "status"}
    return None


def offer(e, mode):
    """Tonight's offer, shown only with an extension (solo or group)."""
    if mode == "regular":
        return {}
    return {k: e[k] for k in OFFER if e.get(k)}


def set_offer(e, a=None):
    for k in OFFER:
        e.pop(k, None)
        if a and a.get(k):
            e[k] = a[k]


def regular_end(e):
    return e["regular"]["end"] if e.get("regular") else None


def supported(x, pool, m):
    """x shares >=1 minute (at or after m) with two others of pool, all at once."""
    lo = max(m, begins(x))
    points = [lo] + [begins(e) for e in pool if lo < begins(e) < x["end"]]
    return any(
        lo <= p < x["end"] and sum(begins(e) <= p < e["end"] for e in pool) >= LIMIT
        for p in points
    )


def confirm(night, m):
    pool = [
        e
        for e in night["entries"].values()
        if live(e)
        or (e["status"] == "waiting" and e["mode"] == "group" and m < deadline(e))
    ]
    for e in pool:
        if e["status"] == "waiting" and supported(e, pool, m):
            e["status"] = "confirmed"
            night["confirmed"] = True
    if group_on(pool, m):
        night["confirmed"] = True


def operated(e, day, t):
    """Really extended: confirmed (even if its group broke later) or shut after start."""
    if e["status"] == "closed":
        return e.get("at", -1) >= begins(e)
    return e["status"] == "confirmed" and (day < t["day"] or t["minute"] >= begins(e))


def eligible(night, digest, day, t):
    e = night["entries"].get(digest)
    return bool(e) and operated(e, day, t)


def group_on(entries, m):
    exposed = [e for e in entries if live(e) and m < e["end"]]
    return any(supported(e, exposed, m) for e in exposed)


def view(club, code, digest, t):
    m = t["minute"]
    night = club["days"].get(t["day"], {"entries": {}, "reports": {}})
    entries = night["entries"]
    shops = [(h, e, f) for h, e in ordered(entries) if (f := face(e, m))]
    confirmed = group_on(entries.values(), m)
    expired = not confirmed and any(lapsed(e, m) for e in entries.values())
    own = entries.get(digest) if digest else None
    if not own:
        mine = "none"
    elif own["status"] == "closed":
        mine = "closed"
    elif own.get("dropped") or lapsed(own, m):
        mine = "expired"
    elif own["mode"] == "regular":
        mine = "regular"
    else:
        mine = own["status"]
    before = club["days"].get(t["previous"])
    previous = None
    if digest and before and digest in before["entries"]:
        old = before["entries"][digest]
        previous = {
            "day": t["previous"],
            "eligible": m >= MORNING and eligible(before, digest, t["previous"], t),
            "report": before["reports"].get(digest),
        } | {k: old[k] for k in OPTIONAL}
    return {
        "code": code,
        "title": club["title"],
        "area": club["area"],
        "day": t["day"],
        "minute": m,
        "confirmed": confirmed,
        "expired": expired,
        "count": len(shops),
        "mine": mine,
        "shops": [
            {k: e[k] for k in ("name", "menu", "address", "category")}
            | f
            | offer(e, f["mode"])
            | {"regularEnd": regular_end(e)}
            | {"deadline": f["start"] - LEAD if f["mode"] == "group" else f["last"]}
            | public_details(e)
            | {"mine": h == digest}
            | (
                {"checkin": e["token"]}
                if h == digest and mine in ("confirmed", "waiting") and e.get("token")
                else {}
            )
            # Only the owner sees how many guests checked in tonight.
            | ({"visits": len(e.get("visitors", ()))} if h == digest else {})
            for h, e, f in shops
        ],
        "previous": previous,
    }


def step(club, digest, a, t):
    days, m = club["days"], t["minute"]
    if a["kind"] == "report":
        night = days.get(t["previous"])
        need(a["day"] == t["previous"] and m >= MORNING, 409)
        need(
            night
            and eligible(night, digest, t["previous"], t)
            and digest not in night["reports"],
            409,
        )
        night["reports"][digest] = {k: a[k] for k in ("sales", "count", "margin")}
        return
    need(a["day"] == t["day"], 409)
    for d in [d for d in days if d < t["cutoff"] or d > t["day"]]:
        del days[d]
    night = days.setdefault(t["day"], {"seq": 0, "entries": {}, "reports": {}})
    entries = night["entries"]
    own = entries.get(digest)
    if a["kind"] == "update":
        need(own and own["status"] != "closed" and m < own["end"], 409)
        unique(entries, digest, a)
        own.update({k: a[k] for k in ("name", "menu", "address", "category")})
        return
    if a["kind"] == "join" and a["mode"] == "regular":
        # Regular hours: published as typed, never counts toward the 3-shop pledge.
        need(not own or own["status"] not in ("closed", "confirmed"), 409)
        need(m < a["last"], 409)
        need(own or len(entries) < MAX_SHOPS, 409)
        unique(entries, digest, a)
        if not own:
            own = entries[digest] = {"seq": night["seq"]}
            night["seq"] += 1
        hours = {k: a[k] for k in ("start", "end", "last")}
        own.update({k: a[k] for k in ("name", "menu", "address", "category")})
        own.update(hours, mode="regular", status="regular", regular=hours)
        own.pop("joined", None)
        set_offer(own)  # regular hours carry no offer
    elif a["kind"] == "join":
        solo = a["mode"] == "solo"
        need(not own or own["status"] != "closed", 409)
        if own and own.get("regular"):
            # Extension starts where the shop's own regular hours end.
            a = a | {"start": own["regular"]["end"]}
            need(a["start"] < a["last"] <= a["end"], 409)
        if own and live(own) and a["end"] > own["end"]:
            # 더 연장하기: same mode and start, a later end while the extension
            # still runs. Status, joined and QR token stay.
            need(own["mode"] == a["mode"] and own["start"] == a["start"], 409)
            need(m < own["end"] and m < a["last"] and a["last"] >= own["last"], 409)
        else:
            need(m < (a["last"] if solo else a["start"] - LEAD), 409)
            if own and own.get("dropped"):
                need(solo, 409)  # broken group may go on alone, never back to group
            elif own and own["status"] == "confirmed":
                # resend after confirmation: no change of mode or hours
                need(all(own[k] == a[k] for k in OPTIONAL) and m < deadline(own), 409)
            elif own and lapsed(own, m):
                need(solo, 409)
        need(own or len(entries) < MAX_SHOPS, 409)
        unique(entries, digest, a)
        if not own:
            own = entries[digest] = {"status": "waiting", "seq": night["seq"]}
            night["seq"] += 1
        fresh_solo = solo and (own["status"] != "confirmed" or own.get("dropped"))
        if own["status"] == "regular":
            own["status"] = "waiting"
        own.update(
            {
                k: a[k]
                for k in ("name", "menu", "address", "category", "last", *OPTIONAL)
            }
        )
        set_offer(own, a)  # every join carries the current offer; missing clears it
        if fresh_solo:
            if own.pop("dropped", None):
                own.pop("token", None)  # a dropped run's QR stays blocked
            own.update(status="confirmed", joined=m)
        confirm(night, m)
    elif a["kind"] == "leave":
        if own and own["status"] == "regular":
            del entries[digest]  # withdraw regular hours; no settlement involved
            return
        need(own and own["status"] == "waiting" and own["mode"] == "group", 409)
        need(m < deadline(own), 409)
        if own.get("regular"):  # pledge withdrawn, own regular hours stay
            own.update(own["regular"], mode="regular", status="regular")
            set_offer(own)
        else:
            del entries[digest]
    else:
        need(own and live(own) and m < own["end"], 409)
        groups = [
            e
            for e in entries.values()
            if e is not own and live(e) and e["mode"] == "group"
        ]
        pool = [e for e in entries.values() if live(e)]
        held = [e for e in groups if supported(e, pool, m)]
        own.update(status="closed", at=m)
        pool = [e for e in entries.values() if live(e)]
        for e in held:
            if not supported(e, pool, m):
                if m < e["start"]:
                    e["status"] = (
                        "waiting"  # not started yet: may regroup before deadline
                    )
                else:
                    e["dropped"] = True  # off the map, QR blocked, settlement kept


def unique(entries, digest, a):
    twin = same(a["name"]) + "|" + same(a["address"])
    need(
        not any(
            h != digest and same(e["name"]) + "|" + same(e["address"]) == twin
            for h, e in entries.items()
        ),
        409,
    )


def ensure(club, t):
    """Fill public ids, confirmation flag and today's check-in tokens (legacy-safe).
    Returns (changed, [(token, day, hash)])."""
    changed, tokens = False, []
    if "id" not in club:
        club["id"], changed = secrets.token_hex(8), True
    night = club["days"].get(t["day"])
    if night:
        for e in night["entries"].values():
            if "id" not in e:
                e["id"], changed = secrets.token_hex(8), True
        if not night.get("confirmed") and any(
            e["status"] == "confirmed" and e["mode"] == "group"
            for e in night["entries"].values()
        ):
            night["confirmed"], changed = True, True
        for h, e in ordered(night["entries"]):
            if (live(e) or pending(e, t["minute"])) and "token" not in e:
                e["token"], changed = secrets.token_hex(16), True
                tokens.append((e["token"], t["day"], h))
    return changed, tokens


def store_hash(code, key):
    return hashlib.sha256(f"{code}:{key}".encode()).hexdigest()


def db_path():
    return Path(os.environ.get("NIGHT_DB", ROOT / "demo.sqlite"))


@contextmanager
def connection():
    db = sqlite3.connect(db_path(), timeout=5, isolation_level=None)
    try:
        db.execute(
            "CREATE TABLE IF NOT EXISTS club (code TEXT PRIMARY KEY, payload TEXT NOT NULL)"
        )
        db.execute(
            "CREATE TABLE IF NOT EXISTS club_checkin (token TEXT PRIMARY KEY,"
            " code TEXT NOT NULL, day TEXT NOT NULL, hash TEXT NOT NULL)"
        )
        db.execute(
            "CREATE TABLE IF NOT EXISTS shop_photo (id TEXT PRIMARY KEY, day TEXT NOT NULL, data BLOB NOT NULL)"
        )
        db.execute("BEGIN IMMEDIATE")
        try:
            yield db
            db.execute("COMMIT")
        except BaseException:
            db.execute("ROLLBACK")
            raise
    finally:
        db.close()


def save(db, code, club, tokens=()):
    db.execute(
        "UPDATE club SET payload = ? WHERE code = ?",
        (json.dumps(club, ensure_ascii=False), code),
    )
    db.executemany(
        "INSERT OR IGNORE INTO club_checkin VALUES (?, ?, ?, ?)",
        [(tok, code, day, h) for tok, day, h in tokens],
    )


def room(msg, at=None):
    """One transaction per request. msg: {code, create} | {code, hash, input}."""
    t = clock(at or now())
    with connection() as db:
        row = db.execute(
            "SELECT payload FROM club WHERE code = ?", (msg["code"],)
        ).fetchone()
        if "create" in msg:
            need(not row, 409)
            need(db.execute("SELECT COUNT(*) FROM club").fetchone()[0] < MAX_CLUBS, 429)
            club = msg["create"] | {"id": secrets.token_hex(8), "days": {}}
            db.execute(
                "INSERT INTO club VALUES (?, ?)",
                (msg["code"], json.dumps(club, ensure_ascii=False)),
            )
            return {"code": msg["code"]}
        need(row, 404)
        club = normalize(json.loads(row[0]))
        changed = False
        if msg.get("input"):
            old_image = (
                club["days"]
                .get(t["day"], {})
                .get("entries", {})
                .get(msg["hash"], {})
                .get("image")
            )
            step(club, msg["hash"], msg["input"], t)
            changed = True
            a = msg["input"]
            if a["kind"] != "report":
                db.execute("DELETE FROM shop_photo WHERE day < ?", (t["day"],))
                kept = club["days"][t["day"]]["entries"].get(msg["hash"])
                if (
                    "photo" in a
                    or a["kind"] == "shutdown"
                    or (a["kind"] == "leave" and kept is None)
                ):
                    if old_image:
                        db.execute("DELETE FROM shop_photo WHERE id=?", (old_image,))
                    entry = club["days"][t["day"]]["entries"].get(msg["hash"])
                    if entry is not None:
                        entry.pop("image", None)
                        if a.get("photo"):
                            entry["image"] = secrets.token_hex(16)
                            db.execute(
                                "INSERT INTO shop_photo VALUES (?,?,?)",
                                (entry["image"], t["day"], a["photo"]),
                            )
            db.execute(
                "DELETE FROM club_checkin WHERE code = ? AND day < ?",
                (msg["code"], t["cutoff"]),
            )
        dirty, tokens = ensure(club, t)
        if changed or dirty:
            save(db, msg["code"], club, tokens)
        return view(club, msg["code"], msg["hash"], t)


def streets(at=None):
    """Confirmed clubs today for guests. Never exposes codes or store keys."""
    t = clock(at or now())
    out = []
    with connection() as db:
        rows = db.execute("SELECT code, payload FROM club ORDER BY rowid").fetchall()
        m = t["minute"]
        for code, payload in rows:
            club = normalize(json.loads(payload))
            night = club["days"].get(t["day"])
            shown = night and [
                (e, f) for _, e in ordered(night["entries"]) if (f := public_face(e, m))
            ]
            if not shown:
                continue
            dirty, tokens = ensure(club, t)
            if dirty:
                save(db, code, club, tokens)
            out.append(
                {
                    "id": club["id"],
                    "area": club["area"],
                    "title": club["title"],
                    "groupConfirmed": group_on([e for e, _ in shown], m),
                    "shops": [
                        {k: e[k] for k in ("id", "name", "menu", "address", "category")}
                        | f
                        | offer(e, f["mode"])
                        | {"regularEnd": regular_end(e)}
                        | public_details(e)
                        for e, f in shown
                    ],
                }
            )
    return {"day": t["day"], "minute": t["minute"], "streets": out}


def night_stats(club, day, night, t):
    entries = night["entries"].values()
    ran = [e for e in entries if operated(e, day, t)]
    reports = list(night["reports"].values())
    return {
        "day": day,
        "area": club["area"],
        "title": club["title"],
        "joined": sum(e["mode"] != "regular" for e in entries),
        "confirmed": bool(
            night.get("confirmed")
            or any(e["status"] == "confirmed" and e["mode"] == "group" for e in entries)
        ),
        "operated": len(ran),
        "solo": sum(e["mode"] == "solo" for e in ran),
        "groupOperated": sum(e["mode"] == "group" for e in ran),
        "visits": sum(len(e.get("visitors", ())) for e in night["entries"].values()),
        "reported": len(reports),
        "orders": sum(r["count"] for r in reports),
        "sales": sum(r["sales"] for r in reports) if len(reports) >= SMALL else None,
        "covered": sum(r["margin"] >= 0 for r in reports),
    }


def club_stats(at=None):
    """Street x day aggregates for the district, last 8 weeks. No names/keys."""
    t = clock(at or now())
    out = []
    with connection() as db:
        for (payload,) in db.execute("SELECT payload FROM club ORDER BY rowid"):
            club = normalize(json.loads(payload))
            for day, night in club["days"].items():
                if t["cutoff"] <= day <= t["day"] and night["entries"]:
                    out.append(night_stats(club, day, night, t))
    out.sort(key=lambda x: (x["day"], x["area"], x["title"]), reverse=True)
    return {"day": t["day"], "minute": t["minute"], "days": out}


def visit(token, visitor=None, at=None):
    """Guest QR check-in. GET info when visitor is None, else count once."""
    t = clock(at or now())
    with connection() as db:
        row = db.execute(
            "SELECT c.code, c.payload, k.day, k.hash FROM club_checkin k"
            " JOIN club c ON c.code = k.code WHERE k.token = ?",
            (token,),
        ).fetchone()
        need(row, 404)
        code, payload, day, digest = row
        club = normalize(json.loads(payload))
        night = club["days"].get(day)
        e = night and night["entries"].get(digest)
        need(e and e.get("token") == token, 404)
        why = refusal(e, day, t)
        if visitor is None:
            start, until = checkin_window(e)
            return (
                {k: e[k] for k in ("name", "menu", "last", "start", "end")}
                | {
                    "category": e.get("category", "food"),
                    "day": day,
                    "minute": t["minute"],
                    "from": start,
                    "until": until,
                    # Display only: POST still refuses an unconfirmed application as "closed".
                    "state": "waiting"
                    if why == "closed" and day == t["day"] and pending(e, t["minute"])
                    else why or "open",
                }
                | offer(e, e["mode"])
            )
        need(not why, 409, why)
        v = hashlib.sha256(f"{token}:{visitor}".encode()).hexdigest()[:20]
        seen = e.setdefault("visitors", [])
        if v in seen:
            return {"ok": True, "again": True}
        need(len(seen) < MAX_VISITS, 409, "full")
        seen.append(v)
        save(db, code, club)
        return {"ok": True}


async def body(request):
    need(int(request.headers.get("content-length") or 0) <= MAX_BODY, 413)
    raw = bytearray()
    async for chunk in request.stream():
        need(len(raw) + len(chunk) <= MAX_BODY, 413)
        raw.extend(chunk)
    need(len(raw) <= 2048 or b'"photo"' in raw, 413)
    try:
        return json.loads(raw)
    except ValueError:
        raise ClubError(422) from None


def store_key(request):
    key = request.headers.get("x-store-key")
    need(key is None or re.fullmatch(r"[0-9a-f]{32}", key))
    return key


async def guarded(make, fn=room):
    try:
        out, status = await run_in_threadpool(fn, await make()), 200
    except ClubError as e:
        out, status = {"detail": str(e)}, e.status
        if e.reason:
            out["reason"] = e.reason
    return JSONResponse(
        out,
        status,
        headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"},
    )


@router.post("/api/clubs")
async def create(request: Request):
    async def make():
        store_key(request)
        return {
            "code": secrets.token_hex(8),
            "create": parse_create(await body(request)),
        }

    return await guarded(make)


@router.api_route("/api/clubs/{code}", methods=["GET", "POST"])
async def club(code: str, request: Request):
    async def make():
        need(re.fullmatch(r"[0-9a-f]{16}", code), 404)
        key = store_key(request)
        msg = {"code": code, "hash": key and store_hash(code, key)}
        if request.method == "POST":
            need(key, 403)
            msg["input"] = parse_action(await body(request))
        return msg

    return await guarded(make)


@router.get("/api/streets")
async def street_list():
    async def make():
        return None

    return await guarded(make, lambda _: streets())


@router.get("/api/club-stats")
async def stats():
    async def make():
        return None

    return await guarded(make, lambda _: club_stats())


def token_ok(token):
    need(re.fullmatch(r"[0-9a-f]{32}", token), 404)


@router.api_route("/api/visit-code/{token}", methods=["GET", "POST"])
async def visit_code(token: str, request: Request):
    async def make():
        token_ok(token)
        if request.method == "GET":
            return None
        v = await body(request)
        need(keys(v, ("visitor",)) and isinstance(v["visitor"], str))
        need(re.fullmatch(r"[0-9a-f]{32}", v["visitor"]))
        return v["visitor"]

    return await guarded(make, lambda visitor: visit(token, visitor))


@router.get("/api/visit-qr/{token}")
async def visit_qr(token: str, request: Request):
    async def make():
        token_ok(token)

    res = await guarded(make, lambda _: visit(token))
    if res.status_code != 200:
        return res
    url = str(request.base_url).rstrip("/") + "/map?checkin=" + token
    buf = io.BytesIO()
    segno.make_qr(url).save(buf, kind="svg", scale=5, light="white")
    return Response(
        buf.getvalue(),
        media_type="image/svg+xml",
        headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"},
    )


@router.get("/api/shop-photo/{image_id}")
def shop_photo(image_id: str):
    headers = {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
    }
    if re.fullmatch(r"[0-9a-f]{32}", image_id):
        with connection() as db:
            row = db.execute(
                "SELECT data FROM shop_photo WHERE id=? AND day=?",
                (image_id, clock(now())["day"]),
            ).fetchone()
        if row:
            return Response(
                row[0],
                media_type="image/jpeg"
                if row[0].startswith(b"\xff\xd8")
                else "image/webp",
                headers=headers,
            )
    return Response(status_code=404, headers=headers)
