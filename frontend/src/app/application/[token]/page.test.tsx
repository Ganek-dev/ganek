import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  api,
  publicApplications,
  publicApply,
  type ApplicationStatus,
  type Providers,
} from "@/lib/api";

import StatusPage from "./page";

vi.mock("next/navigation", () => ({
  useParams: () => ({ token: "status-tok" }),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    publicApplications: {
      status: vi.fn(),
      withdraw: vi.fn(),
      requestData: vi.fn(),
      requestDeletion: vi.fn(),
      requestLinks: vi.fn(),
      cvUploadTicket: vi.fn(),
      replaceCv: vi.fn(),
    },
  };
});

const mocked = vi.mocked(publicApplications);

function makeStatus(overrides: Partial<ApplicationStatus> = {}): ApplicationStatus {
  return {
    company_name: "ACME Ganek",
    brand_primary: "#3d5afe",
    job_title: "Senior Frontend Engineer",
    candidate_name: "Marta Vidal",
    cv_filename: "marta-vidal-cv.pdf",
    applied_at: "2026-07-24T14:58:00Z",
    stage: "screening",
    quiz: {
      status: "completed",
      answered: 12,
      timed_out: 0,
      total: 12,
      completed_at: "2026-07-24T15:12:00Z",
    },
    decision_expected_by: "2026-08-07",
    decision_overdue: false,
    retention_months: 6,
    privacy_url: "https://jobs.example/c/acme/privacy",
    careers_url: "https://jobs.example/c/acme",
    ...overrides,
  };
}

describe("StatusPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.status.mockResolvedValue(makeStatus());
    mocked.withdraw.mockResolvedValue({ withdrawn: true });
    mocked.requestData.mockResolvedValue({ status: "received" });
    mocked.requestDeletion.mockResolvedValue({ status: "received" });
  });

  it("renders the timeline for an under-review application", async () => {
    render(<StatusPage />);
    expect(
      await screen.findByRole("heading", { name: "Senior Frontend Engineer" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Marta Vidal")).toBeInTheDocument();
    expect(screen.getByText("marta-vidal-cv.pdf")).toBeInTheDocument();
    expect(screen.getByText("Application received")).toBeInTheDocument();
    expect(screen.getByText("Assessment completed")).toBeInTheDocument();
    expect(screen.getByText(/^Submitted Jul 24, /)).toBeInTheDocument();
    expect(screen.queryByText(/\d+ of \d+/)).toBeNull();
    expect(screen.getByText("Under review")).toBeInTheDocument();
    expect(screen.getByText(/hear back by email, either way/)).toBeInTheDocument();
    expect(screen.queryByText(/two weeks/)).toBeNull();
    expect(screen.getByText("Decision")).toBeInTheDocument();
    // the server's day, read as that calendar day in any time zone
    expect(screen.getByText("expected by Aug 7")).toBeInTheDocument();
    expect(screen.getByText(/private to you/)).toBeInTheDocument();
    // AA text: brand text uses the readable token, the decision date is body
    // text, upcoming titles and the private-link note are --gray-500
    expect(screen.getByRole("main")).toHaveClass("candidate-focus");
    expect(screen.getByText("Under review")).toHaveClass("text-brand-text");
    expect(screen.getByText("Decision")).toHaveClass("text-g500");
    expect(screen.getByText("expected by Aug 7")).toHaveClass("text-13.5", "text-g600");
    expect(screen.getByText("expected by Aug 7")).not.toHaveClass("font-mono");
    expect(screen.getByText(/private to you/)).toHaveClass("text-13", "text-g500");
    // no score anywhere on a candidate surface
    expect(screen.queryByText(/%|score/i)).toBeNull();
  });

  it("says the team is running late once the decision date has passed", async () => {
    mocked.status.mockResolvedValue(makeStatus({ decision_overdue: true }));
    render(<StatusPage />);
    expect(
      await screen.findByText(/planned for Aug 7 - running late, you'll still hear back by email/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/expected by/)).toBeNull();
  });

  it("shows timed-out questions separately in the assessment step", async () => {
    mocked.status.mockResolvedValue(
      makeStatus({
        quiz: {
          status: "completed",
          answered: 6,
          timed_out: 2,
          total: 8,
          completed_at: "2026-07-24T15:12:00Z",
        },
      }),
    );
    render(<StatusPage />);
    expect(await screen.findByText(/^Submitted Jul 24, /)).toBeInTheDocument();
    // a completed quiz never shows an answered/total pair: it reads as a score
    expect(screen.queryByText(/\d+ of \d+/)).toBeNull();
    expect(screen.queryByText(/answered/)).toBeNull();
  });

  it("without a submit time the completed step says how many questions are done", async () => {
    mocked.status.mockResolvedValue(
      makeStatus({
        quiz: { status: "completed", answered: 8, timed_out: 0, total: 8, completed_at: null },
      }),
    );
    render(<StatusPage />);
    expect(await screen.findByText("8 questions done - all answered in time")).toBeInTheDocument();
    expect(screen.queryByText(/\d+ of \d+/)).toBeNull();
  });

  it("an offer gets its own current step and no decision date", async () => {
    mocked.status.mockResolvedValue(makeStatus({ stage: "offer", decision_overdue: true }));
    render(<StatusPage />);
    const title = await screen.findByText("Offer stage");
    expect(title).toHaveClass("text-brand-text");
    expect(title.closest("[data-step]")).toHaveAttribute("aria-current", "step");
    expect(screen.getByText("The team will be in touch by email about next steps.")).toBeInTheDocument();
    expect(screen.getByText("Reviewed")).toBeInTheDocument();
    expect(screen.queryByText("Under review")).toBeNull();
    expect(screen.queryByText(/expected by|running late|planned for/)).toBeNull();
    expect(screen.queryByText("Decision")).toBeNull();
    expect(screen.queryByText(/accepted|salary|€|\$/i)).toBeNull();
    expect(document.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
  });

  it("interview stage without a round says a time will come by email", async () => {
    mocked.status.mockResolvedValue(makeStatus({ stage: "interview", interviews: [] }));
    render(<StatusPage />);
    const title = await screen.findByText("Interview");
    expect(title).toHaveClass("text-brand-text");
    expect(title.closest("[data-step]")).toHaveAttribute("aria-current", "step");
    expect(screen.getByText("The team will send you a time by email.")).toBeInTheDocument();
    // being at interview means the review already happened: done, before the interview
    const reviewed = screen.getByText("Reviewed");
    expect(reviewed.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("Review")).toBeNull();
    expect(screen.queryByText(/Next, the hiring team looks/)).toBeNull();
    expect(screen.queryByText("Under review")).toBeNull();
    expect(document.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
  });

  it("an interview round renders Reviewed first: received, assessment, reviewed, interview, decision", async () => {
    mocked.status.mockResolvedValue(
      makeStatus({
        stage: "interview",
        interviews: [
          {
            round_number: 1,
            status: "booked",
            completed: false,
            title: "Hiring manager interview",
            scheduled_start: "2027-01-05T13:00:00Z",
            duration_minutes: 30,
          },
        ],
      }),
    );
    const { container } = render(<StatusPage />);
    await screen.findByText("Reviewed");
    const titles = Array.from(container.querySelectorAll("[data-step]")).map(
      (step) => step.getAttribute("data-step"),
    );
    expect(titles).toEqual(["received", "quiz", "review", "interview-1", "decision"]);
    expect(
      screen.getByText("Your application was reviewed together with your assessment."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Next, the hiring team looks/)).toBeNull();
    expect(screen.queryAllByText("Reviewed")).toHaveLength(1);
  });

  it.each([
    ["expired", { status: "expired", answered: 0, timed_out: 0, total: 8, completed_at: null }],
    ["unstarted", { status: "pending", answered: 0, timed_out: 0, total: 8, completed_at: null }],
  ] as const)("an %s assessment never reads as reviewed together", async (_, quiz) => {
    for (const stage of ["screening", "interview", "offer"] as const) {
      mocked.status.mockResolvedValue(makeStatus({ stage, quiz: { ...quiz }, interviews: [] }));
      const { unmount } = render(<StatusPage />);
      await screen.findByText("Application received");
      expect(screen.queryByText(/assessment together/)).toBeNull();
      expect(screen.queryByText(/together with your assessment/)).toBeNull();
      unmount();
    }
  });

  it("a current assessment and a current interview round use the brand text", async () => {
    mocked.status.mockResolvedValue(
      makeStatus({
        stage: "interview",
        quiz: { status: "pending", answered: 0, timed_out: 0, total: 8, completed_at: null, url: "/q/x" },
        interviews: [
          {
            round_number: 1,
            status: "pending",
            completed: false,
            title: "Hiring manager interview",
            scheduled_start: null,
            duration_minutes: 30,
          },
        ],
      }),
    );
    render(<StatusPage />);
    expect(await screen.findByText("Assessment")).toHaveClass("text-brand-text");
    expect(screen.getByText("Interview")).toHaveClass("text-brand-text");
    // a booked or pending round already exists: no extra "send you a time" step
    expect(screen.queryByText("The team will send you a time by email.")).toBeNull();
  });

  it("lists interview rounds in order with their state", async () => {
    mocked.status.mockResolvedValue(
      makeStatus({
        interviews: [
          {
            round_number: 1,
            status: "booked",
            completed: true,
            title: "Hiring manager interview",
            scheduled_start: "2026-07-28T09:00:00Z",
            duration_minutes: 30,
          },
          {
            round_number: 2,
            status: "pending",
            completed: false,
            title: "Team interview",
            scheduled_start: null,
            duration_minutes: 45,
          },
        ],
      }),
    );
    render(<StatusPage />);
    const first = await screen.findByText("Interview round 1 completed");
    const second = screen.getByText("Interview round 2");
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("Pick a time from the link in your email.")).toBeInTheDocument();
  });

  it("labels a single interview without a round number", async () => {
    mocked.status.mockResolvedValue(
      makeStatus({
        interviews: [
          {
            round_number: 1,
            status: "booked",
            completed: false,
            title: "Hiring manager interview",
            scheduled_start: "2027-01-05T13:00:00Z",
            duration_minutes: 30,
          },
        ],
      }),
    );
    render(<StatusPage />);
    expect(await screen.findByText("Interview")).toBeInTheDocument();
    expect(screen.getByText(/30 min/)).toBeInTheDocument();
    // weekday, the viewer's own clock and its short zone name ("Tue, Jan 5, 1:00 PM UTC")
    expect(screen.getByText(/30 min/).textContent).toMatch(
      /^\w{3}, Jan \d{1,2}, \d{1,2}:\d{2}( [AP]M)? \S+ · 30 min$/,
    );
    expect(screen.queryByText(/round/)).toBeNull();
  });

  describe("one current step and next actions", () => {
    const currentSteps = (container: HTMLElement) =>
      Array.from(container.querySelectorAll('[aria-current="step"]')).map((el) =>
        el.getAttribute("data-step"),
      );

    it("an interview to pick marks only the interview current, with a Pick a time button", async () => {
      mocked.status.mockResolvedValue(
        makeStatus({
          interviews: [
            {
              round_number: 1,
              status: "pending",
              completed: false,
              title: "Hiring manager interview",
              scheduled_start: null,
              duration_minutes: 30,
              url: "https://jobs.example/interview/int-tok",
            },
          ],
        }),
      );
      const { container } = render(<StatusPage />);
      const pick = await screen.findByRole("link", { name: "Pick a time" });
      expect(pick).toHaveAttribute("href", "https://jobs.example/interview/int-tok");
      expect(screen.getByText("Hiring manager interview")).toBeInTheDocument();
      expect(currentSteps(container)).toEqual(["interview-1"]);
      expect(screen.getByText("Reviewed")).toBeInTheDocument();
      expect(screen.queryByText("Under review")).toBeNull();
      expect(screen.queryByText(/link in your email/)).toBeNull();
    });

    it("a booked upcoming interview offers Reschedule and keeps the decision upcoming", async () => {
      mocked.status.mockResolvedValue(
        makeStatus({
          interviews: [
            {
              round_number: 1,
              status: "booked",
              completed: false,
              title: "Team interview",
              scheduled_start: "2027-01-05T13:00:00Z",
              duration_minutes: 45,
              url: "https://jobs.example/interview/int-tok",
            },
          ],
        }),
      );
      const { container } = render(<StatusPage />);
      const reschedule = await screen.findByRole("link", { name: "Reschedule" });
      expect(reschedule).toHaveAttribute("href", "https://jobs.example/interview/int-tok");
      expect(screen.getByText("Team interview")).toBeInTheDocument();
      expect(currentSteps(container)).toEqual(["interview-1"]);
    });

    it("a booked video interview reads with its weekday and offers Join and Add to calendar", async () => {
      mocked.status.mockResolvedValue(
        makeStatus({
          interviews: [
            {
              round_number: 1,
              status: "booked",
              completed: false,
              title: "Team interview",
              scheduled_start: "2027-01-05T13:00:00Z",
              duration_minutes: 45,
              url: "https://jobs.example/interview/int-tok",
              location: "https://meet.example.com/abc-def",
              calendar_url: "/api/v1/public/interviews/int-tok/invite.ics",
            },
          ],
        }),
      );
      render(<StatusPage />);
      const join = await screen.findByRole("link", { name: "Join the call" });
      expect(join).toHaveAttribute("href", "https://meet.example.com/abc-def");
      expect(screen.getByRole("link", { name: "Add to calendar" })).toHaveAttribute(
        "href",
        "/api/v1/public/interviews/int-tok/invite.ics",
      );
      expect(screen.getByRole("link", { name: "Reschedule" })).toBeInTheDocument();
      const weekday = new Date("2027-01-05T13:00:00Z").toLocaleDateString("en-US", {
        weekday: "short",
      });
      expect(
        screen.getByText(
          (text) => text.startsWith(`${weekday}, Jan 5`) && text.endsWith("45 min · Video call"),
        ),
      ).toBeInTheDocument();
    });

    it("a booked room interview shows the room as text, with no Join link", async () => {
      mocked.status.mockResolvedValue(
        makeStatus({
          interviews: [
            {
              round_number: 1,
              status: "booked",
              completed: false,
              title: "Team interview",
              scheduled_start: "2027-01-05T13:00:00Z",
              duration_minutes: 45,
              url: "https://jobs.example/interview/int-tok",
              location: "Room 2, 3rd floor",
              calendar_url: "/api/v1/public/interviews/int-tok/invite.ics",
            },
          ],
        }),
      );
      render(<StatusPage />);
      expect(await screen.findByText(/45 min · Room 2, 3rd floor$/)).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Join the call" })).toBeNull();
      expect(screen.getByRole("link", { name: "Add to calendar" })).toBeInTheDocument();
    });

    it("once the interview is over only the decision is current", async () => {
      mocked.status.mockResolvedValue(
        makeStatus({
          interviews: [
            {
              round_number: 1,
              status: "booked",
              completed: true,
              title: "Team interview",
              scheduled_start: "2026-07-28T09:00:00Z",
              duration_minutes: 45,
              url: null,
            },
          ],
        }),
      );
      const { container } = render(<StatusPage />);
      const done = await screen.findByText("Interview completed");
      expect(currentSteps(container)).toEqual(["decision"]);
      // the review came before the interview, so it reads done and never as ahead
      expect(
        screen.getByText("Reviewed").compareDocumentPosition(done) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(screen.queryByText("Under review")).toBeNull();
      expect(screen.queryByText(/Next, the hiring team looks/)).toBeNull();
      expect(screen.queryByRole("link", { name: "Reschedule" })).toBeNull();
    });

    it("an open assessment has a Start assessment button and is the only current step", async () => {
      mocked.status.mockResolvedValue(
        makeStatus({
          quiz: {
            status: "pending",
            answered: 0,
            timed_out: 0,
            total: 12,
            completed_at: null,
            url: "https://jobs.example/quiz/quiz-tok",
            reissue_url: null,
          },
        }),
      );
      const { container } = render(<StatusPage />);
      const start = await screen.findByRole("link", { name: "Start assessment" });
      expect(start).toHaveAttribute("href", "https://jobs.example/quiz/quiz-tok");
      expect(currentSteps(container)).toEqual(["quiz"]);
    });

    it("an assessment in progress says Continue assessment", async () => {
      mocked.status.mockResolvedValue(
        makeStatus({
          quiz: {
            status: "in_progress",
            answered: 3,
            timed_out: 0,
            total: 12,
            completed_at: null,
            url: "https://jobs.example/quiz/quiz-tok",
          },
        }),
      );
      render(<StatusPage />);
      expect(await screen.findByRole("link", { name: "Continue assessment" })).toBeInTheDocument();
    });

    it("an expired assessment offers a new link when the reissue route allows it", async () => {
      mocked.status.mockResolvedValue(
        makeStatus({
          quiz: {
            status: "expired",
            answered: 0,
            timed_out: 0,
            total: 12,
            completed_at: null,
            url: null,
            reissue_url: "https://jobs.example/quiz/old-tok",
          },
        }),
      );
      const { container } = render(<StatusPage />);
      const ask = await screen.findByRole("link", { name: "Ask for a new assessment link" });
      expect(ask).toHaveAttribute("href", "https://jobs.example/quiz/old-tok");
      expect(screen.queryByRole("link", { name: "Start assessment" })).toBeNull();
      expect(currentSteps(container)).toEqual(["review"]);
    });

    it("an expired assessment without a reissue route offers no link", async () => {
      mocked.status.mockResolvedValue(
        makeStatus({
          quiz: {
            status: "expired",
            answered: 0,
            timed_out: 0,
            total: 12,
            completed_at: null,
          },
        }),
      );
      render(<StatusPage />);
      await screen.findByText("Assessment link expired");
      expect(screen.queryByRole("link", { name: /new assessment link/ })).toBeNull();
    });

    it("a decided application says the review in the past tense, with no actions", async () => {
      mocked.status.mockResolvedValue(
        makeStatus({
          stage: "hired",
          interviews: [
            {
              round_number: 1,
              status: "pending",
              completed: false,
              title: "Team interview",
              scheduled_start: null,
              duration_minutes: 45,
              url: "https://jobs.example/interview/int-tok",
            },
          ],
        }),
      );
      const { container } = render(<StatusPage />);
      expect(
        await screen.findByText("Your application was reviewed together with your assessment."),
      ).toBeInTheDocument();
      expect(screen.getByText("Reviewed")).toBeInTheDocument();
      expect(screen.queryByText(/is looking at your application/)).toBeNull();
      expect(screen.queryByRole("link", { name: "Pick a time" })).toBeNull();
      expect(currentSteps(container)).toEqual([]);
    });

    it("withdrawn copy says the company has been told", async () => {
      mocked.status.mockResolvedValue(makeStatus({ stage: "withdrawn" }));
      render(<StatusPage />);
      expect(await screen.findByText("ACME Ganek has been told you withdrew.")).toBeInTheDocument();
      expect(screen.queryByText(/no longer see your application/)).toBeNull();
    });
  });

  it("skips the assessment step when the job had no quiz", async () => {
    mocked.status.mockResolvedValue(makeStatus({ quiz: null }));
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    expect(screen.queryByText(/Assessment/)).not.toBeInTheDocument();
  });

  it("leaves the CV out of the header for an application without one", async () => {
    mocked.status.mockResolvedValue(makeStatus({ cv_filename: null }));
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    expect(screen.queryByText("marta-vidal-cv.pdf")).not.toBeInTheDocument();
    expect(screen.getByText("Marta Vidal")).toBeInTheDocument();
  });

  it("the withdraw confirm names a booked interview still to come", async () => {
    const start = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
    mocked.status.mockResolvedValue(
      makeStatus({
        stage: "interview",
        interviews: [
          {
            round_number: 1,
            status: "booked",
            completed: false,
            title: "Hiring manager interview",
            scheduled_start: start,
            duration_minutes: 30,
          },
        ],
      }),
    );
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    await userEvent.click(screen.getByRole("button", { name: "Withdraw application" }));
    const panel = screen.getByRole("group", { name: "Withdraw your application?" });
    const day = new Date(start).toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
    expect(panel).toHaveTextContent("You can't undo this. ACME Ganek will see that you withdrew.");
    expect(panel).toHaveTextContent(`Your interview on ${day},`);
    expect(panel).toHaveTextContent("will be cancelled.");
  });

  it("the withdraw confirm leaves out a finished or unbooked round", async () => {
    mocked.status.mockResolvedValue(
      makeStatus({
        stage: "interview",
        interviews: [
          {
            round_number: 1,
            status: "booked",
            completed: true,
            title: "Hiring manager interview",
            scheduled_start: "2026-07-28T09:00:00Z",
            duration_minutes: 30,
          },
          {
            round_number: 2,
            status: "pending",
            completed: false,
            title: "Team interview",
            scheduled_start: null,
            duration_minutes: 45,
          },
        ],
      }),
    );
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    await userEvent.click(screen.getByRole("button", { name: "Withdraw application" }));
    const panel = screen.getByRole("group", { name: "Withdraw your application?" });
    expect(panel).not.toHaveTextContent(/interview/i);
  });

  it("withdraws after an explicit confirm and shows the withdrawn state", async () => {
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });

    await userEvent.click(screen.getByRole("button", { name: "Withdraw application" }));
    expect(mocked.withdraw).not.toHaveBeenCalled(); // first click only opens the confirm
    const panel = screen.getByRole("group", { name: "Withdraw your application?" });
    expect(panel).toHaveTextContent("You can't undo this. ACME Ganek will see that you withdrew.");
    expect(within(panel).getByRole("button", { name: "Keep my application" })).toHaveFocus();

    mocked.status.mockResolvedValue(makeStatus({ stage: "withdrawn" }));
    await userEvent.click(screen.getByRole("button", { name: /Yes, withdraw/ }));
    await waitFor(() => expect(mocked.withdraw).toHaveBeenCalledWith("status-tok"));
    const withdrawnTitle = await screen.findByText(/Withdrawn at your request/);
    // the timeline ends on a filled neutral marker, not an empty circle
    expect(
      withdrawnTitle.closest("[data-step]")?.querySelector('[data-marker="final"]'),
    ).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Withdraw application" })).toBeNull();
    const done = screen.getByRole("status");
    expect(done).toHaveTextContent("Your application is withdrawn. ACME Ganek has been told.");
    await waitFor(() => expect(done).toHaveFocus());
    // said once: no repeat in the timeline or the data paragraph
    expect(screen.getAllByText(/has been told/)).toHaveLength(1);
    expect(screen.getAllByText(/Your application is withdrawn/)).toHaveLength(1);
  });

  it("Keep my application closes the confirm, sends nothing and returns focus", async () => {
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    await userEvent.click(screen.getByRole("button", { name: "Withdraw application" }));
    await userEvent.click(screen.getByRole("button", { name: "Keep my application" }));
    expect(mocked.withdraw).not.toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: "Withdraw your application?" })).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Withdraw application" })).toHaveFocus(),
    );
  });

  it("shows the decided state without a withdraw action", async () => {
    mocked.status.mockResolvedValue(makeStatus({ stage: "rejected" }));
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    expect(screen.getByText(/Decision made - check your email/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Withdraw application" })).toBeNull();
  });

  it("shows the expired-link dead end with the email form on 404", async () => {
    const { ApiError } = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
    mocked.status.mockRejectedValue(new ApiError(404, "Status link expired"));
    render(<StatusPage />);
    expect(
      await screen.findByRole("heading", { name: "This link has expired or is incomplete" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveClass("candidate-focus");
    expect(screen.getByText(/Your application is not affected\./)).toBeInTheDocument();
    expect(screen.getByLabelText("Email you applied with")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Email me fresh links" })).toBeInTheDocument();
  });

  it("only a genuine expired link says the application is not affected", async () => {
    const { ApiError } = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
    mocked.status.mockRejectedValue(new ApiError(404, "Application not found"));
    render(<StatusPage />);
    expect(
      await screen.findByText(/Enter the email you applied with and we'll send you fresh links/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Your application is not affected/)).toBeNull();
  });

  it("a refused address says so on the field and keeps focus on the button", async () => {
    const { ApiError } = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
    mocked.status.mockRejectedValue(new ApiError(404, "Not found"));
    mocked.requestLinks.mockRejectedValue(new ApiError(422, "value is not a valid email"));
    const user = userEvent.setup();
    render(<StatusPage />);
    const input = await screen.findByLabelText("Email you applied with");
    await user.type(input, "name@gmail");
    const button = screen.getByRole("button", { name: "Email me fresh links" });
    await user.click(button);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Check the email address - it doesn't look complete.");
    expect(alert).not.toHaveTextContent(/Try again in a moment/);
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("aria-describedby", alert.id);
    expect(button).not.toBeDisabled();
    expect(button).toHaveFocus();
    // typing a correction clears the invalid state
    await user.type(input, ".com");
    expect(input).not.toHaveAttribute("aria-invalid");
  });

  it("marks the button busy without disabling it while sending", async () => {
    const { ApiError } = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
    mocked.status.mockRejectedValue(new ApiError(404, "Not found"));
    mocked.requestLinks.mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    render(<StatusPage />);
    await user.type(await screen.findByLabelText("Email you applied with"), "marta@example.com");
    await user.click(screen.getByRole("button", { name: "Email me fresh links" }));
    const busy = await screen.findByRole("button", { name: "Sending..." });
    expect(busy).toHaveAttribute("aria-disabled", "true");
    expect(busy).not.toBeDisabled();
    expect(busy).toHaveFocus();
    await user.click(busy);
    expect(mocked.requestLinks).toHaveBeenCalledTimes(1);
  });

  it("mails fresh links and shows the neutral confirmation", async () => {
    const { ApiError } = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
    mocked.status.mockRejectedValue(new ApiError(404, "Not found"));
    mocked.requestLinks.mockResolvedValue({ status: "received" });
    const user = userEvent.setup();
    render(<StatusPage />);
    await user.type(await screen.findByLabelText("Email you applied with"), " marta@example.com ");
    await user.click(screen.getByRole("button", { name: "Email me fresh links" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "If we have an application from that address, we've emailed your links.",
    );
    expect(mocked.requestLinks).toHaveBeenCalledWith("status-tok", "marta@example.com");
    expect(screen.queryByLabelText("Email you applied with")).toBeNull();
  });

  it("focuses the sent notice and offers a next step back to the form", async () => {
    const { ApiError } = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
    mocked.status.mockRejectedValue(new ApiError(404, "Not found"));
    mocked.requestLinks.mockResolvedValue({ status: "received" });
    const user = userEvent.setup();
    render(<StatusPage />);
    await user.type(await screen.findByLabelText("Email you applied with"), "marta@example.com");
    await user.click(screen.getByRole("button", { name: "Email me fresh links" }));
    const notice = await screen.findByRole("status");
    // the form unmounted: focus is on the result, not dropped on the body
    await waitFor(() => expect(document.activeElement).toBe(notice));
    expect(
      screen.getByText(
        "Not there in a few minutes? Check spam, or try another address you might have used.",
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try another address" }));
    const input = screen.getByLabelText("Email you applied with");
    await waitFor(() => expect(input).toHaveFocus());
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps the form and says so when the recovery is rate limited", async () => {
    const { ApiError } = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
    mocked.status.mockRejectedValue(new ApiError(404, "Not found"));
    mocked.requestLinks.mockRejectedValue(new ApiError(429, "slow down"));
    const user = userEvent.setup();
    render(<StatusPage />);
    await user.type(await screen.findByLabelText("Email you applied with"), "marta@example.com");
    await user.click(screen.getByRole("button", { name: "Email me fresh links" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Too many tries/);
    expect(screen.getByLabelText("Email you applied with")).toBeInTheDocument();
  });
});

describe("StatusPage privacy actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.status.mockResolvedValue(makeStatus());
    mocked.withdraw.mockResolvedValue({ withdrawn: true });
    mocked.requestData.mockResolvedValue({ status: "received" });
    mocked.requestDeletion.mockResolvedValue({ status: "received" });
  });

  it("always shows the retention line linking the privacy notice", async () => {
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    expect(screen.getByText(/kept for the period described in the/)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "privacy notice" });
    expect(link).toHaveAttribute("href", "https://jobs.example/c/acme/privacy");
  });

  it("links the single-mode notice the server resolves, unchanged", async () => {
    mocked.status.mockResolvedValue(makeStatus({ privacy_url: "https://careers.acme.test/privacy" }));
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    expect(screen.getByRole("link", { name: "privacy notice" })).toHaveAttribute(
      "href",
      "https://careers.acme.test/privacy",
    );
  });

  it("request-a-copy asks first, then posts and shows the receipt", async () => {
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    await userEvent.click(screen.getByRole("button", { name: "Request a copy of my data" }));
    expect(mocked.requestData).not.toHaveBeenCalled(); // asks first, like deletion
    const panel = screen.getByRole("group", {
      name: "Ask ACME Ganek for a copy of your data?",
    });
    expect(panel).toHaveTextContent("They reply within a month by email.");
    expect(within(panel).getByRole("button", { name: "Not now" })).toHaveFocus();
    await userEvent.click(within(panel).getByRole("button", { name: "Ask for a copy" }));
    await waitFor(() => expect(mocked.requestData).toHaveBeenCalledWith("status-tok"));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "We've sent your request to ACME Ganek. They'll respond within a month.",
    );
  });

  it("request-deletion posts and shows the receipt", async () => {
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    await userEvent.click(
      screen.getByRole("button", { name: "Ask for my data to be deleted" }),
    );
    expect(mocked.requestDeletion).not.toHaveBeenCalled(); // asks first
    const panel = screen.getByRole("group", { name: "Ask for your data to be deleted?" });
    expect(panel).toHaveTextContent(
      "If they delete your data, your application ends with it.",
    );
    expect(within(panel).getByRole("button", { name: "Keep my data" })).toHaveFocus();
    await userEvent.click(within(panel).getByRole("button", { name: "Send deletion request" }));
    await waitFor(() => expect(mocked.requestDeletion).toHaveBeenCalledWith("status-tok"));
    const receipt = await screen.findByRole("status");
    expect(receipt).toHaveTextContent("We've sent your request to ACME Ganek.");
    await waitFor(() => expect(receipt).toHaveFocus());
  });

  it("Esc in a confirm panel keeps, sends nothing and returns focus", async () => {
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    await userEvent.click(screen.getByRole("button", { name: "Request a copy of my data" }));
    await userEvent.keyboard("{Escape}");
    expect(mocked.requestData).not.toHaveBeenCalled();
    expect(screen.queryByRole("group")).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Request a copy of my data" })).toHaveFocus(),
    );
    await userEvent.click(screen.getByRole("button", { name: "Withdraw application" }));
    await userEvent.keyboard("{Escape}");
    expect(mocked.withdraw).not.toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: "Withdraw your application?" })).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Withdraw application" })).toHaveFocus(),
    );
  });

  it("Keep my data closes the deletion confirm without a request", async () => {
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    await userEvent.click(screen.getByRole("button", { name: "Ask for my data to be deleted" }));
    await userEvent.click(screen.getByRole("button", { name: "Keep my data" }));
    expect(mocked.requestDeletion).not.toHaveBeenCalled();
    expect(screen.queryByRole("group")).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Ask for my data to be deleted" })).toHaveFocus(),
    );
  });

  it("a decided application's deletion confirm does not mention ending it", async () => {
    mocked.status.mockResolvedValue(makeStatus({ stage: "rejected" }));
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    await userEvent.click(screen.getByRole("button", { name: "Ask for my data to be deleted" }));
    const panel = screen.getByRole("group", { name: "Ask for your data to be deleted?" });
    expect(panel).toHaveTextContent("They decide and reply within a month.");
    expect(panel).not.toHaveTextContent(/application ends/);
  });

  it("every control is 44px tall and the footer stacks below sm", async () => {
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    for (const name of [
      "Withdraw application",
      "Request a copy of my data",
      "Ask for my data to be deleted",
    ]) {
      expect(screen.getByRole("button", { name })).toHaveClass("min-h-11");
    }
    const footer = screen.getByText(/This link is private to you/).parentElement;
    expect(footer).toHaveClass("flex-col", "sm:flex-row");
    await userEvent.click(screen.getByRole("button", { name: "Withdraw application" }));
    const panel = screen.getByRole("group", { name: "Withdraw your application?" });
    for (const button of within(panel).getAllByRole("button")) {
      expect(button).toHaveClass("min-h-11");
    }
    expect(within(panel).getByRole("button", { name: "Keep my application" }).parentElement)
      .toHaveClass("flex-col", "sm:flex-row");
  });

  it("withdrawn stage shows one retention paragraph with the notice linked", async () => {
    mocked.status.mockResolvedValue(makeStatus({ stage: "withdrawn" }));
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    const link = screen.getByRole("link", { name: "privacy notice" });
    expect(link.closest("p")).toHaveTextContent(
      "ACME Ganek keeps your data for up to 6 months, as described in the privacy notice, then deletes it. You can ask for deletion sooner.",
    );
    expect(screen.queryByText(/kept for the period described/)).toBeNull();
  });

  it("request failure shows plain copy, never the raw server message", async () => {
    mocked.requestData.mockRejectedValue(new Error("Internal Server Error"));
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    await userEvent.click(screen.getByRole("button", { name: "Request a copy of my data" }));
    await userEvent.click(screen.getByRole("button", { name: "Ask for a copy" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn't send your request just now.");
    expect(screen.queryByText(/Internal Server Error/)).toBeNull();
  });

  it("a rate-limited request says to wait", async () => {
    const { ApiError } = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
    mocked.requestDeletion.mockRejectedValue(new ApiError(429, "Too Many Requests"));
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    await userEvent.click(screen.getByRole("button", { name: "Ask for my data to be deleted" }));
    await userEvent.click(screen.getByRole("button", { name: "Send deletion request" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Too many tries. Wait a minute, then try again.",
    );
  });

  describe("CV flagged by the virus scanner", () => {
    const ticket = {
      upload_url: "https://s3.example/bucket",
      upload_fields: { key: "cvs/co/new.pdf" },
      object_key: "cvs/co/new.pdf",
      content_type: "application/pdf",
      max_size_mb: 10,
    };

    beforeEach(() => {
      mocked.status.mockResolvedValue(makeStatus({ cv_reupload_requested: true }));
      mocked.cvUploadTicket.mockResolvedValue(ticket);
      mocked.replaceCv.mockResolvedValue({ replaced: true });
      vi.spyOn(api, "providers").mockResolvedValue({
        google: false,
        mode: "single",
        cv_max_size_mb: 10,
      } as Providers);
    });

    it("asks for a new CV, uploads it and confirms", async () => {
      const upload = vi.spyOn(publicApply, "uploadCv").mockResolvedValue(undefined);
      render(<StatusPage />);
      expect(
        await screen.findByRole("heading", { name: "Please upload your CV again" }),
      ).toBeInTheDocument();
      // one explanation, no claim the scanner cannot back
      expect(screen.getByText(/virus scanner flagged the file/)).toHaveTextContent(
        "your application stays as it is",
      );
      expect(screen.queryByText(/editors or shared drives/)).toBeNull();
      // the signature is for the team; the page never names it
      expect(screen.queryByText(/eicar/i)).toBeNull();

      mocked.status.mockResolvedValue(makeStatus({ cv_filename: "fresh.pdf" }));
      const file = new File(["%PDF-1.4"], "fresh.pdf", { type: "application/pdf" });
      await userEvent.upload(screen.getByLabelText("Upload a new CV (PDF)"), file);

      await waitFor(() =>
        expect(mocked.replaceCv).toHaveBeenCalledWith("status-tok", {
          cv_object_key: "cvs/co/new.pdf",
          cv_filename: "fresh.pdf",
        }),
      );
      expect(mocked.cvUploadTicket).toHaveBeenCalledWith("status-tok");
      expect(upload).toHaveBeenCalledWith(ticket, file, expect.any(Function));
      const received = await screen.findByRole("status");
      expect(received).toHaveTextContent("we received your new CV and are checking it now");
      // the card unmounted: focus lands on the received line
      await waitFor(() => expect(document.activeElement).toBe(received));
      expect(screen.queryByRole("heading", { name: "Please upload your CV again" })).toBeNull();
      expect(await screen.findByText("fresh.pdf")).toBeInTheDocument();
      upload.mockRestore();
    });

    it("asks in warn tones, not danger, and names the size limit up front", async () => {
      render(<StatusPage />);
      const heading = await screen.findByRole("heading", { name: "Please upload your CV again" });
      const card = heading.closest("section");
      expect(card).toHaveClass("bg-warn-soft");
      expect(card?.getAttribute("style") ?? "").not.toMatch(/danger/);
      expect(card?.querySelector("svg")).toHaveClass("text-warn");
      expect(await screen.findByText("PDF, up to 10 MB")).toBeInTheDocument();
    });

    it("prints PDF only when the instance does not say its limit", async () => {
      vi.spyOn(api, "providers").mockRejectedValue(new Error("offline"));
      render(<StatusPage />);
      await screen.findByRole("heading", { name: "Please upload your CV again" });
      expect(screen.getByTestId("cv-reupload-hint")).toHaveTextContent("PDF only");
    });

    it("refuses a file over the known limit before asking for a ticket", async () => {
      render(<StatusPage />);
      await screen.findByText("PDF, up to 10 MB");
      const big = new File(["%PDF-1.4"], "big.pdf", { type: "application/pdf" });
      Object.defineProperty(big, "size", { value: 11 * 1024 * 1024 });
      await userEvent.upload(screen.getByLabelText("Upload a new CV (PDF)"), big);
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Your CV is larger than 10 MB. Export a smaller PDF and try again.",
      );
      expect(mocked.cvUploadTicket).not.toHaveBeenCalled();
    });

    it("refuses a non-PDF before asking for a ticket", async () => {
      render(<StatusPage />);
      await screen.findByRole("heading", { name: "Please upload your CV again" });
      const file = new File(["x"], "cv.docx", { type: "application/msword" });
      await userEvent.upload(screen.getByLabelText("Upload a new CV (PDF)"), file, {
        applyAccept: false,
      });
      expect(await screen.findByRole("alert")).toHaveTextContent("Your CV must be a PDF file.");
      expect(mocked.cvUploadTicket).not.toHaveBeenCalled();
    });

    it("shows a failed replacement in the card", async () => {
      const upload = vi.spyOn(publicApply, "uploadCv").mockResolvedValue(undefined);
      mocked.replaceCv.mockRejectedValue(new ApiError(422, "raw server detail"));
      render(<StatusPage />);
      await screen.findByRole("heading", { name: "Please upload your CV again" });
      const file = new File(["%PDF-1.4"], "fresh.pdf", { type: "application/pdf" });
      await userEvent.upload(screen.getByLabelText("Upload a new CV (PDF)"), file);
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "We couldn't read that file as a PDF. Export your CV as a fresh PDF and try again.",
      );
      // never the server's own detail string
      expect(screen.queryByText(/raw server detail/)).toBeNull();
      expect(screen.getByRole("heading", { name: "Please upload your CV again" })).toBeInTheDocument();
      upload.mockRestore();
    });

    it("labels the flagged file and waits for the new CV in the timeline", async () => {
      render(<StatusPage />);
      await screen.findByRole("heading", { name: "Please upload your CV again" });
      expect(screen.getByTestId("status-cv-file")).toHaveTextContent("marta-vidal-cv.pdf - needs a new copy");
      expect(screen.getByText("Waiting for your new CV")).toBeInTheDocument();
      expect(screen.queryByText("Under review")).toBeNull();
      expect(screen.queryByText(/is looking at your application/)).toBeNull();
    });

    it.each([
      [409, "This page no longer needs a new CV. Reload it to see where your application stands."],
      [413, "Your CV is larger than 10 MB. Export a smaller PDF and try again."],
      [422, "We couldn't read that file as a PDF. Export your CV as a fresh PDF and try again."],
      [429, "Too many tries. Wait a minute, then try again."],
      [500, "The upload didn't go through. Try again in a moment."],
    ])("maps a %i to written copy", async (code, copy) => {
      const upload = vi.spyOn(publicApply, "uploadCv").mockResolvedValue(undefined);
      mocked.replaceCv.mockRejectedValue(new ApiError(code, "server detail"));
      render(<StatusPage />);
      await screen.findByRole("heading", { name: "Please upload your CV again" });
      const file = new File(["%PDF-1.4"], "fresh.pdf", { type: "application/pdf" });
      await userEvent.upload(screen.getByLabelText("Upload a new CV (PDF)"), file);
      expect(await screen.findByRole("alert")).toHaveTextContent(copy);
      upload.mockRestore();
    });

    it("lets Tab skip the hidden file input", async () => {
      render(<StatusPage />);
      await screen.findByRole("heading", { name: "Please upload your CV again" });
      const input = screen.getByLabelText("Upload a new CV (PDF)");
      expect(input).toHaveAttribute("tabindex", "-1");
      const button = screen.getByRole("button", { name: "Choose a new PDF" });
      const user = userEvent.setup();
      button.focus();
      await user.tab({ shift: true });
      expect(input).not.toHaveFocus();
    });

    it("does not show the card when no new CV is needed", async () => {
      mocked.status.mockResolvedValue(makeStatus());
      render(<StatusPage />);
      await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
      expect(screen.queryByRole("heading", { name: "Please upload your CV again" })).toBeNull();
    });
  });
});

describe("StatusPage loading and load errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.status.mockResolvedValue(makeStatus());
  });

  it("the skeleton uses the loaded page's frame, so nothing jumps on load", async () => {
    let resolve: (value: ApplicationStatus) => void = () => {};
    mocked.status.mockImplementationOnce(
      () => new Promise<ApplicationStatus>((r) => (resolve = r)),
    );
    render(<StatusPage />);
    expect(screen.getByLabelText("Loading your application")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    const header = screen.getByTestId("status-header");
    const body = screen.getByTestId("status-body");
    const headerClass = header.className;
    const bodyClass = body.className;

    resolve(makeStatus());
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    // same nodes, same width, header and padding: only the content filled in
    expect(screen.getByTestId("status-header")).toBe(header);
    expect(screen.getByTestId("status-body")).toBe(body);
    expect(header.className).toBe(headerClass);
    expect(body.className).toBe(bodyClass);
    expect(body.className).toContain("max-w-[560px]");
  });

  it("a 500 shows the calm error block with Retry and no raw text", async () => {
    const { ApiError } = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
    mocked.status.mockRejectedValueOnce(new ApiError(500, "Internal Server Error"));
    render(<StatusPage />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn't load your application right now.");
    expect(alert).toHaveTextContent("Your application is safe.");
    expect(screen.queryByText(/Internal Server Error/)).toBeNull();
    expect(screen.queryByLabelText("Loading your application")).toBeNull();
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
    // nothing is coming: no placeholder pills in the header either
    expect(screen.getByTestId("status-header")).toBeEmptyDOMElement();
    await waitFor(() => expect(document.title).toBe("Your application"));
  });

  it("Retry refetches and shows the application", async () => {
    mocked.status.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<StatusPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Retry" }));
    expect(
      await screen.findByRole("heading", { name: "Senior Frontend Engineer" }),
    ).toBeInTheDocument();
    expect(mocked.status).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a 409 on withdraw says why next to the control and shows the decision", async () => {
    const { ApiError } = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
    mocked.withdraw.mockRejectedValue(
      new ApiError(409, "This application already has a decision"),
    );
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    await userEvent.click(screen.getByRole("button", { name: "Withdraw application" }));
    mocked.status.mockResolvedValue(makeStatus({ stage: "hired" }));
    await userEvent.click(screen.getByRole("button", { name: /Yes, withdraw/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your application already has a decision, so it can't be withdrawn.",
    );
    expect(await screen.findByText(/Decision made - check your email/)).toBeInTheDocument();
  });
});

describe("StatusPage company identity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.title = "Ganek";
  });

  it("shows the company logo when the branding page has one", async () => {
    mocked.status.mockResolvedValue(makeStatus({ logo_url: "https://cdn.example/acme.png" }));
    render(<StatusPage />);
    const logo = await screen.findByTestId("company-logo");
    expect(logo).toHaveAttribute("src", "https://cdn.example/acme.png");
    expect(screen.queryByTestId("company-letter")).not.toBeInTheDocument();
  });

  it("falls back to the letter tile without a logo", async () => {
    mocked.status.mockResolvedValue(makeStatus());
    render(<StatusPage />);
    expect(await screen.findByTestId("company-letter")).toHaveTextContent("A");
    expect(screen.queryByTestId("company-logo")).not.toBeInTheDocument();
  });

  it("names the job and the company in the tab title", async () => {
    mocked.status.mockResolvedValue(makeStatus());
    render(<StatusPage />);
    await waitFor(() =>
      expect(document.title).toBe(
        "Your application - Senior Frontend Engineer at ACME Ganek",
      ),
    );
  });

  it("the company name links back to the careers page", async () => {
    mocked.status.mockResolvedValue(makeStatus());
    render(<StatusPage />);
    const link = await screen.findByRole("link", { name: "ACME Ganek" });
    expect(link).toHaveAttribute("href", "https://jobs.example/c/acme");
    expect(within(screen.getByTestId("status-header")).getByRole("link")).toBe(link);
  });

  it("says where questions go: reply to an email, or the contact address", async () => {
    mocked.status.mockResolvedValue(makeStatus());
    const { unmount } = render(<StatusPage />);
    expect(
      await screen.findByText("Questions? Reply to any email from ACME Ganek."),
    ).toBeInTheDocument();
    unmount();
    mocked.status.mockResolvedValue(makeStatus({ contact_email: "people@acme.example" }));
    render(<StatusPage />);
    const mail = await screen.findByRole("link", { name: "people@acme.example" });
    expect(mail).toHaveAttribute("href", "mailto:people@acme.example");
    expect(screen.queryByText(/Reply to any email/)).toBeNull();
  });

  it("the tab says Your application while loading and on a dead link", async () => {
    mocked.status.mockImplementationOnce(() => new Promise<ApplicationStatus>(() => {}));
    const { unmount } = render(<StatusPage />);
    await waitFor(() => expect(document.title).toBe("Your application"));
    unmount();
    document.title = "Ganek";
    const { ApiError } = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
    mocked.status.mockRejectedValueOnce(new ApiError(404, "Not found"));
    render(<StatusPage />);
    await screen.findByRole("heading", { name: /This link has expired/ });
    await waitFor(() => expect(document.title).toBe("Your application"));
  });

  it("says Your application once, not again in the header", async () => {
    mocked.status.mockResolvedValue(makeStatus());
    render(<StatusPage />);
    await screen.findByRole("heading", { name: "Senior Frontend Engineer" });
    expect(within(screen.getByTestId("status-header")).queryByText("Application")).toBeNull();
    expect(screen.getByText("Your application")).toBeInTheDocument();
  });

  it("passes the branding page's corner radius to the page", async () => {
    mocked.status.mockResolvedValue(makeStatus({ brand_radius: "sharp" }));
    render(<StatusPage />);
    await screen.findByTestId("company-letter");
    const main = screen.getByRole("main");
    expect(main.style.getPropertyValue("--radius-lg")).toBe("6px");
  });
});
