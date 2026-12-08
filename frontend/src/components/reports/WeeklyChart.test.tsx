import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { isPartialWeek, WeeklyChart, weekLabel } from "./WeeklyChart";
import { reportsFixture } from "./reportsFixture";

const weeks = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    week_start: new Date(Date.UTC(2025, 0, 6 + i * 7)).toISOString().slice(0, 10),
    count: i + 1,
  }));

/** well after every fixture week has ended */
const LATER = new Date("2026-12-01T00:00:00Z");

describe("WeeklyChart", () => {
  it("labels the chart and draws one bar per week in one colour", () => {
    render(<WeeklyChart weekly={reportsFixture.weekly} period="90d" today={LATER} />);
    expect(
      screen.getByRole("img", { name: "Applications per week, 3 weeks, 34 applications" }),
    ).toBeInTheDocument();
    const bars = screen.getAllByTestId("weekly-bar");
    expect(bars).toHaveLength(3);
    expect(new Set(bars.map((b) => (b as HTMLElement).style.background)).size).toBe(1);
    for (const bar of bars) expect(bar).not.toHaveAttribute("data-partial");
  });

  it("writes week labels as day and month, under the axis", () => {
    render(<WeeklyChart weekly={reportsFixture.weekly} period="90d" today={LATER} />);
    expect(weekLabel("2026-09-07")).toBe("7 Sep");
    expect(weekLabel("2026-12-28")).toBe("28 Dec");
    const chart = screen.getByRole("img", { name: /^Applications per week/ });
    for (const text of ["5 Oct", "12 Oct", "19 Oct"]) {
      const label = screen.getByText(text);
      expect(chart.contains(label)).toBe(false);
      expect(label.compareDocumentPosition(chart) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    }
  });

  it("hatches the current week and says it is not over", () => {
    const today = new Date("2026-10-21T12:00:00Z");
    render(<WeeklyChart weekly={reportsFixture.weekly} period="90d" today={today} />);
    const bars = screen.getAllByTestId("weekly-bar");
    expect(bars[0]).not.toHaveAttribute("data-partial");
    expect(bars[2]).toHaveAttribute("data-partial", "true");
    expect(bars[2].style.background).toContain("repeating-linear-gradient");
    expect(bars[2]).toHaveAttribute("title", "Week of 2026-10-19: 11 (week not over yet)");
    expect(
      screen.getByRole("img", { name: "Applications per week, 3 weeks, 34 applications, current week not over yet" }),
    ).toBeInTheDocument();
    expect(screen.getByText("hatched: the current week, not over yet")).toBeInTheDocument();
    expect(screen.getByRole("row", { name: "2026-10-19 (not over yet) 11" })).toBeInTheDocument();
    expect(isPartialWeek("2026-10-19", new Date("2026-10-26T00:00:00Z"))).toBe(false);
    expect(isPartialWeek("2026-10-19", new Date("2026-10-25T23:59:59Z"))).toBe(true);
  });

  it("keeps the last 53 weeks for period all", () => {
    render(<WeeklyChart weekly={weeks(80)} period="all" today={LATER} />);
    expect(screen.getAllByTestId("weekly-bar")).toHaveLength(53);
    expect(screen.getByText("last 53 weeks")).toBeInTheDocument();
  });

  it("shows every week for a bounded period", () => {
    render(<WeeklyChart weekly={weeks(30)} period="12m" today={LATER} />);
    expect(screen.getAllByTestId("weekly-bar")).toHaveLength(30);
  });

  it("has a table under the chart", () => {
    render(<WeeklyChart weekly={reportsFixture.weekly} period="90d" today={LATER} />);
    expect(screen.getByRole("row", { name: "2026-10-12 14" })).toBeInTheDocument();
  });
});
