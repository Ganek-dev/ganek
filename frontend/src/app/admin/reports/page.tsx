"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";

import { Diagnosis } from "@/components/reports/Diagnosis";
import { Funnel } from "@/components/reports/Funnel";
import { KpiTile } from "@/components/reports/KpiTile";
import { ReportFilters, type JobOption } from "@/components/reports/ReportFilters";
import { ScoreDistribution } from "@/components/reports/ScoreDistribution";
import { SourcesTable } from "@/components/reports/SourcesTable";
import { TimeInStage } from "@/components/reports/TimeInStage";
import { TimeToHire } from "@/components/reports/TimeToHire";
import { WeeklyChart } from "@/components/reports/WeeklyChart";
import { api, stats, type CohortKpis, type ReportsOut, type ReportsPeriod } from "@/lib/api";

/** Reports: a cohort of applications (created in the period) followed to
 * where they are now. Medians with their n, no benchmark, no pass line. The
 * filters live in the URL, like the applicants page. */

const PERIODS: ReportsPeriod[] = ["30d", "90d", "12m", "all"];
const DEFAULT_PERIOD: ReportsPeriod = "90d";
const PERIOD_WORDS: Record<ReportsPeriod, string> = {
  "30d": "30 days",
  "90d": "90 days",
  "12m": "12 months",
  all: "all time",
};

const round1 = (n: number) => Number(n.toFixed(1));

function caption(period: ReportsPeriod): string {
  if (period === "all") return "All applications, followed to where they are now.";
  const words = PERIOD_WORDS[period];
  return `Applications created in the last ${words}, followed to where they are now. Compared with the ${words} before, measured at the same age.`;
}

/** Signed change versus the previous period; null without one, and for 0 vs 0
 * (nothing happened either time, so there is nothing to compare). */
function diff(now: number, before: number | undefined): number | null {
  if (before === undefined || (now === 0 && before === 0)) return null;
  return now - before;
}

/** The previous period is read at the same age as the current one (server
 * side), so a young cohort is not set against a finished one. An empty
 * previous period has nothing to compare with: no deltas, one plain note. */
function Tiles({ cohort, previous }: { cohort: CohortKpis; previous: CohortKpis | null }) {
  const noEarlier = previous !== null && previous.applications === 0;
  const prev = noEarlier ? null : previous;
  const note = noEarlier ? "no earlier data" : undefined;
  const median = cohort.median_time_to_hire_days;
  const prevMedian = prev?.median_time_to_hire_days ?? null;
  const medianDelta = median !== null && prevMedian !== null ? round1(median - prevMedian) : null;
  const notes = [`n = ${cohort.hires_n}`];
  if (note) notes.push(note);
  else if (prev && prevMedian === null) notes.push(`previous - (n = ${prev.hires_n})`);
  return (
    <div role="group" aria-label="Headline numbers" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <KpiTile
        label="Applications"
        value={String(cohort.applications)}
        delta={diff(cohort.applications, prev?.applications)}
        note={note}
      />
      <KpiTile
        label="Reached interview"
        value={String(cohort.reached_interview)}
        delta={diff(cohort.reached_interview, prev?.reached_interview)}
        note={note}
      />
      <KpiTile
        label="Hires"
        value={String(cohort.hires)}
        delta={diff(cohort.hires, prev?.hires)}
        note={note}
      />
      <KpiTile
        label="Median time to hire"
        value={median === null ? "-" : String(round1(median))}
        unit={median === null ? undefined : "days"}
        delta={medianDelta}
        deltaUnit=" d"
        note={notes.join(" · ")}
      />
    </div>
  );
}

function Skeleton() {
  return (
    <div aria-busy="true" className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-[92px] animate-pulse rounded-lg bg-muted-fill" />
        ))}
      </div>
      <div className="h-72 animate-pulse rounded-lg bg-muted-fill" />
      <div className="h-48 animate-pulse rounded-lg bg-muted-fill" />
    </div>
  );
}

/** The job in the URL is not one of this company's jobs (deleted, another
 * workspace, a mistyped link): say so instead of showing zeros as "All jobs". */
function UnknownJob({ onShowAll }: { onShowAll: () => void }) {
  return (
    <div role="status" className="card px-5 py-6 text-center">
      <p className="text-sm font-semibold text-strong">This job is not available</p>
      <p className="mx-auto mt-1 max-w-[420px] text-sm text-g600">
        It may have been deleted, or the link belongs to another workspace.
      </p>
      <button
        type="button"
        onClick={onShowAll}
        className="mt-4 inline-flex h-8 items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill"
      >
        Show all jobs
      </button>
    </div>
  );
}

/** A cohort with nothing in it is one card, not a grid of zeros. Offers the
 * widest view and, in a workspace without jobs, the first step. */
function EmptyCohort({
  period,
  job,
  noJobs,
  onChange,
}: {
  period: ReportsPeriod;
  job: string | null;
  noJobs: boolean;
  onChange: (change: { period?: ReportsPeriod; job?: string | null }) => void;
}) {
  const scope = job === null ? "" : " for this job";
  const text =
    period === "all"
      ? `No applications${scope} yet.`
      : `No applications${scope} in the last ${PERIOD_WORDS[period]}.`;
  const linkClass = "text-[13.5px] font-medium text-accent-text underline-offset-2 hover:underline";
  return (
    <div className="card px-5 py-8 text-center">
      <p className="text-sm font-semibold text-strong">{text}</p>
      <p className="mx-auto mt-1 max-w-[420px] text-sm text-g600">
        The report follows applications created in the period, so a quiet stretch shows nothing
        here.
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
        {period !== "all" ? (
          <button type="button" onClick={() => onChange({ period: "all" })} className={linkClass}>
            Show all time
          </button>
        ) : null}
        {job !== null ? (
          <button type="button" onClick={() => onChange({ job: null })} className={linkClass}>
            Show all jobs
          </button>
        ) : null}
        {noJobs ? (
          <Link href="/admin/jobs/new" className={linkClass}>
            Publish a job
          </Link>
        ) : null}
      </div>
    </div>
  );
}

/** The sentence is ours; the API's detail sits underneath in mono for a bug
 * report, and Retry asks again. */
function LoadError({ detail, onRetry }: { detail: string; onRetry: () => void }) {
  return (
    <div role="alert" className="card px-5 py-4 text-sm">
      <p className="font-medium text-strong">Could not load this report.</p>
      <p className="mt-1 font-mono text-[11px] break-words text-g500">{detail}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 inline-flex h-8 items-center rounded-md border border-edge bg-surface px-2.5 text-[12.5px] font-medium text-g700 hover:bg-muted-fill"
      >
        Retry
      </button>
    </div>
  );
}

type Settled = { key: string; report: ReportsOut } | { key: string; error: string };

function ReportsContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const rawPeriod = searchParams.get("period");
  const period = PERIODS.find((p) => p === rawPeriod) ?? DEFAULT_PERIOD;
  const job = searchParams.get("job") || null;
  const key = `${period}|${job ?? ""}`;

  const [settled, setSettled] = useState<Settled | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [jobs, setJobs] = useState<JobOption[]>([]);
  // true once the overview answered, so an absent job id is known to be stale
  const [jobsKnown, setJobsKnown] = useState(false);
  // The filtered job's own score line (jobs.score_line), drawn on the
  // score distribution as a visual-only marker. All jobs: no line.
  const [scoreLine, setScoreLine] = useState<{ job: string; line: number | null } | null>(null);

  // The job list is a nicety: if the overview fails the filter keeps "All jobs".
  useEffect(() => {
    let cancelled = false;
    stats
      .overview()
      .then((o) => {
        if (cancelled) return;
        setJobs(o.per_job.map(({ job_id, title, status }) => ({ job_id, title, status })));
        setJobsKnown(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (job === null) return;
    let cancelled = false;
    api.jobs
      .get(job)
      .then((j) => {
        if (!cancelled) setScoreLine({ job, line: j.score_line ?? null });
      })
      .catch(() => {
        if (!cancelled) setScoreLine({ job, line: null });
      });
    return () => {
      cancelled = true;
    };
  }, [job]);

  // A response for a period or job we have since left is dropped. `attempt`
  // only changes on Retry.
  useEffect(() => {
    let cancelled = false;
    stats
      .reports({ period, job_id: job ?? undefined })
      .then((report) => {
        if (!cancelled) setSettled({ key, report });
      })
      .catch((err: unknown) => {
        if (!cancelled)
          setSettled({ key, error: err instanceof Error ? err.message : "Failed to load reports" });
      });
    return () => {
      cancelled = true;
    };
  }, [period, job, key, attempt]);

  const retry = useCallback(() => {
    setSettled(null);
    setAttempt((n) => n + 1);
  }, []);

  const update = useCallback(
    (change: { period?: ReportsPeriod; job?: string | null }) => {
      const nextPeriod = change.period ?? period;
      const nextJob = change.job === undefined ? job : change.job;
      const qs = new URLSearchParams();
      if (nextPeriod !== DEFAULT_PERIOD) qs.set("period", nextPeriod);
      if (nextJob) qs.set("job", nextJob);
      const query = qs.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [router, pathname, period, job],
  );

  // While the next report loads, the previous one stays, dimmed and aria-busy,
  // instead of a skeleton on every filter change. A stale error is not kept.
  const fresh = settled !== null && settled.key === key;
  const shown = settled !== null && (fresh || "report" in settled) ? settled : null;
  const loading = !fresh;
  const staleJob = jobsKnown && job !== null && !jobs.some((j) => j.job_id === job);
  const line = job !== null && scoreLine?.job === job ? scoreLine.line : null;

  return (
    <section className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-[-0.01em]">Reports</h1>
          <ReportFilters period={period} job={job} jobs={jobs} onChange={update} />
        </div>
        <p className="mt-1.5 text-[11px] text-g500">{caption(period)}</p>
      </div>

      {staleJob ? (
        <UnknownJob onShowAll={() => update({ job: null })} />
      ) : shown === null ? (
        <Skeleton />
      ) : "error" in shown ? (
        <LoadError detail={shown.error} onRetry={retry} />
      ) : (
        <div
          aria-busy={loading || undefined}
          className={`space-y-4 transition-opacity ${loading ? "opacity-60" : ""}`}
        >
          {shown.report.cohort.applications === 0 ? (
            <EmptyCohort period={period} job={job} noJobs={jobsKnown && jobs.length === 0} onChange={update} />
          ) : (
            <>
              <Tiles cohort={shown.report.cohort} previous={shown.report.previous} />
              <Funnel steps={shown.report.funnel} quiz={shown.report.quiz}>
                <Diagnosis lines={shown.report.diagnosis} />
              </Funnel>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[7fr_5fr]">
                <TimeInStage rows={shown.report.time_in_stage} job={job} />
                <TimeToHire cohort={shown.report.cohort} />
              </div>
              <SourcesTable rows={shown.report.sources} />
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <ScoreDistribution quiz={shown.report.quiz_scores} scoreLine={line} />
                <WeeklyChart weekly={shown.report.weekly} period={period} />
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}

export default function ReportsPage() {
  return (
    <Suspense>
      <ReportsContent />
    </Suspense>
  );
}
