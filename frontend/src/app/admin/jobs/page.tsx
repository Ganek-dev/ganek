"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";

import { Plus, Search } from "lucide-react";

import { api, stats, type JobOut, type JobStatus } from "@/lib/api";
import { VIEWS_TOOLTIP, formatCount } from "@/lib/job-metrics";
import { type PlanLimit, planLimitOf } from "@/lib/plan-limit";
import { JobConfirmDialog, type JobConfirmRequest } from "@/components/JobConfirmDialog";
import { AssessmentChip, StatusPill } from "@/components/JobStatus";
import { PlanLimitNotice } from "@/components/PlanLimitNotice";
import { Toast, type ToastMessage } from "@/components/Toast";
import { Menu, MenuContent, MenuDotsTrigger, MenuItem } from "@/components/ui/menu";

/** Admin jobs table, screen 07: search + status pills, role with tag chips,
 * status badge, applicants with "+N new" accent, assessment chip, posted
 * date and a per-row actions menu. */

type JobFilter = "all" | JobStatus;

const FILTERS: { value: JobFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "published", label: "Open" },
  { value: "draft", label: "Draft" },
  { value: "closed", label: "Closed" },
];

const URL_PARAM = "status";

type StatusParam = "open" | "draft" | "closed" | "all";

const PARAM_TO_FILTER: Record<StatusParam, JobFilter> = {
  open: "published",
  draft: "draft",
  closed: "closed",
  all: "all",
};

/** `?status=` value -> filter; unknown or missing values mean "not chosen". */
export function filterFromParam(value: string | null): JobFilter | null {
  if (value === null) return null;
  return value in PARAM_TO_FILTER ? PARAM_TO_FILTER[value as StatusParam] : null;
}

export function paramFromFilter(filter: JobFilter): StatusParam {
  return filter === "published" ? "open" : filter;
}

/** Open when anything is live, otherwise All so a drafts-only workspace is not empty. */
export function defaultFilter(jobs: JobOut[]): JobFilter {
  return jobs.some((job) => job.status === "published") ? "published" : "all";
}

interface ApplicantCounts {
  applications: number;
  new: number;
  /** counted job page loads, last 30 days (spec 5.5) */
  views: number;
}

function RowMenu({
  job,
  onAction,
  onConfirm,
}: {
  job: JobOut;
  onAction: (kind: "duplicate" | "publish") => void;
  /** Close and Delete only run after the confirm dialog */
  onConfirm: (kind: JobConfirmRequest["kind"]) => void;
}) {
  return (
    <Menu>
      <MenuDotsTrigger label={`Actions for ${job.title}`} />
      <MenuContent>
        <MenuItem asChild>
          <Link href={`/admin/jobs/${job.id}`}>Overview</Link>
        </MenuItem>
        <MenuItem asChild>
          <Link href={`/admin/jobs/${job.id}/edit`}>Edit</Link>
        </MenuItem>
        <MenuItem onSelect={() => onAction("duplicate")}>Duplicate</MenuItem>
        {job.status !== "published" ? (
          <MenuItem onSelect={() => onAction("publish")}>Publish</MenuItem>
        ) : (
          <MenuItem onSelect={() => onConfirm("close")}>Close</MenuItem>
        )}
        {job.status === "draft" ? (
          <MenuItem onSelect={() => onConfirm("delete")} className="text-danger">
            Delete
          </MenuItem>
        ) : null}
      </MenuContent>
    </Menu>
  );
}

function JobsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [jobs, setJobs] = useState<JobOut[] | null>(null);
  const [applicants, setApplicants] = useState<Record<string, ApplicantCounts> | null>(null);
  const [countsFailed, setCountsFailed] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [chosen, setChosen] = useState<JobFilter | null>(() =>
    filterFromParam(searchParams.get(URL_PARAM)),
  );
  const filter: JobFilter = chosen ?? "all";
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [planLimit, setPlanLimit] = useState<PlanLimit | null>(null);
  const [confirming, setConfirming] = useState<(JobConfirmRequest & { id: string }) | null>(null);

  const loadCounts = useCallback(() => {
    stats
      .overview()
      .then((overview) => {
        setApplicants(
          Object.fromEntries(
            overview.per_job.map((row) => [
              row.job_id,
              { applications: row.applications, new: row.new, views: row.views_30d },
            ]),
          ),
        );
        setCountsFailed(false);
      })
      .catch(() => {
        setApplicants(null);
        setCountsFailed(true);
      });
  }, []);

  const reload = useCallback(() => {
    api.jobs
      .list()
      .then((list) => {
        setJobs(list);
        // latch the data-driven default once; later reloads (publish, close)
        // never move the user's view (spec 5.1, JP4)
        setChosen((current) => current ?? defaultFilter(list));
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to load jobs"),
      );
    loadCounts();
  }, [loadCounts]);

  useEffect(reload, [reload]);

  /** Runs a row action; false when it failed (the error is already shown). */
  async function act(action: () => Promise<unknown>): Promise<boolean> {
    setError(null);
    setPlanLimit(null);
    try {
      await action();
      return true;
    } catch (err) {
      const limit = planLimitOf(err);
      if (limit) setPlanLimit(limit);
      else setError(err instanceof Error ? err.message : "Action failed");
      return false;
    }
  }

  /** Publish and Close can move the row out of the current filter, so the
   * toast names the job and its new state and links to it. */
  function announce(job: { id: string; title: string }, state: "open" | "closed") {
    setToast((previous) => ({
      id: (previous?.id ?? 0) + 1,
      text: `${job.title} is now ${state}.`,
      action: { label: "View job", run: () => router.push(`/admin/jobs/${job.id}`) },
    }));
  }

  async function duplicate(job: JobOut) {
    let copyId: string | null = null;
    const ok = await act(async () => {
      copyId = (await api.jobs.duplicate(job.id)).id;
    });
    // the copy is a draft, hidden under the default Open filter: open it
    if (ok && copyId !== null) router.push(`/admin/jobs/${copyId}/edit`);
  }

  async function publish(job: JobOut) {
    if (!(await act(() => api.jobs.publish(job.id)))) return;
    reload();
    announce(job, "open");
  }

  async function confirmed(request: JobConfirmRequest & { id: string }) {
    const { id, kind, title } = request;
    if (!(await act(() => (kind === "close" ? api.jobs.close(id) : api.jobs.delete(id))))) return;
    reload();
    if (kind === "close") announce({ id, title }, "closed");
  }

  const counts =
    jobs === null
      ? null
      : {
          all: jobs.length,
          published: jobs.filter((job) => job.status === "published").length,
          draft: jobs.filter((job) => job.status === "draft").length,
          closed: jobs.filter((job) => job.status === "closed").length,
        };

  const visible =
    jobs === null
      ? null
      : jobs.filter((job) => {
          if (filter !== "all" && job.status !== filter) return false;
          if (query.trim() === "") return true;
          const needle = query.trim().toLowerCase();
          return (
            job.title.toLowerCase().includes(needle) ||
            (job.department ?? "").toLowerCase().includes(needle) ||
            job.tags.some((tag) => tag.toLowerCase().includes(needle))
          );
        });

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="font-heading text-2xl font-semibold tracking-[-0.01em]">Jobs</h1>
        <Link
          href="/admin/jobs/new"
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-inverse pr-3 pl-2 text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94]"
        >
          <Plus aria-hidden className="h-[15px] w-[15px]" />
          Create job
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-[280px]">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-[11px] h-[15px] w-[15px] -translate-y-1/2 text-g500"
          />
          <input
            type="text"
            aria-label="Search jobs"
            placeholder="Search jobs…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="h-[34px] w-full rounded-md border border-edge bg-surface pr-3 pl-[34px] text-[13.5px] focus:border-g400"
          />
        </div>
        <div className="flex gap-1.5">
          {FILTERS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={filter === option.value}
              onClick={() => {
                setChosen(option.value);
                router.replace(`/admin/jobs?${URL_PARAM}=${paramFromFilter(option.value)}`, {
                  scroll: false,
                });
              }}
              className={`inline-flex h-7 items-center rounded-full px-[11px] text-[12.5px] font-medium ${
                filter === option.value
                  ? "bg-inverse text-inverse-foreground"
                  : "border border-edge bg-surface text-g700 hover:border-g400"
              }`}
            >
              {option.label}
              {counts !== null ? ` · ${counts[option.value]}` : ""}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      {planLimit ? <PlanLimitNotice limit={planLimit} /> : null}
      {countsFailed ? (
        <p className="text-[12.5px] text-g500">
          Counts unavailable.{" "}
          <button
            type="button"
            onClick={loadCounts}
            className="font-medium text-accent-text underline-offset-2 hover:underline"
          >
            Retry
          </button>
        </p>
      ) : null}

      {visible === null ? (
        <div aria-busy="true" className="space-y-2">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="h-14 animate-pulse rounded-lg bg-muted-fill" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <p className="text-sm text-g500">
          {jobs !== null && jobs.length > 0 ? (
            "No jobs match."
          ) : (
            <>
              No jobs yet -{" "}
              <Link href="/admin/jobs/new" className="text-accent-text underline">
                create your first
              </Link>
              .
            </>
          )}
        </p>
      ) : (
        <div className="card overflow-visible">
          <table className="w-full text-[13.5px]">
            <thead>
              <tr className="border-b border-divider text-left text-[12.5px] font-medium text-g500">
                <th className="h-10 px-4 font-medium">Role</th>
                <th className="h-10 px-3 font-medium">Status</th>
                <th className="h-10 px-3 font-medium">Applicants</th>
                <th className="h-10 px-3 font-medium" title={VIEWS_TOOLTIP}>
                  Views · 30d
                </th>
                <th className="h-10 px-3 font-medium">Assessment</th>
                <th className="h-10 px-3 font-medium">Posted</th>
                <th className="h-10 px-3" />
              </tr>
            </thead>
            <tbody>
              {visible.map((job) => {
                const applicant = applicants?.[job.id];
                // "-" means "does not apply"; while counts load or after they
                // failed the cells stay blank so a gap never reads as a zero
                const noCount = applicants === null ? "" : "-";
                return (
                  <tr
                    key={job.id}
                    className="border-b border-divider last:border-b-0 hover:bg-hover-fill"
                  >
                    <td className="px-4 py-3 align-middle">
                      <Link
                        href={`/admin/jobs/${job.id}`}
                        className="text-sm font-semibold hover:text-accent-text"
                      >
                        {job.title}
                      </Link>
                      {job.department ? (
                        <div className="mt-0.5 text-[12px] text-g500">{job.department}</div>
                      ) : null}
                      {job.tags.length > 0 ? (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {job.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="inline-flex h-[19px] items-center rounded-[6px] bg-muted-fill px-2 font-mono text-[11px] text-g600"
                            >
                              {tag}
                            </span>
                          ))}
                          {job.tags.length > 3 ? (
                            <span className="inline-flex h-[19px] items-center font-mono text-[11px] text-g500">
                              +{job.tags.length - 3}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 align-middle whitespace-nowrap">
                      <StatusPill status={job.status} />
                    </td>
                    <td className="px-3 py-3 align-middle whitespace-nowrap">
                      <span className="font-mono text-[13px]">
                        {applicant === undefined ? noCount : applicant.applications}
                      </span>
                      {applicant !== undefined && applicant.new > 0 ? (
                        <span className="ml-1.5 font-mono text-[11px] font-semibold text-accent-text">
                          +{applicant.new} new
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 align-middle whitespace-nowrap">
                      <span className="font-mono text-[13px]">
                        {applicant === undefined ? noCount : formatCount(applicant.views)}
                      </span>
                    </td>
                    <td className="px-3 py-3 align-middle whitespace-nowrap">
                      <AssessmentChip job={job} />
                    </td>
                    <td className="px-3 py-3 align-middle font-mono text-xs whitespace-nowrap text-g500">
                      {job.published_at
                        ? new Date(job.published_at).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                          })
                        : "-"}
                    </td>
                    <td className="px-3 py-3 text-right align-middle">
                      <RowMenu
                        job={job}
                        onAction={(kind) => void (kind === "duplicate" ? duplicate(job) : publish(job))}
                        onConfirm={(kind) =>
                          setConfirming({
                            kind,
                            id: job.id,
                            title: job.title,
                            applicants: applicant?.applications ?? null,
                          })
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <JobConfirmDialog
        request={confirming}
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          if (confirming === null) return;
          const request = confirming;
          setConfirming(null);
          void confirmed(request);
        }}
      />
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </section>
  );
}

export default function JobsPage() {
  return (
    <Suspense>
      <JobsPageInner />
    </Suspense>
  );
}
