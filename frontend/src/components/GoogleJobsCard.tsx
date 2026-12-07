"use client";

import { useEffect, useState } from "react";

import { AlertTriangle, Check, ExternalLink } from "lucide-react";

import { CopyButton } from "@/components/CopyButton";
import { InlineError } from "@/components/InlineError";
import { api, publicPages, type CompanySummary, type JobOut } from "@/lib/api";
import type { JobPostingCheck, JobPostingJsonLd } from "@/lib/job-posting";
import { EMBED_DOCS_URL } from "@/lib/share-links";

/** "Google Jobs markup" card on the job overview: one status line from
 * Google's required and recommended field check, what is missing, a copy
 * button and the docs link. The JobPosting JSON-LD itself (what the public
 * job page emits, built from the same public payloads the page renders from)
 * sits behind "Show markup". A demo instance switches the markup off (fictional
 * vacancies, search engines asked to stay away), and the card says so.
 *
 * The JSON-LD builder pulls in the markdown pipeline (unified/remark, about
 * 100 KB of JS), so it is imported only once the card has a published job to
 * describe: the admin job page no longer ships it on every load. */

export const GOOGLE_JOBS_DOCS_URL = `${EMBED_DOCS_URL}#google-jobs-markup`;

type State =
  | { kind: "loading" }
  | { kind: "demo" }
  | { kind: "error"; message: string }
  | { kind: "ready"; jsonLd: JobPostingJsonLd; checks: JobPostingCheck[] };

const LOAD_FAILED = "Could not load the public page for this job.";

export function GoogleJobsCard({
  job,
  company,
  urlFailed,
}: {
  job: JobOut;
  company: CompanySummary | null;
  /** the company summary failed: nothing public can be fetched */
  urlFailed: boolean;
}) {
  const [state, setState] = useState<State>({ kind: "loading" });
  // bumped by Retry after a failed load
  const [attempt, setAttempt] = useState(0);
  const live = job.status === "published";
  const mode = company?.mode ?? null;
  const slug = company?.slug ?? null;

  useEffect(() => {
    if (!live || mode === null || slug === null) return;
    let cancelled = false;
    api
      .providers()
      .then(async (providers): Promise<State> => {
        if (providers.demo) return { kind: "demo" };
        const [publicCompany, publicJob, markup] = await Promise.all([
          publicPages.company(mode, slug),
          publicPages.job(mode, slug, job.slug),
          import("@/lib/job-posting"),
        ]);
        const jsonLd = markup.jobPostingJsonLd(publicCompany, publicJob);
        return { kind: "ready", jsonLd, checks: markup.jobPostingChecks(jsonLd) };
      })
      .catch((): State => ({ kind: "error", message: LOAD_FAILED }))
      .then((next) => {
        if (!cancelled) setState(next);
      });
    return () => {
      cancelled = true;
    };
  }, [live, mode, slug, job.slug, attempt]);

  return (
    <div className="card px-5 py-[18px]">
      <div className="flex items-center justify-between gap-3">
        <h2 className="card-title whitespace-nowrap">Google Jobs markup</h2>
        <a
          href={GOOGLE_JOBS_DOCS_URL}
          target="_blank"
          rel="noreferrer"
          className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-accent-text hover:underline"
        >
          Docs
          <ExternalLink aria-hidden className="h-3 w-3" />
        </a>
      </div>
      <div className="mt-3">{body()}</div>
    </div>
  );

  function body() {
    if (!live) {
      return (
        <p className="text-sm text-g500">
          {job.status === "closed"
            ? "Removed when a job closes."
            : "Appears once the job is published."}
        </p>
      );
    }
    if (company === null) {
      return urlFailed ? (
        <p className="text-sm text-g500">Markup loads with the company.</p>
      ) : (
        <Skeleton />
      );
    }
    switch (state.kind) {
      case "loading":
        return <Skeleton />;
      case "demo":
        return (
          <p className="text-sm leading-[21px] text-g600">
            Off on the demo. These vacancies are fictional and the demo asks search engines
            to stay away, so the JobPosting markup is not emitted here. Every published job
            on your own instance ships it.
          </p>
        );
      case "error":
        return (
          <InlineError
            message={state.message}
            onRetry={() => {
              setState({ kind: "loading" });
              setAttempt((n) => n + 1);
            }}
          />
        );
      case "ready":
        return <Markup jsonLd={state.jsonLd} checks={state.checks} />;
    }
  }
}

function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Loading markup" className="space-y-2">
      <div className="h-5 w-48 animate-pulse rounded-sm bg-muted-fill" />
      <div className="h-24 animate-pulse rounded-md bg-muted-fill" />
    </div>
  );
}

function Markup({ jsonLd, checks }: { jsonLd: JobPostingJsonLd; checks: JobPostingCheck[] }) {
  const required = checks.filter((check) => check.required);
  const recommended = checks.filter((check) => !check.required);
  const requiredOk = required.filter((check) => check.ok).length;
  const recommendedOk = recommended.filter((check) => check.ok).length;
  const complete = requiredOk === required.length;
  const missing = checks.filter((check) => !check.ok);
  const compact = JSON.stringify(jsonLd);
  const [shown, setShown] = useState(false);

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2">
        {complete ? (
          <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
        )}
        <p className="text-[13.5px] font-medium">
          {requiredOk} of {required.length} required, {recommendedOk} of {recommended.length}{" "}
          recommended
        </p>
      </div>
      {missing.length > 0 ? (
        <ul className="space-y-1">
          {missing.map((check) => (
            <li key={check.field} className="text-[12.5px] leading-[19px] text-g600">
              <span className="font-mono text-[11px] text-g500">{check.field}</span>
              {check.required ? "" : " (recommended)"}: {check.hint}
            </li>
          ))}
        </ul>
      ) : null}
      <CopyButton
        text={compact}
        label="Copy JSON-LD"
        className="inline-flex h-7 items-center gap-1.5 rounded-md border border-edge bg-surface px-2.5 text-[12.5px] font-medium text-g700 hover:bg-muted-fill"
      >
        Copy JSON-LD
      </CopyButton>
      {/* the markup carries the whole job description: folded, and not even
          in the page until someone asks for it */}
      <details onToggle={(event) => setShown(event.currentTarget.open)}>
        <summary className="cursor-pointer text-[12.5px] font-medium text-accent-text">
          Show markup
        </summary>
        {shown ? (
          <pre
            data-testid="google-jobs-json"
            className="mt-2 max-h-56 overflow-auto rounded-md border border-edge bg-muted-fill p-3 font-mono text-[11px] leading-[16px] text-g700"
          >
            {JSON.stringify(jsonLd, null, 2)}
          </pre>
        ) : null}
      </details>
    </div>
  );
}
