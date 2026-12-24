"""PyInstaller entry: the Core host CLI (`bioharness-host`)."""

from _stdio import utf8_streams
from bioharness_host.cli import main

utf8_streams()
raise SystemExit(main())
