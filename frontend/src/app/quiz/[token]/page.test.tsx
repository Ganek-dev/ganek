import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  publicQuiz,
  type PracticeQuestion,
  type QuizQuestion,
  type QuizState,
} from "@/lib/api";

import QuizPage from "./page";

vi.mock("next/navigation", () => ({
  useParams: () => ({ token: "tok-123" }),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    publicQuiz: {
      state: vi.fn(),
      next: vi.fn(),
      answer: vi.fn(),
      events: vi.fn(),
      practice: vi.fn(),
      requestReissue: vi.fn(),
      requestExtraTime: vi.fn(),
    },
  };
});

const mocked = vi.mocked(publicQuiz);

const question: QuizQuestion = {
  id: "py-gil-1",
  prompt_md: "What does the GIL prevent?",
  options: [
    { key: "c", text_md: "Any use of threads" },
    { key: "a", text_md: "Parallel bytecode execution" },
    { key: "b", text_md: "Multiple processes" },
    { key: "d", text_md: "Race conditions" },
  ],
  time_limit_seconds: 15,
  deadline_at: new Date(Date.now() + 17000).toISOString(),
  server_now: new Date().toISOString(),
  index: 1,
  total: 2,
};

function makeState(overrides: Partial<QuizState> = {}): QuizState {
  return {
    status: "pending",
    answered: 0,
    timed_out: 0,
    total: 2,
    candidate_name: "Jane Applicant",
    company_name: "Quiz Co",
    job_title: "Python Dev",
    brand_primary: "#3d5afe",
    seconds_per_question: 15,
    expires_at: new Date(Date.now() + 20 * 60 * 60 * 1000).toISOString(),
    practice_available: true,
    status_token: "st-tok",
    privacy_url: "https://careers.test/privacy",
    ...overrides,
  };
}

function lockButton() {
  // desktop + mobile lock buttons both exist in the DOM; either works
  return screen.getAllByRole("button", { name: /Lock answer/ })[0];
}

/** The gate requires the monitoring acknowledgment before anything runs. */
async function startRealAssessment() {
  await userEvent.click(await screen.findByRole("checkbox"));
  await userEvent.click(screen.getByRole("button", { name: "Start the real assessment" }));
}

describe("QuizPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // clearAllMocks keeps mockResolvedValueOnce queues: a test that fails
    // before draining its queue would otherwise feed the next test
    mocked.next.mockReset();
    mocked.state.mockResolvedValue(makeState());
    mocked.answer.mockResolvedValue({ recorded: true });
    mocked.events.mockResolvedValue({ recorded: true });
  });

  it("shows an error with a retry when the first load fails, and retry reaches the intro", async () => {
    mocked.state.mockRejectedValueOnce(new ApiError(500, "Internal Server Error"));
    render(<QuizPage />);
    expect(
      await screen.findByRole("heading", { name: "We couldn't load your assessment" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/check your connection/i);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("checkbox")).toBeInTheDocument();
    expect(screen.queryByText("We couldn't load your assessment")).not.toBeInTheDocument();
    expect(mocked.state).toHaveBeenCalledTimes(2);
  });

  it("shows the error screen on a network failure, not an endless skeleton", async () => {
    mocked.state.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<QuizPage />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(document.querySelector("[aria-busy='true']")).toBeNull();
  });

  it("keeps the retry screen when the retry fails again", async () => {
    mocked.state
      .mockRejectedValueOnce(new ApiError(503, "Service Unavailable"))
      .mockRejectedValueOnce(new ApiError(503, "Service Unavailable"));
    render(<QuizPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mocked.state).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("button", { name: "Try again" })).toBeEnabled();
  });

  it("explains an invalid link with a next step, centred on the surface like the expired screen", async () => {
    mocked.state.mockRejectedValueOnce(new ApiError(404, "Not Found"));
    render(<QuizPage />);
    const heading = await screen.findByRole("heading", {
      name: "This assessment link isn't valid",
    });
    expect(screen.getByText(/Search your inbox for the application email/)).toBeInTheDocument();
    expect(heading.closest("main")).toHaveClass("bg-surface");
    // the candidate focus ring (brand text colour) covers the dead-end screens too
    expect(heading.closest("main")).toHaveClass("candidate-focus");
    expect(heading.parentElement).toHaveClass("text-center");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("never shows more time than the server granted when the client clock is behind", async () => {
    const serverNow = Date.now() + 30_000; // server runs 30 s ahead of this browser
    mocked.next.mockResolvedValueOnce({
      done: false,
      question: {
        ...question,
        server_now: new Date(serverNow).toISOString(),
        deadline_at: new Date(serverNow + 15_000).toISOString(),
      },
    });
    render(<QuizPage />);
    await startRealAssessment();
    const ring = await screen.findByRole("timer");
    // uncorrected the ring would read 0:45 for a 15 s question
    expect(ring.textContent).toMatch(/^0:1[0-5]$/);
  });

  it("keeps the question open when the client clock runs ahead of the server", async () => {
    const serverNow = Date.now() - 30_000; // server runs 30 s behind this browser
    mocked.next.mockResolvedValueOnce({
      done: false,
      question: {
        ...question,
        server_now: new Date(serverNow).toISOString(),
        deadline_at: new Date(serverNow + 15_000).toISOString(),
      },
    });
    render(<QuizPage />);
    await startRealAssessment();
    const ring = await screen.findByRole("timer");
    // uncorrected the ring would read 0:00 and the question would be skipped
    expect(ring.textContent).toMatch(/^0:1[0-5]$/);
    expect(mocked.next).toHaveBeenCalledTimes(1);
  });

  it("caps the ring at the question's limit", async () => {
    mocked.next.mockResolvedValueOnce({
      done: false,
      question: { ...question, deadline_at: new Date(Date.now() + 22_000).toISOString() },
    });
    render(<QuizPage />);
    await startRealAssessment();
    const ring = await screen.findByRole("timer");
    expect(ring.textContent).toBe("0:15");
  });

  it("says time ran out, then moves on, when the deadline passes unanswered", async () => {
    mocked.next
      .mockResolvedValueOnce({
        done: false,
        question: { ...question, deadline_at: new Date(Date.now() + 400).toISOString() },
      })
      .mockResolvedValueOnce({ done: true, question: null });
    render(<QuizPage />);
    await startRealAssessment();
    // real 400 ms deadline plus a 200 ms tick: give a loaded CI runner room
    // the live region is always mounted; its text changes when time runs out
    await waitFor(
      () => expect(screen.getByRole("status")).toHaveTextContent("Time ran out - moving on"),
      { timeout: 3000 },
    );
    // the question is still on screen while the notice shows: no layout jump
    expect(screen.getByText("What does the GIL prevent?")).toBeInTheDocument();
    // a late click during the pause changes nothing: the server scored a miss
    await userEvent.click(screen.getByRole("button", { name: /Multiple processes/ }));
    expect(await screen.findByText(/submitted/, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(mocked.answer).not.toHaveBeenCalled();
    expect(mocked.next).toHaveBeenCalledTimes(2);
  });

  it("resumes on the server's question with the server's time after a throttled tab", async () => {
    // the real clock advances while the interval is suppressed, as in a
    // background tab; becoming visible again must resync at once
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    try {
      const start = Date.now();
      mocked.next
        .mockResolvedValueOnce({
          done: false,
          question: {
            ...question,
            server_now: new Date(start).toISOString(),
            deadline_at: new Date(start + 15_000).toISOString(),
          },
        })
        .mockResolvedValueOnce({ done: true, question: null });
      render(<QuizPage />);
      await startRealAssessment();
      const ring = await screen.findByRole("timer");
      expect(ring.textContent).toBe("0:15");
      vi.setSystemTime(start + 20_000);
      expect(ring.textContent).toBe("0:15"); // stale: the tab was throttled
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(ring.textContent).toBe("0:00");
      expect(screen.getByRole("status")).toHaveTextContent("Time ran out - moving on");
      // the server resolves the miss and serves whatever comes next
      expect(await screen.findByText(/submitted/, {}, { timeout: 3000 })).toBeInTheDocument();
      expect(mocked.next).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the start gate with the rules, then serves a question", async () => {
    mocked.next.mockResolvedValue({ done: false, question });
    render(<QuizPage />);
    expect(await screen.findByText("Ready when you are, Jane")).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveClass("candidate-focus");
    expect(screen.getByText(/no pause button/)).toBeInTheDocument();
    expect(screen.getByText(/questions - single choice/)).toBeInTheDocument();
    // the 0:00 rule says what happens to a selected answer and to no answer
    expect(
      screen.getByText(/at 0:00 your selected answer locks itself, no selection counts as missed/),
    ).toBeInTheDocument();
    // complete monitoring disclosure - pastes included (M5.6 G1 transparency fix)
    expect(
      screen.getByText(/tab switches \(and how long\), pastes, and window resizes/),
    ).toBeInTheDocument();
    expect(screen.getByText(/nothing auto-rejects/)).toBeInTheDocument();
    expect(screen.getByText("Quiz Co")).toBeInTheDocument();
    // postpone AND skip are both offered - the LIA's objection route (M5.6 G5)
    expect(screen.getByText(/Come back with the same link/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Skip the assessment" })).toBeInTheDocument();

    await startRealAssessment();
    expect(await screen.findByText(/Question 1/, { selector: "header span" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveClass("candidate-focus");
    expect(screen.getByText("What does the GIL prevent?")).toBeInTheDocument();
    // options rendered in served order, lettered A-D
    const optionA = screen.getByRole("button", { name: /Any use of threads/ });
    expect(optionA).toHaveTextContent(/^A/);
    expect(screen.getByRole("timer")).toBeInTheDocument();
  });

  it("loads in the start gate's own shell, so the swap to the intro does not shift", async () => {
    let resolve: (value: QuizState) => void = () => {};
    mocked.state.mockReturnValueOnce(new Promise<QuizState>((r) => (resolve = r)));
    render(<QuizPage />);
    const skeleton = screen.getByTestId("quiz-skeleton");
    expect(skeleton).toHaveAttribute("aria-busy", "true");
    const shell = "flex min-h-screen flex-col bg-surface text-foreground";
    // full-width shell, not the old 560px centred column that the intro replaced
    expect(skeleton).toHaveClass(...shell.split(" "));
    expect(skeleton.className).not.toMatch(/max-w-/);
    expect(skeleton.querySelector("header")).toHaveClass("h-[52px]", "sm:h-[60px]", "border-b");
    expect(skeleton.querySelector(".max-w-\\[620px\\]")).not.toBeNull();
    expect(skeleton.lastElementChild).toHaveClass("h-11", "shrink-0");
    // placeholder blocks sit in one aria-hidden group the intro never reuses
    expect(screen.getByTestId("quiz-skeleton-blocks")).toHaveAttribute("aria-hidden", "true");

    await act(async () => resolve(makeState()));
    const heading = await screen.findByText("Ready when you are, Jane");
    const intro = heading.closest("main");
    expect(intro).toHaveClass(...shell.split(" "));
    expect(intro?.querySelector("header")).toHaveClass("h-[52px]", "sm:h-[60px]", "border-b");
    expect(intro?.querySelector(".max-w-\\[620px\\]")).not.toBeNull();
    expect(intro?.lastElementChild).toHaveClass("h-11", "shrink-0");
    expect(screen.queryByTestId("quiz-skeleton")).not.toBeInTheDocument();
  });

  it("pins the mobile Lock bar to the viewport bottom on the surface", async () => {
    mocked.next.mockResolvedValue({ done: false, question });
    render(<QuizPage />);
    await startRealAssessment();
    await screen.findByText("What does the GIL prevent?");
    const bar = screen.getByTestId("quiz-mobile-bar");
    expect(bar).toHaveClass("sticky", "bottom-0", "bg-surface", "sm:hidden");
    expect(within(bar).getByRole("button", { name: /Lock answer/ })).toBeInTheDocument();
  });

  it("asks the team for extra time from the intro, no reason needed", async () => {
    mocked.state.mockResolvedValue(makeState({ can_request_extra_time: true }));
    mocked.requestExtraTime.mockResolvedValue({ requested: true });
    render(<QuizPage />);
    await screen.findByText("Ready when you are, Jane");
    expect(screen.getByText(/no reason needed/)).toBeInTheDocument();
    // asking does not need the monitoring acknowledgment: nothing starts
    await userEvent.click(screen.getByRole("button", { name: "Ask the team for extra time" }));
    expect(mocked.requestExtraTime).toHaveBeenCalledWith("tok-123");
    expect(await screen.findByRole("status")).toHaveTextContent(
      /Extra time requested - the hiring team will look at it/,
    );
    expect(screen.queryByRole("button", { name: "Ask the team for extra time" })).toBeNull();
    expect(mocked.next).not.toHaveBeenCalled();
  });

  it("remembers an earlier request and hides the link once extra time is granted", async () => {
    mocked.state.mockResolvedValue(
      makeState({ can_request_extra_time: true, extra_time_requested: true }),
    );
    const { unmount } = render(<QuizPage />);
    expect(await screen.findByText(/Extra time requested/)).toBeInTheDocument();
    unmount();

    mocked.state.mockResolvedValue(makeState({ can_request_extra_time: false }));
    render(<QuizPage />);
    await screen.findByText("Ready when you are, Jane");
    expect(screen.queryByText(/extra time/i)).toBeNull();
  });

  it("explains on the finished screen why there is no score", async () => {
    mocked.state.mockResolvedValue(makeState({ status: "completed", answered: 2 }));
    render(<QuizPage />);
    expect(await screen.findByText(/That's it - submitted/)).toBeInTheDocument();
    expect(screen.getByText(/No result is shown here on purpose/)).toBeInTheDocument();
    expect(screen.getByText(/together\s+with your CV/)).toBeInTheDocument();
    expect(screen.queryByText(/%|score/i)).toBeNull(); // the copy itself never says score
  });

  it("requires the monitoring acknowledgment before practice or the real start", async () => {
    render(<QuizPage />);
    await screen.findByText("Ready when you are, Jane");

    // plain-words scope with the explicit ceiling, linked to the full disclosure
    expect(
      screen.getByText(/no webcam, no screen recording, no keystroke contents/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Full details" })).toHaveAttribute(
      "href",
      "https://careers.test/privacy",
    );

    const checkbox = screen.getByRole("checkbox", { name: /integrity monitoring/ });
    expect(checkbox).not.toBeChecked();
    // the checkbox is described by the one disclosure it affirms
    expect(checkbox).toHaveAccessibleDescription(/tab switches/);

    // pressing Start unchecked says why and starts nothing
    await userEvent.click(screen.getByRole("button", { name: "Start the real assessment" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/Tick .* above to start/);
    expect(checkbox).toHaveFocus();
    expect(checkbox).toHaveAttribute("aria-invalid", "true");
    await userEvent.click(screen.getByRole("button", { name: /Try a practice run first/ }));
    expect(mocked.next).not.toHaveBeenCalled();
    expect(mocked.practice).not.toHaveBeenCalled();

    await userEvent.click(checkbox);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Start the real assessment" })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Try a practice run first/ })).toBeEnabled();
  });

  it("discloses the monitoring once, inside the rules card", async () => {
    render(<QuizPage />);
    await screen.findByText("Ready when you are, Jane");
    expect(screen.getAllByText(/tab switches/)).toHaveLength(1);
    expect(screen.getAllByText(/paste/i)).toHaveLength(1);
    expect(screen.getAllByText(/resiz/i)).toHaveLength(1);
    expect(screen.getAllByText(/no webcam/)).toHaveLength(1);
    // telemetry ceiling unchanged: focus, paste, resize - never more
    expect(document.body.textContent).not.toMatch(/proctor|keystrokes are|we record your screen/i);
  });

  it("drops the laptop line and shows expiry as date and time", async () => {
    const expires = new Date(Date.now() + 20 * 60 * 60 * 1000);
    mocked.state.mockResolvedValue(makeState({ expires_at: expires.toISOString() }));
    render(<QuizPage />);
    await screen.findByText("Ready when you are, Jane");
    expect(screen.queryByText(/laptop/i)).toBeNull();
    const time = expires.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    expect(screen.getByText(/link valid until/)).toHaveTextContent(time);
  });

  it("confirms before skipping, then states what the team sees", async () => {
    render(<QuizPage />);
    await screen.findByText("Ready when you are, Jane");
    const skip = screen.getByRole("button", { name: "Skip the assessment" });
    expect(skip).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(skip);
    // nothing acts yet: a one-line confirm of what the team sees
    const confirm = screen.getByRole("group", { name: "Skip the assessment?" });
    expect(confirm).toHaveTextContent(/hiring team sees the quiz as not started, with no score/);
    expect(screen.getByText("Ready when you are, Jane")).toBeInTheDocument();

    // "Keep it" closes the confirm
    await userEvent.click(within(confirm).getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("group", { name: "Skip the assessment?" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Skip the assessment" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, skip it" }));
    expect(screen.getByRole("heading", { name: "Assessment skipped" })).toBeInTheDocument();
    expect(screen.getByText(/application with Quiz Co still stands/)).toBeInTheDocument();
    expect(mocked.next).not.toHaveBeenCalled();
    expect(mocked.practice).not.toHaveBeenCalled();

    // the link still works: back to the gate
    await userEvent.click(screen.getByRole("button", { name: "Back to the assessment" }));
    expect(screen.getByText("Ready when you are, Jane")).toBeInTheDocument();
  });

  it("keeps gate copy free of em and en dashes", async () => {
    mocked.state.mockResolvedValue(makeState({ can_request_extra_time: true }));
    render(<QuizPage />);
    await screen.findByText("Ready when you are, Jane");
    await userEvent.click(screen.getByRole("button", { name: "Skip the assessment" }));
    expect(document.body.textContent).not.toMatch(/[\u2013\u2014]/);
  });

  it("locks nothing until an option is selected", async () => {
    mocked.next.mockResolvedValue({ done: false, question });
    render(<QuizPage />);
    await startRealAssessment();
    await screen.findByText(/Question 1/, { selector: "header span" });

    expect(lockButton()).toBeDisabled();
    expect(mocked.answer).not.toHaveBeenCalled();
  });

  it("selects an option, locks it, and advances to done", async () => {
    mocked.next
      .mockResolvedValueOnce({ done: false, question })
      .mockResolvedValueOnce({ done: true, question: null });
    render(<QuizPage />);
    await startRealAssessment();

    const option = await screen.findByRole("button", { name: /Any use of threads/ });
    await userEvent.click(option);
    expect(option).toHaveAttribute("aria-pressed", "true");
    expect(mocked.answer).not.toHaveBeenCalled(); // selecting is not locking

    await userEvent.click(lockButton());
    await waitFor(() =>
      expect(mocked.answer).toHaveBeenCalledWith("tok-123", "py-gil-1", "c"),
    );
    expect(await screen.findByText(/submitted/)).toBeInTheDocument();
    expect(screen.getByText(/What happens next/i)).toBeInTheDocument();
    expect(screen.queryByText(/%|score/i)).toBeNull(); // no score, ever
  });

  it("carries the company brand through the exam and finished screens", async () => {
    // the timer ring and lock CTA derive from --brand-primary; intro/practice
    // always had it - the question and done phases silently dropped it
    mocked.next
      .mockResolvedValueOnce({ done: false, question })
      .mockResolvedValueOnce({ done: true, question: null });
    render(<QuizPage />);
    await startRealAssessment();
    await screen.findByText(/Question 1/, { selector: "header span" });
    const examMain = document.querySelector("main") as HTMLElement;
    expect(examMain.style.getPropertyValue("--brand-primary")).toBe("#3d5afe");
    // brand as text gets its own AA-safe per-theme value (fills keep the raw brand)
    expect(examMain.style.getPropertyValue("--brand-primary-text")).toBe(
      "color-mix(in srgb, #3d5afe, #6078fe var(--theme-dark-mix, 0%))",
    );
    // helper text is g500 at >= 12px, never the decorative g400
    const lockHint = screen.getAllByText(/locks automatically at 0:00/i);
    for (const hint of lockHint) {
      expect(hint.className).toContain("text-g500");
      expect(hint.className).not.toContain("text-g400");
    }

    await userEvent.click(screen.getByRole("button", { name: /Any use of threads/ }));
    await userEvent.click(lockButton());
    await screen.findByText(/submitted/);
    const doneMain = document.querySelector("main") as HTMLElement;
    expect(doneMain.style.getPropertyValue("--brand-primary")).toBe("#3d5afe");
  });

  it("shows the company in the header of the intro, question and finished states", async () => {
    mocked.state.mockResolvedValue(
      makeState({ logo_url: "https://careers.test/logo.png", brand_radius: "round" }),
    );
    mocked.next
      .mockResolvedValueOnce({ done: false, question })
      .mockResolvedValueOnce({ done: true, question: null });
    render(<QuizPage />);
    const headerClasses: string[] = [];
    const expectCompanyHeader = () => {
      const header = document.querySelector("header") as HTMLElement;
      expect(within(header).getByText("Quiz Co")).toBeInTheDocument();
      expect(within(header).getByTestId("quiz-company-logo")).toHaveAttribute(
        "src",
        "https://careers.test/logo.png",
      );
      expect(within(header).queryByText("Skills assessment")).toBeNull();
      // the branding page's radius reaches the quiz like the careers page
      const main = header.closest("main") as HTMLElement;
      expect(main.style.getPropertyValue("--radius-md")).toBe("14px");
      headerClasses.push(
        header.className
          .split(" ")
          .filter((c) => /^(sm:)?h-/.test(c))
          .join(" "),
      );
    };

    await screen.findByRole("checkbox");
    expectCompanyHeader();
    await startRealAssessment();
    await screen.findByText(/Question 1/, { selector: "header span" });
    expectCompanyHeader();
    await userEvent.click(screen.getByRole("button", { name: /Any use of threads/ }));
    await userEvent.click(lockButton());
    await screen.findByText(/submitted/);
    expectCompanyHeader();
    // one fixed header height in every state: nothing jumps between screens
    expect(new Set(headerClasses)).toEqual(new Set(["h-[52px] sm:h-[60px]"]));
  });

  it("falls back to the company letter chip without a logo", async () => {
    mocked.next.mockResolvedValueOnce({ done: false, question });
    render(<QuizPage />);
    await startRealAssessment();
    await screen.findByText(/Question 1/, { selector: "header span" });
    const header = document.querySelector("header") as HTMLElement;
    expect(within(header).getByText("Quiz Co")).toBeInTheDocument();
    expect(within(header).getByText("Q")).toHaveClass("bg-brand");
    expect(within(header).queryByTestId("quiz-company-logo")).toBeNull();
    // no radius set: the default globals.css scale stays
    const main = header.closest("main") as HTMLElement;
    expect(main.style.getPropertyValue("--radius-md")).toBe("");
  });

  it("a sharp-radius company gets square option letters", async () => {
    mocked.state.mockResolvedValue(makeState({ brand_radius: "sharp" }));
    mocked.next.mockResolvedValueOnce({ done: false, question });
    render(<QuizPage />);
    await startRealAssessment();
    await screen.findByText(/Question 1/, { selector: "header span" });
    const main = screen.getByRole("main");
    expect(main.style.getPropertyValue("--radius-sm")).toBe("2px");
    // the letter chip uses the radius token, so the company scale reaches it
    const letter = within(
      screen.getByRole("button", { name: /Any use of threads/ }),
    ).getByText("A");
    expect(letter).toHaveClass("rounded-sm");
    expect(letter.className).not.toMatch(/rounded-\[/);
  });

  it("uses only radius tokens, never fixed radii (company radius holds)", () => {
    const src = readFileSync(join(process.cwd(), "src/app/quiz/[token]/page.tsx"), "utf8");
    expect(src).not.toMatch(/rounded-\[/);
  });

  it("supports A-D selection and Enter to lock", async () => {
    mocked.next
      .mockResolvedValueOnce({ done: false, question })
      .mockResolvedValueOnce({ done: true, question: null });
    render(<QuizPage />);
    await startRealAssessment();
    await screen.findByText(/Question 1/, { selector: "header span" });

    await userEvent.keyboard("b");
    expect(screen.getByRole("button", { name: /Parallel bytecode/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(mocked.answer).toHaveBeenCalledWith("tok-123", "py-gil-1", "a"),
    );
  });

  it("surfaces a network failure instead of silently dropping the answer", async () => {
    mocked.next.mockResolvedValue({ done: false, question });
    mocked.answer.mockRejectedValue(new TypeError("fetch failed"));
    render(<QuizPage />);
    await startRealAssessment();
    await userEvent.click(await screen.findByRole("button", { name: /Any use of threads/ }));
    await userEvent.click(lockButton());

    expect(
      await screen.findByText(/couldn't reach the server/, {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(mocked.answer).toHaveBeenCalledTimes(3); // two quick retries first
    expect(mocked.next).toHaveBeenCalledTimes(1); // the initial serve only - no advance
    expect(lockButton()).toBeEnabled(); // the candidate can lock again
  });

  it("moves on when the server already resolved the answer", async () => {
    mocked.next
      .mockResolvedValueOnce({ done: false, question })
      .mockResolvedValueOnce({ done: true, question: null });
    mocked.answer.mockRejectedValue(new ApiError(410, "already resolved"));
    render(<QuizPage />);
    await startRealAssessment();
    await userEvent.click(await screen.findByRole("button", { name: /Any use of threads/ }));
    await userEvent.click(lockButton());

    expect(await screen.findByText(/submitted/)).toBeInTheDocument();
    expect(mocked.answer).toHaveBeenCalledTimes(1); // the server spoke - no retries
  });

  it("flushes queued telemetry via sendBeacon when the page unloads", async () => {
    mocked.next.mockResolvedValue({ done: false, question });
    const beacon = vi.fn<(url: string, data: Blob) => boolean>(() => true);
    Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true });
    render(<QuizPage />);
    await startRealAssessment();
    await screen.findByText(/Question 1/, { selector: "header span" });

    window.dispatchEvent(new Event("paste"));
    window.dispatchEvent(new Event("pagehide"));

    expect(beacon).toHaveBeenCalledTimes(1);
    const [url, blob] = beacon.mock.calls[0];
    expect(url).toBe("/api/v1/public/quiz/tok-123/events");
    expect(await blob.text()).toContain('"type":"paste"');
  });

  it("counts timed-out questions separately on the done screen", async () => {
    mocked.state.mockResolvedValue(
      makeState({ status: "completed", answered: 6, timed_out: 2, total: 8 }),
    );
    render(<QuizPage />);
    expect(await screen.findByText(/submitted/)).toBeInTheDocument();
    expect(screen.getByText("8 questions done - 6 answered in time")).toBeInTheDocument();
    expect(screen.queryByText(/timed out/)).not.toBeInTheDocument();
  });

  it("renders no answered/total pair on the finished screen", async () => {
    mocked.state.mockResolvedValue(
      makeState({ status: "completed", answered: 5, timed_out: 3, total: 8 }),
    );
    render(<QuizPage />);
    expect(await screen.findByText(/submitted/)).toBeInTheDocument();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/\b5\s*(\/|of)\s*8\b/);
    expect(text).not.toMatch(/\d+\s*\/\s*\d+/);
    // the header names the company and the job instead of a counter
    const header = document.querySelector("header") as HTMLElement;
    expect(within(header).getByText("Quiz Co")).toBeInTheDocument();
    expect(within(header).getByText("Python Dev")).toBeInTheDocument();
    expect(header.textContent).not.toMatch(/\d/);
  });

  it("promises the decision day only when the server sends one", async () => {
    mocked.state.mockResolvedValue(
      makeState({ status: "completed", answered: 2, decision_expected_by: "2026-12-18" }),
    );
    const { unmount } = render(<QuizPage />);
    expect(
      await screen.findByText("You'll hear back by Friday 18 December, by email, either way"),
    ).toBeInTheDocument();
    unmount();

    mocked.state.mockResolvedValue(
      makeState({ status: "completed", answered: 2, decision_expected_by: null }),
    );
    render(<QuizPage />);
    expect(await screen.findByText("You hear back by email, either way")).toBeInTheDocument();
    expect(screen.queryByText(/hear back by \w+day/)).toBeNull();
  });

  it("keeps finished-screen copy free of em and en dashes", async () => {
    mocked.state.mockResolvedValue(
      makeState({ status: "completed", answered: 1, timed_out: 1, decision_expected_by: "2026-12-18" }),
    );
    render(<QuizPage />);
    await screen.findByText(/submitted/);
    expect(document.body.textContent ?? "").not.toMatch(/[\u2013\u2014]/);
  });

  it("shows the completed state directly for finished attempts", async () => {
    mocked.state.mockResolvedValue(makeState({ status: "completed", answered: 2 }));
    render(<QuizPage />);
    expect(await screen.findByText(/submitted/)).toBeInTheDocument();
    expect(screen.getByText("2 questions done - all answered in time")).toBeInTheDocument();
    expect(mocked.next).not.toHaveBeenCalled();
    // finished screen links the status page
    expect(screen.getByRole("link", { name: /track your application/i })).toHaveAttribute(
      "href",
      "/application/st-tok",
    );
  });

  it("shows the expired-link state for expired attempts", async () => {
    mocked.state.mockResolvedValue(makeState({ status: "expired" }));
    render(<QuizPage />);
    expect(await screen.findByText(/This assessment link expired/)).toBeInTheDocument();
    expect(screen.getByText(/application itself was received/)).toBeInTheDocument();
  });

  // the notice URL is server-resolved and mode-aware: /c/<slug>/privacy on a
  // multi-company instance, /privacy on a single-company one
  it.each([
    ["multi", "https://ganek.test/c/quiz-co/privacy"],
    ["single", "https://careers.quiz.test/privacy"],
  ])("links the privacy notice on the gate, skip and closing screens (%s mode)", async (_mode, href) => {
    const link = () => screen.getByRole("link", { name: "How Quiz Co handles your data" });
    mocked.state.mockResolvedValue(makeState({ privacy_url: href }));
    const { unmount } = render(<QuizPage />);
    await screen.findByText("Ready when you are, Jane");
    expect(link()).toHaveAttribute("href", href);
    await userEvent.click(screen.getByRole("button", { name: "Skip the assessment" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, skip it" }));
    expect(link()).toHaveAttribute("href", href);
    unmount();

    for (const status of ["completed", "expired"] as const) {
      mocked.state.mockResolvedValue(makeState({ status, answered: 2, privacy_url: href }));
      const view = render(<QuizPage />);
      expect(await screen.findByRole("link", { name: "How Quiz Co handles your data" })).toHaveAttribute(
        "href",
        href,
      );
      view.unmount();
    }
  });

  it("keeps the privacy line off the question screen", async () => {
    mocked.next.mockResolvedValue({ done: false, question });
    render(<QuizPage />);
    await screen.findByText("Ready when you are, Jane");
    await startRealAssessment();
    await screen.findByText(/Question 1/, { selector: "header span" });
    expect(screen.queryByRole("link", { name: /handles your data/ })).toBeNull();
  });

  it("requests a new link - auto mode confirms the email", async () => {
    mocked.state.mockResolvedValue(makeState({ status: "expired" }));
    mocked.requestReissue.mockResolvedValue({ reissued: true });
    render(<QuizPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Request a new link" }));
    await waitFor(() => expect(mocked.requestReissue).toHaveBeenCalledWith("tok-123", null));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "A fresh link is on its way - check your inbox.",
    );
  });

  it("requests a new link - manual mode says the team was notified", async () => {
    mocked.state.mockResolvedValue(makeState({ status: "expired" }));
    mocked.requestReissue.mockResolvedValue({ reissued: false });
    render(<QuizPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Request a new link" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "The hiring team has been notified",
    );
  });

  it("a 409 on request means a link was already re-issued", async () => {
    mocked.state.mockResolvedValue(makeState({ status: "expired" }));
    mocked.requestReissue.mockRejectedValue(new ApiError(409, "already issued"));
    render(<QuizPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Request a new link" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "A new link was already issued - check your inbox.",
    );
  });
});

describe("practice run", () => {
  const practiceQuestion: PracticeQuestion = {
    id: "js-arr-1",
    prompt_md: "Which array method returns a new array?",
    options: [
      { key: "a", text_md: "sort()" },
      { key: "b", text_md: "toSorted()" },
      { key: "c", text_md: "splice()" },
      { key: "d", text_md: "reverse()" },
    ],
    time_limit_seconds: 15,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocked.state.mockResolvedValue(makeState());
    mocked.practice.mockResolvedValue({ question: practiceQuestion });
    mocked.answer.mockResolvedValue({ recorded: true });
    mocked.events.mockResolvedValue({ recorded: true });
  });

  it("hides the practice button when no practice pool exists", async () => {
    mocked.state.mockResolvedValue(makeState({ practice_available: false }));
    render(<QuizPage />);
    await screen.findByText("Ready when you are, Jane");
    expect(screen.queryByRole("button", { name: /practice run/i })).not.toBeInTheDocument();
  });

  async function startPractice() {
    render(<QuizPage />);
    await screen.findByText("Ready when you are, Jane");
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(screen.getByRole("button", { name: /Try a practice run first/ }));
    expect(await screen.findByText("Practice - not recorded")).toBeInTheDocument();
  }

  it("runs an unrecorded practice question: pick, then Lock, nothing is submitted", async () => {
    mocked.next.mockResolvedValue({ done: false, question });
    await startPractice();
    expect(screen.getByText("Which array method returns a new array?")).toBeInTheDocument();
    expect(screen.getByText(/never revealed/)).toBeInTheDocument();

    // picking only selects - exactly like the real run, Lock is a separate step
    expect(lockButton()).toBeDisabled();
    const option = screen.getByRole("button", { name: /toSorted/ });
    await userEvent.click(option);
    expect(option).toHaveAttribute("aria-pressed", "true");
    expect(option).toBeEnabled();
    expect(screen.queryByLabelText("locked")).toBeNull();
    // a pick can still change before locking
    await userEvent.click(screen.getByRole("button", { name: /splice/ }));
    expect(option).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(option);

    await userEvent.click(lockButton());
    expect(screen.getByLabelText("locked")).toBeInTheDocument();
    expect(option).toBeDisabled();
    expect(lockButton()).toBeDisabled();
    expect(screen.getAllByText(/locked - the real run moves straight on/)[0]).toBeInTheDocument();
    expect(mocked.answer).not.toHaveBeenCalled();
    expect(mocked.events).not.toHaveBeenCalled();

    // another practice question re-fetches and starts unlocked
    await userEvent.click(screen.getByRole("button", { name: /Another practice question/ }));
    await waitFor(() => expect(mocked.practice).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByLabelText("locked")).toBeNull());
    expect(screen.getByRole("button", { name: /toSorted/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    // and the real assessment can start from here
    await userEvent.click(
      screen.getByRole("button", { name: /I'm ready - start the real assessment/ }),
    );
    expect(await screen.findByText(/Question 1/, { selector: "header span" })).toBeInTheDocument();
    expect(mocked.next).toHaveBeenCalledTimes(1);
    expect(mocked.answer).not.toHaveBeenCalled();
  });

  it("supports A-D selection and Enter to lock in practice", async () => {
    await startPractice();
    await userEvent.keyboard("b");
    const option = screen.getByRole("button", { name: /toSorted/ });
    expect(option).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByLabelText("locked")).toBeNull();

    await userEvent.keyboard("{Enter}");
    expect(screen.getByLabelText("locked")).toBeInTheDocument();
    expect(option).toBeDisabled();
    // once locked, letters change nothing
    await userEvent.keyboard("a");
    expect(option).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /sort\(\)/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(mocked.answer).not.toHaveBeenCalled();
  });

  it("freezes the practice ring once the answer locks", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"], shouldAdvanceTime: true });
    try {
      await startPractice();
      await userEvent.keyboard("b");
      await userEvent.keyboard("{Enter}");
      const ring = screen.getByRole("timer");
      const frozen = ring.textContent;
      act(() => {
        vi.advanceTimersByTime(10_000);
      });
      expect(ring.textContent).toBe(frozen);
      expect(ring.textContent).not.toBe("0:00");
    } finally {
      vi.useRealTimers();
    }
  });

  it("says time ran out in practice and shows the real-run consequence", async () => {
    mocked.practice.mockResolvedValue({
      question: { ...practiceQuestion, time_limit_seconds: 1 },
    });
    await startPractice();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Time ran out"), {
      timeout: 3000,
    });
    expect(screen.getAllByText(/in the real run this counts as missed/)[0]).toBeInTheDocument();
    expect(lockButton()).toBeDisabled();
    expect(screen.getByRole("button", { name: /toSorted/ })).toBeDisabled();
    expect(mocked.answer).not.toHaveBeenCalled();
    // practice never auto-advances: the candidate decides what is next
    expect(screen.getByRole("button", { name: /Another practice question/ })).toBeEnabled();
  });

  it("auto-locks a practice pick at 0:00 like the real run", async () => {
    mocked.practice.mockResolvedValue({
      question: { ...practiceQuestion, time_limit_seconds: 1 },
    });
    await startPractice();
    await userEvent.click(screen.getByRole("button", { name: /toSorted/ }));
    expect(await screen.findByLabelText("locked", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole("status")).not.toHaveTextContent("Time ran out");
    expect(mocked.answer).not.toHaveBeenCalled();
  });

  it("keeps the practice header on one line with a short counter", async () => {
    await startPractice();
    const chip = screen.getByText("Practice - not recorded");
    expect(chip.className).toContain("whitespace-nowrap");
    expect(chip.className).toContain("shrink-0");
    expect(screen.getByText("Sample 1")).toBeInTheDocument();
    expect(screen.queryByText(/practice question 1/)).toBeNull();
    // the same footer hint and mobile Lock bar as the real run
    expect(screen.getByText("A-D to select · Enter to lock")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Lock answer/ })).toHaveLength(2);
    expect(screen.getByText("practice - nothing is recorded")).toBeInTheDocument();
  });
});

describe("screen-reader flow and timer status", () => {
  const second: QuizQuestion = {
    ...question,
    id: "py-gil-2",
    prompt_md: "Which call releases the GIL?",
    index: 2,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocked.next.mockReset();
    mocked.state.mockResolvedValue(makeState());
    mocked.answer.mockResolvedValue({ recorded: true });
    mocked.events.mockResolvedValue({ recorded: true });
  });

  function serve(...questions: QuizQuestion[]) {
    // server_now = the moment it is served, so no clock-skew correction applies
    for (const q of questions) {
      mocked.next.mockImplementationOnce(async () => ({
        done: false,
        question: { ...q, server_now: new Date().toISOString() },
      }));
    }
    mocked.next.mockResolvedValueOnce({ done: true, question: null });
  }

  it("moves focus to the question stem on every new question", async () => {
    const now = Date.now();
    serve(
      { ...question, deadline_at: new Date(now + 15_000).toISOString() },
      { ...second, deadline_at: new Date(now + 30_000).toISOString() },
    );
    render(<QuizPage />);
    await startRealAssessment();
    const first = await screen.findByRole("heading", { level: 1, name: "What does the GIL prevent?" });
    await waitFor(() => expect(first).toHaveFocus());
    await userEvent.click(screen.getByRole("button", { name: /Parallel bytecode/ }));
    await userEvent.click(lockButton());
    const next = await screen.findByRole("heading", {
      level: 1,
      name: "Which call releases the GIL?",
    });
    await waitFor(() => expect(next).toHaveFocus());
    expect(next).toHaveAttribute("tabindex", "-1");
  });

  it("announces the question position in one always-mounted live region", async () => {
    serve({ ...question, deadline_at: new Date(Date.now() + 15_000).toISOString() });
    render(<QuizPage />);
    await startRealAssessment();
    const live = await screen.findByRole("status");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(live).toHaveTextContent("Question 1 of 2");
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  it("gives the timer role a name that carries the value", async () => {
    serve({ ...question, deadline_at: new Date(Date.now() + 15_000).toISOString() });
    render(<QuizPage />);
    await startRealAssessment();
    const timer = await screen.findByRole("timer");
    expect(timer).toHaveAccessibleName(/^1[0-5] seconds remaining$/);
  });

  it("announces the 10 second mark", async () => {
    serve({ ...question, deadline_at: new Date(Date.now() + 9_000).toISOString() });
    render(<QuizPage />);
    await startRealAssessment();
    expect(await screen.findByRole("status")).toHaveTextContent("10 seconds left");
  });

  it("announces 5 seconds left and shows the warning under the ring, not in the lock row", async () => {
    serve({ ...question, deadline_at: new Date(Date.now() + 4_000).toISOString() });
    render(<QuizPage />);
    await startRealAssessment();
    expect(await screen.findByRole("status")).toHaveTextContent("5 seconds left");
    expect(screen.getByTestId("quiz-overline")).toHaveTextContent(
      "No answer selected - missed at 0:00",
    );
    expect(screen.queryByText(/locks as missed/)).toBeNull();
    // picking an answer clears the warning
    await userEvent.click(screen.getByRole("button", { name: /Parallel bytecode/ }));
    expect(screen.getByTestId("quiz-overline")).toHaveTextContent(/Single choice/);
  });

  it("swaps timing notices inside one fixed overline slot", async () => {
    serve({ ...question, deadline_at: new Date(Date.now() + 5_400).toISOString() });
    render(<QuizPage />);
    await startRealAssessment();
    const slot = await screen.findByTestId("quiz-overline");
    expect(slot).toHaveTextContent(/Single choice/);
    expect(slot).toHaveClass("truncate");
    await waitFor(() => expect(slot).toHaveTextContent("No answer selected"), { timeout: 3000 });
    await waitFor(() => expect(slot).toHaveTextContent("Time ran out - moving on"), {
      timeout: 7000,
    });
    // the same node all along: text changes, layout does not
    expect(screen.getByTestId("quiz-overline")).toBe(slot);
  }, 15_000);

  it("disables and dims the options at timeout and draws no arc at 0:00", async () => {
    serve({ ...question, deadline_at: new Date(Date.now() + 300).toISOString() });
    render(<QuizPage />);
    await startRealAssessment();
    await waitFor(
      () => expect(screen.getByRole("status")).toHaveTextContent("Time ran out - moving on"),
      { timeout: 3000 },
    );
    const option = screen.getByRole("button", { name: /Multiple processes/ });
    expect(option).toBeDisabled();
    expect(option).toHaveClass("opacity-60");
    expect(lockButton()).toBeDisabled();
    expect(screen.queryByTestId("ring-arc")).toBeNull();
  });

  it("says it locked the selected answer at 0:00 before moving on", async () => {
    serve({ ...question, deadline_at: new Date(Date.now() + 600).toISOString() });
    render(<QuizPage />);
    await startRealAssessment();
    await userEvent.click(await screen.findByRole("button", { name: /Parallel bytecode/ }));
    await waitFor(
      () =>
        expect(screen.getByRole("status")).toHaveTextContent("Locked your answer - moving on"),
      { timeout: 3000 },
    );
    expect(screen.getByTestId("quiz-overline")).toHaveTextContent("Locked your answer");
    expect(screen.getByLabelText("locked")).toBeInTheDocument();
    expect(screen.getByRole("status")).not.toHaveTextContent("Time ran out");
    await waitFor(() => expect(mocked.answer).toHaveBeenCalledWith("tok-123", "py-gil-1", "a"));
    // the beat holds the locked pick on screen before the next fetch
    expect(screen.getByText("What does the GIL prevent?")).toBeInTheDocument();
    expect(await screen.findByText(/submitted/, {}, { timeout: 4000 })).toBeInTheDocument();
  });
});
