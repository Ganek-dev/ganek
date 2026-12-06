"use client";

import { useEffect, useId, useState } from "react";

import { Check, ChevronDown, Search, SlidersHorizontal, X } from "lucide-react";

import {
  clearNarrowing,
  countActive,
  DEFAULT_FILTERS,
  type ApplicantFilters,
} from "@/lib/applicant-filters";

/** One filter bar under the stage pills (card "Applicant list"): search,
 * then pick lists for score, quiz state, source, flags and date, then
 * "Clear filters" once anything narrows the set. Presets over free
 * ranges: one click each, and the URL stays generic (`score=60`) so any
 * value works when typed. Native selects on purpose: the admin's other
 * filters (job, access log) already are, they reopen on click and read
 * well to assistive tech without extra wiring. Below `lg` the six pick
 * lists sit behind a "Filters (n)" button so a phone shows the search, the
 * waiting chips and the list instead of three rows of selects. */

const SEARCH_DEBOUNCE_MS = 250;

const SCORE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "Any score" },
  { value: "80", label: "80% and above" },
  { value: "60", label: "60% and above" },
  { value: "40", label: "40% and above" },
];

const QUIZ_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "Any quiz state" },
  { value: "completed", label: "Completed" },
  { value: "pending", label: "Not started" },
  { value: "in_progress", label: "In progress" },
  { value: "expired", label: "Expired" },
  { value: "none", label: "No quiz" },
];

const FLAG_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "Any flags" },
  { value: "true", label: "Flagged" },
  { value: "false", label: "No flags" },
];

const SCREENING_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "Any screening" },
  { value: "match", label: "All preferred" },
  { value: "mismatch", label: "Any mismatch" },
  { value: "unanswered", label: "Unanswered" },
];

const DAYS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "Any time" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
];

const selectCls =
  "h-8 appearance-none rounded-md border border-edge bg-surface pr-7 pl-2.5 text-[12.5px] text-g700 outline-none focus:border-g400 disabled:opacity-50";

function FilterSelect({
  label,
  value,
  options,
  onChange,
  disabled,
  active,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
  disabled?: boolean;
  active: boolean;
}) {
  return (
    <div className="relative">
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={`${selectCls} ${active ? "border-accent/60 font-medium" : ""}`}
      >
        {options.map((option) => (
          <option key={option.value || "any"} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2 text-g500"
      />
    </div>
  );
}

const WAITING_CHIPS: Array<{ value: "team" | "candidate"; label: string }> = [
  { value: "team", label: "Waiting on you" },
  { value: "candidate", label: "Waiting on candidate" },
];

function sourceLabel(source: string): string {
  return source === "direct" ? "Direct" : source;
}

export function ApplicantFilterBar({
  filters,
  sources,
  onChange,
  disabled = false,
}: {
  filters: ApplicantFilters;
  sources: string[];
  onChange: (change: Partial<ApplicantFilters>) => void;
  disabled?: boolean;
}) {
  // Typing leads, the URL follows after the debounce; a change that arrives
  // from the URL itself (clear, back button) wins. `committed` is the last
  // value both sides agreed on, so an echo of our own change never clobbers
  // keystrokes typed in the meantime.
  const [committed, setCommitted] = useState(filters.q);
  const [draft, setDraft] = useState(filters.q);
  if (filters.q !== committed) {
    setCommitted(filters.q);
    setDraft(filters.q);
  }

  useEffect(() => {
    if (draft === committed) return;
    const id = setTimeout(() => {
      setCommitted(draft);
      onChange({ q: draft });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [draft, committed, onChange]);

  const active = countActive(filters);
  // below lg only: the pick lists are collapsed behind the Filters button
  const [picksOpen, setPicksOpen] = useState(false);
  const picksId = useId();
  const picksActive = [
    filters.score,
    filters.quiz,
    filters.source,
    filters.flagged,
    filters.screening,
    filters.days,
  ].filter((value) => value !== null).length;
  const sourceOptions = [
    { value: "", label: "Any source" },
    ...sources.map((source) => ({ value: source, label: sourceLabel(source) })),
  ];
  // a source from a shared link that this company has not seen stays selectable
  if (filters.source !== null && !sources.includes(filters.source)) {
    sourceOptions.push({ value: filters.source, label: sourceLabel(filters.source) });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative w-full lg:w-auto">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-g500"
        />
        <input
          type="search"
          aria-label="Search applicants"
          placeholder="Search name or email…"
          value={draft}
          disabled={disabled}
          onChange={(event) => setDraft(event.target.value)}
          className="h-8 w-full rounded-md border border-edge bg-surface pr-2.5 pl-8 text-[13px] outline-none placeholder:text-g500 focus:border-g400 disabled:opacity-50 lg:w-56"
        />
      </div>
      <button
        type="button"
        aria-expanded={picksOpen}
        aria-controls={picksId}
        onClick={() => setPicksOpen((open) => !open)}
        className={`inline-flex h-8 items-center gap-1.5 rounded-md border bg-surface px-2.5 text-[12.5px] text-g700 hover:bg-hover-fill lg:hidden ${
          picksActive > 0 ? "border-accent/60 font-medium" : "border-edge"
        }`}
      >
        <SlidersHorizontal aria-hidden className="h-3.5 w-3.5" />
        {picksActive > 0 ? `Filters (${picksActive})` : "Filters"}
      </button>
      <div
        id={picksId}
        className={`flex-wrap items-center gap-2 lg:contents ${
          picksOpen ? "flex w-full max-lg:order-last" : "hidden"
        }`}
      >
      <FilterSelect
        label="Score"
        value={filters.score === null ? "" : String(filters.score)}
        options={
          filters.score !== null && !SCORE_OPTIONS.some((o) => o.value === String(filters.score))
            ? [...SCORE_OPTIONS, { value: String(filters.score), label: `${filters.score}% and above` }]
            : SCORE_OPTIONS
        }
        active={filters.score !== null}
        disabled={disabled}
        onChange={(value) => onChange({ score: value === "" ? null : Number(value) })}
      />
      <FilterSelect
        label="Quiz"
        value={filters.quiz ?? ""}
        options={QUIZ_OPTIONS}
        active={filters.quiz !== null}
        disabled={disabled}
        onChange={(value) =>
          onChange({ quiz: value === "" ? null : (value as ApplicantFilters["quiz"]) })
        }
      />
      <FilterSelect
        label="Source"
        value={filters.source ?? ""}
        options={sourceOptions}
        active={filters.source !== null}
        disabled={disabled}
        onChange={(value) => onChange({ source: value === "" ? null : value })}
      />
      <FilterSelect
        label="Flags"
        value={filters.flagged === null ? "" : String(filters.flagged)}
        options={FLAG_OPTIONS}
        active={filters.flagged !== null}
        disabled={disabled}
        onChange={(value) => onChange({ flagged: value === "" ? null : value === "true" })}
      />
      <FilterSelect
        label="Screening"
        value={filters.screening ?? ""}
        options={SCREENING_OPTIONS}
        active={filters.screening !== null}
        disabled={disabled}
        onChange={(value) =>
          onChange({ screening: value === "" ? null : (value as ApplicantFilters["screening"]) })
        }
      />
      <FilterSelect
        label="Applied"
        value={filters.days === null ? "" : String(filters.days)}
        options={
          filters.days !== null && !DAYS_OPTIONS.some((o) => o.value === String(filters.days))
            ? [...DAYS_OPTIONS, { value: String(filters.days), label: `Last ${filters.days} days` }]
            : DAYS_OPTIONS
        }
        active={filters.days !== null}
        disabled={disabled}
        onChange={(value) => onChange({ days: value === "" ? null : Number(value) })}
      />
      </div>
      <span className="inline-flex flex-wrap gap-2">
        {WAITING_CHIPS.map((chip) => {
          const on = filters.waiting === chip.value;
          return (
            <button
              key={chip.value}
              type="button"
              aria-pressed={on}
              disabled={disabled}
              onClick={() => onChange({ waiting: on ? null : chip.value })}
              className={`inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-[12.5px] whitespace-nowrap disabled:opacity-50 ${
                on
                  ? "border-accent bg-accent/8 font-medium text-accent-text"
                  : "border-edge bg-surface text-g700 hover:bg-hover-fill"
              }`}
            >
              {on ? <Check aria-hidden className="h-3 w-3 shrink-0" /> : null}
              {chip.label}
            </button>
          );
        })}
      </span>
      {active > 0 ? (
        <button
          type="button"
          onClick={() => {
            const cleared = clearNarrowing(filters);
            onChange({
              q: cleared.q,
              score: cleared.score,
              quiz: cleared.quiz,
              source: cleared.source,
              flagged: cleared.flagged,
              days: cleared.days,
              screening: cleared.screening,
              waiting: cleared.waiting,
            });
          }}
          className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12.5px] font-medium text-g600 hover:bg-hover-fill"
        >
          <X aria-hidden className="h-3.5 w-3.5" />
          Clear filters
        </button>
      ) : null}
    </div>
  );
}

export { DEFAULT_FILTERS };
