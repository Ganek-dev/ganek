import { useEffect, useId, useState } from "react";

import { ExternalLink } from "lucide-react";

import { CopyButton } from "@/components/CopyButton";
import { JobConfirmDialog } from "@/components/JobConfirmDialog";
import { StatusPill } from "@/components/JobStatus";
import { PlanLimitNotice } from "@/components/PlanLimitNotice";
import { api, type JobOut } from "@/lib/api";
import { type PlanLimit, planLimitOf } from "@/lib/plan-limit";

/** Status card (screen 08 rail): current status, Publish / Close, live
 * since, and for a job that is not live the candidate view through a 7-day
 * preview link (spec job posts v2 5.3). On the job overview a live job's
 * public link lives in the Share card alone; the editor has no Share card,
 * so it passes `publicUrl` and the card links the live posting itself.
 * Shared by the editor and the job overview. */

const actionCls =
  "inline-flex h-7 items-center gap-1 rounded-sm border border-edge px-2.5 text-[12.5px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50";

/** The Publish / Close button with its Close confirm. A live job offers
 * Close, anything else Publish. A publish refused by the plan (402) goes to
 * `onPlanLimit` so the caller shows the notice where it has room; every
 * attempt clears it first. Used inside the status card and, on the job
 * overview, in the page header. */
export function JobStatusAction({
  job,
  applicantCount = null,
  className = actionCls,
  disabled = false,
  describedBy,
  onError,
  onChanged,
  onPlanLimit,
}: {
  job: JobOut;
  /** applications on the job, named in the Close confirm when known */
  applicantCount?: number | null;
  className?: string;
  /** true locks Publish / Close; say why in the element `describedBy` names */
  disabled?: boolean;
  describedBy?: string;
  onError: (message: string) => void;
  onChanged: () => void;
  onPlanLimit: (limit: PlanLimit | null) => void;
}) {
  const live = job.status === "published";
  const [confirmingClose, setConfirmingClose] = useState(false);

  async function act(action: () => Promise<unknown>) {
    onPlanLimit(null);
    try {
      await action();
      onChanged();
    } catch (err) {
      const limit = planLimitOf(err);
      if (limit) onPlanLimit(limit);
      else onError(err instanceof Error ? err.message : "Action failed");
    }
  }

  return (
    <>
      {live ? (
        <button
          type="button"
          disabled={disabled}
          aria-describedby={describedBy}
          onClick={() => setConfirmingClose(true)}
          className={className}
        >
          Close
        </button>
      ) : (
        <button
          type="button"
          disabled={disabled}
          aria-describedby={describedBy}
          onClick={() => act(() => api.jobs.publish(job.id))}
          className={className}
        >
          Publish
        </button>
      )}
      <JobConfirmDialog
        request={
          confirmingClose ? { kind: "close", title: job.title, applicants: applicantCount } : null
        }
        onCancel={() => setConfirmingClose(false)}
        onConfirm={() => {
          setConfirmingClose(false);
          void act(() => api.jobs.close(job.id));
        }}
      />
    </>
  );
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** The dated line under the status pill: "Live since" only while the job is
 * live; a closed job says when it closed and how long it was up. Nothing for
 * a draft, or for a job closed before closed_at existed. */
export function statusLine(job: JobOut): string | null {
  if (job.published_at === null) return null;
  if (job.status === "published") return `Live since ${shortDate(job.published_at)}`;
  if (job.status !== "closed" || job.closed_at === null) return null;
  const days = Math.max(
    0,
    Math.floor(
      (new Date(job.closed_at).getTime() - new Date(job.published_at).getTime()) / 86_400_000,
    ),
  );
  return `Closed on ${shortDate(job.closed_at)}, was live ${days} ${days === 1 ? "day" : "days"}`;
}

export function JobStatusCard({
  job,
  applicantCount = null,
  showAction = true,
  unsaved = false,
  publicUrl = null,
  onError,
  onChanged,
}: {
  job: JobOut;
  /** applications on the job, named in the Close confirm when known */
  applicantCount?: number | null;
  /** false when the page already offers Publish / Close elsewhere (the job
   * overview has it in the header): the card then only reports the status */
  showAction?: boolean;
  /** true while the form beside the card holds unsaved edits: Publish and
   * Close would act on the stored job, not on what is on screen, so they
   * wait for Save */
  unsaved?: boolean;
  /** the live posting's public URL: a live job then offers "View as
   * candidate" as a plain link. Pages with a Share card leave it out. */
  publicUrl?: string | null;
  onError: (message: string) => void;
  onChanged: () => void;
}) {
  const live = job.status === "published";
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [planLimit, setPlanLimit] = useState<PlanLimit | null>(null);
  const unsavedHintId = useId();
  const locked = unsaved && showAction;

  useEffect(() => {
    // a live job never shows the preview actions, so a stale URL is unused
    if (live) return;
    let cancelled = false;
    api.jobs
      .previewLink(job.id)
      .then((link) => {
        if (!cancelled) setPreviewUrl(link.url);
      })
      .catch(() => {
        if (!cancelled) setPreviewUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [job.id, live]);

  return (
    <div className="card px-5 py-[18px]">
      <h2 className="card-title">Status</h2>
      <div className="mt-3 flex items-center justify-between">
        <StatusPill status={job.status} />
        {showAction ? (
          <JobStatusAction
            job={job}
            applicantCount={applicantCount}
            disabled={locked}
            describedBy={locked ? unsavedHintId : undefined}
            onError={onError}
            onChanged={onChanged}
            onPlanLimit={setPlanLimit}
          />
        ) : null}
      </div>
      {locked ? (
        <p id={unsavedHintId} className="mt-2 text-right text-[12.5px] text-g500">
          Save changes first
        </p>
      ) : null}
      {planLimit ? (
        <div className="mt-3">
          <PlanLimitNotice limit={planLimit} />
        </div>
      ) : null}
      {statusLine(job) ? (
        <p className="mt-2.5 font-mono text-[11px] text-g500">{statusLine(job)}</p>
      ) : null}
      {live && publicUrl ? (
        <div className="mt-3">
          <a href={publicUrl} target="_blank" rel="noopener noreferrer" className={actionCls}>
            View as candidate
            <ExternalLink aria-hidden className="h-3 w-3" />
          </a>
        </div>
      ) : null}
      {!live ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={previewUrl === null}
            onClick={() => {
              if (previewUrl !== null) window.open(previewUrl, "_blank", "noopener");
            }}
            className={actionCls}
          >
            View as candidate
            <ExternalLink aria-hidden className="h-3 w-3" />
          </button>
          {previewUrl !== null ? (
            <>
              <CopyButton text={previewUrl} label="Copy preview link" />
              <span className="font-mono text-[11px] text-g500">link valid 7 days</span>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
