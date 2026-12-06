import { describe, expect, it } from "vitest";

import type { IntegrityFlag, QuizIntegrity } from "@/lib/api";
import { describeFlag, type FlagCopy } from "@/lib/integrity-flags";

function flag(code: string, question_ids: string[] = []): IntegrityFlag {
  // the stored prose is the old verdict-leaning text: none of it may surface
  return {
    code,
    summary: "left the tab 2x (~20s)",
    detail: "2 time(s) - usually means external tooling was in play.",
    question_ids,
  };
}

function all(copy: FlagCopy): string {
  return [copy.title, copy.recorded, copy.causes, copy.check].join(" ");
}

const POSITIONS = { qa: 1, qb: 2, qc: 3 };

describe("describeFlag", () => {
  describe("tab_hidden", () => {
    it("says what was recorded, with real plurals and the questions in serve order", () => {
      const integrity: QuizIntegrity = { blur_count: 2, blur_total_ms: 20_400 };
      const copy = describeFlag(flag("tab_hidden", ["qc", "qa"]), {
        integrity,
        positions: POSITIONS,
      })!;
      expect(copy.title).toBe("Focus lost 2 times (about 20s away)");
      expect(copy.recorded).toBe(
        "The quiz window lost focus 2 times, for about 20s in total, while a question was open (Q1, Q3). The browser reports that focus left the quiz window, not where it went.",
      );
      expect(copy.causes).toMatch(/notification/);
      expect(copy.causes).toMatch(/second monitor/);
      expect(copy.causes).toMatch(/IME/);
      expect(copy.causes).toMatch(/password manager/);
      expect(copy.causes).toMatch(/accessibility tool/);
      expect(copy.check).toMatch(/event log/);
    });

    it("uses the singular for one loss of focus", () => {
      const copy = describeFlag(flag("tab_hidden"), {
        integrity: { blur_count: 1, blur_total_ms: 4_000 },
      })!;
      expect(copy.title).toBe("Focus lost 1 time (about 4s away)");
      expect(copy.recorded).toMatch(/lost focus 1 time, for about 4s in total/);
      expect(all(copy)).not.toMatch(/time\(s\)/);
    });

    it("drops the duration and the positions when the attempt has neither", () => {
      const copy = describeFlag(flag("tab_hidden", ["qa"]), {
        integrity: { blur_count: 3 },
      })!;
      expect(copy.title).toBe("Focus lost 3 times");
      expect(copy.recorded).toBe(
        "The quiz window lost focus 3 times, while a question was open. The browser reports that focus left the quiz window, not where it went.",
      );
    });

    it("still reads as a sentence on an old attempt with no counters", () => {
      const copy = describeFlag(flag("tab_hidden"), { integrity: {} })!;
      expect(copy.title).toBe("Focus lost");
      expect(copy.recorded).toMatch(/^The quiz window lost focus while a question was open\./);
    });
  });

  describe("paste", () => {
    it("counts pastes with real plurals and names the questions", () => {
      const copy = describeFlag(flag("paste", ["qb"]), {
        integrity: { paste_count: 3, blur_count: 1 },
        positions: POSITIONS,
      })!;
      expect(copy.title).toBe("3 pastes recorded");
      expect(copy.recorded).toMatch(/^A paste was recorded inside the quiz 3 times \(Q2\)\./);
      expect(copy.recorded).toMatch(/not what was pasted or where it came from/);
      expect(copy.causes).toMatch(/password manager/);
      expect(copy.causes).toMatch(/IME/);
      expect(copy.check).toMatch(/same questions as the time away from the quiz window/);
    });

    it("has no time-away clause when focus was never lost", () => {
      const copy = describeFlag(flag("paste"), { integrity: { paste_count: 1 } })!;
      expect(copy.title).toBe("1 paste recorded");
      expect(copy.recorded).toMatch(/inside the quiz 1 time\./);
      expect(copy.check).toBe(
        "See which questions the pastes fall on. Focus never left the quiz window in this attempt.",
      );
    });
  });

  describe("very_fast", () => {
    it("with 0 blurs carries no focus or tab-switch clause", () => {
      const copy = describeFlag(flag("very_fast", ["qa", "qb"]), {
        integrity: { avg_answer_ms: 1_540, blur_count: 0 },
        positions: POSITIONS,
        scorePercent: 25,
      })!;
      expect(copy.title).toBe("Answered very fast (1.5s on average)");
      expect(copy.recorded).toBe(
        "Every question was answered, in 1.5s on average, close to the minimum time needed to read one. Fastest answers: Q1, Q2.",
      );
      expect(copy.causes).toMatch(/Strong recall/);
      expect(copy.check).toMatch(/next to the score \(25\)/);
      expect(all(copy)).not.toMatch(/focus|tab|window|screen/i);
    });

    it("adds the focus clause only when focus was lost in this attempt", () => {
      const copy = describeFlag(flag("very_fast"), {
        integrity: { avg_answer_ms: 2_000, blur_count: 1 },
        scorePercent: null,
      })!;
      expect(copy.check).toMatch(/Focus was also lost 1 time in this attempt/);
      expect(copy.check).toMatch(/^Read the speed next to the score\. /);
      expect(copy.recorded).not.toMatch(/Fastest answers/);
    });

    it("reads without an average on an attempt that never stored one", () => {
      const copy = describeFlag(flag("very_fast"), { integrity: {} })!;
      expect(copy.title).toBe("Answered very fast");
    });
  });

  it("never shows the stored prose or a verdict for a known code", () => {
    const integrity: QuizIntegrity = {
      blur_count: 2,
      blur_total_ms: 9_000,
      paste_count: 1,
      avg_answer_ms: 1_000,
    };
    for (const code of ["tab_hidden", "paste", "very_fast"]) {
      const text = all(describeFlag(flag(code, ["qa"]), { integrity, positions: POSITIONS })!);
      expect(text).not.toMatch(
        /external tooling|suggests|second screen|consistent with|left the tab|off-screen|guessing|cheat/i,
      );
      // plain "-" only: no em or en dashes in copy
      expect(text).not.toMatch(/[–—]/);
    }
  });

  it("returns null for a code with no renderer", () => {
    expect(describeFlag(flag("future_code"), { integrity: {} })).toBeNull();
  });
});
