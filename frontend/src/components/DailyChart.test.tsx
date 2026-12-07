import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DailyChart } from "./DailyChart";

function series(overrides: Record<number, { views: number; applications: number }> = {}) {
  return Array.from({ length: 30 }, (_, i) => ({
    day: `2026-10-${String(i + 1).padStart(2, "0")}`,
    views: overrides[i]?.views ?? 0,
    applications: overrides[i]?.applications ?? 0,
  }));
}

describe("DailyChart", () => {
  it("draws one column per day with a readable title", () => {
    render(<DailyChart daily={series({ 2: { views: 12, applications: 1 }, 29: { views: 3, applications: 2 } })} />);
    expect(
      screen.getByRole("img", {
        name: "Views and applications, last 30 days: 15 views and 3 applications, Oct 1 to Oct 30.",
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByTitle(/view/)).toHaveLength(30);
    expect(screen.getByTitle("Oct 3: 12 views, 1 application")).toBeInTheDocument();
    expect(screen.getByTitle("Oct 30: 3 views, 2 applications")).toBeInTheDocument();
    expect(screen.getByTitle("Oct 1: 0 views, 0 applications")).toBeInTheDocument();
  });

  it("renders the empty state the page hands it under the bars", () => {
    render(<DailyChart daily={series()} empty={<p>No views were counted.</p>} />);
    expect(screen.getByText("No views were counted.")).toBeInTheDocument();
    expect(screen.getAllByTitle(/view/)).toHaveLength(30);
  });

  it("claims nothing about views on its own", () => {
    const { container } = render(<DailyChart daily={series()} />);
    expect(container.textContent).not.toMatch(/No views/);
  });

  it("puts the 30-day totals in the legend", () => {
    render(<DailyChart daily={series({ 2: { views: 1200, applications: 1 }, 29: { views: 4, applications: 2 } })} />);
    expect(screen.getByText("1,204 views")).toBeInTheDocument();
    expect(screen.getByText("3 applications")).toBeInTheDocument();
  });

  it("labels the tallest bar's value on one gridline, and draws none over an empty window", () => {
    const { unmount } = render(
      <DailyChart daily={series({ 2: { views: 12, applications: 1 }, 5: { views: 3, applications: 14 } })} />,
    );
    expect(screen.getByText("max 14 a day")).toBeInTheDocument();
    unmount();
    render(<DailyChart daily={series()} />);
    expect(screen.queryByText(/^max /)).not.toBeInTheDocument();
  });

  it("gives screen readers the per-day numbers in a table, days at zero left out", () => {
    render(<DailyChart daily={series({ 2: { views: 12, applications: 1 }, 29: { views: 3, applications: 0 } })} />);
    const table = screen.getByRole("table", { name: /^Views and applications per day/ });
    const rows = within(table).getAllByRole("row");
    expect(rows.map((row) => row.textContent)).toEqual([
      "DayViewsApplications",
      "Oct 3121",
      "Oct 3030",
    ]);
    expect(within(table).getByRole("rowheader", { name: "Oct 3" })).toBeInTheDocument();
  });

  it("has no table when the window is empty: the summary already says 0 and 0", () => {
    render(<DailyChart daily={series()} />);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByRole("img")).toHaveAccessibleName(
      "Views and applications, last 30 days: 0 views and 0 applications, Oct 1 to Oct 30.",
    );
  });

  it("draws both series in the theme-aware accent, never the raw accent or a tint of it", () => {
    const { container } = render(<DailyChart daily={series({ 2: { views: 12, applications: 1 } })} />);
    const styles = [...container.querySelectorAll<HTMLElement>("[style]")].map((el) => el.getAttribute("style") ?? "");
    expect(styles.some((style) => style.includes("var(--accent-text)"))).toBe(true);
    expect(styles.filter((style) => /var\(--accent\)/.test(style))).toEqual([]);
  });

  it("sums the period into the accessible name, singulars included", () => {
    render(<DailyChart daily={series({ 0: { views: 1, applications: 1 } })} />);
    expect(screen.getByRole("img")).toHaveAccessibleName(
      "Views and applications, last 30 days: 1 view and 1 application, Oct 1 to Oct 30.",
    );
  });
});
