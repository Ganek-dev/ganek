import { describe, expect, it } from "vitest";

import { parseFilters, DEFAULT_FILTERS } from "@/lib/applicant-filters";
import {
  NEW_THIS_WEEK_HREF,
  OVERDUE_HREF,
  WAITING_ON_YOU_HREF,
  applicantHref,
  newApplicantsHref,
} from "@/lib/dashboard-links";

function filtersOf(href: string) {
  const [path, qs = ""] = href.split("?");
  expect(path).toBe("/admin/applicants");
  return parseFilters(new URLSearchParams(qs));
}

describe("dashboard links", () => {
  it("opens a job's new applicants", () => {
    expect(newApplicantsHref("j1")).toBe("/admin/applicants?job=j1&stage=new");
  });

  it("opens one applicant in the list", () => {
    expect(applicantHref("a1")).toBe("/admin/applicants?selected=a1");
  });

  it("carries only filters the applicants list understands", () => {
    expect(filtersOf(WAITING_ON_YOU_HREF)).toEqual({ ...DEFAULT_FILTERS, waiting: "team" });
    expect(filtersOf(OVERDUE_HREF)).toEqual({
      ...DEFAULT_FILTERS,
      waiting: "team",
      sort: "stage_age_desc",
    });
    expect(filtersOf(NEW_THIS_WEEK_HREF)).toEqual({ ...DEFAULT_FILTERS, days: 7 });
  });
});
