import type { QuizAnswerReview, ReviewIntegrityEvent } from "@/lib/api";

/** Reads one recorded event, or one answer, against what the candidate had:
 * the question's time limit and the time they took. Observations only - the
 * telemetry is focus / paste / resize; nothing here says where a candidate
 * looked, and nothing reads an event against whether the answer was right
 * (an anchoring risk, left out on purpose). */

/** An answer under this is "fast": the same 3 s the `very_fast` flag uses. */
export const FAST_ANSWER_MS = 3000;

export type TimelineMark = "blur" | "paste" | "resize" | "fast";

export const MARK_LABELS: Record<TimelineMark, string> = {
  blur: "focus lost",
  paste: "paste",
  resize: "window resized",
  fast: "answered in under 3s",
};

const EVENT_LABELS: Record<string, string> = {
  blur: "focus lost",
  paste: "paste",
  resize: "window resized",
};

function seconds(ms: number): number {
  return Math.round(ms / 1000);
}

export interface EventCopy {
  /** What was recorded: "focus lost", "paste", "window resized". */
  label: string;
  /** "27s away of 25s limit"; null for an event that has no duration. */
  away: string | null;
  /** What happened to the question the event belongs to. */
  outcome: string;
  /** A time away longer than the whole answer began on an earlier screen. */
  note: string | null;
}

/** One event-log row. A time away is recorded when the candidate comes
 * back, against the question open at that moment, so an answer to that
 * question was given after the return. */
export function describeEvent(
  answer: QuizAnswerReview,
  event: ReviewIntegrityEvent,
): EventCopy {
  const limit = answer.time_limit_seconds;
  const answered = answer.answer_key !== null;
  const took = answer.response_ms === null ? null : seconds(answer.response_ms);
  const isAway = event.type === "blur" && event.duration_ms !== null && event.duration_ms > 0;
  let outcome: string;
  if (!answered) {
    outcome = isAway
      ? "no answer after returning - time ran out"
      : `no answer - time ran out (${limit}s limit)`;
  } else if (isAway) {
    outcome =
      took === null
        ? "answered after returning"
        : `answered after returning, ${took}s into the question`;
  } else {
    outcome = took === null ? "answered" : `answered in ${took}s of ${limit}s limit`;
  }
  return {
    label: EVENT_LABELS[event.type] ?? event.type,
    away: isAway ? `${seconds(event.duration_ms ?? 0)}s away of ${limit}s limit` : null,
    outcome,
    note:
      isAway &&
      answered &&
      answer.response_ms !== null &&
      (event.duration_ms ?? 0) > answer.response_ms
        ? "the time away began before this question appeared"
        : null,
  };
}

/** The glyphs one timeline bar carries, in a fixed order. */
export function timelineMarks(answer: QuizAnswerReview): TimelineMark[] {
  const marks: TimelineMark[] = [];
  for (const type of ["blur", "paste", "resize"] as const) {
    if (answer.integrity_events.some((event) => event.type === type)) marks.push(type);
  }
  if (
    answer.answer_key !== null &&
    answer.response_ms !== null &&
    answer.response_ms < FAST_ANSWER_MS
  ) {
    marks.push("fast");
  }
  return marks;
}

function times(n: number): string {
  return n === 1 ? "once" : `${n} times`;
}

/** One question of the timeline as a sentence, for the text summary:
 * "Q5: answered in 14s of 25s limit; focus lost once (27s away)". */
export function timelineSummary(answer: QuizAnswerReview, position: number): string {
  const limit = answer.time_limit_seconds;
  const parts = [
    answer.answer_key === null || answer.response_ms === null
      ? `no answer, time ran out (${limit}s limit)`
      : `answered in ${seconds(answer.response_ms)}s of ${limit}s limit`,
  ];
  const blurs = answer.integrity_events.filter((event) => event.type === "blur");
  if (blurs.length > 0) {
    const away = seconds(blurs.reduce((sum, event) => sum + (event.duration_ms ?? 0), 0));
    parts.push(`focus lost ${times(blurs.length)}${away > 0 ? ` (${away}s away)` : ""}`);
  }
  const pastes = answer.integrity_events.filter((event) => event.type === "paste").length;
  if (pastes > 0) parts.push(`paste recorded ${times(pastes)}`);
  const resizes = answer.integrity_events.filter((event) => event.type === "resize").length;
  if (resizes > 0) parts.push(`window resized ${times(resizes)}`);
  if (timelineMarks(answer).includes("fast")) parts.push("answered in under 3s");
  return `Q${position}: ${parts.join("; ")}`;
}
