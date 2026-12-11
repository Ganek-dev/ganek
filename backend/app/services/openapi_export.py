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
from pathlib import Path
from typing import Any

from app.core.config import Settings, settings

TARGET = Path(__file__).resolve().parents[3] / "docs" / "site" / "public" / "openapi.json"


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
    _sort_enums(schema)
    return schema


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
