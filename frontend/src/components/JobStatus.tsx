import { Lock } from "lucide-react";

import type { JobOut, JobStatus } from "@/lib/api";
import { jobQuizState, QUIZ_STATE_COPY } from "@/lib/quiz-state";

/** Status pill and the quiz chip shared by the jobs table (screen 07), the job
 * overview and the editor. */

/** The words a recruiter reads; the filter tabs on the jobs list use the same. */
export const STATUS_LABEL: Record<JobStatus, string> = {
  draft: "Draft",
  published: "Open",
  closed: "Closed",
};

/** Closed is a normal end state, so it reads neutral. Amber is kept for the
 * one chip that asks for action: an open role with no quiz yet. */
export const STATUS_PILL: Record<JobStatus, string> = {
  draft: "border-edge bg-muted-fill text-g600",
  published: "border-ok/20 bg-ok-soft text-ok",
  closed: "border-edge bg-transparent text-g500",
};

export function StatusPill({ status }: { status: JobStatus }) {
  return (
    <span
      className={`inline-flex h-[21px] items-center gap-1 rounded-full border px-[9px] text-[11.5px] font-medium ${STATUS_PILL[status]}`}
    >
      {status === "closed" ? <Lock aria-hidden="true" className="size-[11px]" /> : null}
      {STATUS_LABEL[status]}
    </span>
  );
}

/** "12 questions · 25s each", or "timed per question" when the bank's own
 * per-question limits apply. */
export function quizSummary(config: JobOut["quiz_config"]): string {
  const count = `${config.question_count} ${config.question_count === 1 ? "question" : "questions"}`;
  const time =
    config.time_limit_seconds === null
      ? "timed per question"
      : `${config.time_limit_seconds}s each`;
  return `${count} · ${time}`;
}

export function AssessmentChip({ job }: { job: JobOut }) {
  const config = job.quiz_config;
  if (config.enabled) {
    return (
      <span className="inline-flex h-[21px] items-center gap-1 rounded-full border border-accent/25 bg-accent/10 px-2 font-mono text-[11px] text-accent-text">
        {quizSummary(config)}
      </span>
    );
  }
  if (jobQuizState(job) === "missing") {
    return (
      <span className="inline-flex h-[21px] items-center rounded-full border border-warn/20 bg-warn-soft px-2 font-mono text-[11px] text-warn">
        {QUIZ_STATE_COPY.job.missing}
      </span>
    );
  }
  return (
    <span className="inline-flex h-[21px] items-center rounded-full border border-edge px-2 font-mono text-[11px] text-g500">
      {QUIZ_STATE_COPY.job.off}
    </span>
  );
}
