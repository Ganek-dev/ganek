import type { IntegrityFlag, QuizIntegrity } from "@/lib/api";

/** Integrity flag copy, rendered from the flag `code` and the attempt's own
 * numbers instead of the prose frozen on the attempt at finalize.
 *
 * Every flag reads in the same order: what the browser recorded, the common
 * innocent causes, then what a reviewer can check. A clause that does not
 * apply to this attempt is left out (no focus-loss sentence on an attempt
 * that never lost focus). The copy describes observations only: the
 * telemetry is focus / paste / resize and cannot say where a candidate
 * looked or what they used. The stored `summary` / `detail` stay on the
 * attempt for audit and are shown only for a code with no renderer here. */

export interface FlagCopy {
  /** Sentence-case title with real plurals. */
  title: string;
  /** What was recorded, with this attempt's numbers. */
  recorded: string;
  /** Common innocent causes. */
  causes: string;
  /** What a reviewer can check next. */
  check: string;
}

export interface FlagContext {
  integrity: QuizIntegrity;
  /** question id -> 1-based position in serve order ("Q3"); omit when the
   * answers are not loaded and the copy leaves the positions out. */
  positions?: Record<string, number>;
  /** 0-100, or null when the attempt has no score. */
  scorePercent?: number | null;
}

function count(n: number, singular: string, plural = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/** The questions a flag points at, in serve order ("Q1, Q3"); "" when the
 * positions are not known or the flag names none. */
export function flagQuestions(flag: IntegrityFlag, positions?: Record<string, number>): string {
  if (!positions) return "";
  const found = flag.question_ids
    .map((id) => positions[id])
    .filter((position): position is number => position !== undefined)
    .sort((a, b) => a - b);
  return [...new Set(found)].map((position) => `Q${position}`).join(", ");
}

function tabHidden(flag: IntegrityFlag, context: FlagContext): FlagCopy {
  const times = context.integrity.blur_count ?? 0;
  const seconds = Math.round((context.integrity.blur_total_ms ?? 0) / 1000);
  const during = flagQuestions(flag, context.positions);
  const away = seconds > 0 ? `, for about ${seconds}s in total` : "";
  return {
    title:
      times > 0
        ? `Focus lost ${count(times, "time")}${seconds > 0 ? ` (about ${seconds}s away)` : ""}`
        : "Focus lost",
    recorded:
      (times > 0
        ? `The quiz window lost focus ${count(times, "time")}${away}, while a question was open`
        : "The quiz window lost focus while a question was open") +
      (during ? ` (${during})` : "") +
      ". The browser reports that focus left the quiz window, not where it went.",
    causes:
      "A notification or system dialog, a click on a second monitor, a password manager or input method (IME) popup, a screen reader or another accessibility tool.",
    check:
      "See in the event log how long each loss of focus lasted, and whether it falls on the questions answered correctly. A few short losses of focus say very little on their own.",
  };
}

function paste(flag: IntegrityFlag, context: FlagContext): FlagCopy {
  const times = context.integrity.paste_count ?? 0;
  const during = flagQuestions(flag, context.positions);
  return {
    title: times > 0 ? `${count(times, "paste")} recorded` : "Paste recorded",
    recorded:
      (times > 0
        ? `A paste was recorded inside the quiz ${count(times, "time")}`
        : "A paste was recorded inside the quiz") +
      (during ? ` (${during})` : "") +
      ". The browser reports that a paste happened, not what was pasted or where it came from. The quiz is multiple choice, so a paste cannot fill in an answer.",
    causes:
      "A password manager or autofill extension, a clipboard or text-expander tool, an input method (IME), or a keyboard shortcut pressed out of habit.",
    check:
      (context.integrity.blur_count ?? 0) > 0
        ? "See whether the pastes fall on the same questions as the time away from the quiz window."
        : "See which questions the pastes fall on. Focus never left the quiz window in this attempt.",
  };
}

function veryFast(flag: IntegrityFlag, context: FlagContext): FlagCopy {
  const averageMs = context.integrity.avg_answer_ms;
  const average = averageMs === undefined ? null : (averageMs / 1000).toFixed(1);
  const fastest = flagQuestions(flag, context.positions);
  const blurs = context.integrity.blur_count ?? 0;
  const score = context.scorePercent;
  const check = [
    score === null || score === undefined
      ? "Read the speed next to the score."
      : `Read the speed next to the score (${score}).`,
    "Fast and mostly right usually means the questions were easy for this candidate. Fast and mostly wrong says more about effort than about honesty.",
  ];
  if (blurs > 0) {
    check.push(
      `Focus was also lost ${count(blurs, "time")} in this attempt: see whether that falls on the fastest answers.`,
    );
  }
  return {
    title:
      average === null ? "Answered very fast" : `Answered very fast (${average}s on average)`,
    recorded:
      (average === null
        ? "Every question was answered, close to the minimum time needed to read one."
        : `Every question was answered, in ${average}s on average, close to the minimum time needed to read one.`) +
      (fastest ? ` Fastest answers: ${fastest}.` : ""),
    causes:
      "Strong recall on questions that were easy for this candidate, having seen similar questions before, or rushing through the quiz.",
    check: check.join(" "),
  };
}

const RENDERERS: Record<string, (flag: IntegrityFlag, context: FlagContext) => FlagCopy> = {
  tab_hidden: tabHidden,
  paste,
  very_fast: veryFast,
};

/** Copy for a flag, or null when its code has no renderer (the caller then
 * falls back to the stored summary and detail). */
export function describeFlag(flag: IntegrityFlag, context: FlagContext): FlagCopy | null {
  const render = RENDERERS[flag.code];
  return render ? render(flag, context) : null;
}
