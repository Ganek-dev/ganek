"""scripts/backup.sh and scripts/restore.sh work on the bundled Postgres only
(they exec into the `postgres` service). With GANEK_DATABASE_URL pointing at
the self-hoster's own database they must stop before touching anything and
print the commands to run instead (board card "Backup and restore refuse to
run against the wrong database"). A fake COMPOSE_CMD answers `config` with
the backend environment and logs every other call, so no Docker is needed;
the e2e smoke covers the real backup and restore on the default stack."""

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "scripts"
BUNDLED = "postgresql+asyncpg://ganek:ganek@postgres:5432/ganek"
EXTERNAL = "postgresql+asyncpg://app:s3cret-pw@db.example.com:5433/hiring"
BASH = shutil.which("bash") or "/bin/bash"

pytestmark = pytest.mark.skipif(
    not (SCRIPTS / "lib" / "bundled_db.sh").exists() or shutil.which("bash") is None,
    reason="runs from a repo checkout with bash only",
)


def _fake_compose(tmp_path: Path, url: str | None) -> tuple[str, Path]:
    log = tmp_path / "compose.log"
    env = {} if url is None else {"GANEK_DATABASE_URL": url}
    config = tmp_path / "config.json"
    config.write_text(json.dumps({"services": {"backend": {"environment": env}}}))
    fake = tmp_path / "fake-compose"
    fake.write_text(
        "#!/usr/bin/env bash\n"
        f'if [ "$1" = config ]; then cat "{config}"; exit 0; fi\n'
        f'echo "$*" >> "{log}"\n'
    )
    fake.chmod(0o755)
    return str(fake), log


def _run(tmp_path: Path, url: str | None, *args: str) -> subprocess.CompletedProcess[str]:
    fake, _ = _fake_compose(tmp_path, url)
    return subprocess.run(  # noqa: S603 - our scripts, a fake compose
        [BASH, *args],
        capture_output=True,
        text=True,
        env={**os.environ, "COMPOSE_CMD": fake},
        cwd=tmp_path,
        timeout=30,
    )


def test_backup_refuses_an_external_database_before_dumping(tmp_path: Path) -> None:
    out = tmp_path / "backups"
    result = _run(tmp_path, EXTERNAL, str(SCRIPTS / "backup.sh"), str(out))

    assert result.returncode == 3
    assert "stopped before dumping anything" in result.stderr
    assert "pg_dump -h db.example.com -p 5433 -U app -Fc" in result.stderr
    assert "hiring" in result.stderr
    assert "s3cret-pw" not in result.stderr + result.stdout
    assert not (tmp_path / "compose.log").exists()  # no exec, no dump
    assert not out.exists()


def test_restore_refuses_an_external_database_before_stopping_anything(
    tmp_path: Path,
) -> None:
    dump = tmp_path / "ganek-db-x.dump"
    dump.write_bytes(b"PGDMP")
    result = _run(tmp_path, EXTERNAL, str(SCRIPTS / "restore.sh"), str(dump))

    assert result.returncode == 3
    assert "stopped before changing anything" in result.stderr
    assert f"--exit-on-error {dump}" in result.stderr
    assert "-t erasure_tombstones" in result.stderr
    assert "python -m app.services.tombstones" in result.stderr
    assert "s3cret-pw" not in result.stderr + result.stdout
    assert not (tmp_path / "compose.log").exists()  # backend never stopped


@pytest.mark.parametrize(
    ("url", "bundled"),
    [
        (BUNDLED, True),
        (None, True),  # older compose file: no variable at all
        ("postgresql+asyncpg://ganek:other-pw@postgres:5432/ganek", True),
        ("postgresql+asyncpg://ganek:ganek@postgres:5432/elsewhere", False),
        ("postgresql+asyncpg://ganek:ganek@localhost:5432/ganek", False),
        (EXTERNAL, False),
    ],
)
def test_guard_tells_the_bundled_database_from_any_other(
    tmp_path: Path, url: str | None, bundled: bool
) -> None:
    fake, _ = _fake_compose(tmp_path, url)
    script = (
        f'COMPOSE="{fake}"; . "{SCRIPTS}/lib/bundled_db.sh"; require_bundled_db backup; echo passed'
    )
    result = subprocess.run(  # noqa: S603 - our helper, a fake compose
        [BASH, "-c", script], capture_output=True, text=True, timeout=30
    )

    assert (result.returncode == 0 and result.stdout.strip() == "passed") is bundled
    if not bundled:
        assert result.returncode == 3
