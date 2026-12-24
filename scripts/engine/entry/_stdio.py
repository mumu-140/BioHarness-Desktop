"""Make every engine CLI speak UTF-8 on its standard streams.

The desktop shell hands a prompt to a CLI on stdin and reads its output from stdout,
and both are UTF-8: Core Request ids, Cell titles and the model's answers are Chinese, and
the shell decodes bytes, not a code page. Windows gives no locale that makes this true on
its own -- Python binds stdin/stdout to the console code page (cp936 on a zh-CN install),
so a UTF-8 prompt arrives as surrogate escapes and Chinese output is encoded to cp936,
which the shell then fails to decode. POSIX already defaults to UTF-8 and is left alone.
"""

from __future__ import annotations

import os
import sys


def utf8_streams() -> None:
    """Reconfigure stdin/stdout/stderr to UTF-8 on Windows; do nothing elsewhere."""
    if os.name != "nt":
        return
    for stream in (sys.stdin, sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is None:
            # A GUI-frozen payload can have no console streams at all.
            continue
        try:
            reconfigure(encoding="utf-8")
        except (ValueError, OSError):
            # A stream that cannot be reconfigured keeps its own encoding; the caller
            # is not helped by failing the whole CLI over stdio setup.
            continue
