"""Per-process subscriptions. Only a service-worker receipt marks a push delivered."""

import base64
import hashlib
import json
import secrets
import threading
from pathlib import Path
from urllib.parse import urlsplit

from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from py_vapid import Vapid
from pydantic import BaseModel, Field, SecretStr
from pywebpush import webpush

router = APIRouter()
ROOT = Path(__file__).parent
lock = threading.Lock()
subscriptions = {}
outbox = {}
private = None


def keys():
    global private
    with lock:
        if not private:
            folder = ROOT / ".private"
            folder.mkdir(mode=0o700, exist_ok=True)
            path = folder / "vapid.pem"
            private = Vapid.from_file(str(path))
            path.chmod(0o600)
        return private


class Subscription(BaseModel):
    endpoint: SecretStr
    keys: dict[str, SecretStr]


@router.get("/sw.js")
def worker():
    return FileResponse(
        ROOT / "static/sw.js",
        media_type="text/javascript",
        headers={"Cache-Control": "no-cache"},
    )


@router.get("/api/push/key")
def public():
    key = keys().public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    return {"key": base64.urlsafe_b64encode(key).decode().rstrip("=")}


def transmit(sub, receipt, body):
    try:
        result = webpush(
            subscription_info=sub,
            data=json.dumps(dict(receipt=receipt, body=body), ensure_ascii=False),
            vapid_private_key=keys(),
            vapid_claims={"sub": "https://localhost"},
            ttl=60,
            timeout=6,
        )
        status = "accepted" if result.ok else "failed"
    except Exception:
        status = "failed"
    with lock:
        if outbox.get(receipt) == "sending":
            outbox[receipt] = status


def deliver(sub, body):
    receipt = secrets.token_hex(16)
    with lock:
        if len(outbox) >= 100:
            outbox.pop(next(iter(outbox)))
        outbox[receipt] = "sending"
    threading.Thread(target=transmit, args=(sub, receipt, body), daemon=True).start()
    return receipt


@router.post("/api/push/enable")
def enable(data: Subscription):
    endpoint = data.endpoint.get_secret_value()
    url = urlsplit(endpoint)
    if (
        url.scheme != "https"
        or url.netloc
        not in (
            "fcm.googleapis.com",
            "updates.push.services.mozilla.com",
            "web.push.apple.com",
        )
        or set(data.keys) != {"auth", "p256dh"}
        or len(endpoint) > 2048
    ):
        raise HTTPException(400, "Unsupported push provider")
    sub = dict(
        endpoint=endpoint, keys={k: v.get_secret_value() for k, v in data.keys.items()}
    )
    handle = hashlib.sha256(endpoint.encode()).hexdigest()
    with lock:
        subscriptions[handle] = sub
    return dict(
        handle=handle, receipt=deliver(sub, "본선 시연 · 예보 알림 수신 시험입니다.")
    )


class Receipt(BaseModel):
    id: str = Field(pattern="^[0-9a-f]{32,64}$")


@router.post("/api/push/disable")
def disable(handle: Receipt):
    with lock:
        subscriptions.pop(handle.id, None)
    return {"disabled": True}


@router.post("/api/push/received")
def received(receipt: Receipt):
    with lock:
        if receipt.id not in outbox:
            raise HTTPException(404)
        outbox[receipt.id] = "received"
    return {"received": True}


@router.get("/api/push/status/{receipt}")
def status(receipt: str):
    with lock:
        return dict(status=outbox.get(receipt, "unknown"))


def forecast(area, minute, values):
    name = "종로3가" if area == "jongno" else "성수역"
    early = minute == 990
    value = values["p1630" if early else "p1930"]
    message = f"기록 재생 · {name} {'16:30' if early else '19:30'} 예보 | 밤 10시 방문 인구 {value:,}명, 평소보다 {value / values['lag4'] - 1:+.1%}"
    with lock:
        targets = list(subscriptions.values())
    for sub in targets:
        deliver(sub, message)
