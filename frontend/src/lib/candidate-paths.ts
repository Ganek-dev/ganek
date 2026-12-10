/** Candidate-facing paths: careers, jobs, privacy and the capability-token
 * pages. They keep the quiet frame (no platform logo as the hero) and never
 * talk about instance logs. */
const CANDIDATE_PATH = /^\/(c|jobs|privacy|application|interview|quiz)(\/|$)/;

/** The way back to the careers page a candidate came from, derived from the
 * path (this boundary also catches backend 5xx on careers, job and apply
 * pages): `/c/<slug>/...` leads to `/c/<slug>`, single-mode `/jobs/...` and
 * `/privacy` to `/`. Null where the company is not in the path. */
export function careersHrefFor(pathname: string): string | null {
  const company = /^\/c\/([^/]+)/.exec(pathname);
  if (company) return `/c/${company[1]}`;
  if (/^\/(jobs|privacy)(\/|$)/.test(pathname)) return "/";
  return null;
}

export function isCandidatePath(pathname: string): boolean {
  return CANDIDATE_PATH.test(pathname);
}
