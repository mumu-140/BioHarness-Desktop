"""PyInstaller entry: the Modules manager (`bh-mod`)."""

from _stdio import utf8_streams
from bioharness_integration.manager import main

utf8_streams()
raise SystemExit(main())
