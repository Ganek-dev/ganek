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
# The release the docs describe (written by docs/site/scripts/sync-release.mjs):
# the reference carries the same version as the docs header and the download
# stamps, and docs/site/scripts/check-openapi-version.mjs fails the docs build
# when they disagree.
RELEASE = TARGET.parents[1] / "src" / "release.json"

# The reference is for any instance, so the samples call a placeholder host.
SERVERS = [{"url": "https://ganek.example.com", "description": "Your Ganek instance"}]
ERROR_SCHEMA = "HTTPError"
OPS_PREFIX = "/api/v1/ops/"
# dependencies that resolve the company of a public route: 404 when unknown
_COMPANY_RESOLVERS = frozenset({"get_company_by_slug", "get_single_company"})
_METHODS = frozenset({"get", "put", "post", "delete", "patch", "head", "options", "trace"})

TITLE = "API reference"
DESCRIPTION = """\
The HTTP API behind the Ganek dashboard, careers pages and quiz. Every path \
below is relative to your own instance, for example \
`https://ganek.example.com/api/v1/jobs`. The dashboard signs in with a session \
cookie; scripts and integrations send an API key as \
`Authorization: Bearer gk_...`. A key is either read-only (`read` scope) or \
may also change data (`write` scope), and each route below says which it \
needs. The Public routes and the sign-in routes take no credentials.

Public routes are rate limited per client address: past the limit they answer \
429 with a `Retry-After` header in seconds. Errors answer with a JSON body \
`{"detail": "..."}`, validation failures with 422 and a list of the fields \
at fault.

New to the API? Start with the guide: [API and embeds](/api-embed/).
"""

# Router slugs as the sidebar shows them: display name and a one-line
# description, sorted by display name in the export. A new router tag that
# is missing here fails test_openapi_export.
TAGS: dict[str, tuple[str, str]] = {
    "access-log": ("Access log", "Who opened which candidate's data, for audits."),
    "api-keys": ("API keys", "Create, rotate and revoke the keys that call this API."),
    "applications": (
        "Applications",
        "The pipeline: candidates, stages, notes, quizzes, interviews and their emails.",
    ),
    "auth": ("Authentication", "Sign up, sign in, two-factor and the signed-in account."),
    "company": ("Company settings", "Branding, settings, plan, logo and custom domain."),
    "dashboard": ("Activity and tasks", "The dashboard's activity log and manual tasks."),
    "email-templates": ("Email templates", "The emails candidates receive, per company."),
    "email-webhooks": (
        "Email provider events",
        "Bounce and complaint events the email provider posts back.",
    ),
    "health": ("Health", "Liveness and dependency checks for load balancers and monitoring."),
    "jobs": ("Jobs", "Create, publish and close roles, with quiz previews and stats."),
    "ops": (
        "Instance operator",
        "Tenant administration for the operator of a multi-company instance; "
        "everyone else gets a 404.",
    ),
    "public": (
        "Public: careers and candidates",
        "Careers pages, applying, the quiz, status pages and interview booking. No auth.",
    ),
    "questionnaires": ("Questionnaires", "Fixed sets of questions a job can use as its quiz."),
    "questions": ("Questions", "The company's own questions and the open question bank."),
    "review": (
        "Reviewer access",
        "What a reviewer account sees of the applications shared with it.",
    ),
    "scorecards": ("Scorecards", "Request, submit and decline interview scorecards."),
    "stats": ("Stats and reports", "Dashboard numbers, the roles board, reports and your queue."),
    "users": ("Team", "Members, invites, roles, and your own profile and availability."),
    "webhooks": ("Webhooks", "Outgoing event webhooks, their secrets and delivery history."),
}
UNTAGGED = "health"

# Sentence case for FastAPI's auto summaries ("List Api Keys" -> "List API
# keys"); SUMMARIES replaces the ones a plain recase leaves unclear. A route
# with its own summary= keeps it.
_WORDS = {
    "api": "API",
    "cv": "CV",
    "dsar": "DSAR",
    "google": "Google",
    "ics": "ICS",
    "mailjet": "Mailjet",
    "mfa": "MFA",
    "oidc": "OIDC",
    "tls": "TLS",
    "url": "URL",
}
SUMMARIES: dict[str, str] = {
    "application_cv_upload_url": "Get a link to upload a new CV",
    "application_status": "Application status page",
    "browse_bank": "Browse the question bank",
    "captcha_challenge": "Get a captcha challenge",
    "company_apply": "Apply to a job",
    "company_cv_upload_url": "Get a link to upload a CV",
    "company_job": "Job posting",
    "company_jobs_feed": "Jobs feed",
    "company_logo": "Company logo",
    "company_logo_immutable": "Company logo by digest",
    "company_page": "Careers page",
    "company_privacy_links": "Email fresh status links",
    "company_privacy_notice": "Privacy notice",
    "custom_domain_for_slug": "Custom domain for a company",
    "custom_domain_tls_ask": "Allow a TLS certificate for a custom domain",
    "cv_download": "Download the CV",
    "cv_download_url": "Get a CV download link",
    "deep_health": "Deep health check",
    "dsar_export": "Export a data subject's data",
    "google_callback": "Google sign-in callback",
    "google_signup": "Finish a Google signup",
    "google_signup_pending": "Pending Google signup",
    "google_start": "Start Google sign-in",
    "health": "Health check",
    "impersonate": "Impersonate a tenant user",
    "interview_book": "Book an interview",
    "interview_cancel": "Cancel an interview",
    "interview_context": "Interview booking page",
    "interview_invite_ics": "Interview calendar file",
    "interview_reschedule": "Reschedule an interview",
    "invite_info": "Invite details",
    "get_review_application": "Get a shared application",
    "join_invite": "Join a company with an invite",
    "list_review_applications": "List shared applications",
    "login": "Sign in",
    "logout": "Sign out",
    "mailjet_events": "Receive Mailjet events",
    "me": "Get the signed-in user",
    "mfa_confirm": "Confirm two-factor setup",
    "mfa_disable": "Turn off two-factor",
    "mfa_enrol": "Start two-factor setup",
    "mfa_verify": "Verify the second factor",
    "my_companies": "List my companies",
    "oidc_callback": "OIDC sign-in callback",
    "oidc_start": "Start OIDC sign-in",
    "providers": "Sign-in methods and limits",
    "queue": "Your queue",
    "quiz_answer": "Submit an answer",
    "quiz_events": "Report focus, paste and resize events",
    "quiz_match": "Count the questions a quiz can draw",
    "quiz_next": "Next quiz question",
    "quiz_practice": "Practice question",
    "quiz_request_extra_time": "Ask for extra time",
    "quiz_request_reissue": "Ask for a new quiz link",
    "quiz_state": "Quiz state",
    "register": "Sign up",
    "request_status_links": "Email fresh status links for an application",
    "resolve_custom_domain": "Resolve a custom domain",
    "review_cv_url": "Get a CV download link",
    "single_apply": "Apply to a job (single-company mode)",
    "single_company_job": "Job posting (single-company mode)",
    "single_company_page": "Careers page (single-company mode)",
    "single_cv_upload_url": "Get a link to upload a CV (single-company mode)",
    "single_jobs_feed": "Jobs feed (single-company mode)",
    "single_privacy_links": "Email fresh status links (single-company mode)",
    "single_privacy_notice": "Privacy notice (single-company mode)",
    "stats_board": "Open roles board",
    "stats_overview": "Dashboard overview",
    "stats_reports": "Reports",
    "today": "Today's interviews",
    "unlink_sign_in_method": "Unlink a sign-in method",
}


def api_version(release: dict[str, Any] | None) -> str:
    """The reference's info.version for a docs release record.

    A release build reads the bare version; a build from main says it is main
    after that release, so nobody reads main's reference as the last release.
    Mirrors apiVersion in docs/site/src/lib/release-label.mjs.
    """
    if not release:
        return str(Settings.model_fields["version"].default)
    version = str(release["version"])
    return f"main after v{version}" if release.get("channel") == "main" else version


def _read_release() -> dict[str, Any] | None:
    if not RELEASE.exists():
        return None
    data: dict[str, Any] = json.loads(RELEASE.read_text(encoding="utf-8"))
    return data


def build_schema() -> dict[str, Any]:
    """The community edition's schema, stable across machines.

    The version comes from the docs release record (the code default without
    one) rather than the environment, so a deployment's GANEK_VERSION cannot
    make the committed file look stale; the hosted edition adds ee/ billing
    routes that the public reference leaves out.
    """
    if settings.edition != "community":
        raise RuntimeError("export the schema from the community edition (GANEK_EDITION unset)")
    from app.main import app

    schema = copy.deepcopy(app.openapi())
    schema["info"]["version"] = api_version(_read_release())
    schema["servers"] = copy.deepcopy(SERVERS)
    schema["info"]["title"] = TITLE
    schema["info"]["description"] = DESCRIPTION
    traits = _route_traits(app)
    annotate_errors(schema, traits)
    name_operations(schema, traits)
    collapse_nullable(schema)
    _sort_enums(schema)
    return schema


class RouteTraits:
    """What the export reads off a route's dependencies, beyond what FastAPI
    puts in the schema itself (security comes from the Security markers in
    app.core.tenancy)."""

    def __init__(
        self,
        *,
        rate_limited: bool = False,
        resolves_company: bool = False,
        name: str = "",
        own_summary: bool = False,
    ) -> None:
        self.rate_limited = rate_limited
        self.resolves_company = resolves_company
        self.name = name
        self.own_summary = own_summary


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
            name=route.name,
            own_summary=route.summary is not None,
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


def summary_for(name: str) -> str:
    """A readable title for a route without its own summary=."""
    if name in SUMMARIES:
        return SUMMARIES[name]
    words = [_WORDS.get(word, word) for word in name.split("_")]
    return " ".join([words[0][:1].upper() + words[0][1:], *words[1:]])


def name_operations(schema: dict[str, Any], traits: dict[tuple[str, str], RouteTraits]) -> None:
    """Sentence-case summaries and named, described, sorted tags."""
    for path, item in schema["paths"].items():
        for method, operation in item.items():
            if method not in _METHODS:
                continue
            found = traits.get((method, path), RouteTraits())
            if found.name and not found.own_summary:
                operation["summary"] = summary_for(found.name)
            tags = operation.get("tags") or [UNTAGGED]
            operation["tags"] = [TAGS[tag][0] if tag in TAGS else tag for tag in tags]
    used = {
        tag
        for item in schema["paths"].values()
        for method, operation in item.items()
        if method in _METHODS
        for tag in operation["tags"]
    }
    schema["tags"] = [
        {"name": name, "description": description}
        for name, description in sorted(TAGS.values(), key=lambda tag: tag[0].lower())
        if name in used
    ]


def _is_null(node: Any) -> bool:
    return isinstance(node, dict) and node == {"type": "null"}


def collapse_nullable(node: Any) -> None:
    """``anyOf: [T, {type: null}]`` (pydantic's ``T | None``) becomes T with
    ``nullable: true``, which the reference renders as one type with a
    nullable tag instead of two "Any of" tabs. A wider union keeps its other
    options and gets the same tag."""
    if isinstance(node, dict):
        options = node.get("anyOf")
        if isinstance(options, list) and any(map(_is_null, options)):
            rest = [option for option in options if not _is_null(option)]
            if len(rest) == 1:
                del node["anyOf"]
                for key, value in rest[0].items():
                    node.setdefault(key, value)
            else:
                node["anyOf"] = rest
            node["nullable"] = True
        for value in node.values():
            collapse_nullable(value)
    elif isinstance(node, list):
        for value in node:
            collapse_nullable(value)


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
