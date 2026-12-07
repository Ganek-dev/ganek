"use client";

import Link from "next/link";
import { type ElementType, type ReactNode, useCallback, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";

import { Check } from "lucide-react";

import { DifficultyDots } from "@/components/DifficultyDots";
import { api, type QuizPreview } from "@/lib/api";
import { inlineMd } from "@/lib/inline-md";

const badgeCls = "rounded-full px-2 py-0.5 text-xs font-medium";
const buttonCls =
  "rounded-md border border-edge px-2 py-1 text-sm text-g700 hover:bg-muted-fill disabled:opacity-50";

/** Recruiter-side preview of a job's quiz pool with per-job exclude toggles.
 *  Prompts and options go through the candidate quiz's markdown renderer, so
 *  a code span reads here as it will there. Excludes PATCH the job's
 *  quiz_config immediately (no form round-trip).
 *
 *  Every state keeps the frame and the title. `framed={false}` drops the card
 *  frame for a host that is one already (a dialog), and `titleAs` lets that
 *  host supply its own title element. */
export function QuizPreviewPanel({
  jobId,
  framed = true,
  titleAs: Title = "h2",
}: {
  jobId: string;
  framed?: boolean;
  titleAs?: ElementType;
}) {
  const [preview, setPreview] = useState<QuizPreview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showPool, setShowPool] = useState(false);

  const reload = useCallback(() => {
    api.jobs
      .quizPreview(jobId)
      .then((next) => {
        setPreview(next);
        setLoadError(null);
      })
      .catch((err: unknown) =>
        setLoadError(err instanceof Error ? err.message : "Failed to load quiz preview"),
      );
  }, [jobId]);
  useEffect(reload, [reload]);

  async function toggleExclude(questionId: string, currentlyExcluded: boolean) {
    if (!preview) return;
    setActionError(null);
    setBusyId(questionId);
    try {
      const job = await api.jobs.get(jobId);
      const current = job.quiz_config.exclude_ids ?? [];
      const next = currentlyExcluded
        ? current.filter((id) => id !== questionId)
        : [...current, questionId];
      await api.jobs.update(jobId, { quiz_config: { ...job.quiz_config, exclude_ids: next } });
      reload();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to update exclusions");
    } finally {
      setBusyId(null);
    }
  }

  const title = <Title className="font-heading text-sm font-semibold">Quiz preview</Title>;
  // unframed, the host's corner X sits over the top right: keep clear of it
  const frameCls = `quiz-preview space-y-3 ${framed ? "card p-4" : ""}`;
  const frame = (body: ReactNode) => (
    <section className={frameCls}>
      {title}
      {body}
    </section>
  );

  if (loadError && !preview) {
    return frame(
      <div className="flex flex-wrap items-center gap-3">
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {loadError}
        </p>
        <button type="button" onClick={reload} className={buttonCls}>
          Try again
        </button>
      </div>,
    );
  }
  if (!preview) {
    return frame(<div aria-busy="true" className="h-24 animate-pulse rounded-lg bg-muted-fill" />);
  }
  if (!preview.enabled) {
    return frame(
      <p className="text-sm text-g500">
        The quiz is off for this job.{" "}
        <Link
          href={`/admin/jobs/${jobId}/edit`}
          className="font-medium text-accent-text hover:underline"
        >
          Turn it on in Edit
        </Link>
      </p>,
    );
  }

  const sample = new Set(preview.sample_question_ids);
  const sampleQuestions = preview.pool.filter((q) => sample.has(q.id));
  const shown = showPool ? preview.pool : sampleQuestions;

  return (
    <section className={frameCls}>
      <div
        className={`flex flex-wrap items-center justify-between gap-2 ${framed ? "" : "pr-8"}`}
      >
        <div className="min-w-0">
          {title}
          <p className="text-xs text-g500">
            {preview.eligible_count} eligible question{preview.eligible_count === 1 ? "" : "s"}
            {" · "}
            {Object.entries(preview.eligible_by_tag)
              .map(([tag, count]) => `${tag}: ${count}`)
              .join(" · ")}
            {" · "}
            {preview.time_limit_seconds !== null
              ? `${preview.time_limit_seconds}s per question`
              : "per-question time limits"}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setShowPool((v) => !v)} className={buttonCls}>
            {showPool
              ? `Show sample (${sampleQuestions.length})`
              : `Show pool (${preview.pool.length})`}
          </button>
          <button type="button" onClick={reload} className={buttonCls}>
            Redraw sample
          </button>
        </div>
      </div>

      {loadError || actionError ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {actionError ?? loadError}
        </p>
      ) : null}

      {preview.eligible_count === 0 ? (
        <p className="text-sm text-warn">
          No eligible questions - loosen the difficulty filter, add tags, or un-exclude questions.
        </p>
      ) : null}

      <ol className="space-y-3">
        {shown.map((question) => {
          const inactive = question.excluded || question.blocked;
          return (
            <li key={question.id} className="rounded-lg border border-edge p-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p
                  className={`min-w-0 flex-1 basis-56 font-medium text-strong [overflow-wrap:anywhere] ${
                    inactive ? "opacity-50" : ""
                  }`}
                >
                  <ReactMarkdown components={inlineMd}>{question.prompt_md}</ReactMarkdown>
                </p>
                <div className="flex max-w-full flex-wrap items-center gap-1.5">
                  {sample.has(question.id) && showPool ? (
                    <span className={`${badgeCls} bg-inverse text-inverse-foreground`}>
                      in sample
                    </span>
                  ) : null}
                  <DifficultyDots level={question.difficulty} />
                  {question.source === "company" ? (
                    <span className={`${badgeCls} bg-accent/10 text-accent-text`}>yours</span>
                  ) : null}
                  {question.excluded ? (
                    <span className={`${badgeCls} bg-muted-fill text-g700`}>Excluded</span>
                  ) : null}
                  {question.blocked ? (
                    <span className={`${badgeCls} bg-warn-soft text-warn`}>
                      blocked company-wide
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === question.id}
                      onClick={() => toggleExclude(question.id, question.excluded)}
                      className="rounded-md border border-edge px-2 py-0.5 text-xs text-g700 hover:bg-muted-fill disabled:opacity-50"
                    >
                      {question.excluded ? "Include" : "Exclude"}
                    </button>
                  )}
                </div>
              </div>
              <ul
                className={`mt-1.5 grid grid-cols-1 gap-1 sm:grid-cols-2 ${
                  inactive ? "opacity-50" : ""
                }`}
              >
                {Object.entries(question.options).map(([key, text]) => {
                  const correct = key === question.correct_key;
                  return (
                    <li
                      key={key}
                      className={`flex min-w-0 items-start gap-1.5 ${
                        correct ? "text-ok" : "text-g600"
                      }`}
                    >
                      {correct ? (
                        <Check aria-hidden className="mt-[3px] h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <span aria-hidden className="w-3.5 shrink-0 text-center">
                          ·
                        </span>
                      )}
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        {key}){" "}
                        <ReactMarkdown components={inlineMd}>{text}</ReactMarkdown>
                        {correct ? (
                          <span className="ml-1.5 text-xs font-medium">(correct)</span>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-1 text-xs text-g500">{question.tags.join(" · ")}</p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
