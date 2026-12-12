"""The static API reference on ganek.dev (docs/site/public/openapi.json) is
generated from the app (app/services/openapi_export.py). A route or schema
change without regenerating it fails here, and so does a candidate-facing
endpoint whose schema could carry correct_key (hard rule 1)."""

import copy
import json
import re
from typing import Any

import pytest

from app.core.config import Settings
from app.services.openapi_export import (
    DISPLAY_NAME,
    PARAMETER_EXAMPLES,
    PARAMETERS,
    PARAMETERS_AT,
    SCHEME_NAMES,
    SERVERS,
    SUMMARIES,
    TARGET,
    RouteTraits,
    annotate_errors,
    api_version,
    build_schema,
    collapse_nullable,
    model_title,
    parameter_description,
    readable_titles,
    render,
    summary_for,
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


def test_version_follows_the_docs_release() -> None:
    # the docs header, the reference and the download stamps name one release
    assert api_version({"version": "0.6.0", "channel": "main"}) == "main after v0.6.0"
    assert api_version({"version": "0.6.1", "channel": "release"}) == "0.6.1"
    assert api_version(None) == Settings.model_fields["version"].default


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


# Planning shorthand that means nothing to a reader of the public reference:
# board cards, milestones, design screens, decision options and the like.
INTERNAL = re.compile(
    r"card [A-Z]\d|card \"|M\d\.\d|screen \d+|option [A-Z]\b|\(Q\d+\)|\bspec \d|\bslice \d|\bPR \d"
)
# words that keep their capitals inside a sentence-case summary
PROPER = {"API", "CV", "DSAR", "Google", "ICS", "MFA", "Mailjet", "OIDC", "TLS", "URL"}


def test_no_internal_references() -> None:
    found = [match.group(0) for match in INTERNAL.finditer(_committed())]
    assert found == []


# Maintainer notes that a docstring can carry into the reference: board
# cards and their slices, card ids (D5, BM10), screen refs like (13c), and
# notes on route order, tenancy or pull requests. Code comments keep them.
MAINTAINER_NOTE = re.compile(
    r"\b[Cc]ard\b|\b[Ss]lice \d|\b(?:D|BM)\d+\b|\(\d+[a-z]\)|[Dd]eclared before"
    r"|\b[Tt]enancy\b|\bPR\b"
)


def _descriptions(node: Any, at: str = "") -> list[tuple[str, str]]:
    found: list[tuple[str, str]] = []
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "description" and isinstance(value, str):
                found.append((at, value))
            else:
                found.extend(_descriptions(value, f"{at}/{key}"))
    elif isinstance(node, list):
        for index, value in enumerate(node):
            found.extend(_descriptions(value, f"{at}/{index}"))
    return found


def _maintainer_notes(schema: dict[str, Any]) -> list[tuple[str, str]]:
    return [
        (at, match.group(0))
        for at, text in _descriptions(schema)
        for match in MAINTAINER_NOTE.finditer(text)
    ]


def test_descriptions_speak_to_integrators() -> None:
    assert _maintainer_notes(json.loads(_committed())) == []


def test_maintainer_note_guard_sees_a_planted_one() -> None:
    schema = json.loads(_committed())
    operation = schema["paths"]["/api/v1/auth/forgot-password"]["post"]
    operation["description"] = "The one true dropped ball of card D5."
    found = _maintainer_notes(schema)
    assert [note for _, note in found] == ["card", "D5"]
    assert found[0][0] == "/paths//api/v1/auth/forgot-password/post"
    for planted in (
        "Slice 12 of the membership work",
        "required on hosted Free (BM10)",
        "the expired-link screen (13c)",
        "Declared before the /{application_id} routes",
        "the tenancy dependency refuses it",
        "a report for a questions: PR",
    ):
        assert MAINTAINER_NOTE.search(planted), planted
    for plain in (
        "A scorecard for the interview",
        "Discard the request if the candidate withdrew",
        "Prefer the API key over the session cookie",
    ):
        assert not MAINTAINER_NOTE.search(plain), plain


def test_internal_reference_guard_sees_a_planted_one() -> None:
    assert INTERNAL.search('"description": "Serve the logo (card X1)."')
    assert INTERNAL.search("as decided in M5.7 H4")
    assert not INTERNAL.search("Discard the card if the candidate withdrew; screen readers too")


def test_titles_are_sentence_case_english() -> None:
    for method, path, operation in _operations(json.loads(_committed())):
        first, *rest = operation["summary"].split()
        assert first[0].isupper(), (method, path)
        loud = [word for word in rest if word[0].isupper() and word.strip("(),") not in PROPER]
        assert loud == [], (method, path, operation["summary"])


def test_summaries_recase_auto_names_and_overrides_still_match_a_route() -> None:
    assert summary_for("list_api_keys") == "List API keys"
    assert summary_for("dsar_export") == "Export a data subject's data"
    operation_ids = [op["operationId"] for _, _, op in _operations(json.loads(_committed()))]
    stale = [
        name for name in SUMMARIES if not any(i.startswith(name + "_api_") for i in operation_ids)
    ]
    assert stale == []


def test_tags_are_named_described_and_sorted() -> None:
    schema = json.loads(_committed())
    names = [tag["name"] for tag in schema["tags"]]
    assert names == sorted(names, key=str.lower)
    assert all(tag["description"] for tag in schema["tags"])
    assert "API keys" in names
    for method, path, operation in _operations(schema):
        assert operation["tags"] and set(operation["tags"]) <= set(names), (method, path)


def test_overview_describes_the_api_and_links_the_guide() -> None:
    info = json.loads(_committed())["info"]
    assert info["title"] == "API reference"
    assert "(/api-embed/)" in info["description"]
    assert "Bearer gk_" in info["description"]


def _has_null_option(node: Any) -> bool:
    if isinstance(node, dict):
        if any(option == {"type": "null"} for option in node.get("anyOf", [])):
            return True
        return any(_has_null_option(value) for value in node.values())
    if isinstance(node, list):
        return any(_has_null_option(value) for value in node)
    return False


def test_optional_fields_are_one_type_with_a_nullable_note() -> None:
    assert not _has_null_option(json.loads(_committed()))


def test_collapse_nullable_keeps_the_outer_keys() -> None:
    node: dict[str, Any] = {
        "properties": {
            "a": {"anyOf": [{"type": "string"}, {"type": "null"}], "title": "A"},
            "b": {"anyOf": [{"$ref": REF + "X"}, {"type": "null"}]},
            "c": {"anyOf": [{"type": "string"}, {"type": "boolean"}, {"type": "null"}]},
            "d": {"anyOf": [{"type": "string"}, {"type": "integer"}]},
        }
    }
    collapse_nullable(node)
    props = node["properties"]
    assert props["a"] == {"type": "string", "title": "A", "nullable": True}
    assert props["b"] == {"$ref": REF + "X", "nullable": True}
    assert props["c"] == {"anyOf": [{"type": "string"}, {"type": "boolean"}], "nullable": True}
    assert props["d"] == {"anyOf": [{"type": "string"}, {"type": "integer"}]}


def _titles(node: Any) -> list[str]:
    if isinstance(node, dict):
        own = [node["title"]] if isinstance(node.get("title"), str) else []
        return own + [title for value in node.values() for title in _titles(value)]
    if isinstance(node, list):
        return [title for value in node for title in _titles(value)]
    return []


# FastAPI's inline response title: "Response " + the function name + the path
AUTO_RESPONSE_TITLE = re.compile(r"^Response .* Api (V1|Health)\b")


def test_no_schema_title_is_a_route_path() -> None:
    titles = _titles(json.loads(_committed()))
    assert [title for title in titles if title.startswith("Response ")] == []
    assert [title for title in titles if " Api V1 " in title or "  " in title] == []


def test_response_titles_take_the_summary() -> None:
    paths = json.loads(_committed())["paths"]
    body = paths["/api/v1/webhooks"]["get"]["responses"]["200"]["content"]["application/json"]
    assert body["schema"]["title"] == "List webhooks"
    assert AUTO_RESPONSE_TITLE.search("Response List Webhooks Api V1 Webhooks Get")


def test_every_parameter_is_described() -> None:
    schema = json.loads(_committed())
    bare = [
        (method, path, parameter["name"])
        for method, path, operation in _operations(schema)
        for parameter in operation.get("parameters", [])
        if not parameter.get("description")
    ]
    assert bare == [], "add the parameter to PARAMETERS in openapi_export.py"
    keyed = [
        parameter
        for _, _, operation in _operations(schema)
        if any("apiKey" in requirement for requirement in operation["security"])
        for parameter in operation.get("parameters", [])
    ]
    assert keyed and all(parameter["description"] for parameter in keyed)


def test_parameters_do_not_repeat_their_name_as_a_title() -> None:
    for method, path, operation in _operations(json.loads(_committed())):
        for parameter in operation.get("parameters", []):
            title = parameter["schema"].get("title")
            assert title is None or title.lower() != parameter["name"].replace("_", " "), (
                method,
                path,
                parameter["name"],
            )


def test_parameter_texts_all_match_a_route() -> None:
    schema = json.loads(_committed())
    used = {
        (path, parameter["name"])
        for _, path, operation in _operations(schema)
        for parameter in operation.get("parameters", [])
    }
    names = {name for _, name in used}
    assert sorted(set(PARAMETERS) - names) == []
    stale = [
        (prefix, name)
        for prefix, name in PARAMETERS_AT
        if not any(
            n == name and (p == prefix or (prefix.endswith("/") and p.startswith(prefix)))
            for p, n in used
        )
    ]
    assert stale == []
    assert parameter_description("/api/v1/public/quiz/{token}/next", "token") == (
        "The token from the candidate's quiz link."
    )
    assert parameter_description("/api/v1/applications", "q") == PARAMETERS["q"]


def test_sample_examples_match_a_route_and_its_type() -> None:
    # the docs samples fill an optional parameter only from an explicit
    # example; each one set must land on a real parameter and fit its schema
    schema = json.loads(_committed())
    found: dict[tuple[str, str], Any] = {}
    for _, path, operation in _operations(schema):
        for parameter in operation.get("parameters", []):
            if "example" in parameter:
                found[(path, parameter["name"])] = parameter
    assert sorted(found) == sorted(PARAMETER_EXAMPLES)
    for key, parameter in found.items():
        value = parameter["example"]
        assert value == PARAMETER_EXAMPLES[key]
        param_schema = parameter["schema"]
        if "enum" in param_schema:
            assert value in param_schema["enum"], key
        if param_schema.get("type") == "integer":
            assert isinstance(value, int), key
            assert param_schema.get("minimum", value) <= value <= param_schema.get("maximum", value)


def test_security_schemes_carry_a_plain_name() -> None:
    schemes = json.loads(_committed())["components"]["securitySchemes"]
    assert set(SCHEME_NAMES) == set(schemes)
    for key, scheme in schemes.items():
        assert scheme[DISPLAY_NAME] == SCHEME_NAMES[key], key
        # the docs page heads the section with the name; the text does not repeat it
        assert not scheme["description"].startswith("**"), key


def test_model_titles_read_as_words() -> None:
    assert model_title("WebhookEndpointOut") == "Webhook endpoint"
    assert model_title("HTTPError") == "HTTP error"
    assert model_title("ApiKeyScope") == "API key scope"
    assert model_title("CvUploadTicket") == "CV upload ticket"
    models = json.loads(_committed())["components"]["schemas"]
    assert models["WebhookEndpointOut"]["title"] == "Webhook endpoint"
    assert [name for name, model in models.items() if model.get("title") == name] == [
        name for name in models if model_title(name) == name
    ]


def test_readable_titles_on_a_planted_schema() -> None:
    schema: dict[str, Any] = {
        "paths": {
            "/api/v1/things": {
                "get": {
                    "summary": "List things",
                    "parameters": [
                        {"name": "since_days", "in": "query", "schema": {"title": "Since Days"}}
                    ],
                    "responses": {
                        "200": {
                            "content": {
                                "application/json": {
                                    "schema": {"title": "Response List Things Api V1 Things Get"}
                                }
                            }
                        }
                    },
                }
            }
        },
        "components": {
            "schemas": {
                "ThingOut": {
                    "title": "ThingOut",
                    "properties": {
                        "api_key_id": {"title": "Api Key Id"},
                        "payload": {"title": "Payload as sent"},
                    },
                }
            }
        },
    }
    readable_titles(schema)
    operation = schema["paths"]["/api/v1/things"]["get"]
    assert operation["parameters"][0]["schema"] == {}
    body = operation["responses"]["200"]["content"]["application/json"]["schema"]
    assert body == {"title": "List things"}
    thing = schema["components"]["schemas"]["ThingOut"]
    assert thing["title"] == "Thing"
    assert thing["properties"] == {"api_key_id": {}, "payload": {"title": "Payload as sent"}}
