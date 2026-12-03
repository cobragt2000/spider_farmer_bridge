"""One instance's capture loop, resume, clear and export (original tests/test_timelapse.py)."""
from __future__ import annotations

import asyncio
import os
import re
from pathlib import Path

import pytest
from homeassistant.util import dt as dt_util

from custom_components.sf.const import (
    TL_ALIGN,
    TL_CAPTURE_WINDOW,
    TL_OVERLAY,
    TL_OVERLAY_BURN,
    TL_OVERLAY_PANEL,
)
from custom_components.sf.features.timelapse import controller as ctl
from custom_components.sf.features.timelapse import export, files

from ._support import frames_in, instance, jpeg

S = "20260101-000000"


async def test_capture_writes_frame(make_ctrl, camera, tmp_path):
    ctrl = make_ctrl(instance(tmp_path))
    assert (ctrl.camera, ctrl.root, ctrl.tl_id) == ("camera.grow", str(tmp_path), "grow")
    ctrl._session, ctrl._capturing = S, True
    await ctrl._tick()
    assert len(frames_in(tmp_path / S)) == 1
    assert camera.calls == ["camera.grow"]
    status = ctrl.status()
    assert status["frame_count"] == 1 and status["last_error"] is None
    assert status["camera"] == "camera.grow"
    assert re.match(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d", status["last_capture"])
    assert "+" not in status["last_capture"]            # naive local time


async def test_frame_names_use_the_ha_time_zone(make_ctrl, tmp_path, hass):
    await hass.config.async_set_time_zone("Pacific/Kiritimati")       # UTC+14
    ctrl = make_ctrl(instance(tmp_path))
    ctrl._session, ctrl._capturing = S, True
    await ctrl._tick()
    stamp = frames_in(tmp_path / S)[0][:-4]
    assert stamp[:8] == dt_util.now().strftime("%Y%m%d")


async def test_capture_records_error(make_ctrl, camera, tmp_path):
    camera.error = RuntimeError("camera offline")
    ctrl = make_ctrl(instance(tmp_path))
    ctrl._session, ctrl._capturing = S, True
    await ctrl._tick()
    assert ctrl._frame_count == 0
    assert "camera offline" in (ctrl.status()["last_error"] or "")


async def test_empty_image_is_an_error(make_ctrl, camera, tmp_path):
    camera.content = b""
    ctrl = make_ctrl(instance(tmp_path))
    ctrl._session, ctrl._capturing = S, True
    await ctrl._tick()
    assert ctrl.status()["last_error"] == "empty image"


async def test_overlay_sidecar_from_climate_reader(make_ctrl, camera, tmp_path):
    readings = {"temperature": ("77.54", "°F"), "humidity": ("55.2", "%"),
                "ppfd": ("586", "µmol/m²/s")}
    asked = []

    def climate(slot, fld):
        asked.append((slot, fld))
        return readings.get(fld)

    ctrl = make_ctrl(instance(tmp_path, **{TL_OVERLAY: True, TL_OVERLAY_PANEL: "dp1"}),
                     climate=climate)
    ctrl._session, ctrl._capturing = dt_util.now().strftime(files.SESSION_FMT), True
    await ctrl._tick()
    assert {s for s, _ in asked} == {"dp1"}
    env = files.read_env(str(tmp_path), ctrl._session)
    assert list(env.values()) == [{"temp": "77.54°F", "humidity": "55.2%", "ppfd": "586µmol",
                                   "day": "1"}]


async def test_overlay_burn_changes_pixels(make_ctrl, camera, tmp_path):
    camera.content = jpeg()
    ctrl = make_ctrl(instance(tmp_path, **{TL_OVERLAY: True, TL_OVERLAY_BURN: True}))
    ctrl._session, ctrl._capturing = S, True
    await ctrl._tick()
    data = (tmp_path / S / frames_in(tmp_path / S)[0]).read_bytes()
    assert data != camera.content                       # the timestamp is burned in
    env = files.read_env(str(tmp_path), S)                # no panel: only the grow day
    assert [set(v) for v in env.values()] == [{"day"}]


async def test_capture_window_gates_on_day_night(make_ctrl, tmp_path):
    """A day-only lapse captures while the panel reads daytime and skips at night."""
    state = {"day": True}

    def day(slot):
        assert slot == "dp1"
        return state["day"]

    ctrl = make_ctrl(instance(tmp_path, **{TL_CAPTURE_WINDOW: "day", TL_OVERLAY_PANEL: "dp1"}),
                     day=day)
    ctrl._session, ctrl._capturing = S, True
    await ctrl._tick()                                  # daytime -> captures
    assert len(frames_in(tmp_path / S)) == 1
    assert ctrl.status()["capture_window"] == "day" and ctrl.status()["window_open"] is True
    state["day"] = False
    await ctrl._tick()                                  # night -> skipped, no frame, no error
    assert len(frames_in(tmp_path / S)) == 1
    s = ctrl.status()
    assert s["last_error"] is None and s["window_open"] is False and s["frame_count"] == 1


async def test_capture_window_night_only(make_ctrl, tmp_path):
    def day(_slot):
        return False                                    # lights off -> night

    ctrl = make_ctrl(instance(tmp_path, **{TL_CAPTURE_WINDOW: "night", TL_OVERLAY_PANEL: "dp1"}),
                     day=day)
    ctrl._session, ctrl._capturing = S, True
    await ctrl._tick()
    assert len(frames_in(tmp_path / S)) == 1 and ctrl.status()["window_open"] is True


async def test_capture_window_fails_open_when_day_unknown(make_ctrl, tmp_path):
    """No panel (and an unknown day/night state) must never silently stop a lapse."""
    ctrl = make_ctrl(instance(tmp_path, **{TL_CAPTURE_WINDOW: "night"}),
                     day=lambda _slot: None)
    ctrl._session, ctrl._capturing = S, True
    await ctrl._tick()
    assert len(frames_in(tmp_path / S)) == 1 and ctrl.status()["window_open"] is True


async def test_capture_window_all_ignores_day_reader(make_ctrl, tmp_path):
    calls = []
    ctrl = make_ctrl(instance(tmp_path, **{TL_OVERLAY_PANEL: "dp1"}),
                     day=lambda slot: calls.append(slot) or False)
    ctrl._session, ctrl._capturing = S, True
    await ctrl._tick()
    assert len(frames_in(tmp_path / S)) == 1            # default "all" always captures
    assert calls == [] and ctrl.status()["window_open"] is None


async def test_same_camera_captures_are_serialized():
    locks = ctl.CameraLocks()
    live = peak = 0

    async def crit(cam):
        nonlocal live, peak
        async with locks.get(cam):
            live += 1
            peak = max(peak, live)
            await asyncio.sleep(0.01)
            live -= 1

    await asyncio.gather(*[crit("camera.bench") for _ in range(5)])
    assert peak == 1
    live = peak = 0
    await asyncio.gather(crit("camera.a"), crit("camera.b"))
    assert peak == 2


# ── resume, stop, intent ────────────────────────────────────────────────────


async def test_resume_continues_same_session(make_ctrl, hass, tmp_path):
    for n in ("20260101-000000.jpg", "20260101-000005.jpg"):
        (tmp_path / S).mkdir(exist_ok=True)
        (tmp_path / S / n).write_bytes(b"x")
    inst = instance(tmp_path, enabled=False)
    await make_ctrl(inst)._store.async_save({"capturing": True, "session": S})
    ctrl2 = make_ctrl(inst)
    await ctrl2.async_restore()
    await hass.async_block_till_done()
    s = ctrl2.status()
    assert s["capturing"] is True and s["session"] == S and s["frame_count"] == 2
    await ctrl2.async_stop()
    ctrl3 = make_ctrl(inst)
    await ctrl3.async_restore()
    assert ctrl3.status()["capturing"] is False


async def test_shutdown_keeps_resume_intent(make_ctrl, hass, tmp_path):
    inst = instance(tmp_path, enabled=False)
    ctrl = make_ctrl(inst)
    await ctrl.async_start()
    sess = ctrl.status()["session"]
    await ctrl.async_shutdown()
    ctrl2 = make_ctrl(inst)
    await ctrl2.async_restore()
    assert ctrl2.status()["capturing"] is True and ctrl2.status()["session"] == sess
    await ctrl2.async_stop()


async def test_first_boot_follows_enabled(make_ctrl, tmp_path):
    ctrl = make_ctrl(instance(tmp_path, enabled=True))
    await ctrl.async_restore()
    assert ctrl.capturing
    await ctrl.async_stop()
    off = make_ctrl(instance(tmp_path, tl_id="off", enabled=True, camera=""), tl_id="off")
    await off.async_restore()
    assert not off.capturing


async def test_resume_ignores_foreign_folders(make_ctrl, tmp_path):
    """Fix M6: after a clear, a resume must not pick a foreign folder that sorts last."""
    (tmp_path / "zz_photos").mkdir()
    (tmp_path / "zz_photos" / "beach.jpg").write_bytes(b"x")
    ctrl = make_ctrl(instance(tmp_path))
    await ctrl.async_start(resume=True)
    assert files.is_session(ctrl.session)
    await ctrl.async_stop()


async def test_async_start_rejects_unsafe_session(make_ctrl, tmp_path):
    ctrl = make_ctrl(instance(tmp_path))
    await ctrl.async_start(session="/config/www/evil")
    assert re.match(r"^\d{8}-\d{6}$", ctrl.status()["session"] or "")
    await ctrl.async_stop()


async def test_start_without_camera_reports_it(make_ctrl, tmp_path):
    ctrl = make_ctrl(instance(tmp_path, camera=""))
    assert await ctrl.async_start() is False
    assert ctrl.status()["last_error"] == "no_camera"


async def test_align_false_captures_immediately(make_ctrl, hass, tmp_path):
    ctrl = make_ctrl(instance(tmp_path, **{TL_ALIGN: False}))
    await ctrl.async_start()
    await hass.async_block_till_done()
    assert ctrl.status()["frame_count"] >= 1
    await ctrl.async_stop()


async def test_align_true_no_immediate_frame(make_ctrl, hass, tmp_path):
    ctrl = make_ctrl(instance(tmp_path))
    await ctrl.async_start()
    await hass.async_block_till_done()
    assert ctrl.status()["frame_count"] == 0
    assert ctrl.status()["next_capture"]
    await ctrl.async_stop()
    assert ctrl.status()["next_capture"] is None


async def test_failed_capture_retries_soon_and_recovers(make_ctrl, camera, hass, tmp_path, freezer):
    # A fixed instant far from the daily boundary: with the wall clock the "next capture > 2 min away"
    # check failed in the two minutes before the aligned daily slot (08:58-09:00 Berlin).
    freezer.move_to("2026-11-20T11:00:00+00:00")
    camera.error = RuntimeError("Unable to get image")
    ctrl = make_ctrl(instance(tmp_path, interval=86400))
    ctrl._session, ctrl._capturing = "s", True
    await ctrl._fire(dt_util.now())
    assert ctrl.status()["last_error"] and ctrl._fail_count == 1
    assert ctrl._unsub is not None
    assert (ctrl._next_when - dt_util.now()).total_seconds() < 120
    ctrl._cancel_timer()
    camera.error = None
    await ctrl._fire(dt_util.now())
    s = ctrl.status()
    assert s["frame_count"] == 1 and s["last_error"] is None and ctrl._fail_count == 0
    assert ctrl._unsub is not None
    assert (ctrl._next_when - dt_util.now()).total_seconds() > 120
    await ctrl.async_stop()


async def test_tick_crash_still_rearms(make_ctrl, hass, tmp_path, monkeypatch):
    ctrl = make_ctrl(instance(tmp_path))
    ctrl._session, ctrl._capturing = S, True

    async def boom(_now=None):
        raise RuntimeError("bug")

    monkeypatch.setattr(ctrl, "_tick", boom)
    await ctrl._fire(dt_util.now())
    assert ctrl.status()["last_error"] == "tick crashed" and ctrl._unsub is not None
    await ctrl.async_stop()


# ── interval override and configure (fixes) ─────────────────────────────────


async def test_interval_override_is_persisted_and_reported(make_ctrl, hass, tmp_path):
    """Fix: the original code forgot ``timelapse_start(interval)`` on restart and showed the option."""
    inst = instance(tmp_path, interval=300)
    ctrl = make_ctrl(inst)
    await ctrl.async_start(interval=60)
    assert ctrl.status()["interval_s"] == 60
    saved = await ctrl._store.async_load()
    assert saved == {"capturing": True, "session": ctrl.session, "interval": 60}
    await ctrl.async_shutdown()
    again = make_ctrl(inst)
    await again.async_restore()
    assert again.status()["interval_s"] == 60
    await again.async_apply_config()                    # e.g. an overlay change: keeps it
    assert again.status()["interval_s"] == 60
    await again.async_apply_config(interval_changed=True)
    assert again.status()["interval_s"] == 300
    await again.async_start()                           # explicit start without interval
    assert (await again._store.async_load()) == {"capturing": True, "session": again.session}
    await again.async_stop()


async def test_set_interval_only_while_capturing(make_ctrl, tmp_path):
    ctrl = make_ctrl(instance(tmp_path))
    await ctrl.async_set_interval(60)
    assert not ctrl.capturing and ctrl.status()["interval_s"] == 5
    await ctrl.async_start()
    await ctrl.async_set_interval(60)
    assert ctrl.capturing and ctrl.status()["interval_s"] == 60
    await ctrl.async_stop()


async def test_override_is_clamped(make_ctrl, tmp_path):
    ctrl = make_ctrl(instance(tmp_path))
    await ctrl.async_start(interval=-5)
    assert ctrl.effective_interval() == 5
    await ctrl.async_stop()


async def test_apply_config_does_not_restart_a_stopped_capture(make_ctrl, tmp_path):
    """Fix: the original code restarted whenever the stored ``enabled`` flag was on."""
    ctrl = make_ctrl(instance(tmp_path, enabled=True))
    await ctrl.async_start()
    await ctrl.async_stop()
    await ctrl.async_apply_config()
    assert not ctrl.capturing
    await ctrl.async_apply_config(explicit_enable=True)
    assert ctrl.capturing
    await ctrl.async_apply_config()                     # running: restart, keep session
    assert ctrl.capturing
    await ctrl.async_stop()


async def test_apply_config_stops_when_disabled(make_ctrl, tmp_path):
    inst = instance(tmp_path, enabled=True)
    ctrl = make_ctrl(inst)
    await ctrl.async_apply_config()                     # never stopped: starts
    assert ctrl.capturing
    inst["enabled"] = False
    await ctrl.async_apply_config()
    assert not ctrl.capturing


async def test_restored_stop_intent_is_respected_by_configure(make_ctrl, tmp_path):
    inst = instance(tmp_path, enabled=True)
    await make_ctrl(inst)._store.async_save({"capturing": False, "session": S})
    ctrl = make_ctrl(inst)
    await ctrl.async_restore()
    await ctrl.async_apply_config()
    assert not ctrl.capturing


# ── clear ───────────────────────────────────────────────────────────────────


async def test_clear_deletes_all_images(make_ctrl, tmp_path):
    for sess in (S, "20260102-000000"):
        (tmp_path / sess).mkdir()
        (tmp_path / sess / "20260101-000000.jpg").write_bytes(b"x")
        (tmp_path / sess / "20260101-000005.jpg").write_bytes(b"x")
    (tmp_path / S / "timelapse_export.mp4").write_bytes(b"\x00mp4")
    ctrl = make_ctrl(instance(tmp_path, enabled=False))
    ctrl._session, ctrl._frame_count = "20260102-000000", 2
    assert await ctrl.async_clear() == 4
    assert tmp_path.is_dir() and files.list_sessions(str(tmp_path)) == []
    s = ctrl.status()
    assert s["frame_count"] == 0 and s["session"] is None and s["capturing"] is False


async def test_clear_while_capturing_starts_fresh_session(make_ctrl, hass, tmp_path):
    ctrl = make_ctrl(instance(tmp_path))
    await ctrl.async_start(session=S, interval=60)
    await ctrl.async_clear()
    s = ctrl.status()
    assert s["capturing"] is True and s["session"] not in (None, S)
    assert s["interval_s"] == 60                        # the override survives the clear
    await ctrl.async_stop()


# ── retention cadence ───────────────────────────────────────────────────────


async def test_retention_sweeps_hourly_not_per_frame(make_ctrl, tmp_path, monkeypatch):
    sweeps = []
    monkeypatch.setattr(files, "sweep_retention", lambda *a: sweeps.append(a) or 0)
    inst = instance(tmp_path)
    ctrl = make_ctrl(inst)
    ctrl._session, ctrl._capturing = S, True
    for _ in range(3):
        await ctrl._tick()
    assert len(sweeps) == 1 and sweeps[0][:2] == (str(tmp_path), 7)
    inst["retention"] = 2                               # a changed retention applies at once
    await ctrl._tick()
    assert len(sweeps) == 2 and sweeps[1][1] == 2
    monkeypatch.setattr(ctl.time, "monotonic", lambda: 10.0**9)
    await ctrl._tick()
    assert len(sweeps) == 3


# ── export ──────────────────────────────────────────────────────────────────


class _Proc:
    def __init__(self, out, returncode=0, stderr=b"", hang=False):
        self._out, self.returncode, self._stderr, self._hang = out, returncode, stderr, hang
        self.killed = False

    async def communicate(self):
        if self._hang:
            await asyncio.sleep(3600)
        if self.returncode == 0:
            await asyncio.to_thread(Path(self._out).write_bytes, b"\x00\x00mp4")
        return b"", self._stderr

    def kill(self):
        self.killed = True

    async def wait(self):
        return -9


def _session_with_frames(tmp_path):
    (tmp_path / S).mkdir()
    for n in ("20260101-000000.jpg", "20260101-000005.jpg"):
        (tmp_path / S / n).write_bytes(b"x")


async def test_export_runs_ffmpeg(make_ctrl, hass, tmp_path, monkeypatch):
    _session_with_frames(tmp_path)
    seen = []

    async def fake_exec(*args, **kw):
        seen.append(args)
        return _Proc(args[-1])

    monkeypatch.setattr(asyncio, "create_subprocess_exec", fake_exec)
    ctrl = make_ctrl(instance(tmp_path, enabled=False))
    assert await ctrl.async_export(session=S, fps=12) is True
    await hass.async_block_till_done()
    s = ctrl.status()
    assert s["export_running"] is False and s["last_export_error"] is None
    assert s["last_export"] == {"session": S, "name": f"timelapse_{S}.mp4"}
    assert (tmp_path / S / f"timelapse_{S}.mp4").is_file()
    args = seen[0]
    assert args[1:4] == ("-y", "-framerate", "12") and args[-1].endswith(f"timelapse_{S}.mp4")


async def test_export_error_surfaced(make_ctrl, hass, tmp_path, monkeypatch):
    _session_with_frames(tmp_path)

    async def fake_exec(*args, **kw):
        return _Proc(args[-1], returncode=1, stderr=b"ffmpeg boom")

    monkeypatch.setattr(asyncio, "create_subprocess_exec", fake_exec)
    ctrl = make_ctrl(instance(tmp_path, enabled=False))
    await ctrl.async_export(session=S)
    await hass.async_block_till_done()
    s = ctrl.status()
    assert s["export_running"] is False and s["last_export"] is None
    assert "ffmpeg exited 1" in (s["last_export_error"] or "")


async def test_export_needs_one_of_our_sessions(make_ctrl, tmp_path):
    (tmp_path / "sess1").mkdir()
    (tmp_path / "sess1" / "a.jpg").write_bytes(b"x")
    ctrl = make_ctrl(instance(tmp_path))
    assert await ctrl.async_export() is False                  # foreign folder is not listed
    assert await ctrl.async_export(session="sess1") is False
    assert ctrl.status()["last_export_error"] == "no_session"


async def test_export_timeout_kills_ffmpeg(make_ctrl, hass, tmp_path, monkeypatch):
    """Fix: the original code waited on ffmpeg forever."""
    _session_with_frames(tmp_path)
    procs = []

    async def fake_exec(*args, **kw):
        procs.append(_Proc(args[-1], hang=True))
        (tmp_path / S / os.path.basename(args[-1])).write_bytes(b"partial")
        return procs[-1]

    monkeypatch.setattr(asyncio, "create_subprocess_exec", fake_exec)
    monkeypatch.setattr(export, "export_timeout", lambda frames: 0.05)
    ctrl = make_ctrl(instance(tmp_path, enabled=False))
    await ctrl.async_export(session=S)
    await hass.async_block_till_done()
    assert procs[0].killed
    assert "timed out" in ctrl.status()["last_export_error"]
    assert not (tmp_path / S / f"timelapse_{S}.mp4").exists()   # partial output removed


async def test_shutdown_cancels_a_running_export(make_ctrl, hass, tmp_path, monkeypatch):
    _session_with_frames(tmp_path)
    procs = []

    async def fake_exec(*args, **kw):
        procs.append(_Proc(args[-1], hang=True))
        return procs[-1]

    monkeypatch.setattr(asyncio, "create_subprocess_exec", fake_exec)
    ctrl = make_ctrl(instance(tmp_path, enabled=False))
    await ctrl.async_export(session=S)
    for _ in range(200):                                # until ffmpeg "runs"
        if procs:
            break
        await asyncio.sleep(0.01)
    assert ctrl.status()["export_running"] is True
    await ctrl.async_shutdown()
    assert procs[0].killed and ctrl.status()["export_running"] is False


def test_export_timeout_scales_with_frames():
    assert export.export_timeout(0) == 600
    assert export.export_timeout(1000) == 1100
    assert export.export_timeout(10**7) == 6 * 3600


@pytest.mark.parametrize("fps", [0, 1, 30, 99])
def test_ffmpeg_args_are_exact(fps):
    args = export.ffmpeg_args("/media/x/20260101-000000", fps, "/media/x/out.mp4")
    assert args[1:] == ["-y", "-framerate", str(max(1, min(60, fps))), "-pattern_type", "glob",
                        "-i", "/media/x/20260101-000000/*.jpg", "-c:v", "libx264",
                        "-pix_fmt", "yuv420p", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
                        "-movflags", "+faststart", "/media/x/out.mp4"]
