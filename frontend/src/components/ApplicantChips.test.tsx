import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { QuizResult, ScreeningAnswer } from "@/lib/api";

import {
  CHIP_TONE,
  FlagChip,
  ScoreChip,
  ScreeningChip,
  StagePill,
  scoreFill,
  scoreLineLabel,
} from "./ApplicantChips";

function quiz(score: number | null, status = "completed"): QuizResult {
  return { status, score } as unknown as QuizResult;
}

function answer(match: boolean | null): ScreeningAnswer {
  return {
    question_id: "sq_0000aa01",
    type: "yes_no",
    prompt: "Permit?",
    options: null,
    preferred: match === null ? null : "yes",
    answer: match === false ? "no" : "yes",
    match,
  };
}

describe("ScreeningChip", () => {
  it("counts the missed preferred answers", () => {
    render(<ScreeningChip answers={[answer(false), answer(null), answer(false), answer(true)]} />);
    expect(screen.getByText("2 mismatches")).toBeInTheDocument();
  });

  it("singularizes one", () => {
    render(<ScreeningChip answers={[answer(false)]} />);
    expect(screen.getByText("1 mismatch")).toBeInTheDocument();
  });

  it("renders nothing when every preferred answer matched or none was set", () => {
    const { container } = render(<ScreeningChip answers={[answer(true), answer(null)]} />);
    expect(container).toBeEmptyDOMElement();
    const empty = render(<ScreeningChip answers={[]} />);
    expect(empty.container).toBeEmptyDOMElement();
  });

  it("shows the muted zero variant on request, only when a preferred answer was compared", () => {
    render(<ScreeningChip answers={[answer(true), answer(null)]} showZero />);
    expect(screen.getByText("No mismatches")).toHaveClass(...CHIP_TONE.muted.chip.split(" "));
    const unset = render(<ScreeningChip answers={[answer(null)]} showZero />);
    expect(unset.container).toBeEmptyDOMElement();
  });
});

describe("ScoreChip", () => {
  it("shows the score as a percentage with an accessible name", () => {
    render(<ScoreChip result={quiz(0.38)} />);
    const chip = screen.getByRole("img", { name: "Quiz score 38%" });
    expect(chip).toHaveTextContent("38%");
  });

  it("takes a bare score where only the number is known", () => {
    render(<ScoreChip score={0.75} />);
    expect(screen.getByRole("img", { name: "Quiz score 75%" })).toHaveTextContent("75%");
  });

  it("paints every score from the same neutral ramp, with no band colours", () => {
    const { container } = render(
      <>
        <ScoreChip result={quiz(0.1)} />
        <ScoreChip result={quiz(0.5)} />
        <ScoreChip result={quiz(0.95)} />
      </>,
    );
    const chips = Array.from(container.querySelectorAll("span"));
    expect(chips).toHaveLength(3);
    for (const chip of chips) {
      expect(chip.className).not.toMatch(/red|amber|emerald|green/);
      expect(chip.className).toContain("text-foreground");
    }
    // one class list for all of them: only the fill density differs
    expect(new Set(chips.map((chip) => chip.className)).size).toBe(1);
  });

  it("deepens the one hue as the score rises, without steps at 40 or 60", () => {
    const mix = (percent: number) => Number(/(\d+)%/.exec(scoreFill(percent))?.[1]);
    expect(scoreFill(50)).toContain("var(--gray-500)");
    expect(mix(0)).toBeLessThan(mix(39));
    expect(mix(39)).toBeLessThan(mix(61));
    expect(mix(61)).toBeLessThan(mix(100));
    expect(mix(40) - mix(39)).toBeLessThanOrEqual(1);
    expect(mix(60) - mix(59)).toBeLessThanOrEqual(1);
    expect(scoreFill(140)).toBe(scoreFill(100));
  });

  it("names the dash when there is no score yet", () => {
    render(<ScoreChip result={null} />);
    expect(screen.getByRole("img", { name: "Quiz not finished" })).toHaveTextContent("-");
    render(<ScoreChip result={quiz(null, "in_progress")} />);
    expect(screen.getAllByRole("img", { name: "Quiz not finished" })).toHaveLength(2);
  });
});

describe("ScoreChip with the job's score line", () => {
  it("draws no marker when the job has no line", () => {
    render(
      <>
        <ScoreChip result={quiz(0.38)} />
        <ScoreChip result={quiz(0.38)} scoreLine={null} />
      </>,
    );
    expect(screen.queryByTestId("score-line-marker")).not.toBeInTheDocument();
    expect(screen.getAllByRole("img", { name: "Quiz score 38%" })).toHaveLength(2);
  });

  it("labels the marker with the line and where the score sits", () => {
    render(<ScoreChip result={quiz(0.38)} scoreLine={70} />);
    const chip = screen.getByRole("img", { name: "Quiz score 38%, below your 70% line" });
    expect(chip).toHaveTextContent("38%");
    expect(screen.getByTestId("score-line-marker")).toHaveTextContent("line 70%");
  });

  it("says at and above in the same words", () => {
    expect(scoreLineLabel(69, 70)).toBe("below your 70% line");
    expect(scoreLineLabel(70, 70)).toBe("at your 70% line");
    expect(scoreLineLabel(71, 70)).toBe("above your 70% line");
    expect(scoreLineLabel(0, 0)).toBe("at your 0% line");
  });

  it("keeps the same neutral look on either side of the line", () => {
    const { container } = render(
      <>
        <ScoreChip result={quiz(0.2)} scoreLine={70} />
        <ScoreChip result={quiz(0.9)} scoreLine={70} />
      </>,
    );
    const chips = Array.from(container.querySelectorAll('[role="img"]'));
    const markers = screen.getAllByTestId("score-line-marker");
    expect(chips[0].className).toBe(chips[1].className);
    expect(markers[0].className).toBe(markers[1].className);
    for (const node of [...chips, ...markers]) {
      expect(node.className).not.toMatch(/red|amber|emerald|green/);
    }
  });

  it("draws no marker while there is no score", () => {
    render(<ScoreChip result={null} scoreLine={70} />);
    expect(screen.getByRole("img", { name: "Quiz not finished" })).toBeInTheDocument();
    expect(screen.queryByTestId("score-line-marker")).not.toBeInTheDocument();
  });
});

describe("FlagChip", () => {
  it("has visible text and pluralises", () => {
    render(<FlagChip count={1} />);
    expect(screen.getByText("1 flag")).toBeVisible();
    render(<FlagChip count={3} />);
    expect(screen.getByText("3 flags")).toBeVisible();
  });

  it("renders nothing without flags", () => {
    const { container } = render(<FlagChip count={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the muted 'No flags' when asked to show zero", () => {
    render(<FlagChip count={0} showZero />);
    expect(screen.getByText("No flags")).toHaveClass(...CHIP_TONE.muted.chip.split(" "));
  });
});

describe("StagePill", () => {
  it("shows rejected in the muted tone, never the red negative one", () => {
    render(<StagePill stage="rejected" />);
    const pill = screen.getByText("Rejected");
    expect(pill.className).toContain(CHIP_TONE.muted.chip);
    expect(pill.className).not.toContain("red");
  });

  it.each([
    ["new", "New"],
    ["screening", "Screening"],
    ["interview", "Interview"],
    ["offer", "Offer"],
    ["hired", "Hired"],
    ["rejected", "Rejected"],
    ["withdrawn", "Withdrawn"],
  ] as const)("labels %s as %s, like the tabs and the Stage menu", (stage, label) => {
    render(<StagePill stage={stage} />);
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.queryByText(stage)).toBeNull();
  });
});
