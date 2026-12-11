import type { ApplicationStage, QuizResult, ScreeningAnswer } from "@/lib/api";
import { QUIZ_STATE_COPY } from "@/lib/quiz-state";
import { STAGE_LABELS } from "@/lib/stages";

/** Chip tones, the score chip and the stage pill shared by the applicant
 * review list (screen 11) and the job overview's candidate table. */

/** Tones for stage pills and the mismatch / flag chip family, on the same
 * ok / warn / danger tokens as the board StatusChip so a green or amber
 * reads the same everywhere. Never used
 * for a quiz score: scores are evidence, not a verdict (decision
 * 2026-12-06), so they get the neutral ramp below. */
export const CHIP_TONE = {
  positive: {
    chip: "border-ok/20 bg-ok-soft text-ok",
    text: "text-ok",
  },
  caution: {
    chip: "border-warn/20 bg-warn-soft text-warn",
    text: "text-warn",
  },
  negative: {
    chip: "border-danger/20 bg-danger-soft text-danger",
    text: "text-danger",
  },
  muted: {
    // g600, not g500: on the muted fill g500 was 4.4:1, and less again on
    // the selected applicant row
    chip: "border-edge bg-muted-fill text-g600",
    text: "text-g500",
  },
} as const;

/** Per-question outcome fills for the score strip and its legend. Each
 * outcome has its own shape so the strip reads without colour: correct is a
 * solid fill, wrong is a darker fill with a diagonal hatch (.score-hatch in
 * globals.css), timed out is a hollow outline. Fills and the outline clear
 * 3:1 on --surface in both themes, and correct and wrong differ in lightness. */
export const SCORE_SEGMENT = {
  correct: "bg-emerald-600 dark:bg-emerald-400",
  wrong: "score-hatch bg-red-800 dark:bg-red-600",
  timeout: "border border-g500",
} as const;

/** One neutral ramp for every score: the same gray, a little denser as
 * the score rises. Continuous on purpose - no bands and no pass line, so
 * nothing on the row reads as a verdict. Text stays --foreground at every
 * step, so contrast does not depend on the score. */
export function scoreFill(percent: number): string {
  const clamped = Math.min(100, Math.max(0, percent));
  const mix = Math.round(6 + clamped * 0.22);
  return `color-mix(in oklab, var(--gray-500) ${mix}%, transparent)`;
}

/** Where a score sits against the job's own line: "below your 70% line".
 * Plain words for the marker's label and accessible name. */
export function scoreLineLabel(percent: number, line: number): string {
  const side = percent < line ? "below" : percent > line ? "above" : "at";
  return `${side} your ${line}% line`;
}

/** `scoreLine` is the job's optional line (jobs.score_line). When set, the
 * chip carries a labelled marker beside the score. It is drawn in the same
 * neutral tone whichever side the score is on, and it is display only:
 * nothing filters, sorts or moves a stage on it. */
export function ScoreChip({
  result = null,
  score,
  scoreLine = null,
}: {
  result?: QuizResult | null;
  /** A bare 0-1 score where only the number is known (the dashboard's
   * recent list); wins over `result` when given. */
  score?: number | null;
  scoreLine?: number | null;
}) {
  const value =
    score !== undefined
      ? score
      : result && result.status === "completed"
        ? result.score
        : null;
  if (value === null) {
    return (
      <span
        role="img"
        aria-label={QUIZ_STATE_COPY.applicant.unscored}
        className={`inline-flex h-[22px] items-center rounded-full px-2 font-mono text-xs ${CHIP_TONE.muted.chip}`}
      >
        -
      </span>
    );
  }
  const percent = Math.round(value * 100);
  const label =
    scoreLine === null
      ? `Quiz score ${percent}%`
      : `Quiz score ${percent}%, ${scoreLineLabel(percent, scoreLine)}`;
  return (
    <span
      role="img"
      aria-label={label}
      title={scoreLine === null ? undefined : label}
      style={{ backgroundColor: scoreFill(percent) }}
      className="inline-flex h-[22px] items-center rounded-full border border-edge px-2 font-mono text-xs font-semibold text-foreground"
    >
      {`${percent}%`}
      {scoreLine === null ? null : (
        <span
          data-testid="score-line-marker"
          className="ml-1.5 border-l border-g500 pl-1.5 text-[11px] font-normal text-g600"
        >
          line {scoreLine}%
        </span>
      )}
    </span>
  );
}

/** The muted "No flags" / "No mismatches" chip for places that always show
 * the figure (the applicant detail panel), in the same geometry. */
function ZeroChip({ label }: { label: string }) {
  return (
    <span
      className={`inline-flex h-[22px] items-center rounded-full border px-2 font-mono text-xs ${CHIP_TONE.muted.chip}`}
    >
      {label}
    </span>
  );
}

/** "N flag(s)": quiz integrity events worth a look. Same family as the
 * mismatch chip and just as neutral: something to check, never a verdict.
 * Nothing at zero, unless `showZero` asks for the muted "No flags". */
export function FlagChip({ count, showZero = false }: { count: number; showZero?: boolean }) {
  if (count <= 0) return showZero ? <ZeroChip label="No flags" /> : null;
  return (
    <span
      className={`inline-flex h-[22px] items-center rounded-full border px-2 font-mono text-xs ${CHIP_TONE.caution.chip}`}
    >
      {count} {count === 1 ? "flag" : "flags"}
    </span>
  );
}

/** "N mismatch(es)" against the job's preferred screening answers; nothing
 * when every preferred answer matched or none was set. Information for the
 * recruiter, never a verdict: the stage does not move on it. */
export function ScreeningChip({
  answers,
  showZero = false,
}: {
  answers: ScreeningAnswer[];
  /** Show the muted "No mismatches" when a preferred answer was set and
   * every one matched. Still nothing when no preferred answer was set. */
  showZero?: boolean;
}) {
  const misses = answers.filter((answer) => answer.match === false).length;
  if (misses === 0) {
    const compared = answers.some((answer) => answer.match === true);
    return showZero && compared ? <ZeroChip label="No mismatches" /> : null;
  }
  return (
    <span
      className={`inline-flex h-[22px] items-center rounded-full border px-2 font-mono text-xs ${CHIP_TONE.caution.chip}`}
    >
      {misses} {misses === 1 ? "mismatch" : "mismatches"}
    </span>
  );
}

export function StagePill({ stage }: { stage: ApplicationStage }) {
  // rejected and withdrawn are both ends, not verdicts on the person: the
  // muted tone, like Reports and the neutral Closed job state. Red stays for
  // errors (decision: the tool never auto-rejects).
  const cls =
    stage === "rejected" || stage === "withdrawn"
      ? CHIP_TONE.muted.chip
      : stage === "hired" || stage === "offer"
        ? CHIP_TONE.positive.chip
        : stage === "new"
          ? "border-accent/30 bg-accent/10 text-accent-text"
          : "border-edge bg-muted-fill text-g600";
  return (
    <span
      className={`inline-flex h-5 items-center rounded-full border px-2 text-[11px] font-medium ${cls}`}
    >
      {STAGE_LABELS[stage]}
    </span>
  );
}
