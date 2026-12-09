"use client";

import { useId, useState } from "react";

import { CompanyHero } from "@/components/careers";
import { JobCard } from "@/components/careers-list";
import type { CompanyAdmin } from "@/lib/api";
import { brandStyle, type BrandRadius } from "@/lib/brand";
import { useLocale } from "@/lib/i18n/locale";
import type { PublicCompany, PublicJobSummary } from "@/lib/public-api";

/** The Branding preview: the real careers hero and job cards, the apply
 * button and the quiz ring, rendered with the colour and radius being edited
 * and forced into one theme (`.theme-light` / `.theme-dark` in globals.css)
 * whatever the admin's own theme is. Candidates follow their device, so the
 * admin can check both. The frame is inert and hidden from assistive tech: it
 * is a picture of the candidate pages, not a second set of links and
 * headings on the settings page.
 *
 * Sample copy (job titles, "Apply", the question count) stays English like
 * the candidate pages; the labels around the preview read the catalog. */

export type PreviewTheme = "light" | "dark";

export const PREVIEW_THEMES: readonly PreviewTheme[] = ["light", "dark"];

const DAY_MS = 86_400_000;

/** Two sample roles with the fields a job card shows (facts row, age, tags). */
export function previewJobs(now: Date = new Date()): PublicJobSummary[] {
  const ago = (days: number) => new Date(now.getTime() - days * DAY_MS).toISOString();
  return [
    {
      slug: "senior-frontend-engineer",
      title: "Senior Frontend Engineer",
      location: "Remote",
      remote_policy: "remote",
      employment_type: "full_time",
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      salary_period: "year",
      tags: ["react", "typescript", "css"],
      published_at: ago(14),
      department: "Engineering",
      seniority: "senior",
      has_assessment: true,
    },
    {
      slug: "backend-engineer-python",
      title: "Backend Engineer (Python)",
      location: "Berlin",
      remote_policy: "hybrid",
      employment_type: "full_time",
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      salary_period: "year",
      tags: ["python", "fastapi", "postgres"],
      published_at: ago(21),
      department: "Engineering",
      seniority: "mid",
      has_assessment: true,
    },
  ];
}

/** The company as the careers page receives it, with the theme being edited
 * instead of the saved one. No attribution badge: it is not part of the brand. */
export function previewCompany(
  company: Pick<CompanyAdmin, "slug" | "name" | "description" | "logo_url" | "website" | "socials">,
  color: string,
  radius: BrandRadius,
): PublicCompany {
  return {
    slug: company.slug,
    name: company.name,
    description: company.description,
    logo_url: company.logo_url,
    website: company.website,
    socials: company.socials,
    theme: { primary_color: color, radius },
    powered_by: "none",
  };
}

const RING_CIRCUMFERENCE = 283; // 2πr for r=45, as the quiz ring

/** The quiz countdown ring, smaller: the arc is the brand as text
 * (`--brand-primary-text`, AA on the theme's surface) exactly like the quiz,
 * the digits keep the foreground colour like the quiz. */
export function PreviewTimerRing({
  size = 56,
  label = "0:14",
  fraction = 0.62,
}: {
  size?: number;
  label?: string;
  fraction?: number;
}) {
  return (
    <span
      data-testid="preview-timer"
      className="relative inline-block shrink-0"
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 104 104" className="h-full w-full -rotate-90" aria-hidden>
        <circle cx="52" cy="52" r="45" fill="none" stroke="var(--divider)" strokeWidth="7" />
        <circle
          data-testid="preview-ring-arc"
          cx="52"
          cy="52"
          r="45"
          fill="none"
          stroke="var(--brand-primary-text)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={RING_CIRCUMFERENCE * (1 - fraction)}
        />
      </svg>
      <span
        className="absolute inset-0 flex items-center justify-center font-mono font-semibold text-foreground tabular-nums"
        style={{ fontSize: Math.round(size * 0.27) }}
      >
        {label}
      </span>
    </span>
  );
}

function PreviewFrame({
  theme,
  color,
  radius,
  className = "",
  testId,
  children,
}: {
  theme: PreviewTheme;
  color: string;
  radius: BrandRadius;
  className?: string;
  testId?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      data-testid={testId}
      data-preview-theme={theme}
      inert
      aria-hidden="true"
      style={brandStyle(color, radius)}
      className={`theme-${theme} candidate-focus overflow-hidden rounded-lg border border-edge bg-surface text-foreground ${className}`}
    >
      {children}
    </div>
  );
}

/** The apply button as the job page shows it (ApplyCta), not a link. */
function PreviewApplyButton({ compact = false }: { compact?: boolean }) {
  return (
    <span
      data-testid="preview-apply"
      className={`flex items-center justify-center rounded-md bg-brand font-semibold text-brand-foreground ${
        compact ? "h-9 min-w-0 flex-1 px-2 text-[12.5px]" : "h-[46px] w-full text-[15px]"
      }`}
    >
      {compact ? "Apply" : "Apply for this position"}
    </span>
  );
}

const THEME_LABEL = { light: "branding.previewLight", dark: "branding.previewDark" } as const;

/** Desktop preview: caption, a light / dark switch (native radios, so arrow
 * keys work) and the frame with the real candidate pieces. */
export function BrandingPreview({
  company,
  color,
  radius,
}: {
  company: CompanyAdmin;
  color: string;
  radius: BrandRadius;
}) {
  const { t } = useLocale();
  const [theme, setTheme] = useState<PreviewTheme>("light");
  const group = useId();
  const publicCompany = previewCompany(company, color, radius);
  const jobs = previewJobs();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <p className="font-mono text-[11px] text-g500">{t("branding.previewCaption")}</p>
        <fieldset className="inline-flex rounded-md border border-edge p-0.5">
          <legend className="sr-only">{t("branding.previewTheme")}</legend>
          {PREVIEW_THEMES.map((option) => (
            <label
              key={option}
              className={`inline-flex h-7 cursor-pointer items-center rounded-[6px] px-3 text-[12.5px] font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[var(--focus-ring)] ${
                theme === option ? "bg-inverse text-inverse-foreground" : "text-g500 hover:text-g700"
              }`}
            >
              <input
                type="radio"
                name={`preview-theme-${group}`}
                value={option}
                checked={theme === option}
                onChange={() => setTheme(option)}
                className="sr-only"
              />
              {t(THEME_LABEL[option])}
            </label>
          ))}
        </fieldset>
      </div>
      <PreviewFrame theme={theme} color={color} radius={radius} testId="branding-preview">
        <CompanyHero company={publicCompany} jobCount={jobs.length} />
        <div className="space-y-4 px-4 pt-4 pb-5">
          {/* the jobs and the hero count are samples, not this company's */}
          <p data-testid="preview-sample-label" className="label-overline -mb-2 text-xs text-g500">
            {t("branding.previewSampleJobs")}
          </p>
          <ul className="space-y-2">
            {jobs.map((job) => (
              <JobCard key={job.slug} job={job} href="#" />
            ))}
          </ul>
          <PreviewApplyButton />
          <div className="flex items-center gap-3.5 border-t border-divider pt-4">
            <PreviewTimerRing />
            <div className="min-w-0">
              <p className="label-overline text-xs text-g500">Question 3 of 12</p>
              <p className="mt-1 text-[13px] leading-[18px] text-g700">
                {t("branding.previewTimer")}
              </p>
            </div>
          </div>
        </div>
      </PreviewFrame>
      <p className="text-[12.5px] leading-[18px] text-g500">{t("branding.previewThemeHint")}</p>
    </div>
  );
}

/** Phone preview, right under the colour field: the apply button and the
 * ring in light and in dark side by side, so the colour is checked where it
 * is typed instead of a screen further down. */
export function BrandingPreviewCompact({ color, radius }: { color: string; radius: BrandRadius }) {
  const { t } = useLocale();
  return (
    <div data-testid="branding-preview-compact" className="grid grid-cols-2 gap-2">
      {PREVIEW_THEMES.map((theme) => (
        <div key={theme} className="space-y-1">
          <PreviewFrame theme={theme} color={color} radius={radius} className="flex items-center gap-2.5 p-3">
            <PreviewApplyButton compact />
            <PreviewTimerRing size={40} />
          </PreviewFrame>
          <p className="font-mono text-[11px] text-g500">{t(THEME_LABEL[theme])}</p>
        </div>
      ))}
    </div>
  );
}
