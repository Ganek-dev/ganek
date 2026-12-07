"use client";

import { useEffect, useState } from "react";

import { AlertTriangle } from "lucide-react";

import { companyApi, type UsageOut } from "@/lib/api";
import { useReservedHeight } from "@/lib/reservedHeight";

/** Dashboard card with the per-tenant counters from GET /company/usage
 * (card B3: a new multi-mode company sees its limits in the first
 * session). Multi mode only: on a single-company instance the operator
 * set these guards themselves and the admin banner already warns at 80%.
 * A guard at 0 is off and shows as "No limit" with the count beside it. A
 * counter at or over its limit gets a status line: what candidates see,
 * until when (the windows are fixed UTC hours and days, services/quotas.py),
 * and who can change it (the limits are instance settings, not plan
 * features). Any load error renders
 * nothing; the card must never break the dashboard. While the data is in
 * flight the card holds the height it had on this browser's last visit
 * (nothing if it was not shown), so it does not push the dashboard down.
 * `onSettled` fires once the card knows whether it shows. */

/** Also read by the dashboard to tell a browser's first visit. */
export const USAGE_RESERVE_KEY = "usage-card";

interface Meter {
  key: "jobs" | "applications" | "emails";
  label: string;
  /** what the count means when there is no limit to compare it with */
  unit: string;
  used: number;
  limit: number;
}

/** The message a candidate gets on apply while a volume guard is hit
 * (backend api/public.py). */
const CANDIDATE_MESSAGE = "This employer has reached its limit for now - please try again later";

function meters(usage: UsageOut): Meter[] {
  return [
    {
      key: "jobs",
      label: "Open jobs",
      unit: "open",
      used: usage.active_jobs,
      limit: usage.active_jobs_limit,
    },
    {
      key: "applications",
      label: "Applications this hour",
      unit: "this hour",
      used: usage.applications_this_hour,
      limit: usage.applications_per_hour_limit,
    },
    {
      key: "emails",
      label: "Candidate emails today",
      unit: "today",
      used: usage.emails_today,
      limit: usage.emails_per_day_limit,
    },
  ];
}

function fillColor(used: number, limit: number): string {
  const ratio = used / limit;
  if (ratio >= 1) return "var(--danger)";
  if (ratio >= 0.8) return "var(--warn)";
  return "var(--accent)";
}

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** Plain words for a counter at or over its limit. The volume windows are
 * fixed, so the reset is the next UTC hour or UTC midnight after `now`. */
function limitStatus(meter: Meter, now: number): string {
  if (meter.key === "jobs") {
    return "Open jobs are at the limit. Candidates notice nothing, but you cannot publish another job until one closes.";
  }
  if (meter.key === "applications") {
    const reset = (Math.floor(now / 3_600_000) + 1) * 3_600_000;
    return `Applications are paused until ${clock(reset)}. Candidates who try to apply see "${CANDIDATE_MESSAGE}".`;
  }
  const reset = (Math.floor(now / 86_400_000) + 1) * 86_400_000;
  return `Today's candidate emails are used up, so applications are paused until midnight UTC (${clock(reset)} your time). Candidates who try to apply see "${CANDIDATE_MESSAGE}".`;
}

export function UsageCard({ onSettled }: { onSettled?: () => void } = {}) {
  const [usage, setUsage] = useState<UsageOut | null>(null);
  // when the counters were read: the reset times are worked out from it
  const [loadedAt, setLoadedAt] = useState(0);
  const [settled, setSettled] = useState(false);
  const { ref: card, reserved } = useReservedHeight<HTMLDivElement>(
    USAGE_RESERVE_KEY,
    settled,
    usage,
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const company = await companyApi.get();
        if (company.mode !== "multi") return;
        const data = await companyApi.usage();
        if (!cancelled) {
          setLoadedAt(Date.now());
          setUsage(data);
        }
      } catch {
        // leave usage null; the dashboard renders fine without the card
      } finally {
        if (!cancelled) {
          setSettled(true);
          onSettled?.();
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [onSettled]);

  if (!settled) {
    return reserved > 0 ? (
      <div
        aria-hidden
        data-testid="usage-card-reserved"
        className="animate-pulse rounded-lg bg-muted-fill"
        style={{ height: reserved }}
      />
    ) : null;
  }
  if (usage === null) return null;
  const all = meters(usage);
  const atLimit = all.filter((meter) => meter.limit > 0 && meter.used >= meter.limit);

  return (
    <div ref={card} className="card px-5 py-[18px]" data-testid="usage-card">
      <div className="flex items-baseline justify-between">
        <h2 className="font-heading text-[15px] font-semibold">Usage and limits</h2>
        <span className="font-mono text-[11px] text-g500">
          applications reset hourly · emails daily
        </span>
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
        {all.map((meter) => (
          <div key={meter.label}>
            <dt className="text-xs text-g500">{meter.label}</dt>
            <dd className="mt-1 font-mono text-[13px] font-medium text-strong">
              {meter.limit > 0
                ? `${meter.used} of ${meter.limit}`
                : `No limit (${meter.used} ${meter.unit})`}
            </dd>
            {meter.limit > 0 ? (
              <div
                role="progressbar"
                aria-label={meter.label}
                aria-valuemin={0}
                aria-valuemax={meter.limit}
                aria-valuenow={Math.min(meter.used, meter.limit)}
                className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted-fill"
              >
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.min(100, (meter.used / meter.limit) * 100)}%`,
                    background: fillColor(meter.used, meter.limit),
                  }}
                />
              </div>
            ) : null}
          </div>
        ))}
      </dl>
      {atLimit.length > 0 ? (
        <div role="status" data-testid="usage-limit-status" className="mt-3 space-y-1.5">
          {atLimit.map((meter) => (
            <p key={meter.key} className="flex items-start gap-2 text-[12.5px] text-strong">
              <AlertTriangle
                aria-hidden
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                style={{ color: "var(--danger)" }}
              />
              <span>{limitStatus(meter, loadedAt)}</span>
            </p>
          ))}
          <p className="pl-[22px] text-[12px] text-g600">
            These limits are set by whoever runs this Ganek instance, not by your plan. Ask them
            if you need more room.
          </p>
        </div>
      ) : (
        <p className="mt-3 text-[12px] text-g500">
          Past a limit, candidates see a &quot;try again later&quot; message on apply and new
          jobs cannot be published until one closes.
        </p>
      )}
    </div>
  );
}
