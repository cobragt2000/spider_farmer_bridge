"""4.4.6: outlet gain overrides, whole-percent commands, the heat model's window and refits, sf.ai_learn refitting at once, and no impossible blower effect."""

import json

import pytest

from custom_components.sf.features.ai import learn as L
from custom_components.sf.features.ai import passes as P
from custom_components.sf.features.ai.control import DeviceSpec, native_output
from custom_components.sf.features.ai.feature import AdaptiveClimate
from custom_components.sf.features.ai.store import AiStore
from custom_components.sf.features.ai.vpd_settings import gain_overrides

from . import thermal_sim as TS
from .fakes import FakeView, dp1


class _Hass:
    async def async_add_executor_job(self, fn, *args):
        return fn(*args)


@pytest.mark.parametrize("key", ["ac10:outlet_3", "ac5:heater", "blower", "ext_1"])
def test_gain_override_keeps_the_whole_device_key(key):
    raw = json.dumps({f"{key}:humidity": {"value": 0.05, "locked": True}})
    got = gain_overrides({"dev_ai_vpd_gains": raw})
    assert list(got) == [(key, "humidity")]
    assert got[(key, "humidity")].value == 0.05 and got[(key, "humidity")].locked


def test_gain_override_without_a_metric_is_ignored():
    assert gain_overrides({"ai_vpd_gains": {"blower": {"value": 1.0}}}) == {}


@pytest.mark.parametrize(("pct", "text"), [(37.7651, "38%"), (100.0, "100%"), (0.2, "1%"), (0.0, "off")])
def test_speed_commands_read_in_whole_percent(pct, text):
    assert native_output(DeviceSpec(key="blower", metric="humidity", direction=1), pct) == text


# ── heat model window and cadence ──────────────────────────────────────────


@pytest.fixture
def rig(monkeypatch):
    calls: list[tuple[float, bool]] = []        # (days, refresh of the last full fit)

    def fake(temp, outs, classified, *, t0, t1, keep, **kw):
        calls.append((round((t1 - t0) / 86400.0, 3), "carry" in keep))
        keep["carry"] = "x"
        return {"status": status[0], "confidence": 40.0, "unit": "°C", "n": len(calls)}

    status = ["ok"]
    monkeypatch.setattr(P, "thermal_result", fake)
    opts: dict[str, str] = {}
    published: list[dict] = []
    store = AiStore(":memory:")
    learner = P.Learner(_Hass(), FakeView({"dp1": dp1()}, card_options={"dp1": opts}), store, [],
                        lambda mac, body: published.append(json.loads(body)))
    yield learner, opts, calls, status, published
    store.close()


@pytest.mark.parametrize(("level", "days"), [("now", 1.0), ("fast", 3.0), ("medium", 7.0), ("slow", 10.0)])
async def test_heat_model_follows_the_learning_speed(rig, level, days):
    learner, opts, calls, _status, _pub = rig
    opts["ai_learn_level"] = level
    await learner.capture()
    await learner.learn_panel("dp1", "m")
    assert calls == [(days, False)]


@pytest.mark.parametrize(("level", "hours"), [("slow", 6.0), ("now", 0.6)])
async def test_heat_model_is_refreshed_and_only_now_and_then_fitted_from_scratch(rig, level, hours):
    learner, opts, calls, _status, _pub = rig
    opts["ai_learn_level"] = level
    await learner.capture()
    for _ in range(3):
        await learner.learn_panel("dp1", "m")
    assert [c[1] for c in calls] == [False, True, True]
    key, started, keep = learner._thermal_full["dp1"]
    learner._thermal_full["dp1"] = (key, started - hours * 3600.0, keep)
    await learner.learn_panel("dp1", "m")
    assert calls[-1][1] is False


async def test_a_pending_heat_model_is_not_built_upon(rig):
    learner, _opts, calls, status, _pub = rig
    status[0] = "pending"
    await learner.capture()
    await learner.learn_panel("dp1", "m")
    await learner.learn_panel("dp1", "m")
    assert [c[1] for c in calls] == [False, False]


async def test_other_inputs_speed_or_a_wipe_start_the_heat_model_afresh(rig):
    learner, opts, calls, _status, _pub = rig
    await learner.capture()
    await learner.learn_panel("dp1", "m")
    opts["ai_ambient_temp"] = "sensor.cellar"
    await learner.learn_panel("dp1", "m")
    opts["ai_learn_level"] = "fast"
    await learner.learn_panel("dp1", "m")
    learner.forget_capture_state()
    await learner.learn_panel("dp1", "m")
    assert [c[1] for c in calls] == [False] * 4


async def test_the_first_pass_shows_live_values_before_the_heat_model(rig):
    learner, opts, calls, _status, published = rig
    opts["ai_vpd_mode"] = "temp_priority"
    await learner.capture()
    seen = []
    run = learner._run_thermal

    async def spy(*a):
        seen.append(len(published))
        return await run(*a)

    learner._run_thermal = spy
    await learner.learn_panel("dp1", "m")
    assert seen == [1] and len(published) == 2
    assert published[0]["thermal"] == {"status": "pending"} and published[0]["control"]["enabled"]
    assert published[1]["thermal"]["status"] == "ok"
    opts["ai_vpd_target"] = "1.4"
    await learner.learn_panel("dp1", "m")
    assert seen == [1, 2] and len(published) == 3        # later passes publish once


# ── when a pass runs ───────────────────────────────────────────────────────


async def test_ai_learn_action_refits_although_the_hour_is_not_over(rig):
    learner, _opts, calls, _status, _pub = rig
    await learner.capture()
    await learner.learn_all()
    await learner.learn_all()                       # the timer: not due
    assert len(calls) == 1
    feature = AdaptiveClimate.__new__(AdaptiveClimate)
    feature.learner = learner
    spawned = []
    feature._spawn = lambda coro, name: spawned.append(coro)
    await feature.async_learn(None)
    await spawned[0]
    assert len(calls) == 2


async def test_a_changed_learn_level_is_applied_on_the_next_tick(rig):
    learner, opts, _calls, _status, _pub = rig
    opts["ai_learn_level"] = "now"
    await learner.capture()
    await learner.learn_all()
    before = learner._refit_mono["dp1"]
    opts["ai_learn_level"] = "slow"
    await learner.learn_all()
    after = learner._refit_mono["dp1"]
    assert after != before
    await learner.learn_all()
    assert learner._refit_mono["dp1"] == after      # and then hourly


# ── blower ─────────────────────────────────────────────────────────────────


def _with_blower(sign: float):
    """A simulated tent whose blower exchanges air with the intake (sign +1), or does the
    physically impossible opposite (-1)."""
    sim = TS.simulate(4, 6)
    s = sim["series"]
    amb = dict(s["ambient"])
    ts = [t for t, _ in s["temp"]]
    on = [(t, 100.0 if int((t - TS.T0) // 5400) % 2 else 0.0) for t in ts]
    level = 0.0
    last_amb = s["ambient"][0][1]
    temp = []
    for i, (t, v) in enumerate(s["temp"]):
        last_amb = amb.get(t, last_amb)
        dt = (t - ts[i - 1]) / 1800.0 if i else 0.0
        goal = sign * 0.4 * (last_amb - v) * on[i][1] / 100.0
        level += (goal - level) * min(1.0, dt)
        temp.append((t, v + level))
    cl = TS.classified()
    cl["devices"]["blower"] = {"effort": "speed", "speed": object()}
    r = L.thermal_result(temp, {**TS.outputs(sim), "blower": on}, cl, ambient_c=s["ambient"],
                         ambient_id="x", t0=sim["t0"], t1=sim["t1"], unit="°C", jackknife=False)
    assert r["status"] == "ok"
    return r, last_amb - temp[-1][1]


def test_a_real_blower_effect_points_towards_the_intake_air():
    r, gap = _with_blower(1.0)
    rise = r["inputs"]["blower"]["rise"]
    assert rise is not None and rise * gap > 0


def test_an_impossible_blower_effect_is_not_reported():
    r, _gap = _with_blower(-1.0)
    b = r["inputs"]["blower"]
    assert b["rise"] is None and b["rise_se"] is None and b["status"] == "uncertain"
    assert r["forecast"]["60"] is not None          # the model itself still forecasts
