"""apply_cloud_outlet_names: cloud fills unset names, user names win, cloud reverts its own."""
from __future__ import annotations

from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er

from custom_components.sf.const import DOMAIN
from custom_components.sf.ha.cloud_names import apply_cloud_outlet_names

MAC = "b8f8626508d1"


def _mk(hass: HomeAssistant) -> tuple[er.EntityRegistry, str, str]:
    reg = er.async_get(hass)
    e1 = reg.async_get_or_create("switch", DOMAIN, f"ggs_{MAC}_outlet_1")
    e2 = reg.async_get_or_create("switch", DOMAIN, f"ggs_{MAC}_outlet_2")
    return reg, e1.entity_id, e2.entity_id


async def test_sets_unset_names(hass: HomeAssistant) -> None:
    reg, o1, o2 = _mk(hass)
    assert apply_cloud_outlet_names(hass, None, {MAC: {"O1": "Fan"}}) == 1
    assert reg.async_get(o1).name == "Fan"
    assert reg.async_get(o2).name is None


async def test_user_name_wins(hass: HomeAssistant) -> None:
    reg, o1, _ = _mk(hass)
    reg.async_update_entity(o1, name="My Fan")
    assert apply_cloud_outlet_names(hass, None, {MAC: {"O1": "Cloud Fan"}}) == 0
    assert reg.async_get(o1).name == "My Fan"


async def test_cloud_updates_its_own(hass: HomeAssistant) -> None:
    reg, o1, _ = _mk(hass)
    reg.async_update_entity(o1, name="Old")
    apply_cloud_outlet_names(hass, None, {MAC: {"O1": "New"}}, previous={MAC: {"O1": "Old"}})
    assert reg.async_get(o1).name == "New"


async def test_reverts_removed_cloud_name_but_keeps_user_edit(hass: HomeAssistant) -> None:
    reg, o1, o2 = _mk(hass)
    reg.async_update_entity(o1, name="Old")          # cloud-set previously
    reg.async_update_entity(o2, name="Mine")         # user-set
    apply_cloud_outlet_names(hass, None, {}, previous={MAC: {"O1": "Old", "O2": "Old2"}})
    assert reg.async_get(o1).name is None            # reverted (matched previous cloud name)
    assert reg.async_get(o2).name == "Mine"          # user edit kept
