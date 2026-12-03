"""MP4 export with ffmpeg, now with a timeout and cancellation.

The original code waited on ffmpeg without a limit and left the process running on unload
(Low). Here a run is killed after :func:`export_timeout` or when its task is cancelled
(entry unload); the partial output file is removed in both cases.
"""
from __future__ import annotations

import asyncio
import contextlib
import os
import shutil

from .files import FRAME_EXT

EXPORT_TIMEOUT_MIN_S = 600.0
EXPORT_TIMEOUT_PER_FRAME_S = 0.5
EXPORT_TIMEOUT_MAX_S = 6 * 3600.0
_KILL_WAIT_S = 10.0


def export_timeout(frames: int) -> float:
    """10 min plus half a second per frame, at most 6 h (a Pi encodes ~20-50 frames/s)."""
    return min(EXPORT_TIMEOUT_MAX_S, EXPORT_TIMEOUT_MIN_S + EXPORT_TIMEOUT_PER_FRAME_S * frames)


def ffmpeg_args(session_dir: str, fps: int, out_path: str) -> list[str]:
    """The original command line; fps clamped to 1..60."""
    ffmpeg = shutil.which("ffmpeg") or "ffmpeg"
    return [
        ffmpeg, "-y",
        "-framerate", str(max(1, min(60, fps))),
        "-pattern_type", "glob", "-i", os.path.join(session_dir, "*" + FRAME_EXT),
        "-c:v", "libx264", "-pix_fmt", "yuv420p",
        "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
        "-movflags", "+faststart",
        out_path,
    ]


def _remove(path: str) -> None:
    with contextlib.suppress(OSError):
        os.remove(path)


async def run_ffmpeg(args: list[str], limit_s: float) -> None:
    """Run ffmpeg; RuntimeError on a non-zero exit or the timeout. The output is ``args[-1]``."""
    proc = await asyncio.create_subprocess_exec(
        *args, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
    try:
        _, stderr = await asyncio.wait_for(proc.communicate(), limit_s)
    except (TimeoutError, asyncio.CancelledError) as err:
        with contextlib.suppress(ProcessLookupError):
            proc.kill()
        with contextlib.suppress(TimeoutError, asyncio.CancelledError):
            await asyncio.wait_for(proc.wait(), _KILL_WAIT_S)
        await asyncio.get_running_loop().run_in_executor(None, _remove, args[-1])
        if isinstance(err, TimeoutError):
            raise RuntimeError(f"ffmpeg timed out after {int(limit_s)} s") from None
        raise
    if proc.returncode != 0:
        tail = (stderr or b"").decode("utf-8", "replace")[-300:]
        raise RuntimeError(f"ffmpeg exited {proc.returncode}: {tail}")
