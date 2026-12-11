import { describe, expect, it } from "vitest";

import { attemptStateLabel, jobQuizState, jobQuizStateLabel, QUIZ_STATE_COPY } from "./quiz-state";

const config = (enabled: boolean) => ({ enabled }) as never;

describe("quiz state copy", () => {
  it("names one job state per role", () => {
    expect(jobQuizState({ status: "published", quiz_config: config(true) })).toBe("on");
    expect(jobQuizState({ status: "published", quiz_config: config(false) })).toBe("missing");
    expect(jobQuizState({ status: "draft", quiz_config: config(false) })).toBe("off");
    expect(jobQuizState({ status: "closed", quiz_config: config(false) })).toBe("off");
    expect(jobQuizStateLabel({ status: "published", quiz_config: config(false) })).toBe(
      "no quiz yet",
    );
    expect(jobQuizStateLabel({ status: "draft", quiz_config: config(false) })).toBe("quiz off");
    expect(jobQuizStateLabel({ status: "published", quiz_config: config(true) })).toBeNull();
  });

  it("names each attempt status for an applicant", () => {
    expect(attemptStateLabel(null)).toBe("No quiz on this application");
    expect(attemptStateLabel("pending")).toBe("Quiz not started");
    expect(attemptStateLabel("in_progress")).toBe("Quiz in progress");
    expect(attemptStateLabel("completed")).toBe("Quiz finished");
    expect(attemptStateLabel("expired")).toBe("Quiz expired");
    expect(attemptStateLabel("invalidated")).toBe("Quiz invalidated");
  });

  it("keeps job and applicant wording apart and free of long dashes", () => {
    const job = Object.values(QUIZ_STATE_COPY.job);
    const applicant = Object.values(QUIZ_STATE_COPY.applicant);
    expect(job.filter((text) => applicant.includes(text as never))).toEqual([]);
    const all = [...job, ...applicant, ...Object.values(QUIZ_STATE_COPY.legend)];
    for (const text of all) expect(text).not.toMatch(/[–—]/);
    expect(new Set(applicant).size).toBe(applicant.length);
  });
});
