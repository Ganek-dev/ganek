"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { Check } from "lucide-react";

import { CvReuploadCard } from "@/components/CvReuploadCard";
import { ApiError, publicApplications, type ApplicationStatus } from "@/lib/api";
import { brandStyle } from "@/lib/brand";
import { answeredSummary } from "@/lib/quiz-progress";

/** Candidate status page, handoff screen 21: private magic-link page with a
 * vertical timeline (received -> assessment -> under review -> decision) and a
 * two-step withdraw. Candidate-facing: never shows a score. */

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

type StepState = "done" | "current" | "upcoming" | "muted";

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
      ) : (
        <span className="box-border h-6 w-6 rounded-full border-2 border-edge" />
      )}
      {last ? null : (
        <span className={`min-h-[26px] w-0.5 flex-1 ${state === "done" ? "bg-brand" : "bg-edge"}`} />
      )}
    </div>
  );
}

const SENT_NOTICE = "If that address has an open application, we've emailed your links.";

/** The dead end for an expired or cut-off status link (card "Status links: a
 * fresh link in every candidate email and a way to get one back"): centred
 * like JobGone, says the application is safe, and mails fresh links to the
 * address on file. The answer never says whether there was an application. */
function ExpiredLink({ token }: { token: string }) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    setBusy(true);
    setError(null);
    publicApplications
      .requestLinks(token, email)
      .then(() => setSent(true))
      .catch((err: unknown) =>
        setError(
          err instanceof ApiError && err.status === 429
            ? "Too many tries. Wait a minute, then try again."
            : "We couldn't send that just now. Try again in a moment.",
        ),
      )
      .finally(() => setBusy(false));
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-6 py-16 text-foreground">
      <div className="w-full max-w-[380px] text-center">
        <div className="font-mono text-xs tracking-[0.08em] text-g500">Status link</div>
        <h1 className="mt-3 font-heading text-[25px] leading-[1.2] font-semibold">
          This link has expired or is incomplete
        </h1>
        <p className="mt-2.5 text-[14.5px] leading-[22px] text-g600 [text-wrap:pretty]">
          Your application is not affected. Enter the email you applied with and we&apos;ll
          send you fresh links.
        </p>
        {sent ? (
          <p
            role="status"
            className="mt-6 rounded-md border border-edge px-4 py-3 text-[14.5px] leading-[22px] text-foreground"
          >
            {SENT_NOTICE}
          </p>
        ) : (
          <form onSubmit={submit} className="mt-6 flex flex-col gap-3 text-left">
            <label className="flex flex-col gap-2">
              <span className="text-[13.5px] font-medium">Email you applied with</span>
              <input
                name="email"
                type="email"
                autoComplete="email"
                required
                className="h-11 w-full rounded-md border-[1.5px] border-edge bg-transparent px-3.5 text-[15px] text-foreground"
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="flex h-11 w-full items-center justify-center rounded-md bg-brand text-[15px] font-semibold text-brand-foreground hover:brightness-[0.94] disabled:bg-muted-fill disabled:text-g500 disabled:hover:brightness-100"
            >
              {busy ? "Sending..." : "Email me fresh links"}
            </button>
            {error ? (
              <p role="alert" className="text-sm" style={{ color: RED }}>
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
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [requestBusy, setRequestBusy] = useState(false);
  const [requestNotice, setRequestNotice] = useState<string | null>(null);
  const [cvReplaced, setCvReplaced] = useState(false);

  const load = useCallback(() => {
    publicApplications
      .status(token)
      .then(setStatus)
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 404) setInvalid(true);
        else setError(err instanceof Error ? err.message : "Something went wrong");
      });
  }, [token]);

  useEffect(load, [load]);

  const sendPrivacyRequest = useCallback(
    (kind: "data" | "deletion", companyName: string) => {
      setRequestBusy(true);
      setError(null);
      const call =
        kind === "data"
          ? publicApplications.requestData(token)
          : publicApplications.requestDeletion(token);
      call
        .then(() =>
          setRequestNotice(
            `We've sent your request to ${companyName}. They'll respond within a month.`,
          ),
        )
        .catch((err: unknown) =>
          setError(err instanceof Error ? err.message : "Request failed"),
        )
        .finally(() => setRequestBusy(false));
    },
    [token],
  );

  const withdraw = useCallback(() => {
    setBusy(true);
    setError(null);
    publicApplications
      .withdraw(token)
      .then(() => {
        setConfirming(false);
        load();
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Withdraw failed"),
      )
      .finally(() => setBusy(false));
  }, [token, load]);

  if (invalid) return <ExpiredLink token={token} />;
  if (status === null) {
    return (
      <main className="mx-auto max-w-[560px] px-6 py-16" aria-busy="true">
        <div className="h-5 w-40 animate-pulse rounded-sm bg-muted-fill" />
        <div className="mt-4 h-8 w-72 animate-pulse rounded-sm bg-muted-fill" />
        <div className="mt-10 h-64 animate-pulse rounded-lg bg-muted-fill" />
        {error ? (
          <p role="alert" className="mt-4 text-sm" style={{ color: RED }}>
            {error}
          </p>
        ) : null}
      </main>
    );
  }

  const decided = status.stage === "hired" || status.stage === "rejected";
  const withdrawn = status.stage === "withdrawn";
  const quizDone = status.quiz?.status === "completed";

  type Step = {
    key: string;
    state: StepState;
    title: string;
    titleClass?: string;
    detail: React.ReactNode;
  };
  const steps: Step[] = [
    {
      key: "received",
      state: "done",
      title: "Application received",
      detail: (
        <span className="font-mono text-[11.5px] text-g500">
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
              <span className="font-mono text-[11.5px] text-g500">
                {status.quiz.completed_at ? `${formatDateTime(status.quiz.completed_at)} · ` : ""}
                {answeredSummary(status.quiz)}
              </span>
            ),
          }
        : {
            key: "quiz",
            state: status.quiz.status === "expired" ? "muted" : "current",
            title:
              status.quiz.status === "expired" ? "Assessment link expired" : "Assessment",
            detail: (
              <span className="text-[13.5px] leading-5 text-g600">
                {status.quiz.status === "expired"
                  ? "The team can still review your application without it."
                  : "Take the short skills assessment from the link in your email."}
              </span>
            ),
          },
    );
  }
  const rounds = status.interviews ?? [];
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
              <span className="font-mono text-[11.5px] text-g500">
                {formatDateTime(round.scheduled_start)}
              </span>
            ) : null,
          }
        : {
            key: `interview-${round.round_number}`,
            state: withdrawn ? "muted" : "current",
            title: label,
            detail:
              round.status === "booked" && round.scheduled_start ? (
                <span className="font-mono text-[11.5px] text-g500">
                  {formatDateTime(round.scheduled_start)} · {round.duration_minutes} min
                </span>
              ) : (
                <span className="text-[13.5px] leading-5 text-g600">
                  Pick a time from the link in your email.
                </span>
              ),
          },
    );
  }
  if (withdrawn) {
    steps.push({
      key: "withdrawn",
      state: "muted",
      title: "Withdrawn at your request",
      detail: (
        <span className="text-[13.5px] leading-5 text-g600">
          The team can no longer see your application as active.
        </span>
      ),
    });
  } else {
    steps.push({
      key: "review",
      state: decided ? "done" : "current",
      title: "Under review",
      titleClass: decided ? undefined : "text-brand",
      detail: (
        <span className="max-w-[380px] text-[13.5px] leading-5 text-g600">
          The hiring team is looking at your application
          {status.quiz !== null ? " and assessment together" : ""}. You&apos;ll hear back
          by email, either way.
        </span>
      ),
    });
    steps.push(
      decided
        ? {
            key: "decision",
            state: "done",
            title: "Decision made - check your email",
            detail: null,
          }
        : {
            key: "decision",
            state: "upcoming",
            title: "Decision",
            detail: (
              <span className="font-mono text-[11.5px] text-g400">
                {status.decision_overdue
                  ? `planned for ${formatDay(status.decision_expected_by)} - running late, you'll still hear back by email`
                  : `expected by ${formatDay(status.decision_expected_by)}`}
              </span>
            ),
          },
    );
  }

  return (
    <main
      className="min-h-screen bg-surface text-foreground"
      style={brandStyle(status.brand_primary)}
    >
      <header className="border-b border-edge">
        <div className="mx-auto flex h-16 max-w-[560px] items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-[26px] w-[26px] items-center justify-center rounded-[7px] bg-brand font-heading text-sm font-bold text-brand-foreground">
              {status.company_name[0]?.toUpperCase()}
            </span>
            <span className="font-heading text-[17px] font-semibold">
              {status.company_name}
            </span>
          </div>
          <span className="label-overline text-[11px] text-g500">Application</span>
        </div>
      </header>

      <div className="mx-auto max-w-[560px] px-6 pt-11 pb-14">
        <div className="label-overline text-[11.5px] text-g500">Your application</div>
        <h1 className="mt-2.5 font-heading text-[27px] leading-[1.2] font-semibold tracking-[-0.01em]">
          {status.job_title}
        </h1>
        <div className="mt-2.5 flex flex-wrap items-center gap-3 font-mono text-xs text-g500">
          <span>{status.candidate_name}</span>
          <span aria-hidden>·</span>
          <span>applied {formatDate(status.applied_at)}</span>
          {status.cv_filename !== null ? (
            <>
              <span aria-hidden>·</span>
              <span>{status.cv_filename}</span>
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
          <p role="status" className="mt-7 text-[13.5px] font-medium text-g700">
            Thanks - we received your new CV and are checking it now.
          </p>
        ) : null}

        <div className="mt-9 flex flex-col">
          {steps.map((step, index) => (
            <div key={step.key} className="flex gap-4">
              <StepMarker state={step.state} last={index === steps.length - 1} />
              <div className={index === steps.length - 1 ? "" : "pb-6"}>
                <div
                  className={
                    "text-[15px] leading-6 font-semibold " +
                    (step.state === "upcoming" || step.state === "muted"
                      ? "text-g400"
                      : (step.titleClass ?? ""))
                  }
                >
                  {step.title}
                </div>
                {step.detail ? <div className="mt-0.5">{step.detail}</div> : null}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-9 flex items-center justify-between border-t border-edge pt-5">
          <span className="font-mono text-[11px] text-g400">
            This link is private to you - no account needed.
          </span>
          {withdrawn || decided ? null : confirming ? (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={busy}
                className="text-[13px] text-g500 hover:text-foreground"
              >
                Keep it
              </button>
              <button
                type="button"
                onClick={withdraw}
                disabled={busy}
                className="text-[13px] font-medium"
                style={{ color: RED }}
              >
                Yes, withdraw
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="text-[13px] text-g500 hover:text-foreground"
            >
              Withdraw application
            </button>
          )}
        </div>
        <div className="mt-5 border-t border-edge pt-5">
          <p className="label-overline text-[11px] text-g500">Your data</p>
          {withdrawn ? (
            <p className="mt-2 text-[13px] leading-[20px] text-g600">
              {`Your application is withdrawn. ${status.company_name} keeps your data for up to ${status.retention_months} months unless you request deletion.`}
            </p>
          ) : null}
          <p className="mt-2 text-[13px] leading-[20px] text-g600">
            Your data is kept for the period described in the{" "}
            <a
              href={status.privacy_url}
              className="underline hover:text-foreground"
            >
              privacy notice
            </a>
            , then deleted. You can request deletion sooner.
          </p>
          {requestNotice ? (
            <p role="status" className="mt-2.5 text-[13px] font-medium text-g700">
              {requestNotice}
            </p>
          ) : (
            <div className="mt-2.5 flex flex-wrap items-center gap-4">
              <button
                type="button"
                disabled={requestBusy}
                onClick={() => sendPrivacyRequest("data", status.company_name)}
                className="text-[13px] text-g500 underline hover:text-foreground disabled:opacity-50"
              >
                Request a copy of my data
              </button>
              <button
                type="button"
                disabled={requestBusy}
                onClick={() => sendPrivacyRequest("deletion", status.company_name)}
                className="text-[13px] text-g500 underline hover:text-foreground disabled:opacity-50"
              >
                Ask for my data to be deleted
              </button>
            </div>
          )}
        </div>
        {error ? (
          <p role="alert" className="mt-3 text-sm" style={{ color: RED }}>
            {error}
          </p>
        ) : null}
      </div>
    </main>
  );
}
