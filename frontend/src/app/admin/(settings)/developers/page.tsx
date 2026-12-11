"use client";

import { useEffect, useState } from "react";

import { ArrowUpRight } from "lucide-react";

import { ApiKeysCard } from "@/components/ApiKeysCard";
import { CopyButton } from "@/components/CopyButton";
import { WebhooksCard } from "@/components/WebhooksCard";
import { companyApi, publicJobsFeed, type JobsFeed } from "@/lib/api";
import { brandTextValue, readableOn, SURFACE_DARK, SURFACE_LIGHT } from "@/lib/brand";
import { useLocale } from "@/lib/i18n/locale";
import type { MessageKey } from "@/lib/i18n/messages";

/** Developers page, handoff screen 25: the public jobs API (no auth, CORS,
 * cached 60s) and the embed widget snippet with a live preview. API keys
 * and webhooks come first; the preview sits right under its controls and
 * follows the chosen widget theme, with the brand as text kept readable on
 * that theme's surface (same rule as public/embed/jobs.js). */

type WidgetTheme = "auto" | "light" | "dark";

const THEME_LABEL: Record<WidgetTheme, MessageKey> = {
  auto: "developers.themeAuto",
  light: "developers.themeLight",
  dark: "developers.themeDark",
};

/** Sample feed response: the company's first live job when there is one,
 * otherwise a placeholder role. */
function sampleJson(slug: string, origin: string, feed: JobsFeed | null): string {
  if (feed !== null && feed.jobs.length > 0) {
    return JSON.stringify(
      { company: feed.company, brand_primary: feed.brand_primary, jobs: [feed.jobs[0]] },
      null,
      2,
    );
  }
  return JSON.stringify(
    {
      company: feed?.company ?? "Your Company",
      brand_primary: feed?.brand_primary ?? "#7E14FF",
      jobs: [
        {
          title: "Senior Frontend Engineer",
          slug: "senior-frontend-engineer",
          location: "Remote - Europe",
          remote_policy: "remote",
          employment_type: "full_time",
          tags: ["react", "typescript", "senior"],
          apply_url: `${origin}/c/${slug}/jobs/senior-frontend-engineer`,
          posted_at: "2026-07-10T09:00:00Z",
        },
      ],
    },
    null,
    2,
  );
}

export default function DevelopersPage() {
  const { t } = useLocale();
  const [slug, setSlug] = useState<string | null>(null);
  const [feed, setFeed] = useState<JobsFeed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useState<WidgetTheme>("auto");
  const [showTags, setShowTags] = useState(true);
  // safe lazily: origin-dependent markup only renders after data loads,
  // so the SSR-prerendered skeleton never contains it
  const [origin] = useState(() =>
    typeof window === "undefined" ? "" : window.location.origin,
  );

  useEffect(() => {
    companyApi
      .get()
      .then((company) => {
        setSlug(company.slug);
        publicJobsFeed(company.slug)
          .then(setFeed)
          .catch(() => setFeed(null));
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : ""),
      );
  }, []);

  if (slug === null) {
    return (
      <section className="max-w-[880px] space-y-4">
        {error !== null ? (
          <p role="alert" className="text-sm text-danger">
            {error || t("developers.loadFailed")}
          </p>
        ) : (
          <div aria-busy="true" className="space-y-2">
            {Array.from({ length: 2 }, (_, i) => (
              <div key={i} className="h-32 animate-pulse rounded-lg bg-muted-fill" />
            ))}
          </div>
        )}
      </section>
    );
  }

  const feedUrl = `${origin}/api/v1/public/companies/${slug}/jobs-feed`;
  const snippet =
    `<script src="${origin}/embed/jobs.js" data-workspace="${slug}"` +
    (theme !== "auto" ? ` data-theme="${theme}"` : "") +
    (showTags ? "" : ` data-tags="false"`) +
    `></script>`;

  // brand as text, readable on the preview surface of the chosen theme;
  // "auto" follows the admin's own scheme through --theme-dark-mix
  const brand = feed?.brand_primary ?? null;
  const titleColor =
    brand === null
      ? undefined
      : theme === "light"
        ? readableOn(brand, SURFACE_LIGHT)
        : theme === "dark"
          ? readableOn(brand, SURFACE_DARK)
          : brandTextValue(brand);

  return (
    <section className="max-w-[880px] space-y-4">
      <ApiKeysCard />
      <WebhooksCard />
      <div className="card p-4">
        <div className="flex items-center justify-between">
          <h2 className="card-title">{t("developers.apiTitle")}</h2>
          <a
            href={feedUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[12px] font-medium text-accent-text hover:underline"
          >
            {t("developers.openFeed")}
            <ArrowUpRight aria-hidden className="h-3 w-3" />
          </a>
        </div>
        <p className="mt-1 text-[12.5px] leading-[18px] text-g500">
          {t("developers.apiDescription")}
        </p>
        <div className="mt-3 flex items-center gap-2">
          <span className="inline-flex h-6 items-center rounded-md bg-emerald-100 px-2 font-mono text-[11px] font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
            GET
          </span>
          <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-g700">
            {feedUrl}
          </code>
          <CopyButton text={feedUrl} label={t("developers.copyFeed")} />
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer text-[12.5px] font-medium text-g700 hover:underline">
            {t("developers.showSample")}
          </summary>
          <pre className="mt-2 overflow-x-auto rounded-md border border-edge bg-muted-fill/50 p-3 font-mono text-[11.5px] leading-[17px] text-g700">
            {sampleJson(slug, origin, feed)}
          </pre>
        </details>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[1fr_360px]">
        <div className="card p-4">
          <h2 className="card-title">{t("developers.widgetTitle")}</h2>
          <p className="mt-1 text-[12.5px] leading-[18px] text-g500">
            {t("developers.widgetDescription")}
          </p>
          <div className="mt-3 flex items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto rounded-md border border-edge bg-muted-fill/50 p-2.5 font-mono text-[11.5px] whitespace-nowrap text-g700">
              {snippet}
            </code>
            <CopyButton text={snippet} label={t("developers.copySnippet")} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-4">
            {/* native radios styled as a segmented control: one tab stop,
                arrow keys move the selection (the browser's radio group) */}
            <div
              role="radiogroup"
              aria-label={t("developers.themeLabel")}
              className="inline-flex rounded-md border border-edge p-0.5"
            >
              {(["auto", "light", "dark"] as const).map((option) => (
                <label
                  key={option}
                  className={`inline-flex h-7 cursor-pointer items-center rounded-[6px] px-3 text-[12.5px] font-medium ${
                    theme === option
                      ? "bg-inverse text-inverse-foreground"
                      : "text-g500 hover:text-g700"
                  }`}
                >
                  <input
                    type="radio"
                    name="widget-theme"
                    value={option}
                    checked={theme === option}
                    onChange={() => setTheme(option)}
                    className="sr-only"
                  />
                  {t(THEME_LABEL[option])}
                </label>
              ))}
            </div>
            <label className="flex items-center gap-2 text-[13px] text-g700">
              <input
                type="checkbox"
                checked={showTags}
                onChange={(event) => setShowTags(event.target.checked)}
                className="h-4 w-4 accent-current"
              />
              {t("developers.showTags")}
            </label>
          </div>
          <p className="mt-3 text-[12px] leading-[18px] text-g500">
            {t("developers.widgetNote")}
          </p>
        </div>

        <aside aria-label={t("developers.previewLabel")} className="space-y-2">
          <p className="font-mono text-[11px] text-g500">{t("developers.previewCaption")}</p>
          <div
            className={`card overflow-hidden text-foreground ${theme === "auto" ? "" : `theme-${theme}`}`}
            data-testid="widget-preview"
          >
            <div className="flex items-baseline justify-between border-b border-divider px-4 py-3">
              <span className="text-[14px] font-semibold">{t("developers.previewHeading")}</span>
              <span className="text-[12px] text-g500">
                {feed === null
                  ? "…"
                  : t(feed.jobs.length === 1 ? "developers.previewRole" : "developers.previewRoles", {
                      count: feed.jobs.length,
                    })}
              </span>
            </div>
            {feed === null ? (
              <div aria-busy="true" className="space-y-2 px-4 py-4">
                {Array.from({ length: 2 }, (_, i) => (
                  <div key={i} className="h-8 animate-pulse rounded-md bg-muted-fill" />
                ))}
              </div>
            ) : feed.jobs.length === 0 ? (
              <p className="px-4 py-4 text-[13px] text-g500">{t("developers.previewEmpty")}</p>
            ) : (
              feed.jobs.map((job) => (
                <div key={job.slug} className="border-t border-divider px-4 py-3 first:border-t-0">
                  <p
                    className="text-[13.5px] font-semibold"
                    style={{ color: titleColor }}
                  >
                    {job.title}
                  </p>
                  <p className="mt-0.5 text-[12px] text-g500">{job.location}</p>
                  {showTags && job.tags.length > 0 ? (
                    <p className="mt-1.5 flex flex-wrap gap-1.5">
                      {job.tags.slice(0, 4).map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex h-5 items-center rounded-full bg-muted-fill px-2 text-[11px] text-g600"
                        >
                          {tag}
                        </span>
                      ))}
                    </p>
                  ) : null}
                </div>
              ))
            )}
            {/* drawn with the roles, not under the skeleton: the list arriving
                would slide it down the page */}
            {feed === null ? null : (
              <p className="border-t border-divider px-4 py-2.5 font-mono text-[11px] text-g500">
                Careers powered by Ganek
              </p>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}
