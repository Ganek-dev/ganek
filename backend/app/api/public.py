import random
from datetime import UTC, date, datetime, timedelta

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response, status
from sqlalchemy import select

from app.api.auth import _set_session_cookie
from app.api.deps import DbSession, PublicCompany, SingleCompany
from app.core import challenge, plans, urls
from app.core.config import settings
from app.core.ratelimit import rate_limit
from app.core.security import (
    create_interview_token,
    create_quiz_token,
    create_status_token,
    read_interview_token,
    read_preview_token,
    read_quiz_token,
    read_status_token,
    read_status_token_any_age,
)
from app.models import (
    Application,
    ApplicationStage,
    AttemptStatus,
    Company,
    Interview,
    InterviewStatus,
    Job,
    JobStatus,
    QuizAttempt,
    Task,
    UserInvite,
)
from app.models.application import CLOSED_STAGES
from app.schemas.auth import UserOut
from app.schemas.public import (
    ApplicationReceived,
    ApplicationStatusOut,
    ApplicationSubmit,
    CvReplace,
    CvUploadTicket,
    HostResolution,
    InterviewPublicOut,
    InterviewSlotBody,
    JobsFeed,
    JobsFeedItem,
    PracticeOut,
    PracticeQuestionOut,
    PrivacyRequestReceipt,
    PublicCompanyOut,
    PublicCompanyPage,
    PublicJobDetail,
    PublicJobSummary,
    PublicPrivacyNotice,
    QuizAnswerIn,
    QuizAnswerOut,
    QuizEventsIn,
    QuizEventsOut,
    QuizNextOut,
    QuizOptionOut,
    QuizQuestionOut,
    QuizStateOut,
    ReissueRequest,
    StatusInterviewOut,
    StatusLinksReceipt,
    StatusLinksRequest,
    StatusQuizOut,
)
from app.schemas.users import InviteAcceptRequest, PublicInviteOut
from app.services import (
    activity,
    custom_domains,
    cv_scan,
    decision_dates,
    demo_mode,
    ics,
    private_links,
    quotas,
    rejection_reasons,
    scheduled_emails,
    screening,
    storage,
)
from app.services import applications as applications_service
from app.services import company as company_service
from app.services import interviews as interviews_service
from app.services import invites as invites_service
from app.services import jobs as jobs_service
from app.services import outbox as outbox_service
from app.services import quiz as quiz_service
from app.services import views as views_service

router = APIRouter(prefix="/public", tags=["public"])


def _quota_429(exc: quotas.QuotaExceeded) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail="This employer has reached its limit for now - please try again later",
        headers={"Retry-After": str(exc.retry_after)},
    )


# practice options reshuffle per serve, same anti-cheat CSPRNG stance as the engine
_practice_rng = random.SystemRandom()


async def _company_page(db: DbSession, company: Company) -> PublicCompanyPage:
    jobs = await jobs_service.list_published_jobs(db, company)
    out = PublicCompanyOut.model_validate(company)
    out.powered_by = plans.get_plan_policy().powered_by(company)
    out.careers_url = urls.careers_url(company)
    summaries = []
    for job in jobs:
        summary = PublicJobSummary.model_validate(job)
        # the same check the job page makes, so the list's "How we hire"
        # strip never promises an assessment the candidate will not get
        summary.has_assessment = (
            await quiz_service.public_assessment(db, company, job)
        ) is not None
        summaries.append(summary)
    return PublicCompanyPage(company=out, jobs=summaries)


async def _published_job_or_404(
    db: DbSession, company: Company, job_slug: str, preview: str | None = None
) -> Job:
    """The published job, or an unpublished one when ``preview`` is a valid
    token for exactly that job (recruiter preview, spec 5.3). Apply, upload
    and feed callers never pass ``preview``, so a preview cannot apply.
    Views card: a request carrying a valid preview token must not count."""
    job = await jobs_service.get_published_job(db, company, job_slug)
    if job is not None:
        return job
    if preview is not None:
        previewed = await jobs_service.get_job_by_slug(db, company, job_slug)
        if previewed is not None and read_preview_token(preview) == previewed.id:
            return previewed
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")


async def _job_detail(db: DbSession, company: Company, job: Job) -> PublicJobDetail:
    """The public job payload plus the assessment facts for the "How we
    hire" card - counts only, never the quiz_config itself."""
    detail = PublicJobDetail.model_validate(job)
    assessment = await quiz_service.public_assessment(db, company, job)
    if assessment is not None:
        detail.has_assessment = True
        detail.assessment_question_count = assessment.question_count
        detail.assessment_seconds_per_question = assessment.seconds_per_question
    return detail


def _count_view(
    request: Request, background: BackgroundTasks, db: DbSession, job: Job, preview: str | None
) -> None:
    """Spec 5.5: count the load when the SSR says so, the job is live and no
    preview token was involved. The write happens after the response."""
    if not views_service.wants_view(request) or preview is not None:
        return
    if job.status is not JobStatus.PUBLISHED:
        return
    bind = db.bind
    if bind is None:  # typed as optional upstream; a request session is always bound
        return
    source = views_service.view_source(request.headers.get(views_service.SOURCE_HEADER))
    background.add_task(views_service.record_view_task, bind, job.id, source)


# Multi-tenant routes (hosted): /c/{slug} pages
@router.get(
    "/companies/{slug}",
    response_model=PublicCompanyPage,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def company_page(company: PublicCompany, db: DbSession) -> PublicCompanyPage:
    return await _company_page(db, company)


@router.get(
    "/companies/{slug}/jobs/{job_slug}",
    response_model=PublicJobDetail,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def company_job(
    company: PublicCompany,
    job_slug: str,
    db: DbSession,
    request: Request,
    background: BackgroundTasks,
    preview: str | None = None,
) -> PublicJobDetail:
    job = await _published_job_or_404(db, company, job_slug, preview)
    _count_view(request, background, db, job, preview)
    return await _job_detail(db, company, job)


# Custom careers domains (board card "Custom domains + subdomain routing",
# slice 4). Both lookups are called by infrastructure, not by browsers: the
# frontend middleware for every request on a foreign Host, and Caddy's
# on-demand TLS before it asks Let's Encrypt for a certificate. They share
# one source IP, so the per-IP public rate limit would cut routing off; the
# lookup is one indexed query and answers only verified domains.
async def _company_for_host_or_404(db: DbSession, host: str) -> Company:
    company = await custom_domains.company_for_host(db, host) if settings.mode == "multi" else None
    if company is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown domain")
    return company


@router.get("/domains/resolve", response_model=HostResolution)
async def resolve_custom_domain(host: str, db: DbSession) -> HostResolution:
    """Host header -> company slug, for a verified custom domain or a tenant
    subdomain. ``domain`` is the company's canonical careers host
    (``urls.careers_host``): when it differs from the requested host (a
    tenant subdomain of a company with a verified custom domain) the
    frontend middleware 301s there."""
    company = await _company_for_host_or_404(db, host)
    # a suspended tenant still resolves: the /c/{slug} page it is rewritten
    # to answers the unavailable notice itself
    canonical = urls.careers_host(company) or custom_domains.normalize_host(host) or ""
    return HostResolution(slug=company.slug, domain=canonical)


@router.get("/domains/by-slug/{slug}", response_model=HostResolution)
async def custom_domain_for_slug(slug: str, db: DbSession) -> HostResolution:
    """Company slug -> its careers host, for the frontend middleware's
    canonical 301 from ``/c/{slug}`` to that host (slice 7). Same rule as
    the careers links (``urls.careers_host``): the verified custom domain
    (multi mode, plan still includes it), else the tenant subdomain when
    ``tenant_domain`` is set; 404 otherwise, so a pending claim or a
    downgraded plan without subdomains keeps the slug URL. Infrastructure
    caller, no per-IP rate limit (see above)."""
    company = (await db.execute(select(Company).where(Company.slug == slug))).scalar_one_or_none()
    domain = urls.careers_host(company) if company is not None else None
    if company is None or domain is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No custom domain")
    return HostResolution(slug=company.slug, domain=domain)


@router.get("/domains/tls-ask", status_code=status.HTTP_200_OK)
async def custom_domain_tls_ask(domain: str, db: DbSession) -> Response:
    """Caddy ``on_demand_tls { ask }``: 200 lets Caddy issue a certificate
    for ``domain``, anything else refuses it. Only verified custom domains
    and existing tenant subdomains pass, so nobody can point a random name
    at us and burn the ACME rate limit. A suspended tenant keeps its certificate (its page shows the
    unavailable notice over HTTPS)."""
    await _company_for_host_or_404(db, domain)
    return Response(status_code=status.HTTP_200_OK)


# Single-tenant routes (self-host): the instance's one company at /
@router.get(
    "/company",
    response_model=PublicCompanyPage,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def single_company_page(company: SingleCompany, db: DbSession) -> PublicCompanyPage:
    return await _company_page(db, company)


@router.get(
    "/company/jobs/{job_slug}",
    response_model=PublicJobDetail,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def single_company_job(
    company: SingleCompany,
    job_slug: str,
    db: DbSession,
    request: Request,
    background: BackgroundTasks,
    preview: str | None = None,
) -> PublicJobDetail:
    job = await _published_job_or_404(db, company, job_slug, preview)
    _count_view(request, background, db, job, preview)
    return await _job_detail(db, company, job)


@router.post(
    "/companies/{slug}/privacy/links",
    response_model=StatusLinksReceipt,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def company_privacy_links(
    company: PublicCompany, payload: StatusLinksRequest, db: DbSession
) -> StatusLinksReceipt:
    """The privacy notice's "Lost your status link or it expired?" form:
    fresh links for every application of the address at this company, to
    the address on file only. Same answer whether or not there was one."""
    await private_links.recover_for_company(db, company.id, str(payload.email))
    return StatusLinksReceipt(status="received")


@router.post(
    "/company/privacy/links",
    response_model=StatusLinksReceipt,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def single_privacy_links(
    company: SingleCompany, payload: StatusLinksRequest, db: DbSession
) -> StatusLinksReceipt:
    """Single-mode twin of the company privacy links form."""
    await private_links.recover_for_company(db, company.id, str(payload.email))
    return StatusLinksReceipt(status="received")


# Candidate privacy notice (M5.6 G1): per-company variables for the
# frontend-rendered Art. 13 notice; fallbacks applied server-side.
@router.get(
    "/companies/{slug}/privacy",
    response_model=PublicPrivacyNotice,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def company_privacy_notice(company: PublicCompany) -> PublicPrivacyNotice:
    return company_service.privacy_notice(company)


@router.get(
    "/company/privacy",
    response_model=PublicPrivacyNotice,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def single_privacy_notice(company: SingleCompany) -> PublicPrivacyNotice:
    return company_service.privacy_notice(company)


async def _jobs_feed(db: DbSession, company: Company, response: Response) -> JobsFeed:
    """Published roles as third-party-friendly JSON (screen 25).

    Meant for company marketing sites: open CORS and a short shared-cache
    TTL (the security middleware's no-store applies to everything else on
    /api/v1 via setdefault, so these explicit headers win).
    """
    jobs = await jobs_service.list_published_jobs(db, company)
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Cache-Control"] = "public, max-age=60"
    return JobsFeed(
        company=company.name,
        brand_primary=(company.theme or {}).get("primary_color"),
        jobs=[
            JobsFeedItem(
                title=job.title,
                slug=job.slug,
                location=job.location,
                remote_policy=job.remote_policy,
                employment_type=job.employment_type,
                department=job.department,
                seniority=job.seniority,
                language=job.language,
                tags=job.tags,
                apply_url=urls.job_url(company, job.slug),
                posted_at=job.published_at,
            )
            for job in jobs
        ],
    )


@router.get(
    "/companies/{slug}/jobs-feed",
    response_model=JobsFeed,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def company_jobs_feed(company: PublicCompany, db: DbSession, response: Response) -> JobsFeed:
    return await _jobs_feed(db, company, response)


@router.get(
    "/challenge",
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
    response_model=None,
)
async def captcha_challenge() -> dict[str, object] | Response:
    """Fresh proof-of-work challenge for the ALTCHA widget (card A5).
    204 No Content while the feature is off, which is how the forms learn
    whether to render the widget at all. Not a 404: the probe runs on every
    public job page and a 404 shows up as an error in the browser console."""
    if not challenge.active():
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    return challenge.create()


@router.get(
    "/companies/{slug}/logo",
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def company_logo(company: PublicCompany) -> Response:
    """Serve the branding logo at its mutable path (option B: same-origin,
    no public bucket). Short shared cache: logo_url values stored before
    card A8 point here with a ``?v=`` param. New uploads get the digest
    route below. The CSP neuters scriptable SVGs even when the file is
    opened directly."""
    data, content_type = await _logo_bytes(company)
    return _logo_response(data, content_type, cache_control="public, max-age=3600")


@router.get(
    "/companies/{slug}/logo/{digest}",
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def company_logo_immutable(company: PublicCompany, digest: str) -> Response:
    """Content-addressed logo (card A8): the digest in the path changes
    with every upload, so the answer is immutable for a year and any CDN
    or reverse proxy may cache it. A digest that no longer matches is a
    404 rather than a stale image cached forever."""
    data, content_type = await _logo_bytes(company)
    if digest != company_service.logo_digest(data):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No logo")
    return _logo_response(data, content_type, cache_control="public, max-age=31536000, immutable")


async def _logo_bytes(company: Company) -> tuple[bytes, str]:
    if company.logo_url is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No logo")
    stored = await storage.get_object(storage.build_logo_key(company.id))
    if stored is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No logo")
    return stored


def _logo_response(data: bytes, content_type: str, *, cache_control: str) -> Response:
    return Response(
        content=data,
        media_type=content_type,
        headers={
            "Cache-Control": cache_control,
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
        },
    )


@router.get(
    "/company/jobs-feed",
    response_model=JobsFeed,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def single_jobs_feed(company: SingleCompany, db: DbSession, response: Response) -> JobsFeed:
    return await _jobs_feed(db, company, response)


def _upload_ticket(company: Company) -> CvUploadTicket:
    object_key = storage.build_cv_key(company.id)
    upload_url, upload_fields = storage.presign_cv_upload(object_key)
    return CvUploadTicket(
        upload_url=upload_url,
        upload_fields=upload_fields,
        object_key=object_key,
        content_type=storage.CV_CONTENT_TYPE,
        max_size_mb=settings.cv_max_size_mb,
    )


ALREADY_APPLIED_DETAIL = "You already applied with this email. We've sent your private links again."


async def _apply(
    db: DbSession,
    company: Company,
    job_slug: str,
    payload: ApplicationSubmit,
) -> ApplicationReceived:
    job = await _published_job_or_404(db, company, job_slug)
    await challenge.require(payload.altcha)  # before quotas: bots must not burn them
    try:
        # emails are counted where they are queued; applications count per attempt
        await quotas.guard(db, company, quotas.EMAILS, consume=False)
        await quotas.guard(db, company, quotas.APPLICATIONS, consume=True)
    except quotas.QuotaExceeded as exc:
        raise _quota_429(exc) from None
    questions = [screening.ScreeningQuestion.model_validate(q) for q in job.screening_questions]
    if demo_mode.enabled():
        # nothing the visitor typed is stored; see services/demo_mode.py
        payload = await demo_mode.sanitize(company, payload, questions=questions)
    try:
        # the job's current questions decide; the stored snapshot never changes
        screening_answers = screening.build_answers(questions, payload.screening_answers)
    except screening.InvalidAnswers as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=exc.errors
        ) from None
    company_id, job_id = company.id, job.id  # a duplicate's rollback expires both rows
    try:
        application = await applications_service.submit_application(
            db, company, job, payload, screening_answers=screening_answers
        )
    except applications_service.InvalidCvError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=exc.reason
        ) from None
    except applications_service.AlreadyAppliedError:
        # recover instead of a dead end: the links go to the address on file,
        # never onto the page, and the answer is the same whether or not a
        # mail was queued this time (throttled per application)
        await private_links.resend(db, company_id, job_id, payload.email)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=ALREADY_APPLIED_DETAIL,
        ) from None
    attempt = await quiz_service.create_attempt(db, company, application, job)
    quiz_token = create_quiz_token(attempt.id) if attempt is not None else None
    if attempt is not None and quiz_token is not None:
        # assessment attached -> the invite (17a) subsumes the generic confirmation
        await outbox_service.queue_email(
            db,
            kind="quiz_invite",
            company_id=company.id,
            application_id=application.id,
            to=payload.email,
            ref=str(application.id),
            candidate_name=payload.name,
            job_title=job.title,
            company_name=company.name,
            brand_primary=(company.theme or {}).get("primary_color"),
            quiz_url=urls.quiz_url(company, quiz_token),
            question_count=len(attempt.question_ids),
            seconds_per_question=quiz_service.seconds_per_question(attempt),
            expires_at=attempt.expires_at,
            controller_name=company_service.controller_name(company),
            privacy_url=urls.privacy_notice_url(company),
        )
    else:
        await outbox_service.queue_email(
            db,
            kind="application_received",
            company_id=company.id,
            application_id=application.id,
            to=payload.email,
            ref=str(application.id),
            candidate_name=payload.name,
            job_title=job.title,
            company_name=company.name,
            status_url=urls.status_url(company, create_status_token(application.id)),
            controller_name=company_service.controller_name(company),
            privacy_url=urls.privacy_notice_url(company),
        )
    return ApplicationReceived(
        quiz_token=quiz_token,
        status_token=create_status_token(application.id),
        question_count=len(attempt.question_ids) if attempt is not None else None,
        seconds_per_question=(
            quiz_service.seconds_per_question(attempt) if attempt is not None else None
        ),
        decision_expected_by=decision_dates.decision_expected_on(application, company),
    )


@router.post(
    "/companies/{slug}/jobs/{job_slug}/apply/upload-url",
    response_model=CvUploadTicket,
    dependencies=[rate_limit("upload", lambda: settings.rate_limit_upload_per_minute)],
)
async def company_cv_upload_url(
    company: PublicCompany, job_slug: str, db: DbSession
) -> CvUploadTicket:
    demo_mode.forbid_upload()
    await _published_job_or_404(db, company, job_slug)
    return _upload_ticket(company)


@router.post(
    "/companies/{slug}/jobs/{job_slug}/apply",
    response_model=ApplicationReceived,
    status_code=status.HTTP_201_CREATED,
    dependencies=[rate_limit("apply", lambda: settings.rate_limit_apply_per_minute)],
)
async def company_apply(
    company: PublicCompany,
    job_slug: str,
    payload: ApplicationSubmit,
    db: DbSession,
) -> ApplicationReceived:
    return await _apply(db, company, job_slug, payload)


@router.post(
    "/company/jobs/{job_slug}/apply/upload-url",
    response_model=CvUploadTicket,
    dependencies=[rate_limit("upload", lambda: settings.rate_limit_upload_per_minute)],
)
async def single_cv_upload_url(
    company: SingleCompany, job_slug: str, db: DbSession
) -> CvUploadTicket:
    demo_mode.forbid_upload()
    await _published_job_or_404(db, company, job_slug)
    return _upload_ticket(company)


@router.post(
    "/company/jobs/{job_slug}/apply",
    response_model=ApplicationReceived,
    status_code=status.HTTP_201_CREATED,
    dependencies=[rate_limit("apply", lambda: settings.rate_limit_apply_per_minute)],
)
async def single_apply(
    company: SingleCompany,
    job_slug: str,
    payload: ApplicationSubmit,
    db: DbSession,
) -> ApplicationReceived:
    return await _apply(db, company, job_slug, payload)


async def _attempt_or_404(db: DbSession, token: str) -> "QuizAttempt":
    attempt_id = read_quiz_token(token)
    attempt = (
        await quiz_service.get_attempt_by_id(db, attempt_id) if attempt_id is not None else None
    )
    if attempt is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz not found")
    return attempt


async def _progress(db: DbSession, attempt: "QuizAttempt") -> tuple[int, int]:
    """(answered, timed_out) over the resolved questions of an attempt.

    A resolved row without an answer key is a missed deadline; it must not
    read as "answered" on any candidate-facing surface.
    """
    resolved = [a for a in await quiz_service.resolved_answers(db, attempt) if a.answered_at]
    answered = sum(1 for a in resolved if a.answer_key is not None)
    return answered, len(resolved) - answered


async def _promised_decision_day(
    db: DbSession, application: Application, company: Company
) -> date | None:
    """The day the candidate hears back by, as the status page promises it.

    None once the application is closed. A rejection whose mail is still
    scheduled counts as open: the quiz must not reveal the decision first."""
    if application.stage in CLOSED_STAGES and not (
        application.stage is ApplicationStage.REJECTED
        and await scheduled_emails.scheduled_rejection(db, application) is not None
    ):
        return None
    return decision_dates.decision_expected_on(application, company)


@router.get(
    "/quiz/{token}",
    response_model=QuizStateOut,
    dependencies=[rate_limit("quiz", lambda: settings.rate_limit_quiz_per_minute)],
)
async def quiz_state(token: str, db: DbSession) -> QuizStateOut:
    attempt = await _attempt_or_404(db, token)
    application, company, job = await quiz_service.attempt_context(db, attempt)
    practice_available = attempt.status is AttemptStatus.PENDING and bool(
        await quiz_service.practice_pool(db, attempt, company, job)
    )
    answered, timed_out = await _progress(db, attempt)
    return QuizStateOut(
        decision_expected_by=await _promised_decision_day(db, application, company),
        status=attempt.status.value,
        answered=answered,
        timed_out=timed_out,
        total=len(attempt.question_ids),
        candidate_name=application.candidate.name,
        company_name=company.name,
        job_title=job.title,
        brand_primary=(company.theme or {}).get("primary_color"),
        logo_url=company.logo_url,
        brand_radius=company_service.brand_radius(company),
        seconds_per_question=quiz_service.seconds_per_question(attempt),
        expires_at=attempt.expires_at,
        practice_available=practice_available,
        status_token=create_status_token(attempt.application_id),
        privacy_url=urls.privacy_notice_url(company),
        can_request_extra_time=(
            attempt.status is AttemptStatus.PENDING and (attempt.time_multiplier or 1.0) <= 1.0
        ),
        extra_time_requested="extra_time_requested" in (attempt.integrity or {}),
    )


@router.post(
    "/quiz/{token}/practice",
    response_model=PracticeOut,
    dependencies=[rate_limit("quiz", lambda: settings.rate_limit_quiz_per_minute)],
)
async def quiz_practice(token: str, db: DbSession) -> PracticeOut:
    """Serve one sample question for an unrecorded practice run (screen 19).

    Only available before the real assessment starts; nothing is written.
    """
    attempt = await _attempt_or_404(db, token)
    if attempt.status is not AttemptStatus.PENDING:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Practice is only available before the assessment starts",
        )
    _, company, job = await quiz_service.attempt_context(db, attempt)
    question = await quiz_service.practice_question(db, attempt, company, job)
    if question is None:
        return PracticeOut(question=None)
    option_keys = list(question.options.keys())
    _practice_rng.shuffle(option_keys)
    return PracticeOut(
        question=PracticeQuestionOut(
            id=question.id,
            prompt_md=question.prompt_md,
            options=[
                QuizOptionOut(key=key, text_md=str(question.options[key])) for key in option_keys
            ],
            time_limit_seconds=quiz_service.effective_time_limit(attempt, question),
        )
    )


@router.post(
    "/quiz/{token}/next",
    response_model=QuizNextOut,
    dependencies=[rate_limit("quiz", lambda: settings.rate_limit_quiz_per_minute)],
)
async def quiz_next(token: str, db: DbSession) -> QuizNextOut:
    attempt = await _attempt_or_404(db, token)
    try:
        served = await quiz_service.current_or_next_question(db, attempt)
    except quiz_service.AttemptExpiredError:
        raise HTTPException(
            status_code=status.HTTP_410_GONE, detail="This quiz has expired"
        ) from None
    if served is None:
        return QuizNextOut(done=True)
    answer, question = served
    answered, timed_out = await _progress(db, attempt)
    return QuizNextOut(
        done=False,
        question=QuizQuestionOut(
            id=question.id,
            prompt_md=question.prompt_md,
            options=[
                QuizOptionOut(key=key, text_md=str(question.options[key]))
                for key in answer.option_order
            ],
            time_limit_seconds=quiz_service.effective_time_limit(attempt, question),
            deadline_at=answer.deadline_at,
            server_now=datetime.now(UTC),
            # a missed question keeps its slot in the progression
            index=answered + timed_out + 1,
            total=len(attempt.question_ids),
        ),
    )


@router.post(
    "/quiz/{token}/answer",
    response_model=QuizAnswerOut,
    dependencies=[rate_limit("quiz", lambda: settings.rate_limit_quiz_per_minute)],
)
async def quiz_answer(token: str, payload: QuizAnswerIn, db: DbSession) -> QuizAnswerOut:
    attempt = await _attempt_or_404(db, token)
    try:
        await quiz_service.submit_answer(db, attempt, payload.question_id, payload.answer_key)
    except quiz_service.NoOpenQuestionError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This question is not open for answering",
        ) from None
    return QuizAnswerOut()


@router.post(
    "/quiz/{token}/events",
    response_model=QuizEventsOut,
    dependencies=[rate_limit("quiz", lambda: settings.rate_limit_quiz_per_minute)],
)
async def quiz_events(token: str, payload: QuizEventsIn, db: DbSession) -> QuizEventsOut:
    attempt = await _attempt_or_404(db, token)
    await quiz_service.record_events(db, attempt, [event.model_dump() for event in payload.events])
    return QuizEventsOut()


@router.post(
    "/quiz/{token}/request-extra-time",
    response_model=dict[str, bool],
    dependencies=[rate_limit("quiz", lambda: settings.rate_limit_quiz_per_minute)],
)
async def quiz_request_extra_time(token: str, db: DbSession) -> dict[str, bool]:
    """Intro screen (18) "Need more time?": ask the team for an extra-time
    accommodation before starting.

    Always goes to the team first, like an expired link in 'manual' mode:
    the request lands on the attempt's integrity data and in the recruiter
    queue, and a recruiter grants it with the existing extra-time control
    (which re-sends the invite). No reason is asked for or stored - the
    candidate never has to disclose why. Repeats bump a count.
    """
    attempt = await _attempt_or_404(db, token)
    if attempt.status is not AttemptStatus.PENDING:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Extra time can only be requested before the assessment starts",
        )
    if datetime.now(UTC) > attempt.expires_at:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This assessment link has expired",
        )
    if (attempt.time_multiplier or 1.0) > 1.0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Extra time is already granted for this assessment",
        )
    await quiz_service.record_extra_time_request(db, attempt)
    return {"requested": True}


@router.post(
    "/quiz/{token}/request-reissue",
    response_model=dict[str, bool],
    dependencies=[rate_limit("quiz", lambda: settings.rate_limit_quiz_per_minute)],
)
async def quiz_request_reissue(
    token: str, db: DbSession, payload: ReissueRequest | None = None
) -> dict[str, bool]:
    """Expired-link screen (27c): ask for a fresh assessment link.

    Company setting ``quiz_expired_reissue`` decides: 'auto' re-issues a
    fresh attempt once (email delivery only - the new token is never
    returned to the caller of an old link); 'manual' (default) records
    the request for the team to act on. The lateness stays visible either
    way - the fresh attempt carries reason='expired', the manual request
    lands in the expired attempt's integrity.
    """
    attempt = await _attempt_or_404(db, token)
    await challenge.require(payload.altcha if payload is not None else None)
    now = datetime.now(UTC)
    if attempt.status is AttemptStatus.PENDING and now > attempt.expires_at:
        attempt.status = AttemptStatus.EXPIRED
        await db.commit()
    if attempt.status is AttemptStatus.INVALIDATED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A new link was already issued - check your inbox",
        )
    if attempt.status is not AttemptStatus.EXPIRED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This assessment link is still active",
        )
    application, company, job = await quiz_service.attempt_context(db, attempt)
    latest = application.quiz_attempt
    if latest is not None and latest.id != attempt.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A new link was already issued - check your inbox",
        )

    mode = (company.settings or {}).get("quiz_expired_reissue", "manual")
    auto_used = any(
        (prior.integrity or {}).get("reissue", {}).get("mode") == "auto"
        for prior in application.quiz_attempts
    )
    if mode == "auto" and not auto_used:
        try:
            await quotas.guard(db, company, quotas.EMAILS, consume=False)
        except quotas.QuotaExceeded as exc:
            raise _quota_429(exc) from None
        fresh = await quiz_service.reissue_attempt(
            db, company, application, job, reason="expired", mode="auto", by_user_id=None
        )
        if fresh is not None:
            await outbox_service.queue_email(
                db,
                kind="quiz_invite",
                company_id=company.id,
                application_id=application.id,
                to=application.candidate.email,
                ref=str(application.id),
                candidate_name=application.candidate.name,
                job_title=job.title,
                company_name=company.name,
                brand_primary=(company.theme or {}).get("primary_color"),
                quiz_url=urls.quiz_url(company, create_quiz_token(fresh.id)),
                question_count=len(fresh.question_ids),
                seconds_per_question=quiz_service.seconds_per_question(fresh),
                expires_at=fresh.expires_at,
                controller_name=company_service.controller_name(company),
                privacy_url=urls.privacy_notice_url(company),
            )
            return {"reissued": True}

    await quiz_service.record_reissue_request(db, attempt)
    return {"reissued": False}


STATUS_LINK_EXPIRED = "Status link expired"


async def _application_by_status_token_or_404(db: DbSession, token: str) -> Application:
    application_id = read_status_token(token)
    application = (
        await applications_service.get_application_by_id(db, application_id)
        if application_id is not None
        else None
    )
    if application is None:
        # a genuine but old token whose application still exists is the one
        # case where the page may say "your application is not affected"
        # (card "Status links: recovery for closed applications"); a cut-off
        # token or an erased application stays the plain not found
        detail = "Application not found"
        if application_id is None:
            old_id = read_status_token_any_age(token)
            if old_id is not None and await db.get(Application, old_id) is not None:
                detail = STATUS_LINK_EXPIRED
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=detail)
    return application


def _status_interview(
    interview: Interview, company: Company, *, open_round: bool
) -> StatusInterviewOut:
    """One round for the status page. The calendar file stays while the
    round is not over and the application is open, the booking link only
    until it starts; where to meet shows once a time is booked."""
    booked = interview.status is InterviewStatus.BOOKED
    live = open_round and not interview.is_completed()
    token = create_interview_token(interview.id) if live else None
    # under way: the booking page refuses a move or cancel, so no link to it
    # (the meeting link in location stays for Join)
    booking_token = None if interview.has_started() else token
    return StatusInterviewOut(
        round_number=interview.round_number,
        status="booked" if booked else "pending",
        completed=interview.is_completed(),
        title=interview.title,
        scheduled_start=interview.scheduled_start,
        duration_minutes=interview.duration_minutes,
        url=urls.interview_url(company, booking_token) if booking_token else None,
        location=(interview.location or None) if booked else None,
        calendar_url=(
            f"/api/v1/public/interviews/{token}/invite.ics" if token and booked else None
        ),
    )


@router.get(
    "/applications/{token}",
    response_model=ApplicationStatusOut,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def application_status(token: str, db: DbSession) -> ApplicationStatusOut:
    """Candidate status page (screen 21) behind its signed magic-link token.

    While a rejection mail is still scheduled the page keeps showing the stage
    before the rejection: the candidate must not learn the decision before the
    mail that announces it."""
    application = await _application_by_status_token_or_404(db, token)
    company = (
        await db.execute(select(Company).where(Company.id == application.company_id))
    ).scalar_one()
    shown_stage = application.stage.value
    decision_on = decision_dates.decision_expected_on(application, company)
    if (
        application.stage is ApplicationStage.REJECTED
        and await scheduled_emails.scheduled_rejection(db, application) is not None
    ):
        shown_stage = await scheduled_emails.stage_before_rejection(db, application)
    # next actions live on the page only while the application is open: the
    # links are minted for this application's own attempt and interviews
    actionable = shown_stage not in {stage.value for stage in CLOSED_STAGES}
    now = datetime.now(UTC)
    attempt = application.quiz_attempt
    answered, timed_out = await _progress(db, attempt) if attempt is not None else (0, 0)
    quiz = None
    if attempt is not None:
        quiz_status = attempt.status
        if quiz_status is AttemptStatus.PENDING and now > attempt.expires_at:
            quiz_status = AttemptStatus.EXPIRED  # not swept yet: say it as it is
        quiz_link = urls.quiz_url(company, create_quiz_token(attempt.id)) if actionable else None
        quiz = StatusQuizOut(
            status=quiz_status.value,
            answered=answered,
            timed_out=timed_out,
            total=len(attempt.question_ids),
            completed_at=attempt.completed_at,
            url=(
                quiz_link
                if quiz_status in (AttemptStatus.PENDING, AttemptStatus.IN_PROGRESS)
                else None
            ),
            reissue_url=quiz_link if quiz_status is AttemptStatus.EXPIRED else None,
        )
    notice = company_service.privacy_notice(company)
    return ApplicationStatusOut(
        company_name=company.name,
        brand_primary=(company.theme or {}).get("primary_color"),
        logo_url=company.logo_url,
        brand_radius=company_service.brand_radius(company),
        job_title=application.job.title,
        candidate_name=application.candidate.name,
        cv_filename=application.cv_filename,
        cv_reupload_requested=cv_scan.reupload_requested(application),
        applied_at=application.created_at,
        stage=shown_stage,
        quiz=quiz,
        decision_expected_by=decision_on,
        decision_overdue=(
            shown_stage not in {stage.value for stage in CLOSED_STAGES}
            and datetime.now(UTC).date() > decision_on
        ),
        retention_months=notice.retention_months,
        privacy_url=urls.privacy_notice_url(company),
        careers_url=urls.careers_url(company),
        contact_email=notice.privacy_contact_email,
        interviews=[
            _status_interview(interview, company, open_round=actionable)
            for interview in await interviews_service.list_for_application(
                db, company, application.id
            )
            if interview.status is not InterviewStatus.CANCELLED
        ],
    )


@router.post(
    "/applications/{token}/withdraw",
    response_model=dict[str, bool],
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def withdraw_application(token: str, db: DbSession) -> dict[str, bool]:
    """Candidate-initiated withdrawal. Decided applications stay decided,
    except a rejection whose mail is still scheduled: the candidate has not
    been told, so withdrawing wins and the held mail is cancelled."""
    application = await _application_by_status_token_or_404(db, token)
    held_rejection = (
        application.stage is ApplicationStage.REJECTED
        and await scheduled_emails.scheduled_rejection(db, application) is not None
    )
    if application.stage is ApplicationStage.HIRED or (
        application.stage is ApplicationStage.REJECTED and not held_rejection
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This application already has a decision",
        )
    cancelled_rounds: list[tuple[Interview, dict[str, object]]] = []
    if application.stage is not ApplicationStage.WITHDRAWN:
        # same transaction as the stage move: a withdrawn candidate keeps no
        # booked call (the reminder job and the interviewer's calendar)
        cancelled_rounds = await interviews_service.cancel_for_withdrawal(db, application)
        previous = applications_service.move_stage(
            application, ApplicationStage.WITHDRAWN, reason=rejection_reasons.WITHDREW
        )
        # actor NULL = the candidate; the panel timeline reads "withdrew"
        activity.record(
            db,
            company_id=application.company_id,
            type=activity.STAGE_CHANGED,
            application_id=application.id,
            payload={
                "from": previous.value,
                "to": ApplicationStage.WITHDRAWN.value,
                "reason": rejection_reasons.WITHDREW,
            },
        )
        if held_rejection:
            # one transaction: the stage move, its activity and the mail cancel
            # (cancel_for_application commits when it found the scheduled row)
            cancelled = await scheduled_emails.cancel_for_application(
                db, application=application, actor_user_id=None
            )
            if cancelled == 0:
                # the worker released the mail meanwhile: the decision is out
                await db.rollback()
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="This application already has a decision",
                )
        else:
            await db.commit()
    if cancelled_rounds:
        company = await _company_of(db, application)
        for interview, notice in cancelled_rounds:
            await _queue_interviewer_cancel(db, interview, company, application, notice)
    return {"withdrawn": True}


async def _queue_interviewer_cancel(
    db: DbSession,
    interview: Interview,
    company: Company,
    application: Application,
    notice: dict[str, object],
) -> None:
    """The interviewer's cancel notice after a candidate-side cancel (the
    interview link, or a withdrawal), with METHOD:CANCEL fields so the event
    leaves their calendar."""
    candidate = application.candidate
    interviewer = interview.interviewer
    await outbox_service.queue_email(
        db,
        kind="interview_cancelled_interviewer",
        company_id=company.id,
        application_id=application.id,
        to=interviewer.email,
        ref=str(application.id),
        candidate_name=candidate.name,
        candidate_email=candidate.email,
        interviewer_name=interviewer.display_label,
        job_title=application.job.title,
        company_name=company.name,
        cancelled_by="The candidate",
        controller_name=company_service.controller_name(company),
        privacy_url=urls.privacy_notice_url(company),
        **notice,
    )


_NO_REUPLOAD = "This application does not need a new CV"


async def _company_of(db: DbSession, application: Application) -> Company:
    return (
        await db.execute(select(Company).where(Company.id == application.company_id))
    ).scalar_one()


@router.post(
    "/applications/{token}/cv/upload-url",
    response_model=CvUploadTicket,
    dependencies=[rate_limit("upload", lambda: settings.rate_limit_upload_per_minute)],
)
async def application_cv_upload_url(token: str, db: DbSession) -> CvUploadTicket:
    """Upload ticket for a replacement CV, only while the status page asks
    for one (the scanner flagged the file, the application is open)."""
    demo_mode.forbid_upload()
    application = await _application_by_status_token_or_404(db, token)
    if not cv_scan.reupload_requested(application):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=_NO_REUPLOAD)
    return _upload_ticket(await _company_of(db, application))


@router.post(
    "/applications/{token}/cv",
    response_model=dict[str, bool],
    dependencies=[rate_limit("upload", lambda: settings.rate_limit_upload_per_minute)],
)
async def replace_application_cv(token: str, payload: CvReplace, db: DbSession) -> dict[str, bool]:
    """Swap a flagged CV for the uploaded replacement; it is scanned again."""
    application = await _application_by_status_token_or_404(db, token)
    company = await _company_of(db, application)
    try:
        await applications_service.replace_infected_cv(
            db,
            company,
            application,
            cv_object_key=payload.cv_object_key,
            cv_filename=payload.cv_filename,
        )
    except applications_service.CvReplaceNotAllowedError:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=_NO_REUPLOAD) from None
    except applications_service.InvalidCvError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=exc.reason
        ) from None
    return {"replaced": True}


async def _record_privacy_request(db: DbSession, application: Application, *, kind: str) -> None:
    """Notify-only (G0 decision): a Task for the team + an activity entry.

    The task title/note name the candidate on purpose - the task IS the
    request and the admin needs to know who to act for. Repeat clicks
    don't stack open tasks; the activity trail keeps every request."""
    candidate = application.candidate
    title = f"Privacy: {'data' if kind == 'data' else 'deletion'} request - {candidate.name}"
    open_exists = (
        await db.execute(
            select(Task.id)
            .where(
                Task.company_id == application.company_id,
                Task.title == title,
                Task.done_at.is_(None),
            )
            .limit(1)
        )
    ).first()
    if open_exists is None:
        db.add(
            Task(
                company_id=application.company_id,
                created_by=None,
                assignee_user_id=None,
                title=title,
                due_date=date.today() + timedelta(days=14),
                note=(
                    f"{candidate.name} ({candidate.email}) asked via their status page "
                    f"({application.job.title}). GDPR clock: respond within one month."
                ),
            )
        )
    activity.record(
        db,
        company_id=application.company_id,
        type=activity.DATA_REQUESTED if kind == "data" else activity.DELETION_REQUESTED,
        application_id=application.id,
        payload={},
    )
    await db.commit()


@router.post(
    "/applications/{token}/links",
    response_model=StatusLinksReceipt,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def request_status_links(
    token: str, payload: StatusLinksRequest, db: DbSession
) -> StatusLinksReceipt:
    """The expired or incomplete status link's way back (card "Status links:
    a fresh link in every candidate email and a way to get one back"): fresh
    links go to the address on file for every open application there, and
    the answer never says whether there was one."""
    await private_links.recover(db, token, str(payload.email))
    return StatusLinksReceipt(status="received")


@router.post(
    "/applications/{token}/request-data",
    response_model=PrivacyRequestReceipt,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def request_application_data(token: str, db: DbSession) -> PrivacyRequestReceipt:
    """Art. 15 route for candidates: asks the company, never serves the bundle
    itself - a leaked magic link must not become a full-PII download."""
    application = await _application_by_status_token_or_404(db, token)
    await _record_privacy_request(db, application, kind="data")
    return PrivacyRequestReceipt(status="received")


@router.post(
    "/applications/{token}/request-deletion",
    response_model=PrivacyRequestReceipt,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def request_application_deletion(token: str, db: DbSession) -> PrivacyRequestReceipt:
    """Art. 17 route for candidates: notify-only, the controller decides
    (retention-for-claims-defense can be a legitimate refusal)."""
    application = await _application_by_status_token_or_404(db, token)
    await _record_privacy_request(db, application, kind="deletion")
    return PrivacyRequestReceipt(status="received")


async def _invite_by_token_or_error(db: DbSession, token: str) -> UserInvite:
    """Resolve a team-invite token: 404 unknown/revoked, 410 past deadline."""
    invite = await invites_service.invite_by_token(db, token)
    if invite is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invite not found")
    if invite.expires_at <= datetime.now(UTC):
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="This invite has expired")
    return invite


@router.get(
    "/invites/{token}",
    response_model=PublicInviteOut,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def invite_info(token: str, db: DbSession) -> PublicInviteOut:
    """Accept-page context: who's being invited where, before any account exists."""
    invite = await _invite_by_token_or_error(db, token)
    account = await invites_service.account_for_email(db, invite.email)
    return PublicInviteOut(
        email=invite.email,
        company_name=invite.company.name,
        role=invite.role,
        existing_account=account is not None,
        already_member=await invites_service.invitee_has_seat(db, invite, account),
        inviter_label=invites_service.inviter_label(invite),
        expires_at=invite.expires_at,
    )


@router.post(
    "/invites/{token}/accept",
    response_model=UserOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[rate_limit("auth", lambda: settings.rate_limit_auth_per_minute)],
)
async def accept_invite(
    token: str, payload: InviteAcceptRequest, response: Response, db: DbSession
) -> UserOut:
    """Create the invited user, consume the invite, and log the new user in."""
    invite = await _invite_by_token_or_error(db, token)
    try:
        user = await invites_service.accept_invite(db, invite, payload.password)
    except invites_service.InviteExpiredError:
        raise HTTPException(
            status_code=status.HTTP_410_GONE, detail="This invite has expired"
        ) from None
    except invites_service.EmailTakenError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Sign in to join instead.",
        ) from None
    _set_session_cookie(response, user)
    return UserOut.model_validate(user)


async def _interview_by_token_or_404(db: DbSession, token: str) -> Interview:
    interview_id = read_interview_token(token)
    interview = (
        await interviews_service.get_by_id_public(db, interview_id)
        if interview_id is not None
        else None
    )
    if interview is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Interview not found")
    return interview


async def _interview_public(
    db: DbSession, interview: Interview, company: Company
) -> InterviewPublicOut:
    candidate = interview.application.candidate
    display = interview.interviewer.display_label  # display name, else email local part
    completed = interview.is_completed()
    cancelled = interview.status is InterviewStatus.CANCELLED
    pending = interview.status is InterviewStatus.PENDING
    return InterviewPublicOut(
        company_name=company.name,
        brand_primary=(company.theme or {}).get("primary_color"),
        logo_url=company.logo_url,
        brand_radius=company_service.brand_radius(company),
        job_title=interview.application.job.title,
        candidate_first_name=(candidate.name or "there").split()[0],
        title=interview.title,
        description=interview.description,
        duration_minutes=interview.duration_minutes,
        timezone=interview.timezone,
        status=interview.status.value,
        interviewer_display=display,
        available_slots=await interviews_service.live_slots(db, interview),
        scheduled_start=interview.scheduled_start,
        location=interview.location,
        completed=completed,
        started=interview.has_started() and not completed,
        # the past, cancelled and not-yet-booked states (the no-slots dead end)
        # link to the candidate's own status page
        status_token=(
            create_status_token(interview.application_id)
            if completed or cancelled or pending
            else None
        ),
        cancelled_by=await interviews_service.cancelled_by(db, interview),
        privacy_url=urls.privacy_notice_url(company),
    )


async def _interview_company(db: DbSession, interview: Interview) -> Company:
    return (
        await db.execute(select(Company).where(Company.id == interview.company_id))
    ).scalar_one()


@router.get(
    "/interviews/{token}",
    response_model=InterviewPublicOut,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def interview_context(token: str, db: DbSession) -> InterviewPublicOut:
    """Candidate booking page (screen 23) behind its signed magic-link token."""
    interview = await _interview_by_token_or_404(db, token)
    return await _interview_public(db, interview, await _interview_company(db, interview))


async def _queue_booking_mails(
    db: DbSession, interview: Interview, company: Company, *, rescheduled: bool
) -> None:
    """Confirmation to the candidate and invite to the interviewer, each with
    the invite.ics (same UID, current SEQUENCE). Called after the booking
    or reschedule committed; the outbox snapshots every value."""
    assert interview.scheduled_start is not None
    candidate = interview.application.candidate
    interviewer = interview.interviewer
    common: dict[str, object] = {
        "ref": str(interview.application_id),
        "candidate_name": candidate.name,
        "interviewer_name": interviewer.display_label,
        "job_title": interview.application.job.title,
        "company_name": company.name,
        "title": interview.title,
        "description": interview.description,
        "start": interview.scheduled_start,
        "duration_minutes": interview.duration_minutes,
        "timezone": interview.timezone,
        "location": interview.location,
        "uid": ics.interview_uid(interview.id),
        "sequence": interview.ics_sequence,
        "rescheduled": rescheduled,
        "controller_name": company_service.controller_name(company),
        "privacy_url": urls.privacy_notice_url(company),
    }
    await outbox_service.queue_email(
        db,
        kind="interview_confirmed",
        company_id=company.id,
        application_id=interview.application_id,
        to=candidate.email,
        booking_url=urls.interview_url(company, create_interview_token(interview.id)),
        interviewer_email=interviewer.email,
        brand_primary=(company.theme or {}).get("primary_color"),
        **interviews_service.candidate_clock_fields(interview),
        **common,
    )
    await outbox_service.queue_email(
        db,
        kind="interview_scheduled",
        company_id=company.id,
        application_id=interview.application_id,
        to=interviewer.email,
        candidate_email=candidate.email,
        applicant_url=await interviews_service.applicant_url_for_interviewer(
            db, company, interviewer, interview.application_id
        ),
        **common,
    )


@router.get(
    "/interviews/{token}/invite.ics",
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def interview_invite_ics(token: str, db: DbSession) -> Response:
    """The booked interview as a calendar file (METHOD:PUBLISH: a plain
    "add to calendar", no organiser handshake) for clients that strip the
    mailed attachment."""
    interview = await _interview_by_token_or_404(db, token)
    if interview.status is not InterviewStatus.BOOKED:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="not-booked")
    company = await _interview_company(db, interview)
    event = interviews_service.candidate_event(
        interview, company, booking_url=urls.interview_url(company, token)
    )
    return Response(
        content=ics.render(event, method="PUBLISH"),
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="interview.ics"'},
    )


def _scheduling_unavailable() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="Scheduling is temporarily unavailable - please try again later",
    )


def _already_happened() -> HTTPException:
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail="already-happened")


@router.post(
    "/interviews/{token}/book",
    response_model=InterviewPublicOut,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def interview_book(
    token: str, payload: InterviewSlotBody, db: DbSession
) -> InterviewPublicOut:
    interview = await _interview_by_token_or_404(db, token)
    if interview.status is InterviewStatus.CANCELLED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="This interview was cancelled"
        )
    try:
        interview = await interviews_service.book(
            db,
            interview,
            start=payload.start,
            candidate_timezone=payload.timezone,
            candidate_hour12=payload.hour12,
        )
    except interviews_service.AlreadyBookedError:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="already-booked") from None
    except interviews_service.SlotUnavailableError:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="slot-taken") from None
    except interviews_service.LockBusyError:
        raise _scheduling_unavailable() from None
    company = await _interview_company(db, interview)
    await _queue_booking_mails(db, interview, company, rescheduled=False)
    return await _interview_public(db, interview, company)


@router.post(
    "/interviews/{token}/reschedule",
    response_model=InterviewPublicOut,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def interview_reschedule(
    token: str, payload: InterviewSlotBody, db: DbSession
) -> InterviewPublicOut:
    interview = await _interview_by_token_or_404(db, token)
    try:
        interview = await interviews_service.reschedule(
            db,
            interview,
            start=payload.start,
            candidate_timezone=payload.timezone,
            candidate_hour12=payload.hour12,
        )
    except interviews_service.NotBookedError:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="not-booked") from None
    except interviews_service.AlreadyHappenedError:
        raise _already_happened() from None
    except interviews_service.SlotUnavailableError:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="slot-taken") from None
    except interviews_service.LockBusyError:
        raise _scheduling_unavailable() from None
    company = await _interview_company(db, interview)
    await _queue_booking_mails(db, interview, company, rescheduled=True)
    return await _interview_public(db, interview, company)


@router.post(
    "/interviews/{token}/cancel",
    response_model=InterviewPublicOut,
    dependencies=[rate_limit("public", lambda: settings.rate_limit_public_per_minute)],
)
async def interview_cancel(token: str, db: DbSession) -> InterviewPublicOut:
    interview = await _interview_by_token_or_404(db, token)
    was_active = interview.status is not InterviewStatus.CANCELLED
    notice = interviews_service.cancel_notice_fields(interview)  # before the status flips
    try:
        interview = await interviews_service.candidate_cancel(db, interview)
    except interviews_service.AlreadyHappenedError:
        raise _already_happened() from None
    except interviews_service.LockBusyError:
        raise _scheduling_unavailable() from None
    company = await _interview_company(db, interview)
    if was_active and notice:
        candidate = interview.application.candidate
        interviewer = interview.interviewer
        await _queue_interviewer_cancel(db, interview, company, interview.application, notice)
        # the candidate's own confirmation, with METHOD:CANCEL so the event
        # leaves their calendar too
        await outbox_service.queue_email(
            db,
            kind="interview_cancelled",
            company_id=company.id,
            application_id=interview.application_id,
            to=candidate.email,
            ref=str(interview.application_id),
            candidate_name=candidate.name,
            job_title=interview.application.job.title,
            company_name=company.name,
            controller_name=company_service.controller_name(company),
            privacy_url=urls.privacy_notice_url(company),
            interviewer_name=interviewer.display_label,
            interviewer_email=interviewer.email,
            cancelled_by_candidate=True,
            **interviews_service.candidate_clock_fields(interview),
            **notice,
        )
    return await _interview_public(db, interview, company)
