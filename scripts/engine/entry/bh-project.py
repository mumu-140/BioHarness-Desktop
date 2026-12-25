"""PyInstaller entry: the Projects owner CLI (`bh-project`).

Declared here instead of relying on the build venv's console-script launcher so the
frozen payload has the same entry on POSIX (a text script) and Windows (a `.exe`
launcher PyInstaller cannot read as source).
"""

from _stdio import utf8_streams
from bioharness_projects.cli import app

utf8_streams()
raise SystemExit(app())
