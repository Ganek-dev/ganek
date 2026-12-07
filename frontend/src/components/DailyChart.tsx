import type { ReactNode } from "react";

import type { JobStats } from "@/lib/api";
import { formatCount } from "@/lib/job-metrics";

/** Views and applications per day, last 30 days (spec job posts v2 5.2
 * item 3): bars, no animation, nothing that shifts while numbers load.
 * Counts only. The chart claims nothing about why a series is empty: the
 * page hands it the right empty state (`ViewsEmptyState`, `QuietWindowState`)
 * for the job's situation.
 *
 * Both series are drawn in `--accent-text` (#7e14ff on the light card,
 * the lifted accent on the dark one), 3:1 or more against the card in both
 * themes: applications as a solid bar, views as an outlined one, so the
 * two differ by shape and not by a tint that fades on dark. */

type Point = JobStats["daily"][number];

function plural(count: number, noun: string): string {
  return `${formatCount(count)} ${noun}${count === 1 ? "" : "s"}`;
}

/** "2026-10-03" -> "Oct 3"; the day is a UTC date, so format it as one */
function shortDay(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function axisDay(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "numeric",
    day: "numeric",
    timeZone: "UTC",
  });
}

const CHART_HEIGHT = 80;

const TITLE = "Views and applications, last 30 days";

const SERIES_COLOR = "var(--accent-text)";

const VIEWS_BAR = {
  border: `1.5px solid ${SERIES_COLOR}`,
  background: `color-mix(in oklab, ${SERIES_COLOR} 16%, var(--surface))`,
} as const;

function totals(daily: Point[]): { views: number; applications: number } {
  return {
    views: daily.reduce((sum, p) => sum + p.views, 0),
    applications: daily.reduce((sum, p) => sum + p.applications, 0),
  };
}

/** The chart's accessible name: the period in one sentence. The per-day
 * numbers follow in a visually hidden table (`DailyTable`). */
export function chartSummary(daily: Point[]): string {
  if (daily.length === 0) return TITLE;
  const { views, applications } = totals(daily);
  const first = shortDay(daily[0].day);
  const last = shortDay(daily[daily.length - 1].day);
  return `${TITLE}: ${plural(views, "view")} and ${plural(applications, "application")}, ${first} to ${last}.`;
}

function barHeight(value: number, max: number): number {
  if (value <= 0) return 0;
  return Math.max(2, (value / max) * CHART_HEIGHT);
}

/** The days that counted anything, as a table for screen readers: the bars
 * carry their numbers only in mouse-over titles. Days at zero are left out
 * (the caption says so) to keep it short. */
function DailyTable({ daily }: { daily: Point[] }) {
  const active = daily.filter((p) => p.views > 0 || p.applications > 0);
  if (active.length === 0) return null;
  return (
    <table className="sr-only">
      <caption>Views and applications per day. Days with neither are left out.</caption>
      <thead>
        <tr>
          <th scope="col">Day</th>
          <th scope="col">Views</th>
          <th scope="col">Applications</th>
        </tr>
      </thead>
      <tbody>
        {active.map((p) => (
          <tr key={p.day}>
            <th scope="row">{shortDay(p.day)}</th>
            <td>{formatCount(p.views)}</td>
            <td>{formatCount(p.applications)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function DailyChart({ daily, empty }: { daily: Point[]; empty?: ReactNode }) {
  const peak = Math.max(0, ...daily.map((p) => Math.max(p.views, p.applications)));
  const max = Math.max(1, peak);
  const sum = totals(daily);
  const last = daily.length - 1;
  return (
    <div className="card px-5 py-[18px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="card-title">{TITLE}</h2>
        {/* the legend carries the period totals: the chart has no y axis */}
        <ul className="flex items-center gap-3 font-mono text-[11px] text-g500">
          <li className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="inline-block h-2.5 w-2.5 rounded-[2px]"
              style={VIEWS_BAR}
            />
            {plural(sum.views, "view")}
          </li>
          <li className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="inline-block h-2.5 w-2.5 rounded-[2px]"
              style={{ background: SERIES_COLOR }}
            />
            {plural(sum.applications, "application")}
          </li>
        </ul>
      </div>
      <div className="relative mt-3">
        {/* one gridline at the tallest bar, labelled with its value: the
            only scale the chart needs. It sits in the 16px the bars leave
            free at the top, so the card keeps its height. */}
        {peak > 0 ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 flex h-4 items-end border-b border-dashed border-edge font-mono text-[11px] leading-[14px] text-g500"
          >
            max {formatCount(peak)} a day
          </div>
        ) : null}
        <div className="flex h-28 items-end gap-[3px]" role="img" aria-label={chartSummary(daily)}>
          {daily.map((point, i) => (
            <div
              key={point.day}
              title={`${shortDay(point.day)}: ${plural(point.views, "view")}, ${plural(point.applications, "application")}`}
              className="flex flex-1 flex-col items-center justify-end gap-1"
            >
              <div className="relative flex w-full items-end" style={{ height: `${CHART_HEIGHT}px` }}>
                <div
                  className="w-full rounded-t-[3px]"
                  style={{
                    height: `${barHeight(point.views, max)}px`,
                    ...(point.views > 0 ? { ...VIEWS_BAR, borderBottomWidth: 0 } : null),
                  }}
                />
                <div
                  className="absolute inset-x-0 bottom-0 rounded-t-[3px]"
                  style={{
                    height: `${barHeight(point.applications, max)}px`,
                    background: SERIES_COLOR,
                  }}
                />
              </div>
              <span className="h-3 font-mono text-[11px] text-g500">
                {(last - i) % 7 === 0 ? axisDay(point.day) : ""}
              </span>
            </div>
          ))}
        </div>
      </div>
      <DailyTable daily={daily} />
      {empty ? <div className="mt-3">{empty}</div> : null}
    </div>
  );
}
