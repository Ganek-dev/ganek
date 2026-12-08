import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import type { FunnelStep } from "@/lib/api";

import { Funnel, passThrough } from "./Funnel";
import { reportsFixture } from "./reportsFixture";

function setup() {
  return render(<Funnel steps={reportsFixture.funnel} quiz={reportsFixture.quiz} />);
}

const step = (reached: number, still_here: number, rest: Partial<FunnelStep> = {}): FunnelStep => ({
  stage: "new",
  reached,
  pass_through: null,
  rejected_from: 0,
  withdrawn_from: 0,
  still_here,
  ...rest,
});

describe("passThrough", () => {
  it("is moved on over decided, not over reached", () => {
    // 142 reached, 10 still here: 88 of 132 decided moved on
    expect(passThrough(step(142, 10), step(88, 0))).toBeCloseTo((88 / 132) * 100, 5);
  });

  it("is null for the last step and for an empty step", () => {
    expect(passThrough(step(3, 0), undefined)).toBeNull();
    expect(passThrough(step(0, 0), step(0, 0))).toBeNull();
  });

  it("is null, never 0, while more than half are still here", () => {
    expect(passThrough(step(36, 22), step(0, 0))).toBeNull();
    expect(passThrough(step(10, 10), step(0, 0))).toBeNull();
    // exactly half decided is a rate: none of the 5 decided moved on
    expect(passThrough(step(10, 5), step(0, 0))).toBe(0);
  });

  it("never exceeds 100 percent", () => {
    expect(passThrough(step(10, 2), step(9, 0))).toBe(100);
  });
});

describe("Funnel", () => {
  it("labels the chart with every step, its move-on rate and where the rest went", () => {
    setup();
    expect(
      screen.getByRole("img", {
        name:
          "Funnel: Applied 142, 67 percent of decided move on, 38 rejected, 6 withdrawn, 10 still here; " +
          "Screening 88, 40 percent of decided move on, 42 rejected, 5 withdrawn, 10 still here; " +
          "Interview 31, 24 percent of decided move on, 16 rejected, 3 withdrawn, 6 still here; " +
          "Offer 6, 75 percent of decided move on, 0 rejected, 1 withdrawn, 2 still here; Hired 3",
      }),
    ).toBeInTheDocument();
  });

  it("names the first step Applied and prints move on of decided with still here between rows", () => {
    setup();
    const chart = screen.getByTestId("funnel-wide");
    expect(within(chart).getByText("Applied")).toBeInTheDocument();
    const lines = within(chart).getAllByTestId("move-on").map((el) => el.textContent);
    expect(lines).toEqual([
      "67 percent of decided · 10 still here",
      "40 percent of decided · 10 still here",
      "24 percent of decided · 6 still here",
      "75 percent of decided · 2 still here",
    ]);
  });

  it("draws the funnel bar and the split segments with the same unit, segments never shrink", () => {
    setup();
    const bars = screen.getAllByTestId("funnel-bar");
    expect(bars[0].getAttribute("style")).toContain("calc(var(--funnel-w) * 1)");
    expect(bars[2].getAttribute("style")).toContain(String(31 / 142));
    const splits = screen.getAllByTestId("split-segment");
    // same unit as the bar: 38 of 142 for the first rejected segment
    expect(splits[0].getAttribute("style")).toContain(String(38 / 142));
    expect(splits[1].getAttribute("style")).toContain(String(6 / 142));
    expect(splits[2].getAttribute("style")).toContain(String(10 / 142));
    for (const segment of splits) expect(segment.className).toContain("shrink-0");
    // the split column is as wide as the bar column
    const row = screen.getAllByTestId("funnel-bar")[0].parentElement as HTMLElement;
    expect(row.className).toContain("var(--funnel-w)_var(--funnel-w)");
  });

  it("gives the lightest segment a 1px edge and the legend 10px swatches", () => {
    setup();
    const chart = screen.getByTestId("funnel-wide");
    const row = within(chart).getByText("Applied").closest("[data-row]") as HTMLElement;
    const segments = within(row).getAllByTestId("split-segment");
    expect(segments[2]).toHaveAttribute("title", "10");
    expect(segments[2].className).toContain("inset_0_0_0_1px");
    expect(segments[0].className).not.toContain("inset_0_0_0_1px");
    for (const swatch of screen.getAllByTestId("legend-swatch")) {
      expect(swatch.className).toContain("h-2.5 w-2.5");
    }
  });

  it("prints the split counts beside every bar", () => {
    setup();
    const chart = screen.getByTestId("funnel-wide");
    const row = within(chart).getByText("Screening").closest("[data-row]") as HTMLElement;
    expect(within(row).getByText("42")).toBeInTheDocument();
    expect(within(row).getByText("5")).toBeInTheDocument();
    expect(within(row).getAllByText("10")).toHaveLength(1);
  });

  it("shows dashes in the split cells of the last step", () => {
    setup();
    const row = within(screen.getByTestId("funnel-wide")).getByText("Hired").closest("[data-row]") as HTMLElement;
    expect(within(row).getAllByText("-")).toHaveLength(3);
  });

  it("renders the quiz line", () => {
    setup();
    expect(
      screen.getByText("Quiz: 120 invited, 97 completed (81 percent), 14 expired"),
    ).toBeInTheDocument();
  });

  it("offers the numbers as a table with move on of decided", () => {
    setup();
    const summary = screen.getByText("View as table");
    expect(summary.tagName).toBe("SUMMARY");
    const table = within(summary.closest("details") as HTMLElement).getByRole("table");
    expect(within(table).getByRole("columnheader", { name: "Move on (of decided)" })).toBeInTheDocument();
    expect(within(table).getByRole("row", { name: /Screening 88 40 percent 42 5 10/ })).toBeInTheDocument();
    expect(within(table).getByRole("row", { name: /Hired 3 - - - -/ })).toBeInTheDocument();
  });

  it("explains reached, move on, rejected, withdrawn and still here beside the table", async () => {
    const user = userEvent.setup();
    setup();
    const trigger = screen.getByRole("button", { name: "What the funnel terms mean" });
    expect(screen.queryByRole("group", { name: "What the funnel terms mean" })).not.toBeInTheDocument();
    await user.click(trigger);
    const panel = screen.getByRole("group", { name: "What the funnel terms mean" });
    for (const term of ["Reached", "Move on", "Rejected, Withdrawn", "Still here"]) {
      expect(within(panel).getByText(term, { selector: "dt" })).toBeInTheDocument();
    }
    expect(panel).toHaveTextContent("Decided means reached minus still here");
    expect(panel).toHaveTextContent("a skipped step still counts");
  });

  it("copes with an empty cohort and never shows 0 percent", () => {
    const empty = reportsFixture.funnel.map((s) => ({
      ...s,
      reached: 0,
      pass_through: null,
      rejected_from: 0,
      withdrawn_from: 0,
      still_here: 0,
    }));
    render(<Funnel steps={empty} quiz={{ invited: 0, completed: 0, expired: 0 }} />);
    expect(screen.getByText("Quiz: 0 invited, 0 completed (-), 0 expired")).toBeInTheDocument();
    expect(screen.queryByText(/0 percent/)).not.toBeInTheDocument();
    for (const line of within(screen.getByTestId("funnel-wide")).getAllByTestId("move-on")) {
      expect(line).toHaveTextContent("-");
    }
  });

  it("shows a dash, not 0 percent, when everyone who applied is still waiting", () => {
    const young: FunnelStep[] = [
      step(36, 36, { stage: "new" }),
      step(0, 0, { stage: "screening" }),
      step(0, 0, { stage: "interview" }),
      step(0, 0, { stage: "offer" }),
      step(0, 0, { stage: "hired" }),
    ];
    render(<Funnel steps={young} quiz={reportsFixture.quiz} />);
    expect(screen.queryByText(/0 percent/)).not.toBeInTheDocument();
    const wide = screen.getByTestId("funnel-wide");
    expect(within(wide).getAllByTestId("move-on")[0]).toHaveTextContent("- · 36 still here");
    expect(screen.getByRole("img", { name: /^Funnel: Applied 36, no rate yet, 0 rejected, 0 withdrawn, 36 still here;/ })).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getByRole("row", { name: /^Applied 36 - 0 0 36$/ })).toBeInTheDocument();
  });

  it("holds the rate back while more than half of a step are still here", () => {
    const steps = reportsFixture.funnel.map((s, i) => (i === 1 ? { ...s, still_here: 50 } : s));
    render(<Funnel steps={steps} quiz={reportsFixture.quiz} />);
    const wide = screen.getByTestId("funnel-wide");
    expect(within(wide).getAllByTestId("move-on")[1]).toHaveTextContent("- · 50 still here");
    expect(within(wide).getAllByText(/of decided/)).toHaveLength(3);
    const stacked = screen.getByTestId("funnel-stacked");
    expect(within(stacked).getAllByText("-")).toHaveLength(1);
    expect(within(stacked).getByText("42 rejected · 5 withdrawn · 50 still here")).toBeInTheDocument();
  });

  it("stacks each step with a counts line for small screens", () => {
    setup();
    const stacked = screen.getByTestId("funnel-stacked");
    expect(within(stacked).getByText("42 rejected · 5 withdrawn · 10 still here")).toBeInTheDocument();
    expect(within(stacked).getAllByTestId("split-counts")).toHaveLength(4);
    expect(within(stacked).getByText("40 percent of decided")).toBeInTheDocument();
    expect(within(stacked).queryByText("-")).not.toBeInTheDocument();
    expect(within(stacked).getAllByTestId("funnel-bar-stacked")).toHaveLength(5);
    for (const segment of within(stacked).getAllByTestId("split-segment-stacked")) {
      expect(segment.className).toContain("shrink-0");
    }
  });
});
