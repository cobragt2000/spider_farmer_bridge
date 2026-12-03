"""Unit tests for codec pieces the differential tests do not reach directly."""
from __future__ import annotations

from custom_components.sf.core.api import Command, TempUnit
from custom_components.sf.core.devices import calibration, logs, se_light, system, units
from custom_components.sf.core.protocol import envelope
from custom_components.sf.core.protocol.envelope import Message, Topic, parse_message
from custom_components.sf.core.protocol.pending import PendingTable, is_failure

from . import fixtures as fx

C, F = TempUnit.CELSIUS, TempUnit.FAHRENHEIT


def test_unit_conversions_both_ways() -> None:
    assert units.c_to_disp(22.2222, F) == 72 and units.c_to_disp("x", F) is None
    assert units.cdelta_to_disp(0.5556, F, 1) == 1.0 and units.cdelta_to_disp(2, C) == 2
    assert round(units.disp_to_c(72, F), 4) == 22.2222 and units.disp_to_c(22, C) == 22.0
    assert units.dispdelta_to_c(9, F) == 5.0
    assert units.abs_bound(59, F) == 59 and units.abs_bound(59, C) == 15
    assert TempUnit.parse("°C") is C and TempUnit.parse("fahrenheit") is F


def test_calibration_display_values() -> None:
    assert calibration.decode_air(fx.CALIBRATION, F) == {
        "cal_air_temp": "-1.0", "cal_air_humidity": "1.5", "cal_co2": "-20", "cal_ppfd": "3.0"}
    states, labels = calibration.decode_soil(fx.SENCONFIG, C)
    assert states["soil_AA01_cal_temp"] == "0.5" and states["soil_AA01_substrate"] == "Coco coir"
    assert states["soil_BB02_cal_moisture"] == "0" and labels == {"AA01": "Front"}


def test_climate_activity_rules() -> None:
    newest_first = [
        {"devType": 26, "opType": 1},
        {"devType": 27, "opType": None, "alarmType": 4},     # water alarm: skipped
        {"devType": 27, "opType": 1},
        {"devType": 25, "opType": 2},                        # heater offline
        {"devType": 21, "opType": 2},                        # blower unplugged
    ]
    out = logs.climate_activity(newest_first, {"heater": "Automatic", "humidifier": "2"})
    assert out["dehumidifier_active"] == "ON" and out["dehumidifier_offline"] == "OFF"
    assert out["humidifier_active"] == "ON"                  # fixed gear: op log owns it
    assert out["heater_active"] == "OFF" and out["heater_offline"] == "ON"
    assert out["blower_offline"] == "ON" and out["blower_speed"] == "0"
    auto = logs.climate_activity([{"devType": 27, "opType": 1}], {"humidifier": "Automatic"})
    assert "humidifier_active" not in auto                   # live level owns it


def test_se_light_schedule_field_and_mode() -> None:
    blk = {"timePeriod": []}
    assert se_light.apply_schedule_field(blk, "sunrise_minutes", "45")
    assert blk["timePeriod"][0]["fadeTime"] == 1800          # capped at 30 min
    assert not se_light.apply_schedule_field(blk, "schedule_brightness", "dim")
    assert se_light.mode_value("Automatic") == 1 and se_light.mode_value("x") is None


def test_posix_tz_and_scroff() -> None:
    tz = system.posix_tz_string("Europe/Berlin")
    assert tz is None or tz.startswith("CET-1CEST")
    assert system.posix_tz_string("") is None and system.posix_tz_string("No/Such_Zone") is None
    assert system.scroff_seconds("2.5") == 150 and system.scroff_seconds("off") == 0
    assert system.scroff_seconds("99") == 600


def test_topics_and_envelopes() -> None:
    assert Topic.parse("SF/GGS/CB/API/UP/0A1B") == Topic("CB", "UP", "0A1B")
    assert Topic.parse("ggs/ha/x") is None
    assert envelope.prefix_from_filter("SF/GGS/PS/API/DOWN/0A1B") == "PS"
    req = envelope.build_request("setDevRestart", "0a:1b:2c", "u", "1")
    assert req == {"method": "setDevRestart", "pid": "0A1B2C", "msgId": "1", "uid": "u"}
    assert parse_message(b"[1]") is None and parse_message(b"\xff") is None
    cmd = Command.from_topic("ggs/ha/0A1B2C3D4E01/heater/auto_gear/set", b"3")
    assert cmd == Command("0a1b2c3d4e01", "heater", "auto_gear", "3")
    assert Command.from_topic("ggs/ha/0a1b/outlet_3_mode/set", "Cycle") == Command(
        "0a1b", "outlet_3_mode", None, "Cycle")
    assert cmd is not None and cmd.topic == "ggs/ha/0a1b2c3d4e01/heater/auto_gear/set"


def _msg(method: str, data: object = None, msg_id: str | None = None,
         code: object = 200) -> Message:
    return Message(method, "", "", msg_id, code, "", {}, data or {}, {})


def test_pending_table_matches_by_msgid_then_fifo() -> None:
    now = [0.0]
    table = PendingTable(lambda: now[0], expiry=10)
    a = table.add({"method": "getConfigField", "msgId": "1", "params": {"keyPath": ["target"]}})
    b = table.add({"method": "getConfigField", "msgId": "2", "params": {"keyPath": ["device", "fan"]}})
    table.add({"method": "getConfigFile", "msgId": "3"})
    assert table.match(_msg("getConfigField", {"fan": {}}, msg_id="2")) == b      # echoed id
    assert table.match(_msg("getConfigField", {"target": {}})) == a                # fifo by key
    assert table.match(_msg("getConfigFile", {"configFile": {}})) is not None
    assert len(table) == 0
    table.add({"method": "getDevSta", "msgId": "4"})
    now[0] = 11.0
    assert table.match(_msg("getDevSta")) is None                                # expired
    assert is_failure(500) and not is_failure(200) and not is_failure(None)
