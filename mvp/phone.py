"""Short-lived LAN listener. This process serves only the check-in page and check-in API."""

import ipaddress
import re
import socket
import subprocess
import threading
import time
from pathlib import Path
from typing import Literal

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field


class CheckIn(BaseModel):
    area: Literal["jongno", "seongsu"]
    run: str = Field(pattern="^[a-f0-9]{16}$")
    shop: int = Field(ge=0, le=3)
    visitor: str = Field(min_length=12, max_length=64, pattern="^[a-zA-Z0-9-]+$")


def lan_ip():
    # Only local Ethernet/Wi-Fi interfaces, never VPN or public addresses.
    try:
        output = subprocess.check_output(["/sbin/ifconfig"], text=True, timeout=2)
    except (OSError, subprocess.SubprocessError):
        return None
    for iface in re.split(r"(?m)^(?=\w+?:)", output):
        if not re.match("en[0-9]+:", iface):
            continue
        for raw in re.findall(r"\binet ([0-9.]+)", iface):
            if any(
                ipaddress.ip_address(raw) in ipaddress.ip_network(cidr)
                for cidr in ("192.168.0.0/16", "172.16.0.0/12", "10.0.0.0/8")
            ):
                return raw
    return None


class Phone:
    def __init__(self, record):
        self.host = None
        self.server = None
        self.timer = None
        self.lock = threading.RLock()
        self.site = FastAPI(openapi_url=None, docs_url=None, redoc_url=None)

        @self.site.get("/")
        def home():
            return FileResponse(
                Path(__file__).parent / "checkin.html",
                headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"},
            )

        @self.site.post("/check")
        def check(data: CheckIn):
            if not self.url:
                raise HTTPException(410)
            record(data)
            return {"checked": True}

    @property
    def url(self):
        if (
            self.server
            and self.server.started
            and not self.server.should_exit
            and self.until > time.monotonic()
        ):
            return f"http://{self.host}:{self.port}/"
        return None

    def describe(self):
        return dict(
            enabled=bool(self.url),
            seconds=max(0, int(self.until - time.monotonic())) if self.url else 0,
        )

    def stop(self):
        with self.lock:
            if self.timer:
                self.timer.cancel()
            if self.server:
                self.server.should_exit = True
            self.server = None
            return self.describe()

    def start(self):
        with self.lock:
            self.stop()
            ip = lan_ip()
            if not ip:
                raise HTTPException(503, "No private network")
            sock = socket.socket()
            try:
                sock.bind((ip, 0))
                sock.listen(32)
            except OSError:
                sock.close()
                raise HTTPException(503, "No private network") from None
            self.host, self.port = sock.getsockname()
            self.until = time.monotonic() + 1800
            server = uvicorn.Server(
                uvicorn.Config(
                    self.site,
                    access_log=False,
                    log_level="error",
                    proxy_headers=False,
                    timeout_keep_alive=2,
                )
            )
            self.server = server
            threading.Thread(
                target=server.run, kwargs={"sockets": [sock]}, daemon=True
            ).start()
            for _ in range(80):
                if server.started:
                    break
                time.sleep(0.025)
            if not server.started:
                self.stop()
                raise HTTPException(503, "No private network")
            self.timer = threading.Timer(1800, self.stop)
            self.timer.daemon = True
            self.timer.start()
            return self.describe()
