"""Fixtures of the time-lapse tests."""
from __future__ import annotations

from collections.abc import Callable
from typing import Any

import pytest

from custom_components.sf.features.timelapse.controller import CameraLocks, TimelapseController
from custom_components.sf.features.timelapse.feature import Timelapse

from ._support import FakeCamera, Options


@pytest.fixture
def camera() -> FakeCamera:
    return FakeCamera()


@pytest.fixture
def make_ctrl(hass: Any, camera: FakeCamera) -> Callable[..., TimelapseController]:
    """A controller over a fixed instance dict (``make_ctrl(inst, tl_id=..., climate=...)``)."""
    locks = CameraLocks()

    def _make(inst: dict[str, Any], tl_id: str = "grow", **kw: Any) -> TimelapseController:
        kw.setdefault("snapshot", camera)
        return TimelapseController(hass, "entry1", tl_id, config=lambda: inst, locks=locks, **kw)

    return _make


@pytest.fixture
def make_feature(hass: Any, camera: FakeCamera) -> Callable[..., tuple[Timelapse, Options]]:
    def _make(instances: dict[str, Any] | None = None, **kw: Any) -> tuple[Timelapse, Options]:
        opts = Options(instances)
        kw.setdefault("snapshot", camera)
        kw.setdefault("sign_path", lambda _h, path, ttl: f"{path}?authSig={int(ttl.total_seconds())}")
        feat = Timelapse(hass, "entry1", options=opts, write_instances=opts.write, **kw)
        feat.sync()
        return feat, opts

    return _make
