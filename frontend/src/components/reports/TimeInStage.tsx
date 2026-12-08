import Link from "next/link";

import type { ApplicationStage, StageTime } from "@/lib/api";

import { TermsHelp } from "./TermsHelp";

const LABEL: Partial<Record<ApplicationStage, string>> = {
  new: "New",
  screening: "Screening",
  interview: "Interview",
  offer: "Offer",
};
const label = (stage: ApplicationStage) => LABEL[stage] ?? stage;

const TERMS = [
  {
    term: "Median days",
    text: "The middle value of days spent in the step, over completed stays only. Shown as - below n = 3, because a median of one or two cases says nothing.",
  },
  {
    term: "Completed stays",
    text: "A stay in the step that has ended: the candidate moved on, was rejected or withdrew. Candidates still in the step are not in the median.",
  },
  {
    term: "Oldest live candidate",
    text: "The longest current stay in the step, drawn as a mark on the same day scale as the median. The link opens that stage's applicants, longest wait first.",
  },
];

function summary(row: StageTime): string {
  const median =
    row.median_days === null
      ? `${label(row.stage)} median -, n = ${row.n}`
      : `${label(row.stage)} median ${row.median_days} days, n = ${row.n}`;
  return row.oldest_live_days === null
    ? `${median}, no live candidate`
    : `${median}, oldest live candidate ${row.oldest_live_days} days`;
}

/** The applicants list for one stage, longest current stay first, within the
 * job the report is filtered to. */
export function applicantsHref(stage: ApplicationStage, job: string | null | undefined): string {
  const params = new URLSearchParams();
  if (job) params.set("job", job);
  params.set("stage", stage);
  params.set("sort", "stage_age_desc");
  return `/admin/applicants?${params.toString()}`;
}

const GRID = "grid grid-cols-[72px_minmax(0,220px)_92px_1fr] gap-2.5 max-md:grid-cols-[72px_1fr_92px]";

/** Median days per stage over completed stays, with n; "-" below n = 3. The
 * median bar and the oldest live candidate share one day scale, so four tied
 * medians do not draw as four full bars and the slowest open case is the
 * thing that stands out. */
export function TimeInStage({ rows, job = null }: { rows: StageTime[]; job?: string | null }) {
  const max = Math.max(0, ...rows.flatMap((r) => [r.median_days ?? 0, r.oldest_live_days ?? 0]));
  const pct = (days: number) => `${(days / max) * 100}%`;
  return (
    <section className="card px-5 py-[18px]">
      <h2 className="font-heading text-[15px] font-semibold">Time in stage</h2>
      <p className="mt-0.5 text-[11px] text-g500">median days, completed stays · mark: oldest live candidate</p>
      <ul aria-label="Time in stage" className="mt-3.5 flex flex-col gap-3.5">
        {rows.map((row) => (
          <li key={row.stage} className={`${GRID} items-center`}>
            <span className="text-[13px] font-medium text-strong">{label(row.stage)}</span>
            <div role="img" aria-label={summary(row)} className="relative h-3">
              {row.median_days !== null && max > 0 ? (
                <div
                  data-testid="stage-bar"
                  className="h-3 rounded-r-[4px]"
                  style={{ width: pct(row.median_days), background: "var(--chart-accent)" }}
                />
              ) : null}
              {row.oldest_live_days !== null && max > 0 ? (
                <span
                  data-testid="oldest-mark"
                  className="absolute -top-[3px] h-[18px] w-0.5 rounded-sm bg-strong"
                  style={{ left: `calc(${pct(row.oldest_live_days)} - 1px)` }}
                />
              ) : null}
            </div>
            <span className="font-mono text-[12.5px] whitespace-nowrap text-strong">
              {row.median_days === null ? "-" : `${row.median_days} d`}{" "}
              <span className="text-g500">(n = {row.n})</span>
            </span>
            <span className="text-right text-[12px] whitespace-nowrap max-md:col-span-3 max-md:text-left">
              {row.oldest_live_days === null ? (
                <span className="text-g500">no live candidate</span>
              ) : (
                <Link
                  href={applicantsHref(row.stage, job)}
                  className="font-medium text-strong underline-offset-2 hover:underline"
                >
                  oldest live candidate: {row.oldest_live_days} d
                </Link>
              )}
            </span>
          </li>
        ))}
      </ul>
      {max > 0 ? (
        <div aria-hidden className={`${GRID} mt-1.5`}>
          <span />
          <div
            data-testid="day-scale"
            className="flex justify-between border-t border-edge pt-1 font-mono text-[11px] text-g500"
          >
            <span>0</span>
            <span>{max} d</span>
          </div>
        </div>
      ) : null}
      <div className="mt-3 flex items-start gap-2">
        <details className="min-w-0 flex-1">
          <summary className="cursor-pointer text-[11px] text-accent-text">View as table</summary>
          <table className="mt-2 w-full border-collapse text-[11.5px] text-g600">
            <thead>
              <tr className="text-g500">
                <th scope="col" className="py-0.5 text-left font-normal">Stage</th>
                <th scope="col" className="py-0.5 text-right font-normal">Median days</th>
                <th scope="col" className="py-0.5 text-right font-normal">n</th>
                <th scope="col" className="py-0.5 text-right font-normal">Oldest live (days)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.stage} className="border-t border-divider">
                  <th scope="row" className="py-0.5 text-left font-normal">{label(row.stage)}</th>
                  <td className="py-0.5 text-right">{row.median_days ?? "-"}</td>
                  <td className="py-0.5 text-right">{row.n}</td>
                  <td className="py-0.5 text-right">{row.oldest_live_days ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
        <TermsHelp label="What the time in stage terms mean" entries={TERMS} />
      </div>
    </section>
  );
}
