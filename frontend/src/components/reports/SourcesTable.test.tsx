import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { displayRows, interviewRate, SourcesTable } from "./SourcesTable";
import { reportsFixture } from "./reportsFixture";

describe("SourcesTable", () => {
  it("lists direct first with plain names and an interview rate", () => {
    render(<SourcesTable rows={reportsFixture.sources} />);
    const rows = screen.getAllByRole("row");
    expect(rows[1]).toHaveAccessibleName("Direct 58 14 24% 2");
    expect(rows[2]).toHaveAccessibleName("LinkedIn 41 8 20% 1");
    expect(rows[3]).toHaveAccessibleName("Indeed 23 4 17% 0");
  });

  it("reads link: and ref: keys as words and keeps the key underneath", () => {
    render(
      <SourcesTable
        rows={[
          { source: "link:newsletter", applications: 12, reached_interview: 3, hires: 1 },
          { source: "ref:robotics-weekly.example", applications: 6, reached_interview: 0, hires: 0 },
          { source: "hn", applications: 5, reached_interview: 1, hires: 0 },
        ]}
      />,
    );
    const newsletter = screen.getByText("Newsletter (tracked link)").closest("th")!;
    expect(newsletter).toHaveTextContent("link:newsletter");
    const referral = screen.getByText("Referral: robotics-weekly.example").closest("th")!;
    expect(referral).toHaveTextContent("ref:robotics-weekly.example");
    expect(screen.getByRole("rowheader", { name: "Hacker News" })).toBeInTheDocument();
    expect(screen.queryByText("hn")).not.toBeInTheDocument();
  });

  it("shows no rate below 5 applications: n = 1 is a dash, never 100", () => {
    render(<SourcesTable rows={[{ source: "github", applications: 1, reached_interview: 1, hires: 0 }]} />);
    expect(screen.getAllByRole("row")[1]).toHaveAccessibleName("GitHub 1 1 - 0");
    expect(screen.queryByText("100%")).not.toBeInTheDocument();
    expect(interviewRate({ applications: 4, reached_interview: 4 })).toBe("-");
    expect(interviewRate({ applications: 5, reached_interview: 4 })).toBe("80%");
  });

  it("folds sources below 3 applications into one Other row, last", () => {
    const rows = displayRows([
      { source: "linkedin", applications: 20, reached_interview: 5, hires: 1 },
      { source: "direct", applications: 2, reached_interview: 1, hires: 0 },
      { source: "reddit", applications: 2, reached_interview: 1, hires: 0 },
      { source: "ref:a.example", applications: 1, reached_interview: 0, hires: 1 },
    ]);
    expect(rows.map((r) => r.label)).toEqual(["Direct", "LinkedIn", "Other (2 sources)"]);
    expect(rows[2]).toMatchObject({ applications: 3, reached_interview: 1, hires: 1, sub: "Reddit, Referral: a.example" });
  });

  it("keeps a single thin source by name", () => {
    const rows = displayRows([
      { source: "linkedin", applications: 20, reached_interview: 5, hires: 1 },
      { source: "reddit", applications: 1, reached_interview: 0, hires: 0 },
    ]);
    expect(rows.map((r) => r.label)).toEqual(["LinkedIn", "Reddit"]);
  });

  it("keeps the order when there is no direct row", () => {
    render(<SourcesTable rows={reportsFixture.sources.slice(0, 1)} />);
    expect(screen.getAllByRole("row")).toHaveLength(2);
  });

  it("says so when empty", () => {
    render(<SourcesTable rows={[]} />);
    expect(screen.getByText("No applications in this period.")).toBeInTheDocument();
  });
});
