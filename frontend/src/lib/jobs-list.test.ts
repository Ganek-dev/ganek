import { describe, expect, it } from "vitest";

import type { JobOut } from "@/lib/api";

import {
  closesLabel,
  closesThisWeek,
  daysUntilClose,
  isLiveWithoutQuiz,
  sortJobs,
} from "./jobs-list";

// local noon, so the viewer's calendar day is the 7th in any time zone the tests run in
const NOW = new Date(2026, 11, 7, 12, 0, 0);

function job(overrides: Partial<JobOut>): JobOut {
  return {
    id: "a",
    status: "published",
    closes_at: null,
    published_at: null,
    quiz_config: { enabled: false },
    ...overrides,
  } as JobOut;
}

describe("daysUntilClose", () => {
  it("counts calendar days to the UTC day the form stored", () => {
    expect(daysUntilClose("2026-12-07T00:00:00Z", NOW)).toBe(0);
    expect(daysUntilClose("2026-12-10T00:00:00Z", NOW)).toBe(3);
    expect(daysUntilClose("2026-12-01T00:00:00Z", NOW)).toBe(-6);
    expect(daysUntilClose("2027-01-01T00:00:00Z", NOW)).toBe(25);
  });
});

describe("closesLabel", () => {
  it("is relative up close and a plain date further out", () => {
    expect(closesLabel("2026-12-07T00:00:00Z", NOW)).toBe("today");
    expect(closesLabel("2026-12-08T00:00:00Z", NOW)).toBe("tomorrow");
    expect(closesLabel("2026-12-10T00:00:00Z", NOW)).toBe("in 3 days");
    expect(closesLabel("2026-12-21T00:00:00Z", NOW)).toBe("in 14 days");
    expect(closesLabel("2026-12-22T00:00:00Z", NOW)).toBe("Dec 22");
    expect(closesLabel("2027-02-03T00:00:00Z", NOW)).toBe("Feb 3, 2027");
  });

  it("says so when the day passed and the role is still open", () => {
    expect(closesLabel("2026-12-01T00:00:00Z", NOW)).toBe("passed Dec 1");
  });
});

describe("summary counts", () => {
  it("counts only live roles without a quiz", () => {
    expect(isLiveWithoutQuiz(job({}))).toBe(true);
    expect(isLiveWithoutQuiz(job({ status: "draft" }))).toBe(false);
    expect(
      isLiveWithoutQuiz(job({ quiz_config: { enabled: true } as JobOut["quiz_config"] })),
    ).toBe(false);
  });

  it("counts live roles closing today or in the next 7 days", () => {
    expect(closesThisWeek(job({ closes_at: "2026-12-07T00:00:00Z" }), NOW)).toBe(true);
    expect(closesThisWeek(job({ closes_at: "2026-12-14T00:00:00Z" }), NOW)).toBe(true);
    expect(closesThisWeek(job({ closes_at: "2026-12-15T00:00:00Z" }), NOW)).toBe(false);
    expect(closesThisWeek(job({ closes_at: "2026-12-06T00:00:00Z" }), NOW)).toBe(false);
    expect(closesThisWeek(job({ closes_at: null }), NOW)).toBe(false);
    expect(closesThisWeek(job({ status: "closed", closes_at: "2026-12-08T00:00:00Z" }), NOW)).toBe(
      false,
    );
  });
});

describe("sortJobs", () => {
  const jobs = [
    job({ id: "closed", status: "closed", closes_at: "2026-12-01T00:00:00Z" }),
    job({ id: "live-open-ended", published_at: "2026-11-01T00:00:00Z" }),
    job({ id: "draft", status: "draft" }),
    job({ id: "live-late", closes_at: "2026-12-20T00:00:00Z", published_at: "2026-10-01T00:00:00Z" }),
    job({ id: "live-soon", closes_at: "2026-12-09T00:00:00Z", published_at: "2026-12-01T00:00:00Z" }),
  ];
  const ids = (list: JobOut[]) => list.map((item) => item.id);

  it("defaults to live first, then closing soonest, and leaves the input alone", () => {
    expect(ids(sortJobs(jobs, null, null))).toEqual([
      "live-soon",
      "live-late",
      "live-open-ended",
      "draft",
      "closed",
    ]);
    expect(jobs[0].id).toBe("closed");
  });

  it("sorts by closing day with roles that have none last in both directions", () => {
    expect(ids(sortJobs(jobs, { key: "closes", direction: "ascending" }, null)).slice(0, 2)).toEqual([
      "live-soon",
      "live-late",
    ]);
    expect(ids(sortJobs(jobs, { key: "closes", direction: "descending" }, null)).slice(0, 2)).toEqual([
      "live-late",
      "live-soon",
    ]);
  });

  it("sorts by posting date and by applicants, missing values last", () => {
    expect(ids(sortJobs(jobs, { key: "posted", direction: "descending" }, null)).slice(0, 3)).toEqual([
      "live-soon",
      "live-open-ended",
      "live-late",
    ]);
    const counts = { draft: { applications: 0 }, "live-late": { applications: 9 }, closed: { applications: 4 } };
    expect(ids(sortJobs(jobs, { key: "applicants", direction: "descending" }, counts))).toEqual([
      "live-late",
      "closed",
      "draft",
      "live-open-ended",
      "live-soon",
    ]);
    expect(ids(sortJobs(jobs, { key: "applicants", direction: "ascending" }, counts)).slice(0, 3)).toEqual([
      "draft",
      "closed",
      "live-late",
    ]);
  });
});
