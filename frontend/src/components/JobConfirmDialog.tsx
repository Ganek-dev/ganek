"use client";

import { useRef } from "react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

/** Confirm step for the two job actions that cost something: Close takes a
 * live role off the careers page and Google Jobs at once, Delete removes a
 * draft for good. Names the job, states the consequence, and starts focus on
 * Cancel so Enter on a slip does nothing. Escape and Cancel both dismiss. */

export interface JobConfirmRequest {
  kind: "close" | "delete";
  title: string;
  /** applications on the job, when the caller knows it */
  applicants?: number | null;
}

const CLOSE_CONSEQUENCE =
  "Stops new applications and removes it from the careers page and Google Jobs.";

/** What happens to the people already in the pipeline when a role closes. */
export function applicantsLine(applicants: number | null | undefined): string {
  if (applicants === null || applicants === undefined) return "Applicants stay in your pipeline.";
  if (applicants === 0) return "";
  if (applicants === 1) return "The 1 applicant stays in your pipeline.";
  return `The ${applicants} applicants stay in your pipeline.`;
}

export function JobConfirmDialog({
  request,
  onCancel,
  onConfirm,
}: {
  /** null keeps the dialog closed */
  request: JobConfirmRequest | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const closing = request?.kind === "close";

  return (
    <Dialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      {request !== null ? (
        <DialogContent
          showClose={false}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cancelRef.current?.focus();
          }}
        >
          <DialogTitle className="break-words">
            {closing ? `Close ${request.title}?` : `Delete draft ${request.title}?`}
          </DialogTitle>
          <DialogDescription>
            {closing
              ? [CLOSE_CONSEQUENCE, applicantsLine(request.applicants)].filter(Boolean).join(" ")
              : "This cannot be undone."}
          </DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <button
              ref={cancelRef}
              type="button"
              onClick={onCancel}
              className="inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className={
                closing
                  ? "inline-flex h-8 items-center rounded-md bg-inverse px-3.5 text-[13px] font-semibold text-inverse-foreground hover:brightness-[0.94]"
                  : "inline-flex h-8 items-center rounded-md border border-danger px-3.5 text-[13px] font-semibold text-danger hover:bg-danger-soft"
              }
            >
              {closing ? "Close job" : "Delete draft"}
            </button>
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
