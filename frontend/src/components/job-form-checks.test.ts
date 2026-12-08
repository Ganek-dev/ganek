import { describe, expect, it } from "vitest";

import { fieldErrorsFrom422, jobFieldProblems, todayIso } from "./job-form-checks";

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

describe("jobFieldProblems", () => {
  it("passes a filled form", () => {
    expect(
      jobFieldProblems(
        form({ title: "SRE", salary_min: "1", salary_max: "1", salary_currency: "eur" }),
      ),
    ).toEqual({});
  });

  it("names each problem", () => {
    expect(
      jobFieldProblems(
        form({
          title: " ",
          salary_min: "-1",
          salary_max: "5",
          salary_currency: "E1R",
          quiz_question_count: "21",
          score_line: "100.5",
        }),
      ),
    ).toEqual({
      title: "Add a job title.",
      salary_min: "Enter a whole number, 0 or more.",
      salary_currency: "Use a 3-letter currency code, like EUR or USD.",
      quiz_question_count: "Pick between 1 and 20 questions.",
      score_line: "Enter a whole number from 0 to 100, or leave it empty.",
    });
  });

  it("skips quiz fields that are not on the form", () => {
    expect(jobFieldProblems(form({ title: "SRE" }))).toEqual({});
  });
});

describe("fieldErrorsFrom422", () => {
  it("places top-level fields and keeps the rest as plain text", () => {
    expect(
      fieldErrorsFrom422([
        { loc: ["body", "salary_currency"], msg: "String should have at least 3 characters" },
        { loc: ["body", "quiz_config", "question_count"], msg: "too many" },
        { loc: ["body", "screening_questions", 0, "title"], msg: "Value error, bad prompt" },
      ]),
    ).toEqual({
      fields: {
        salary_currency: "Use a 3-letter currency code, like EUR or USD.",
        quiz_question_count: "Pick between 1 and 20 questions.",
      },
      other: ["bad prompt"],
    });
  });

  it("returns null for a non-list body", () => {
    expect(fieldErrorsFrom422(undefined)).toBeNull();
  });
});

describe("todayIso", () => {
  it("formats the local day", () => {
    expect(todayIso(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});
