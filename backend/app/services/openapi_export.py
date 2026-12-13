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
import re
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
is relative to your own instance, for example \
`https://ganek.example.com/api/v1/jobs`. The dashboard signs in with a session \
cookie; scripts and integrations send an API key as \
`Authorization: Bearer gk_...`. A key is either read-only (`read` scope) or \
may also change data (`write` scope), and each operation page names the \
scope it needs. The Public routes and the sign-in routes take no credentials.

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


# Query and path parameters as the reference describes them, by name; a
# route's own description= wins. PARAMETERS_AT overrides a name under a path
# prefix where the same name means something else. A parameter left without
# a description fails test_openapi_export.
PARAMETERS: dict[str, str] = {
    "action": "Only entries of this action, for example `cv_download`.",
    "actor_user_id": "Only entries made by this team member.",
    "api_key_id": "Only entries made with this API key.",
    "application_id": "The application's id.",
    "blocked": (
        "`true` lists only the questions this company blocked, `false` only the ones "
        "still served; omitted, both."
    ),
    "candidate": "Only entries about candidates whose name or email contains this text.",
    "company_id": "The company's id.",
    "date_from": "Only entries on or after this day (UTC).",
    "date_to": "Only entries on or before this day (UTC).",
    "delivery_id": "The delivery's id, from the endpoint's delivery history.",
    "difficulty": "Only questions at this difficulty, from 1 (easiest) to 5.",
    "digest": "The logo's content digest, as the careers page links it.",
    "domain": "The host name a TLS certificate is asked for.",
    "email_id": "The scheduled email's id.",
    "endpoint_id": "The webhook endpoint's id.",
    "flagged": (
        "`true` lists only applications whose latest quiz has integrity flags, "
        "`false` only those without."
    ),
    "format": "The file format.",
    "host": "The host name to look up, without scheme or port.",
    "ids": "Comma-separated application ids: export only this selection.",
    "include_done": "Also list the tasks already marked done.",
    "invite": "A team invite token to accept once signed in.",
    "invite_id": "The invite's id.",
    "job_id": "Only applications for this job.",
    "job_slug": "The job's slug, as in its careers page URL.",
    "key_id": "The API key's id.",
    "kind": "Which candidate email to preview.",
    "limit": "The most rows to return.",
    "method": "The sign-in method to unlink.",
    "next": (
        "Where to land after signing in: only a same-site `/invite/<token>` path, "
        "anything else is dropped."
    ),
    "note_id": "The note's id.",
    "offset": "Rows to skip, for paging.",
    "period": "The window the report covers: the last 30 or 90 days, 12 months, or all time.",
    "preview": (
        "A recruiter preview token: shows the job before it is published. A view made "
        "with it is not counted."
    ),
    "q": "Search candidate names and emails (contains, case-insensitive).",
    "question_id": "The question's id.",
    "questionnaire_id": "The questionnaire's id.",
    "quiz": (
        "Only applications whose latest quiz is in this state: `none` means no quiz was "
        "sent, and a pending link past its expiry counts as `expired`."
    ),
    "score_min": "Only applications whose latest quiz scored at least this percent.",
    "scorecard_id": "The scorecard's id.",
    "screening": (
        "Only applications whose screening answers all `match`, include a `mismatch`, "
        "or left a question `unanswered`."
    ),
    "since_days": "Only applications received within this many days.",
    "slug": "The company's slug, as in its careers page URL.",
    "sort": "Row order: by date applied, name, quiz score or time in the current stage.",
    "source": (
        "Only applications from this source; `direct` also matches applications "
        "without a recorded source."
    ),
    "stage": "Only applications in this stage.",
    "state": (
        "`open` lists the scorecards still waiting on you, `all` also the ones "
        "submitted, declined or dismissed."
    ),
    "status_filter": "Only jobs with this status.",
    "tag": "Only questions with this tag.",
    "task_id": "The task's id.",
    "template_id": "The email template's id.",
    "token": "The token from the candidate's link.",
    "tz": (
        "The IANA time zone the day is counted in, for example `Europe/Berlin`; an "
        "unknown zone falls back to UTC."
    ),
    "user_id": "The team member's id.",
    "waiting": "Only applications waiting on the `team` or on the `candidate`.",
}
PARAMETERS_AT: dict[tuple[str, str], str] = {
    ("/api/v1/access-log", "application_id"): "Only entries about this application.",
    ("/api/v1/access-log", "limit"): "Rows per page, from 1 to 200.",
    ("/api/v1/access-log/export", "format"): "The file format: CSV.",
    ("/api/v1/activity", "limit"): "How many of the newest entries to return.",
    ("/api/v1/applications/export", "format"): "The file format: CSV or JSON.",
    ("/api/v1/applications/{application_id}/email-preview", "template_id"): (
        "The template to render: omitted, the default for this kind; `builtin`, "
        "the Ganek default; or a template id."
    ),
    ("/api/v1/applications", "limit"): "Rows per page, from 1 to 200.",
    ("/api/v1/public/applications/", "token"): "The token from the candidate's status page link.",
    ("/api/v1/public/interviews/", "token"): "The token from the candidate's interview link.",
    ("/api/v1/public/invites/", "token"): "The team invite token from the invite email.",
    ("/api/v1/public/quiz/", "token"): "The token from the candidate's quiz link.",
    ("/api/v1/questions/bank", "limit"): "Rows per page, from 1 to 200.",
    ("/api/v1/questions/bank", "q"): "Search the question text (contains, case-insensitive).",
    ("/api/v1/stats/reports", "job_id"): "Report on this job only.",
}

# The few optional parameters the reference's code samples fill in, by exact
# path. The docs site (patched starlight-openapi) leaves every other optional
# parameter out of a sample, so a pasted call is not narrowed by filters that
# only took an enum's first value.
PARAMETER_EXAMPLES: dict[tuple[str, str], Any] = {
    ("/api/v1/applications", "limit"): 20,
    ("/api/v1/applications/export", "format"): "csv",
}

# The plain name the reference shows for each security scheme, as
# x-displayName: the keys stay code-like because OpenAPI only allows letters,
# digits, "." "-" and "_" in them, and the docs site (patched
# starlight-openapi) prints the name in their place, in the Authentication
# section and in every operation's Authorizations list.
SCHEME_NAMES = {"apiKey": "API key", "session": "Session cookie", "webhookSecret": "Webhook secret"}
DISPLAY_NAME = "x-displayName"

# Model names as captions: "WebhookEndpointOut" reads "Webhook endpoint".
# TITLES replaces the ones a plain split leaves unclear.
TITLES: dict[str, str] = {
    "Body_upload_logo_api_v1_company_logo_post": "Logo upload",
    "CohortKpis": "Cohort KPIs",
    "SignInMethod": "Sign-in method",
}
_TITLE_WORDS = {**_WORDS, "http": "HTTP"}
_CAMEL = re.compile(r"[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+")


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
    describe_parameters(schema)
    sample_parameters(schema)
    name_schemes(schema)
    readable_titles(schema)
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


def _operations(schema: dict[str, Any]) -> Iterator[tuple[str, dict[str, Any]]]:
    for path, item in schema["paths"].items():
        for method, operation in item.items():
            if method in _METHODS:
                yield path, operation


def parameter_description(path: str, name: str) -> str | None:
    """The reference text for a parameter without its own description=."""
    for (prefix, at_name), description in PARAMETERS_AT.items():
        if at_name == name and (
            path == prefix or (prefix.endswith("/") and path.startswith(prefix))
        ):
            return description
    return PARAMETERS.get(name)


def describe_parameters(schema: dict[str, Any]) -> None:
    """Gives every query and path parameter a sentence, from PARAMETERS."""
    for path, operation in _operations(schema):
        for parameter in operation.get("parameters", []):
            if not parameter.get("description"):
                description = parameter_description(path, parameter["name"])
                if description:
                    parameter["description"] = description


def sample_parameters(schema: dict[str, Any]) -> None:
    """Sets the example a code sample uses, from PARAMETER_EXAMPLES."""
    for path, operation in _operations(schema):
        for parameter in operation.get("parameters", []):
            example = PARAMETER_EXAMPLES.get((path, parameter["name"]))
            if example is not None:
                parameter["example"] = example


def name_schemes(schema: dict[str, Any]) -> None:
    """Gives each security scheme its plain name, from SCHEME_NAMES."""
    for key, scheme in schema.get("components", {}).get("securitySchemes", {}).items():
        name = SCHEME_NAMES.get(key)
        if name:
            scheme[DISPLAY_NAME] = name


def model_title(name: str) -> str:
    """A caption for a model name: words split, an Out suffix dropped."""
    if name in TITLES:
        return TITLES[name]
    words = _CAMEL.findall(name)
    if len(words) > 1 and words[-1] == "Out":
        words = words[:-1]
    text = " ".join(_TITLE_WORDS.get(word.lower(), word.lower()) for word in words)
    return text[:1].upper() + text[1:]


def _auto_titles(name: str) -> set[str]:
    # pydantic and FastAPI title a field or parameter from its name
    return {name.title().replace("_", " "), " ".join(w.capitalize() for w in name.split("_"))}


def _drop_auto_property_titles(node: Any) -> None:
    if isinstance(node, dict):
        properties = node.get("properties")
        if isinstance(properties, dict):
            for key, prop in properties.items():
                if isinstance(prop, dict) and prop.get("title") in _auto_titles(key):
                    del prop["title"]
        for value in node.values():
            _drop_auto_property_titles(value)
    elif isinstance(node, list):
        for value in node:
            _drop_auto_property_titles(value)


def readable_titles(schema: dict[str, Any]) -> None:
    """The captions the reference prints next to a type read as English.

    FastAPI titles an inline response "Response List Webhooks Api V1 Webhooks
    Get" and every field and parameter with its own name in title case
    ("Since Days"); models carry their class name. Responses take the
    operation summary, name-only titles go, and model names are split."""
    for _path, operation in _operations(schema):
        for parameter in operation.get("parameters", []):
            param_schema = parameter.get("schema", {})
            if param_schema.get("title") in _auto_titles(parameter["name"]):
                del param_schema["title"]
        for response in operation.get("responses", {}).values():
            for media in response.get("content", {}).values():
                body = media.get("schema", {})
                if str(body.get("title", "")).startswith("Response "):
                    body["title"] = operation["summary"]
    models = schema.get("components", {}).get("schemas", {})
    for name, model in models.items():
        if model.get("title") == name:
            model["title"] = model_title(name)
    _drop_auto_property_titles(models)
    _drop_auto_property_titles(schema["paths"])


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
