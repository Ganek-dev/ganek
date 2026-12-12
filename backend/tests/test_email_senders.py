"""Interview mails that carry a calendar part (pure: the provider is faked)."""

from datetime import UTC, datetime

import pytest

from app.core.config import settings
from app.services import email as email_service
from app.services import email_providers as providers

START = datetime(2026, 11, 16, 9, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def _frozen_year(monkeypatch: pytest.MonkeyPatch) -> None:
    # mails add the year to dates outside the current one: pin "now" to
    # START's year so these assertions do not age
    monkeypatch.setattr(email_service, "_now", lambda: datetime(2026, 11, 1, tzinfo=UTC))


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch) -> list[providers.OutboundMessage]:
    captured: list[providers.OutboundMessage] = []

    class Capture:
        name = "capture"

        def configured(self) -> bool:
            return True

        def send(self, message: providers.OutboundMessage) -> None:
            captured.append(message)

    monkeypatch.setattr(settings, "smtp_host", "mail.example.com")
    monkeypatch.setattr(settings, "email_from", "no-reply@acme.example")
    monkeypatch.setattr(providers, "current", lambda: Capture())
    return captured


def _confirmed(**overrides: object) -> None:
    kwargs: dict[str, object] = {
        "to": "jane@example.com",
        "ref": "app-1",
        "candidate_name": "Jane Applicant",
        "interviewer_name": "Erika",
        "job_title": "Backend Engineer",
        "company_name": "Acme",
        "title": "Hiring manager interview",
        "description": "Your work, our stack.",
        "start": START,
        "duration_minutes": 45,
        "timezone": "Europe/Berlin",
        "location": "https://teams.example/room-2",
        "uid": "interview-abc@ganek",
        "sequence": 0,
        "booking_url": "https://jobs.acme.example/interview/tok",
        "interviewer_email": "erika@acme.example",
        "rescheduled": False,
        "brand_primary": None,
    }
    kwargs.update(overrides)
    email_service.send_interview_confirmed(**kwargs)  # type: ignore[arg-type]


def _scheduled(**overrides: object) -> None:
    kwargs: dict[str, object] = {
        "to": "erika@acme.example",
        "ref": "app-1",
        "candidate_name": "Jane Applicant",
        "candidate_email": "jane@example.com",
        "interviewer_name": "Erika",
        "job_title": "Backend Engineer",
        "company_name": "Acme",
        "title": "Hiring manager interview",
        "description": "",
        "start": START,
        "duration_minutes": 45,
        "timezone": "Europe/Berlin",
        "location": "Room 2",
        "uid": "interview-abc@ganek",
        "sequence": 2,
        "applicant_url": "https://jobs.acme.example/admin/applicants?selected=app-1",
        "rescheduled": True,
    }
    kwargs.update(overrides)
    email_service.send_interview_scheduled(**kwargs)  # type: ignore[arg-type]


def _ics_lines(message: providers.OutboundMessage) -> list[str]:
    assert message.calendar is not None
    return message.calendar.content.replace("\r\n ", "")[:-2].split("\r\n")


def test_interview_confirmed_carries_request_part(sent: list[providers.OutboundMessage]) -> None:
    _confirmed()
    message = sent[0]
    assert message.subject == "Confirmed: your interview for Backend Engineer at Acme"
    assert "Mon, Nov 16 · 10:00" in message.text  # Europe/Berlin
    assert "https://teams.example/room-2" in message.text
    assert "https://jobs.acme.example/interview/tok" in message.text
    assert message.calendar is not None
    assert message.calendar.method == "REQUEST"
    lines = _ics_lines(message)
    assert "UID:interview-abc@ganek" in lines
    assert "SEQUENCE:0" in lines
    assert "SUMMARY:Hiring manager interview - Backend Engineer at Acme" in lines
    assert "LOCATION:https://teams.example/room-2" in lines
    assert "URL:https://jobs.acme.example/interview/tok" in lines
    assert "DTSTART:20261116T090000Z" in lines
    assert "DTEND:20261116T094500Z" in lines
    assert any(line.startswith("ATTENDEE;CN=Jane Applicant") for line in lines)
    assert any(line.startswith("ATTENDEE;CN=Erika") for line in lines)
    assert "DESCRIPTION:Your work\\, our stack.\\nLocation: https://teams.example/room-2" in lines


def test_interview_confirmed_rescheduled_subject(sent: list[providers.OutboundMessage]) -> None:
    _confirmed(rescheduled=True, sequence=1, location="")
    message = sent[0]
    assert message.subject == "Rescheduled: your interview for Backend Engineer at Acme"
    lines = _ics_lines(message)
    assert "SEQUENCE:1" in lines
    assert not any(line.startswith("LOCATION") for line in lines)


def test_interview_confirmed_in_candidate_zone_with_interviewer_note(
    sent: list[providers.OutboundMessage],
) -> None:
    _confirmed(candidate_timezone="America/New_York")
    message = sent[0]
    # 09:00 UTC: 04:00 in New York, 10:00 in Berlin
    assert "Mon, Nov 16 · 04:00 (New York, EST), 45 minutes, with Erika." in message.text
    assert "That is Mon, Nov 16 · 10:00 (Berlin, CET) for Erika." in message.text
    html = message.html or ""
    assert "04:00" in html and "(New York, EST)" in html
    assert "That is Mon, Nov 16 · 10:00 (Berlin, CET) for Erika." in html
    assert "\u2013" not in message.text and "\u2014" not in message.text
    assert message.calendar is not None
    assert "DTSTART:20261116T090000Z" in _ics_lines(message)


def test_interview_confirmed_without_candidate_zone_keeps_interviewer_zone(
    sent: list[providers.OutboundMessage],
) -> None:
    _confirmed(candidate_timezone=None)
    text = sent[0].text
    assert "Mon, Nov 16 · 10:00 (Berlin, CET)" in text
    assert "That is" not in text


def test_interview_confirmed_same_zone_has_no_second_note(
    sent: list[providers.OutboundMessage],
) -> None:
    _confirmed(candidate_timezone="Europe/Berlin")
    assert "That is" not in sent[0].text


def test_interview_reminder_in_candidate_zone(sent: list[providers.OutboundMessage]) -> None:
    email_service.send_interview_reminder(
        to="jane@example.com",
        candidate_name="Jane Applicant",
        job_title="Backend Engineer",
        company_name="Acme",
        start=START,
        timezone="Europe/Berlin",
        candidate_timezone="America/New_York",
        interviewer_name="Erika",
        location="",
        booking_url="https://jobs.acme.example/interview/tok",
        brand_primary=None,
    )
    text = sent[0].text
    assert "Acme: Mon, Nov 16 · 04:00 (New York, EST)." in text
    assert "That is Mon, Nov 16 · 10:00 (Berlin, CET) for Erika." in text


def test_interview_scheduled_summary_names_candidate(sent: list[providers.OutboundMessage]) -> None:
    _scheduled()
    message = sent[0]
    assert message.subject == "Interview moved: Jane Applicant - Backend Engineer"
    assert "Room 2" in message.text
    assert "https://jobs.acme.example/admin/applicants?selected=app-1" in message.text
    lines = _ics_lines(message)
    assert "SUMMARY:Hiring manager interview - Jane Applicant (Backend Engineer)" in lines
    assert "URL:https://jobs.acme.example/admin/applicants?selected=app-1" in lines
    assert "SEQUENCE:2" in lines
    assert message.calendar is not None and message.calendar.method == "REQUEST"


def test_interview_scheduled_first_booking_subject(sent: list[providers.OutboundMessage]) -> None:
    _scheduled(rescheduled=False, sequence=0)
    assert sent[0].subject == "Interview booked: Jane Applicant - Backend Engineer"


def test_organizer_from_display_email_from(
    sent: list[providers.OutboundMessage], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "email_from", "Ganek <no-reply@x.dev>")
    _confirmed()
    assert "ORGANIZER;CN=Acme:mailto:no-reply@x.dev" in _ics_lines(sent[0])


def test_interview_invite_copy_mentions_both_sides(sent: list[providers.OutboundMessage]) -> None:
    email_service.send_interview_invite(
        to="jane@example.com",
        candidate_name="Jane",
        job_title="Backend Engineer",
        company_name="Acme",
        duration_minutes=45,
        booking_url="https://jobs.acme.example/interview/tok",
        brand_primary=None,
    )
    message = sent[0]
    flat_text = " ".join(message.text.split())  # the plain body wraps at 72 columns
    assert "you and your interviewer both receive a calendar invite" in flat_text
    assert message.html is not None
    assert "you and your interviewer both receive a calendar invite" in message.html
    assert "meeting link" not in flat_text
    assert message.calendar is None


def _cancelled(**overrides: object) -> None:
    kwargs: dict[str, object] = {
        "to": "jane@example.com",
        "ref": "app-1",
        "candidate_name": "Jane Applicant",
        "job_title": "Backend Engineer",
        "company_name": "Acme",
    }
    kwargs.update(overrides)
    email_service.send_interview_cancelled(**kwargs)  # type: ignore[arg-type]


def test_cancelled_without_time_has_no_calendar_part(sent: list[providers.OutboundMessage]) -> None:
    _cancelled()
    assert sent[0].calendar is None
    assert sent[0].subject == "Interview cancelled - Backend Engineer at Acme"


def test_cancelled_by_candidate_is_a_confirmation(
    sent: list[providers.OutboundMessage],
) -> None:
    _cancelled(
        title="Hiring manager interview",
        start=START,
        duration_minutes=45,
        timezone="Europe/Berlin",
        location="Room 2",
        uid="interview-abc@ganek",
        sequence=3,
        interviewer_name="Erika",
        interviewer_email="erika@acme.example",
        cancelled_by_candidate=True,
    )
    message = sent[0]
    assert message.subject == "You cancelled your interview - Backend Engineer at Acme"
    assert "You cancelled the interview" in message.text
    assert "Erika has been told." in message.text
    assert "Remove it from your calendar if it's still there." in message.text
    assert "fresh scheduling link" not in message.text
    assert message.calendar is not None
    assert message.calendar.method == "CANCEL"
    assert "\u2014" not in message.text and "\u2013" not in message.text


def test_cancelled_with_time_has_cancel_part(sent: list[providers.OutboundMessage]) -> None:
    _cancelled(
        title="Hiring manager interview",
        start=START,
        duration_minutes=45,
        timezone="Europe/Berlin",
        location="Room 2",
        uid="interview-abc@ganek",
        sequence=3,
        interviewer_name="Erika",
        interviewer_email="erika@acme.example",
    )
    message = sent[0]
    assert message.calendar is not None
    assert message.calendar.method == "CANCEL"
    lines = _ics_lines(message)
    assert "METHOD:CANCEL" in lines
    assert "STATUS:CANCELLED" in lines
    assert "SEQUENCE:3" in lines
    assert "UID:interview-abc@ganek" in lines
    assert "Mon, Nov 16 · 10:00" in message.text


def test_cancelled_interviewer_names_who_cancelled(sent: list[providers.OutboundMessage]) -> None:
    email_service.send_interview_cancelled_interviewer(
        to="erika@acme.example",
        ref="app-1",
        candidate_name="Jane Applicant",
        candidate_email="jane@example.com",
        interviewer_name="Erika",
        job_title="Backend Engineer",
        company_name="Acme",
        title="Hiring manager interview",
        start=START,
        duration_minutes=45,
        timezone="Europe/Berlin",
        location="Room 2",
        uid="interview-abc@ganek",
        sequence=1,
        cancelled_by="The candidate",
    )
    message = sent[0]
    assert message.subject == "Interview cancelled: Jane Applicant - Backend Engineer"
    assert "The candidate cancelled" in message.text
    assert message.calendar is not None and message.calendar.method == "CANCEL"
    lines = _ics_lines(message)
    assert "SUMMARY:Hiring manager interview - Jane Applicant (Backend Engineer)" in lines
    assert "SEQUENCE:1" in lines


def test_cancelled_interviewer_without_candidate_name_is_neutral(
    sent: list[providers.OutboundMessage],
) -> None:
    """Erasure sends this one: no candidate name anywhere, neutral summary."""
    email_service.send_interview_cancelled_interviewer(
        to="erika@acme.example",
        ref=None,
        candidate_name="",
        candidate_email="",
        interviewer_name="Erika",
        job_title="Backend Engineer",
        company_name="Acme",
        title="Hiring manager interview",
        start=START,
        duration_minutes=45,
        timezone="Europe/Berlin",
        location="",
        uid="interview-abc@ganek",
        sequence=2,
        cancelled_by="The application was deleted",
    )
    message = sent[0]
    assert message.subject == "Interview cancelled - Backend Engineer"
    assert "The application was deleted" in message.text
    lines = _ics_lines(message)
    assert "SUMMARY:Interview cancelled" in lines
    assert sum(1 for line in lines if line.startswith("ATTENDEE")) == 1


def _reminder(sent: list[providers.OutboundMessage], location: str) -> providers.OutboundMessage:
    email_service.send_interview_reminder(
        to="jane@example.com",
        ref="app-1",
        candidate_name="Jane Applicant",
        job_title="Backend Engineer",
        company_name="Acme",
        start=START,
        timezone="Europe/Berlin",
        location=location,
        booking_url="https://jobs.acme.example/interview/int-tok",
        brand_primary=None,
    )
    return sent[0]


def test_interview_reminder_links_the_booking_page_and_the_call(
    sent: list[providers.OutboundMessage],
) -> None:
    message = _reminder(sent, "https://meet.example.com/abc-def")
    assert "Change or cancel the time: https://jobs.acme.example/interview/int-tok" in message.text
    assert "Join the call: https://meet.example.com/abc-def" in message.text
    assert "Where:" not in message.text  # the link is the place
    assert message.html is not None
    assert 'href="https://meet.example.com/abc-def"' in message.html
    assert ">Join the call</a>" in message.html
    assert 'href="https://jobs.acme.example/interview/int-tok"' in message.html


def test_interview_reminder_keeps_a_room_as_text(
    sent: list[providers.OutboundMessage],
) -> None:
    message = _reminder(sent, "Room 2, 3rd floor")
    assert "Where: Room 2, 3rd floor" in message.text
    assert "Join the call" not in message.text
    assert "https://jobs.acme.example/interview/int-tok" in message.text
    assert message.html is not None
    assert "Join the call" not in message.html


def test_interview_reminder_interviewer_mentions_candidate_and_link(
    sent: list[providers.OutboundMessage],
) -> None:
    email_service.send_interview_reminder_interviewer(
        to="erika@acme.example",
        ref="app-1",
        interviewer_name="Erika",
        candidate_name="Jane Applicant",
        job_title="Backend Engineer",
        company_name="Acme",
        start=START,
        timezone="Europe/Berlin",
        location="Room 2",
        applicant_url="https://jobs.acme.example/admin/applicants?selected=app-1",
    )
    message = sent[0]
    assert message.subject == "Reminder: interview with Jane Applicant tomorrow"
    assert "Mon, Nov 16 · 10:00" in message.text
    assert "Where: Room 2" in message.text
    assert "https://jobs.acme.example/admin/applicants?selected=app-1" in message.text
    assert message.calendar is None


def test_cv_reupload_request_links_the_status_page(
    sent: list[providers.OutboundMessage],
) -> None:
    email_service.send_cv_reupload_request(
        to="jane@example.com",
        ref="app-1",
        candidate_name="Jane <Applicant>",
        job_title="Backend Engineer",
        company_name="Acme",
        status_url="https://jobs.acme.example/application/tok",
        privacy_url="https://jobs.acme.example/privacy",
    )
    assert len(sent) == 1
    message = sent[0]
    assert message.to == "jane@example.com"
    assert message.subject == "Please upload your CV again - Backend Engineer at Acme"
    assert "https://jobs.acme.example/application/tok" in message.text
    assert "still open" in message.text
    assert "https://jobs.acme.example/privacy" in message.text
    assert message.html is not None
    assert 'href="https://jobs.acme.example/application/tok"' in message.html
    assert "Jane &lt;Applicant&gt;" in message.html
    assert "virus" in message.text and "FOUND" not in message.text


def test_private_links_mail_carries_both_links_while_the_assessment_is_open(
    sent: list[providers.OutboundMessage],
) -> None:
    email_service.send_private_links(
        to="jane@example.com",
        ref="app-1",
        candidate_name="Jane <Applicant>",
        job_title="Backend Engineer",
        company_name="Acme",
        status_url="https://jobs.acme.example/application/tok",
        quiz_url="https://jobs.acme.example/quiz/qtok",
        quiz_expires_at=datetime(2026, 11, 16, 10, 0, tzinfo=UTC),
        privacy_url="https://jobs.acme.example/privacy",
    )
    assert len(sent) == 1
    message = sent[0]
    assert message.to == "jane@example.com"
    assert message.subject == "Your application links - Backend Engineer at Acme"
    assert "Your application status: https://jobs.acme.example/application/tok" in message.text
    assert (
        "Your assessment (open until Mon, Nov 16): https://jobs.acme.example/quiz/qtok"
        in message.text
    )
    assert "nothing was added or changed" in message.text
    assert "If that was not you" in message.text
    assert message.html is not None
    assert "Jane &lt;Applicant&gt;" in message.html
    assert 'href="https://jobs.acme.example/quiz/qtok"' in message.html
    assert 'href="https://jobs.acme.example/application/tok"' in message.html
    # owner rule: plain "-" only, in every copy
    assert "\u2014" not in message.text + message.html
    assert "\u2013" not in message.text + message.html


def test_private_links_mail_without_an_open_assessment_has_the_status_link_only(
    sent: list[providers.OutboundMessage],
) -> None:
    email_service.send_private_links(
        to="jane@example.com",
        candidate_name="Jane Applicant",
        job_title="Backend Engineer",
        company_name="Acme",
        status_url="https://jobs.acme.example/application/tok",
    )
    message = sent[0]
    assert "https://jobs.acme.example/application/tok" in message.text
    assert "assessment" not in message.text.lower()
    assert message.html is not None and "/quiz/" not in message.html


# ---- one time format in every candidate mail (card "Interview emails: one
# time format and the candidate's zone in every mail")

_BOOKED_CANCEL: dict[str, object] = {
    "title": "Hiring manager interview",
    "start": START,
    "duration_minutes": 45,
    "timezone": "Europe/Berlin",
    "location": "Room 2",
    "uid": "interview-abc@ganek",
    "sequence": 3,
    "interviewer_name": "Erika",
    "interviewer_email": "erika@acme.example",
}


def _candidate_reminder(**overrides: object) -> None:
    kwargs: dict[str, object] = {
        "to": "jane@example.com",
        "candidate_name": "Jane Applicant",
        "job_title": "Backend Engineer",
        "company_name": "Acme",
        "start": START,
        "timezone": "Europe/Berlin",
        "interviewer_name": "Erika",
        "location": "",
        "booking_url": "https://jobs.acme.example/interview/tok",
        "brand_primary": None,
    }
    kwargs.update(overrides)
    email_service.send_interview_reminder(**kwargs)  # type: ignore[arg-type]


def test_new_york_candidate_reads_one_label_and_own_clock_in_every_mail(
    sent: list[providers.OutboundMessage],
) -> None:
    clock = {"candidate_timezone": "America/New_York", "candidate_hour12": True}
    _confirmed(**clock)
    _candidate_reminder(**clock)
    _cancelled(cancelled_by_candidate=True, **_BOOKED_CANCEL, **clock)
    confirmed, reminder, cancelled = (m.text for m in sent)
    # 09:00 UTC is 4:00 AM in New York: the candidate's zone, label and clock
    for text in (confirmed, reminder, cancelled):
        assert "Mon, Nov 16 · 4:00 AM" in text
        assert "New York, EST" in text
        assert "America/New_York" not in text
        assert "\u2013" not in text and "\u2014" not in text
    assert "(Mon, Nov 16 · 4:00 AM, New York, EST)" in cancelled
    assert "Berlin" not in cancelled  # no interviewer clock in the candidate's cancel
    assert "That is Mon, Nov 16 · 10:00 AM (Berlin, CET) for Erika." in confirmed


def test_cancellation_without_candidate_zone_keeps_interviewer_zone(
    sent: list[providers.OutboundMessage],
) -> None:
    _cancelled(**_BOOKED_CANCEL)
    assert "(Mon, Nov 16 · 10:00, Berlin, CET)" in sent[0].text


def test_twenty_four_hour_candidate_keeps_the_24h_clock(
    sent: list[providers.OutboundMessage],
) -> None:
    _confirmed(candidate_timezone="America/New_York", candidate_hour12=False)
    assert "Mon, Nov 16 · 04:00 (New York, EST)" in sent[0].text


def test_date_outside_the_current_year_carries_the_year(
    sent: list[providers.OutboundMessage],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(email_service, "_now", lambda: datetime(2026, 12, 28, tzinfo=UTC))
    _confirmed(start=datetime(2027, 1, 4, 9, 0, tzinfo=UTC))
    assert "Mon, Jan 4, 2027 · 10:00 (Berlin, CET)" in sent[0].text


def test_zone_label_names_city_and_short_zone() -> None:
    winter = datetime(2026, 1, 15, 12, 0, tzinfo=UTC)
    summer = datetime(2026, 7, 15, 12, 0, tzinfo=UTC)
    assert email_service._zone_label("America/New_York", winter) == "New York, EST"
    assert email_service._zone_label("America/New_York", summer) == "New York, EDT"
    assert email_service._zone_label("Europe/Berlin", summer) == "Berlin, CEST"
    assert email_service._zone_label("Asia/Dubai", winter) == "Dubai, GMT+4"
    assert email_service._zone_label("Asia/Kolkata", winter) == "Kolkata, IST"
    assert email_service._zone_label("America/Sao_Paulo", winter) == "Sao Paulo, GMT-3"
    assert email_service._zone_label("UTC", winter) == "UTC"
    assert email_service._zone_label("Not/A_Zone", winter) == "A Zone"
