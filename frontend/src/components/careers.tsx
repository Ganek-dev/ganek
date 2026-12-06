import Link from "next/link";

import { ArrowUpRight } from "lucide-react";

import { CompanyLogo } from "@/components/CompanyLogo";
import { brandStyle } from "@/lib/brand";
import type { PoweredByMode, PublicCompany, PublicJobSummary } from "@/lib/public-api";

export const EMPLOYMENT_LABELS: Record<string, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Contract",
  internship: "Internship",
};

export const SENIORITY_LABELS: Record<string, string> = {
  intern: "Intern",
  junior: "Junior",
  mid: "Mid-level",
  senior: "Senior",
  lead: "Lead",
  principal: "Principal",
};

/** Department and seniority, the job fields a candidate sees. */
export function jobFieldChips(job: PublicJobSummary): string[] {
  return [
    job.department || null,
    job.seniority ? (SENIORITY_LABELS[job.seniority] ?? null) : null,
  ].filter(Boolean) as string[];
}

export const REMOTE_LABELS: Record<string, string> = {
  onsite: "On-site",
  hybrid: "Hybrid",
  remote: "Remote",
};

export function themeStyle(company: PublicCompany): React.CSSProperties {
  const theme = company.theme as { primary_color?: string; radius?: string };
  return brandStyle(theme.primary_color, theme.radius);
}

const SALARY_PERIOD_LABELS: Record<string, string> = {
  hour: "/hr",
  day: "/day",
  week: "/wk",
  month: "/mo",
  year: "/yr",
};

export function formatSalary(job: PublicJobSummary): string | null {
  if (job.salary_min === null && job.salary_max === null) return null;
  const currency = job.salary_currency ?? "";
  const period = SALARY_PERIOD_LABELS[job.salary_period] ?? "";
  const fmt = (n: number) => n.toLocaleString("en-US");
  if (job.salary_min !== null && job.salary_max !== null) {
    return `${fmt(job.salary_min)}-${fmt(job.salary_max)} ${currency}${period}`.trim();
  }
  const bound = job.salary_min ?? job.salary_max;
  return bound === null ? null : `from ${fmt(bound)} ${currency}${period}`.trim();
}

/** Compact relative age for the job-card meta row ("2w ago"), per screen 01. */
export function formatPostedAgo(publishedAt: string | null, now: Date = new Date()): string | null {
  if (!publishedAt) return null;
  const posted = new Date(publishedAt);
  if (Number.isNaN(posted.getTime())) return null;
  const days = Math.floor((now.getTime() - posted.getTime()) / 86_400_000);
  if (days < 1) return "today";
  if (days < 7) return `${days}d ago`;
  if (days < 28) return `${Math.floor(days / 7)}w ago`;
  return `${Math.max(1, Math.floor(days / 30))}mo ago`;
}

/** Mono meta line under a job title: department · seniority · location ·
 * remote · type · salary · age. */
export function jobMetaLine(job: PublicJobSummary, now: Date = new Date()): string {
  return [
    ...jobFieldChips(job),
    job.location || null,
    REMOTE_LABELS[job.remote_policy],
    EMPLOYMENT_LABELS[job.employment_type],
    formatSalary(job),
    formatPostedAgo(job.published_at, now),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The same facts as two scannable card rows: what and where the job is,
 * then the pay (set in the foreground color) and how fresh the posting is. */
export function jobMetaRows(
  job: PublicJobSummary,
  now: Date = new Date(),
): { facts: string[]; salary: string | null; posted: string | null } {
  return {
    facts: [
      ...jobFieldChips(job),
      job.location || null,
      REMOTE_LABELS[job.remote_policy],
      EMPLOYMENT_LABELS[job.employment_type],
    ].filter(Boolean) as string[],
    salary: formatSalary(job),
    posted: formatPostedAgo(job.published_at, now),
  };
}

/** How many skill tags a job card shows before "+N". */
export const CARD_TAG_LIMIT = 3;

/** The skills a job card shows: the first few of the job's tags, with the
 * one being filtered by moved to the front so a match explains itself. */
export function jobCardTags(
  job: PublicJobSummary,
  activeTag = "",
): { shown: string[]; more: number } {
  const tags = [...new Set(job.tags.filter(Boolean))];
  const ordered =
    activeTag && tags.includes(activeTag)
      ? [activeTag, ...tags.filter((tag) => tag !== activeTag)]
      : tags;
  return {
    shown: ordered.slice(0, CARD_TAG_LIMIT),
    more: Math.max(0, ordered.length - CARD_TAG_LIMIT),
  };
}

export function websiteLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Roughly what three lines of the hero headline hold on a phone, the
 * narrowest layout. A longer company description is cut by the clamp. */
export const HERO_STATEMENT_CHAR_LIMIT = 70;

/** Brand-color hero band (screen 01 / 26a): logo chip, statement, mono meta. */
export function CompanyHero({
  company,
  jobCount,
}: {
  company: PublicCompany;
  jobCount: number;
}) {
  const statement = company.description.trim() || `Careers at ${company.name}`;
  return (
    <header className="bg-brand text-brand-foreground">
      <div className="mx-auto max-w-[720px] px-5 pt-5 pb-7 sm:px-6 sm:pt-7 sm:pb-10">
        {/* the row wraps before anything is cut: on a narrow phone a wide
            logo, the name and the website do not always fit on one line */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {company.logo_url ? (
              <CompanyLogo src={company.logo_url} />
            ) : (
              <div
                aria-hidden
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm font-heading text-[15px] font-bold"
                style={{
                  background:
                    "color-mix(in oklab, var(--brand-primary-foreground) 18%, transparent)",
                }}
              >
                {company.name.charAt(0).toUpperCase()}
              </div>
            )}
            <span className="min-w-0 truncate font-heading text-[16px] font-semibold sm:text-[17px]">
              {company.name}
            </span>
          </div>
          {company.website ? (
            <a
              href={company.website}
              rel="noopener noreferrer"
              // on phones too; the negative margin keeps the 44px tap
              // target from making the band taller
              className="label-overline -my-2 inline-flex min-h-11 items-center gap-1 opacity-75 hover:opacity-100 sm:my-0 sm:min-h-0"
            >
              {websiteLabel(company.website)}
              <ArrowUpRight aria-hidden className="h-3 w-3" strokeWidth={2.5} />
            </a>
          ) : null}
        </div>
        {/* the statement is the company description, free text of any
            length: three lines keep the jobs on the first screen */}
        <h1 className="mt-[22px] line-clamp-3 max-w-[560px] font-heading text-[26px] leading-[1.15] font-semibold tracking-[-0.01em] [text-wrap:pretty] sm:mt-9 sm:text-[38px] sm:leading-[1.12]">
          {statement}
        </h1>
        {/* "0 open positions" on the brand band reads as a dead end: the
            list below explains the empty page instead */}
        {jobCount > 0 ? (
          <p className="mt-2.5 font-mono text-[11px] opacity-85 sm:mt-4 sm:text-xs">
            {jobCount} open position{jobCount === 1 ? "" : "s"}
          </p>
        ) : null}
      </div>
    </header>
  );
}

/** The hiring steps the careers list can state for the whole company, in
 * the job page's own words. Each step is a fact about the open jobs: the
 * assessment step is there only when applying to at least one of them
 * leads to one (and says so when it is not all of them), and with nothing
 * open there are no steps at all. Per-job numbers stay on the job page. */
export function hiringSteps(jobs: Pick<PublicJobSummary, "has_assessment">[]): string[] {
  if (jobs.length === 0) return [];
  const assessed = jobs.filter((job) => job.has_assessment).length;
  const assessment =
    assessed === 0
      ? null
      : assessed === jobs.length
        ? "A skills assessment - timed, one attempt"
        : "A skills assessment for some roles - timed, one attempt";
  return ["Apply - no account needed", assessment, "Interviews with the team"].filter(
    (step): step is string => step !== null,
  );
}

/** Compact "How we hire" strip between the hero and the job list, so a
 * candidate meets the process before the first click instead of on the job
 * page. Server-rendered; renders nothing when there are no steps to state. */
export function HowWeHireStrip({ jobs }: { jobs: Pick<PublicJobSummary, "has_assessment">[] }) {
  const steps = hiringSteps(jobs);
  if (steps.length === 0) return null;
  return (
    <section
      aria-labelledby="how-we-hire"
      className="mb-[18px] rounded-lg border border-edge px-4 py-3.5 sm:mb-8 sm:px-5 sm:py-4"
    >
      <h2 id="how-we-hire" className="label-overline text-g500">
        How we hire
      </h2>
      <ol className="mt-2 grid gap-1.5 sm:auto-cols-fr sm:grid-flow-col sm:gap-5">
        {steps.map((step, index) => (
          <li key={step} className="flex items-baseline gap-2 text-sm leading-[21px] text-g700">
            <span className="font-mono text-xs font-semibold text-brand-text">
              {String(index + 1).padStart(2, "0")}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Quiet centered footer line closing the careers page (screen 01). */
/** Where the Free badge points. Plain URL on purpose: no utm or ref
 * parameters, nothing that tracks the candidate (BM10, no trackers). */
export const GANEK_SITE_URL = "https://ganek.io";

/** The Ganek attribution on candidate pages (BM10). "badge" is the linked
 * badge required on hosted Free, themed through the company's CSS vars;
 * "credit" is the plain self-host line; "none" (paid plans) renders nothing.
 * Server-rendered like the rest of the page. */
export function PoweredBy({ mode }: { mode?: PoweredByMode }) {
  if (mode === "none") return null;
  if (mode === "badge") {
    return (
      <a
        href={GANEK_SITE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 rounded-full border border-edge bg-surface px-2.5 py-1 font-mono text-xs text-g600 hover:border-brand hover:text-foreground"
      >
        <span aria-hidden className="size-1.5 rounded-full bg-brand" />
        Powered by Ganek
      </a>
    );
  }
  return (
    <span className="font-mono text-xs text-g500">
      Careers powered by Ganek
    </span>
  );
}

export function CareersFooter({
  privacyHref,
  poweredBy,
}: {
  privacyHref?: string;
  poweredBy?: PoweredByMode;
}) {
  const attribution = poweredBy !== "none";
  return (
    <div className="mt-7 flex items-center justify-center gap-2 sm:mt-12">
      <PoweredBy mode={poweredBy} />
      {privacyHref ? (
        <>
          {attribution ? (
            <span aria-hidden className="font-mono text-xs text-g500">
              ·
            </span>
          ) : null}
          <Link
            href={privacyHref}
            className="font-mono text-xs text-g500 underline hover:text-foreground pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:items-center pointer-coarse:justify-center"
          >
            Privacy
          </Link>
        </>
      ) : null}
    </div>
  );
}
