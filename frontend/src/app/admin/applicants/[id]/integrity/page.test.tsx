import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  api,
  applications,
  team,
  type ApplicationOut,
  type QuizAnswerReview,
  type QuizResult,
} from "@/lib/api";

import IntegrityReviewPage from "./page";

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "a1" }),
  useSearchParams: () => search,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: { ...original.api, jobs: { ...original.api.jobs, get: vi.fn() } },
    team: { ...original.team, list: vi.fn() },
    applications: {
      get: vi.fn(),
      quizAnswers: vi.fn(),
      reissueQuiz: vi.fn(),
      grantExtraTime: vi.fn(),
      dismissFlags: vi.fn(),
      reopenReview: vi.fn(),
      setStage: vi.fn(),
      list: vi.fn(),
      cvUrl: vi.fn(),
      remind: vi.fn(),
    },
  };
});

const mocked = vi.mocked(applications);
const mockedJobs = vi.mocked(api.jobs);
const mockedTeam = vi.mocked(team);

const REVIEW = {
  decision: "dismissed",
  by_user_id: "u1",
  at: "2026-08-06T10:00:00Z",
};

function reviewedApp(review: Record<string, string> = REVIEW): ApplicationOut {
  return makeApp({
    quiz_attempt: makeAttempt({
      integrity: {
        ...makeAttempt().integrity,
        review: review as typeof REVIEW,
      },
    }),
  });
}

function makeAttempt(overrides: Partial<QuizResult> = {}): QuizResult {
  return {
    status: "completed",
    score: 0.74,
    per_tag_scores: {},
    completed_at: "2026-08-05T19:40:00Z",
    question_ids: ["q1", "q2", "q3"],
    time_multiplier: 1,
    integrity: {
      blur_count: 6,
      blur_total_ms: 41_000,
      paste_count: 0,
      resize_count: 2,
      avg_answer_ms: 12_000,
      flags: [
        {
          code: "tab_hidden",
          summary: "Left the tab 6 times (~41s total)",
          detail: "Most blurs landed right after the stem appeared.",
          question_ids: ["q1"],
        },
      ],
    },
    ...overrides,
  };
}

function makeApp(overrides: Partial<ApplicationOut> = {}): ApplicationOut {
  return {
    id: "a1",
    job_id: "j1",
    candidate: {
      id: "c1",
      name: "Tomas Hruby",
      email: "tomas@x.dev",
      links: {},
    },
    cv_filename: "cv.pdf",
    cv_size: 1000,
    stage_changed_at: "2026-10-20T10:00:00Z",
    message: null,
    stage: "screening",
    source: null,
    quiz_attempt: makeAttempt(),
    created_at: "2026-08-05T18:00:00Z",
    ...overrides,
  } as ApplicationOut;
}

const answers: QuizAnswerReview[] = [
  {
    question_id: "q1",
    prompt_md: "Q1",
    options: {},
    correct_key: "a",
    explanation_md: "",
    tags: [],
    answer_key: "a",
    is_correct: true,
    response_ms: 14_000,
    time_limit_seconds: 25,
    integrity_events: [{ type: "blur", duration_ms: 8000 }],
  },
  {
    question_id: "q2",
    prompt_md: "Q2",
    options: {},
    correct_key: "b",
    explanation_md: "",
    tags: [],
    answer_key: "c",
    is_correct: false,
    response_ms: 9000,
    time_limit_seconds: 25,
    integrity_events: [],
  },
  {
    question_id: "q3",
    prompt_md: "Q3",
    options: {},
    correct_key: "a",
    explanation_md: "",
    tags: [],
    answer_key: "a",
    is_correct: true,
    response_ms: 11_000,
    time_limit_seconds: 25,
    integrity_events: [{ type: "resize", duration_ms: null }],
  },
];

describe("IntegrityReviewPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    search = new URLSearchParams();
    mocked.get.mockResolvedValue(makeApp());
    mocked.quizAnswers.mockResolvedValue(answers);
    mocked.dismissFlags.mockResolvedValue(makeAttempt());
    mocked.reissueQuiz.mockResolvedValue(makeAttempt({ status: "pending" }));
    mocked.grantExtraTime.mockResolvedValue(
      makeAttempt({ status: "pending", time_multiplier: 2 }),
    );
    mocked.reopenReview.mockResolvedValue(makeAttempt());
    mockedTeam.list.mockResolvedValue([
      { id: "u1", email: "ada@x.dev", display_label: "Ada Novak" },
    ] as never);
    mockedJobs.get.mockResolvedValue({
      title: "Backend Engineer (Python)",
    } as never);
  });

  it("renders header, stat cards, timeline, event log, and flag callout", async () => {
    render(<IntegrityReviewPage />);
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Tomas Hruby - Integrity review",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("needs review")).toBeInTheDocument();
    expect(
      await screen.findByText(/Backend Engineer \(Python\) quiz/),
    ).toBeInTheDocument();
    expect(screen.getByText("74")).toBeInTheDocument();
    expect(screen.getByText("Focus lost")).toBeInTheDocument();
    expect(screen.getByText("Window resized")).toBeInTheDocument();
    expect(screen.getByText("Time away from quiz window")).toBeInTheDocument();
    expect(screen.getByText("6")).toBeInTheDocument();
    expect(screen.getByText("0:41")).toBeInTheDocument();
    expect(await screen.findByText("Session timeline")).toBeInTheDocument();
    expect(screen.getByText("Event log")).toBeInTheDocument();
    const log = screen.getByText("Event log").closest("div") as HTMLElement;
    expect(within(log).getByText("focus lost")).toBeInTheDocument();
    expect(within(log).getByText("8s away of 25s limit")).toBeInTheDocument();
    // the flag card is rendered from the code and the counters, in serve order
    expect(
      screen.getByText("Focus lost 6 times (about 41s away)"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /The quiz window lost focus 6 times, for about 41s in total.*\(Q1\)/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/A notification or system dialog/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/See in the event log how long/),
    ).toBeInTheDocument();
    // the prose frozen on the attempt stays stored, but is not shown
    expect(
      screen.queryByText("Left the tab 6 times (~41s total)"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Most blurs landed right after the stem appeared."),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("How to read this")).not.toBeInTheDocument();
  });

  it("reads each event against the question's limit and says what happened next", async () => {
    mocked.quizAnswers.mockResolvedValue([
      {
        ...answers[0],
        integrity_events: [{ type: "blur", duration_ms: 27_000 }],
      },
      {
        ...answers[1],
        answer_key: null,
        response_ms: null,
        integrity_events: [{ type: "blur", duration_ms: 6000 }],
      },
      {
        ...answers[2],
        integrity_events: [{ type: "paste", duration_ms: null }],
      },
    ]);
    const { container } = render(<IntegrityReviewPage />);
    await screen.findByText("Event log");
    const row = (question: number) =>
      container.querySelector(
        `[data-event-question="${question}"]`,
      ) as HTMLElement;
    // time away against the limit, and the answered-after marker
    expect(
      within(row(1)).getByText("27s away of 25s limit"),
    ).toBeInTheDocument();
    expect(
      within(row(1)).getByText(
        "answered after returning, 14s into the question",
      ),
    ).toBeInTheDocument();
    // longer away than the whole answer: it began on an earlier screen
    expect(
      within(row(1)).getByText(
        "the time away began before this question appeared",
      ),
    ).toBeInTheDocument();
    expect(
      within(row(2)).getByText("6s away of 25s limit"),
    ).toBeInTheDocument();
    expect(
      within(row(2)).getByText("no answer after returning - time ran out"),
    ).toBeInTheDocument();
    expect(within(row(3)).getByText("paste")).toBeInTheDocument();
    expect(
      within(row(3)).getByText("answered in 11s of 25s limit"),
    ).toBeInTheDocument();
    // each row opens that answer in the applicant panel
    expect(
      within(row(3)).getByRole("link", {
        name: "Q3: open this answer in the applicant panel",
      }),
    ).toHaveAttribute("href", "/admin/applicants?selected=a1&answer=3");
  });

  it("marks the timeline with a glyph per event kind, a limit line and a text summary", async () => {
    mocked.quizAnswers.mockResolvedValue([
      answers[0],
      {
        ...answers[1],
        response_ms: 2000,
        integrity_events: [{ type: "paste", duration_ms: null }],
      },
      answers[2],
    ]);
    const { container } = render(<IntegrityReviewPage />);
    await screen.findByText("Session timeline");
    const marks = (question: number) =>
      [
        ...container.querySelectorAll(
          `[data-timeline-question="${question}"] [data-mark]`,
        ),
      ].map((mark) => mark.getAttribute("data-mark"));
    expect(marks(1)).toEqual(["blur"]);
    expect(marks(2)).toEqual(["paste", "fast"]);
    expect(marks(3)).toEqual(["resize"]);
    expect(container.querySelectorAll("[data-limit-line]")).toHaveLength(3);
    // the same facts as text, for a reader who cannot see the picture
    const summary = screen.getByRole("list", {
      name: "Session timeline as text",
    });
    expect(
      within(summary)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      "Q1: answered in 14s of 25s limit; focus lost once (8s away)",
      "Q2: answered in 2s of 25s limit; paste recorded once; answered in under 3s",
      "Q3: answered in 11s of 25s limit; window resized once",
    ]);
    // nothing lives only in a tooltip
    expect(container.querySelector("[title]")).toBeNull();
  });

  it("leads with the flags and puts the non-zero counters first", async () => {
    mocked.get.mockResolvedValue(
      makeApp({
        quiz_attempt: makeAttempt({
          integrity: {
            blur_count: 0,
            blur_total_ms: 0,
            paste_count: 2,
            resize_count: 0,
            flags: [
              {
                code: "paste",
                summary: "s",
                detail: "d",
                question_ids: ["q3", "q1"],
              },
            ],
          },
        }),
      }),
    );
    const { container } = render(<IntegrityReviewPage />);
    await screen.findByText("Session timeline");
    const flag = container.querySelector('[data-flag="paste"]') as HTMLElement;
    expect(flag).toHaveTextContent("2 pastes recorded");
    expect(flag).toHaveTextContent("Affected questions: Q1, Q3");
    const counters = screen.getByLabelText("Recorded in this attempt");
    expect(
      flag.compareDocumentPosition(counters) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      within(counters)
        .getAllByRole("term")
        .map((term) => term.textContent),
    ).toEqual([
      "Paste events",
      "Focus lost",
      "Time away from quiz window",
      "Window resized",
    ]);
  });

  it("falls back to the stored text for a flag code it has no renderer for", async () => {
    mocked.get.mockResolvedValue(
      makeApp({
        quiz_attempt: makeAttempt({
          integrity: {
            flags: [
              {
                code: "future_code",
                summary: "Stored summary",
                detail: "Stored detail.",
                question_ids: [],
              },
            ],
          },
        }),
      }),
    );
    render(<IntegrityReviewPage />);
    expect(await screen.findByText("Stored summary")).toBeInTheDocument();
    expect(screen.getByText("Stored detail.")).toBeInTheDocument();
  });

  it("marks reviewed from a dialog, with the optional note", async () => {
    render(<IntegrityReviewPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Mark reviewed - no concern" }),
    );
    expect(mocked.dismissFlags).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", {
      name: "Mark as reviewed - no concern?",
    });
    expect(
      within(dialog).getByRole("button", { name: "Cancel" }),
    ).toHaveFocus();
    await userEvent.type(
      within(dialog).getByLabelText("Note (optional)"),
      " shared screen ",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Mark reviewed" }),
    );
    await waitFor(() =>
      expect(mocked.dismissFlags).toHaveBeenCalledWith("a1", "shared screen"),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Marked as reviewed - no concern",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("says a clean attempt has no flags and offers no decision", async () => {
    mocked.get.mockResolvedValue(
      makeApp({
        quiz_attempt: makeAttempt({ integrity: { blur_count: 0, flags: [] } }),
      }),
    );
    render(<IntegrityReviewPage />);
    expect(
      await screen.findByText("No integrity flags on this attempt"),
    ).toBeInTheDocument();
    expect(await screen.findByText("Session timeline")).toBeInTheDocument();
    // the counters stay: a clean attempt can still have a resize or two
    expect(
      screen.getByLabelText("Recorded in this attempt"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Decision")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Mark reviewed/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Reopen review" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Invalidate & re-invite" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("needs review")).not.toBeInTheDocument();
  });

  it("keeps the re-invite on a clean attempt when the candidate asked for a new link", async () => {
    mocked.get.mockResolvedValue(
      makeApp({
        quiz_attempt: makeAttempt({
          integrity: {
            flags: [],
            reissue_requested: { at: "2026-08-06T09:00:00Z", count: 1 },
          },
        }),
      }),
    );
    render(<IntegrityReviewPage />);
    expect(
      await screen.findByRole("button", { name: "Invalidate & re-invite" }),
    ).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: /Mark reviewed/ }),
    ).not.toBeInTheDocument();
  });

  it("says in plain words that the review did not load, and retries", async () => {
    mocked.get.mockRejectedValueOnce(
      new Error("relation applications does not exist"),
    );
    const { container } = render(<IntegrityReviewPage />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't load this quiz review");
    expect(screen.queryByText(/relation applications/)).not.toBeInTheDocument();
    // not a skeleton that pulses forever
    expect(container.querySelector("[aria-busy]")).toBeNull();
    expect(container.querySelector(".animate-pulse")).toBeNull();
    expect(
      screen.getByRole("link", { name: "Back to applicants" }),
    ).toHaveAttribute("href", "/admin/applicants?selected=a1");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText(/Tomas Hruby/)).toBeInTheDocument();
    expect(mocked.get).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByText("Couldn't load this quiz review"),
    ).not.toBeInTheDocument();
  });

  it("says the answers did not load instead of looking clean, and retries them", async () => {
    mocked.quizAnswers.mockRejectedValueOnce(new Error("500 upstream timeout"));
    render(<IntegrityReviewPage />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Couldn't load the answers for this attempt, so the session timeline and event log are missing.",
    );
    expect(screen.queryByText(/upstream timeout/)).not.toBeInTheDocument();
    expect(screen.queryByText("Session timeline")).not.toBeInTheDocument();
    // the rest of the review is still there
    expect(screen.getByText(/Tomas Hruby/)).toBeInTheDocument();
    expect(
      screen.getByText("Focus lost 6 times (about 41s away)"),
    ).toBeInTheDocument();
    await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Session timeline")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows one state line for a pending quiz, without counters or decisions", async () => {
    mocked.get.mockResolvedValue(
      makeApp({
        quiz_attempt: makeAttempt({
          status: "pending",
          score: null,
          completed_at: null,
          integrity: {},
        }),
      }),
    );
    render(<IntegrityReviewPage />);
    expect(
      await screen.findByText("Quiz not started - nothing recorded yet"),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText("Recorded in this attempt"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("0:00")).not.toBeInTheDocument();
    expect(screen.queryByText("Decision")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Invalidate & re-invite" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("No integrity flags on this attempt"),
    ).not.toBeInTheDocument();
    // extra time is granted before the quiz starts: that card stays
    expect(screen.getByLabelText("Extra time")).toBeInTheDocument();
    expect(mocked.quizAnswers).not.toHaveBeenCalled();
  });

  it("shows one state line while the quiz is in progress", async () => {
    mocked.get.mockResolvedValue(
      makeApp({
        quiz_attempt: makeAttempt({
          status: "in_progress",
          score: null,
          completed_at: null,
          integrity: {},
        }),
      }),
    );
    render(<IntegrityReviewPage />);
    expect(
      await screen.findByText(
        "Quiz in progress - nothing to review until it is finished",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText("Recorded in this attempt"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Decision")).not.toBeInTheDocument();
  });

  it("never prints the server's message when an action fails", async () => {
    mocked.reopenReview.mockRejectedValue(
      new Error("IntegrityError: duplicate key"),
    );
    mocked.get.mockResolvedValue(reviewedApp());
    render(<IntegrityReviewPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Reopen review" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That didn't go through. Nothing was changed - try again.",
    );
    expect(screen.queryByText(/duplicate key/)).not.toBeInTheDocument();
  });

  it("shows who reviewed and when, with the note, instead of needs-review", async () => {
    mocked.get.mockResolvedValue(
      reviewedApp({ ...REVIEW, note: "shared screen in a call" }),
    );
    render(<IntegrityReviewPage />);
    expect(await screen.findByText("reviewed")).toBeInTheDocument();
    expect(screen.queryByText("needs review")).not.toBeInTheDocument();
    expect(
      await screen.findByText(
        /Reviewed by Ada Novak on Aug 6, .* - no concern\./,
      ),
    ).toHaveTextContent("Note: shared screen in a call");
    expect(
      screen.queryByRole("button", { name: /Mark reviewed/ }),
    ).not.toBeInTheDocument();
  });

  it("names a reviewer who left as a former teammate, and none when the team fails", async () => {
    mocked.get.mockResolvedValue(
      reviewedApp({ ...REVIEW, by_user_id: "gone" }),
    );
    const { unmount } = render(<IntegrityReviewPage />);
    expect(
      await screen.findByText(/Reviewed by a former teammate on Aug 6/),
    ).toBeInTheDocument();
    unmount();

    mockedTeam.list.mockRejectedValue(new Error("offline"));
    render(<IntegrityReviewPage />);
    expect(
      await screen.findByText(/Reviewed on Aug 6, .* - no concern\./),
    ).toBeInTheDocument();
  });

  it("reopens a review", async () => {
    mocked.get.mockResolvedValue(reviewedApp());
    render(<IntegrityReviewPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Reopen review" }),
    );
    await waitFor(() => expect(mocked.reopenReview).toHaveBeenCalledWith("a1"));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Review reopened",
    );
  });

  it("re-invites only after confirming in the dialog", async () => {
    render(<IntegrityReviewPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Invalidate & re-invite" }),
    );
    expect(mocked.reissueQuiz).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", {
      name: "Invalidate this attempt and re-invite?",
    });
    expect(dialog).toHaveTextContent("tomas@x.dev");
    expect(
      within(dialog).getByRole("button", { name: "Cancel" }),
    ).toHaveFocus();
    await userEvent.click(
      within(dialog).getByRole("button", {
        name: "Invalidate and email a fresh quiz",
      }),
    );
    await waitFor(() => expect(mocked.reissueQuiz).toHaveBeenCalledWith("a1"));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Fresh quiz sent to tomas@x.dev",
    );
  });

  it("closes the confirm on Escape and on Cancel without acting", async () => {
    render(<IntegrityReviewPage />);
    const opener = await screen.findByRole("button", {
      name: "Invalidate & re-invite",
    });
    await userEvent.click(opener);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(opener);
    // focus starts on Cancel, so Enter right after opening backs out
    await userEvent.keyboard("{Enter}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mocked.reissueQuiz).not.toHaveBeenCalled();
  });

  it("calls the endpoint once on a double Enter", async () => {
    let finish: (value: QuizResult) => void = () => {};
    mocked.reissueQuiz.mockReturnValue(
      new Promise<QuizResult>((resolve) => {
        finish = resolve;
      }),
    );
    render(<IntegrityReviewPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Invalidate & re-invite" }),
    );
    screen
      .getByRole("button", { name: "Invalidate and email a fresh quiz" })
      .focus();
    await userEvent.keyboard("{Enter}{Enter}");
    expect(mocked.reissueQuiz).toHaveBeenCalledTimes(1);
    // the request is still running: nothing on the page can start a second one
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Invalidate & re-invite" }),
    ).toBeDisabled();
    finish(makeAttempt({ status: "pending" }));
    expect(await screen.findByRole("status")).toBeInTheDocument();
  });

  it("has no Reject button, only a link to the applicant panel", async () => {
    render(<IntegrityReviewPage />);
    expect(
      await screen.findByRole("link", {
        name: "Reject from the applicant panel",
      }),
    ).toHaveAttribute("href", "/admin/applicants?selected=a1");
    expect(
      screen.queryByRole("button", { name: /reject/i }),
    ).not.toBeInTheDocument();
    expect(mocked.setStage).not.toHaveBeenCalled();
  });

  it("grants extra time only after an explicit confirm", async () => {
    render(<IntegrityReviewPage />);
    await userEvent.selectOptions(
      await screen.findByLabelText("Extra time"),
      "2",
    );
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(mocked.grantExtraTime).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", {
        name: "Confirm - give 2x time and email the candidate",
      }),
    );
    await waitFor(() =>
      expect(mocked.grantExtraTime).toHaveBeenCalledWith("a1", 2),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Extra time set to 2x, invite sent to tomas@x.dev",
    );
  });

  it("has one heading outline: the h1 names the candidate, card titles are h2", async () => {
    const { container } = render(<IntegrityReviewPage />);
    await screen.findByRole("heading", { level: 2, name: "Event log" });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(
      screen
        .getAllByRole("heading")
        .map((heading) => [heading.tagName, heading.textContent]),
    ).toEqual([
      ["H1", "Tomas Hruby - Integrity review"],
      ["H2", "Focus lost 6 times (about 41s away)Affected questions: Q1"],
      ["H2", "Session timeline"],
      ["H2", "Event log"],
      ["H2", "Decision"],
      ["H2", "Extra time"],
    ]);
    // the admin focus ring scope is on the root
    expect(container.firstElementChild).toHaveClass("admin-focus");
  });

  it("uses neutral tones: no amber or emerald, no side-tab on a flag", async () => {
    const { container, unmount } = render(<IntegrityReviewPage />);
    await screen.findByText("needs review");
    expect(container.innerHTML).not.toMatch(/amber|emerald|bg-warn|border-l-/);
    unmount();
    mocked.get.mockResolvedValue(reviewedApp());
    const second = render(<IntegrityReviewPage />);
    const chip = await screen.findByText("reviewed");
    expect(chip.querySelector("svg")).not.toBeNull();
    expect(second.container.innerHTML).not.toMatch(/amber|border-l-/);
    expect(chip.className).not.toMatch(/emerald/);
  });

  it("links back to the same applicant and keeps the list filters", async () => {
    search = new URLSearchParams("stage=screening&flagged=true&q=tom&answer=2");
    render(<IntegrityReviewPage />);
    expect(
      await screen.findByRole("link", { name: "Applicants" }),
    ).toHaveAttribute(
      "href",
      "/admin/applicants?stage=screening&q=tom&flagged=true&selected=a1",
    );
    expect(
      screen.getByRole("link", { name: "Reject from the applicant panel" }),
    ).toHaveAttribute(
      "href",
      "/admin/applicants?stage=screening&q=tom&flagged=true&selected=a1",
    );
    expect(
      screen.getByRole("link", {
        name: "Q3: open this answer in the applicant panel",
      }),
    ).toHaveAttribute(
      "href",
      "/admin/applicants?stage=screening&q=tom&flagged=true&selected=a1&answer=3",
    );
  });

  it("links back to the applicant when there are no filters", async () => {
    render(<IntegrityReviewPage />);
    expect(
      await screen.findByRole("link", { name: "Applicants" }),
    ).toHaveAttribute("href", "/admin/applicants?selected=a1");
  });

  it("puts extra time after the decision and shows Save only on a change", async () => {
    render(<IntegrityReviewPage />);
    const decision = await screen.findByRole("heading", { name: "Decision" });
    const extra = screen.getByRole("heading", { name: "Extra time" });
    expect(
      decision.compareDocumentPosition(extra) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // nobody is said to have asked when nobody did
    expect(screen.queryByText(/the candidate asked/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: /extra time/i }),
    ).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Extra time"), "1.5");
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Extra time"), "1");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("keeps the skeleton until the job title and answers are in, so nothing shifts", async () => {
    let release: (list: QuizAnswerReview[]) => void = () => {};
    mocked.quizAnswers.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const { container } = render(<IntegrityReviewPage />);
    await waitFor(() => expect(mockedJobs.get).toHaveBeenCalled());
    expect(container.querySelector("[aria-busy]")).not.toBeNull();
    expect(screen.queryByRole("heading")).toBeNull();
    release(answers);
    expect(
      await screen.findByRole("heading", { name: "Session timeline" }),
    ).toBeInTheDocument();
    expect(container.querySelector("[aria-busy]")).toBeNull();
  });

  it("shows the granted extra time as a chip and preselects it", async () => {
    mocked.get.mockResolvedValue(
      makeApp({
        quiz_attempt: makeAttempt({
          time_multiplier: 1.5,
          integrity: {
            accommodation: {
              time_multiplier: 1.5,
              by_user_id: "u1",
              at: "2026-08-06T10:00:00Z",
            },
          },
        }),
      }),
    );
    render(<IntegrityReviewPage />);
    expect(await screen.findByText("extra time 1.5x")).toBeInTheDocument();
    expect(screen.getByLabelText("Extra time")).toHaveValue("1.5");
  });

  it("surfaces a candidate's extra-time request until it is granted", async () => {
    const request = { at: "2026-08-06T09:00:00Z", count: 1 };
    mocked.get.mockResolvedValue(
      makeApp({
        quiz_attempt: makeAttempt({
          integrity: { extra_time_requested: request },
        }),
      }),
    );
    const { unmount } = render(<IntegrityReviewPage />);
    expect(
      await screen.findByText("candidate asked for extra time"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/asked for extra time from the assessment intro/),
    ).toBeInTheDocument();
    unmount();

    mocked.get.mockResolvedValue(
      makeApp({
        quiz_attempt: makeAttempt({
          time_multiplier: 2,
          integrity: {
            extra_time_requested: request,
            accommodation: {
              time_multiplier: 2,
              by_user_id: "u1",
              at: "2026-08-06T10:00:00Z",
            },
          },
        }),
      }),
    );
    render(<IntegrityReviewPage />);
    expect(await screen.findByText("extra time 2x")).toBeInTheDocument();
    expect(screen.queryByText("candidate asked for extra time")).toBeNull();
  });

  it("shows re-issue provenance chips on a re-issued attempt", async () => {
    mocked.get.mockResolvedValue(
      makeApp({
        quiz_attempt: makeAttempt({
          status: "pending",
          score: null,
          completed_at: null,
          integrity: {
            reissue: {
              from_attempt_id: "old",
              reason: "expired",
              mode: "auto",
              by_user_id: null,
              at: "2026-08-06T10:00:00Z",
            },
            reissue_requested: undefined,
          },
        }),
      }),
    );
    render(<IntegrityReviewPage />);
    expect(
      await screen.findByText("re-issued (link expired, auto)"),
    ).toBeInTheDocument();
    expect(mocked.quizAnswers).not.toHaveBeenCalled();
  });
});
