import { EMPLOYMENT_LABELS, REMOTE_LABELS } from "@/components/careers";
import type { PublicJobSummary } from "@/lib/public-api";

/** Careers page filters (card "Careers page: filters, search"). The state
 * lives in the query string so the SSR page filters without JS, a filtered
 * view is a shareable link, and the back button works: each discrete change
 * is its own history entry (card "Careers filters: Back button returns to
 * previous filters"). Defaults are omitted so the plain careers URL stays
 * clean. */

export interface CareersFilters {
  q: string;
  location: string;
  remote: string;
  type: string;
  dept: string;
  tag: string;
}

export const EMPTY_CAREERS_FILTERS: CareersFilters = {
  q: "",
  location: "",
  remote: "",
  type: "",
  dept: "",
  tag: "",
};

const FILTER_KEYS = ["q", "location", "remote", "type", "dept", "tag"] as const;
const MAX_PARAM_LENGTH = 100;
const MAX_TAG_FILTERS = 4;

type RawParams = Record<string, string | string[] | undefined>;

function firstValue(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return (raw ?? "").trim().slice(0, MAX_PARAM_LENGTH);
}

/** Read the filters from page `searchParams` (or any plain record). */
export function parseCareersFilters(params: RawParams): CareersFilters {
  const out = { ...EMPTY_CAREERS_FILTERS };
  for (const key of FILTER_KEYS) out[key] = firstValue(params[key]);
  if (out.remote && !(out.remote in REMOTE_LABELS)) out.remote = "";
  if (out.type && !(out.type in EMPLOYMENT_LABELS)) out.type = "";
  return out;
}

/** Query string for a filter state, without the leading "?". Extra params
 * (the `src` source bucket) are kept first so job links stay attributed. */
export function careersFiltersQuery(
  filters: CareersFilters,
  extra: Record<string, string> = {},
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(extra)) if (value) params.set(key, value);
  for (const key of FILTER_KEYS) if (filters[key]) params.set(key, filters[key]);
  return params.toString();
}

/** The page's query string (`location.search`, with or without the "?")
 * moved to a new filter state. Only the filter params are rewritten: every
 * other param (utm_*, an embed flag, anything a linking site added) keeps
 * its value and its place, so filtering never strips a visitor's URL. */
export function careersFiltersSearch(
  current: string,
  filters: CareersFilters,
  extra: Record<string, string> = {},
): string {
  const params = new URLSearchParams(current);
  for (const key of FILTER_KEYS) params.delete(key);
  for (const [key, value] of Object.entries(extra)) if (value) params.set(key, value);
  for (const key of FILTER_KEYS) if (filters[key]) params.set(key, filters[key]);
  return params.toString();
}

/** Read the filters back from `location.search` (Back and Forward). A
 * repeated param counts once, first value first, as on the server. */
export function parseCareersFiltersSearch(search: string): CareersFilters {
  const params = new URLSearchParams(search);
  const record: RawParams = {};
  for (const key of FILTER_KEYS) record[key] = params.get(key) ?? undefined;
  return parseCareersFilters(record);
}

export function sameCareersFilters(a: CareersFilters, b: CareersFilters): boolean {
  return FILTER_KEYS.every((key) => a[key] === b[key]);
}

export function hasActiveFilters(filters: CareersFilters): boolean {
  return FILTER_KEYS.some((key) => filters[key] !== "");
}

function fold(text: string): string {
  return text.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Search matches every word against title, department, location and tags,
 * accent- and case-insensitive ("krakow" finds "Kraków"). */
function matchesSearch(job: PublicJobSummary, q: string): boolean {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fold([job.title, job.department ?? "", job.location, ...job.tags].join(" "));
  return words.every((word) => haystack.includes(word));
}

export function applyCareersFilters(
  jobs: PublicJobSummary[],
  filters: CareersFilters,
): PublicJobSummary[] {
  return jobs.filter(
    (job) =>
      (!filters.location || job.location === filters.location) &&
      (!filters.remote || job.remote_policy === filters.remote) &&
      (!filters.type || job.employment_type === filters.type) &&
      (!filters.dept || (job.department ?? "") === filters.dept) &&
      (!filters.tag || job.tags.includes(filters.tag)) &&
      matchesSearch(job, filters.q),
  );
}

export interface FilterOption {
  value: string;
  label: string;
  /** Jobs the list shows once this option is picked, the other active
   * filters staying as they are. */
  count: number;
}

export interface CareersFilterOptions {
  location: FilterOption[];
  remote: FilterOption[];
  type: FilterOption[];
  dept: FilterOption[];
  tag: FilterOption[];
  /** Search pays off once the list no longer fits on one screen. */
  search: boolean;
}

const SEARCH_MIN_JOBS = 6;

type Dimension = "location" | "remote" | "type" | "dept";

const DIMENSION_VALUE: Record<Dimension, (job: PublicJobSummary) => string> = {
  location: (job) => job.location,
  remote: (job) => job.remote_policy,
  type: (job) => job.employment_type,
  dept: (job) => job.department ?? "",
};

const DIMENSION_LABEL: Record<Dimension, (value: string) => string> = {
  location: (value) => value,
  remote: (value) => REMOTE_LABELS[value] ?? value,
  type: (value) => EMPLOYMENT_LABELS[value] ?? value,
  dept: (value) => value,
};

function tally(values: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

/** The options of one dropdown. Which dimensions get a control is decided on
 * all open jobs (one value filters nothing: no dropdown for it), so controls
 * do not come and go while filtering. The options inside are counted on the
 * jobs matching the OTHER active filters, and an option nothing matches is
 * left out - unless it is the current pick, which must stay visible. */
function dimensionOptions(
  jobs: PublicJobSummary[],
  filters: CareersFilters,
  key: Dimension,
): FilterOption[] {
  const all = new Set(jobs.map(DIMENSION_VALUE[key]).filter(Boolean));
  if (all.size < 2) return [];
  const counts = tally(
    applyCareersFilters(jobs, { ...filters, [key]: "" }).map(DIMENSION_VALUE[key]),
  );
  return [...all]
    .map((value) => ({
      value,
      label: DIMENSION_LABEL[key](value),
      count: counts.get(value) ?? 0,
    }))
    .filter((option) => option.count > 0 || option.value === filters[key])
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** The filter controls a job list warrants. A dimension with a single value
 * (every job in Warsaw) gets no control, so a small page stays as quiet as
 * it was.
 *
 * Options follow the current selection (card "Careers filters: options
 * follow the current selection, with counts"): each dimension is counted on
 * the jobs that match every other active filter, search included, and
 * options with no match are dropped. So picking any offered option always
 * lists exactly `count` jobs, never zero. The page and the client call this
 * with the same filters, so the no-JS render agrees with the live one. */
export function careersFilterOptions(
  jobs: PublicJobSummary[],
  filters: CareersFilters = EMPTY_CAREERS_FILTERS,
): CareersFilterOptions {
  // the pill set is the most common tags of all open jobs, so it stays put
  const overall = tally(jobs.flatMap((job) => job.tags));
  const tagCounts = tally(
    applyCareersFilters(jobs, { ...filters, tag: "" }).flatMap((job) => job.tags),
  );
  const tag =
    jobs.length < 2
      ? []
      : [...overall.entries()]
          .filter(([, count]) => count < jobs.length) // a tag on every job filters nothing
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .slice(0, MAX_TAG_FILTERS)
          .map(([value]) => ({ value, label: value, count: tagCounts.get(value) ?? 0 }))
          .filter((option) => option.count > 0 || option.value === filters.tag);
  return {
    location: dimensionOptions(jobs, filters, "location"),
    remote: dimensionOptions(jobs, filters, "remote"),
    type: dimensionOptions(jobs, filters, "type"),
    dept: dimensionOptions(jobs, filters, "dept"),
    tag,
    search: jobs.length >= SEARCH_MIN_JOBS,
  };
}

export interface FilterRelaxation {
  key: (typeof FILTER_KEYS)[number];
  /** The active value being dropped, as the candidate sees it. */
  label: string;
  /** The filter state once this one filter is removed. */
  filters: CareersFilters;
  /** Jobs listed after removing it (always at least one). */
  count: number;
}

const RELAXATION_LABEL: Record<(typeof FILTER_KEYS)[number], (value: string) => string> = {
  q: (value) => `search "${value}"`,
  location: DIMENSION_LABEL.location,
  remote: DIMENSION_LABEL.remote,
  type: DIMENSION_LABEL.type,
  dept: DIMENSION_LABEL.dept,
  tag: (value) => value,
};

/** One-step ways out of an empty result: for each active filter, the state
 * without it - offered only when that alone brings jobs back. With a single
 * active filter the only step is clearing it, which "Clear filters" already
 * does, so nothing is offered. */
export function careersRelaxations(
  jobs: PublicJobSummary[],
  filters: CareersFilters,
): FilterRelaxation[] {
  const active = FILTER_KEYS.filter((key) => filters[key] !== "");
  if (active.length < 2) return [];
  const out: FilterRelaxation[] = [];
  for (const key of active) {
    const relaxed = { ...filters, [key]: "" };
    const count = applyCareersFilters(jobs, relaxed).length;
    if (count > 0) {
      out.push({
        key,
        label: RELAXATION_LABEL[key](filters[key]),
        filters: relaxed,
        count,
      });
    }
  }
  return out;
}

export interface DepartmentGroup {
  /** "" collects the jobs without a department, listed last. */
  department: string;
  jobs: PublicJobSummary[];
}

/** Group by department once the jobs span at least two departments; a
 * single group (or none) means a flat list. Order follows the first job of
 * each department, so the recruiter's job order still leads. */
export function groupByDepartment(jobs: PublicJobSummary[]): DepartmentGroup[] | null {
  const groups = new Map<string, PublicJobSummary[]>();
  for (const job of jobs) {
    const key = job.department || "";
    const list = groups.get(key);
    if (list) list.push(job);
    else groups.set(key, [job]);
  }
  const named = [...groups.keys()].filter(Boolean);
  if (named.length < 2) return null;
  const out = named.map((department) => ({
    department,
    jobs: groups.get(department)!,
  }));
  const rest = groups.get("");
  if (rest) out.push({ department: "", jobs: rest });
  return out;
}
