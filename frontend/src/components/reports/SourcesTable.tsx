import type { SourceRow } from "@/lib/api";
import { sourceLabel, sourceRawKey } from "@/lib/source";

/** Below this many applications an interview rate is noise ("github 100" on
 * one application), so the cell shows "-". */
export const RATE_MIN_APPLICATIONS = 5;
/** Sources below this many applications fold into one "Other" row, when at
 * least two of them are that thin. A single thin source keeps its name. */
export const FOLD_BELOW_APPLICATIONS = 3;

export interface DisplayRow {
  key: string;
  label: string;
  /** the stored key, or the folded sources, under the label */
  sub: string | null;
  applications: number;
  reached_interview: number;
  hires: number;
}

/** "direct" (no recorded source) first, the rest in API order (applications,
 * descending), thin rows folded into "Other (N sources)" at the end. */
export function displayRows(rows: SourceRow[]): DisplayRow[] {
  const direct = rows.filter((r) => r.source === "direct");
  const rest = rows.filter((r) => r.source !== "direct");
  const thin = rest.filter((r) => r.applications < FOLD_BELOW_APPLICATIONS);
  const fold = thin.length >= 2;
  const kept = fold ? rest.filter((r) => r.applications >= FOLD_BELOW_APPLICATIONS) : rest;
  const out: DisplayRow[] = [...direct, ...kept].map((r) => ({
    key: r.source,
    label: sourceLabel(r.source),
    sub: sourceRawKey(r.source),
    applications: r.applications,
    reached_interview: r.reached_interview,
    hires: r.hires,
  }));
  if (fold) {
    out.push({
      key: "other",
      label: `Other (${thin.length} sources)`,
      sub: thin.map((r) => sourceLabel(r.source)).join(", "),
      applications: thin.reduce((a, r) => a + r.applications, 0),
      reached_interview: thin.reduce((a, r) => a + r.reached_interview, 0),
      hires: thin.reduce((a, r) => a + r.hires, 0),
    });
  }
  return out;
}

export function interviewRate(row: { applications: number; reached_interview: number }): string {
  if (row.applications < RATE_MIN_APPLICATIONS) return "-";
  return `${Math.round((row.reached_interview / row.applications) * 100)}%`;
}

/** Sources by outcome: applications, who reached an interview, hires. */
export function SourcesTable({ rows }: { rows: SourceRow[] }) {
  const shown = displayRows(rows);
  const th = "pb-2 text-[11px] font-normal text-g500 align-bottom";
  const td = "border-t border-divider py-[9px] pl-2.5 text-right font-mono text-[12.5px] tabular-nums";
  return (
    <section className="card px-5 pt-[18px] pb-2.5">
      <h2 className="font-heading text-[15px] font-semibold">Sources</h2>
      {shown.length === 0 ? (
        <p className="mt-3 pb-2 text-sm text-g500">No applications in this period.</p>
      ) : (
        <>
          <table className="mt-3 w-full border-collapse">
            <thead>
              <tr>
                <th scope="col" className={`${th} text-left`}>Source</th>
                <th scope="col" className={`${th} pl-2.5 text-right`}>Applications</th>
                <th scope="col" className={`${th} pl-2.5 text-right`}>Reached interview</th>
                <th scope="col" className={`${th} pl-2.5 text-right`}>Interview rate</th>
                <th scope="col" className={`${th} pl-2.5 text-right`}>Hires</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.key}>
                  <th scope="row" className="border-t border-divider py-[9px] text-left text-[13px] font-normal text-strong">
                    <span className="block">{row.label}</span>
                    {row.sub ? (
                      <span className="block truncate font-mono text-[11px] text-g500" title={row.sub}>
                        {row.sub}
                      </span>
                    ) : null}
                  </th>
                  <td className={`${td} text-strong`}>{row.applications}</td>
                  <td className={`${td} text-strong`}>{row.reached_interview}</td>
                  <td className={`${td} ${row.applications < RATE_MIN_APPLICATIONS ? "text-g500" : "text-strong"}`}>
                    {interviewRate(row)}
                  </td>
                  <td className={`${td} ${row.hires === 0 ? "text-g500" : "text-strong"}`}>{row.hires}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] text-g500">
            Interview rate from {RATE_MIN_APPLICATIONS} applications. Sources below {FOLD_BELOW_APPLICATIONS}{" "}
            applications fold into Other.
          </p>
        </>
      )}
    </section>
  );
}
