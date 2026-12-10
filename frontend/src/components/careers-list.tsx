"use client";

import { useEffect, useMemo, useState } from "react";

import Link from "next/link";
import { ArrowRight, ArrowUpRight, ChevronDown } from "lucide-react";

import { jobCardTags, jobMetaRows, websiteLabel } from "@/components/careers";
import {
  EMPTY_CAREERS_FILTERS,
  type CareersFilters,
  type FilterOption,
  applyCareersFilters,
  careersFilterOptions,
  careersFiltersQuery,
  careersFiltersSearch,
  careersRelaxations,
  groupByDepartment,
  hasActiveFilters,
  parseCareersFiltersSearch,
  sameCareersFilters,
} from "@/lib/careers-filters";
import type { PublicCompany, PublicJobSummary } from "@/lib/public-api";

/** "Remote (3)": every option says how many jobs it leads to. */
function countedLabel(option: FilterOption): string {
  return `${option.label} (${option.count})`;
}

/** Screen 01: filter row + bordered job cards with brand arrow, grouped by
 * department once the jobs span two or more.
 *
 * The filters are a plain GET form and the tag pills plain links, so the
 * SSR page filters without JS (the page parses the same query params and
 * passes them in as `initialFilters`). With JS the controls filter in place
 * and keep the URL in sync through the History API - no server round trip.
 * Job links stay plain <a> for crawlers.
 *
 * On phones the search stays visible and the dropdowns sit in a collapsed
 * <details> ("Filters (2 active)"), so the first job stays above the fold;
 * it opens without JS. From sm up globals.css lays the same <details> out
 * open with no summary, the dropdowns sharing one row. The no-JS submit
 * button lives in a <noscript>, so it never renders (and never shifts the
 * page) when scripts run.
 *
 * Back and Forward walk the filter steps: a select, a pill, a relaxation or
 * Clear pushes a history entry, and popstate reads the URL back into state.
 * A burst of typing in the search box is one entry (pushed on its first
 * keystroke, replaced while it goes on, closed by Enter or blur), so Back
 * leaves a search in one step instead of one per letter.
 */

const PILL_BASE =
  "inline-flex h-8 cursor-pointer items-center rounded-full px-3 text-[13px] pointer-coarse:h-11 pointer-coarse:px-4 sm:h-7";
const PILL_ACTIVE = `${PILL_BASE} bg-inverse font-medium text-inverse-foreground`;
const PILL_IDLE = `${PILL_BASE} border border-edge text-g700 hover:border-brand hover:text-brand-text`;
const CONTROL =
  "h-10 w-full rounded-md border-[1.5px] border-edge bg-transparent px-3 text-sm text-foreground placeholder:text-g500 pointer-coarse:h-11";

type SelectKey = "location" | "remote" | "type" | "dept";

const SELECTS: { key: SelectKey; label: string; all: string }[] = [
  { key: "dept", label: "Department", all: "All departments" },
  { key: "location", label: "Location", all: "All locations" },
  { key: "remote", label: "Work model", all: "Any work model" },
  { key: "type", label: "Employment type", all: "Any type" },
];

/** The current value stays selectable even when no open job carries it
 * (a shared link to a role that has since closed). */
function withCurrent(options: FilterOption[], current: string): FilterOption[] {
  if (!current || options.some((o) => o.value === current)) return options;
  return [...options, { value: current, label: current, count: 0 }];
}

/** 44px actions of the two empty states (no match, no open jobs). */
const EMPTY_ACTION =
  "inline-flex min-h-11 items-center gap-1.5 rounded-md px-4 text-sm font-medium";
const EMPTY_PRIMARY = `${EMPTY_ACTION} bg-inverse text-inverse-foreground hover:opacity-90`;
const EMPTY_SECONDARY = `${EMPTY_ACTION} border border-edge text-g700 hover:border-brand hover:text-brand-text`;

/** Columns of the dropdown row from sm up: they always share one row,
 * except four in the narrow sm column, which make a balanced 2 x 2. */
const SELECT_COLS: Record<number, string> = {
  1: "sm:grid-cols-1",
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-3",
  4: "sm:grid-cols-2 md:grid-cols-4",
};

/** One fact of a card's meta rows: it never breaks inside ("15,000-25,000
 * PLN/yr" stays whole on a phone), the row wraps between facts instead. */
const META_ITEM = "inline-block max-w-full truncate align-bottom";
const CARD_TAG = "inline-flex h-[22px] max-w-full items-center rounded-full border px-2 text-xs";

function MetaRow({ items, className }: { items: React.ReactNode[]; className: string }) {
  return (
    <span className={`block font-mono text-xs ${className}`}>
      {items.map((item, index) => (
        <span key={index}>
          {index > 0 ? " · " : null}
          {item}
        </span>
      ))}
    </span>
  );
}

/** One role on the careers list. Exported for the Branding preview, which
 * renders the same card with sample jobs. */
export function JobCard({
  job,
  href,
  activeTag = "",
}: {
  job: PublicJobSummary;
  href: string;
  /** The skill being filtered by: shown first and highlighted. */
  activeTag?: string;
}) {
  const { facts, salary, posted } = jobMetaRows(job);
  const { shown, more } = jobCardTags(job, activeTag);
  const pay = [
    salary ? (
      <span key="salary" data-meta="salary" className={`${META_ITEM} text-foreground`}>
        {salary}
      </span>
    ) : null,
    posted ? (
      <span key="posted" data-meta="posted" className={META_ITEM}>
        {posted}
      </span>
    ) : null,
  ].filter(Boolean);
  return (
    <li>
      <Link
        href={href}
        className="flex items-center justify-between gap-3 rounded-lg border border-edge px-4 py-[15px] hover:border-brand hover:shadow-[0_0_0_1px_var(--brand-primary)] sm:gap-4 sm:px-5 sm:py-[18px]"
      >
        <span className="flex min-w-0 flex-col gap-1">
          <span className="font-heading text-base font-medium sm:text-lg">{job.title}</span>
          {facts.length > 0 ? (
            <MetaRow
              className="text-g500"
              items={facts.map((fact) => (
                <span key={fact} data-meta="fact" className={META_ITEM}>
                  {fact}
                </span>
              ))}
            />
          ) : null}
          {pay.length > 0 ? <MetaRow className="text-g500" items={pay} /> : null}
          {shown.length > 0 ? (
            <span data-card-tags className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className="sr-only">Skills: </span>
              {shown.map((tag) => {
                const matched = tag === activeTag;
                return (
                  <span
                    key={tag}
                    data-tag={tag}
                    data-active={matched ? "true" : undefined}
                    className={`${CARD_TAG} ${
                      matched
                        ? "border-brand font-medium text-brand-text"
                        : "border-edge text-g600"
                    }`}
                  >
                    <span className="truncate">{tag}</span>
                    {matched ? <span className="sr-only"> (matches your filter)</span> : null}
                  </span>
                );
              })}
              {more > 0 ? (
                <span className="text-xs text-g500">
                  +{more}
                  <span className="sr-only"> more</span>
                </span>
              ) : null}
            </span>
          ) : null}
        </span>
        <ArrowRight aria-hidden className="h-[18px] w-[18px] shrink-0 text-brand-text" />
      </Link>
    </li>
  );
}

export function JobList({
  jobs,
  hrefPrefix,
  hrefSuffix = "",
  initialFilters = EMPTY_CAREERS_FILTERS,
  company,
}: {
  jobs: PublicJobSummary[];
  hrefPrefix: string;
  /** `?src=<bucket>` from the careers page so the job page keeps the source */
  hrefSuffix?: string;
  /** Filters parsed from the page's query params (SSR, works without JS). */
  initialFilters?: CareersFilters;
  /** Named in the no-open-jobs state, with its website as the way forward. */
  company?: Pick<PublicCompany, "name" | "website">;
}) {
  const [filters, setFilters] = useState<CareersFilters>(initialFilters);
  // true between the first keystroke of a search and its Enter or blur
  const [typing, setTyping] = useState(false);

  // Back / Forward: the URL is the state, so read the filters back from it
  useEffect(() => {
    const restore = () => {
      setTyping(false);
      const next = parseCareersFiltersSearch(window.location.search);
      setFilters((current) => (sameCareersFilters(current, next) ? current : next));
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  // options follow the selection: each one is counted on the jobs matching
  // the other active filters, so no offered option leads to an empty list
  const options = useMemo(() => careersFilterOptions(jobs, filters), [jobs, filters]);
  // which controls exist is decided on all open jobs, so none of them comes
  // or goes while filtering (a search with no match keeps its dropdowns)
  const controls = useMemo(() => careersFilterOptions(jobs), [jobs]);
  const src = useMemo(() => new URLSearchParams(hrefSuffix).get("src") ?? "", [hrefSuffix]);
  const extra = useMemo((): Record<string, string> => (src ? { src } : {}), [src]);

  if (jobs.length === 0) {
    return (
      <div className="py-8">
        <h2 className="font-heading text-lg font-medium">
          {company
            ? `${company.name} has no open positions right now.`
            : "No open positions right now."}
        </h2>
        <p className="mt-1.5 text-sm text-g600">New roles are listed on this page as they open.</p>
        {company?.website ? (
          <a href={company.website} rel="noopener noreferrer" className={`mt-4 ${EMPTY_PRIMARY}`}>
            Visit {websiteLabel(company.website)}
            <ArrowUpRight aria-hidden className="h-4 w-4" />
          </a>
        ) : null}
      </div>
    );
  }

  // only the filter params are rewritten: whatever else the visitor's URL
  // carries (utm_*, a hash) stays. An unchanged URL adds no history entry.
  const writeUrl = (next: CareersFilters, how: "push" | "replace") => {
    const { pathname, search, hash } = window.location;
    const query = careersFiltersSearch(search, next, extra);
    const url = `${pathname}${query ? `?${query}` : ""}${hash}`;
    if (url === `${pathname}${search}${hash}`) return;
    if (how === "push") window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  };
  /** A discrete change (select, pill, relaxation, clear): its own entry. */
  const update = (next: CareersFilters) => {
    setTyping(false);
    setFilters(next);
    writeUrl(next, "push");
  };
  /** A keystroke in the search box: the whole burst shares one entry. */
  const type = (next: CareersFilters) => {
    setFilters(next);
    writeUrl(next, typing ? "replace" : "push");
    setTyping(true);
  };
  /** Enter or blur ends the burst: the next keystroke starts a new entry. */
  const commit = () => setTyping(false);
  const hrefFor = (next: CareersFilters) => {
    const query = careersFiltersQuery(next, extra);
    return query ? `?${query}` : "?";
  };

  const visible = applyCareersFilters(jobs, filters);
  const groups = groupByDepartment(visible);
  const active = hasActiveFilters(filters);
  const noMatch = visible.length === 0;
  const relaxations = noMatch ? careersRelaxations(jobs, filters) : [];
  // a link that also works without JS: same state, applied in place with it
  const filterLink = (next: CareersFilters) => ({
    href: hrefFor(next),
    onClick: (event: React.MouseEvent) => {
      event.preventDefault();
      update(next);
    },
  });
  const selects = SELECTS.filter(({ key }) => controls[key].length > 0 || filters[key]);
  const showSearch = controls.search || filters.q !== "";
  const showForm = showSearch || selects.length > 0;
  const activeSelects = selects.filter(({ key }) => filters[key]).length;
  // one or two dropdowns fit beside the search box; more get their own row
  const oneRow = showSearch && selects.length <= 2;
  const tagOptions = withCurrent(options.tag, filters.tag);
  const jobHref = (job: PublicJobSummary) => `${hrefPrefix}/${job.slug}${hrefSuffix}`;

  return (
    <div>
      {showForm ? (
        <form
          method="get"
          role="search"
          aria-label="Filter jobs"
          className={`mb-3 flex flex-col gap-2 sm:mb-4 ${oneRow ? "sm:flex-row" : ""}`}
          onSubmit={(event) => {
            event.preventDefault();
            commit();
          }}
        >
          {src ? <input type="hidden" name="src" value={src} /> : null}
          {filters.tag ? <input type="hidden" name="tag" value={filters.tag} /> : null}
          {showSearch ? (
            <label className={oneRow ? "sm:min-w-0 sm:flex-1" : undefined}>
              <span className="sr-only">Search jobs</span>
              <input
                type="search"
                name="q"
                value={filters.q}
                maxLength={100}
                placeholder="Search jobs"
                onChange={(event) => type({ ...filters, q: event.target.value })}
                onBlur={commit}
                className={CONTROL}
              />
            </label>
          ) : null}
          {selects.length > 0 ? (
            <details
              className={`careers-filters group ${oneRow ? `sm:min-w-0 ${selects.length === 2 ? "sm:flex-[2]" : "sm:flex-1"}` : ""}`}
            >
              <summary
                className={`${CONTROL} flex cursor-pointer list-none items-center justify-between text-g700 [&::-webkit-details-marker]:hidden`}
              >
                <span>
                  Filters{activeSelects > 0 ? ` (${activeSelects} active)` : ""}
                </span>
                <ChevronDown
                  aria-hidden
                  className="h-4 w-4 shrink-0 text-g500 group-open:rotate-180"
                />
              </summary>
              <div
                className={`careers-filters-row mt-2 grid gap-2 ${SELECT_COLS[selects.length]}`}
              >
                {selects.map(({ key, label, all }) => (
                  <label key={key} className="min-w-0">
                    <span className="sr-only">{label}</span>
                    <select
                      name={key}
                      value={filters[key]}
                      onChange={(event) => update({ ...filters, [key]: event.target.value })}
                      className={CONTROL}
                    >
                      <option value="">{all}</option>
                      {withCurrent(options[key], filters[key]).map((o) => (
                        <option key={o.value} value={o.value}>
                          {countedLabel(o)}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </details>
          ) : null}
          {/* only needed without JS (the controls apply live with it): a
              noscript never renders when scripts run, so nothing shifts.
              Never style the noscript itself: with scripts on its children
              are raw text, and a display class (e.g. contents) would beat
              the browser's display: none and print the markup. */}
          <noscript>
            <button
              type="submit"
              className="h-10 w-full rounded-md bg-inverse px-4 text-sm font-medium text-inverse-foreground pointer-coarse:h-11"
            >
              Filter
            </button>
          </noscript>
        </form>
      ) : null}
      {controls.tag.length > 0 || tagOptions.length > 0 ? (
        <nav
          className="flex flex-wrap items-center gap-1.5 sm:gap-2"
          aria-label="Filter by skill"
        >
          <span className="mr-0.5 font-mono text-[11px] tracking-wide text-g500 uppercase">
            Skills
          </span>
          {[{ value: "", label: "Any skill", count: visible.length }, ...tagOptions].map((o) => {
            const next = { ...filters, tag: o.value };
            const current = filters.tag === o.value;
            return (
              <a
                key={o.value || "any"}
                href={hrefFor(next)}
                aria-current={current ? "true" : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  update(next);
                }}
                className={current ? PILL_ACTIVE : PILL_IDLE}
              >
                {o.value ? countedLabel(o) : o.label}
              </a>
            );
          })}
        </nav>
      ) : null}
      <p className="mt-3 flex items-center gap-3 text-sm text-g500 empty:hidden" aria-live="polite">
        {active ? (
          <>
            <span>
              {visible.length} of {jobs.length} {jobs.length === 1 ? "position" : "positions"}
            </span>
            {/* with no match the empty state below carries the clear button */}
            {noMatch ? null : (
              <a
                {...filterLink(EMPTY_CAREERS_FILTERS)}
                className="text-brand-text underline-offset-2 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
              >
                Clear filters
              </a>
            )}
          </>
        ) : null}
      </p>
      {noMatch ? (
        <>
          <div className="mt-3 rounded-lg border border-edge px-4 py-5 sm:px-5">
            <h2 className="font-heading text-base font-medium">
              No positions match these filters.
            </h2>
            {relaxations.length > 0 ? (
              <p className="mt-1.5 text-sm text-g600">Removing one filter brings results back:</p>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              {relaxations.map((relaxation) => (
                <a
                  key={relaxation.key}
                  {...filterLink(relaxation.filters)}
                  className={EMPTY_SECONDARY}
                >
                  Remove {relaxation.label} ({relaxation.count})
                </a>
              ))}
              <a {...filterLink(EMPTY_CAREERS_FILTERS)} className={EMPTY_PRIMARY}>
                Clear filters
              </a>
            </div>
          </div>
          <section aria-labelledby="all-open-positions" className="mt-6 sm:mt-8">
            <h2
              id="all-open-positions"
              className="mb-2.5 font-mono text-[11px] tracking-wide text-g500 uppercase sm:mb-3"
            >
              All open positions ({jobs.length})
            </h2>
            <ul className="flex flex-col gap-2.5 sm:gap-3">
              {jobs.map((job) => (
                <JobCard key={job.slug} job={job} href={jobHref(job)} activeTag={filters.tag} />
              ))}
            </ul>
          </section>
        </>
      ) : groups ? (
        <div className="mt-3.5 flex flex-col gap-6 sm:mt-5 sm:gap-8">
          {groups.map((group) => (
            <section
              key={group.department || "other"}
              aria-label={group.department || "Other roles"}
            >
              <h2 className="mb-2.5 font-mono text-[11px] tracking-wide text-g500 uppercase sm:mb-3">
                {group.department || "Other roles"} ({group.jobs.length})
              </h2>
              <ul className="flex flex-col gap-2.5 sm:gap-3">
                {group.jobs.map((job) => (
                  <JobCard key={job.slug} job={job} href={jobHref(job)} activeTag={filters.tag} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <ul className="mt-3.5 flex flex-col gap-2.5 sm:mt-5 sm:gap-3">
          {visible.map((job) => (
            <JobCard key={job.slug} job={job} href={jobHref(job)} activeTag={filters.tag} />
          ))}
        </ul>
      )}
    </div>
  );
}
