"""The static API reference on ganek.dev (docs/site/public/openapi.json) is
generated from the app (app/services/openapi_export.py). A route or schema
change without regenerating it fails here, and so does a candidate-facing
endpoint whose schema could carry correct_key (hard rule 1)."""

import copy
import json
import re
from typing import Any

import pytest

from app.services.openapi_export import TARGET, build_schema, render

pytestmark = pytest.mark.skipif(not TARGET.exists(), reason="runs from a repo checkout only")

# uv.lock is not committed, so CI resolves FastAPI and pydantic afresh; a new
# release there can change the rendered schema without a code change.
REGENERATE = (
    "docs/site/public/openapi.json is stale: run `uv lock --upgrade && uv sync` "
    "(CI uses the newest FastAPI/pydantic), then `uv run python -m app.services.openapi_export`"
)
REF = "#/components/schemas/"
DASH = re.compile("[" + chr(0x2013) + chr(0x2014) + "]")


def _committed() -> str:
    return TARGET.read_text(encoding="utf-8")


def _is_stale(committed: str, schema: dict[str, Any]) -> bool:
    return committed != render(schema)


def test_committed_schema_matches_the_app() -> None:
    assert not _is_stale(_committed(), build_schema()), REGENERATE


def test_drift_check_catches_a_schema_change() -> None:
    changed = copy.deepcopy(build_schema())
    changed["paths"]["/api/v1/example-new-route"] = {"get": {"responses": {}}}
    assert _is_stale(_committed(), changed)


def test_schema_covers_public_and_admin_endpoints() -> None:
    paths = json.loads(_committed())["paths"]
    assert any(path.startswith("/api/v1/public/") for path in paths)
    assert "/api/v1/applications" in paths
    assert "/api/v1/jobs" in paths


def _schema_names(node: Any) -> set[str]:
    """Every component schema a node refers to, directly."""
    found: set[str] = set()
    if isinstance(node, dict):
        ref = node.get("$ref")
        if isinstance(ref, str) and ref.startswith(REF):
            found.add(ref.removeprefix(REF))
        for value in node.values():
            found |= _schema_names(value)
    elif isinstance(node, list):
        for value in node:
            found |= _schema_names(value)
    return found


def _reachable(start: Any, components: dict[str, Any]) -> set[str]:
    seen: set[str] = set()
    todo = list(_schema_names(start))
    while todo:
        name = todo.pop()
        if name in seen:
            continue
        seen.add(name)
        todo.extend(_schema_names(components[name]))
    return seen


def _carries_correct_key(node: Any) -> bool:
    if isinstance(node, dict):
        props = node.get("properties")
        if isinstance(props, dict) and "correct_key" in props:
            return True
        return any(_carries_correct_key(value) for value in node.values())
    if isinstance(node, list):
        return any(_carries_correct_key(value) for value in node)
    return False


def test_no_candidate_facing_schema_exposes_correct_key() -> None:
    schema = json.loads(_committed())
    components = schema["components"]["schemas"]
    public = {path: item for path, item in schema["paths"].items() if "/public/" in path}
    assert public, "no candidate-facing paths found"
    assert not _carries_correct_key(public)
    leaking = sorted(
        name for name in _reachable(public, components) if _carries_correct_key(components[name])
    )
    assert leaking == []


def test_correct_key_guard_sees_a_leak() -> None:
    components = {"Leaky": {"properties": {"correct_key": {"type": "string"}}}}
    public = {"get": {"responses": {"200": {"$ref": REF + "Leaky"}}}}
    assert "Leaky" in _reachable(public, components)
    assert _carries_correct_key(components["Leaky"])


def test_no_em_or_en_dashes() -> None:
    assert not DASH.search(_committed())
