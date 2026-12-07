import type { JobOut } from "@/lib/api";

/** Ordering, closing dates and the summary counts of the admin jobs list.
 * Counts and dates only (rule 5): nothing here ranks roles or people. */

const DAY_MS = 86_400_000;

/** Whole days from today (the viewer's calendar day) to the closing day.
 * `closes_at` is a day picked in the job form, stored at midnight UTC, so
 * its UTC date is the day meant. 0 = today, negative = already passed. */
export function daysUntilClose(closesAt: string, now: Date = new Date()): number {
  const closes = new Date(closesAt);
  const closeDay = Date.UTC(closes.getUTCFullYear(), closes.getUTCMonth(), closes.getUTCDate());
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((closeDay - today) / DAY_MS);
}

/** "Dec 24" (with the year when it is not this one), the Posted column's format. */
function closeDate(closesAt: string, now: Date): string {
  const closes = new Date(closesAt);
  return closes.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
    ...(closes.getUTCFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

/** How far "in N days" reaches before the plain date takes over. */
const RELATIVE_DAYS = 14;

/** The Closes cell of a live role: "today", "tomorrow", "in 3 days", then the
 * date; a day that passed while the role stayed open says so. */
export function closesLabel(closesAt: string, now: Date = new Date()): string {
  const days = daysUntilClose(closesAt, now);
  if (days < 0) return `passed ${closeDate(closesAt, now)}`;
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days <= RELATIVE_DAYS) return `in ${days} days`;
  return closeDate(closesAt, now);
}

/** A live role without a quiz: the one state the list asks the recruiter to fix. */
export function isLiveWithoutQuiz(job: JobOut): boolean {
  return job.status === "published" && !job.quiz_config.enabled;
}

/** A live role whose closing day is today or within the next 7 days. */
export function closesThisWeek(job: JobOut, now: Date = new Date()): boolean {
  if (job.status !== "published" || job.closes_at === null) return false;
  const days = daysUntilClose(job.closes_at, now);
  return days >= 0 && days <= 7;
}

export type JobSortKey = "applicants" | "posted" | "closes";
export type SortDirection = "ascending" | "descending";
export interface JobSort {
  key: JobSortKey;
  direction: SortDirection;
}

/** The direction a header's first click gives: most applicants, newest
 * posting, soonest closing day. */
export const FIRST_DIRECTION: Record<JobSortKey, SortDirection> = {
  applicants: "descending",
  posted: "descending",
  closes: "ascending",
};

const STATUS_ORDER: Record<JobOut["status"], number> = { published: 0, draft: 1, closed: 2 };

function time(iso: string | null): number | null {
  return iso === null ? null : new Date(iso).getTime();
}

/** Missing values go last in either direction, so a gap never tops the list. */
function compareNullable(a: number | null, b: number | null, direction: SortDirection): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  return direction === "ascending" ? a - b : b - a;
}

/** Sorts a copy. Without a chosen sort: live roles first, then the ones
 * closing soonest; ties keep the order the API gave. */
export function sortJobs(
  jobs: JobOut[],
  sort: JobSort | null,
  applicants: Record<string, { applications: number }> | null,
): JobOut[] {
  const value = (job: JobOut): number | null => {
    // a closing day only means something while the role is live
    const closes = job.status === "published" ? time(job.closes_at) : null;
    if (sort === null || sort.key === "closes") return closes;
    if (sort.key === "posted") return time(job.published_at);
    return applicants?.[job.id]?.applications ?? null;
  };
  return [...jobs].sort((a, b) => {
    if (sort === null) {
      const byStatus = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
      if (byStatus !== 0) return byStatus;
    }
    return compareNullable(value(a), value(b), sort?.direction ?? "ascending");
  });
}
