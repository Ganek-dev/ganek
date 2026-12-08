"use client";

import { useRef } from "react";

import Link from "next/link";

import { STATUS_LABEL } from "@/components/JobStatus";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ApiError, type QuestionnaireJobRef } from "@/lib/api";

/** Confirm step for deleting a questionnaire. A set no job uses asks once and
 * deletes; a set that any job (draft, open or closed) still points at cannot
 * go: `jobs.quiz_config.questionnaire_id` has no foreign key, so the job would
 * silently screen nobody (owner decision 2026-12-08). Then the dialog names
 * the jobs with links and offers no Delete at all. Focus starts on the safe
 * button so Enter on a slip does nothing. */

export interface QuestionnaireDeleteRequest {
  name: string;
  /** jobs whose quiz uses the set; any entry blocks the delete */
  jobs: QuestionnaireJobRef[];
}

/** The jobs the API names when it refuses a delete (409), or null. */
export function jobsFromRefusal(err: unknown): QuestionnaireJobRef[] | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const body = err.body as { code?: unknown; jobs?: unknown } | undefined;
  if (body?.code !== "questionnaire_in_use" || !Array.isArray(body.jobs)) return null;
  return body.jobs as QuestionnaireJobRef[];
}

/** "Used by 2 jobs" / "Used by 1 job". */
export function usedByLabel(count: number): string {
  return `Used by ${count} ${count === 1 ? "job" : "jobs"}`;
}

export function QuestionnaireDeleteDialog({
  request,
  busy = false,
  onCancel,
  onConfirm,
}: {
  /** null keeps the dialog closed */
  request: QuestionnaireDeleteRequest | null;
  /** the delete call is in flight */
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const safeRef = useRef<HTMLButtonElement>(null);
  const blocked = (request?.jobs.length ?? 0) > 0;

  return (
    <Dialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      {request !== null ? (
        <DialogContent
          role="alertdialog"
          showClose={false}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            safeRef.current?.focus();
          }}
        >
          <DialogTitle className="break-words">
            {blocked ? `${request.name} is in use` : `Delete ${request.name}?`}
          </DialogTitle>
          <DialogDescription>
            {blocked
              ? `${usedByLabel(request.jobs.length)}. Detach it from each job's quiz before deleting it.`
              : "This cannot be undone. Candidates who already took the quiz keep their results."}
          </DialogDescription>
          {blocked ? (
            <ul aria-label="Jobs using this questionnaire" className="mt-3 space-y-1.5">
              {request.jobs.map((job) => (
                <li key={job.id} className="flex items-center gap-2 text-[13px]">
                  <Link
                    href={`/admin/jobs/${job.id}`}
                    className="min-w-0 truncate text-accent-text hover:underline"
                  >
                    {job.title}
                  </Link>
                  <span className="shrink-0 font-mono text-[11px] text-g500">
                    {STATUS_LABEL[job.status]}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="mt-4 flex justify-end gap-2">
            <button
              ref={safeRef}
              type="button"
              onClick={onCancel}
              className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill"
            >
              {blocked ? "Close" : "Cancel"}
            </button>
            {blocked ? null : (
              <button
                type="button"
                onClick={onConfirm}
                disabled={busy}
                className="inline-flex h-8 items-center rounded-md border border-danger px-3.5 text-[13px] font-semibold text-danger hover:bg-danger-soft disabled:opacity-50"
              >
                Delete questionnaire
              </button>
            )}
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
