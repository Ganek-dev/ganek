"use client";

import { ArrowLeft, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { Avatar, Chip, SubmittedBody } from "@/components/ScorecardParts";
import { hasScorecardDraft, ScorecardForm } from "@/components/ScorecardForm";
import {
  ApiError,
  RECOMMENDATION_LABELS,
  review,
  scorecards,
  type ReviewApplicationListItem,
  type ReviewApplicationOut,
  type ReviewQuizOutcome,
  type Scorecard,
} from "@/lib/api";
import { ageInWords, formatDateTime, relativeTime } from "@/lib/time";
import { useHeldTitle } from "@/lib/use-held-title";

/** The judging view (scorecards spec 5.2): name, job, CV, screening answers,
 * quiz summary, own interview, then the scorecard form. Everything is read
 * from GET /review/applications/{id} and re-read after every write, so
 * `others` and `hidden_until_submitted` always come from the server. Quiz
 * outcomes are information only: no pass/fail reading anywhere. After a
 * submit, save or decline focus lands on the "Your scorecard" heading and a
 * status line says what happened and how long the scorecard stays editable. */

/** Mirrors scorecards_service.EDIT_WINDOW on the backend. */
const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

function editableUntil(row: Scorecard): string | null {
  if (!row.submitted_at) return null;
  return formatDateTime(new Date(new Date(row.submitted_at).getTime() + EDIT_WINDOW_MS).toISOString());
}

const OUTCOME_LABELS: Record<ReviewQuizOutcome, string> = {
  correct: "Correct",
  wrong: "Wrong",
  timed_out: "Timed out",
  unanswered: "Unanswered",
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

function answerText(answer: string | boolean | null): string {
  if (answer === null || answer === "") return "Not answered";
  if (answer === true) return "Yes";
  if (answer === false) return "No";
  if (answer === "yes") return "Yes";
  if (answer === "no") return "No";
  return answer;
}

function quizSummaryLine(quiz: NonNullable<ReviewApplicationOut["quiz"]>): string {
  const base = `${quiz.correct} of ${quiz.total} correct`;
  return quiz.timed_out > 0 ? `${base}, ${quiz.timed_out} timed out` : base;
}

/** "Erika asked for your scorecard 4 days ago - Offer stage", while the
 * caller's own request is open. */
function requestLine(data: ReviewApplicationOut, now: Date): string | null {
  const mine = data.mine;
  if (!mine || mine.state !== "open") return null;
  const who = data.scorecard_requested_by ?? "The hiring team";
  const when =
    new Date(mine.due_from).getTime() > now.getTime()
      ? ", due after the interview"
      : ` ${ageInWords(mine.due_from, now)}`;
  const reminder = data.scorecard_reminded_at ? " - reminder sent" : "";
  return `${who} asked for your scorecard${when}${reminder} - ${data.stage_label} stage`;
}

function NotAvailable() {
  return (
    <div className="mx-auto max-w-[420px] py-12 text-center">
      <h1 className="font-heading text-[20px] font-semibold">This candidate is not available</h1>
      <p className="mt-2 text-[14px] leading-[21px] text-g600">
        You may no longer have access to this application.
      </p>
      <Link
        href="/review"
        className="mt-5 inline-flex items-center gap-1.5 text-[13.5px] font-semibold hover:text-accent"
      >
        <ArrowLeft aria-hidden className="h-4 w-4" />
        Back to your candidates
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
  const until = own && row.can_edit ? editableUntil(row) : null;
  return (
    <div className="rounded-md border border-edge px-3 py-2">
      <div className="flex items-center gap-2">
        <Avatar label={row.reviewer_label} />
        <span className="text-[13px] font-medium">{row.reviewer_label}</span>
        {row.recommendation ? <Chip>{RECOMMENDATION_LABELS[row.recommendation]}</Chip> : null}
        <span className="ml-auto flex items-center gap-2 text-[11.5px] text-g500">
          {row.submitted_at ? relativeTime(row.submitted_at) : null}
          {row.edited ? " · edited" : null}
          {onEdit && row.can_edit ? (
            <button
              type="button"
              onClick={onEdit}
              className="font-medium text-foreground hover:underline"
            >
              Edit
            </button>
          ) : null}
        </span>
      </div>
      {own && row.state === "submitted" ? (
        <p className="mt-1 text-[11.5px] text-g500">
          {until ? `Editable until ${until}` : "Locked 24 hours after submitting"}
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
    if (err instanceof ApiError && err.status === 404) setMissing(true);
    else setError(err instanceof Error ? err.message : "Failed to load this candidate");
  }, []);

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
        setAnnouncement("Declined. You will not be asked for this scorecard again.");
      } else {
        const until = mine && mine.can_edit ? editableUntil(mine) : null;
        setAnnouncement(
          until
            ? `Scorecard ${verb}. You can edit it until ${until}.`
            : `Scorecard ${verb}.`,
        );
      }
      focusHeading.current = true;
      try {
        setNext(nextWaiting(await review.list(), applicationId));
      } catch {
        setNext(null);
      }
    },
    [applicationId],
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
      setCvError(err instanceof Error ? err.message : "The CV could not be opened");
    }
  }, [applicationId]);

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
  useHeldTitle(data ? `${data.candidate_name} - Scorecard - Ganek` : "Scorecard - Ganek");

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
          className="mt-3 inline-flex h-9 items-center rounded-md border-[1.5px] border-edge px-4 text-[13.5px] font-semibold hover:border-accent hover:text-accent"
        >
          Retry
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
  const request = requestLine(data, new Date());
  const requester = data.scorecard_requested_by ?? "the hiring team";

  return (
    <div>
      <Link
        href="/review"
        className="inline-flex items-center gap-1.5 text-[12.5px] text-g600 hover:text-accent"
      >
        <ArrowLeft aria-hidden className="h-3.5 w-3.5" />
        Your candidates
      </Link>
      <h1 className="mt-3 font-heading text-[22px] font-semibold">{data.candidate_name}</h1>
      <p className="text-[14px] text-g600">{data.job_title}</p>
      {request ? (
        <p className="mt-2 text-[13.5px] text-g600">
          {request}
          {" · "}
          <a href="#your-scorecard" className="font-semibold text-accent-text hover:underline">
            Go to scorecard
          </a>
        </p>
      ) : null}

      {data.has_cv ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <button
            type="button"
            onClick={() => void openCv()}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border-[1.5px] border-edge px-3.5 text-[13.5px] font-semibold hover:border-accent hover:text-accent"
          >
            <ExternalLink aria-hidden className="h-4 w-4" />
            Open CV
          </button>
          {cvError ? (
            <p role="alert" className="text-[13px] text-red-600 dark:text-red-400">
              The CV could not be opened. {cvError}{" "}
              <button
                type="button"
                onClick={() => void openCv()}
                className="font-semibold text-accent-text hover:underline"
              >
                Retry
              </button>
            </p>
          ) : null}
        </div>
      ) : null}

      {data.screening_answers.length > 0 ? (
        <Section title="Screening answers">
          <ul className="divide-y divide-divider rounded-md border border-edge">
            {data.screening_answers.map((answer, index) => (
              <li key={index} className="px-3.5 py-2.5">
                <p className="text-[12.5px] text-g500">{answer.prompt}</p>
                <p className="text-sm">{answerText(answer.answer)}</p>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title="Quiz">
        {quiz ? (
          <div>
            <p className="text-[14px] font-medium">
              {quizSummaryLine(quiz)}
              {quiz.score !== null ? (
                <span className="ml-2 font-mono text-[12.5px] font-normal text-g600">
                  {Math.round(quiz.score * 100)}%
                </span>
              ) : null}
            </p>
            <ul className="mt-2 divide-y divide-divider rounded-md border border-edge">
              {quiz.questions.map((question, index) => (
                <li key={index} className="flex items-center justify-between gap-3 px-3.5 py-2">
                  <span className="text-[13px]">{question.prompt}</span>
                  <Chip>{OUTCOME_LABELS[question.outcome]}</Chip>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-[13.5px] text-g600">No completed quiz</p>
        )}
      </Section>

      {interview ? (
        <Section title="Your interview">
          <p className="text-[14px]">
            {interview.scheduled_start
              ? `${formatDateTime(interview.scheduled_start, interview.timezone)} (${interview.timezone})`
              : "Time to be confirmed"}
            {" · "}
            {interview.duration_minutes} min
            {interview.location ? ` · ${interview.location}` : ""}
          </p>
        </Section>
      ) : null}

      {mine ? (
        <Section title="Your scorecard" id="your-scorecard" headingRef={headingRef}>
          <p role="status" className="text-[13px] text-g600 empty:hidden">
            {announcement}
          </p>
          {announcement && next ? (
            <Link
              href={`/review/${next.application_id}`}
              className="mb-2 inline-flex h-11 items-center gap-1.5 text-[13px] font-semibold text-accent-text hover:underline sm:h-8"
            >
              Next waiting candidate: {next.candidate_name}
            </Link>
          ) : null}
          {mine.state === "open" ? (
            <div className="rounded-md border border-edge p-3">
              <ScorecardForm
                criteria={mine.criteria}
                submitLabel="Submit scorecard"
                declinePrompt={`Tell ${requester} you can't assess ${data.candidate_name}?`}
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
            <p className="text-[13.5px] text-g600">You declined to assess this candidate.</p>
          ) : editing && mine.state === "submitted" ? (
            <div className="rounded-md border border-edge p-3">
              <ScorecardForm
                criteria={mine.criteria}
                initial={mine}
                submitLabel="Save changes"
                busyLabel="Saving"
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
        <p className="mt-4 text-[13px] text-g600">
          Colleagues&apos; scorecards appear after you submit yours.
        </p>
      ) : null}
      {data.others.length > 0 ? (
        <Section title="Colleagues">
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
