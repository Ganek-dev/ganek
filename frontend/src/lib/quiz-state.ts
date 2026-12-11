import type { JobOut, QuizResult } from "@/lib/api";

/** One table for the words that name a quiz state, so the score chip, the
 * legend, the applicant panel, the integrity page, the jobs list chip and the
 * job overview tile never describe the same state differently.
 *
 * Job-level states (does this role ask for a quiz?) and applicant-level states
 * (where is this person's attempt?) are kept apart on purpose: "quiz off" is
 * about a role, "not started" is about a person. */
export const QUIZ_STATE_COPY = {
  job: {
    /** An open role that takes applicants without a quiz: worth an action. */
    missing: "no quiz yet",
    /** A draft or closed role without a quiz: nothing to do. */
    off: "quiz off",
    /** The role has a quiz, nobody has started it. */
    noAttempts: "no attempts yet",
  },
  applicant: {
    none: "No quiz on this application",
    pending: "Quiz not started",
    in_progress: "Quiz in progress",
    completed: "Quiz finished",
    expired: "Quiz expired",
    invalidated: "Quiz invalidated",
    /** The chip's "-": any attempt without a score yet. */
    unscored: "Quiz not finished",
  },
  legend: {
    term: "Not finished (-)",
    text: "No score yet: the quiz has not been finished.",
  },
} as const;

export type JobQuizState = "on" | "missing" | "off";

/** The one place that decides a job's quiz state. */
export function jobQuizState(job: Pick<JobOut, "status" | "quiz_config">): JobQuizState {
  if (job.quiz_config.enabled) return "on";
  return job.status === "published" ? "missing" : "off";
}

/** Short wording for a job without a quiz ("no quiz yet" / "quiz off"). */
export function jobQuizStateLabel(job: Pick<JobOut, "status" | "quiz_config">): string | null {
  const state = jobQuizState(job);
  return state === "on" ? null : QUIZ_STATE_COPY.job[state];
}

export type AttemptStatus = QuizResult["status"];

/** "Quiz not started", "Quiz in progress", ... for one applicant's attempt. */
export function attemptStateLabel(status: AttemptStatus | null): string {
  return status === null ? QUIZ_STATE_COPY.applicant.none : QUIZ_STATE_COPY.applicant[status];
}
