"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { Check } from "lucide-react";

import { CvReuploadCard } from "@/components/CvReuploadCard";
import {
  ApiError,
  publicApplications,
  type ApplicationStatus,
  type StatusInterview,
} from "@/lib/api";
import { CandidateCompanyMark } from "@/components/CandidateCompanyMark";
import { brandStyle } from "@/lib/brand";
import { useHeldTitle } from "@/lib/use-held-title";
import { finishedSummary } from "@/lib/quiz-progress";
import { localClock, zoneShortName } from "@/lib/time";

/** Candidate status page, handoff screen 21: private magic-link page with a
 * vertical timeline (received -> assessment -> under review -> decision), a
 * withdraw, a data-copy and a deletion request that each ask first in an
 * inline panel.
 * Candidate-facing: never shows a score. */

const RED = "var(--danger)";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** A server day (YYYY-MM-DD) read as that calendar day wherever the reader
 * is: `new Date("2026-11-11")` is UTC midnight, which is Nov 10 in the US. */
function formatDay(day: string): string {
  const [year, month, date] = day.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, date).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  const time = date.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${formatDate(iso)}, ${time}`;
}

/** A booked interview reads with its weekday, on the viewer's own clock and
 * short zone name ("Thu, Dec 12, 4:00 AM EST"), so a candidate abroad reads
 * it right. */
function formatInterviewTime(iso: string): string {
  const day = new Date(iso).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const zone = zoneShortName(Intl.DateTimeFormat().resolvedOptions().timeZone, iso);
  return `${day}, ${localClock(iso)}${zone ? ` ${zone}` : ""}`;
}

/** The withdraw ask names a booked interview still to come: withdrawing
 * cancels it, and the candidate should know before confirming. */
function withdrawConfirmBody(company: string, rounds: StatusInterview[]): string {
  const base = `You can't undo this. ${company} will see that you withdrew.`;
  const upcoming = rounds.find(
    (round) =>
      round.status === "booked" &&
      round.scheduled_start !== null &&
      !round.completed &&
      new Date(round.scheduled_start).getTime() > Date.now(),
  );
  return upcoming?.scheduled_start
    ? `${base} Your interview on ${formatInterviewTime(upcoming.scheduled_start)} will be cancelled.`
    : base;
}

/** The location when it is a single web link (a video call), else null: a
 * room or an address stays plain text. Mirrors the reminder mail. */
function joinUrl(location: string | null | undefined): string | null {
  const value = (location ?? "").trim();
  return /^https?:\/\/\S+$/.test(value) ? value : null;
}

/** "final": a filled neutral marker that ends the timeline (withdrawn), so
 * it never looks unfinished. */
type StepState = "done" | "current" | "upcoming" | "muted" | "final";

function StepMarker({ state, last }: { state: StepState; last: boolean }) {
  return (
    <div className="flex w-6 shrink-0 flex-col items-center">
      {state === "done" ? (
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand text-brand-foreground">
          <Check aria-hidden className="h-[13px] w-[13px]" strokeWidth={2.5} />
        </span>
      ) : state === "current" ? (
        <span
          className="box-border flex h-6 w-6 items-center justify-center rounded-full border-2 border-brand"
          style={{ background: "color-mix(in oklab, var(--brand-primary) 8%, var(--surface))" }}
        >
          <span className="h-2 w-2 rounded-full bg-brand" />
        </span>
      ) : state === "final" ? (
        <span data-marker="final" className="box-border h-6 w-6 rounded-full bg-g400" />
      ) : (
        <span className="box-border h-6 w-6 rounded-full border-2 border-edge" />
      )}
      {last ? null : (
        <span className={`min-h-[26px] w-0.5 flex-1 ${state === "done" ? "bg-brand" : "bg-edge"}`} />
      )}
    </div>
  );
}

/** A next action on the page: the brand button for the main step, the
 * outlined one for a change of plan (reschedule). Plain links, so they open
 * the candidate's own quiz or booking page. */
function ActionLink({
  href,
  children,
  secondary = false,
}: {
  href: string;
  children: React.ReactNode;
  secondary?: boolean;
}) {
  return (
    <a
      href={href}
      className={
        "mt-2.5 inline-flex h-11 items-center rounded-md px-4 text-13.5 font-semibold " +
        (secondary
          ? "border border-edge text-foreground hover:bg-muted-fill/50"
          : "bg-brand text-brand-foreground hover:brightness-[0.94]")
      }
    >
      {children}
    </a>
  );
}

/** One frame for the skeleton, the load error and the loaded page: same
 * header height, column width, padding and top offset, so only the content
 * fills in when the status arrives (no layout shift on load). React keeps
 * the DOM because every branch renders this at the same spot. */
function StatusFrame({
  header,
  style,
  children,
}: {
  header: React.ReactNode;
  style?: React.CSSProperties;
  children: React.ReactNode;
}) {
  return (
    <main className="candidate-focus min-h-screen bg-surface text-foreground" style={style}>
      <header className="border-b border-edge">
        <div
          data-testid="status-header"
          className="mx-auto flex h-16 max-w-[560px] items-center justify-between px-6"
        >
          {header}
        </div>
      </header>
      <div data-testid="status-body" className="mx-auto max-w-[560px] px-6 pt-11 pb-14">
        {children}
      </div>
    </main>
  );
}

/** The calm block for a status that would not load: never the server's raw
 * message, says the application is safe, and offers a retry. */
function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-edge px-5 py-4">
      <p className="text-15 leading-6 font-semibold">
        We couldn&apos;t load your application right now.
      </p>
      <p className="mt-1 text-13.5 leading-5 text-g600">
        Your application is safe. Try again in a moment.
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 inline-flex h-11 items-center rounded-md border border-edge px-4 text-13.5 font-medium hover:bg-muted-fill/50"
      >
        Retry
      </button>
    </div>
  );
}

function withdrawErrorCopy(err: unknown): string {
  if (err instanceof ApiError && err.status === 409) {
    return "Your application already has a decision, so it can't be withdrawn.";
  }
  if (err instanceof ApiError && err.status === 429) {
    return "Too many tries. Wait a minute, then try again.";
  }
  return "We couldn't withdraw your application just now. Try again in a moment.";
}

function requestErrorCopy(err: unknown): string {
  if (err instanceof ApiError && err.status === 429) {
    return "Too many tries. Wait a minute, then try again.";
  }
  return "We couldn't send your request just now. Try again in a moment.";
}

/** The inline ask-first panel for withdrawing and for a data-copy or
 * deletion request: full width under the divider, a question, the
 * consequence in one line and stacked buttons on phones. The safe choice
 * takes focus when it opens and Esc takes it too. A request that loses
 * nothing (a data copy) confirms in the neutral tone, not in red. */
function ConfirmPanel({
  id,
  title,
  body,
  keepLabel,
  confirmLabel,
  busyLabel,
  busy,
  onKeep,
  onConfirm,
  neutral = false,
}: {
  id: string;
  title: string;
  body: string;
  keepLabel: string;
  confirmLabel: string;
  busyLabel: string;
  busy: boolean;
  onKeep: () => void;
  onConfirm: () => void;
  neutral?: boolean;
}) {
  const keepRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    keepRef.current?.focus();
  }, []);
  return (
    <div
      role="group"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) {
          event.preventDefault();
          onKeep();
        }
      }}
      className="mt-4 rounded-lg border border-edge px-5 py-4"
    >
      <h2 id={`${id}-title`} className="text-15 leading-6 font-semibold">
        {title}
      </h2>
      <p id={`${id}-body`} className="mt-1 text-13.5 leading-5 text-g600">
        {body}
      </p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
        <button
          ref={keepRef}
          type="button"
          onClick={onKeep}
          disabled={busy}
          className="inline-flex min-h-11 items-center justify-center rounded-md border border-edge px-4 text-13.5 font-medium hover:bg-muted-fill/50"
        >
          {keepLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className={
            "inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-13.5 font-semibold disabled:opacity-60" +
            (neutral ? " border-edge text-foreground hover:bg-muted-fill/50" : "")
          }
          style={neutral ? undefined : { color: RED, borderColor: RED }}
        >
          {busy ? busyLabel : confirmLabel}
        </button>
      </div>
    </div>
  );
}

const SENT_NOTICE = "If we have an application from that address, we've emailed your links.";
/** The 404 detail of a genuine status link that is only too old, while its
 * application still exists (backend ``STATUS_LINK_EXPIRED``). */
const LINK_EXPIRED_DETAIL = "Status link expired";
const ADDRESS_ERROR = "Check the email address - it doesn't look complete.";

/** The dead end for an expired or cut-off status link (card "Status links: a
 * fresh link in every candidate email and a way to get one back"): centred
 * like JobGone and mails fresh links to the address on file. The answer
 * never says whether there was an application. Only a genuine link that is
 * just too old says the application is safe (card "Status links: recovery
 * for closed applications"): a cut-off link cannot know. */
function ExpiredLink({ token, expired }: { token: string; expired: boolean }) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addressError, setAddressError] = useState(false);
  // the form unmounts once sent: focus moves to the line that says what
  // happened, and back to the field when the candidate tries again
  const sentNoticeRef = useRef<HTMLParagraphElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const [retried, setRetried] = useState(false);

  useEffect(() => {
    if (sent) sentNoticeRef.current?.focus();
    else if (retried) emailRef.current?.focus();
  }, [sent, retried]);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // aria-disabled, not disabled, while busy: a disabled button drops
    // keyboard focus to the body
    if (busy) return;
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    setBusy(true);
    setError(null);
    setAddressError(false);
    publicApplications
      .requestLinks(token, email)
      .then(() => setSent(true))
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 422) {
          // the server refused the address (``name@gmail``): say so on the
          // field, not as a retry that can never work
          setAddressError(true);
          setError(ADDRESS_ERROR);
          return;
        }
        setError(
          err instanceof ApiError && err.status === 429
            ? "Too many tries. Wait a minute, then try again."
            : "We couldn't send that just now. Try again in a moment.",
        );
      })
      .finally(() => setBusy(false));
  }

  return (
    <main className="candidate-focus flex min-h-screen items-center justify-center bg-surface px-6 py-16 text-foreground">
      <div className="w-full max-w-[380px] text-center">
        <div className="label-overline text-g500">Status link</div>
        <h1 className="mt-3 font-heading text-26 leading-[1.2] font-semibold">
          This link has expired or is incomplete
        </h1>
        <p className="mt-2.5 body-reading text-g600 [text-wrap:pretty]">
          {expired ? "Your application is not affected. " : null}Enter the email you applied
          with and we&apos;ll send you fresh links.
        </p>
        {sent ? (
          <div className="mt-6 text-left">
            <p
              ref={sentNoticeRef}
              role="status"
              tabIndex={-1}
              className="rounded-md border border-edge px-4 py-3 body-reading text-foreground outline-none"
            >
              {SENT_NOTICE}
            </p>
            <p className="mt-3 text-13.5 leading-5 text-g600">
              Not there in a few minutes? Check spam, or try another address you might have used.
            </p>
            <button
              type="button"
              onClick={() => {
                setRetried(true);
                setSent(false);
              }}
              className="mt-3 inline-flex min-h-11 items-center rounded-md border border-edge px-4 text-13.5 font-semibold text-foreground hover:bg-muted-fill/50"
            >
              Try another address
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-6 flex flex-col gap-3 text-left">
            <label className="flex flex-col gap-2">
              <span className="text-13.5 font-medium">Email you applied with</span>
              <input
                ref={emailRef}
                name="email"
                type="email"
                autoComplete="email"
                required
                aria-invalid={addressError || undefined}
                aria-describedby={addressError ? "recover-error" : undefined}
                onChange={() => {
                  if (addressError) setAddressError(false);
                }}
                className="h-11 w-full rounded-md border-[1.5px] border-edge bg-transparent px-3.5 text-15 text-foreground aria-[invalid=true]:border-danger"
              />
            </label>
            <button
              type="submit"
              aria-disabled={busy || undefined}
              className="flex h-11 w-full items-center justify-center rounded-md bg-brand text-15 font-semibold text-brand-foreground hover:brightness-[0.94] aria-disabled:bg-muted-fill aria-disabled:text-g500 aria-disabled:hover:brightness-100"
            >
              {busy ? "Sending..." : "Email me fresh links"}
            </button>
            {error ? (
              <p id="recover-error" role="alert" className="text-sm" style={{ color: RED }}>
                {error}
              </p>
            ) : null}
          </form>
        )}
      </div>
    </main>
  );
}

export default function StatusPage() {
  const params = useParams<{ token: string }>();
  const token = params.token;

  const [status, setStatus] = useState<ApplicationStatus | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [linkExpired, setLinkExpired] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [requestBusy, setRequestBusy] = useState(false);
  const [requestNotice, setRequestNotice] = useState<string | null>(null);
  const [cvReplaced, setCvReplaced] = useState(false);
  const [confirmingDeletion, setConfirmingDeletion] = useState(false);
  const [confirmingCopy, setConfirmingCopy] = useState(false);
  const [justWithdrew, setJustWithdrew] = useState(false);
  const withdrawTriggerRef = useRef<HTMLButtonElement>(null);
  const deletionTriggerRef = useRef<HTMLButtonElement>(null);
  const copyTriggerRef = useRef<HTMLButtonElement>(null);
  const withdrawnNoticeRef = useRef<HTMLParagraphElement>(null);
  const requestNoticeRef = useRef<HTMLParagraphElement>(null);
  const cvReceivedRef = useRef<HTMLParagraphElement>(null);

  // after a withdraw or a privacy request the buttons that were pressed are
  // gone: move focus to the line that says what happened, so it is announced
  // and keyboard users are not dropped on the body
  useEffect(() => {
    if (justWithdrew) withdrawnNoticeRef.current?.focus();
  }, [justWithdrew]);
  useEffect(() => {
    if (requestNotice) requestNoticeRef.current?.focus();
  }, [requestNotice]);
  // the re-upload card unmounts once the reload confirms the new CV: the
  // received line takes focus so the result is announced
  const showCvReceived = cvReplaced && status !== null && !status.cv_reupload_requested;
  useEffect(() => {
    if (showCvReceived) cvReceivedRef.current?.focus();
  }, [showCvReceived]);

  const load = useCallback(() => {
    publicApplications
      .status(token)
      .then((data) => {
        setStatus(data);
        setLoadError(false);
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 404) {
          setLinkExpired(err.detail === LINK_EXPIRED_DETAIL);
          setInvalid(true);
        } else setLoadError(true);
      });
  }, [token]);

  useEffect(load, [load]);
  // the tab names the job and the company, not "Ganek"; while loading, on a
  // load error and on a dead link it still says what the page is
  useHeldTitle(
    status
      ? `Your application - ${status.job_title} at ${status.company_name}`
      : "Your application",
  );

  const sendPrivacyRequest = useCallback(
    (kind: "data" | "deletion", companyName: string) => {
      setRequestBusy(true);
      setRequestError(null);
      const call =
        kind === "data"
          ? publicApplications.requestData(token)
          : publicApplications.requestDeletion(token);
      call
        .then(() => {
          setConfirmingDeletion(false);
          setConfirmingCopy(false);
          setRequestNotice(
            `We've sent your request to ${companyName}. They'll respond within a month.`,
          );
        })
        .catch((err: unknown) => setRequestError(requestErrorCopy(err)))
        .finally(() => setRequestBusy(false));
    },
    [token],
  );

  const withdraw = useCallback(() => {
    setBusy(true);
    setWithdrawError(null);
    publicApplications
      .withdraw(token)
      .then(() => {
        setConfirming(false);
        setJustWithdrew(true);
        load();
      })
      .catch((err: unknown) => {
        setWithdrawError(withdrawErrorCopy(err));
        setConfirming(false);
        // a 409 means the decision landed meanwhile: show the decided state
        if (err instanceof ApiError && err.status === 409) load();
      })
      .finally(() => setBusy(false));
  }, [token, load]);

  if (invalid) return <ExpiredLink token={token} expired={linkExpired} />;
  const keepApplication = () => {
    setConfirming(false);
    // the trigger is back on the next render: return focus to it
    requestAnimationFrame(() => withdrawTriggerRef.current?.focus());
  };
  const keepData = () => {
    setConfirmingDeletion(false);
    requestAnimationFrame(() => deletionTriggerRef.current?.focus());
  };
  const keepCopy = () => {
    setConfirmingCopy(false);
    requestAnimationFrame(() => copyTriggerRef.current?.focus());
  };
  const retry = () => {
    setLoadError(false);
    load();
  };

  if (status === null) {
    return (
      <StatusFrame
        header={
          // on a load error nothing is coming: a neutral header, not
          // placeholders that read as still loading
          loadError ? null : (
            <div className="flex items-center gap-2.5">
              <span className="h-[26px] w-[26px] rounded-sm bg-muted-fill" />
              <span className="h-4 w-28 rounded-sm bg-muted-fill" />
            </div>
          )
        }
      >
        {loadError ? (
          <LoadError onRetry={retry} />
        ) : (
          <div aria-busy="true" aria-label="Loading your application">
            <div className="h-[18px] w-32 animate-pulse rounded-sm bg-muted-fill" />
            <div className="mt-2.5 h-8 w-72 max-w-full animate-pulse rounded-sm bg-muted-fill" />
            <div className="mt-2.5 h-[18px] w-56 animate-pulse rounded-sm bg-muted-fill" />
            <div className="mt-9 h-64 animate-pulse rounded-lg bg-muted-fill" />
          </div>
        )}
      </StatusFrame>
    );
  }

  const decided = status.stage === "hired" || status.stage === "rejected";
  const withdrawn = status.stage === "withdrawn";
  const closed = decided || withdrawn;
  const quizDone = status.quiz?.status === "completed";
  const offer = status.stage === "offer";

  type Step = {
    key: string;
    state: StepState;
    title: string;
    detail: React.ReactNode;
  };
  const steps: Step[] = [
    {
      key: "received",
      state: "done",
      title: "Application received",
      detail: (
        <span className="font-mono text-12 text-g500">
          {formatDateTime(status.applied_at)}
        </span>
      ),
    },
  ];
  if (status.quiz !== null) {
    steps.push(
      quizDone
        ? {
            key: "quiz",
            state: "done",
            title: "Assessment completed",
            detail: (
              <span className="font-mono text-12 text-g500">
                {/* never an answered/total pair: next to "completed" it reads as a score */}
                {status.quiz.completed_at
                  ? `Submitted ${formatDateTime(status.quiz.completed_at)}`
                  : finishedSummary(status.quiz)}
              </span>
            ),
          }
        : status.quiz.status === "expired"
          ? {
              key: "quiz",
              state: "muted",
              title: "Assessment link expired",
              detail: (
                <>
                  <span className="block text-13.5 leading-5 text-g600">
                    The team can still review your application without it.
                  </span>
                  {status.quiz.reissue_url && !closed ? (
                    <ActionLink href={status.quiz.reissue_url} secondary>
                      Ask for a new assessment link
                    </ActionLink>
                  ) : null}
                </>
              ),
            }
          : {
              key: "quiz",
              state: closed ? "muted" : "current",
              title: "Assessment",
              detail: closed ? null : status.quiz.url ? (
                <>
                  <span className="block text-13.5 leading-5 text-g600">
                    A short skills assessment. Take it when you are ready.
                  </span>
                  <ActionLink href={status.quiz.url}>
                    {status.quiz.status === "in_progress"
                      ? "Continue assessment"
                      : "Start assessment"}
                  </ActionLink>
                </>
              ) : (
                <span className="text-13.5 leading-5 text-g600">
                  Take the short skills assessment from the link in your email.
                </span>
              ),
            },
    );
  }
  // a booked round reads where candidates look for it: weekday, length and
  // where to meet, with Join (a video link), Add to calendar and Reschedule
  const interviewStep = (round: StatusInterview, label: string, isClosed: boolean): Step => {
    const booked = round.status === "booked" && round.scheduled_start !== null;
    const join = booked && !isClosed ? joinUrl(round.location) : null;
    const where = round.location ? (joinUrl(round.location) ? "Video call" : round.location) : null;
    return {
      key: `interview-${round.round_number}`,
      state: isClosed ? "muted" : "current",
      title: label,
      detail: (
        <>
          {round.title ? (
            <span className="block text-13.5 leading-5 text-g600">{round.title}</span>
          ) : null}
          {booked && round.scheduled_start ? (
            <span className="block font-mono text-12 text-g500">
              {[formatInterviewTime(round.scheduled_start), `${round.duration_minutes} min`, where]
                .filter(Boolean)
                .join(" · ")}
            </span>
          ) : isClosed ? null : round.url ? null : (
            <span className="block text-13.5 leading-5 text-g600">
              Pick a time from the link in your email.
            </span>
          )}
          {isClosed ? null : (
            <span className="flex flex-wrap gap-x-2">
              {join ? <ActionLink href={join}>Join the call</ActionLink> : null}
              {booked && round.calendar_url ? (
                <ActionLink href={round.calendar_url} secondary>
                  Add to calendar
                </ActionLink>
              ) : null}
              {round.url ? (
                <ActionLink href={round.url} secondary={round.status === "booked"}>
                  {round.status === "booked" ? "Reschedule" : "Pick a time"}
                </ActionLink>
              ) : null}
            </span>
          )}
        </>
      ),
    };
  };
  const rounds = status.interviews ?? [];
  // an interview means the team already reviewed the application: the review
  // reads done before the rounds, never as a step still ahead
  const reviewedFirst = status.stage === "interview" || rounds.length > 0;
  // "together" only with a finished assessment, never an expired or unstarted one
  const reviewedStep: Step = {
    key: "review",
    state: "done",
    title: "Reviewed",
    detail: (
      <span className="max-w-[380px] text-13.5 leading-5 text-g600">
        Your application was reviewed
        {quizDone ? " together with your assessment" : ""}.
      </span>
    ),
  };
  if (reviewedFirst) steps.push(reviewedStep);
  for (const round of rounds) {
    const label = rounds.length > 1 || round.round_number > 1
      ? `Interview round ${round.round_number}`
      : "Interview";
    steps.push(
      round.completed
        ? {
            key: `interview-${round.round_number}`,
            state: "done",
            title: `${label} completed`,
            detail: round.scheduled_start ? (
              <span className="font-mono text-12 text-g500">
                {formatInterviewTime(round.scheduled_start)}
              </span>
            ) : null,
          }
        : interviewStep(round, label, closed),
    );
  }
  // moved to interview before any round is set up in Ganek: say so, rather
  // than reading like screening
  if (status.stage === "interview" && rounds.length === 0) {
    steps.push({
      key: "interview",
      state: "current",
      title: "Interview",
      detail: (
        <span className="max-w-[380px] text-13.5 leading-5 text-g600">
          The team will send you a time by email.
        </span>
      ),
    });
  }
  // exactly one current step: the review waits while the assessment or an
  // interview is still ahead of the candidate
  const waiting = steps.some((step) => step.state === "current");
  if (withdrawn) {
    steps.push({
      key: "withdrawn",
      state: "final",
      title: "Withdrawn at your request",
      // right after withdrawing the focused notice below says it: once
      detail: justWithdrew ? null : (
        <span className="text-13.5 leading-5 text-g600">
          {`${status.company_name} has been told you withdrew.`}
        </span>
      ),
    });
  } else {
    const together = quizDone ? " and assessment together" : "";
    if (!reviewedFirst) steps.push(
      decided || offer
        ? reviewedStep
        : status.cv_reupload_requested
          ? {
              key: "review",
              state: waiting ? "upcoming" : "current",
              title: "Waiting for your new CV",
              detail: (
                <span className="max-w-[380px] text-13.5 leading-5 text-g600">
                  {`${status.company_name} reviews your application once your new CV is in. You'll hear back by email, either way.`}
                </span>
              ),
            }
          : waiting
          ? {
              key: "review",
              state: "upcoming",
              title: "Review",
              detail: (
                <span className="max-w-[380px] text-13.5 leading-5 text-g600">
                  Next, the hiring team looks at your application{together}. You&apos;ll
                  hear back by email, either way.
                </span>
              ),
            }
          : {
              key: "review",
              state: "current",
              title: "Under review",
              detail: (
                <span className="max-w-[380px] text-13.5 leading-5 text-g600">
                  The hiring team is looking at your application{together}. You&apos;ll hear
                  back by email, either way.
                </span>
              ),
            },
    );
    // offer: its own step, factual only (never amounts or "accepted"), and
    // no decision date or running-late line next to it
    steps.push(
      offer
        ? {
            key: "offer",
            state: "current",
            title: "Offer stage",
            detail: (
              <span className="max-w-[380px] text-13.5 leading-5 text-g600">
                The team will be in touch by email about next steps.
              </span>
            ),
          }
        : decided
        ? {
            key: "decision",
            state: "done",
            title: "Decision made - check your email",
            detail: null,
          }
        : {
            key: "decision",
            // after the last interview the decision is what the team is on now
            state: reviewedFirst && !waiting ? "current" : "upcoming",
            title: "Decision",
            detail: (
              <span className="max-w-[380px] text-13.5 leading-5 text-g600">
                {status.decision_overdue
                  ? `planned for ${formatDay(status.decision_expected_by)} - running late, you'll still hear back by email`
                  : `expected by ${formatDay(status.decision_expected_by)}`}
              </span>
            ),
          },
    );
  }

  return (
    <StatusFrame
      style={brandStyle(status.brand_primary, status.brand_radius)}
      header={
        // the company links back to its careers page: open roles and a way
        // out for a closed application, never a dead end
        <a
          href={status.careers_url}
          className="-mx-1 flex min-h-11 min-w-0 items-center gap-2.5 rounded-md px-1 hover:underline"
        >
          <CandidateCompanyMark name={status.company_name} logoUrl={status.logo_url} />
          <span className="truncate font-heading text-base font-semibold">
            {status.company_name}
          </span>
        </a>
      }
    >
        {loadError ? (
          <div className="mb-7">
            <LoadError onRetry={retry} />
          </div>
        ) : null}
        <div className="label-overline text-g500">Your application</div>
        <h1 className="mt-2.5 font-heading text-26 leading-[1.2] font-semibold tracking-[-0.01em]">
          {status.job_title}
        </h1>
        <div className="mt-2.5 flex flex-wrap items-center gap-3 text-13 text-g500">
          <span>{status.candidate_name}</span>
          <span aria-hidden>·</span>
          <span>
            applied <span className="font-mono text-12">{formatDate(status.applied_at)}</span>
          </span>
          {status.cv_filename !== null ? (
            <>
              <span aria-hidden>·</span>
              <span data-testid="status-cv-file">
                <span className="font-mono text-12">{status.cv_filename}</span>
                {status.cv_reupload_requested ? " - needs a new copy" : ""}
              </span>
            </>
          ) : null}
        </div>

        {status.cv_reupload_requested ? (
          <CvReuploadCard
            token={token}
            companyName={status.company_name}
            onReplaced={() => {
              setCvReplaced(true);
              load();
            }}
          />
        ) : cvReplaced ? (
          <p
            ref={cvReceivedRef}
            role="status"
            tabIndex={-1}
            className="mt-7 text-13.5 font-medium text-g700 outline-none"
          >
            Thanks - we received your new CV and are checking it now.
          </p>
        ) : null}

        <div className="mt-9 flex flex-col">
          {steps.map((step, index) => (
            <div
              key={step.key}
              data-step={step.key}
              aria-current={step.state === "current" ? "step" : undefined}
              className="flex gap-4"
            >
              <StepMarker state={step.state} last={index === steps.length - 1} />
              <div className={index === steps.length - 1 ? "" : "pb-6"}>
                <div
                  className={
                    "text-15 leading-6 font-semibold " +
                    (step.state === "upcoming" || step.state === "muted"
                      ? "text-g500"
                      : step.state === "current"
                        ? "text-brand-text"
                        : "")
                  }
                >
                  {step.title}
                </div>
                {step.detail ? <div className="mt-0.5">{step.detail}</div> : null}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-9 flex flex-col gap-2 border-t border-edge pt-5 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-13 text-g500">
            This link is private to you - no account needed.
          </span>
          {withdrawn || decided || confirming ? null : (
            <button
              ref={withdrawTriggerRef}
              type="button"
              onClick={() => setConfirming(true)}
              className="-mx-2 inline-flex min-h-11 items-center self-start px-2 text-13 text-g500 hover:text-foreground sm:self-auto"
            >
              Withdraw application
            </button>
          )}
        </div>
        {confirming && !withdrawn && !decided ? (
          <ConfirmPanel
            id="withdraw-confirm"
            title="Withdraw your application?"
            body={withdrawConfirmBody(status.company_name, status.interviews ?? [])}
            keepLabel="Keep my application"
            confirmLabel="Yes, withdraw"
            busyLabel="Withdrawing..."
            busy={busy}
            onKeep={keepApplication}
            onConfirm={withdraw}
          />
        ) : null}
        {justWithdrew ? (
          <p
            ref={withdrawnNoticeRef}
            role="status"
            tabIndex={-1}
            className="mt-3 text-13.5 font-medium text-g700 outline-none"
          >
            {`Your application is withdrawn. ${status.company_name} has been told.`}
          </p>
        ) : null}
        {withdrawError ? (
          <p role="alert" className="mt-2 text-13" style={{ color: RED }}>
            {withdrawError}
          </p>
        ) : null}
        <div className="mt-5 border-t border-edge pt-5">
          <p className="label-overline text-g500">Your data</p>
          {withdrawn ? (
            <p className="mt-2 text-13 leading-[20px] text-g600">
              {`${status.company_name} keeps your data for up to ${status.retention_months} months, as described in the `}
              <a href={status.privacy_url} className="underline hover:text-foreground">
                privacy notice
              </a>
              , then deletes it. You can ask for deletion sooner.
            </p>
          ) : (
            <p className="mt-2 text-13 leading-[20px] text-g600">
              Your data is kept for the period described in the{" "}
              <a href={status.privacy_url} className="underline hover:text-foreground">
                privacy notice
              </a>
              , then deleted. You can request deletion sooner.
            </p>
          )}
          {requestNotice ? (
            <p
              ref={requestNoticeRef}
              role="status"
              tabIndex={-1}
              className="mt-2.5 text-13 font-medium text-g700 outline-none"
            >
              {requestNotice}
            </p>
          ) : confirmingCopy ? (
            <ConfirmPanel
              id="copy-confirm"
              title={`Ask ${status.company_name} for a copy of your data?`}
              body="They reply within a month by email."
              keepLabel="Not now"
              confirmLabel="Ask for a copy"
              busyLabel="Sending..."
              busy={requestBusy}
              neutral
              onKeep={keepCopy}
              onConfirm={() => sendPrivacyRequest("data", status.company_name)}
            />
          ) : confirmingDeletion ? (
            <ConfirmPanel
              id="deletion-confirm"
              title="Ask for your data to be deleted?"
              body={
                closed
                  ? `We'll send your request to ${status.company_name}. They decide and reply within a month.`
                  : `We'll send your request to ${status.company_name}. If they delete your data, your application ends with it.`
              }
              keepLabel="Keep my data"
              confirmLabel="Send deletion request"
              busyLabel="Sending..."
              busy={requestBusy}
              onKeep={keepData}
              onConfirm={() => sendPrivacyRequest("deletion", status.company_name)}
            />
          ) : (
            <div className="mt-1 flex flex-col items-start sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
              <button
                ref={copyTriggerRef}
                type="button"
                disabled={requestBusy}
                onClick={() => setConfirmingCopy(true)}
                className="-mx-2 inline-flex min-h-11 items-center px-2 text-13 text-g500 underline hover:text-foreground disabled:opacity-50"
              >
                Request a copy of my data
              </button>
              <button
                ref={deletionTriggerRef}
                type="button"
                disabled={requestBusy}
                onClick={() => setConfirmingDeletion(true)}
                className="-mx-2 inline-flex min-h-11 items-center px-2 text-13 text-g500 underline hover:text-foreground disabled:opacity-50"
              >
                Ask for my data to be deleted
              </button>
            </div>
          )}
          {requestError ? (
            <p role="alert" className="mt-2 text-13" style={{ color: RED }}>
              {requestError}
            </p>
          ) : null}
        </div>
        <p className="mt-5 text-13 leading-[20px] text-g600">
          {status.contact_email ? (
            <>
              Questions? Write to{" "}
              <a
                href={`mailto:${status.contact_email}`}
                className="underline hover:text-foreground"
              >
                {status.contact_email}
              </a>
              .
            </>
          ) : (
            `Questions? Reply to any email from ${status.company_name}.`
          )}
        </p>
    </StatusFrame>
  );
}
