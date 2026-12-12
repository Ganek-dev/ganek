"""The static API reference on ganek.dev (docs/site/public/openapi.json) is
generated from the app (app/services/openapi_export.py). A route or schema
change without regenerating it fails here, and so does a candidate-facing
endpoint whose schema could carry correct_key (hard rule 1)."""

import copy
import json
import re
from typing import Any

import pytest

from app.services.openapi_export import (
    SERVERS,
    TARGET,
    RouteTraits,
    annotate_errors,
    build_schema,
    render,
)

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


# Routes outside /api/v1/public/ that take no credentials. A new route that
# is not public must declare its auth (CurrentUser, ApiCompany, ... carry the
# Security markers from app.core.tenancy), or it lands here on purpose.
NO_AUTH = {
    ("get", "/api/health"),
    ("get", "/api/v1/auth/providers"),
    ("post", "/api/v1/auth/register"),
    ("post", "/api/v1/auth/login"),
    ("post", "/api/v1/auth/mfa"),
    ("post", "/api/v1/auth/logout"),
    ("post", "/api/v1/auth/verify-email"),
    ("post", "/api/v1/auth/resend-verification"),
    ("post", "/api/v1/auth/forgot-password"),
    ("post", "/api/v1/auth/reset-password"),
    ("get", "/api/v1/auth/google/start"),
    ("get", "/api/v1/auth/google/callback"),
    ("get", "/api/v1/auth/google/signup/pending"),
    ("post", "/api/v1/auth/google/signup"),
    ("get", "/api/v1/auth/oidc/start"),
    ("get", "/api/v1/auth/oidc/callback"),
}


def _operations(schema: dict[str, Any]) -> list[tuple[str, str, dict[str, Any]]]:
    return [
        (method, path, operation)
        for path, item in schema["paths"].items()
        for method, operation in item.items()
    ]


def test_samples_call_a_placeholder_instance() -> None:
    assert json.loads(_committed())["servers"] == SERVERS


def test_every_route_declares_its_auth() -> None:
    schema = json.loads(_committed())
    schemes = schema["components"]["securitySchemes"]
    assert set(schemes) == {"session", "apiKey", "webhookSecret"}
    unexpected = []
    for method, path, operation in _operations(schema):
        security = operation["security"]
        assert security, f"{method} {path} has no security entry"
        if security == [{}]:
            if not path.startswith("/api/v1/public/") and (method, path) not in NO_AUTH:
                unexpected.append(f"{method} {path}")
            continue
        assert {name for requirement in security for name in requirement} <= set(schemes)
    assert unexpected == [], "authenticated routes without security: " + ", ".join(unexpected)


def test_routes_a_key_reaches_name_its_scope() -> None:
    keyed = []
    for method, path, operation in _operations(json.loads(_committed())):
        for requirement in operation["security"]:
            if "apiKey" in requirement:
                assert requirement["apiKey"] in (["read"], ["write"]), (method, path)
                assert {"session": []} in operation["security"], (method, path)
                keyed.append((method, path, requirement["apiKey"]))
    assert ("get", "/api/v1/applications", ["read"]) in keyed
    assert ("patch", "/api/v1/applications/{application_id}/stage", ["write"]) in keyed


def test_errors_are_listed_where_a_route_can_give_them() -> None:
    paths = json.loads(_committed())["paths"]
    note = paths["/api/v1/applications/{application_id}/notes"]["post"]
    assert {"401", "403", "404"} <= set(note["responses"])
    apply = paths["/api/v1/public/companies/{slug}/jobs/{job_slug}/apply"]["post"]
    assert {"404", "429"} <= set(apply["responses"])
    assert "401" not in apply["responses"]
    assert "Retry-After" in apply["responses"]["429"]["headers"]
    ops = paths["/api/v1/ops/tenants/{company_id}/plan"]["put"]
    assert "404" in ops["responses"] and "401" not in ops["responses"]
    error = note["responses"]["401"]["content"]["application/json"]["schema"]
    assert error == {"$ref": REF + "HTTPError"}


def test_annotate_errors_marks_public_routes_and_keeps_existing_answers() -> None:
    schema: dict[str, Any] = {
        "paths": {
            "/api/v1/public/x/{token}": {"get": {"responses": {"404": {"description": "own"}}}},
            "/api/v1/things": {"post": {"security": [{"session": []}], "responses": {}}},
        }
    }
    annotate_errors(schema, {("get", "/api/v1/public/x/{token}"): RouteTraits(rate_limited=True)})
    public = schema["paths"]["/api/v1/public/x/{token}"]["get"]
    assert public["security"] == [{}]
    assert public["responses"]["404"] == {"description": "own"}
    assert list(public["responses"]) == ["404", "429"]
    things = schema["paths"]["/api/v1/things"]["post"]
    assert list(things["responses"]) == ["401", "403"]
    assert "HTTPError" in schema["components"]["schemas"]
