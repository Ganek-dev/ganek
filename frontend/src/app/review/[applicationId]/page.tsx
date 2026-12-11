"use client";

import { ArrowLeft, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { Avatar, Chip, RECOMMENDATION_KEYS, SubmittedBody } from "@/components/ScorecardParts";
import { hasScorecardDraft, ScorecardForm } from "@/components/ScorecardForm";
import {
  ApiError,
  review,
  scorecards,
  type ReviewApplicationListItem,
  type ReviewApplicationOut,
  type ReviewQuizOutcome,
  type Scorecard,
} from "@/lib/api";
import {
  dateLocale,
  formatAge,
  formatAgeWords,
  useLocale,
} from "@/lib/i18n/locale";
import type { Locale, MessageKey } from "@/lib/i18n/messages";
import { formatDateTime } from "@/lib/time";
import { useHeldTitle } from "@/lib/use-held-title";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** The judging view (scorecards spec 5.2): name, job, CV, screening answers,
 * quiz summary, own interview, then the scorecard form. Everything is read
 * from GET /review/applications/{id} and re-read after every write, so
 * `others` and `hidden_until_submitted` always come from the server. Quiz
 * outcomes are information only: no pass/fail reading anywhere. After a
 * submit, save or decline focus lands on the "Your scorecard" heading and a
 * status line says what happened and how long the scorecard stays editable. */

/** Mirrors scorecards_service.EDIT_WINDOW on the backend. */
const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

function editableUntil(row: Scorecard, locale: Locale): string | null {
  if (!row.submitted_at) return null;
  return formatDateTime(
    new Date(new Date(row.submitted_at).getTime() + EDIT_WINDOW_MS).toISOString(),
    undefined,
    dateLocale(locale),
  );
}

const OUTCOME_LABELS: Record<ReviewQuizOutcome, MessageKey> = {
  correct: "review.outcomeCorrect",
  wrong: "review.outcomeWrong",
  timed_out: "review.outcomeTimedOut",
  unanswered: "review.outcomeUnanswered",
};

function Section({
  title,
  id,
  headingRef,
  children,
}: {
  title: string;
  id?: string;
  headingRef?: React.Ref<HTMLHeadingElement>;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="mt-6 scroll-mt-4">
      <h2
        ref={headingRef}
        tabIndex={headingRef ? -1 : undefined}
        className="font-mono text-[11px] font-normal tracking-[0.08em] text-g500 uppercase outline-none"
      >
        {title}
      </h2>
      <div className="mt-2">{children}</div>
    </section>
  );
}

/** Quiz prompts are markdown; the reviewer view only needs inline code
 * (`-p 8080:80`) to read right, so backtick spans become <code> and the
 * rest stays plain text. No markdown library, no HTML from the prompt. */
function PromptText({ text }: { text: string }) {
  const parts = text.split(/`([^`]+)`/);
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <code
            key={index}
            className="rounded-sm bg-muted-fill px-1 py-px font-mono text-[12px]"
          >
            {part}
          </code>
        ) : (
          part
        ),
      )}
    </>
  );
}

function answerText(answer: string | boolean | null, t: T): string {
  if (answer === null || answer === "") return t("review.notAnswered");
  if (answer === true || answer === "yes") return t("review.yes");
  if (answer === false || answer === "no") return t("review.no");
  return answer;
}

function quizSummaryLine(quiz: NonNullable<ReviewApplicationOut["quiz"]>, t: T): string {
  const base = t("review.quizSummary", { correct: quiz.correct, total: quiz.total });
  return quiz.timed_out > 0
    ? t("review.quizTimedOut", { summary: base, count: quiz.timed_out })
    : base;
}

/** "Erika asked for your scorecard 4 days ago - Offer stage", while the
 * caller's own request is open. */
function requestLine(
  data: ReviewApplicationOut,
  now: Date,
  locale: Locale,
  t: T,
): string | null {
  const mine = data.mine;
  if (!mine || mine.state !== "open") return null;
  const who = data.scorecard_requested_by ?? t("review.hiringTeam");
  const parts = [
    new Date(mine.due_from).getTime() > now.getTime()
      ? t("review.askedYouDue", { who })
      : t("review.askedYouAgo", { who, age: formatAgeWords(locale, t, mine.due_from, now) }),
  ];
  if (data.scorecard_reminded_at) parts.push(t("review.reminderSent"));
  parts.push(t("review.stage", { stage: data.stage_label }));
  return parts.join(" - ");
}

function NotAvailable() {
  const { t } = useLocale();
  return (
    <div className="mx-auto max-w-[420px] py-12 text-center">
      <h1 className="font-heading text-[20px] font-semibold">{t("review.notAvailableTitle")}</h1>
      <p className="mt-2 text-[14px] leading-[21px] text-g600">{t("review.notAvailableBody")}</p>
      <Link
        href="/review"
        className="mt-5 inline-flex items-center gap-1.5 text-[13.5px] font-semibold hover:text-accent-text"
      >
        <ArrowLeft aria-hidden className="h-4 w-4" />
        {t("review.backToYourCandidates")}
      </Link>
    </div>
  );
}

function ReadOnlyCard({
  row,
  onEdit,
  own = false,
}: {
  row: Scorecard;
  onEdit?: () => void;
  /** the caller's own card: say how long it stays editable */
  own?: boolean;
}) {
  const { locale, t } = useLocale();
  const until = own && row.can_edit ? editableUntil(row, locale) : null;
  return (
    <div className="rounded-md border border-edge px-3 py-2">
      <div className="flex items-center gap-2">
        {own ? (
          // the section heading already says whose card this is
          row.recommendation ? (
            <span className="text-[13px] font-medium">
              {t("review.recommendationIs", {
                value: t(RECOMMENDATION_KEYS[row.recommendation]),
              })}
            </span>
          ) : null
        ) : (
          <>
            <Avatar label={row.reviewer_label} />
            <span className="text-[13px] font-medium">{row.reviewer_label}</span>
            {row.recommendation ? (
              <Chip>{t(RECOMMENDATION_KEYS[row.recommendation])}</Chip>
            ) : null}
          </>
        )}
        <span className="ml-auto flex items-center gap-2 text-[11.5px] text-g500">
          {row.submitted_at ? formatAge(t, row.submitted_at) : null}
          {row.edited ? ` · ${t("review.edited")}` : null}
          {onEdit && row.can_edit ? (
            <button
              type="button"
              onClick={onEdit}
              className="font-medium text-foreground hover:underline"
            >
              {t("review.edit")}
            </button>
          ) : null}
        </span>
      </div>
      {own && row.state === "submitted" ? (
        <p className="mt-1 text-[11.5px] text-g500">
          {until ? t("review.editableUntil", { date: until }) : t("review.lockedAfter")}
        </p>
      ) : null}
      <SubmittedBody row={row} />
    </div>
  );
}

function nextWaiting(
  items: ReviewApplicationListItem[] | undefined,
  current: string,
): ReviewApplicationListItem | null {
  if (!Array.isArray(items)) return null;
  return (
    items.find((item) => item.scorecard_state === "open" && item.application_id !== current) ??
    null
  );
}

export default function ReviewDetailPage() {
  const { locale, t } = useLocale();
  const { applicationId } = useParams<{ applicationId: string }>();
  const [data, setData] = useState<ReviewApplicationOut | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const [next, setNext] = useState<ReviewApplicationListItem | null>(null);
  const [cvError, setCvError] = useState<string | null>(null);
  // set by a write; the next render that shows the result moves focus
  const focusHeading = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!focusHeading.current || !headingRef.current) return;
    focusHeading.current = false;
    headingRef.current.focus();
  });

  const fail = useCallback((err: unknown) => {
    // 404 = no such request for this reviewer; 422 = a mangled link whose id
    // is not a UUID. Neither gets better on a retry.
    if (err instanceof ApiError && (err.status === 404 || err.status === 422)) setMissing(true);
    else setError(err instanceof Error ? err.message : t("review.loadFailed"));
  }, [t]);

  // Re-read after every write: `others` and `hidden_until_submitted` come
  // from the server, never from the client.
  const load = useCallback(async (): Promise<ReviewApplicationOut | null> => {
    try {
      const out = await review.get(applicationId);
      setData(out);
      setError(null);
      return out;
    } catch (err) {
      fail(err);
      return null;
    }
  }, [applicationId, fail]);

  /** After a write: announce it, move focus to the heading and offer the
   * next candidate still waiting for this reviewer. */
  const settled = useCallback(
    async (out: ReviewApplicationOut | null, verb: "submitted" | "saved" | "declined") => {
      const mine = out?.mine;
      if (verb === "declined") {
        setAnnouncement(t("review.announceDeclined"));
      } else {
        const until = mine && mine.can_edit ? editableUntil(mine, locale) : null;
        const done = t(verb === "saved" ? "review.announceSaved" : "review.announceSubmitted");
        setAnnouncement(
          until ? `${done} ${t("review.announceEditUntil", { date: until })}` : done,
        );
      }
      focusHeading.current = true;
      try {
        setNext(nextWaiting(await review.list(), applicationId));
      } catch {
        setNext(null);
      }
    },
    [applicationId, locale, t],
  );

  /** The CV link is presigned on each click, so it never expires on an open
   * tab, and only a real open lands in the access log. The tab opens inside
   * the click so popup blockers allow it, then follows the fresh link. */
  const openCv = useCallback(async () => {
    setCvError(null);
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    try {
      const { download_url } = await review.cv(applicationId);
      if (tab) tab.location.href = download_url;
      else window.open(download_url, "_blank", "noopener");
    } catch (err) {
      tab?.close();
      setCvError(err instanceof Error ? err.message : t("review.cvFailed"));
    }
  }, [applicationId, t]);

  useEffect(() => {
    let cancelled = false;
    review
      .get(applicationId)
      .then((out) => {
        if (cancelled) return;
        setData(out);
        // a reload mid-edit comes back to the edit form with the kept draft
        if (out.mine?.state === "submitted" && out.mine.can_edit) {
          if (hasScorecardDraft(`${applicationId}:edit`)) setEditing(true);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) fail(err);
      });
    return () => {
      cancelled = true;
    };
  }, [applicationId, attempt, fail]);

  // the candidate is named once the read lands; before that, and for a
  // candidate who is not available, the tab still says where it is
  const scorecardWord = t("review.scorecard");
  useHeldTitle(
    data ? `${data.candidate_name} - ${scorecardWord} - Ganek` : `${scorecardWord} - Ganek`,
  );

  if (missing) return <NotAvailable />;
  if (error && !data) {
    return (
      <div role="alert" className="py-8">
        <p className="text-[14px] text-red-600 dark:text-red-400">{error}</p>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setAttempt((n) => n + 1);
          }}
          className="mt-3 inline-flex h-9 items-center rounded-md border-[1.5px] border-edge px-4 text-[13.5px] font-semibold hover:border-accent hover:text-accent-text"
        >
          {t("review.retry")}
        </button>
      </div>
    );
  }
  if (!data) {
    return (
      <div aria-busy="true" className="space-y-3">
        {[0, 1, 2].map((n) => (
          <div
            key={n}
            data-testid="review-skeleton"
            className="h-24 animate-pulse rounded-md bg-muted-fill"
          />
        ))}
      </div>
    );
  }

  const { mine, interview, quiz } = data;
  const request = requestLine(data, new Date(), locale, t);
  const requester = data.scorecard_requested_by ?? t("review.hiringTeamLower");

  return (
    <div>
      <Link
        href="/review"
        className="inline-flex items-center gap-1.5 text-[12.5px] text-g600 hover:text-accent-text"
      >
        <ArrowLeft aria-hidden className="h-3.5 w-3.5" />
        {t("review.yourCandidates")}
      </Link>
      <h1 className="mt-3 font-heading text-[22px] font-semibold">{data.candidate_name}</h1>
      <p className="text-[14px] text-g600">
        {data.job_url ? (
          <a
            href={data.job_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 hover:text-accent-text hover:underline"
          >
            {data.job_title}
            <ExternalLink aria-hidden className="h-3.5 w-3.5" />
            <span className="sr-only">{t("review.opensNewTab")}</span>
          </a>
        ) : (
          data.job_title
        )}
      </p>
      {request ? (
        <p className="mt-2 text-[13.5px] text-g600">
          {request}
          {" · "}
          <a href="#your-scorecard" className="font-semibold text-accent-text hover:underline">
            {t("review.goToScorecard")}
          </a>
        </p>
      ) : null}

      {data.has_cv ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <button
            type="button"
            onClick={() => void openCv()}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border-[1.5px] border-edge px-3.5 text-[13.5px] font-semibold hover:border-accent hover:text-accent-text"
          >
            <ExternalLink aria-hidden className="h-4 w-4" />
            {t("review.openCv")}
          </button>
          {cvError ? (
            <p role="alert" className="text-[13px] text-red-600 dark:text-red-400">
              {t("review.cvFailed")}. {cvError}{" "}
              <button
                type="button"
                onClick={() => void openCv()}
                className="font-semibold text-accent-text hover:underline"
              >
                {t("review.retry")}
              </button>
            </p>
          ) : null}
        </div>
      ) : null}

      {data.screening_answers.length > 0 ? (
        <Section title={t("review.screeningAnswers")}>
          <ul className="divide-y divide-divider rounded-md border border-edge">
            {data.screening_answers.map((answer, index) => (
              <li key={index} className="px-3.5 py-2.5">
                <p className="text-[12.5px] text-g500">{answer.prompt}</p>
                <p className="text-sm">{answerText(answer.answer, t)}</p>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title={t("review.quiz")}>
        {quiz ? (
          <div>
            <p className="text-[14px]">{quizSummaryLine(quiz, t)}</p>
            <ul className="mt-2 divide-y divide-divider rounded-md border border-edge">
              {quiz.questions.map((question, index) => (
                <li key={index} className="flex items-start justify-between gap-3 px-3.5 py-2">
                  <div className="min-w-0">
                    <p className="text-[13px] leading-[19px]">
                      <PromptText text={question.prompt} />
                    </p>
                    <p className="mt-0.5 font-mono text-[11.5px] text-g500">
                      {question.tag ? `${question.tag} · ` : ""}
                      {t("review.difficulty", { n: question.difficulty })}
                    </p>
                  </div>
                  <Chip>{t(OUTCOME_LABELS[question.outcome])}</Chip>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-[13.5px] text-g600">{t("review.noQuiz")}</p>
        )}
      </Section>

      {interview ? (
        <Section title={t("review.yourInterview")}>
          <p className="text-[14px]">
            {interview.scheduled_start
              ? `${formatDateTime(interview.scheduled_start, interview.timezone, dateLocale(locale))} (${interview.timezone})`
              : t("review.timeTbc")}
            {" · "}
            {t("review.minutes", { n: interview.duration_minutes })}
            {interview.location ? ` · ${interview.location}` : ""}
          </p>
        </Section>
      ) : null}

      {mine ? (
        <Section title={t("review.yourScorecard")} id="your-scorecard" headingRef={headingRef}>
          <p role="status" className="text-[13px] text-g600 empty:hidden">
            {announcement}
          </p>
          {announcement && next ? (
            <Link
              href={`/review/${next.application_id}`}
              className="mb-2 inline-flex h-11 items-center gap-1.5 text-[13px] font-semibold text-accent-text hover:underline sm:h-8"
            >
              {t("review.nextWaiting", { name: next.candidate_name })}
            </Link>
          ) : null}
          {mine.state === "open" ? (
            <div className="rounded-md border border-edge p-3">
              <ScorecardForm
                criteria={mine.criteria}
                submitLabel={t("review.submitScorecard")}
                declinePrompt={t("review.declinePrompt", {
                  who: requester,
                  name: data.candidate_name,
                })}
                draftKey={`${applicationId}:new`}
                onSubmit={async (body) => {
                  await scorecards.submit(applicationId, body);
                  await settled(await load(), "submitted");
                }}
                onDecline={async () => {
                  await scorecards.decline(applicationId);
                  await settled(await load(), "declined");
                }}
              />
            </div>
          ) : mine.state === "declined" ? (
            <p className="text-[13.5px] text-g600">{t("review.youDeclined")}</p>
          ) : editing && mine.state === "submitted" ? (
            <div className="rounded-md border border-edge p-3">
              <ScorecardForm
                criteria={mine.criteria}
                initial={mine}
                submitLabel={t("review.saveChanges")}
                busyLabel={t("review.saving")}
                draftKey={`${applicationId}:edit`}
                onCancel={() => setEditing(false)}
                onSubmit={async (body) => {
                  await scorecards.submit(applicationId, body);
                  setEditing(false);
                  await settled(await load(), "saved");
                }}
              />
            </div>
          ) : (
            <ReadOnlyCard
              row={mine}
              own
              onEdit={() => {
                setAnnouncement("");
                setEditing(true);
              }}
            />
          )}
        </Section>
      ) : null}

      {mine?.state === "open" && data.hidden_until_submitted ? (
        <p className="mt-4 text-[13px] text-g600">{t("review.othersHidden")}</p>
      ) : null}
      {mine?.state === "submitted" && !data.hidden_until_submitted && data.others.length === 0 ? (
        <p className="mt-4 text-[13px] text-g600">{t("review.noColleagues")}</p>
      ) : null}
      {data.others.length > 0 ? (
        <Section title={t("review.colleagues")}>
          <ul className="space-y-2">
            {data.others.map((row) => (
              <li key={row.id}>
                <ReadOnlyCard row={row} />
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 text-[12.5px] text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}
