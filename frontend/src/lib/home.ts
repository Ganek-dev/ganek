import type { UserOut } from "@/lib/api";

/** Where a signed-in user lands: reviewers get their own reduced shell and
 * are 403 on everything under /admin, staff never see /review. */
export function homePath(user: Pick<UserOut, "role">): string {
  return user.role === "reviewer" ? "/review" : "/admin";
}

const SAFE_NEXT = [
  /^\/invite\/[A-Za-z0-9._~-]+$/,
  // a reviewer's request email links one candidate; /review/account too
  /^\/review(\/[0-9a-f-]{36}|\/account)?$/,
];

/** Where to go after sign-in when /login was opened with `?next=`: only a
 * team-invite page or a reviewer page, so the link cannot send anyone
 * off-site. */
export function safeNext(value: string | null): string | null {
  return value && SAFE_NEXT.some((re) => re.test(value)) ? value : null;
}

/** True when `next` is a reviewer page: login then speaks to a reviewer. */
export function isReviewNext(next: string | null): boolean {
  return next !== null && (next === "/review" || next.startsWith("/review/"));
}

/** Where /admin sends a reviewer: a staff scorecard link names the candidate
 * as `?selected=<id>`, which maps to that candidate's review page. */
export function reviewerHome(search: string): string {
  const selected = new URLSearchParams(search).get("selected");
  return selected && /^[0-9a-f-]{36}$/.test(selected) ? `/review/${selected}` : "/review";
}
