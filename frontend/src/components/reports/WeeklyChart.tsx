import type { ReportsPeriod, StatsOverview } from "@/lib/api";

const ALL_TIME_WEEKS = 53;
const WEEK_MS = 7 * 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Diagonal hatching in the chart colour: the week that is not over yet. */
const HATCH = "repeating-linear-gradient(135deg, var(--chart-accent) 0 3px, transparent 3px 6px)";

/** "7 Sep": day then short month, the same in every locale. */
export function weekLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** A week whose seven days have not all passed by `today`. */
export function isPartialWeek(weekStart: string, today: Date): boolean {
  return new Date(`${weekStart}T00:00:00Z`).getTime() + WEEK_MS > today.getTime();
}

/** Applications per week in one colour. Period "all" can span years, so it
 * shows the last 53 weeks; the other periods show what the API returned. The
 * current week is hatched and said so: a half week is not a drop. */
export function WeeklyChart({
  weekly,
  period,
  today = new Date(),
}: {
  weekly: StatsOverview["weekly"];
  period: ReportsPeriod;
  today?: Date;
}) {
  const points = period === "all" ? weekly.slice(-ALL_TIME_WEEKS) : weekly;
  const max = Math.max(1, ...points.map((p) => p.count));
  const every = Math.max(1, Math.ceil(points.length / 12));
  const total = points.reduce((a, p) => a + p.count, 0);
  const partial = new Set(points.filter((p) => isPartialWeek(p.week_start, today)).map((p) => p.week_start));

  return (
    <section className="card min-w-0 px-5 py-[18px]">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-heading text-[15px] font-semibold">Applications per week</h2>
        <span className="font-mono text-[11px] text-g500">
          {period === "all" ? `last ${ALL_TIME_WEEKS} weeks` : `${total} applications`}
        </span>
      </div>
      <div
        role="img"
        aria-label={`Applications per week, ${points.length} weeks, ${total} applications${
          partial.size > 0 ? ", current week not over yet" : ""
        }`}
        className="mt-3 flex h-24 items-end gap-1 border-b border-edge"
      >
        {points.map((point) => {
          const open = partial.has(point.week_start);
          return (
            <div key={point.week_start} className="flex h-full min-w-0 flex-1 items-end justify-center">
              <div
                data-testid="weekly-bar"
                data-partial={open ? "true" : undefined}
                title={`Week of ${point.week_start}: ${point.count}${open ? " (week not over yet)" : ""}`}
                className={`w-full max-w-6 rounded-t-[4px] ${open ? "border border-b-0" : ""}`}
                style={{
                  height: point.count === 0 ? 0 : `${Math.max(3, (point.count / max) * 80)}px`,
                  background: open ? HATCH : "var(--chart-accent)",
                  borderColor: open ? "var(--chart-accent)" : undefined,
                }}
              />
            </div>
          );
        })}
      </div>
      <div aria-hidden className="mt-1 flex gap-1">
        {points.map((point, i) => (
          <span
            key={point.week_start}
            className="min-w-0 flex-1 text-center font-mono text-[11px] leading-3 whitespace-nowrap text-g500"
          >
            {i % every === 0 ? weekLabel(point.week_start) : ""}
          </span>
        ))}
      </div>
      {partial.size > 0 ? (
        <p className="mt-2 text-[11px] text-g500">
          <span aria-hidden className="mr-1.5 inline-block h-2.5 w-2.5 align-[-1px]" style={{ background: HATCH }} />
          hatched: the current week, not over yet
        </p>
      ) : null}
      <details className="mt-2.5">
        <summary className="cursor-pointer text-[11px] text-accent-text">View as table</summary>
        <table className="mt-2 w-full border-collapse text-[11.5px] text-g600">
          <thead>
            <tr className="text-g500">
              <th scope="col" className="py-0.5 text-left font-normal">Week of</th>
              <th scope="col" className="py-0.5 text-right font-normal">Applications</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.week_start} className="border-t border-divider">
                <th scope="row" className="py-0.5 text-left font-normal">
                  {point.week_start}
                  {partial.has(point.week_start) ? " (not over yet)" : ""}
                </th>
                <td className="py-0.5 text-right">{point.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
