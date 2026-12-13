"""scripts/backup.sh and scripts/restore.sh dump and restore the bundled
Postgres only (they exec into the `postgres` service). With GANEK_DATABASE_URL
pointing at the self-hoster's own database, restore.sh stops before touching
anything and backup.sh skips the dump but still tars the bundled MinIO volume;
both print the commands to run instead (board cards "Backup and restore refuse
to run against the wrong database" and "Backups cover CVs when the database is
your own"). restore.sh runs the migrate service before the backend starts.
A fake COMPOSE_CMD answers `config` with the backend environment and a fake
`docker` on PATH; both log every other call, so no Docker is needed. The e2e
smoke covers the real backup and restore on the default stack."""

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
VOLUME = "ganek-minio-data"
MIGRATE = "up --no-deps --no-recreate --exit-code-from migrate migrate"

pytestmark = pytest.mark.skipif(
    not (SCRIPTS / "lib" / "bundled_db.sh").exists() or shutil.which("bash") is None,
    reason="runs from a repo checkout with bash only",
)


def _fake_compose(tmp_path: Path, url: str | None) -> tuple[str, Path]:
    log = tmp_path / "compose.log"
    env = {} if url is None else {"GANEK_DATABASE_URL": url}
    config = tmp_path / "config.json"
    config.write_text(
        json.dumps(
            {
                "services": {"backend": {"environment": env}},
                "volumes": {"miniodata": {"name": VOLUME}},
            }
        )
    )
    fake = tmp_path / "fake-compose"
    fake.write_text(
        "#!/usr/bin/env bash\n"
        f'if [ "$1" = config ]; then cat "{config}"; exit 0; fi\n'
        f'echo "$*" >> "{log}"\n'
    )
    fake.chmod(0o755)
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir(exist_ok=True)
    docker = bin_dir / "docker"
    docker.write_text(f'#!/usr/bin/env bash\necho "docker $*" >> "{log}"\n')
    docker.chmod(0o755)
    return str(fake), log


def _calls(log: Path) -> list[str]:
    return log.read_text().splitlines() if log.exists() else []


def _run(tmp_path: Path, url: str | None, *args: str) -> subprocess.CompletedProcess[str]:
    fake, _ = _fake_compose(tmp_path, url)
    path = f"{tmp_path / 'bin'}{os.pathsep}{os.environ.get('PATH', '')}"
    return subprocess.run(  # noqa: S603 - our scripts, a fake compose
        [BASH, *args],
        capture_output=True,
        text=True,
        env={**os.environ, "COMPOSE_CMD": fake, "PATH": path},
        cwd=tmp_path,
        timeout=30,
    )


def test_backup_with_an_external_database_skips_the_dump_but_keeps_the_cvs(
    tmp_path: Path,
) -> None:
    out = tmp_path / "backups"
    result = _run(tmp_path, EXTERNAL, str(SCRIPTS / "backup.sh"), str(out))

    assert result.returncode == 3  # the database part is not done
    assert "skipped the database dump" in result.stderr
    assert "the CV bucket is still backed up" in result.stderr
    assert "pg_dump -h db.example.com -p 5433 -U app -Fc" in result.stderr
    assert "hiring" in result.stderr
    assert "s3cret-pw" not in result.stderr + result.stdout
    calls = _calls(tmp_path / "compose.log")
    assert not any("pg_dump" in c for c in calls)  # no dump of the empty bundled db
    tar = [c for c in calls if c.startswith("docker run")]
    assert len(tar) == 1
    assert f"-v {VOLUME}:/data:ro" in tar[0]
    assert "tar czf /backup/ganek-cvs-" in tar[0]
    assert not list(out.glob("ganek-db-*"))
    assert "ganek-cvs-" in result.stderr  # says what it did write


def test_backup_on_the_bundled_database_dumps_and_tars(tmp_path: Path) -> None:
    out = tmp_path / "backups"
    result = _run(tmp_path, BUNDLED, str(SCRIPTS / "backup.sh"), str(out))

    assert result.returncode == 0, result.stderr
    calls = _calls(tmp_path / "compose.log")
    assert any(c.startswith("exec -T postgres pg_dump") for c in calls)
    assert any(c.startswith("docker run") and f"{VOLUME}:/data:ro" in c for c in calls)
    assert list(out.glob("ganek-db-*.dump"))


def test_restore_migrates_before_the_backend_starts(tmp_path: Path) -> None:
    dump = tmp_path / "ganek-db-x.dump"
    dump.write_bytes(b"PGDMP")
    cvs = tmp_path / "ganek-cvs-x.tgz"
    cvs.write_bytes(b"tgz")
    result = _run(tmp_path, BUNDLED, str(SCRIPTS / "restore.sh"), str(dump), str(cvs))

    assert result.returncode == 0, result.stderr
    calls = _calls(tmp_path / "compose.log")
    restore = next(i for i, c in enumerate(calls) if "pg_restore" in c)
    migrate = calls.index(MIGRATE)
    backend = calls.index("start backend")
    assert restore < migrate < backend
    assert not any("alembic" in c for c in calls)  # the migrate service does it
    assert any(c.startswith("docker run") and f"{VOLUME}:/data " in c for c in calls)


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


def test_restore_by_hand_puts_the_cv_volume_back_before_the_replay(
    tmp_path: Path,
) -> None:
    dump = tmp_path / "ganek-db-x.dump"
    dump.write_bytes(b"PGDMP")
    cvs = tmp_path / "ganek-cvs-x.tgz"
    cvs.write_bytes(b"tgz")
    result = _run(tmp_path, EXTERNAL, str(SCRIPTS / "restore.sh"), str(dump), str(cvs))

    assert result.returncode == 3
    lines = [line.strip() for line in result.stderr.splitlines()]
    volume = next(i for i, line in enumerate(lines) if f"-v {VOLUME}:/data" in line)
    assert f'"{cvs.resolve()}:/backup.tgz:ro"' in lines[volume]
    assert lines.index("docker compose stop minio") < volume
    assert volume < lines.index("docker compose up -d")
    replay = next(i for i, line in enumerate(lines) if "app.services.tombstones" in line)
    assert volume < replay
    assert not (tmp_path / "compose.log").exists()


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
