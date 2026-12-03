"""Hub behaviour: sessions, read-and-wait commands, routing, confirm reads, polling, sweep."""
from __future__ import annotations

import asyncio
import copy

from custom_components.sf.core import api
from custom_components.sf.core.api import (
    Command,
    DeviceType,
    RefusalReason,
    ResultStatus,
    TimeZoneSpec,
    WriteOutletConfig,
    WritePlan,
)
from custom_components.sf.core.hub import Hub
from custom_components.sf.core.wire import mqtt

from . import fixtures as fx
from .hubkit import (
    FAST,
    Listener,
    config_responder,
    connect,
    detect,
    device_frame,
    make_hub,
)

STRIP_FRAME = {"outlet": {f"O{n}": {"on": n % 2} for n in range(1, 6)}}


async def test_command_without_session_is_reported() -> None:
    hub, _ = make_hub()
    res = await hub.execute(Command("aabbccddeeff", "fan", None, "ON"))
    assert res.status is ResultStatus.NO_SESSION and not res.ok


async def test_write_reads_the_block_first_and_then_sends_the_stored_block() -> None:
    hub, _ = make_hub()
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    link.responder = config_responder({"fan": fx.MODULES["fan"]})
    res = await hub.execute(Command(link.mac, "fan", "oscillation_level", "4"))
    assert res.ok
    assert link.reads()[:1] == [["device", "fan"]]
    sent = link.sent[-1]
    assert sent["method"] == "setConfigField"
    expected = {k: v for k, v in fx.MODULES["fan"].items() if k not in ("on", "level")}
    expected["shakeLevel"] = 4
    assert sent["params"] == {"keyPath": ["device", "fan"], "fan": expected}
    await hub.stop()


async def test_write_is_refused_when_the_block_never_arrives() -> None:
    hub, _ = make_hub()
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    res = await hub.execute(Command(link.mac, "env_temp_day", None, "75"))
    assert res.status is ResultStatus.REFUSED and res.reason is RefusalReason.NOT_LOADED
    assert all(r["method"].startswith("get") for r in link.sent)   # nothing written
    await hub.stop()


async def test_write_to_a_module_the_device_does_not_have_is_refused_fast() -> None:
    """Capture 2026-11-20: a read of a missing module is answered with ``data: {}``."""
    hub, _ = make_hub()
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    link.responder = config_responder({})
    res = await hub.execute(Command(link.mac, "light_2", None, '{"state": "ON"}'))
    assert res.reason is RefusalReason.UNSUPPORTED
    await hub.stop()


async def test_two_writes_in_one_apply_build_on_each_other() -> None:
    """invariant_27_writes_fold_before_send at hub level."""
    hub, _ = make_hub()
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    link.responder = config_responder({"target": fx.TARGET})
    assert (await hub.execute(Command(link.mac, "env_humi_day", None, "70"))).ok
    link.responder = None
    assert (await hub.execute(Command(link.mac, "env_co2_day", None, "900"))).ok
    last = link.sent[-1]["params"]["target"]
    assert last["humi"]["targetDay"] == 70.0 and last["co2"]["targetDay"] == 900.0
    await hub.stop()


async def test_confirm_read_after_write_and_after_app_write() -> None:
    hub, _ = make_hub(quiet=True)
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    link.responder = config_responder({"fan": fx.MODULES["fan"]})
    await hub.execute(Command(link.mac, "fan", "natural_wind", "OFF"))
    link.responder = None
    await asyncio.sleep(0.05)
    assert link.reads()[-1] == ["device", "fan"]
    # an app write seen on the cloud leg is confirmed the same way (MP:1435)
    payload = b'{"method":"setConfigField","params":{"keyPath":["device","blower"],"blower":{}}}'
    hub.cloud_publish(link, mqtt.Publish("SF/GGS/CB/API/DOWN/X", payload, 0, False, False, None))
    await asyncio.sleep(0.05)
    assert link.reads()[-1] == ["device", "blower"]
    await hub.stop()


async def _strip_with_host(hosts: int = 1, strips: int = 1) -> tuple[Hub, Listener, list, list]:
    hub, listener = make_hub()
    panels = [connect(hub, f"0A1B2C3D4E0{i}") for i in range(hosts)]
    for p in panels:
        # A hosting panel's live ps5 block lists the strip's outlets (corpus
        # multi/outlet_routes_via_cb_when_hosted); a block without them is not a host (audit C11).
        detect(hub, p, {"sensor": {"temp": 20.0}, "ps5": {f"O{n}": {"on": 1} for n in range(1, 6)}})
    strip_links = [connect(hub, f"0A1B2C3D4F0{i}", f"192.0.2.{20 + i}") for i in range(strips)]
    for s in strip_links:
        detect(hub, s, STRIP_FRAME)
    return hub, listener, panels, strip_links


async def test_outlet_of_a_hosted_strip_is_written_through_the_panel() -> None:
    hub, listener, (panel,), (strip,) = await _strip_with_host()
    assert hub.sessions[strip.mac].device_type is DeviceType.PS5
    panel.responder = config_responder({"ps5": fx.STRIP_BLOCK})
    res = await hub.execute(Command(strip.mac, "outlet_3_mode", None, "Cycle"))
    assert res.ok
    sent = panel.sent[-1]
    assert sent["params"]["keyPath"] == ["device", "ps5", "O3"]
    assert sent["params"]["O3"]["modeType"] == 2 and sent["params"]["O3"]["mOnOff"] == 0
    # optimistic mode on the strip's own topic (v3.19.320)
    assert listener.states(strip.mac)["outlet_3_mode"] == "Cycle"
    assert hub.host_panel_for_strip(strip.mac) == panel.mac
    await hub.stop()


async def test_ambiguous_outlet_route_is_refused() -> None:
    hub, _, _, strips = await _strip_with_host(hosts=1, strips=2)
    res = await hub.execute(Command(strips[0].mac, "outlet_1", None, "ON"))
    assert res.reason is RefusalReason.AMBIGUOUS_ROUTE
    assert hub.host_panel_for_strip(strips[0].mac) is None
    hub2, _, _, (strip,) = await _strip_with_host(hosts=2, strips=1)
    res = await hub2.execute(Command(strip.mac, "outlet_1", None, "ON"))
    assert res.reason is RefusalReason.AMBIGUOUS_ROUTE
    await hub.stop()
    await hub2.stop()


async def test_standalone_strip_writes_its_own_outlet_block() -> None:
    hub, _ = make_hub(quiet=True)
    strip = connect(hub, "0A1B2C3D4F01")
    detect(hub, strip, STRIP_FRAME)
    strip.responder = config_responder({"outlet": fx.STRIP_BLOCK})
    res = await hub.execute(WriteOutletConfig(strip.mac, 2, "Cycle", {"cycle_run": 30}))
    assert res.ok
    assert strip.sent[-1]["params"]["keyPath"] == ["outlet", "O2"]
    await asyncio.sleep(0.05)
    # confirm with the whole outlet block plus a live getDevSta (v3.19.172, v3.19.298)
    assert ["outlet"] in strip.reads() and "getDevSta" in strip.methods()
    await hub.stop()


async def test_connect_sequence_and_time_zone_sync() -> None:
    async def tz() -> TimeZoneSpec:
        return TimeZoneSpec("Europe/Berlin", "CET-1CEST,M3.5.0,M10.5.0/3")

    listener = Listener()
    hub = Hub(listener, api.HubSettings(allow_control=True), timings=FAST, timezone=tz,
              wall_clock=lambda: 1_795_176_000.0)
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    await asyncio.sleep(0.1)
    reads = link.reads()
    assert reads[0] == "setDevTimezone"
    assert link.sent[0]["params"] == {"timezone": "Europe/Berlin", "UTC": 1_795_176_000,
                                      "gmtoff": 0, "TZ": "CET-1CEST,M3.5.0,M10.5.0/3"}
    assert reads[1:9] == [["device", m] for m in ("light", "light2", "fan", "blower", "heater",
                                                  "humidifier", "dehumidifier")] + [["target"]]
    assert reads[9:12] == ["getConfigFile", "getAlarmLog", "getDevOpLog"]
    # a panel whose target/calibration/alarm never arrive is retried 3x (MP:1991)
    assert reads[12:] == [["target"], "getConfigFile"] * 3
    await hub.stop()


async def test_no_time_zone_sync_without_control() -> None:
    hub, _ = make_hub()
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    await asyncio.sleep(0.05)
    assert "setDevTimezone" not in link.methods()
    await hub.stop()


async def test_log_paging_follows_full_pages() -> None:
    hub, listener = make_hub()
    link = connect(hub, fx.MAC_RAW)
    page = [{"id": i, "epoch": 1_700_000_000 + i, "devType": 1, "alarmType": 1}
            for i in range(1, 51)]
    device_frame(hub, link, {"method": "getAlarmLog", "data": {"list": page}})
    assert link.sent[-1]["params"] == {"limit": 50, "id": 50}
    device_frame(hub, link, {"method": "getAlarmLog", "data": {"list": page[:3]}})
    assert len(link.sent) == 1                       # no forward progress -> no page
    assert len(listener.of(api.AlarmEntries)) == 2
    await hub.stop()


async def test_offline_sweep_and_recovery() -> None:
    hub, listener = make_hub(offline_timeout=30.0)
    link = connect(hub, fx.MAC_RAW)
    s = hub.sessions[link.mac]
    hub.sweep_once(now=s.last_frame_at + 31)
    assert listener.of(api.AvailabilityChanged)[-1] == api.AvailabilityChanged(link.mac, False)
    device_frame(hub, link, {"method": "getDevSta", "data": {}})
    assert listener.of(api.AvailabilityChanged)[-1] == api.AvailabilityChanged(link.mac, True)
    await hub.stop()


async def test_superseded_link_does_not_tear_down_the_session() -> None:
    """invariant_03_only_the_owning_connection_tears_down."""
    hub, listener = make_hub()
    old = connect(hub, fx.MAC_RAW)
    new = connect(hub, fx.MAC_RAW)
    hub.link_closed(old)
    assert hub.has_session(fx.MAC_RAW)
    assert listener.of(api.AvailabilityChanged)[-1].online
    hub.link_closed(new)
    assert not hub.has_session(fx.MAC_RAW)
    assert not listener.of(api.AvailabilityChanged)[-1].online


async def test_block_cloud_change_closes_all_sessions() -> None:
    """invariant_05_close_sessions_on_reload."""
    hub, _ = make_hub()
    links = [connect(hub, f"0A1B2C3D4E0{i}") for i in range(3)]

    class Transport:
        block_cloud = False

    t = Transport()
    hub.attach_transport(t)
    hub.update_settings(api.HubSettings(block_cloud=True))
    assert t.block_cloud and all(link.closed for link in links) and not hub.sessions


async def test_plan_write_uses_the_stored_plan_and_folds() -> None:
    hub, _ = make_hub()
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    link.responder = config_responder({}, {"plan": copy.deepcopy(fx.PLAN), "target": fx.TARGET})
    res = await hub.execute(WritePlan(link.mac, [{"stageId": 12, "label": "Bloom"}], True))
    assert res.ok
    stage = link.sent[-1]["params"]["plan"]["stage"][0]
    assert stage["label"] == "Bloom" and stage["light1"] == fx.PLAN["stage"][1]["light1"]
    assert hub.sessions[link.mac].plan.active
    await hub.stop()


async def test_device_failure_code_is_surfaced() -> None:
    hub, listener = make_hub()
    link = connect(hub, fx.MAC_RAW)
    s = hub.sessions[link.mac]
    req = s.request("setConfigField", {"keyPath": ["target"], "target": {}})
    s.send(req)
    device_frame(hub, link, {"method": "setConfigField", "msgId": req["msgId"], "code": 500,
                             "msg": "bad"})
    (rej,) = listener.of(api.CommandRejected)
    assert rej.code == 500 and rej.key_path == ("target",)


async def test_outlet_command_for_a_panel_is_refused() -> None:
    hub, _ = make_hub(quiet=True)
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    res = await hub.execute(Command(link.mac, "outlet_1", None, "ON"))
    assert res.reason is RefusalReason.WRONG_DEVICE
    await hub.stop()
