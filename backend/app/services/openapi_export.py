"""Exports the API schema for the static reference on ganek.dev.

The docs site is built from docs/ alone, without a running backend, so the
schema FastAPI serves at /api/openapi.json is committed as
docs/site/public/openapi.json: starlight-openapi renders it into static pages
at build time and the file itself is offered for download.
tests/test_openapi_export.py fails when the committed file differs from what
this module builds, so a route or schema change has to regenerate it:

    uv run python -m app.services.openapi_export
"""

from __future__ import annotations

import copy
import json
import sys
from collections.abc import Iterator
from pathlib import Path
from typing import Any

from fastapi import FastAPI, routing
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute

from app.core.config import Settings, settings
from app.core.ratelimit import RATE_LIMITED_MARK

TARGET = Path(__file__).resolve().parents[3] / "docs" / "site" / "public" / "openapi.json"

# The reference is for any instance, so the samples call a placeholder host.
SERVERS = [{"url": "https://ganek.example.com", "description": "Your Ganek instance"}]
ERROR_SCHEMA = "HTTPError"
OPS_PREFIX = "/api/v1/ops/"
# dependencies that resolve the company of a public route: 404 when unknown
_COMPANY_RESOLVERS = frozenset({"get_company_by_slug", "get_single_company"})
_METHODS = frozenset({"get", "put", "post", "delete", "patch", "head", "options", "trace"})


def build_schema() -> dict[str, Any]:
    """The community edition's schema, stable across machines.

    The version comes from the code default rather than the environment, so a
    deployment's GANEK_VERSION cannot make the committed file look stale; the
    hosted edition adds ee/ billing routes that the public reference leaves out.
    """
    if settings.edition != "community":
        raise RuntimeError("export the schema from the community edition (GANEK_EDITION unset)")
    from app.main import app

    schema = copy.deepcopy(app.openapi())
    schema["info"]["version"] = Settings.model_fields["version"].default
    schema["servers"] = copy.deepcopy(SERVERS)
    annotate_errors(schema, _route_traits(app))
    _sort_enums(schema)
    return schema


class RouteTraits:
    """What the export reads off a route's dependencies, beyond what FastAPI
    puts in the schema itself (security comes from the Security markers in
    app.core.tenancy)."""

    def __init__(self, *, rate_limited: bool = False, resolves_company: bool = False) -> None:
        self.rate_limited = rate_limited
        self.resolves_company = resolves_company


def _api_routes(app: FastAPI) -> Iterator[tuple[str, frozenset[str], APIRoute]]:
    # FastAPI 0.168 keeps included routers nested; older releases flattened
    # them into app.routes
    iter_contexts = getattr(routing, "iter_route_contexts", None)
    if iter_contexts is None:
        for route in app.routes:
            if isinstance(route, APIRoute):
                yield route.path_format, frozenset(route.methods or ()), route
        return
    for context in iter_contexts(app.routes):
        if isinstance(context.route, APIRoute):
            yield context.path_format, frozenset(context.methods or ()), context.route


def _calls(dependant: Dependant) -> Iterator[Any]:
    for sub in dependant.dependencies:
        if sub.call is not None:
            yield sub.call
        yield from _calls(sub)


def _route_traits(app: FastAPI) -> dict[tuple[str, str], RouteTraits]:
    traits: dict[tuple[str, str], RouteTraits] = {}
    for path, methods, route in _api_routes(app):
        if not route.include_in_schema:
            continue
        calls = list(_calls(route.dependant))
        found = RouteTraits(
            rate_limited=any(getattr(call, RATE_LIMITED_MARK, False) for call in calls),
            resolves_company=any(
                getattr(call, "__name__", "") in _COMPANY_RESOLVERS for call in calls
            ),
        )
        for method in methods:
            traits[(method.lower(), path)] = found
    return traits


def _error(description: str) -> dict[str, Any]:
    return {
        "description": description,
        "content": {
            "application/json": {"schema": {"$ref": f"#/components/schemas/{ERROR_SCHEMA}"}}
        },
    }


def _schemes(operation: dict[str, Any]) -> set[str]:
    return {name for requirement in operation.get("security", []) for name in requirement}


def _key_scopes(operation: dict[str, Any]) -> set[str]:
    return {
        scope
        for requirement in operation.get("security", [])
        for scope in requirement.get("apiKey", [])
    }


def _errors_for(path: str, operation: dict[str, Any], traits: RouteTraits) -> dict[str, Any]:
    schemes = _schemes(operation)
    errors: dict[str, Any] = {}
    if path.startswith(OPS_PREFIX):
        # the operator plane answers 404 to anyone else, as if it did not exist
        errors["404"] = _error("Not found: also the answer to anyone but an instance operator")
    elif schemes:
        if "webhookSecret" in schemes:
            errors["401"] = _error("The webhook secret is missing or wrong, or none is configured")
        elif "apiKey" in schemes:
            errors["401"] = _error(
                "Not authenticated: no session or API key, or the key is unknown or revoked"
            )
        else:
            errors["401"] = _error("Not authenticated: no session, or the session has ended")
    if not path.startswith((OPS_PREFIX, "/api/health")) and schemes & {"apiKey", "session"}:
        if "write" in _key_scopes(operation):
            forbidden = (
                "Forbidden: a read-only API key, a reviewer account or a suspended workspace"
            )
        else:
            forbidden = (
                "Forbidden: the account's role does not allow this, or the workspace is suspended"
            )
        errors["403"] = _error(forbidden)
    if not path.startswith(OPS_PREFIX) and ("{" in path or traits.resolves_company):
        errors["404"] = _error("Not found")
    if traits.rate_limited:
        too_many = _error("Too many requests from this address: retry after the given seconds")
        too_many["headers"] = {
            "Retry-After": {
                "description": "Seconds until the limit resets",
                "schema": {"type": "integer"},
            }
        }
        errors["429"] = too_many
    return errors


def annotate_errors(schema: dict[str, Any], traits: dict[tuple[str, str], RouteTraits]) -> None:
    """Marks public routes as taking no auth and lists the 401, 403, 404 and
    429 answers a route can give, next to the 200 and 422 FastAPI derives."""
    schema.setdefault("components", {}).setdefault("schemas", {})[ERROR_SCHEMA] = {
        "title": ERROR_SCHEMA,
        "type": "object",
        "description": "Every error but a 422 validation failure answers with this body.",
        "properties": {"detail": {"type": "string", "title": "Detail"}},
        "required": ["detail"],
    }
    for path, item in schema["paths"].items():
        for method, operation in item.items():
            if method not in _METHODS:
                continue
            if not operation.get("security"):
                # an empty requirement: the page says the route takes no auth
                operation["security"] = [{}]
            errors = _errors_for(path, operation, traits.get((method, path), RouteTraits()))
            responses = operation.setdefault("responses", {})
            for code, response in errors.items():
                responses.setdefault(code, response)
            operation["responses"] = dict(sorted(responses.items()))


def _sort_enums(node: Any) -> None:
    """Enum order means nothing in JSON Schema but is not stable across
    Python versions: 3.12's typing cache hands back Literal["team", "candidate"]
    for Literal["candidate", "team"], 3.14's does not. Sorted, the file is the
    same on every interpreter CI runs."""
    if isinstance(node, dict):
        enum = node.get("enum")
        if isinstance(enum, list):
            node["enum"] = sorted(enum, key=lambda value: (type(value).__name__, str(value)))
        for value in node.values():
            _sort_enums(value)
    elif isinstance(node, list):
        for value in node:
            _sort_enums(value)


def render(schema: dict[str, Any]) -> str:
    return json.dumps(schema, indent=2, ensure_ascii=False) + "\n"


def main() -> None:
    TARGET.write_text(render(build_schema()), encoding="utf-8")
    sys.stdout.write(f"wrote {TARGET}\n")


if __name__ == "__main__":
    main()
