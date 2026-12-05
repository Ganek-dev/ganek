import { describe, expect, it } from "vitest";

import { answeredSummary, finishedSummary, formatPromisedDay } from "./quiz-progress";

describe("answeredSummary", () => {
  it("keeps the 'N of N answered' line when nothing timed out", () => {
    expect(answeredSummary({ answered: 8, timed_out: 0, total: 8 })).toBe("8 of 8 answered");
  });

  it("lists timed-out questions instead of counting them as answered", () => {
    expect(answeredSummary({ answered: 6, timed_out: 2, total: 8 })).toBe(
      "6 answered, 2 timed out",
    );
  });

  it("handles an attempt where every question timed out", () => {
    expect(answeredSummary({ answered: 0, timed_out: 3, total: 3 })).toBe(
      "0 answered, 3 timed out",
    );
  });
});

describe("finishedSummary", () => {
  it("says all answered in time when nothing timed out", () => {
    expect(finishedSummary({ answered: 8, timed_out: 0, total: 8 })).toBe(
      "8 questions done - all answered in time",
    );
  });

  it("counts answered-in-time without pairing it with the total", () => {
    const line = finishedSummary({ answered: 5, timed_out: 3, total: 8 });
    expect(line).toBe("8 questions done - 5 answered in time");
    expect(line).not.toMatch(/\d+\s*(\/|of)\s*\d+/);
    expect(line).not.toMatch(/timed out/);
  });

  it("leaves out the count when nothing was answered in time", () => {
    expect(finishedSummary({ answered: 0, timed_out: 3, total: 3 })).toBe("3 questions done");
  });

  it("uses the singular for one question", () => {
    expect(finishedSummary({ answered: 1, timed_out: 0, total: 1 })).toBe(
      "1 question done - all answered in time",
    );
  });
});

describe("formatPromisedDay", () => {
  it("reads a server day as that calendar day", () => {
    expect(formatPromisedDay("2026-12-18")).toBe("Friday 18 December");
    expect(formatPromisedDay("2027-01-01")).toBe("Friday 1 January");
  });
});
