"use client";

import { SHARE_LINKS_UNAVAILABLE, ShareLinkRows } from "@/components/ShareLinksCard";
import { VIEWS_EMPTY_COPY, quietWindowCopy, type ViewsEmptyKind } from "@/lib/job-metrics";

/** The preset share links, or what stands in for them while the company
 * (and with it the public URL) loads or has failed to. */
function ShareRows({ jobUrl, urlFailed }: { jobUrl: string | null; urlFailed: boolean }) {
  if (jobUrl === null && urlFailed) {
    return <p className="mt-1 text-sm text-g500">{SHARE_LINKS_UNAVAILABLE}</p>;
  }
  if (jobUrl === null) {
    return (
      <div aria-busy="true" aria-label="Loading share links" className="mt-2 space-y-2">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="h-5 animate-pulse rounded-sm bg-muted-fill" />
        ))}
      </div>
    );
  }
  return <ShareLinkRows jobUrl={jobUrl} className="mt-2 grid gap-2 sm:grid-cols-2" />;
}

/** What the chart says when the role has history but nothing in the last
 * 30 days (card "Job detail chart"): one sentence instead of an empty box,
 * and on a live job the share links, since sharing is what moves it. */
export function QuietWindowState({
  lastApplicationAt,
  live,
  jobUrl,
  urlFailed = false,
}: {
  lastApplicationAt: string | null;
  live: boolean;
  jobUrl: string | null;
  urlFailed?: boolean;
}) {
  return (
    <div>
      <p className="text-sm text-g500">{quietWindowCopy(lastApplicationAt)}</p>
      {live ? <ShareRows jobUrl={jobUrl} urlFailed={urlFailed} /> : null}
    </div>
  );
}

/** What the job overview says under the daily chart when no view was ever
 * counted (spec job posts v2 section 7, card "Overview empty states"). A
 * live job gets the preset share links right there; a closed job and a job
 * whose applications predate the counter get one neutral sentence and no
 * call to share. */
export function ViewsEmptyState({
  kind,
  jobUrl,
  urlFailed = false,
}: {
  kind: ViewsEmptyKind;
  jobUrl: string | null;
  urlFailed?: boolean;
}) {
  return (
    <div>
      <p className="text-sm text-g500">{VIEWS_EMPTY_COPY[kind]}</p>
      {kind === "share" ? <ShareRows jobUrl={jobUrl} urlFailed={urlFailed} /> : null}
    </div>
  );
}
