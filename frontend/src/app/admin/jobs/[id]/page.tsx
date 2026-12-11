"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { Eye, Pencil } from "lucide-react";

import { FlagChip, ScoreChip, StagePill } from "@/components/ApplicantChips";
import { ChipLegend } from "@/components/ChipLegend";
import { DailyChart } from "@/components/DailyChart";
import { GoogleJobsCard } from "@/components/GoogleJobsCard";
import { ImportCandidatesCard } from "@/components/ImportCandidatesCard";
import { InlineError } from "@/components/InlineError";
import { AssessmentChip, StatusPill } from "@/components/JobStatus";
import { JobStatusAction, JobStatusCard } from "@/components/JobStatusCard";
import { PlanLimitNotice } from "@/components/PlanLimitNotice";
import { QuizPreviewPanel } from "@/components/QuizPreviewPanel";
import { ShareLinksCard } from "@/components/ShareLinksCard";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Menu, MenuContent, MenuDotsTrigger, MenuItem } from "@/components/ui/menu";
import { QuietWindowState, ViewsEmptyState } from "@/components/ViewsEmptyState";
import {
  api,
  applications,
  companyApi,
  type ApplicationOut,
  type ApplicationStage,
  type CompanySummary,
  type JobOut,
  type JobStats,
} from "@/lib/api";
import { careersUrl } from "@/lib/careers";
import {
  APPLICATIONS_TOOLTIP,
  APPLY_RATE_TOOLTIP,
  VIEWS_TOOLTIP,
  WINDOW_30D,
  applyRate,
  applyRateReason,
  formatCount,
  quietWindow,
  sourceRows,
  viewsEmptyState,
} from "@/lib/job-metrics";
import { type PlanLimit } from "@/lib/plan-limit";
import { jobQuizStateLabel, QUIZ_STATE_COPY } from "@/lib/quiz-state";
import { sourceLabel, sourceRawKey } from "@/lib/source";
import { relativeTime } from "@/lib/time";

/** Job overview (spec "07b"): what a job is doing, who applied, and the
 * assessment candidates get. Counts only: nothing here ranks, passes or
 * recommends (rule 5). The editor lives under /edit. */

const CANDIDATE_LIMIT = 50;

const headerButtonCls =
  "inline-flex h-8 items-center gap-1.5 rounded-md border border-edge bg-surface px-3 text-[13.5px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-60";

const STAGE_ORDER: ApplicationStage[] = [
  "new",
  "screening",
  "interview",
  "offer",
  "hired",
  "rejected",
  "withdrawn",
];

const STAGE_LABEL: Record<ApplicationStage, string> = {
  new: "New",
  screening: "Screening",
  interview: "Interview",
  offer: "Offer",
  hired: "Hired",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** Header meta line: where the job is in its life, in one sentence. */
export function lifecycleLine(job: JobOut, daysOpen: number | null): string {
  if (job.status === "draft" || job.published_at === null) return "Draft, not published";
  if (job.status === "closed") {
    return daysOpen === null ? "Closed" : `Closed after ${plural(daysOpen, "day")}`;
  }
  const since = `Live since ${shortDate(job.published_at)}`;
  if (daysOpen === null) return since; // stats missing or still loading: no claim
  if (daysOpen === 0) return `${since} · today`;
  return `${since} · ${plural(daysOpen, "day")} open`;
}

function Tile({
  label,
  value,
  hint,
  title,
}: {
  label: string;
  value: string;
  hint?: string;
  title?: string;
}) {
  return (
    <div className="card px-4 py-3.5" title={title}>
      <p className="text-xs text-g500">{label}</p>
      <p className="mt-1.5 font-heading text-[26px] leading-none font-semibold">{value}</p>
      {hint ? <p className="mt-1.5 font-mono text-[11px] text-g500">{hint}</p> : null}
    </div>
  );
}

function quizTile(job: JobOut, stats: JobStats): { value: string; hint: string } {
  const { attempts_started: started, attempts_completed: completed, median_score } = stats.quiz;
  if (started === 0) {
    // the same words as the Assessment card's chip, so one job reads one state
    return { value: "-", hint: jobQuizStateLabel(job) ?? QUIZ_STATE_COPY.job.noAttempts };
  }
  const median = median_score === null ? "" : ` · median ${Math.round(median_score * 100)}%`;
  return {
    value: `${Math.round((completed / started) * 100)}%`,
    hint: `${completed} finished of ${started} started${median}`,
  };
}

export default function JobOverviewPage() {
  const params = useParams<{ id: string }>();
  const [job, setJob] = useState<JobOut | null>(null);
  const [stats, setStats] = useState<JobStats | null>(null);
  // the first stats answer, good or bad: until then the page keeps its skeleton
  const [statsSettled, setStatsSettled] = useState(false);
  const [company, setCompany] = useState<CompanySummary | null>(null);
  const [companyFailed, setCompanyFailed] = useState(false);
  // the stats request failed: the tiles say so and offer Retry
  const [statsFailed, setStatsFailed] = useState(false);
  const [candidates, setCandidates] = useState<ApplicationOut[] | null>(null);
  // how many applications match the pipeline's filter, beyond the page shown
  const [candidatesTotal, setCandidatesTotal] = useState(0);
  const [stage, setStage] = useState<ApplicationStage | "all">("all");
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const [duplicating, setDuplicating] = useState(false);
  // bumped by a CSV import so the candidate table reloads
  const [imports, setImports] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  // a publish the plan refused (402), raised by the header's Publish
  const [planLimit, setPlanLimit] = useState<PlanLimit | null>(null);

  const reload = useCallback(() => {
    api.jobs
      .get(params.id)
      .then(setJob)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to load job"),
      );
    api.jobs
      .stats(params.id)
      .then((next) => {
        setStats(next);
        setStatsFailed(false);
      })
      .catch(() => {
        setStats(null);
        setStatsFailed(true);
      })
      .finally(() => setStatsSettled(true));
    // any role may read the summary; the admin-only company view would 403
    // for members and leave the public link and share links blank
    companyApi
      .summary()
      .then((summary) => {
        setCompany(summary);
        setCompanyFailed(false);
      })
      .catch(() => {
        setCompany(null);
        setCompanyFailed(true);
      });
  }, [params.id]);

  useEffect(reload, [reload]);

  useEffect(() => {
    applications
      .list({
        job_id: params.id,
        stage: stage === "all" ? undefined : stage,
        limit: CANDIDATE_LIMIT,
      })
      .then((page) => {
        setCandidates(page.items);
        setCandidatesTotal(page.total);
      })
      .catch(() => {
        setCandidates([]);
        setCandidatesTotal(0);
      });
  }, [params.id, stage, imports]);

  if (error && !job) {
    return (
      <p role="alert" className="text-sm text-danger">
        {error}
      </p>
    );
  }
  // One paint for the whole overview: the job, its numbers and the first
  // page of candidates arrive within a few ms of each other, and painting
  // each as it landed moved the tiles, the chart and everything under the
  // pipeline (layout shift 0.28 to 0.59 on load). Later reloads and stage
  // filters never come back here.
  if (!job || !statsSettled || candidates === null) return <OverviewSkeleton />;

  const live = job.status === "published";
  const jobUrl = company ? `${careersUrl(company.mode, company.slug, company.careers_domain)}/jobs/${job.slug}` : null;
  const draft = job.status === "draft";
  const total = stats?.applications.total ?? 0;
  const quiz = stats && !draft ? quizTile(job, stats) : null;
  const views30 = stats?.views.last_30_days ?? 0;
  const rate = stats && !draft ? applyRate(views30, stats.last_30_days) : null;
  const sources = stats ? sourceRows(stats.views_by_source, stats.by_source) : null;
  const emptyViews = stats ? viewsEmptyState(job.status, stats.views.total, total) : null;
  const fieldsLine = jobFieldsLine(job);
  const emptyDraft = draft && total === 0;

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[11.5px] text-g500">
            <Link href="/admin/jobs" className="hover:text-accent-text">
              Jobs
            </Link>{" "}
            / {job.slug}
          </p>
          <div className="mt-1.5 flex items-center gap-2.5">
            <h1 className="font-heading text-[22px] font-semibold tracking-[-0.01em]">
              {job.title}
            </h1>
            <StatusPill status={job.status} />
          </div>
          <p className="mt-1.5 font-mono text-[11.5px] text-g500">
            {lifecycleLine(job, stats?.days_open ?? null)}
          </p>
          {fieldsLine ? <p className="mt-1 text-[12.5px] text-g600">{fieldsLine}</p> : null}
          {job.internal_note ? (
            <p className="mt-1 max-w-[640px] text-[12.5px] whitespace-pre-line text-g500">
              <span className="font-medium text-g700">Internal note:</span> {job.internal_note}
            </p>
          ) : null}
        </div>
        {/* Edit is the one primary action; Publish / Close sits here so it
            is a few Tab stops in, not deep in the side column */}
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/admin/jobs/${job.id}/edit`}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-inverse px-3 text-[13.5px] font-semibold text-inverse-foreground hover:brightness-[0.94]"
          >
            <Pencil aria-hidden className="h-[14px] w-[14px]" />
            Edit
          </Link>
          <button type="button" onClick={() => setPreviewOpen(true)} className={headerButtonCls}>
            <Eye aria-hidden className="h-[14px] w-[14px]" />
            Preview quiz
          </button>
          <JobStatusAction
            job={job}
            applicantCount={stats ? total : null}
            className={headerButtonCls}
            onError={setError}
            onChanged={reload}
            onPlanLimit={setPlanLimit}
          />
          <Menu>
            <MenuDotsTrigger
              label="More actions"
              className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-edge bg-surface text-g700 hover:bg-muted-fill data-[state=open]:bg-muted-fill max-md:before:absolute max-md:before:-inset-[6px] max-md:before:content-['']"
            />
            <MenuContent>
              <MenuItem
                disabled={duplicating}
                className="data-[disabled]:opacity-60"
                onSelect={async () => {
                  setDuplicating(true);
                  setError(null);
                  try {
                    const copy = await api.jobs.duplicate(job.id);
                    router.push(`/admin/jobs/${copy.id}/edit`);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "Could not duplicate the job");
                    setDuplicating(false);
                  }
                }}
              >
                Duplicate
              </MenuItem>
              <MenuItem onSelect={() => setImportOpen(true)}>Import CSV</MenuItem>
            </MenuContent>
          </Menu>
        </div>
      </div>

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        {previewOpen ? (
          <DialogContent
            aria-describedby={undefined}
            className="max-h-[85vh] max-w-[min(46rem,calc(100vw-2rem))] overflow-y-auto"
          >
            <QuizPreviewPanel jobId={job.id} framed={false} titleAs={DialogTitle} />
          </DialogContent>
        ) : null}
      </Dialog>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        {importOpen ? (
          <DialogContent
            aria-describedby={undefined}
            className="max-h-[85vh] max-w-[min(34rem,calc(100vw-2rem))] overflow-y-auto"
          >
            <ImportCandidatesCard
              job={job}
              framed={false}
              titleAs={DialogTitle}
              onImported={() => {
                reload();
                setImports((n) => n + 1);
              }}
            />
          </DialogContent>
        ) : null}
      </Dialog>

      {planLimit ? <PlanLimitNotice limit={planLimit} /> : null}

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}

      {statsFailed ? (
        <InlineError message="Could not load this job's numbers." onRetry={reload} />
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          label="Views · 30d"
          title={`${VIEWS_TOOLTIP} ${WINDOW_30D}`}
          value={stats && !draft ? formatCount(views30) : "-"}
          hint={
            draft
              ? "Publish to start counting"
              : stats
                ? `${formatCount(stats.views.total)} all time · page loads`
                : undefined
          }
        />
        <Tile
          label="Applications · 30d"
          title={APPLICATIONS_TOOLTIP}
          value={stats && !draft ? String(stats.last_30_days) : "-"}
          hint={
            draft
              ? "Publish to start counting"
              : stats
                ? `${total} all time${stats.applications.new > 0 ? ` · ${stats.applications.new} in New` : ""}`
                : undefined
          }
        />
        <Tile
          label="Apply rate · 30d"
          title={`${APPLY_RATE_TOOLTIP} ${WINDOW_30D}`}
          value={stats && !draft ? (rate ?? "n/a") : "-"}
          hint={
            stats && !draft
              ? (applyRateReason(views30, stats.last_30_days) ??
                `${plural(stats.last_30_days, "application")} / ${formatCount(views30)} views`)
              : undefined
          }
        />
        <Tile label="Quiz completion" value={quiz?.value ?? "-"} hint={quiz?.hint} />
      </div>

      {stats && !draft ? (
        <DailyChart
          daily={stats.daily}
          empty={
            emptyViews ? (
              <ViewsEmptyState kind={emptyViews} jobUrl={jobUrl} urlFailed={companyFailed} />
            ) : quietWindow(stats.daily) ? (
              // seen or applied to before, silent in this window
              <QuietWindowState
                lastApplicationAt={stats.last_application_at ?? null}
                live={live}
                jobUrl={jobUrl}
                urlFailed={companyFailed}
              />
            ) : undefined
          }
        />
      ) : null}

      {/* grid-cols-1 below lg: an implicit auto column grows to the widest
          unbreakable line inside it, and the page scrolled sideways below
          1024 px */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* main column: the pipeline keeps its own height (it no longer
            stretches to the rail), then what explains it */}
        <div className="min-w-0 space-y-5 self-start">
          <div className="card overflow-visible">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-divider px-4 py-3">
              <span className="flex items-center gap-1">
                <h2 className="card-title">Pipeline</h2>
                {emptyDraft ? null : <ChipLegend />}
              </span>
              {/* a draft has no applicants: no filter row to show */}
              {emptyDraft ? null : (
                <div className="flex flex-wrap gap-1.5">
                  <StageButton
                    label={`All · ${total}`}
                    active={stage === "all"}
                    onClick={() => setStage("all")}
                  />
                  {STAGE_ORDER.filter((value) => (stats?.by_stage[value] ?? 0) > 0).map((value) => (
                    <StageButton
                      key={value}
                      label={`${STAGE_LABEL[value]} · ${stats?.by_stage[value] ?? 0}`}
                      active={stage === value}
                      onClick={() => setStage(value)}
                    />
                  ))}
                </div>
              )}
            </div>
            {candidates.length === 0 ? (
              <p className="px-4 py-6 text-sm text-g500">
                {stage === "all" ? "No applicants yet." : "No applicants in this stage."}
              </p>
            ) : (
              // One table for every width. Below sm each row is a two-line
              // grid (name + stage, then score, applied and source): five
              // nowrap columns were 542px in a 358px card and the page
              // scrolled sideways. The explicit roles keep it a table for
              // assistive tech once the rows stop being display: table-row.
              <table role="table" className="block w-full text-[13.5px] sm:table">
                <thead role="rowgroup" className="max-sm:sr-only">
                  <tr
                    role="row"
                    className="border-b border-divider text-left text-[12.5px] font-medium text-g500"
                  >
                    <th role="columnheader" className="h-9 px-4 font-medium">
                      Applicant
                    </th>
                    <th role="columnheader" className="h-9 px-3 font-medium">
                      Stage
                    </th>
                    <th role="columnheader" className="h-9 px-3 font-medium">
                      Score
                    </th>
                    <th role="columnheader" className="h-9 px-3 font-medium">
                      Applied
                    </th>
                    <th role="columnheader" className="h-9 px-3 font-medium">
                      Source
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup" className="block sm:table-row-group">
                  {candidates.map((app) => (
                    <tr
                      key={app.id}
                      role="row"
                      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-b border-divider px-4 py-2.5 last:border-b-0 hover:bg-hover-fill sm:table-row sm:p-0"
                    >
                      <td role="cell" className="col-span-2 min-w-0 align-middle sm:px-4 sm:py-2.5">
                        <span className="flex items-center gap-2">
                          <Link
                            href={`/admin/applicants?job=${job.id}&selected=${app.id}`}
                            className="min-w-0 font-medium [overflow-wrap:anywhere] hover:text-accent-text"
                          >
                            {app.candidate.name}
                          </Link>
                          <span className="shrink-0 whitespace-nowrap">
                            <FlagChip count={app.quiz_attempt?.integrity.flags?.length ?? 0} />
                          </span>
                        </span>
                      </td>
                      <td
                        role="cell"
                        className="justify-self-end align-middle whitespace-nowrap sm:px-3 sm:py-2.5"
                      >
                        <StagePill stage={app.stage} />
                      </td>
                      <td role="cell" className="align-middle whitespace-nowrap sm:px-3 sm:py-2.5">
                        <ScoreChip result={app.quiz_attempt} scoreLine={job.score_line ?? null} />
                      </td>
                      <td
                        role="cell"
                        className="align-middle font-mono text-xs whitespace-nowrap text-g500 sm:px-3 sm:py-2.5"
                      >
                        {relativeTime(app.created_at)}
                      </td>
                      <td
                        role="cell"
                        className="min-w-0 justify-self-end align-middle whitespace-nowrap sm:px-3 sm:py-2.5"
                      >
                        {app.source ? (
                          <span className="inline-block h-[19px] max-w-[9.5rem] truncate rounded-[6px] bg-muted-fill px-2 align-middle font-mono text-[11px] leading-[19px] text-g600 sm:max-w-none">
                            {app.source}
                          </span>
                        ) : (
                          <span className="font-mono text-xs text-g500">-</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {emptyDraft ? null : (
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-divider px-4 py-2.5">
                <Link
                  href={`/admin/applicants?job=${job.id}`}
                  className="text-[12.5px] font-medium text-accent-text hover:underline"
                >
                  All {plural(total, "applicant")}
                </Link>
                {/* the list stops at one page: say so instead of ending silently */}
                {candidates.length < candidatesTotal ? (
                  <p className="font-mono text-[11px] text-g500">
                    Showing {candidates.length} of {candidatesTotal}, newest first
                  </p>
                ) : null}
              </div>
            )}
          </div>

          <div className="card px-5 py-[18px]">
            <h2 className="card-title">Sources</h2>
            {sources === null ? (
              <div aria-busy="true" aria-label="Loading sources" className="mt-3 space-y-2">
                {Array.from({ length: 3 }, (_, i) => (
                  <div key={i} className="h-5 animate-pulse rounded-sm bg-muted-fill" />
                ))}
              </div>
            ) : sources.length === 0 ? (
              <p className="mt-3 text-sm text-g500">
                {job.status === "closed"
                  ? "No views or applications were counted."
                  : "No views or applications yet."}
              </p>
            ) : (
              <table className="mt-3 w-full text-[13px]">
                <thead>
                  <tr className="border-b border-divider text-left text-[12.5px] text-g500">
                    <th className="h-8 pr-3 font-medium">Source</th>
                    <th className="h-8 px-3 text-right font-medium whitespace-nowrap" title={VIEWS_TOOLTIP}>
                      Views
                    </th>
                    <th className="h-8 px-3 text-right font-medium whitespace-nowrap">Applications</th>
                    <th className="h-8 pl-3 text-right font-medium whitespace-nowrap" title={APPLY_RATE_TOOLTIP}>
                      Apply rate
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sources.map((row) => (
                    <tr key={row.source} className="border-b border-divider last:border-b-0">
                      <td className="w-full max-w-0 py-2 pr-3 text-[13px] text-g700">
                        <span className="block truncate">{sourceLabel(row.source)}</span>
                        {sourceRawKey(row.source) ? (
                          <span className="block truncate font-mono text-[11px] text-g500">{row.source}</span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[12px] text-g700">
                        {formatCount(row.views)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[12px] text-g700">
                        {formatCount(row.applications)}
                      </td>
                      <td className="py-2 pl-3 text-right font-mono text-[12px] text-g500">
                        {row.applyRate ?? "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="grid grid-cols-1 items-start gap-5 sm:grid-cols-2">
            <div className="card px-5 py-[18px]">
              <div className="flex items-center justify-between">
                <h2 className="card-title">Assessment</h2>
                <Link
                  href={`/admin/jobs/${job.id}/edit`}
                  className="text-[12.5px] font-medium text-accent-text hover:underline"
                >
                  Configure
                </Link>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <AssessmentChip job={job} />
                {job.quiz_config.questionnaire_id ? (
                  <Link
                    href={`/admin/questionnaires/${job.quiz_config.questionnaire_id}`}
                    className="font-mono text-[11px] text-g600 hover:text-accent-text"
                  >
                    questionnaire
                  </Link>
                ) : null}
              </div>
            </div>
            <GoogleJobsCard job={job} company={company} urlFailed={companyFailed} />
          </div>
        </div>

        {/* rail: Share and Status only */}
        <div className="space-y-5 self-start">
          <ShareLinksCard jobUrl={live ? jobUrl : null} live={live} urlFailed={companyFailed} />
          <JobStatusCard
            job={job}
            showAction={false}
            onError={setError}
            onChanged={reload}
          />
        </div>
      </div>
    </section>
  );
}

/** The overview's outline while it loads: header lines, the four tiles, the
 * chart, then pipeline and rail, each at about its final size so the real
 * page lands where the skeleton stood. */
function OverviewSkeleton() {
  const block = "animate-pulse rounded-lg bg-muted-fill";
  return (
    <section aria-busy="true" aria-label="Loading job" className="space-y-5">
      <div className="space-y-2">
        <div className="h-3.5 w-40 animate-pulse rounded-sm bg-muted-fill" />
        <div className="h-7 w-72 max-w-full animate-pulse rounded-sm bg-muted-fill" />
        <div className="h-3.5 w-52 animate-pulse rounded-sm bg-muted-fill" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className={`h-[90px] ${block}`} />
        ))}
      </div>
      <div className={`h-[196px] ${block}`} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className={`h-96 ${block}`} />
        <div className={`h-64 ${block}`} />
      </div>
    </section>
  );
}

const SENIORITY_LABELS: Record<string, string> = {
  intern: "Intern",
  junior: "Junior",
  mid: "Mid-level",
  senior: "Senior",
  lead: "Lead",
  principal: "Principal",
};

/** "Engineering · Senior · EN" for the header; empty when nothing is set. */
export function jobFieldsLine(job: JobOut): string {
  return [
    job.department || null,
    job.seniority ? (SENIORITY_LABELS[job.seniority] ?? null) : null,
    job.language ? job.language.toUpperCase() : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function StageButton({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex h-7 items-center rounded-full px-[11px] text-[12.5px] font-medium ${
        active
          ? "bg-inverse text-inverse-foreground"
          : "border border-edge bg-surface text-g700 hover:border-g400"
      }`}
    >
      {label}
    </button>
  );
}
