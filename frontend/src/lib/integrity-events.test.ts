import { describe, expect, it } from "vitest";

import type { QuizAnswerReview } from "@/lib/api";

import { describeEvent, timelineMarks, timelineSummary } from "./integrity-events";

function answer(overrides: Partial<QuizAnswerReview> = {}): QuizAnswerReview {
  return {
    question_id: "q1",
    prompt_md: "Q",
    options: {},
    correct_key: "a",
    explanation_md: "",
    tags: [],
    answer_key: "a",
    is_correct: true,
    response_ms: 14_000,
    time_limit_seconds: 25,
    integrity_events: [],
    ...overrides,
  };
}

describe("describeEvent", () => {
  it("reads a time away against the limit, with the answered-after marker", () => {
    expect(describeEvent(answer(), { type: "blur", duration_ms: 8000 })).toEqual({
      label: "focus lost",
      away: "8s away of 25s limit",
      outcome: "answered after returning, 14s into the question",
      note: null,
    });
  });

  it("notes a time away that is longer than the whole answer", () => {
    const copy = describeEvent(answer(), { type: "blur", duration_ms: 27_000 });
    expect(copy.away).toBe("27s away of 25s limit");
    expect(copy.note).toBe("the time away began before this question appeared");
  });

  it("says so when no answer came after the return", () => {
    const copy = describeEvent(answer({ answer_key: null, response_ms: null }), {
      type: "blur",
      duration_ms: 6000,
    });
    expect(copy.outcome).toBe("no answer after returning - time ran out");
    expect(copy.note).toBeNull();
  });

  it("gives a paste or resize the answer time against the limit, and no time away", () => {
    expect(describeEvent(answer(), { type: "paste", duration_ms: null })).toEqual({
      label: "paste",
      away: null,
      outcome: "answered in 14s of 25s limit",
      note: null,
    });
    expect(
      describeEvent(answer({ answer_key: null, response_ms: null }), {
        type: "resize",
        duration_ms: null,
      }).outcome,
    ).toBe("no answer - time ran out (25s limit)");
    // a zero-length blur has nothing to read against the limit
    expect(describeEvent(answer(), { type: "blur", duration_ms: 0 }).away).toBeNull();
  });

  it("keeps an unknown event type readable", () => {
    expect(describeEvent(answer(), { type: "future", duration_ms: null }).label).toBe("future");
  });
});

describe("timeline", () => {
  it("marks each kind of event once, and a fast answer", () => {
    expect(
      timelineMarks(
        answer({
          response_ms: 2900,
          integrity_events: [
            { type: "resize", duration_ms: null },
            { type: "blur", duration_ms: 1000 },
            { type: "blur", duration_ms: 2000 },
          ],
        }),
      ),
    ).toEqual(["blur", "resize", "fast"]);
    expect(timelineMarks(answer({ response_ms: 3000 }))).toEqual([]);
    // a timed-out question was not answered fast
    expect(timelineMarks(answer({ answer_key: null, response_ms: null }))).toEqual([]);
  });

  it("summarises a question as one sentence", () => {
    expect(
      timelineSummary(
        answer({
          integrity_events: [
            { type: "blur", duration_ms: 12_000 },
            { type: "blur", duration_ms: 15_000 },
            { type: "paste", duration_ms: null },
          ],
        }),
        5,
      ),
    ).toBe(
      "Q5: answered in 14s of 25s limit; focus lost 2 times (27s away); paste recorded once",
    );
    expect(timelineSummary(answer({ answer_key: null, response_ms: null }), 2)).toBe(
      "Q2: no answer, time ran out (25s limit)",
    );
  });
});
