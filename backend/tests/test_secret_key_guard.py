"""The app refuses to boot on a placeholder GANEK_SECRET_KEY (owner decision
2026-12-11): backend and worker, single and multi mode. No database needed."""

from pathlib import Path
from typing import Any

import pytest

from app import main as main_module
from app import worker as worker_module
from app.core.config import placeholder_secret_error, require_real_secret_key, settings

ENV_EXAMPLE = Path(__file__).parents[2] / ".env.example"
REAL_SECRET = "3f9c2a7d0b8e4f6a1c5d9e2b7a4f0c8d6e1b3a5c7d9f2e4a6b8c0d1e3f5a7b9c"  # noqa: S105


def _env_example_secret() -> str:
    for line in ENV_EXAMPLE.read_text().splitlines():
        if line.startswith("GANEK_SECRET_KEY="):
            return line.split("=", 1)[1].split("#", 1)[0].strip()
    raise AssertionError("GANEK_SECRET_KEY missing from .env.example")


def test_env_example_value_is_rejected() -> None:
    value = _env_example_secret()
    error = placeholder_secret_error(value)
    assert error is not None
    assert "GANEK_SECRET_KEY" in error
    assert "openssl rand -hex 32" in error


@pytest.mark.parametrize("value", ["", "   ", "change-me", "change-me-too", " change-me "])
def test_empty_and_placeholder_values_are_rejected(value: str) -> None:
    assert placeholder_secret_error(value) is not None
    with pytest.raises(RuntimeError, match="GANEK_SECRET_KEY"):
        require_real_secret_key(value)


def test_real_secret_is_accepted() -> None:
    assert placeholder_secret_error(REAL_SECRET) is None
    require_real_secret_key(REAL_SECRET)


def test_empty_value_says_empty() -> None:
    error = placeholder_secret_error("")
    assert error is not None
    assert "is empty" in error


@pytest.mark.parametrize("mode", ["single", "multi"])
async def test_backend_lifespan_refuses_placeholder_in_every_mode(
    monkeypatch: pytest.MonkeyPatch, mode: str
) -> None:
    monkeypatch.setattr(settings, "mode", mode)
    monkeypatch.setattr(settings, "secret_key", _env_example_secret())
    with pytest.raises(RuntimeError, match="GANEK_SECRET_KEY"):
        async with main_module.lifespan(main_module.app):
            pass


async def test_backend_lifespan_boots_with_real_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    async def no_bucket() -> None:
        return None

    monkeypatch.setattr(settings, "secret_key", REAL_SECRET)
    monkeypatch.setattr(main_module, "ensure_bucket_async", no_bucket)
    async with main_module.lifespan(main_module.app):
        pass


async def test_worker_startup_refuses_placeholder(monkeypatch: pytest.MonkeyPatch) -> None:
    def no_engine(*_: Any, **__: Any) -> None:
        raise AssertionError("worker reached the database with a placeholder secret")

    monkeypatch.setattr(settings, "secret_key", "change-me")
    monkeypatch.setattr(worker_module, "create_async_engine", no_engine)
    ctx: dict[str, Any] = {}
    with pytest.raises(RuntimeError, match="GANEK_SECRET_KEY"):
        await worker_module.startup(ctx)
    assert "engine" not in ctx
