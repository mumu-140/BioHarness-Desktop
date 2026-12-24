"""PyInstaller entry: the native agent host (`bh-receptor`).

Runs the local scientific turn (Core + Projects keep authority) and serves the event
stream the desktop execution-trace view subscribes to.
"""

from bioharness_receptor.cli import main

raise SystemExit(main())
