import { ChevronDown } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";

import type { JobStatus, ReportsPeriod } from "@/lib/api";

export const PERIODS: { value: ReportsPeriod; label: string }[] = [
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "12m", label: "12 months" },
  { value: "all", label: "All time" },
];

export interface JobOption {
  job_id: string;
  title: string;
  status: JobStatus;
}

/** Period segmented control and the job select. Drafts are listed last.
 *
 * The period control is a radio group with a roving tabindex (APG pattern):
 * one Tab stop on the checked period, Left/Right and Up/Down move the
 * selection and the focus together, Home and End jump to the ends. Targets
 * are 40px tall on phones. */
export function ReportFilters({
  period,
  job,
  jobs,
  onChange,
}: {
  period: ReportsPeriod;
  job: string | null;
  jobs: JobOption[];
  onChange: (change: { period?: ReportsPeriod; job?: string | null }) => void;
}) {
  const ordered = [...jobs.filter((j) => j.status !== "draft"), ...jobs.filter((j) => j.status === "draft")];
  const buttons = useRef<Partial<Record<ReportsPeriod, HTMLButtonElement | null>>>({});

  function onPeriodKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const from = PERIODS.findIndex((p) => buttons.current[p.value] === event.currentTarget);
    const index = from === -1 ? PERIODS.findIndex((p) => p.value === period) : from;
    let next: number;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        next = (index + 1) % PERIODS.length;
        break;
      case "ArrowLeft":
      case "ArrowUp":
        next = (index + PERIODS.length - 1) % PERIODS.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = PERIODS.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const value = PERIODS[next].value;
    if (value !== period) onChange({ period: value });
    buttons.current[value]?.focus();
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div
        role="radiogroup"
        aria-label="Period"
        className="inline-grid grid-cols-4 gap-0.5 rounded-[10px] bg-muted-fill p-0.5"
      >
        {PERIODS.map((p) => {
          const active = p.value === period;
          return (
            <button
              key={p.value}
              ref={(el) => {
                buttons.current[p.value] = el;
              }}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              onClick={() => onChange({ period: p.value })}
              onKeyDown={onPeriodKeyDown}
              className={`h-10 rounded-lg px-3 text-[12.5px] whitespace-nowrap sm:h-7 ${
                active ? "bg-surface font-medium text-strong shadow-(--card-ring)" : "text-g600"
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>
      <div className="relative w-[180px]">
        <select
          aria-label="Job"
          value={job ?? ""}
          onChange={(e) => onChange({ job: e.target.value || null })}
          className="h-10 w-full appearance-none rounded-lg border border-edge bg-surface pr-7 pl-2.5 text-[12.5px] text-g700 sm:h-8"
        >
          <option value="">All jobs</option>
          {ordered.map((j) => (
            <option key={j.job_id} value={j.job_id}>
              {j.status === "draft" ? `${j.title} (draft)` : j.status === "closed" ? `${j.title} (closed)` : j.title}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2 text-g500" />
      </div>
    </div>
  );
}
