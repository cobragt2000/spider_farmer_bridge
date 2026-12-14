"""Contract: every command an entity of the original code can send yields a payload or a documented refusal.

The catalog is generated from original entity_defs.py (tests/core/command_catalog.py), so a new or
renamed entity command field shows up here automatically. The original code silently returned None for
the Heater/Humidifier Gear selects; with this test that class of bug fails.
"""
from __future__ import annotations

import pytest

from custom_components.sf.core import commands as cm
from custom_components.sf.core.api import RefusalReason

from . import fixtures as fx
from .command_catalog import BUNDLES, EntityCommand, entity_commands

# The only commands allowed to produce no payload with a fully read device, and why.
DOCUMENTED_REFUSALS: dict[tuple[str, str], RefusalReason] = {
    # "Linked" follows the RJ12 cable; it is shown, not set (invariant 10).
    ("se_mode", "Linked"): RefusalReason.NOT_SETTABLE,
}
# Outlet sub-entities the original code kept in HA only ("stored in HA only (not yet modeled)").
HA_ONLY_OUTLET_SUFFIXES = ("_drip_soil", "_drip_avg")

COMMANDS = entity_commands() + BUNDLES


def _ids(c: EntityCommand) -> str:
    return f"{c.field}/{c.subfield}={c.value}"


def test_catalog_covers_every_command_field() -> None:
    fields = {c.field for c in COMMANDS}
    for expected in ("heater", "humidifier", "dehumidifier", "fan", "blower", "light", "light2",
                     "light_1", "light_2", "se_light", "se_mode", "indicator_light", "outlet_mode",
                     "display_off", "plan_enabled", "env_temp_day", "cal_air_temp",
                     "soil_AA01_substrate", "outlet_1", "outlet_1_mode", "outlet_3_cycle_run"):
        assert expected in fields, expected
    assert ("heater", "auto_gear") in {(c.field, c.subfield) for c in COMMANDS}


@pytest.mark.parametrize("plan_active", [False, True])
@pytest.mark.parametrize("cmd", COMMANDS, ids=_ids)
def test_every_entity_command_produces_a_payload(cmd: EntityCommand, plan_active: bool) -> None:
    res = cm.build_command(cmd.field, cmd.subfield, cmd.value,
                           fx.context(plan_active=plan_active))
    if isinstance(res, cm.Write):
        assert res.method and res.params
        return
    if isinstance(res, cm.Unchanged):               # a plan edit the running stage already holds
        assert plan_active, res
        return
    assert isinstance(res, cm.Refuse), res          # never Needs: everything is loaded
    if cmd.field.endswith(HA_ONLY_OUTLET_SUFFIXES):
        assert res.reason is RefusalReason.UNSUPPORTED
        return
    assert DOCUMENTED_REFUSALS.get((cmd.field, cmd.value)) is res.reason, res
