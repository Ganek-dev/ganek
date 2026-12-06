"""Give every pytest-xdist worker its own database.

The suite commits real rows to one shared database, and some tests touch
the whole of it (test_memberships downgrades the schema mid-run, retention's
run_purge sweeps every company), so parallel workers must never share one.

This file sits at the rootdir so it loads before tests/conftest.py imports
app.core.db, whose engine is built from settings.database_url at import time.
Under `pytest -n N` each worker (PYTEST_XDIST_WORKER=gw0, gw1, ...) is
pointed at `<database>_gwN`; the `worker_database` fixture in
tests/conftest.py recreates it. A plain serial `pytest` changes nothing.
"""

import os

from sqlalchemy.engine import make_url

from app.core.config import settings

BASE_DATABASE_URL = settings.database_url
XDIST_WORKER = os.environ.get("PYTEST_XDIST_WORKER")

if XDIST_WORKER:
    _base = make_url(BASE_DATABASE_URL)
    settings.database_url = _base.set(database=f"{_base.database}_{XDIST_WORKER}").render_as_string(
        hide_password=False
    )
