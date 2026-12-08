import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { applicantsHref, TimeInStage } from "./TimeInStage";
import { reportsFixture } from "./reportsFixture";

describe("TimeInStage", () => {
  it("shows the median with n and the oldest live candidate as a link", () => {
    render(<TimeInStage rows={reportsFixture.time_in_stage} />);
    const list = screen.getByRole("list", { name: "Time in stage" });
    expect(
      within(list).getByRole("img", { name: "Screening median 9 days, n = 78, oldest live candidate 18 days" }),
    ).toBeInTheDocument();
    expect(within(list).getByText("9 d")).toBeInTheDocument();
    expect(within(list).getByText("(n = 78)")).toBeInTheDocument();
    const link = within(list).getByRole("link", { name: "oldest live candidate: 18 d" });
    expect(link).toHaveAttribute("href", "/admin/applicants?stage=screening&sort=stage_age_desc");
    expect(link.className).toMatch(/\btext-strong\b/);
  });

  it("carries the job filter into the applicants link", () => {
    render(<TimeInStage rows={reportsFixture.time_in_stage} job="j-1" />);
    expect(screen.getByRole("link", { name: "oldest live candidate: 6 d" })).toHaveAttribute(
      "href",
      "/admin/applicants?job=j-1&stage=new&sort=stage_age_desc",
    );
    expect(applicantsHref("offer", null)).toBe("/admin/applicants?stage=offer&sort=stage_age_desc");
  });

  it("puts medians and oldest live marks on one day scale with a labelled max", () => {
    render(<TimeInStage rows={reportsFixture.time_in_stage} />);
    // the longest value anywhere is the 18-day oldest live candidate in Screening
    const bars = screen.getAllByTestId("stage-bar");
    expect(parseFloat(bars[1].style.width)).toBeCloseTo(50, 3);
    expect(parseFloat(bars[0].style.width)).toBeCloseTo((3 / 18) * 100, 3);
    const marks = screen.getAllByTestId("oldest-mark");
    expect(marks).toHaveLength(4);
    expect(marks[1].style.left).toBe("calc(100% - 1px)");
    expect(screen.getByTestId("day-scale")).toHaveTextContent("018 d");
  });

  it("does not draw four full bars for four tied medians", () => {
    const rows = ["new", "screening", "interview", "offer"].map((stage) => ({
      stage: stage as "new",
      median_days: 2,
      n: 5,
      oldest_live_days: stage === "offer" ? 52 : null,
    }));
    render(<TimeInStage rows={rows} />);
    for (const bar of screen.getAllByTestId("stage-bar")) {
      expect(parseFloat(bar.style.width)).toBeCloseTo((2 / 52) * 100, 3);
    }
    expect(screen.getByRole("link", { name: "oldest live candidate: 52 d" })).toBeInTheDocument();
  });

  it("shows a dash and no bar below n = 3", () => {
    const rows = [{ stage: "offer" as const, median_days: null, n: 2, oldest_live_days: null }];
    render(<TimeInStage rows={rows} />);
    const list = screen.getByRole("list", { name: "Time in stage" });
    expect(within(list).getByText("-")).toBeInTheDocument();
    expect(within(list).getByText("(n = 2)")).toBeInTheDocument();
    expect(screen.queryByTestId("stage-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("oldest-mark")).not.toBeInTheDocument();
    expect(screen.queryByTestId("day-scale")).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(within(list).getByText("no live candidate")).toBeInTheDocument();
  });

  it("has a table under the chart", () => {
    render(<TimeInStage rows={reportsFixture.time_in_stage} />);
    expect(screen.getByRole("row", { name: "Screening 9 78 18" })).toBeInTheDocument();
  });

  it("explains median days, completed stays and the oldest live candidate beside the table", async () => {
    const user = userEvent.setup();
    render(<TimeInStage rows={reportsFixture.time_in_stage} />);
    await user.click(screen.getByRole("button", { name: "What the time in stage terms mean" }));
    const panel = screen.getByRole("group", { name: "What the time in stage terms mean" });
    for (const term of ["Median days", "Completed stays", "Oldest live candidate"]) {
      expect(within(panel).getByText(term, { selector: "dt" })).toBeInTheDocument();
    }
    expect(panel).toHaveTextContent("Candidates still in the step are not in the median");
  });
});
