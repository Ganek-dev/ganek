"""The template renderer behind the templated candidate mails: built-in
templates reproduce the designed emails, placeholders resolve from the
sender's context, HTML escapes what text keeps raw, and validation names
unknown placeholders. Pure, no database."""

from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from app.services.email_frame import NEUTRAL_BAR
from app.services.email_render import (
    BUILTIN,
    KINDS,
    PLACEHOLDERS,
    Template,
    TemplateError,
    TemplateSyntaxError,
    assessment_duration,
    assessment_minutes,
    placeholder_values,
    render,
    render_message,
    validate,
)

EXPIRES = datetime(2026, 7, 31, 12, 0, tzinfo=UTC)

REJECTION_CTX: dict[str, Any] = {
    "candidate_name": "Marta Vidal",
    "job_title": "Senior Frontend Engineer",
    "company_name": "ACME Ganek",
    "careers_url": "https://jobs.example.com/",
    "completed_assessment": True,
    "controller_name": None,
    "privacy_url": None,
}

INVITE_CTX: dict[str, Any] = {
    "candidate_name": "Marta Vidal",
    "job_title": "Senior Frontend Engineer",
    "company_name": "ACME Ganek",
    "brand_primary": "#3d5afe",
    "quiz_url": "https://jobs.example.com/quiz/tok123",
    "question_count": 12,
    "seconds_per_question": 25,
    "expires_at": EXPIRES,
    "controller_name": None,
    "privacy_url": None,
}


def _reminder_ctx(days_left: int) -> dict[str, Any]:
    return {
        "candidate_name": "Marta Vidal",
        "job_title": "Senior Frontend Engineer",
        "company_name": "ACME Ganek",
        "brand_primary": None,
        "quiz_url": "https://jobs.example.com/quiz/tok123",
        "expires_at": EXPIRES,
        "days_left": days_left,
        "controller_name": None,
        "privacy_url": None,
    }


def _advance_ctx(status_url: str | None) -> dict[str, Any]:
    return {
        "candidate_name": "Marta Vidal",
        "job_title": "Senior Frontend Engineer",
        "company_name": "ACME Ganek",
        "brand_primary": "#3d5afe",
        "status_url": status_url,
        "controller_name": None,
        "privacy_url": None,
    }


def test_builtin_rejection_matches_the_designed_email() -> None:
    r = render("rejection", BUILTIN["rejection"], REJECTION_CTX)
    assert r.subject == "Your application to ACME Ganek"
    assert r.text.startswith(
        "Thank you, Marta Vidal\n\nWe've finished reviewing applications for Senior Frontend "
        "Engineer, and we won't be moving forward with yours this time.\n\nWe were glad you "
        "took the time to complete the assessment - a real person reviewed it, not a filter."
        "\n\nWe'd genuinely welcome another application for a future role.\n\n"
        "See open positions: https://jobs.example.com/\n\n"
        "All the best,\nThe ACME Ganek hiring team\n"
    )
    assert "Thank you, Marta Vidal</h1>" in r.html
    # the designed emails bold the job title; a template cannot lose that
    assert '<b style="font-weight: 600;">Senior Frontend Engineer</b>' in r.html
    assert NEUTRAL_BAR in r.html
    assert "See open positions</a>" in r.html
    assert r.html.index("See open positions</a>") < r.html.index("All the best,")


def test_assessment_thanks_is_empty_without_an_attempt() -> None:
    r = render("rejection", BUILTIN["rejection"], {**REJECTION_CTX, "completed_assessment": False})
    assert "a real person reviewed it" not in r.text
    # the thanks line sits on its own paragraph, so an empty one leaves no gap
    assert (
        "moving forward with yours this time.\n\nWe'd genuinely welcome another application"
        in r.text
    )
    assert "\n\n\n" not in r.text
    # ...and no empty paragraph in the HTML part: the refusal is followed by the invitation
    assert (
        r.html.count("<p ")
        == render(
            "rejection", BUILTIN["rejection"], {**REJECTION_CTX, "completed_assessment": True}
        ).html.count("<p ")
        - 1
    )


def test_builtin_rejection_makes_no_claim_about_the_round() -> None:
    # sent to every rejected candidate, whatever the score: no invented claims
    for completed in (True, False):
        r = render(
            "rejection", BUILTIN["rejection"], {**REJECTION_CTX, "completed_assessment": completed}
        )
        for part in (r.text, r.html, r.body):
            assert "competitive" not in part
            assert " close" not in part
            assert "\u2013" not in part and "\u2014" not in part


@pytest.mark.parametrize(
    ("days_left", "subject", "heading"),
    [
        (0, "Your assessment link expires today", "Still in - last day"),
        (1, "Your assessment link expires in 1 day", "Still in - 1 day left"),
        (3, "Your assessment link expires in 3 days", "Still in - 3 days left"),
    ],
)
def test_reminder_phrases(days_left: int, subject: str, heading: str) -> None:
    r = render("quiz_reminder", BUILTIN["quiz_reminder"], _reminder_ctx(days_left))
    assert r.subject == subject
    assert r.text.startswith(heading + "\n\n")
    assert "The link stops working after Fri, Jul 31." in r.text
    assert "Take it now: https://jobs.example.com/quiz/tok123" in r.text
    assert f"{heading}</h1>" in r.html


def test_invite_action_block_lists_details_and_link() -> None:
    r = render("quiz_invite", BUILTIN["quiz_invite"], INVITE_CTX)
    assert r.subject == "Your ACME Ganek assessment - one step left"
    assert r.text.startswith(
        "One step left, Marta Vidal\n\nThanks for applying to Senior Frontend Engineer."
    )
    assert "  12  questions, single choice" in r.text
    assert "25s" in r.text
    assert "one attempt" in r.text
    assert "Start the assessment: https://jobs.example.com/quiz/tok123" in r.text
    assert "Link valid until Fri, Jul 31" in r.text
    assert "#3d5afe" in r.html
    assert "Start the assessment</a>" in r.html
    assert '<b style="font-weight: 600;">Senior Frontend Engineer</b>' in r.html


@pytest.mark.parametrize(
    ("count", "seconds", "minutes", "phrase"),
    [
        (8, 20, 3, "about 3 minutes"),
        (12, 25, 5, "about 5 minutes"),
        (2, 20, 1, "about 1 minute"),
        (3, 20, 1, "about 1 minute"),
        (8, None, None, "a few minutes"),
        (0, 20, None, "a few minutes"),
    ],
)
def test_assessment_duration_is_questions_times_seconds_rounded_up(
    count: int, seconds: int | None, minutes: int | None, phrase: str
) -> None:
    assert assessment_minutes(count, seconds) == minutes
    assert assessment_duration(count, seconds) == phrase


def test_invite_and_reminder_print_the_computed_duration() -> None:
    invite = render(
        "quiz_invite",
        BUILTIN["quiz_invite"],
        {**INVITE_CTX, "question_count": 8, "seconds_per_question": 20},
    )
    assert "one attempt - set aside about 3 minutes" in invite.text
    assert "one attempt - set aside about 3 minutes" in invite.html
    reminder = render(
        "quiz_reminder",
        BUILTIN["quiz_reminder"],
        {**_reminder_ctx(3), "question_count": 8, "seconds_per_question": 20},
    )
    assert "It takes about 3 minutes." in reminder.text
    assert "It takes about 3 minutes." in reminder.html
    assert "Take it now - ~3 min</a>" in reminder.html
    for r in (invite, reminder):
        assert "10 min" not in r.text
        assert "10 min" not in r.html


def test_reminder_without_a_fixed_limit_names_no_number() -> None:
    # a reminder queued before the duration existed has neither number
    r = render("quiz_reminder", BUILTIN["quiz_reminder"], _reminder_ctx(3))
    assert "It takes a few minutes." in r.text
    assert "Take it now</a>" in r.html
    assert "~" not in r.text


def test_assessment_duration_is_a_placeholder_of_both_quiz_mails() -> None:
    assert "assessment_duration" in PLACEHOLDERS["quiz_invite"]
    assert "assessment_duration" in PLACEHOLDERS["quiz_reminder"]
    validate("quiz_reminder", "S", "It takes {{assessment_duration}}.")
    r = render(
        "quiz_invite",
        Template("{{assessment_duration}}", "Head\n\nAllow {{assessment_duration}}."),
        {**INVITE_CTX, "question_count": 8, "seconds_per_question": 20},
    )
    assert r.subject == "about 3 minutes"
    assert "Allow about 3 minutes." in r.text


def test_no_hard_coded_assessment_length_left_in_the_email_services() -> None:
    services = Path(__file__).resolve().parents[1] / "app" / "services"
    for path in sorted(services.glob("email*.py")):
        assert "10 minutes" not in path.read_text(), path.name
        assert "10 min" not in path.read_text(), path.name


def test_invite_omits_the_timer_row_without_a_limit() -> None:
    r = render("quiz_invite", BUILTIN["quiz_invite"], {**INVITE_CTX, "seconds_per_question": None})
    assert "per question" not in r.text
    assert "per question" not in r.html


def test_stage_advance_links_the_status_page_only_when_given() -> None:
    with_link = render(
        "stage_advance", BUILTIN["stage_advance"], _advance_ctx("https://jobs.example.com/s/tok")
    )
    assert "See where your application stands: https://jobs.example.com/s/tok" in with_link.text
    assert 'href="https://jobs.example.com/s/tok"' in with_link.html
    without = render("stage_advance", BUILTIN["stage_advance"], _advance_ctx(None))
    assert "See where your application stands" not in without.text
    for r in (with_link, without):
        assert r.subject == "Next step: interviews at ACME Ganek"
        assert r.text.endswith("Looking forward to it,\nThe ACME Ganek hiring team\n")
        assert "Good news, Marta Vidal - let's talk</h1>" in r.html


@pytest.mark.parametrize("kind", ["application_received", "stage_advance", "rejection"])
def test_status_link_reads_at_a_glance_in_every_candidate_mail(kind: str) -> None:
    """Card "Status links: recovery for closed applications": the link is a
    readable sentence at 13.5px in AA zinc-600, not 11px #a1a1aa monospace,
    and the rejection mail carries it too."""
    base = {"application_received": INVITE_CTX, "stage_advance": _advance_ctx(None)}.get(
        kind, REJECTION_CTX
    )
    url = "https://jobs.example.com/application/tok"
    r = render(kind, BUILTIN[kind], {**base, "status_url": url})
    assert f"See where your application stands: {url}" in r.text
    assert f'href="{url}" style="color: #52525b;' in r.html
    assert "See where your application stands</a>" in r.html
    assert "font-size: 13.5px" in r.html
    for stale in ('style="color: #a1a1aa', "font-size: 11px", "application status</a>"):
        assert stale not in r.html


def test_rejection_without_a_status_link_is_unchanged() -> None:
    r = render("rejection", BUILTIN["rejection"], {**REJECTION_CTX, "completed_assessment": False})
    assert "See where your application stands" not in r.text
    assert r.text.endswith("All the best,\nThe ACME Ganek hiring team\n")


def test_values_are_html_escaped_and_text_kept_raw() -> None:
    r = render(
        "rejection",
        BUILTIN["rejection"],
        {**REJECTION_CTX, "candidate_name": "Marta <b>Vidal</b> & Co"},
    )
    assert "Marta <b>Vidal</b> & Co" in r.text
    assert "Marta &lt;b&gt;Vidal&lt;/b&gt; &amp; Co" in r.html
    assert "<b>Vidal" not in r.html
    # literal template text escapes too: a template is plain text, never markup
    r = render(
        "rejection",
        Template("S", "Head\n\n<i>{{job_title}}</i> & {{company_name}}"),
        {**REJECTION_CTX, "job_title": "C++ & <Go>", "company_name": "A&B <Co>"},
    )
    assert "<i>C++ & <Go></i> & A&B <Co>" in r.text
    bold = '<b style="font-weight: 600;">C++ &amp; &lt;Go&gt;</b>'
    assert f"&lt;i&gt;{bold}&lt;/i&gt; &amp; A&amp;B &lt;Co&gt;" in r.html


def test_single_line_breaks_become_br_and_empty_paragraphs_drop() -> None:
    template = Template("S", "Head\n\nLine one\nline two\n\n{{assessment_thanks}}\n\nEnd")
    r = render("rejection", template, {**REJECTION_CTX, "completed_assessment": False})
    assert "Line one<br>line two" in r.html
    assert r.text.startswith("Head\n\nLine one\nline two\n\nEnd\n\nSee open positions: ")
    assert "\n\n\n" not in r.text


def test_privacy_text_and_controller_reach_both_parts() -> None:
    r = render(
        "rejection",
        BUILTIN["rejection"],
        {
            **REJECTION_CTX,
            "controller_name": "ACME Ganek Sp. z o.o.",
            "privacy_url": "https://jobs.example.com/c/acme/privacy",
        },
    )
    assert "Privacy & your data: https://jobs.example.com/c/acme/privacy" in r.text
    assert "Sent by Ganek on behalf of ACME Ganek Sp. z o.o." in r.html


def test_validate_rejects_unknown_placeholders() -> None:
    with pytest.raises(TemplateError) as info:
        validate("rejection", "Hi {{nope}}", "x {{candidate_name}} {{other}} {{nope}}")
    assert info.value.placeholders == ["nope", "other"]


@pytest.mark.parametrize("kind", KINDS)
def test_validate_accepts_every_documented_placeholder(kind: str) -> None:
    validate(kind, "S", " ".join("{{" + name + "}}" for name in PLACEHOLDERS[kind]))


@pytest.mark.parametrize(
    ("subject", "body", "message"),
    [
        (
            "Hi",
            "{{job_title Thank you",
            "Unclosed placeholder in the body near {{job_title",
        ),
        ("About {{job_title ", "Body", "Unclosed placeholder in the subject near {{job_title"),
        ("Hi", "Thanks for applying }} today", "Stray }} in the body near applying }}"),
        ("Hi", "Lone }}", "Stray }} in the body near Lone }}"),
        ("Hi", "{{candidate_name}} and {{company_name}", "Unclosed placeholder in the body near"),
        ("Hi", "{{ {{job_title}}", "Unclosed placeholder in the body near {{"),
    ],
)
def test_validate_rejects_stray_braces(subject: str, body: str, message: str) -> None:
    with pytest.raises(TemplateSyntaxError) as info:
        validate("rejection", subject, body)
    assert info.value.message.startswith(message)


def test_validate_stray_braces_before_unknown_names() -> None:
    with pytest.raises(TemplateSyntaxError):
        validate("rejection", "Hi {{nope}}", "{{job_title")


def test_validate_accepts_complete_placeholders_with_spaces() -> None:
    validate(
        "rejection", "{{ job_title }} at {{company_name}}", "Hi {{candidate_name}},\n\nThanks."
    )


def test_validate_unknown_kind() -> None:
    with pytest.raises(ValueError, match="kind"):
        validate("message", "S", "B")


def test_rendered_body_is_the_paragraphs_before_the_action_block() -> None:
    ctx = {**REJECTION_CTX, "completed_assessment": False}
    rendered = render("rejection", BUILTIN["rejection"], ctx)
    assert rendered.body == (
        "Thank you, Marta Vidal\n"
        "\n"
        "We've finished reviewing applications for Senior Frontend Engineer, and we won't be "
        "moving forward with yours this time.\n"
        "\n"
        "We'd genuinely welcome another application for a future role."
    )
    assert rendered.text.startswith(rendered.body + "\n\nSee open positions:")


def test_literal_render_keeps_braces_and_escapes_html() -> None:
    template = Template(
        subject="Hi {{candidate_name}} & co", body="Line <b>one</b>\n\n{{job_title}} stays"
    )
    rendered = render("stage_advance", template, _advance_ctx("https://s/x"), literal=True)
    assert rendered.subject == "Hi {{candidate_name}} & co"
    assert rendered.body == "Line <b>one</b>\n\n{{job_title}} stays"
    assert "<h1" in rendered.html and "Line &lt;b&gt;one&lt;/b&gt;</h1>" in rendered.html
    assert "{{job_title}} stays</p>" in rendered.html
    assert (
        "Looking forward to it," in rendered.text
        and "See where your application stands" in rendered.html
    )


def test_render_message_is_the_neutral_card_without_an_action_block() -> None:
    rendered = render_message(
        "Quick question",
        "Hi Jane,\n\nCould you send your portfolio?",
        {"company_name": "Acme", "controller_name": None, "privacy_url": "https://x/privacy"},
    )
    assert rendered.subject == "Quick question"
    assert rendered.body == "Hi Jane,\n\nCould you send your portfolio?"
    assert rendered.text == (
        "Hi Jane,\n\nCould you send your portfolio?\n\n- Acme\n\n"
        "Privacy & your data: https://x/privacy\n"
    )
    assert "<h1" not in rendered.html
    assert "See open positions" not in rendered.html and "Start the assessment" not in rendered.html
    assert NEUTRAL_BAR in rendered.html and "privacy notice" in rendered.html
    assert "Could you send your portfolio?</p>" in rendered.html


RECEIVED_CTX: dict[str, Any] = {
    "candidate_name": "Marta Vidal",
    "job_title": "Senior Frontend Engineer",
    "company_name": "ACME Ganek",
    "controller_name": None,
    "privacy_url": "https://jobs.example.com/c/acme/privacy",
}


def test_application_received_builtin_is_the_neutral_card_with_a_signoff() -> None:
    rendered = render("application_received", BUILTIN["application_received"], RECEIVED_CTX)
    assert rendered.subject == "Application received - Senior Frontend Engineer at ACME Ganek"
    assert rendered.body == (
        "Hi Marta Vidal,\n"
        "\n"
        "Thanks for applying for the Senior Frontend Engineer position at ACME Ganek. "
        "Your application was received; the team will review it and get back to you."
    )
    assert rendered.text == (
        rendered.body + "\n\nThanks again,\nThe ACME Ganek hiring team\n\n"
        "Privacy & your data: https://jobs.example.com/c/acme/privacy\n"
    )
    assert "Hi Marta Vidal,</h1>" in rendered.html
    assert '<b style="font-weight: 600;">Senior Frontend Engineer</b>' in rendered.html
    assert NEUTRAL_BAR in rendered.html and "privacy notice" in rendered.html
    assert "The ACME Ganek hiring team" in rendered.html
    for action in (
        "Start the assessment",
        "See open positions",
        "See where your application stands",
    ):
        assert action not in rendered.html


def test_application_received_ignores_a_brand_color() -> None:
    """Neutral like the rejection: the confirmation never wears the brand bar."""
    branded = render(
        "application_received",
        BUILTIN["application_received"],
        {**RECEIVED_CTX, "brand_primary": "#3d5afe"},
    )
    assert "#3d5afe" not in branded.html


def test_application_received_takes_only_the_common_placeholders() -> None:
    with pytest.raises(TemplateError) as info:
        validate("application_received", "Hi", "{{quiz_url}} {{assessment_thanks}}")
    assert info.value.placeholders == ["assessment_thanks", "quiz_url"]


def test_placeholder_values_match_what_the_render_substitutes() -> None:
    """The editor's chip examples come from here: every placeholder of the
    kind, with the value the rendered email shows."""
    values = placeholder_values("quiz_invite", INVITE_CTX)
    assert set(values) == set(PLACEHOLDERS["quiz_invite"])
    assert values["candidate_first_name"] == "Marta"
    assert values["question_count"] == "12"
    assert values["time_per_question"] == "25s"
    assert values["valid_until"] == "Fri, Jul 31"
    tokens = " ".join(f"{{{{{name}}}}}" for name in PLACEHOLDERS["quiz_invite"])
    rendered = render("quiz_invite", Template(subject="s", body=tokens), INVITE_CTX)
    assert rendered.body == " ".join(values[name] for name in PLACEHOLDERS["quiz_invite"])
    assert set(placeholder_values("rejection", REJECTION_CTX)) == set(PLACEHOLDERS["rejection"])
    with pytest.raises(ValueError, match="unknown email kind"):
        placeholder_values("nope", REJECTION_CTX)
