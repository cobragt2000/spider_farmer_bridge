"""Bluetooth as a second connection, through Home Assistant's own Bluetooth integration.

Optional, for two uses. A device added as "Bluetooth only" is always connected this way. With the
backup connection switched on (off by default), a known device that has been without its Wi-Fi connection for
``WAIT`` seconds is connected over Bluetooth, when an adapter or a Bluetooth proxy of Home Assistant
hears it; as soon as it is back on Wi-Fi the Bluetooth connection ends. An adapter holds only a few
connections, shares them with everything else in Home Assistant, and a device accepts one at a time
(the vendor's app can not use Bluetooth meanwhile), so no connection is made that is not needed.

Nothing here is imported from Home Assistant's Bluetooth integration before it is known to be set up:
an installation without Bluetooth has none of its libraries.
"""
from __future__ import annotations

import asyncio
import contextlib
import logging
import time
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Any

from homeassistant.config_entries import SOURCE_IGNORE, SOURCE_INTEGRATION_DISCOVERY
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import discovery_flow
from homeassistant.helpers.event import async_track_time_interval

from ..const import CONF_BLUETOOTH, CONF_BLUETOOTH_ONLY, DOMAIN
from ..core.api import TimeZoneSpec
from ..core.bluetooth import advert, codec
from ..core.bluetooth import setup as device_setup
from ..core.bluetooth.link import BluetoothLink
from ..core.devices import system
from .descriptions import device_name

if TYPE_CHECKING:
    from ..runtime import SfRuntime

_LOGGER = logging.getLogger(__name__)

WAIT = 60.0                      # a reboot or a router restart does not need Bluetooth
START_WAIT = 240.0               # after a start all devices are away; Wi-Fi took them up to 126 s
LOOK_EVERY = 15.0
OFFER_EVERY = timedelta(minutes=1)   # look for new devices
RETRY = (30.0, 60.0, 120.0, 300.0)   # after a failed connection, the last one from then on
CONNECT_TIMEOUT = 60.0           # all attempts of one connection
DISCONNECT_TIMEOUT = 10.0
BRIDGE_TIMEOUT = 45.0            # a device that joined Wi-Fi shows up on the bridge
FIRST_WORD = 30.0                # a connected device says something
HEARD_AGAIN = 20.0               # it broadcasts again after a connection ended
STEADY = 30.0                    # a connection that ends sooner counts as failed

# Product code of the broadcast -> device type.
PRODUCT_TYPES = {1002: "ps5", 1003: "ps10", 1004: "cb", 1005: "se", 1007: "st", 1008: "cb"}


def controller_name(mac: str, product: int) -> str:
    return device_name(mac, PRODUCT_TYPES.get(product, "cb"))


def available(hass: HomeAssistant) -> bool:
    """Home Assistant has an adapter or proxy that can connect."""
    if "bluetooth" not in hass.config.components:
        return False
    from homeassistant.components import bluetooth

    return bluetooth.async_scanner_count(hass, connectable=True) > 0


@dataclass(frozen=True, slots=True)
class Seen:
    """A controller within reach."""

    address: str
    name: str
    advert: advert.Advert
    rssi: int | None = None


def in_reach(hass: HomeAssistant) -> dict[str, Seen]:
    """MAC -> controller, for every one heard by something that can connect to it."""
    if not available(hass):
        return {}
    from homeassistant.components import bluetooth

    found: dict[str, Seen] = {}
    for info in bluetooth.async_discovered_service_info(hass, connectable=True):
        if (seen := advert.parse(info.name, info.manufacturer_data)) is not None:
            found[seen.mac] = Seen(info.address, info.name, seen, info.rssi)
    return found


async def connect(hass: HomeAssistant, seen: Seen, on_disconnect: Any) -> Any:
    """A connected bleak client."""
    from bleak_retry_connector import BleakClientWithServiceCache, establish_connection
    from homeassistant.components import bluetooth

    device = bluetooth.async_ble_device_from_address(hass, seen.address, connectable=True)
    if device is None:
        raise ConnectionError("no longer in reach")
    return await establish_connection(BleakClientWithServiceCache, device, seen.name,
                                      disconnected_callback=lambda _client: on_disconnect())


class BluetoothBackup:
    """Connects devices over Bluetooth: Bluetooth-only ones, and known ones without Wi-Fi."""

    def __init__(self, hass: HomeAssistant, rt: SfRuntime) -> None:
        self.hass = hass
        self.rt = rt
        self._handler: Any = None
        self._loop: asyncio.Task[None] | None = None
        self._stop_offers: Callable[[], None] | None = None
        self._links: dict[str, asyncio.Task[None]] = {}
        self._open: dict[str, BluetoothLink] = {}
        self._seen: dict[str, Seen] = {}                     # as heard before the connection
        self._backup = False                                 # the switch in the options
        self._not_before = 0.0                               # for the backup, after a start
        self._gone_since: dict[str, float] = {}
        self._failed: dict[str, tuple[int, float]] = {}      # MAC -> failures, not before
        self._connecting = asyncio.Lock()                    # an adapter connects one at a time
        self._reserved: set[str] = set()                     # being set up in the form

    @property
    def connected(self) -> set[str]:
        return set(self._open)

    async def async_start(self, handler: Any, cfg: dict[str, Any]) -> None:
        """``handler`` gets the links, like the ones of the MQTT listener."""
        self._handler = handler
        if self.rt.hub is not None:
            self._not_before = self.rt.hub.now() + START_WAIT
        self._stop_offers = async_track_time_interval(self.hass, self._offer_tick, OFFER_EVERY,
                                                      cancel_on_shutdown=True)
        await self.async_apply(cfg)

    async def async_apply(self, cfg: dict[str, Any]) -> None:
        """Switched on or off in the options."""
        self._backup = bool(cfg.get(CONF_BLUETOOTH, False))
        if self._backup or self.only:
            self._keep_looking()
            await self._cancel([t for m, t in self._links.items() if not self._wanted(m)])
        else:
            await self._stop_links()

    @property
    def only(self) -> set[str]:
        """Devices that are used without Wi-Fi."""
        return set(self.rt.options.current().get(CONF_BLUETOOTH_ONLY) or ())

    def _set_only(self, mac: str, on: bool) -> None:
        macs = self.only
        if on != (mac in macs):
            self.rt.options.update({CONF_BLUETOOTH_ONLY: sorted(macs ^ {mac})})

    def _wanted(self, mac: str) -> bool:
        return self._backup or mac in self.only

    def _keep_looking(self) -> None:
        if self._loop is None and self._handler is not None:
            self._loop = self.hass.async_create_background_task(self._run(), "sf-bluetooth")

    def forget(self, mac: str) -> None:
        """The device was deleted."""
        self._set_only(mac, False)
        if not self._wanted(mac) and (task := self._links.get(mac)) is not None:
            task.cancel()

    async def async_stop(self) -> None:
        if self._stop_offers is not None:
            self._stop_offers()
            self._stop_offers = None
        await self._stop_links()

    @callback
    def _offer_tick(self, _now: datetime) -> None:
        self.offer_new()

    def offer_new(self) -> None:
        """Show controllers that are not set up under "Discovered" on the integrations page.

        Only ones without any Wi-Fi: a neighbour's or one that works on another network is left
        alone. Listening is passive, nothing is connected before the user fills in the form.
        """
        flows = self.hass.config_entries.flow
        for flow in flows.async_progress_by_handler(DOMAIN):
            mac = str(flow["context"].get("unique_id") or "")
            if (flow["context"].get("source") == SOURCE_INTEGRATION_DISCOVERY
                    and mac not in self._reserved and self.known(mac)):
                flows.async_abort(flow["flow_id"])            # added in another way meanwhile
        ignored = {e.unique_id for e in self.hass.config_entries.async_entries(DOMAIN)
                   if e.source == SOURCE_IGNORE}
        for mac, seen in in_reach(self.hass).items():
            if not (seen.advert.online or mac in ignored or mac in self._reserved
                    or self.known(mac)):
                discovery_flow.async_create_flow(
                    self.hass, DOMAIN, context={"source": SOURCE_INTEGRATION_DISCOVERY},
                    data={"mac": mac, "product": seen.advert.product})

    def known(self, mac: str) -> bool:
        """The device is set up here, connected or not."""
        return (self.on_wifi(mac) or mac in self.only
                or self.rt.entities.dev_by_ident(f"ggs_{mac}") is not None)

    @staticmethod
    async def _cancel(tasks: list[asyncio.Task[None]]) -> None:
        for task in tasks:
            task.cancel()
        for task in tasks:
            with contextlib.suppress(asyncio.CancelledError):
                await task

    async def _stop_links(self) -> None:
        tasks = [t for t in (self._loop, *self._links.values()) if t is not None]
        self._loop = None
        await self._cancel(tasks)
        self._gone_since.clear()
        self._failed.clear()

    async def _run(self) -> None:
        while True:
            try:
                self.look()
            except Exception:
                _LOGGER.exception("Bluetooth check failed")
            await asyncio.sleep(LOOK_EVERY)

    def on_wifi(self, mac: str) -> bool:
        """The device is connected to the bridge the normal way."""
        session = self.rt.hub.sessions.get(mac) if self.rt.hub is not None else None
        return (session is not None and session.connected and not session.stale
                and getattr(session.link, "kind", "") != BluetoothLink.kind)

    def serves(self, mac: str) -> bool:
        """The device is connected over Bluetooth right now."""
        session = self.rt.hub.sessions.get(mac) if self.rt.hub is not None else None
        return session is not None and getattr(session.link, "kind", "") == BluetoothLink.kind

    def rssi(self, mac: str) -> int | None:
        """Signal heard just before the connection; nothing reports it while connected."""
        return self._seen[mac].rssi if self.serves(mac) and mac in self._seen else None

    def reach(self) -> dict[str, Seen]:
        """Devices the form can set up. One connected over Bluetooth does not broadcast."""
        found = {**{m: self._seen[m] for m in self._open if m in self._seen}, **in_reach(self.hass)}
        return {mac: seen for mac, seen in found.items() if not self.on_wifi(mac)}

    @contextlib.asynccontextmanager
    async def reserve(self, mac: str) -> AsyncIterator[None]:
        """Keep the backup connection of one device out of the way."""
        self._reserved.add(mac)
        try:
            if (task := self._links.get(mac)) is not None:
                await self._cancel([task])
                with contextlib.suppress(TimeoutError):
                    async with asyncio.timeout(HEARD_AGAIN):
                        while mac not in in_reach(self.hass):  # noqa: ASYNC110 - no event for it
                            await asyncio.sleep(1)
            yield
        finally:
            self._reserved.discard(mac)

    async def _bounded(self, job: Any, limit: float) -> Any:
        """The result of a Bluetooth call, or TimeoutError after ``limit`` seconds.

        Bluetooth can hang in a way that also swallows a cancellation. Such a call is left behind, so
        that it does not keep the other devices waiting.
        """
        task = self.hass.async_create_background_task(job, "sf-bluetooth-call")
        try:
            done, _ = await asyncio.wait({task}, timeout=limit)
            if done:
                return task.result()
            raise TimeoutError
        finally:
            if not task.done():
                task.add_done_callback(self._too_late)
                task.cancel()

    def _too_late(self, task: asyncio.Task[Any]) -> None:
        """A call that was given up has ended after all; a connection it made is not kept."""
        if not task.cancelled() and task.exception() is None and task.result() is not None:
            self.hass.async_create_background_task(self._close_client(task.result()),
                                                   "sf-bluetooth-close")

    async def _open_client(self, seen: Seen, on_gone: Callable[[], None],
                           received: Callable[[bytes], None]) -> Any:
        """A connected client that reports what the device says."""
        async def _open() -> Any:
            client = await connect(self.hass, seen, on_gone)
            try:
                await client.start_notify(codec.NOTIFY_UUID,
                                          lambda _char, data: received(bytes(data)))
            except BaseException:
                await self._close_client(client)
                raise
            return client

        return await self._bounded(_open(), CONNECT_TIMEOUT)

    async def _close_client(self, client: Any) -> None:
        if client is not None:
            with contextlib.suppress(Exception):
                await self._bounded(client.disconnect(), DISCONNECT_TIMEOUT)

    async def add_bluetooth_only(self, seen: Seen) -> None:
        """Connect a device and keep it connected without Wi-Fi. Raises ``SetupError``."""
        mac = seen.advert.mac
        if self.serves(mac):
            self._set_only(mac, True)
            return
        async with self.reserve(mac):
            new = mac not in self.only
            self._set_only(mac, True)
            task = self._start(seen)
            try:
                async with asyncio.timeout(CONNECT_TIMEOUT + FIRST_WORD):
                    while not ((link := self._open.get(mac)) and link.heard):
                        if task.done():
                            raise device_setup.SetupError("no_connection")
                        await asyncio.sleep(0.1)
            except (TimeoutError, device_setup.SetupError) as err:
                if new:
                    self._set_only(mac, False)
                await self._cancel([task])
                if isinstance(err, TimeoutError):
                    raise device_setup.SetupError("no_answer") from err
                raise
        self._keep_looking()

    async def add_to_wifi(self, seen: Seen, ssid: str, password: str) -> bool:
        """Give a device its Wi-Fi. True once it is on the bridge, False when it only joined.

        Raises ``SetupError``; its reason is ``no_connection`` when Bluetooth itself failed.
        """
        mac = seen.advert.mac
        client: Any = None

        async def write(frame: bytes) -> None:
            await client.write_gatt_char(codec.WRITE_UUID, frame, response=True)

        talk = device_setup.Conversation(mac, seen.advert.product, write)
        name = str(self.hass.config.time_zone)
        zone = TimeZoneSpec(name, await self.hass.async_add_executor_job(
            system.posix_tz_string, name))
        async with self.reserve(mac):
            try:
                async with self._connecting:
                    client = await self._open_client(seen, lambda: None, talk.received)
                await device_setup.join_wifi(talk, ssid, password,
                                             system.timezone_params(zone, int(time.time())))
            except device_setup.SetupError:
                raise
            except Exception as err:      # bleak raises many kinds
                _LOGGER.debug("[%s] Bluetooth setup failed: %r", mac, err)
                raise device_setup.SetupError("no_connection") from err
            finally:
                await self._close_client(client)
            self._set_only(mac, False)
            with contextlib.suppress(TimeoutError):
                async with asyncio.timeout(BRIDGE_TIMEOUT):
                    while not self.on_wifi(mac):  # noqa: ASYNC110 - the hub has no event for it
                        await asyncio.sleep(1)
        return self.on_wifi(mac)

    def look(self) -> None:
        """One round: let go of devices that are back on Wi-Fi, connect those that are missing."""
        hub = self.rt.hub
        if hub is None:
            return
        now = hub.now()
        missing: list[str] = []
        only = self.only
        for mac in {*self.rt.entities.display, *only}:
            if self.on_wifi(mac):
                self._gone_since.pop(mac, None)
                self._failed.pop(mac, None)
                if mac in self._open:
                    _LOGGER.info("[%s] back on Wi-Fi, Bluetooth connection ended", mac)
                    self._open[mac].close()
                elif mac in self._links and mac not in self._reserved:
                    self._links[mac].cancel()                # it was faster than Bluetooth
            elif mac in self._reserved or not self._wanted(mac):
                continue
            elif mac not in self._links and (
                    (now - self._gone_since.setdefault(mac, now) >= WAIT
                     and now >= self._not_before) or mac in only):
                missing.append(mac)
        due = [m for m in missing if now >= self._failed.get(m, (0, 0.0))[1]]
        if not due:
            return
        heard = in_reach(self.hass)
        for mac in due:
            if mac in heard:
                self._start(heard[mac])

    def _start(self, seen: Seen) -> asyncio.Task[None]:
        mac = seen.advert.mac
        if self.rt.hub is not None:
            self._gone_since.setdefault(mac, self.rt.hub.now())
        task = self.hass.async_create_background_task(self._serve(seen), f"sf-bluetooth-{mac}")
        self._links[mac] = task

        def _ended(ended: asyncio.Task[None]) -> None:
            if self._links.get(mac) is ended:
                del self._links[mac]

        task.add_done_callback(_ended)
        return task

    async def _serve(self, seen: Seen) -> None:
        """One Bluetooth connection from start to end."""
        mac = seen.advert.mac
        client: Any = None

        async def write(frame: bytes) -> None:
            await client.write_gatt_char(codec.WRITE_UUID, frame, response=True)

        link = BluetoothLink(mac, seen.advert.product, self._handler, write)
        try:
            async with self._connecting:
                if self.on_wifi(mac):                        # while others were connected
                    return
                client = await self._open_client(seen, link.close, link.received)
            if self.on_wifi(mac):
                return
            _LOGGER.info("[%s] without Wi-Fi, connected over Bluetooth", mac)
            self._open[mac] = link
            self._seen[mac] = seen
            self._failed.pop(mac, None)
            started = link.last_rx
            await link.run()
            if link.last_rx - started < STEADY and mac not in self._gone_since:
                return                                       # back on Wi-Fi
            if link.last_rx - started < STEADY:
                raise ConnectionError("connection did not last")
        except Exception as err:      # noqa: BLE001 - bleak raises many kinds
            failures = self._failed.get(mac, (0, 0.0))[0]
            pause = RETRY[min(failures, len(RETRY) - 1)]
            hub = self.rt.hub
            self._failed[mac] = (failures + 1, (hub.now() if hub else 0.0) + pause)
            _LOGGER.debug("[%s] no Bluetooth connection, next try in %.0f s: %r", mac, pause, err)
        finally:
            self._open.pop(mac, None)
            await self._close_client(client)
