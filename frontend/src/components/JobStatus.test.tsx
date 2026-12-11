import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { JobOut } from "@/lib/api";
import { AssessmentChip, quizSummary, StatusPill } from "./JobStatus";

const quiz = (over: Partial<JobOut["quiz_config"]> = {}): JobOut["quiz_config"] => ({
  enabled: true,
  tags: null,
  question_count: 5,
  include_company_questions: true,
  time_limit_seconds: 20,
  difficulties: null,
  exclude_ids: [],
  questionnaire_id: null,
  ...over,
});

const job = (status: JobOut["status"], config: JobOut["quiz_config"]) =>
  ({ status, quiz_config: config }) as JobOut;

describe("StatusPill", () => {
  it("says Open for a published job, never the raw enum", () => {
    render(<StatusPill status="published" />);
    expect(screen.getByText("Open")).toBeInTheDocument();
    expect(screen.queryByText("published")).not.toBeInTheDocument();
  });

  it("says Draft for a draft job", () => {
    render(<StatusPill status="draft" />);
    expect(screen.getByText("Draft")).toBeInTheDocument();
  });

  it("renders Closed in a neutral tone, not amber", () => {
    render(<StatusPill status="closed" />);
    const pill = screen.getByText("Closed");
    expect(pill.className).toContain("text-g500");
    expect(pill.className).not.toMatch(/amber|warn/);
  });
});

describe("AssessmentChip", () => {
  it("spells out the question count and time per question", () => {
    render(<AssessmentChip job={job("published", quiz())} />);
    expect(screen.getByText("5 questions · 20s each")).toBeInTheDocument();
  });

  it("uses the singular for one question and plain words for bank timing", () => {
    expect(quizSummary(quiz({ question_count: 1, time_limit_seconds: null }))).toBe(
      "1 question · timed per question",
    );
  });

  it("keeps the warn tone for an open role with no quiz yet", () => {
    render(<AssessmentChip job={job("published", quiz({ enabled: false }))} />);
    expect(screen.getByText("no quiz yet").className).toMatch(/bg-warn-soft/);
  });

  it("says quiz off for a draft or closed role without a quiz", () => {
    render(<AssessmentChip job={job("closed", quiz({ enabled: false }))} />);
    const chip = screen.getByText("quiz off");
    expect(chip.className).not.toMatch(/amber|warn/);
  });
});
