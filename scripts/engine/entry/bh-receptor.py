"""PyInstaller entry: the native agent host (`bh-receptor`).

Runs the local scientific turn (Core + Projects keep authority) and serves the event
stream the desktop execution-trace view subscribes to.
"""

from _stdio import utf8_streams
from bioharness_receptor.cli import main

utf8_streams()
raise SystemExit(main())
