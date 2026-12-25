"""Keep numpy's OpenBLAS on one thread during a learning pass.

The fits are thousands of small linear solves. OpenBLAS spreads each over all cores, and its threads
spin between the calls: the pass is no faster, but it occupies the whole machine. The library numpy
bundles can be told so at run time; where it is not found (another BLAS, no /proc) nothing changes.
"""
from __future__ import annotations

import contextlib
import ctypes
import functools
import threading
from collections.abc import Callable, Iterator

_NAMES = (("scipy_openblas_get_num_threads64_", "scipy_openblas_set_num_threads64_"),
          ("scipy_openblas_get_num_threads", "scipy_openblas_set_num_threads"),
          ("openblas_get_num_threads64_", "openblas_set_num_threads64_"),
          ("openblas_get_num_threads", "openblas_set_num_threads"))
_lock = threading.Lock()
_users = 0
_before = 1


@functools.cache
def _control() -> tuple[Callable[[], int], Callable[[int], None]] | None:
    """(get, set) of the loaded OpenBLAS."""
    try:
        with open("/proc/self/maps", encoding="utf-8", errors="replace") as fh:
            paths = {ln.split(None, 5)[5].strip() for ln in fh if "openblas" in ln.lower()}
    except (OSError, IndexError):
        return None
    for path in sorted(paths):
        try:
            lib = ctypes.CDLL(path)
        except OSError:
            continue
        for get_name, set_name in _NAMES:
            get, put = getattr(lib, get_name, None), getattr(lib, set_name, None)
            if get is None or put is None:
                continue
            get.restype, get.argtypes = ctypes.c_int, []
            put.restype, put.argtypes = None, [ctypes.c_int]
            return get, put
    return None


def threads() -> int | None:
    """OpenBLAS threads in use now; None when it cannot be controlled."""
    ctl = _control()
    return ctl[0]() if ctl else None


@contextlib.contextmanager
def one_thread() -> Iterator[None]:
    """One BLAS thread inside the block; the previous number after the last user leaves."""
    global _users, _before
    ctl = _control()
    if ctl is None:
        yield
        return
    get, put = ctl
    with _lock:
        if _users == 0:
            _before = get()
            put(1)
        _users += 1
    try:
        yield
    finally:
        with _lock:
            _users -= 1
            if _users == 0:
                put(_before)
