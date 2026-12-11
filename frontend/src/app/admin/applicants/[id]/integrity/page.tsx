"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  ArrowLeft,
  Check,
  ClipboardPaste,
  Clock,
  Eye,
  EyeOff,
  RotateCcw,
  Scaling,
  Zap,
  type LucideIcon,
} from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  api,
  applications,
  team,
  type ApplicationOut,
  type QuizAnswerReview,
  type QuizResult,
  type TeamUser,
} from "@/lib/api";
import { applicantListHref } from "@/lib/applicant-filters";
import {
  MARK_LABELS,
  describeEvent,
  timelineMarks,
  timelineSummary,
  type TimelineMark,
} from "@/lib/integrity-events";
import { describeFlag, flagQuestions } from "@/lib/integrity-flags";
import { attemptStateLabel } from "@/lib/quiz-state";

/** Integrity review, handoff screen 24. The flags lead, one sentence each
 * with the questions they point at; then a compact row of counters, the
 * session timeline (answer time against each question's limit, a glyph per
 * kind of event) and the event log, where every row reads against the
 * limit and says what happened to the question. Last come the two
 * decisions - mark reviewed, invalidate & re-invite - each confirmed in a
 * dialog - and below them extra time, an accommodation and not a verdict.
 * The page is one heading outline (the h1 names the candidate, every card
 * title is an h2) in neutral tones: a flag is something to read, not an
 * alarm. Links back to the applicants list keep the list's filters and
 * reopen this applicant.
 * A quiz that is pending or still running has nothing to review, so it gets
 * one state line and no counters or decisions; a finished attempt without
 * flags says so and offers no decision. Load failures are said in plain
 * words with a Retry - the server's own message is never printed.
 * Rejecting happens in the applicant panel, where the reason and the
 * candidate email are (owner decision 2026-12-06). Flags inform humans;
 * nothing here auto-rejects. */

function formatMinSec(ms: number): string {
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function formatTaken(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return `${date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false })}`;
}

const MARK_ICONS: Record<TimelineMark, LucideIcon> = {
  blur: EyeOff,
  paste: ClipboardPaste,
  resize: Scaling,
  fast: Zap,
};

const LOAD_FAILED = "Couldn't load this quiz review";
const ANSWERS_FAILED =
  "Couldn't load the answers for this attempt, so the session timeline and event log are missing.";
const REFRESH_FAILED =
  "Couldn't refresh this review. What you see may be out of date.";
const ACTION_FAILED =
  "That didn't go through. Nothing was changed - try again.";

/** Bar area of the session timeline, in px. */
const TIMELINE_HEIGHT = 64;

export default function IntegrityReviewPage() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  // back to the same applicant, in the list the reviewer came from
  const backHref = applicantListHref(searchParams, { selected: id });
  const [app, setApp] = useState<ApplicationOut | null>(null);
  // null until the job lookup settles: the first paint waits for it, so the
  // line under the heading does not rewrap and push the page down
  const [jobTitle, setJobTitle] = useState<string | null>(null);
  const [answers, setAnswers] = useState<QuizAnswerReview[] | null>(null);
  // the application itself did not load (or reload)
  const [loadFailed, setLoadFailed] = useState(false);
  // the answers did not load: the page must not pass for a clean attempt
  const [answersFailed, setAnswersFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<
    "review" | "reissue" | "extra-time" | null
  >(null);
  const [busy, setBusy] = useState(false);
  // a second Enter can land before the busy render: one request at a time
  const inFlight = useRef(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [reviewNote, setReviewNote] = useState("");
  // names the reviewer; null until loaded (the line then shows the date only)
  const [members, setMembers] = useState<TeamUser[] | null>(null);
  // "" = follow the attempt; the select shows the current grant until changed
  const [extraTime, setExtraTime] = useState<string>("");

  const loadAnswers = useCallback(() => {
    applications
      .quizAnswers(id)
      .then((list) => {
        setAnswers(list);
        setAnswersFailed(false);
      })
      .catch(() => {
        setAnswers([]);
        setAnswersFailed(true);
      });
  }, [id]);

  const reload = useCallback(() => {
    applications
      .get(id)
      .then((data) => {
        setApp(data);
        setLoadFailed(false);
        api.jobs
          .get(data.job_id)
          .then((job) => setJobTitle(job.title))
          .catch(() => setJobTitle((current) => current ?? ""));
        if (data.quiz_attempt?.status === "completed") {
          loadAnswers();
        } else {
          setAnswers([]);
          setAnswersFailed(false);
        }
      })
      .catch(() => setLoadFailed(true));
  }, [id, loadAnswers]);
  useEffect(reload, [reload]);

  function retry() {
    setLoadFailed(false);
    reload();
  }

  const reviewerId = app?.quiz_attempt?.integrity?.review?.by_user_id;
  useEffect(() => {
    if (reviewerId === undefined) return;
    let cancelled = false;
    team
      .list()
      .then((list) => {
        if (!cancelled) setMembers(list);
      })
      .catch(() => {
        // stays null: the reviewed line falls back to the date alone
      });
    return () => {
      cancelled = true;
    };
  }, [reviewerId]);

  async function act(action: () => Promise<unknown>, done: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    setNotice(null);
    setBusy(true);
    setConfirming(null);
    try {
      await action();
      setNotice(done);
      reload();
    } catch {
      setError(ACTION_FAILED);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  if (app === null && loadFailed) {
    return (
      <section className="admin-focus max-w-[880px] space-y-3">
        <h1 className="font-heading text-[22px] font-semibold tracking-[-0.01em]">
          Integrity review
        </h1>
        <div role="alert" className="card p-4">
          <p className="text-[13.5px] font-semibold">{LOAD_FAILED}</p>
          <p className="mt-1 text-[13px] leading-[20px] text-g600">
            Nothing was changed. Try again, or go back to the applicants list.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={retry}
              className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill"
            >
              Retry
            </button>
            <Link
              href={backHref}
              className="inline-flex items-center gap-1 text-[13px] text-g600 underline underline-offset-2 hover:text-g700"
            >
              <ArrowLeft aria-hidden className="h-3.5 w-3.5" />
              Back to applicants
            </Link>
          </div>
        </div>
      </section>
    );
  }

  // one paint for the whole review: the application, its job title and the
  // answers arrive together, so nothing is inserted above what is being read
  if (app === null || jobTitle === null || answers === null) {
    return (
      <section aria-busy="true" className="max-w-[880px] space-y-4">
        <div>
          <div className="h-[18px] w-20 animate-pulse rounded-sm bg-muted-fill" />
          <div className="mt-1 h-[33px] w-72 max-w-full animate-pulse rounded-sm bg-muted-fill" />
          <div className="mt-1 h-5 w-64 max-w-full animate-pulse rounded-sm bg-muted-fill" />
        </div>
        <div className="h-[168px] animate-pulse rounded-lg bg-muted-fill" />
        <div className="h-[46px] animate-pulse rounded-lg bg-muted-fill" />
        <div className="h-[180px] animate-pulse rounded-lg bg-muted-fill" />
      </section>
    );
  }

  const attempt: QuizResult | null = app.quiz_attempt;
  const integrity = attempt?.integrity ?? {};
  const flags = integrity.flags ?? [];
  const review = integrity.review;
  const reviewed = review !== undefined;
  const reviewedOn = formatTaken(review?.at ?? null);
  const reviewer =
    review === undefined || members === null
      ? null
      : (members.find((member) => member.id === review.by_user_id)
          ?.display_label ?? "a former teammate");
  const needsReview = flags.length > 0 && !reviewed;
  const completed = attempt?.status === "completed";
  // nothing has been recorded that a human could review yet
  const stateLine =
    attempt === null
      ? `${attemptStateLabel(null)} - nothing to review`
      : attempt.status === "pending"
        ? `${attemptStateLabel("pending")} - nothing recorded yet`
        : attempt.status === "in_progress"
          ? `${attemptStateLabel("in_progress")} - nothing to review until it is finished`
          : null;
  const clean = completed && flags.length === 0;
  // a clean attempt has no decision to make; the row stays when there is
  // a review to reopen or the candidate asked for a new link
  const showDecision =
    attempt !== null &&
    stateLine === null &&
    (!clean || reviewed || integrity.reissue_requested !== undefined);
  const scorePercent =
    attempt?.score === null || attempt?.score === undefined
      ? null
      : Math.round(attempt.score * 100);
  const taken = formatTaken(attempt?.completed_at ?? null);
  const currentMultiplier = String(attempt?.time_multiplier ?? 1);
  const chosenMultiplier = extraTime === "" ? currentMultiplier : extraTime;
  const multiplierChanged = chosenMultiplier !== currentMultiplier;
  // serve order, the numbering the timeline and the event log use
  const positions =
    answers.length === 0
      ? undefined
      : Object.fromEntries(
          answers.map((answer, index) => [answer.question_id, index + 1]),
        );
  // non-zero counters first: an attempt flagged only for speed does not
  // open on four zeros
  const stats = [
    {
      label: "Focus lost",
      value: String(integrity.blur_count ?? 0),
      zero: !integrity.blur_count,
    },
    {
      label: "Time away from quiz window",
      value: formatMinSec(integrity.blur_total_ms ?? 0),
      zero: !integrity.blur_total_ms,
    },
    {
      label: "Window resized",
      value: String(integrity.resize_count ?? 0),
      zero: !integrity.resize_count,
    },
    {
      label: "Paste events",
      value: String(integrity.paste_count ?? 0),
      zero: !integrity.paste_count,
    },
  ].sort((a, b) => Number(a.zero) - Number(b.zero));
  // one scale for every bar: the longest limit or answer in the attempt
  const timelineScaleMs = Math.max(
    1000,
    ...answers.map((answer) =>
      Math.max(answer.time_limit_seconds * 1000, answer.response_ms ?? 0),
    ),
  );
  const marksShown = (["blur", "paste", "resize", "fast"] as const).filter(
    (mark) => answers.some((answer) => timelineMarks(answer).includes(mark)),
  );

  return (
    <section className="admin-focus max-w-[880px] space-y-4">
      <div>
        <Link
          href={backHref}
          className="inline-flex items-center gap-1 text-[12.5px] text-g500 hover:text-g700"
        >
          <ArrowLeft aria-hidden className="h-3.5 w-3.5" />
          Applicants
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-2.5">
          <h1 className="font-heading text-[22px] font-semibold tracking-[-0.01em]">
            {app.candidate.name}{" "}
            <span className="text-g500">- Integrity review</span>
          </h1>
          {needsReview ? (
            <span className="inline-flex h-6 items-center gap-1 rounded-full border border-edge bg-muted-fill px-2.5 text-[11.5px] font-medium text-g700">
              <Eye aria-hidden className="h-3 w-3" />
              needs review
            </span>
          ) : null}
          {reviewed ? (
            <span className="inline-flex h-6 items-center gap-1 rounded-full border border-edge bg-muted-fill px-2.5 text-[11.5px] font-medium text-g600">
              <Check aria-hidden className="h-3 w-3" />
              reviewed
            </span>
          ) : null}
          {integrity.reissue ? (
            <span className="inline-flex h-6 items-center gap-1 rounded-full border border-edge bg-muted-fill px-2.5 text-[11.5px] font-medium text-g600">
              <RotateCcw aria-hidden className="h-3 w-3" />
              re-issued (
              {integrity.reissue.reason === "expired"
                ? "link expired"
                : integrity.reissue.reason === "accommodation"
                  ? "extra time"
                  : "integrity"}
              {integrity.reissue.mode === "auto" ? ", auto" : ""})
            </span>
          ) : null}
          {integrity.accommodation ? (
            <span className="inline-flex h-6 items-center gap-1 rounded-full border border-edge bg-muted-fill px-2.5 text-[11.5px] font-medium text-g600">
              <Clock aria-hidden className="h-3 w-3" />
              extra time {integrity.accommodation.time_multiplier}x
            </span>
          ) : null}
          {integrity.extra_time_requested &&
          (attempt?.time_multiplier ?? 1) <= 1 ? (
            <span className="inline-flex h-6 items-center gap-1 rounded-full border border-edge bg-muted-fill px-2.5 text-[11.5px] font-medium text-g700">
              <Clock aria-hidden className="h-3 w-3" />
              candidate asked for extra time
            </span>
          ) : null}
          {integrity.reissue_requested ? (
            <span className="inline-flex h-6 items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 text-[11.5px] font-medium text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
              candidate requested a new link
            </span>
          ) : null}
        </div>
        <p className="mt-1 text-[13px] text-g500">
          {jobTitle ? `${jobTitle} quiz` : "Assessment"}
          {scorePercent !== null ? (
            <>
              {" "}
              · scored <b className="font-semibold text-g700">{scorePercent}</b>
            </>
          ) : (
            <> · {attempt?.status ?? "no attempt"}</>
          )}
          {taken ? ` · taken ${taken}` : ""}
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      {loadFailed ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2.5 text-[13px] text-g700"
        >
          <p>{REFRESH_FAILED}</p>
          <button
            type="button"
            onClick={retry}
            className="inline-flex h-7 items-center rounded-md border border-edge bg-surface px-2.5 text-[12.5px] font-medium text-g700 hover:bg-muted-fill"
          >
            Retry
          </button>
        </div>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="text-sm text-emerald-700 dark:text-emerald-400"
        >
          {notice}
        </p>
      ) : null}

      {stateLine !== null ? (
        <p className="card px-4 py-3 text-[13px] text-g700">{stateLine}</p>
      ) : null}
      {clean ? (
        <p className="card flex items-center gap-2 px-4 py-3 text-[13px] text-g700">
          <Check aria-hidden className="h-3.5 w-3.5 text-g500" />
          No integrity flags on this attempt
        </p>
      ) : null}

      {flags.map((flag) => {
        const copy = describeFlag(flag, { integrity, positions, scorePercent });
        const affected = flagQuestions(flag, positions);
        return (
          <div key={flag.code} data-flag={flag.code} className="card p-4">
            <h2 className="flex flex-wrap items-baseline gap-x-2 text-[13.5px] font-semibold">
              {copy ? copy.title : flag.summary}
              {affected ? (
                <span className="font-mono text-[11.5px] font-normal text-g600">
                  <span className="sr-only">Affected questions: </span>
                  {affected}
                </span>
              ) : null}
            </h2>
            {copy ? (
              <dl className="mt-1.5 max-w-[68ch] space-y-1.5 text-[13px] leading-[20px] text-g600">
                <div>
                  <dt className="inline font-medium text-g700">Recorded: </dt>
                  <dd className="inline">{copy.recorded}</dd>
                </div>
                <div>
                  <dt className="inline font-medium text-g700">
                    Common innocent causes:{" "}
                  </dt>
                  <dd className="inline">{copy.causes}</dd>
                </div>
                <div>
                  <dt className="inline font-medium text-g700">
                    What to check:{" "}
                  </dt>
                  <dd className="inline">{copy.check}</dd>
                </div>
              </dl>
            ) : (
              <p className="mt-1 max-w-[68ch] text-[13px] leading-[20px] text-g600">
                {flag.detail}
              </p>
            )}
          </div>
        );
      })}

      {flags.length > 0 ? (
        <p className="max-w-[68ch] text-[12.5px] leading-[18px] text-g500">
          A flag is something the browser recorded, not a finding. When in
          doubt, re-invite rather than reject.
        </p>
      ) : null}

      {stateLine === null ? (
        <dl
          aria-label="Recorded in this attempt"
          className="card flex flex-wrap gap-x-6 gap-y-1.5 px-4 py-3 text-[13px]"
        >
          {stats.map((stat) => (
            <div key={stat.label} className="flex items-baseline gap-1.5">
              <dt className="text-g500">{stat.label}</dt>
              <dd
                className={`font-mono font-semibold ${stat.zero ? "text-g500" : ""}`}
              >
                {stat.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {answersFailed ? (
        <div
          role="alert"
          className="card flex flex-wrap items-center gap-2.5 p-4"
        >
          <p className="mr-auto text-[13px] leading-[20px] text-g700">
            {ANSWERS_FAILED}
          </p>
          <button
            type="button"
            onClick={loadAnswers}
            className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill"
          >
            Retry
          </button>
        </div>
      ) : null}

      {answers.length > 0 ? (
        <div className="card p-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[13.5px] font-semibold">Session timeline</h2>
            <p className="font-mono text-[11px] text-g500">
              {answers.length} questions
              {integrity.avg_answer_ms
                ? ` · ~${Math.round(integrity.avg_answer_ms / 1000)}s avg`
                : ""}
            </p>
          </div>
          {/* the picture is for sighted readers; the same facts follow as text */}
          <div aria-hidden className="mt-3 flex items-end gap-1.5">
            {answers.map((answer, index) => {
              const marks = timelineMarks(answer);
              const height =
                answer.response_ms === null
                  ? 0
                  : Math.max(
                      3,
                      (answer.response_ms / timelineScaleMs) * TIMELINE_HEIGHT,
                    );
              const limitAt =
                ((answer.time_limit_seconds * 1000) / timelineScaleMs) *
                TIMELINE_HEIGHT;
              return (
                <div
                  key={answer.question_id}
                  data-timeline-question={index + 1}
                  className="flex min-w-0 flex-1 flex-col items-center gap-1"
                >
                  <div className="flex min-h-3.5 flex-wrap justify-center gap-0.5 text-g700">
                    {marks.map((mark) => {
                      const Icon = MARK_ICONS[mark];
                      return (
                        <Icon
                          key={mark}
                          data-mark={mark}
                          className="h-3.5 w-3.5"
                        />
                      );
                    })}
                  </div>
                  <div
                    className="relative w-full"
                    style={{ height: TIMELINE_HEIGHT }}
                  >
                    <div
                      style={{ height }}
                      className="absolute inset-x-0 bottom-0 rounded-sm bg-g500"
                    />
                    <div
                      data-limit-line
                      style={{ bottom: limitAt }}
                      className="absolute -inset-x-[3px] border-t border-dashed border-g700"
                    />
                  </div>
                  <span className="font-mono text-[11px] text-g600">
                    {answer.response_ms === null
                      ? "-"
                      : `${Math.round(answer.response_ms / 1000)}s`}
                  </span>
                  <span className="font-mono text-[11px] text-g500">
                    Q{index + 1}
                  </span>
                </div>
              );
            })}
          </div>
          <ul
            aria-hidden
            className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-g600"
          >
            <li>bar = answer time</li>
            <li className="inline-flex items-center gap-1.5">
              <span className="inline-block w-4 border-t border-dashed border-g700" />
              time limit
            </li>
            {marksShown.map((mark) => {
              const Icon = MARK_ICONS[mark];
              return (
                <li key={mark} className="inline-flex items-center gap-1">
                  <Icon className="h-3.5 w-3.5 text-g700" />
                  {MARK_LABELS[mark]}
                </li>
              );
            })}
          </ul>
          <ol aria-label="Session timeline as text" className="sr-only">
            {answers.map((answer, index) => (
              <li key={answer.question_id}>
                {timelineSummary(answer, index + 1)}
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {answers.some((answer) => answer.integrity_events.length > 0) ? (
        <div className="card p-4">
          <h2 className="text-[13.5px] font-semibold">Event log</h2>
          <ul className="mt-2 divide-y divide-divider">
            {answers.flatMap((answer, index) =>
              answer.integrity_events.map((event, eventIndex) => {
                const copy = describeEvent(answer, event);
                return (
                  <li
                    key={`${answer.question_id}-${eventIndex}`}
                    data-event-question={index + 1}
                    className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2 text-[13px] first:pt-0 last:pb-0"
                  >
                    <Link
                      href={applicantListHref(searchParams, {
                        selected: app.id,
                        answer: String(index + 1),
                      })}
                      aria-label={`Q${index + 1}: open this answer in the applicant panel`}
                      className="w-9 shrink-0 font-mono text-[11.5px] text-g600 underline underline-offset-2 hover:text-g700"
                    >
                      Q{index + 1}
                    </Link>
                    <span className="font-medium">{copy.label}</span>
                    {copy.away ? (
                      <span className="font-mono text-[12px] text-g700">
                        {copy.away}
                      </span>
                    ) : null}
                    <span className="text-g600">{copy.outcome}</span>
                    {copy.note ? (
                      <span className="basis-full pl-12 text-[12.5px] text-g500">
                        {copy.note}
                      </span>
                    ) : null}
                  </li>
                );
              }),
            )}
          </ul>
        </div>
      ) : null}

      {showDecision ? (
        <div className="card flex flex-wrap items-center gap-2.5 p-4">
          <div className="mr-auto">
            <h2 className="text-[13.5px] font-semibold">Decision</h2>
            {reviewed ? (
              <p className="mt-0.5 text-[12.5px] leading-[18px] text-g600">
                Reviewed{reviewer ? ` by ${reviewer}` : ""}
                {reviewedOn ? ` on ${reviewedOn}` : ""} - no concern.
                {review?.note ? <> Note: {review.note}</> : null}
              </p>
            ) : null}
            <Link
              href={backHref}
              className="mt-0.5 inline-block text-[12.5px] leading-[18px] text-g500 underline underline-offset-2 hover:text-g700"
            >
              Reject from the applicant panel
            </Link>
          </div>
          {reviewed ? (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                act(() => applications.reopenReview(app.id), "Review reopened")
              }
              className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50"
            >
              Reopen review
            </button>
          ) : flags.length > 0 ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setReviewNote("");
                setConfirming("review");
              }}
              className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50"
            >
              Mark reviewed - no concern
            </button>
          ) : null}
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirming("reissue")}
            className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50"
          >
            Invalidate &amp; re-invite
          </button>
        </div>
      ) : null}

      {attempt !== null ? (
        <div className="card flex flex-wrap items-center gap-2.5 p-4">
          <div className="mr-auto">
            <h2 className="text-[13.5px] font-semibold">Extra time</h2>
            <p className="mt-0.5 max-w-[68ch] text-[12.5px] leading-[18px] text-g500">
              More time per question, as an accommodation. Recorded on the
              attempt; scoring is unchanged. A quiz that already started is
              re-issued with the new timing.
            </p>
            {integrity.extra_time_requested &&
            (attempt.time_multiplier ?? 1) <= 1 ? (
              <p className="mt-1.5 max-w-[68ch] text-[12.5px] font-medium leading-[18px] text-g700">
                The candidate asked for extra time from the assessment intro (no
                reason is asked for). Pick 1.5x or 2x and confirm: they get the
                same link again with the longer timer.
              </p>
            ) : null}
          </div>
          <select
            aria-label="Extra time"
            value={chosenMultiplier}
            disabled={busy}
            onChange={(event) => {
              setExtraTime(event.target.value);
              setConfirming(null);
            }}
            className="h-8 rounded-md border border-edge bg-surface px-2 text-[13px] text-g700"
          >
            <option value="1">None (1x)</option>
            <option value="1.5">1.5x per question</option>
            <option value="2">2x per question</option>
          </select>
          {confirming === "extra-time" ? (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                act(
                  () =>
                    applications.grantExtraTime(
                      app.id,
                      Number(chosenMultiplier),
                    ),
                  `Extra time set to ${chosenMultiplier}x, invite sent to ${app.candidate.email}`,
                ).then(() => setExtraTime(""))
              }
              className="inline-flex h-8 items-center rounded-md bg-accent px-3 text-[13px] font-semibold text-white hover:brightness-[0.94] disabled:opacity-50"
            >
              {Number(chosenMultiplier) > 1
                ? `Confirm - give ${chosenMultiplier}x time and email the candidate`
                : "Confirm - remove extra time and email the candidate"}
            </button>
          ) : multiplierChanged ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirming("extra-time")}
              className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50"
            >
              Save
            </button>
          ) : null}
        </div>
      ) : null}

      <Dialog
        open={confirming === "review" || confirming === "reissue"}
        onOpenChange={(next) => {
          if (!next) setConfirming(null);
        }}
      >
        <DialogContent
          onOpenAutoFocus={(event) => {
            // the safe choice gets focus: Enter right after opening cancels
            event.preventDefault();
            cancelRef.current?.focus();
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (confirming === "review") {
                void act(
                  () =>
                    applications.dismissFlags(
                      app.id,
                      reviewNote.trim() || undefined,
                    ),
                  "Marked as reviewed - no concern",
                );
              } else {
                void act(
                  () => applications.reissueQuiz(app.id),
                  `Fresh quiz sent to ${app.candidate.email}`,
                );
              }
            }}
          >
            {confirming === "reissue" ? (
              <>
                <DialogTitle>
                  Invalidate this attempt and re-invite?
                </DialogTitle>
                <DialogDescription>
                  This attempt stops counting and stays in the history.{" "}
                  {app.candidate.email} gets an email with a fresh quiz.
                </DialogDescription>
              </>
            ) : (
              <>
                <DialogTitle>Mark as reviewed - no concern?</DialogTitle>
                <DialogDescription>
                  Records that you looked at these flags and found nothing to
                  act on. You can reopen the review later.
                </DialogDescription>
                <label className="mt-3 block text-[13px] font-medium text-g700">
                  Note (optional)
                  <input
                    type="text"
                    value={reviewNote}
                    maxLength={200}
                    onChange={(event) => setReviewNote(event.target.value)}
                    className="mt-1 block h-8 w-full rounded-md border border-edge bg-surface px-2 text-[13px] font-normal text-foreground"
                  />
                </label>
              </>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                ref={cancelRef}
                type="button"
                onClick={() => setConfirming(null)}
                className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex h-8 items-center rounded-md bg-accent px-3.5 text-[13px] font-semibold text-white hover:brightness-[0.94] disabled:opacity-50"
              >
                {confirming === "reissue"
                  ? "Invalidate and email a fresh quiz"
                  : "Mark reviewed"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
