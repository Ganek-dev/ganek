import { useEffect, useState } from "react";

import { ExternalLink } from "lucide-react";

import { CopyButton } from "@/components/CopyButton";
import { JobConfirmDialog } from "@/components/JobConfirmDialog";
import { StatusPill } from "@/components/JobStatus";
import { PlanLimitNotice } from "@/components/PlanLimitNotice";
import { api, type JobOut } from "@/lib/api";
import { type PlanLimit, planLimitOf } from "@/lib/plan-limit";

/** Status card (screen 08 rail): current status, Publish / Close, live
 * since, and the candidate view: a plain link on a live job (when the
 * caller knows the public URL), a 7-day preview link otherwise (spec job
 * posts v2 5.3). Shared by the editor and the job overview. */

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
  onError,
  onChanged,
  onPlanLimit,
}: {
  job: JobOut;
  /** applications on the job, named in the Close confirm when known */
  applicantCount?: number | null;
  className?: string;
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
        <button type="button" onClick={() => setConfirmingClose(true)} className={className}>
          Close
        </button>
      ) : (
        <button
          type="button"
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

export function JobStatusCard({
  job,
  publicUrl = null,
  applicantCount = null,
  showAction = true,
  onError,
  onChanged,
}: {
  job: JobOut;
  /** the live job page; the editor does not know it and passes nothing */
  publicUrl?: string | null;
  /** applications on the job, named in the Close confirm when known */
  applicantCount?: number | null;
  /** false when the page already offers Publish / Close elsewhere (the job
   * overview has it in the header): the card then only reports the status */
  showAction?: boolean;
  onError: (message: string) => void;
  onChanged: () => void;
}) {
  const live = job.status === "published";
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [planLimit, setPlanLimit] = useState<PlanLimit | null>(null);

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
      <span className="font-heading text-[15px] font-semibold">Status</span>
      <div className="mt-3 flex items-center justify-between">
        <StatusPill status={job.status} />
        {showAction ? (
          <JobStatusAction
            job={job}
            applicantCount={applicantCount}
            onError={onError}
            onChanged={onChanged}
            onPlanLimit={setPlanLimit}
          />
        ) : null}
      </div>
      {planLimit ? (
        <div className="mt-3">
          <PlanLimitNotice limit={planLimit} />
        </div>
      ) : null}
      {job.published_at ? (
        <p className="mt-2.5 font-mono text-[11px] text-g500">
          Live since{" "}
          {new Date(job.published_at).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          })}
        </p>
      ) : null}
      {live && publicUrl ? (
        <a href={publicUrl} target="_blank" rel="noreferrer" className={`mt-3 ${actionCls}`}>
          View as candidate
          <ExternalLink aria-hidden className="h-3 w-3" />
        </a>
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
