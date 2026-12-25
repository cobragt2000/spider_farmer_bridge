"""The optional diagnostic log file (original diag.py), owned by the runtime.

Same file naming (``<path>-<version>-<boot stamp>.log``, one per HA process), daily rotation,
retention sweep and line formats, so ``tests/golden/tools/import_diag_capture.py``
can turn a log into corpus frames: ``CAPTURE [mac] <method> full={json}`` and
``INJECT [mac] {json}``. Instead of a module singleton called from the proxy, the log observes the
transport: :class:`DiagLinkHandler` wraps the hub's ``LinkHandler`` and every device link, so it
sees every device frame, every app command on the cloud leg and every request the hub sends.
"""
from __future__ import annotations

import contextlib
import json
import logging
import logging.handlers
import os
import queue
import re
import time
from datetime import datetime
from typing import TYPE_CHECKING, Any

from ..const import (
    CONF_DIAG_DAYS,
    CONF_DIAG_PATH,
    CONF_DIAG_PER_BOOT,
    DEFAULT_DIAG_DAYS,
    DEFAULT_DIAG_PATH,
    DOMAIN,
)
from ..core.protocol.envelope import Topic
from ..core.wire import mqtt

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from ..core.transport.link import DeviceLink, LinkHandler

_LOGGER = logging.getLogger(__name__)
# One file per running HA process: computed once at import, never changed.
BOOT_STAMP = datetime.now().strftime("%Y%m%d-%H%M%S")
_LOGGER_NAME = f"custom_components.{DOMAIN}.DIAGFILE"    # the original name in the default build


def per_boot_path(path: str, version: str) -> str:
    """/config/sf/logs/diagnostic.log ->.../diagnostic-<version>-<boot>.log."""
    root, ext = os.path.splitext(path)
    ver = str(version or "dev").replace("/", "_").replace(" ", "")
    return f"{root}-{ver}-{BOOT_STAMP}{ext or '.log'}"


# The app's setWifi command crosses the bridge with the network name and password as plain text; the
# log is made to be shared, so they are never written to it.
_SECRET = frozenset({"ssid", "pass", "passwd", "password", "pswd", "pwd", "psw", "psk", "token"})


def _hide(obj: Any) -> Any:
    """``obj`` with the value of every secret field replaced; empty values stay, they tell enough."""
    if isinstance(obj, dict):
        return {k: "***" if v and str(k).lower() in _SECRET else _hide(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_hide(v) for v in obj]
    return obj


def _j(obj: Any) -> str:
    try:
        return json.dumps(_hide(obj), separators=(",", ":"), default=str)
    except (TypeError, ValueError):
        return repr(obj)


def _sweep(path: str, days: int) -> None:
    """Delete diagnostic files older than ``days``.

    Only files of this log's naming scheme are candidates: ``<base>-<version>-<YYYYMMDD>-<HHMMSS>
    <ext>`` and its midnight rotations (``.YYYY-MM-DD``) in the log folder. The original code globbed
    ``<base>*``, so a log path such as ``/config/configuration.log`` swept HA's own files
    .
    """
    directory = os.path.dirname(path) or "."
    stem, ext = os.path.splitext(os.path.basename(path))
    base = re.sub(r"-.+-\d{8}-\d{6}$", "", stem) or stem
    pattern = re.compile(rf"{re.escape(base)}-.+-\d{{8}}-\d{{6}}{re.escape(ext or '.log')}"
                         r"(?:\.\d{4}-\d{2}-\d{2})?")
    cutoff = time.time() - days * 86400
    try:
        names = os.listdir(directory)
    except OSError:
        return
    for name in names:
        if not pattern.fullmatch(name):
            continue
        f = os.path.join(directory, name)
        with contextlib.suppress(OSError):
            if (os.path.abspath(f) != os.path.abspath(path) and os.path.isfile(f)
                    and not os.path.islink(f) and os.path.getmtime(f) < cutoff):
                os.remove(f)


class DiagLog:
    """All hooks are no-ops while disabled."""

    def __init__(self, hass: HomeAssistant, version: str) -> None:
        self.hass = hass
        self.version = version
        self.enabled = False
        self.path = ""
        self.days = 0
        self._logger: logging.Logger | None = None
        self._listener: logging.handlers.QueueListener | None = None
        self._sigs: dict[str, set[tuple[Any, ...]]] = {}

    async def async_apply(self, cfg: dict[str, Any]) -> None:
        """Start/stop per the options."""
        if cfg.get(CONF_DIAG_PER_BOOT, False):
            path = cfg.get(CONF_DIAG_PATH) or DEFAULT_DIAG_PATH
            if not path.startswith("/"):
                path = self.hass.config.path(path)
            path = per_boot_path(path, self.version)
            days = int(cfg.get(CONF_DIAG_DAYS, DEFAULT_DIAG_DAYS))
            if not self.enabled or self.path != path or self.days != days:
                await self.hass.async_add_executor_job(self._setup, path, days)
        elif self.enabled:
            await self.hass.async_add_executor_job(self.shutdown)

    def _setup(self, path: str, days: int) -> None:
        self.shutdown()
        days = max(1, min(30, int(days)))
        try:
            os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
            _sweep(path, days)
            handler = logging.handlers.TimedRotatingFileHandler(
                path, when="midnight", backupCount=days, encoding="utf-8")
            handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
            q: queue.SimpleQueue[Any] = queue.SimpleQueue()
            self._listener = logging.handlers.QueueListener(q, handler,
                                                            respect_handler_level=True)
            self._listener.start()
            lg = logging.getLogger(_LOGGER_NAME)
            lg.setLevel(logging.DEBUG)
            lg.propagate = False
            for h in list(lg.handlers):
                lg.removeHandler(h)
            lg.addHandler(logging.handlers.QueueHandler(q))
            self._logger = lg
            self.path, self.days, self.enabled = path, days, True
            self._log("INFO", f"==== SF diagnostic log started (daily rotation, keep {days} days) ====")
        except OSError as exc:
            _LOGGER.error("SF diagnostic log setup failed for %s: %s", path, exc)
            self.enabled = False

    def shutdown(self) -> None:
        if self._logger is not None:
            self._log("INFO", "==== SF diagnostic log stopped ====")
        self.enabled = False
        if self._listener is not None:
            with contextlib.suppress(Exception):
                self._listener.stop()
            self._listener = None
        self._logger = None

    def _log(self, level: str, msg: str) -> None:
        if self._logger is not None:
            self._logger.log(getattr(logging, level, logging.INFO), msg)

    # ── hooks ──────────────────────────────────────────────────────────────

    def session(self, mac: str, event: str, detail: str = "") -> None:
        if self.enabled:
            self._log("INFO", f"SESSION [{mac}] {event} {detail}".rstrip())

    def frame(self, mac: str, topic_mac: str, pid: str, method: str, data: dict[str, Any]) -> None:
        """Summary per frame; full JSON for config responses and changed structures."""
        if not self.enabled:
            return
        d = data.get("data", {})
        blocks = sorted(d.keys()) if isinstance(d, dict) else [type(d).__name__]
        self._log("DEBUG", f"FRAME   [{mac}] method={method} topic_mac={topic_mac or '?'} "
                           f"pid={pid or '?'} blocks={blocks}")
        sig: tuple[Any, ...] = (method, tuple(blocks))
        if isinstance(d, dict) and "lightModel" in d:
            sig += tuple((k, d.get(k)) for k in ("mode", "brightness", "pwm", "lastOnBrightness",
                                                 "lastManualBrightness"))
        sigs = self._sigs.setdefault(mac, set())
        if method != "getDevSta" or sig not in sigs:
            sigs.add(sig)
            self._log("INFO", f"CAPTURE [{mac}] {method} full={_j(data)}")

    def down_command(self, mac: str, method: str, body: dict[str, Any]) -> None:
        if not self.enabled:
            return
        self._log("INFO", f"DOWNCMD [{mac}] method={method} full={_j(body)}")
        if method == "setConfigField":
            params = body.get("params") or {}
            self._log("INFO", f"APPCMD  [{mac}] keyPath={_j(params.get('keyPath'))} "
                              f"params={_j(params)}")

    def inject(self, mac: str, payload: dict[str, Any]) -> None:
        if self.enabled:
            self._log("INFO", f"INJECT  [{mac}] {_j(payload)}")

    def bus_event(self, msg: str) -> None:
        if self.enabled:
            self._log("INFO", f"BUS     {msg}")


def _payload(publish: mqtt.Publish) -> dict[str, Any] | None:
    try:
        data = json.loads(publish.payload)
    except (ValueError, TypeError, UnicodeDecodeError):
        return None
    return data if isinstance(data, dict) else None


class DiagLink:
    """A device link that reports every request the hub sends (``INJECT``)."""

    def __init__(self, link: DeviceLink, diag: DiagLog) -> None:
        self._link = link
        self._diag = diag
        self.client_id = link.client_id

    @property
    def mac(self) -> str:
        return self._link.mac

    @property
    def peer_ip(self) -> str:
        return self._link.peer_ip

    @property
    def closed(self) -> bool:
        return self._link.closed

    def send_to_device(self, frame: bytes) -> bool:
        if self._diag.enabled:
            with contextlib.suppress(mqtt.ProtocolError, ValueError):
                for f in mqtt.FrameReader().feed(frame):
                    if f.type == mqtt.PacketType.PUBLISH and (
                            body := _payload(mqtt.decode_publish(f))) is not None:
                        self._diag.inject(self.mac, body)
        return self._link.send_to_device(frame)

    def close(self) -> None:
        self._link.close()

    def __getattr__(self, name: str) -> Any:
        return getattr(self._link, name)


class DiagLinkHandler:
    """Wraps the hub as the transport's ``LinkHandler``; logs sessions and frames."""

    def __init__(self, inner: LinkHandler, diag: DiagLog) -> None:
        self._inner = inner
        self._diag = diag
        self._links: dict[int, DiagLink] = {}

    def _wrap(self, link: DeviceLink) -> Any:
        wrapped = self._links.get(id(link))
        if wrapped is None:
            wrapped = self._links[id(link)] = DiagLink(link, self._diag)
        return wrapped

    def link_opened(self, link: DeviceLink) -> None:
        self._diag.session(link.mac, "CONNECT", f"peer={link.peer_ip}")
        self._inner.link_opened(self._wrap(link))

    def link_closed(self, link: DeviceLink) -> None:
        self._diag.session(link.mac, "DISCONNECT")
        self._inner.link_closed(self._wrap(link))
        self._links.pop(id(link), None)

    def device_publish(self, link: DeviceLink, publish: mqtt.Publish) -> None:
        if self._diag.enabled and (body := _payload(publish)) is not None:
            topic = Topic.parse(publish.topic)
            self._diag.frame(link.mac, topic.mac if topic else "", str(body.get("pid") or ""),
                             str(body.get("method")), body)
        self._inner.device_publish(self._wrap(link), publish)

    def device_subscribe(self, link: DeviceLink, subscribe: mqtt.Subscribe) -> None:
        self._inner.device_subscribe(self._wrap(link), subscribe)

    def cloud_publish(self, link: DeviceLink, publish: mqtt.Publish) -> None:
        if self._diag.enabled and (body := _payload(publish)) is not None:
            self._diag.down_command(link.mac, str(body.get("method") or "?"), body)
        self._inner.cloud_publish(self._wrap(link), publish)
