import type { ActivityItem } from "@/lib/api";
import { shortTime } from "@/lib/time";

/** Words for the dashboard Activity feed: one sentence per backend event
 * type (backend/app/services/activity.py), naming who did it and who it was
 * about. People are named by display name, never by email. A type this file
 * does not know reads "Workspace update", never the raw key. */

export const ACTIVITY_FALLBACK = "Workspace update";

const STAGE_LABELS: Record<string, string> = {
  new: "New",
  screening: "Screening",
  interview: "Interview",
  offer: "Offer",
  hired: "Hired",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

function text(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function count(value: unknown, noun: string): string {
  const n = Number(value) || 0;
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

function stageName(value: unknown): string | null {
  const key = text(value);
  if (!key) return null;
  return STAGE_LABELS[key] ?? key.replace(/_/g, " ");
}

/** " Name" when there is one, "" when not: for an optional trailing name. */
function named(value: unknown): string {
  const name = text(value);
  return name ? ` ${name}` : "";
}

export function activityCopy(item: ActivityItem): string {
  const p = item.payload ?? {};
  const actor = text(item.actor_name);
  const who = actor ?? "Someone";
  const candidate = text(item.candidate_name) ?? text(p.candidate);
  const them = candidate ?? "a candidate";
  const They = candidate ?? "A candidate";
  const reviewer = text(p.reviewer_label);

  switch (item.type) {
    case "application.received": {
      const job = text(p.job);
      return `${candidate ?? "Someone"} applied${job ? ` - ${job}` : ""}`;
    }
    case "stage.changed": {
      const from = stageName(p.from);
      const to = stageName(p.to);
      if (!actor && p.to === "withdrawn") return `${They} withdrew`;
      const move = `${from ? ` from ${from}` : ""}${to ? ` to ${to}` : ""}` || " to another stage";
      return actor ? `${actor} moved ${them}${move}` : `${They} moved${move}`;
    }
    case "applications.bulk_moved": {
      const to = stageName(p.to);
      return `${who} moved ${count(p.count, "candidate")}${to ? ` to ${to}` : ""}`;
    }
    case "applications.bulk_rejected":
      return `${who} rejected ${count(p.count, "candidate")}`;
    case "applications.imported": {
      const skipped = (Number(p.duplicates) || 0) + (Number(p.invalid) || 0);
      const job = text(p.job);
      return (
        `${who} imported ${count(p.count, "candidate")}${job ? ` into ${job}` : ""}` +
        (skipped > 0 ? ` (${skipped} skipped)` : "")
      );
    }
    case "applications.exported": {
      const format = text(p.format);
      return `${who} exported ${count(p.rows, "applicant")}${format ? ` as ${format.toUpperCase()}` : ""}`;
    }
    case "access_log.exported":
      return `${who} exported the access log (${count(p.rows, "row")})`;
    case "quiz.finished": {
      // the number as it is: no pass or fail wording, no colour
      const score = typeof p.score === "number" ? ` - ${Math.round(p.score * 100)}%` : "";
      return `${They} completed the assessment${score}`;
    }
    case "quiz.reissued":
      return actor
        ? `${actor} re-issued the assessment for ${them}`
        : `Assessment re-issued for ${them}`;
    case "quiz.extra_time":
      return Number(p.time_multiplier) > 1
        ? `${who} granted ${them} ${String(p.time_multiplier)}x quiz time`
        : `${who} removed the extra quiz time for ${them}`;
    case "interview.requested":
      return `${who} invited ${them} to an interview`;
    case "interview.booked":
      return `${They} booked an interview`;
    case "interview.cancelled":
      return actor
        ? `${actor} cancelled the interview with ${them}`
        : `${They} cancelled the interview`;
    case "note.added":
      return `${who} added a note on ${them}`;
    case "email.message":
      return `${who} sent ${them} a message`;
    case "email.cancelled":
      return actor
        ? `${actor} cancelled the rejection email to ${them}`
        : `Rejection email to ${them} cancelled`;
    case "scorecard.requested":
      return `Scorecard on ${them} requested from ${reviewer ?? "a reviewer"}`;
    case "scorecard.submitted":
      return `${reviewer ?? "A reviewer"} submitted a scorecard on ${them}`;
    case "scorecard.declined":
      return `${reviewer ?? "A reviewer"} declined the scorecard on ${them}`;
    case "scorecard.dismissed":
      return `Scorecard request on ${them} withdrawn`;
    case "candidate.erased":
      return `Candidate data erased (${count(p.applications, "application")})`;
    case "candidate.email_updated":
      return `${who} corrected the email for ${them}`;
    case "candidate.data_requested":
      return `${They} asked for a copy of their data`;
    case "candidate.deletion_requested":
      return `${They} asked for their data to be deleted`;
    case "cv.replaced":
      return `${They} replaced a CV the virus scanner flagged`;
    case "user.anonymized":
      return `${who} removed a teammate's account`;
    case "user.removed":
      return `${who} removed a teammate from the company`;
    case "user.left":
      return `${who} left the company`;
    case "retention.purged":
      return `Retention purge removed ${count(p.applications, "application")}`;
    case "quota.exceeded": {
      const scope = text(p.scope)?.replace(/_/g, " ");
      const limit = text(p.limit);
      return `Usage limit reached${scope ? `: ${scope}` : ""}${limit ? ` (limit ${limit})` : ""}`;
    }
    case "api_key.created": {
      const scope = text(p.scope);
      return `${who} created API key${named(p.name)}${scope ? ` (${scope})` : ""}`;
    }
    case "api_key.revoked":
      return `${who} revoked API key${named(p.name)}`;
    case "api_key.rotated":
      return `${who} rotated API key${named(p.name)}; the old key stops after 24 hours`;
    case "webhook.created":
      return `${who} added webhook${named(p.name)}`;
    case "webhook.deleted":
      return `${who} removed webhook${named(p.name)}`;
    case "webhook.updated":
      return `${who} edited webhook${named(p.name)}`;
    case "webhook.secret_rotated":
      return `${who} rotated the signing secret of webhook${named(p.name)}`;
    case "job.auto_closed":
      return `${text(p.job) ?? "A job"} closed automatically after its closes-on day`;
    case "tenant.suspended": {
      const reason = text(p.reason);
      return `Workspace suspended by the instance operator${reason ? `: ${reason}` : ""}`;
    }
    case "tenant.unsuspended":
      return "Workspace restored by the instance operator";
    case "tenant.exported":
      return "Workspace data exported by the instance operator";
    case "tenant.plan_overridden": {
      const parts: string[] = [];
      if (p.plan !== p.previous) {
        parts.push(p.plan ? `Plan set to ${String(p.plan)}` : "Plan override removed");
      }
      if (p.trial_ended) parts.push(parts.length ? "trial ended" : "Trial ended");
      return `${parts.join(", ") || "Plan updated"} by the instance operator`;
    }
    case "tenant.impersonation_started": {
      const until = shortTime(p.expires_at);
      return (
        `The instance operator viewed the workspace as ${text(p.user) ?? "a user"}` +
        ` (read-only${until ? `, until ${until}` : ""})`
      );
    }
    case "tenant.impersonation_ended":
      return `The instance operator stopped viewing the workspace as ${text(p.user) ?? "a user"}`;
    default:
      return ACTIVITY_FALLBACK;
  }
}
