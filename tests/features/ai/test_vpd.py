"""VPD math and the temp-priority setpoint resolver (pure; no HA, no actuation).

Pins the saturation curve to textbook values, checks the inverse round-trips, and
verifies the resolver clamps the humidity setpoint and reports the reachable VPD.
"""

import math

import pytest

from custom_components.sf.features.ai import vpd


def test_svp_known_points():
    # Textbook saturation vapour pressure (kPa).
    assert vpd.svp_kpa(0.0) == pytest.approx(0.6108, abs=1e-4)
    assert vpd.svp_kpa(20.0) == pytest.approx(2.338, abs=2e-3)
    assert vpd.svp_kpa(26.0) == pytest.approx(3.362, abs=2e-3)


def test_svp_rises_with_temperature():
    temps = [5.0, 10.0, 20.0, 30.0, 40.0]
    vals = [vpd.svp_kpa(t) for t in temps]
    assert vals == sorted(vals)
    assert all(vals[i] < vals[i + 1] for i in range(len(vals) - 1))


def test_vpd_zero_at_air_saturation():
    # Leaf == air (offset 0) at RH 100 -> VPD 0 at any temperature.
    for t in (15.0, 22.0, 30.0):
        assert vpd.vpd_kpa(t, 100.0, 0.0) == pytest.approx(0.0, abs=1e-9)


def test_vpd_rises_as_humidity_falls():
    assert vpd.vpd_kpa(26.0, 40.0) > vpd.vpd_kpa(26.0, 80.0)


def test_vpd_rises_with_temperature_at_fixed_rh():
    assert vpd.vpd_kpa(28.0, 60.0) > vpd.vpd_kpa(24.0, 60.0)


def test_leaf_offset_lowers_vpd():
    # A cooler leaf (offset > 0) means a lower leaf VPD than the plain air VPD.
    assert vpd.vpd_kpa(26.0, 60.0, 2.0) < vpd.vpd_kpa(26.0, 60.0, 0.0)


def test_rh_out_of_range_clamped_inside_vpd():
    # vpd_kpa clamps RH into [0, 100]; 150 behaves as 100, -10 as 0.
    assert vpd.vpd_kpa(25.0, 150.0) == pytest.approx(vpd.vpd_kpa(25.0, 100.0))
    assert vpd.vpd_kpa(25.0, -10.0) == pytest.approx(vpd.vpd_kpa(25.0, 0.0))


@pytest.mark.parametrize("air", [20.0, 26.0, 30.0])
@pytest.mark.parametrize("target", [0.8, 1.3, 1.6])
@pytest.mark.parametrize("offset", [0.0, 2.0])
def test_rh_for_vpd_roundtrips(air, target, offset):
    rh = vpd.rh_for_vpd(air, target, offset)
    assert vpd.vpd_kpa(air, rh, offset) == pytest.approx(target, abs=1e-9)


def test_worked_examples_match_the_spec():
    # The numbers quoted in AI_CLIMATE_DESIGN.md.
    assert vpd.rh_for_vpd(26.0, 1.3, 0.0) == pytest.approx(61.3, abs=0.3)
    assert vpd.rh_for_vpd(26.0, 1.3, 2.0) == pytest.approx(50.1, abs=0.3)


def test_resolve_temp_priority_unclamped():
    sp = vpd.resolve_temp_priority(26.0, 1.3)
    assert not sp.clamped
    assert sp.air_temp_c == 26.0
    assert sp.rh_pct == pytest.approx(61.3, abs=0.3)
    assert sp.achievable_vpd_kpa == pytest.approx(1.3, abs=1e-9)
    assert sp.target_vpd_kpa == 1.3


def test_resolve_clamps_up_when_too_dry():
    # A high VPD target needs very low RH; an RH floor clamps it, so the reachable
    # VPD is LOWER than asked (more humid than the target wants).
    sp = vpd.resolve_temp_priority(26.0, 2.5, rh_min=40.0, rh_max=85.0)
    assert sp.clamped
    assert sp.rh_pct == 40.0
    assert sp.achievable_vpd_kpa < 2.5
    assert sp.achievable_vpd_kpa == pytest.approx(vpd.vpd_kpa(26.0, 40.0), abs=1e-9)


def test_resolve_clamps_down_when_too_humid():
    # A very low VPD target needs very high RH; an RH ceiling clamps it, so the
    # reachable VPD is HIGHER than asked.
    sp = vpd.resolve_temp_priority(26.0, 0.3, rh_min=40.0, rh_max=85.0)
    assert sp.clamped
    assert sp.rh_pct == 85.0
    assert sp.achievable_vpd_kpa > 0.3


def test_resolve_respects_bounds_in_range():
    sp = vpd.resolve_temp_priority(26.0, 1.3, rh_min=40.0, rh_max=85.0)
    assert not sp.clamped
    assert 40.0 <= sp.rh_pct <= 85.0


def test_fahrenheit_celsius_roundtrip():
    for f in (32.0, 68.0, 77.0, 100.4):
        assert vpd.f_from_c(vpd.c_from_f(f)) == pytest.approx(f, abs=1e-9)
    assert vpd.c_from_f(32.0) == pytest.approx(0.0, abs=1e-9)
    assert vpd.c_from_f(77.0) == pytest.approx(25.0, abs=1e-9)


def test_vpd_in_fahrenheit_pipeline():
    # 78.8 F == 26 C; converting at the edge must match the Celsius value.
    assert vpd.c_from_f(78.8) == pytest.approx(26.0, abs=1e-6)
    assert vpd.vpd_kpa(vpd.c_from_f(78.8), 61.3) == pytest.approx(
        vpd.vpd_kpa(26.0, 61.3), abs=1e-6
    )


def test_svp_matches_manual_tetens():
    # Guard the formula itself against accidental edits.
    for t in (12.3, 21.0, 29.7):
        expected = 0.6108 * math.exp(17.27 * t / (t + 237.3))
        assert vpd.svp_kpa(t) == pytest.approx(expected, abs=1e-12)
