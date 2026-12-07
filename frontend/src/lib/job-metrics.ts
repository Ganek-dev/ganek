/** Metric definitions for the job overview (spec job posts v2 section 6),
 * written once and shown in tooltips. Counts only, rule 5: nothing here
 * ranks, passes or recommends. */

/** apply rate is noise under this many views in the same period */
export const APPLY_RATE_MIN_VIEWS = 20;
/** `ref:<domain>` rows are advisory (decision JP8): hide the thin ones unless
 * they produced an application */
export const REF_ROW_MIN_VIEWS = 5;

export const VIEWS_TOOLTIP =
  "Page loads by people. Bots, link prefetches and your own signed-in visits on this domain are excluded. The same person loading the page twice counts twice.";

export const APPLY_RATE_TOOLTIP = `Applications divided by views over the same period; shown from ${APPLY_RATE_MIN_VIEWS} views.`;

/** The one window every "30d" tile describes: UTC calendar days, the same
 * days as the daily chart, never a rolling now-minus-30-days. */
export const WINDOW_30D = "Today and the 29 days before it (UTC).";

export const APPLICATIONS_TOOLTIP =
  "Applications received today and the 29 days before it (UTC), the same days as the chart.";

/** Why a job has no views at all (spec section 7 empty states):
 * `share` on a live job with nothing counted, `closed` when there is nothing
 * left to share, `pre-counter` when applications came in before page views
 * existed (v0.4.0), so a share prompt would be the wrong answer. */
export type ViewsEmptyKind = "share" | "closed" | "pre-counter";

export const VIEWS_EMPTY_COPY: Record<ViewsEmptyKind, string> = {
  share: "No views yet. Share it:",
  closed: "No views were counted.",
  "pre-counter":
    "No views counted yet. Views counted since October 2026; earlier applications have none beside them.",
};

export function viewsEmptyState(
  status: "draft" | "published" | "closed",
  viewsTotal: number,
  applicationsTotal: number,
): ViewsEmptyKind | null {
  if (viewsTotal > 0) return null;
  if (status === "closed") return "closed";
  if (applicationsTotal > 0) return "pre-counter";
  return "share";
}

/** True when the 30-day window holds no view and no application at all. */
export function quietWindow(daily: { views: number; applications: number }[]): boolean {
  return daily.every((point) => point.views === 0 && point.applications === 0);
}

/** "5 weeks", "3 months", "over a year": how long ago, in words, at the
 * grain a quiet role needs. Days under two weeks, weeks to twelve, then
 * months. */
function ageWords(iso: string, now: Date): string {
  const days = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000));
  const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (days < 1) return "today";
  if (days < 14) return `${count(days, "day")} ago`;
  if (days < 84) return `${count(Math.round(days / 7), "week")} ago`;
  if (days < 365) return `${count(Math.round(days / 30), "month")} ago`;
  return "over a year ago";
}

/** What the chart says for a role that was seen or applied to once, but not
 * in this window (card "Job detail chart"): the empty box gets a sentence,
 * and the last application dates the silence. */
export function quietWindowCopy(lastApplicationAt: string | null, now: Date = new Date()): string {
  const base = "No views or applications in the last 30 days.";
  if (lastApplicationAt === null) return base;
  return `${base} Last application ${ageWords(lastApplicationAt, now)}.`;
}

/** Why the apply rate is not shown, or null when it is. Jobs that predate
 * the counter carry applications with no matching views: a rate over 100%
 * would read as a bug, so it stays hidden until views catch up. */
export function applyRateReason(views: number, applications: number): string | null {
  if (views < APPLY_RATE_MIN_VIEWS) return "under 20 views";
  if (applications > views) return "applications outnumber counted views";
  return null;
}

export function applyRate(views: number, applications: number): string | null {
  if (applyRateReason(views, applications) !== null) return null;
  return `${Math.round((100 * applications) / views)}%`;
}

export interface SourceRow {
  source: string;
  views: number;
  applications: number;
  applyRate: string | null;
}

export function sourceRows(
  views: Record<string, number>,
  applications: Record<string, number>,
): SourceRow[] {
  const names = new Set([...Object.keys(views), ...Object.keys(applications)]);
  return [...names]
    .map((source) => {
      const v = views[source] ?? 0;
      const a = applications[source] ?? 0;
      return { source, views: v, applications: a, applyRate: applyRate(v, a) };
    })
    .filter((row) => !(row.source.startsWith("ref:") && row.views < REF_ROW_MIN_VIEWS && row.applications === 0))
    .sort(
      (x, y) =>
        y.views - x.views || y.applications - x.applications || x.source.localeCompare(y.source),
    );
}

export function formatCount(n: number): string {
  return n.toLocaleString("en-US");
}
