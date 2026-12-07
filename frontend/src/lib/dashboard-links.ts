import { DEFAULT_FILTERS, filtersToParams, type ApplicantFilters } from "@/lib/applicant-filters";

/** Where the dashboard's counts and rows lead: each one opens the applicants
 * list already filtered to what the number counted. Built from the list's own
 * filter serialiser, so a link can only carry filters the list supports. */

function listHref(filters: Partial<ApplicantFilters>, extra: Record<string, string> = {}): string {
  const qs = filtersToParams({ ...DEFAULT_FILTERS, ...filters }, extra).toString();
  return qs ? `/admin/applicants?${qs}` : "/admin/applicants";
}

/** Queue row "Review N new applicants": that job's applicants in New. */
export function newApplicantsHref(jobId: string): string {
  return listHref({ job: jobId, stage: "new" });
}

/** A recent applicant row: the list with that applicant open. */
export function applicantHref(applicationId: string): string {
  return listHref({}, { selected: applicationId });
}

/** Tile "Waiting on you": every live application waiting on the team. */
export const WAITING_ON_YOU_HREF = listHref({ waiting: "team" });

/** Tile "Overdue": the list has no overdue filter, so this opens the ones
 * waiting on the team with the longest in their stage first. */
export const OVERDUE_HREF = listHref({ waiting: "team", sort: "stage_age_desc" });

/** Tile "New this week": applied in the last 7 days. */
export const NEW_THIS_WEEK_HREF = listHref({ days: 7 });
