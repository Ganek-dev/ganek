"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, Suspense, useCallback, useEffect, useRef, useState } from "react";

import { ArrowDown, ArrowUp, Plus, Search } from "lucide-react";

import { api, stats, type JobOut, type JobStatus } from "@/lib/api";
import { VIEWS_TOOLTIP, formatCount } from "@/lib/job-metrics";
import {
  FIRST_DIRECTION,
  type JobSort,
  type JobSortKey,
  closesLabel,
  closesThisWeek,
  isLiveWithoutQuiz,
  sortJobs,
} from "@/lib/jobs-list";
import { type PlanLimit, planLimitOf } from "@/lib/plan-limit";
import { formatDay } from "@/lib/time";
import { useMediaQuery } from "@/lib/use-media-query";
import { JobConfirmDialog, type JobConfirmRequest } from "@/components/JobConfirmDialog";
import { AssessmentChip, StatusPill } from "@/components/JobStatus";
import { PlanLimitNotice } from "@/components/PlanLimitNotice";
import { Toast, type ToastMessage } from "@/components/Toast";
import { Menu, MenuContent, MenuDotsTrigger, MenuItem } from "@/components/ui/menu";

/** Admin jobs table, screen 07: search + status pills, a summary line whose
 * counts filter the list, role with tag chips, status badge, applicant counts
 * that link into the applicants list, assessment chip, posted and closing
 * dates with sortable headers, and a per-row actions menu. Below `md` the
 * table gives way to one card per role, so a phone never scrolls sideways. */

/** Tailwind's `md` starts at 768px; under it the list is cards. */
const NARROW_QUERY = "(max-width: 767.98px)";

type JobFilter = "all" | JobStatus;

const FILTERS: { value: JobFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "published", label: "Open" },
  { value: "draft", label: "Draft" },
  { value: "closed", label: "Closed" },
];

/** How an empty list names the pill that emptied it. */
const STATUS_WORD: Record<JobStatus, string> = {
  published: "open",
  draft: "draft",
  closed: "closed",
};

const URL_PARAM = "status";
const QUERY_PARAM = "q";

/** A summary count narrows the list to the live roles it counted. */
type Focus = "no_quiz" | "closing";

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

/** A column header that sorts: the first click gives the useful direction
 * for that column, the next one flips it. `aria-sort` sits on the `th`. */
function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
}: {
  label: string;
  sortKey: JobSortKey;
  sort: JobSort | null;
  onSort: (key: JobSortKey) => void;
}) {
  const direction = sort?.key === sortKey ? sort.direction : null;
  const Arrow = direction === "ascending" ? ArrowUp : ArrowDown;
  return (
    <th className="h-10 px-3 font-medium" aria-sort={direction ?? undefined}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className="inline-flex items-center gap-1 rounded-sm font-medium hover:text-foreground"
      >
        {label}
        <Arrow
          aria-hidden
          className={`h-3 w-3 ${direction === null ? "opacity-0" : ""}`}
        />
      </button>
    </th>
  );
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

/** The list on a phone: title, then status, applicants and quiz on one
 * wrapping line, with the row menu in the corner. */
function JobCard({
  job,
  applicant,
  menu,
}: {
  job: JobOut;
  applicant: ApplicantCounts | undefined;
  menu: ReactNode;
}) {
  return (
    <li className="card flex items-start gap-3 py-3 pr-2 pl-4">
      <div className="min-w-0 flex-1 py-1">
        <Link
          href={`/admin/jobs/${job.id}`}
          className="text-sm font-semibold [overflow-wrap:anywhere] hover:text-accent-text"
        >
          {job.title}
        </Link>
        {job.department ? (
          <div className="mt-0.5 text-[12px] text-g500">{job.department}</div>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[12.5px] text-g600">
          <StatusPill status={job.status} />
          {applicant === undefined ? null : applicant.applications > 0 ? (
            <Link
              href={`/admin/applicants?job=${job.id}`}
              className="inline-flex min-h-6 items-center underline-offset-2 hover:text-accent-text hover:underline"
            >
              {applicant.applications} {applicant.applications === 1 ? "applicant" : "applicants"}
            </Link>
          ) : (
            <span>0 applicants</span>
          )}
          {applicant !== undefined && applicant.new > 0 ? (
            <Link
              href={`/admin/applicants?job=${job.id}&stage=new`}
              className="inline-flex min-h-6 items-center underline-offset-2 hover:text-accent-text hover:underline"
            >
              {applicant.new} in New
            </Link>
          ) : null}
          <AssessmentChip job={job} />
        </div>
      </div>
      {menu}
    </li>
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
  const [query, setQuery] = useState(() => searchParams.get(QUERY_PARAM) ?? "");
  const [focus, setFocus] = useState<Focus | null>(null);
  const [sort, setSort] = useState<JobSort | null>(null);
  const narrow = useMediaQuery(NARROW_QUERY);
  /** what the address bar holds: a status only once the URL or a click chose one */
  const urlState = useRef({
    status: filterFromParam(searchParams.get(URL_PARAM)),
    q: searchParams.get(QUERY_PARAM) ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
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
        setLoadFailed(false);
        // latch the data-driven default once; later reloads (publish, close)
        // never move the user's view (spec 5.1, JP4)
        setChosen((current) => current ?? defaultFilter(list));
      })
      // the API's own message never reaches the page
      .catch(() => setLoadFailed(true));
    loadCounts();
  }, [loadCounts]);

  useEffect(reload, [reload]);

  /** Keeps `?status=` and `?q=` in the URL so a reload or a shared link
   * shows the same list. */
  function writeUrl(change: { status?: JobFilter; q?: string }) {
    const next = { ...urlState.current, ...change };
    urlState.current = next;
    const params = new URLSearchParams();
    if (next.status !== null) params.set(URL_PARAM, paramFromFilter(next.status));
    if (next.q !== "") params.set(QUERY_PARAM, next.q);
    const search = params.toString();
    router.replace(search === "" ? "/admin/jobs" : `/admin/jobs?${search}`, { scroll: false });
  }

  function chooseFilter(value: JobFilter, nextFocus: Focus | null) {
    setChosen(value);
    setFocus(nextFocus);
    writeUrl({ status: value });
  }

  function changeQuery(value: string) {
    setQuery(value);
    writeUrl({ q: value });
  }

  function toggleSort(key: JobSortKey) {
    setSort((current) =>
      current?.key === key
        ? { key, direction: current.direction === "ascending" ? "descending" : "ascending" }
        : { key, direction: FIRST_DIRECTION[key] },
    );
  }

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

  // plain counts over every live role, whatever the pills and search show
  const summary =
    jobs === null
      ? null
      : {
          no_quiz: jobs.filter(isLiveWithoutQuiz).length,
          closing: jobs.filter((job) => closesThisWeek(job)).length,
        };
  // a count that dropped to zero (the role got a quiz, or closed) lets go of its filter
  const activeFocus = focus !== null && summary !== null && summary[focus] > 0 ? focus : null;
  const summaryParts: { focus: Focus; text: string }[] = [];
  if (summary !== null && summary.no_quiz > 0) {
    summaryParts.push({
      focus: "no_quiz",
      text:
        summary.no_quiz === 1
          ? "1 live role has no quiz"
          : `${summary.no_quiz} live roles have no quiz`,
    });
  }
  if (summary !== null && summary.closing > 0) {
    summaryParts.push({
      focus: "closing",
      text: summary.closing === 1 ? "1 closes this week" : `${summary.closing} close this week`,
    });
  }

  const needle = query.trim().toLowerCase();
  const matchesQuery = (job: JobOut) =>
    needle === "" ||
    job.title.toLowerCase().includes(needle) ||
    (job.department ?? "").toLowerCase().includes(needle) ||
    job.tags.some((tag) => tag.toLowerCase().includes(needle));

  const visible =
    jobs === null
      ? null
      : sortJobs(
          jobs.filter((job) => {
            if (filter !== "all" && job.status !== filter) return false;
            if (activeFocus === "no_quiz" && !isLiveWithoutQuiz(job)) return false;
            if (activeFocus === "closing" && !closesThisWeek(job)) return false;
            return matchesQuery(job);
          }),
          sort,
          applicants,
        );

  // an empty list names what emptied it and offers the way out: the search
  // first, then the pill (or the summary count) that narrowed the list
  const narrowed = filter !== "all" || activeFocus !== null;
  const narrowedJobs = filter === "all" ? "jobs" : `${STATUS_WORD[filter]} jobs`;
  const noMatch =
    needle !== ""
      ? {
          text: `No ${narrowedJobs} match "${query.trim()}".`,
          // the search has hits under another pill: keep it and widen
          widen: narrowed && jobs !== null && jobs.some(matchesQuery),
          clearSearch: true,
        }
      : { text: `No ${narrowedJobs}.`, widen: narrowed, clearSearch: false };

  const rowMenu = (job: JobOut) => (
    <RowMenu
      job={job}
      onAction={(kind) => void (kind === "duplicate" ? duplicate(job) : publish(job))}
      onConfirm={(kind) =>
        setConfirming({
          kind,
          id: job.id,
          title: job.title,
          applicants: applicants?.[job.id]?.applications ?? null,
        })
      }
    />
  );

  // the rows wait for the applicant counts too (counts arriving after the rows
  // rewrap every phone card), and the summary line waits with them so it never
  // pushes the skeleton down
  const listPending = visible === null || (applicants === null && !countsFailed);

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
            onChange={(event) => changeQuery(event.target.value)}
            className="h-[34px] w-full rounded-md border border-edge bg-surface pr-3 pl-[34px] text-[13.5px] focus:border-g400"
          />
        </div>
        <div className="flex gap-1.5">
          {FILTERS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={filter === option.value}
              onClick={() => chooseFilter(option.value, null)}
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

      {!listPending && summaryParts.length > 0 ? (
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12.5px] text-g600">
          {summaryParts.map((part, index) => (
            <span key={part.focus} className="inline-flex items-center gap-1.5">
              {index > 0 ? <span aria-hidden>·</span> : null}
              <button
                type="button"
                aria-pressed={activeFocus === part.focus}
                onClick={() =>
                  activeFocus === part.focus
                    ? setFocus(null)
                    : chooseFilter("published", part.focus)
                }
                className={`rounded-sm underline-offset-2 hover:underline ${
                  activeFocus === part.focus ? "font-medium text-foreground underline" : ""
                }`}
              >
                {part.text}
              </button>
            </span>
          ))}
          {activeFocus !== null ? (
            <button
              type="button"
              onClick={() => setFocus(null)}
              className="ml-1.5 font-medium text-accent-text underline-offset-2 hover:underline"
            >
              Show all
            </button>
          ) : null}
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      {loadFailed ? (
        <p role="alert" className="text-sm text-danger">
          Couldn&apos;t load jobs.{" "}
          <button
            type="button"
            onClick={reload}
            className="font-medium underline underline-offset-2"
          >
            Retry
          </button>
        </p>
      ) : null}
      {planLimit ? <PlanLimitNotice limit={planLimit} /> : null}
      {countsFailed && !loadFailed ? (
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

      {listPending ? (
        // a failed first load shows its error above, not a skeleton that never ends
        loadFailed ? null : (
          <div key="skeleton" aria-busy="true" className="space-y-2">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="h-14 animate-pulse rounded-lg bg-muted-fill" />
            ))}
          </div>
        )
      ) : jobs !== null && jobs.length === 0 ? (
        <div className="card px-5 py-8 text-center">
          <h2 className="text-sm font-semibold">No jobs yet</h2>
          <p className="mx-auto mt-1 max-w-[420px] text-sm text-g600">
            A job is a role on your careers page. Give it a quiz and every applicant is screened
            on the skills you pick.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <Link
              href="/admin/jobs/new"
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-inverse pr-3 pl-2 text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94]"
            >
              <Plus aria-hidden className="h-[15px] w-[15px]" />
              Create job
            </Link>
            <Link
              href="/admin/questions"
              className="text-[13.5px] font-medium text-accent-text underline-offset-2 hover:underline"
            >
              Browse the question library
            </Link>
          </div>
        </div>
      ) : visible.length === 0 ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-g500">
          <span>{noMatch.text}</span>
          {noMatch.widen ? (
            <button
              type="button"
              onClick={() => chooseFilter("all", null)}
              className="font-medium text-accent-text underline-offset-2 hover:underline"
            >
              {noMatch.clearSearch ? "Search all jobs" : "Show all jobs"}
            </button>
          ) : null}
          {noMatch.clearSearch ? (
            <button
              type="button"
              onClick={() => changeQuery("")}
              className="font-medium text-accent-text underline-offset-2 hover:underline"
            >
              Clear search
            </button>
          ) : null}
        </p>
      ) : narrow ? (
        <ul key="cards" aria-label="Jobs" className="space-y-2">
          {visible.map((job) => (
            <JobCard key={job.id} job={job} applicant={applicants?.[job.id]} menu={rowMenu(job)} />
          ))}
        </ul>
      ) : (
        // keyed apart from the skeleton: a reused node reads as one element
        // jumping down when the summary line lands above it
        <div key="table" className="card overflow-visible">
          <table className="w-full text-[13.5px]">
            <thead>
              <tr className="border-b border-divider text-left text-[12.5px] font-medium text-g500">
                <th className="h-10 px-4 font-medium">Role</th>
                <th className="h-10 px-3 font-medium">Status</th>
                <SortHeader label="Applicants" sortKey="applicants" sort={sort} onSort={toggleSort} />
                <th className="h-10 px-3 font-medium" title={VIEWS_TOOLTIP}>
                  Views · 30d
                </th>
                <th className="h-10 px-3 font-medium">Assessment</th>
                <SortHeader label="Posted" sortKey="posted" sort={sort} onSort={toggleSort} />
                <SortHeader label="Closes" sortKey="closes" sort={sort} onSort={toggleSort} />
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
                    className="border-b border-divider last:border-b-0"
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
                      {applicant !== undefined && applicant.applications > 0 ? (
                        <Link
                          href={`/admin/applicants?job=${job.id}`}
                          aria-label={`${applicant.applications} ${
                            applicant.applications === 1 ? "applicant" : "applicants"
                          } for ${job.title}`}
                          className="font-mono text-[13px] underline-offset-2 hover:text-accent-text hover:underline"
                        >
                          {applicant.applications}
                        </Link>
                      ) : (
                        <span className="font-mono text-[13px]">
                          {applicant === undefined ? noCount : applicant.applications}
                        </span>
                      )}
                      {applicant !== undefined && applicant.new > 0 ? (
                        <Link
                          href={`/admin/applicants?job=${job.id}&stage=new`}
                          aria-label={`${applicant.new} in New for ${job.title}`}
                          className="ml-1.5 font-mono text-[11px] text-g600 underline-offset-2 hover:text-accent-text hover:underline"
                        >
                          {applicant.new} in New
                        </Link>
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
                    <td
                      className="px-3 py-3 align-middle font-mono text-xs whitespace-nowrap text-g500"
                      title={
                        job.status === "published" && job.closes_at
                          ? `Closes ${formatDay(job.closes_at)}`
                          : undefined
                      }
                    >
                      {job.status === "published" && job.closes_at
                        ? closesLabel(job.closes_at)
                        : "-"}
                    </td>
                    <td className="px-3 py-3 text-right align-middle">
                      {rowMenu(job)}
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
