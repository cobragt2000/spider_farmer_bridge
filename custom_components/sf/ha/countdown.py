"""A countdown for the login-code forms.

A config-flow form can not run a timer, but its description may hold an image, and an SVG image
animates by itself. It is built for the seconds that are left when the form is shown, so a form
shown again after a typo goes on counting instead of starting over.
"""
from __future__ import annotations

import base64
import time

CODE_SECONDS = 60          # how long an e-mailed Spider Farmer code works
_LENGTH = 163.4            # circumference of the ring (r = 26)


def seconds_left(sent_at: float | None) -> int:
    """Whole seconds the code sent at ``sent_at`` (monotonic) still works."""
    if sent_at is None:
        return 0
    return max(0, min(CODE_SECONDS, round(CODE_SECONDS - (time.monotonic() - sent_at))))


def countdown_image(left: int) -> str:
    """Markdown image: a ring and a number running from ``left`` to 0, then standing still."""
    left = max(0, min(CODE_SECONDS, left))
    numbers = "".join(f'<text x="32" y="{40 + 64 * i}">{left - i}</text>' for i in range(left + 1))
    start = _LENGTH * (1 - left / CODE_SECONDS)
    run = (f"#n{{animation:n {left}s steps({left}) forwards}}"
           f"#r{{animation:r {left}s linear forwards}}" if left else "")
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><style>'
        "text{font:600 22px sans-serif;text-anchor:middle;fill:#ff7a1a}"
        f"@keyframes n{{to{{transform:translateY({-64 * left}px)}}}}"
        f"@keyframes r{{to{{stroke-dashoffset:{_LENGTH};stroke:#e53935}}}}{run}</style>"
        '<circle cx="32" cy="32" r="26" fill="none" stroke="#888" stroke-opacity=".3" '
        'stroke-width="5"/>'
        '<circle id="r" cx="32" cy="32" r="26" fill="none" stroke="#ff7a1a" stroke-width="5" '
        f'stroke-dasharray="{_LENGTH}" stroke-dashoffset="{start:.1f}" '
        f'transform="rotate(-90 32 32)"/><g id="n">{numbers}</g></svg>')
    return f"![{left} s](data:image/svg+xml;base64,{base64.b64encode(svg.encode()).decode()})"
