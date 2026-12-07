import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api, type JobOut, type QuizPreview } from "@/lib/api";

import { QuizPreviewPanel } from "./QuizPreviewPanel";

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: {
      ...original.api,
      jobs: { ...original.api.jobs, quizPreview: vi.fn(), get: vi.fn(), update: vi.fn() },
    },
  };
});

const mockedJobs = vi.mocked(api.jobs);

const JOB_ID = "11111111-1111-1111-1111-111111111111";

const preview: QuizPreview = {
  enabled: true,
  tags: ["python"],
  question_count: 2,
  time_limit_seconds: 25,
  difficulties: [],
  pool: [
    {
      id: "py-gil-1",
      source: "seed",
      tags: ["python"],
      difficulty: 3,
      prompt_md: "What does the GIL prevent?",
      options: { a: "Parallel bytecode", b: "IO", c: "Imports", d: "GC" },
      correct_key: "a",
      excluded: false,
      blocked: false,
    },
    {
      id: "py-dec-1",
      source: "seed",
      tags: ["python"],
      difficulty: 1,
      prompt_md: "What does @property do?",
      options: { a: "Getter", b: "Setter", c: "Deleter", d: "Nothing" },
      correct_key: "a",
      excluded: false,
      blocked: true,
    },
  ],
  eligible_count: 1,
  eligible_by_tag: { python: 1 },
  sample_question_ids: ["py-gil-1"],
};

const job = {
  id: JOB_ID,
  quiz_config: {
    enabled: true,
    tags: ["python"],
    question_count: 2,
    include_company_questions: true,
    time_limit_seconds: 25,
    difficulties: null,
    exclude_ids: [],
    questionnaire_id: null,
  },
} as unknown as JobOut;

describe("QuizPreviewPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedJobs.quizPreview.mockResolvedValue(preview);
    mockedJobs.get.mockResolvedValue(job);
    mockedJobs.update.mockResolvedValue(job);
  });

  it("shows the sample, pool stats, and timer", async () => {
    render(<QuizPreviewPanel jobId={JOB_ID} />);
    expect(await screen.findByText("What does the GIL prevent?")).toBeInTheDocument();
    expect(screen.getByText(/1 eligible question/)).toBeInTheDocument();
    expect(screen.getByText(/python: 1/)).toBeInTheDocument();
    expect(screen.getByText(/25s per question/)).toBeInTheDocument();
    // sample view hides the blocked question; pool view shows it
    expect(screen.queryByText("What does @property do?")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Show pool/ }));
    expect(screen.getByText("What does @property do?")).toBeInTheDocument();
    expect(screen.getByText("blocked company-wide")).toBeInTheDocument();
  });

  it("renders prompts and options as markdown: a code span, not backticks", async () => {
    mockedJobs.quizPreview.mockResolvedValue({
      ...preview,
      pool: [
        {
          ...preview.pool[0],
          prompt_md: "What does `len([])` return?",
          options: { a: "`0`", b: "`None`", c: "`[]`", d: "It raises `TypeError`" },
        },
      ],
    });
    const { container } = render(<QuizPreviewPanel jobId={JOB_ID} />);
    const prompt = await screen.findByText(/What does/);
    expect(within(prompt).getByText("len([])").tagName).toBe("CODE");
    expect(screen.getByText("TypeError").tagName).toBe("CODE");
    expect(container.textContent).not.toContain("`");
    // code wraps inside its box (the .quiz-preview code rule breaks anywhere)
    expect(container.querySelector("section")).toHaveClass("quiz-preview");
    expect(prompt).toHaveClass("min-w-0", "[overflow-wrap:anywhere]");
  });

  it("marks the correct answer with an icon and text, never a glyph", async () => {
    const { container } = render(<QuizPreviewPanel jobId={JOB_ID} />);
    const correct = (await screen.findByText(/Parallel bytecode/)).closest("li")!;
    expect(within(correct).getByText("(correct)")).toBeInTheDocument();
    expect(correct.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getAllByText("(correct)")).toHaveLength(1);
    expect(container.textContent).not.toContain("\u2713");
  });

  it("badges an excluded question and offers Include", async () => {
    mockedJobs.quizPreview.mockResolvedValue({
      ...preview,
      pool: [{ ...preview.pool[0], excluded: true }, preview.pool[1]],
    });
    render(<QuizPreviewPanel jobId={JOB_ID} />);
    const item = (await screen.findByText("What does the GIL prevent?")).closest("li")!;
    expect(within(item).getByText("Excluded")).toBeInTheDocument();
    expect(within(item).getByRole("button", { name: "Include" })).toBeInTheDocument();
  });

  it("keeps the frame and title when the quiz is off, and links to Edit", async () => {
    mockedJobs.quizPreview.mockResolvedValue({ ...preview, enabled: false, pool: [] });
    render(<QuizPreviewPanel jobId={JOB_ID} />);
    expect(await screen.findByText(/The quiz is off for this job/)).toBeInTheDocument();
    const heading = screen.getByRole("heading", { name: "Quiz preview" });
    expect(heading.closest("section")).toHaveClass("card");
    expect(screen.getByRole("link", { name: "Turn it on in Edit" })).toHaveAttribute(
      "href",
      `/admin/jobs/${JOB_ID}/edit`,
    );
    expect(screen.queryByText(/enable it above/)).not.toBeInTheDocument();
  });

  it("keeps the frame and title on a load error and retries", async () => {
    mockedJobs.quizPreview.mockRejectedValueOnce(new Error("Server unavailable"));
    render(<QuizPreviewPanel jobId={JOB_ID} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the quiz preview.");
    expect(screen.queryByText(/Server unavailable/)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Quiz preview" }).closest("section")).toHaveClass(
      "card",
    );
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("What does the GIL prevent?")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the questions on screen when an exclude fails", async () => {
    mockedJobs.update.mockRejectedValue(new Error("Could not save"));
    render(<QuizPreviewPanel jobId={JOB_ID} />);
    await screen.findByText("What does the GIL prevent?");
    await userEvent.click(screen.getByRole("button", { name: "Exclude" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save");
    expect(screen.getByText("What does the GIL prevent?")).toBeInTheDocument();
  });

  it("excludes a question via PATCH on the job quiz_config", async () => {
    render(<QuizPreviewPanel jobId={JOB_ID} />);
    await screen.findByText("What does the GIL prevent?");
    await userEvent.click(screen.getByRole("button", { name: "Exclude" }));
    await waitFor(() =>
      expect(mockedJobs.update).toHaveBeenCalledWith(JOB_ID, {
        quiz_config: expect.objectContaining({ exclude_ids: ["py-gil-1"] }),
      }),
    );
  });
});
