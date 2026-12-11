"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";

import { Check, CircleAlert, Clock, Eye, Link2Off, Lock } from "lucide-react";

import {
  ApiError,
  publicQuiz,
  type PracticeQuestion,
  type QuizQuestion,
  type QuizState,
} from "@/lib/api";
import { assessmentMinutes } from "@/lib/assessment-duration";
import { brandStyle } from "@/lib/brand";
import { inlineMd } from "@/lib/inline-md";
import { finishedSummary, formatPromisedDay } from "@/lib/quiz-progress";
import { clockOffsetMs, useCountdownMs } from "@/lib/use-countdown";

import { Captcha, isCaptchaError } from "@/components/Captcha";
import { CandidatePrivacyLine } from "@/components/CandidatePrivacyLine";
import { BusyLabel } from "@/components/BusyLabel";

/** Quiz exam surface (screens 05 / 26b): countdown ring above the stem,
 * A-D option cards, explicit lock step, keyboard controls. Layout is fixed
 * per question - integrity telemetry records resize, so nothing may shift
 * mid-question. Client timers are cosmetic; the server owns deadlines. */

const RED = "var(--danger)";
// how long "time ran out" (or the 0:00 auto-lock) stays on screen before
// the next question is served - long enough to read, options stay inert
const TIMED_OUT_PAUSE_MS = 1500;

/** The company's logo (or its letter chip) for the quiz header: a fixed 24px
 * square in every state, so the header never shifts between intro, questions
 * and the finished screen. The company is loud, Ganek stays quiet. */
function CompanyMark({ state }: { state: QuizState }) {
  if (state.logo_url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- served by the instance's own API
      <img
        src={state.logo_url}
        alt=""
        data-testid="quiz-company-logo"
        className="h-6 w-6 shrink-0 rounded-[7px] bg-white object-contain"
      />
    );
  }
  return (
    <span
      aria-hidden
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-brand font-heading text-[13px] font-bold text-brand-foreground"
    >
      {state.company_name[0]?.toUpperCase()}
    </span>
  );
}

/** "1 minute 5 seconds" for the timer's accessible name. */
function spokenTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  const parts: string[] = [];
  if (minutes > 0) parts.push(`${minutes} minute${minutes === 1 ? "" : "s"}`);
  if (rest > 0 || minutes === 0) parts.push(`${rest} second${rest === 1 ? "" : "s"}`);
  return parts.join(" ");
}

function CountdownRing({
  remainingMs,
  limitSeconds,
}: {
  remainingMs: number;
  limitSeconds: number;
}) {
  const circumference = 283; // 2πr for r=45
  const total = limitSeconds * 1000;
  const fraction = total > 0 ? Math.min(1, Math.max(0, remainingMs / total)) : 0;
  const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const urgent = seconds <= 5;
  const label = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <div className="relative h-[84px] w-[84px] shrink-0 sm:h-[104px] sm:w-[104px]">
      <svg viewBox="0 0 104 104" className="h-full w-full -rotate-90">
        <circle cx="52" cy="52" r="45" fill="none" stroke="var(--divider)" strokeWidth="7" />
        {/* an empty ring at 0:00 - a round cap would leave a lone dot */}
        {fraction > 0 ? (
          <circle
            data-testid="ring-arc"
            cx="52"
            cy="52"
            r="45"
            fill="none"
            stroke={urgent ? RED : "var(--brand-primary-text)"}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - fraction)}
            style={{ transition: "stroke-dashoffset 0.2s linear" }}
          />
        ) : null}
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        {/* role=timer is aria-live off: the name carries the value when a
            screen reader visits it; announcements go through the page's
            one live region instead of every tick */}
        <span
          role="timer"
          aria-label={`${spokenTime(seconds)} remaining`}
          className="font-mono text-[19px] font-semibold tabular-nums sm:text-2xl"
          style={urgent ? { color: RED } : undefined}
        >
          {label}
        </span>
      </div>
    </div>
  );
}

type Phase = "loading" | "intro" | "practice" | "question" | "done" | "expired" | "invalid";

type IntegrityEvent = {
  type: "blur" | "paste" | "resize";
  duration_ms?: number;
  question_id?: string;
};

function useIntegrityTelemetry(token: string, active: boolean, questionId: string | null) {
  const queue = useRef<IntegrityEvent[]>([]);
  const blurStarted = useRef<number | null>(null);
  const currentQuestion = useRef<string | null>(null);
  useEffect(() => {
    currentQuestion.current = questionId;
  }, [questionId]);

  useEffect(() => {
    if (!active) return;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        blurStarted.current = Date.now();
      } else if (blurStarted.current !== null) {
        queue.current.push({
          type: "blur",
          duration_ms: Date.now() - blurStarted.current,
          question_id: currentQuestion.current ?? undefined,
        });
        blurStarted.current = null;
      }
    };
    const onPaste = () =>
      queue.current.push({ type: "paste", question_id: currentQuestion.current ?? undefined });
    const onResize = () =>
      queue.current.push({ type: "resize", question_id: currentQuestion.current ?? undefined });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("paste", onPaste);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("resize", onResize);
    };
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const onPageHide = () => {
      // close an open blur segment - on tab close, visibilitychange->hidden
      // fires first and would otherwise leave the segment dangling
      if (blurStarted.current !== null) {
        queue.current.push({
          type: "blur",
          duration_ms: Date.now() - blurStarted.current,
          question_id: currentQuestion.current ?? undefined,
        });
        blurStarted.current = null;
      }
      if (queue.current.length === 0) return;
      const batch = queue.current.splice(0, 100);
      // a fetch would be killed by the unload; sendBeacon survives it
      navigator.sendBeacon?.(
        `/api/v1/public/quiz/${token}/events`,
        new Blob([JSON.stringify({ events: batch })], { type: "application/json" }),
      );
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [active, token]);

  return useCallback(() => {
    if (queue.current.length === 0) return;
    const batch = queue.current.splice(0, 100);
    publicQuiz.events(token, batch).catch(() => {
      // telemetry is best-effort; never block the quiz on it
    });
  }, [token]);
}

export default function QuizPage() {
  const params = useParams<{ token: string }>();
  const token = params.token;

  const [phase, setPhase] = useState<Phase>("loading");
  const [state, setState] = useState<QuizState | null>(null);
  const [question, setQuestion] = useState<QuizQuestion | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // acknowledgment of integrity monitoring - a transparency safeguard,
  // deliberately NOT consent (processing rests on necessity, so it must
  // not be framed as withdrawable permission)
  const [acknowledged, setAcknowledged] = useState(false);
  // Start or practice pressed before the acknowledgment: say why instead of
  // leaving a silently disabled button
  const [ackNudge, setAckNudge] = useState(false);
  const ackRef = useRef<HTMLInputElement | null>(null);
  // the quiet skip route: ask once, then a calm "skipped" state; nothing is
  // sent, the link keeps working and the team sees the quiz as not started
  const [skipStep, setSkipStep] = useState<"idle" | "confirm" | "skipped">("idle");
  // 27c request-a-new-link outcome on the expired screen
  const [reissueState, setReissueState] = useState<
    "idle" | "busy" | "emailed" | "notified" | "already"
  >("idle");
  // intro "Need more time?": the request goes to the team, never auto-granted
  const [extraTimeState, setExtraTimeState] = useState<"idle" | "busy" | "sent" | "failed">(
    "idle",
  );
  const [altcha, setAltcha] = useState<string | null>(null);
  const [captchaError, setCaptchaError] = useState<ReturnType<typeof isCaptchaError>>(null);
  const advancedFor = useRef<string | null>(null);
  // the question whose pick 0:00 locked; drives the "Locked your answer" beat
  const [autoLockedFor, setAutoLockedFor] = useState<string | null>(null);
  // each new question moves focus to its stem, so screen readers start
  // reading there instead of at <body> after Lock
  const stemRef = useRef<HTMLHeadingElement | null>(null);
  // the deadline effect reads the selection through a ref: a click during
  // the "time ran out" pause must not cancel the pending advance
  const selectedRef = useRef<string | null>(null);
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);
  // client-minus-server skew, read from the serve response; the ring and
  // the late-lock check both estimate the server clock through it
  const [clockOffset, setClockOffset] = useState(0);

  const remainingMs = useCountdownMs(
    question?.deadline_at ?? null,
    clockOffset,
    question ? question.time_limit_seconds * 1000 : undefined,
  );
  const flushTelemetry = useIntegrityTelemetry(
    token,
    phase === "question",
    question?.id ?? null,
  );

  const fail = useCallback((err: unknown) => {
    if (err instanceof ApiError && err.status === 404) setPhase("invalid");
    else if (err instanceof ApiError && err.status === 410) setPhase("expired");
    else setError(err instanceof Error ? err.message : "Something went wrong");
  }, []);

  // the first load; a failure other than 404/410 stays in "loading" with
  // `error` set, which renders the retry screen instead of the skeleton
  const [retrying, setRetrying] = useState(false);
  const loadState = useCallback(
    () =>
      publicQuiz
        .state(token)
        .then((s) => {
          setError(null);
          setState(s);
          if (s.status === "completed") setPhase("done");
          else if (s.status === "expired") setPhase("expired");
          else setPhase("intro");
        })
        .catch(fail),
    [token, fail],
  );
  useEffect(() => {
    void loadState();
  }, [loadState]);
  const retryLoad = useCallback(() => {
    setRetrying(true);
    void loadState().finally(() => setRetrying(false));
  }, [loadState]);

  const advance = useCallback(() => {
    setBusy(true);
    setSelected(null);
    publicQuiz
      .next(token)
      .then((next) => {
        if (next.done || next.question === null) {
          setQuestion(null);
          setPhase("done");
          // refresh the answered/total counters for the finished screen
          publicQuiz
            .state(token)
            .then(setState)
            .catch(() => {});
        } else {
          setClockOffset(clockOffsetMs(next.question.server_now));
          setQuestion(next.question);
          setPhase("question");
        }
      })
      .catch(fail)
      .finally(() => setBusy(false));
  }, [token, fail]);

  const [practiceQ, setPracticeQ] = useState<PracticeQuestion | null>(null);
  const [practiceDeadline, setPracticeDeadline] = useState<string | null>(null);
  const [practiceSelected, setPracticeSelected] = useState<string | null>(null);
  const [practiceCount, setPracticeCount] = useState(0);
  // practice mirrors the real run: pick, then Lock (or 0:00 locks the pick).
  // The lock is local only - nothing leaves the browser - and it freezes
  // the ring at the moment it happened. key null = time ran out unanswered.
  const [practiceLock, setPracticeLock] = useState<{ key: string | null; ms: number } | null>(
    null,
  );
  const practiceRemaining = useCountdownMs(
    phase === "practice" && practiceLock === null ? practiceDeadline : null,
  );
  const practiceSelectedRef = useRef<string | null>(null);
  useEffect(() => {
    practiceSelectedRef.current = practiceSelected;
  }, [practiceSelected]);
  const lockPractice = useCallback(
    (key: string) => {
      setPracticeLock((current) => current ?? { key, ms: practiceRemaining ?? 0 });
    },
    [practiceRemaining],
  );
  useEffect(() => {
    if (phase === "practice" && practiceLock === null && practiceRemaining === 0) {
      setPracticeLock({ key: practiceSelectedRef.current, ms: 0 });
    }
  }, [phase, practiceLock, practiceRemaining]);

  const startPractice = useCallback(() => {
    setBusy(true);
    setError(null);
    publicQuiz
      .practice(token)
      .then(({ question: sample }) => {
        if (sample === null) {
          setError("No practice questions are available right now.");
          return;
        }
        setPracticeQ(sample);
        setPracticeSelected(null);
        setPracticeLock(null);
        setPracticeDeadline(new Date(Date.now() + sample.time_limit_seconds * 1000).toISOString());
        setPracticeCount((count) => count + 1);
        setPhase("practice");
      })
      .catch(fail)
      .finally(() => setBusy(false));
  }, [token, fail]);

  const lock = useCallback(
    async (
      key: string,
      { forced = false, pauseMs = 0 }: { forced?: boolean; pauseMs?: number } = {},
    ) => {
      if (question === null || busy) return;
      setBusy(true);
      setError(null);
      let recorded = false;
      for (let attempt = 0; attempt < 3 && !recorded; attempt += 1) {
        try {
          if (attempt > 0) {
            await new Promise((resolve) => setTimeout(resolve, attempt === 1 ? 300 : 800));
          }
          await publicQuiz.answer(token, question.id, key);
          recorded = true;
        } catch (err) {
          // the server spoke (late/already-resolved) - its ruling stands;
          // only network-level failures are worth retrying
          if (err instanceof ApiError) recorded = true;
        }
      }
      // a dropped network must not silently score a miss: keep the question
      // open so the candidate can lock again - unless the deadline is gone
      // (the server resolves it either way) or this is the 0:00 auto-lock
      const deadlinePassed =
        new Date(question.deadline_at).getTime() <= Date.now() - clockOffset;
      if (!recorded && !forced && !deadlinePassed) {
        setError(
          "We couldn't reach the server to record your answer - check your connection and lock again.",
        );
        setBusy(false);
        return;
      }
      flushTelemetry();
      // the 0:00 auto-lock holds the locked pick on screen for a beat, so
      // the candidate sees what was recorded before the next question
      if (pauseMs > 0) await new Promise((resolve) => setTimeout(resolve, pauseMs));
      advance();
    },
    [question, busy, token, clockOffset, flushTelemetry, advance],
  );

  // deadline hit -> lock whatever is selected (server grace decides), else
  // let the server resolve the miss and move on
  useEffect(() => {
    if (
      phase === "question" &&
      question !== null &&
      remainingMs !== null &&
      remainingMs === 0 &&
      advancedFor.current !== question.id
    ) {
      advancedFor.current = question.id;
      const submit = selectedRef.current;
      if (submit !== null) {
        setAutoLockedFor(question.id);
        const timer = setTimeout(
          () => void lock(submit, { forced: true, pauseMs: TIMED_OUT_PAUSE_MS }),
          0,
        );
        return () => clearTimeout(timer);
      }
      // a missed question says so (see timedOut below) before the next one
      // appears, instead of the screen silently swapping mid-read
      const timer = setTimeout(advance, TIMED_OUT_PAUSE_MS);
      return () => clearTimeout(timer);
    }
  }, [phase, question, remainingMs, lock, advance]);

  const servedId = phase === "practice" ? (practiceQ?.id ?? null) : (question?.id ?? null);
  const practiceServed = phase === "practice" ? practiceCount : 0;
  useEffect(() => {
    if (servedId === null) return;
    stemRef.current?.focus({ preventScroll: true });
  }, [servedId, practiceServed]);

  // keyboard: A-D (or beyond) selects, Enter locks - same keys in practice
  useEffect(() => {
    const practice = phase === "practice";
    const current = practice ? practiceQ : phase === "question" ? question : null;
    if (current === null) return;
    const pick = practice ? practiceSelected : selected;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && /^(input|textarea|select)$/i.test(target.tagName)) return;
      if (practice && practiceLock !== null) return;
      const letterIndex = event.key.length === 1 ? event.key.toUpperCase().charCodeAt(0) - 65 : -1;
      if (letterIndex >= 0 && letterIndex < current.options.length) {
        const key = current.options[letterIndex].key;
        if (practice) setPracticeSelected(key);
        else setSelected(key);
      } else if (event.key === "Enter" && pick !== null) {
        // Enter on a focused button would also click it: one lock only
        event.preventDefault();
        if (practice) lockPractice(pick);
        else if (!busy) void lock(pick);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    phase,
    question,
    selected,
    busy,
    lock,
    practiceQ,
    practiceSelected,
    practiceLock,
    lockPractice,
  ]);

  const centered = "mx-auto flex min-h-screen max-w-[560px] flex-col justify-center px-5 py-16";

  if (phase === "loading" && error !== null) {
    return (
      <main className="candidate-focus min-h-screen bg-surface text-foreground">
        <div className={centered}>
          <div className="text-center">
            <div
              className="mx-auto flex h-11 w-11 items-center justify-center rounded-full"
              style={{ background: "var(--warn-soft)" }}
            >
              <CircleAlert
                aria-hidden
                className="h-5 w-5"
                strokeWidth={2.5}
                style={{ color: "var(--warn)" }}
              />
            </div>
            <h1 className="mt-5 font-heading text-[25px] leading-[1.2] font-semibold">
              We couldn&apos;t load your assessment
            </h1>
            <p
              role="alert"
              className="mx-auto mt-2.5 max-w-[420px] text-[14.5px] leading-[22px] text-g600 [text-wrap:pretty]"
            >
              This is usually a dropped connection or a short hiccup on our side. Check
              your connection and try again.
            </p>
            <button
              type="button"
              disabled={retrying}
              onClick={retryLoad}
              className="mt-6 inline-flex h-10 items-center rounded-lg border-[1.5px] border-edge bg-surface px-5 text-[14px] font-semibold text-foreground hover:bg-muted-fill disabled:opacity-50"
            >
              {retrying ? "Trying again…" : "Try again"}
            </button>
          </div>
        </div>
      </main>
    );
  }
  if (phase === "loading") {
    // the skeleton is the start gate's own shell (full-width header, centered
    // 620px column, footer) with blocks at the intro's sizes, so the swap to
    // the intro (or a resumed question) moves nothing on screen
    const bar = "animate-pulse rounded-sm bg-muted-fill";
    return (
      <main
        className="candidate-focus flex min-h-screen flex-col bg-surface text-foreground"
        aria-busy="true"
        data-testid="quiz-skeleton"
      >
        <header className="flex h-[52px] shrink-0 items-center justify-between border-b border-divider px-4 sm:h-[60px] sm:px-7">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="h-6 w-6 shrink-0 animate-pulse rounded-[7px] bg-muted-fill" />
            <div className={`h-3.5 w-32 ${bar}`} />
          </div>
        </header>
        <div className="flex flex-1 items-start justify-center sm:items-center">
          <div className="w-full max-w-[620px] px-5 py-10">
            {/* one placeholder group: none of its nodes are reused by the
                intro, so only the shell (which matches) carries over */}
            <div aria-hidden data-testid="quiz-skeleton-blocks">
              {/* heights measured from the intro at 390px and at sm+ (default
                  timed gate with practice): heading, two-line lede, the rules
                  card's four rows, stacked or side-by-side buttons, two notes */}
              <div className={`mx-auto h-[29px] w-60 max-w-full sm:h-[34px] sm:w-72 ${bar}`} />
              <div className={`mx-auto mt-2.5 h-[46px] max-w-[460px] ${bar}`} />
              <div className="mt-6 rounded-[14px] border border-edge px-5 py-1">
                {["h-[67px] sm:h-[47px]", "h-[87px] sm:h-[67px]", "h-[67px] sm:h-[47px]"].map(
                  (height, row) => (
                    <div
                      key={row}
                      className={`flex items-center gap-3.5 border-b border-divider ${height}`}
                    >
                      <div className={`h-4 w-[34px] shrink-0 ${bar}`} />
                      <div className={`h-4 flex-1 ${bar}`} />
                    </div>
                  ),
                )}
                <div className="flex h-[204px] items-start gap-3.5 py-[13px] sm:h-[144px]">
                  <div className="w-[34px] shrink-0" />
                  <div className={`h-full flex-1 ${bar}`} />
                </div>
              </div>
              <div className="mt-5 flex h-[108px] flex-col items-center justify-center gap-3 sm:h-12 sm:flex-row">
                <div className="h-12 w-full animate-pulse rounded-[10px] bg-muted-fill sm:w-48" />
                <div className="h-12 w-full animate-pulse rounded-[10px] bg-muted-fill sm:w-56" />
              </div>
              <div className={`mx-auto mt-3 h-12 w-80 max-w-full sm:h-8 ${bar}`} />
              <div className={`mx-auto mt-4 h-[39px] w-72 max-w-full sm:h-5 ${bar}`} />
            </div>
          </div>
        </div>
        <div className="flex h-11 shrink-0 items-center justify-center">
          <div className={`h-3 w-40 ${bar}`} />
        </div>
      </main>
    );
  }
  if (phase === "invalid") {
    return (
      <main className="candidate-focus min-h-screen bg-surface text-foreground">
        <div className={centered}>
          <div className="text-center">
            <div
              className="mx-auto flex h-11 w-11 items-center justify-center rounded-full"
              style={{ background: "var(--warn-soft)" }}
            >
              <Link2Off
                aria-hidden
                className="h-5 w-5"
                strokeWidth={2.5}
                style={{ color: "var(--warn)" }}
              />
            </div>
            <h1 className="mt-5 font-heading text-[25px] leading-[1.2] font-semibold">
              This assessment link isn&apos;t valid
            </h1>
            <p className="mx-auto mt-2.5 max-w-[420px] text-[14.5px] leading-[22px] text-g600 [text-wrap:pretty]">
              We couldn&apos;t find an assessment for this link. It may have been cut off
              when it was copied.
            </p>
            <p className="mx-auto mt-4 max-w-[420px] text-[14px] leading-[21px] font-medium [text-wrap:pretty]">
              Search your inbox for the application email from the company and open the
              assessment link straight from it.
            </p>
          </div>
        </div>
      </main>
    );
  }
  if (phase === "expired") {
    // screen 27c: expired visuals + the request-a-new-link flow
    const requestLink = async () => {
      setReissueState("busy");
      try {
        const result = await publicQuiz.requestReissue(token, altcha);
        setReissueState(result.reissued ? "emailed" : "notified");
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) setReissueState("already");
        else {
          setCaptchaError(err instanceof Error ? isCaptchaError(err.message) : null);
          setReissueState("idle");
        }
      }
    };
    return (
      <main className={`candidate-focus ${centered}`}>
        <div className="text-center">
          <div
            className="mx-auto flex h-11 w-11 items-center justify-center rounded-full"
            style={{ background: "var(--warn-soft)" }}
          >
            <Clock
              aria-hidden
              className="h-5 w-5"
              strokeWidth={2.5}
              style={{ color: "var(--warn)" }}
            />
          </div>
          <h1 className="mt-5 font-heading text-[25px] leading-[1.2] font-semibold">
            This assessment link expired
          </h1>
          <p className="mx-auto mt-2.5 max-w-[420px] text-[14.5px] leading-[22px] text-g600 [text-wrap:pretty]">
            Links are valid for 24 hours after applying, and this one ran out. Your
            application itself was received - the team can still review it.
          </p>
          {reissueState === "emailed" ? (
            <p role="status" className="mx-auto mt-5 max-w-[420px] text-[14px] font-medium">
              A fresh link is on its way - check your inbox.
            </p>
          ) : reissueState === "notified" ? (
            <p role="status" className="mx-auto mt-5 max-w-[420px] text-[14px] font-medium">
              The hiring team has been notified - if they re-issue the assessment,
              you&apos;ll get a new link by email.
            </p>
          ) : reissueState === "already" ? (
            <p role="status" className="mx-auto mt-5 max-w-[420px] text-[14px] font-medium">
              A new link was already issued - check your inbox.
            </p>
          ) : (
            <>
              <div className="mx-auto max-w-[420px] text-left">
                <Captcha onChange={setAltcha} error={captchaError} />
              </div>
              <button
                aria-busy={reissueState === "busy" || undefined}
                type="button"
                disabled={reissueState === "busy"}
                onClick={requestLink}
              className="mt-6 inline-flex h-10 items-center rounded-lg border-[1.5px] border-edge bg-surface px-5 text-[14px] font-semibold text-foreground hover:bg-muted-fill disabled:opacity-50"
            >
                <BusyLabel busy={reissueState === "busy"}>Request a new link</BusyLabel>
              </button>
            </>
          )}
          {state ? (
            <CandidatePrivacyLine
              companyName={state.company_name}
              href={state.privacy_url}
              className="mt-8"
            />
          ) : null}
        </div>
      </main>
    );
  }
  if (phase === "done") {
    // screen 20 - no score shown, ever
    return (
      <main
        className="candidate-focus flex min-h-screen flex-col bg-surface text-foreground"
        style={brandStyle(state?.brand_primary, state?.brand_radius)}
      >
        <header className="flex h-[52px] shrink-0 items-center justify-between gap-4 border-b border-divider px-4 sm:h-[60px] sm:px-7">
          {state ? (
            <div className="flex min-w-0 items-center gap-2.5">
              <CompanyMark state={state} />
              <span className="truncate text-sm font-medium text-foreground">
                {state.company_name}
              </span>
            </div>
          ) : (
            <span className="truncate text-[13px] font-semibold text-foreground sm:text-sm">
              Skills assessment
            </span>
          )}
          {state ? (
            <span className="truncate text-[13px] text-g600 sm:text-sm">{state.job_title}</span>
          ) : null}
        </header>
        <div className="flex flex-1 items-center justify-center">
          <div className="flex w-full max-w-[560px] flex-col items-center px-5 py-12">
            <div className="relative h-24 w-24">
              <svg viewBox="0 0 96 96" className="h-full w-full -rotate-90">
                <circle
                  cx="48"
                  cy="48"
                  r="41"
                  fill="none"
                  stroke="var(--brand-primary-text)"
                  strokeWidth="7"
                  strokeLinecap="round"
                />
              </svg>
              <div className="absolute inset-0 flex items-center justify-center">
                <Check aria-hidden className="h-[34px] w-[34px] text-brand-text" strokeWidth={2.5} />
              </div>
            </div>
            <h1 className="mt-6 text-center font-heading text-[24px] leading-[1.2] font-semibold tracking-[-0.005em] sm:text-[28px]">
              That&apos;s it - submitted
            </h1>
            <p className="mt-3 max-w-[420px] text-center text-[15px] leading-[23px] text-g600 [text-wrap:pretty]">
              Your answers went straight to the hiring team, alongside your application.
            </p>
            <p className="mt-2 max-w-[420px] text-center text-[13px] leading-5 text-g500 [text-wrap:pretty]">
              No result is shown here on purpose: the team reads your answers together
              with your CV, never as a number on its own.
            </p>
            {state ? (
              <div className="mt-6 font-mono text-xs text-g600">{finishedSummary(state)}</div>
            ) : null}
            <div className="mt-6 w-full rounded-lg border border-edge px-5 py-[18px]">
              <div className="label-overline text-g500">What happens next</div>
              <div className="mt-2.5 flex items-center gap-2.5 text-sm leading-[21px] text-g700">
                <span className="font-mono text-xs font-semibold text-brand-text">01</span>
                <span>The team reviews your application and assessment together</span>
              </div>
              <div className="mt-2 flex items-center gap-2.5 text-sm leading-[21px] text-g700">
                <span className="font-mono text-xs font-semibold text-brand-text">02</span>
                <span>
                  {state?.decision_expected_by
                    ? `You'll hear back by ${formatPromisedDay(state.decision_expected_by)}, by email, either way`
                    : "You hear back by email, either way"}
                </span>
              </div>
            </div>
            {state ? (
              <p className="mt-5 text-[13px] text-g500">
                <a
                  href={`/application/${state.status_token}`}
                  className="text-brand-text hover:underline"
                >
                  Track your application
                </a>{" "}
                - private link, no account needed.
              </p>
            ) : null}
            <p className="mt-4 font-mono text-xs text-g500">You can close this tab now.</p>
            {state ? (
              <CandidatePrivacyLine
                companyName={state.company_name}
                href={state.privacy_url}
                className="mt-6"
              />
            ) : null}
          </div>
        </div>
      </main>
    );
  }
  if (phase === "intro" && state !== null) {
    // screen 18 - the rules gate; the timer only runs once they start
    const requestExtraTime = async () => {
      setExtraTimeState("busy");
      try {
        await publicQuiz.requestExtraTime(token);
        setExtraTimeState("sent");
      } catch {
        setExtraTimeState("failed");
      }
    };
    const extraTimeAsked = state.extra_time_requested === true || extraTimeState === "sent";
    const firstName = state.candidate_name.split(" ")[0] || state.candidate_name;
    // same helper as the apply success panel, so both print one figure
    const estimatedMinutes = assessmentMinutes(state.total, state.seconds_per_question);
    // date + time in the candidate's own locale and zone (expiry is a moment,
    // not a day); the intro renders client-side only, so no hydration skew
    const validUntil = new Date(state.expires_at).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    const gated = (action: () => void) => () => {
      if (!acknowledged) {
        setAckNudge(true);
        ackRef.current?.focus();
        return;
      }
      action();
    };
    const rules: [React.ReactNode, string][] = [
      [state.total, "questions - single choice, some with code"],
      ...(state.seconds_per_question !== null
        ? ([
            [
              `${state.seconds_per_question}s`,
              "per question - at 0:00 your selected answer locks itself, no selection counts as missed",
            ],
          ] as [React.ReactNode, string][])
        : []),
      ["1×", "one shot - once you lock an answer there's no going back"],
    ];
    if (skipStep === "skipped") {
      return (
        <main
          className="candidate-focus flex min-h-screen flex-col bg-surface text-foreground"
          style={brandStyle(state.brand_primary, state.brand_radius)}
        >
          <div className="flex flex-1 items-center justify-center">
            <div className="w-full max-w-[520px] px-5 py-10 text-center">
              <h1 className="font-heading text-[24px] leading-[1.2] font-semibold sm:text-[28px]">
                Assessment skipped
              </h1>
              <p className="mt-2.5 text-[15px] leading-[23px] text-g600 [text-wrap:pretty]">
                Your application with {state.company_name} still stands. The hiring team sees
                the quiz as not started, with no score.
              </p>
              <p className="mt-3 text-[13px] text-g500">
                Changed your mind? This link works until {validUntil}.{" "}
                <button
                  type="button"
                  onClick={() => setSkipStep("idle")}
                  className="font-medium text-brand-text hover:underline"
                >
                  Back to the assessment
                </button>
              </p>
              <CandidatePrivacyLine
                companyName={state.company_name}
                href={state.privacy_url}
                className="mt-8"
              />
            </div>
          </div>
        </main>
      );
    }
    return (
      <main
        className="candidate-focus flex min-h-screen flex-col bg-surface text-foreground"
        style={brandStyle(state.brand_primary, state.brand_radius)}
      >
        <header className="flex h-[52px] shrink-0 items-center justify-between border-b border-divider px-4 sm:h-[60px] sm:px-7">
          <div className="flex min-w-0 items-center gap-2.5">
            <CompanyMark state={state} />
            <span className="truncate text-sm font-medium">{state.company_name}</span>
            <span aria-hidden className="hidden text-g400 sm:inline">
              ·
            </span>
            <span className="hidden text-sm text-g500 sm:inline">{state.job_title}</span>
          </div>
        </header>
        {/* top-aligned on phones (it overflows there anyway), so the column
            starts where the loading skeleton's did whatever its height */}
        <div className="flex flex-1 items-start justify-center sm:items-center">
          <div className="w-full max-w-[620px] px-5 py-10">
            <h1 className="text-center font-heading text-[24px] leading-[1.2] font-semibold tracking-[-0.005em] sm:text-[28px]">
              Ready when you are, {firstName}
            </h1>
            <p className="mx-auto mt-2.5 max-w-[460px] text-center text-[15px] leading-[23px] text-g600 [text-wrap:pretty]">
              This is a timed assessment. Read the rules once - there&apos;s no pause button.
            </p>
            <div className="mt-6 rounded-[14px] border border-edge px-5 py-1">
              {rules.map(([marker, rule], index) => (
                <div
                  key={index}
                  className="flex items-center gap-3.5 border-b border-divider py-[13px] text-[14.5px] leading-5 text-g700"
                >
                  <span className="flex w-[34px] shrink-0 items-center font-mono text-[13px] font-semibold text-brand-text">
                    {marker}
                  </span>
                  <span>{rule}</span>
                </div>
              ))}
              {/* the one monitoring disclosure, acknowledged in place before
                  anything runs - affirms it, is not consent; monitoring never
                  expands past focus/paste/resize */}
              <div className="flex items-start gap-3.5 py-[13px] text-[14.5px] leading-5 text-g700">
                <span className="flex w-[34px] shrink-0 items-center pt-0.5">
                  <Eye aria-hidden className="h-4 w-4 text-g500" />
                </span>
                <div>
                  <p id="monitoring-disclosure">
                    We record tab switches (and how long), pastes, and window resizes, tied to
                    the question on screen. Nothing else: no webcam, no screen recording, no
                    keystroke contents. People review them, nothing auto-rejects.{" "}
                    <a
                      href={state.privacy_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-brand-text hover:underline"
                    >
                      Full details
                    </a>
                  </p>
                  <label
                    className={
                      "mt-2.5 -ml-1.5 flex w-fit cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-1 text-[13.5px] font-medium text-foreground" +
                      (ackNudge && !acknowledged ? " ring-2 ring-brand" : "")
                    }
                  >
                    <input
                      ref={ackRef}
                      type="checkbox"
                      checked={acknowledged}
                      aria-describedby="monitoring-disclosure"
                      aria-invalid={ackNudge && !acknowledged ? true : undefined}
                      onChange={(event) => setAcknowledged(event.target.checked)}
                      className="h-[15px] w-[15px] shrink-0 cursor-pointer accent-brand"
                    />
                    I understand how integrity monitoring works
                  </label>
                </div>
              </div>
            </div>
            <div className="mt-5 flex flex-col items-center justify-center gap-3 sm:flex-row">
              {state.practice_available ? (
                <button
                  type="button"
                  onClick={gated(startPractice)}
                  disabled={busy}
                  className="flex h-12 w-full items-center justify-center rounded-[10px] border-[1.5px] border-edge px-5 text-[15px] font-semibold hover:border-brand hover:text-brand-text disabled:text-g500 disabled:hover:border-edge disabled:hover:text-g500 sm:w-auto"
                >
                  Try a practice run first
                </button>
              ) : null}
              <button
                aria-busy={busy || undefined}
                type="button"
                onClick={gated(advance)}
                disabled={busy}
                className="flex h-12 w-full items-center justify-center rounded-[10px] bg-brand px-6 text-[15px] font-semibold text-brand-foreground hover:brightness-[0.94] disabled:bg-muted-fill disabled:text-g500 disabled:hover:brightness-100 sm:w-auto"
              >
                <BusyLabel busy={busy}>Start the real assessment</BusyLabel>
              </button>
            </div>
            {ackNudge && !acknowledged ? (
              <p role="alert" className="mt-3 text-center text-[13px] text-g700">
                Tick &quot;I understand how integrity monitoring works&quot; above to start.
              </p>
            ) : null}
            {state.practice_available ? (
              <p className="mt-3 text-center font-mono text-xs text-g500">
                practice: sample questions, unlimited runs, nothing recorded · real: timer
                starts immediately
              </p>
            ) : null}
            {state.can_request_extra_time && extraTimeAsked ? (
              <p role="status" className="mt-3 text-center text-[13px] text-g600">
                Extra time requested - the hiring team will look at it. If they grant it,
                you&apos;ll get the same link again by email with the longer timer, so you can
                wait for that before starting.
              </p>
            ) : null}
            {/* one quiet line for the side routes; skip is the objection route
                the telemetry LIA relies on, so it is a real control */}
            <p className="mt-4 text-center text-[13px] text-g500">
              Not now? Come back with the same link.
              {state.can_request_extra_time && !extraTimeAsked ? (
                <>
                  {" "}
                  <button
                    type="button"
                    onClick={requestExtraTime}
                    disabled={extraTimeState === "busy"}
                    className="font-medium text-brand-text hover:underline disabled:opacity-50"
                  >
                    {extraTimeState === "busy" ? "Asking…" : "Ask the team for extra time"}
                  </button>{" "}
                  - no reason needed.
                </>
              ) : null}{" "}
              <button
                type="button"
                onClick={() => setSkipStep("confirm")}
                aria-expanded={skipStep === "confirm"}
                className="font-medium text-g600 underline-offset-2 hover:underline"
              >
                Skip the assessment
              </button>
              {extraTimeState === "failed" ? (
                <span role="alert" className="block" style={{ color: RED }}>
                  That didn&apos;t go through - try again in a moment.
                </span>
              ) : null}
            </p>
            {skipStep === "confirm" ? (
              <div
                role="group"
                aria-label="Skip the assessment?"
                className="mx-auto mt-3 max-w-[460px] rounded-[10px] border border-edge px-4 py-3 text-center text-[13px] text-g600"
              >
                <p>
                  Your application still stands. The hiring team sees the quiz as not started,
                  with no score.
                </p>
                <div className="mt-2.5 flex justify-center gap-4">
                  <button
                    type="button"
                    onClick={() => setSkipStep("skipped")}
                    className="font-semibold text-foreground hover:underline"
                  >
                    Yes, skip it
                  </button>
                  <button
                    type="button"
                    onClick={() => setSkipStep("idle")}
                    className="font-medium text-brand-text hover:underline"
                  >
                    Keep it
                  </button>
                </div>
              </div>
            ) : null}
            {error ? (
              <p role="alert" className="mt-3 text-center text-sm" style={{ color: RED }}>
                {error}
              </p>
            ) : null}
            <CandidatePrivacyLine
              companyName={state.company_name}
              href={state.privacy_url}
              className="mt-6 text-center"
            />
          </div>
        </div>
        <footer className="flex h-11 shrink-0 flex-wrap items-center justify-center gap-x-6 font-mono text-xs text-g500">
          {estimatedMinutes !== null ? <span>~{estimatedMinutes} minutes total</span> : null}
          <span>link valid until {validUntil}</span>
        </footer>
      </main>
    );
  }
  // screens 05 / 19 - the real question and the practice question share one
  // screen, so practice teaches exactly the mechanic the real run uses:
  // pick, then Lock (or 0:00 locks the pick). Practice only adds the dashed
  // frame and chip, and nothing it does leaves the browser.
  const practice = phase === "practice" && state !== null && practiceQ !== null;
  const exam = practice ? practiceQ : phase === "question" ? question : null;
  if (exam !== null) {
    const limitMs = exam.time_limit_seconds * 1000;
    const ms = practice
      ? (practiceLock?.ms ?? practiceRemaining ?? limitMs)
      : (remainingMs ?? limitMs);
    const seconds = Math.ceil(ms / 1000);
    const pick = practice ? practiceSelected : selected;
    const practiceLocked = practice && practiceLock !== null;
    const autoLocked = !practice && question !== null && autoLockedFor === question.id;
    // deadline gone with nothing locked: the server scored a miss already
    const timedOut = practice
      ? practiceLock !== null && practiceLock.key === null
      : ms === 0 && selected === null && !autoLocked;
    // 0:00 reached: nothing on the question is clickable any more
    const frozen = !practice && ms === 0;
    const missWarning = !practiceLocked && !frozen && seconds <= 5 && pick === null;
    const choose = practice ? setPracticeSelected : setSelected;
    const lockDisabled = practice
      ? practiceLocked || pick === null
      : busy || frozen || pick === null;
    const onLock = () => {
      if (pick === null) return;
      if (practice) lockPractice(pick);
      else void lock(pick);
    };
    const lockHint = practiceLocked
      ? timedOut
        ? "in the real run this counts as missed"
        : "locked - the real run moves straight on"
      : null;
    // the overline under the ring carries every timing notice, so warnings
    // sit next to the clock and swap text in a fixed slot (no new layout)
    const overline = timedOut
      ? practice
        ? "Time ran out"
        : "Time ran out - moving on"
      : autoLocked
        ? "Locked your answer - moving on"
        : missWarning
          ? "No answer selected - missed at 0:00"
          : `${practice ? "Sample question · " : ""}Single choice · ${exam.time_limit_seconds}s${practice ? "" : " for this question"}`;
    const overlineColor = timedOut || missWarning ? RED : autoLocked ? "var(--brand-primary-text)" : undefined;
    // the one always-mounted live region: question position, the 10 s and
    // 5 s marks, and how the question ended. Text only changes at those
    // moments, so it never chatters with the ticking clock.
    const limit = exam.time_limit_seconds;
    const announcement = timedOut
      ? practice
        ? "Time ran out"
        : "Time ran out - moving on"
      : autoLocked
        ? "Locked your answer - moving on"
        : practiceLocked
          ? "Answer locked"
          : seconds <= 5 && limit > 5
            ? "5 seconds left"
            : seconds <= 10 && limit > 10
              ? "10 seconds left"
              : practice
                ? `Practice question ${practiceCount}`
                : `Question ${question?.index ?? ""} of ${question?.total ?? ""}`;
    return (
      <main
        className="candidate-focus flex min-h-screen flex-col bg-surface text-foreground"
        style={brandStyle(state?.brand_primary, state?.brand_radius)}
      >
        {practice ? (
          <header className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-dashed border-g400 px-4 sm:h-[60px] sm:px-7">
            <div className="flex min-w-0 items-center gap-2.5">
              <CompanyMark state={state} />
              <span className="hidden truncate text-sm font-medium sm:inline">
                {state.company_name}
              </span>
              <span className="label-overline inline-flex h-[22px] shrink-0 items-center rounded-full border border-dashed border-g400 bg-muted-fill px-2.5 text-xs whitespace-nowrap text-g600">
                Practice - not recorded
              </span>
            </div>
            <span className="shrink-0 font-mono text-xs whitespace-nowrap text-g600 sm:text-[13px]">
              Sample {practiceCount}
            </span>
          </header>
        ) : (
          <header className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-divider px-4 sm:h-[60px] sm:px-7">
            {state ? (
              <div className="flex min-w-0 items-center gap-2.5">
                <CompanyMark state={state} />
                <span className="truncate text-sm font-medium">{state.company_name}</span>
              </div>
            ) : (
              <span className="text-[13px] font-medium text-g500 sm:text-sm">
                Skills assessment
              </span>
            )}
            {question !== null ? (
              <span className="shrink-0 font-mono text-xs whitespace-nowrap text-g600 sm:text-[13px]">
                Question {question.index} <span className="text-g500">of {question.total}</span>
              </span>
            ) : null}
          </header>
        )}

        <div className="flex-1">
          <div className="mx-auto flex w-full max-w-[680px] flex-col items-center px-4 pt-6 pb-8 sm:px-6 sm:pt-9">
            <CountdownRing remainingMs={ms} limitSeconds={exam.time_limit_seconds} />
            <div
              aria-hidden
              data-testid="quiz-overline"
              className="label-overline mt-3.5 w-full truncate text-center text-xs text-g500 sm:mt-5 sm:text-[12.5px]"
              style={overlineColor ? { color: overlineColor } : undefined}
            >
              {overline}
            </div>
            <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
              {announcement}
            </div>
            <h1
              ref={stemRef}
              tabIndex={-1}
              className="quiz-stem mt-2.5 focus:outline-none text-center font-heading text-[19px] leading-[1.35] font-medium [text-wrap:pretty] sm:mt-3.5 sm:text-[25px] sm:tracking-[-0.005em]"
            >
              <ReactMarkdown components={inlineMd}>{exam.prompt_md}</ReactMarkdown>
            </h1>

            <div className="mt-[18px] flex w-full flex-col gap-2 sm:mt-7 sm:gap-2.5">
              {exam.options.map((option, index) => {
                const letter = String.fromCharCode(65 + index);
                const isSelected = pick === option.key;
                // a locked practice pick swaps the letter for a lock icon in
                // the same fixed-size chip: selecting never changes height
                const showLock = (practiceLocked || autoLocked) && isSelected;
                return (
                  <button
                    key={option.key}
                    type="button"
                    disabled={practice ? practiceLocked : busy || frozen}
                    aria-pressed={isSelected}
                    onClick={() => choose(option.key)}
                    className={
                      "flex min-h-11 w-full items-center gap-3 rounded-lg border-[1.5px] px-3.5 py-[13px] text-left sm:gap-3.5 sm:px-4 sm:py-3.5 " +
                      (isSelected ? "border-brand" : "border-edge hover:border-g400") +
                      ((practiceLocked || frozen) && !isSelected ? " opacity-60" : "")
                    }
                    style={
                      isSelected
                        ? {
                            background:
                              "color-mix(in oklab, var(--brand-primary) 5%, var(--surface))",
                          }
                        : undefined
                    }
                  >
                    <span
                      className={
                        "flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] font-mono text-xs font-semibold sm:h-[26px] sm:w-[26px] sm:text-[12.5px] " +
                        (isSelected
                          ? "bg-brand text-brand-foreground"
                          : "border border-edge text-g500")
                      }
                    >
                      {showLock ? <Lock aria-label="locked" className="h-3 w-3" /> : letter}
                    </span>
                    <span className="text-[14.5px] leading-[21px] sm:text-base sm:leading-6">
                      <ReactMarkdown components={inlineMd}>{option.text_md}</ReactMarkdown>
                    </span>
                  </button>
                );
              })}
            </div>

            {/* desktop lock row */}
            <div className="mt-6 hidden w-full items-center justify-between sm:flex">
              <span
                className="font-mono text-xs"
                style={timedOut ? { color: RED } : undefined}
              >
                <span className={timedOut ? "" : "text-g500"}>
                  {lockHint ?? "Locks automatically at 0:00"}
                </span>
              </span>
              <button
                type="button"
                disabled={lockDisabled}
                onClick={onLock}
                className="inline-flex h-11 items-center gap-2 rounded-md bg-brand px-[22px] text-[15px] font-semibold text-brand-foreground hover:brightness-[0.94] disabled:bg-muted-fill disabled:text-g500 disabled:hover:brightness-100"
              >
                <Lock aria-hidden className="h-[15px] w-[15px]" />
                Lock answer
              </button>
            </div>

            {practice ? (
              <>
                <div className="mt-5 flex w-full items-center gap-2.5 rounded-[10px] border border-dashed border-g400 px-3.5 py-3 text-[13px] leading-[19px] text-g600">
                  <span>
                    Practice works exactly like the real thing - pick an answer, then lock
                    it. Correct answers are never revealed, in practice or in the real run.
                  </span>
                </div>
                <div className="mt-[18px] flex w-full flex-col items-stretch justify-between gap-2.5 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={startPractice}
                    disabled={busy}
                    className="flex h-11 items-center justify-center rounded-[10px] border-[1.5px] border-edge px-4 text-[14.5px] font-semibold hover:border-g400 disabled:text-g500"
                  >
                    Another practice question
                  </button>
                  <button
                    aria-busy={busy || undefined}
                    type="button"
                    onClick={advance}
                    disabled={busy}
                    className="flex h-11 items-center justify-center rounded-[10px] bg-brand px-5 text-[15px] font-semibold text-brand-foreground hover:brightness-[0.94] disabled:bg-muted-fill disabled:text-g500"
                  >
                    <BusyLabel busy={busy}>{"I'm ready - start the real assessment"}</BusyLabel>
                  </button>
                </div>
              </>
            ) : null}

            {error ? (
              <p role="alert" className="mt-3 text-sm" style={{ color: RED }}>
                {error}
              </p>
            ) : null}
          </div>
        </div>

        {/* mobile bottom bar: pinned to the viewport bottom from first paint,
            so Lock stays reachable under a long stem without scrolling */}
        <div
          data-testid="quiz-mobile-bar"
          className="sticky bottom-0 z-10 shrink-0 border-t border-divider bg-surface px-4 pt-3.5 pb-[18px] sm:hidden"
        >
          <button
            type="button"
            disabled={lockDisabled}
            onClick={onLock}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-md bg-brand text-[15px] font-semibold text-brand-foreground hover:brightness-[0.94] disabled:bg-muted-fill disabled:text-g500"
          >
            <Lock aria-hidden className="h-[15px] w-[15px]" />
            Lock answer
          </button>
          <p
            className="mt-2 text-center font-mono text-xs"
            style={timedOut ? { color: RED } : undefined}
          >
            <span className={timedOut ? "" : "text-g500"}>
              {lockHint ?? "one shot - locks automatically at 0:00"}
            </span>
          </p>
          {/* monitoring disclosure - desktop shows it in the footer; static, no layout shift */}
          <p className="mt-1 text-center font-mono text-xs text-g500">
            {practice
              ? "practice - nothing is recorded"
              : "tab switches, pastes & resizes are recorded"}
          </p>
        </div>

        <footer className="hidden h-11 shrink-0 items-center justify-center gap-6 font-mono text-xs text-g500 sm:flex">
          <span>A-D to select · Enter to lock</span>
          {practice ? (
            <>
              <span>practice as many times as you like</span>
              <span>sample questions only - never from the real quiz</span>
            </>
          ) : (
            <>
              <span>one shot - no going back</span>
              <span>tab switches, pastes &amp; resizes are recorded</span>
            </>
          )}
        </footer>
      </main>
    );
  }
  return null;
}
