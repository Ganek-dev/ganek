import { describe, expect, it } from "vitest";

import type { QuestionOut, ResolvedQuestion } from "@/lib/api";

import { dominantTag, filterCompanyQuestions, skipReason } from "./questionnaire-library";

function own(overrides: Partial<QuestionOut>): QuestionOut {
  return {
    id: "3f0a1b2c-4d5e-4f60-8a7b-9c0d1e2f3a4b",
    prompt_md: "Which step comes first?",
    options: { a: "A", b: "B" },
    correct_key: "a",
    explanation_md: "",
    tags: ["python"],
    difficulty: 3,
    time_limit_seconds: 30,
    status: "active",
    created_at: "2026-07-25T10:00:00Z",
    answered: false,
    ...overrides,
  };
}

describe("dominantTag", () => {
  it("is null for an empty set", () => {
    expect(dominantTag([])).toBeNull();
  });
  it("picks the most common tag, first seen on a tie", () => {
    expect(
      dominantTag([{ tags: ["python", "sql"] }, { tags: ["sql"] }, { tags: ["python", "sql"] }]),
    ).toBe("sql");
    expect(dominantTag([{ tags: ["javascript"] }, { tags: ["python"] }])).toBe("javascript");
  });
});

describe("filterCompanyQuestions", () => {
  const rows = [
    own({ id: "a", tags: ["python", "devops"], difficulty: 3 }),
    own({ id: "b", prompt_md: "SQL joins", tags: ["sql"], difficulty: 1 }),
    own({ id: "c", status: "retired" }),
  ];
  const none = { tag: "", difficulty: "" as const, q: "" };

  it("never offers retired questions", () => {
    expect(filterCompanyQuestions(rows, none).map((r) => r.id)).toEqual(["a", "b"]);
  });
  it("filters by tag and difficulty", () => {
    expect(filterCompanyQuestions(rows, { ...none, tag: "sql" }).map((r) => r.id)).toEqual(["b"]);
    expect(filterCompanyQuestions(rows, { ...none, difficulty: 3 }).map((r) => r.id)).toEqual(["a"]);
  });
  it("searches the prompt case-insensitively, like the bank", () => {
    expect(filterCompanyQuestions(rows, { ...none, q: "  JOINS " }).map((r) => r.id)).toEqual(["b"]);
    expect(filterCompanyQuestions(rows, { ...none, q: "devops" })).toEqual([]);
  });
});

describe("skipReason", () => {
  const served: ResolvedQuestion = {
    id: "py-gil-1",
    prompt_md: "What does the GIL prevent?",
    tags: ["python"],
    difficulty: 2,
    time_limit_seconds: 15,
    source: "seed",
    status: "active",
    blocked: false,
  };

  it("is null for an active, visible, unblocked question", () => {
    expect(skipReason(served)).toBeNull();
  });

  it("names why the quiz will skip a ref", () => {
    expect(skipReason(null)).toBe("not visible to this workspace");
    expect(skipReason({ ...served, status: "retired" })).toBe("retired");
    expect(skipReason({ ...served, blocked: true })).toBe("blocked company-wide");
  });
});
